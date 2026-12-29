/**
 * V4 F1–F2: hold Interact on one of the electrical room's panels, wire clippers in hand, to cut
 * the power or the cameras' wires. Being seen as it is cut is what counts, not while the hold fills.
 */
import {
  CAMERA_CUT_SEEN_TOAST,
  CAMERA_CUT_TOAST,
  POWER_CUT_SEEN_TOAST,
  POWER_CUT_TOAST,
} from './outageRules';
import { LOCAL_PLAYER_ID, SABOTAGE_HOLD_SECONDS } from './sim/config';
import { isPowerOut } from './sim/power';
import type { Action, GameState } from './sim/types';
import { HoldToAct, TOO_FAR_TOAST } from './stealthFlow';
import { ELECTRICAL_CAMERA_PANEL, ELECTRICAL_MAIN_PANEL } from './world/basementLayout';
import type { XZ } from './world/crowd';
import { electricalPanelPrompt, type ElectricalPanelId } from './world/interactables';
import { inHoldReach, type ElectricalPanelSpot } from './world/staffWingLayout';

export type SabotageId = ElectricalPanelId;

export const SABOTAGE_SPOTS: Readonly<Record<SabotageId, ElectricalPanelSpot>> = {
  electrical_main_panel: ELECTRICAL_MAIN_PANEL,
  electrical_camera_panel: ELECTRICAL_CAMERA_PANEL,
};

const CUTS = {
  electrical_main_panel: { type: 'POWER_CUT', toast: POWER_CUT_TOAST, seen: POWER_CUT_SEEN_TOAST },
  electrical_camera_panel: { type: 'CAMERA_CUT', toast: CAMERA_CUT_TOAST, seen: CAMERA_CUT_SEEN_TOAST },
} as const satisfies Record<SabotageId, unknown>;

export interface SabotageActionDeps {
  getState(): GameState;
  dispatch(action: Action): void;
  /** Security or a bystander sees the player now. */
  witnessed(): boolean;
  /** A cut somebody saw: the guards come. */
  onSeen(): void;
  /** `message` may name a key as a token (`[Hold F]`). */
  toast(message: string, durationMs?: number): void;
  sound: { playUiClick(): void; playWrong(): void };
}

export class SabotageActions {
  private hold: { id: SabotageId; timer: HoldToAct } | null = null;

  constructor(private readonly deps: SabotageActionDeps) {}

  get active(): SabotageId | null {
    return this.hold?.id ?? null;
  }

  get progress(): number {
    return this.hold?.timer.progress ?? 0;
  }

  cancel(): void {
    this.hold = null;
  }

  /** A press of Interact on the panel: starts its hold, or says why there is nothing to cut. */
  start(id: SabotageId): boolean {
    this.cancel();
    if (!this.free()) return false;
    if (!this.canCut(id)) {
      this.refuse(electricalPanelPrompt(this.deps.getState(), LOCAL_PLAYER_ID, id).prompt);
      return false;
    }
    this.hold = { id, timer: new HoldToAct(SABOTAGE_HOLD_SECONDS) };
    return true;
  }

  /**
   * Call every frame, `dt` at the player's hold rate. `holding`: the key is down and the player
   * still aims at the panel. A hold that breaks needs a new press.
   */
  update(dt: number, player: XZ, holding: boolean): void {
    if (!this.hold) return;
    const { id, timer } = this.hold;
    const near = inHoldReach(SABOTAGE_SPOTS[id], player);
    const able = holding && this.free() && this.canCut(id);
    if (!able || !near) {
      // The prompt shows from farther off than the hold reaches.
      if (able && timer.progress === 0) this.refuse(TOO_FAR_TOAST);
      this.cancel();
      return;
    }
    if (!timer.update(dt, true, id)) return;
    this.cancel();
    this.cut(id);
  }

  /** In a shift, and not in Security's hands. */
  private free(): boolean {
    const state = this.deps.getState();
    return state.phase === 'shift' && state.players[LOCAL_PLAYER_ID]?.crime.shakedownActive === false;
  }

  /** What the panel's prompt offers, except the Restore Power job, which is the work key's. */
  private canCut(id: SabotageId): boolean {
    const state = this.deps.getState();
    if (id === 'electrical_main_panel' && isPowerOut(state)) return false;
    return electricalPanelPrompt(state, LOCAL_PLAYER_ID, id).actionable;
  }

  private refuse(reason: string): void {
    this.deps.sound.playWrong();
    this.deps.toast(reason, 2500);
  }

  private cut(id: SabotageId): void {
    // First: a live camera sees its own wires cut, and a guard the lights go out.
    const witnessed = this.deps.witnessed();
    const before = this.deps.getState();
    const { type, toast, seen } = CUTS[id];
    this.deps.dispatch({ type, playerId: LOCAL_PLAYER_ID, witnessed });
    if (this.deps.getState() === before) return;
    this.deps.sound.playUiClick();
    this.deps.toast(witnessed ? seen : toast, witnessed ? 4500 : 3500);
    if (witnessed) this.deps.onSeen();
  }
}
