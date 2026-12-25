/**
 * The player's side of scavenging: hold Interact on a glinting spot to search
 * it, then a toast and a sound for what was there, and the same for returning
 * or emptying a lost wallet. Searching is never witness-checked: it is not a
 * crime. Emptying a wallet is, when Security sees it (V3C2 §3.2); no customer
 * reports it.
 */
import { LOCAL_PLAYER_ID, SEARCH_HOLD_SECONDS, WALLET_RETURN_TICKETS } from './sim/config';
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
    ? `${found} Return it at the Lost & Found, sell it to Dez, or empty it.`
    : found;
}

export interface ScavengeActionDeps {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
  sound: { playCoinInsert(): void; playTicketPayout(): void; playCorrect(): void; playLose(): void };
  /** Security (a guard) sees the player now. */
  securitySees(): boolean;
  /** Sends the guards to where the player stands. */
  alertGuards(): void;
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

  /** Hands the oldest carried wallet in at the Lost & Found. */
  returnWallet(): void {
    const wallet = this.deps.getState().players[LOCAL_PLAYER_ID]?.pockets.wallets[0];
    if (!wallet || !this.settle({ type: 'RETURN_WALLET', playerId: LOCAL_PLAYER_ID, walletId: wallet.id })) return;
    this.deps.sound.playTicketPayout();
    this.deps.toast(`Lost & Found: "Aren't you a sweetheart!" +${WALLET_RETURN_TICKETS} Tickets.`, 4000);
  }

  /** Keeps the cash out of one carried wallet; in sight of Security that is a crime. */
  emptyWallet(walletId: string): void {
    const wallet = this.deps.getState().players[LOCAL_PLAYER_ID]?.pockets.wallets.find((w) => w.id === walletId);
    if (!wallet || !this.settle({ type: 'EMPTY_WALLET', playerId: LOCAL_PLAYER_ID, walletId })) return;
    this.deps.sound.playCoinInsert();
    const emptied = `Emptied the wallet: +$${(wallet.cashCents / 100).toFixed(2)}.`;
    if (!this.deps.securitySees()) {
      this.deps.toast(`${emptied} That's hot cash.`, 4000);
      return;
    }
    this.deps.applyAction({ type: 'MARK_OUTFIT_WANTED', playerId: LOCAL_PLAYER_ID });
    this.deps.alertGuards();
    this.deps.sound.playLose();
    this.deps.toast(`${emptied} Security saw you empty that wallet!`, 4500);
  }

  /** Applies `action`; false when the sim refused it. */
  private settle(action: Action): boolean {
    const before = this.deps.getState();
    return this.deps.applyAction(action) !== before;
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
