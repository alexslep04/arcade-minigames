import * as THREE from 'three';
import type { XZ } from '../../src/world/crowd';
import { EYE_HEIGHT_M, SOUTH_STAIRS, WEST_STAIRS, flatDistance, floorOf, groundY, placeOf, walkTowards, type Place } from '../../src/world/floors';
import { DT, guardArcade, startAgain } from './guardArcade';

/** Chases through the door of either stairs, a guard some metres behind the player. */

const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const { top, via, bottom } = SOUTH_STAIRS;
const [MOUTH, WEST, MOUTH_NORTH] = [below(-1.5, 23.6), below(-27.1, 15.4), below(-1.5, 3.6)];

interface Way { from: XZ; back: XZ; line: readonly XZ[] }
const down = (...line: XZ[]): Way => ({ from: { x: top.x, z: 19 }, back: { x: 0, z: -1 }, line: [top, ...via, bottom, MOUTH, ...line] });
const up = (...line: XZ[]): Way => ({ from: below(6, 23.6), back: { x: -1, z: 0 }, line: [bottom, ...[...via].reverse(), top, ...line] });

/** Where he runs from the door or the foot of the stairs, and stays. */
export const WAYS = {
  'down, South and West': down(below(-1.5, 27.2), below(-27.1, 27.2), WEST),
  'down, North and West': down(below(-1.5, 3.6), below(-27.1, 3.6), WEST),
  'down, into the storage hall': down(below(-1.5, 20), below(-8, 20), below(-10.8, 23.9)),
  'up, to the North': up({ x: 9.5, z: 12 }, { x: 10, z: 0 }),
  'up, North and West': up({ x: 9.5, z: 12 }, { x: 10, z: 0 }, { x: -1, z: 0 }),
} satisfies Record<string, Way>;
export type WayName = keyof typeof WAYS;

const west = WEST_STAIRS;
const PASSAGE = below(-27.1, 3.6);
const downWest = (...line: XZ[]): Way => ({
  from: { x: -27.2, z: -25.4 }, back: { x: 1, z: 0 }, line: [west.top, ...west.via, west.bottom, PASSAGE, ...line],
});
const upWest = (...line: XZ[]): Way => ({
  from: below(-27.2, -15), back: { x: 0, z: 1 }, line: [west.bottom, ...[...west.via].reverse(), west.top, ...line],
});
/** The same by the West stairs, from the staff hallway or its passage. */
export const WEST_WAYS = {
  'down, North and East': downWest(MOUTH_NORTH, below(-1.5, 15.4)),
  'down, West and South': downWest(below(-27.1, 27.2), below(-14, 27.2)),
  'up, out by the West door': upWest({ x: -28, z: -25.4 }, { x: -28, z: -21 }, { x: -27.5, z: -5 }),
  'up, out by the East door': upWest({ x: -19.5, z: -25 }, { x: -19.5, z: -21 }, { x: -9.5, z: -19 }),
} satisfies Record<string, Way>;
export type WestWayName = keyof typeof WEST_WAYS;
/** The wing's doors and the stairs', which he opens as he comes up to them. */
const DOORS = [
  ['south_stairs_door', { x: top.x, z: 23.17 }], ['west_stairs_door', { x: west.top.x, z: -26.6 }],
  ['staff_wing_west_door', { x: -28, z: -23.25 }], ['staff_wing_door', { x: -19.5, z: -23.25 }],
] as const;
export const SPEEDS = [4.8, 6.5, 7.6] as const;
export const LEADS = [3, 5, 8] as const;

/** Built once for all of a file's chases. */
let arcade: Awaited<ReturnType<typeof guardArcade>> | undefined;

/** Seconds until he is caught, Infinity if he isn't within `limit`. `each` gets the guard after every step. */
export async function chaseAlong(
  name: WayName | WestWayName, mps: number, lead: number, limit = 40, each: (guard: XZ, t: number) => void = () => {}, ways: Record<string, Way> = WAYS,
): Promise<number> {
  const { from, back, line } = ways[name];
  arcade ??= await guardArcade({ x: 0, z: 0 });
  const { guard, step, caught, world } = arcade;
  startAgain(arcade, { ...from, x: from.x + back.x * lead, z: from.z + back.z * lead }, Math.atan2(-back.x, -back.z));
  const at: Place = placeOf(from);
  const left = [...line];
  for (let t = 0; t < limit; t += DT) {
    // He opens the door as he comes up to it, and his body holds it.
    for (const [id, doorway] of DOORS) if (flatDistance(at, doorway) < 1.6 && floorOf(at) === 0) world.openDoorForGuard(id);
    for (let metres = mps * DT; left.length && metres > 0;) {
      const gap = flatDistance(at, left[0]);
      walkTowards(at, left[0], gap > metres ? metres / gap : 1);
      metres -= gap;
      if (metres >= 0) left.shift();
    }
    step(new THREE.Vector3(at.x, groundY(at) + EYE_HEIGHT_M, at.z), true, [at]);
    each(guard, t);
    if (caught.mock.calls.length) return t;
  }
  return Infinity;
}
