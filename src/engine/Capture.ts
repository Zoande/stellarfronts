import type { Viewport } from "./Viewport";

/** The next full frame is read before presentation. The download stays
 * local even when this viewport is displaying a multiplayer match. */
export async function saveView(view:Viewport,name:string):Promise<boolean> {
  const blob=await view.capture();
  if(!blob || view.isDisposed)return false;
  const url=URL.createObjectURL(blob);
  try {
    const link=document.createElement("a");
    const title=name.normalize().replace(/[^\p{L}\p{N}_-]+/gu,"-").slice(0,88);
    link.download="StellarFronts-"+(title||"Flight")+".png";
    link.href=url;
    link.click();
    return true;
  }catch{
    return false;
  }finally{
    window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
  }
}
