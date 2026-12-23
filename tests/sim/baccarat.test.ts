import { describe, it, expect } from 'vitest';
import {
  baccaratHandTotal,
  createInitialBaccaratState,
  resetBaccaratTable,
  resolveBaccaratBet,
} from '../../src/sim/baccarat';
import { BACCARAT_CONFIG, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Card, GameState, Rank, Suit } from '../../src/sim/types';

function card(rank: Rank, suit: Suit = 'spades'): Card {
  return { suit, rank };
}

function makeShiftState(shoe: Card[], cashCents = 2000): GameState {
  const base = createInitialState(() => 0.5);
  const player = base.players[LOCAL_PLAYER_ID];
  return {
    ...base,
    phase: 'shift',
    tickets: 123,
    quota: 500,
    players: {
      ...base.players,
      [LOCAL_PLAYER_ID]: {
        ...player,
        cashCents,
        baccarat: {
          ...player.baccarat,
          shoe: [...shoe],
        },
      },
    },
  };
}

describe('baccaratHandTotal', () => {
  it('computes Punto Banco totals (A=1, 2-9=face, 10/J/Q/K=0, modulo 10)', () => {
    expect(baccaratHandTotal([])).toBe(0);
    expect(baccaratHandTotal([card('A'), card('7')])).toBe(8);
    expect(baccaratHandTotal([card('10'), card('J'), card('Q'), card('K')])).toBe(0);
    expect(baccaratHandTotal([card('9'), card('8')])).toBe(7);
    expect(baccaratHandTotal([card('6'), card('7'), card('9')])).toBe(2);
    expect(baccaratHandTotal([card('5'), card('5')])).toBe(0);
  });
});

describe('createInitialBaccaratState', () => {
  it('initializes betting phase with a 6-deck (312-card) shoe and empty hands', () => {
    const bacc = createInitialBaccaratState(() => 0.25);
    expect(bacc.phase).toBe('betting');
    expect(bacc.shoe).toHaveLength(312);
    expect(bacc.playerHand).toEqual([]);
    expect(bacc.bankerHand).toEqual([]);
    expect(bacc.betTarget).toBeNull();
    expect(bacc.betCents).toBe(0);
    expect(bacc.outcome).toBeNull();
    expect(bacc.payoutCents).toBe(0);
    expect(bacc.playerTotal).toBe(0);
    expect(bacc.bankerTotal).toBe(0);
  });
});

