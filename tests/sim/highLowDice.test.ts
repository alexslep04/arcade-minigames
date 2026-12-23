import { describe, it, expect } from 'vitest';
import {
  createInitialHighLowDiceState,
  resetHighLowDiceTable,
  resolveHighLowDiceRoll,
} from '../../src/sim/highLowDice';
import { HIGH_LOW_DICE_CONFIG, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';

function rngForDice(d1: number, d2: number): () => number {
  const vals = [(d1 - 0.5) / 6, (d2 - 0.5) / 6];
  let idx = 0;
  return () => vals[idx++] ?? 0;
}

function makeShiftState(cashCents = 1000): GameState {
  const base = createInitialState(() => 0.5);
  return {
    ...base,
    phase: 'shift',
    tickets: 88,
    quota: 500,
    players: {
      ...base.players,
      [LOCAL_PLAYER_ID]: {
        ...base.players[LOCAL_PLAYER_ID],
        cashCents,
      },
    },
  };
}

describe('createInitialHighLowDiceState', () => {
  it('initializes clean betting state', () => {
    expect(createInitialHighLowDiceState()).toEqual({
      phase: 'betting',
      betTarget: null,
      betCents: 0,
      dice: null,
      total: null,
      won: null,
      payoutCents: 0,
    });
  });
});

describe('resolveHighLowDiceRoll', () => {
  it('under_7 wins on totals 2..6 (2x return) and loses on 7..12 (0)', () => {
    const start = makeShiftState(1000);

    // 1 + 1 = 2 -> win
    const winLow = resolveHighLowDiceRoll(
      start,
      LOCAL_PLAYER_ID,
      'under_7',
      100,
      rngForDice(1, 1),
    );
    expect(winLow.players[LOCAL_PLAYER_ID].highLowDice).toEqual({
      phase: 'resolved',
      betTarget: 'under_7',
      betCents: 100,
      dice: [1, 1],
      total: 2,
      won: true,
      payoutCents: 200,
    });
    expect(winLow.players[LOCAL_PLAYER_ID].cashCents).toBe(1100);
    expect(winLow.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(100);
    expect(winLow.players[LOCAL_PLAYER_ID].shiftStats.cashSpentCents).toBe(100);
    expect(winLow.totalCashGambledCents).toBe(100);
    expect(winLow.tickets).toBe(88);
    expect(winLow.quota).toBe(500);

    // 2 + 4 = 6 -> win
    const winSix = resolveHighLowDiceRoll(
      start,
      LOCAL_PLAYER_ID,
      'under_7',
      50,
      rngForDice(2, 4),
    );
    expect(winSix.players[LOCAL_PLAYER_ID].highLowDice.won).toBe(true);
    expect(winSix.players[LOCAL_PLAYER_ID].highLowDice.payoutCents).toBe(100);
    expect(winSix.players[LOCAL_PLAYER_ID].cashCents).toBe(1050);

    // 3 + 4 = 7 -> lose
    const loseSeven = resolveHighLowDiceRoll(
      start,
      LOCAL_PLAYER_ID,
      'under_7',
      100,
      rngForDice(3, 4),
    );
    expect(loseSeven.players[LOCAL_PLAYER_ID].highLowDice.won).toBe(false);
    expect(loseSeven.players[LOCAL_PLAYER_ID].highLowDice.payoutCents).toBe(0);
    expect(loseSeven.players[LOCAL_PLAYER_ID].cashCents).toBe(900);
    expect(loseSeven.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(-100);
  });

  it('over_7 wins on totals 8..12 (2x return) and loses on 2..7 (0)', () => {
    const start = makeShiftState(1000);

    // 4 + 4 = 8 -> win
    const winEight = resolveHighLowDiceRoll(
      start,
      LOCAL_PLAYER_ID,
      'over_7',
      200,
      rngForDice(4, 4),
    );
    expect(winEight.players[LOCAL_PLAYER_ID].highLowDice.total).toBe(8);
    expect(winEight.players[LOCAL_PLAYER_ID].highLowDice.won).toBe(true);
    expect(winEight.players[LOCAL_PLAYER_ID].highLowDice.payoutCents).toBe(400);
    expect(winEight.players[LOCAL_PLAYER_ID].cashCents).toBe(1200);

    // 6 + 6 = 12 -> win
    const winTwelve = resolveHighLowDiceRoll(
      start,
      LOCAL_PLAYER_ID,
      'over_7',
      100,
      rngForDice(6, 6),
    );
    expect(winTwelve.players[LOCAL_PLAYER_ID].highLowDice.total).toBe(12);
    expect(winTwelve.players[LOCAL_PLAYER_ID].highLowDice.won).toBe(true);
    expect(winTwelve.players[LOCAL_PLAYER_ID].highLowDice.payoutCents).toBe(200);

    // 3 + 4 = 7 -> lose
    const loseSeven = resolveHighLowDiceRoll(
      start,
      LOCAL_PLAYER_ID,
      'over_7',
      100,
      rngForDice(3, 4),
    );
    expect(loseSeven.players[LOCAL_PLAYER_ID].highLowDice.won).toBe(false);
    expect(loseSeven.players[LOCAL_PLAYER_ID].highLowDice.payoutCents).toBe(0);
    expect(loseSeven.players[LOCAL_PLAYER_ID].cashCents).toBe(900);
  });

  it('exact_7 wins on total 7 (5x return = 4:1 + stake) and loses on != 7', () => {
    const start = makeShiftState(1000);

    const win = resolveHighLowDiceRoll(
      start,
      LOCAL_PLAYER_ID,
      'exact_7',
      200,
      rngForDice(2, 5),
    );
    expect(win.players[LOCAL_PLAYER_ID].highLowDice).toEqual({
      phase: 'resolved',
      betTarget: 'exact_7',
      betCents: 200,
      dice: [2, 5],
      total: 7,
      won: true,
      payoutCents: 1000,
    });
    expect(win.players[LOCAL_PLAYER_ID].cashCents).toBe(1800);
    expect(win.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(800);

    const lose = resolveHighLowDiceRoll(
      start,
      LOCAL_PLAYER_ID,
      'exact_7',
      200,
      rngForDice(3, 5),
    );
    expect(lose.players[LOCAL_PLAYER_ID].highLowDice.won).toBe(false);
    expect(lose.players[LOCAL_PLAYER_ID].highLowDice.payoutCents).toBe(0);
    expect(lose.players[LOCAL_PLAYER_ID].cashCents).toBe(800);
  });

  it('rejects invalid bets (< minBet, > cash, non-50c, outside shift)', () => {
    const start = makeShiftState(300);
    expect(
      resolveHighLowDiceRoll(
        start,
        LOCAL_PLAYER_ID,
        'under_7',
        HIGH_LOW_DICE_CONFIG.minBetCents - 50,
      ),
    ).toBe(start);
    expect(resolveHighLowDiceRoll(start, LOCAL_PLAYER_ID, 'under_7', 75)).toBe(
      start,
    );
    expect(resolveHighLowDiceRoll(start, LOCAL_PLAYER_ID, 'under_7', 350)).toBe(
      start,
    );

    const preShift: GameState = { ...start, phase: 'pre_shift' };
    expect(
      resolveHighLowDiceRoll(preShift, LOCAL_PLAYER_ID, 'over_7', 100),
    ).toBe(preShift);
  });

  it('dispatches DICE_ROLL and DICE_RESET via engine', () => {
    const start = makeShiftState(1000);
    const rolled = dispatch(
      start,
      {
        type: 'DICE_ROLL',
        playerId: LOCAL_PLAYER_ID,
        target: 'exact_7',
        betCents: 100,
      },
      rngForDice(1, 6),
    );
    expect(rolled.players[LOCAL_PLAYER_ID].highLowDice.phase).toBe('resolved');
    expect(rolled.players[LOCAL_PLAYER_ID].highLowDice.won).toBe(true);
    expect(rolled.players[LOCAL_PLAYER_ID].cashCents).toBe(1400);

    const reset = dispatch(rolled, {
      type: 'DICE_RESET',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(reset.players[LOCAL_PLAYER_ID].highLowDice).toEqual(
      createInitialHighLowDiceState(),
    );

    const directReset = resetHighLowDiceTable(rolled, LOCAL_PLAYER_ID);
    expect(directReset.players[LOCAL_PLAYER_ID].highLowDice.phase).toBe(
      'betting',
    );
  });
});
