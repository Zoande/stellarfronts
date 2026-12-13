# App Flow & Boot

How the client goes from page load to a running 3D game.

## Entry & routing

[`src/index.tsx`](../../src/index.tsx) mounts [`src/App.tsx`](../../src/App.tsx), which routes by
pathname:

- `/` — login/signup ([`src/pages/LoginPage.tsx`](../../src/pages/LoginPage.tsx),
  [`SignupPage.tsx`](../../src/pages/SignupPage.tsx)).
- `/home` — game catalog and account summary ([`src/pages/HomePage.tsx`](../../src/pages/HomePage.tsx)).
- `/observatory` — [interactive catalogue](../../src/pages/ObservatoryPage.tsx) or
  [free flight](../../src/pages/SurveyPage.tsx) with `?tab=flight`. Both run locally without a session.
- `/game/:gameId` — the WebGPU command view ([`src/pages/GamePage.tsx`](../../src/pages/GamePage.tsx)).
- `/dev` — developer panel ([`src/pages/DevPage.tsx`](../../src/pages/DevPage.tsx),
  [`DevVersionPanel.tsx`](../../src/pages/DevVersionPanel.tsx)).
- `/news` and `/news/:slug` — public news list/article views.

`EmailVerificationPage` and `SuccessPage` exist as UI shells but are not part of the active route
switch.

## `useAppFlow`

[`src/hooks/useAppFlow.ts`](../../src/hooks/useAppFlow.ts) is the app-flow state machine: it checks the
session (via [`src/auth/client.ts`](../../src/auth/client.ts)), drives loading screens and the
login→home transition, and coordinates asset warm-up. Auth assets are preloaded in
[`src/utils/preloadAuthAssets.ts`](../../src/utils/preloadAuthAssets.ts); the procedural login
backdrop is [`src/components/BackgroundScene.tsx`](../../src/components/BackgroundScene.tsx).
The preload step warms the shared graphics device and pipelines. The login patrol in
[`Dawn.ts`](../../src/engine/Dawn.ts) uses the same ships, celestial bodies and light as
the game. The form remains available even if the backdrop cannot start.

## Player-facing failure states

[`src/components/UserErrorPage.tsx`](../../src/components/UserErrorPage.tsx) provides the shared,
non-technical presentation for unavailable services, expired sessions, unknown routes, games that
are starting/stopped/unavailable/full, unsupported backend protocols, failed page chunks, and lost
in-game connections. Public game summaries expose only a coarse availability value; runtime errors,
ports, versions, and stack details remain in `/dev`. Expected form validation stays inline.

## In-game boot

Opening a game runs the small composition root [`src/game/boot.ts`](../../src/game/boot.ts), which
constructs a [`GameSessionController`](../../src/game/GameSessionController.ts), its canonical
[`GameSessionStore`](../../src/game/GameSessionStore.ts), and the
[`GameUiCoordinator`](../../src/game/GameUiCoordinator.ts):

1. **Loads account resources and connects** a `GameServerClient`
   ([`src/game/GameServerClient.ts`](../../src/game/GameServerClient.ts)) over WebSocket, awaiting the
   first `snapshot`. It checks `protocolVersion` against `SUPPORTED_SERVER_PROTOCOL_VERSIONS` and
   refuses an unsupported server. Account-resource events keep Dark Matter synchronized afterward.
2. **Initializes the renderer** in [`Viewport`](../../src/engine/Viewport.ts) and associates
   the canvas with one [`Universe`](../../src/engine/Universe.ts).
3. **Starts the flight** on [`GalaxyScene`](../../src/scenes/GalaxyScene.ts).
   Approaching a known star requests its detail. The [system layer](../../src/scenes/SystemScene.ts)
   joins the same render loop while the camera travels. See [rendering](scenes-and-rendering.md).
4. **Builds the HUD and panels** ([`src/ui/HudOverlay.ts`](../../src/ui/HudOverlay.ts) plus the
   `src/ui/*Panel.ts` family and `EventModal`/`SituationModal`), wiring each panel's data subscription
   and command callbacks.
5. **Returns a cleanup function** backed by an idempotent reverse-order registry. Partial startup
   also closes the socket and every resource already registered.

## How to extend / rules

- New pages are React under `src/pages/` and a route in `src/App.tsx`.
- New in-game UI/scene wiring belongs in `GameUiCoordinator`; session state and indexed selectors
  belong in `GameSessionStore`. Keep `boot.ts` limited to composition and lifecycle.
- Keep React out of the in-game view; use the DOM-panel pattern instead (see
  [ui-panels.md](ui-panels.md)).

## Key files

- Entry/routing: [`src/index.tsx`](../../src/index.tsx), [`src/App.tsx`](../../src/App.tsx).
- Flow: [`src/hooks/useAppFlow.ts`](../../src/hooks/useAppFlow.ts).
- Boot: [`src/game/boot.ts`](../../src/game/boot.ts), [`src/game/GameUiCoordinator.ts`](../../src/game/GameUiCoordinator.ts).
- Auth client: [`src/auth/client.ts`](../../src/auth/client.ts).
