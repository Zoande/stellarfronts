import type { StarbaseBuildingKind } from "../../data/Starbase";
import { Pose, TAU } from "../math";
import {
  Geometry, alloy, beacon, brass, bronze, carbon, ceramic, channel, coolGray, copper, drive, glass, hull,
  marking, paint, porcelain, recess, steel, whiteLight, windowLight,
} from "./Geometry";
import { type Assembly, type Detail, Kit } from "./Kit";
import { reflector } from "./Civilian";

const photovoltaic=alloy([.024,.061,.215],.61,.12);
const verdant=alloy([.031,.446,.168],.54,.411);
const arc=alloy([.203,.583,1],.21,3.8);

function antenna(k:Kit,g:Geometry):void {
  g.cylinder(0,.229,0,.311,.342,steel,k.round,.176);
  g.cylinder(0,.362,0,.209,.118,ceramic,k.round);
  const control=new Geometry();
  reflector(k,control.scale(.642));
  k.joint(control,"listening-dish",new Pose().move(0,.551,0),t=>new Pose().yaw(.611+Math.sin(.19*t)*1.8).pitch(.883));
  for(const s of [-1,1])k.aerial(g.at(.384*s,.141,.201),.771+s*.296);
}

function shipyard(k:Kit,g:Geometry):void {
  g.box(0,.197,.643,.878,.177,2.495,steel,.052);
  g.box(0,.288,.841,.659,.034,1.907,recess);
  for(const s of [-1,1]){
    g.box(.432*s,.674,.577,.112,.147,2.375,ceramic,.035);
    k.girder(g.at(.432*s,.41,.553),.12,.191,2.319,7,copper);
    for(let i=0;i<4;i++){
      const grip=g.at(.431*s,.441,i*.53-.206);
      grip.box(0,0,0,.136,.66,.149,steel,.046);
      grip.box(-.082*s,.301,0,.247,.111,.149,marking);
      grip.box(-.189*s,.26,0,.053,.077,.071,drive);
    }
    g.box(.461*s,.644,1.756,.101,.101,.068,beacon);
  }
  g.box(0,.422,-.411,.83,.493,.234,hull,.076);
  k.windows(g.at(0,.493,-.291),.593);
  k.aerial(g.at(.216,.617,-.414),.613);
}

function solar(k:Kit,g:Geometry):void {
  g.cylinder(0,.356,0,.168,.774,steel,k.round,.121);
  const panels=new Geometry();
  panels.box(0,0,0,2.768,.073,.077,copper);
  for(const s of [-1,1]){
    const cell=panels.at(s*.841,0,0);
    cell.box(0,0,0,1.247,.061,1.019,brass);
    const cols=k.medium?5:1,rows=k.medium?4:1;
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
      const x=((i+.5)/cols-.5)*1.243;
      const z=((j+.5)/rows-.5)*1.016;
      cell.box(x,0,z,1.219/cols-.018,.094,.991/rows-.016,photovoltaic);
      if(k.full)cell.box(x,.049,z,.006,.003,.218,coolGray);
    }
  }
  k.joint(panels,"solar-wings",new Pose().move(0,.743,0),t=>new Pose().pitch(.44+Math.sin(.137*t)*.397));
}

function greenhouse(k:Kit,g:Geometry):void {
  for(const s of [-1,1]){
    const pod=g.at(s*.235,.144,0);
    pod.ellipsoid(0,.112,0,.231,.352,.451,verdant,k.round,8);
    pod.box(0,.012,0,.496,.244,1.024,ceramic,.098);
    for(let i=-1;i<=1;i++){
      pod.at(0,.149,i*.199).pitch(Math.PI*.5).ring(.214,.027,.039,i===0?porcelain:brass,k.round);
      pod.box(0,.434,i*.11,.027,.025,.165,whiteLight);
    }
    k.strip(pod.at(0,.019,.516),.431,windowLight);
  }
  g.box(0,.391,-.287,.081,.508,.113,steel);
  g.box(0,.664,-.287,.711,.082,.117,paint);
}

