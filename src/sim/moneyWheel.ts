import { MONEY_WHEEL_BETS, MONEY_WHEEL_SEGMENTS, MONEY_WHEEL_TIERS } from './config';
import type {
  GameState,
  MoneyWheelState,
  MoneyWheelTier,
  PlayerId,
  Rng,
} from './types';

export { MONEY_WHEEL_BETS, MONEY_WHEEL_SEGMENTS, MONEY_WHEEL_TIERS };

export const MONEY_WHEEL_MIN_BET_CENTS = Math.min(...MONEY_WHEEL_BETS);

export function createInitialMoneyWheelState(): MoneyWheelState {
  return {
    phase: 'betting',
    betTier: null,
    betCents: 0,
    landedSegmentIndex: null,
    landedTier: null,
    won: null,
    payoutCents: 0,
  };
}

/** Total cash returned for a winning tier T: stake back + T:1 profit. */
export function moneyWheelPayoutCents(tier: MoneyWheelTier, betCents: number): number {
  return betCents * (tier + 1);
}

export function spinMoneyWheel(
  state: GameState,
  playerId: PlayerId,
  tier: MoneyWheelTier,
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
  if (!MONEY_WHEEL_TIERS.includes(tier)) {
    return state;
  }
  if (
    !Number.isInteger(betCents) ||
    betCents < MONEY_WHEEL_MIN_BET_CENTS ||
    betCents % 50 !== 0 ||
    betCents > player.cashCents
  ) {
    return state;
  }

  const count = MONEY_WHEEL_SEGMENTS.length;
  const landedSegmentIndex = Math.max(0, Math.min(count - 1, Math.floor(rng() * count)));
  const landedTier = MONEY_WHEEL_SEGMENTS[landedSegmentIndex];
  const won = landedTier === tier;
  const payoutCents = won ? moneyWheelPayoutCents(tier, betCents) : 0;
  const netDeltaCents = payoutCents - betCents;

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + betCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - betCents + payoutCents,
        moneyWheel: {
          phase: 'resolved',
          betTier: tier,
          betCents,
          landedSegmentIndex,
          landedTier,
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

export function resetMoneyWheel(state: GameState, playerId: PlayerId): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: { ...player, moneyWheel: createInitialMoneyWheelState() },
    },
  };
}
