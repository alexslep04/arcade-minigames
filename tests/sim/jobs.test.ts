import { describe, expect, it } from 'vitest';
import {
  ALL_JOBS_BONUS_CENTS,
  ALL_JOBS_BONUS_OVERRIDE_CARDS,
  CLAW_MACHINE_COUNT,
  GLASSES_PER_JOB,
  GLASSES_SET_COUNT,
  JOB_REWARD_CENTS,
  JOBS_PER_SHIFT,
  JUKEBOX_COUNT,
  JUKEBOX_REPAIR_HOLD_SECONDS,
  LOCAL_PLAYER_ID,
  MAX_JOBS_PER_TYPE,
  PANEL_HOLD_SECONDS,
  SHIFT_DURATION_SECONDS,
  SOAP_DISPENSER_COUNT,
  SPILL_SPOT_COUNT,
  TOILET_COUNT,
  TOTAL_ARCADE_CABINET_SLOTS,
  TRASH_BIN_COUNT,
  TRASH_PULL_HOLD_SECONDS,
  UNCLOG_HOLD_SECONDS,
  VENDING_MACHINE_COUNT,
} from '../../src/sim/config';
import { createCabinetEconomy } from '../../src/sim/cabinets';
import { createInitialState, dispatch } from '../../src/sim/engine';
import {
  boardNumber,
  countedJobs,
  generateShiftJobs,
  glassPickJob,
  isBoardFinished,
  isItemJobType,
  isJammedClaw,
  JOB_ACTION_LABELS,
  JOB_ITEM_KIND,
  JOB_TYPES,
  isLegitimateAction,
  jobProtectedSlots,
  jobsDoneCount,
  jobsDoneThisShift,
  jobTargetCount,
  jobTool,
  jobTypeCap,
  openJobCount,
  openJobTargets,
  panelEntries,
  restorePowerJob,
  type PanelActionKind,
} from '../../src/sim/jobs';
import { handsFullReason, heldItem, missingRequirement } from '../../src/sim/equipment';
import type { GameState, JobStatus, JobType, PlayerState, ShiftJob, ToolId } from '../../src/sim/types';
import { withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

function job(n: number, type: JobType, target: number, status: JobStatus = 'open'): ShiftJob {
  return { id: `job_${n}`, type, target, status, progress: 0 };
}

const STANDARD: ShiftJob[] = [
  job(0, 'repair', 3),
  job(1, 'clean_spill', 7),
  job(2, 'unjam_claw', 1),
  job(3, 'collect_glasses', 2),
];

describe('jobTool', () => {
  it('each job names the tool it needs', () => {
    expect(JOB_TYPES.map(jobTool)).toEqual([
      'toolkit', 'mop', 'toolkit', null, null, 'jukeboxKey', null, null, 'plunger', null, null, null,
    ]);
    expect(jobTool('restore_power')).toBe('repairKit');
  });
});

/** A shift in progress with a fixed job list; repair targets start broken. */
function shift(list: ShiftJob[] = STANDARD, overrides: Partial<GameState> = {}): GameState {
  const base = createInitialState(() => 0.5);
  const broken = base.cabinets.broken.map((_, slot) =>
    list.some((j) => j.type === 'repair' && j.target === slot && j.status === 'open'));
  const state: GameState = {
    ...base,
    phase: 'shift',
    cabinets: { ...base.cabinets, broken },
    jobs: { list, bonusAwarded: false, previousRepairSlots: [] },
    ...overrides,
  };
  return state;
}

const holding = (s: GameState, tool: ToolId) => withTool(s, playerId, tool);

const me = (state: GameState): PlayerState => state.players[playerId];

function withStaff(state: GameState, patch: Partial<PlayerState['staff']>): GameState {
  const player = me(state);
  return { ...state, players: { [playerId]: { ...player, staff: { ...player.staff, ...patch } } } };
}

const complete = (s: GameState, jobId: string) => dispatch(s, { type: 'JOB_COMPLETE', playerId, jobId });
const pick = (s: GameState) => dispatch(s, { type: 'JOB_PICK_GLASS', playerId });
const takeItem = (s: GameState, jobId: string) => dispatch(s, { type: 'JOB_TAKE_ITEM', playerId, jobId });
const deliver = (s: GameState, jobId: string) => dispatch(s, { type: 'JOB_DELIVER_ITEM', playerId, jobId });
const expire = (s: GameState) => dispatch(s, { type: 'TICK_TIMER', deltaSeconds: 9999 });

describe('V3B job constants', () => {
  it('uses the spec values verbatim', () => {
    expect(JOBS_PER_SHIFT).toBe(4);
    expect(MAX_JOBS_PER_TYPE).toBe(2);
    expect(ALL_JOBS_BONUS_CENTS).toBe(500);
    expect(ALL_JOBS_BONUS_OVERRIDE_CARDS).toBe(1);
    expect([SPILL_SPOT_COUNT, GLASSES_SET_COUNT, GLASSES_PER_JOB, CLAW_MACHINE_COUNT])
      .toEqual([9, 4, 3, 3]);
    expect([TRASH_BIN_COUNT, JUKEBOX_COUNT, VENDING_MACHINE_COUNT, SOAP_DISPENSER_COUNT, TOILET_COUNT])
      .toEqual([6, 1, 6, 6, 10]);
    expect([TRASH_PULL_HOLD_SECONDS, JUKEBOX_REPAIR_HOLD_SECONDS, UNCLOG_HOLD_SECONDS]).toEqual([1, 3, 3]);
  });

  it('the pool has twelve types with their pay', () => {
    expect(JOB_TYPES).toEqual([
      'repair', 'clean_spill', 'unjam_claw', 'collect_glasses',
      'take_trash', 'repair_jukebox', 'restock_vending', 'refill_soap', 'unclog_toilet',
      'restock_stockroom', 'restock_bar', 'load_ticket_rolls',
    ]);
    expect(JOB_REWARD_CENTS).toEqual({
      repair: 400, clean_spill: 300, unjam_claw: 300, collect_glasses: 300,
      take_trash: 300, repair_jukebox: 400, restock_vending: 300, refill_soap: 300, unclog_toilet: 300,
      restock_stockroom: 300, restore_power: 300, restock_bar: 300, load_ticket_rolls: 300,
    });
  });

  it('names the item of each item job', () => {
    expect(JOB_ITEM_KIND).toEqual({
      take_trash: 'trash', restock_vending: 'crate', refill_soap: 'soap', restock_stockroom: 'prize_box',
      restock_bar: 'bottle_crate', load_ticket_rolls: 'ticket_roll',
    });
    expect(JOB_TYPES.filter(isItemJobType)).toEqual([
      'take_trash', 'restock_vending', 'refill_soap', 'restock_stockroom', 'restock_bar', 'load_ticket_rolls',
    ]);
  });
});

const SLOTS = TOTAL_ARCADE_CABINET_SLOTS;

describe('generateShiftJobs', () => {
  it('never generates a coin box job', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 500; seed++) {
      const rng = seeded(seed * 7919);
      let previous: number[] = [];
      for (let shiftNo = 0; shiftNo < 10; shiftNo++) {
        const jobs = generateShiftJobs(rng, SLOTS, previous);
        for (const j of jobs) seen.add(j.type);
        previous = jobs.filter((j) => j.type === 'repair').map((j) => j.target);
      }
    }
    expect([...seen].sort()).toEqual([...JOB_TYPES].sort());
  });

  it('draws exactly two values per job', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const rng = seeded(seed * 104729);
      let draws = 0;
      generateShiftJobs(() => (++draws, rng()), SLOTS, []);
      expect(draws).toBe(2 * JOBS_PER_SHIFT);
    }
  });

  it('caps each type at MAX_JOBS_PER_TYPE and the jukebox at one job', () => {
    expect(jobTypeCap('repair_jukebox', SLOTS)).toBe(1);
    expect(jobTypeCap('repair', SLOTS)).toBe(2);
    expect(jobTargetCount('repair', SLOTS)).toBe(SLOTS);
    const seen = new Set<JobType>();
    let most = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const jobs = generateShiftJobs(seeded(seed * 7919), SLOTS, []);
      const count = (type: JobType) => jobs.filter((j) => j.type === type).length;
      for (const j of jobs) {
        seen.add(j.type);
        most = Math.max(most, count(j.type));
        if (j.target < 0 || j.target >= jobTargetCount(j.type, SLOTS)) throw new Error(`seed ${seed}: ${j.type} ${j.target}`);
      }
      expect(count('repair_jukebox'), `seed ${seed}`).toBeLessThanOrEqual(1);
    }
    expect(most).toBe(MAX_JOBS_PER_TYPE);
    expect(seen).toEqual(new Set(JOB_TYPES));
  });

  it('still caps each type at MAX_JOBS_PER_TYPE and keeps repair targets off previous ones', () => {
    const previous = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const limits: Record<JobType, number> = {
      repair: 42, clean_spill: 9, unjam_claw: 3, collect_glasses: 4,
      take_trash: 6, repair_jukebox: 1, restock_vending: 6, refill_soap: 6, unclog_toilet: 10,
      restock_stockroom: 1, restore_power: 1, restock_bar: 1, load_ticket_rolls: 42,
    };
    const seen = new Set<JobType>();
    for (let seed = 1; seed <= 200; seed++) {
      const jobs = generateShiftJobs(seeded(seed * 7919), 42, previous);
      expect(jobs.map((j) => j.id)).toEqual(['job_0', 'job_1', 'job_2', 'job_3']);
      for (const j of jobs) {
        seen.add(j.type);
        expect(j.status).toBe('open');
        expect(j.progress).toBe(0);
        expect(Number.isInteger(j.target)).toBe(true);
        expect(j.target).toBeGreaterThanOrEqual(0);
        expect(j.target).toBeLessThan(limits[j.type]);
        const sameType = jobs.filter((o) => o.type === j.type);
        expect(sameType.length).toBeLessThanOrEqual(MAX_JOBS_PER_TYPE);
        expect(new Set(sameType.map((o) => o.target)).size).toBe(sameType.length);
      }
      const repairs = jobs.filter((j) => j.type === 'repair').map((j) => j.target);
      for (const slot of repairs) expect(previous).not.toContain(slot);
    }
    expect(seen.size).toBe(12);
  });

  it.each([0, 0.5, 0.999999])('terminates with exactly 8 draws for a constant rng of %s', (value) => {
    let draws = 0;
    const jobs = generateShiftJobs(() => (++draws, value), 42, []);
    expect(draws).toBe(8);
    expect(jobs).toHaveLength(4);
  });
});

