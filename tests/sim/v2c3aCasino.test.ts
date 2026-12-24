import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch, isBankrupt } from '../../src/sim/engine';
import {
  createInitialMoneyWheelState,
  MONEY_WHEEL_BETS,
  MONEY_WHEEL_SEGMENTS,
  MONEY_WHEEL_TIERS,
} from '../../src/sim/moneyWheel';
import {
  CASINO_WAR_BETS,
  casinoWarCardRankValue,
  createInitialCasinoWarState,
} from '../../src/sim/casinoWar';
import {
  createInitialPlinkoState,
  PLINKO_BETS,
  PLINKO_BUCKETS,
  PLINKO_COLUMNS,
  plinkoStartPosition,
  PLINKO_ROWS,
} from '../../src/sim/plinko';
import {
  createInitialThreeCardMonteState,
  MONTE_BETS,
  montePayoutCents,
  MONTE_CUPS,
  monteSwapDurations,
} from '../../src/sim/threeCardMonte';
import {
  createInitialScratchOffState,
  SCRATCH_PAYOUT_TABLE,
  SCRATCH_TIERS,
} from '../../src/sim/scratchOff';
import type { Card, GameState, Rank } from '../../src/sim/types';

function makeShiftState(cashCents = 1000, tickets = 123, quota = 500): GameState {
  const base = createInitialState(() => 0.5);
  return {
    ...base,
    phase: 'shift',
    tickets,
    quota,
    players: {
      ...base.players,
      [LOCAL_PLAYER_ID]: {
        ...base.players[LOCAL_PLAYER_ID],
        cashCents,
      },
    },
  };
}

function sequenceRng(values: number[], fallback = 0.5): () => number {
  let idx = 0;
  return () => values[idx++] ?? fallback;
}

function card(rank: Rank, suit: Card['suit'] = 'spades'): Card {
  return { suit, rank };
}

