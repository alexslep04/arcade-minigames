import { describe, it, expect } from 'vitest';
import {
  createInitialState,
  dispatch,
  roundToNearestHalfDollar,
  floorToHalfDollar,
  getEffectiveMachineCostCents,
  isNextArcadePlayFree,
  calculateTicketPayout,
  isBankrupt,
} from '../../src/sim/engine';
import { rollShiftEvent, getEventModifiers } from '../../src/sim/events';
import { LOCAL_PLAYER_ID, SHIFT_DURATION_SECONDS } from '../../src/sim/config';
import type { GameState } from '../../src/sim/types';

function withState(overrides: Partial<GameState>): GameState {
  const base = createInitialState();
  return { ...base, ...overrides };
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

describe('sim events', () => {
  it('returns null event on shift 1 and never repeats previous event on shift 2+', () => {
    expect(rollShiftEvent(1, null, () => 0)).toBeNull();

    const first = rollShiftEvent(2, null, () => 0);
    expect(first).toBe('happy_hour');

    const second = rollShiftEvent(3, 'happy_hour', () => 0);
    expect(second).not.toBe('happy_hour');
    expect(['inflation', 'high_stakes']).toContain(second);

    const third = rollShiftEvent(4, 'high_stakes', () => 0.99);
    expect(third).not.toBe('high_stakes');
    expect(['happy_hour', 'inflation']).toContain(third);
  });

  it('returns neutral modifiers for null event and configured modifiers for active events', () => {
    expect(getEventModifiers(null)).toEqual({ costMultiplier: 1, ticketMultiplier: 1 });
    expect(getEventModifiers('happy_hour')).toEqual({ costMultiplier: 0.5, ticketMultiplier: 1 });
    expect(getEventModifiers('inflation')).toEqual({ costMultiplier: 1.5, ticketMultiplier: 1 });
    expect(getEventModifiers('high_stakes')).toEqual({ costMultiplier: 2, ticketMultiplier: 2.5 });
  });
});

describe('sim engine initial state & START_RUN', () => {
  it('creates Shift 1 pre_shift state with $10.00 cash, 0 tickets, 500 quota, null event, 720s timer', () => {
    const state = createInitialState();
    expect(state.phase).toBe('pre_shift');
    expect(state.shift).toBe(1);
    expect(state.timeRemainingSeconds).toBe(SHIFT_DURATION_SECONDS);
    expect(state.tickets).toBe(0);
    expect(state.quota).toBe(500);
    expect(state.baseBudgetCents).toBe(1000);
    expect(state.activeEvent).toBeNull();
    expect(state.lastEvent).toBeNull();
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(state.players[LOCAL_PLAYER_ID].activeMachine).toBeNull();
    expect(state.lastReport).toBeNull();
  });

  it('START_RUN resets to a fresh initial state', () => {
    const dirty = withState({
      phase: 'fired',
      shift: 4,
      tickets: 999,
      teamArcadePlaysThisRun: 12,
    });
    const reset = dispatch(dirty, { type: 'START_RUN' });
    expect(reset.phase).toBe('pre_shift');
    expect(reset.shift).toBe(1);
    expect(reset.tickets).toBe(0);
    expect(reset.teamArcadePlaysThisRun).toBe(0);
    expect(reset.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
  });
});

describe('BUY_UPGRADE', () => {
  it('deducts tickets and increments upgrade level during pre_shift', () => {
    const start = withState({ tickets: 500 });
    const next = dispatch(start, {
      type: 'BUY_UPGRADE',
      playerId: LOCAL_PLAYER_ID,
      upgradeId: 'ticket_printer',
    });
    expect(next.tickets).toBe(250);
    expect(next.upgrades.ticket_printer).toBe(1);
    // Input state is not mutated
    expect(start.tickets).toBe(500);
    expect(start.upgrades.ticket_printer).toBe(0);
  });

  it('rejects upgrade purchase when insufficient tickets, at max level, or outside pre_shift', () => {
    const lowTickets = withState({ tickets: 100 });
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

describe('getEffectiveMachineCostCents & Loyalty Card', () => {
  it('applies event multipliers to machine entry costs', () => {
    expect(getEffectiveMachineCostCents(withState({ activeEvent: null }), 'snake')).toBe(100);
    expect(getEffectiveMachineCostCents(withState({ activeEvent: 'happy_hour' }), 'snake')).toBe(50);
    expect(getEffectiveMachineCostCents(withState({ activeEvent: 'inflation' }), 'brick_breaker')).toBe(150);
    expect(getEffectiveMachineCostCents(withState({ activeEvent: 'high_stakes' }), 'snake')).toBe(200);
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

describe('calculateTicketPayout', () => {
  it('multiplies Ticket Printer, High Stakes, and Double Trouble correctly', () => {
    const state = withState({
      activeEvent: 'high_stakes',
      upgrades: { ...createInitialState().upgrades, ticket_printer: 2 },
    });
    // base=100 * 1.3 * 2.5 * 2 = 650
    expect(calculateTicketPayout(state, 100, true)).toBe(650);
    // base=33 * 1.3 * 2.5 * 2 = 214.5 -> Math.round -> 215
    expect(calculateTicketPayout(state, 33, true)).toBe(215);
    // without Double Trouble: 100 * 1.3 * 2.5 = 325
    expect(calculateTicketPayout(state, 100, false)).toBe(325);
  });
});

describe('PAY_MACHINE_ENTRY & RECORD_ARCADE_RESULT', () => {
  it('deducts cost, tracks Double Trouble, credits tickets, updates stats, and triggers Spare Change refund', () => {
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
    expect(state.players[LOCAL_PLAYER_ID].activeMachine).toEqual({
      machineId: 'snake',
      paidCents: 100,
      wasFree: false,
      isDoubleTrouble: true,
    });
    expect(state.teamArcadePlaysThisRun).toBe(1);
    expect(state.teamArcadePlaysThisShift).toBe(1);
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
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.snakePlays).toBe(1);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.snakeTickets).toBe(100);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.ticketsEarned).toBe(100);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.refundsTriggered).toBe(1);

    // Second play should NOT get Double Trouble (lv 1 is first 1 play)
    state = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'brick_breaker',
    });
    expect(state.players[LOCAL_PLAYER_ID].activeMachine?.isDoubleTrouble).toBe(false);

    // rng() = 0.90 >= 0.15 -> no refund
    state = dispatch(
      state,
      {
        type: 'RECORD_ARCADE_RESULT',
        playerId: LOCAL_PLAYER_ID,
        machineId: 'brick_breaker',
        baseTickets: 40,
      },
      () => 0.9,
    );
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(900);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.brickBreakerPlays).toBe(1);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.brickBreakerTickets).toBe(40);
    expect(state.players[LOCAL_PLAYER_ID].shiftStats.refundsTriggered).toBe(1);
  });

  it('does not trigger Spare Change refund on free plays or forfeited plays', () => {
    // Free play via Loyalty Card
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

    // Forfeited paid play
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
});

describe('isBankrupt', () => {
  it('accounts for Happy Hour, Loyalty Card free plays, normal/inflation shifts, and active games', () => {
    const base = createInitialState();
    const lowCashPlayer = {
      ...base.players[LOCAL_PLAYER_ID],
      cashCents: 50,
    };

    const normal = withState({
      phase: 'shift',
      tickets: 100,
      quota: 500,
      activeEvent: null,
      players: { [LOCAL_PLAYER_ID]: lowCashPlayer },
    });
    expect(isBankrupt(normal, LOCAL_PLAYER_ID)).toBe(true);

    const inflation = { ...normal, activeEvent: 'inflation' as const };
    expect(isBankrupt(inflation, LOCAL_PLAYER_ID)).toBe(true);

    const happyHour = { ...normal, activeEvent: 'happy_hour' as const };
    expect(isBankrupt(happyHour, LOCAL_PLAYER_ID)).toBe(false);

    const freeNext = {
      ...normal,
      upgrades: { ...normal.upgrades, loyalty_card: 1 },
      teamArcadePlaysThisRun: 4,
    };
    expect(isBankrupt(freeNext, LOCAL_PLAYER_ID)).toBe(false);

    const quotaMet = { ...normal, tickets: 500 };
    expect(isBankrupt(quotaMet, LOCAL_PLAYER_ID)).toBe(false);

    const activeMachine = {
      ...normal,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...lowCashPlayer,
          activeMachine: {
            machineId: 'snake' as const,
            paidCents: 100,
            wasFree: false,
            isDoubleTrouble: false,
          },
        },
      },
    };
    expect(isBankrupt(activeMachine, LOCAL_PLAYER_ID)).toBe(false);

    const activeBlackjack = {
      ...normal,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...lowCashPlayer,
          blackjack: {
            ...lowCashPlayer.blackjack,
            phase: 'player_turn' as const,
          },
        },
      },
    };
    expect(isBankrupt(activeBlackjack, LOCAL_PLAYER_ID)).toBe(false);
  });
});

