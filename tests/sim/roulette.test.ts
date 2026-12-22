import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch, isBankrupt } from '../../src/sim/engine';
import {
  createInitialRouletteState,
  evaluateRouletteBetPayout,
  getRouletteColor,
  placeRouletteBet,
  RED_NUMBERS,
  spinRoulette,
  clearRouletteBets,
} from '../../src/sim/roulette';
import type { GameState, RouletteBet } from '../../src/sim/types';

function createShiftState(overrides?: {
  cashCents?: number;
  tickets?: number;
  timeRemainingSeconds?: number;
}): GameState {
  let state = createInitialState();
  state = dispatch(state, { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
  const player = state.players[LOCAL_PLAYER_ID];
  return {
    ...state,
    tickets: overrides?.tickets ?? state.tickets,
    timeRemainingSeconds:
      overrides?.timeRemainingSeconds ?? state.timeRemainingSeconds,
    players: {
      ...state.players,
      [LOCAL_PLAYER_ID]: {
        ...player,
        cashCents: overrides?.cashCents ?? player.cashCents,
      },
    },
  };
}

function makeBet(
  betType: RouletteBet['betType'],
  amountCents: number,
  straightNumber?: number,
): RouletteBet {
  return straightNumber !== undefined
    ? { id: 'test-bet', betType, straightNumber, amountCents }
    : { id: 'test-bet', betType, amountCents };
}

describe('European Roulette wheel colors', () => {
  it('defines the standard 18 red numbers and colors 0 green, 18 red, 18 black', () => {
    expect(RED_NUMBERS.size).toBe(18);
    expect(getRouletteColor(0)).toBe('green');

    // Spot checks
    for (const n of [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]) {
      expect(getRouletteColor(n)).toBe('red');
    }
    for (const n of [2, 4, 10, 11, 13, 17, 20, 22, 28, 29, 31, 35]) {
      expect(getRouletteColor(n)).toBe('black');
    }

    let greens = 0;
    let reds = 0;
    let blacks = 0;
    for (let n = 0; n <= 36; n++) {
      const c = getRouletteColor(n);
      if (c === 'green') greens++;
      else if (c === 'red') reds++;
      else blacks++;
    }
    expect(greens).toBe(1);
    expect(reds).toBe(18);
    expect(blacks).toBe(18);
  });

  it('creates clean initial roulette state', () => {
    expect(createInitialRouletteState()).toEqual({
      pendingBets: [],
      lastWinningNumber: null,
      lastWinningColor: null,
      lastPayoutCents: 0,
      lastTotalWageredCents: 0,
    });
  });
});

describe('evaluateRouletteBetPayout', () => {
  it('0 (green) loses all outside and dozen bets, and wins straight 0 at 36x', () => {
    const losingTypes: RouletteBet['betType'][] = [
      'red',
      'black',
      'odd',
      'even',
      'low',
      'high',
      'dozen_1',
      'dozen_2',
      'dozen_3',
    ];
    for (const betType of losingTypes) {
      expect(evaluateRouletteBetPayout(makeBet(betType, 100), 0)).toBe(0);
    }
    expect(evaluateRouletteBetPayout(makeBet('straight', 100, 0), 0)).toBe(3600);
    expect(evaluateRouletteBetPayout(makeBet('straight', 100, 17), 0)).toBe(0);
  });

  it('pays 2x for winning red/black, odd/even, and low/high bets', () => {
    expect(evaluateRouletteBetPayout(makeBet('red', 100), 19)).toBe(200);
    expect(evaluateRouletteBetPayout(makeBet('red', 100), 20)).toBe(0);
    expect(evaluateRouletteBetPayout(makeBet('black', 100), 20)).toBe(200);
    expect(evaluateRouletteBetPayout(makeBet('black', 100), 19)).toBe(0);

    expect(evaluateRouletteBetPayout(makeBet('odd', 150), 17)).toBe(300);
    expect(evaluateRouletteBetPayout(makeBet('odd', 150), 18)).toBe(0);
    expect(evaluateRouletteBetPayout(makeBet('even', 150), 18)).toBe(300);
    expect(evaluateRouletteBetPayout(makeBet('even', 150), 17)).toBe(0);

    expect(evaluateRouletteBetPayout(makeBet('low', 100), 1)).toBe(200);
    expect(evaluateRouletteBetPayout(makeBet('low', 100), 18)).toBe(200);
    expect(evaluateRouletteBetPayout(makeBet('low', 100), 19)).toBe(0);
    expect(evaluateRouletteBetPayout(makeBet('high', 100), 19)).toBe(200);
    expect(evaluateRouletteBetPayout(makeBet('high', 100), 36)).toBe(200);
    expect(evaluateRouletteBetPayout(makeBet('high', 100), 18)).toBe(0);
  });

  it('pays 3x for winning dozen bets across exact boundaries', () => {
    expect(evaluateRouletteBetPayout(makeBet('dozen_1', 100), 1)).toBe(300);
    expect(evaluateRouletteBetPayout(makeBet('dozen_1', 100), 12)).toBe(300);
    expect(evaluateRouletteBetPayout(makeBet('dozen_1', 100), 13)).toBe(0);

    expect(evaluateRouletteBetPayout(makeBet('dozen_2', 100), 13)).toBe(300);
    expect(evaluateRouletteBetPayout(makeBet('dozen_2', 100), 24)).toBe(300);
    expect(evaluateRouletteBetPayout(makeBet('dozen_2', 100), 12)).toBe(0);
    expect(evaluateRouletteBetPayout(makeBet('dozen_2', 100), 25)).toBe(0);

    expect(evaluateRouletteBetPayout(makeBet('dozen_3', 100), 25)).toBe(300);
    expect(evaluateRouletteBetPayout(makeBet('dozen_3', 100), 36)).toBe(300);
    expect(evaluateRouletteBetPayout(makeBet('dozen_3', 100), 24)).toBe(0);
  });

  it('pays 36x for winning straight bets', () => {
    expect(evaluateRouletteBetPayout(makeBet('straight', 50, 36), 36)).toBe(1800);
    expect(evaluateRouletteBetPayout(makeBet('straight', 50, 36), 35)).toBe(0);
  });
});

describe('placeRouletteBet, clearRouletteBets & spinRoulette', () => {
  it('allows multiple bets in one round, deducts cash, and ROULETTE_CLEAR_BETS refunds in full', () => {
    const start = createShiftState({ cashCents: 1000, tickets: 250 });

    let state = dispatch(start, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'red',
      amountCents: 200,
    });
    state = dispatch(state, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'dozen_2',
      amountCents: 150,
    });
    state = dispatch(state, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'straight',
      straightNumber: 0,
      amountCents: 50,
    });

    const p = state.players[LOCAL_PLAYER_ID];
    expect(p.cashCents).toBe(600);
    expect(p.roulette.pendingBets).toHaveLength(3);
    expect(new Set(p.roulette.pendingBets.map((b) => b.id)).size).toBe(3);
    expect(state.tickets).toBe(250);
    expect(start.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);

    const cleared = dispatch(state, {
      type: 'ROULETTE_CLEAR_BETS',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(cleared.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(cleared.players[LOCAL_PLAYER_ID].roulette.pendingBets).toEqual([]);
    expect(cleared.tickets).toBe(250);
    expect(cleared.players[LOCAL_PLAYER_ID].shiftStats.rouletteSpins).toBe(0);
  });

  it('ROULETTE_CANCEL_BETS also refunds pending bets cleanly', () => {
    let state = createShiftState({ cashCents: 500 });
    state = dispatch(state, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'black',
      amountCents: 200,
    });
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(300);

    const cancelled = dispatch(state, {
      type: 'ROULETTE_CANCEL_BETS',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(cancelled.players[LOCAL_PLAYER_ID].cashCents).toBe(500);
    expect(cancelled.players[LOCAL_PLAYER_ID].roulette.pendingBets).toEqual([]);
  });

  it('settles multi-bet spin with exact Cash payouts, updates stats, and never touches tickets', () => {
    let state = createShiftState({ cashCents: 1000, tickets: 333 });

    // Place 3 bets totaling 400 cents:
    // - red 200 (wins on 19 -> 400)
    // - dozen_2 100 (wins on 19 -> 300)
    // - straight 19 for 50 (wins on 19 -> 1800)
    // - black 50 (loses on 19 -> 0)
    state = placeRouletteBet(state, LOCAL_PLAYER_ID, 'red', 200);
    state = placeRouletteBet(state, LOCAL_PLAYER_ID, 'dozen_2', 100);
    state = placeRouletteBet(state, LOCAL_PLAYER_ID, 'straight', 50, 19);
    state = placeRouletteBet(state, LOCAL_PLAYER_ID, 'black', 50);
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(600);

    // Math.floor(rng() * 37) === 19 when rng() = 19.5 / 37
    const spun = dispatch(
      state,
      { type: 'ROULETTE_SPIN', playerId: LOCAL_PLAYER_ID },
      () => 19.5 / 37,
    );

    const p = spun.players[LOCAL_PLAYER_ID];
    const expectedPayout = 400 + 300 + 1800; // 2500
    const expectedNet = expectedPayout - 400; // +2100

    expect(p.roulette.pendingBets).toEqual([]);
    expect(p.roulette.lastWinningNumber).toBe(19);
    expect(p.roulette.lastWinningColor).toBe('red');
    expect(p.roulette.lastTotalWageredCents).toBe(400);
    expect(p.roulette.lastPayoutCents).toBe(expectedPayout);
    expect(p.cashCents).toBe(600 + expectedPayout);
    expect(p.shiftStats.rouletteSpins).toBe(1);
    expect(p.shiftStats.rouletteNetCents).toBe(expectedNet);
    expect(p.shiftStats.casinoNetCents).toBe(expectedNet);
    expect(p.shiftStats.cashSpentCents).toBe(400);
    expect(spun.totalCashGambledCents).toBe(400);
    expect(spun.tickets).toBe(333);
  });

  it('tracks losses properly when green 0 lands against outside bets', () => {
    let state = createShiftState({ cashCents: 500, tickets: 100 });
    state = placeRouletteBet(state, LOCAL_PLAYER_ID, 'red', 100);
    state = placeRouletteBet(state, LOCAL_PLAYER_ID, 'even', 100);

    const spun = spinRoulette(state, LOCAL_PLAYER_ID, () => 0);
    const p = spun.players[LOCAL_PLAYER_ID];

    expect(p.roulette.lastWinningNumber).toBe(0);
    expect(p.roulette.lastWinningColor).toBe('green');
    expect(p.roulette.lastPayoutCents).toBe(0);
    expect(p.roulette.lastTotalWageredCents).toBe(200);
    expect(p.cashCents).toBe(300);
    expect(p.shiftStats.rouletteSpins).toBe(1);
    expect(p.shiftStats.rouletteNetCents).toBe(-200);
    expect(p.shiftStats.casinoNetCents).toBe(-200);
    expect(spun.tickets).toBe(100);
  });

  it('clamps RNG edge 1.0 to 36 and rejects spin with no pending bets', () => {
    const empty = createShiftState({ cashCents: 500 });
    expect(spinRoulette(empty, LOCAL_PLAYER_ID, () => 0.5)).toBe(empty);

    const betState = placeRouletteBet(empty, LOCAL_PLAYER_ID, 'straight', 50, 36);
    const spun = spinRoulette(betState, LOCAL_PLAYER_ID, () => 1);
    expect(spun.players[LOCAL_PLAYER_ID].roulette.lastWinningNumber).toBe(36);
    expect(spun.players[LOCAL_PLAYER_ID].roulette.lastPayoutCents).toBe(1800);
  });

  it('rejects invalid bets (phase, activeMachine, blackjack turn, invalid amount, invalid straightNumber)', () => {
    // pre_shift
    const preShift = createInitialState();
    expect(placeRouletteBet(preShift, LOCAL_PLAYER_ID, 'red', 100)).toBe(preShift);

    const shift = createShiftState({ cashCents: 500 });
    // invalid amounts
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'red', 0)).toBe(shift);
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'red', 25)).toBe(shift);
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'red', 75)).toBe(shift);
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'red', 100.5)).toBe(shift);
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'red', 550)).toBe(shift);
    // invalid straight numbers
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'straight', 50)).toBe(shift);
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'straight', 50, -1)).toBe(shift);
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'straight', 50, 37)).toBe(shift);
    expect(placeRouletteBet(shift, LOCAL_PLAYER_ID, 'straight', 50, 5.5)).toBe(shift);

    // activeMachine blocks roulette bet
    const onMachine = dispatch(shift, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(placeRouletteBet(onMachine, LOCAL_PLAYER_ID, 'red', 100)).toBe(onMachine);

    // active blackjack hand blocks roulette bet
    const inBlackjack: GameState = {
      ...shift,
      players: {
        ...shift.players,
        [LOCAL_PLAYER_ID]: {
          ...shift.players[LOCAL_PLAYER_ID],
          blackjack: {
            ...shift.players[LOCAL_PLAYER_ID].blackjack,
            phase: 'player_turn',
            betCents: 100,
          },
        },
      },
    };
    expect(placeRouletteBet(inBlackjack, LOCAL_PLAYER_ID, 'red', 100)).toBe(inBlackjack);

    // clearRouletteBets on empty is a no-op
    expect(clearRouletteBets(shift, LOCAL_PLAYER_ID)).toBe(shift);
  });
});

