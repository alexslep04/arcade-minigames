/**
 * The building's floors, one straight above the other, and the stairs between them (V7, pure: this
 * file imports nothing). A position says which floor it is on; one that doesn't is on the middle
 * floor. Every rule about two people, or a person and a thing, asks here before it compares x and z.
 */

/** 0 is the middle floor, -1 the basement. */
export type FloorId = -1 | 0;
/** Seen from above. A bare `THREE.Vector3` is none, for its height may be feet or eye: `placeOfFeet`, `placeOfEye`. */
export interface Place { x: number; z: number; floor?: FloorId }
export type XZ = Place;

interface OnFloor { readonly floor?: FloorId }

/** The height of each floor's ground. */
export const FLOOR_Y: Readonly<Record<FloorId, number>> = { [-1]: -4, 0: 0 };
/** Above this somebody's feet are on the middle floor: halfway down the stairs. */
const HALFWAY_Y = (FLOOR_Y[0] + FLOOR_Y[-1]) / 2;

/** Up to here a thing is the basement's: above its ceiling, and a little under the middle floor's ground. */
const BASEMENT_TOP_Y = FLOOR_Y[0] - 0.4;

/** The player's eye over his feet, and the staff's and customers' too. */
export const EYE_HEIGHT_M = 1.65;

/** Seen from above, with the ground's height at the min and the max end of `axis`; the same at both is a landing. */
export interface Flight {
  minX: number; maxX: number; minZ: number; maxZ: number;
  axis: 'x' | 'z';
  from: number;
  to: number;
}

export interface StairSpec {
  id: string;
  flights: readonly Flight[];
  top: XZ;
  bottom: XZ;
  /** The landings, top to bottom. */
  via: readonly XZ[];
}

/** No two of their flights share a point seen from above, and none lies over or under a room. */
export const STAIRS: readonly StairSpec[] = [];

/** So near the edge of a flight a point is still on it, or a point worked out to be on the edge could miss it for a rounding error. */
const EDGE_M = 1e-6;

const covers = (f: Flight, { x, z }: XZ): boolean =>
  x >= f.minX - EDGE_M && x <= f.maxX + EDGE_M && z >= f.minZ - EDGE_M && z <= f.maxZ + EDGE_M;

/** The stair the point is on, landings included, whichever floor it counts as. */
export function stairAt(p: XZ, stairs: readonly StairSpec[] = STAIRS): StairSpec | null {
  return stairs.find(({ flights }) => flights.some((flight) => covers(flight, p))) ?? null;
}

/** Where he gets off the stair he is on, for somebody of that floor; null if he is on none. */
export function stairEndAt(p: XZ, floor: FloorId, stairs: readonly StairSpec[] = STAIRS): XZ | null {
  const stair = stairAt(p, stairs);
  return stair && (floor === 0 ? stair.top : stair.bottom);
}

/** The height of the ground there: a stair's, or else its floor's. */
export function groundY(p: XZ, stairs: readonly StairSpec[] = STAIRS): number {
  const flight = stairAt(p, stairs)?.flights.find((f) => covers(f, p));
  if (!flight) return FLOOR_Y[floorOf(p)];
  const { from, to } = flight;
  const [at, min, max] = flight.axis === 'x' ? [p.x, flight.minX, flight.maxX] : [p.z, flight.minZ, flight.maxZ];
  return from + ((to - from) * (Math.min(max, Math.max(min, at)) - min)) / (max - min);
}

/** The floor of somebody whose feet are at this height. */
export function floorAtY(y: number): FloorId {
  return y < HALFWAY_Y ? -1 : 0;
}

export function floorOf({ floor = 0 }: OnFloor): FloorId {
  return floor;
}

export function sameFloor(a: OnFloor, b: OnFloor): boolean {
  return floorOf(a) === floorOf(b);
}

