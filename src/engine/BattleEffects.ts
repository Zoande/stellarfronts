import type { ServerCombatContact, ServerCombatProjectile } from "../game/GameProtocol";
import type { CombatAttackClass } from "../game/CombatTypes";
import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import { SHIELD_PULSE as pulse, shieldImpact } from "./Shield";
import type { FleetLayer } from "./FleetLayer";
import type { Frame } from "./Frame";
import { clamp, hashString, mix, randomStream, smooth, TAU, tint, Vec3, type RGB } from "./math";

interface Flash {
  age:number;
  contact:ServerCombatContact;
  origin?:Vec3;
  point?:Vec3;
  seed:number;
  sourceShip?:string;
  targetShip?:string;
  local?:Vec3;
}

const yearToMs=GAME_DAYS_PER_YEAR*REAL_MS_PER_GAME_DAY;
const ember:RGB=[1,.189,.016];
const white:RGB=[1,.931,.813];
const spectra:Record<CombatAttackClass,RGB>={
  beam:[1,.092,.057],kinetic:[.211,.814,1],plasma:[.514,.077,1],
  missile:[1,.439,.052],torpedo:[.074,.943,.667],pointDefense:[1,.812,.298],
};

function spectrum(tag:string,kind?:CombatAttackClass):RGB {
  const key=tag.toLowerCase();
  if(key.includes("phase"))return [.448,.089,1];
  if(key.includes("gauss"))return [.091,.51,1];
  if(key.includes("fusion"))return [1,.309,.056];
  if(key.includes("swarmer"))return [1,.823,.109];
  if(kind)return spectra[kind]??pulse;
  if(key.includes("torpedo"))return spectra.torpedo;
  if(key.includes("rail")||key.includes("kinetic"))return spectra.kinetic;
  if(key.includes("missile"))return spectra.missile;
  if(key.includes("plasma"))return spectra.plasma;
  if(key.includes("point")||key.includes("flak"))return spectra.pointDefense;
  return spectra.beam;
}

/** Purely visual events. Projectile timing comes from the authoritative clock,
 * transient glows and fragments age in real time, even while the game pauses. */
export class BattleEffects {
  private seen=new Set<string>();
  private flashes:Flash[]=[];
  private bolts:ServerCombatProjectile[]=[];

  constructor(private fleet:FleetLayer,private impulse:(n:number)=>void) {}

  sync(contacts:readonly ServerCombatContact[],bolts:readonly ServerCombatProjectile[],year:number):void {
    const previous=this.bolts;
    this.bolts=bolts.filter(p=>p.status==="inFlight");
    let ended:ServerCombatProjectile[]|undefined;
    for(const contact of contacts){
      if(this.seen.has(contact.id))continue;
      this.seen.add(contact.id);
      if((year-contact.year)*yearToMs>12000)continue;
      // A contact names the two fleets. Reuse an observed flight's ship IDs
      // only for a matching contact. An expired flight alone is never a hit.
      if(!ended && previous.length){
        const flying=new Set(this.bolts.map(p=>p.id));
        ended=previous.filter(p=>!flying.has(p.id));
      }
      let match=-1,delay=12000;
      if(ended)for(let i=0;i<ended.length;i++){
        const bolt=ended[i];
        if(bolt.targetActorId!==contact.targetId || bolt.sourceActorId!==contact.sourceId ||
          bolt.sourceMountKey!==contact.weaponId || bolt.targetProjectileId)continue;
        const ms=Math.abs(bolt.impactYear-contact.year)*yearToMs;
        if(ms<delay){match=i;delay=ms;}
      }
      const bolt=match>=0?ended!.splice(match,1)[0]:undefined;
      this.flashes.push({age:0,contact,seed:hashString(contact.id),
        sourceShip:bolt?.sourceShipId??undefined,targetShip:bolt?.targetShipId??undefined});
    }
    if(this.flashes.length>96)this.flashes=this.flashes.slice(-96);
    if(this.seen.size>1024)this.seen=new Set(Array.from(this.seen).slice(-512));
  }