describe('Baccarat Punto Banco third-card rules', () => {
  it('stands immediately on Natural 8 or Natural 9 on either side', () => {
    // Player Natural 8 (5+3), Banker 2 (A+A) -> no third cards drawn
    const s1 = makeShiftState([
      card('5'), // P1
      card('A'), // B1
      card('3'), // P2 -> Player 8
      card('A'), // B2 -> Banker 2
      card('9'), // unused
      card('9'), // unused
    ]);
    const r1 = resolveBaccaratBet(s1, LOCAL_PLAYER_ID, 'player', 100);
    const b1 = r1.players[LOCAL_PLAYER_ID].baccarat;
    expect(b1.playerHand).toHaveLength(2);
    expect(b1.bankerHand).toHaveLength(2);
    expect(b1.playerTotal).toBe(8);
    expect(b1.bankerTotal).toBe(2);
    expect(b1.outcome).toBe('player_win');

    // Banker Natural 9 (4+5), Player 3 (A+2) -> no third cards drawn
    const s2 = makeShiftState([
      card('A'), // P1
      card('4'), // B1
      card('2'), // P2 -> Player 3
      card('5'), // B2 -> Banker 9
      card('7'), // unused
    ]);
    const r2 = resolveBaccaratBet(s2, LOCAL_PLAYER_ID, 'banker', 100);
    const b2 = r2.players[LOCAL_PLAYER_ID].baccarat;
    expect(b2.playerHand).toHaveLength(2);
    expect(b2.bankerHand).toHaveLength(2);
    expect(b2.playerTotal).toBe(3);
    expect(b2.bankerTotal).toBe(9);
    expect(b2.outcome).toBe('banker_win');
  });

  it('Player stands on 6-7; Banker draws on 0-5 and stands on 6-7 when Player stands', () => {
    // Player 6 (3+3) stands; Banker 5 (2+3) draws 4 -> Banker 9
    const sDraw = makeShiftState([
      card('3'), // P1
      card('2'), // B1
      card('3'), // P2 -> Player 6 (stands)
      card('3'), // B2 -> Banker 5 (draws)
      card('4'), // B3 -> Banker 9
    ]);
    const rDraw = resolveBaccaratBet(sDraw, LOCAL_PLAYER_ID, 'banker', 100);
    const bDraw = rDraw.players[LOCAL_PLAYER_ID].baccarat;
    expect(bDraw.playerHand).toHaveLength(2);
    expect(bDraw.bankerHand).toHaveLength(3);
    expect(bDraw.playerTotal).toBe(6);
    expect(bDraw.bankerTotal).toBe(9);
    expect(bDraw.outcome).toBe('banker_win');

    // Player 7 (4+3) stands; Banker 6 (4+2) stands -> no third cards
    const sStand = makeShiftState([
      card('4'), // P1
      card('4'), // B1
      card('3'), // P2 -> Player 7
      card('2'), // B2 -> Banker 6
      card('9'), // unused
    ]);
    const rStand = resolveBaccaratBet(sStand, LOCAL_PLAYER_ID, 'player', 100);
    const bStand = rStand.players[LOCAL_PLAYER_ID].baccarat;
    expect(bStand.playerHand).toHaveLength(2);
    expect(bStand.bankerHand).toHaveLength(2);
    expect(bStand.playerTotal).toBe(7);
    expect(bStand.bankerTotal).toBe(6);
    expect(bStand.outcome).toBe('player_win');
  });

  it('follows the exact Punto Banco Banker third-card tableau when Player draws', () => {
    const testBankerTableau = (
      bankerCards: [Rank, Rank],
      playerThird: Rank,
      expectedBankerDraws: boolean,
    ) => {
      // Player starts with 2 + 2 = 4 (draws third card)
      const state = makeShiftState([
        card('2'), // P1
        card(bankerCards[0]), // B1
        card('2'), // P2 -> Player 4 (draws)
        card(bankerCards[1]), // B2
        card(playerThird), // P3
        card('A'), // B3 (if banker draws)
      ]);
      const res = resolveBaccaratBet(state, LOCAL_PLAYER_ID, 'player', 100);
      const b = res.players[LOCAL_PLAYER_ID].baccarat;
      expect(b.playerHand).toHaveLength(3);
      expect(b.bankerHand).toHaveLength(expectedBankerDraws ? 3 : 2);
    };

    // Banker 0, 1, 2 always draws (even on p3 = 8)
    testBankerTableau(['K', '10'], '8', true);
    testBankerTableau(['A', '10'], '8', true);
    testBankerTableau(['2', 'Q'], '8', true);

    // Banker 3 draws unless Player 3rd card is 8
    testBankerTableau(['3', 'J'], '7', true);
    testBankerTableau(['3', 'J'], '9', true);
    testBankerTableau(['3', 'J'], 'K', true); // 0
    testBankerTableau(['3', 'J'], '8', false);

    // Banker 4 draws on 2-7, stands on 0, 1, 8, 9
    testBankerTableau(['4', '10'], '2', true);
    testBankerTableau(['4', '10'], '7', true);
    testBankerTableau(['4', '10'], 'A', false);
    testBankerTableau(['4', '10'], '10', false);
    testBankerTableau(['4', '10'], '8', false);
    testBankerTableau(['4', '10'], '9', false);

    // Banker 5 draws on 4-7, stands on 0, 1, 2, 3, 8, 9
    testBankerTableau(['5', '10'], '4', true);
    testBankerTableau(['5', '10'], '7', true);
    testBankerTableau(['5', '10'], '3', false);
    testBankerTableau(['5', '10'], '8', false);

    // Banker 6 draws on 6-7, stands on 0-5, 8, 9
    testBankerTableau(['6', '10'], '6', true);
    testBankerTableau(['6', '10'], '7', true);
    testBankerTableau(['6', '10'], '5', false);
    testBankerTableau(['6', '10'], '8', false);

    // Banker 7 always stands
    testBankerTableau(['7', '10'], '6', false);
    testBankerTableau(['7', '10'], '7', false);
  });
});

