/** V7 Task 12: Restock the Bar and Load Ticket Rolls, the two jobs that start in storage. */
import { describe, expect, it } from 'vitest';
import {
  JOB_REWARD_CENTS,
  JOBS_PER_SHIFT,
  LOCAL_PLAYER_ID as playerId,
  TOTAL_ARCADE_CABINET_SLOTS as SLOTS,
} from '../../src/sim/config';
import { createCabinetEconomy, randomBreakdowns } from '../../src/sim/cabinets';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { handsFullReason, heldItem } from '../../src/sim/equipment';
import {
  canLoadTicketRoll,
  generateShiftJobs,
  isItemJobType,
  JOB_ITEM_KIND,
  JOB_TYPES,
  jobTargetCount,
  jobTool,
  jobTypeCap,
  openJobTargets,
  repairSlots,
} from '../../src/sim/jobs';
import { lockerBlockedReason } from '../../src/sim/locker';
import { hasJobPass } from '../../src/sim/staffWing';
import type { GameState, JobTarget, JobType, ShiftJob, ToolId } from '../../src/sim/types';
import { withTool } from './testHelpers';

const STORAGE_JOBS = ['restock_bar', 'load_ticket_rolls'] as const;
const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

function shift(specs: [JobType, number][], tool: ToolId | null = null): GameState {
  const base = createInitialState(() => 0.5);
  const list = specs.map(([type, target], i): ShiftJob => ({ id: `job_${i}`, type, target, status: 'open', progress: 0 }));
  const broken = base.cabinets.broken.map((_, slot) => specs.some(([type, target]) => type === 'repair' && target === slot));
  return withTool({ ...base, phase: 'shift', cabinets: { ...base.cabinets, broken }, jobs: { ...base.jobs, list } }, playerId, tool);
}
const breakSlot = (s: GameState, slot: number): GameState =>
  ({ ...s, cabinets: { ...s.cabinets, broken: s.cabinets.broken.map((b, i) => b || i === slot) } });

const take = (s: GameState, jobId = 'job_0') => dispatch(s, { type: 'JOB_TAKE_ITEM', playerId, jobId });
const deliver = (s: GameState, jobId = 'job_0') => dispatch(s, { type: 'JOB_DELIVER_ITEM', playerId, jobId });
const cash = (s: GameState) => s.players[playerId].cashCents;

describe('the pool with the two storage jobs', () => {
  it('they join it last, need no tool, pay $3 and give no pass', () => {
    expect(JOB_TYPES.slice(-2)).toEqual([...STORAGE_JOBS]);
    expect(STORAGE_JOBS.map((type) => [jobTool(type), JOB_REWARD_CENTS[type], isItemJobType(type), JOB_ITEM_KIND[type]])).toEqual([
      [null, 300, true, 'bottle_crate'], [null, 300, true, 'ticket_roll'],
    ]);
    // One bar, and any cabinet.
    expect(STORAGE_JOBS.map((type) => [jobTargetCount(type, SLOTS), jobTypeCap(type, SLOTS)])).toEqual([[1, 1], [SLOTS, 2]]);
    const state = shift([['restock_bar', 0], ['load_ticket_rolls', 4]]);
    for (const room of ['security_room', 'manager_office', 'electrical_room', 'vault'] as const) {
      expect(hasJobPass(state, playerId, room), room).toBe(false);
    }
  });

  it('the types are drawn evenly from every type a board can still take', () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const rng = seeded(seed * 7919);
      const types: JobType[] = [];
      for (let i = 0; i < JOBS_PER_SHIFT; i++) {
        const pool = JOB_TYPES.filter((type) => types.filter((t) => t === type).length < jobTypeCap(type, SLOTS));
        types.push(pool[Math.floor(rng() * pool.length)]);
      }
      expect(generateShiftJobs(seeded(seed * 7919), SLOTS, []).map((j) => j.type), `seed ${seed}`).toEqual(types);
    }
  });

  it('every type is as likely as any other on a first draw', () => {
    const counts = new Map<JobType, number>();
    const N = 12_000;
    for (let i = 0; i < N; i++) {
      let draws = 0;
      const [{ type }] = generateShiftJobs(() => (draws++ === 0 ? (i + 0.5) / N : 0.5), SLOTS, []);
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    for (const type of JOB_TYPES) expect(Math.abs(counts.get(type)! - N / 12), type).toBeLessThanOrEqual(12);
  });

  it('the rolls go to a cabinet nobody repairs, plays or finds broken', () => {
    const repairTaken: JobTarget[] = Array.from({ length: SLOTS - 3 }, (_, target) => ({ type: 'repair', target }));
    let rolls = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const jobs = generateShiftJobs(seeded(seed * 7919), SLOTS, [], repairTaken);
      const slots = jobs.filter((j) => j.type === 'load_ticket_rolls' || j.type === 'repair').map((j) => j.target);
      expect(new Set(slots).size, `seed ${seed}`).toBe(slots.length);
      for (const slot of slots) expect(slot).toBeGreaterThanOrEqual(SLOTS - 3);
      rolls += jobs.filter((j) => j.type === 'load_ticket_rolls').length;
    }
    expect(rolls).toBeGreaterThan(300);
  });

  it.each([0, 1, 2])('always finds four jobs with %i cabinets free', (free) => {
    const taken: JobTarget[] = Array.from({ length: SLOTS - free }, (_, target) => ({ type: 'repair', target }));
    for (let seed = 1; seed <= 1000; seed++) {
      const jobs = generateShiftJobs(seeded(seed * 7919), SLOTS, [], taken);
      expect(jobs.every((j) => Number.isInteger(j.target)), `seed ${seed}`).toBe(true);
      expect(jobs.filter((j) => j.type === 'load_ticket_rolls' || j.type === 'repair').length).toBeLessThanOrEqual(free);
    }
  });

  it('a new board never marks a cabinet the last one had a roll loaded at', () => {
    const taken: JobTarget[] = [{ type: 'load_ticket_rolls', target: 5 }];
    const drawn = new Set<number>();
    for (let seed = 1; seed <= 3000; seed++) {
      for (const j of generateShiftJobs(seeded(seed * 7919), SLOTS, [], taken)) {
        if (j.type === 'load_ticket_rolls') drawn.add(j.target);
      }
    }
    expect(drawn.size).toBe(SLOTS - 1);
    expect(drawn.has(5)).toBe(false);
  });
});

