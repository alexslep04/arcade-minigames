/** Pure view model for the locker window (no DOM, no three). */
import { COUNTERFEIT_LABEL } from '../sim/config';
import { heldItem, MISSING_EQUIPMENT_FINE_CENTS, TOOL_LABELS } from '../sim/equipment';
import { lockerBlockedReason, type LockerDirection } from '../sim/locker';
import { extraTickets } from '../sim/savings';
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

/** Store and take steps, in cents, tickets and counterfeits. `All` always follows. */
export const LOCKER_CASH_STEPS: readonly number[] = [100, 500];
export const LOCKER_TICKET_STEPS: readonly number[] = [50, 250];
export const LOCKER_COUNTERFEIT_STEPS: readonly number[] = [100, 500];

/** One button; `item` is null when there is not that much to move. */
export interface LockerStep {
  label: string;
  item: LockerItem | null;
}

export interface LockerSavingsRow {
  kind: 'cash' | 'tickets' | 'counterfeits';
  label: string;
  carried: string;
  stored: string;
  /** Left to right; a move that is more than there is stays visible and disabled. */
  store: LockerStep[];
  take: LockerStep[];
  /** What the last store button keeps back, or why it is disabled; null when there is nothing to explain. */
  note: string | null;
}

export interface LockerView {
  /** Cash and tickets always; counterfeits when either side has any. */
  savings: LockerSavingsRow[];
  carrying: LockerRow[];
  stored: LockerRow[];
  /** What becomes of a stored tool at the end of the shift, or null when none is stored. */
  storedToolNote: string | null;
  /** Nothing carried and nothing stored, savings included. */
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
  return `A stored tool still counts as not returned: ${cash(MISSING_EQUIPMENT_FINE_CENTS)} from your cash next shift.`;
}

function steps(
  amounts: readonly number[],
  held: number,
  format: (amount: number) => string,
  itemOf: (amount: number) => LockerItem,
): LockerStep[] {
  return [
    ...amounts.map((amount) => ({ label: format(amount), item: amount <= held ? itemOf(amount) : null })),
    { label: 'All', item: held > 0 ? itemOf(held) : null },
  ];
}

const count = (n: number) => n.toLocaleString();

function savingsRows(state: GameState, { cashCents, pockets, locker }: PlayerState): LockerSavingsRow[] {
  const cashSteps = (held: number) =>
    steps(LOCKER_CASH_STEPS, held, (cents) => `$${cents / 100}`, (cents) => ({ kind: 'cash', cents }));
  const ticketSteps = (held: number) =>
    steps(LOCKER_TICKET_STEPS, held, count, (n) => ({ kind: 'tickets', count: n }));
  const extra = extraTickets(state);
  const rows: LockerSavingsRow[] = [
    {
      kind: 'cash',
      label: 'Cash',
      carried: cash(cashCents),
      stored: cash(locker.cashCents),
      store: cashSteps(cashCents),
      take: cashSteps(locker.cashCents),
      note: null,
    },
    {
      kind: 'tickets',
      label: 'Tickets',
      carried: count(state.tickets),
      stored: count(locker.tickets),
      store: [
        ...ticketSteps(state.tickets),
        { label: 'Store extra tickets', item: extra > 0 ? { kind: 'tickets', count: extra } : null },
      ],
      take: ticketSteps(locker.tickets),
      note: extra > 0
        ? `Keeps the ${count(state.quota)} you need for quota on you.`
        : "You're not over quota yet.",
    },
  ];
  if (pockets.counterfeits > 0 || locker.counterfeits > 0) {
    const fakeSteps = (held: number) =>
      steps(LOCKER_COUNTERFEIT_STEPS, held, count, (n) => ({ kind: 'counterfeits', count: n }));
    rows.push({
      kind: 'counterfeits',
      label: COUNTERFEIT_LABEL,
      carried: count(pockets.counterfeits),
      stored: count(locker.counterfeits),
      store: fakeSteps(pockets.counterfeits),
      take: fakeSteps(locker.counterfeits),
      note: null,
    });
  }
  return rows;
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
  const savings = savingsRows(state, player);
  const anySavings = savings.some(({ store, take }) => [...store, ...take].some(({ item }) => item));
  return {
    savings,
    carrying,
    stored,
    storedToolNote: storedToolNote(locker.tool),
    empty: carrying.length === 0 && stored.length === 0 && !anySavings,
  };
}
