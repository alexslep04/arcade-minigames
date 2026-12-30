import { flatDistance, placeOf, stairAt, type Place, type XZ } from './floors';

/** V7: where to put the player down who comes out of something: a crate, the vent, the goods lift (pure: no three, no rapier). */

/** Free floor is looked for this far round the middle, at points this far apart. */
const FREE_RADIUS_M = 6;
const FREE_STEP_M = 0.25;

/** What a place to put him down at is asked. */
export interface FreeFloor {
  /** Nothing built is in the way of his body there, walls and doors included. */
  isOpen(p: XZ): boolean;
  /** Nobody stands there. */
  isClear(p: XZ): boolean;
}

/**
 * The first of `stand` that is free, else the free floor nearest to `middle` that he could walk to
 * from one of them, people aside and never on a stair. With none, the first.
 */
export function freePlace(stand: readonly XZ[], floor: FreeFloor, middle: XZ = stand[0]): Place {
  const isFree = (p: XZ) => floor.isOpen(p) && floor.isClear(p);
  const place = stand.find(isFree);
  if (place) return placeOf(place);
  const free = stand.flatMap((from) => walkableRound(from, middle, floor.isOpen)).filter(isFree);
  free.sort((a, b) => flatDistance(a, middle) - flatDistance(b, middle));
  return placeOf(free[0] ?? stand[0]);
}

/** The points of a grid about `from` that open floor leads to from there. */
function walkableRound(from: XZ, middle: XZ, isOpen: (p: XZ) => boolean): XZ[] {
  const found: XZ[] = [];
  const seen = new Set(['0,0']);
  const next: [number, number][] = [[0, 0]];
  for (const [ix, iz] of next) {
    for (const [nx, nz] of [[ix + 1, iz], [ix - 1, iz], [ix, iz + 1], [ix, iz - 1]]) {
      const key = `${nx},${nz}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const p = { ...from, x: from.x + nx * FREE_STEP_M, z: from.z + nz * FREE_STEP_M };
      if (flatDistance(p, middle) > FREE_RADIUS_M || stairAt(p) || !isOpen(p)) continue;
      found.push(p);
      next.push([nx, nz]);
    }
  }
  return found;
}
