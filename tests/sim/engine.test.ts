import { describe, it, expect } from 'vitest';
import {
  createInitialState,
  dispatch,
  roundToNearestHalfDollar,
  floorToHalfDollar,
  getEffectiveMachineCostCents,
  isNextArcadePlayFree,
  calculateTicketPayout,
  createShuffledMachineSlotAssignment,
  shuffleMachineSlots,
} from '../../src/sim/engine';
import {
  areEventsConflicting,
  getCombinedEventModifiers,
  getEventCountForShift,
  rollShiftEvents,
} from '../../src/sim/events';
import {
  ALL_MACHINE_IDS,
  LOCAL_PLAYER_ID,
  SHIFT_DURATION_SECONDS,
  LIQUID_LUCK_TICKET_MULTIPLIER,
  LUCKY_LIME_TICKET_MULTIPLIER,
  MACHINE_SCORE_PROFILES,
  TOTAL_ARCADE_CABINET_SLOTS,
} from '../../src/sim/config';
import { challengeTargetFor, createCabinetRecords } from '../../src/sim/records';
import { makeCheckpoint, restoreRun } from '../../src/sim/runCheckpoint';
import type { Action, EventId, GameState, MachineId, SodaId } from '../../src/sim/types';
import { withCash } from './testHelpers';

/** A new run with $10.00, so arcade plays can be paid for. */
function withState(overrides: Partial<GameState>): GameState {
  const base = withCash(createInitialState(() => 0.5), 1000);
  // Challenge already claimed, so payout assertions never depend on the random daily game.
  const dailyChallenge = { ...base.dailyChallenge, awarded: true };
  return { ...base, dailyChallenge, ...overrides };
}

function makeAllMachinesPlayed(count = 1): Record<MachineId, number> {
  return {
    snake: count,
    brick_breaker: count,
    space_shooter: count,
    whack_a_mole: count,
    stack_attack: count,
    laser_dodge: count,
    pong_blitz: count,
    asteroids: count,
    flappy_neon: count,
    pac_maze: count,
    crossy_lane: count,
    missile_command: count,
    reaction_rush: count,
    dino_runner: count,
    memory_matrix: count,
    target_gallery: count,
    rhythm_beat: count,
    pinball_blitz: count,
    air_hockey: count,
    centipede_zap: count,
    skee_roll: count,
    hoop_shot: count,
    neon_drift: count,
    wire_runner: count,
  };
}

/** 50 slots: two different games three times, every other exactly twice. */
function expectSlotAssignment(assignment: readonly MachineId[]): void {
  expect(TOTAL_ARCADE_CABINET_SLOTS).toBe(50);
  expect(assignment).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
  const counts = new Map<MachineId, number>();
  for (const id of assignment) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  expect(counts.size).toBe(ALL_MACHINE_IDS.length);
  const copies = ALL_MACHINE_IDS.map((id) => counts.get(id)!);
  expect(copies.filter((n) => n === 3)).toHaveLength(2);
  expect(copies.filter((n) => n === 2)).toHaveLength(ALL_MACHINE_IDS.length - 2);
}

describe('sim rounding helpers', () => {
  it('rounds and floors to nearest 50 cents', () => {
    expect(roundToNearestHalfDollar(125)).toBe(150);
    expect(roundToNearestHalfDollar(124)).toBe(100);
    expect(roundToNearestHalfDollar(50)).toBe(50);
    expect(floorToHalfDollar(149)).toBe(100);
    expect(floorToHalfDollar(150)).toBe(150);
    expect(floorToHalfDollar(199)).toBe(150);
    expect(floorToHalfDollar(49)).toBe(0);
  });
});

describe('sim stacked events', () => {
  it('follows the shift count curve: Shift 1 = 0, Shifts 2-3 = 1, Shifts 4-6 = 1-2, Shifts 7+ = 2-3', () => {
    expect(getEventCountForShift(1, () => 0)).toBe(0);
    expect(getEventCountForShift(1, () => 0.99)).toBe(0);

    expect(getEventCountForShift(2, () => 0)).toBe(1);
    expect(getEventCountForShift(3, () => 0.99)).toBe(1);

    expect(getEventCountForShift(4, () => 0.1)).toBe(1);
    expect(getEventCountForShift(4, () => 0.9)).toBe(2);
    expect(getEventCountForShift(6, () => 0.1)).toBe(1);
    expect(getEventCountForShift(6, () => 0.9)).toBe(2);

    expect(getEventCountForShift(7, () => 0.1)).toBe(2);
    expect(getEventCountForShift(7, () => 0.9)).toBe(3);
    expect(getEventCountForShift(12, () => 0.9)).toBe(3);
  });

  it('detects all configured conflicting event pairs symmetrically', () => {
    expect(areEventsConflicting('happy_hour', 'inflation')).toBe(true);
    expect(areEventsConflicting('inflation', 'happy_hour')).toBe(true);
    expect(areEventsConflicting('happy_hour', 'high_stakes')).toBe(true);
    expect(areEventsConflicting('inflation', 'high_stakes')).toBe(true);
    expect(areEventsConflicting('free_samples', 'happy_hour')).toBe(true);
    expect(areEventsConflicting('ticket_flood', 'high_stakes')).toBe(true);
    expect(areEventsConflicting('happy_hour', 'ticket_flood')).toBe(false);
    expect(areEventsConflicting('jackpot_night', 'corporate_greed')).toBe(false);
  });

  it('rollShiftEvents enforces shift count curve, avoids repeats, and NEVER returns conflicting or duplicate pairs', () => {
    expect(rollShiftEvents(1, [], () => 0)).toEqual([]);

    const shift2 = rollShiftEvents(2, [], () => 0);
    expect(shift2).toHaveLength(1);

    const shift3 = rollShiftEvents(3, shift2, () => 0);
    expect(shift3).toHaveLength(1);
    expect(shift3[0]).not.toBe(shift2[0]);

    // Deterministic seeded LCG stress test across 200 rolls on shifts 2..10
    let seed = 1337;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 0x100000000;
      return seed / 0x100000000;
    };

    let prev: EventId[] = [];
    for (let i = 0; i < 200; i++) {
      const shift = (i % 9) + 2; // shifts 2..10
      const rolled = rollShiftEvents(shift, prev, rng);

      if (shift <= 3) {
        expect(rolled.length).toBe(1);
      } else if (shift <= 6) {
        expect(rolled.length).toBeGreaterThanOrEqual(1);
        expect(rolled.length).toBeLessThanOrEqual(2);
      } else {
        expect(rolled.length).toBeGreaterThanOrEqual(2);
        expect(rolled.length).toBeLessThanOrEqual(3);
      }

      // No duplicates
      expect(new Set(rolled).size).toBe(rolled.length);

      // Zero conflicting pairs
      for (let a = 0; a < rolled.length; a++) {
        for (let b = a + 1; b < rolled.length; b++) {
          expect(areEventsConflicting(rolled[a], rolled[b])).toBe(false);
        }
      }

      prev = rolled;
    }
  });

  it('computes combined modifiers for all 8 events including per-machine mechanics', () => {
    expect(getCombinedEventModifiers([])).toEqual({
      costMultiplier: 1,
      ticketMultiplier: 1,
      quotaMultiplier: 1,
      freeFirstPlay: false,
    });
    expect(getCombinedEventModifiers(['happy_hour'])).toEqual({
      costMultiplier: 0.5,
      ticketMultiplier: 1,
      quotaMultiplier: 1,
      freeFirstPlay: false,
    });
    expect(getCombinedEventModifiers(['inflation', 'corporate_greed'])).toEqual({
      costMultiplier: 1.5,
      ticketMultiplier: 1,
      quotaMultiplier: 1.2,
      freeFirstPlay: false,
    });
    expect(getCombinedEventModifiers(['high_stakes'])).toEqual({
      costMultiplier: 2,
      ticketMultiplier: 2.5,
      quotaMultiplier: 1,
      freeFirstPlay: false,
    });
    expect(getCombinedEventModifiers(['ticket_flood'])).toEqual({
      costMultiplier: 1,
      ticketMultiplier: 1.5,
      quotaMultiplier: 1,
      freeFirstPlay: false,
    });
    expect(
      getCombinedEventModifiers(['jackpot_night'], {
        machineId: 'space_shooter',
        jackpotMachineId: 'space_shooter',
      }).ticketMultiplier,
    ).toBe(2.5);
    expect(
      getCombinedEventModifiers(['jackpot_night'], {
        machineId: 'snake',
        jackpotMachineId: 'space_shooter',
      }).ticketMultiplier,
    ).toBe(1);
    expect(
      getCombinedEventModifiers(['free_samples'], {
        machineId: 'snake',
        machinePlaysThisShift: 0,
      }).freeFirstPlay,
    ).toBe(true);
    expect(
      getCombinedEventModifiers(['free_samples'], {
        machineId: 'snake',
        machinePlaysThisShift: 1,
      }).freeFirstPlay,
    ).toBe(false);
    expect(
      getCombinedEventModifiers(['one_hit_wonder'], {
        machineId: 'snake',
        machinePlaysThisShift: 0,
      }).ticketMultiplier,
    ).toBe(2);
    expect(
      getCombinedEventModifiers(['one_hit_wonder'], {
        machineId: 'snake',
        machinePlaysThisShift: 1,
      }).ticketMultiplier,
    ).toBe(0.75);
  });
});