describe('carrying and handing in', () => {
  const CASES = [
    ['restock_bar', 0, 'bottle_crate', 'Deliver the bottle crate first'],
    ['load_ticket_rolls', 7, 'ticket_roll', 'Load the ticket roll first'],
  ] as const;

  it.each(CASES)('%s: taken, carried and handed in for three dollars', (type, target, kind, reason) => {
    const state = shift([[type, target], ['repair', 3]]);
    expect(deliver(state)).toBe(state);
    const taken = take(state);
    expect(heldItem(taken, playerId)).toEqual({ kind, jobId: 'job_0' });
    expect(handsFullReason(taken, playerId)).toBe(reason);
    expect(take(taken)).toBe(taken);
    expect(dispatch(taken, { type: 'TAKE_TOOL', playerId, tool: 'mop' })).toBe(taken);
    expect(lockerBlockedReason(taken, playerId, 'store', { kind: 'tool' })).toBe(reason);
    expect(dispatch(taken, { type: 'JOB_COMPLETE', playerId, jobId: 'job_0' })).toBe(taken);
    expect(deliver(taken, 'job_1')).toBe(taken);

    const done = deliver(taken);
    expect(done.jobs.list[0].status).toBe('done');
    expect(heldItem(done, playerId)).toBeNull();
    expect(cash(done)).toBe(cash(state) + 300);
    expect(done.tickets).toBe(state.tickets);
    expect(deliver(done)).toBe(done);
  });

  it.each(CASES)('%s: refused with full hands, outside a shift and in a shakedown', (type, target) => {
    const mopping = shift([[type, target]], 'mop');
    expect(take(mopping)).toBe(mopping);
    const idle: GameState = { ...shift([[type, target]]), phase: 'pre_shift' };
    expect(take(idle)).toBe(idle);
    const taken = take(shift([[type, target]]));
    const caught = dispatch(dispatch(taken, { type: 'MARK_OUTFIT_WANTED', playerId }), { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(caught.players[playerId].crime.shakedownActive).toBe(true);
    expect(deliver(caught)).toBe(caught);
  });

  it.each(CASES)('%s: job and item are gone at a new shift, with no fine', (type, target) => {
    const base = shift([[type, target]]);
    const ended = dispatch(take({ ...base, tickets: base.quota }), { type: 'CLOCK_OUT', playerId });
    expect(ended.phase).toBe('report');
    expect(ended.lastReport?.equipmentFineCents).toBe(0);
    const next = dispatch(ended, { type: 'NEXT_SHIFT' }, () => 0.5);
    expect(next.jobs.list.some((j) => j.type === type)).toBe(false);
    expect(heldItem(next, playerId)).toBeNull();
  });

  it('a roll loads at either of two marked cabinets', () => {
    const state = shift([['load_ticket_rolls', 7], ['load_ticket_rolls', 9]]);
    const taken = take(state);
    expect([7, 9, 8].map((slot) => canLoadTicketRoll(taken, playerId, slot))).toEqual([true, true, false]);
    const done = deliver(taken, 'job_1');
    expect(done.jobs.list.map((j) => [j.status, j.progress])).toEqual([['open', 0], ['done', 0]]);
    expect(openJobTargets(done, 'load_ticket_rolls')).toEqual([7]);
    expect(canLoadTicketRoll(done, playerId, 7)).toBe(false);
  });
});

describe('a board with a storage job', () => {
  it('can always be finished, whatever broke down during the shift', () => {
    let boards = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const rng = seeded(seed * 7919);
      const start = createInitialState(rng);
      if (!start.jobs.list.some((j) => STORAGE_JOBS.some((type) => type === j.type))) continue;
      boards++;
      let state = dispatch(start, { type: 'START_SHIFT', playerId });
      for (let t = 0; t < 700; t += 20) {
        state = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 20 }, rng);
        for (const slot of openJobTargets(state, 'load_ticket_rolls')) expect(state.cabinets.broken[slot], `seed ${seed}`).toBe(false);
      }
      expect(state.cabinets.broken.some(Boolean)).toBe(true);
      for (const { id, type } of state.jobs.list) {
        const tool = jobTool(type);
        if (tool) state = withTool(state, playerId, tool);
        else if (type === 'collect_glasses') for (let i = 0; i < 3; i++) state = dispatch(state, { type: 'JOB_PICK_GLASS', playerId });
        for (let i = 0; i < 2 && isItemJobType(type); i++) state = deliver(take(state, id), id);
        state = dispatch(state, { type: 'JOB_COMPLETE', playerId, jobId: id });
        if (tool) state = dispatch(state, { type: 'RETURN_TOOL', playerId, tool });
        expect(state.jobs.list.find((j) => j.id === id)?.status, `seed ${seed}, ${type}`).toBe('done');
      }
      expect(state.jobs.bonusAwarded).toBe(true);
    }
    expect(boards).toBeGreaterThan(100);
  });
});

