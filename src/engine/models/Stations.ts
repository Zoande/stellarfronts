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
  k.joint(crown,"traffic-control",g.pose.move(0,.372,0),["spin",.084]);
  if(level===3)skyLobby(k,g);
}

/** A second, slowly turning observation deck above the long freight
 * bridges. The warm outer ribbon rotates independently of the spindle. */
function skyLobby(k:Kit,g:Geometry):void {
  const lobby=new Geometry();
  const segments=k.round*2;
  lobby.ring(1.09,.252,.131,glass,segments);
  lobby.at(0,.075,0).ring(1.092,.279,.056,ceramic,segments);
  lobby.at(0,-.071,0).ring(1.113,.296,.057,brass,segments);
  if(k.medium){
    lobby.at(0,-.091,0).ring(1.11,.223,.071,steel,segments);
    for(let i=0;i<segments;i++){
      const window=lobby.yaw(i*TAU/segments);
      window.box(0,0,1.215,.107,.041,.018,i%7?windowLight:channel);
      if(i%4===0)window.box(0,0,1.231,.043,.178,.044,copper);
    }
  }
  for(let i=0;i<3;i++){
    const arm=lobby.yaw(i*TAU/3);
    arm.hull([[.423,-.039,.241,.077],[.864,-.016,.138,.059],[1.283,.028,.074,.109]],steel);
    if(k.medium){
      arm.box(0,.044,.809,.108,.053,.624,porcelain,.018);
      arm.box(0,.134,1.163,.169,.073,.261,paint,.029);
      arm.box(0,.068,1.293,.062,.022,.03,whiteLight);
    }
  }
  k.joint(lobby,"observation-deck",g.pose.move(0,1.172,0),["spin",-.057]);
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
      // Layer the sloped harbour roof over an exposed approach channel.
      const approach=pod.at(0,.39,2.658).pitch(.267);
      approach.box(0,0,0,.342,.119,1.42,steel,.047);
      approach.box(0,.061,-.018,.23,.033,1.34,carbon);
      for(let j=0;j<4;j++){
        approach.box(0,.079,.419-.249*j,.124,.019,.072,j===0?whiteLight:channel);
      }
      approach.box(.204*s,.048,-.238,.066,.032,1.269,brass);
      if(k.full){
        k.vent(pod.at(.018,.627,1.548).pitch(.075),.433,.444,5);
        k.viewport(pod.at(.287*s,.103,3.051).yaw(1.393*s),.369);
        for(let i=0;i<3;i++){
          pod.box(0,.64,-.16-i*.123,.292,.039,.071,i===0?marking:steel);
          g.box(.371*s,-.243,2.127+i*.449,.048,.077,.219,brass);
        }
      }
    }
  }
}

/** Cantilever a district inboard of the promenade. This keeps the upper
 * deck clear for the equipment pads and the sweep of the solar wings. */
function district(k:Kit,g:Geometry,height:number,side:number):void {
  g.hull([[-.321,.095,.349,.167],[.169,.007,.409,.257],[.841,.012,.27,.15]],hull);
  g.box(0,.238,-.014,.731,.121,.579,ceramic,.04);
  const tower=g.at(0,.273,-.039);
  tower.pitch(-Math.PI*.5).hull([
    [0,0,.177,.231],[height*.7,0,.177,.231],[height,-.046,.102,.136],
  ],glass,[hull,ceramic]);
  if(!k.medium)return;
  tower.box(0,.426*height,-.236,.107,.893*height,.044,paint);
  tower.box(0,height+.014,.049,.182,.056,.25,brass,.012);
  for(const s of [-1,1]){
    const h=height*(s===side?.67:.43);
    const annex=tower.at(.247*s,0,0);
    annex.box(0,h*.5,0,.146,h,.291,s===side?coolGray:porcelain,.037);
    annex.box(0,h*.76,.147,.147,.08,.019,bronze);
    annex.box(0,h*.76,.158,.096,.033,.014,windowLight);
    tower.box(s*.142,.336*height,.235,.03,.69*height,.019,brass);
    g.beam([s*.311,.136,.123],[s*.23,-.27,.865],.073,bronze);
  }
  if(height>1.393)k.aerial(tower.at(0,height,.036),.439,beacon);
  if(!k.full)return;
  const floors=Math.floor(height*7);
  for(let i=0;i<floors;i++){
    const y=.061+i*.096;
    for(let j=-1;j<2;j++){
      if((j+2*i)%5===1)continue;
      const x=j*.078;
      tower.face([v(x-.029,y,.233),v(x+.029,y,.233),v(x+.029,y+.039,.233),v(x-.029,y+.039,.233)],
        (i+j)%7===0?whiteLight:windowLight);
    }
  }
  k.strip(g.at(0,.09,-.324).yaw(Math.PI),.509,windowLight);
  k.strip(tower.at(0,height*.768,.229),.244,channel);
}

