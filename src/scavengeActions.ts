/**
 * The player's side of scavenging: hold Interact on a glinting spot to search
 * it, then a toast and a sound for what was there. Never witness-checked:
 * searching is not a crime.
 */
import { LOCAL_PLAYER_ID, SEARCH_HOLD_SECONDS } from './sim/config';
import type { Action, Find, GameState } from './sim/types';
import { HoldToAct } from './stealthFlow';
import { isScavengeSpotId } from './world/interactables';
import { SCAVENGE_SPOTS } from './world/scavengeSpots';

function foundLabel(find: Find): string {
  if (find.kind === 'tickets') return `${find.tickets} tickets`;
  if (find.kind === 'wallet') return 'a lost wallet';
  return find.cents < 100 ? `${find.cents}¢` : `$${(find.cents / 100).toFixed(2)}`;
}

export function findToast(find: Find, where: string): string {
  const found = `Found ${foundLabel(find)} ${where}.`;
  return find.kind === 'wallet'
    ? `${found} Return it at the Prize Counter, sell it to Dez, or empty it.`
    : found;
}

export interface ScavengeActionDeps {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
  sound: { playCoinInsert(): void; playTicketPayout(): void; playCorrect(): void };
}

export class ScavengeActions {
  private readonly hold = new HoldToAct(SEARCH_HOLD_SECONDS);

  constructor(private readonly deps: ScavengeActionDeps) {}

  get progress(): number {
    return this.hold.progress;
  }

  /** Drops the search, and ignores the key until it is let go. */
  cancel(): void {
    this.hold.cancel();
  }

  /**
   * Call every frame with the real state of the Interact key, even while
   * searching is not possible (pass a null `hitId` then): a cancelled hold
   * stays cancelled until it sees the key up.
   */
  updateHold(dt: number, held: boolean, hitId: string | null): void {
    const state = this.deps.getState();
    const free = state.phase === 'shift' && !state.players[LOCAL_PLAYER_ID]?.crime.shakedownActive;
    const target = free && hitId && isScavengeSpotId(hitId) ? hitId : null;
    if (this.hold.update(dt, held, target) && target) this.search(Number(target.slice('scavenge_'.length)));
  }

  private search(spot: number): void {
    const before = this.deps.getState();
    const find = before.scavenge.spots.find((s) => s.spot === spot)?.find;
    if (this.deps.applyAction({ type: 'SEARCH_SPOT', playerId: LOCAL_PLAYER_ID, spot }) === before || !find) return;
    const { sound } = this.deps;
    if (find.kind === 'wallet') sound.playCorrect();
    else if (find.kind === 'tickets') sound.playTicketPayout();
    else sound.playCoinInsert();
    this.deps.toast(findToast(find, SCAVENGE_SPOTS[spot].where), find.kind === 'wallet' ? 5500 : 3000);
  }
}
