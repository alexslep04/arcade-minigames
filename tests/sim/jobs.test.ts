import { describe, expect, it } from 'vitest';
import {
  ALL_JOBS_BONUS_CENTS,
  ALL_JOBS_BONUS_OVERRIDE_CARDS,
  CLAW_MACHINE_COUNT,
  GLASSES_PER_JOB,
  GLASSES_SET_COUNT,
  JOB_REWARD_CENTS,
  JOBS_PER_SHIFT,
  LOCAL_PLAYER_ID,
  MAX_JOBS_PER_TYPE,
  SHIFT_DURATION_SECONDS,
  SPILL_SPOT_COUNT,
} from '../../src/sim/config';
import { createCabinetEconomy } from '../../src/sim/cabinets';
import { createInitialState, dispatch } from '../../src/sim/engine';
import {
  generateShiftJobs,
  isJammedClaw,
  isLegitimateAction,
  jobProtectedSlots,
  jobsDoneCount,
  openJobCount,
  panelEntries,
  type PanelActionKind,
} from '../../src/sim/jobs';
import type { GameState, JobStatus, JobType, PlayerState, ShiftJob, ToolId } from '../../src/sim/types';
import { withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

function job(n: number, type: JobType, target: number, status: JobStatus = 'open'): ShiftJob {
  return { id: `job_${n}`, type, target, status, progress: 0 };
}

const STANDARD: ShiftJob[] = [
  job(0, 'repair', 3),
  job(1, 'collect_coins', 7),
  job(2, 'unjam_claw', 1),
  job(3, 'collect_glasses', 2),
];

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
const collect = (s: GameState, jobId: string) => dispatch(s, { type: 'JOB_COLLECT_COIN_BOX', playerId, jobId });
const deliver = (s: GameState) => dispatch(s, { type: 'JOB_DELIVER_COIN_BOX', playerId });
const pick = (s: GameState, jobId: string) => dispatch(s, { type: 'JOB_PICK_GLASS', playerId, jobId });
const expire = (s: GameState) => dispatch(s, { type: 'TICK_TIMER', deltaSeconds: 9999 });

describe('V3B job constants', () => {
  it('uses the spec values verbatim', () => {
    expect(JOBS_PER_SHIFT).toBe(4);
    expect(MAX_JOBS_PER_TYPE).toBe(2);
    expect(JOB_REWARD_CENTS).toEqual({
      repair: 75, collect_coins: 50, clean_spill: 50, unjam_claw: 50, collect_glasses: 50,
    });
    expect(ALL_JOBS_BONUS_CENTS).toBe(100);
    expect(ALL_JOBS_BONUS_OVERRIDE_CARDS).toBe(1);
    expect([SPILL_SPOT_COUNT, GLASSES_SET_COUNT, GLASSES_PER_JOB, CLAW_MACHINE_COUNT])
      .toEqual([8, 4, 3, 3]);
  });
});

describe('generateShiftJobs', () => {
  it('respects counts, caps, ranges and exclusions over 200 seeds', () => {
    const previous = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const limits: Record<JobType, number> = {
      repair: 42, collect_coins: 42, clean_spill: 8, unjam_claw: 3, collect_glasses: 4,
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
        expect(sameType.length).toBeLessThanOrEqual(2);
        expect(new Set(sameType.map((o) => o.target)).size).toBe(sameType.length);
      }
      const repairs = jobs.filter((j) => j.type === 'repair').map((j) => j.target);
      for (const slot of repairs) expect(previous).not.toContain(slot);
      for (const j of jobs.filter((o) => o.type === 'collect_coins')) {
        expect(repairs).not.toContain(j.target);
      }
    }
    expect(seen.size).toBe(5);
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
    const state = shift([job(0, 'repair', 3, 'done'), job(1, 'collect_coins', 7, 'carrying'),
      job(2, 'unjam_claw', 1, 'failed'), job(3, 'clean_spill', 0)]);
    expect(openJobCount(state)).toBe(1);
    expect(jobsDoneCount(state)).toBe(1);
  });
});

