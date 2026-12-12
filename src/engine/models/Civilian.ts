import { Pose, TAU } from "../math";
import {
  Geometry, beacon, brass, bronze, carbon, ceramic, channel, coolGray, copper, glass, hull,
  marking, paint, porcelain, recess, steel, v, whiteLight, windowLight,
} from "./Geometry";
import { Kit } from "./Kit";

/** A segmented parabolic reflector with a feed tripod. Shared by the survey
 * ship, listening stations and sensor upgrades. Focus points along local Y. */
export function reflector(k: Kit, g: Geometry):void {
  const count = [10,18,40][k.detail];
  const layers = [2,3,7][k.detail];
  const point=(r:number,a:number,y:number) => v(Math.cos(a)*r,r*r*.361+y,Math.sin(a)*r);
  for(let i=0;i<count;i++) {
    const start=TAU*i/count,end=TAU*(i+1)/count;
    for (let j=0;j<layers;j++) {
      const r0=.063+j*.937/layers,r1=.063+(j+1)*.937/layers;
      const shape=[point(r0,start,0),point(r0,end,0),point(r1,end,0),point(r1,start,0)];
      g.face(shape,(i+j*3)%7===0 ? copper:brass);
      g.face(shape.map(p=>p.add(v(0,-.021,0))).reverse(),bronze);
    }
    if (k.full && i%2===0) {
      for(let j=0;j<3;j++) {
        const one=point(j/3,start,-.031),two=point((j+1)/3,start,-.031);
        g.beam(one.tuple(),two.tuple(),.014,steel);
        g.beam(one.add(v(0,.044,0)).tuple(),two.add(v(0,.044,0)).tuple(),.008,bronze);
      }
    }
  }
  g.at(0,.352,0).ring(.999,.039,.037,steel,count);
  g.cylinder(0,-.143,0,.146,.299,steel,k.round,.21);
  g.cylinder(0,.648,0,.057,.091,porcelain,8,.074);
  for (let i=0;i<3;i++) {
    g.yaw(i*TAU/3).beam([0,.31,.89],[0,.677,0],.014,coolGray);
  }
  if(k.full) {
    for(let i=1;i<layers;i++) {
      const r=.063+i*.937/layers;
      g.at(0,r*r*.361+.004,0).ring(r,.007,.008,bronze,count);
    }
  }
}

export function surveyor(k:Kit):void {
  const g=k.g;
  g.hull([[-4.241,0,.562,.49],[-3.219,0,.742,.613],[-1.794,0,.498,.456],[2.774,.094,.291,.278],[4.184,.062,.1,.152]],hull);
  g.hull([[-3.867,.085,.594,.435],[-3.215,.119,.756,.553],[-1.732,.062,.458,.391]],ceramic);
  g.hull([[.98,.045,.367,.308],[1.868,.094,.522,.363],[2.415,.136,.516,.41],
    [3.801,.082,.211,.235],[4.827,.017,.041,.045]],porcelain);
  g.hull([[1.386,.33,.204,.107],[2.034,.414,.363,.232],[2.736,.371,.224,.117],[3.233,.258,.054,.072]],glass);
  g.cylinder(0,.791,-.108,.343,1.079,steel,10,.218);
  g.cylinder(0,1.28,-.108,.373,.196,ceramic,k.round);
  k.nozzle(0,0,-4.581,.462);
  const dish = new Geometry();
  reflector(k,dish.scale(1.59));
  k.joint(dish,"survey-array",new Pose().move(0,1.73,-.107),t=>
    new Pose().yaw(-.56+Math.sin(t*.23)*.69).pitch(.87+.16*Math.cos(t*.17)));
  for (const s of [-1,1]) {
    const arm=g.at(s*.631,0,-2.671);
    k.girder(arm.yaw(Math.PI*.5*s).at(0,0,.972),.159,.191,1.914,7,bronze);
    const boom=arm.at(s*1.996,0,-.254);
    boom.box(0,0,0,.281,.312,.964,ceramic,.062);
    boom.box(0,0,-1.44,.093,.092,2.426,steel);
    boom.box(0,0,1.416,.062,.062,2.096,brass);
    boom.box(0,0,-2.651,.054,.051,.056,beacon);
    boom.box(0,0,2.457,.093,.092,.088,whiteLight);
    g.beam([s*.418,-.171,-1.71],[s*2.664,-.041,-2.634],.068,copper);
    g.beam([s*.469,-.103,-3.681],[s*2.664,-.041,-3.161],.062,coolGray);
    if(k.medium) {
      k.radiator(g.at(s*.412,-.061,-.424).yaw(s*Math.PI*.5),1.913,.314,16);
      k.windows(g.at(s*.522,.084,2.166).yaw(s*Math.PI*.5),.464);
      k.aerial(g.at(s*.441,.498,-2.624),.732);
      g.beam([s*.402,.142,2.63],[s*.121,.096,4.421],.09,paint);
      boom.box(0,.161,0,.169,.035,.43,paint);
      k.strip(boom.at(0,0,.496),.228);
    }
  }
  k.chevron(g.at(0,.683,-3.28),.825,.187);
  k.bridge(g.at(0,.531,-2.728).scale(.57));
  k.aerial(g.at(0,-.361,.411).pitch(Math.PI),.884);
}

