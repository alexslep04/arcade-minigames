import { describe, expect, it } from 'vitest';
import {
  BOOST_PAYOUT_MULTIPLIER,
  BOOST_RUNS,
  BREAKDOWN_INTERVAL_SECONDS,
  COIN_BOX_NPC_SESSION_CENTS,
  COIN_BOX_START_CENTS,
  HOPPER_PULL_CAP_RATE,
  HOPPER_START_TICKETS,
  LOCAL_PLAYER_ID,
  MACHINE_SCORE_PROFILES,
  MAX_BROKEN_CABINETS,
  SHIFT_DURATION_SECONDS,
  TOTAL_ARCADE_CABINET_SLOTS,
} from '../../src/sim/config';
import {
  boostedTickets,
  createCabinetEconomy,
  hopperPullAllowance,
  randomBreakdowns,
  stepBreakdowns,
} from '../../src/sim/cabinets';
import { generateShiftJobs } from '../../src/sim/jobs';
import { REQUIRED_TOOL } from '../../src/sim/equipment';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { generateScavenge } from '../../src/sim/scavenge';
import { createFence } from '../../src/sim/fence';
import { createPurses } from '../../src/sim/crime';
import type { GameState, PlayerState, ShiftJob, TamperAction } from '../../src/sim/types';
import { withCash } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const NONE: ReadonlySet<number> = new Set<number>();

/** A shift in progress with the daily challenge already claimed. */
function shift(overrides: Partial<GameState> = {}): GameState {
  const base = withCash(createInitialState(() => 0.5), 1000);
  const state: GameState = {
    ...base,
    phase: 'shift',
    dailyChallenge: { ...base.dailyChallenge, awarded: true },
    ...overrides,
  };
  return state;
}

const me = (state: GameState): PlayerState => state.players[playerId];

function withPlayer(state: GameState, patch: Partial<PlayerState>): GameState {
  return { ...state, players: { [playerId]: { ...me(state), ...patch } } };
}

function withCards(state: GameState, overrideCards: number): GameState {
  return withPlayer(state, { staff: { ...me(state).staff, overrideCards } });
}

function withSlot<T>(values: readonly T[], slot: number, value: T): T[] {
  const next = [...values];
  next[slot] = value;
  return next;
}

/** Tampers with the one tool the action needs in hand; a refusal returns `state` itself. */
function tamper(state: GameState, slotIndex: number, action: TamperAction): GameState {
  const armed = withPlayer(state, { staff: { ...me(state).staff, heldTool: REQUIRED_TOOL[action] } });
  const next = dispatch(armed, { type: 'CABINET_TAMPER', playerId, slotIndex, tamper: action });
  return next === armed ? state : next;
}

function play(
  state: GameState,
  slotIndex: number,
  baseTickets: number,
  forfeited = false,
): GameState {
  const machineId = state.machineSlotAssignment[slotIndex];
  const paid = dispatch(state, { type: 'PAY_MACHINE_ENTRY', playerId, machineId, slotIndex });
  return dispatch(
    paid,
    { type: 'RECORD_ARCADE_RESULT', playerId, machineId, baseTickets, forfeited },
    () => 0.999999,
  );
}

/** Draws made by job generation: one type and one target per job. */
const JOB_DRAWS = 8;

/** Replays `build`, forcing one draw to 0 at a time, to pin where each roll happens. */
function expectDrawOrder(build: (rng: () => number) => GameState): void {
  let total = 0;
  const state = build(() => (++total, 0.5));
  // Scavenging, the fence and then the purses are rolled after the jobs; leave their draws off the end.
  let laterDraws = 0;
  generateScavenge(() => (++laterDraws, 0.5), 1);
  createFence(() => (++laterDraws, 0.5), ['default']);
  createPurses(() => (++laterDraws, 0.5));
  const draws = total - laterDraws;
  const forced = (index: number) => {
    let n = 0;
    return build(() => (++n === index ? 0 : 0.5));
  };
  const older = (s: GameState) => [
    s.activeEvents, s.jackpotMachineId, s.machineSlotAssignment, s.dailyChallenge,
    me(s).baccarat.shoe,
  ];

  const breakdown = forced(draws - JOB_DRAWS);
  expect(breakdown.cabinets.nextBreakdownAtSeconds).toBe(SHIFT_DURATION_SECONDS - 120);
  expect(older(breakdown)).toEqual(older(state));
  expect(breakdown.jobs).toEqual(state.jobs);

  let changedJobs = 0;
  for (let index = draws - JOB_DRAWS + 1; index <= draws; index++) {
    const next = forced(index);
    expect(older(next)).toEqual(older(state));
    expect(next.cabinets.nextBreakdownAtSeconds).toBe(state.cabinets.nextBreakdownAtSeconds);
    if (JSON.stringify(next.jobs) !== JSON.stringify(state.jobs)) changedJobs++;
  }
  // The one jukebox leaves its target draw nothing to change; the draw still happens.
  const oneTarget = state.jobs.list.filter((j) => j.type === 'repair_jukebox').length;
  expect(changedJobs).toBe(JOB_DRAWS - oneTarget);
}

