/**
 * V5D D1–D3: buying the arcade in four payments. Each one sends the quota back
 * to its first step and unlocks a perk. Pure; draws no rng.
 */
import { DEED_PAYMENT_CENTS, DEED_PAYMENTS, getShiftSchedule } from './config';
import { getCombinedEventModifiers } from './events';
import { ownedCashCents, spendCash } from './savings';
import type { DeedState, EventId, GameState, PlayerId } from './types';

export type DeedPerk = 'free_games' | 'job_pay' | 'first_catch' | 'owner';

/** Which payment brings each perk. */
const PERK_PAYMENT: Record<DeedPerk, number> = { free_games: 1, job_pay: 2, first_catch: 3, owner: DEED_PAYMENTS };

export function createDeedState(): DeedState {
  return { payments: 0, paidThisBreak: false, quotaStep: 1, owner: null };
}

/** Owning the arcade, bought or stolen, brings every perk. */
export function hasPerk(state: GameState, perk: DeedPerk): boolean {
  const { owner, payments } = state.deed;
  return owner !== null || payments >= PERK_PAYMENT[perk];
}

/** Three payments or more, and no owner. */
export function isHeistOpen(state: GameState): boolean {
  return state.deed.owner === null && state.deed.payments >= 3;
}

/** A shift's quota: its step of the schedule with its events' multiplier, to the nearest 50. */
export function shiftQuota(quotaStep: number, events: readonly EventId[]): number {
  const { quota } = getShiftSchedule(quotaStep);
  const { quotaMultiplier } = getCombinedEventModifiers(events);
  return quotaMultiplier === 1 ? quota : Math.round((quota * quotaMultiplier) / 50) * 50;
}

/** Why no payment can be made now, or null. */
export function deedPaymentRefusal(state: GameState, playerId: PlayerId): string | null {
  const player = state.players[playerId];
  if (state.deed.owner !== null) return 'The arcade is already yours';
  if (state.phase !== 'pre_shift' || !player) return 'Only between shifts';
  if (state.deed.paidThisBreak) return 'One payment between shifts';
  return ownedCashCents(player) < DEED_PAYMENT_CENTS ? 'Not enough cash' : null;
}

/** Returns `state` itself when no payment can be made. */
export function payDeed(state: GameState, playerId: PlayerId): GameState {
  if (deedPaymentRefusal(state, playerId) !== null) return state;
  const paid = spendCash(state.players[playerId], DEED_PAYMENT_CENTS);
  if (!paid) return state;
  const payments = Math.min(DEED_PAYMENTS, state.deed.payments + 1) as DeedState['payments'];
  return {
    ...state,
    quota: shiftQuota(1, state.activeEvents),
    deed: { payments, paidThisBreak: true, quotaStep: 1, owner: payments === DEED_PAYMENTS ? 'bought' : null },
    players: { ...state.players, [playerId]: paid },
  };
}