describe('sim engine initial state & START_RUN', () => {
  it('creates Shift 1 pre_shift state with empty stacked events, roulette/slots/baccarat/dice state, and 24-machine / 50-slot counters', () => {
    const state = createInitialState();
    expect(state.phase).toBe('pre_shift');
    expect(state.shift).toBe(1);
    expect(state.timeRemainingSeconds).toBe(SHIFT_DURATION_SECONDS);
    expect(state.tickets).toBe(0);
    expect(state.quota).toBe(500);
    expect(state).not.toHaveProperty('baseBudgetCents');
    expect(state.activeEvents).toEqual([]);
    expect(state.lastEvents).toEqual([]);
    expect(state.jackpotMachineId).toBeNull();
    expect(ALL_MACHINE_IDS).toHaveLength(24);
    expect(Object.keys(state.teamMachinePlaysThisShift)).toEqual([...ALL_MACHINE_IDS]);
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    expect(state.players[LOCAL_PLAYER_ID].activeMachine).toBeNull();
    expect(state.players[LOCAL_PLAYER_ID].roulette.pendingBets).toEqual([]);
    expect(state.players[LOCAL_PLAYER_ID].baccarat.phase).toBe('betting');
    expect(state.players[LOCAL_PLAYER_ID].baccarat.shoe).toHaveLength(312);
    expect(state.players[LOCAL_PLAYER_ID].highLowDice.phase).toBe('betting');
    expect(state.players[LOCAL_PLAYER_ID].lastSlotsResult).toBeNull();
    expect(state.players[LOCAL_PLAYER_ID].loan).toEqual({
      debtCents: 0,
      overdueShifts: 0,
      borrowedThisShift: false,
      lastGarnishedCents: 0,
    });
    expect(state.players[LOCAL_PLAYER_ID].barBuffs).toEqual({
      espressoActive: false,
      liquidLuckPlaysRemaining: 0,
      doubleShotActive: false,
      coldBrewActive: false,
      loungeLizardEndsAtSeconds: null,
      highRollerBetsLeft: 0,
      highRollerBonusCents: { roulette: 0, dice: 0, slots: 0 },
      boughtDrinksThisShift: [],
      vending: null,
    });
    expectSlotAssignment(state.machineSlotAssignment);
    expect(state.lastReport).toBeNull();
  });

  it('createShuffledMachineSlotAssignment / shuffleMachineSlots returns a deterministic 50-slot permutation with 2 of every MachineId and two third copies', () => {
    const first = createShuffledMachineSlotAssignment(() => 0);
    const second = shuffleMachineSlots(() => 0);
    expect(first).toEqual(second);
    expectSlotAssignment(first);
    expect(first.slice(0, 48)).not.toEqual([...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS]);
  });

  // The count every later seeded roll depends on: 4 discarded draws, 2 for the third copies, then 49 shuffle swaps.
  it('the slot assignment draws exactly 55 values', () => {
    for (const value of [0, 0.5, 0.999999]) {
      let draws = 0;
      createShuffledMachineSlotAssignment(() => {
        draws += 1;
        return value;
      });
      expect(draws).toBe(55);
    }
  });

  it('what the same rng gives next is what it gave after the 48-slot shuffle', () => {
    const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (const seed of [1, 7, 1234, 99991]) {
      const before = seeded(seed);
      // V8's: 8 discarded draws and 47 swaps.
      for (let i = 0; i < 8 + 47; i++) before();
      const now = seeded(seed);
      createShuffledMachineSlotAssignment(now);
      expect([now(), now(), now()], `seed ${seed}`).toEqual([before(), before(), before()]);
    }
  });

  it('the two third copies are always different games, and any game can be one', () => {
    const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const rng = seeded(21);
    const extras = new Set<MachineId>();
    for (let i = 0; i < 400; i++) {
      const slots = createShuffledMachineSlotAssignment(rng);
      expectSlotAssignment(slots);
      for (const id of ALL_MACHINE_IDS) if (slots.filter((s) => s === id).length === 3) extras.add(id);
    }
    expect([...extras].sort()).toEqual([...ALL_MACHINE_IDS].sort());
  });

  it('the same seed reproduces the assignment and different seeds differ', () => {
    const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const first = createShuffledMachineSlotAssignment(seeded(7));
    const other = createShuffledMachineSlotAssignment(seeded(8));
    expect(createShuffledMachineSlotAssignment(seeded(7))).toEqual(first);
    expect(other).not.toEqual(first);
    expectSlotAssignment(first);
    expectSlotAssignment(other);
  });

  it('START_RUN resets to a fresh initial state with 50 shuffled cabinet slots', () => {
    const dirty = withState({
      phase: 'fired',
      shift: 4,
      tickets: 999,
      activeEvents: ['inflation'],
      teamArcadePlaysThisRun: 12,
    });
    const reset = dispatch(dirty, { type: 'START_RUN' });
    expect(reset.phase).toBe('pre_shift');
    expect(reset.shift).toBe(1);
    expect(reset.tickets).toBe(0);
    expect(reset.activeEvents).toEqual([]);
    expect(reset.teamArcadePlaysThisRun).toBe(0);
    expect(dirty.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(reset.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    expectSlotAssignment(reset.machineSlotAssignment);
  });
});

describe('BUY_UPGRADE', () => {
  it('deducts V2C steeper ticket costs and increments upgrade level during pre_shift', () => {
    const start = withState({ tickets: 650 });
    const next = dispatch(start, {
      type: 'BUY_UPGRADE',
      playerId: LOCAL_PLAYER_ID,
      upgradeId: 'ticket_printer',
    });
    expect(next.tickets).toBe(150); // 650 - 500
    expect(next.upgrades.ticket_printer).toBe(1);
    expect(start.tickets).toBe(650);
    expect(start.upgrades.ticket_printer).toBe(0);
  });

  it('an upgrade is paid from carried tickets first, then the locker', () => {
    const base = withState({ tickets: 200 });
    const player = base.players[LOCAL_PLAYER_ID];
    const saved = (tickets: number) => ({
      ...base, players: { [LOCAL_PLAYER_ID]: { ...player, locker: { ...player.locker, tickets } } },
    });
    const buy = (s: GameState) =>
      dispatch(s, { type: 'BUY_UPGRADE', playerId: LOCAL_PLAYER_ID, upgradeId: 'ticket_printer' });
    const bought = buy(saved(900));
    expect(bought.upgrades.ticket_printer).toBe(1);
    expect(bought.tickets).toBe(0);
    expect(bought.players[LOCAL_PLAYER_ID].locker.tickets).toBe(600); // 200 + 900 - 500
    const short = saved(299);
    expect(buy(short)).toBe(short);
  });

  it('rejects upgrade purchase when insufficient tickets, at max level, or outside pre_shift', () => {
    const lowTickets = withState({ tickets: 450 }); // ticket_printer lv1 is now 500
    expect(
      dispatch(lowTickets, {
        type: 'BUY_UPGRADE',
        playerId: LOCAL_PLAYER_ID,
        upgradeId: 'ticket_printer',
      }),
    ).toBe(lowTickets);

    const maxLevel = withState({
      tickets: 5000,
      upgrades: { ...createInitialState().upgrades, piggy_bank: 2 },
    });
    expect(
      dispatch(maxLevel, {
        type: 'BUY_UPGRADE',
        playerId: LOCAL_PLAYER_ID,
        upgradeId: 'piggy_bank',
      }),
    ).toBe(maxLevel);

    const inShift = withState({ phase: 'shift', tickets: 5000 });
    expect(
      dispatch(inShift, {
        type: 'BUY_UPGRADE',
        playerId: LOCAL_PLAYER_ID,
        upgradeId: 'ticket_printer',
      }),
    ).toBe(inShift);
  });
});

describe('BUY_UPGRADE with counterfeits', () => {
  interface Piles { tickets?: number; fakes?: number }
  /** Before a shift, with these piles; Ticket Printer level 1 costs 500. */
  const owning = (carried: Piles, stored: Piles = {}): GameState => {
    const base = withState({ tickets: carried.tickets ?? 0 });
    const player = base.players[LOCAL_PLAYER_ID];
    return {
      ...base,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...player,
          pockets: { ...player.pockets, counterfeits: carried.fakes ?? 0 },
          locker: { ...player.locker, tickets: stored.tickets ?? 0, counterfeits: stored.fakes ?? 0 },
        },
      },
    };
  };
  const buy = (s: GameState, counterfeits: number | undefined, rng: () => number = () => 0.99) =>
    dispatch(s, { type: 'BUY_UPGRADE', playerId: LOCAL_PLAYER_ID, upgradeId: 'ticket_printer', counterfeits }, rng);
  const piles = (s: GameState) => {
    const { pockets, locker } = s.players[LOCAL_PLAYER_ID];
    return [s.tickets, locker.tickets, pockets.counterfeits, locker.counterfeits];
  };
  const penalty = (s: GameState) => s.players[LOCAL_PLAYER_ID].penalty;

  const with500Stored = (s: GameState): GameState => {
    const player = s.players[LOCAL_PLAYER_ID];
    return { ...s, players: { [LOCAL_PLAYER_ID]: { ...player, locker: { ...player.locker, counterfeits: 500 } } } };
  };

  it('draws nothing at half or less, and once above it', () => {
    const s = owning({ tickets: 500, fakes: 500 });
    const draws = (fakes: number | undefined) => {
      let count = 0;
      const next = buy(s, fakes, () => { count += 1; return 0.99; });
      expect(next.upgrades.ticket_printer).toBe(1);
      return count;
    };
    expect([undefined, 0, 1, 250, 251, 500].map(draws)).toEqual([0, 0, 0, 0, 1, 1]);
  });

  it('is caught only when the draw is below the risk', () => {
    const s = owning({ fakes: 500 });
    expect(buy(s, 500, () => 0.7499).upgrades.ticket_printer).toBe(0);
    expect(buy(s, 500, () => 0.75).upgrades.ticket_printer).toBe(1);
  });

  it('pays from all four piles in order', () => {
    const s = owning({ tickets: 100, fakes: 50 }, { tickets: 300, fakes: 400 });
    // 200 fakes (50 + 150), 300 real (100 + 200).
    const bought = buy(s, 200);
    expect(bought.upgrades.ticket_printer).toBe(1);
    expect(piles(bought)).toEqual([0, 100, 0, 250]);
    expect(penalty(bought)).toEqual(penalty(s));
    expect(piles(s)).toEqual([100, 300, 50, 400]);
  });

  it('caught: fakes gone, real tickets kept, level unchanged, guard this coming shift', () => {
    const s = owning({ tickets: 100, fakes: 50 }, { tickets: 300, fakes: 400 });
    const caught = buy(s, 300, () => 0);
    expect(piles(caught)).toEqual([100, 300, 0, 150]);
    expect(caught.upgrades).toEqual(s.upgrades);
    expect(penalty(caught)).toEqual({ pendingNextShift: false, activeThisShift: true });
    // A second catch takes its own fakes and changes nothing about the guard.
    const again = buy(with500Stored(caught), 400, () => 0);
    expect(piles(again)).toEqual([100, 300, 0, 100]);
    expect(penalty(again)).toEqual(penalty(caught));
  });

  it('caught, then START_SHIFT: the tail guard is there, and gone the shift after', () => {
    let s = buy(owning({ tickets: 2000, fakes: 500 }), 500, () => 0);
    s = dispatch(s, { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
    expect([s.phase, penalty(s).activeThisShift]).toEqual(['shift', true]);
    s = dispatch(s, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    s = dispatch(s, { type: 'NEXT_SHIFT' }, () => 0.5);
    s = dispatch(s, { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
    expect(s.shift).toBe(2);
    expect(penalty(s)).toEqual({ pendingNextShift: false, activeThisShift: false });
  });

  it('refuses a count that is not whole, over the price or over what is owned, and a real part that falls short', () => {
    const never = () => { throw new Error('a refusal draws nothing'); };
    const rich = owning({ tickets: 5000, fakes: 400 }, { fakes: 600 });
    for (const bad of [-1, 0.5, 300.5, NaN, Infinity, 501]) expect(buy(rich, bad, never)).toBe(rich);
    const few = owning({ tickets: 5000, fakes: 100 }, { fakes: 200 });
    expect(buy(few, 301, never)).toBe(few);
    const short = owning({ tickets: 50, fakes: 500 }, { tickets: 49 });
    expect(buy(short, 400, never)).toBe(short);
    expect(buy(short, undefined, never)).toBe(short);
    const working: GameState = { ...rich, phase: 'shift' };
    expect(buy(working, 500, never)).toBe(working);
  });
});

describe('getEffectiveMachineCostCents, Loyalty Card & Free Samples', () => {
  it('applies event multipliers to machine entry costs', () => {
    expect(getEffectiveMachineCostCents(withState({ activeEvents: [] }), 'snake')).toBe(100);
    expect(getEffectiveMachineCostCents(withState({ activeEvents: ['happy_hour'] }), 'snake')).toBe(50);
    expect(getEffectiveMachineCostCents(withState({ activeEvents: ['inflation'] }), 'brick_breaker')).toBe(150);
    expect(getEffectiveMachineCostCents(withState({ activeEvents: ['high_stakes'] }), 'pong_blitz')).toBe(200);
  });

  it('free_samples makes first play on each machine free and charges normally on play 2', () => {
    let state = withState({
      phase: 'shift',
      activeEvents: ['free_samples'],
    });

    expect(getEffectiveMachineCostCents(state, 'snake')).toBe(0);
    expect(getEffectiveMachineCostCents(state, 'space_shooter')).toBe(0);

    // Play 1 on snake is free
    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(state.players[LOCAL_PLAYER_ID].activeMachine?.wasFree).toBe(true);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.freePlaysTriggered).toBe(1);

    state = dispatch(state, {
      type: 'RECORD_ARCADE_RESULT',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
      baseTickets: 40,
    });

    // Play 2 on snake charges normally, while space_shooter is still free!
    expect(getEffectiveMachineCostCents(state, 'snake')).toBe(100);
    expect(getEffectiveMachineCostCents(state, 'space_shooter')).toBe(0);

    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(900);
    expect(state.players[LOCAL_PLAYER_ID].activeMachine?.wasFree).toBe(false);
  });

  it('makes every 5th / 4th / 3rd play free based on Loyalty Card level using teamArcadePlaysThisRun + 1', () => {
    const lv1 = withState({
      upgrades: { ...createInitialState().upgrades, loyalty_card: 1 },
      teamArcadePlaysThisRun: 4, // upcoming play #5
    });
    expect(isNextArcadePlayFree(lv1)).toBe(true);
    expect(getEffectiveMachineCostCents(lv1, 'snake')).toBe(0);

    const lv1NotFree = { ...lv1, teamArcadePlaysThisRun: 3 }; // upcoming play #4
    expect(isNextArcadePlayFree(lv1NotFree)).toBe(false);
    expect(getEffectiveMachineCostCents(lv1NotFree, 'snake')).toBe(100);

    const lv2 = withState({
      upgrades: { ...createInitialState().upgrades, loyalty_card: 2 },
      teamArcadePlaysThisRun: 3, // upcoming play #4
    });
    expect(isNextArcadePlayFree(lv2)).toBe(true);

    const lv3 = withState({
      upgrades: { ...createInitialState().upgrades, loyalty_card: 3 },
      teamArcadePlaysThisRun: 2, // upcoming play #3
    });
    expect(isNextArcadePlayFree(lv3)).toBe(true);
  });
});

describe('calculateTicketPayout & per-machine events (one_hit_wonder, jackpot_night, ticket_flood)', () => {
  it('multiplies Ticket Printer, High Stakes, and Double Trouble correctly', () => {
    const state = withState({
      activeEvents: ['high_stakes'],
      upgrades: { ...createInitialState().upgrades, ticket_printer: 2 },
    });
    // base=100 * 1.3 * 2.5 * 2 = 650
    expect(calculateTicketPayout(state, 100, true, 'snake')).toBe(650);
    // base=33 * 1.3 * 2.5 * 2 = 214.5 -> Math.round -> 215
    expect(calculateTicketPayout(state, 33, true, 'snake')).toBe(215);
    // without Double Trouble: 100 * 1.3 * 2.5 = 325
    expect(calculateTicketPayout(state, 100, false, 'snake')).toBe(325);
  });

  it('one_hit_wonder applies 2x tickets on play 1 of a machine and 0.75x on play 2+', () => {
    let state = withState({
      phase: 'shift',
      activeEvents: ['one_hit_wonder'],
    });

    // Play 1 on laser_dodge -> 2x
    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'laser_dodge',
    });
    state = dispatch(state, {
      type: 'RECORD_ARCADE_RESULT',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'laser_dodge',
      baseTickets: 100,
    });
    expect(state.tickets).toBe(200);

    // Play 2 on laser_dodge -> 0.75x
    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'laser_dodge',
    });
    state = dispatch(state, {
      type: 'RECORD_ARCADE_RESULT',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'laser_dodge',
      baseTickets: 100,
    });
    expect(state.tickets).toBe(275); // 200 + 75

    // Play 1 on a different machine (whack_a_mole) -> still 2x!
    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'whack_a_mole',
    });
    state = dispatch(state, {
      type: 'RECORD_ARCADE_RESULT',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'whack_a_mole',
      baseTickets: 100,
    });
    expect(state.tickets).toBe(475); // 275 + 200
  });

  it('jackpot_night applies 2.5x tickets to jackpotMachineId only', () => {
    const state = withState({
      phase: 'shift',
      activeEvents: ['jackpot_night'],
      jackpotMachineId: 'stack_attack',
    });

    expect(calculateTicketPayout(state, 100, false, 'stack_attack')).toBe(250);
    expect(calculateTicketPayout(state, 100, false, 'snake')).toBe(100);
    expect(calculateTicketPayout(state, 100, false, 'pong_blitz')).toBe(100);
  });
});

