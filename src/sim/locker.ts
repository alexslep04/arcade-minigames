/**
 * The player's locker in the employee room: one tool plus any wallets,
 * plushies and disguises, safe from a shakedown. Pure; plugs into `dispatch`
 * like crime.ts.
 */
import { handsFullReason, TOOL_LABELS } from './equipment';
import { carriedDisguise, DISGUISE_CARRY_REFUSAL, UNIFORM_FIRST_REASON } from './wardrobe';
import type { Action, DisguiseId, GameState, LockerItem, PlayerId, PlayerState } from './types';

export type LockerDirection = 'store' | 'take';

export function createLocker(): PlayerState['locker'] {
  return { tool: null, wallets: [], plushies: 0, disguises: [] };
}

/** Only the carried disguise goes in, and only in uniform; one comes out only with none carried. */
function disguiseBlockedReason(player: PlayerState, direction: LockerDirection, id: DisguiseId): string | null {
  const carried = carriedDisguise(player);
  if (direction === 'take') return carried === null ? null : DISGUISE_CARRY_REFUSAL;
  return carried === id && player.wardrobe.equipped !== 'default' ? UNIFORM_FIRST_REASON : null;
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
  // Glasses are no tool: the only thing to do with them is finish the job.
  if (!held) return handsFullReason(state, playerId);
  const stored = player.locker.tool;
  return stored ? `Your locker already holds the ${TOOL_LABELS[stored]}` : null;
}

type Pockets = PlayerState['pockets'];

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

function move(player: PlayerState, direction: LockerDirection, item: LockerItem): PlayerState | null {
  const { staff, pockets, locker } = player;
  const storing = direction === 'store';
  if (item.kind === 'disguise') {
    // Ownership stays in `wardrobe.unlocked`; the locker only says where it is.
    const { disguiseId } = item;
    if (storing) {
      if (carriedDisguise(player) !== disguiseId) return null;
      return { ...player, locker: { ...locker, disguises: [...locker.disguises, disguiseId] } };
    }
    if (!locker.disguises.includes(disguiseId)) return null;
    return { ...player, locker: { ...locker, disguises: locker.disguises.filter((id) => id !== disguiseId) } };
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
    pockets: storing ? moved.from : moved.to,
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
  if (lockerBlockedReason(state, playerId, direction, item) !== null) return state;
  const next = move(player, direction, item);
  return next ? { ...state, players: { ...state.players, [playerId]: next } } : state;
}
