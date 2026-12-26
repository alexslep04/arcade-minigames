import { GLASSES_PER_JOB } from '../sim/config';
import { heldItem, TOOL_LABELS } from '../sim/equipment';
import type { GameState, HeldItem, PlayerId } from '../sim/types';

export interface ToolbarView {
  cash: string;
  tickets: string;
  quotaMet: boolean;
  /** What is in the player's hands, or null when they are empty. */
  held: string | null;
}

function formatCash(cents: number): string {
  const abs = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${abs}` : `$${abs}`;
}

/** What is in the player's hands: a tool by name, or a set of glasses. */
export function describeHeld(item: HeldItem): string {
  return item.kind === 'glasses' ? `Glasses ${item.count}/${GLASSES_PER_JOB}` : TOOL_LABELS[item.tool];
}

/** Where a held job item goes, for the HUD hint; null for tools and empty hands. */
export function heldItemHint(item: HeldItem | null): string | null {
  return item?.kind === 'glasses'
    ? `Bring all ${GLASSES_PER_JOB} glasses to the bartender (${item.count}/${GLASSES_PER_JOB})`
    : null;
}

/** Pure view model for the bottom toolbar (no DOM, no three). */
export function buildToolbarView(
  state: GameState,
  playerId: PlayerId,
  cashOverrideCents?: number,
): ToolbarView {
  const item = heldItem(state, playerId);
  return {
    cash: formatCash(cashOverrideCents ?? state.players[playerId]?.cashCents ?? 0),
    tickets: `${state.tickets.toLocaleString()} / ${state.quota.toLocaleString()}`,
    quotaMet: state.tickets >= state.quota,
    held: item && describeHeld(item),
  };
}
