import { DRINKS, HIGH_ROLLER_BETS, LIQUID_LUCK_PLAYS, LOUNGE_LIZARD_SECONDS } from './config';
import type { BarBuffState, DrinkId, GameState, PlayerId } from './types';

export function createInitialBarBuffs(): BarBuffState {
  return {
    espressoActive: false,
    liquidLuckPlaysRemaining: 0,
    doubleShotActive: false,
    coldBrewActive: false,
    loungeLizardEndsAtSeconds: null,
    highRollerBetsLeft: 0,
    highRollerBonusCents: { roulette: 0, dice: 0, slots: 0 },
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
          doubleShotActive:
            drinkId === 'double_shot' ? true : player.barBuffs.doubleShotActive,
          coldBrewActive:
            drinkId === 'cold_brew' ? true : player.barBuffs.coldBrewActive,
          loungeLizardEndsAtSeconds:
            drinkId === 'lounge_lizard'
              ? state.timeRemainingSeconds - LOUNGE_LIZARD_SECONDS
              : player.barBuffs.loungeLizardEndsAtSeconds,
          highRollerBetsLeft:
            drinkId === 'high_roller'
              ? HIGH_ROLLER_BETS
              : player.barBuffs.highRollerBetsLeft,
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
