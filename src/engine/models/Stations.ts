import { STARBASE_LEVEL_DEFINITIONS, STARBASE_LEVEL_ORDER, type StarbaseLevel } from "../../data/Starbase";
import { Pose, TAU, randomStream } from "../math";
import {
  Geometry, beacon, brass, bronze, carbon, ceramic, channel, coolGray, copper, drive, glass, hull,
  marking, paint, porcelain, recess, steel, v, whiteLight, windowLight,
} from "./Geometry";
import { type Assembly, type Detail, Kit } from "./Kit";

export interface Station extends Assembly {
  level: StarbaseLevel;
  detail: Detail;
  radius: number;
  berths: Pose[];
  hangars: Pose[];
  projectors: Pose[];
}

/** Shared command spindle. Each radial fin has a faceted white shell, a thin
 * gold reveal and an illuminated spine running inside the cutout. */
function spire(k:Kit,g:Geometry,level:number):void {
  const count=level===0?5:6;
  g.cylinder(0,.122,0,.776,1.108,hull,k.round,.652);
  g.cylinder(0,1.44,0,.52,1.731,carbon,k.round,.289);
  g.cylinder(0,2.658,0,.256,1.369,steel,k.round,.104);
  g.cylinder(0,3.396,0,.107,.541,brass,8,.036);
  g.cylinder(0,3.91,0,.031,.697,copper,6,.014);
  g.cylinder(0,-1.932,0,.146,3.549,carbon,k.round,.631);
  g.cylinder(0,-3.896,0,.054,1.824,steel,8,.167);
  g.cylinder(0,-4.897,0,.019,.878,brass,6,.058);
  g.box(0,4.259,0,.046,.069,.046,beacon);
  g.box(0,-5.332,0,.044,.064,.044,drive);
  for(let i=0;i<count;i++){
    const fin=g.yaw(TAU*i/count);
    const blades=fin.pitch(-Math.PI*.5);
    // In the rotated profile local +Z is station altitude.
    blades.hull([[.593,-.681,.284,.154],[.849,-.578,.267,.182],
      [1.476,-.418,.192,.134],[2.65,-.239,.111,.095],[2.887,-.162,.094,.069]],ceramic);
    blades.hull([[-3.717,-.153,.069,.046],[-2.995,-.242,.108,.086],
      [-1.359,-.443,.197,.133],[-.488,-.574,.286,.147]],coolGray);
    blades.hull([[2.611,-.201,.079,.062],[3.109,-.219,.076,.078],[3.68,-.182,.018,.021]],porcelain);
    if(!k.medium)continue;
    blades.hull([[-2.879,-.299,.101,.047],[-1.522,-.494,.147,.097],[-1.119,-.563,.144,.078]],ceramic);
    blades.hull([[.817,-.734,.153,.064],[1.381,-.528,.096,.056],[2.183,-.353,.04,.021]],porcelain);
    fin.beam([0,2.796,.259],[0,3.829,.19],.023,brass);
    fin.beam([0,3.818,.195],[0,4.03,.187],.012,brass);
    const gap=fin.yaw(Math.PI/count);
    gap.beam([0,.664,.558],[0,2.634,.213],.087,bronze);
    gap.beam([0,.718,.61],[0,2.281,.331],.037,windowLight);
    gap.beam([0,-3.612,.173],[0,-.483,.606],.039,copper);
    if(k.full){
      for(let j=0;j<16;j++){
        const low=j*.166;
        const lamp=gap.at(0,-3.376+low,.243+.141*low);
        lamp.box(0,0,0,.048,.095,.044,j%5===0?whiteLight:windowLight);
        if(j<13)gap.box(0,.844+.114*j,.583-.02*j,.114,.046,.066,bronze);
      }
      fin.at(0,1.011,.741).pitch(-.351).box(0,0,0,.233,.101,.048,paint);
      fin.box(0,3.799,.193,.025,.053,.025,beacon);
    }
  }
  g.cylinder(0,-.32,0,.78,.197,steel,k.round,.928);
  g.cylinder(0,.452,0,.67,.211,glass,k.round,.743);
  g.cylinder(0,.531,0,.751,.094,brass,k.round,.817);
  g.cylinder(0,.062,0,1.055,.279,carbon,k.round,1.014);
  g.cylinder(0,.242,0,1.031,.125,ceramic,k.round,.892);
  g.cylinder(0,-.146,0,.925,.144,coolGray,k.round,1.064);
  k.ringWindows(g.at(0,.049,0),1.055,k.round,2);
  if(k.medium){
    g.at(0,.193,0).ring(1.043,.051,.041,brass,k.round);
    g.at(0,-.416,0).ring(.755,.088,.071,paint,k.round);
    g.at(0,-.925,0).ring(.627,.067,.067,bronze,k.round);
    g.at(0,2.648,0).ring(.275,.067,.095,brass,k.round);
    g.at(0,3.382,0).ring(.09,.047,.034,whiteLight,k.round);
    if(level>1){
      g.cylinder(0,-.662,0,.796,.313,carbon,k.round,.844);
      k.ringWindows(g.at(0,-.662,0),.847,k.round,2);
      g.at(0,-.787,0).ring(.801,.143,.091,ceramic,k.round);
    }
  }

  // Counter-rotating traffic control gallery and signal beacons.
  const crown=new Geometry();
  crown.ring(.705,.145,.116,steel,k.round);
  for(let i=0;i<6;i++){
    const pod=crown.yaw(i*TAU/6).at(0,0,.711);
    pod.box(0,0,0,.201,.137,.24,i%2?copper:paint);
    pod.box(0,0,.139,.129,.054,.044,i%2?channel:windowLight);
  }
  k.joint(crown,"traffic-control",g.pose.move(0,.372,0),t=>new Pose().yaw(t*.084));
}

