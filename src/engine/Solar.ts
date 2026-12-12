import { STAR_TYPES, type StarData } from "../data/StarMap";

/** Respect the orbit spacing reserved for each class by the simulation. */
export function solarRadius(star:Pick<StarData,"type">):number {
  const config=STAR_TYPES[star.type];
  switch(config.kind){
    case "red-giant":return 6.05;
    case "pulsar":return .83;
    case "neutron-star":return .72;
    case "black-hole":return 1.32;
    case "brown-dwarf":return config.systemDiameter*.5;
    default:return config.systemDiameter*.575;
  }
}
