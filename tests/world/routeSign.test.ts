import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASEMENT_SIGNS } from '../../src/world/basementLayout';
import { ROUTE_SIGN, createRouteSignTexture, type SignLabel } from '../../src/world/routeSign';

/** How wide a character is, in ems: a common monospace font's, and one a good deal wider. */
const EMS = [0.6, 0.75];
const size = (font: string) => Number(/(\d+)px/.exec(font)![1]);

/** What is written on the sign, as boxes in the canvas's own pixels. */
function inked(label: SignLabel, em: number) {
  const ctx = {
    font: '', textAlign: '', textBaseline: '', fillStyle: '', strokeStyle: '', lineWidth: 0,
    fillRect: vi.fn(), strokeRect: vi.fn(),
    measureText: (text: string) => ({ width: text.length * em * size(ctx.font) }),
    fillText: (text: string, x: number, y: number, ...rest: unknown[]) => {
      expect([ctx.textAlign, ctx.textBaseline, rest]).toEqual(['center', 'middle', []]);
      const [w, h] = [ctx.measureText(text).width, size(ctx.font)];
      boxes.push({ text, px: h, minX: x - w / 2, maxX: x + w / 2, minY: y - h / 2, maxY: y + h / 2 });
    },
  };
  const boxes: { text: string; px: number; minX: number; maxX: number; minY: number; maxY: number }[] = [];
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  vi.stubGlobal('document', { createElement: () => canvas });
  const border = () => {
    const [x, y, w, h] = ctx.strokeRect.mock.calls[0] as number[];
    const half = ctx.lineWidth / 2;
    return { minX: x + half, maxX: x + w - half, minY: y + half, maxY: y + h - half };
  };
  createRouteSignTexture(label);
  return { boxes, canvas, border: border() };
}

const LABELS = BASEMENT_SIGNS.flatMap(({ front, back }) => (back ? [front, back] : [front]));

describe('the signs of the basement, as they are written', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(EMS)('every line and arrow is whole inside the border and over no other, at %f em a character', (em) => {
    for (const label of LABELS) {
      const { boxes, border } = inked(label, em);
      expect(boxes.map(({ text }) => text).sort()).toEqual([...label.lines, ...(label.arrow ? [label.arrow] : [])].sort());
      for (const box of boxes) {
        expect(box.minX, box.text).toBeGreaterThan(border.minX);
        expect(box.maxX, box.text).toBeLessThan(border.maxX);
        expect(box.minY, box.text).toBeGreaterThan(border.minY);
        expect(box.maxY, box.text).toBeLessThan(border.maxY);
        for (const other of boxes) {
          if (other === box) continue;
          const over = box.minX < other.maxX && other.minX < box.maxX && box.minY < other.maxY && other.minY < box.maxY;
          expect(over, `${box.text} over ${other.text}`).toBe(false);
        }
      }
    }
  });

  it('the letters have the size they had on the old signs or more, and are not stretched', () => {
    for (const label of LABELS) {
      const { boxes, canvas } = inked(label, 0.6);
      const pixels = canvas.width / ROUTE_SIGN.w;
      expect(canvas.height / ROUTE_SIGN.h).toBeCloseTo(pixels, 6);
      // 54 of 512 pixels on a plate of 1.2 m; the line under it may be a little smaller.
      expect(boxes.find(({ text }) => text === label.lines[0])!.px / pixels).toBeGreaterThanOrEqual(0.126);
      for (const { px } of boxes) expect(px / pixels).toBeGreaterThanOrEqual(0.09);
    }
  });

  it('an arrow to the right stands at the right end, any other at the left', () => {
    for (const label of LABELS) {
      if (!label.arrow) continue;
      const { boxes } = inked(label, 0.6);
      const arrow = boxes.find(({ text }) => text === label.arrow)!;
      for (const line of boxes) if (line !== arrow) expect(arrow.minX > line.maxX).toBe(label.arrow === '→');
    }
  });
});
