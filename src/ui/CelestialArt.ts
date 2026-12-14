import { planetCrops, planetTiles, starCrops, starTiles, TILE_HEIGHT, TILE_WIDTH } from "../data/CelestialAtlas";

type Kind = "planet" | "star";
interface CelestialArt {
  portrait: string;
  panorama: string;
  city?: string;
}

function portrait(strip: string, count: number, index: number, crop: number): string {
  const size = count * TILE_WIDTH;
  const x = ((index + .5) * TILE_WIDTH - crop / 2) / (size - crop);
  // CSS background-position measures the remaining space after sizing.
  return `background-image:url(/observatory/${strip}.webp);`
    + `background-size:${size / crop * 100}% ${TILE_HEIGHT / crop * 100}%;`
    + `background-position:${x * 100}% 50%;background-repeat:no-repeat`;
}

// Build a fixed lookup once. Neither names nor URLs from a server payload
// are interpolated into a style, and all rows share the same two strips.
const images: Record<Kind, Map<string, CelestialArt>> = {
  planet: new Map(planetTiles.map((type, i) => {
    const file = type === "Marshy" ? "Marsh" : type;
    const base = `/textures/planet-banners/${file}_banner`;
    return [type, {
      portrait: portrait("planets", planetTiles.length, i, planetCrops[type]),
      panorama: base + ".webp",
      city: type === "Barren" || type === "Gaseous" ? undefined : base + "_city.webp",
    }];
  })),
  star: new Map(starTiles.map((type, i) => [type, {
    portrait: portrait("stars", starTiles.length, i, starCrops[type]),
    panorama: `/textures/planet-banners/Star_${type.replaceAll(" ", "_")}_banner.webp`,
  }])),
};

export function celestialArt(kind: Kind, type: string, inhabited = false): { portrait: string; banner: string } {
  const art = images[kind].get(type);
  if (!art) return { portrait: "", banner: "" };
  return { portrait: art.portrait, banner: inhabited && art.city ? art.city : art.panorama };
}
