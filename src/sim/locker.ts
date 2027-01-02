/**
 * The player's locker in the employee room: one tool plus any wallets,
 * plushies, disguises, Security Keycards, cash, tickets and counterfeits, safe
 * from a shakedown. Pure; plugs into `dispatch` like crime.ts.
 */
import { isSameKey } from './contraband';
import { handsFullReason, TOOL_LABELS } from './equipment';
import { carriedDisguises, disguiseCarryRefusal, UNIFORM_FIRST_REASON } from './wardrobe';
import type { Action, DisguiseId, GameState, LockerItem, PlayerId, PlayerState, SecurityKey } from './types';

export type LockerDirection = 'store' | 'take';

export function createLocker(): PlayerState['locker'] {
  return {
    tool: null, wallets: [], plushies: 0, disguises: [], securityKeys: [], cashCents: 0, tickets: 0, counterfeits: 0,
  };
}

/** Why a disguise that is not carried cannot be stored. */
export const NOT_CARRYING_DISGUISE_REASON = "You're not carrying that disguise";

/** Any carried disguise but the worn one goes in; one comes out only below the carry limit. */
function disguiseBlockedReason(player: PlayerState, direction: LockerDirection, id: DisguiseId): string | null {
  if (direction === 'take') return disguiseCarryRefusal(player);
  if (!carriedDisguises(player).includes(id)) return NOT_CARRYING_DISGUISE_REASON;
  return player.wardrobe.equipped === id ? UNIFORM_FIRST_REASON : null;
}

/** Why moving `item` that way is refused, or null when nothing stands in the way. */
export function lockerBlockedReason(
  state: GameState,
  playerId: PlayerId,
  direction: LockerDirection,
  item: LockerItem,
): string | null {
  const player = state.players[playerId];
  if (player && item.kind === 'disguise') return disguiseBlockedReason(player, direction, item.disguiseId);
  if (!player || item.kind !== 'tool') return null;
  if (direction === 'take') return handsFullReason(state, playerId);
  const held = player.staff.heldTool;
  // Glasses and job items are no tools: the only thing to do with them is finish the job.
  if (!held) return handsFullReason(state, playerId);
  const stored = player.locker.tool;
  return stored ? `Your locker already holds the ${TOOL_LABELS[stored]}` : null;
}

type SavingsItem = Extract<LockerItem, { kind: 'cash' | 'tickets' | 'counterfeits' }>;

function isSavings(item: LockerItem): item is SavingsItem {
  return item.kind === 'cash' || item.kind === 'tickets' || item.kind === 'counterfeits';
}

/**
 * Moves part of a pile, or null when the amount is not a positive whole number
 * or is more than there is. Stolen cash and tickets go in first, and what comes
 * out is clean: stored loot is safe. Loot already spent is no longer hot, so it
 * never makes clean money from the locker look stolen.
 */
function moveSavings(
  state: GameState,
  player: PlayerState,
  direction: LockerDirection,
  item: SavingsItem,
): GameState | null {
  const { crime, locker, pockets } = player;
  const storing = direction === 'store';
  const amount = item.kind === 'cash' ? item.cents : item.count;
  const [carried, stored] = {
    cash: [player.cashCents, locker.cashCents],
    tickets: [state.tickets, locker.tickets],
    counterfeits: [pockets.counterfeits, locker.counterfeits],
  }[item.kind];
  if (!Number.isInteger(amount) || amount <= 0 || amount > (storing ? carried : stored)) return null;
  const onYou = storing ? carried - amount : carried + amount;
  const inLocker = storing ? stored + amount : stored - amount;
  const stillHot = (stolen: number) => {
    const hot = Math.min(stolen, carried);
    return storing ? Math.max(0, hot - amount) : hot;
  };

  let { tickets } = state;
  let next: PlayerState;
  if (item.kind === 'cash') {
    next = {
      ...player,
      cashCents: onYou,
      crime: { ...crime, stolenCashCents: stillHot(crime.stolenCashCents) },
      locker: { ...locker, cashCents: inLocker },
    };
  } else if (item.kind === 'tickets') {
    tickets = onYou;
    next = {
      ...player,
      crime: { ...crime, stolenTickets: stillHot(crime.stolenTickets) },
      locker: { ...locker, tickets: inLocker },
    };
  } else {
    next = {
      ...player,
      pockets: { ...pockets, counterfeits: onYou },
      locker: { ...locker, counterfeits: inLocker },
    };
  }
  return { ...state, tickets, players: { ...state.players, [player.id]: next } };
}

