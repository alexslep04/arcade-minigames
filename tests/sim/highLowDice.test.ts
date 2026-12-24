import { describe, it, expect } from 'vitest';
import {
  clearDiceBets,
  createInitialHighLowDiceState,
  diceBetPayoutCents,
  placeDiceBet,
  resetHighLowDiceTable,
  resolveHighLowDiceRoll,
  rollDiceBets,
} from '../../src/sim/highLowDice';
import { HIGH_LOW_DICE_CONFIG, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch, isBankrupt } from '../../src/sim/engine';
import type { DiceBetTarget, GameState } from '../../src/sim/types';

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
      pendingBets: [],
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
      pendingBets: [],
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
      pendingBets: [],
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

function cash(state: GameState): number {
  return state.players[LOCAL_PLAYER_ID].cashCents;
}

function pending(state: GameState) {
  return state.players[LOCAL_PLAYER_ID].highLowDice.pendingBets;
}

describe('walk-up dice bets (placeDiceBet / clearDiceBets / rollDiceBets)', () => {
  it('placement deducts 50 per chip and merges into the same target', () => {
    const start = makeShiftState(1000);
    let s = placeDiceBet(start, LOCAL_PLAYER_ID, 'under_7', 50);
    expect(cash(s)).toBe(950);
    expect(pending(s)).toEqual([{ target: 'under_7', amountCents: 50 }]);

    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'under_7', 50);
    expect(cash(s)).toBe(900);
    expect(pending(s)).toEqual([{ target: 'under_7', amountCents: 100 }]);

    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'exact_7', 50);
    expect(cash(s)).toBe(850);
    expect(pending(s)).toEqual([
      { target: 'under_7', amountCents: 100 },
      { target: 'exact_7', amountCents: 50 },
    ]);
  });

  it('rejects odd amounts, < 50, more than cash, outside the shift, and during a machine play', () => {
    const start = makeShiftState(100);
    expect(placeDiceBet(start, LOCAL_PLAYER_ID, 'over_7', 75)).toBe(start);
    expect(placeDiceBet(start, LOCAL_PLAYER_ID, 'over_7', 0)).toBe(start);
    expect(placeDiceBet(start, LOCAL_PLAYER_ID, 'over_7', 25)).toBe(start);
    expect(placeDiceBet(start, LOCAL_PLAYER_ID, 'over_7', 50.5)).toBe(start);
    expect(placeDiceBet(start, LOCAL_PLAYER_ID, 'over_7', 150)).toBe(start);

    const preShift: GameState = { ...start, phase: 'pre_shift' };
    expect(placeDiceBet(preShift, LOCAL_PLAYER_ID, 'over_7', 50)).toBe(preShift);

    const inMachine: GameState = {
      ...start,
      players: {
        ...start.players,
        [LOCAL_PLAYER_ID]: {
          ...start.players[LOCAL_PLAYER_ID],
          activeMachine: {
            machineId: 'snake',
            paidCents: 50,
            wasFree: false,
            isDoubleTrouble: false,
          },
        },
      },
    };
    expect(placeDiceBet(inMachine, LOCAL_PLAYER_ID, 'over_7', 50)).toBe(inMachine);
  });

  it('placing on a resolved table starts a fresh betting round', () => {
    const rolled = resolveHighLowDiceRoll(
      makeShiftState(1000),
      LOCAL_PLAYER_ID,
      'under_7',
      100,
      rngForDice(1, 1),
    );
    const s = placeDiceBet(rolled, LOCAL_PLAYER_ID, 'over_7', 50);
    const dice = s.players[LOCAL_PLAYER_ID].highLowDice;
    expect(dice.phase).toBe('betting');
    expect(dice.dice).toBeNull();
    expect(dice.total).toBeNull();
    expect(dice.won).toBeNull();
    expect(dice.payoutCents).toBe(0);
    expect(dice.pendingBets).toEqual([{ target: 'over_7', amountCents: 50 }]);
  });

  it('clear refunds exactly and empties pending bets', () => {
    let s = makeShiftState(1000);
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'under_7', 50);
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'exact_7', 50);
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'exact_7', 50);
    expect(cash(s)).toBe(850);
    const cleared = clearDiceBets(s, LOCAL_PLAYER_ID);
    expect(cash(cleared)).toBe(1000);
    expect(pending(cleared)).toEqual([]);

    const viaEngine = dispatch(s, { type: 'DICE_CLEAR_BETS', playerId: LOCAL_PLAYER_ID });
    expect(cash(viaEngine)).toBe(1000);
    expect(pending(viaEngine)).toEqual([]);
  });

  it('rolling with no bets is a no-op', () => {
    const start = makeShiftState(1000);
    expect(rollDiceBets(start, LOCAL_PLAYER_ID, rngForDice(3, 4))).toBe(start);
    expect(
      dispatch(start, { type: 'DICE_ROLL_BETS', playerId: LOCAL_PLAYER_ID }, rngForDice(3, 4)),
    ).toBe(start);
  });

  it('multi-bet roll on a forced 7: exact $1.00 + under $0.50 pays $5.00', () => {
    const start = makeShiftState(1000);
    let s = dispatch(start, {
      type: 'DICE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      target: 'exact_7',
      amountCents: 50,
    });
    s = dispatch(s, {
      type: 'DICE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      target: 'exact_7',
      amountCents: 50,
    });
    s = dispatch(s, {
      type: 'DICE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      target: 'under_7',
      amountCents: 50,
    });
    expect(cash(s)).toBe(850);

    const rolled = dispatch(
      s,
      { type: 'DICE_ROLL_BETS', playerId: LOCAL_PLAYER_ID },
      rngForDice(3, 4),
    );
    const p = rolled.players[LOCAL_PLAYER_ID];
    expect(p.cashCents).toBe(1000 - 150 + 500);
    expect(p.highLowDice).toEqual({
      phase: 'resolved',
      betTarget: null,
      betCents: 150,
      dice: [3, 4],
      total: 7,
      won: true,
      payoutCents: 500,
      pendingBets: [],
    });
    expect(rolled.totalCashGambledCents).toBe(start.totalCashGambledCents + 150);
    expect(p.shiftStats.cashSpentCents).toBe(
      start.players[LOCAL_PLAYER_ID].shiftStats.cashSpentCents + 150,
    );
    expect(p.shiftStats.casinoNetCents).toBe(
      start.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents + 350,
    );
  });

  it('forced total 4: under pays 2x and over pays 0; single target is recorded', () => {
    let s = makeShiftState(1000);
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'under_7', 50);
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'over_7', 50);
    const rolled = rollDiceBets(s, LOCAL_PLAYER_ID, rngForDice(1, 3));
    const dice = rolled.players[LOCAL_PLAYER_ID].highLowDice;
    expect(dice.total).toBe(4);
    expect(dice.payoutCents).toBe(100);
    expect(dice.won).toBe(true);
    expect(cash(rolled)).toBe(1000);

    let single = placeDiceBet(makeShiftState(1000), LOCAL_PLAYER_ID, 'over_7', 50);
    single = rollDiceBets(single, LOCAL_PLAYER_ID, rngForDice(1, 3));
    const lost = single.players[LOCAL_PLAYER_ID].highLowDice;
    expect(lost.betTarget).toBe('over_7');
    expect(lost.won).toBe(false);
    expect(lost.payoutCents).toBe(0);
    expect(cash(single)).toBe(950);
  });

  it('roll payouts match diceBetPayoutCents for every total from 2 to 12', () => {
    const expected = (target: DiceBetTarget, total: number, bet: number): number => {
      if (target === 'under_7') return total < 7 ? bet * 2 : 0;
      if (target === 'over_7') return total > 7 ? bet * 2 : 0;
      return total === 7 ? bet * 5 : 0;
    };
    const targets: DiceBetTarget[] = ['under_7', 'exact_7', 'over_7'];
    for (let total = 2; total <= 12; total++) {
      const d1 = Math.max(1, total - 6);
      const d2 = total - d1;
      for (const target of targets) {
        expect(diceBetPayoutCents(target, 100, total)).toBe(expected(target, total, 100));
        const s = placeDiceBet(makeShiftState(1000), LOCAL_PLAYER_ID, target, 100);
        const rolled = rollDiceBets(s, LOCAL_PLAYER_ID, rngForDice(d1, d2));
        expect(rolled.players[LOCAL_PLAYER_ID].highLowDice.total).toBe(total);
        expect(rolled.players[LOCAL_PLAYER_ID].highLowDice.payoutCents).toBe(
          diceBetPayoutCents(target, 100, total),
        );
        expect(cash(rolled)).toBe(900 + diceBetPayoutCents(target, 100, total));
      }
    }
  });

  it('seated DICE_ROLL is rejected while walk-up bets are pending', () => {
    const s = placeDiceBet(makeShiftState(1000), LOCAL_PLAYER_ID, 'under_7', 50);
    expect(
      dispatch(
        s,
        { type: 'DICE_ROLL', playerId: LOCAL_PLAYER_ID, target: 'over_7', betCents: 100 },
        rngForDice(6, 6),
      ),
    ).toBe(s);
  });

  it('pending dice bets block out-of-funds and PAY_MACHINE_ENTRY', () => {
    // $0.50 left: one chip leaves the player at $0 with a live wager.
    const broke = makeShiftState(50);
    expect(isBankrupt(placeDiceBet(broke, LOCAL_PLAYER_ID, 'under_7', 50), LOCAL_PLAYER_ID)).toBe(false);
    const noBets = { ...broke, players: { ...broke.players, [LOCAL_PLAYER_ID]: { ...broke.players[LOCAL_PLAYER_ID], cashCents: 0 } } };
    expect(isBankrupt(noBets, LOCAL_PLAYER_ID)).toBe(true);

    const s = placeDiceBet(makeShiftState(5000), LOCAL_PLAYER_ID, 'under_7', 50);
    expect(
      dispatch(s, { type: 'PAY_MACHINE_ENTRY', playerId: LOCAL_PLAYER_ID, machineId: 'snake' }),
    ).toBe(s);
  });

  it('TICK_TIMER to 0 refunds pending dice bets', () => {
    let s = makeShiftState(1000);
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'under_7', 50);
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'over_7', 100);
    expect(cash(s)).toBe(850);
    const expired = dispatch(s, { type: 'TICK_TIMER', deltaSeconds: s.timeRemainingSeconds + 5 });
    expect(cash(expired)).toBe(1000);
    expect(pending(expired)).toEqual([]);
  });
  it('CLOCK_OUT with quota met refunds pending dice and roulette chips before carryover', () => {
    let s: GameState = { ...makeShiftState(1000), tickets: 500, quota: 500 };
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'under_7', 50);
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'exact_7', 100);
    s = dispatch(s, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'red',
      amountCents: 200,
    });
    expect(cash(s)).toBe(650);
    const out = dispatch(s, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(out.phase).toBe('report');
    expect(pending(out)).toEqual([]);
    expect(out.players[LOCAL_PLAYER_ID].roulette.pendingBets).toEqual([]);
    // 50% carryover of the fully refunded $10.00, not of $6.50.
    expect(cash(out)).toBe(500);
    expect(out.lastReport?.cashCarriedOverCents).toBe(500);
  });

  it('TICK_TIMER expiry refunds pending dice and roulette chips exactly once', () => {
    let s: GameState = { ...makeShiftState(1000), tickets: 500, quota: 500 };
    s = placeDiceBet(s, LOCAL_PLAYER_ID, 'over_7', 100);
    s = dispatch(s, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'black',
      amountCents: 100,
    });
    expect(cash(s)).toBe(800);
    const expired = dispatch(s, { type: 'TICK_TIMER', deltaSeconds: s.timeRemainingSeconds + 5 });
    expect(pending(expired)).toEqual([]);
    expect(expired.players[LOCAL_PLAYER_ID].roulette.pendingBets).toEqual([]);
    expect(cash(expired)).toBe(500);
  });
});
