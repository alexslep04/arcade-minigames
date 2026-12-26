/** A short text that floats up from where points were won or lost, then fades. */
export interface ScorePopup {
  x: number;
  y: number;
  text: string;
  color: string;
  /** Seconds left on screen. */
  ttl: number;
}

const RISE_PX_S = 30;

/** Moves the popup up and ages it; null once it has run out. */
export function stepScorePopup(popup: ScorePopup | null, dt: number): ScorePopup | null {
  if (!popup || popup.ttl <= dt) return null;
  popup.y -= RISE_PX_S * dt;
  popup.ttl -= dt;
  return popup;
}

export function drawScorePopup(ctx: CanvasRenderingContext2D, popup: ScorePopup | null): void {
  if (!popup) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, popup.ttl * 1.5);
  ctx.fillStyle = popup.color;
  ctx.font = 'bold 20px "Courier New", Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(popup.text, popup.x, popup.y);
  ctx.restore();
}