function plan(level:StarbaseLevel){
  const index=STARBASE_LEVEL_ORDER.indexOf(level);
  const count=STARBASE_LEVEL_DEFINITIONS[level].buildingSlots;
  const gap=.934;
  return {
    index,count,gap,
    radius:[5.43,5.8,6.53,10.847][index],
    hubScale:[1,1.08,1.216,1.623][index],
    ring:[2.342,4.02,5.451,7.218][index],
    angle:(i:number)=>index===0?Math.PI*.5+i*Math.PI:index===1?gap+i*(TAU-2*gap)/3:i*TAU/count,
  };
}

/** The first visible frame uses the same silhouette and livery as the full
 * station. Open bands and inset panels keep this below a thousand triangles. */
export function stationProfile(level:StarbaseLevel):Station {
  const {index,count,gap,radius,hubScale,ring,angle}=plan(level);
  const k=new Kit(level+"-distant",0);
  const g=k.g;

  // A thin strip along the side of a deck costs just two triangles per segment.
  function lights(deck:Geometry,r:number,steps:number,from=0,to=TAU):void {
    const point=(step:number,y:number)=>{
      const a=from+(to-from)*step/steps;
      return v(r*Math.sin(a),y,r*Math.cos(a));
    };
    for(let i=0;i<steps;i++){
      const left=i+.094,right=i+.906;
      deck.face([point(left,0),point(right,0),point(right,.069),point(left,.069)],i%3===2?channel:windowLight,v(0,0,0));
    }
  }

  const hub=g.scale(hubScale);
  hub.cylinder(0,-2.16,0,.053,6.21,steel,4,.916);
  hub.cylinder(0,1.94,0,.79,4.35,ceramic,5,.05);
  hub.cylinder(0,0,0,1.54,1.26,hull,6,1.62);
  hub.cylinder(0,.71,0,1.64,.45,porcelain,6,1.08);
  hub.cylinder(0,-.61,0,1.28,.37,coolGray,6,1.67);
  hub.cylinder(0,1.34,0,.751,.52,paint,6,.487);
  hub.box(0,4.14,0,.087,.226,.087,beacon);
  // A cool running light opposite the red crown preserves orientation
  // even when the camera is just below the disk.
  const tip=(i:number)=>v(.061*Math.cos(i*TAU/3),-5.247,.061*Math.sin(i*TAU/3));
  for(let i=0;i<3;i++)hub.face([tip(i),tip(i+1),v(0,-5.336,0)],drive,v(0,-5.26,0));
  lights(hub.at(0,.115,0),1.613,6);

  const h=index===3?.669:0;
  if(index>0){
    const steps=index===1?13:count*3;
    const start=index===1?gap:0;
    const deck=g.at(0,h,0);
    deck.ring(ring,.94,.52,ceramic,steps,start,TAU-start,steel);
    lights(deck,ring+.478,steps,start,TAU-start);
  }
  if(index===3){
    const lower=g.at(0,-.966,0);
    lower.ring(ring-.123,.98,.59,coolGray,18,0,TAU,hull);
    lights(lower,ring+.377,18);
  }
  for(let i=0;i<count;i++){
    const arm=g.yaw(angle(i));
    const deep=index===3&&i%3===0;
    if(index===0||index===2||deep||index===1&&(i===0||i===3)){
      arm.box(0,h,ring*.5,deep?1.41:.64,.54,ring,steel);
    }
    const end=arm.at(0,h,ring);
    end.plate([[-.87,-.8],[.87,-.8],[.87,.42],[.61,.86],[-.61,.86],[-.87,.42]],-.75,.7,ceramic,0,coolGray);
    end.face([v(-.43,.715,-.8),v(.43,.715,-.8),v(.26,.715,.86),v(-.26,.715,.86)],paint,v(0,0,0));
    if(index===3)arm.box(0,-.705,ring,1.33,1.81,1.41,steel);
    const dock=deep?arm.at(0,.34,ring+3.18):end.at(0,0,.872);
    if(deep){
      dock.plate([[-.69,0],[.69,0],[.87,-2.5],[-.87,-2.5]],-.75,.75,ceramic,0,steel);
    }
    dock.face([v(-.5,-.35,.014),v(.5,-.35,.014),v(.5,.31,.014),v(-.5,.31,.014)],hull);
    dock.face([v(-.45,.206,.026),v(.45,.206,.026),v(.45,.302,.026),v(-.45,.302,.026)],drive);
  }
  return {...k.finish(),level,detail:0,berths:[],hangars:[],projectors:[],radius};
}