describe('jobs at shift start', () => {
  const repairSlots = (s: GameState) =>
    s.jobs.list.filter((j) => j.type === 'repair').map((j) => j.target);
  const brokenSlots = (s: GameState) =>
    s.cabinets.broken.flatMap((b, i) => (b ? [i] : []));
  const sorted = (values: number[]) => [...values].sort((a, b) => a - b);

  it('breaks every repair target and remembers last shift\'s repair slots', () => {
    const first = createInitialState(() => 0);
    expect(repairSlots(first)).toEqual([0, 1]);
    expect(brokenSlots(first)).toEqual([0, 1]);
    expect(first.jobs.previousRepairSlots).toEqual([]);
    expect(first.jobs.bonusAwarded).toBe(false);

    const next = dispatch(
      { ...first, phase: 'report', jobs: { ...first.jobs, bonusAwarded: true } },
      { type: 'NEXT_SHIFT' },
      () => 0,
    );
    expect(next.jobs.previousRepairSlots).toEqual([0, 1]);
    expect(repairSlots(next)).toEqual([2, 3]);
    expect(brokenSlots(next)).toEqual([2, 3]);
    expect(next.jobs.bonusAwarded).toBe(false);
  });

  it('holds across seeded shifts', () => {
    const rng = seeded(31);
    let state = createInitialState(rng);
    for (let i = 0; i < 30; i++) {
      expect(brokenSlots(state)).toEqual(sorted(repairSlots(state)));
      const previous = repairSlots(state);
      state = dispatch({ ...state, phase: 'report' }, { type: 'NEXT_SHIFT' }, rng);
      expect(state.jobs.previousRepairSlots).toEqual(previous);
      for (const slot of repairSlots(state)) expect(previous).not.toContain(slot);
    }
  });

  it('jams exactly the open unjam targets', () => {
    const state = shift([job(0, 'unjam_claw', 1), job(1, 'unjam_claw', 2, 'done')]);
    expect([0, 1, 2].map((c) => isJammedClaw(state, c))).toEqual([false, true, false]);
  });

  it('counts open and done jobs', () => {
    const state = shift([job(0, 'repair', 3, 'done'), job(1, 'collect_glasses', 2),
      job(2, 'unjam_claw', 1, 'done'), job(3, 'clean_spill', 0)]);
    expect(openJobCount(state)).toBe(2);
    expect(jobsDoneCount(state)).toBe(2);
  });
});

