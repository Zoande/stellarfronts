import { useEffect, useRef, useState } from "react";
import { getCanvasPoint } from "../scenes/shared/pointerMath";
import { Controls } from "../engine/Controls";
import { Viewport } from "../engine/Viewport";
import { Exhibit, MID_TRANSIT } from "../observatory/Exhibit";
import { catalogue, paints, sections, type Entry, type Section } from "../observatory/catalogue";
import { ringHeight } from "../observatory/RingOrbit";
import { saveView } from "../engine/Capture";
import { Icon, Tool } from "../observatory/Buttons";
import "@fontsource-variable/space-grotesk";
import "../observatory/observatory.css";

const categories = Object.keys(sections) as Section[];
const first = (section:Section) => catalogue[section][section==="ships" ? 2 : 0];
function initialView() {
  const query=new URLSearchParams(location.search);
  const section=categories.find(s=>s===query.get("tab")) ?? "ships";
  const entry=catalogue[section].find(e=>e.kind===query.get("item")) ?? first(section);
  const option=entry.options.indexOf(query.get("view") ?? "");
  const paint=paints.findIndex(p=>p.name===query.get("paint"));
  return {entry, option:Math.max(option,0), paint:Math.max(0,paint)};
}

interface Rig {
  view: Viewport;
  exhibit: Exhibit;
}

function Filmstrip({entry, select}: {entry:Entry; select:(entry:Entry)=>void}) {
  const list=useRef<HTMLDivElement>(null);
  const items=catalogue[entry.section];
  const index=items.indexOf(entry);
  useEffect(()=>{
    const row=list.current;
    const card=row?.querySelector<HTMLElement>("[aria-current=true]");
    if(!row || !card)return;
    const align=()=>{
      row.scrollLeft=card.offsetLeft-(row.clientWidth-card.offsetWidth)/2;
    };
    align();
    const resize=new ResizeObserver(align);
    resize.observe(row);
    return ()=>resize.disconnect();
  },[entry]);

  return <nav className="obs-film" aria-label={sections[entry.section]}>
    <Tool title="Previous (←)" icon="left" onClick={()=>select(items[(index+items.length-1)%items.length])} />
    <div key={entry.section} ref={list} className="obs-reel">
      {items.map((item,i)=><button type="button" key={item.kind} aria-current={entry===item} onClick={()=>select(item)}>
        <span className="obs-thumb" style={{
          backgroundImage:`url("/observatory/${entry.section}.webp")`,
          backgroundSize:`${items.length*100}% 100%`, backgroundPosition:`${i*100/(items.length-1)}% 50%`,
        }} />
        <span>{item.label}</span>
      </button>)}
    </div>
    <Tool title="Next (→)" icon="right" onClick={()=>select(items[(index+1)%items.length])} />
  </nav>;
}