/** The inner and outer promenade decks share the same construction details.
 * A short open arc on the second tier leaves the original dock approaches clear. */
function promenade(k:Kit,g:Geometry,r:number,from:number,to:number,segments:number,wide:boolean):void {
  const w=wide?.826:.556;
  const n=segments*(k.full?3:k.medium?2:1);
  const a=(to-from)/segments;
  g.ring(r,w,.383,hull,n,from,to,carbon);
  g.at(0,.195,0).ring(r,w+.022,.122,ceramic,n,from,to,coolGray);
  g.at(0,-.199,0).ring(r,w-.016,.111,coolGray,n,from,to,steel);
  if(!k.medium)return;
  g.at(0,-.147,0).ring(r+w*.5,.047,.038,copper,n,from,to);
  g.at(0,.146,0).ring(r-w*.5,.047,.034,brass,n,from,to);
  g.at(0,.26,0).ring(r-w*.34,.066,.032,steel,n,from,to);
  for(let i=0;i<segments;i++){
    const start=from+a*i;
    const span=g.yaw(start+a*.5);
    const outer=span.at(0,0,r+w*.5+.026);
    const inner=span.at(0,0,r-w*.5-.006).yaw(Math.PI);
    const width=2*r*Math.tan(a*.5);
    // Thin faces instead of tiny solids on the hundreds of lit decks.
    for(const side of [outer,inner]){
      if(!k.full){
        side.box(0,0,0,width*.72,.041,.035,windowLight);
        continue;
      }
      for(let row=0;row<(wide?3:2);row++)for(let j=0;j<9;j++){
        const key=row*5+j*3+i*8;
        if(key%5===1)continue;
        const x=(j-4)*width*.094;
        const y=(row-(wide?1:.5))*.073;
        const l=width*(key%9===1?.018:.034);
        const z=side===inner?.01+x*x/(r*1.72):.006;
        side.face([v(x-l,y-.017,z),v(x+l,y-.017,z),v(x+l,y+.017,z),v(x-l,y+.017,z)],
          key%11===3?whiteLight:windowLight);
      }
    }
    const band=g.yaw(start).at(0,0,r);
    band.box(0,.002,0,.051,.519,w+.057,steel);
    if(i%5===0){
      band.box(0,.279,0,.192,.041,w*.89,paint);
      band.box(.163,.28,0,.075,.039,w*.89,paint);
      k.strip(band.at(0,-.021,w*.5+.038),.215,channel);
    }else if(k.full){
      span.at(0,.264,r+.058).box(0,0,0,width*.756,.053,w*.526,i%4?ceramic:porcelain,.018);
      if(i%3===0)k.aerial(span.at(0,.271,r+.16),.287,whiteLight);
    }
  }
}

