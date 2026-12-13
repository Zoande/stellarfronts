import type { ButtonHTMLAttributes } from "react";
import type { Viewport } from "../engine/Viewport";

const glyphs = {
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  close: "M5 5l14 14m0-14L5 19",
  orbit: "M19.2 8.6C22 9.5 23 10.7 23 12c0 3-5.3 5.2-11 5.2S1 15 1 12c0-1.6 1.8-3.1 4.5-3.8M16 5.5l4.3 3.2-4.1 3.6 M8 12a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z",
  play: "M6 4l13 8L6 20z",
  pause: "M8 5v14m8-14v14",
  reset: "M4 10a8.5 8.5 0 1 1 1.2 7M4 4v6h6",
  photo: "M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11H2V8a1 1 0 0 1 1-1ZM8 13a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z",
  clean: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  show: "M9 3v6H3m12-6v6h6m-6 12v-6h6M9 21v-6H3",
  flight: "M2 12.5 21 3l-9.5 19-1-8.5L2 12.5ZM10.5 13.5 21 3",
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
};

type Glyph = keyof typeof glyphs;
export function Icon({name}: {name:Glyph}) {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={glyphs[name]} />
  </svg>;
}

export function Tool({icon, title, ...props}: ButtonHTMLAttributes<HTMLButtonElement> & {icon:Glyph; title:string}) {
  return <button className="obs-tool" type="button" aria-label={title} title={title} {...props}>
    <Icon name={icon} />
  </button>;
}

export async function saveView(view:Viewport, name:string):Promise<boolean> {
  const blob=await view.capture();
  if (!blob || view.isDisposed) return false;
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.download="StellarFronts-"+name.replace(/[^\w-]/g, "-")+".png";
  a.href=url;
  a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
  return true;
}