  draw(f:Frame,year:number,alpha:number):void {
    const cap=[64,128,256,512][f.settings.detail];
    if(alpha>.01)for(let i=0;i<Math.min(cap,this.bolts.length);i++){
      this.projectile(f,this.bolts[i],year,alpha);
    }
    let count=0;
    for(const fx of this.flashes){
      if(alpha>.01)this.impact(f,fx,alpha);
      fx.age+=f.delta;
      if(fx.age<(fx.contact.targetDestroyed?1.83:.857))this.flashes[count++]=fx;
    }
    this.flashes.length=count;
  }

  private projectile(f:Frame,b:ServerCombatProjectile,year:number,alpha:number):void {
    if(year<b.launchYear||year>b.impactYear)return;
    const t=clamp((year-b.launchYear)/Math.max(1e-10,b.impactYear-b.launchYear));
    const seed=hashString(b.id);
    const color=spectrum(b.sourceMountKey,b.attackClass);
    const origin=this.fleet.emitter(b.sourceActorId,b.sourceShipId,b.sourceMountKey,seed)??Vec3.from(b.sourcePosition);
    const destination=(b.targetShipId&&this.fleet.center(b.targetShipId))||this.fleet.center(b.targetActorId)||Vec3.from(b.targetPosition);
    if(b.attackClass==="beam"){
      this.beam(f,origin,destination,color,alpha*(.8+.2*Math.cos(f.time*19)),1.6);
      return;
    }
    const arc=b.attackClass==="torpedo"||b.attackClass==="missile";
    const path=(u:number)=>{
      const pos=Vec3.lerp(origin,destination,u);
      if(arc){
        const scale=Math.min(3,Vec3.distance(origin,destination)*.093)*Math.sin(u*Math.PI);
        pos.y+=scale*(seed%3-1);
        pos.x+=scale*Math.cos(seed);
        pos.z+=scale*Math.sin(seed);
      }
      return pos;
    };
    const point=path(t);
    const size=b.attackClass==="torpedo"?.122:b.attackClass==="plasma"?.079:.045;
    const px=f.camera.extent(point,size);
    if(!px)return;
    if(f.settings.motion){
      const samples=arc?8:3;
      let end=point;
      for(let i=1;i<=samples;i++){
        const start=path(Math.max(0,t-i*(arc?.026:.033)));
        const k=1-(i-1)/samples;
        f.line(start,end,color,.72+Math.min(3,px)*k,alpha*k*k*.76,.97);
        end=start;
      }
    }
    f.sprite(point,clamp(px*3.93,6,39),color,alpha*1.52);
    f.sprite(point,clamp(px*2.85,4,27),white,alpha*2.15,"star");
    if(b.attackClass==="plasma"||b.attackClass==="torpedo"){
      f.sprite(point,Math.max(4,px*1.31),color,alpha*1.41,"shock");
      f.light(point,color,1.96,alpha*2.33);
    }
  }

  private beam(f:Frame,a:Vec3,b:Vec3,color:RGB,alpha:number,width:number):void {
    if(alpha<=.001)return;
    f.line(a,b,color,width*1.59,alpha*.67,1.52);
    f.line(a,b,tint(color,white,.78),width*.628,alpha*1.61,.84);
    f.sprite(a,13,color,alpha*1.68,"spark");
    f.light(a,color,1.31,alpha*2.1);
  }

