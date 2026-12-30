import { describe, expect, it } from 'vitest';
import { flatDistance, type XZ } from '../../src/world/floors';
import type { LiftGuard } from '../../src/world/goodsLift';
import {
  VENT_CRAWL_SECONDS, VENT_FADE_SECONDS, VENT_HOLD_SECONDS, VentCrawl, guardsForVent, otherVentEnd, ventEnd, type VentEnds,
} from '../../src/world/vent';

const ENDS: VentEnds = [
  { id: 'vent_restroom', x: 0, z: 0, floor: 0, yaw: 0, stand: [{ x: 0, z: 0.8 }] },
  { id: 'vent_storage', x: 3, z: 40, floor: -1, yaw: 1, stand: [{ x: 3, z: 40.8 }] },
];
const [TOP, BOTTOM] = ENDS;

describe('the vent (V7 A3)', () => {
  it('has two ends', () => {
    expect(ventEnd(ENDS, 'vent_storage')).toBe(BOTTOM);
    expect(ventEnd(ENDS, 'cabinet_3')).toBeNull();
    expect(ventEnd(ENDS, null)).toBeNull();
    expect([otherVentEnd(ENDS, TOP), otherVentEnd(ENDS, BOTTOM)]).toEqual([BOTTOM, TOP]);
  });

  it.each([10, 20, 30, 60, 144, 240])('takes 4 s from end to end, at %i Hz', (hz) => {
    expect([VENT_HOLD_SECONDS, VENT_CRAWL_SECONDS]).toEqual([2, 4]);
    const crawl = new VentCrawl(TOP, BOTTOM);
    const events: [string, number][] = [];
    for (let i = 1; i <= 5 * hz && events.length < 3; i++) {
      // At one end or the other at every instant, never between.
      expect(crawl.at).toBe(events.length ? BOTTOM : TOP);
      const { darkness } = crawl;
      const event = crawl.step(1 / hz);
      if (event) events.push([event, i / hz]);
      // The last instant of the dark.
      if (event === 'light') expect([darkness, crawl.darkness]).toEqual([1, 1]);
    }
    expect(events.map(([event]) => event)).toEqual(['halfway', 'light', 'out']);
    expect([events[0][1], events[2][1]]).toEqual([2, 4]);
    expect(events[1][1]).toBeGreaterThan(3.7 - 2 / hz);
    expect(crawl.at).toBe(BOTTOM);
  });

  it('loses no event to a slow frame, and stands still when time does', () => {
    const crawl = new VentCrawl(BOTTOM, TOP);
    expect(crawl.step(0)).toBeNull();
    expect([crawl.step(9), crawl.at]).toEqual(['halfway', TOP]);
    expect(crawl.step(0)).toBeNull();
    expect([crawl.step(0.01), crawl.step(0.01)]).toEqual(['light', 'out']);
  });

  it('is dark all the way but for a moment at each end', () => {
    const crawl = new VentCrawl(TOP, BOTTOM);
    expect(crawl.darkness).toBe(0);
    crawl.step(VENT_FADE_SECONDS / 2);
    expect(crawl.darkness).toBeCloseTo(0.5, 6);
    crawl.step(VENT_FADE_SECONDS / 2);
    for (let t = VENT_FADE_SECONDS; t < VENT_CRAWL_SECONDS - VENT_FADE_SECONDS - 0.02; t += 0.01) {
      expect(crawl.darkness).toBeCloseTo(1, 6);
      crawl.step(0.01);
    }
    while (crawl.step(0.01) !== 'out');
    expect(crawl.darkness).toBeCloseTo(0, 6);
  });
});

describe('who runs to the other end of the vent', () => {
  const guard = (id: string, more: Partial<LiftGuard> = {}): LiftGuard => ({ id, x: 0, z: 3, after: true, sinceSeen: 0, ...more });
  const walk = (a: XZ, b: XZ) => flatDistance(a, b);

  it('each who is after him and saw him go in, and nobody else', () => {
    expect(guardsForVent([
      guard('saw'), guard('saw just now', { sinceSeen: 2 }), guard('lost him before', { sinceSeen: 2.5 }),
      guard('near, saw nothing', { sinceSeen: null }), guard('not after him', { after: false }),
    ], TOP, ENDS, walk)).toEqual([{ id: 'saw', to: -1 }, { id: 'saw just now', to: -1 }]);
    expect(guardsForVent([guard('below', { floor: -1 })], BOTTOM, ENDS, walk)).toEqual([{ id: 'below', to: 0 }]);
  });

  it('not one who has no way there', () => {
    expect(guardsForVent([guard('cut off')], TOP, ENDS, () => Infinity)).toEqual([]);
  });
});
