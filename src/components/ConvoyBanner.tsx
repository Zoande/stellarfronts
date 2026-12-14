import { useEffect, useRef } from "react";
import { Convoy } from "../engine/Convoy";
import { Viewport } from "../engine/Viewport";

/** The still under the canvas is a render of this exact scene. Navigation
 * and the game list work immediately, even on a browser without a GPU. */
export function ConvoyBanner() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const view = new Viewport(ref.current!, "backdrop");
    const convoy = new Convoy();
    void view.init().then(() => view.start(convoy.draw));
    return () => {
      view.dispose();
      convoy.dispose();
    };
  }, []);
  return <canvas className="home-convoy" ref={ref} aria-hidden="true" />;
}
