import type {
  AdminCommandContext,
  AdminCommandResult,
} from "./AdminCommands";
import type {
  ClientCommand,
  CommandResultEvent,
  GameDetailEvent,
  GameDetailPayload,
  GameDetailScope,
  GameSnapshot,
  PlanetDetailPayload,
  PlanetDetailsEvent,
  ServerEvent,
  ServerUpdateField,
  SystemDetailPayload,
  SystemDetailsEvent,
} from "./GameProtocol";
import { mergeClientIntelEntities, setClientIntelligence } from "./ClientIntelligence";
import {
  decodeServerEvent,
  ProtocolValidationError,
  reduceSnapshot,
} from "./ProtocolAdapter";

type SnapshotHandler = (snapshot: GameSnapshot, changed?: ServerUpdateField[]) => void;
type MessageHandler = (message: string, ok: boolean) => void;
type AccountResourcesHandler = (darkMatter: number) => void;
type DisconnectHandler = () => void;
type PlanetDetailsHandler = (event: PlanetDetailsEvent) => void;
type DetailHandler<T extends GameDetailPayload = GameDetailPayload> = (event: GameDetailEvent & { payload?: T }) => void;
type AdminCommandHandler = (event: AdminCommandResult) => void;
type PendingRequest<T> = {
  resolve: (event: T) => void;
  reject: (error: Error) => void;
};

const SPECIALIZED_COMMAND_TYPES = new Set<ClientCommand["type"]>([
  "join",
  "playerActivity",
  "adminCommand",
  "requestDetails",
  "subscribeDetails",
  "unsubscribeDetails",
]);

interface CachedDetail {
  event: GameDetailEvent;
  payload?: GameDetailPayload;
}

function withClientClockSync<T extends { clock?: GameSnapshot["clock"] }>(event: T): T {
  if (!event.clock) return event;
  return {
    ...event,
    clock: {
      ...event.clock,
      syncedAtMs: Date.now(),
    },
  };
}

/**
 * Server protocol versions THIS client build supports. Client builds are not
 * versioned by the orchestrator — instead each build declares which server
 * protocols it can talk to. Extend this list when you make a new client
 * backwards-compatible with older servers (your call, per build). If a game's
 * server reports a protocol not listed here, the client refuses to connect with
 * a clear message rather than misbehaving.
 */
export class ClientServerVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClientServerVersionError';
  }
}

function getWebSocketUrl(gameId?: string): string {
  // Support VITE_WS_URL env var for production (set at build time by Vite)
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_WS_URL) {
    return appendGameId(import.meta.env.VITE_WS_URL, gameId);
  }
  return appendGameId('ws://localhost:8787', gameId);
}

function appendGameId(baseUrl: string, gameId?: string): string {
  if (!gameId) return baseUrl;
  const url = new URL(baseUrl);
  url.searchParams.set("gameId", gameId);
  return url.toString();
}

function createDetailKey(scope: GameDetailScope, id?: string | number | null): string {
  return `${scope}:${id ?? ""}`;
}

export class GameServerClient {
  private socket: WebSocket | null = null;
  private latestSnapshot: GameSnapshot | null = null;
  private snapshotHandlers = new Set<SnapshotHandler>();
  private messageHandlers = new Set<MessageHandler>();
  private accountResourcesHandlers = new Set<AccountResourcesHandler>();
  private disconnectHandlers = new Set<DisconnectHandler>();
  private planetDetailsHandlers = new Set<PlanetDetailsHandler>();
  private detailHandlers = new Map<string, Set<DetailHandler>>();
  private adminCommandHandlers = new Set<AdminCommandHandler>();
  private detailRequests = new Map<string, PendingRequest<GameDetailEvent>>();
  private detailCache = new Map<string, CachedDetail>();
  private adminCommandRequests = new Map<string, PendingRequest<AdminCommandResult>>();
  private commandRequests = new Map<string, PendingRequest<CommandResultEvent>>();
  private intentionallyDisposed = false;
  private negotiatedProtocol: number | undefined;
  private supportsPlayerActivity = false;
  private requestSequence = 0;

  constructor(private readonly gameId?: string, private readonly urlOverride?: string) {}