export function createStation(level:StarbaseLevel,detail:Detail):Station {
  const {index,count,gap,radius,hubScale,ring,angle}=plan(level);
  const k=new Kit(level+"-"+detail,detail);
  const g=k.g;
  spire(k,g.scale(hubScale),index);
  const berths:Pose[]=[];
  const hangars:Pose[]=[];
  const projectors:Pose[]=[];
  if(index===1)promenade(k,g,ring,gap,TAU-gap,25,false);
  if(index===2)promenade(k,g,ring,0,TAU,36,true);
  if(index===3){
    promenade(k,g.at(0,.669,0),ring,0,TAU,54,true);
    promenade(k,g.at(0,-.966,0),ring-.123,0,TAU,54,false);
  }
  for(let i=0;i<count;i++){
    const a=angle(i);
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
    const angle=TAU*(i+.5)/slots;
    const a=index<2?angle:TAU*((i%count)+(extra?.718:i<slots-count?.282:.5))/count;
    if(index<2){
      // Leave space for the two access bridges and the outer glazing.
      const offset=index===1 && (i===0||i===slots-1)?Math.sign(i-1)*.178:0;
      const shoe=g.yaw(a+offset).scale(hubScale).at(0,.106,1.229);
      shoe.box(0,-.162,-.116,.271,.24,.374,hull,.042);
      shoe.box(0,0,0,.388,.133,.501,steel,.036);
      if(k.medium)shoe.box(0,-.077,.133,.192,.042,.087,brass);
      projectors.push(shoe.pose.move(0,.064,.021).scaled(.326));
    }else{
      const shoe=g.yaw(a).at(0,index===3?.951:.281,ring);
      shoe.box(0,0,0,.746,.091,.706,steel,.043);
      projectors.push(shoe.pose.move(0,.042,0).scaled(.611));
    }
  }
  if(index===3){
    const rng=randomStream(1995);
    for(let i=0;i<count;i++){
      // Bays with a pair of projectors have a single larger central district.
      for(const m of i<slots-count?[.5]:[.293,.707]){
        const tall=i%3===0&&m<.6||i%3===2&&m>.6;
        const height=(tall?1.392:.478)+rng()*.448;
        const block=g.yaw((i+m)*TAU/count).at(0,.672,ring-1.071);
        district(k,block,height,m>.5?1:-1);
      }
    }
  }
  return {...k.finish(),level,detail,berths,hangars,projectors,radius};
}
