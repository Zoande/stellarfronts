export interface CanvasPoint {
  canvasX: number;
  canvasY: number;
}

/** All interaction, projection and label layout uses logical CSS pixels.
 * The renderer may independently resize the backing store at any time. */
export function getCanvasPoint(
  canvas: HTMLCanvasElement | null | undefined,
  event: { clientX: number; clientY: number },
): CanvasPoint | null {
  if (!canvas) return null;
  const rect=canvas.getBoundingClientRect();
  if(rect.width<=0 || rect.height<=0)return null;
  return {
    canvasX:(event.clientX-rect.left)*canvas.clientWidth/rect.width,
    canvasY:(event.clientY-rect.top)*canvas.clientHeight/rect.height,
  };
}
