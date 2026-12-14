import { useEffect, useRef, useState } from "react";
import { saveView } from "../engine/Capture";
import { Icon, Tool } from "../observatory/Buttons";
import { TOUR_SECONDS, type Leg } from "../observatory/Flyby";
import { Survey, type Location } from "../observatory/Survey";
import "@fontsource-variable/space-grotesk";
import "../observatory/observatory.css";
import "../observatory/survey.css";

export default function SurveyPage() {
  const canvas=useRef<HTMLCanvasElement>(null);
  const marker=useRef<HTMLDivElement>(null);
  const scene=useRef<Survey|null>(null);
  const [where,setWhere]=useState<Location>({stops:[]});
  const [leg,setLeg]=useState<Leg|null>(null);
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const {system,stops}=where;

  useEffect(()=>{
    document.title="Free flight · StellarFronts Observatory";
    const survey=new Survey(canvas.current!,marker.current!,setWhere,setLeg);
    scene.current=survey;
    void survey.start().then(()=>{
      if(scene.current!==survey || matchMedia("(prefers-reduced-motion: reduce)").matches)return;
      const tour=new URLSearchParams(location.search).get("tour");
      if(tour==="1" || tour==="rings")survey.startTour(tour==="1"?"patrol":"rings");
    });
    return ()=>{
      scene.current=null;
      survey.universe.dispose();
    };
  },[]);

  const capture=async()=>{
    if(!scene.current || saving)return;
    const view=scene.current.universe.view;
    setSaving(true);
    setFailed(false);
    const ok=await saveView(view,system?.name??"Galaxy");
    if(view.isDisposed)return;
    setFailed(!ok);
    setSaving(false);
  };
  const reset=()=>{
    const flight=scene.current?.universe.flight;
    if(system)flight?.visit(system);
    else flight?.overview();
  };
  const caption=leg==="map"?"StellarFronts":leg==="arrival"?scene.current?.destinationStar?.name:
    leg==="docks"?stops[1]?.name:leg==="patrol"?stops[2]?.name:
    leg==="planet"||leg==="rings"?system?.system.planets[0]?.name:"Galaxy map";
  const saveButton=<Tool icon="photo" title="Save image" disabled={saving} onClick={capture} />;

  return <main className="obs obs-flight" aria-label="StellarFronts free flight">
    <canvas className="obs-canvas" ref={canvas} aria-label="Explore the galaxy. Scroll or pinch over a star to enter that system." />
    <div ref={marker} className="obs-target" hidden />
    <div className="obs-shade" />
    <header className="obs-header">
      <a className="obs-brand" href="/observatory">
        <img alt="" src="/favicon.png" />
        <span><small>Observatory</small>Free flight</span>
      </a>
      <div className="obs-location" aria-live="polite">
        {system?<><span>{system.name}</span> system</>:"Galaxy map"}
      </div>
      <div className="obs-header-actions">
        {system?<button type="button" className="obs-explore" onClick={()=>scene.current?.universe.flight.exit()}>
          <Icon name="left" />Galaxy map</button>:
          <a className="obs-explore" href="/observatory"><Icon name="left" />Observatory</a>}
        <a className="obs-tool" href="/" title="Close Observatory" aria-label="Close Observatory"><Icon name="close" /></a>
      </div>
    </header>
    <div className="obs-tools">
      <Tool icon="reset" title="Reset view" onClick={reset} />
      {saveButton}
      <Tool icon="clean" title="Hide controls (C)" onClick={()=>scene.current?.universe.setCinematic(true)} />
    </div>
    <div className="obs-return">
      {leg?<button type="button" className="obs-end-tour" onClick={()=>scene.current?.endTour()}>
        <Icon name="close" />End tour
      </button>:<Tool icon="show" title="Show controls (C)" onClick={()=>scene.current?.universe.setCinematic(false)} />}
      {!leg&&<Tool className="obs-tool obs-center" icon="reset" title="Center subject (0)"
        onClick={()=>scene.current?.universe.flight.centerLens()} />}
      {saveButton}
    </div>
    {leg && <div className="obs-chapter" key={leg} role="status">
      <small>{leg==="map"?"Guided flight":leg==="arrival"?"System approach":
        leg==="docks"?"Orbital docks":leg==="patrol"?"Fleet patrol":leg==="planet"?"Low orbit":leg==="rings"?"Ring crossing":"Return flight"}</small>
      {caption}
    </div>}
    <section className="obs-guide">
      <p className="obs-tracking-hint">Drag to orbit. Pinch inward to pull back.</p>
      <p className="obs-zoom-hint">{system?"Zoom in to follow an object. Zoom out to return.":"Scroll or pinch over a star to fly into its system."}</p>
      <span>Drag to pan · Right drag to orbit · C to hide controls</span>
      <nav className="obs-stops" aria-label={system?"Focus on an object":"Featured systems"} key={system?.id??"map"}>
        {!system&&stops.length>0&&<button type="button" className="obs-start-tour" aria-label="Start guided tour"
          onClick={()=>scene.current?.startTour()}>
          <Icon name="play" /><div><span>{TOUR_SECONDS} seconds</span>Take a tour</div>
        </button>}
        {!system&&stops.length>0&&<button type="button" className="obs-start-tour obs-ring-tour" aria-label="Start ring flight"
          onClick={()=>scene.current?.startTour("rings")}>
          <Icon name="play" /><div><span>{TOUR_SECONDS} seconds</span>Cross the rings</div>
        </button>}
        {stops.map(stop=><button type="button" key={stop.key} onClick={()=>scene.current?.go(stop)}>
          <span>{stop.type}</span>{stop.name}
        </button>)}
      </nav>
    </section>
    {failed&&<p role="status" className="obs-message">Couldn’t save this frame. Try again once the view is ready.</p>}
  </main>;
}