describe('job actions', () => {
  it('pays a repair once and unbreaks the cabinet', () => {
    const state = shift(STANDARD, { tickets: 10, totalTicketsEarned: 5 });
    expect(state.cabinets.broken[3]).toBe(true);
    const done = complete(holding(state, 'toolkit'), 'job_0');
    expect(me(done).cashCents).toBe(me(state).cashCents + 400);
    expect(done.tickets).toBe(10);
    expect(done.cabinets.broken[3]).toBe(false);
    expect(done.jobs.list[0].status).toBe('done');
    expect(complete(done, 'job_0')).toBe(done);
  });

  it('pays spill and claw jobs', () => {
    const state = shift([job(0, 'clean_spill', 5), job(1, 'unjam_claw', 1), job(2, 'repair', 3)]);
    expect(me(complete(holding(state, 'mop'), 'job_0')).cashCents).toBe(me(state).cashCents + 300);
    const unjammed = complete(holding(state, 'toolkit'), 'job_1');
    expect(me(unjammed).cashCents).toBe(me(state).cashCents + 300);
    expect(isJammedClaw(unjammed, 1)).toBe(false);
  });

  it('ignores unknown, unequipped, wrong-phase and escorted completions', () => {
    const state = holding(shift(), 'toolkit');
    expect(complete(state, 'job_9')).toBe(state);
    // The spill needs the Mop.
    expect(complete(state, 'job_1')).toBe(state);
    expect(dispatch(state, { type: 'JOB_COMPLETE', playerId: 'nobody', jobId: 'job_0' })).toBe(state);
    const idle: GameState = { ...state, phase: 'pre_shift' };
    expect(complete(idle, 'job_0')).toBe(idle);
    const caught: GameState = {
      ...state,
      players: { [playerId]: { ...me(state), crime: { ...me(state).crime, shakedownActive: true } } },
    };
    expect(complete(caught, 'job_0')).toBe(caught);
    expect(pick(caught)).toBe(caught);
  });

  it('pays $4 for a repair or the jukebox and $3 for every other job, and no tickets', () => {
    const cases: [ShiftJob, ToolId | null, number][] = [
      [job(0, 'repair', 3), 'toolkit', 400],
      [job(0, 'unjam_claw', 1), 'toolkit', 300],
      [job(0, 'clean_spill', 0), 'mop', 300],
      [job(0, 'collect_glasses', 2), null, 300],
      [job(0, 'take_trash', 5), null, 300],
      [job(0, 'repair_jukebox', 0), 'jukeboxKey', 400],
      [job(0, 'restock_vending', 4), null, 300],
      [job(0, 'refill_soap', 1), null, 300],
      [job(0, 'unclog_toilet', 9), 'plunger', 300],
    ];
    for (const [first, tool, cents] of cases) {
      // A second open job keeps the all-jobs bonus out of it.
      let state = shift([first, job(1, 'repair', 5)]);
      if (tool) state = holding(state, tool);
      for (let i = 0; first.type === 'collect_glasses' && i < GLASSES_PER_JOB; i++) state = pick(state);
      const done = isItemJobType(first.type)
        ? deliver(takeItem(state, 'job_0'), 'job_0')
        : complete(state, 'job_0');
      expect(done.jobs.list[0].status, first.type).toBe('done');
      expect(me(done).cashCents - me(state).cashCents, first.type).toBe(cents);
      expect(done.tickets, first.type).toBe(state.tickets);
      expect(done.totalTicketsEarned, first.type).toBe(state.totalTicketsEarned);
      expect(me(done).shiftStats, first.type).toEqual(me(state).shiftStats);
    }
  });

  it('job pay is not stolen loot', () => {
    const state = holding(shift(), 'toolkit');
    const done = complete(state, 'job_0');
    expect(me(done).cashCents).toBe(me(state).cashCents + 400);
    expect(me(done).crime).toEqual(me(state).crime);
  });

  it('needs all three glasses before the job completes', () => {
    let state = shift();
    state = pick(pick(state));
    expect(state.jobs.list[3].progress).toBe(2);
    expect(complete(state, 'job_3')).toBe(state);
    state = pick(state);
    expect(state.jobs.list[3].progress).toBe(3);
    expect(pick(state)).toBe(state);
    const done = complete(state, 'job_3');
    expect(me(done).cashCents).toBe(me(state).cashCents + 300);
    expect(done.jobs.list[3].status).toBe('done');
  });
});

