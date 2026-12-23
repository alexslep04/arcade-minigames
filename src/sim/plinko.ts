import { PLINKO_BETS, PLINKO_BUCKETS, PLINKO_COLUMNS, PLINKO_ROWS } from './config';
import type { GameState, PlayerId, PlinkoDirection, PlinkoState, Rng } from './types';

export { PLINKO_BETS, PLINKO_BUCKETS, PLINKO_COLUMNS, PLINKO_ROWS };

export const PLINKO_MIN_BET_CENTS = Math.min(...PLINKO_BETS);

function roundHalfDollar(cents: number): number {
  return Math.round(cents / 50) * 50;
}

export function createInitialPlinkoState(): PlinkoState {
  return {
    phase: 'betting',
    column: null,
    betCents: 0,
    path: [],
    bucketIndex: null,
    multiplier: null,
    payoutCents: 0,
  };
}

/**
 * Board geometry in half-bucket units: positions 0..2*(buckets-1), where an
 * even position 2k sits directly above bucket k. Column c drops from position
 * 4c+2 (above bucket 2c+1). Each peg row moves the chip one half-bucket L/R;
 * at a side wall the chip deterministically bounces inward. With 10 rows the
 * final position is always even, so bucketIndex = finalPosition / 2.
 */
export function plinkoStartPosition(column: number): number {
  return 4 * column + 2;
}

export function rollPlinkoPath(
  column: number,
  rng: Rng = Math.random,
): { path: PlinkoDirection[]; bucketIndex: number } {
  const maxPos = 2 * (PLINKO_BUCKETS.length - 1);
  let pos = plinkoStartPosition(column);
  const path: PlinkoDirection[] = [];
  for (let row = 0; row < PLINKO_ROWS; row++) {
    let dir: PlinkoDirection = rng() < 0.5 ? 'L' : 'R';
    if (dir === 'L' && pos <= 0) {
      dir = 'R';
    } else if (dir === 'R' && pos >= maxPos) {
      dir = 'L';
    }
    pos += dir === 'R' ? 1 : -1;
    path.push(dir);
  }
  return { path, bucketIndex: pos / 2 };
}

export function dropPlinko(
  state: GameState,
  playerId: PlayerId,
  column: number,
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
  if (!Number.isInteger(column) || column < 0 || column >= PLINKO_COLUMNS) {
    return state;
  }
  if (
    !Number.isInteger(betCents) ||
    betCents < PLINKO_MIN_BET_CENTS ||
    betCents % 50 !== 0 ||
    betCents > player.cashCents
  ) {
    return state;
  }

  const { path, bucketIndex } = rollPlinkoPath(column, rng);
  const multiplier = PLINKO_BUCKETS[bucketIndex];
  const payoutCents = roundHalfDollar(betCents * multiplier);
  const netDeltaCents = payoutCents - betCents;

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + betCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - betCents + payoutCents,
        plinko: {
          phase: 'resolved',
          column,
          betCents,
          path,
          bucketIndex,
          multiplier,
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

export function resetPlinko(state: GameState, playerId: PlayerId): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: { ...player, plinko: createInitialPlinkoState() },
    },
  };
}