function spoke(k:Kit,g:Geometry,r:number,fat:boolean):void {
  const w=fat?.713:.426;
  const length=r-.731;
  const span=g.at(0,0,r-length*.5);
  k.girder(span,w,.359,length,k.full?Math.ceil(length*2.9):5,bronze);
  span.box(0,.219,0,w+.142,.129,length,ceramic,.05);
  span.box(0,-.213,0,w+.109,.157,length,steel,.052);
  if(!k.medium)return;
  span.box(0,.268,0,w*.533,.054,length,hull);
  for(let i=0;i<Math.floor(length);i++){
    const section=g.at(0,0,1.25+i);
    section.box(0,.304,0,w*.611,.08,.712,coolGray,.031);
    section.box(0,.347,0,w*.374,.027,.461,i%2===0?ceramic:paint);
    for(const s of [-1,1])k.strip(section.at(s*(w*.5+.025),0,0).yaw(s*Math.PI*.5),.681,windowLight);
  }
}

function berth(k:Kit,g:Geometry,large:boolean):void {
  g.box(0,0,0,1.259,.854,1.392,hull,.149);
  g.box(0,.324,0,1.316,.337,1.459,ceramic,.104);
  g.box(0,-.346,0,1.298,.247,1.363,coolGray,.078);
  g.box(0,.458,0,.766,.135,.937,steel,.049);
  if(!k.medium)return;
  for(const s of [-1,1]){
    k.windows(g.at(s*.641,.017,-.048).yaw(s*Math.PI*.5),.851,2);
    g.box(.491*s,.471,0,.149,.061,1.05,paint);
    k.aerial(g.at(.459*s,.503,-.446),.531+s*.221);
    g.box(.413*s,-.463,.116,.237,.194,.62,bronze,.036);
    g.box(.436*s,-.566,.301,.104,.027,.133,drive);
  }
  k.windows(g.at(0,.023,-.71).yaw(Math.PI),.971,2);
  if(!large){
    k.radiator(g.at(0,-.046,.721),.864,.563,9);
    k.strip(g.at(0,.361,.733),.864,whiteLight);
  }
  if(k.full){
    for(let i=0;i<4;i++)g.box(0,.538,-.248+i*.157,.571,.091,.093,i===3?marking:steel);
  }
}

/** A carrier-size open docking trench, left clear down the centre. */
function deepPort(k:Kit,g:Geometry):void {
  g.box(0,-.583,1.287,1.936,.278,3.896,steel,.112);
  g.box(0,-.456,1.964,1.032,.065,3.141,carbon);
  g.box(0,-.379,2.093,.393,.032,2.93,steel);
  g.box(0,.364,1.109,1.677,.231,2.163,ceramic,.083);
  g.box(0,.027,.718,1.219,.779,.147,recess);
  k.strip(g.at(0,.023,.803),.918,drive);
  for(const s of [-1,1]){
    const pod=g.at(s*.782,0,0);
    pod.hull([[-.963,-.004,.378,.451],[.324,-.076,.55,.644],[1.959,-.122,.472,.595],
      [3.318,-.117,.278,.322]],hull);
    pod.hull([[-.906,.365,.309,.14],[.394,.389,.518,.263],[1.923,.358,.468,.206],[3.471,.049,.223,.139]],porcelain);
    pod.hull([[1.611,-.523,.463,.245],[2.454,-.459,.379,.189],[3.363,-.384,.273,.113]],coolGray);
    if(k.medium){
      k.radiator(pod.at(s*.542,-.037,1.328).yaw(s*Math.PI*.5),1.984,.809,19);
      k.windows(pod.at(s*.443,-.074,2.571).yaw(s*1.432),.791,2);
      pod.box(0,.64,.657,.255,.047,1.296,paint);
      k.aerial(pod.at(0,.662,.438),.854);
      k.aerial(pod.at(s*.189,.569,.197),1.073);
      k.strip(pod.at(0,.029,3.479),.398);
      for(let j=0;j<10;j++)g.box(s*.36,-.384,1.12+j*.254,.052,.069,.144,j%2?marking:windowLight);
      g.box(.413*s,.241,1.611,.045,.086,1.119,drive);
    }
  }
}

