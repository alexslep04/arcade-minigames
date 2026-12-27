import { describe, expect, it } from 'vitest';
import {
  JOBS_PER_SHIFT,
  LOCAL_PLAYER_ID as playerId,
  SPILL_SPOT_COUNT,
  STOCKROOM_BOXES_PER_JOB,
  TOTAL_ARCADE_CABINET_SLOTS as SLOTS,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { handsFullReason, heldItem } from '../../src/sim/equipment';
import { generateShiftJobs, JOB_TYPES, jobTypeCap } from '../../src/sim/jobs';
import { lockerBlockedReason } from '../../src/sim/locker';
import { hasJobPass } from '../../src/sim/staffWing';
import type { GameState, JobType, ShiftJob, ToolId } from '../../src/sim/types';
import { SPILL_SPOTS } from '../../src/world/jobSpots';
import { withTool } from './testHelpers';

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

function shift(specs: [JobType, number][], tool: ToolId | null = null): GameState {
  const base = createInitialState(() => 0.5);
  const list = specs.map(([type, target], i): ShiftJob => ({ id: `job_${i}`, type, target, status: 'open', progress: 0 }));
  return withTool({ ...base, phase: 'shift', jobs: { ...base.jobs, list } }, playerId, tool);
}

const take = (s: GameState, jobId = 'job_0') => dispatch(s, { type: 'JOB_TAKE_ITEM', playerId, jobId });
const deliver = (s: GameState, jobId = 'job_0') => dispatch(s, { type: 'JOB_DELIVER_ITEM', playerId, jobId });
const complete = (s: GameState, jobId = 'job_0') => dispatch(s, { type: 'JOB_COMPLETE', playerId, jobId });
const cash = (s: GameState) => s.players[playerId].cashCents;

const RESTOCK: [JobType, number][] = [['restock_stockroom', 0], ['repair', 3]];

describe('Restock the Prize Counter (V4E)', () => {
  it('restock_stockroom joins the pool and job generation still draws exactly two values per job', () => {
    expect(JOB_TYPES.at(-1)).toBe('restock_stockroom');
    expect(JOB_TYPES).toHaveLength(10);
    expect(jobTypeCap('restock_stockroom', SLOTS)).toBe(1);
    let restocks = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const rng = seeded(seed * 7919);
      let draws = 0;
      const jobs = generateShiftJobs(() => (++draws, rng()), SLOTS, []);
      expect(draws).toBe(2 * JOBS_PER_SHIFT);
      const mine = jobs.filter((j) => j.type === 'restock_stockroom');
      expect(mine.length).toBeLessThanOrEqual(1);
      for (const j of mine) expect(j).toMatchObject({ target: 0, status: 'open', progress: 0 });
      restocks += mine.length;
    }
    expect(restocks).toBeGreaterThan(0);
  });

  it('two boxes one at a time finish the job and pay $3', () => {
    expect(STOCKROOM_BOXES_PER_JOB).toBe(2);
    const state = shift(RESTOCK);
    expect(heldItem(state, playerId)).toBeNull();
    // Nothing to deliver yet.
    expect(deliver(state)).toBe(state);

    const first = take(state);
    expect(first.jobs.list[0]).toMatchObject({ status: 'open', progress: 1 });
    expect(heldItem(first, playerId)).toEqual({ kind: 'prize_box', jobId: 'job_0', delivered: 0 });

    const half = deliver(first);
    expect(half.jobs.list[0]).toMatchObject({ status: 'open', progress: 2 });
    expect(heldItem(half, playerId)).toBeNull();
    expect(handsFullReason(half, playerId)).toBeNull();
    expect(cash(half)).toBe(cash(state));
    // Empty hands deliver nothing, and nothing but a delivery finishes it.
    expect(deliver(half)).toBe(half);
    expect(complete(half)).toBe(half);

    const second = take(half);
    expect(second.jobs.list[0]).toMatchObject({ status: 'open', progress: 3 });
    expect(heldItem(second, playerId)).toEqual({ kind: 'prize_box', jobId: 'job_0', delivered: 1 });
    expect(complete(second)).toBe(second);

    const done = deliver(second);
    expect(done.jobs.list[0]).toMatchObject({ status: 'done', progress: 4 });
    expect(heldItem(done, playerId)).toBeNull();
    expect(cash(done)).toBe(cash(state) + 300);
    expect(take(done)).toBe(done);
    expect(deliver(done)).toBe(done);
  });

  it('one box at a time: a second take with a box in hand is refused', () => {
    for (const start of [shift(RESTOCK), deliver(take(shift(RESTOCK)))]) {
      const taken = take(start);
      expect(taken).not.toBe(start);
      expect(take(taken)).toBe(taken);
      expect(handsFullReason(taken, playerId)).toBe('Deliver the prize box first');
      // Nor a tool, which has the same hands to fill.
      expect(dispatch(taken, { type: 'TAKE_TOOL', playerId, tool: 'mop' })).toBe(taken);
    }
    const mopping = shift(RESTOCK, 'mop');
    expect(take(mopping)).toBe(mopping);
  });

  it('between boxes the hands are free for another job', () => {
    const half = deliver(take(shift([['restock_stockroom', 0], ['restock_vending', 1]])));
    const crate = take(half, 'job_1');
    expect(heldItem(crate, playerId)).toEqual({ kind: 'crate', jobId: 'job_1' });
    // The crate is no prize box, and the box count stands.
    expect(deliver(crate)).toBe(crate);
    expect(take(crate)).toBe(crate);
    expect(deliver(crate, 'job_1').jobs.list.map((j) => [j.status, j.progress])).toEqual([['open', 2], ['done', 1]]);
  });

  it('a prize box in hand at the bell is gone next shift and cannot go in the locker', () => {
    const base = shift(RESTOCK);
    const carrying = take({ ...base, tickets: base.quota });
    expect(lockerBlockedReason(carrying, playerId, 'store', { kind: 'tool' })).toBe('Deliver the prize box first');
    expect(dispatch(carrying, { type: 'LOCKER_STORE', playerId, item: { kind: 'tool' } })).toBe(carrying);

    const ended = dispatch(carrying, { type: 'TICK_TIMER', deltaSeconds: 9999 });
    expect(ended.phase).toBe('report');
    expect(ended.lastReport?.equipmentFineCents).toBe(0);
    // Every type draw takes the last of the pool, so the next shift has a restock job of its own.
    const next = dispatch(ended, { type: 'NEXT_SHIFT' }, () => 0.999999);
    expect(next.jobs.list.find((j) => j.type === 'restock_stockroom')).toMatchObject({ status: 'open', progress: 0 });
    expect(heldItem(next, playerId)).toBeNull();
  });

  it('gives no pass into a locked room', () => {
    const state = shift(RESTOCK);
    for (const room of ['security_room', 'manager_office', 'electrical_room'] as const) {
      expect(hasJobPass(state, playerId, room), room).toBe(false);
    }
  });

  it('the casino spill spot can host a clean_spill job', () => {
    expect(SPILL_SPOT_COUNT).toBe(9);
    expect(SPILL_SPOTS[8]).toEqual({ x: 31.2, z: -10.5, area: 'restrooms' });
    const drawn = new Set<number>();
    for (let seed = 1; seed <= 500; seed++) {
      for (const j of generateShiftJobs(seeded(seed * 7919), SLOTS, [])) {
        if (j.type === 'clean_spill') drawn.add(j.target);
      }
    }
    expect([...drawn].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const state = shift([['clean_spill', 8], ['repair', 3]], 'mop');
    expect(complete(state).jobs.list[0].status).toBe('done');
  });
});
