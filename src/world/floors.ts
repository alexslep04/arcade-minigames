import { FLOOR_Y, flatDistance, floorAtY, floorOf, placeOf, sameFloor, type FloorId, type Place, type XZ } from './crowd';

/**
 * The building's floors, one straight above the other, and the stairs between them (V7, pure: no
 * three, no rapier). A position says which floor it is on; one that doesn't is on the middle floor.
 */

export {
  FLOOR_Y, distanceOnFloor, flatDistance, floorAtY, floorOf, floorsMeet, placeOf, sameFloor, shifted,
  type FloorId, type FloorMark, type Place,
} from './crowd';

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

/** A rectangle of one floor, seen from above. */
export interface FloorRect { minX: number; maxX: number; minZ: number; maxZ: number; floor?: FloorId }

/** The floor a thing at this height belongs to: all of a storey, up to the next one's ground. */
export function storeyAtY(y: number): FloorId {
  return y < BASEMENT_TOP_Y ? -1 : 0;
}

/** More than any two points of the building are apart. */
const OTHER_FLOOR_M = 1000;

/** For sorting by distance: whatever is on the point's own floor comes before anything on another. */
export function nearness(a: XZ, b: XZ): number {
  return flatDistance(a, b) + (sameFloor(a, b) ? 0 : OTHER_FLOOR_M);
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

const covers = (f: Flight, { x, z }: XZ): boolean => x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ;

/** The stair the point is on, landings included, whichever floor it counts as. */
export function stairAt(p: XZ, stairs: readonly StairSpec[] = STAIRS): StairSpec | null {
  return stairs.find(({ flights }) => flights.some((flight) => covers(flight, p))) ?? null;
}

/** The height of the ground there: a stair's, or else its floor's. */
export function groundY(p: XZ, stairs: readonly StairSpec[] = STAIRS): number {
  const flight = stairAt(p, stairs)?.flights.find((f) => covers(f, p));
  if (!flight) return FLOOR_Y[floorOf(p)];
  const { from, to } = flight;
  const [at, min, max] = flight.axis === 'x' ? [p.x, flight.minX, flight.maxX] : [p.z, flight.minZ, flight.maxZ];
  return from + ((to - from) * (at - min)) / (max - min);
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