type Pockets = Pick<PlayerState['pockets'], 'wallets' | 'plushies'>;
type Keys = PlayerState['pockets']['securityKeys'];

/** Moves one key like `item` (valid or expired), or null when `from` has none. */
function moveKey(from: Keys, to: Keys, item: SecurityKey): { from: Keys; to: Keys } | null {
  const index = from.findIndex((key) => isSameKey(key, item));
  if (index < 0) return null;
  return { from: from.filter((_, i) => i !== index), to: [...to, from[index]] };
}

/** Moves one wallet or plushie between two sets, or null when `from` does not have it. */
function movePocketItem(
  from: Pockets,
  to: Pockets,
  item: Extract<LockerItem, { kind: 'wallet' | 'plushie' }>,
): { from: Pockets; to: Pockets } | null {
  if (item.kind === 'plushie') {
    if (from.plushies <= 0) return null;
    return { from: { ...from, plushies: from.plushies - 1 }, to: { ...to, plushies: to.plushies + 1 } };
  }
  const wallet = from.wallets.find((w) => w.id === item.walletId);
  if (!wallet) return null;
  return {
    from: { ...from, wallets: from.wallets.filter((w) => w !== wallet) },
    to: { ...to, wallets: [...to.wallets, wallet] },
  };
}

function move(
  player: PlayerState,
  direction: LockerDirection,
  item: Exclude<LockerItem, SavingsItem>,
): PlayerState | null {
  const { staff, pockets, locker } = player;
  const storing = direction === 'store';
  if (item.kind === 'disguise') {
    // Ownership stays in `wardrobe.unlocked`; the locker only says where it is.
    const { disguiseId } = item;
    if (storing) {
      if (!carriedDisguises(player).includes(disguiseId)) return null;
      return { ...player, locker: { ...locker, disguises: [...locker.disguises, disguiseId] } };
    }
    if (!locker.disguises.includes(disguiseId)) return null;
    return { ...player, locker: { ...locker, disguises: locker.disguises.filter((id) => id !== disguiseId) } };
  }
  if (item.kind === 'key') {
    const [from, to] = storing ? [pockets, locker] : [locker, pockets];
    const moved = moveKey(from.securityKeys, to.securityKeys, item);
    if (!moved) return null;
    const pocketKeys = storing ? moved.from : moved.to;
    const lockerKeys = storing ? moved.to : moved.from;
    return {
      ...player,
      pockets: { ...pockets, securityKeys: pocketKeys },
      locker: { ...locker, securityKeys: lockerKeys },
    };
  }
  if (item.kind === 'tool') {
    const tool = storing ? staff.heldTool : locker.tool;
    if (!tool) return null;
    return {
      ...player,
      staff: { ...staff, heldTool: storing ? null : tool },
      locker: { ...locker, tool: storing ? tool : null },
    };
  }
  const stored: Pockets = { wallets: locker.wallets, plushies: locker.plushies };
  const moved = movePocketItem(storing ? pockets : stored, storing ? stored : pockets, item);
  if (!moved) return null;
  return {
    ...player,
    pockets: { ...pockets, ...(storing ? moved.from : moved.to) },
    locker: { ...locker, ...(storing ? moved.to : moved.from) },
  };
}

/** `LOCKER_STORE` / `LOCKER_TAKE`. Returns `state` itself when nothing would change. */
export function applyLocker(
  state: GameState,
  action: Extract<Action, { type: 'LOCKER_STORE' | 'LOCKER_TAKE' }>,
): GameState {
  const { playerId, item } = action;
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;
  const direction = action.type === 'LOCKER_STORE' ? 'store' : 'take';
  if (isSavings(item)) return moveSavings(state, player, direction, item) ?? state;
  if (lockerBlockedReason(state, playerId, direction, item) !== null) return state;
  const next = move(player, direction, item);
  return next ? { ...state, players: { ...state.players, [playerId]: next } } : state;
}