  async connect(): Promise<GameSnapshot> {
    if (this.latestSnapshot) return this.latestSnapshot;

    // Clients always connect to the single public game endpoint; the orchestrator
    // gateway (or the bare dev server) routes to the correct version process by
    // gameId. Compatibility with that game's server version is enforced when the
    // first snapshot arrives (see SUPPORTED_SERVER_PROTOCOL_VERSIONS below).
    const url = this.urlOverride ?? getWebSocketUrl(this.gameId);
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      this.socket = socket;
      this.supportsPlayerActivity = false;
      this.lastActivitySentAt = 0;
      this.intentionallyDisposed = false;
      let resolved = false;
      let negotiatedProtocol: number | undefined;

      socket.addEventListener("open", () => {
        this.send({ type: "join" });
      });

      socket.addEventListener("message", (event) => {
        let parsed: ServerEvent;
        try {
          const decoded: unknown = JSON.parse(String(event.data));
          parsed = decodeServerEvent(decoded, negotiatedProtocol);
        } catch (error) {
          const protocolError = error instanceof ProtocolValidationError
            ? new ClientServerVersionError(error.message)
            : new Error("Game server sent an invalid message.");
          if (!resolved) {
            resolved = true;
            reject(protocolError);
          } else {
            console.error("[GameClient] Rejected server message", error);
          }
          // Browsers reserve protocol codes such as 1002 for the transport.
          socket.close(4002, "Invalid server protocol");
          return;
        }
        if (parsed.type === "snapshot") {
          negotiatedProtocol = parsed.protocolVersion;
          this.negotiatedProtocol = parsed.protocolVersion;
          this.latestSnapshot = withClientClockSync(parsed);
          setClientIntelligence(this.latestSnapshot.intelligence, this.latestSnapshot.clock.year);
          for (const handler of this.snapshotHandlers) handler(this.latestSnapshot);
          if (!resolved) {
            resolved = true;
            resolve(this.latestSnapshot);
          }
          return;
        }

        if (parsed.type === "serverInfo") {
          if (parsed.capabilities) this.supportsPlayerActivity = parsed.capabilities.includes("playerActivity");
          return;
        }

        if (parsed.type === "update") {
          if (!this.latestSnapshot) return;
          const update = withClientClockSync(parsed);
          this.latestSnapshot = reduceSnapshot(this.latestSnapshot, update);
          setClientIntelligence(this.latestSnapshot.intelligence, this.latestSnapshot.clock.year);
          for (const handler of this.snapshotHandlers) handler(this.latestSnapshot, parsed.changed);
          return;
        }

        if (parsed.type === "planetDetails") {
          for (const handler of this.planetDetailsHandlers) handler(parsed);
          return;
        }

        if (parsed.type === "detail") {
          const key = createDetailKey(parsed.scope, parsed.id);
          const cached = this.detailCache.get(key);
          const event: GameDetailEvent = parsed.status === "notModified" && cached
            ? { ...parsed, payload: cached.payload }
            : parsed;
          const detailIntel = event.payload && "intelligence" in event.payload
            ? event.payload.intelligence
            : undefined;
          if (Array.isArray(detailIntel)) mergeClientIntelEntities(detailIntel);
          if (event.status === "full" && event.payload) {
            this.detailCache.set(key, { event, payload: event.payload });
          } else if (event.status === "notModified" && cached) {
            this.detailCache.set(key, { event, payload: cached.payload });
          } else if (event.status === "unavailable") {
            this.detailCache.delete(key);
          }

          const pending = this.detailRequests.get(key);
          if (pending) {
            this.detailRequests.delete(key);
            pending.resolve(event);
          }
          for (const handler of this.detailHandlers.get(key) ?? []) handler(event);
          return;
        }

        if (parsed.type === "commandResult") {
          for (const handler of this.messageHandlers) handler(parsed.message, parsed.ok);
          if (parsed.requestId) {
            const pending = this.commandRequests.get(parsed.requestId);
            if (pending) {
              this.commandRequests.delete(parsed.requestId);
              pending.resolve(parsed);
            }
          }
          return;
        }

        if (parsed.type === "accountResources") {
          for (const handler of this.accountResourcesHandlers) handler(parsed.darkMatter);
          return;
        }

        if (parsed.type === "adminCommandResult") {
          if (parsed.requestId) {
            const pending = this.adminCommandRequests.get(parsed.requestId);
            if (pending) {
              this.adminCommandRequests.delete(parsed.requestId);
              pending.resolve(parsed);
            }
          }
          for (const handler of this.adminCommandHandlers) handler(parsed);
        }
      });

      socket.addEventListener("error", () => {
        if (!resolved) reject(new Error(`Could not connect to game server at ${url}`));
      });

      socket.addEventListener("close", () => {
        if (!resolved) {
          reject(new Error("Game server connection closed before snapshot arrived"));
          return;
        }
        this.rejectAllPendingRequests(new Error("Game server connection was lost."));
        if (!this.intentionallyDisposed) {
          for (const handler of this.disconnectHandlers) handler();
        }
      });
    });
  }

  onSnapshot(handler: SnapshotHandler): () => void {
    this.snapshotHandlers.add(handler);
    if (this.latestSnapshot) handler(this.latestSnapshot);
    return () => this.snapshotHandlers.delete(handler);
  }

  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onAccountResources(handler: AccountResourcesHandler): () => void {
    this.accountResourcesHandlers.add(handler);
    return () => this.accountResourcesHandlers.delete(handler);
  }

  onDisconnect(handler: DisconnectHandler): () => void {
    this.disconnectHandlers.add(handler);
    return () => this.disconnectHandlers.delete(handler);
  }

  onPlanetDetails(handler: PlanetDetailsHandler): () => void {
    this.planetDetailsHandlers.add(handler);
    return () => this.planetDetailsHandlers.delete(handler);
  }

  onAdminCommand(handler: AdminCommandHandler): () => void {
    this.adminCommandHandlers.add(handler);
    return () => this.adminCommandHandlers.delete(handler);
  }

  send(command: ClientCommand): void {
    if (
      this.negotiatedProtocol !== undefined
      && this.negotiatedProtocol >= 8
      && !SPECIALIZED_COMMAND_TYPES.has(command.type)
      && !command.requestId
    ) {
      this.sendRaw({ ...command, requestId: this.createRequestId() });
      return;
    }
    this.sendRaw(command);
  }

  private lastActivitySentAt = 0;
  sendPlayerActivity(): void {
    if (!this.supportsPlayerActivity || !this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    if (now - this.lastActivitySentAt < 30_000) return;
    this.lastActivitySentAt = now;
    this.sendRaw({ type: "playerActivity" });
  }

  executeCommand(command: ClientCommand): Promise<CommandResultEvent> {
    if (SPECIALIZED_COMMAND_TYPES.has(command.type)) {
      return Promise.reject(new Error("This command uses a specialized response flow."));
    }
    if (this.negotiatedProtocol === undefined || this.negotiatedProtocol < 8) {
      this.send(command);
      return Promise.reject(new Error("Correlated commands require server protocol 8 or newer."));
    }
    const requestId = this.createRequestId();
    return this.requestWithTimeout(
      this.commandRequests,
      requestId,
      { ...command, requestId },
      "Timed out waiting for command result.",
    );
  }

  private sendRaw(command: ClientCommand): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify(command));
  }

  requestSystemDetails(starId: number): Promise<SystemDetailsEvent> {
    const cached = this.getCachedDetail<SystemDetailPayload>("system", starId);
    return this.requestDetail<SystemDetailPayload>("system", starId).then((event) => {
      const payload = event.payload ?? cached;
      if (!payload || !("star" in payload)) throw new Error("System details are unavailable.");
      return { type: "systemDetails", star: payload.star, planetStates: payload.planetStates };
    });
  }

  requestPlanetDetails(planetId: string): Promise<PlanetDetailsEvent> {
    const cached = this.getCachedDetail<PlanetDetailPayload>("planet", planetId);
    return this.requestDetail<PlanetDetailPayload>("planet", planetId).then((event) => {
      const payload = event.payload ?? cached;
      if (!payload || !("planetState" in payload)) throw new Error("Planet details are unavailable.");
      return {
        type: "planetDetails",
        starId: payload.starId,
        planet: payload.planet,
        planetState: payload.planetState,
        armies: payload.armies,
        groundBattle: payload.groundBattle,
        armyPower: payload.armyPower,
      };
    });
  }

  requestDetail<T extends GameDetailPayload>(
    scope: GameDetailScope,
    id?: string | number | null,
  ): Promise<GameDetailEvent & { payload?: T }> {
    const key = createDetailKey(scope, id);
    const cached = this.detailCache.get(key);
    return this.requestDetails(this.detailRequests, key, {
      type: "requestDetails",
      scope,
      id,
      knownRevision: cached?.event.revision ?? null,
    }).then((event) => {
      if (event.status === "unavailable") {
        throw new Error(event.message ?? "Information does not exist.");
      }
      return event as GameDetailEvent & { payload?: T };
    });
  }

  subscribeDetail<T extends GameDetailPayload>(
    scope: GameDetailScope,
    id: string | number | null | undefined,
    handler: DetailHandler<T>,
    options: { emitCached?: boolean } = {},
  ): () => void {
    const normalizedId = id ?? null;
    const key = createDetailKey(scope, normalizedId);
    const handlers = this.detailHandlers.get(key) ?? new Set<DetailHandler>();
    handlers.add(handler as DetailHandler);
    this.detailHandlers.set(key, handlers);

    const cached = this.detailCache.get(key);
    if (cached && options.emitCached !== false) {
      window.setTimeout(() => handler(cached.event as GameDetailEvent & { payload?: T }), 0);
    }
    this.send({
      type: "subscribeDetails",
      scope,
      id: normalizedId,
      knownRevision: cached?.event.revision ?? null,
    });

    return () => {
      const current = this.detailHandlers.get(key);
      current?.delete(handler as DetailHandler);
      if (current && current.size === 0) {
        this.detailHandlers.delete(key);
        this.send({ type: "unsubscribeDetails", scope, id: normalizedId });
      }
    };
  }

  getCachedDetail<T extends GameDetailPayload>(scope: GameDetailScope, id?: string | number | null): T | null {
    return (this.detailCache.get(createDetailKey(scope, id))?.payload as T | undefined) ?? null;
  }

  getSnapshot(): GameSnapshot | null {
    return this.latestSnapshot;
  }

  executeAdminCommand(input: string, context?: AdminCommandContext): Promise<AdminCommandResult> {
    const requestId = `admin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return this.requestDetails(this.adminCommandRequests, requestId, {
      type: "adminCommand",
      input,
      context,
      requestId,
    });
  }

  dispose(): void {
    this.intentionallyDisposed = true;
    this.snapshotHandlers.clear();
    this.messageHandlers.clear();
    this.accountResourcesHandlers.clear();
    this.disconnectHandlers.clear();
    this.planetDetailsHandlers.clear();
    this.detailHandlers.clear();
    this.adminCommandHandlers.clear();
    this.rejectAllPendingRequests(new Error("Game server client disposed."));
    this.socket?.close();
    this.socket = null;
    this.negotiatedProtocol = undefined;
    this.supportsPlayerActivity = false;
  }

  private requestDetails<K, T>(
    requests: Map<K, PendingRequest<T>>,
    key: K,
    command: ClientCommand,
  ): Promise<T> {
    if (requests.has(key)) {
      return new Promise((resolve, reject) => {
        const previous = requests.get(key)!;
        requests.set(key, {
          resolve: (event) => {
            previous.resolve(event);
            resolve(event);
          },
          reject: (error) => {
            previous.reject(error);
            reject(error);
          },
        });
      });
    }

    return this.requestWithTimeout(
      requests,
      key,
      command,
      "Timed out waiting for server details.",
    );
  }

  private requestWithTimeout<K, T>(
    requests: Map<K, PendingRequest<T>>,
    key: K,
    command: ClientCommand,
    timeoutMessage: string,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        requests.delete(key);
        reject(new Error(timeoutMessage));
      }, 8_000);
      requests.set(key, {
        resolve: (event) => {
          window.clearTimeout(timeout);
          resolve(event);
        },
        reject: (error) => {
          window.clearTimeout(timeout);
          reject(error);
        },
      });
      this.sendRaw(command);
    });
  }

  private createRequestId(): string {
    this.requestSequence = (this.requestSequence + 1) % Number.MAX_SAFE_INTEGER;
    return `cmd-${Date.now().toString(36)}-${this.requestSequence.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  private rejectAllPendingRequests(error: Error): void {
    for (const [, pending] of this.detailRequests) pending.reject(error);
    for (const [, pending] of this.adminCommandRequests) pending.reject(error);
    for (const [, pending] of this.commandRequests) pending.reject(error);
    this.detailRequests.clear();
    this.adminCommandRequests.clear();
    this.commandRequests.clear();
  }
}
