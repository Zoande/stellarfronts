import { Pose, TAU, Vec3 } from "../math";
import {
  Alloy, Geometry, Model, Vertex, beacon, brass, bronze, carbon, ceramic, channel, coolGray, copper, drive,
  glass, hull, marking, paint, porcelain, recess, steel, v, whiteLight, windowLight,
} from "./Geometry";

export type Detail = 0 | 1 | 2;
export interface Joint {
  model: Model;
  mount: Pose;
  motion: (time:number)=>Pose;
}
export interface EnginePort { position: Vec3; radius: number }
export interface Assembly {
  body: Model;
  moving: Joint[];
  ports: EnginePort[];
}

/** Shared architectural vocabulary. Local +Z points toward the bow, +Y dorsal.
 * LOD 0 preserves silhouette, 1 adds plate work, 2 adds service detail. */
export class Kit {
  readonly g = new Geometry();
  readonly moving: Joint[] = [];
  readonly ports: EnginePort[] = [];
  readonly full: boolean;
  readonly medium: boolean;
  readonly round: number;
  constructor(readonly name:string, readonly detail:Detail) {
    this.full=detail===2;
    this.medium=detail>=1;
    this.round=[6,12,24][detail];
  }
  finish():Assembly {
    return {body:this.g.finish(this.name),moving:this.moving,ports:this.ports};
  }
  joint(geometry:Geometry, name:string, mount:Pose, motion:Joint["motion"]):void {
    this.moving.push({model:geometry.finish(this.name+"/"+name),mount,motion});
  }

  /** The bell extends forward from the luminous exhaust plane. */
  nozzle(x:number,y:number,z:number,r:number):void {
    const g=this.g.at(x,y,z).pitch(Math.PI*.5).scale(r);
    this.ports.push({position:v(x,y,z),radius:r});
    g.cylinder(0,.84,0,1.08,1.49,hull,this.round,1.19);
    g.cylinder(0,.058,0,.81,.098,drive,this.round,.92);
    if (!this.medium) return;
    g.ring(.92,.21,.23,steel,this.round);
    g.at(0,.27,0).ring(1.05,.118,.24,copper,this.round);
    g.at(0,.52,0).ring(1.09,.098,.1,carbon,this.round);
    g.at(0,.68,0).ring(1.127,.086,.102,coolGray,this.round);
    g.at(0,-.013,0).ring(.72,.098,.12,whiteLight,this.round);
    g.cylinder(0,-.017,0,.42,.061,whiteLight,this.round);
    if (!this.full) return;
    for (let i=0;i<16;i++) {
      const petal=g.yaw(i*TAU/16);
      petal.box(0,.35,1.108,.249,1.,.142,i%2 ? steel : coolGray,.031);
      petal.box(0,.154,1.189,.068,.37,.036,bronze);
    }
  }

  /** Repeated lit decks, clipped into the surrounding dark inset. */
  windows(g:Geometry,width:number,rows=1,color=windowLight):void {
    if (!this.medium) return;
    g.box(0,0,0,width+.046,.079*rows,.04,recess);
    if (!this.full) {
      g.box(0,0,.023,width*.89,.021,.015,color);
      return;
    }
    const count=Math.max(2,Math.floor(width/.102));
    for (let k=0;k<rows;k++) for (let i=0;i<count;i++) {
      if ((i*11+k*7)%17===6 || i%6===5) continue;
      const x=width*((i+.5)/count-.5);
      g.box(x,.076*(k-(rows-1)*.5),.024,width/count*.55,.022,.012,(k+i)%9===4?whiteLight:color);
    }
  }

  ringWindows(g:Geometry, radius:number, segments:number, rows=1, start=0, end=TAU):void {
    if (!this.medium) return;
    const step=(end-start)/segments;
    for (let i=0;i<segments;i++) {
      const span=g.yaw(start+step*(i+.5)).at(0,0,radius);
      const w=2*radius*Math.tan(step*.5)*.8;
      if (this.full) this.windows(span,w,rows);
      else span.box(0,0,0,w,.024,.021,windowLight);
    }
  }

  aerial(g:Geometry,height:number,signal:Alloy=beacon):void {
    if (!this.medium) return;
    g.cylinder(0,.24*height,0,height*.078,.51*height,steel,6,height*.041);
    g.cylinder(0,.66*height,0,height*.028,.68*height,brass,5,height*.015);
    g.box(0,height,0,.032,.042,.032,signal);
    if (this.full) g.cylinder(0,.42*height,0,.07*height,.07*height,ceramic,6);
  }