describe('PAY_MACHINE_ENTRY & RECORD_ARCADE_RESULT', () => {
  it('deducts cost, tracks Double Trouble, credits tickets, updates per-machine stats, and triggers Spare Change refund', () => {
    let state = withState({
      phase: 'shift',
      upgrades: {
        ...createInitialState().upgrades,
        double_trouble: 1,
        spare_change: 1, // 15% chance
      },
    });

    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });

    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(900);
    expect(state.players[LOCAL_PLAYER_ID].activeMachine).toMatchObject({
      machineId: 'snake',
      paidCents: 100,
      wasFree: false,
      isDoubleTrouble: true,
    });
    expect(state.teamArcadePlaysThisRun).toBe(1);
    expect(state.teamArcadePlaysThisShift).toBe(1);
    expect(state.teamMachinePlaysThisShift.snake).toBe(1);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.cashSpentCents).toBe(100);

    // rng() = 0.10 < 0.15 -> triggers Spare Change refund
    state = dispatch(
      state,
      {
        type: 'RECORD_ARCADE_RESULT',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'snake',
        baseTickets: 50,
      },
      () => 0.1,
    );

    expect(state.players[LOCAL_PLAYER_ID].activeMachine).toBeNull();
    expect(state.tickets).toBe(100); // 50 * 2 (Double Trouble)
    expect(state.totalTicketsEarned).toBe(100);
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(1000); // refunded $1.00
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.machinePlays.snake).toBe(1);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.machineTickets.snake).toBe(100);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.ticketsEarned).toBe(100);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.refundsTriggered).toBe(1);

    // Second play on a new V2A machine should NOT get Double Trouble (lv 1 is first 1 play)
    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'space_shooter',
    });
    expect(state.players[LOCAL_PLAYER_ID].activeMachine?.isDoubleTrouble).toBe(false);

    // rng() = 0.90 >= 0.15 -> no refund
    state = dispatch(
      state,
      {
        type: 'RECORD_ARCADE_RESULT',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'space_shooter',
        baseTickets: 40,
      },
      () => 0.9,
    );
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(900);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.machinePlays.space_shooter).toBe(1);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.machineTickets.space_shooter).toBe(40);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.refundsTriggered).toBe(1);
  });

  it('does not trigger Spare Change refund on free plays or forfeited plays', () => {
    let freeState = withState({
      phase: 'shift',
      teamArcadePlaysThisRun: 4, // play #5 is free at lv 1
      upgrades: {
        ...createInitialState().upgrades,
        loyalty_card: 1,
        spare_change: 3, // 35%
      },
    });
    freeState = dispatch(freeState, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(freeState.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(freeState.players[LOCAL_PLAYER_ID].shiftStats.freePlaysTriggered).toBe(1);

    freeState = dispatch(
      freeState,
      {
        type: 'RECORD_ARCADE_RESULT',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'snake',
        baseTickets: 30,
      },
      () => 0.0,
    );
    expect(freeState.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(freeState.players[LOCAL_PLAYER_ID].shiftStats.refundsTriggered).toBe(0);

    let forfeitState = withState({
      phase: 'shift',
      upgrades: {
        ...createInitialState().upgrades,
        spare_change: 3,
      },
    });
    forfeitState = dispatch(forfeitState, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    forfeitState = dispatch(
      forfeitState,
      {
        type: 'RECORD_ARCADE_RESULT',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'snake',
        baseTickets: 100,
        forfeited: true,
      },
      () => 0.0,
    );
    expect(forfeitState.players[LOCAL_PLAYER_ID].cashCents).toBe(900);
    expect(forfeitState.tickets).toBe(0);
    expect(forfeitState.players[LOCAL_PLAYER_ID].shiftStats.refundsTriggered).toBe(0);
  });

  it('applies Liquid Luck +25% ticket bonus on next 3 non-forfeited arcade plays and skips forfeited plays', () => {
    const base = createInitialState();
    // $10.00 covers the $3.00 beer plus five $1.00 plays.
    let state = withState({
      phase: 'shift',
      players: {
        [LOCAL_PLAYER_ID]: { ...base.players[LOCAL_PLAYER_ID], cashCents: 1000 },
      },
    });
    state = dispatch(state, {
      type: 'BAR_BUY_DRINK',
      playerId: LOCAL_PLAYER_ID,
      drinkId: 'liquid_luck',
    });
    expect(state.players[LOCAL_PLAYER_ID].barBuffs.liquidLuckPlaysRemaining).toBe(3);

    // Forfeited play should NOT consume Liquid Luck charge
    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    state = dispatch(state, {
      type: 'RECORD_ARCADE_RESULT',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
      baseTickets: 100,
      forfeited: true,
    });
    expect(state.tickets).toBe(0);
    expect(state.players[LOCAL_PLAYER_ID].barBuffs.liquidLuckPlaysRemaining).toBe(3);

    // Next 3 plays get +25% (100 -> 125 each)
    for (let i = 1; i <= 3; i++) {
      state = dispatch(state, {
        type: 'PAY_MACHINE_ENTRY',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'snake',
      });
      state = dispatch(state, {
        type: 'RECORD_ARCADE_RESULT',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'snake',
        baseTickets: 100,
      });
      expect(state.tickets).toBe(i * 125);
      expect(
        state.players[LOCAL_PLAYER_ID].barBuffs.liquidLuckPlaysRemaining,
      ).toBe(3 - i);
    }

    // 4th play has no Liquid Luck bonus (100 -> 100)
    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    state = dispatch(state, {
      type: 'RECORD_ARCADE_RESULT',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
      baseTickets: 100,
    });
    expect(state.tickets).toBe(475);
  });

  it('Lucky Lime waits for the next counted play', () => {
    const lime = { soda: 'lucky_lime', endsAtSeconds: 540 } as const;
    const base = withState({ phase: 'shift', timeRemainingSeconds: 600 });
    const player = base.players[LOCAL_PLAYER_ID];
    let state: GameState = {
      ...base,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...player,
          barBuffs: { ...player.barBuffs, liquidLuckPlaysRemaining: 1, vending: lime },
        },
      },
    };
    const act = (action: Action) => {
      state = dispatch(state, action, () => 0.5);
    };
    const vending = () => state.players[LOCAL_PLAYER_ID].barBuffs.vending;
    const pay = { type: 'PAY_MACHINE_ENTRY', playerId: LOCAL_PLAYER_ID, machineId: 'snake' } as const;
    const result = {
      type: 'RECORD_ARCADE_RESULT', playerId: LOCAL_PLAYER_ID, machineId: 'snake', baseTickets: 100,
    } as const;

    for (let i = 0; i < 120; i++) act({ type: 'TICK_TIMER', deltaSeconds: 1 });
    expect(state.timeRemainingSeconds).toBe(480);
    expect(vending()).toEqual(lime);

    act(pay);
    act({ type: 'CANCEL_MACHINE_ENTRY', playerId: LOCAL_PLAYER_ID });
    expect(vending()).toEqual(lime);

    act(pay);
    act({ ...result, forfeited: true });
    expect(state.tickets).toBe(0);
    expect(vending()).toEqual(lime);

    act({ type: 'MARK_OUTFIT_WANTED', playerId: LOCAL_PLAYER_ID });
    act({ type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: LOCAL_PLAYER_ID });
    expect(state.players[LOCAL_PLAYER_ID].crime.shakedownActive).toBe(true);
    act({ type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId: LOCAL_PLAYER_ID, slotIndex: 0, baseTickets: 61 });
    expect(state.players[LOCAL_PLAYER_ID].crime.shakedownActive).toBe(false);
    expect(vending()).toEqual(lime);

    // 100 -> 125 with Liquid Luck -> 138 with Lucky Lime.
    const before = state.tickets;
    act(pay);
    act(result);
    expect(state.tickets - before).toBe(138);
    expect(vending()).toBeNull();

    act(pay);
    act(result);
    expect(state.tickets - before).toBe(238);
  });

  it('applies Lucky Lime before the cabinet boost, and other sodas pay no bonus', () => {
    const play = (soda: SodaId) => {
      const base = withState({ phase: 'shift' });
      const player = base.players[LOCAL_PLAYER_ID];
      const machineId = base.machineSlotAssignment[0];
      const start: GameState = {
        ...base,
        cabinets: {
          ...base.cabinets,
          broken: base.cabinets.broken.map(() => false),
          boostRunsLeft: base.cabinets.boostRunsLeft.map((_, slot) => (slot === 0 ? 1 : 0)),
        },
        players: {
          [LOCAL_PLAYER_ID]: {
            ...player,
            barBuffs: { ...player.barBuffs, vending: { soda, endsAtSeconds: 0 } },
          },
        },
      };
      const paid = dispatch(start, {
        type: 'PAY_MACHINE_ENTRY', playerId: LOCAL_PLAYER_ID, machineId, slotIndex: 0,
      });
      return dispatch(paid, {
        type: 'RECORD_ARCADE_RESULT', playerId: LOCAL_PLAYER_ID, machineId, baseTickets: 6,
      });
    };
    // 6 -> 7 with Lucky Lime -> 11 boosted. Boosting first would give 9 -> 10.
    expect(play('lucky_lime').tickets).toBe(11);
    const fizz = play('fizz_rush');
    expect(fizz.tickets).toBe(9);
    expect(fizz.players[LOCAL_PLAYER_ID].barBuffs.vending?.soda).toBe('fizz_rush');
  });
});

