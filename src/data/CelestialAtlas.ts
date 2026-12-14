import type { PlanetType, StarType } from "./StarMap";

export const TILE_WIDTH = 216;
export const TILE_HEIGHT = 122;

// The order here is also the filmstrip order. The width of each square crop
// includes room for rings, stellar prominences and compact-object jets.
export const planetCrops = {
  Grassland: 96, Gaseous: 118, Methane: 118, Martian: 96,
  Snowy: 96, Jungle: 96, Dusty: 96, Sandy: 96,
  Arid: 96, Marshy: 96, Tundra: 96, Barren: 96,
} satisfies Record<PlanetType, number>;

export const starCrops = {
  K: 96, G: 96, B: 96, A: 96, F: 96, M: 96, "M Red Giant": 96, "T Brown Dwarf": 96,
  "Neutron Star": 87, Pulsar: 90, "Black Hole": 107,
} satisfies Record<StarType, number>;

export const planetTiles = Object.keys(planetCrops) as PlanetType[];
export const starTiles = Object.keys(starCrops) as StarType[];
