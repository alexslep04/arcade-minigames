import { EVENTS } from './config';
import type { EventId } from './types';

const ALL_EVENT_IDS = Object.keys(EVENTS) as EventId[];

export function rollShiftEvent(
  shift: number,
  previousEvent: EventId | null,
  rng: () => number = Math.random,
): EventId | null {
  if (shift < 2) {
    return null;
  }

  const candidates = previousEvent
    ? ALL_EVENT_IDS.filter((id) => id !== previousEvent)
    : ALL_EVENT_IDS;

  if (candidates.length === 0) {
    return null;
  }

  const rawIndex = Math.floor(rng() * candidates.length);
  const index = Math.max(0, Math.min(candidates.length - 1, rawIndex));
  return candidates[index];
}

export function getEventModifiers(eventId: EventId | null): {
  costMultiplier: number;
  ticketMultiplier: number;
} {
  if (eventId === null) {
    return { costMultiplier: 1, ticketMultiplier: 1 };
  }
  const config = EVENTS[eventId];
  return {
    costMultiplier: config.costMultiplier,
    ticketMultiplier: config.ticketMultiplier,
  };
}
