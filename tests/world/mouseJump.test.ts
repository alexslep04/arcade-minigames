import { describe, expect, it } from 'vitest';
import { MouseJumpFilter } from '../../src/world/mouseJump';

type Move = [ms: number, x: number, y?: number];

/** What is let through of those mouse events in all, and what was thrown away. */
function run(moves: readonly Move[]) {
  const dropped: number[] = [];
  const filter = new MouseJumpFilter((x) => dropped.push(x));
  const sum = { x: 0, y: 0 };
  const each = moves.map(([ms, x, y = 0]) => {
    const out = filter.pass(x, y, ms);
    sum.x += out.x;
    sum.y += out.y;
    return out.x;
  });
  return { sum, each, dropped };
}
const steady = (from: number, count: number, x: number, every = 16): Move[] =>
  Array.from({ length: count }, (_, i) => [from + i * every, x]);

describe('MouseJumpFilter', () => {
  it('drops one huge event amid small ones, whichever way it points', () => {
    for (const jump of [960, -960, 300]) {
      const { sum, dropped } = run([...steady(0, 5, 8), [80, jump], ...steady(96, 5, 8)]);
      expect(sum.x).toBe(80);
      expect(dropped).toEqual([jump]);
    }
    expect(run([[0, 3, 3], [16, 0, -540], [32, 3, 3]]).sum).toEqual({ x: 6, y: 6 });
  });

  it('drops a jump there and back', () => {
    expect(run([...steady(0, 5, 8), [80, 1215], [96, -1215], ...steady(112, 5, 8)]).sum.x).toBe(80);
  });

  it('drops a jump as the first event, and one after a rest', () => {
    expect(run([[0, 900], ...steady(16, 3, 5)]).sum.x).toBe(15);
    expect(run([...steady(0, 3, 5), [2000, 900], ...steady(2016, 3, 5)]).sum.x).toBe(30);
  });

  it('drops a jump against a turn that is under way, after a slow frame too', () => {
    for (const [turn, jump, gap] of [[200, -960, 16], [100, -400, 16], [65, -960, 60]]) {
      const { sum, dropped } = run([...steady(0, 5, turn), [64 + gap, jump], ...steady(80 + gap, 5, turn)]);
      expect(sum.x).toBe(10 * turn);
      expect(dropped).toEqual([jump]);
    }
  });

  it('a hard turn back from one event to the next loses nothing', () => {
    expect(run([...steady(0, 4, 400), ...steady(64, 4, -400)]).sum.x).toBe(0);
  });

  it('a real flick is let through whole, and at once, when it speeds up over some events', () => {
    const flick = [5, 30, 120, 400, 900, 1000, 700, 200, 40, 5];
    const { each, dropped } = run(flick.map((x, i): Move => [i * 16, x]));
    expect(each).toEqual(flick);
    expect(dropped).toEqual([]);
  });

  it('a flick from rest to full speed in one event loses nothing: it comes one event late', () => {
    const { each, sum } = run([[1000, 600], [1016, 700], [1032, 300], [1048, 20]]);
    expect(each).toEqual([0, 1300, 300, 20]);
    expect(sum.x).toBe(1620);
  });

  it('a turn that a slow frame put together in one event is let through', () => {
    // 5 pixels a millisecond all along, 120 ms of it in one event.
    expect(run([...steady(0, 4, 80), [168, 600], ...steady(184, 3, 80)]).sum.x).toBe(4 * 80 + 600 + 3 * 80);
  });

  it('shaking the mouse hard left and right is let through', () => {
    const shake = [10, 60, 250, 450, 250, -60, -300, -450, -250, 60, 300, 450];
    expect(run(shake.map((x, i): Move => [i * 16, x])).each).toEqual(shake);
  });

  it('small moves are never touched, however uneven or close together', () => {
    const moves: Move[] = [[0, 1], [0, 200], [0.1, -200], [500, 3], [501, 240], [1, 2]];
    expect(run(moves).each).toEqual(moves.map(([, x]) => x));
  });

  it('forgets what it held back on reset', () => {
    const filter = new MouseJumpFilter();
    expect(filter.pass(900, 0, 0)).toEqual({ x: 0, y: 0 });
    filter.reset();
    expect(filter.pass(900, 0, 16)).toEqual({ x: 0, y: 0 });
  });
});
