/** Pure view model for the locker window (no DOM, no three). */
import { heldItem, MISSING_EQUIPMENT_FINE_CENTS, TOOL_LABELS } from '../sim/equipment';
import { lockerBlockedReason, type LockerDirection } from '../sim/locker';
import type { DisguiseId, GameState, LockerItem, PlayerId, PlayerState } from '../sim/types';
import { carriedDisguises, DISGUISES } from '../sim/wardrobe';
import { cash, plushieRow, securityKeyLabel, walletLabel } from './inventoryModel';
import { describeHeld } from './toolbarModel';

export interface LockerRow {
  /** What the row's button moves; null for glasses and job items, which cannot be stored. */
  item: LockerItem | null;
  label: string;
  /** Why the move is refused, or null when the button works. */
  blocked: string | null;
}

export interface LockerView {
  carrying: LockerRow[];
  stored: LockerRow[];
  /** What becomes of a stored tool at the end of the shift, or null when none is stored. */
  storedToolNote: string | null;
  /** Nothing carried and nothing stored. */
  empty: boolean;
}

type Row = { item: LockerItem; label: string };

function disguiseRow(disguiseId: DisguiseId): Row {
  const { icon, name } = DISGUISES[disguiseId];
  return { item: { kind: 'disguise', disguiseId }, label: `${icon} ${name}` };
}

/** Wallets, then keycards (one row each), then the plushies; radios are not lockable. */
function pocketRows(
  { wallets, plushies, securityKeys }: Pick<PlayerState['pockets'], 'wallets' | 'plushies' | 'securityKeys'>,
  shift: number,
): Row[] {
  const rows: Row[] = wallets.map((wallet) => (
    { item: { kind: 'wallet', walletId: wallet.id }, label: walletLabel(wallet) }
  ));
  for (const key of securityKeys) {
    rows.push({ item: { kind: 'key', shift: key.shift }, label: securityKeyLabel(key, shift) });
  }
  if (plushies > 0) rows.push({ item: { kind: 'plushie' }, label: plushieRow(plushies).label });
  return rows;
}

function storedToolNote(tool: PlayerState['locker']['tool']): string | null {
  if (!tool) return null;
  if (tool === 'skimmer') return 'A stored Skimmer stays here across shifts.';
  if (tool === 'wireClippers') return 'Stored Wire Clippers stay here across shifts.';
  return `A stored tool still counts as not returned: ${cash(MISSING_EQUIPMENT_FINE_CENTS)} from your next shift's starting cash.`;
}

export function buildLockerView(state: GameState, playerId: PlayerId): LockerView {
  const player = state.players[playerId];
  const { pockets, locker } = player;
  const row = (direction: LockerDirection) =>
    ({ item, label }: Row): LockerRow =>
      ({ item, label, blocked: lockerBlockedReason(state, playerId, direction, item) });

  // Only carried disguises can go in: the locker's own are listed on its side.
  const carrying = [
    ...carriedDisguises(player).map(disguiseRow),
    ...pocketRows(pockets, state.shift),
  ].map(row('store'));
  const held = heldItem(state, playerId);
  if (held?.kind === 'tool') {
    carrying.unshift(row('store')({ item: { kind: 'tool' }, label: describeHeld(held) }));
  } else if (held) {
    carrying.unshift({
      item: null,
      label: held.kind === 'glasses'
        ? `${held.count} ${held.count === 1 ? 'glass' : 'glasses'}`
        : describeHeld(held),
      blocked: lockerBlockedReason(state, playerId, 'store', { kind: 'tool' }),
    });
  }

  const stored = [
    ...(locker.tool ? [{ item: { kind: 'tool' } as const, label: TOOL_LABELS[locker.tool] }] : []),
    ...locker.disguises.map(disguiseRow),
    ...pocketRows(locker, state.shift),
  ].map(row('take'));
  return {
    carrying,
    stored,
    storedToolNote: storedToolNote(locker.tool),
    empty: carrying.length === 0 && stored.length === 0,
  };
}
