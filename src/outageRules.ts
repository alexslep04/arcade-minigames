/** V4 F3: what a power outage changes for crime. Pure. */
import {
  BYSTANDER_WITNESS_M,
  GUARD_SIGHT_M,
  OUTAGE_BYSTANDER_WITNESS_M,
  OUTAGE_GUARD_SIGHT_M,
  OUTAGE_POCKET_ZONE_SCALE,
} from './sim/config';

/** What E on a machine without power says. */
export const POWER_OUT_TOAST = "The power's out.";
export const POWER_BACK_TOAST = 'The lights are back on.';
export const CAMERAS_BACK_TOAST = 'The security cameras are back online.';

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