describe('Big Money Wheel (src/sim/moneyWheel.ts)', () => {
  it('exports 24 segments covering all 6 multiplier tiers and valid bets', () => {
    expect(MONEY_WHEEL_SEGMENTS).toHaveLength(24);
    expect(MONEY_WHEEL_BETS).toEqual([100, 200, 500]);
    for (const tier of MONEY_WHEEL_TIERS) {
      expect(MONEY_WHEEL_SEGMENTS).toContain(tier);
    }
  });

  it('pays wager * (tier + 1) on win (1x is profitable +1x net) and 0 on miss', () => {
    const start = makeShiftState(1000, 77, 500);

    // Find a 1x segment index
    const idx1 = MONEY_WHEEL_SEGMENTS.indexOf(1);
    const rng1 = () => (idx1 + 0.1) / MONEY_WHEEL_SEGMENTS.length;
    const win1 = dispatch(
      start,
      {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 1,
        betCents: 100,
      },
      rng1,
    );
    const mw1 = win1.players[LOCAL_PLAYER_ID].moneyWheel;
    expect(mw1.phase).toBe('resolved');
    expect(mw1.landedSegmentIndex).toBe(idx1);
    expect(mw1.landedTier).toBe(1);
    expect(mw1.won).toBe(true);
    expect(mw1.payoutCents).toBe(200);
    expect(win1.players[LOCAL_PLAYER_ID].cashCents).toBe(1100);
    expect(win1.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(100);
    expect(win1.tickets).toBe(77);
    expect(win1.quota).toBe(500);

    // 40x JACKPOT win with $5 wager -> 500 * 41 = 20500 cents
    const idx40 = MONEY_WHEEL_SEGMENTS.indexOf(40);
    const rng40 = () => (idx40 + 0.1) / MONEY_WHEEL_SEGMENTS.length;
    const win40 = dispatch(
      start,
      {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 40,
        betCents: 500,
      },
      rng40,
    );
    expect(win40.players[LOCAL_PLAYER_ID].moneyWheel.won).toBe(true);
    expect(win40.players[LOCAL_PLAYER_ID].moneyWheel.payoutCents).toBe(20500);
    expect(win40.players[LOCAL_PLAYER_ID].cashCents).toBe(21000);
    expect(win40.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(20000);

    // Miss: bet on 10x, land on 1x
    const miss = dispatch(
      start,
      {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 10,
        betCents: 200,
      },
      rng1,
    );
    expect(miss.players[LOCAL_PLAYER_ID].moneyWheel.won).toBe(false);
    expect(miss.players[LOCAL_PLAYER_ID].moneyWheel.payoutCents).toBe(0);
    expect(miss.players[LOCAL_PLAYER_ID].cashCents).toBe(800);
    expect(miss.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(-200);
    expect(miss.tickets).toBe(77);
  });

  it('rejects insufficient cash, invalid bets, and non-shift phase; resets cleanly', () => {
    const poor = makeShiftState(100);
    expect(
      dispatch(poor, {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 2,
        betCents: 200,
      }),
    ).toBe(poor);
    expect(
      dispatch(poor, {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 2,
        betCents: 150,
      }),
    ).toBe(poor);

    const preShift: GameState = { ...poor, phase: 'pre_shift' };
    expect(
      dispatch(preShift, {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 1,
        betCents: 100,
      }),
    ).toBe(preShift);

    const spun = dispatch(
      poor,
      {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 1,
        betCents: 100,
      },
      () => 0,
    );
    const reset = dispatch(spun, {
      type: 'MONEY_WHEEL_RESET',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(reset.players[LOCAL_PLAYER_ID].moneyWheel).toEqual(
      createInitialMoneyWheelState(),
    );
  });
});

describe('Casino War (src/sim/casinoWar.ts)', () => {
  function withWarShoe(state: GameState, shoe: Card[]): GameState {
    return {
      ...state,
      players: {
        ...state.players,
        [LOCAL_PLAYER_ID]: {
          ...state.players[LOCAL_PLAYER_ID],
          casinoWar: {
            ...state.players[LOCAL_PLAYER_ID].casinoWar,
            shoe,
          },
        },
      },
    };
  }

  it('ranks Ace highest (14) and resolves high-card win (2x) and loss (0)', () => {
    expect(CASINO_WAR_BETS).toEqual([100, 200, 500]);
    expect(casinoWarCardRankValue('A')).toBe(14);
    expect(casinoWarCardRankValue('K')).toBe(13);
    expect(casinoWarCardRankValue('2')).toBe(2);

    const startWin = withWarShoe(makeShiftState(1000, 55, 500), [
      card('A', 'hearts'),
      card('K', 'clubs'),
    ]);
    const won = dispatch(startWin, {
      type: 'CASINO_WAR_BET',
      playerId: LOCAL_PLAYER_ID,
      betCents: 200,
    });
    expect(won.players[LOCAL_PLAYER_ID].casinoWar.phase).toBe('resolved');
    expect(won.players[LOCAL_PLAYER_ID].casinoWar.outcome).toBe('win');
    expect(won.players[LOCAL_PLAYER_ID].casinoWar.payoutCents).toBe(400);
    expect(won.players[LOCAL_PLAYER_ID].cashCents).toBe(1200);
    expect(won.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(200);
    expect(won.tickets).toBe(55);
    expect(won.quota).toBe(500);

    const startLose = withWarShoe(makeShiftState(1000, 55, 500), [
      card('7', 'diamonds'),
      card('Q', 'spades'),
    ]);
    const lost = dispatch(startLose, {
      type: 'CASINO_WAR_BET',
      playerId: LOCAL_PLAYER_ID,
      betCents: 200,
    });
    expect(lost.players[LOCAL_PLAYER_ID].casinoWar.outcome).toBe('lose');
    expect(lost.players[LOCAL_PLAYER_ID].casinoWar.payoutCents).toBe(0);
    expect(lost.players[LOCAL_PLAYER_ID].cashCents).toBe(800);
    expect(lost.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(-200);
  });

  it('enters tie phase and Surrender returns 50% rounded to $0.50', () => {
    // $1.50 bet -> 50% = $0.75 -> rounded to $1.00 (100 cents)
    const startTie = withWarShoe(makeShiftState(500, 42, 500), [
      card('9', 'hearts'),
      card('9', 'spades'),
    ]);
    const tied = dispatch(startTie, {
      type: 'CASINO_WAR_BET',
      playerId: LOCAL_PLAYER_ID,
      betCents: 150,
    });
    expect(tied.players[LOCAL_PLAYER_ID].casinoWar.phase).toBe('tie');
    expect(tied.players[LOCAL_PLAYER_ID].cashCents).toBe(350);

    // Reset is blocked during active tie
    expect(
      dispatch(tied, { type: 'CASINO_WAR_RESET', playerId: LOCAL_PLAYER_ID }),
    ).toBe(tied);

    const surrendered = dispatch(tied, {
      type: 'CASINO_WAR_SURRENDER',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(surrendered.players[LOCAL_PLAYER_ID].casinoWar.phase).toBe(
      'resolved',
    );
    expect(surrendered.players[LOCAL_PLAYER_ID].casinoWar.outcome).toBe(
      'surrender',
    );
    expect(surrendered.players[LOCAL_PLAYER_ID].casinoWar.payoutCents).toBe(
      100,
    );
    expect(surrendered.players[LOCAL_PLAYER_ID].cashCents).toBe(450);
    expect(surrendered.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(
      -50,
    );
    expect(surrendered.tickets).toBe(42);
  });

  it('Go to War validates extra cash, pays 3x on war win/tie, and loses both bets on war loss', () => {
    // Insufficient extra cash for Go to War
    const tightState = withWarShoe(makeShiftState(250), [
      card('J', 'hearts'),
      card('J', 'clubs'),
      card('A', 'spades'),
      card('2', 'diamonds'),
    ]);
    const tightTie = dispatch(tightState, {
      type: 'CASINO_WAR_BET',
      playerId: LOCAL_PLAYER_ID,
      betCents: 200,
    });
    expect(tightTie.players[LOCAL_PLAYER_ID].cashCents).toBe(50);
    expect(
      dispatch(tightTie, {
        type: 'CASINO_WAR_GO_TO_WAR',
        playerId: LOCAL_PLAYER_ID,
      }),
    ).toBe(tightTie);

    // Go to War WIN (tie in war also favors player)
    const warWinStart = withWarShoe(makeShiftState(1000, 99, 500), [
      card('8', 'hearts'),
      card('8', 'clubs'),
      card('10', 'spades'),
      card('10', 'diamonds'),
    ]);
    const tie1 = dispatch(warWinStart, {
      type: 'CASINO_WAR_BET',
      playerId: LOCAL_PLAYER_ID,
      betCents: 200,
    });
    const warWin = dispatch(tie1, {
      type: 'CASINO_WAR_GO_TO_WAR',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(warWin.players[LOCAL_PLAYER_ID].casinoWar.phase).toBe('resolved');
    expect(warWin.players[LOCAL_PLAYER_ID].casinoWar.outcome).toBe('war_win');
    expect(warWin.players[LOCAL_PLAYER_ID].casinoWar.payoutCents).toBe(600);
    expect(warWin.players[LOCAL_PLAYER_ID].cashCents).toBe(1200);
    expect(warWin.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(200);
    expect(warWin.tickets).toBe(99);

    // Go to War LOSE
    const warLoseStart = withWarShoe(makeShiftState(1000), [
      card('8', 'hearts'),
      card('8', 'clubs'),
      card('3', 'spades'),
      card('K', 'diamonds'),
    ]);
    const tie2 = dispatch(warLoseStart, {
      type: 'CASINO_WAR_BET',
      playerId: LOCAL_PLAYER_ID,
      betCents: 200,
    });
    const warLose = dispatch(tie2, {
      type: 'CASINO_WAR_GO_TO_WAR',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(warLose.players[LOCAL_PLAYER_ID].casinoWar.outcome).toBe('war_lose');
    expect(warLose.players[LOCAL_PLAYER_ID].casinoWar.payoutCents).toBe(0);
    expect(warLose.players[LOCAL_PLAYER_ID].cashCents).toBe(600);
    expect(warLose.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(
      -400,
    );

    const reset = dispatch(warLose, {
      type: 'CASINO_WAR_RESET',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(reset.players[LOCAL_PLAYER_ID].casinoWar.phase).toBe('betting');
    expect(reset.players[LOCAL_PLAYER_ID].casinoWar.playerCard).toBeNull();
  });
});

describe('Neon Plinko (src/sim/plinko.ts)', () => {
  it('exports symmetric 11-bucket multiplier table and produces exact deterministic paths', () => {
    expect(PLINKO_BUCKETS).toEqual([10, 5, 2, 1, 0.5, 0, 0.5, 1, 2, 5, 10]);
    expect(PLINKO_BETS).toEqual([50, 100, 200, 500]);
    expect(PLINKO_COLUMNS).toBe(5);
    expect(PLINKO_ROWS).toBe(10);

    const start = makeShiftState(1000, 66, 500);

    // Drop from center column (2), all L -> lands in bucket 0 (10x!)
    const allLeft = dispatch(
      start,
      {
        type: 'PLINKO_DROP',
        playerId: LOCAL_PLAYER_ID,
        column: 2,
        betCents: 200,
      },
      () => 0.1,
    );
    const pLeft = allLeft.players[LOCAL_PLAYER_ID].plinko;
    expect(pLeft.phase).toBe('resolved');
    expect(pLeft.path).toHaveLength(PLINKO_ROWS);
    expect(pLeft.path.every((d) => d === 'L')).toBe(true);
    expect(pLeft.bucketIndex).toBe(0);
    expect(pLeft.multiplier).toBe(10);
    expect(pLeft.payoutCents).toBe(2000);
    expect(allLeft.players[LOCAL_PLAYER_ID].cashCents).toBe(2800);
    expect(allLeft.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(
      1800,
    );
    expect(allLeft.tickets).toBe(66);
    expect(allLeft.quota).toBe(500);

    // Drop from center column (2), alternating L/R (5 L, 5 R) -> bucket 5 (0x)
    const centerZero = dispatch(
      start,
      {
        type: 'PLINKO_DROP',
        playerId: LOCAL_PLAYER_ID,
        column: 2,
        betCents: 100,
      },
      sequenceRng([0.1, 0.9, 0.1, 0.9, 0.1, 0.9, 0.1, 0.9, 0.1, 0.9]),
    );
    expect(centerZero.players[LOCAL_PLAYER_ID].plinko.bucketIndex).toBe(5);
    expect(centerZero.players[LOCAL_PLAYER_ID].plinko.multiplier).toBe(0);
    expect(centerZero.players[LOCAL_PLAYER_ID].plinko.payoutCents).toBe(0);
    expect(centerZero.players[LOCAL_PLAYER_ID].cashCents).toBe(900);

    // $0.50 bet landing on 0.5x bucket (bucket 4: 6 L, 4 R from col 2) -> rounds to $0.50
    const halfRound = dispatch(
      start,
      {
        type: 'PLINKO_DROP',
        playerId: LOCAL_PLAYER_ID,
        column: 2,
        betCents: 50,
      },
      sequenceRng([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.9, 0.9, 0.9, 0.9]),
    );
    expect(halfRound.players[LOCAL_PLAYER_ID].plinko.bucketIndex).toBe(4);
    expect(halfRound.players[LOCAL_PLAYER_ID].plinko.multiplier).toBe(0.5);
    expect(halfRound.players[LOCAL_PLAYER_ID].plinko.payoutCents).toBe(50);
    expect(halfRound.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
  });

  it('rejects invalid column, invalid bet, insufficient cash; resets cleanly', () => {
    const start = makeShiftState(100);
    expect(
      dispatch(start, {
        type: 'PLINKO_DROP',
        playerId: LOCAL_PLAYER_ID,
        column: -1,
        betCents: 50,
      }),
    ).toBe(start);
    expect(
      dispatch(start, {
        type: 'PLINKO_DROP',
        playerId: LOCAL_PLAYER_ID,
        column: PLINKO_COLUMNS,
        betCents: 50,
      }),
    ).toBe(start);
    expect(
      dispatch(start, {
        type: 'PLINKO_DROP',
        playerId: LOCAL_PLAYER_ID,
        column: 2,
        betCents: 200,
      }),
    ).toBe(start);

    const dropped = dispatch(
      start,
      {
        type: 'PLINKO_DROP',
        playerId: LOCAL_PLAYER_ID,
        column: 0,
        betCents: 50,
      },
      () => 0.1,
    );
    const reset = dispatch(dropped, {
      type: 'PLINKO_RESET',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(reset.players[LOCAL_PLAYER_ID].plinko).toEqual(
      createInitialPlinkoState(),
    );
  });
});

describe('Three-Card Monte (src/sim/threeCardMonte.ts)', () => {
  it('ramps 11 swap durations from 0.19s down to 0.13s', () => {
    const durations = monteSwapDurations();
    expect(durations).toHaveLength(11);
    expect(durations[0]).toBeCloseTo(0.19, 10);
    expect(durations[10]).toBeCloseTo(0.13, 10);
    for (let i = 1; i < durations.length; i++) {
      expect(durations[i]).toBeLessThan(durations[i - 1]);
    }
    const mean = durations.reduce((sum, d) => sum + d, 0) / durations.length;
    expect(mean).toBeLessThanOrEqual(0.42 * 0.4);
    expect(monteSwapDurations(1)).toEqual([0.19]);
  });

  it('derives identical swaps and winning cup from identical seeded rolls', () => {
    const deal = () =>
      dispatch(
        makeShiftState(1000),
        { type: 'MONTE_START', playerId: LOCAL_PLAYER_ID, betCents: 100 },
        sequenceRng([0.1, 0.2, 0.8, 0.4, 0.9, 0.1, 0.5, 0.7]),
      ).players[LOCAL_PLAYER_ID].threeCardMonte;
    const first = deal();
    const second = deal();
    expect(second.swaps).toEqual(first.swaps);
    expect(second.winningCup).toBe(first.winningCup);
    expect(first.initialCup).toBe(0);
    expect(first.swaps.slice(0, 7)).toEqual([
      [0, 1],
      [1, 2],
      [0, 2],
      [1, 2],
      [0, 1],
      [0, 2],
      [1, 2],
    ]);
  });

  it('tracks token through deterministic swap sequence and pays 2.5x rounded to $0.50', () => {
    expect(MONTE_CUPS).toBe(3);
    expect(MONTE_BETS).toEqual([100, 200, 500]);

    const start = makeShiftState(1000, 88, 500);
    const started = dispatch(
      start,
      {
        type: 'MONTE_START',
        playerId: LOCAL_PLAYER_ID,
        betCents: 100,
      },
      sequenceRng([0.1, 0.2, 0.8, 0.4, 0.9, 0.1, 0.5, 0.7]),
    );
    const monte = started.players[LOCAL_PLAYER_ID].threeCardMonte;
    expect(monte.phase).toBe('picking');
    expect(monte.swaps).toHaveLength(11);
    expect(started.players[LOCAL_PLAYER_ID].cashCents).toBe(900);

    // Manually replay swaps to verify winningCup matches exact swap trajectory
    let tracked = monte.initialCup!;
    for (const [a, b] of monte.swaps) {
      expect(a).not.toBe(b);
      if (tracked === a) tracked = b;
      else if (tracked === b) tracked = a;
    }
    expect(monte.winningCup).toBe(tracked);

    // Cannot start again or reset while picking
    expect(
      dispatch(started, {
        type: 'MONTE_START',
        playerId: LOCAL_PLAYER_ID,
        betCents: 100,
      }),
    ).toBe(started);
    expect(
      dispatch(started, {
        type: 'MONTE_RESET',
        playerId: LOCAL_PLAYER_ID,
      }),
    ).toBe(started);

    // Pick winning cup -> $1.00 * 2.5 = $2.50 (250 cents)
    const won = dispatch(started, {
      type: 'MONTE_PICK',
      playerId: LOCAL_PLAYER_ID,
      cupIndex: monte.winningCup!,
    });
    expect(won.players[LOCAL_PLAYER_ID].threeCardMonte.phase).toBe('resolved');
    expect(won.players[LOCAL_PLAYER_ID].threeCardMonte.won).toBe(true);
    expect(won.players[LOCAL_PLAYER_ID].threeCardMonte.payoutCents).toBe(250);
    expect(won.players[LOCAL_PLAYER_ID].cashCents).toBe(1150);
    expect(won.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(150);
    expect(won.tickets).toBe(88);
    expect(won.quota).toBe(500);

    // Pick wrong cup -> 0 payout
    const wrongCup = ((monte.winningCup! + 1) % 3) as 0 | 1 | 2;
    const lost = dispatch(started, {
      type: 'MONTE_PICK',
      playerId: LOCAL_PLAYER_ID,
      cupIndex: wrongCup,
    });
    expect(lost.players[LOCAL_PLAYER_ID].threeCardMonte.won).toBe(false);
    expect(lost.players[LOCAL_PLAYER_ID].threeCardMonte.payoutCents).toBe(0);
    expect(lost.players[LOCAL_PLAYER_ID].cashCents).toBe(900);
    expect(lost.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(-100);

    expect(montePayoutCents(150)).toBe(400);

    const reset = dispatch(won, {
      type: 'MONTE_RESET',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(reset.players[LOCAL_PLAYER_ID].threeCardMonte).toEqual(
      createInitialThreeCardMonteState(),
    );
  });
});

describe('Lucky Scratch-Off Kiosk (src/sim/scratchOff.ts)', () => {
  it('deducts ticket cost on buy, credits payout ONLY on 3rd reveal, and never double-credits', () => {
    expect(SCRATCH_TIERS.map((t) => t.costCents)).toEqual([100, 200, 500]);
    expect(SCRATCH_PAYOUT_TABLE.length).toBeGreaterThan(0);

    const start = makeShiftState(1000, 111, 500);

    // Force jackpot (15x) by rolling near 1.0 (0.999)
    const bought = dispatch(
      start,
      {
        type: 'SCRATCH_BUY',
        playerId: LOCAL_PLAYER_ID,
        tierId: 'executive_bonus',
      },
      () => 0.999,
    );
    const so = bought.players[LOCAL_PLAYER_ID].scratchOff;
    expect(so.phase).toBe('scratching');
    expect(so.ticketCostCents).toBe(500);
    expect(so.revealed).toEqual([false, false, false]);
    expect(so.multiplier).toBe(15);
    expect(so.payoutCents).toBe(7500);
    expect(so.credited).toBe(false);
    // Cash deducted, NOT credited yet
    expect(bought.players[LOCAL_PLAYER_ID].cashCents).toBe(500);
    expect(bought.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(
      -500,
    );

    // Cannot buy another or reset while scratching
    expect(
      dispatch(bought, {
        type: 'SCRATCH_BUY',
        playerId: LOCAL_PLAYER_ID,
        tierId: 'employee_appreciation',
      }),
    ).toBe(bought);
    expect(
      dispatch(bought, {
        type: 'SCRATCH_RESET',
        playerId: LOCAL_PLAYER_ID,
      }),
    ).toBe(bought);

    // Reveal panel 0 -> still scratching, no credit
    const r0 = dispatch(bought, {
      type: 'SCRATCH_REVEAL',
      playerId: LOCAL_PLAYER_ID,
      panelIndex: 0,
    });
    expect(r0.players[LOCAL_PLAYER_ID].scratchOff.revealed).toEqual([
      true,
      false,
      false,
    ]);
    expect(r0.players[LOCAL_PLAYER_ID].cashCents).toBe(500);

    // Re-revealing panel 0 is a no-op
    expect(
      dispatch(r0, {
        type: 'SCRATCH_REVEAL',
        playerId: LOCAL_PLAYER_ID,
        panelIndex: 0,
      }),
    ).toBe(r0);

    // Reveal panel 2 -> still scratching, no credit
    const r2 = dispatch(r0, {
      type: 'SCRATCH_REVEAL',
      playerId: LOCAL_PLAYER_ID,
      panelIndex: 2,
    });
    expect(r2.players[LOCAL_PLAYER_ID].scratchOff.revealed).toEqual([
      true,
      false,
      true,
    ]);
    expect(r2.players[LOCAL_PLAYER_ID].cashCents).toBe(500);

    // Reveal final panel 1 -> resolves and credits 7500 cents ONCE
    const r1 = dispatch(r2, {
      type: 'SCRATCH_REVEAL',
      playerId: LOCAL_PLAYER_ID,
      panelIndex: 1,
    });
    expect(r1.players[LOCAL_PLAYER_ID].scratchOff.phase).toBe('resolved');
    expect(r1.players[LOCAL_PLAYER_ID].scratchOff.credited).toBe(true);
    expect(r1.players[LOCAL_PLAYER_ID].cashCents).toBe(8000);
    expect(r1.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(7000);
    expect(r1.tickets).toBe(111);
    expect(r1.quota).toBe(500);

    // Extra reveal after resolved is a no-op (no double-credit)
    expect(
      dispatch(r1, {
        type: 'SCRATCH_REVEAL',
        playerId: LOCAL_PLAYER_ID,
        panelIndex: 1,
      }),
    ).toBe(r1);

    // Reset after resolved works
    const reset = dispatch(r1, {
      type: 'SCRATCH_RESET',
      playerId: LOCAL_PLAYER_ID,
    });
    expect(reset.players[LOCAL_PLAYER_ID].scratchOff).toEqual(
      createInitialScratchOffState(),
    );
  });

  it('handles losing 0x ticket and insufficient cash', () => {
    const poor = makeShiftState(50);
    expect(
      dispatch(poor, {
        type: 'SCRATCH_BUY',
        playerId: LOCAL_PLAYER_ID,
        tierId: 'employee_appreciation',
      }),
    ).toBe(poor);

    const start = makeShiftState(200);
    // Roll 0.0 -> 0x loss
    let s = dispatch(
      start,
      {
        type: 'SCRATCH_BUY',
        playerId: LOCAL_PLAYER_ID,
        tierId: 'employee_appreciation',
      },
      () => 0.0,
    );
    expect(s.players[LOCAL_PLAYER_ID].scratchOff.multiplier).toBe(0);
    expect(s.players[LOCAL_PLAYER_ID].scratchOff.payoutCents).toBe(0);
    s = dispatch(s, {
      type: 'SCRATCH_REVEAL',
      playerId: LOCAL_PLAYER_ID,
      panelIndex: 0,
    });
    s = dispatch(s, {
      type: 'SCRATCH_REVEAL',
      playerId: LOCAL_PLAYER_ID,
      panelIndex: 1,
    });
    s = dispatch(s, {
      type: 'SCRATCH_REVEAL',
      playerId: LOCAL_PLAYER_ID,
      panelIndex: 2,
    });
    expect(s.players[LOCAL_PLAYER_ID].scratchOff.phase).toBe('resolved');
    expect(s.players[LOCAL_PLAYER_ID].cashCents).toBe(100);
    expect(s.players[LOCAL_PLAYER_ID].shiftStats.casinoNetCents).toBe(-100);
  });
});

describe('Engine integration for all 5 V2C-3A casino games', () => {
  it('resets all 5 sub-states on NEXT_SHIFT and START_RUN', () => {
    let s = makeShiftState(2000, 600, 500);
    s = dispatch(
      s,
      {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 1,
        betCents: 100,
      },
      () => 0.1,
    );
    s = dispatch(
      s,
      {
        type: 'PLINKO_DROP',
        playerId: LOCAL_PLAYER_ID,
        column: 2,
        betCents: 50,
      },
      () => 0.1,
    );
    s = dispatch(s, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(s.phase).toBe('report');

    s.players[LOCAL_PLAYER_ID].casinoWar.shoe = [card('5')];
    const next = dispatch(s, { type: 'NEXT_SHIFT' }, () => 0.5);
    const p = next.players[LOCAL_PLAYER_ID];
    expect(p.moneyWheel).toEqual(createInitialMoneyWheelState());
    expect(p.casinoWar.phase).toBe('betting');
    expect(p.casinoWar.playerCard).toBeNull();
    expect(p.casinoWar.shoe).toEqual([]);
    expect(p.plinko).toEqual(createInitialPlinkoState());
    expect(p.threeCardMonte).toEqual(createInitialThreeCardMonteState());
    expect(p.scratchOff).toEqual(createInitialScratchOffState());

    const fresh = dispatch(next, { type: 'START_RUN' }, () => 0.5);
    const fp = fresh.players[LOCAL_PLAYER_ID];
    expect(fp.moneyWheel).toEqual(createInitialMoneyWheelState());
    expect(fp.casinoWar.phase).toBe('betting');
    expect(fp.plinko).toEqual(createInitialPlinkoState());
    expect(fp.threeCardMonte).toEqual(createInitialThreeCardMonteState());
    expect(fp.scratchOff).toEqual(createInitialScratchOffState());
  });

  it('prevents bankruptcy while an active Monte/Scratch/War wager is unresolved and refunds on timer expiry', () => {
    const start = makeShiftState(100, 0, 500);

    // Monte picking with $0 remaining cash is NOT bankrupt
    const monteActive = dispatch(
      start,
      {
        type: 'MONTE_START',
        playerId: LOCAL_PLAYER_ID,
        betCents: 100,
      },
      () => 0.2,
    );
    expect(monteActive.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    expect(isBankrupt(monteActive, LOCAL_PLAYER_ID)).toBe(false);

    // Scratch-off scratching with $0 remaining cash is NOT bankrupt
    const scratchActive = dispatch(
      start,
      {
        type: 'SCRATCH_BUY',
        playerId: LOCAL_PLAYER_ID,
        tierId: 'employee_appreciation',
      },
      () => 0.5,
    );
    expect(scratchActive.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    expect(isBankrupt(scratchActive, LOCAL_PLAYER_ID)).toBe(false);

    // Timer expiring during active Monte refunds the wager before evaluating shift
    const withQuotaMet: GameState = { ...monteActive, tickets: 500 };
    const expired = dispatch(withQuotaMet, {
      type: 'TICK_TIMER',
      deltaSeconds: 999,
    });
    expect(expired.phase).toBe('report');
    // $1.00 refunded -> 50% carryover = $0.50 (50 cents)
    expect(expired.players[LOCAL_PLAYER_ID].cashCents).toBe(50);
  });
});

describe('V2C-3A canonical tables, edge cases & guards', () => {
  it('Money Wheel segment distribution is fixed and invalid tiers are rejected', () => {
    expect(MONEY_WHEEL_TIERS).toEqual([1, 2, 5, 10, 20, 40]);
    const counts: Record<number, number> = {};
    for (const seg of MONEY_WHEEL_SEGMENTS) {
      counts[seg] = (counts[seg] ?? 0) + 1;
    }
    expect(counts).toEqual({ 1: 11, 2: 7, 5: 3, 10: 1, 20: 1, 40: 1 });

    const start = makeShiftState(1000);
    expect(
      dispatch(start, {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 3 as never,
        betCents: 100,
      }),
    ).toBe(start);
    // rng() === 1 edge never indexes out of bounds
    const edge = dispatch(
      start,
      {
        type: 'MONEY_WHEEL_SPIN',
        playerId: LOCAL_PLAYER_ID,
        tier: 2,
        betCents: 100,
      },
      () => 1,
    );
    expect(edge.players[LOCAL_PLAYER_ID].moneyWheel.landedSegmentIndex).toBe(
      MONEY_WHEEL_SEGMENTS.length - 1,
    );
  });

  it('Plinko: every bucket is reachable and every path maps deterministically to bucketIndex', () => {
    const start = makeShiftState(100000);
    const reachable = new Set<number>();
    const maxPos2 = 2 * (PLINKO_BUCKETS.length - 1);
    for (let column = 0; column < PLINKO_COLUMNS; column++) {
      for (let mask = 0; mask < 1 << PLINKO_ROWS; mask++) {
        const rolls: number[] = [];
        for (let r = 0; r < PLINKO_ROWS; r++) {
          rolls.push((mask >> r) & 1 ? 0.9 : 0.1);
        }
        const s = dispatch(
          start,
          { type: 'PLINKO_DROP', playerId: LOCAL_PLAYER_ID, column, betCents: 50 },
          sequenceRng(rolls),
        );
        const p = s.players[LOCAL_PLAYER_ID].plinko;
        expect(p.path).toHaveLength(PLINKO_ROWS);
        // Independently replay path in half-bucket units from column start.
        let pos2 = plinkoStartPosition(column);
        for (const d of p.path) {
          pos2 += d === 'R' ? 1 : -1;
          expect(pos2).toBeGreaterThanOrEqual(0);
          expect(pos2).toBeLessThanOrEqual(maxPos2);
        }
        expect(pos2 % 2).toBe(0);
        expect(p.bucketIndex).toBe(pos2 / 2);
        expect(p.multiplier).toBe(PLINKO_BUCKETS[p.bucketIndex!]);
        reachable.add(p.bucketIndex!);
      }
    }
    expect([...reachable].sort((a, b) => a - b)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it('Casino War: bet blocked during tie; surrender/war outside tie are no-ops; tie with $0 left is not bankrupt', () => {
    const base = makeShiftState(100, 0, 500);
    const start: GameState = {
      ...base,
      players: {
        ...base.players,
        [LOCAL_PLAYER_ID]: {
          ...base.players[LOCAL_PLAYER_ID],
          casinoWar: {
            ...createInitialCasinoWarState(),
            shoe: [card('5'), card('5', 'hearts')],
          },
        },
      },
    };
    expect(
      dispatch(start, { type: 'CASINO_WAR_SURRENDER', playerId: LOCAL_PLAYER_ID }),
    ).toBe(start);
    expect(
      dispatch(start, { type: 'CASINO_WAR_GO_TO_WAR', playerId: LOCAL_PLAYER_ID }),
    ).toBe(start);
    expect(
      dispatch(start, {
        type: 'CASINO_WAR_BET',
        playerId: LOCAL_PLAYER_ID,
        betCents: 50,
      }),
    ).toBe(start);

    const tied = dispatch(start, {
      type: 'CASINO_WAR_BET',
      playerId: LOCAL_PLAYER_ID,
      betCents: 100,
    });
    expect(tied.players[LOCAL_PLAYER_ID].casinoWar.phase).toBe('tie');
    expect(tied.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    expect(isBankrupt(tied, LOCAL_PLAYER_ID)).toBe(false);
    expect(
      dispatch(tied, {
        type: 'CASINO_WAR_BET',
        playerId: LOCAL_PLAYER_ID,
        betCents: 100,
      }),
    ).toBe(tied);
  });

  it('Casino War: timer expiry during tie refunds the original bet', () => {
    const base = makeShiftState(1000, 500, 500);
    const start: GameState = {
      ...base,
      players: {
        ...base.players,
        [LOCAL_PLAYER_ID]: {
          ...base.players[LOCAL_PLAYER_ID],
          casinoWar: {
            ...createInitialCasinoWarState(),
            shoe: [card('Q'), card('Q', 'hearts')],
          },
        },
      },
    };
    const tied = dispatch(start, {
      type: 'CASINO_WAR_BET',
      playerId: LOCAL_PLAYER_ID,
      betCents: 200,
    });
    expect(tied.players[LOCAL_PLAYER_ID].cashCents).toBe(800);
    const expired = dispatch(tied, { type: 'TICK_TIMER', deltaSeconds: 9999 });
    expect(expired.phase).toBe('report');
    // 1000 refunded -> 50% carryover
    expect(expired.players[LOCAL_PLAYER_ID].cashCents).toBe(500);
  });

  it('Three-Card Monte: rejects invalid bets/cups and pick outside picking phase', () => {
    const start = makeShiftState(1000);
    expect(
      dispatch(start, { type: 'MONTE_PICK', playerId: LOCAL_PLAYER_ID, cupIndex: 0 }),
    ).toBe(start);
    expect(
      dispatch(start, { type: 'MONTE_START', playerId: LOCAL_PLAYER_ID, betCents: 50 }),
    ).toBe(start);
    expect(
      dispatch(start, { type: 'MONTE_START', playerId: LOCAL_PLAYER_ID, betCents: 2000 }),
    ).toBe(start);
    const started = dispatch(
      start,
      { type: 'MONTE_START', playerId: LOCAL_PLAYER_ID, betCents: 100 },
      () => 0.5,
    );
    expect(
      dispatch(started, {
        type: 'MONTE_PICK',
        playerId: LOCAL_PLAYER_ID,
        cupIndex: 3 as never,
      }),
    ).toBe(started);
  });

  it('Scratch-Off: tier table, invalid tier/panel no-ops, and timer expiry auto-credits the predetermined prize', () => {
    expect(SCRATCH_TIERS.map((t) => t.id)).toEqual([
      'employee_appreciation',
      'tax_refund',
      'executive_bonus',
    ]);
    expect(SCRATCH_TIERS.map((t) => t.name)).toEqual([
      'Employee Appreciation',
      'Tax Refund',
      'Executive Bonus',
    ]);
    const mults = SCRATCH_PAYOUT_TABLE.map((e) => e.multiplier);
    expect(Math.min(...mults)).toBe(0);
    expect(Math.max(...mults)).toBe(15);

    const start = makeShiftState(1000, 500, 500);
    expect(
      dispatch(start, {
        type: 'SCRATCH_BUY',
        playerId: LOCAL_PLAYER_ID,
        tierId: 'bogus' as never,
      }),
    ).toBe(start);
    expect(
      dispatch(start, {
        type: 'SCRATCH_REVEAL',
        playerId: LOCAL_PLAYER_ID,
        panelIndex: 0,
      }),
    ).toBe(start);

    const bought = dispatch(
      start,
      { type: 'SCRATCH_BUY', playerId: LOCAL_PLAYER_ID, tierId: 'executive_bonus' },
      () => 0.999,
    );
    expect(
      dispatch(bought, {
        type: 'SCRATCH_REVEAL',
        playerId: LOCAL_PLAYER_ID,
        panelIndex: 3 as never,
      }),
    ).toBe(bought);
    expect(bought.players[LOCAL_PLAYER_ID].scratchOff.panels).toHaveLength(3);

    const expired = dispatch(bought, { type: 'TICK_TIMER', deltaSeconds: 9999 });
    expect(expired.phase).toBe('report');
    // 500 + 7500 prize = 8000 -> 50% carryover = 4000
    expect(expired.players[LOCAL_PLAYER_ID].cashCents).toBe(4000);
  });

  it('Tax Refund $2 ticket pays roundHalfDollar(cost * multiplier) for every table entry', () => {
    const start = makeShiftState(1000);
    const totalWeight = SCRATCH_PAYOUT_TABLE.reduce((s, e) => s + e.weight, 0);
    let cum = 0;
    for (const entry of SCRATCH_PAYOUT_TABLE) {
      const roll = (cum + entry.weight / 2) / totalWeight;
      cum += entry.weight;
      const s = dispatch(
        start,
        { type: 'SCRATCH_BUY', playerId: LOCAL_PLAYER_ID, tierId: 'tax_refund' },
        () => roll,
      );
      const so = s.players[LOCAL_PLAYER_ID].scratchOff;
      expect(so.multiplier).toBe(entry.multiplier);
      expect(so.payoutCents).toBe(Math.round((200 * entry.multiplier) / 50) * 50);
      expect(so.payoutCents % 50).toBe(0);
    }
  });
});

describe('CLOCK_OUT settles open V2C-3A wagers', () => {
  it('auto-credits an unscratched ticket and refunds a Monte stake before evaluating the shift', () => {
    const start = makeShiftState(1000, 500, 500);
    let s = dispatch(
      start,
      { type: 'SCRATCH_BUY', playerId: LOCAL_PLAYER_ID, tierId: 'executive_bonus' },
      () => 0.999,
    );
    s = dispatch(
      s,
      { type: 'MONTE_START', playerId: LOCAL_PLAYER_ID, betCents: 200 },
      () => 0.5,
    );
    expect(s.players[LOCAL_PLAYER_ID].cashCents).toBe(300);
    const out = dispatch(s, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(out.phase).toBe('report');
    // 300 + 200 refund + 7500 prize = 8000 -> 50% carryover = 4000
    expect(out.players[LOCAL_PLAYER_ID].cashCents).toBe(4000);
    expect(out.players[LOCAL_PLAYER_ID].scratchOff.credited).toBe(true);
    expect(out.players[LOCAL_PLAYER_ID].threeCardMonte.phase).toBe('betting');
  });
});

it('rejects affordable off-menu wagers', () => {
  const start = makeShiftState();
  const playerId = LOCAL_PLAYER_ID;
  for (const betCents of [150, 1000]) {
    expect(dispatch(start, { type: 'MONEY_WHEEL_SPIN', playerId, tier: 1, betCents })).toBe(start);
    expect(dispatch(start, { type: 'PLINKO_DROP', playerId, column: 2, betCents })).toBe(start);
    expect(dispatch(start, { type: 'MONTE_START', playerId, betCents })).toBe(start);
  }
});

it('keeps unrelated spending and gambling counters unchanged', () => {
  const start = makeShiftState();
  const playerId = LOCAL_PLAYER_ID;
  const betCents = 100;
  for (const action of [
    { type: 'MONEY_WHEEL_SPIN', playerId, tier: 1, betCents },
    { type: 'CASINO_WAR_BET', playerId, betCents },
    { type: 'PLINKO_DROP', playerId, column: 2, betCents },
    { type: 'MONTE_START', playerId, betCents },
    { type: 'SCRATCH_BUY', playerId, tierId: 'tax_refund' },
  ] as const) {
    const result = dispatch(start, action, () => 0.2);
    expect(result).not.toBe(start);
    expect(result.totalCashGambledCents).toBe(start.totalCashGambledCents);
    expect(result.players[playerId].shiftStats.cashSpentCents).toBe(start.players[playerId].shiftStats.cashSpentCents);
  }
});

it('balances each Plinko column after rounding every possible payout', () => {
  const start = makeShiftState();
  const paths = 1 << PLINKO_ROWS;
  for (const betCents of PLINKO_BETS) {
    const expected = betCents === 50
      ? [0.71875, 0.8203125, 0.9375, 0.8203125, 0.71875]
      : [0.484375, 0.6015625, 0.732421875, 0.6015625, 0.484375];
    for (let column = 0; column < PLINKO_COLUMNS; column++) {
      let total = 0;
      for (let mask = 0; mask < paths; mask++) {
        let row = 0;
        const result = dispatch(start,
          { type: 'PLINKO_DROP', playerId: LOCAL_PLAYER_ID, column, betCents },
          () => (mask >> row++) & 1 ? 0.75 : 0.25,
        );
        total += result.players[LOCAL_PLAYER_ID].plinko.payoutCents;
      }
      expect(total / (paths * betCents)).toBe(expected[column]);
    }
  }
});