describe('V3B cabinet constants', () => {
  it('uses the spec values verbatim', () => {
    expect(COIN_BOX_START_CENTS).toBe(200);
    expect(COIN_BOX_NPC_SESSION_CENTS).toBe(100);
    expect(HOPPER_START_TICKETS).toBe(120);
    expect(HOPPER_PULL_CAP_RATE).toBe(0.4);
    expect(BOOST_RUNS).toBe(3);
    expect(BOOST_PAYOUT_MULTIPLIER).toBe(1.5);
    expect(BREAKDOWN_INTERVAL_SECONDS).toEqual([120, 180]);
    expect(MAX_BROKEN_CABINETS).toBe(3);
    expect(boostedTickets(40)).toBe(60);
    expect(boostedTickets(25)).toBe(38);
  });
});

describe('cabinet economy setup', () => {
  it('stocks all 50 cabinets and hands the player no staff items', () => {
    const state = createInitialState(() => 0.5);
    expect(state.cabinets.coinBoxCents).toEqual(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(200));
    expect(state.cabinets.hopperTickets).toEqual(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(120));
    expect(state.cabinets.hopperPulledTickets).toEqual(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(0));
    expect(state.cabinets.broken).toEqual(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(false));
    expect(state.cabinets.boostRunsLeft).toEqual(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(0));
    expect(me(state).staff).toEqual({ heldTool: null, overrideCards: 0 });
  });

  it('schedules the first breakdown 120-180 s into the shift', () => {
    expect(createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0).nextBreakdownAtSeconds)
      .toBe(SHIFT_DURATION_SECONDS - 120);
    expect(createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0.5).nextBreakdownAtSeconds)
      .toBe(SHIFT_DURATION_SECONDS - 150);
  });

  it('draws the breakdown schedule after every older draw, and jobs after it', () => {
    expectDrawOrder((rng) => createInitialState(rng));
  });
});

describe('NEXT_SHIFT draw order', () => {
  it('draws the breakdown schedule after every older draw, and jobs after it', () => {
    const report: GameState = { ...createInitialState(() => 0.5), phase: 'report' };
    expectDrawOrder((rng) => dispatch(report, { type: 'NEXT_SHIFT' }, rng));
  });
});

describe('coin boxes', () => {
  it('gain $1 per NPC session even when the record stands', () => {
    const state = shift();
    const next = dispatch(state, { type: 'NPC_MACHINE_SESSION', slotIndex: 5 }, () => 0);
    expect(next.cabinetRecords).toBe(state.cabinetRecords);
    expect(next.cabinets.coinBoxCents).toEqual(withSlot(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(200), 5, 300));
  });

  it('gain nothing from the player\'s own plays', () => {
    const state = play(shift(), 5, 40);
    expect(state.tickets).toBeGreaterThan(0);
    expect(state.cabinets.coinBoxCents).toEqual(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(200));
  });
});