describe('any three glasses', () => {
  const progress = (s: GameState) => s.jobs.list.filter((j) => j.type === 'collect_glasses').map((j) => j.progress);
  const twoGlassesJobs = () => shift([job(0, 'collect_glasses', 1), job(1, 'collect_glasses', 3), job(2, 'repair', 3)]);
  const pickThree = (s: GameState) => pick(pick(pick(s)));

  it('picks count toward the job in hand, whichever set they came from', () => {
    let state = twoGlassesJobs();
    expect(glassPickJob(state)?.id).toBe('job_0');
    state = pick(state);
    expect(progress(state)).toEqual([1, 0]);
    expect(glassPickJob(state)?.id).toBe('job_0');
    state = pick(pick(state));
    expect(progress(state)).toEqual([3, 0]);
    expect(glassPickJob(state)).toBeNull();
    expect(pick(state)).toBe(state); // a full set in hand
  });

  it('the job in hand comes before an earlier open one', () => {
    const base = twoGlassesJobs();
    const list = base.jobs.list.map((j) => (j.id === 'job_1' ? { ...j, progress: 1 } : j));
    const state = { ...base, jobs: { ...base.jobs, list } };
    expect(glassPickJob(state)?.id).toBe('job_1');
    expect(progress(pick(state))).toEqual([0, 2]);
  });

  it('two jobs finish with six glasses in any order', () => {
    const start = twoGlassesJobs();
    const first = complete(pickThree(start), 'job_0');
    expect(glassPickJob(first)?.id).toBe('job_1');
    const both = complete(pickThree(first), 'job_1');
    expect(progress(both)).toEqual([3, 3]);
    expect(both.jobs.list.map((j) => j.status)).toEqual(['done', 'done', 'open']);
    expect(me(both).cashCents).toBe(me(start).cashCents + 600);
    expect(glassPickJob(both)).toBeNull();
    expect(pick(both)).toBe(both);
  });

  it('is refused with no glasses job, or outside a shift', () => {
    const none = shift([job(0, 'repair', 3)]);
    expect(glassPickJob(none)).toBeNull();
    expect(pick(none)).toBe(none);
    const idle: GameState = { ...twoGlassesJobs(), phase: 'pre_shift' };
    expect(pick(idle)).toBe(idle);
  });
});

