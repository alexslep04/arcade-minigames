/**
 * The player's side of the thefts in the staff wing and the security room: hold
 * Interact on the desk drawer, a stockroom crate or the evidence locker to take
 * what is there. Being seen as it is taken is what counts, not while the hold fills.
 */
import { LOCAL_PLAYER_ID, WING_HOLD_RANGE_M, WING_HOLD_SECONDS } from './sim/config';
import type { Action, GameState } from './sim/types';
import { DISGUISES } from './sim/wardrobe';
import { HoldToAct, SEEN_SUFFIX } from './stealthFlow';
import type { XZ } from './world/crowd';
import { evidenceSummary, wingContext, wingPropPrompt, type WingPropId } from './world/interactables';
import { EVIDENCE_LOCKER } from './world/securityRoom';
import { OFFICE_DESK_DRAWER, STOCKROOM_DISGUISE_CRATE, STOCKROOM_TICKET_CRATE } from './world/staffWingLayout';

export type WingHoldId = Exclude<WingPropId, 'office_safe' | 'stockroom_boxes'>;

/** Where each hold is done from. */
export const WING_HOLD_STANDS: Readonly<Record<WingHoldId, XZ>> = {
  office_desk_drawer: OFFICE_DESK_DRAWER.stand,
  stockroom_ticket_crate: STOCKROOM_TICKET_CRATE.stand,
  stockroom_disguise_crate: STOCKROOM_DISGUISE_CRATE.stand,
  evidence_locker: EVIDENCE_LOCKER.stand,
};

export function isWingHoldId(id: string): id is WingHoldId {
  return Object.prototype.hasOwnProperty.call(WING_HOLD_STANDS, id);
}

const TOO_FAR_TOAST = 'Step closer.';

function takeAction(id: WingHoldId, witnessed: boolean): Action {
  const by = { playerId: LOCAL_PLAYER_ID, witnessed };
  switch (id) {
    case 'office_desk_drawer': return { type: 'DESK_DRAWER_TAKE', ...by };
    case 'stockroom_ticket_crate': return { type: 'STOCKROOM_TAKE', choice: 'tickets', ...by };
    case 'stockroom_disguise_crate': return { type: 'STOCKROOM_TAKE', choice: 'disguise', ...by };
    case 'evidence_locker': return { type: 'EVIDENCE_TAKE', ...by };
  }
}

/** What the take gave, from the state before and after it; no full stop. */
function takenText(id: WingHoldId, before: GameState, after: GameState): string {
  const [was, now] = [before.players[LOCAL_PLAYER_ID], after.players[LOCAL_PLAYER_ID]];
  const tickets = after.tickets - before.tickets;
  switch (id) {
    case 'office_desk_drawer': return 'Took an Override Card';
    case 'stockroom_ticket_crate': return `Took ${tickets} tickets from the stockroom`;
    case 'stockroom_disguise_crate': {
      const outfit = now.wardrobe.unlocked.find((d) => !was.wardrobe.unlocked.includes(d));
      return `Took a new outfit: ${outfit ? DISGUISES[outfit].name : ''}`;
    }
    case 'evidence_locker': return `Took back the evidence: ${evidenceSummary({
      cashCents: now.cashCents - was.cashCents,
      tickets,
      wallets: now.pockets.wallets.length - was.pockets.wallets.length,
    })}`;
  }
}

export interface StaffWingActionDeps {
  getState(): GameState;
  dispatch(action: Action): void;
  /** Security or a bystander sees the player now. */
  witnessed(): boolean;
  /** Sends the guards to where the player stands. */
  alertGuards(): void;
  toast(message: string, durationMs?: number): void;
  sound: { playCoinInsert(): void; playWrong(): void };
}

export class StaffWingActions {
  private hold: { id: WingHoldId; stand: XZ; timer: HoldToAct } | null = null;

  constructor(private readonly deps: StaffWingActionDeps) {}

  get active(): WingHoldId | null {
    return this.hold?.id ?? null;
  }

  get progress(): number {
    return this.hold?.timer.progress ?? 0;
  }

  cancel(): void {
    this.hold = null;
  }

  /** A press of Interact on the prop: starts its hold, or says why there is nothing to take. */
  start(id: WingHoldId, stand: XZ): void {
    this.cancel();
    if (!this.free()) return;
    const { prompt, actionable } = wingPropPrompt(id, wingContext(this.deps.getState(), LOCAL_PLAYER_ID));
    if (actionable) this.hold = { id, stand, timer: new HoldToAct(WING_HOLD_SECONDS) };
    else this.refuse(prompt);
  }

  /**
   * Call every frame. `holding`: the key is down and the player still aims at the prop.
   * A hold that breaks needs a new press.
   */
  update(dt: number, player: XZ, holding: boolean): void {
    if (!this.hold) return;
    const { id, stand, timer } = this.hold;
    const near = Math.hypot(player.x - stand.x, player.z - stand.z) <= WING_HOLD_RANGE_M;
    if (!holding || !near || !this.free()) {
      // The prompt shows from farther off than the hold reaches.
      if (holding && !near && timer.progress === 0 && this.free()) this.refuse(TOO_FAR_TOAST);
      this.cancel();
      return;
    }
    if (!timer.update(dt, true, id)) return;
    this.cancel();
    this.take(id);
  }

  /** In a shift, and not in Security's hands. */
  private free(): boolean {
    const state = this.deps.getState();
    return state.phase === 'shift' && state.players[LOCAL_PLAYER_ID]?.crime.shakedownActive === false;
  }

  private refuse(reason: string): void {
    this.deps.sound.playWrong();
    this.deps.toast(reason, 2500);
  }

  private take(id: WingHoldId): void {
    const witnessed = this.deps.witnessed();
    const before = this.deps.getState();
    this.deps.dispatch(takeAction(id, witnessed));
    const after = this.deps.getState();
    if (after === before) return;
    const taken = takenText(id, before, after);
    this.deps.sound.playCoinInsert();
    if (witnessed) {
      this.deps.alertGuards();
      this.deps.toast(`${taken}${SEEN_SUFFIX}`, 4500);
    } else {
      this.deps.toast(`${taken}.`, 3500);
    }
  }
}
