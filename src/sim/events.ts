import { EVENT_CONFLICTS, EVENTS } from './config';
import type { EventId, MachineId } from './types';

const ALL_EVENT_IDS = Object.keys(EVENTS) as EventId[];

export function getEventCountForShift(
  shift: number,
  rng: () => number = Math.random,
): number {
  if (shift < 2) {
    return 0;
  }
  if (shift <= 3) {
    return 1;
  }
  if (shift <= 6) {
    return rng() < 0.5 ? 1 : 2;
  }
  return rng() < 0.5 ? 2 : 3;
}

export function areEventsConflicting(a: EventId, b: EventId): boolean {
  for (const [first, second] of EVENT_CONFLICTS) {
    if ((first === a && second === b) || (first === b && second === a)) {
      return true;
    }
  }
  return false;
}

export function rollShiftEvents(
  shift: number,
  previousEvents: readonly EventId[],
  rng: () => number = Math.random,
): EventId[] {
  const targetCount = getEventCountForShift(shift, rng);
  if (targetCount <= 0) {
    return [];
  }

  const selected: EventId[] = [];
  const prevSet = new Set<EventId>(previousEvents);

  for (let i = 0; i < targetCount; i++) {
    const compatible = ALL_EVENT_IDS.filter(
      (id) =>
        !selected.includes(id) &&
        !selected.some((chosen) => areEventsConflicting(chosen, id)),
    );
    if (compatible.length === 0) {
      break;
    }

    const fresh = compatible.filter((id) => !prevSet.has(id));
    const pool = fresh.length > 0 ? fresh : compatible;
    const rawIndex = Math.floor(rng() * pool.length);
    const index = Math.max(0, Math.min(pool.length - 1, rawIndex));
    selected.push(pool[index]);
  }

  return selected;
}

export interface CombinedEventModifiers {
  costMultiplier: number;
  ticketMultiplier: number;
  quotaMultiplier: number;
  freeFirstPlay: boolean;
}

export interface CombinedEventModifierOptions {
  machineId?: MachineId;
  jackpotMachineId?: MachineId | null;
  machinePlaysThisShift?: number;
}

export function getCombinedEventModifiers(
  events: readonly EventId[],
  options?: CombinedEventModifierOptions,
): CombinedEventModifiers {
  let costMultiplier = 1;
  let ticketMultiplier = 1;
  let quotaMultiplier = 1;
  let freeFirstPlay = false;

  const hasMachineContext =
    options?.machineId !== undefined ||
    options?.machinePlaysThisShift !== undefined;
  const priorPlays = options?.machinePlaysThisShift ?? 0;

  for (const eventId of events) {
    const config = EVENTS[eventId];
    costMultiplier *= config.costMultiplier;
    quotaMultiplier *= config.quotaMultiplier ?? 1;

    if (eventId === 'jackpot_night') {
      if (
        options?.machineId != null &&
        options?.jackpotMachineId != null &&
        options.machineId === options.jackpotMachineId
      ) {
        ticketMultiplier *= config.ticketMultiplier;
      }
    } else if (eventId === 'one_hit_wonder') {
      if (hasMachineContext) {
        ticketMultiplier *= priorPlays === 0 ? 2 : 0.75;
      }
    } else if (eventId === 'free_samples') {
      if (hasMachineContext) {
        if (priorPlays === 0) {
          freeFirstPlay = true;
        }
      } else {
        freeFirstPlay = true;
      }
    } else {
      ticketMultiplier *= config.ticketMultiplier;
    }
  }

  return {
    costMultiplier,
    ticketMultiplier,
    quotaMultiplier,
    freeFirstPlay,
  };
}
