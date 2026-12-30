import type { XZ } from './crowd';
import type { SearchArea, SearchPoint } from './doorRegistry';
import { DOOR_AIM_M, FOLLOW_DOOR_RADIUS_M, distanceOnFloor, flatDistance, inRect, nearness, placeOf, sameFloor, shifted } from './floors';

/**
 * Where a guard looks for a wanted player he has lost, and how often a camera
 * calls for guards (pure: no three, no rapier).
 */

/** A guard remembers the player's moves over this long before he lost them. */
export const SIGHT_TRAIL_SECONDS = 0.5;
/** A player who moved less than this over the trail has no heading. */
export const HEADING_MIN_MOVE_M = 0.2;
/** How far past the last sighting he goes: the first of these he can walk. */
export const LAST_KNOWN_LEAD_STEPS_M = [2, 1.5, 1, 0.5] as const;
/** An area may have its own. */
export { FOLLOW_DOOR_RADIUS_M };
/** Out on the floor he turns about on the spot for this long. */
export const GUARD_SEARCH_SECONDS = 3;
/** Looking round him he turns this fast (radians a second). */
export const GUARD_LOOK_TURN_RATE = Math.PI * 2 / 3;
/** Come to a point of a room, he first turns this fast to face its way: who he is after may be running on. */
export const GUARD_FACE_TURN_RATE = Math.PI * 2;
/** He stands this long at each point of a room: with a 110 degree view, long enough to see all round him. */
export const AREA_POINT_LOOK_SECONDS = 2.2;
/** A room he searches for this long, from reaching his first point in it, or longer if it has more than two. */
export const GUARD_AREA_SEARCH_SECONDS = 6;
/** The walk from one point of a room to the next, at most. */
const POINT_WALK_SECONDS = 0.95;

/** How long he searches a room of `points` points: time for a look round from each. */
export const areaSearchSeconds = (points: number): number =>
  Math.max(GUARD_AREA_SEARCH_SECONDS, points * AREA_POINT_LOOK_SECONDS + (points - 1) * POINT_WALK_SECONDS);

/** Points nearer than this to the first one show him nothing more. */
const SAME_POINT_M = 1;
/**
 * The search of an area too big to be seen from a point or two: from `spot`, where the player was
 * heading when last seen at `seen`, or from the point nearest to it if `spot` is null; then always
 * on to the nearest one left, those back the way the player came last. Without `stop` he only goes
 * past the spot, and the round starts at the first point after it. `walk` is in metres on foot; from
 * where nobody can walk to any point it is the straight distance that counts.
 */
export function pointsFromSighting(
  points: readonly SearchPoint[], seen: XZ, spot: SearchPoint | null, walk: (from: XZ, to: XZ) => number, stop = true,
): SearchPoint[] {
  const cutOff = (from: XZ) => !points.some((p) => Number.isFinite(walk(from, p)));
  const start = spot ?? seen;
  const lead = spot ? flatDistance(seen, spot) : 0;
  /** Going from `seen` to `spot` took him farther from it. */
  const metres = spot && (cutOff(spot) || cutOff(seen)) ? distanceOnFloor : walk;
  const behind = new Set(lead > EPS ? points.filter((p) => metres(spot!, p) - metres(seen, p) > lead / 2) : []);
  const left = points.filter((p) => !spot || !stop || distanceOnFloor(p, spot) >= SAME_POINT_M);
  const order: SearchPoint[] = spot && stop ? [spot] : [];
  while (left.length > 0) {
    const from = order[order.length - 1] ?? start;
    const ahead = left.filter((p) => !behind.has(p));
    const far = cutOff(from) ? distanceOnFloor : walk;
    const next = (ahead.length > 0 ? ahead : left).reduce((best, p) => (far(from, p) < far(from, best) ? p : best));
    order.push(next);
    left.splice(left.indexOf(next), 1);
  }
  return order;
}

/** A camera that sees the wanted player calls this many guards... */
export const CAMERA_REPORT_GUARDS = 2;
/** ...and again this often while it still does. */
export const CAMERA_REPORT_INTERVAL_S = 2;

/** Seen this near a doorway's middle and in no area, the player was in the doorway. */
const IN_DOORWAY_M = 0.5;
/** So far apart he looks along the line to a door for a wall. */
const LINE_STEP_M = 0.25;
const EPS = 1e-9;

/** Where the player was seen, and when (seconds on the guards' clock). */
export interface Sighting extends XZ { t: number }

/** The way the player went over the trail's last 0.5 s (a unit vector), or null if they hardly moved. */
export function headingFromTrail(trail: readonly Sighting[]): XZ | null {
  if (trail.length < 2) return null;
  const last = trail[trail.length - 1];
  const first = trail.find((s) => last.t - s.t <= SIGHT_TRAIL_SECONDS + EPS)!;
  const dx = last.x - first.x;
  const dz = last.z - first.z;
  const moved = Math.hypot(dx, dz);
  return moved < HEADING_MIN_MOVE_M - EPS ? null : { x: dx / moved, z: dz / moved };
}

const ahead = (from: XZ, heading: XZ, d: number): XZ => shifted(from, heading.x * d, heading.z * d);

/** Up to 2 m past the sighting along the heading, as far as `canWalk` allows. */
export function projectLastKnown(seen: XZ, heading: XZ | null, canWalk: (a: XZ, b: XZ) => boolean): XZ {
  if (heading) {
    for (const lead of LAST_KNOWN_LEAD_STEPS_M) {
      const goal = ahead(seen, heading, lead);
      if (canWalk(seen, goal)) return goal;
    }
  }
  return placeOf(seen);
}

