import { ROULETTE_CONFIG } from './config';
import type {
  GameState,
  PlayerId,
  RouletteBet,
  RouletteBetType,
  RouletteState,
} from './types';

/**
 * Standard single-zero European roulette wheel pocket sequence (37 pockets, clockwise).
 */
export const EUROPEAN_WHEEL_ORDER: readonly number[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24,
  16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

export const RED_NUMBERS: ReadonlySet<number> = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export function getRouletteColor(n: number): 'green' | 'red' | 'black' {
  if (n === 0) {
    return 'green';
  }
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

export function createInitialRouletteState(): RouletteState {
  return {
    pendingBets: [],
    lastWinningNumber: null,
    lastWinningColor: null,
    lastPayoutCents: 0,
    lastTotalWageredCents: 0,
  };
}

export function evaluateRouletteBetPayout(
  bet: RouletteBet,
  winningNumber: number,
): number {
  if (
    !Number.isInteger(winningNumber) ||
    winningNumber < 0 ||
    winningNumber > 36 ||
    bet.amountCents <= 0
  ) {
    return 0;
  }

  if (bet.betType === 'straight') {
    return bet.straightNumber === winningNumber ? bet.amountCents * 36 : 0;
  }

  if (winningNumber === 0) {
    return 0;
  }

  switch (bet.betType) {
    case 'red':
      return RED_NUMBERS.has(winningNumber) ? bet.amountCents * 2 : 0;
    case 'black':
      return !RED_NUMBERS.has(winningNumber) ? bet.amountCents * 2 : 0;
    case 'odd':
      return winningNumber % 2 === 1 ? bet.amountCents * 2 : 0;
    case 'even':
      return winningNumber % 2 === 0 ? bet.amountCents * 2 : 0;
    case 'low':
      return winningNumber >= 1 && winningNumber <= 18 ? bet.amountCents * 2 : 0;
    case 'high':
      return winningNumber >= 19 && winningNumber <= 36
        ? bet.amountCents * 2
        : 0;
    case 'dozen_1':
      return winningNumber >= 1 && winningNumber <= 12 ? bet.amountCents * 3 : 0;
    case 'dozen_2':
      return winningNumber >= 13 && winningNumber <= 24
        ? bet.amountCents * 3
        : 0;
    case 'dozen_3':
      return winningNumber >= 25 && winningNumber <= 36
        ? bet.amountCents * 3
        : 0;
    default:
      return 0;
  }
}

export function placeRouletteBet(
  state: GameState,
  playerId: PlayerId,
  betType: RouletteBetType,
  amountCents: number,
  straightNumber?: number,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase === 'player_turn'
  ) {
    return state;
  }
  if (
    !Number.isInteger(amountCents) ||
    amountCents < ROULETTE_CONFIG.minBetCents ||
    amountCents % 50 !== 0 ||
    amountCents > player.cashCents
  ) {
    return state;
  }
  if (betType === 'straight') {
    if (
      straightNumber === undefined ||
      !Number.isInteger(straightNumber) ||
      straightNumber < 0 ||
      straightNumber > 36
    ) {
      return state;
    }
  }

  const betIndex = player.roulette.pendingBets.length + 1;
  const id =
    betType === 'straight'
      ? `rbet-${state.shift}-${player.shiftStats.rouletteSpins}-${betIndex}-straight-${straightNumber}`
      : `rbet-${state.shift}-${player.shiftStats.rouletteSpins}-${betIndex}-${betType}`;

  const bet: RouletteBet =
    betType === 'straight'
      ? { id, betType, straightNumber, amountCents }
      : { id, betType, amountCents };

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - amountCents,
        roulette: {
          ...player.roulette,
          pendingBets: [...player.roulette.pendingBets, bet],
        },
      },
    },
  };
}

export function clearRouletteBets(
  state: GameState,
  playerId: PlayerId,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (!player || player.roulette.pendingBets.length === 0) {
    return state;
  }

  const refundCents = player.roulette.pendingBets.reduce(
    (sum, bet) => sum + bet.amountCents,
    0,
  );

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents + refundCents,
        roulette: {
          ...player.roulette,
          pendingBets: [],
        },
      },
    },
  };
}

export function spinRoulette(
  state: GameState,
  playerId: PlayerId,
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
    player.roulette.pendingBets.length === 0
  ) {
    return state;
  }

  const winningNumber = Math.min(36, Math.max(0, Math.floor(rng() * 37)));
  const winningColor = getRouletteColor(winningNumber);

  const totalWageredCents = player.roulette.pendingBets.reduce(
    (sum, bet) => sum + bet.amountCents,
    0,
  );
  const totalPayoutCents = player.roulette.pendingBets.reduce(
    (sum, bet) => sum + evaluateRouletteBetPayout(bet, winningNumber),
    0,
  );
  const netDeltaCents = totalPayoutCents - totalWageredCents;

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + totalWageredCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents + totalPayoutCents,
        roulette: {
          pendingBets: [],
          lastWinningNumber: winningNumber,
          lastWinningColor: winningColor,
          lastPayoutCents: totalPayoutCents,
          lastTotalWageredCents: totalWageredCents,
        },
        shiftStats: {
          ...player.shiftStats,
          cashSpentCents: player.shiftStats.cashSpentCents + totalWageredCents,
          rouletteSpins: player.shiftStats.rouletteSpins + 1,
          rouletteNetCents: player.shiftStats.rouletteNetCents + netDeltaCents,
          casinoNetCents: player.shiftStats.casinoNetCents + netDeltaCents,
        },
      },
    },
  };
}