describe('tampering', () => {
  it('skim takes the whole coin box once', () => {
    const state = shift();
    const skimmed = tamper(state, 7, 'skim');
    expect(me(skimmed).cashCents).toBe(me(state).cashCents + 200);
    expect(me(skimmed).crime.stolenCashCents).toBe(200);
    expect(skimmed.cabinets.coinBoxCents[7]).toBe(0);
    expect(tamper(skimmed, 7, 'skim')).toBe(skimmed);
  });

  it('pull takes at most 40% of the hopper per shift', () => {
    const pulled = tamper(shift({ tickets: 10 }), 7, 'pull');
    expect(pulled.tickets).toBe(58);
    expect(me(pulled).crime.stolenTickets).toBe(48);
    expect(pulled.cabinets.hopperPulledTickets[7]).toBe(48);
    expect(pulled.cabinets.hopperTickets[7]).toBe(72);
    expect(hopperPullAllowance(pulled.cabinets, 7)).toBe(0);
    expect(tamper(pulled, 7, 'pull')).toBe(pulled);
  });

  it('pull only takes the remaining allowance, never more than the hopper holds', () => {
    const state = shift();
    const partly: GameState = {
      ...state,
      cabinets: {
        ...state.cabinets,
        hopperPulledTickets: withSlot(state.cabinets.hopperPulledTickets, 7, 30),
      },
    };
    expect(tamper(partly, 7, 'pull').tickets).toBe(18);
    const low = { ...state.cabinets, hopperTickets: withSlot(state.cabinets.hopperTickets, 7, 5) };
    expect(hopperPullAllowance(low, 7)).toBe(5);
    const over = {
      ...state.cabinets,
      hopperPulledTickets: withSlot(state.cabinets.hopperPulledTickets, 7, 60),
    };
    expect(hopperPullAllowance(over, 7)).toBe(0);
  });

  it('boost and wipe need an Override Card', () => {
    const state = shift();
    expect(tamper(state, 7, 'boost')).toBe(state);
    expect(tamper(state, 7, 'wipe')).toBe(state);
  });

  it('boost and wipe each consume one card', () => {
    const base = withCards(shift(), 2);
    const record = base.cabinetRecords[7];
    const raised: GameState = { ...base, cabinetRecords: withSlot(base.cabinetRecords, 7, 95) };
    const boosted = tamper(raised, 7, 'boost');
    expect(boosted.cabinets.boostRunsLeft[7]).toBe(3);
    expect(me(boosted).staff.overrideCards).toBe(1);
    const wiped = tamper(boosted, 7, 'wipe');
    expect(record).toBe(60);
    expect(wiped.cabinetRecords[7]).toBe(60);
    expect(me(wiped).staff.overrideCards).toBe(0);
  });

  it('is ignored outside a shift, during a shakedown, and for bad slots or players', () => {
    const stocked = withCards(shift(), 2);
    for (const action of ['skim', 'pull', 'boost', 'wipe'] as const) {
      for (const phase of ['pre_shift', 'report', 'fired'] as const) {
        const idle: GameState = { ...stocked, phase };
        expect(tamper(idle, 7, action)).toBe(idle);
      }
      const caught = withPlayer(stocked, {
        crime: { ...me(stocked).crime, shakedownActive: true },
      });
      expect(tamper(caught, 7, action)).toBe(caught);
      for (const slot of [-1, TOTAL_ARCADE_CABINET_SLOTS, 1.5]) {
        expect(tamper(stocked, slot, action)).toBe(stocked);
      }
      expect(dispatch(stocked, {
        type: 'CABINET_TAMPER', playerId: 'nobody', slotIndex: 7, tamper: action,
      })).toBe(stocked);
    }
  });
});

describe('no-effect rigging keeps the card', () => {
  it('boost is a no-op while the cabinet still has boosted runs', () => {
    const boosted = tamper(withCards(shift(), 2), 7, 'boost');
    expect(tamper(boosted, 7, 'boost')).toBe(boosted);
    const partly = play(boosted, 7, 40);
    expect(partly.cabinets.boostRunsLeft[7]).toBe(2);
    expect(tamper(partly, 7, 'boost')).toBe(partly);
    expect(me(partly).staff.overrideCards).toBe(1);
  });

  it('wipe is a no-op when the record is at or below the house record', () => {
    const state = withCards(shift(), 1);
    expect(state.cabinetRecords[7]).toBe(60);
    expect(tamper(state, 7, 'wipe')).toBe(state);
    const below: GameState = { ...state, cabinetRecords: withSlot(state.cabinetRecords, 7, 10) };
    expect(tamper(below, 7, 'wipe')).toBe(below);
  });
});

describe('broken cabinets', () => {
  it('refuse PAY_MACHINE_ENTRY', () => {
    const base = shift();
    const state: GameState = {
      ...base,
      cabinets: { ...base.cabinets, broken: withSlot(base.cabinets.broken, 7, true) },
    };
    const machineId = state.machineSlotAssignment[7];
    expect(dispatch(state, {
      type: 'PAY_MACHINE_ENTRY', playerId, machineId, slotIndex: 7,
    })).toBe(state);
  });
});