describe('CLOCK_OUT, TICK_TIMER, and NEXT_SHIFT', () => {
  it('CLOCK_OUT rejects when tickets < quota and not bankrupt', () => {
    const state = withState({ phase: 'shift', tickets: 200, quota: 500 });
    const next = dispatch(state, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(next).toBe(state);
  });

  it('CLOCK_OUT passes shift when quota met, carries excess tickets and Piggy Bank cash floored to 50c', () => {
    // Default Piggy Bank lv 0 (50%): $3.50 (350) * 0.5 = 175 -> floorToHalfDollar = 150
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
    expect(lv0Report.tickets).toBe(150);
    expect(lv0Report.players[LOCAL_PLAYER_ID].cashCents).toBe(150);
    expect(lv0Report.lastReport?.quotaMet).toBe(true);
    expect(lv0Report.lastReport?.excessTicketsBanked).toBe(150);
    expect(lv0Report.lastReport?.cashCarriedOverCents).toBe(150);

    // Piggy Bank lv 1 (75%): 350 * 0.75 = 262.5 -> floorToHalfDollar = 250
    const lv1State = {
      ...lv0State,
      upgrades: { ...lv0State.upgrades, piggy_bank: 1 },
    };
    const lv1Report = dispatch(lv1State, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(lv1Report.players[LOCAL_PLAYER_ID].cashCents).toBe(250);

    // Piggy Bank lv 2 (100%): 350 * 1.0 = 350 -> 350
    const lv2State = {
      ...lv0State,
      upgrades: { ...lv0State.upgrades, piggy_bank: 2 },
    };
    const lv2Report = dispatch(lv2State, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(lv2Report.players[LOCAL_PLAYER_ID].cashCents).toBe(350);
  });

  it('CLOCK_OUT when bankrupt and under quota fires player with lastReport.quotaMet = false', () => {
    const base = createInitialState();
    const bankruptState = withState({
      phase: 'shift',
      tickets: 200,
      quota: 500,
      players: {
        [LOCAL_PLAYER_ID]: { ...base.players[LOCAL_PLAYER_ID], cashCents: 0 },
      },
    });
    const fired = dispatch(bankruptState, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(fired.phase).toBe('fired');
    expect(fired.lastReport?.quotaMet).toBe(false);
    expect(fired.lastReport?.ticketsBeforeDeduction).toBe(200);
  });

  it('TICK_TIMER counts down during shift and evaluates shift when hitting 0', () => {
    let state = dispatch(createInitialState(), {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(state.phase).toBe('shift');

    state = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 100 });
    expect(state.timeRemainingSeconds).toBe(620);
    expect(state.phase).toBe('shift');

    state = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 700 });
    expect(state.timeRemainingSeconds).toBe(0);
    expect(state.phase).toBe('fired');
    expect(state.lastReport?.quotaMet).toBe(false);
  });

  it('NEXT_SHIFT advances shift, adds budget + Deep Pockets onto carried cash, rolls event, and resets shift stats', () => {
    const base = createInitialState();
    const reportState = withState({
      phase: 'report',
      shift: 1,
      tickets: 120,
      activeEvent: null,
      teamArcadePlaysThisShift: 5,
      teamArcadePlaysThisRun: 5,
      upgrades: { ...base.upgrades, deep_pockets: 2 }, // +$4.00 (400 cents)
      players: {
        [LOCAL_PLAYER_ID]: {
          ...base.players[LOCAL_PLAYER_ID],
          cashCents: 250, // carried over
          shiftStats: {
            ...base.players[LOCAL_PLAYER_ID].shiftStats,
            ticketsEarned: 620,
            snakePlays: 5,
          },
        },
      },
    });

    const shift2 = dispatch(reportState, { type: 'NEXT_SHIFT' }, () => 0);
    expect(shift2.phase).toBe('pre_shift');
    expect(shift2.shift).toBe(2);
    expect(shift2.quota).toBe(650);
    expect(shift2.baseBudgetCents).toBe(1000);
    // 250 carried + 1000 base + 400 Deep Pockets = 1650
    expect(shift2.players[LOCAL_PLAYER_ID].cashCents).toBe(1650);
    expect(shift2.activeEvent).toBe('happy_hour');
    expect(shift2.timeRemainingSeconds).toBe(SHIFT_DURATION_SECONDS);
    expect(shift2.teamArcadePlaysThisShift).toBe(0);
    expect(shift2.teamArcadePlaysThisRun).toBe(5);
    expect(shift2.players[LOCAL_PLAYER_ID].shiftStats.ticketsEarned).toBe(0);
    expect(shift2.players[LOCAL_PLAYER_ID].shiftStats.snakePlays).toBe(0);

    // Advance to shift 3 and verify event does not repeat 'happy_hour'
    const shift2Report = { ...shift2, phase: 'report' as const };
    const shift3 = dispatch(shift2Report, { type: 'NEXT_SHIFT' }, () => 0);
    expect(shift3.shift).toBe(3);
    expect(shift3.activeEvent).not.toBe('happy_hour');
    expect(shift3.lastEvent).toBe('happy_hour');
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

  it('ignores non-finite deltaSeconds in TICK_TIMER and non-finite baseTickets in RECORD_ARCADE_RESULT', () => {
    let state = dispatch(createInitialState(), {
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