export function transport(k:Kit):void {
  const g=k.g;
  g.hull([[-4.814,-.023,1.201,.702],[-3.432,-.011,1.691,.93],[2.965,-.002,1.56,.874],
    [4.041,-.044,1.348,.628],[4.339,-.024,1.162,.491]],carbon);
  g.hull([[-4.114,.636,1.164,.357],[-1.021,.739,1.339,.421],[2.941,.616,1.217,.42],
    [4.217,.291,.946,.326]],ceramic);
  g.hull([[-3.863,-.629,1.276,.403],[2.571,-.614,1.172,.384],[4.508,-.473,1.046,.134]],coolGray);
  g.box(0,-.076,4.355,1.897,.82,.238,recess,.116);
  g.box(0,-.103,4.476,1.763,.727,.059,steel,.026);
  g.box(0,.302,4.487,1.876,.096,.116,porcelain);
  const ramp=new Geometry();
  ramp.box(0,0,.619,1.801,.081,1.251,coolGray,.038);
  for (const s of [-1,1]) {
    ramp.box(s*.833,.063,.607,.071,.122,1.213,marking);
    if(k.full) for (let i=0;i<8;i++) ramp.box(0,.054,.144+i*.128,1.426,.032,.03,steel);
  }
  k.joint(ramp,"cargo-ramp",new Pose().move(0,-.513,4.447),t=>new Pose().pitch(.17+.068*Math.sin(t*.34)));
  k.bridge(g.at(0,1.091,-1.478),true);
  for (const s of [-1,1]) {
    k.nozzle(s*.661,-.041,-5.127,.562);
    g.box(s*1.746,.028,-3.832,1.148,1.821,1.814,steel,.231);
    g.box(s*1.762,.553,-3.86,.97,1.103,1.554,ceramic,.219);
    k.nozzle(s*1.748,0,-4.993,.453);
    for(let i=0;i<4;i++) {
      const pod=g.at(s*1.989,0,-2.135+1.492*i);
      pod.box(0,0,0,1.164,1.704,1.319,steel,k.medium?.218:0);
      pod.box(s*.078,.066,0,1.126,1.676,1.144,ceramic,k.medium?.174:0);
      if(!k.medium) continue;
      const side=pod.at(s*.621,0,0).yaw(s*Math.PI*.5);
      side.box(0,0,0,.754,1.28,.197,hull,.092);
      side.box(0,0,.112,.581,.908,.063,coolGray,.028);
      side.box(-.188,-.029,.146,.101,.733,.024,marking);
      k.strip(side.at(0,.504,.124),.456,windowLight);
      pod.box(0,.927,0,.796,.063,.297,paint);
      pod.box(0,-.784,0,.694,.204,.709,carbon,.076);
      if (k.full) for(let j=0;j<4;j++) side.box(.103,.14-j*.093,.154,.181,.027,.016,carbon);
    }
    g.hull([[2.804,.127,.533,.682,s*1.724],[3.743,.039,.381,.564,s*1.377],[4.39,.003,.186,.542,s*1.147]],porcelain);
    if(!k.medium) continue;
    k.windows(g.at(s*1.316,.206,4.01).yaw(s*.986),.51,2);
    k.aerial(g.at(s*1.653,1.064,-3.716),.572);
    k.radiator(g.at(s*2.319,0,-3.852).yaw(s*Math.PI*.5),1.079,.637,9);
    g.box(s*.809,-.941,0,.261,.172,5.83,hull,.071);
    g.box(s*.794,.182,4.528,.063,.121,.046,whiteLight);
  }
  g.beam([0,1.161,-.63],[0,1.036,2.926],.416,paint,.051);
  g.beam([0,1.033,2.92],[0,.609,4.218],.416,paint,.051);
  if(k.full) for(let i=0;i<7;i++) g.box(0,-.249+.065*i,4.515,1.583,.023,.023,carbon);
}

