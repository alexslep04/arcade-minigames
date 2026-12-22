import { SLOTS_CONFIG } from './config';
import type { GameState, PlayerId, SlotSymbol } from './types';

export interface SlotReelWeight {
  symbol: SlotSymbol;
  weight: number;
}

export const SLOT_REEL_WEIGHTS: readonly SlotReelWeight[] = [
  { symbol: 'cherry', weight: 40 },
  { symbol: 'lemon', weight: 20 },
  { symbol: 'bell', weight: 15 },
  { symbol: 'star', weight: 10 },
  { symbol: 'seven', weight: 8 },
  { symbol: 'ticket_trap', weight: 7 },
] as const;

const TOTAL_REEL_WEIGHT = SLOT_REEL_WEIGHTS.reduce(
  (sum, entry) => sum + entry.weight,
  0,
);

export function rollSlotSymbol(rng: () => number = Math.random): SlotSymbol {
  const sample = Math.min(0.9999999999, Math.max(0, rng()));
  let roll = sample * TOTAL_REEL_WEIGHT;
  for (const entry of SLOT_REEL_WEIGHTS) {
    roll -= entry.weight;
    if (roll < 0) {
      return entry.symbol;
    }
  }
  return SLOT_REEL_WEIGHTS[SLOT_REEL_WEIGHTS.length - 1].symbol;
}

export function evaluateSlotsPayout(
  reels: [SlotSymbol, SlotSymbol, SlotSymbol],
  betCents: number,
): { payoutCents: number; label: string } {
  const [r0, r1, r2] = reels;

  if (r0 === r1 && r1 === r2) {
    switch (r0) {
      case 'seven':
        return { payoutCents: betCents * 15, label: 'TRIPLE SEVENS! 15x' };
      case 'star':
        return { payoutCents: betCents * 8, label: 'TRIPLE STARS! 8x' };
      case 'bell':
        return { payoutCents: betCents * 5, label: 'TRIPLE BELLS! 5x' };
      case 'lemon':
        return { payoutCents: betCents * 3, label: 'TRIPLE LEMONS! 3x' };
      case 'cherry':
        return { payoutCents: betCents * 2, label: 'TRIPLE CHERRIES! 2x' };
      case 'ticket_trap':
        return {
          payoutCents: 0,
          label: 'TICKET TRAP! Management Keeps Your Cash',
        };
    }
  }

  let cherryCount = 0;
  for (const symbol of reels) {
    if (symbol === 'cherry') {
      cherryCount += 1;
    }
  }
  if (cherryCount === 2) {
    return { payoutCents: betCents, label: 'DOUBLE CHERRY — Bet Back' };
  }

  return { payoutCents: 0, label: 'No Match' };
}

export function spinSlots(
  state: GameState,
  playerId: PlayerId,
  betCents: number,
  rng: () => number = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase === 'player_turn' ||
    player.roulette.pendingBets.length > 0
  ) {
    return state;
  }
  if (
    !Number.isInteger(betCents) ||
    !SLOTS_CONFIG.betPresetsCents.includes(betCents) ||
    betCents > player.cashCents
  ) {
    return state;
  }

  const reels: [SlotSymbol, SlotSymbol, SlotSymbol] = [
    rollSlotSymbol(rng),
    rollSlotSymbol(rng),
    rollSlotSymbol(rng),
  ];
  const { payoutCents, label } = evaluateSlotsPayout(reels, betCents);
  const netDeltaCents = payoutCents - betCents;

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + betCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - betCents + payoutCents,
        lastSlotsResult: {
          reels,
          betCents,
          payoutCents,
          label,
        },
        shiftStats: {
          ...player.shiftStats,
          cashSpentCents: player.shiftStats.cashSpentCents + betCents,
          slotsSpins: player.shiftStats.slotsSpins + 1,
          slotsNetCents: player.shiftStats.slotsNetCents + netDeltaCents,
          casinoNetCents: player.shiftStats.casinoNetCents + netDeltaCents,
        },
      },
    },
  };
}