  /** Sheet radiator with exposed fins, intended for the side of a hull. */
  radiator(g:Geometry,width:number,height:number,count:number):void {
    if (!this.medium) return;
    g.box(0,0,0,width+.07,height+.085,.089,carbon);
    g.box(0,0,.044,width,height,.046,bronze);
    if (!this.full) {
      g.box(0,0,.072,width*.89,height*.63,.02,copper);
      return;
    }
    for (let i=0;i<count;i++) {
      const x=((i+.5)/count-.5)*width;
      g.box(x,0,.11,width/count*.46,height,.113,i%4===0 ? brass : copper);
      g.box(x,0,.171,width/count*.18,height*.89,.013,bronze);
    }
    for (const side of [-1,1]) {
      g.box(0,side*(height/2+.011),.127,width+.04,.031,.13,steel);
    }
  }

  /** Open lattice spar parallel to local Z. */
  girder(g:Geometry,width:number,height:number,length:number,cells:number,m:Alloy=copper):void {
    if (!this.medium) {
      g.box(0,0,0,width,height,length,m);
      return;
    }
    const dx=width*.5,dy=height*.5,dz=length*.5;
    const rail=Math.min(width,height)*.155;
    for (const side of [-1,1]) {
      for (const top of [-1,1]) g.box(side*dx,top*dy,0,rail,rail,length,m);
      for (let i=0;i<cells;i++) {
        const a=-dz+i*length/cells, b=a+length/cells;
        const s=i%2 ? 1 : -1;
        g.beam([side*dx,s*dy,a],[side*dx,-s*dy,b],rail*.68,m);
        if (this.full) g.beam([s*dx,side*dy,a],[-s*dx,side*dy,b],rail*.55,m);
      }
    }
    for (let i=0;i<=cells;i++) {
      const j=g.at(0,0,(i/cells-.5)*length);
      for (const side of [-1,1]) {
        j.box(0,side*dy,0,width+rail,rail,rail,m);
        j.box(side*dx,0,0,rail,height+rail,rail,m);
      }
    }
  }

  /** A dark glazed deck, framed with a narrow sill and a projecting
   * visor. Place local +Z outward on the hull. */
  viewport(g:Geometry,width:number,rows=1):void {
    if(!this.medium)return;
    const h=.085*rows+.055;
    g.box(0,0,-.037,width+.093,h,.126,carbon,.031);
    this.windows(g.at(0,0,.033),width,rows);
    if(!this.full)return;
    g.box(0,h*.5,.014,width+.162,.041,.134,steel,.017);
    g.box(0,-h*.5,.005,width+.101,.031,.111,bronze,.013);
    for(const s of [-1,1]){
      g.box(s*(width*.5+.039),0,.031,.073,h+.031,.113,coolGray,.014);
    }
  }

  /** Flush service wells on a horizontal deck with a hinged grille. */
  vent(g:Geometry,width:number,length:number,fins=7):void {
    if(!this.medium)return;
    g.box(0,-.016,0,width+.042,.078,length+.046,steel,.023);
    g.box(0,.019,0,width,.018,length,recess);
    if(!this.full)return;
    const step=(length-.037)/fins;
    for(let i=0;i<fins;i++){
      const blade=g.at(0,.037,step*(i-(fins-1)*.5));
      blade.pitch(.271).box(0,0,0,width*.876,.014,step*.571,i%4===0?copper:bronze);
    }
    for(const s of [-1,1])g.box(s*width*.521,.024,0,.013,.016,length,coolGray);
  }

  /** Reinforced joint running along a side wall. Segmented metal skin,
   * inset pipes, copper feedthroughs and structural ribs. */
  belt(g:Geometry,width:number,height:number,count:number):void {
    if(!this.medium)return;
    g.box(0,0,-.073,width+.061,height,.227,hull,.041);
    const step=width/count;
    for(const s of [-1,1]){
      g.box(0,s*height*.46,.018,width+.022,.027,.077,steel);
      if(this.full)g.box(0,s*height*.19,.053,width,.022,.035,s>0?bronze:coolGray);
    }
    for(let i=0;i<count;i++){
      const rib=g.at((i-(count-1)*.5)*step,0,.017);
      rib.box(0,0,0,step*.672,height*1.082,.159,i%3===0?coolGray:steel,.031);
      if(!this.full)continue;
      rib.box(0,.011,.078,step*.413,height*.593,.053,hull,.016);
      rib.box(0,-height*.117,.109,step*.262,.02,.026,i%3===2?windowLight:copper);
      rib.box(step*.401,0,.031,.027,height*.915,.036,bronze);
    }
  }

