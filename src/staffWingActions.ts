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
import {
  OFFICE_DESK_DRAWER,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_TICKET_CRATE,
  type WingPropSpot,
} from './world/staffWingLayout';

export type WingHoldId = Exclude<WingPropId, 'office_safe' | 'stockroom_boxes'>;

/** Where each hold's prop is, and where it is meant to be used from. */
export const WING_HOLD_SPOTS: Readonly<Record<WingHoldId, WingPropSpot>> = {
  office_desk_drawer: OFFICE_DESK_DRAWER,
  stockroom_ticket_crate: STOCKROOM_TICKET_CRATE,
  stockroom_disguise_crate: STOCKROOM_DISGUISE_CRATE,
  evidence_locker: EVIDENCE_LOCKER,
};

export function isWingHoldId(id: string): id is WingHoldId {
  return Object.prototype.hasOwnProperty.call(WING_HOLD_SPOTS, id);
}

/** Near the spot's stand, or near any side of the prop itself. */
function inReach({ x, z, w, d, stand }: WingPropSpot, player: XZ): boolean {
  const toStand = Math.hypot(player.x - stand.x, player.z - stand.z);
  const toProp = Math.hypot(
    Math.max(0, Math.abs(player.x - x) - w / 2),
    Math.max(0, Math.abs(player.z - z) - d / 2),
  );
  return Math.min(toStand, toProp) <= WING_HOLD_RANGE_M;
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
      return outfit ? `Took a new outfit: ${DISGUISES[outfit].name}` : 'Took a new outfit';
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
  private hold: { id: WingHoldId; timer: HoldToAct } | null = null;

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
  start(id: WingHoldId): void {
    this.cancel();
    if (!this.free()) return;
    const { prompt, actionable } = wingPropPrompt(id, wingContext(this.deps.getState(), LOCAL_PLAYER_ID));
    if (actionable) this.hold = { id, timer: new HoldToAct(WING_HOLD_SECONDS) };
    else this.refuse(prompt);
  }

  /**
   * Call every frame. `holding`: the key is down and the player still aims at the prop.
   * A hold that breaks needs a new press.
   */
  update(dt: number, player: XZ, holding: boolean): void {
    if (!this.hold) return;
    const { id, timer } = this.hold;
    const near = inReach(WING_HOLD_SPOTS[id], player);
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
