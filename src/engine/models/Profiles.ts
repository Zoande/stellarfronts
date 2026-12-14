import type { StarbaseShipKind } from "../../data/Starbase";
import { ceramic, coolGray, copper, Geometry, glass, hull, paint, porcelain, steel } from "./Geometry";
import type { Assembly } from "./Kit";

// Below about twenty pixels across, the two halves of a bevel can sample
// different pixels on successive frames. Use broad faces and a few strong
// material breaks. Even at this scale the split bow, open gantry and habitat
// rings need real depth as the camera passes over and behind a formation.
const profiles:Record<StarbaseShipKind,(g:Geometry)=>void>={
  corvette(g){
    g.hull([[-4,0,.7,.42],[-2,0,1.39,.61],[.5,0,1.16,.44],[4.99,-.04,.1,.09]],ceramic);
    g.box(0,.61,-1.7,.85,.39,1.83,glass);
    for(const s of [-1,1]){
      g.plate([[.64*s,2.4],[3.57*s,-3.22],[1.55*s,-2.61],[.82*s,-1.1]],-.23,.16,ceramic,0,steel);
      g.plate([[s*.75,.45],[s*1.86,-1.77],[s*1.73,-4.21],[s*.75,-4.21]],-.58,.52,coolGray,0,hull);
      g.box(s*1.38,.67,-3.16,.25,1.1,1.37,paint);
    }
  },
  destroyer(g){
    g.plate([[-1.42,-4.46],[1.42,-4.46],[2.19,-3.56],[1.99,.09],[.97,1.64],[-.97,1.64],[-1.99,.09],[-2.19,-3.56]],
      -.57,.41,steel,0,hull);
    g.box(0,.66,-2.12,1.46,1.14,2.4,ceramic);
    for(const s of [-1,1]){
      g.plate([[.67*s,-3.86],[2.12*s,-3.49],[1.68*s,.85],[.82*s,5.08],[.48*s,5.08]],
        -.41,.54,ceramic,0,coolGray);
      g.beam([s*.72,.57,4.87],[s*1.17,.57,.45],.29,paint,.06);
    }
  },
  cruiser(g){
    g.hull([[-4.22,0,.96,.58],[-2,0,1.67,.8],[4.82,-.1,.38,.16]],ceramic);
    g.box(0,1,-1.88,1.43,.88,1.6,coolGray);
    for(const s of [-1,1]){
      g.plate([[.27*s,4.15],[1.19*s,3.72],[3.41*s,1.64],[4.28*s,-1.98],[3.8*s,-2.61],[.38*s,-3.66]],
        -.48,.45,ceramic,0,hull);
      g.box(1.95*s,0,-2.12,1.46,1.49,3.22,ceramic);
      g.beam([.38*s,.51,3.94],[3.52*s,.51,-1.92],.29,paint,.14);
    }
  },
  battleship(g){
    g.hull([[-5.37,0,1.55,.76],[-3.14,0,2.39,1],[1.46,0,1.94,.76],[5.71,-.07,.6,.35]],steel);
    g.box(0,1.06,-2.38,1.64,1.24,2.93,ceramic);
    g.plate([[-1.33,.16],[1.33,.16],[1.08,4.58],[.59,5.41],[-.59,5.41],[-1.08,4.58]],-.17,.9,porcelain,0,coolGray);
    for(const s of [-1,1]){
      g.plate([[1.21*s,-4.94],[2.37*s,-4.36],[2.49*s,.32],[.96*s,4.42],[.72*s,2.51]],-.83,.85,ceramic,0,steel);
      g.box(1.72*s,.92,-2.08,1.45,.21,1.03,paint);
    }
  },
  defensePlatform(g){
    g.cylinder(0,-.52,0,1.04,2.62,steel,8,2.05);
    g.cylinder(0,.77,0,1.68,.42,paint,8);
    for(let i=0;i<4;i++){
      g.yaw(i*Math.PI*.5).plate([[-.87,1.24],[.87,1.24],[1.32,2.68],[.62,4.44],[-.62,4.44],[-1.32,2.68]],
        -.62,.72,ceramic,0,coolGray);
    }
  },
  scienceShip(g){
    g.hull([[-4.28,0,.64,.59],[2,0,.5,.5],[4.84,0,.1,.14]],ceramic);
    g.box(0,.93,-.1,.49,1.83,.56,paint);
    g.at(0,1.73,-.11).pitch(.87).cylinder(0,0,0,.4,.66,porcelain,8,1.39);
    g.box(0,0,-2.77,5.23,.25,.32,copper);
    for(const s of [-1,1])g.box(s*2.62,0,-2.88,.18,.24,4.86,ceramic);
  },
  armyShip(g){
    g.plate([[-2.11,-4.84],[2.11,-4.84],[2.55,-3],[2.55,2.74],[1.1,4.42],[-1.1,4.42],[-2.55,2.74],[-2.55,-3]],
      -.94,.88,ceramic,0,coolGray);
    g.box(0,1.31,-1.61,1.79,1.16,1.95,steel);
    for(const s of [-1,1])g.box(s*1.27,.91,-.6,.41,.19,7.47,paint);
  },
  constructionShip(g){
    g.box(0,0,-2.99,4.88,1.89,3.51,ceramic);
    g.box(0,1,-2.56,1.29,.98,1.87,paint);
    for(const s of [-1,1]){
      g.box(1.96*s,0,1.05,.74,.77,5.49,copper);
      g.box(1.96*s,0,3.82,1.11,1.29,.8,hull);
      g.beam([1.98*s,0,3.92],[1.34*s,0,4.88],.43,porcelain);
    }
  },
  colonizationShip(g){
    g.hull([[-4.74,0,1.37,.81],[-3.06,0,1.24,.92],[0,0,.51,.5],[3.3,0,.82,.83],[5.09,0,.19,.16]],ceramic);
    for(const s of [-1,1]){
      const ring=g.at(0,0,s*1.436-.113).pitch(Math.PI*.5);
      ring.ring(2.12,.52,.73,ceramic,8,0,2*Math.PI,coolGray);
      ring.box(0,0,0,4.03,.39,.39,paint);
    }
  },
};

export function distantHull(kind:StarbaseShipKind,reference?:Assembly):Assembly {
  const g=new Geometry();
  profiles[kind](g);
  const body=g.finish(kind+"-distant");
  // Retain the reference bounding sphere and port anchors, so that the
  // sprite positions, trails and scale remain stationary across the swap.
  if(reference)body.radius=reference.body.radius;
  return {body,ports:reference?.ports??[],moving:[]};
}