export function constructorShip(k:Kit):void {
  const g=k.g;
  g.hull([[-4.862,.035,1.433,.577],[-3.937,.059,2.328,.819],[-1.716,.029,2.028,.721],[-.81,0,.937,.43]],hull);
  g.box(0,0,-2.813,2.904,1.711,3.396,coolGray,.246);
  g.box(0,.446,-2.77,2.678,1.113,3.226,ceramic,.258);
  g.box(0,0,-1.178,2.055,1.141,.674,steel,.149);
  k.bridge(g.at(0,.931,-2.547).scale(.938),true);
  k.nozzle(0,0,-5.054,.579);
  for (const s of [-1,1]) {
    const pod=g.at(s*1.96,0,-2.997);
    pod.box(0,0,0,1.398,1.374,3.015,steel,.229);
    pod.box(0,.182,.266,1.432,1.53,1.961,porcelain,.221);
    k.nozzle(s*1.887,0,-4.937,.489);
    pod.box(0,0,1.616,1.111,1.182,.978,hull,.174);
    const spar=g.at(s*1.977,0,1.347);
    k.girder(spar,.696,.747,5.069,9,copper);
    spar.box(0,0,0,.241,.287,4.849,carbon);
    spar.box(s*.36,.011,0,.088,.139,4.929,marking);
    for (let i=0;i<3;i++) {
      const z=2.444*i-2.423;
      spar.box(0,0,z,1.043,1.064,.449,i===1 ? bronze : hull,.081);
      if(k.medium) spar.box(0,.476,z,.939,.182,.461,ceramic,.059);
    }
    const claw = new Geometry();
    claw.box(0,0,.219,.791,.838,.604,steel,.124);
    claw.hull([[.274,0,.31,.38],[.833,0,.28,.266,-s*.202],[1.369,0,.172,.137,-s*.604]],marking);
    claw.box(-s*.631,.019,1.289,.264,.51,.377,carbon,.083);
    k.strip(claw.at(0,.304,.471),.48,windowLight);
    k.joint(claw,"grapple"+s,new Pose().move(s*1.977,0,3.887),t=>new Pose().yaw(s*.164*Math.cos(t*.509)));
    if (!k.medium) continue;
    k.chevron(pod.at(0,.953,-.141),.987,.353);
    k.windows(pod.at(s*.732,.139,.312).yaw(s*Math.PI*.5),1.191,2);
    k.radiator(pod.at(s*.711,0,-1.067).yaw(s*Math.PI*.5),.684,.68,8);
    k.aerial(pod.at(s*.176,.931,.941),.651);
    for(let i=0;i<4;i++) {
      pod.box(s*.477,-.572,.086+i*.27,.566,.234,.149,bronze);
      g.box(.236*s+i*.182*s,-.326,-.814,.09,.221,.038,marking);
    }
  }
  k.windows(g.at(0,.317,-.821),1.628,2);
  k.strip(g.at(0,-.126,-.82),1.497,whiteLight);
}