describe('Roulette engine integration guards & Review Focus #1', () => {
  it('PAY_MACHINE_ENTRY rejects while player has pending Roulette bets and allows after clearing', () => {
    let state = createShiftState({ cashCents: 500 });
    state = dispatch(state, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'red',
      amountCents: 100,
    });

    const blocked = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(blocked).toBe(state);
    expect(blocked.players[LOCAL_PLAYER_ID].activeMachine).toBeNull();

    const cleared = dispatch(state, {
      type: 'ROULETTE_CLEAR_BETS',
      playerId: LOCAL_PLAYER_ID,
    });
    const entered = dispatch(cleared, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(entered.players[LOCAL_PLAYER_ID].activeMachine?.machineId).toBe('snake');
  });

  it('isBankrupt returns false when unspun Roulette bets exist even if cashCents is 0', () => {
    let state = createShiftState({ cashCents: 200, tickets: 0 });
    state = dispatch(state, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'red',
      amountCents: 200,
    });
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    expect(isBankrupt(state, LOCAL_PLAYER_ID)).toBe(false);
  });

  it('Review Focus #1: TICK_TIMER hitting 0 refunds unspun Roulette bets BEFORE quota/carryover evaluation', () => {
    // Quota met (500 >= 500): start with $10.00, place $6.00 in pending bets ($4.00 left in pocket).
    // On timer expiry, $6.00 must be refunded -> $10.00 total -> 50% carryover = $5.00 (500 cents),
    // NOT 50% of $4.00 ($2.00)!
    let passingState = createShiftState({
      cashCents: 1000,
      tickets: 500,
      timeRemainingSeconds: 5,
    });
    passingState = dispatch(passingState, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'red',
      amountCents: 400,
    });
    passingState = dispatch(passingState, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'straight',
      straightNumber: 7,
      amountCents: 200,
    });
    expect(passingState.players[LOCAL_PLAYER_ID].cashCents).toBe(400);

    const passed = dispatch(passingState, {
      type: 'TICK_TIMER',
      deltaSeconds: 10,
    });
    expect(passed.phase).toBe('report');
    expect(passed.players[LOCAL_PLAYER_ID].roulette.pendingBets).toEqual([]);
    expect(passed.players[LOCAL_PLAYER_ID].cashCents).toBe(500);
    expect(passed.lastReport?.cashCarriedOverCents).toBe(500);

    // Quota missed: unspun bets are still refunded and cleared before transitioning to fired.
    let failingState = createShiftState({
      cashCents: 600,
      tickets: 100,
      timeRemainingSeconds: 5,
    });
    failingState = dispatch(failingState, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'black',
      amountCents: 300,
    });
    const failed = dispatch(failingState, {
      type: 'TICK_TIMER',
      deltaSeconds: 5,
    });
    expect(failed.phase).toBe('fired');
    expect(failed.players[LOCAL_PLAYER_ID].roulette.pendingBets).toEqual([]);
    expect(failed.players[LOCAL_PLAYER_ID].cashCents).toBe(600);
  });
});
