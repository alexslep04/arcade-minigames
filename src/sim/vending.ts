/**
 * The Fizz-O-Matics: a random soda or a choice on the Deluxe. Pure; plugs into `dispatch`
 * like crime.ts.
 */
import { DELUXE_PRICE_CENTS, SODA_BUFF_SECONDS, VENDING_MACHINE_COUNT, VENDING_PRICE_CENTS } from './config';
import { openJobTargets } from './jobs';
import type { Action, GameState, Rng, SodaId } from './types';

export const SODA_IDS: readonly SodaId[] = [
  'fizz_rush', 'steady_cola', 'glow_grape', 'quick_ginger', 'endless_energy', 'lucky_lime',
];

export function rollSoda(rng: Rng): SodaId {
  return SODA_IDS[Math.max(0, Math.min(SODA_IDS.length - 1, Math.floor(rng() * SODA_IDS.length)))];
}

/** A machine is SOLD OUT while its restock job is open. */
export function isVendingSoldOut(state: GameState, machine: number): boolean {
  return openJobTargets(state, 'restock_vending').includes(machine);
}

export function soldOutMachines(state: GameState): boolean[] {
  return Array.from({ length: VENDING_MACHINE_COUNT }, (_, machine) => isVendingSoldOut(state, machine));
}

/** Sells one soda, replacing whatever soda the player had. */
export function applyVending(
  state: GameState,
  action: Extract<Action, { type: 'VEND_BUY' }>,
  rng: Rng,
): GameState {
  const { playerId, machine } = action;
  const player = state.players[playerId];
  const price = machine === 'deluxe' ? DELUXE_PRICE_CENTS : VENDING_PRICE_CENTS;
  if (machine === 'deluxe') {
    if (!SODA_IDS.includes(action.soda)) return state;
  } else if (
    !Number.isInteger(machine) || machine < 0 || machine >= VENDING_MACHINE_COUNT || isVendingSoldOut(state, machine)
  ) return state;
  if (
    state.phase !== 'shift' ||
    !player ||
    player.cashCents < price ||
    player.activeMachine !== null ||
    player.crime.shakedownActive
  ) {
    return state;
  }
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - price,
        barBuffs: {
          ...player.barBuffs,
          vending: {
            soda: machine === 'deluxe' ? action.soda : rollSoda(rng),
            endsAtSeconds: state.timeRemainingSeconds - SODA_BUFF_SECONDS,
          },
        },
        shiftStats: {
          ...player.shiftStats,
          cashSpentCents: player.shiftStats.cashSpentCents + price,
        },
      },
    },
  };
}