  private impact(f:Frame,fx:Flash,alpha:number):void {
    const {contact,seed,age}=fx;
    const id=contact.weaponId??contact.weaponName??"";
    const color=spectrum(id);
    const dead=contact.targetDestroyed;
    const shield=contact.shieldDamage>0;
    // A recorded stray impact can follow an evasion by the original target.
    const hit=contact.hit && (!contact.dodged&&!contact.accuracyMiss || shield ||
      contact.armorDamage>0 || contact.hullDamage>0 || dead);
    const span=dead?1.82:.85;
    const t=clamp(age/span);
    const power=clamp(Math.log2(1+contact.shieldDamage+contact.armorDamage+contact.hullDamage)*.151,.41,1.52);
    const size=(dead?1.32:shield?.73:.51)*power;
    const origin=fx.origin??=this.fleet.emitter(contact.sourceId,fx.sourceShip,id,seed)??Vec3.from(contact.sourcePosition);
    let point=fx.point??=this.fleet.center(fx.targetShip??contact.targetId)??Vec3.from(contact.targetPosition);
    const surface=hit&&shield&&!dead?this.fleet.shieldSurface(contact.targetId,contact.year,fx.targetShip):undefined;
    if(surface){
      const {pose}=surface;
      if(!fx.local){
        const d=origin.subtract(pose.position).normalized();
        fx.local=new Vec3(pose.x.dot(d),pose.y.dot(d),pose.z.dot(d));
        fx.targetShip=surface.id;
      }
      point=shieldImpact(f,surface,pose.position.add(pose.rotate(fx.local)),t,power*alpha);
    }else if(fx.local){
      // Visibility or membership was lost part way through the ripple.
      return;
    }
    const px=f.camera.extent(point,size*3)/3;
    const missile=/missile|torpedo|swarmer/i.test(id);
    if(!missile && age<.213){
      const end=hit?point:point.add(new Vec3(1.221,1.1*Math.cos(seed),-1.11));
      this.beam(f,origin,end,color,alpha*(1-age/.213)**2,1.6*power);
    }
    if(!px||!hit)return;
    const shock=dead?ember:shield?pulse:contact.armorDamage>0?white:ember;
    const falloff=(1-t)**2*alpha;
    const radius=clamp(px,3.8,Math.max(f.camera.width,f.camera.height));
    const flash=smooth(.267,0,t);
    if(age===0&&f.settings.motion&&(dead||contact.hullDamage>0)){
      this.impulse(clamp(px*.000028,0,dead?.0041:.00061));
    }
    if(surface)return;
    f.sprite(point,radius*(dead?3.11:2.24),shock,falloff*(dead?.53:.29));
    f.sprite(point,Math.max(13,radius*1.71),white,flash*2.15*alpha,"jump");
    f.sprite(point,radius*mix(.7,1.79,t),shield?pulse:color,falloff*1.39,shield?"shield":"shock");
    if(shield && px>6){
      const towards=origin.subtract(point).normalized();
      const arc=point.add(towards.scale(size*.64));
      f.sprite(arc,radius*(.31+t*.78),pulse,falloff*1.5,"shock");
      f.sprite(arc,radius*.61,white,falloff*.78);
    }
    f.light(point,shock,size*3.76,falloff*3.87);
    if(!f.settings.motion || px<2.1)return;
    const random=randomStream(seed);
    const count=Math.floor((dead?39:11)*(1+f.settings.detail*.28));
    for(let i=0;i<count;i++){
      const lifetime=.32+random()*.68;
      const theta=random()*TAU;
      const height=random()*2-1;
      const xz=Math.sqrt(1-height*height);
      const dir=new Vec3(Math.sin(theta)*xz,height,Math.cos(theta)*xz);
      const speed=(.41+random()**2*2.87)*size;
      const hue=shield?tint(pulse,white,random()):tint(ember,white,random()*.72);
      if(t>=lifetime)continue;
      const q=t/lifetime;
      const start=point.add(dir.scale((1-Math.exp(-q*2.72))*speed));
      const end=start.add(dir.scale((1-q)*speed*.108));
      f.line(start,end,hue,.73+Math.min(1,px*.038),alpha*(1-q)**2,.982);
      if(dead&&i%3===0)f.sprite(start,1.6+radius*.17,hue,alpha*(1-q)*.82);
    }
  }
}
