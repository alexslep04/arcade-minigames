import {
  BOOST_PAYOUT_MULTIPLIER,
  BOOST_RUNS,
  BREAKDOWN_INTERVAL_SECONDS,
  COIN_BOX_NPC_SESSION_CENTS,
  COIN_BOX_START_CENTS,
  HOPPER_PULL_CAP_RATE,
  HOPPER_START_TICKETS,
  MACHINE_SCORE_PROFILES,
  MAX_BROKEN_CABINETS,
  SHIFT_DURATION_SECONDS,
} from './config';
import { missingRequirement } from './equipment';
import { repairSlots } from './jobs';
import { countCashEarned } from './runTotals';
import type { Action, CabinetEconomyState, GameState, PlayerState, Rng } from './types';

/** Seconds until the next breakdown, uniform over the configured interval. */
function rollBreakdownInterval(rng: Rng): number {
  const [min, max] = BREAKDOWN_INTERVAL_SECONDS;
  return min + (max - min) * rng();
}

/** Freshly stocked cabinets, parallel to `machineSlotAssignment`. */
export function createCabinetEconomy(slotCount: number, rng: Rng): CabinetEconomyState {
  return {
    coinBoxCents: Array<number>(slotCount).fill(COIN_BOX_START_CENTS),
    hopperTickets: Array<number>(slotCount).fill(HOPPER_START_TICKETS),
    hopperPulledTickets: Array<number>(slotCount).fill(0),
    broken: Array<boolean>(slotCount).fill(false),
    boostRunsLeft: Array<number>(slotCount).fill(0),
    nextBreakdownAtSeconds: SHIFT_DURATION_SECONDS - rollBreakdownInterval(rng),
  };
}

function replaceAt<T>(values: readonly T[], index: number, value: T): T[] {
  const next = [...values];
  next[index] = value;
  return next;
}

export function addNpcSessionCoins(c: CabinetEconomyState, slot: number): CabinetEconomyState {
  return {
    ...c,
    coinBoxCents: replaceAt(c.coinBoxCents, slot, c.coinBoxCents[slot] + COIN_BOX_NPC_SESSION_CENTS),
  };
}

/** Tickets the player may still pull from this hopper this shift. */
export function hopperPullAllowance(c: CabinetEconomyState, slot: number): number {
  const cap = Math.floor(HOPPER_START_TICKETS * HOPPER_PULL_CAP_RATE);
  return Math.max(0, Math.min(c.hopperTickets[slot], cap - c.hopperPulledTickets[slot]));
}

export function boostedTickets(tickets: number): number {
  return Math.round(tickets * BOOST_PAYOUT_MULTIPLIER);
}

export function consumeBoostRun(c: CabinetEconomyState, slot: number): CabinetEconomyState {
  return { ...c, boostRunsLeft: replaceAt(c.boostRunsLeft, slot, c.boostRunsLeft[slot] - 1) };
}

type TamperCabinetAction = Extract<Action, { type: 'CABINET_TAMPER' }>;

/**
 * Applies one tampering action. Returns `state` itself when it is not possible.
 * Loot is tracked like pickpocket loot, so a shakedown takes it back.
 */