describe('CANCEL_MACHINE_ENTRY', () => {
  const pay = (state: GameState, machineId: MachineId = 'snake', slotIndex?: number) =>
    dispatch(state, { type: 'PAY_MACHINE_ENTRY', playerId: LOCAL_PLAYER_ID, machineId, slotIndex });
  const cancel = (state: GameState) =>
    dispatch(state, { type: 'CANCEL_MACHINE_ENTRY', playerId: LOCAL_PLAYER_ID });

  it('CANCEL_MACHINE_ENTRY refunds the fee and every counter', () => {
    const base = withState({ phase: 'shift' });
    const player = base.players[LOCAL_PLAYER_ID];
    const machineId = base.machineSlotAssignment[0];
    const before = withState({
      phase: 'shift',
      activeEvents: ['inflation'],
      teamArcadePlaysThisRun: 7,
      teamArcadePlaysThisShift: 0,
      teamMachinePlaysThisShift: { ...base.teamMachinePlaysThisShift, [machineId]: 2 },
      upgrades: { ...base.upgrades, double_trouble: 1, spare_change: 3, ticket_printer: 2 },
      cabinets: { ...base.cabinets, broken: base.cabinets.broken.map(() => false) },
      players: {
        [LOCAL_PLAYER_ID]: {
          ...player,
          barBuffs: { ...player.barBuffs, liquidLuckPlaysRemaining: 2 },
          shiftStats: {
            ...player.shiftStats,
            cashSpentCents: 300,
            freePlaysTriggered: 1,
            machinePlays: { ...player.shiftStats.machinePlays, [machineId]: 2 },
          },
        },
      },
    });
    const fee = getEffectiveMachineCostCents(before, machineId);
    expect(fee).toBeGreaterThan(0);

    const paid = pay(before, machineId, 0);
    const active = paid.players[LOCAL_PLAYER_ID].activeMachine;
    expect(active).toMatchObject({ machineId, paidCents: fee, isDoubleTrouble: true, slotIndex: 0 });
    expect(paid.players[LOCAL_PLAYER_ID].cashCents).toBe(before.players[LOCAL_PLAYER_ID].cashCents - fee);
    expect(paid.teamMachinePlaysThisShift[machineId]).toBe(3);

    const cancelled = cancel(paid);
    expect(cancelled.players[LOCAL_PLAYER_ID].activeMachine).toBeNull();
    expect(cancelled).toEqual(before);
    expect(cancelled.teamMachinePlaysThisShift[machineId]).toBe(before.teamMachinePlaysThisShift[machineId]);
    expect(cancelled.players[LOCAL_PLAYER_ID].shiftStats.cashSpentCents).toBe(300);
    expect(cancelled.players[LOCAL_PLAYER_ID].barBuffs.liquidLuckPlaysRemaining).toBe(2);
  });

  it('a cancelled free play is still due next time', () => {
    // Loyalty Card: play #5 is free at level 1.
    const loyalty = withState({
      phase: 'shift',
      teamArcadePlaysThisRun: 4,
      upgrades: { ...createInitialState().upgrades, loyalty_card: 1 },
    });
    let state = cancel(pay(loyalty));
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.freePlaysTriggered).toBe(0);
    expect(isNextArcadePlayFree(state)).toBe(true);
    state = pay(state);
    expect(state.players[LOCAL_PLAYER_ID].activeMachine?.wasFree).toBe(true);
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.freePlaysTriggered).toBe(1);

    // Free Samples: the first play on each machine this shift is free.
    const samples = withState({ phase: 'shift', activeEvents: ['free_samples'] });
    state = cancel(pay(samples));
    expect(getEffectiveMachineCostCents(state, 'snake')).toBe(0);
    state = pay(state);
    expect(state.players[LOCAL_PLAYER_ID].activeMachine?.wasFree).toBe(true);
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);

    // Double Trouble: the first play of the shift pays double.
    const doubled = withState({
      phase: 'shift',
      upgrades: { ...createInitialState().upgrades, double_trouble: 1 },
    });
    state = cancel(pay(doubled));
    state = pay(state);
    expect(state.players[LOCAL_PLAYER_ID].activeMachine?.isDoubleTrouble).toBe(true);
    state = dispatch(
      state,
      { type: 'RECORD_ARCADE_RESULT', playerId: LOCAL_PLAYER_ID, machineId: 'snake', baseTickets: 50 },
      () => 0.99,
    );
    expect(state.tickets).toBe(100);
  });

  it('does nothing with no active machine or outside a shift', () => {
    const idle = withState({ phase: 'shift' });
    expect(cancel(idle)).toBe(idle);

    const paid = pay(idle);
    const afterShift: GameState = { ...paid, phase: 'report' };
    expect(cancel(afterShift)).toBe(afterShift);

    expect(
      dispatch(paid, { type: 'CANCEL_MACHINE_ENTRY', playerId: 'nobody' as typeof LOCAL_PLAYER_ID }),
    ).toBe(paid);
  });
});

