import type { DisguiseId } from './sim/types';
import { EMPLOYEE_RESTROOM_BOUNDS } from './world/employeeRestroom';
import { EMPLOYEE_ROOM_BOUNDS } from './world/employeeRoom';
import { MAINTENANCE_ROOM_BOUNDS } from './world/maintenanceCloset';
import { SECURITY_DOOR_FRONT, SECURITY_ROOM_BOUNDS } from './world/securityRoom';

type Point = { x: number; z: number };

/** The lobby in front of a North wall staff room's door. */
const lobbyWaitPoint = (room: { doorXMin: number; doorXMax: number; maxZ: number }): Point =>
  ({ x: (room.doorXMin + room.doorXMax) / 2, z: room.maxZ + 1.8 });

/** Rooms customers never enter, each with the lobby spot in front of its door where a reporter waits. */
export const STAFF_AREAS: readonly {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  waitPoint: Point;
}[] = [
  ...[MAINTENANCE_ROOM_BOUNDS, EMPLOYEE_ROOM_BOUNDS].map((bounds) => ({ bounds, waitPoint: lobbyWaitPoint(bounds) })),
  // V3C2: the security room's door is on the lobby's east wall; its guard nav front node.
  { bounds: SECURITY_ROOM_BOUNDS, waitPoint: { ...SECURITY_DOOR_FRONT } },
  // V4B: the employee restroom is entered through the employee room.
  { bounds: EMPLOYEE_RESTROOM_BOUNDS, waitPoint: lobbyWaitPoint(EMPLOYEE_ROOM_BOUNDS) },
];

/** A reporter this close to where it is headed is waiting there, not walking. */
const REPORT_WAITING_RADIUS_M = 0.2;

const staffAreaAt = ({ x, z }: Point) => STAFF_AREAS.find(({ bounds: b }) =>
  x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);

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
  at: { x: number; z: number };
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
  at: { x: number; z: number },
): PendingReport[] {
  return [...reports, { npcId, outfit, at: { x: at.x, z: at.z }, elapsed: 0 }];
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

/**
 * Where a reporter at `from` walks: the nearest guard outside the staff areas
 * (customers never go in), else the lobby in front of the door the nearest
 * guard is behind. Null with no guards.
 */
export function reporterDestination(from: Point, guards: readonly Point[]): Point | null {
  const distance = (guard: Point) => Math.hypot(guard.x - from.x, guard.z - from.z);
  const byDistance = [...guards].sort((a, b) => distance(a) - distance(b));
  const nearest = byDistance.find((guard) => !staffAreaAt(guard)) ?? byDistance[0];
  if (!nearest) return null;
  const { x, z } = staffAreaAt(nearest)?.waitPoint ?? nearest;
  return { x, z };
}

/**
 * A reporter that has walked its route heads for wherever its destination is
 * now. One already standing there stays put, so waiting costs no re-routing.
 */
export function rerouteReporters(
  reports: readonly PendingReport[],
  npcs: {
    reportWalkDone(npcId: string): boolean;
    getAgent(npcId: string): Readonly<Point> | null;
    startReport(npcId: string, target: Point): boolean;
  },
  guards: readonly Point[],
): void {
  for (const { npcId } of reports) {
    if (!npcs.reportWalkDone(npcId)) continue;
    const npc = npcs.getAgent(npcId);
    const target = npc ? reporterDestination(npc, guards) : null;
    if (npc && target && Math.hypot(target.x - npc.x, target.z - npc.z) > REPORT_WAITING_RADIUS_M) {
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
