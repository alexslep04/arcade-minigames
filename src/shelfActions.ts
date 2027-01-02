/** `E` on a bay of the storage hall's shelves: puts down what is in hand, or takes what is there. */
import { LOCAL_PLAYER_ID } from './sim/config';
import { heldItem } from './sim/equipment';
import type { Action, GameState, ShelfBayId } from './sim/types';
import { describeHeld } from './ui/toolbarModel';

export interface ShelfActionDeps {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
  sound: { playUiClick(): void };
}

/** Says nothing when the sim refuses: the prompt already tells why. */
export function pressShelfBay(bay: ShelfBayId, { getState, applyAction, toast, sound }: ShelfActionDeps): void {
  const before = getState();
  const there = before.shelves.stored[bay]?.item;
  const item = there ?? heldItem(before, LOCAL_PLAYER_ID);
  if (!item || applyAction({ type: there ? 'SHELF_TAKE' : 'SHELF_PUT', playerId: LOCAL_PLAYER_ID, bay }) === before) return;
  sound.playUiClick();
  toast(there ? `Took the ${describeHeld(item)}.` : `Left the ${describeHeld(item)} on the shelf.`, 2500);
}
