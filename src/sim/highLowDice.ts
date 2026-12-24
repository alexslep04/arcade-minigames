import { HIGH_LOW_DICE_CONFIG } from './config';
import type {
  DiceBet,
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
    pendingBets: [],
  };
}

/**
 * Total returned (stake included) for a dice bet: UNDER 7 / OVER 7 pay 1:1 (2x),
 * EXACT 7 pays 4:1 (5x), anything else returns 0. Shared by the seated and walk-up paths.
 */
export function diceBetPayoutCents(
  target: DiceBetTarget,
  betCents: number,
  total: number,
): number {
  if (target === 'under_7' && total < 7) return betCents * 2;
  if (target === 'over_7' && total > 7) return betCents * 2;
  if (target === 'exact_7' && total === 7) return betCents * 5;
  return 0;
}

function isDiceBetTarget(target: unknown): target is DiceBetTarget {
  return target === 'under_7' || target === 'over_7' || target === 'exact_7';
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
    player.roulette.pendingBets.length > 0 ||
    player.highLowDice.pendingBets.length > 0
  ) {
    return state;
  }
  if (!isDiceBetTarget(target)) {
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

  const payoutCents = diceBetPayoutCents(target, betCents, total);
  const won = payoutCents > 0;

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
          pendingBets: [],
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
        // Walk-up chips are live wagers; a table reset never drops them.
        highLowDice: {
          ...createInitialHighLowDiceState(),
          pendingBets: player.highLowDice.pendingBets,
        },
      },
    },
  };
}

/**
 * Places a walk-up felt chip (stake deducted immediately), merging into an
 * existing entry for the same target. Mirrors `placeRouletteBet`'s guards.
 */
export function placeDiceBet(
  state: GameState,
  playerId: PlayerId,
  target: DiceBetTarget,
  amountCents: number,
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
  if (!isDiceBetTarget(target)) {
    return state;
  }
  if (
    !Number.isInteger(amountCents) ||
    amountCents < HIGH_LOW_DICE_CONFIG.minBetCents ||
    amountCents % 50 !== 0 ||
    amountCents > player.cashCents
  ) {
    return state;
  }

  const table: HighLowDiceState =
    player.highLowDice.phase === 'resolved'
      ? {
          ...createInitialHighLowDiceState(),
          pendingBets: player.highLowDice.pendingBets,
        }
      : player.highLowDice;

  const existing = table.pendingBets.find((bet) => bet.target === target);
  const pendingBets: DiceBet[] = existing
    ? table.pendingBets.map((bet) =>
        bet.target === target
          ? { ...bet, amountCents: bet.amountCents + amountCents }
          : bet,
      )
    : [...table.pendingBets, { target, amountCents }];

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - amountCents,
        highLowDice: { ...table, pendingBets },
      },
    },
  };
}

/** Refunds every pending walk-up dice chip. */
export function clearDiceBets(state: GameState, playerId: PlayerId): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (!player || player.highLowDice.pendingBets.length === 0) {
    return state;
  }
  const refundCents = player.highLowDice.pendingBets.reduce(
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
        highLowDice: { ...player.highLowDice, pendingBets: [] },
      },
    },
  };
}

/**
 * Rolls both dice and settles every pending walk-up bet. Stakes were deducted
 * on placement, so cash only gains the summed payouts.
 */
export function rollDiceBets(
  state: GameState,
  playerId: PlayerId,
  rng: Rng = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (!player || player.highLowDice.pendingBets.length === 0) {
    return state;
  }

  const bets = player.highLowDice.pendingBets;
  const d1 = rollDie(rng);
  const d2 = rollDie(rng);
  const total = d1 + d2;

  let stakeCents = 0;
  let payoutCents = 0;
  for (const bet of bets) {
    stakeCents += bet.amountCents;
    payoutCents += diceBetPayoutCents(bet.target, bet.amountCents, total);
  }

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + stakeCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents + payoutCents,
        highLowDice: {
          phase: 'resolved',
          betTarget: bets.length === 1 ? bets[0].target : null,
          betCents: stakeCents,
          dice: [d1, d2],
          total,
          won: payoutCents > 0,
          payoutCents,
          pendingBets: [],
        },
        shiftStats: {
          ...player.shiftStats,
          cashSpentCents: player.shiftStats.cashSpentCents + stakeCents,
          casinoNetCents:
            player.shiftStats.casinoNetCents + payoutCents - stakeCents,
        },
      },
    },
  };
}