describe('job items', () => {
  const ITEM_JOBS = [
    [job(0, 'take_trash', 3), 'trash', 'Dump the trash bag first'],
    [job(0, 'restock_vending', 1), 'crate', 'Deliver the drinks crate first'],
    [job(0, 'refill_soap', 2), 'soap', 'Refill the soap dispenser first'],
  ] as const;

  it('pulling a bag, taking a crate or a refill fills the hands', () => {
    for (const [first, kind, reason] of ITEM_JOBS) {
      const state = shift([first, job(1, first.type, 5), job(2, 'repair', 3)]);
      const taken = takeItem(state, 'job_0');
      expect(taken.jobs.list[0], kind).toMatchObject({ status: 'open', progress: 1 });
      expect(heldItem(taken, playerId)).toEqual({ kind, jobId: 'job_0' });
      expect(handsFullReason(taken, playerId)).toBe(reason);
      expect(takeItem(taken, 'job_0'), kind).toBe(taken);
      expect(takeItem(taken, 'job_1'), kind).toBe(taken);
      expect(me(taken).cashCents).toBe(me(state).cashCents);
    }
  });

  it('takes an item only for an open item job, during a shift', () => {
    const state = shift([job(0, 'repair', 3), job(1, 'take_trash', 0, 'done'), job(2, 'collect_glasses', 0), job(3, 'take_trash', 1)]);
    for (const id of ['job_0', 'job_1', 'job_2', 'job_9']) expect(takeItem(state, id), id).toBe(state);
    const idle: GameState = { ...state, phase: 'pre_shift' };
    expect(takeItem(idle, 'job_3')).toBe(idle);
  });

  it('an item job is finished only by delivering its item', () => {
    for (const [first, kind] of ITEM_JOBS) {
      const state = shift([first, job(1, 'repair', 3)]);
      expect(complete(state, 'job_0'), kind).toBe(state);
      expect(deliver(state, 'job_0'), kind).toBe(state);
      const taken = takeItem(state, 'job_0');
      expect(complete(taken, 'job_0'), kind).toBe(taken);
      const done = deliver(taken, 'job_0');
      expect(done.jobs.list[0].status, kind).toBe('done');
      expect(heldItem(done, playerId), kind).toBeNull();
      expect(deliver(done, 'job_0'), kind).toBe(done);
    }
  });

  it('delivers only to a job of the same kind', () => {
    const taken = takeItem(shift([job(0, 'restock_vending', 1), job(1, 'refill_soap', 1), job(2, 'repair', 3)]), 'job_0');
    expect(deliver(taken, 'job_1')).toBe(taken);
    expect(deliver(taken, 'job_2')).toBe(taken);
  });

  it('a crate restocks whichever SOLD OUT machine it is delivered to', () => {
    const state = shift([job(0, 'restock_vending', 1), job(1, 'restock_vending', 4)]);
    expect(openJobTargets(state, 'restock_vending')).toEqual([1, 4]);
    const done = deliver(takeItem(state, 'job_0'), 'job_1');
    expect(done.jobs.list[0]).toMatchObject({ status: 'open', progress: 0 });
    expect(done.jobs.list[1].status).toBe('done');
    expect(me(done).cashCents).toBe(me(state).cashCents + 300);
    expect(heldItem(done, playerId)).toBeNull();
    expect(openJobTargets(done, 'restock_vending')).toEqual([1]);
    // The first machine takes a new crate, and that is the last job.
    const both = deliver(takeItem(done, 'job_0'), 'job_0');
    expect(both.jobs.bonusAwarded).toBe(true);
    expect(me(both).cashCents).toBe(me(done).cashCents + 300 + ALL_JOBS_BONUS_CENTS);
  });

  it('the jukebox needs the Jukebox Key and the toilet the plunger', () => {
    const state = shift([job(0, 'repair_jukebox', 0), job(1, 'unclog_toilet', 7), job(2, 'repair', 3)]);
    expect(missingRequirement(me(state).staff, 'jukebox')).toBe('Needs the Jukebox Key');
    expect(missingRequirement(me(state).staff, 'plunge')).toBe('Needs the Plunger');
    for (const id of ['job_0', 'job_1']) {
      expect(complete(state, id), id).toBe(state);
      const wrong = holding(state, 'toolkit');
      expect(complete(wrong, id), id).toBe(wrong);
    }
    expect(me(complete(holding(state, 'jukeboxKey'), 'job_0')).cashCents).toBe(me(state).cashCents + 400);
    expect(me(complete(holding(state, 'plunger'), 'job_1')).cashCents).toBe(me(state).cashCents + 300);
  });

  it('a carried item costs nothing at shift end', () => {
    const base = shift([job(0, 'refill_soap', 2), job(1, 'repair', 3)]);
    const carrying = takeItem({ ...base, tickets: base.quota }, 'job_0');
    const ended = dispatch(carrying, { type: 'CLOCK_OUT', playerId });
    expect(ended.phase).toBe('report');
    expect(ended.lastReport?.equipmentFineCents).toBe(0);
    expect(ended.lastReport?.unreturnedTools).toEqual([]);
    expect(me(ended).nextShiftDeductionCents).toBe(0);
    const next = dispatch(ended, { type: 'NEXT_SHIFT' }, () => 0.5);
    expect(heldItem(next, playerId)).toBeNull();
  });

  it('a shakedown leaves a carried item in hand', () => {
    const taken = takeItem(shift([job(0, 'take_trash', 2)]), 'job_0');
    const wanted = dispatch(taken, { type: 'MARK_OUTFIT_WANTED', playerId });
    const caught = dispatch(wanted, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(caught).crime.shakedownActive).toBe(true);
    expect(heldItem(caught, playerId)).toEqual({ kind: 'trash', jobId: 'job_0' });
    expect(deliver(caught, 'job_0')).toBe(caught);
  });
});

describe('all-jobs bonus', () => {
  const nearly = () => shift([
    job(0, 'repair', 3, 'done'), job(1, 'collect_glasses', 2, 'done'),
    job(2, 'unjam_claw', 1, 'done'), job(3, 'clean_spill', 0),
  ]);

  it('finishing all four pays $5.00 and an Override Card once', () => {
    const state = holding(nearly(), 'mop');
    const done = complete(state, 'job_3');
    expect(me(done).cashCents).toBe(me(state).cashCents + 300 + 500);
    expect(done.tickets).toBe(state.tickets);
    expect(done.totalTicketsEarned).toBe(state.totalTicketsEarned);
    expect(me(done).shiftStats.ticketsEarned).toBe(0);
    expect(me(done).staff.overrideCards).toBe(1);
    expect(done.jobs.bonusAwarded).toBe(true);
    expect(complete(done, 'job_3')).toBe(done);
  });

  it('is not paid again when already awarded', () => {
    const state = holding(nearly(), 'mop');
    const done = complete({ ...state, jobs: { ...state.jobs, bonusAwarded: true } }, 'job_3');
    expect(me(done).cashCents).toBe(me(state).cashCents + 300);
    expect(me(done).staff.overrideCards).toBe(0);
  });

});