function foundry(k:Kit,g:Geometry):void {
  g.cylinder(0,.277,0,.391,.321,carbon,k.round,.443);
  g.cylinder(0,.489,0,.401,.117,brass,k.round,.359);
  g.cylinder(0,.549,0,.263,.054,windowLight,k.round);
  g.at(0,.563,0).ring(.209,.037,.036,bronze,k.round);
  for(let i=0;i<3;i++){
    const tower=g.yaw(i*TAU/3).at(0,.283,.397);
    tower.box(0,.203,0,.191,.751,.263,copper,.051);
    tower.box(0,.524,-.096,.163,.161,.392,coolGray,.031);
    tower.box(0,.472,-.293,.106,.08,.092,arc);
    k.radiator(tower.at(0,.251,.123),.191,.451,3);
  }
}

function assemblyDock(k:Kit,g:Geometry):void {
  for(const s of [-1,1]){
    g.box(s*.36,.341,.346,.228,.516,1.627,coolGray,.071);
    g.box(s*.36,.54,.367,.274,.197,1.711,marking,.041);
    k.radiator(g.at(s*.502,.291,.363).yaw(s*Math.PI*.5),1.295,.285,10);
    k.strip(g.at(s*.361,.44,1.173),.251,whiteLight);
  }
  const crane=new Geometry();
  crane.box(0,0,0,1.204,.166,.318,ceramic,.061);
  crane.box(0,-.112,0,.291,.273,.312,hull,.057);
  crane.box(0,-.262,0,.217,.022,.197,arc);
  k.joint(crane,"gantry",new Pose().move(0,.697,.414),t=>new Pose().move(0,0,.641*Math.sin(t*.583)));
}

function research(k:Kit,g:Geometry):void {
  g.ellipsoid(0,.334,0,.349,.34,.349,glass,k.round,10);
  g.cylinder(0,.214,0,.399,.156,ceramic,k.round,.399);
  g.cylinder(0,.557,0,.316,.076,channel,k.round,.26);
  for(let i=0;i<3;i++){
    const orbit=new Geometry();
    orbit.ring(.469+i*.069,.042,.044,i===0?drive:i===1?brass:porcelain,k.round);
    orbit.box(0,0,.47+i*.069,.093,.092,.094,whiteLight);
    k.joint(orbit,"accelerator-"+i,new Pose().move(0,.537,0),t=>
      new Pose().yaw(t*.417+i*TAU/3).roll(.491+i*.211));
  }
}

function depot(k:Kit,g:Geometry):void {
  for(let m=-1;m<=1;m++)for(let j=0;j<2;j++){
    const pod=g.at(.344*m,.287+j*.338,0);
    pod.box(0,0,0,.32,.308,.947,(m+j)%3===0?paint:ceramic,.049);
    pod.box(0,0,.484,.22,.212,.063,steel,.021);
    pod.box(0,-.021,.524,.116,.044,.032,windowLight);
    for(const s of [-1,1])pod.box(0,0,.336*s,.33,.323,.064,bronze,.013);
  }
}

function harvester(k:Kit,g:Geometry):void {
  g.box(0,.308,0,.771,.426,.731,hull,.111);
  const auger=new Geometry();
  auger.ring(.367,.151,.182,copper,k.round);
  auger.cylinder(0,0,0,.228,.26,carbon,k.round);
  auger.cylinder(0,.132,0,.189,.019,drive,k.round);
  for(let i=0;i<7;i++)auger.yaw(i*TAU/7).box(0,.087,.367,.124,.236,.227,marking,.033);
  k.joint(auger,"extractor",new Pose().move(0,.539,.256).pitch(.987),t=>new Pose().yaw(-t*.723));
  for(const s of [-1,1]){
    g.cylinder(s*.44,.361,-.261,.139,.574,brass,8);
    g.cylinder(s*.44,.628,-.261,.15,.074,steel,8);
    k.aerial(g.at(.441*s,.643,-.264),.314);
  }
}

const FACILITIES: Record<StarbaseBuildingKind,(kit:Kit,g:Geometry)=>void>={
  listeningStation:antenna, shipyard, solarArray:solar, hydroponicsBay:greenhouse,
  orbitalFabricator:foundry, alloyAssemblyDock:assemblyDock, researchAnnex:research,
  logisticsDepot:depot, mineralHarvester:harvester,
};

export function createFacility(kind:StarbaseBuildingKind,detail:Detail):Assembly {
  const k=new Kit(kind+"-"+detail,detail);
  k.g.box(0,.047,0,1.039,.212,1.097,hull,.061);
  k.g.box(0,.111,0,.955,.127,1.031,ceramic,.037);
  FACILITIES[kind](k,k.g);
  return k.finish();
}