describe('Baccarat payouts, rounding, and guards', () => {
  it('pays 2x on Player win and 0 on Banker/Tie bets when Player wins', () => {
    const playerWinShoe = [card('4'), card('2'), card('5'), card('3')]; // P=9, B=5
    const rWin = resolveBaccaratBet(
      makeShiftState(playerWinShoe, 1000),
      LOCAL_PLAYER_ID,
      'player',
      200,
    );
    expect(rWin.players[LOCAL_PLAYER_ID].baccarat.payoutCents).toBe(400);
    expect(rWin.players[LOCAL_PLAYER_ID].cashCents).toBe(1200);
    expect(rWin.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(200);
    expect(rWin.players[LOCAL_PLAYER_ID].shiftStats.cashSpentCents).toBe(200);
    expect(rWin.totalCashGambledCents).toBe(200);
    expect(rWin.tickets).toBe(123);
    expect(rWin.quota).toBe(500);

    const rLose = resolveBaccaratBet(
      makeShiftState(playerWinShoe, 1000),
      LOCAL_PLAYER_ID,
      'banker',
      200,
    );
    expect(rLose.players[LOCAL_PLAYER_ID].baccarat.payoutCents).toBe(0);
    expect(rLose.players[LOCAL_PLAYER_ID].cashCents).toBe(800);
    expect(rLose.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(-200);
  });

  it('pays Banker wins at 1 + 0.95 rounded to nearest 50c ($1->$2, $2->$4, $5->$9.50, $10->$19.50)', () => {
    const bankerWinShoe = [card('2'), card('4'), card('3'), card('5')]; // P=5, B=9

    const cases: Array<{ bet: number; expectedPayout: number }> = [
      { bet: 100, expectedPayout: 200 },
      { bet: 200, expectedPayout: 400 },
      { bet: 500, expectedPayout: 950 },
      { bet: 1000, expectedPayout: 1950 },
    ];

    for (const { bet, expectedPayout } of cases) {
      const start = makeShiftState(bankerWinShoe, 2000);
      const res = resolveBaccaratBet(start, LOCAL_PLAYER_ID, 'banker', bet);
      expect(res.players[LOCAL_PLAYER_ID].baccarat.outcome).toBe('banker_win');
      expect(res.players[LOCAL_PLAYER_ID].baccarat.payoutCents).toBe(
        expectedPayout,
      );
      expect(res.players[LOCAL_PLAYER_ID].cashCents).toBe(
        2000 - bet + expectedPayout,
      );
      expect(res.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(
        expectedPayout - bet,
      );
    }
  });

  it('pushes Player/Banker bets on Tie and pays 9x (8:1 + stake) on Tie bets', () => {
    const tieShoe = [card('4'), card('3'), card('4'), card('5')]; // P=8, B=8 (Natural tie)

    const rPlayer = resolveBaccaratBet(
      makeShiftState(tieShoe, 1000),
      LOCAL_PLAYER_ID,
      'player',
      200,
    );
    expect(rPlayer.players[LOCAL_PLAYER_ID].baccarat.outcome).toBe('tie');
    expect(rPlayer.players[LOCAL_PLAYER_ID].baccarat.payoutCents).toBe(200);
    expect(rPlayer.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(rPlayer.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(0);

    const rBanker = resolveBaccaratBet(
      makeShiftState(tieShoe, 1000),
      LOCAL_PLAYER_ID,
      'banker',
      200,
    );
    expect(rBanker.players[LOCAL_PLAYER_ID].baccarat.outcome).toBe('tie');
    expect(rBanker.players[LOCAL_PLAYER_ID].baccarat.payoutCents).toBe(200);
    expect(rBanker.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);

    const rTie = resolveBaccaratBet(
      makeShiftState(tieShoe, 1000),
      LOCAL_PLAYER_ID,
      'tie',
      200,
    );
    expect(rTie.players[LOCAL_PLAYER_ID].baccarat.outcome).toBe('tie');
    expect(rTie.players[LOCAL_PLAYER_ID].baccarat.payoutCents).toBe(1800);
    expect(rTie.players[LOCAL_PLAYER_ID].cashCents).toBe(2600);
    expect(rTie.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(1600);
  });

  it('rejects invalid bets (< minBet, > cash, non-50c, outside shift) without mutating state', () => {
    const valid = makeShiftState([card('4'), card('3'), card('4'), card('5')], 500);

    expect(
      resolveBaccaratBet(valid, LOCAL_PLAYER_ID, 'player', BACCARAT_CONFIG.minBetCents - 50),
    ).toBe(valid);
    expect(resolveBaccaratBet(valid, LOCAL_PLAYER_ID, 'player', 125)).toBe(valid);
    expect(resolveBaccaratBet(valid, LOCAL_PLAYER_ID, 'player', 600)).toBe(valid);

    const preShift: GameState = { ...valid, phase: 'pre_shift' };
    expect(resolveBaccaratBet(preShift, LOCAL_PLAYER_ID, 'player', 100)).toBe(
      preShift,
    );
  });

  it('resets table via resetBaccaratTable and engine dispatch actions', () => {
    const start = makeShiftState([card('4'), card('2'), card('5'), card('3')], 1000);
    const resolved = dispatch(start, {
      type: 'BACCARAT_BET',
      playerId: LOCAL_PLAYER_ID,
      target: 'player',
      betCents: 100,
    });
    expect(resolved.players[LOCAL_PLAYER_ID].baccarat.phase).toBe('resolved');
    expect(resolved.players[LOCAL_PLAYER_ID].cashCents).toBe(1100);

    const reset = dispatch(resolved, {
      type: 'BACCARAT_RESET',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(reset.players[LOCAL_PLAYER_ID].baccarat.phase).toBe('betting');
    expect(reset.players[LOCAL_PLAYER_ID].baccarat.playerHand).toEqual([]);
    expect(reset.players[LOCAL_PLAYER_ID].baccarat.bankerHand).toEqual([]);
    expect(reset.players[LOCAL_PLAYER_ID].baccarat.outcome).toBeNull();
    expect(reset.players[LOCAL_PLAYER_ID].baccarat.payoutCents).toBe(0);

    // Also direct call works
    const directReset = resetBaccaratTable(resolved, LOCAL_PLAYER_ID);
    expect(directReset.players[LOCAL_PLAYER_ID].baccarat.phase).toBe('betting');
  });

  it('auto-reshuffles when the shoe runs empty', () => {
    const emptyShoeState = makeShiftState([], 1000);
    const res = resolveBaccaratBet(
      emptyShoeState,
      LOCAL_PLAYER_ID,
      'player',
      100,
      () => 0.3,
    );
    expect(res.players[LOCAL_PLAYER_ID].baccarat.phase).toBe('resolved');
    expect(res.players[LOCAL_PLAYER_ID].baccarat.shoe.length).toBeGreaterThan(300);
  });
});
