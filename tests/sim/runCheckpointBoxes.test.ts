/** A restock job of more than one box: today it has one, and a checkpoint must not count on that. */
import { expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { canSaveRun } from '../../src/sim/runCheckpoint';
import type { GameState, ShiftJob } from '../../src/sim/types';
import { seeded } from './playRuns';

vi.mock('../../src/sim/config', async (original) => ({ ...await original<object>(), STOCKROOM_BOXES_PER_JOB: 3 }));

/** A settled report with these two jobs begun and the other two not. */
function reportWith(...begun: Partial<ShiftJob>[]): GameState {
  const shift = dispatch(createInitialState(seeded(1)), { type: 'START_SHIFT', playerId: P });
  const list = shift.jobs.list.map((job, target): ShiftJob => ({ ...job, type: 'take_trash', target, ...begun[target] }));
  return dispatch({ ...shift, tickets: shift.quota, jobs: { ...shift.jobs, list } }, { type: 'CLOCK_OUT', playerId: P });
}

it.each<[string, number, Partial<ShiftJob>, boolean]>([
  ['between two boxes the hands are free for a bag', 2, { progress: 1 }, true],
  ['between two boxes the hands are free for glasses', 4, { type: 'collect_glasses', target: 0, progress: 2 }, true],
  ['a box and a bag are too much', 3, { progress: 1 }, false],
  ['a box and a glass are too much', 1, { type: 'collect_glasses', target: 0, progress: 1 }, false],
])('%s', (_, progress, other, fits) => {
  expect(canSaveRun(reportWith({ type: 'restock_stockroom', target: 0, progress }, other))).toBe(fits);
});