describe('no coin box job', () => {
  it('the panel offers no collect entry, and skimming fails no job', () => {
    expect(Object.keys(JOB_ACTION_LABELS)).toEqual(['repair', 'unjam']);
    expect(Object.keys(PANEL_HOLD_SECONDS)).not.toContain('collect');
    const state = withStaff(holding(shift(), 'skimmer'), { overrideCards: 1 });
    for (let slot = 0; slot < state.cabinets.broken.length; slot++) {
      const entries = panelEntries(state, playerId, { kind: 'cabinet', slot });
      expect(entries.map((e) => e.kind), `slot ${slot}`).not.toContain('collect');
      expect(entries.some((e) => /collect/i.test(e.label)), `slot ${slot}`).toBe(false);
    }
    const skimmed = dispatch(state, { type: 'CABINET_TAMPER', playerId, slotIndex: 7, tamper: 'skim' });
    expect(me(skimmed).crime.stolenCashCents).toBe(200);
    expect(me(skimmed).cashCents).toBe(me(state).cashCents + 200);
    expect(skimmed.jobs).toBe(state.jobs);
  });

  it('a shift that ends with the key in hand costs the key and fails no job', () => {
    const ended = expire(holding(shift(STANDARD, { tickets: 10000 }), 'cabinetKey'));
    expect(ended.jobs.list.map((j) => j.status)).toEqual(['open', 'open', 'open', 'open']);
    expect(ended.lastReport?.unreturnedTools).toEqual(['cabinetKey']);
    expect(me(ended).nextShiftDeductionCents).toBe(100);
  });

  it('a shakedown fails no job', () => {
    let state = holding(shift(), 'cabinetKey');
    state = dispatch(state, { type: 'MARK_OUTFIT_WANTED', playerId });
    const caught = dispatch(state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(caught).crime.shakedownActive).toBe(true);
    expect(caught.jobs).toBe(state.jobs);
    expect(me(caught).staff).toEqual({ heldTool: null, overrideCards: 0 });
  });
});

describe('suspicion rule', () => {
  const tampers = ['skim', 'pull', 'boost', 'wipe'] as const;

  it('allows only the assigned job action on its open target', () => {
    const { jobs } = shift();
    expect(isLegitimateAction(jobs, 'repair', 3)).toBe(true);
    expect(isLegitimateAction(jobs, 'unjam', 1)).toBe(true);
    expect(isLegitimateAction(jobs, 'repair', 7)).toBe(false);
    expect(isLegitimateAction(jobs, 'unjam', 0)).toBe(false);
    for (const kind of tampers) {
      for (const target of [3, 7, 1]) expect(isLegitimateAction(jobs, kind, target)).toBe(false);
    }
  });

  it('rejects a done job', () => {
    const { jobs } = shift([job(0, 'repair', 3, 'done'), job(1, 'unjam_claw', 1, 'done')]);
    const actions: [PanelActionKind, number][] = [['repair', 3], ['unjam', 1]];
    for (const [kind, target] of actions) expect(isLegitimateAction(jobs, kind, target)).toBe(false);
  });
});

describe('panelEntries', () => {
  const cabinet = (s: GameState, slot: number) => panelEntries(s, playerId, { kind: 'cabinet', slot });
  const claw = (s: GameState, index: number) => panelEntries(s, playerId, { kind: 'claw', claw: index });

  it('lists the four tampering actions on a cabinet with no job', () => {
    const entries = cabinet(withStaff(shift(), { overrideCards: 1 }), 7);
    expect(entries.map((e) => e.kind)).toEqual(['skim', 'pull', 'boost', 'wipe']);
    expect(entries.map((e) => e.holdSeconds)).toEqual([3, 3, 3, 3]);
    expect(entries.map((e) => e.legitimate)).toEqual([false, false, false, false]);
    expect(entries.map((e) => e.label)).toEqual([
      'Skim coin box ($2.00)', 'Pull tickets (48)',
      'Boost payout (Technician Override Card)', 'Wipe record (Technician Override Card)',
    ]);
  });

  it('disables boost and wipe without a card', () => {
    const [, , boost, wipe] = cabinet(holding(shift(), 'toolkit'), 7);
    for (const entry of [boost, wipe]) {
      expect(entry.enabled).toBe(false);
      expect(entry.reason).toBe('Needs a Technician Override Card');
    }
  });

  it('disables actions that would do nothing', () => {
    const base = withStaff(shift(), { overrideCards: 1 });
    const boosted = base.cabinets.boostRunsLeft.map((v, i) => (i === 8 ? 1 : v));
    const coinBoxCents = base.cabinets.coinBoxCents.map((v, i) => (i === 8 ? 0 : v));
    const hopperPulledTickets = base.cabinets.hopperPulledTickets.map((v, i) => (i === 8 ? 48 : v));
    const state: GameState = {
      ...base,
      cabinets: { ...base.cabinets, boostRunsLeft: boosted, coinBoxCents, hopperPulledTickets },
    };
    // Each action is judged with the one tool it needs in hand.
    const needs = [
      ['skim', 'skimmer', 'Coin box is empty'],
      ['pull', 'cabinetKey', 'Hopper limit reached'],
      ['boost', 'toolkit', 'Already boosted'],
      ['wipe', 'toolkit', 'Already at the house record'],
    ] as const;
    for (const [kind, tool, reason] of needs) {
      expect(cabinet(holding(state, tool), 8).find((e) => e.kind === kind), kind)
        .toMatchObject({ enabled: false, reason });
    }
    const noCards = cabinet(withStaff(holding(state, 'toolkit'), { overrideCards: 0 }), 8);
    expect(noCards[2].reason).toBe('Needs a Technician Override Card');
    expect(noCards[3].reason).toBe('Needs a Technician Override Card');
    const raised: GameState = {
      ...state, cabinetRecords: state.cabinetRecords.map((v, i) => (i === 8 ? 95 : v)),
    };
    expect(cabinet(holding(raised, 'toolkit'), 8)[3]).toMatchObject({ enabled: true, reason: null });
  });

  it('lists repair first on a broken repair target only', () => {
    const state = holding(shift(), 'toolkit');
    expect(cabinet(state, 3)[0]).toEqual({
      kind: 'repair', label: 'Repair (Job)', enabled: true, reason: null,
      legitimate: true, holdSeconds: 10,
    });
    expect(cabinet(state, 3).map((e) => e.kind)).toEqual(['repair', 'skim', 'pull', 'boost', 'wipe']);
    expect(cabinet(complete(state, 'job_0'), 3).map((e) => e.kind))
      .toEqual(['skim', 'pull', 'boost', 'wipe']);
  });

  it('offers only unjam on the jammed target claw', () => {
    const state = holding(shift(), 'toolkit');
    expect(claw(state, 0)).toEqual([]);
    expect(claw(state, 1)).toEqual([{
      kind: 'unjam', label: 'Unjam (Job)', enabled: true, reason: null,
      legitimate: true, holdSeconds: 3,
    }]);
    expect(claw(complete(state, 'job_2'), 1)).toEqual([]);
  });
});

