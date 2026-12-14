import { buildHyperlaneAdjacency, buildHyperlanePairs } from "./Hyperlanes";
import { GALAXY_MAP } from "./GalaxyMap";
import type { GalaxyMapConfig } from "./GalaxyMap";
import type { StarData } from "./StarMap";
import type { FlagDesign } from "../flags/flagTypes";
import type { SpeciesId } from "./Species";

export const FACTION_COUNT = 15;
export const FOG_OF_WAR_MAX_JUMPS = 3;

export type GalaxyPerspective =
  | { mode: "observer" }
  | { mode: "faction"; factionId: number };

export interface FactionInfo {
  id: number;
  name: string;
  color: [number, number, number];
  homeStarId: number;
  flagDesign?: FlagDesign | null;
  foundingSpeciesId?: SpeciesId;
}

const FACTION_COLOR_BANK: Array<[number, number, number]> = [
  [112, 184, 255],
  [255, 156, 92],
  [126, 220, 156],
  [206, 142, 255],
  [255, 216, 102],
  [255, 112, 145],
  [98, 214, 220],
  [180, 220, 104],
  [255, 132, 214],
  [157, 167, 255],
  [230, 177, 95],
  [121, 215, 132],
  [119, 188, 161],
  [178, 187, 107],
  [206, 125, 164],
];

function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pickFactionPalette(factionCount: number, rng: () => number): Array<[number, number, number]> {
  const available = FACTION_COLOR_BANK.slice();
  for (let i = available.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const temp = available[i];
    available[i] = available[j];
    available[j] = temp;
  }

  const palette: Array<[number, number, number]> = [];
  for (let i = 0; i < factionCount; i++) {
    const [r, g, b] = available[i % available.length];
    const jitter = (rng() - 0.5) * 0.07;
    palette.push([
      clamp(r / 255 + jitter, 0.08, 1),
      clamp(g / 255 + jitter, 0.08, 1),
      clamp(b / 255 + jitter, 0.08, 1),
    ]);
  }
  return palette;
}

function selectFactionHomeStarIds(
  stars: StarData[],
  factionCount: number,
  mapWidth: number,
  mapHeight: number,
  rng: () => number,
): number[] {
  const targetCount = Math.max(0, Math.min(factionCount, stars.length));
  if (targetCount === 0) return [];

  const homeStarIds: number[] = [];
  const used = new Set<number>();

  for (let i = 0; i < targetCount; i++) {
    const startX = (rng() - 0.5) * mapWidth;
    const startZ = (rng() - 0.5) * mapHeight;
    let bestIndex = -1;
    let bestDistanceSq = Number.POSITIVE_INFINITY;

    for (let starIndex = 0; starIndex < stars.length; starIndex++) {
      if (used.has(starIndex)) continue;
      const dx = stars[starIndex].x - startX;
      const dz = stars[starIndex].z - startZ;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        bestIndex = starIndex;
      }
    }

    if (bestIndex >= 0) {
      used.add(bestIndex);
      homeStarIds.push(bestIndex);
    }
  }

  if (homeStarIds.length < targetCount) {
    for (let starIndex = 0; starIndex < stars.length && homeStarIds.length < targetCount; starIndex++) {
      if (used.has(starIndex)) continue;
      used.add(starIndex);
      homeStarIds.push(starIndex);
    }
  }

  return homeStarIds;
}

/** Preserve the seeded regions where practical. On the initial lane graph
 * prefer room to explore before meeting another capital, and at least one
 * plausible colony site. No star, lane or planet is added to meet a quota. */
export function spaceHomeSystems(
  stars: StarData[], origins: number[], adjacency: number[][], seed: number,
): number[] {
  const local = adjacency.map((neighbors, home) => {
    const withinTwo = new Set([home, ...neighbors]);
    for (const neighbor of neighbors) for (const other of adjacency[neighbor]) withinTwo.add(other);
    // Look for ordinary worlds suitable for a range of founding species.
    // Avoid selecting for a specific species or hidden rare bonuses.
    const sites = [...withinTwo].filter((id) =>
      stars[id].system.planets.some((p) => !p.isHabited && (p.objectDetails.habitability ?? 0) >= 60));
    return { withinTwo, sites };
  });
  const sequence = origins.map((_, index) => index);
  const random = mulberry32(seed ^ 0x9a6d3e51);
  for (let i = sequence.length - 1; i > 0; i--) {
    const swap = Math.floor(random() * (i + 1));
    [sequence[i], sequence[swap]] = [sequence[swap], sequence[i]];
  }
  const chosen = new Set<number>();
  const homes = [...origins];
  for (const seat of sequence) {
    const origin = stars[origins[seat]];
    let best = -1, bestScore = -1, closest = Infinity;
    for (const star of stars) {
      const id = star.id;
      if (chosen.has(id)) continue;
      const { withinTwo, sites } = local[id];
      const gap = adjacency[id].some((n) => chosen.has(n)) ? 1
        : [...withinTwo].some((n) => chosen.has(n)) ? 2 : 3;
      // Dense maps may need closer starts. Never prefer an adjacent
      // rival just because its neighborhood contains a better planet.
      const score = gap * 2 + Number(sites.some((n) => !chosen.has(n)));
      const distance = (star.x - origin.x) ** 2 + (star.z - origin.z) ** 2;
      if (score > bestScore || (score === bestScore && distance < closest)) {
        best = id;
        bestScore = score;
        closest = distance;
      }
    }
    homes[seat] = best;
    chosen.add(best);
  }
  return homes;
}

