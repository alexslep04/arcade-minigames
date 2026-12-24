import {
  MONTE_BETS,
  MONTE_CUPS,
  MONTE_PAYOUT_MULTIPLIER,
  MONTE_SWAP_COUNT,
  MONTE_SWAP_END_SECONDS,
  MONTE_SWAP_START_SECONDS,
} from './config';
import type {
  GameState,
  MonteCup,
  PlayerId,
  PlayerState,
  Rng,
  ThreeCardMonteState,
} from './types';

export {
  MONTE_BETS,
  MONTE_CUPS,
  MONTE_PAYOUT_MULTIPLIER,
  MONTE_SWAP_COUNT,
  MONTE_SWAP_END_SECONDS,
  MONTE_SWAP_START_SECONDS,
};

export const MONTE_MIN_BET_CENTS = Math.min(...MONTE_BETS);

const SWAP_PAIRS: readonly [MonteCup, MonteCup][] = [
  [0, 1],
  [0, 2],
  [1, 2],
];

function roundHalfDollar(cents: number): number {
  return Math.round(cents / 50) * 50;
}

export function montePayoutCents(betCents: number): number {
  return roundHalfDollar(betCents * MONTE_PAYOUT_MULTIPLIER);
}

function pickIndex(rng: Rng, n: number): number {
  return Math.max(0, Math.min(n - 1, Math.floor(rng() * n)));
}

function isMonteCup(value: unknown): value is MonteCup {
  return value === 0 || value === 1 || value === 2;
}

export function createInitialThreeCardMonteState(): ThreeCardMonteState {
  return {
    phase: 'betting',
    betCents: 0,
    initialCup: null,
    swaps: [],
    winningCup: null,
    pickedCup: null,
    won: null,
    payoutCents: 0,
  };
}

/** Seconds each swap animates for, ramping linearly faster across the shuffle. */
export function monteSwapDurations(count: number = MONTE_SWAP_COUNT): number[] {
  return Array.from(
    { length: count },
    (_, i) =>
      MONTE_SWAP_START_SECONDS +
      (MONTE_SWAP_END_SECONDS - MONTE_SWAP_START_SECONDS) *
        (count === 1 ? 0 : i / (count - 1)),
  );
}

/** Follows the token from `initialCup` through every swap. */
export function trackMonteToken(
  initialCup: MonteCup,
  swaps: readonly [MonteCup, MonteCup][],
): MonteCup {
  let cup = initialCup;
  for (const [a, b] of swaps) {
    if (cup === a) {
      cup = b;
    } else if (cup === b) {
      cup = a;
    }
  }
  return cup;
}

function withPlayer(state: GameState, player: PlayerState): GameState {
  return { ...state, players: { ...state.players, [player.id]: player } };
}

export function startThreeCardMonte(
  state: GameState,
  playerId: PlayerId,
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
    player.roulette.pendingBets.length > 0 ||
    player.threeCardMonte.phase === 'picking'
  ) {
    return state;
  }
  if (
    !MONTE_BETS.includes(betCents) ||
    betCents > player.cashCents
  ) {
    return state;
  }

  const initialCup = pickIndex(rng, MONTE_CUPS) as MonteCup;
  const swaps: [MonteCup, MonteCup][] = [];
  for (let i = 0; i < MONTE_SWAP_COUNT; i++) {
    const [a, b] = SWAP_PAIRS[pickIndex(rng, SWAP_PAIRS.length)];
    swaps.push([a, b]);
  }
  const winningCup = trackMonteToken(initialCup, swaps);

  return withPlayer(
    state,
    {
      ...player,
      cashCents: player.cashCents - betCents,
      threeCardMonte: {
        ...createInitialThreeCardMonteState(),
        phase: 'picking',
        betCents,
        initialCup,
        swaps,
        winningCup,
      },
      shiftStats: {
        ...player.shiftStats,
        casinoNetCents: player.shiftStats.casinoNetCents - betCents,
      },
    },
  );
}

export function pickThreeCardMonte(
  state: GameState,
  playerId: PlayerId,
  cupIndex: MonteCup,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (!player || player.threeCardMonte.phase !== 'picking' || !isMonteCup(cupIndex)) {
    return state;
  }
  const monte = player.threeCardMonte;
  const won = cupIndex === monte.winningCup;
  const payoutCents = won ? montePayoutCents(monte.betCents) : 0;

  return withPlayer(state, {
    ...player,
    cashCents: player.cashCents + payoutCents,
    threeCardMonte: {
      ...monte,
      phase: 'resolved',
      pickedCup: cupIndex,
      won,
      payoutCents,
    },
    shiftStats: {
      ...player.shiftStats,
      casinoNetCents: player.shiftStats.casinoNetCents + payoutCents,
    },
  });
}

export function resetThreeCardMonte(state: GameState, playerId: PlayerId): GameState {
  const player = state.players[playerId];
  if (!player || player.threeCardMonte.phase === 'picking') {
    return state;
  }
  return withPlayer(state, {
    ...player,
    threeCardMonte: createInitialThreeCardMonteState(),
  });
}