describe('boosted payouts', () => {
  const boostedShift = () => tamper(withCards(shift(), 1), 7, 'boost');

  it('pays x1.5 on a paid run, consumes one boost, and records the raw score', () => {
    const state = play(boostedShift(), 7, 40);
    const plain = play(shift(), 7, 40);
    expect(plain.tickets).toBe(40);
    expect(state.tickets).toBe(60);
    expect(state.totalTicketsEarned).toBe(60);
    expect(me(state).shiftStats.ticketsEarned).toBe(60);
    expect(state.cabinets.boostRunsLeft[7]).toBe(2);
    expect(state.cabinetRecords[7]).toBe(plain.cabinetRecords[7]);
    const beaten = play(boostedShift(), 7, 74);
    expect(beaten.cabinetRecords[7]).toBe(74);
  });

  it('runs out after three paid runs', () => {
    let state = withPlayer(boostedShift(), { cashCents: 1000 });
    for (let i = 0; i < 3; i++) state = play(state, 7, 40);
    expect(state.tickets).toBe(180);
    expect(state.cabinets.boostRunsLeft[7]).toBe(0);
    expect(play(state, 7, 40).tickets).toBe(220);
  });

  it('applies Liquid Luck first, then x1.5, rounding each step', () => {
    const boosted = boostedShift();
    const lucky = withPlayer(boosted, {
      barBuffs: { ...me(boosted).barBuffs, liquidLuckPlaysRemaining: 2 },
    });
    // 2 -> round(2.5) = 3 -> round(4.5) = 5; boosting first would give 4.
    const state = play(lucky, 7, 2);
    expect(state.tickets).toBe(5);
    expect(me(state).barBuffs.liquidLuckPlaysRemaining).toBe(1);
    expect(state.cabinets.boostRunsLeft[7]).toBe(2);
  });

  it('leaves other cabinets alone', () => {
    const state = play(boostedShift(), 8, 40);
    expect(state.tickets).toBe(40);
    expect(state.cabinets.boostRunsLeft[7]).toBe(3);
  });

  it('does not consume a boost on a free play or a forfeit', () => {
    const boosted = boostedShift();
    const free = play({ ...boosted, activeEvents: ['free_samples'] }, 7, 40);
    expect(free.tickets).toBe(40);
    expect(free.cabinets.boostRunsLeft[7]).toBe(3);
    const forfeited = play(boosted, 7, 40, true);
    expect(forfeited.tickets).toBe(0);
    expect(forfeited.cabinets.boostRunsLeft[7]).toBe(3);
  });
});

describe('confiscation, shift end and resets', () => {
  it('a shakedown returns skimmed cash and pulled tickets', () => {
    const base = shift({ tickets: 10 });
    const cash = me(base).cashCents;
    let state = tamper(tamper(base, 7, 'skim'), 7, 'pull');
    state = dispatch(state, { type: 'MARK_OUTFIT_WANTED', playerId });
    const caught = dispatch(state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(caught).cashCents).toBe(cash);
    expect(caught.tickets).toBe(10);
  });

  it('NEXT_SHIFT restocks the cabinets and keeps Override Cards; START_RUN clears them', () => {
    let state = withCards(shift({ tickets: 10000 }), 3);
    state = tamper(tamper(tamper(state, 7, 'skim'), 7, 'pull'), 7, 'boost');
    state = {
      ...state,
      cabinets: { ...state.cabinets, broken: withSlot(state.cabinets.broken, 3, true) },
    };
    state = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 9999 });
    const next = dispatch(state, { type: 'NEXT_SHIFT' }, () => 0.5);
    expect(next.cabinets).toEqual(createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0.5));
    expect(me(next).staff).toEqual({ heldTool: null, overrideCards: 2 });
    const restarted = dispatch(next, { type: 'START_RUN' }, () => 0.5);
    expect(me(restarted).staff.overrideCards).toBe(0);
  });
});

