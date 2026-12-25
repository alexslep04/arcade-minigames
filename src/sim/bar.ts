import { DRINKS, LIQUID_LUCK_PLAYS } from './config';
import type { BarBuffState, DrinkId, GameState, PlayerId } from './types';

export function createInitialBarBuffs(): BarBuffState {
  return {
    espressoActive: false,
    liquidLuckPlaysRemaining: 0,
    boughtDrinksThisShift: [],
    vending: null,
  };
}

/**
 * Cash-only Bar drink purchase ("The Token Tap").
 * Never modifies state.tickets or state.quota.
 */
export function buyBarDrink(
  state: GameState,
  playerId: PlayerId,
  drinkId: DrinkId,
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
  const drink = DRINKS[drinkId];
  if (!drink) {
    return state;
  }
  if (player.cashCents < drink.costCents) {
    return state;
  }
  if (
    drink.limitPerShift === 1 &&
    player.barBuffs.boughtDrinksThisShift.includes(drinkId)
  ) {
    return state;
  }

  const nextBought =
    drink.limitPerShift !== null
      ? [...player.barBuffs.boughtDrinksThisShift, drinkId]
      : player.barBuffs.boughtDrinksThisShift;

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - drink.costCents,
        barBuffs: {
          ...player.barBuffs,
          espressoActive:
            drinkId === 'espresso' ? true : player.barBuffs.espressoActive,
          liquidLuckPlaysRemaining:
            drinkId === 'liquid_luck'
              ? LIQUID_LUCK_PLAYS
              : player.barBuffs.liquidLuckPlaysRemaining,
          boughtDrinksThisShift: nextBought,
        },
        shiftStats: {
          ...player.shiftStats,
          cashSpentCents: player.shiftStats.cashSpentCents + drink.costCents,
        },
      },
    },
  };
}