export default function ObservatoryPage() {
  const canvas=useRef<HTMLCanvasElement>(null);
  const rig=useRef<Rig|null>(null);
  const [selection, setSelection]=useState(initialView);
  const {entry,option,paint}=selection;
  const [transit,setTransit]=useState(MID_TRANSIT);
  const [hidden,setHidden]=useState(false);
  const [rotating,setRotating]=useState(false);
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const livery=entry.section==="ships"||entry.section==="stations";
  const rings=entry.section==="planets" && option===4;
  const select=(next:Entry)=>setSelection(old=>old.entry===next ? old : {...old,entry:next,option:0});

  useEffect(()=>{
    const target=canvas.current!;
    const view=new Viewport(target,"gallery");
    const exhibit=new Exhibit();
    rig.current={view,exhibit};
    const controls=new Controls(target,{
      zoom:amount=>exhibit.zoom(amount),
      click:event=>{
        const point=getCanvasPoint(target,event);
        if(point && event.button===0)exhibit.pulse(view.frame,point.canvasX,point.canvasY);
      },
      rotate:(x,y)=>{ setRotating(false); exhibit.rotate(x,y); },
    },true);
    void view.init().then(()=>view.start(exhibit.draw));
    const key=(e:KeyboardEvent)=>{
      if(e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented)return;
      if(e.target instanceof HTMLInputElement && e.key.startsWith("Arrow"))return;
      if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
        setSelection(old=>{
          const items=catalogue[old.entry.section];
          const delta=e.key==="ArrowRight"?1:-1;
          return {...old,option:0,entry:items[(items.indexOf(old.entry)+delta+items.length)%items.length]};
        });
      }else if(e.key==="0"){ setRotating(false); exhibit.reset(); setTransit(MID_TRANSIT); }
      else if(e.key==="+"||e.key==="="||e.key==="-")exhibit.zoom(e.key==="-"?.21:-.21);
      else if(e.key==="Escape")setHidden(false);
      else if(!e.repeat&&e.code==="KeyC")setHidden(h=>!h);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown",key);
    return ()=>{
      window.removeEventListener("keydown",key);
      controls.dispose();
      view.dispose();
      exhibit.dispose();
      rig.current=null;
    };
  },[]);

  useEffect(()=>{
    rig.current?.exhibit.show(entry,option,paint);
    document.title=entry.name+" · StellarFronts Observatory";
    const query=new URLSearchParams({tab:entry.section,item:entry.kind});
    if(option)query.set("view",entry.options[option]);
    if(paint&&livery)query.set("paint",paints[paint].name);
    history.replaceState(null,"","?"+query);
  },[entry,option,paint,livery]);

  useEffect(()=>{
    setTransit(MID_TRANSIT);
  },[entry,option]);
  useEffect(()=>{
    if(rig.current)rig.current.exhibit.transit=transit;
  },[transit]);

  useEffect(()=>{
    if(!rig.current)return;
    rig.current.exhibit.rotating=rotating;
    rig.current.exhibit.cinematic=hidden;
  },[rotating,hidden]);

  const capture=async()=>{
    if(!rig.current || saving)return;
    setSaving(true);
    setFailed(false);
    const ok=await saveView(rig.current.view,entry.name);
    if(!rig.current)return;
    setFailed(!ok);
    setSaving(false);
  };

  return <main className="obs" aria-label="StellarFronts Observatory">
    <canvas className="obs-canvas" ref={canvas} aria-label={entry.name+" in 3D. Drag to rotate and scroll or pinch to zoom."} />
    {hidden?<div className="obs-return">
      <Tool icon="show" title="Show controls (C)" onClick={()=>setHidden(false)} />
      <Tool icon="photo" title="Save image" disabled={saving} onClick={capture} />
    </div>:<>
      <div className="obs-shade" />
      <header className="obs-header">
        <a className="obs-brand" href="/" title="StellarFronts home">
          <img alt="" src="/favicon.png" />
          <span><small>StellarFronts</small>Observatory</span>
        </a>
        <nav className="obs-tabs" aria-label="Collection">
          {categories.map(tab=><button type="button" key={tab} aria-current={entry.section===tab}
            onClick={()=>select(first(tab))}>{sections[tab]}</button>)}
        </nav>
        <div className="obs-header-actions">
          <a className="obs-explore" href="/observatory?tab=flight"><Icon name="flight" />Explore galaxy</a>
          <a className="obs-tool" href="/" title="Close Observatory" aria-label="Close Observatory"><Icon name="close" /></a>
        </div>
      </header>
      <section className="obs-about" key={entry.kind} aria-live="polite">
        <div className="obs-heading">
          <p className="obs-class">{entry.caption}</p>
          <h1 className={entry.name.length>9?"obs-long":""}>{entry.name}</h1>
          <p className="obs-description">{livery && option===3
            ? "Tap the shield to send a pulse across its surface. Drag to see how the light wraps around the hull."
            : rings ? "Move the altitude slider through the ring plane. Drag to orbit the planet, or zoom to travel between bands."
            : entry.description}</p>
        </div>
        <div className="obs-settings">
          <div className="obs-switch" data-options={entry.options.length} role="group" aria-label="View">
            {entry.options.map((label,i)=><button type="button" key={label} aria-pressed={i===option}
              onClick={()=>setSelection({...selection,option:i})}>{label}</button>)}
          </div>
          {entry.section==="planets"&&(option===3||rings)&&<label className="obs-transit">
            <span>{rings?"Altitude":"Transit"}</span>
            <input type="range" min="0" max="100" step="1" value={transit}
              aria-valuetext={rings?(transit===50?"In the ring plane":(Math.abs(ringHeight(transit))*100).toFixed(1)+"% of a planet radius"+(transit>50?" above":" below")+" the ring plane"):undefined}
              onChange={event=>setTransit(event.currentTarget.valueAsNumber)} />
            {rings&&<span className="obs-side" aria-hidden="true">{transit===50?"Level":transit>50?"Above":"Below"}</span>}
          </label>}
          {livery&&<div className="obs-paint" role="group" aria-label="Livery">
            <span>Livery</span>
            {paints.map((p,i)=><button type="button" key={p.name} aria-pressed={i===paint} title={p.name}
              aria-label={p.name} onClick={()=>setSelection({...selection,paint:i})}>
              <span style={{backgroundColor:p.css}} />
            </button>)}
          </div>}
        </div>
      </section>
      <div className="obs-tools">
        <Tool icon={rotating?"pause":"orbit"} title={rotating?"Stop rotation":"Auto rotate"}
          aria-pressed={rotating} onClick={()=>setRotating(!rotating)} />
        <Tool icon="reset" title="Reset view (0)" onClick={()=>{setRotating(false);setTransit(MID_TRANSIT);rig.current?.exhibit.reset();}} />
        <Tool icon="photo" title="Save image" disabled={saving} onClick={capture} />
        <Tool icon="clean" title="Hide controls (C)" onClick={()=>setHidden(true)} />
      </div>
      <div className="obs-hint"><span>Drag to rotate</span><i />Scroll or pinch to zoom</div>
      <Filmstrip entry={entry} select={select} />
    </>}
    {failed&&<p role="status" className="obs-message">Couldn’t save this frame. Try again once the view is ready.</p>}
  </main>;
}