describe('job actions', () => {
  it('pays a repair once and unbreaks the cabinet', () => {
    const state = shift(STANDARD, { tickets: 10, totalTicketsEarned: 5 });
    expect(state.cabinets.broken[3]).toBe(true);
    const done = complete(holding(state, 'toolkit'), 'job_0');
    expect(me(done).cashCents).toBe(me(state).cashCents + 75);
    expect(done.tickets).toBe(10);
    expect(done.cabinets.broken[3]).toBe(false);
    expect(done.jobs.list[0].status).toBe('done');
    expect(complete(done, 'job_0')).toBe(done);
  });

  it('pays spill and claw jobs', () => {
    const state = shift([job(0, 'clean_spill', 5), job(1, 'unjam_claw', 1), job(2, 'repair', 3)]);
    expect(me(complete(holding(state, 'mop'), 'job_0')).cashCents).toBe(me(state).cashCents + 50);
    const unjammed = complete(holding(state, 'toolkit'), 'job_1');
    expect(me(unjammed).cashCents).toBe(me(state).cashCents + 50);
    expect(isJammedClaw(unjammed, 1)).toBe(false);
  });

  it('ignores unknown, collect-type, wrong-phase and escorted completions', () => {
    const state = holding(shift(), 'toolkit');
    expect(complete(state, 'job_9')).toBe(state);
    expect(complete(state, 'job_1')).toBe(state);
    expect(dispatch(state, { type: 'JOB_COMPLETE', playerId: 'nobody', jobId: 'job_0' })).toBe(state);
    const idle: GameState = { ...state, phase: 'pre_shift' };
    expect(complete(idle, 'job_0')).toBe(idle);
    const caught: GameState = {
      ...state,
      players: { [playerId]: { ...me(state), crime: { ...me(state).crime, shakedownActive: true } } },
    };
    expect(complete(caught, 'job_0')).toBe(caught);
    expect(collect(caught, 'job_1')).toBe(caught);
    expect(pick(caught, 'job_3')).toBe(caught);
  });

  it('pays 75¢ for a repair and 50¢ for every other job, and no tickets', () => {
    const cases: [ShiftJob, ToolId | null, number][] = [
      [job(0, 'repair', 3), 'toolkit', 75],
      [job(0, 'unjam_claw', 1), 'toolkit', 50],
      [job(0, 'clean_spill', 0), 'mop', 50],
      [job(0, 'collect_glasses', 2), null, 50],
      [job(0, 'collect_coins', 7), 'cabinetKey', 50],
    ];
    for (const [first, tool, cents] of cases) {
      // A second open job keeps the all-jobs bonus out of it.
      let state = shift([first, job(1, 'repair', 5)]);
      if (tool) state = holding(state, tool);
      for (let i = 0; first.type === 'collect_glasses' && i < GLASSES_PER_JOB; i++) state = pick(state, 'job_0');
      const done = first.type === 'collect_coins'
        ? deliver(collect(state, 'job_0'))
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
    expect(me(done).cashCents).toBe(me(state).cashCents + 75);
    expect(me(done).crime).toEqual(me(state).crime);
  });

  it('collecting coins leaves cash unchanged', () => {
    const state = holding(shift(), 'cabinetKey');
    expect(deliver(state)).toBe(state);
    const carrying = collect(state, 'job_1');
    expect(me(carrying).staff.jobCashCents).toBe(200);
    expect(me(carrying).cashCents).toBe(me(state).cashCents);
    expect(carrying.cabinets.coinBoxCents[7]).toBe(0);
    expect(carrying.jobs.list[1].status).toBe('carrying');
    expect(collect(carrying, 'job_1')).toBe(carrying);
  });

  it('handing in two coin boxes pays $1.00 and keeps none of the coins', () => {
    const state = holding(shift([
      job(0, 'collect_coins', 7), job(1, 'collect_coins', 8), job(2, 'repair', 3),
    ]), 'cabinetKey');
    const delivered = deliver(collect(collect(state, 'job_0'), 'job_1'));
    expect(delivered.jobs.list.map((j) => j.status)).toEqual(['done', 'done', 'open']);
    expect(me(delivered).cashCents).toBe(me(state).cashCents + 100);
    expect(me(delivered).staff.jobCashCents).toBe(0);
    expect(delivered.tickets).toBe(state.tickets);
    expect(deliver(delivered)).toBe(delivered);
  });

  it('needs all three glasses before the job completes', () => {
    let state = shift();
    state = pick(pick(state, 'job_3'), 'job_3');
    expect(state.jobs.list[3].progress).toBe(2);
    expect(complete(state, 'job_3')).toBe(state);
    state = pick(state, 'job_3');
    expect(state.jobs.list[3].progress).toBe(3);
    expect(pick(state, 'job_3')).toBe(state);
    expect(pick(state, 'job_0')).toBe(state);
    const done = complete(state, 'job_3');
    expect(me(done).cashCents).toBe(me(state).cashCents + 50);
    expect(done.jobs.list[3].status).toBe('done');
  });
});

describe('all-jobs bonus', () => {
  const nearly = () => shift([
    job(0, 'repair', 3, 'done'), job(1, 'collect_coins', 7, 'done'),
    job(2, 'unjam_claw', 1, 'done'), job(3, 'clean_spill', 0),
  ]);

  it('finishing all four pays $1.00 and an Override Card once', () => {
    const state = holding(nearly(), 'mop');
    const done = complete(state, 'job_3');
    expect(me(done).cashCents).toBe(me(state).cashCents + 50 + 100);
    expect(done.tickets).toBe(state.tickets);
    expect(done.totalTicketsEarned).toBe(state.totalTicketsEarned);
    expect(me(done).shiftStats.ticketsEarned).toBe(0);
    expect(me(done).staff.overrideCards).toBe(1);
    expect(done.jobs.bonusAwarded).toBe(true);
    expect(complete(done, 'job_3')).toBe(done);
    expect(deliver(done)).toBe(done);
  });

  it('is not paid again when already awarded', () => {
    const state = holding(nearly(), 'mop');
    const done = complete({ ...state, jobs: { ...state.jobs, bonusAwarded: true } }, 'job_3');
    expect(me(done).cashCents).toBe(me(state).cashCents + 50);
    expect(me(done).staff.overrideCards).toBe(0);
  });

  it('can be completed by a delivery', () => {
    const state = holding(shift([job(0, 'repair', 3, 'done'), job(1, 'collect_coins', 7)]), 'cabinetKey');
    const done = deliver(collect(state, 'job_1'));
    expect(me(done).cashCents).toBe(me(state).cashCents + 50 + 100);
    expect(me(done).staff.overrideCards).toBe(1);
  });
});

describe('undelivered, confiscated and skimmed boxes', () => {
  it.each([
    ['timer expiry, quota met', 10000, { type: 'TICK_TIMER', deltaSeconds: 9999 } as const],
    ['timer expiry, fired', 0, { type: 'TICK_TIMER', deltaSeconds: 9999 } as const],
    ['clock out', 10000, { type: 'CLOCK_OUT', playerId } as const],
  ])('coins never reach cash: %s', (_n, tickets, action) => {
    const state = holding(shift([
      job(0, 'repair', 3, 'done'), job(1, 'collect_coins', 7),
      job(2, 'unjam_claw', 1, 'done'), job(3, 'clean_spill', 0, 'done'),
    ], { tickets }), 'cabinetKey');
    const ended = dispatch(collect(state, 'job_1'), action);
    // The same ending without ever touching the box leaves the same cash.
    expect(me(ended).cashCents).toBe(me(dispatch(state, action)).cashCents);
    expect(ended.jobs.list[1].status).toBe('failed');
    expect(ended.jobs.bonusAwarded).toBe(false);
    expect(me(ended).staff.overrideCards).toBe(0);
    expect(ended.lastReport?.jobCashForfeitedCents).toBe(200);
    expect(ended.lastReport?.jobsCompleted).toBe(3);
    expect(ended.lastReport?.jobsTotal).toBe(4);
    expect(me(ended).staff.jobCashCents).toBe(0);
  });

  it('running out of time with the key and coins costs the job and the key', () => {
    const ended = expire(collect(holding(shift(STANDARD, { tickets: 10000 }), 'cabinetKey'), 'job_1'));
    expect(ended.jobs.list[1].status).toBe('failed');
    expect(ended.lastReport?.unreturnedTools).toEqual(['cabinetKey']);
    expect(me(ended).nextShiftDeductionCents).toBe(100);
  });

  it('coins never reach cash: shakedown', () => {
    let state = holding(shift(), 'cabinetKey');
    const cash = me(state).cashCents;
    state = collect(state, 'job_1');
    state = dispatch(state, { type: 'MARK_OUTFIT_WANTED', playerId });
    const caught = dispatch(state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(caught).cashCents).toBe(cash);
    expect(me(caught).staff.jobCashCents).toBe(0);
    expect(caught.jobs.list[1].status).toBe('failed');
    expect(caught.jobs.list[0].status).toBe('open');
  });

  it('skimming an open collect target takes the box as stolen cash and fails the job', () => {
    const state = holding(shift(), 'skimmer');
    const skim = (s: GameState, slotIndex: number) =>
      dispatch(s, { type: 'CABINET_TAMPER', playerId, slotIndex, tamper: 'skim' });
    const skimmed = skim(state, 7);
    expect(me(skimmed).crime.stolenCashCents).toBe(200);
    expect(me(skimmed).cashCents).toBe(me(state).cashCents + 200);
    expect(skimmed.jobs.list[1].status).toBe('failed');
    const keyHeld = holding(dispatch(skimmed, { type: 'RETURN_TOOL', playerId, tool: 'skimmer' }), 'cabinetKey');
    expect(collect(keyHeld, 'job_1')).toBe(keyHeld);
    expect(skim(state, 8).jobs).toBe(state.jobs);
    const withKey = holding(shift(), 'cabinetKey');
    const pulled = dispatch(withKey, { type: 'CABINET_TAMPER', playerId, slotIndex: 7, tamper: 'pull' });
    expect(pulled).not.toBe(withKey);
    expect(pulled.jobs).toBe(withKey.jobs);
  });
});

describe('suspicion rule', () => {
  const tampers = ['skim', 'pull', 'boost', 'wipe'] as const;

  it('allows only the assigned job action on its open target', () => {
    const { jobs } = shift();
    expect(isLegitimateAction(jobs, 'repair', 3)).toBe(true);
    expect(isLegitimateAction(jobs, 'collect', 7)).toBe(true);
    expect(isLegitimateAction(jobs, 'unjam', 1)).toBe(true);
    expect(isLegitimateAction(jobs, 'repair', 7)).toBe(false);
    expect(isLegitimateAction(jobs, 'collect', 3)).toBe(false);
    expect(isLegitimateAction(jobs, 'unjam', 0)).toBe(false);
    for (const kind of tampers) {
      for (const target of [3, 7, 1]) expect(isLegitimateAction(jobs, kind, target)).toBe(false);
    }
  });

  it.each(['done', 'carrying', 'failed'] as const)('rejects a %s job', (status) => {
    const { jobs } = shift([job(0, 'repair', 3, status), job(1, 'collect_coins', 7, status),
      job(2, 'unjam_claw', 1, status)]);
    const actions: [PanelActionKind, number][] = [['repair', 3], ['collect', 7], ['unjam', 1]];
    for (const [kind, target] of actions) expect(isLegitimateAction(jobs, kind, target)).toBe(false);
  });
});

describe('panelEntries', () => {
  const cabinet = (s: GameState, slot: number) => panelEntries(s, playerId, { kind: 'cabinet', slot });
  const claw = (s: GameState, index: number) => panelEntries(s, playerId, { kind: 'claw', claw: index });

  it('lists the job action first, then the four tampering actions', () => {
    const entries = cabinet(withStaff(shift(), { overrideCards: 1 }), 7);
    expect(entries.map((e) => e.kind)).toEqual(['collect', 'skim', 'pull', 'boost', 'wipe']);
    expect(entries.map((e) => e.holdSeconds)).toEqual([2, 3, 3, 3, 3]);
    expect(entries.map((e) => e.legitimate)).toEqual([true, false, false, false, false]);
    expect(entries.map((e) => e.label)).toEqual([
      'Collect coin box (Job)', 'Skim coin box ($2.00)', 'Pull tickets (48)',
      'Boost payout (Override Card)', 'Wipe record (Override Card)',
    ]);
  });

  it('disables boost and wipe without a card', () => {
    const [, , , boost, wipe] = cabinet(holding(shift(), 'toolkit'), 7);
    for (const entry of [boost, wipe]) {
      expect(entry.enabled).toBe(false);
      expect(entry.reason).toBe('Needs an Override Card');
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
    expect(noCards[2].reason).toBe('Needs an Override Card');
    expect(noCards[3].reason).toBe('Needs an Override Card');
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
  it('never breaks an assigned repair or collect target, whatever its status', () => {
    const state = shift([job(0, 'repair', 0, 'done'), job(1, 'collect_coins', 1, 'failed'),
      job(2, 'unjam_claw', 2), job(3, 'collect_coins', 2)]);
    expect(jobProtectedSlots(state)).toEqual(new Set([0, 1, 2]));
    const due: GameState = { ...state, cabinets: createCabinetEconomy(42, () => 0) };
    const next = dispatch(due, { type: 'TICK_TIMER', deltaSeconds: 120 }, () => 0);
    expect(next.timeRemainingSeconds).toBe(SHIFT_DURATION_SECONDS - 120);
    expect(next.cabinets.broken.indexOf(true)).toBe(3);
  });
});