/** No flight is steeper than this, in metres down for each along. */
export const STEEPEST_FLIGHT = 1;
/** One step's height, for somebody at the very edge of a stair. */
const STEP_Y = 0.2;

/**
 * Whether two people, or a person and a thing, can see, reach or get in the way of each other at
 * all. Every such rule comes through here, `distanceOnFloor` included.
 *
 * On a stair the floor somebody counts as says nothing: he is between the two. He meets whoever a
 * flight could lead to from where he is, on the stair or off it: all along his own flight, round
 * the landing, upstairs near its top end and downstairs near its foot. He meets nobody far over
 * his head or under his feet, be it beside the stair's deep end or on the flight that turns back
 * beside his. Off the stairs only people of one floor meet.
 */
export function floorsMeet(a: XZ, b: XZ, stairs: readonly StairSpec[] = STAIRS): boolean {
  if (!stairAt(a, stairs) && !stairAt(b, stairs)) return sameFloor(a, b);
  return Math.abs(groundY(a, stairs) - groundY(b, stairs)) <= flatDistance(a, b) * STEEPEST_FLIGHT + STEP_Y;
}

/** Metres seen from above, whatever the floors: the length of a leg, or the least any walk can be. */
export function flatDistance(a: XZ, b: XZ): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Metres in a straight line seen from above; Infinity between floors that don't meet there. */
export function distanceOnFloor(a: XZ, b: XZ, stairs: readonly StairSpec[] = STAIRS): number {
  return floorsMeet(a, b, stairs) ? flatDistance(a, b) : Infinity;
}

const place = (x: number, z: number, floor: FloorId): Place => (floor === 0 ? { x, z } : { x, z, floor });

/** A copy of a position, its floor included; the middle one goes without saying. */
export function placeOf(p: XZ): Place {
  return place(p.x, p.z, floorOf(p));
}

/** The floor somebody there counts as: on a stair by its height, whatever `p` says, so it changes halfway. */
export function floorUnderfoot(p: XZ, stairs: readonly StairSpec[] = STAIRS): FloorId {
  return stairAt(p, stairs) ? floorAtY(groundY(p, stairs)) : floorOf(p);
}

/** The point that far from `p`, on the ground he gets to by walking there: down a stair, say. */
export function shifted(p: XZ, dx: number, dz: number): Place {
  const x = p.x + dx;
  const z = p.z + dz;
  return place(x, z, floorUnderfoot({ x, z, floor: floorUnderfoot(p) }));
}

/**
 * The ground of a straight walk from `from` to `to`: its ends and, between them, where it comes to
 * another slope. Null when it ends on another floor than `to` is on, or the two don't meet at all.
 */
export function groundPath(from: XZ, to: XZ, stairs: readonly StairSpec[] = STAIRS): XZ[] | null {
  if (!floorsMeet(from, to, stairs)) return null;
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const turns: number[] = [];
  for (const { minX, maxX, minZ, maxZ } of stairs.flatMap(({ flights }) => flights)) {
    let [enter, leave] = [0, 1];
    for (const [at, d, min, max] of [[from.x, dx, minX, maxX], [from.z, dz, minZ, maxZ]]) {
      if (d === 0) {
        if (at < min || at > max) leave = -1;
        continue;
      }
      const [a, b] = [(min - at) / d, (max - at) / d];
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter < leave) turns.push(enter, leave);
  }
  const path: XZ[] = [from];
  let floor = floorUnderfoot(from, stairs);
  for (const t of turns.filter((at) => at > 0 && at < 1).sort((a, b) => a - b)) {
    const p = { x: from.x + dx * t, z: from.z + dz * t, floor };
    floor = floorUnderfoot(p, stairs);
    path.push({ ...p, floor });
  }
  if (floorUnderfoot({ x: to.x, z: to.z, floor }, stairs) !== floorUnderfoot(to, stairs)) return null;
  return [...path, to];
}