export function ark(k:Kit):void {
  const g=k.g;
  g.hull([[-4.803,0,.926,.737],[-3.216,0,1.136,.946],[-2.63,0,.582,.439],
    [2.611,0,.413,.48],[3.53,0,.634,.547],[4.826,0,.24,.227]],hull);
  g.hull([[-4.329,.186,.983,.674],[-3.461,.218,1.156,.782],[-2.694,.195,.719,.522]],ceramic);
  g.hull([[2.316,.067,.516,.514],[3.116,.122,.848,.731],[3.964,.081,.692,.691],[5.16,.061,.17,.149]],porcelain);
  g.hull([[3.034,.624,.431,.211],[3.643,.689,.389,.24],[4.533,.341,.219,.121]],glass);
  k.nozzle(0,0,-5.153,.588);
  k.bridge(g.at(0,.846,-3.498).scale(.715));
  for (const s of [-1,1]) {
    const access=g.at(s*.59,0,-.048);
    k.girder(access,.236,.387,5.65,14,bronze);
    access.box(s*.141,0,0,.119,.19,5.496,ceramic);
    access.box(s*.224,0,0,.046,.054,5.591,channel);
    g.box(s*1.081,-.104,-3.903,.843,1.21,1.708,coolGray,.217);
    g.box(s*1.132,.311,-3.82,.779,.697,1.432,ceramic,.15);
    k.nozzle(s*1.085,-.187,-4.997,.324);
    k.windows(g.at(s*.791,.076,3.569).yaw(s*1.423),.783,2);
    k.aerial(g.at(s*.806,.793,-3.846),.593);
    if (k.medium) {
      g.beam([s*.691,.371,3.219],[s*.153,.204,5.046],.156,paint);
      k.radiator(g.at(s*1.511,-.112,-3.812).yaw(s*Math.PI*.5),.771,.42,8);
    }
    // Two counter-rotating habitat bands with park glazing and separate
    // service tracks. Their spoke patterns remain legible at orbit scale.
    const ring = new Geometry();
    const n=[24,48,96][k.detail];
    ring.ring(2.139,.387,.639,hull,n);
    ring.at(0,.299,0).ring(2.121,.488,.118,ceramic,n);
    ring.at(0,-.299,0).ring(2.121,.488,.118,ceramic,n);
    ring.cylinder(0,0,0,.916,.784,steel,k.round);
    ring.cylinder(0,0,0,.948,.374,ceramic,k.round);
    for(let i=0;i<6;i++) {
      const a=ring.yaw(i*TAU/6);
      a.box(0,0,1.401,.144,.271,1.252,coolGray);
      a.box(0,0,1.949,.247,.484,.269,ceramic,.052);
      if (k.medium) {
        a.box(0,.144,1.382,.069,.043,.883,copper);
        a.box(0,-.144,1.382,.069,.043,.883,paint);
      }
    }
    const c=16;
    for(let i=0;i<c;i++) {
      const a=i*TAU/c;
      const pad=ring.yaw(a);
      pad.box(0,0,2.305,.183,.576,.187,i%4===0 ? paint : porcelain,k.medium?.041:0);
      if (!k.medium) continue;
      pad.at(0,.067,0).ring(2.314,.07,.111,glass,5,.048,TAU/c-.048);
      pad.at(0,-.119,0).ring(2.316,.039,.035,windowLight,5,.052,TAU/c-.045);
      if (k.full) {
        k.windows(pad.yaw(TAU/(c*2)).at(0,.127,2.336),.672);
        pad.at(0,-.06,0).ring(1.942,.054,.163,glass,5,.053,TAU/c-.043);
        pad.box(0,.361,2.126,.119,.074,.286,bronze,.019);
      }
    }
    k.joint(ring,"habitat"+s,new Pose().move(0,0,s*1.436-.113).pitch(Math.PI*.5),
      t=>new Pose().yaw(s*(t*.086+.26)));
  }
  k.chevron(g.at(0,1.019,-3.735),1.221,.231);
}
