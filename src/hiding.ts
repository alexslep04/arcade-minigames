/**
 * V7 B: the player's side of hiding in a big crate: holding Interact to get in, the look through
 * the slit, what he hears in there, and every way out. The rules are in `world/hideCrates.ts`.
 */
import { HoldToAct, escortBlockedToast } from './stealthFlow';
import { WALK_PHASE_PER_METER } from './world/characterRig';
import { flatDistance, type XZ } from './world/floors';
import { freePlace, type FreeFloor } from './world/freePlace';
import {
  foundOutcome,
  lookAhead,
  lookThroughSlit,
  loudnessAt,
  type FoundOutcome,
  type HideCrate,
  type HideCrateId,
  type Hunt,
  type Look,
} from './world/hideCrates';

export const HIDE_HOLD_SECONDS = 0.8;
export const CLIMB_OUT_SECONDS = 0.5;
export const HIDE_PROMPT = 'Hold [E] Hide';
export const CLIMB_OUT_PROMPT = '[E] Climb Out';
export const BEING_OPENED_REFUSAL = 'Security is opening this one';
export const BACK_TO_WORK_TOAST = 'Guard: "Out of there. Back to work."';

/** Between two steps of a guard, as his legs go: half a turn of his walk each. */
const STEP_LENGTH_M = Math.PI / WALK_PHASE_PER_METER;

/** Modes he stays in the crate for: hiding itself, and what comes back to it. */
const INSIDE_MODES: ReadonlySet<string> = new Set(['hiding', 'pause', 'inventory']);

export interface HidingDeps {
  crates(): readonly HideCrate[];
  player: {
    /** Where he stands. */
    place(): XZ;
    /** His eye at the crate's slit, and his body off the floor. His view is turned by `turn`. */
    putIn(crate: HideCrate): void;
    /** On his feet there, looking the way he looked. */
    putOut(at: XZ): void;
    look(): Look;
    turn(look: Look): void;
  };
  floor: FreeFloor;
  guards: {
    /** Where their bodies are. */
    bodies(): readonly (XZ & { readonly id: string })[];
    /** One of them has knocked on it, and the lid is about to come up. */
    isOpening(id: HideCrateId): boolean;
    /** The player, last at `seenAt`, has got into it: who saw him comes to open it. */
    watchCrate(id: HideCrateId, seenAt: XZ): void;
    /** He has got out before the eyes of the one who was opening it. */
    sawHimLeave(id: HideCrateId): void;
  };
  sealed?(id: HideCrateId): boolean;
  distance?(crate: XZ, from: XZ): number;
  escorted(): boolean;
  hunt(): Hunt;
  /** The usual catch by that guard. He is out of the crate by then. */
  catchPlayer(guardId: string): void;
  /** He is out, by himself or forced: back to walking. Not called when a change of mode got him out. */
  onOut(): void;
  toast(message: string, durationMs?: number): void;
  /** Loudness in (0, 1]. */
  sound: { playCrateLid(): void; playFootstep(loudness: number): void; playKnock(loudness: number): void; playWrong(): void };
  looks: {
    /** The lid goes up and falls to again. */
    openLid(id: HideCrateId): void;
    /** What only somebody inside sees of a crate; null for none. */
    showInside(id: HideCrateId | null): void;
  };
}

export class HidingController {
  private readonly hold = new HoldToAct(HIDE_HOLD_SECONDS);
  /** This press has been told why not. */
  private refused = false;
  /** `leaving`: seconds till he is out; null while he stays. */
  private inside: { readonly crate: HideCrate; leaving: number | null } | null = null;
  /** Each guard's last place, and how far he has walked since his last step. */
  private readonly gaits = new Map<string, { at: XZ; walked: number }>();

  constructor(private readonly deps: HidingDeps) {}

  /** How full the hold to get in is, 0 to 1. */
  get progress(): number {
    return this.hold.progress;
  }

  get crateId(): HideCrateId | null {
    return this.inside?.crate.id ?? null;
  }

  /** Nobody sees him, and he has no body. Until he stands outside again. */
  playerHidden(): boolean {
    return this.inside !== null;
  }

  /** Why he can't get into it now, or null when he can. */
  refusal(id: HideCrateId): string | null {
    if (this.deps.escorted()) return escortBlockedToast();
    return this.deps.guards.isOpening(id) ? BEING_OPENED_REFUSAL : null;
  }

  /**
   * Call every frame with the real state of the Interact key, inside a crate too, and what he aims
   * at, null when he can't act on it: a press that did something does nothing more until it ends.
   */
  updateHold(dt: number, held: boolean, hitId: string | null): void {
    if (!held) this.refused = false;
    const crate = this.inside ? undefined : this.find(hitId);
    if (held && crate && !this.refused && this.refusal(crate.id) !== null) {
      this.refused = true;
      this.hold.cancel();
      this.enter(crate.id);
    }
    if (this.hold.update(dt, held, crate?.id ?? null) && crate) this.enter(crate.id);
  }