export const isInside = (p: XZ, { bounds }: SearchArea) => bounds.some((r) => inRect(p, r));

function goesThrough(seen: XZ, heading: XZ, area: SearchArea, doorways: readonly XZ[], inside?: SearchArea): boolean {
  return doorways.some((door) => {
    const dx = door.x - seen.x;
    const dz = door.z - seen.z;
    const dist = distanceOnFloor(door, seen);
    if (dist > (area.followRadiusM ?? FOLLOW_DOOR_RADIUS_M)) return false;
    // From round a corner of the area they were in, the door is behind a wall.
    for (let on = dist - 1; inside && on > 0; on -= LINE_STEP_M) {
      if (!isInside({ ...placeOf(seen), x: seen.x + (dx * on) / dist, z: seen.z + (dz * on) / dist }, inside)) return false;
    }
    // How near the heading passes to the doorway's middle; behind him, he is only getting farther.
    const forward = dx * heading.x + dz * heading.z;
    const miss = forward > 0 ? Math.abs(dx * heading.z - dz * heading.x) : dist;
    // A step past the door he may already be beyond a wall beside it, coming at a slant: half a step then.
    return miss <= DOOR_AIM_M && [1, 0.5].some((past) => isInside(ahead(seen, heading, dist + past), area));
  });
}

/** How far outside the area the point is; 0 inside, and Infinity on another floor. */
const outsideBy = ({ x, z, floor }: XZ, { bounds }: SearchArea): number =>
  Math.min(Infinity, ...bounds.filter((r) => sameFloor({ floor }, r)).map((r) => Math.hypot(Math.max(r.minX - x, 0, x - r.maxX), Math.max(r.minZ - z, 0, z - r.maxZ))));

const allDoorways = ({ doorways, passages = [] }: SearchArea): XZ[] =>
  [...doorways, ...passages.map(({ door }) => door).filter((door) => !doorways.includes(door))];

/** In the area's doorway, which is in no area itself, and not on the way out. */
const isInDoorway = (seen: XZ, heading: XZ, area: SearchArea) =>
  allDoorways(area).some((door) => distanceOnFloor(door, seen) <= IN_DOORWAY_M) &&
  outsideBy(ahead(seen, heading, 1), area) <= outsideBy(seen, area) + EPS;

/** The area's ways in from the area `inside`, where the player was. */
const waysInFrom = (inside: SearchArea | undefined, area: SearchArea): readonly XZ[] => (area.from === inside?.id ? area.doorways
  : (area.passages ?? []).filter(({ from }) => from === inside?.id).map(({ door }) => door));

/**
 * Seen for so short a time that nobody knows which way they were going: the area
 * beyond the doorway they stood in, out of the area they were in. Else null.
 */
export function beyondDoorway(seen: XZ, areas: readonly SearchArea[]): SearchArea | null {
  const inside = areas.find((area) => isInside(seen, area));
  if (!inside) return null;
  return areas.find((area) => area !== inside && waysInFrom(inside, area).some((door) => distanceOnFloor(door, seen) <= IN_DOORWAY_M)) ?? null;
}

/**
 * The area to search for a player last seen at `seen`: the one whose door they
 * were going through, else the one they were in, or in the doorway of, else null.
 * A door counts only from the side it opens from: the next room's is behind a wall.
 */
export function followThrough(seen: XZ, heading: XZ | null, areas: readonly SearchArea[]): SearchArea | null {
  // The door first: one follow area can open off another.
  const inside = areas.find((area) => isInside(seen, area));
  const entered = heading &&
    areas.find((area) => area !== inside && goesThrough(seen, heading, area, waysInFrom(inside, area), inside));
  return entered || (inside ??
    (heading && areas.find((area) => isInDoorway(seen, heading, area))) ?? null);
}

/**
 * The area with its points in turn from the way in nearest to where the player was seen, so that a
 * guard after them doesn't go round to another door for the first one. The same with one way in, or
 * if its search starts from the sighting anyway.
 */
export function fromWayIn(area: SearchArea, seen: XZ): SearchArea {
  const doorways = allDoorways(area);
  if (area.fromSighting || doorways.length < 2) return area;
  const door = doorways.reduce((best, d) => (nearness(d, seen) < nearness(best, seen) ? d : best));
  return { ...area, points: [...area.points].sort((a, b) => nearness(door, a) - nearness(door, b)) };
}

/** Times the calls of a camera that sees the wanted player: at once, then every `intervalS`. */
export class CameraSightingClock {
  /** Seconds to the next call. */
  private left = 0;

  constructor(private readonly intervalS: number = CAMERA_REPORT_INTERVAL_S) {}

  /** True when a call is due. An unseen frame makes the next sighting call at once. */
  step(dt: number, seenWanted: boolean): boolean {
    if (!seenWanted) {
      this.left = 0;
      return false;
    }
    this.left -= dt;
    if (this.left > EPS) return false;
    this.left = this.intervalS;
    return true;
  }

  reset(): void {
    this.left = 0;
  }
}

/** What decides whether the cameras call for guards. `camerasSee` runs only for a wanted player. */
export interface CameraSight {
  wanted: boolean;
  /** A guard already walks the caught player: nobody is looking for them. */
  escorted: boolean;
  camerasSee: () => boolean;
}

/** Whether a camera calls for guards this frame. Skip it while the guards are paused. */
export function cameraReportDue(clock: CameraSightingClock, dt: number, sight: CameraSight): boolean {
  return clock.step(dt, sight.wanted && !sight.escorted && sight.camerasSee());
}
