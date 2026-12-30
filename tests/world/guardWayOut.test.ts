import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as doorWalk from '../../src/world/doorWalk';
import { DT, guardArcade, HIDDEN } from './guardArcade';

vi.mock('../../src/world/doorWalk', async (original) => {
  const actual = await original<typeof doorWalk>();
  return { ...actual, feelOutFar: vi.fn(actual.feelOutFar) };
});

/** Behind Frank, upstairs for the basement's own too: only the long search finds the way out. */
const POCKETS = [{ x: 28.5, z: 15.3, floor: 1 }, { x: 28.2, z: 15.6, floor: 1 }];

describe('several guards where no node is in reach (V4E)', () => {
  const longSearch = vi.mocked(doorWalk.feelOutFar);
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  beforeAll(async () => {
    arcade = await guardArcade({ x: 0, z: 0 });
  });
  beforeEach(() => {
    arcade.guards.reset(5);
    longSearch.mockClear();
  });

  /** Runs the guards till everyone in `stuck` has a node in reach: the seconds, and the most long searches in a frame. */
  const run = (stuck: readonly { x: number; z: number }[], limit: number) => {
    const { guards, interactables, nodes } = arcade;
    let most = 0;
    for (let t = DT; t < limit; t += DT) {
      const before = longSearch.mock.calls.length;
      guards.update(DT, HIDDEN, false);
      most = Math.max(most, longSearch.mock.calls.length - before);
      if (stuck.every((g) => nodes.some((n) => interactables.canWalk(g, n)))) return { seconds: t, most };
    }
    return { seconds: Infinity, most };
  };

  it('make one long search a frame between them, and all get out', () => {
    const all = arcade.guards.getAgents();
    all.forEach((g, i) => Object.assign(g, POCKETS[i % 2]));
    const { seconds, most } = run(all, 15);
    expect(most).toBe(1);
    expect(longSearch.mock.calls.length).toBeGreaterThanOrEqual(all.length);
    expect(seconds).toBeLessThan(15);
  });

  it('one who finds no way leaves the others their turns', () => {
    const [lost, ...others] = arcade.guards.getAgents();
    Object.assign(lost, { x: 500, z: 500 });
    others.forEach((g, i) => Object.assign(g, POCKETS[i % 2]));
    const { seconds, most } = run(others, 15);
    expect(most).toBe(1);
    expect(seconds).toBeLessThan(15);
    // Nor does he search every time he plans.
    longSearch.mockClear();
    others.forEach((g) => Object.assign(g, { x: 0, z: 0, floor: 0, path: [], pathGoal: null }));
    run([lost], 6);
    expect(longSearch.mock.calls.length).toBeLessThanOrEqual(6);
  });
});
