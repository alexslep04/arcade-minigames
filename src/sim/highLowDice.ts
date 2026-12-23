import { HIGH_LOW_DICE_CONFIG } from './config';
import type {
  DiceBetTarget,
  GameState,
  HighLowDiceState,
  PlayerId,
  Rng,
} from './types';

export function createInitialHighLowDiceState(): HighLowDiceState {
  return {
    phase: 'betting',
    betTarget: null,
    betCents: 0,
    dice: null,
    total: null,
    won: null,
    payoutCents: 0,
  };
}

function rollDie(rng: Rng): number {
  return Math.min(6, Math.max(1, Math.floor(rng() * 6) + 1));
}

export function resolveHighLowDiceRoll(
  state: GameState,
  playerId: PlayerId,
  target: DiceBetTarget,
  betCents: number,
  rng: Rng = Math.random,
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
  if (target !== 'under_7' && target !== 'over_7' && target !== 'exact_7') {
    return state;
  }
  if (
    !Number.isInteger(betCents) ||
    betCents < HIGH_LOW_DICE_CONFIG.minBetCents ||
    betCents % 50 !== 0 ||
    betCents > player.cashCents
  ) {
    return state;
  }

  const d1 = rollDie(rng);
  const d2 = rollDie(rng);
  const total = d1 + d2;

  let won = false;
  let payoutCents = 0;

  if (target === 'under_7' && total < 7) {
    won = true;
    payoutCents = betCents * 2; // 1:1 profit + stake
  } else if (target === 'over_7' && total > 7) {
    won = true;
    payoutCents = betCents * 2; // 1:1 profit + stake
  } else if (target === 'exact_7' && total === 7) {
    won = true;
    payoutCents = betCents * 5; // 4:1 profit + stake
  }

  const netDeltaCents = payoutCents - betCents;

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + betCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - betCents + payoutCents,
        highLowDice: {
          phase: 'resolved',
          betTarget: target,
          betCents,
          dice: [d1, d2],
          total,
          won,
          payoutCents,
        },
        shiftStats: {
          ...player.shiftStats,
          cashSpentCents: player.shiftStats.cashSpentCents + betCents,
          casinoNetCents: player.shiftStats.casinoNetCents + netDeltaCents,
        },
      },
    },
  };
}

export function resetHighLowDiceTable(
  state: GameState,
  playerId: PlayerId,
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        highLowDice: createInitialHighLowDiceState(),
      },
    },
  };
}