describe('breakdowns', () => {
  const start = SHIFT_DURATION_SECONDS - 120;

  it('breaks the lowest eligible slot with rng 0 and reschedules 120 s later', () => {
    const state = shift({ cabinets: createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0) });
    expect(stepBreakdowns(state, start + 1, NONE, () => 0)).toBe(state.cabinets);
    const next = stepBreakdowns(state, start, NONE, () => 0);
    expect(next.broken).toEqual(withSlot(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(false), 0, true));
    expect(next.nextBreakdownAtSeconds).toBe(start - 120);
  });

  it('never breaks a protected or already broken slot', () => {
    const state = shift({ cabinets: createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0) });
    const next = stepBreakdowns(state, start, new Set([0, 1]), () => 0);
    expect(next.broken.indexOf(true)).toBe(2);
    const again = stepBreakdowns({ ...state, cabinets: next }, start - 120, new Set([0, 1]), () => 0);
    expect(again.broken.slice(0, 5)).toEqual([false, false, true, true, false]);
  });

  it('caps broken cabinets at 3 but keeps rescheduling', () => {
    const economy = createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0);
    const broken = economy.broken.map((_, i) => i >= 10 && i < 13);
    const state = shift({ cabinets: { ...economy, broken } });
    const next = stepBreakdowns(state, start, NONE, () => 0);
    expect(next.broken).toEqual(broken);
    expect(next.nextBreakdownAtSeconds).toBe(start - 120);
  });

  it('breaks nothing while a player is being escorted but keeps rescheduling', () => {
    const base = shift({ cabinets: createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0) });
    const state = withPlayer(base, { crime: { ...me(base).crime, shakedownActive: true } });
    const next = stepBreakdowns(state, start, NONE, () => 0);
    expect(next.broken).toEqual(Array(TOTAL_ARCADE_CABINET_SLOTS).fill(false));
    expect(next.nextBreakdownAtSeconds).toBe(start - 120);
  });

  it('runs from TICK_TIMER and skips the cabinet the player is on', () => {
    let state = shift({ cabinets: createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0) });
    const machineId = state.machineSlotAssignment[0];
    state = dispatch(state, { type: 'PAY_MACHINE_ENTRY', playerId, machineId, slotIndex: 0 });
    const next = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 120 }, () => 0);
    expect(next.timeRemainingSeconds).toBe(start);
    expect(next.cabinets.broken.indexOf(true)).toBe(1);
  });

  it('does not tick outside a shift', () => {
    const idle = shift({ phase: 'pre_shift' });
    expect(dispatch(idle, { type: 'TICK_TIMER', deltaSeconds: 500 }, () => 0)).toBe(idle);
  });
});

describe('the two cabinets added behind the South Hall East row (V9)', () => {
  const NEW_SLOTS = [48, 49];

  it.each(NEW_SLOTS)('slot %i takes plays, coins, tampering and a record, and the next shift resets it', (slot) => {
    const fresh = shift();
    const { houseRecord } = MACHINE_SCORE_PROFILES[fresh.machineSlotAssignment[slot]];
    const played = play(fresh, slot, houseRecord + 7);
    expect(played.cabinetRecords).toEqual(withSlot(fresh.cabinetRecords, slot, houseRecord + 7));
    const session = dispatch(played, { type: 'NPC_MACHINE_SESSION', slotIndex: slot }, () => 0);
    expect(session.cabinets.coinBoxCents[slot]).toBe(COIN_BOX_START_CENTS + COIN_BOX_NPC_SESSION_CENTS);
    const skimmed = tamper(session, slot, 'skim');
    expect(skimmed.cabinets.coinBoxCents).toEqual(withSlot(fresh.cabinets.coinBoxCents, slot, 0));
    const pulled = tamper(skimmed, slot, 'pull');
    expect(pulled.cabinets.hopperPulledTickets[slot]).toBe(48);
    const boosted = tamper(withCards(pulled, 2), slot, 'boost');
    expect(boosted.cabinets.boostRunsLeft[slot]).toBe(BOOST_RUNS);
    expect(tamper(boosted, slot, 'wipe').cabinetRecords).toEqual(fresh.cabinetRecords);

    const next = dispatch({ ...boosted, phase: 'report' }, { type: 'NEXT_SHIFT' }, () => 0.5);
    expect(next.cabinets).toEqual(createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0.5));
    expect(next.cabinetRecords[slot]).toBe(MACHINE_SCORE_PROFILES[next.machineSlotAssignment[slot]].houseRecord);
  });

  it.each(NEW_SLOTS)('slot %i breaks down, and a worker or the player on a job mends it', (slot) => {
    const clear = shift({ jobs: { ...shift().jobs, list: [] } });
    const state = { ...clear, cabinets: createCabinetEconomy(TOTAL_ARCADE_CABINET_SLOTS, () => 0) };
    const others = new Set(Array.from({ length: TOTAL_ARCADE_CABINET_SLOTS }, (_, i) => i).filter((i) => i !== slot));
    const broken = { ...state, cabinets: stepBreakdowns(state, SHIFT_DURATION_SECONDS - 120, others, () => 0) };
    expect(broken.cabinets.broken.indexOf(true)).toBe(slot);
    expect(dispatch(broken, { type: 'WORKER_REPAIR_CABINET', slotIndex: slot }).cabinets.broken[slot]).toBe(false);
    const list: ShiftJob[] = [{ id: 'job_0', type: 'repair', target: slot, status: 'open', progress: 0 }];
    const job = withPlayer({ ...broken, jobs: { ...broken.jobs, list } }, { staff: { ...me(broken).staff, heldTool: 'toolkit' } });
    const done = dispatch(job, { type: 'JOB_COMPLETE', playerId, jobId: 'job_0' });
    expect(done.cabinets.broken[slot]).toBe(false);
  });

  it('breakdowns and job boards pick among all 50, by as many draws as before', () => {
    const state = { ...shift(), jobs: { ...shift().jobs, list: [] } };
    const at = state.cabinets.nextBreakdownAtSeconds;
    let draws = 0;
    const last = stepBreakdowns(state, at, NONE, () => (++draws, 0.999999));
    expect([last.broken.indexOf(true), draws]).toEqual([49, 2]);
    const targets = new Set<number>();
    let seed = 5;
    const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 3000; i++) {
      for (const j of generateShiftJobs(rng, TOTAL_ARCADE_CABINET_SLOTS, [])) if (j.type === 'repair') targets.add(j.target);
    }
    expect([...targets].sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });
});