describe('breakdowns and job targets', () => {
  it('never breaks an assigned repair target, whatever its status; other job targets are fair game', () => {
    const state = shift([job(0, 'repair', 0, 'done'), job(1, 'repair', 1),
      job(2, 'unjam_claw', 2), job(3, 'clean_spill', 2)]);
    expect(jobProtectedSlots(state)).toEqual(new Set([0, 1]));
    const due: GameState = { ...state, cabinets: createCabinetEconomy(42, () => 0) };
    const next = dispatch(due, { type: 'TICK_TIMER', deltaSeconds: 120 }, () => 0);
    expect(next.timeRemainingSeconds).toBe(SHIFT_DURATION_SECONDS - 120);
    expect(next.cabinets.broken.indexOf(true)).toBe(2);
  });
});

describe('the endless board (V5B)', () => {
  const SLOTS = TOTAL_ARCADE_CABINET_SLOTS;
  type Targets = readonly Pick<ShiftJob, 'type' | 'target'>[];
  const refresh = (s: GameState, busyTargets: Targets = [], rng: () => number = seeded(7)) =>
    dispatch(s, { type: 'JOBS_REFRESH', playerId, busyTargets }, rng);
  const busy = (type: JobType, targets: readonly number[]): Targets => targets.map((target) => ({ type, target }));
  const DONE = STANDARD.map((j): ShiftJob => ({ ...j, status: 'done' }));
  const finished = (list: ShiftJob[] = DONE): GameState => {
    const state = shift(list);
    return { ...state, jobs: { ...state.jobs, bonusAwarded: true } };
  };
  /** A finished board off the generator, so every job type gets its turn. */
  const finishedSeed = (seed: number): GameState =>
    finished(generateShiftJobs(seeded(seed * 7919), SLOTS, []).map((j) => ({ ...j, status: 'done' })));
  const SEEDS = 2000;

  it('pays $4 for repairs and the jukebox, $3 for the rest, and $5 a board', () => {
    for (const type of [...JOB_TYPES, 'restore_power'] as const) {
      expect(JOB_REWARD_CENTS[type], type).toBe(type === 'repair' || type === 'repair_jukebox' ? 400 : 300);
    }
    expect(ALL_JOBS_BONUS_CENTS).toBe(500);
  });

  it('a finished board is replaced by four new open jobs with new ids', () => {
    const state = finished();
    expect(isBoardFinished(state)).toBe(true);
    const next = refresh(state);
    expect(countedJobs(next.jobs).map((j) => j.id)).toEqual(['job_4', 'job_5', 'job_6', 'job_7']);
    expect(next.jobs.list.every((j) => j.status === 'open' && j.progress === 0)).toBe(true);
    expect(next.jobs).toMatchObject({
      board: 1, doneOnEarlierBoards: 4, bonusAwarded: false, previousRepairSlots: [3],
    });
    expect(isBoardFinished(next)).toBe(false);
    const third = refresh({
      ...next, jobs: { ...next.jobs, list: next.jobs.list.map((j) => ({ ...j, status: 'done' })) },
    });
    expect(third.jobs.list.map((j) => j.id)).toEqual(['job_8', 'job_9', 'job_10', 'job_11']);
    expect(third.jobs).toMatchObject({ board: 2, doneOnEarlierBoards: 8 });
  });

  it('breaks the new repair targets, and only those', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const next = refresh(finishedSeed(seed), [], seeded(seed));
      const broken = next.cabinets.broken.flatMap((b, slot) => (b ? [slot] : []));
      expect(broken).toEqual(openJobTargets(next, 'repair').sort((a, b) => a - b));
    }
  });

  it('never reuses a target from the board just finished', () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const state = finishedSeed(seed);
      const old = new Set(state.jobs.list.map((j) => `${j.type}:${j.target}`));
      const list = refresh(state, [], seeded(seed)).jobs.list;
      const fresh = list.map((j) => `${j.type}:${j.target}`);
      expect(fresh.filter((key) => old.has(key)), `seed ${seed}`).toEqual([]);
      expect(new Set(fresh).size).toBe(JOBS_PER_SHIFT);
      for (const { type, target } of list) expect(target).toBeLessThan(jobTargetCount(type, SLOTS));
    }
  });

  it('never breaks a busy cabinet', () => {
    let repairs = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const slots = openJobTargets(refresh(finishedSeed(seed), busy('repair', [0, 1, 2]), seeded(seed)), 'repair');
      expect(slots.filter((slot) => slot <= 2), `seed ${seed}`).toEqual([]);
      repairs += slots.length;
    }
    expect(repairs).toBeGreaterThan(500);
  });

  it.each([['unclog_toilet', 6], ['unjam_claw', 1]] as const)(
    'never posts %s on the one in use, and still posts the others', (type, target) => {
      const drawn = new Set<number>();
      for (let seed = 1; seed <= SEEDS; seed++) {
        const targets = openJobTargets(refresh(finishedSeed(seed), busy(type, [target]), seeded(seed)), type);
        expect(targets, `seed ${seed}`).not.toContain(target);
        targets.forEach((t) => drawn.add(t));
      }
      expect(drawn.size).toBe(jobTargetCount(type, SLOTS) - 1);
    });

  it('a cabinet already out of order stays a worker\'s: no repair job takes it', () => {
    const free = [5, 40];
    let repairs = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const state = finished();
      const broken = state.cabinets.broken.map((_, slot) => !free.includes(slot));
      const next = refresh({ ...state, cabinets: { ...state.cabinets, broken } }, [], seeded(seed));
      for (const slot of openJobTargets(next, 'repair')) expect(free).toContain(slot);
      repairs += openJobTargets(next, 'repair').length;
    }
    expect(repairs).toBeGreaterThan(100);
  });

  it('always finds four jobs, even with every cabinet busy', () => {
    const everySlot = Array.from({ length: SLOTS }, (_, slot) => slot);
    for (let seed = 1; seed <= 500; seed++) {
      const { jobs } = refresh(finishedSeed(seed), busy('repair', everySlot), seeded(seed));
      expect(jobs.list).toHaveLength(JOBS_PER_SHIFT);
      expect(jobs.list.some((j) => j.type === 'repair')).toBe(false);
      expect(jobs.list.every((j) => Number.isInteger(j.target))).toBe(true);
    }
  });

  it('the card comes with the first board only, the cash with every board', () => {
    for (const [board, cards] of [[0, 1], [1, 0], [5, 0]] as const) {
      const last = holding(shift([...DONE.slice(0, 3), job(3, 'clean_spill', 0)]), 'mop');
      const state = { ...last, jobs: { ...last.jobs, board } };
      const done = complete(state, 'job_3');
      expect(me(done).cashCents - me(state).cashCents, `board ${board}`).toBe(300 + 500);
      expect(me(done).staff.overrideCards, `board ${board}`).toBe(cards);
      expect(done.jobs.bonusAwarded).toBe(true);
    }
  });

  it('is refused while a job is open, in a shakedown and outside the shift', () => {
    const noDraw = () => { throw new Error('drew'); };
    const open = shift([...DONE.slice(0, 3), job(3, 'clean_spill', 0)]);
    expect(refresh(open, [], noDraw)).toBe(open);
    const state = finished();
    const caught = dispatch(dispatch(state, { type: 'MARK_OUTFIT_WANTED', playerId }),
      { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(caught).crime.shakedownActive).toBe(true);
    expect(refresh(caught, [], noDraw)).toBe(caught);
    for (const phase of ['pre_shift', 'report', 'fired'] as const) {
      const other: GameState = { ...state, phase };
      expect(refresh(other, [], noDraw), phase).toBe(other);
    }
  });

  it('an open Restore Power job survives a refresh, and a done one goes', () => {
    const extra = restorePowerJob();
    const next = refresh(finished([...DONE, extra]));
    expect(next.jobs.list).toHaveLength(5);
    expect(next.jobs.list[4]).toEqual(extra);
    expect(next.jobs.doneOnEarlierBoards).toBe(4);
    const after = refresh(finished([...DONE, { ...extra, status: 'done' }]));
    expect(after.jobs.list).toHaveLength(4);
    expect(after.jobs.doneOnEarlierBoards).toBe(4);
  });

  it('counts the jobs of every board, and the tracker only the current one', () => {
    const next = refresh(finished());
    expect([jobsDoneCount(next), jobsDoneThisShift(next)]).toEqual([0, 4]);
    const one = { ...next, jobs: { ...next.jobs, list: next.jobs.list.map((j, i) => (i ? j : { ...j, status: 'done' as const })) } };
    expect([jobsDoneCount(one), jobsDoneThisShift(one)]).toEqual([1, 5]);
  });

  it('the next shift starts at board 0 and avoids the last board\'s repairs', () => {
    const state = finished();
    const last = {
      ...state,
      phase: 'report' as const,
      jobs: { ...state.jobs, board: 2, doneOnEarlierBoards: 8, list: [job(8, 'repair', 5), job(9, 'repair', 6)] },
    };
    const next = dispatch(last, { type: 'NEXT_SHIFT' }, seeded(3));
    expect(next.jobs.previousRepairSlots).toEqual([5, 6]);
    expect([boardNumber(next.jobs), jobsDoneThisShift(next)]).toEqual([0, 0]);
    expect(next.jobs.list.map((j) => j.id)).toEqual(['job_0', 'job_1', 'job_2', 'job_3']);
  });
});