/**
 * Walks him `share` of the way to `to`: all of it (1) puts him there, on its floor. Every step of a
 * guard or a worker goes through here, so his floor changes on the stairs under him, not only at
 * the points of his route.
 */
export function walkTowards(who: Place, to: XZ, share: number): void {
  const { x, z, floor } = share === 1 ? to : shifted(who, (to.x - who.x) * share, (to.z - who.z) * share);
  who.x = x;
  who.z = z;
  who.floor = floorUnderfoot({ x, z, floor });
}

/** A rectangle of one floor, seen from above. */
export interface FloorRect { minX: number; maxX: number; minZ: number; maxZ: number; floor?: FloorId }

/** The floor a thing at this height belongs to: all of a storey, up to the next one's ground. */
export function storeyAtY(y: number): FloorId {
  return y < BASEMENT_TOP_Y ? -1 : 0;
}

/** More than any two points of the building are apart. */
const OTHER_FLOOR_M = 1000;

/** For sorting by distance: whatever the point meets comes before anything on another floor. */
export function nearness(a: XZ, b: XZ): number {
  return flatDistance(a, b) + (floorsMeet(a, b) ? 0 : OTHER_FLOOR_M);
}

export function inRect(p: XZ, r: FloorRect): boolean {
  return sameFloor(p, r) && p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;
}

/** Where somebody is whose feet are at this point of the world. */
export function placeOfFeet(p: { x: number; y: number; z: number }): Place {
  return placeOf({ x: p.x, z: p.z, floor: floorAtY(p.y) });
}

/** Where the player is whose eye is there. */
export function placeOfEye(eye: { x: number; y: number; z: number }): Place {
  return placeOf({ x: eye.x, z: eye.z, floor: floorAtY(eye.y - EYE_HEIGHT_M) });
}

/** The eye level of somebody standing there. */
export function eyeLevelAt(p: XZ): number {
  return groundY(p) + EYE_HEIGHT_M;
}

/** A floor this little over his feet is still under him, or he would drop through it for a rounding error. */
const UNDERFOOT_M = 0.05;

/**
 * The ground under somebody who is at the height `y` there: a stair's, or else the highest floor's
 * that isn't over him. Unlike a place's floor, which changes halfway down a stair, this never lifts
 * anybody from the basement to the floor above it. The player walks, falls and lands by it.
 */
export function groundBelow(x: number, z: number, y: number, stairs: readonly StairSpec[] = STAIRS): number {
  return groundY({ x, z, floor: y < FLOOR_Y[0] - UNDERFOOT_M ? -1 : 0 }, stairs);
}

/** The underside of the middle floor's slab. The basement's ceilings hang under it. */
export const SLAB_BOTTOM_Y = -0.55;

/** A slab seen from above, without the flights that go through it: the pieces that are left, whole where there is no stair. */
export function cutForStairs(slab: FloorRect, stairs: readonly StairSpec[] = STAIRS): FloorRect[] {
  let pieces: FloorRect[] = [slab];
  for (const hole of stairs.flatMap(({ flights }) => flights)) pieces = pieces.flatMap((piece) => cut(piece, hole));
  return pieces;
}

/** What is left of `r` round the hole: strips West and East of it, and between them North and South of it. */
function cut(r: FloorRect, hole: FloorRect): FloorRect[] {
  const minX = Math.max(r.minX, hole.minX);
  const maxX = Math.min(r.maxX, hole.maxX);
  const minZ = Math.max(r.minZ, hole.minZ);
  const maxZ = Math.min(r.maxZ, hole.maxZ);
  if (minX >= maxX || minZ >= maxZ) return [r];
  return [
    { ...r, maxX: minX }, { ...r, minX: maxX },
    { minX, maxX, minZ: r.minZ, maxZ: minZ }, { minX, maxX, minZ: maxZ, maxZ: r.maxZ },
  ].filter((piece) => piece.maxX - piece.minX > 1e-6 && piece.maxZ - piece.minZ > 1e-6);
}
