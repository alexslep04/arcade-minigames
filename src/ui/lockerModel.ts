/** Pure view model for the locker window (no DOM, no three). */
import { heldItem, MISSING_EQUIPMENT_FINE_CENTS, TOOL_LABELS } from '../sim/equipment';
import { lockerBlockedReason, type LockerDirection } from '../sim/locker';
import type { GameState, LockerItem, PlayerId, PlayerState } from '../sim/types';
import { cash, plushieRow, walletLabel } from './inventoryModel';
import { describeHeld } from './toolbarModel';

export interface LockerRow {
  /** What the row's button moves; null for glasses, which cannot be stored. */
  item: LockerItem | null;
  label: string;
  /** Why the move is refused, or null when the button works. */
  blocked: string | null;
}

export interface LockerView {
  carrying: LockerRow[];
  stored: LockerRow[];
  /** What a stored tool costs at the end of the shift, or null when none is stored. */
  storedToolNote: string | null;
  /** Nothing carried and nothing stored. */
  empty: boolean;
}

function pocketRows(
  { wallets, plushies }: PlayerState['pockets'],
): { item: LockerItem; label: string }[] {
  const rows: { item: LockerItem; label: string }[] = wallets.map((wallet) => (
    { item: { kind: 'wallet', walletId: wallet.id }, label: walletLabel(wallet) }
  ));
  if (plushies > 0) rows.push({ item: { kind: 'plushie' }, label: plushieRow(plushies).label });
  return rows;
}

export function buildLockerView(state: GameState, playerId: PlayerId): LockerView {
  const { pockets, locker } = state.players[playerId];
  const row = (direction: LockerDirection) =>
    ({ item, label }: { item: LockerItem; label: string }): LockerRow =>
      ({ item, label, blocked: lockerBlockedReason(state, playerId, direction, item) });

  const carrying = pocketRows(pockets).map(row('store'));
  const held = heldItem(state, playerId);
  if (held?.kind === 'tool') {
    carrying.unshift(row('store')({ item: { kind: 'tool' }, label: describeHeld(held) }));
  } else if (held) {
    carrying.unshift({
      item: null,
      label: `${held.count} ${held.count === 1 ? 'glass' : 'glasses'}`,
      blocked: lockerBlockedReason(state, playerId, 'store', { kind: 'tool' }),
    });
  }

  const stored = pocketRows(locker).map(row('take'));
  if (locker.tool) stored.unshift(row('take')({ item: { kind: 'tool' }, label: TOOL_LABELS[locker.tool] }));
  return {
    carrying,
    stored,
    storedToolNote: locker.tool
      ? `A stored tool still counts as not returned: ${cash(MISSING_EQUIPMENT_FINE_CENTS)} from your next shift's starting cash.`
      : null,
    empty: carrying.length === 0 && stored.length === 0,
  };
}
