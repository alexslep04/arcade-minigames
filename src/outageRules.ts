/** V4 F3: what a power outage changes for crime. Pure. */
import {
  BYSTANDER_WITNESS_M,
  GUARD_SIGHT_M,
  OUTAGE_BYSTANDER_WITNESS_M,
  OUTAGE_GUARD_SIGHT_M,
  OUTAGE_POCKET_ZONE_SCALE,
} from './sim/config';
import type { LockedRoomId } from './sim/staffWing';
import { SEEN_SUFFIX } from './stealthFlow';

/** What E on a machine without power says. */
export const POWER_OUT_TOAST = "The power's out.";
export const POWER_CUT_TOAST = 'Lights out! You cut the power.';
export const POWER_CUT_SEEN_TOAST = `Lights out${SEEN_SUFFIX}`;
export const CAMERA_CUT_TOAST = 'Camera wires cut. Every monitor shows NO SIGNAL.';
export const CAMERA_CUT_SEEN_TOAST = `Camera wires cut${SEEN_SUFFIX}`;
export const POWER_BACK_TOAST = 'The lights are back on.';
export const CAMERAS_BACK_TOAST = 'The security cameras are back online.';
export const HELD_IN_THE_DARK_TOAST = 'Guard: "Nobody moves till the lights come back on."';
export const HELD_IN_THE_DARK_OBJECTIVE = 'Held by Security until the power comes back';

/** With no cabinet to play in the dark, a caught player is held on the spot until the power is back. */
export function escortStartPhase(outage: boolean): 'held' | 'walking' {
  return outage ? 'held' : 'walking';
}

/** How far customers and workers, and guards, see a crime. The cameras run on backup power and keep their own range. */
export function witnessRanges(outage: boolean): { bystanderM: number; guardM: number } {
  return outage
    ? { bystanderM: OUTAGE_BYSTANDER_WITNESS_M, guardM: OUTAGE_GUARD_SIGHT_M }
    : { bystanderM: BYSTANDER_WITNESS_M, guardM: GUARD_SIGHT_M };
}

/** How far a guard sees a crime judged at `range`: the dark never makes it farther. */
export function guardSightRange(outage: boolean, range = GUARD_SIGHT_M): number {
  return outage ? Math.min(range, OUTAGE_GUARD_SIGHT_M) : range;
}

/** Whether somebody sees a lift. In an outage only Security can; no bystander is asked. */
export function pickpocketWitnessed({ outage, bystanders, security }: {
  outage: boolean;
  bystanders: () => boolean;
  security: () => boolean;
}): boolean {
  return (!outage && bystanders()) || security();
}

/** How much wider the prize zones of a lift are that starts now. */
export function pocketZoneScale(outage: boolean): number {
  return outage ? OUTAGE_POCKET_ZONE_SCALE : 1;
}

/**
 * A job pass that ends while the player is in its room, because the job is done or somebody else
 * did it, still lets them walk out. Coming back in takes a new one.
 */
export class JobPassGrace {
  /** The room a pass was last held in, until the player leaves it. */
  private room: LockedRoomId | null = null;

  /** Once a frame, whatever is going on. `room`: where the player is; `hasPass`: for that room, now. */
  step(room: LockedRoomId | null, hasPass: boolean): boolean {
    if (hasPass) this.room = room;
    else if (room !== this.room) this.room = null;
    return hasPass || this.room !== null;
  }

  reset(): void {
    this.room = null;
  }
}
