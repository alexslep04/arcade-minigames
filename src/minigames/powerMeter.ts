/** The level of a power meter: a triangle wave, 0 → 1 → 0 each period. */
export function triangleWave(time: number, periodSeconds: number): number {
  const phase = (time % periodSeconds) / periodSeconds;
  return phase <= 0.5 ? phase * 2 : (1 - phase) * 2;
}

export interface PowerMeterLook {
  x: number;
  y: number;
  width: number;
  height: number;
  backColor: string;
  fillColor: string;
  frameColor: string;
  labelColor: string;
}

/** Draws a vertical power meter that fills from the bottom, with its label underneath. */
export function drawPowerMeter(
  ctx: CanvasRenderingContext2D,
  power: number,
  look: PowerMeterLook,
): void {
  const { x, y, width, height } = look;
  ctx.fillStyle = look.backColor;
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = look.fillColor;
  ctx.fillRect(x, y + height * (1 - power), width, height * power);
  ctx.strokeStyle = look.frameColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, width, height);
  ctx.fillStyle = look.labelColor;
  ctx.font = 'bold 12px "Courier New", Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POWER', x + width / 2, y + height + 16);
}