  /** Into the crate at once, whatever he carries. False, saying why, when it is refused. */
  enter(id: string): boolean {
    const crate = this.find(id);
    if (!crate || this.inside) return false;
    const refusal = this.refusal(crate.id);
    if (refusal !== null) {
      this.deps.sound.playWrong();
      this.deps.toast(refusal, 2500);
      return false;
    }
    const { player, guards, sound, looks } = this.deps;
    const seenAt = player.place();
    guards.watchCrate(crate.id, seenAt);
    this.inside = { crate, leaving: null };
    this.gaits.clear();
    sound.playCrateLid();
    looks.openLid(crate.id);
    looks.showInside(crate.id);
    player.putIn(crate);
    player.turn(lookAhead(crate));
    return true;
  }

  /** A fresh press of Interact inside: he starts to climb out. False if he can't, or does already. */
  leave(): boolean {
    if (!this.inside || this.inside.leaving !== null) return false;
    if (this.deps.sealed?.(this.inside.crate.id)) {
      this.deps.toast('Wait for the lift doors to open', 1800);
      return false;
    }
    this.inside.leaving = CLIMB_OUT_SECONDS;
    this.deps.sound.playCrateLid();
    this.deps.looks.openLid(this.inside.crate.id);
    return true;
  }

  /** Every frame the guards move in: 0, or not at all, while Pause or a window stops them. */
  step(dt: number): void {
    if (!this.inside) return;
    const { leaving } = this.inside;
    const crate = this.find(this.inside.crate.id)!;
    const { player, guards } = this.deps;
    const look = player.look();
    const allowed = lookThroughSlit(crate, look);
    if (allowed !== look) player.turn(allowed);
    this.hearSteps(crate);
    if (leaving === null || this.deps.sealed?.(crate.id)) return;
    this.inside.leaving = leaving - dt;
    if (this.inside.leaving > 1e-9) return;
    this.forceOut();
    if (guards.isOpening(crate.id)) guards.sawHimLeave(crate.id);
  }

  /** Out at once: a restart, or anything else that can't wait for him to climb. */
  forceOut(): void {
    if (this.getOut()) this.deps.onOut();
  }

  /** Call with every change of mode, before it: any but hiding, Pause and the inventory gets him out. */
  enterMode(mode: string): void {
    if (mode !== 'walking') this.hold.cancel();
    if (!INSIDE_MODES.has(mode)) this.getOut();
  }

  /** A guard knocks on a crate, this one or another. */
  knock(id: HideCrateId): void {
    const crate = this.find(id);
    if (!this.inside || !crate) return;
    const loudness = loudnessAt(this.find(this.inside.crate.id)!, crate, this.deps.distance);
    if (loudness > 0) this.deps.sound.playKnock(loudness);
  }

  /** That guard has lifted the lid. What came of it for the player, null when he isn't in there. */
  lidOpened(id: HideCrateId, guardId: string): FoundOutcome | null {
    if (this.crateId !== id) return null;
    const outcome = foundOutcome(this.deps.hunt());
    this.forceOut();
    if (outcome === 'caught') this.deps.catchPlayer(guardId);
    else this.deps.toast(BACK_TO_WORK_TOAST, 3000);
    return outcome;
  }

  private find(id: string | null): HideCrate | undefined {
    return id === null ? undefined : this.deps.crates().find((crate) => crate.id === id);
  }

  /** On his feet beside it. False if he was in none. */
  private getOut(): boolean {
    if (!this.inside) return false;
    const crate = this.find(this.inside.crate.id)!;
    this.inside = null;
    // The press that got him out, still down, starts no new hold.
    this.hold.cancel();
    this.deps.looks.showInside(null);
    this.deps.player.putOut(freePlace(crate.stand.map((p) => ({ ...p, floor: crate.floor })), this.deps.floor, crate));
    return true;
  }

  /** A step for every stride a guard has walked, as loud as he is near. */
  private hearSteps(crate: HideCrate): void {
    for (const { id, x, z, floor } of this.deps.guards.bodies()) {
      const at = { x, z, floor };
      const gait = this.gaits.get(id);
      if (!gait) {
        this.gaits.set(id, { at, walked: 0 });
        continue;
      }
      gait.walked += flatDistance(gait.at, at);
      gait.at = at;
      if (gait.walked < STEP_LENGTH_M) continue;
      gait.walked %= STEP_LENGTH_M;
      const loudness = loudnessAt(crate, at, this.deps.distance);
      if (loudness > 0) this.deps.sound.playFootstep(loudness);
    }
  }
}
