import { useEffect, useRef } from "react";
import { Dawn } from "../engine/Dawn";
import { Viewport } from "../engine/Viewport";

interface BackgroundSceneProps {
  onLoadProgress?: (progress: number, detail: string) => void;
  onReady?: () => void;
}

export default function BackgroundScene({ onLoadProgress, onReady }: BackgroundSceneProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const viewport = new Viewport(ref.current, "backdrop");
    const dawn = new Dawn();
    onLoadProgress?.(.2, "Preparing orbital patrol");
    void viewport.init().then(() => {
      if (viewport.isDisposed) return;
      viewport.start(dawn.draw);
      // A browser without acceleration must still be able to sign in.
      onLoadProgress?.(1, "Login background is ready");
      onReady?.();
    });
    return () => {
      viewport.dispose();
      dawn.dispose();
    };
  }, [onLoadProgress, onReady]);

  return <canvas id="authBgCanvas" ref={ref} aria-hidden="true" />;
}
