import * as THREE from 'three';

/** An arrow as the reader sees it: to his left, to his right or straight ahead. */
export type SignArrow = '←' | '→' | '↑';
/** What is on one side of a sign: one line, or a name with where it leads under it. */
export interface SignLabel { lines: readonly [string] | readonly [string, string]; arrow?: SignArrow }

/** The sign itself, in metres: so low that it hangs over the head of somebody who jumps in the basement. */
export const ROUTE_SIGN = { w: 1.5, h: 0.33 } as const;
const PX_PER_M = 600;
const [W, H] = [ROUTE_SIGN.w * PX_PER_M, ROUTE_SIGN.h * PX_PER_M];
const LOOK = { back: '#1d1a10', ink: '#ffd166', inset: 7, line: 5, pad: 20, arrowW: 120, arrowPx: 120 } as const;
/** The middle and the height of each line of letters. */
const ONE_LINE = [{ y: H / 2 + 2, px: 110 }] as const;
const TWO_LINES = [{ y: 66, px: 80 }, { y: 143, px: 58 }] as const;

/** A sign's face in the shape of `ROUTE_SIGN`. Letters too wide for it get smaller, never narrower. */
export function createRouteSignTexture({ lines, arrow }: SignLabel): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = LOOK.back;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = LOOK.ink;
  ctx.lineWidth = LOOK.line;
  ctx.strokeRect(LOOK.inset, LOOK.inset, W - 2 * LOOK.inset, H - 2 * LOOK.inset);
  ctx.fillStyle = LOOK.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const write = (text: string, x: number, y: number, width: number, px: number) => {
    ctx.font = `bold ${px}px monospace`;
    const wide = ctx.measureText(text).width;
    if (wide > width) ctx.font = `bold ${Math.floor(px * width / wide)}px monospace`;
    ctx.fillText(text, x, y);
  };
  // The arrow has its own end of the sign, the one it points to.
  let [from, to]: [number, number] = [LOOK.pad, W - LOOK.pad];
  if (arrow) {
    const atRight = arrow === '→';
    write(arrow, atRight ? to - LOOK.arrowW / 2 : from + LOOK.arrowW / 2, H / 2, LOOK.arrowW - 10, LOOK.arrowPx);
    if (atRight) to -= LOOK.arrowW;
    else from += LOOK.arrowW;
  }
  const rows = lines.length === 1 ? ONE_LINE : TWO_LINES;
  lines.forEach((text, i) => write(text, (from + to) / 2, rows[i].y, to - from, rows[i].px));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