describe('CLOCK_OUT, TICK_TIMER, and NEXT_SHIFT', () => {
  it('CLOCK_OUT below quota ends the run whatever cash is left, and is refused outside a shift', () => {
    const base = createInitialState();
    const holding = (cashCents: number) => withState({
      phase: 'shift',
      tickets: 200,
      quota: 500,
      players: { [LOCAL_PLAYER_ID]: { ...base.players[LOCAL_PLAYER_ID], cashCents } },
    });
    for (const cashCents of [0, 50, 5000]) {
      const next = dispatch(holding(cashCents), { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
      expect(next.phase, String(cashCents)).toBe('fired');
    }
    const early: GameState = { ...holding(0), phase: 'pre_shift' };
    expect(dispatch(early, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID })).toBe(early);
  });

  it('the full Piggy Bank keeps every carried cent; below it the cash is rounded down to $0.50', () => {
    const base = createInitialState();
    for (const [piggy_bank, kept] of [[0, 400], [1, 600], [2, 830]]) {
      const ended = dispatch(withState({
        phase: 'shift',
        tickets: 500,
        quota: 500,
        upgrades: { ...base.upgrades, piggy_bank },
        players: { [LOCAL_PLAYER_ID]: { ...base.players[LOCAL_PLAYER_ID], cashCents: 830 } },
      }), { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
      expect(ended.players[LOCAL_PLAYER_ID].cashCents, `level ${piggy_bank}`).toBe(kept);
      expect(ended.lastReport?.cashCarriedOverCents, `level ${piggy_bank}`).toBe(kept);
    }
  });

  it('CLOCK_OUT carries half the excess tickets and Piggy Bank cash as before', () => {
    const base = createInitialState();
    const lv0State = withState({
      phase: 'shift',
      tickets: 650,
      quota: 500,
      timeRemainingSeconds: 300,
      players: {
        [LOCAL_PLAYER_ID]: { ...base.players[LOCAL_PLAYER_ID], cashCents: 350 },
      },
    });
    const lv0Report = dispatch(lv0State, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(lv0Report.phase).toBe('report');
    expect(lv0Report.tickets).toBe(75);
    expect(lv0Report.players[LOCAL_PLAYER_ID].cashCents).toBe(150);
    expect(lv0Report.lastReport?.quotaMet).toBe(true);
    expect(lv0Report.lastReport?.excessTickets).toBe(150);
    expect(lv0Report.lastReport?.ticketsCarriedOver).toBe(75);
    expect(lv0Report.lastReport?.cashCarriedOverCents).toBe(150);

    const lv1State = {
      ...lv0State,
      upgrades: { ...lv0State.upgrades, piggy_bank: 1 },
    };
    const lv1Report = dispatch(lv1State, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(lv1Report.players[LOCAL_PLAYER_ID].cashCents).toBe(250);

    const lv2State = {
      ...lv0State,
      upgrades: { ...lv0State.upgrades, piggy_bank: 2 },
    };
    const lv2Report = dispatch(lv2State, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(lv2Report.players[LOCAL_PLAYER_ID].cashCents).toBe(350);
  });

  it('the Piggy Bank does not change the ticket carry-over', () => {
    const base = createInitialState();
    for (const level of [0, 1, 2]) {
      const state = withState({
        phase: 'shift',
        tickets: 650,
        quota: 500,
        upgrades: { ...base.upgrades, piggy_bank: level },
      });
      const next = dispatch(state, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
      expect(next.tickets).toBe(75);
      expect(next.lastReport?.ticketsCarriedOver).toBe(75);
    }
  });

  it('a fired report carries no tickets', () => {
    const base = createInitialState();
    const state = withState({
      phase: 'shift',
      tickets: 200,
      quota: 500,
      players: {
        [LOCAL_PLAYER_ID]: { ...base.players[LOCAL_PLAYER_ID], cashCents: 0 },
      },
    });
    const fired = dispatch(state, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(fired.phase).toBe('fired');
    expect(fired.lastReport?.excessTickets).toBe(0);
    expect(fired.lastReport?.ticketsCarriedOver).toBe(0);
  });

  it('CLOCK_OUT under quota fires player with lastReport.quotaMet = false', () => {
    const base = createInitialState();
    const belowQuota = withState({
      phase: 'shift',
      tickets: 200,
      quota: 500,
      players: {
        [LOCAL_PLAYER_ID]: { ...base.players[LOCAL_PLAYER_ID], cashCents: 0 },
      },
    });
    const fired = dispatch(belowQuota, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(fired.phase).toBe('fired');
    expect(fired.lastReport?.quotaMet).toBe(false);
    expect(fired.lastReport?.ticketsBeforeDeduction).toBe(200);
  });

  it('TICK_TIMER counts down during shift and evaluates shift when hitting 0', () => {
    let state = dispatch(createInitialState(() => 0.5), {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(state.phase).toBe('shift');

    state = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 100 }, () => 0.5);
    expect(state.timeRemainingSeconds).toBe(SHIFT_DURATION_SECONDS - 100);
    expect(state.phase).toBe('shift');

    state = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: SHIFT_DURATION_SECONDS - 100 }, () => 0.5);
    expect(state.timeRemainingSeconds).toBe(0);
    expect(state.phase).toBe('fired');
    expect(state.lastReport?.quotaMet).toBe(false);
  });

  it('NEXT_SHIFT advances shift, adds no cash (Overtime Pay included), rolls events, scales corporate_greed quota, and picks jackpotMachineId', () => {
    const base = createInitialState();
    const reportState = withState({
      phase: 'report',
      shift: 1,
      tickets: 120,
      activeEvents: [],
      teamArcadePlaysThisShift: 5,
      teamArcadePlaysThisRun: 5,
      teamMachinePlaysThisShift: makeAllMachinesPlayed(1),
      upgrades: { ...base.upgrades, deep_pockets: 2 },
      players: {
        [LOCAL_PLAYER_ID]: {
          ...base.players[LOCAL_PLAYER_ID],
          cashCents: 250, // carried over
          shiftStats: {
            ...base.players[LOCAL_PLAYER_ID].shiftStats,
            ticketsEarned: 620,
            machinePlays: {
              ...base.players[LOCAL_PLAYER_ID].shiftStats.machinePlays,
              snake: 5,
            },
          },
        },
      },
    });

    // rng() = 0 -> Shift 2 rolls 1 event: index 0 = 'happy_hour'
    const shift2 = dispatch(reportState, { type: 'NEXT_SHIFT' }, () => 0);
    expect(shift2.phase).toBe('pre_shift');
    expect(shift2.shift).toBe(2);
    expect(shift2.quota).toBe(750);
    // The 250 carried, and nothing more.
    expect(shift2.players[LOCAL_PLAYER_ID].cashCents).toBe(250);
    expect(shift2.activeEvents).toEqual(['happy_hour']);
    expect(shift2.jackpotMachineId).toBeNull();
    expect(shift2.timeRemainingSeconds).toBe(SHIFT_DURATION_SECONDS);
    expect(shift2.teamArcadePlaysThisShift).toBe(0);
    expect(shift2.teamArcadePlaysThisRun).toBe(5);
    expect(shift2.teamMachinePlaysThisShift.snake).toBe(0);
    expect(shift2.players[LOCAL_PLAYER_ID].shiftStats.ticketsEarned).toBe(0);
    expect(shift2.players[LOCAL_PLAYER_ID].shiftStats.machinePlays.snake).toBe(0);
    expectSlotAssignment(shift2.machineSlotAssignment);

    // Advance to shift 3 with rng selecting 'corporate_greed' (index 4 in 7 fresh events: inflation, high_stakes, jackpot_night, free_samples, corporate_greed, one_hit_wonder, ticket_flood)
    const shift2Report = { ...shift2, phase: 'report' as const };
    const shift3Greed = dispatch(shift2Report, { type: 'NEXT_SHIFT' }, () => 4 / 7 + 0.01);
    expect(shift3Greed.shift).toBe(3);
    expect(shift3Greed.activeEvents).toEqual(['corporate_greed']);
    expect(shift3Greed.lastEvents).toEqual(['happy_hour']);
    // Shift 3 base quota = 1150; * 1.2 = 1380 -> rounded to nearest 50 = 1400
    expect(shift3Greed.quota).toBe(1400);

    // Advance to shift 3 with rng selecting 'jackpot_night' (index 2 in 7 fresh events)
    const shift3Jackpot = dispatch(shift2Report, { type: 'NEXT_SHIFT' }, () => 2 / 7 + 0.01);
    expect(shift3Jackpot.activeEvents).toEqual(['jackpot_night']);
    expect(ALL_MACHINE_IDS).toContain(shift3Jackpot.jackpotMachineId);
  });

  it('NEXT_SHIFT resets resolved Blackjack hand to betting with empty hands while preserving shoe', () => {
    const base = createInitialState();
    const preservedShoe = [
      { suit: 'spades' as const, rank: '7' as const },
      { suit: 'hearts' as const, rank: 'K' as const },
    ];
    const reportState = withState({
      phase: 'report',
      shift: 1,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...base.players[LOCAL_PLAYER_ID],
          blackjack: {
            phase: 'resolved',
            shoe: preservedShoe,
            playerHand: [
              { suit: 'spades', rank: 'A' },
              { suit: 'diamonds', rank: 'K' },
            ],
            dealerHand: [
              { suit: 'clubs', rank: '9' },
              { suit: 'hearts', rank: '8' },
            ],
            betCents: 200,
            outcome: 'blackjack',
            payoutCents: 500,
          },
        },
      },
    });

    const shift2 = dispatch(reportState, { type: 'NEXT_SHIFT' }, () => 0);
    const bj = shift2.players[LOCAL_PLAYER_ID].blackjack;
    expect(bj.phase).toBe('betting');
    expect(bj.playerHand).toEqual([]);
    expect(bj.dealerHand).toEqual([]);
    expect(bj.betCents).toBe(0);
    expect(bj.outcome).toBeNull();
    expect(bj.payoutCents).toBe(0);
    expect(bj.shoe).toEqual(preservedShoe);
  });

  it('NEXT_SHIFT resets resolved Baccarat (preserving shoe) and High-Low Dice to betting', () => {
    const base = createInitialState();
    const preservedShoe = [
      { suit: 'spades' as const, rank: '5' as const },
      { suit: 'hearts' as const, rank: '9' as const },
    ];
    const reportState = withState({
      phase: 'report',
      shift: 1,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...base.players[LOCAL_PLAYER_ID],
          baccarat: {
            phase: 'resolved',
            shoe: preservedShoe,
            playerHand: [{ suit: 'spades', rank: '4' }, { suit: 'hearts', rank: '5' }],
            bankerHand: [{ suit: 'clubs', rank: '2' }, { suit: 'diamonds', rank: '3' }],
            betTarget: 'player',
            betCents: 200,
            outcome: 'player_win',
            payoutCents: 400,
            playerTotal: 9,
            bankerTotal: 5,
          },
          highLowDice: {
            phase: 'resolved',
            betTarget: 'exact_7',
            betCents: 100,
            dice: [3, 4],
            total: 7,
            won: true,
            payoutCents: 500,
            pendingBets: [],
          },
        },
      },
    });

    const shift2 = dispatch(reportState, { type: 'NEXT_SHIFT' }, () => 0);
    const bacc = shift2.players[LOCAL_PLAYER_ID].baccarat;
    expect(bacc.phase).toBe('betting');
    expect(bacc.playerHand).toEqual([]);
    expect(bacc.bankerHand).toEqual([]);
    expect(bacc.betTarget).toBeNull();
    expect(bacc.outcome).toBeNull();
    expect(bacc.payoutCents).toBe(0);
    expect(bacc.shoe).toEqual(preservedShoe);

    const dice = shift2.players[LOCAL_PLAYER_ID].highLowDice;
    expect(dice).toEqual({
      phase: 'betting',
      betTarget: null,
      betCents: 0,
      dice: null,
      total: null,
      won: null,
      payoutCents: 0,
      pendingBets: [],
    });
  });

  it('NEXT_SHIFT advances Loan Shark debt and collections from carried cash and resets barBuffs', () => {
    const base = createInitialState(() => 0.5);
    const reportState = withState({
      phase: 'report',
      shift: 2,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...base.players[LOCAL_PLAYER_ID],
          cashCents: 1100, // carried over
          loan: {
            debtCents: 1000,
            overdueShifts: 1,
            borrowedThisShift: false,
            lastGarnishedCents: 0,
          },
          barBuffs: {
            espressoActive: true,
            liquidLuckPlaysRemaining: 2,
            doubleShotActive: true,
            coldBrewActive: true,
            loungeLizardEndsAtSeconds: 120,
            highRollerBetsLeft: 4,
            highRollerBonusCents: { roulette: 10, dice: 20, slots: 30 },
            boughtDrinksThisShift: ['espresso', 'liquid_luck'],
            vending: { soda: 'lucky_lime', endsAtSeconds: 300 },
          },
        },
      },
    });

    // overdueShifts 1 -> 2: debt 1000 * 1.5 = 1500; garnish = floorToHalfDollar(1100 * 0.5) = 550
    // cashCents = 1100 - 550 = 550; debtAfter = 950
    const shift3 = dispatch(reportState, { type: 'NEXT_SHIFT' }, () => 0);
    expect(shift3.players[LOCAL_PLAYER_ID].cashCents).toBe(550);
    expect(shift3.players[LOCAL_PLAYER_ID].loan).toEqual({
      debtCents: 950,
      overdueShifts: 2,
      borrowedThisShift: false,
      lastGarnishedCents: 550,
    });
    expect(shift3.players[LOCAL_PLAYER_ID].barBuffs).toEqual({
      espressoActive: false,
      liquidLuckPlaysRemaining: 0,
      doubleShotActive: false,
      coldBrewActive: false,
      loungeLizardEndsAtSeconds: null,
      highRollerBetsLeft: 0,
      highRollerBonusCents: { roulette: 0, dice: 0, slots: 0 },
      boughtDrinksThisShift: [],
      vending: null,
    });
  });

  it('ignores non-finite deltaSeconds in TICK_TIMER and non-finite baseTickets in RECORD_ARCADE_RESULT', () => {
    let state = dispatch(withCash(createInitialState(), 1000), {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(dispatch(state, { type: 'TICK_TIMER', deltaSeconds: Number.NaN })).toBe(state);
    expect(
      dispatch(state, { type: 'TICK_TIMER', deltaSeconds: Number.POSITIVE_INFINITY }),
    ).toBe(state);

    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(
      dispatch(state, {
        type: 'RECORD_ARCADE_RESULT',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'snake',
        baseTickets: Number.NaN,
      }),
    ).toBe(state);
    expect(
      dispatch(state, {
        type: 'RECORD_ARCADE_RESULT',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'snake',
        baseTickets: Number.POSITIVE_INFINITY,
      }),
    ).toBe(state);
  });
});

describe('a run that rests between two shifts', () => {
  const settled = () => {
    const shift = dispatch(withCash(createInitialState(() => 0.3), 5000), { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
    const bet = dispatch(shift, { type: 'BACCARAT_BET', playerId: LOCAL_PLAYER_ID, target: 'tie', betCents: 500 }, () => 0.7);
    return dispatch({ ...bet, tickets: bet.quota + 40 }, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
  };

  it('a report pays once: the bell, the clock and a new start change nothing until NEXT_SHIFT', () => {
    const report = settled();
    expect([report.phase, report.tickets]).toEqual(['report', 20]);
    for (const action of [
      { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID },
      { type: 'TICK_TIMER', deltaSeconds: 1000 },
      { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID },
    ] as Action[]) expect(dispatch(report, action)).toBe(report);
    const next = dispatch(report, { type: 'NEXT_SHIFT' }, () => 0.4);
    expect([next.phase, next.shift]).toEqual(['pre_shift', 2]);
    expect(dispatch(next, { type: 'NEXT_SHIFT' })).toBe(next);
    expect(dispatch(next, { type: 'TICK_TIMER', deltaSeconds: 10 })).toBe(next);
  });

  it('NEXT_SHIFT clears the tables and the drinks unread: a saved report goes without them', () => {
    const report = settled();
    const saved = restoreRun(makeCheckpoint(report)!);
    expect(report.players[LOCAL_PLAYER_ID].baccarat.phase).toBe('resolved');
    expect(saved.players[LOCAL_PLAYER_ID].baccarat.phase).toBe('betting');
    expect(dispatch(saved, { type: 'NEXT_SHIFT' }, () => 0.4)).toStrictEqual(dispatch(report, { type: 'NEXT_SHIFT' }, () => 0.4));
  });
});

describe('cabinet records and daily challenge', () => {
  const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const playerId = LOCAL_PLAYER_ID;

  /** A shift where slot 3 holds snake and the challenge is on snake unless overridden. */
  function recordShift(overrides: Partial<GameState> = {}): GameState {
    const base = withCash(createInitialState(seeded(9)), 1000);
    const machineSlotAssignment = [...base.machineSlotAssignment];
    machineSlotAssignment[3] = 'snake';
    return {
      ...base,
      phase: 'shift',
      machineSlotAssignment,
      cabinetRecords: createCabinetRecords(machineSlotAssignment),
      dailyChallenge: { machineId: 'snake', targetScore: 90, awarded: false },
      ...overrides,
    };
  }

  function play(
    state: GameState,
    baseTickets: number,
    { machineId = 'snake' as MachineId, slotIndex = 3, forfeited = false } = {},
  ): GameState {
    const paid = dispatch(state, { type: 'PAY_MACHINE_ENTRY', playerId, machineId, slotIndex }, seeded(1));
    return dispatch(
      paid,
      { type: 'RECORD_ARCADE_RESULT', playerId, machineId, baseTickets, forfeited },
      seeded(2),
    );
  }

  it.each([
    ['createInitialState', () => createInitialState(seeded(4))],
    ['START_RUN', () => dispatch(recordShift(), { type: 'START_RUN' }, seeded(4))],
  ])('%s gives 50 house records and a fresh challenge', (_name, make) => {
    const state = make();
    expect(state.cabinetRecords).toHaveLength(50);
    expect(state.cabinetRecords).toEqual(createCabinetRecords(state.machineSlotAssignment));
    expect(ALL_MACHINE_IDS).toContain(state.dailyChallenge.machineId);
    expect(state.dailyChallenge).toMatchObject({
      targetScore: challengeTargetFor(state.dailyChallenge.machineId),
      awarded: false,
    });
  });

  it('NEXT_SHIFT resets records and never repeats the challenge game', () => {
    const rng = seeded(13);
    let state = createInitialState(rng);
    for (let i = 0; i < 100; i++) {
      const previous = state.dailyChallenge.machineId;
      state = dispatch(
        { ...state, phase: 'report', cabinetRecords: Array(TOTAL_ARCADE_CABINET_SLOTS).fill(99) },
        { type: 'NEXT_SHIFT' },
        rng,
      );
      expect(state.dailyChallenge.machineId).not.toBe(previous);
      expect(state.dailyChallenge.awarded).toBe(false);
      expect(state.cabinetRecords).toEqual(createCabinetRecords(state.machineSlotAssignment));
    }
  });

  it('records the raw score of a boosted paid run', () => {
    const base = recordShift();
    const state = play(
      { ...base, upgrades: { ...base.upgrades, ticket_printer: 5, double_trouble: 1 } },
      74,
    );
    expect(state.tickets).toBeGreaterThan(74);
    expect(state.cabinetRecords[3]).toBe(74);
  });

  it('leaves the record alone on a forfeit or a slot holding another game', () => {
    const base = recordShift();
    const houseRecords = createCabinetRecords(base.machineSlotAssignment);
    expect(play(base, 74, { forfeited: true }).cabinetRecords).toEqual(houseRecords);
    const other = base.machineSlotAssignment.findIndex((id) => id !== 'snake');
    for (const slotIndex of [other, -1, TOTAL_ARCADE_CABINET_SLOTS, 3.5]) {
      expect(play(base, 74, { slotIndex }).cabinetRecords).toEqual(houseRecords);
    }
  });

  it.each([
    ['Liquid Luck', false, LIQUID_LUCK_TICKET_MULTIPLIER],
    ['Lucky Lime', true, LUCKY_LIME_TICKET_MULTIPLIER],
  ])("a new game's result is paid through RECORD_ARCADE_RESULT with every multiplier: %s", (_name, lime, multiplier) => {
    const base = recordShift({ activeEvents: ['ticket_flood'] });
    const player = base.players[playerId];
    const state: GameState = {
      ...base,
      upgrades: { ...base.upgrades, ticket_printer: 1 },
      players: {
        [playerId]: {
          ...player,
          barBuffs: {
            ...player.barBuffs,
            liquidLuckPlaysRemaining: lime ? 0 : 1,
            vending: lime ? { soda: 'lucky_lime', endsAtSeconds: 0 } : null,
          },
        },
      },
    };
    const slotIndex = state.machineSlotAssignment.indexOf('skee_roll');
    const plain = calculateTicketPayout(state, 400, false, 'skee_roll', 0);
    expect(plain).toBeGreaterThan(400);

    const next = play(state, 400, { machineId: 'skee_roll', slotIndex });
    expect(next.tickets).toBe(Math.round(plain * multiplier));
    expect(next.tickets).toBeGreaterThan(plain);
    expect(next.players[playerId].barBuffs).toMatchObject({ liquidLuckPlaysRemaining: 0, vending: null });
    // The raw 400 only ties the house record; one more ticket sets it, unmultiplied.
    expect(MACHINE_SCORE_PROFILES.skee_roll.houseRecord).toBe(400);
    expect(next.cabinetRecords[slotIndex]).toBe(400);
    expect(play(state, 401, { machineId: 'skee_roll', slotIndex }).cabinetRecords[slotIndex]).toBe(401);
  });

  it('pays the challenge once', () => {
    const state = recordShift();
    const short = play(state, 89);
    expect(short.dailyChallenge.awarded).toBe(false);
    const first = play(state, 90);
    const plain = play({ ...state, dailyChallenge: { ...state.dailyChallenge, awarded: true } }, 90);
    expect(first.dailyChallenge.awarded).toBe(true);
    expect(first.tickets).toBe(plain.tickets + 200);
    expect(first.totalTicketsEarned).toBe(plain.totalTicketsEarned + 200);
    const stats = first.players[playerId].shiftStats;
    expect(stats.ticketsEarned).toBe(plain.players[playerId].shiftStats.ticketsEarned + 200);
    expect(stats.machineTickets).toEqual(plain.players[playerId].shiftStats.machineTickets);
    const second = play(first, 90);
    expect(second.tickets - first.tickets).toBeLessThan(200);
  });

  it('pays no challenge for another game or a forfeited run', () => {
    const state = recordShift({
      dailyChallenge: { machineId: 'asteroids', targetScore: 90, awarded: false },
    });
    expect(play(state, 90).dailyChallenge.awarded).toBe(false);
    const forfeited = play(recordShift(), 90, { forfeited: true });
    expect(forfeited.dailyChallenge.awarded).toBe(false);
    expect(forfeited.tickets).toBe(0);
  });

  it('lets NPC sessions raise records only during the shift', () => {
    const action = { type: 'NPC_MACHINE_SESSION', slotIndex: 3 } as const;
    const state = recordShift();
    expect(dispatch(state, action, () => 0.999999).cabinetRecords[3]).toBe(95);
    expect(dispatch(state, action, () => 0).cabinetRecords).toBe(state.cabinetRecords);
    expect(dispatch(state, { ...action, slotIndex: TOTAL_ARCADE_CABINET_SLOTS }, () => 0.999999)).toBe(state);
    const preShift: GameState = { ...state, phase: 'pre_shift' };
    expect(dispatch(preShift, action, () => 0.999999)).toBe(preShift);
  });

  function caughtAt(cashCents: number): GameState {
    const state = recordShift({ tickets: 300 });
    const player = state.players[playerId];
    return {
      ...state,
      players: {
        [playerId]: { ...player, cashCents, crime: { ...player.crime, shakedownActive: true } },
      },
    };
  }

  it.each([
    ['strict beat', 1000, 3, 61, false, 900, 61],
    ['tie', 1000, 3, 60, false, 500, 60],
    ['fractional tie', 1000, 3, 60.9, false, 500, 60],
    ['forfeit', 1000, 3, 100, true, 500, 60],
    ['invalid slot', 1000, TOTAL_ARCADE_CABINET_SLOTS, 100, false, 500, 60],
    ['odd cash fail', 999, 3, 0, false, 500, 60],
    ['odd cash pass', 999, 3, 61, false, 900, 61],
  ])('shakedown %s', (_name, cash, slotIndex, baseTickets, forfeited, cashAfter, record) => {
    const end = dispatch(caughtAt(cash), {
      type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex, baseTickets, forfeited,
    });
    expect(end.players[playerId].cashCents).toBe(cashAfter);
    expect(end.players[playerId].crime.shakedownActive).toBe(false);
    expect(end.cabinetRecords[3]).toBe(record);
    expect(end.tickets).toBe(300);
    expect(end.dailyChallenge.awarded).toBe(false);
  });

  it('settles a shakedown left open at timer expiry as a 50% cut before carryover', () => {
    const state = { ...caughtAt(2000), tickets: 10000 };
    const ended = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 999 });
    expect(ended.phase).toBe('report');
    expect(ended.players[playerId].cashCents).toBe(500);
    expect(ended.players[playerId].crime.shakedownActive).toBe(false);
  });
});
