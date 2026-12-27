/**
 * Cash, tickets and counterfeits, carried and in the locker. Every payment
 * between shifts spends what is carried first, then the locker. Pure.
 */
import { UPGRADES } from './config';
import type { GameState, PlayerId, PlayerState } from './types';

/** Carried plus stored. */
export function ownedCashCents(player: PlayerState): number {
  return player.cashCents + player.locker.cashCents;
}

export function ownedTickets(state: GameState, playerId: PlayerId): number {
  return state.tickets + (state.players[playerId]?.locker.tickets ?? 0);
}

export function ownedCounterfeits(player: PlayerState): number {
  return player.pockets.counterfeits + player.locker.counterfeits;
}

/** "500 counterfeit tickets", for a sentence. */
export function counterfeitCount(count: number): string {
  return `${count.toLocaleString()} counterfeit ticket${count === 1 ? '' : 's'}`;
}

/** What is left of both piles, or null when they fall short or `amount` is not a whole number from 0 up. */
function spend(carried: number, stored: number, amount: number): { carried: number; stored: number } | null {
  if (!Number.isInteger(amount) || amount < 0 || amount > carried + stored) return null;
  const fromCarried = Math.min(carried, amount);
  return { carried: carried - fromCarried, stored: stored - (amount - fromCarried) };
}

/** Each spends what is carried first, then the locker; null when both together fall short. */
export function spendCash(player: PlayerState, cents: number): PlayerState | null {
  const left = spend(player.cashCents, player.locker.cashCents, cents);
  return left && { ...player, cashCents: left.carried, locker: { ...player.locker, cashCents: left.stored } };
}

export function spendTickets(state: GameState, playerId: PlayerId, count: number): GameState | null {
  const player = state.players[playerId];
  const left = player ? spend(state.tickets, player.locker.tickets, count) : null;
  return left && {
    ...state,
    tickets: left.carried,
    players: { ...state.players, [playerId]: { ...player, locker: { ...player.locker, tickets: left.stored } } },
  };
}

export function spendCounterfeits(player: PlayerState, count: number): PlayerState | null {
  const left = spend(player.pockets.counterfeits, player.locker.counterfeits, count);
  return left && {
    ...player,
    pockets: { ...player.pockets, counterfeits: left.carried },
    locker: { ...player.locker, counterfeits: left.stored },
  };
}

/** The risk of paying a whole price with counterfeits. */
export const COUNTERFEIT_MAX_RISK = 0.75;

/** The chance the clerk spots them: none up to half the cost, then climbing evenly to the most at all of it. */
export function counterfeitRisk(cost: number, fakes: number): number {
  return fakes * 2 <= cost ? 0 : ((fakes / cost - 0.5) / 0.5) * COUNTERFEIT_MAX_RISK;
}

/** Carried tickets above the quota: what "Store extra tickets" moves. */
export function extraTickets(state: GameState): number {
  return Math.max(0, state.tickets - state.quota);
}

/** Below quota with enough in the locker to reach it: how many to carry. Null otherwise. */
export function lockerQuotaHint(state: GameState, playerId: PlayerId): string | null {
  const missing = state.quota - state.tickets;
  if (missing <= 0 || (state.players[playerId]?.locker.tickets ?? 0) < missing) return null;
  return missing === 1
    ? '1 more is in your locker. Carry it to make quota.'
    : `${missing.toLocaleString()} more are in your locker. Carry them to make quota.`;
}

/** The share of carried cash the Piggy Bank lets a player keep at shift end. */
export function cashCarryoverRate(state: GameState): number {
  return UPGRADES.piggy_bank.carryoverRatesByLevel[state.upgrades.piggy_bank] ?? 0.5;
}

/**
 * What the 90-second notice says. Below quota the end of the shift ends the run, locker and all;
 * otherwise it names what carried would be cut, or is null when nothing would.
 */
export function savingsReminder(state: GameState, playerId: PlayerId): string | null {
  const player = state.players[playerId];
  if (!player) return null;
  if (state.tickets < state.quota) {
    const hint = lockerQuotaHint(state, playerId);
    return `Below quota: if the shift ends now you lose everything, your locker included.${hint ? ` ${hint}` : ''}`;
  }
  const tickets = extraTickets(state);
  const { counterfeits } = player.pockets;
  const cut: string[] = [];
  if (player.cashCents > 0 && cashCarryoverRate(state) < 1) cut.push(`$${(player.cashCents / 100).toFixed(2)}`);
  if (tickets > 0) cut.push(`${tickets.toLocaleString()} extra ticket${tickets === 1 ? '' : 's'}`);
  if (counterfeits > 0) {
    cut.push(counterfeitCount(counterfeits));
  }
  if (cut.length === 0) return null;
  const last = cut.pop()!;
  const carried = cut.length ? `${cut.join(', ')} and ${last}` : last;
  // Not "keeps it all": Frank and tool fines can still reach the locker as the next shift begins.
  return `The shift ends soon, and you keep only part of what you carry: ${carried}. ` +
    "Your locker keeps it safe from the shift's cut.";
}