describe('a marked cabinet that breaks', () => {
  it('it does not, while the roll is due; afterwards it may', () => {
    const state = shift([['load_ticket_rolls', 0], ['clean_spill', 1]]);
    const due: GameState = { ...state, cabinets: createCabinetEconomy(SLOTS, () => 0) };
    const tick = (s: GameState) => dispatch(s, { type: 'TICK_TIMER', deltaSeconds: 120 }, () => 0).cabinets.broken.indexOf(true);
    expect(tick(due)).toBe(1);
    expect(tick(deliver(take(due)))).toBe(0);
  });

  it('one broken all the same takes no roll until a worker has fixed it', () => {
    const taken = breakSlot(take(shift([['load_ticket_rolls', 7], ['clean_spill', 1]])), 7);
    expect(canLoadTicketRoll(taken, playerId, 7)).toBe(false);
    expect(deliver(taken)).toBe(taken);
    expect(randomBreakdowns(taken)).toEqual([7]);
    const fixed = dispatch(taken, { type: 'WORKER_REPAIR_CABINET', slotIndex: 7 });
    expect(deliver(fixed).jobs.list[0].status).toBe('done');
  });

  it('it loads in the dark, as a repair goes on there', () => {
    const taken = take(shift([['load_ticket_rolls', 7], ['clean_spill', 1]]));
    const dark: GameState = { ...taken, power: { ...taken.power, outage: true } };
    expect(canLoadTicketRoll(dark, playerId, 7)).toBe(true);
    expect(deliver(dark).jobs.list[0].status).toBe('done');
  });

  it('a new board marks none that is broken or in use', () => {
    const done = shift([['restock_bar', 0], ['load_ticket_rolls', 5]]);
    const finished: GameState = {
      ...breakSlot(done, 1),
      jobs: { ...done.jobs, bonusAwarded: true, list: done.jobs.list.map((j) => ({ ...j, status: 'done' as const })) },
    };
    let rolls = 0;
    for (let seed = 1; seed <= 1500; seed++) {
      const next = dispatch(finished, { type: 'JOBS_REFRESH', playerId, busyTargets: [{ type: 'repair', target: 2 }] }, seeded(seed));
      const slots = openJobTargets(next, 'load_ticket_rolls');
      for (const slot of slots) {
        expect([1, 2, 5]).not.toContain(slot);
        expect(next.cabinets.broken[slot]).toBe(false);
        expect(repairSlots(next.jobs.list)).not.toContain(slot);
      }
      expect(openJobTargets(next, 'restock_bar')).toEqual([]);
      rolls += slots.length;
    }
    expect(rolls).toBeGreaterThan(100);
  });
});