  /** Navigation crown with continuous glazing, raised dorsal bridge and mast. */
  bridge(g:Geometry,large=false):void {
    g.hull([[-.91,.13,.47,.17],[-.61,.17,.69,.21],[.59,.13,.61,.17],[1.04,.062,.27,.112]],hull);
    g.hull([[-.73,.34,.44,.106],[-.43,.44,.6,.167],[.5,.36,.53,.144],[.914,.208,.28,.081]],ceramic);
    if (!this.medium) return;
    g.hull([[-.72,.224,.461,.068],[-.46,.272,.641,.079],[.602,.235,.59,.071],[.92,.17,.251,.041]],glass);
    g.hull([[-.93,.014,.469,.074],[-.54,.014,.752,.074],[.71,.014,.63,.074],[1.09,.016,.269,.074]],steel);
    for (const side of [-1,1]) {
      this.viewport(g.at(side*.639,.272,.041).yaw(side*1.531),.93);
      if (this.full) {
        g.beam([side*.613,.241,.494],[side*.281,.148,.939],.044,bronze,.031);
        g.beam([side*.598,.329,.464],[side*.281,.221,.912],.031,steel,.021);
        const brow=g.at(side*.466,.232,.736).yaw(side*.94).roll(-.142*side);
        this.windows(brow,.449);
        g.beam([side*.397,.577,-.466],[side*.347,.491,.38],.032,coolGray);
        g.beam([side*.496,.172,-.781],[side*.605,.167,-.496],.039,copper);
      }
      g.box(side*.313,.565,-.315,.17,.13,.48,porcelain,.052);
      this.aerial(g.at(side*.299,.614,-.389),side===1 ? .57 : .395);
    }
    g.box(0,.59,-.34,.192,.086,.7,paint,.032);
    this.viewport(g.at(0,.167,.947),.44);
    if(this.full){
      this.vent(g.at(0,.473,.347).pitch(.122),.197,.323,5);
      g.box(0,.022,-.927,.574,.091,.11,hull,.021);
      this.windows(g.at(0,.159,-.84).yaw(Math.PI),.754);
    }
    if (large) {
      g.box(0,.73,-.376,.46,.36,.52,hull,.064);
      g.box(0,.883,-.376,.415,.232,.46,ceramic,.05);
      this.aerial(g.at(0,.92,-.38),.91);
      g.box(0,.907,-.36,1.21,.084,.132,steel);
      this.windows(g.at(0,.814,-.116),.32);
      if(this.full){
        for(const s of [-1,1]){
          const radar=g.at(s*.482,.925,-.346);
          radar.cylinder(0,.057,0,.063,.149,copper,6,.041);
          radar.cylinder(0,.153,0,.048,.045,porcelain,6);
          this.aerial(g.at(s*.117,1.005,-.51),s>0?.514:.629);
          this.windows(g.at(s*.232,.791,-.332).yaw(s*Math.PI*.5),.312);
        }
      }
    }
  }

  /** Identification slash and serial tabs fitted to the supplied roof. */
  chevron(g:Geometry,span:number,depth:number):void {
    if (!this.medium) return;
    g.box(0,0,0,span,.021,depth,paint);
    g.box(0,0,-depth*.81,span,.021,depth*.23,paint);
    if (this.full) {
      for (let i=0;i<3;i++) g.box(span*(.19+i*.09),.016,depth*.06,span*.053,.012,depth*.52,porcelain);
      g.box(-span*.343,.016,0,span*.058,.012,depth*.93,marking);
    }
  }

  line(a:Vertex,b:Vertex,thickness:number,m:Alloy):void {
    if (this.medium) this.g.beam(a,b,thickness,m);
  }
  strip(g:Geometry,span:number,m:Alloy=channel):void {
    if (this.medium) {
      g.box(0,0,0,span,.074,.051,hull);
      g.box(0,0,.027,span*.87,.027,.022,m);
    }
  }
}
