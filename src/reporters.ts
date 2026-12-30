import type { DisguiseId } from './sim/types';
import type { XZ } from './world/crowd';
import { AREA_SPECS, areaDoorways, type AreaSpec, type Rect } from './world/doorRegistry';
import { distanceOnFloor, floorOf, inRect, placeOf, sameFloor, stairEndAt } from './world/floors';

/** A room customers never enter. */
interface StaffArea {
  bounds: readonly Rect[];
  /** The middle of each doorway, in walls that belong to no room's bounds. */
  doorways: readonly XZ[];
  /** The spot outside its door where a reporter waits. */
  waitPoint: XZ;
  otherWaits?: AreaSpec['otherWaits'];
}

export const staffAreas = (specs: readonly AreaSpec[]): StaffArea[] => specs
  .filter((area) => !area.customers)
  .map((area) => ({
    bounds: area.bounds,
    doorways: areaDoorways(area),
    waitPoint: area.waitPoint!,
    otherWaits: area.otherWaits,
  }));

export const STAFF_AREAS: readonly StaffArea[] = staffAreas(AREA_SPECS);

/** A reporter this close to where it is headed is waiting there, not walking. */
const REPORT_WAITING_RADIUS_M = 0.2;

/** This near the middle of a doorway, a guard stands in the doorway. */
const IN_DOORWAY_M = 0.4;

/** The staff room the point is in, or in the doorway of. */
const staffAreaAt = (p: XZ, areas: readonly StaffArea[]): StaffArea | undefined =>
  areas.find(({ bounds }) => bounds.some((b) => inRect(p, b))) ??
  areas.find(({ doorways }) => doorways.some((d) => distanceOnFloor(p, d) <= IN_DOORWAY_M));

/** Where a reporter waits for the guard at `p`, or null if he is in no staff room. */
function waitPointFor(p: XZ, areas: readonly StaffArea[]): XZ | null {
  const area = staffAreaAt(p, areas);
  return area ? (area.otherWaits?.find(({ bounds }) => bounds.some((b) => inRect(p, b))) ?? area).waitPoint : null;
}

/** Spec 4.4: a report lands at this age even if no guard was reached. */
export const REPORT_TIMEOUT_SECONDS = 25;

/** A reporter this close to a guard has reached Security. */
export const REPORT_ARRIVE_RADIUS_M = 1.5;

export const REPORT_WITNESS_TOAST = 'Someone saw that — they\'re heading for security.';

/** A customer walking to Security about a tamper they saw. */
export interface PendingReport {
  npcId: string;
  /** The outfit worn at the time of the act: the one flagged on landing. */
  outfit: DisguiseId;
  /** Where the tamper happened: the guards are alerted there. */
  at: XZ;
  elapsed: number;
}

/**
 * Spec 4.4: a judged tamper seen only by a customer becomes a report. A guard's
 * line of sight stays immediate (tamperOutcome), and job actions are never judged.
 */
export function tamperReported(legitimate: boolean, guardSees: boolean, customerWitness: boolean): boolean {
  return !legitimate && !guardSees && customerWitness;
}

export function queueReport(
  reports: readonly PendingReport[],
  npcId: string,
  outfit: DisguiseId,
  at: XZ,
): PendingReport[] {
  return [...reports, { npcId, outfit, at: placeOf(at), elapsed: 0 }];
}

/**
 * Ages every report by `dt`. A report lands once its reporter is within
 * REPORT_ARRIVE_RADIUS_M of a guard (`distanceToGuard` is null with no guard
 * or no reporter), or at REPORT_TIMEOUT_SECONDS regardless. Each lands once.
 */
export function stepReports(
  reports: readonly PendingReport[],
  dt: number,
  distanceToGuard: (npcId: string) => number | null,
): { pending: PendingReport[]; landed: PendingReport[] } {
  const pending: PendingReport[] = [];
  const landed: PendingReport[] = [];
  for (const report of reports) {
    const next = { ...report, elapsed: report.elapsed + dt };
    const distance = distanceToGuard(report.npcId);
    const arrived = distance !== null && distance <= REPORT_ARRIVE_RADIUS_M;
    if (arrived || next.elapsed + 1e-9 >= REPORT_TIMEOUT_SECONDS) landed.push(next);
    else pending.push(next);
  }
  return { pending, landed };
}

/** How far the reporter at `from` is from the nearest guard on the same floor, for `stepReports`; null with none there. */
export function nearestGuardDistance(from: XZ, guards: readonly XZ[]): number | null {
  const nearest = Math.min(Infinity, ...guards.map((guard) => distanceOnFloor(guard, from)));
  return Number.isFinite(nearest) ? nearest : null;
}

/**
 * Reporters prefer guards on their own floor, meeting guards on stairs at a landing.
 * If nobody is there they can use the public casino stairs. For a guard in a staff
 * area they wait outside the door.
 */
export function reporterDestination(
  from: XZ, guards: readonly XZ[], areas: readonly StaffArea[] = STAFF_AREAS,
): XZ | null {
  const byDistance = guards.map((guard) => stairEndAt(guard, floorOf(from)) ?? guard)
    .filter((guard) => sameFloor(guard, from))
    .sort((a, b) => distanceOnFloor(a, from) - distanceOnFloor(b, from));
  const nearest = byDistance.find((guard) => !staffAreaAt(guard, areas)) ?? byDistance[0];
  if (nearest) {
    const wait = waitPointFor(nearest, areas);
    return placeOf(wait && sameFloor(wait, from) ? wait : nearest);
  }
  // Customers can take the public stairs in either direction, but not enter the basement.
  const otherFloor = guards.find((guard) => floorOf(guard) >= 0 && !staffAreaAt(guard, areas));
  if (otherFloor && floorOf(from) >= 0) return placeOf(otherFloor);
  const wait = guards.map((guard) => waitPointFor(guard, areas))
    .find((point) => point !== null && (sameFloor(point, from) || (floorOf(point) === 0 && floorOf(from) === 1)));
  return wait ? placeOf(wait) : null;
}

/**
 * A reporter that has walked its route heads for wherever its destination is
 * now. One already standing there stays put, so waiting costs no re-routing.
 */
export function rerouteReporters(
  reports: readonly PendingReport[],
  npcs: {
    reportWalkDone(npcId: string): boolean;
    getAgent(npcId: string): Readonly<XZ> | null;
    startReport(npcId: string, target: XZ): boolean;
  },
  guards: readonly XZ[],
): void {
  for (const { npcId } of reports) {
    if (!npcs.reportWalkDone(npcId)) continue;
    const npc = npcs.getAgent(npcId);
    const target = npc ? reporterDestination(npc, guards) : null;
    if (npc && target && distanceOnFloor(target, npc) > REPORT_WAITING_RADIUS_M) {
      npcs.startReport(npcId, target);
    }
  }
}

export function clearReports(): PendingReport[] {
  return [];
}

/**
 * Teardown (shift end, run restart, catch): cancels each in-flight reporter
 * once and drops every report, so none of them can land afterwards.
 */
export function dropReports(
  reports: readonly PendingReport[],
  cancel: (npcId: string) => void,
): PendingReport[] {
  const cancelled = new Set<string>();
  for (const { npcId } of reports) {
    if (cancelled.has(npcId)) continue;
    cancelled.add(npcId);
    cancel(npcId);
  }
  return clearReports();
}
