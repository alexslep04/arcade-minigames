import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID, SLOTS_CONFIG } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import {
  evaluateSlotsPayout,
  SLOT_REEL_WEIGHTS,
  spinSlots,
} from '../../src/sim/slots';
import type { GameState, SlotSymbol } from '../../src/sim/types';
import { withCash } from './testHelpers';

function createShiftState(overrides?: {
  cashCents?: number;
  tickets?: number;
}): GameState {
  let state = createInitialState();
  state = dispatch(state, { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
  const player = state.players[LOCAL_PLAYER_ID];
  return {
    ...state,
    tickets: overrides?.tickets ?? state.tickets,
    players: {
      ...state.players,
      [LOCAL_PLAYER_ID]: {
        ...player,
        cashCents: overrides?.cashCents ?? player.cashCents,
      },
    },
  };
}

/**
 * Returns an rng value in [0, 1) that maps deterministically to `target`
 * under SLOT_REEL_WEIGHTS.
 */
function rngValueForSymbol(target: SlotSymbol): number {
  const totalWeight = SLOT_REEL_WEIGHTS.reduce((sum, e) => sum + e.weight, 0);
  let cumulative = 0;
  for (const entry of SLOT_REEL_WEIGHTS) {
    if (entry.symbol === target) {
      return (cumulative + entry.weight / 2) / totalWeight;
    }
    cumulative += entry.weight;
  }
  throw new Error(`Unknown slot symbol: ${target}`);
}

function makeReelRng(reels: [SlotSymbol, SlotSymbol, SlotSymbol]): () => number {
  const values = reels.map(rngValueForSymbol);
  let i = 0;
  return () => values[i++ % values.length];
}

describe('evaluateSlotsPayout', () => {
  it('pays exact multipliers and labels for every 3-of-a-kind symbol', () => {
    expect(evaluateSlotsPayout(['seven', 'seven', 'seven'], 100)).toEqual({
      payoutCents: 1500,
      label: 'TRIPLE SEVENS! 15x',
    });
    expect(evaluateSlotsPayout(['star', 'star', 'star'], 100)).toEqual({
      payoutCents: 800,
      label: 'TRIPLE STARS! 8x',
    });
    expect(evaluateSlotsPayout(['bell', 'bell', 'bell'], 100)).toEqual({
      payoutCents: 500,
      label: 'TRIPLE BELLS! 5x',
    });
    expect(evaluateSlotsPayout(['lemon', 'lemon', 'lemon'], 100)).toEqual({
      payoutCents: 300,
      label: 'TRIPLE LEMONS! 3x',
    });
    expect(evaluateSlotsPayout(['cherry', 'cherry', 'cherry'], 100)).toEqual({
      payoutCents: 200,
      label: 'TRIPLE CHERRIES! 2x',
    });
    expect(
      evaluateSlotsPayout(['ticket_trap', 'ticket_trap', 'ticket_trap'], 100),
    ).toEqual({
      payoutCents: 0,
      label: 'TICKET TRAP! Management Keeps Your Cash',
    });
  });

  it('pays 1x bet back for exactly two cherries in any positions', () => {
    const combos: [SlotSymbol, SlotSymbol, SlotSymbol][] = [
      ['cherry', 'cherry', 'lemon'],
      ['cherry', 'ticket_trap', 'cherry'],
      ['seven', 'cherry', 'cherry'],
    ];
    for (const reels of combos) {
      expect(evaluateSlotsPayout(reels, 200)).toEqual({
        payoutCents: 200,
        label: 'DOUBLE CHERRY — Bet Back',
      });
    }
  });

  it('pays 0 with No Match for non-winning combinations', () => {
    const losses: [SlotSymbol, SlotSymbol, SlotSymbol][] = [
      ['cherry', 'lemon', 'bell'],
      ['seven', 'seven', 'star'],
      ['ticket_trap', 'ticket_trap', 'lemon'],
      ['bell', 'star', 'seven'],
    ];
    for (const reels of losses) {
      expect(evaluateSlotsPayout(reels, 100)).toEqual({
        payoutCents: 0,
        label: 'No Match',
      });
    }
  });
});

describe('spinSlots & SLOTS_SPIN', () => {
  it('awards 15x cash on triple sevens, updates casino stats, and never modifies tickets', () => {
    const start = createShiftState({ cashCents: 1000, tickets: 420 });
    const next = dispatch(
      start,
      { type: 'SLOTS_SPIN', playerId: LOCAL_PLAYER_ID, amountCents: 100 },
      makeReelRng(['seven', 'seven', 'seven']),
    );

    const p = next.players[LOCAL_PLAYER_ID];
    expect(p.cashCents).toBe(2400); // 1000 - 100 + 1500
    expect(p.lastSlotsResult).toEqual({
      reels: ['seven', 'seven', 'seven'],
      betCents: 100,
      payoutCents: 1500,
      label: 'TRIPLE SEVENS! 15x',
    });
    expect(p.shiftStats.slotsSpins).toBe(1);
    expect(p.shiftStats.slotsNetCents).toBe(1400);
    expect(p.shiftStats.casinoNetCents).toBe(1400);
    expect(p.shiftStats.cashSpentCents).toBe(100);
    expect(next.totalCashGambledCents).toBe(100);
    expect(next.tickets).toBe(420);
    expect(start.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
  });

  it('handles 2-cherry push (net 0) and ticket_trap loss (-bet) accurately', () => {
    const start = createShiftState({ cashCents: 500, tickets: 111 });

    const pushState = spinSlots(
      start,
      LOCAL_PLAYER_ID,
      200,
      makeReelRng(['cherry', 'bell', 'cherry']),
    );
    const pPush = pushState.players[LOCAL_PLAYER_ID];
    expect(pPush.cashCents).toBe(500);
    expect(pPush.lastSlotsResult).toEqual({
      reels: ['cherry', 'bell', 'cherry'],
      betCents: 200,
      payoutCents: 200,
      label: 'DOUBLE CHERRY — Bet Back',
    });
    expect(pPush.shiftStats.slotsSpins).toBe(1);
    expect(pPush.shiftStats.slotsNetCents).toBe(0);
    expect(pPush.shiftStats.casinoNetCents).toBe(0);
    expect(pPush.shiftStats.cashSpentCents).toBe(200);
    expect(pushState.totalCashGambledCents).toBe(200);
    expect(pushState.tickets).toBe(111);

    const trapState = spinSlots(
      pushState,
      LOCAL_PLAYER_ID,
      50,
      makeReelRng(['ticket_trap', 'ticket_trap', 'ticket_trap']),
    );
    const pTrap = trapState.players[LOCAL_PLAYER_ID];
    expect(pTrap.cashCents).toBe(450);
    expect(pTrap.lastSlotsResult).toEqual({
      reels: ['ticket_trap', 'ticket_trap', 'ticket_trap'],
      betCents: 50,
      payoutCents: 0,
      label: 'TICKET TRAP! Management Keeps Your Cash',
    });
    expect(pTrap.shiftStats.slotsSpins).toBe(2);
    expect(pTrap.shiftStats.slotsNetCents).toBe(-50);
    expect(pTrap.shiftStats.casinoNetCents).toBe(-50);
    expect(pTrap.shiftStats.cashSpentCents).toBe(250);
    expect(trapState.totalCashGambledCents).toBe(250);
    expect(trapState.tickets).toBe(111);
  });

  it('accepts all configured bet presets and rejects invalid amounts or insufficient cash', () => {
    for (const preset of SLOTS_CONFIG.betPresetsCents) {
      const start = createShiftState({ cashCents: preset });
      const spun = spinSlots(
        start,
        LOCAL_PLAYER_ID,
        preset,
        makeReelRng(['lemon', 'bell', 'star']),
      );
      expect(spun.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
      expect(spun.players[LOCAL_PLAYER_ID].lastSlotsResult?.betCents).toBe(preset);
    }

    const rich = createShiftState({ cashCents: 1000 });
    for (const badBet of [0, -50, 25, 75, 150, 300, 500, NaN]) {
      expect(spinSlots(rich, LOCAL_PLAYER_ID, badBet)).toBe(rich);
    }

    const broke = createShiftState({ cashCents: 50 });
    expect(spinSlots(broke, LOCAL_PLAYER_ID, 100)).toBe(broke);
  });

  it('rejects spins outside shift or while activeMachine, blackjack turn, or roulette bets are active', () => {
    const preShift = withCash(createInitialState(), 1000);
    expect(spinSlots(preShift, LOCAL_PLAYER_ID, 50)).toBe(preShift);

    const shift = createShiftState({ cashCents: 500 });

    const onMachine = dispatch(shift, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(spinSlots(onMachine, LOCAL_PLAYER_ID, 50)).toBe(onMachine);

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
    expect(spinSlots(inBlackjack, LOCAL_PLAYER_ID, 50)).toBe(inBlackjack);

    const withRouletteBet = dispatch(shift, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'red',
      amountCents: 100,
    });
    expect(spinSlots(withRouletteBet, LOCAL_PLAYER_ID, 50)).toBe(withRouletteBet);
  });
});
