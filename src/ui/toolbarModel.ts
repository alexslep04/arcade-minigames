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

/** What is in the player's hands: a tool with any coins, or a set of glasses. */
export function describeHeld(item: HeldItem): string {
  if (item.kind === 'glasses') return `Glasses ${item.count}/${GLASSES_PER_JOB}`;
  const tool = TOOL_LABELS[item.tool];
  return item.coinCents > 0 ? `${tool} + ${formatCash(item.coinCents)} coins` : tool;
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
