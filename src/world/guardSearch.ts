import type { XZ } from './crowd';
import type { SearchArea } from './doorRegistry';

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
/** Last seen this near a doorway and heading for it, the player went through. */
export const FOLLOW_DOOR_RADIUS_M = 2.5;
/** Out on the floor he turns about on the spot for this long. */
export const GUARD_SEARCH_SECONDS = 3;
/** A room he searches for this long, from reaching his first point in it. */
export const GUARD_AREA_SEARCH_SECONDS = 6;
/** He stands this long at each point of a room. */
export const AREA_POINT_LOOK_SECONDS = 1.5;
/** A camera that sees the wanted player calls this many guards... */
export const CAMERA_REPORT_GUARDS = 2;
/** ...and again this often while it still does. */
export const CAMERA_REPORT_INTERVAL_S = 2;

/** A heading points at a doorway when it passes this near its middle: about half a door, less a body. */
const DOOR_AIM_M = 0.6;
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

const ahead = (from: XZ, heading: XZ, d: number): XZ => ({ x: from.x + heading.x * d, z: from.z + heading.z * d });

/** Up to 2 m past the sighting along the heading, as far as `canWalk` allows. */
export function projectLastKnown(seen: XZ, heading: XZ | null, canWalk: (a: XZ, b: XZ) => boolean): XZ {
  if (heading) {
    for (const lead of LAST_KNOWN_LEAD_STEPS_M) {
      const goal = ahead(seen, heading, lead);
      if (canWalk(seen, goal)) return goal;
    }
  }
  return { x: seen.x, z: seen.z };
}

const isInside = ({ x, z }: XZ, { bounds }: SearchArea) =>
  bounds.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);

function goesThrough(seen: XZ, heading: XZ, area: SearchArea): boolean {
  return area.doorways.some((door) => {
    const dx = door.x - seen.x;
    const dz = door.z - seen.z;
    const dist = Math.hypot(dx, dz);
    if (dist > FOLLOW_DOOR_RADIUS_M) return false;
    // How near the heading passes to the doorway's middle; behind him, he is only getting farther.
    const forward = dx * heading.x + dz * heading.z;
    const miss = forward > 0 ? Math.abs(dx * heading.z - dz * heading.x) : dist;
    return miss <= DOOR_AIM_M && isInside(ahead(seen, heading, dist + 1), area);
  });
}

/**
 * The area to search for a player last seen at `seen`: the one whose door they
 * were going through, else the one they were in, else null.
 */
export function followThrough(seen: XZ, heading: XZ | null, areas: readonly SearchArea[]): SearchArea | null {
  // The door first: one follow area can open off another.
  const entered = heading && areas.find((area) => !isInside(seen, area) && goesThrough(seen, heading, area));
  return entered || (areas.find((area) => isInside(seen, area)) ?? null);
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