export function createStation(level:StarbaseLevel,detail:Detail):Station {
  const index=STARBASE_LEVEL_ORDER.indexOf(level);
  const k=new Kit(level+"-"+detail,detail);
  const g=k.g;
  const hubScale=[1,1.08,1.216,1.623][index];
  spire(k,g.scale(hubScale),index);
  const ring=[2.342,4.02,5.451,7.218][index];
  const count=STARBASE_LEVEL_DEFINITIONS[level].buildingSlots;
  const berths:Pose[]=[];
  const hangars:Pose[]=[];
  const projectors:Pose[]=[];
  const gap=.934;
  if(index===1)promenade(k,g,ring,gap,TAU-gap,25,false);
  if(index===2)promenade(k,g,ring,0,TAU,36,true);
  if(index===3){
    promenade(k,g.at(0,.669,0),ring,0,TAU,54,true);
    promenade(k,g.at(0,-.966,0),ring-.123,0,TAU,54,false);
  }
  for(let i=0;i<count;i++){
    const a=index===0?Math.PI*.5+i*Math.PI:index===1?gap+i*(TAU-2*gap)/3:i*TAU/count;
    const arm=g.yaw(a);
    const isPort=index===3&&i%3===0;
    const h=index===3?.669:0;
    const end=arm.at(0,h,ring);
    if(index===0||index===2||isPort||index===1&&(i===0||i===3)){
      spoke(k,arm.at(0,h,0),ring,isPort);
    }
    if(index===3){
      if(i%3===1)spoke(k,arm.at(0,-.966,0),ring-.125,false);
      arm.box(0,-.121,ring-.046,1.178,2.491,1.189,hull,.179);
      arm.box(0,-1.01,ring-.072,1.312,.619,1.351,ceramic,.153);
      arm.box(0,-.461,ring+.541,.423,.765,.166,paint,.067);
      if(k.medium)k.windows(arm.at(0,-.871,ring+.64),.794,2);
    }
    const scale=index===3?1.18:index===2?1.036:1;
    berth(k,end.scale(scale),isPort);
    berths.push(end.pose.move(0,.532*scale,0).scaled(scale));
    if(isPort){
      deepPort(k,end);
      hangars.push(end.pose.move(0,-.211,3.153));
    }else hangars.push(end.pose.move(0,0,.936));
  }
  const slots=STARBASE_LEVEL_DEFINITIONS[level].combat.weaponMounts.length;
  for(let i=0;i<slots;i++){
    // Keep projector seats off the building pads at every tier.
    const extra=i>=count;
    const a=index<2?TAU*(i+.5)/slots:TAU*((i%count)+(extra?.718:i<slots-count?.282:.5))/count;
    if(index<2){
      const shoe=g.yaw(a).scale(hubScale).at(0,-.211,1.045);
      shoe.box(0,0,0,.371,.211,.429,steel,.037);
      projectors.push(shoe.pose.move(0,.094,.041).scaled(.326));
    }else{
      const shoe=g.yaw(a).at(0,index===3?.951:.281,ring);
      shoe.box(0,0,0,.746,.091,.706,steel,.043);
      projectors.push(shoe.pose.move(0,.042,0).scaled(.611));
    }
  }
  if(index===3&&k.medium){
    const rng=randomStream(1995);
    for(let i=0;i<36;i++){
      if(i%4===0)continue;
      const city=g.yaw(i*TAU/36).at(0,1.016,ring-.179);
      for(let j=-1;j<2;j++){
        const h=.173+rng()*.437;
        const block=city.at(.239*j,h*.5,0);
        block.box(0,0,0,.208,h,.283,rng()>.57?ceramic:steel,.031);
        if(k.full){
          block.box(0,h*.311,.144,.146,.039,.017,windowLight);
          block.box(0,-h*.051,.144,.104,.028,.017,channel);
        }
      }
    }
  }
  return {...k.finish(),level,detail,berths,hangars,projectors,radius:[5.43,5.8,6.53,10.847][index]};
}