describe('a worker repairs a random breakdown', () => {
  const repair = (slotIndex: number) => ({ type: 'WORKER_REPAIR_CABINET', slotIndex }) as const;
  const repairJob = (target: number, status: ShiftJob['status'] = 'open'): ShiftJob => ({
    id: `repair_${target}`, type: 'repair', target, status, progress: 0,
  });

  /** `slots` are broken; `jobs` is the whole job list. */
  function broken(slots: number[], jobs: ShiftJob[] = [], overrides: Partial<GameState> = {}): GameState {
    const base = shift(overrides);
    return {
      ...base,
      jobs: { ...base.jobs, list: jobs },
      cabinets: { ...base.cabinets, broken: base.cabinets.broken.map((_, i) => slots.includes(i)) },
    };
  }

  it('a worker clears a random breakdown', () => {
    const state = broken([7, 9], [repairJob(9)]);
    const next = dispatch(state, repair(7));
    // Only slot 7 changes: no cash, no tickets, no job progress.
    expect(next).toEqual({
      ...state,
      cabinets: { ...state.cabinets, broken: withSlot(state.cabinets.broken, 7, false) },
    });
    expect(state.cabinets.broken[7]).toBe(true);
  });

  it('never touches a repair job target or a working cabinet', () => {
    const state = broken([7, 9], [repairJob(9)]);
    for (const slot of [9, 8, -1, TOTAL_ARCADE_CABINET_SLOTS, 1.5, NaN]) {
      expect(dispatch(state, repair(slot)), `slot ${slot}`).toBe(state);
    }
  });

  it('refused outside a shift', () => {
    for (const phase of ['pre_shift', 'report', 'fired'] as const) {
      const state = broken([7], [], { phase });
      expect(dispatch(state, repair(7)), phase).toBe(state);
    }
  });

  it('draws no rng', () => {
    const next = dispatch(broken([7]), repair(7), () => {
      throw new Error('drew from the rng');
    });
    expect(next.cabinets.broken[7]).toBe(false);
  });

  it('randomBreakdowns lists broken slots that are not repair targets', () => {
    expect(randomBreakdowns(broken([]))).toEqual([]);
    expect(randomBreakdowns(broken([30, 2, 9, 12], [repairJob(9), repairJob(4)]))).toEqual([2, 12, 30]);
    // Another job's target is no cabinet slot.
    const bin: ShiftJob = { ...repairJob(2), id: 'bin', type: 'take_trash' };
    expect(randomBreakdowns(broken([2], [bin]))).toEqual([2]);
  });

  it('a repaired slot can break again later and frees room under the cap', () => {
    const state = broken([0, 1, 2]);
    const due = state.cabinets.nextBreakdownAtSeconds;
    expect(randomBreakdowns(state)).toHaveLength(MAX_BROKEN_CABINETS);
    expect(stepBreakdowns(state, due, NONE, () => 0).broken).toEqual(state.cabinets.broken);
    const repaired = dispatch(state, repair(1));
    expect(randomBreakdowns(repaired)).toEqual([0, 2]);
    expect(stepBreakdowns(repaired, due, NONE, () => 0).broken).toEqual(state.cabinets.broken);
  });
});
