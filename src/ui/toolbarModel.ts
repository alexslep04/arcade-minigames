import { GLASSES_PER_JOB, STOCKROOM_BOXES_PER_JOB } from '../sim/config';
import { DEED_LABEL, heldItem, JOB_ITEM_LABELS, TOOL_LABELS } from '../sim/equipment';
import type { GameState, HeldItem, JobItemKind, PlayerId } from '../sim/types';

export interface ToolbarView {
  cash: string;
  tickets: string;
  quotaMet: boolean;
  /** Carried counterfeits, apart from the tickets as they never count toward quota; absent when none are carried. */
  fakes?: string;
  /** What is in the player's hands, or null when they are empty. */
  held: string | null;
}

function formatCash(cents: number): string {
  const abs = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${abs}` : `$${abs}`;
}

const JOB_ITEM_HINTS: Record<Exclude<JobItemKind, 'prize_box'>, string> = {
  trash: 'Take the trash bag to the garbage disposal in the maintenance room',
  crate: 'Bring the crate to the SOLD OUT Fizz-O-Matic',
  soap: 'Bring the refill to the empty soap dispenser',
  bottle_crate: 'Bring the bottle crate to the bartender in the Token Tap',
  ticket_roll: 'Load the ticket roll at the marked cabinet',
};

/** What is in the player's hands: a tool, the deed or a carried item by name, or a set of glasses. */
export function describeHeld(item: HeldItem): string {
  if (item.kind === 'glasses') return `Glasses ${item.count}/${GLASSES_PER_JOB}`;
  if (item.kind === 'deed') return DEED_LABEL;
  return item.kind === 'tool' ? TOOL_LABELS[item.tool] : JOB_ITEM_LABELS[item.kind];
}

/** Where the deed or a held job item goes; null for tools and empty hands. */
export function heldItemHint(item: HeldItem | null): string | null {
  if (!item || item.kind === 'tool') return null;
  if (item.kind === 'deed') return 'Carry the deed out of the front entrance';
  if (item.kind === 'glasses') {
    return `Bring all ${GLASSES_PER_JOB} glasses to the bartender (${item.count}/${GLASSES_PER_JOB})`;
  }
  return item.kind === 'prize_box'
    ? `Take the prize box to the Prize Counter (${item.delivered}/${STOCKROOM_BOXES_PER_JOB})`
    : JOB_ITEM_HINTS[item.kind];
}

/**
 * The HUD hint: where a held job item goes, else the restroom's. None with the deed in hand: the
 * objective line already says where it goes, and no change of outfit helps then.
 */
export function hudHint(item: HeldItem | null, restroomHint: string | null): string | null {
  return item?.kind === 'deed' ? null : heldItemHint(item) ?? restroomHint;
}

/** Pure view model for the bottom toolbar (no DOM, no three). */
export function buildToolbarView(
  state: GameState,
  playerId: PlayerId,
  cashOverrideCents?: number,
): ToolbarView {
  const item = heldItem(state, playerId);
  const fakes = state.players[playerId]?.pockets.counterfeits ?? 0;
  return {
    cash: formatCash(cashOverrideCents ?? state.players[playerId]?.cashCents ?? 0),
    tickets: `${state.tickets.toLocaleString()} / ${state.quota.toLocaleString()}`,
    quotaMet: state.tickets >= state.quota,
    ...(fakes > 0 ? { fakes: fakes.toLocaleString() } : {}),
    held: item && describeHeld(item),
  };
}