export function buildFactions(
  stars: StarData[],
  config: Pick<GalaxyMapConfig, "width" | "height" | "seed"> & Partial<Pick<GalaxyMapConfig, "shape">> = GALAXY_MAP,
  factionCount = FACTION_COUNT,
  lanes = buildHyperlanePairs(stars, config.width, config.height, config.shape ?? GALAXY_MAP.shape, config.seed),
): FactionInfo[] {
  const rng = mulberry32(config.seed ^ 0x43a7f12d);
  const regions = selectFactionHomeStarIds(
    stars,
    factionCount,
    config.width,
    config.height,
    rng,
  );
  const homeStarIds = spaceHomeSystems(stars, regions, buildHyperlaneAdjacency(lanes, stars.length), config.seed);
  const palette = pickFactionPalette(homeStarIds.length, rng);

  return homeStarIds.map((homeStarId, id) => ({
    id,
    name: `Color ${id + 1}`,
    color: palette[id],
    homeStarId,
  }));
}

export function buildHomeSystemOwnership(stars: StarData[], factions: FactionInfo[]): number[] {
  const ownerByStar = new Array<number>(stars.length).fill(-1);
  for (const faction of factions) {
    if (faction.homeStarId < 0 || faction.homeStarId >= stars.length) continue;
    ownerByStar[faction.homeStarId] = faction.id;
  }
  return ownerByStar;
}

export function computeVisibleStarIds(
  adjacency: number[][],
  homeStarId: number,
  maxJumps = FOG_OF_WAR_MAX_JUMPS,
  nebulaStarIds?: Set<number>,
): Set<number> {
  const visible = new Set<number>();
  if (homeStarId < 0 || homeStarId >= adjacency.length) return visible;

  // The occupied system itself is always seen. Nebulas scatter sensors, so a
  // unit sitting inside one sees only its own system (no propagation out), and
  // coverage from outside never enters or passes through a nebula system.
  visible.add(homeStarId);
  if (nebulaStarIds?.has(homeStarId)) return visible;

  const queue: Array<{ starId: number; jumps: number }> = [{ starId: homeStarId, jumps: 0 }];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++];
    if (current.jumps >= maxJumps) continue;

    const neighbors = adjacency[current.starId] ?? [];
    for (const neighborId of neighbors) {
      if (neighborId < 0 || neighborId >= adjacency.length) continue;
      if (visible.has(neighborId)) continue;
      // A nebula system can only be seen by physically occupying it, so it is
      // never revealed via propagation and never relays coverage onward.
      if (nebulaStarIds?.has(neighborId)) continue;
      visible.add(neighborId);
      queue.push({ starId: neighborId, jumps: current.jumps + 1 });
    }
  }

  return visible;
}

export function getPerspectiveVisibleStarIds(
  perspective: GalaxyPerspective,
  factions: FactionInfo[],
  adjacency: number[][],
  maxJumps = FOG_OF_WAR_MAX_JUMPS,
  nebulaStarIds?: Set<number>,
): Set<number> | null {
  if (perspective.mode === "observer") return null;

  const faction = factions.find((f) => f.id === perspective.factionId);
  if (!faction) return new Set<number>();
  return computeVisibleStarIds(adjacency, faction.homeStarId, maxJumps, nebulaStarIds);
}

export function colorToCss(color: [number, number, number]): string {
  const r = Math.round(clamp(color[0], 0, 1) * 255);
  const g = Math.round(clamp(color[1], 0, 1) * 255);
  const b = Math.round(clamp(color[2], 0, 1) * 255);
  return `rgb(${r}, ${g}, ${b})`;
}