export function applyTamper(state: GameState, action: TamperCabinetAction): GameState {
  const { slotIndex, tamper, playerId } = action;
  const player = state.players[playerId];
  const machineId = state.machineSlotAssignment[slotIndex];
  if (state.phase !== 'shift' || !player || !machineId || player.crime.shakedownActive) {
    return state;
  }
  const { staff, crime } = player;
  if (missingRequirement(staff, tamper) !== null) return state;
  const { cabinets } = state;
  let { tickets, cabinetRecords } = state;
  let nextCabinets = cabinets;
  let skimmedCents = 0;
  let nextPlayer: PlayerState;

  if (tamper === 'skim') {
    const cents = cabinets.coinBoxCents[slotIndex];
    if (cents <= 0) return state;
    skimmedCents = cents;
    nextCabinets = { ...cabinets, coinBoxCents: replaceAt(cabinets.coinBoxCents, slotIndex, 0) };
    nextPlayer = {
      ...player,
      cashCents: player.cashCents + cents,
      crime: { ...crime, stolenCashCents: crime.stolenCashCents + cents },
    };
  } else if (tamper === 'pull') {
    const amount = hopperPullAllowance(cabinets, slotIndex);
    if (amount <= 0) return state;
    tickets += amount;
    nextCabinets = {
      ...cabinets,
      hopperTickets: replaceAt(
        cabinets.hopperTickets, slotIndex, cabinets.hopperTickets[slotIndex] - amount,
      ),
      hopperPulledTickets: replaceAt(
        cabinets.hopperPulledTickets, slotIndex, cabinets.hopperPulledTickets[slotIndex] + amount,
      ),
    };
    nextPlayer = {
      ...player,
      crime: { ...crime, stolenTickets: crime.stolenTickets + amount },
    };
  } else {
    // Boost and Wipe rig the service panel, consuming one Override Card.
    // A rig that would change nothing keeps the card.
    if (tamper === 'boost') {
      if (cabinets.boostRunsLeft[slotIndex] > 0) return state;
      nextCabinets = {
        ...cabinets,
        boostRunsLeft: replaceAt(cabinets.boostRunsLeft, slotIndex, BOOST_RUNS),
      };
    } else {
      const { houseRecord } = MACHINE_SCORE_PROFILES[machineId];
      if (cabinetRecords[slotIndex] <= houseRecord) return state;
      cabinetRecords = replaceAt(cabinetRecords, slotIndex, houseRecord);
    }
    nextPlayer = { ...player, staff: { ...staff, overrideCards: staff.overrideCards - 1 } };
  }

  return countCashEarned({
    ...state,
    tickets,
    cabinetRecords,
    cabinets: nextCabinets,
    players: { ...state.players, [playerId]: nextPlayer },
  }, skimmedCents);
}

/**
 * Breaks a random eligible cabinet each time the clock reaches the schedule,
 * never exceeding the cap and never while a player is being escorted. Returns `state.cabinets` itself when nothing is due.
 */
export function stepBreakdowns(
  state: GameState,
  nextTimeRemaining: number,
  protectedSlots: ReadonlySet<number>,
  rng: Rng,
): CabinetEconomyState {
  const escorting = Object.values(state.players).some((p) => p.crime.shakedownActive);
  let cabinets = state.cabinets;
  while (nextTimeRemaining <= cabinets.nextBreakdownAtSeconds) {
    let { broken } = cabinets;
    if (!escorting && broken.filter(Boolean).length < MAX_BROKEN_CABINETS) {
      const eligible = broken
        .map((_, slot) => slot)
        .filter((slot) => !broken[slot] && !protectedSlots.has(slot));
      if (eligible.length > 0) {
        const pick = Math.min(eligible.length - 1, Math.floor(rng() * eligible.length));
        broken = replaceAt(broken, eligible[pick], true);
      }
    }
    cabinets = {
      ...cabinets,
      broken,
      nextBreakdownAtSeconds: cabinets.nextBreakdownAtSeconds - rollBreakdownInterval(rng),
    };
  }
  return cabinets;
}

/** Broken slots that are not a repair job's target, ascending: the ones a worker may fix. */
export function randomBreakdowns(state: GameState): number[] {
  const jobSlots = new Set(repairSlots(state.jobs.list));
  return state.cabinets.broken.flatMap((broken, slot) => (broken && !jobSlots.has(slot) ? [slot] : []));
}

/** A worker fixes one random breakdown, unpaid. Returns `state` itself when there is none at the slot. */
export function applyWorkerRepair(state: GameState, slotIndex: number): GameState {
  if (state.phase !== 'shift' || !randomBreakdowns(state).includes(slotIndex)) return state;
  const { cabinets } = state;
  return { ...state, cabinets: { ...cabinets, broken: replaceAt(cabinets.broken, slotIndex, false) } };
}
