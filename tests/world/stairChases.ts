import * as THREE from 'three';
import type { XZ } from '../../src/world/crowd';
import { EYE_HEIGHT_M, SOUTH_STAIRS, flatDistance, floorOf, groundY, placeOf, walkTowards, type Place } from '../../src/world/floors';
import { DT, guardArcade } from './guardArcade';

/** Chases through the door of the South stairs, a guard some metres behind the player. */

const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const { top, via, bottom } = SOUTH_STAIRS;
const [MOUTH, WEST] = [below(-1.5, 23.6), below(-27.1, 15.4)];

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
export const SPEEDS = [4.8, 6.5, 7.6] as const;
export const LEADS = [3, 5, 8] as const;

/** Seconds until he is caught, Infinity if he isn't within `limit`. */
export async function chaseAlong(name: WayName, mps: number, lead: number, limit = 40): Promise<number> {
  const { from, back, line } = WAYS[name];
  const { guard, step, caught, world } = await guardArcade({ x: 0, z: 0 });
  Object.assign(guard, placeOf({ ...from, x: from.x + back.x * lead, z: from.z + back.z * lead }), { floor: floorOf(from), yaw: Math.atan2(-back.x, -back.z) });
  const at: Place = placeOf(from);
  const left = [...line];
  for (let t = 0; t < limit; t += DT) {
    // He opens the door as he comes up to it, and his body holds it.
    if (flatDistance(at, { x: top.x, z: 23.17 }) < 1.6 && floorOf(at) === 0) world.openDoorForGuard('south_stairs_door');
    for (let metres = mps * DT; left.length && metres > 0;) {
      const gap = flatDistance(at, left[0]);
      walkTowards(at, left[0], gap > metres ? metres / gap : 1);
      metres -= gap;
      if (metres >= 0) left.shift();
    }
    step(new THREE.Vector3(at.x, groundY(at) + EYE_HEIGHT_M, at.z), true, [at]);
    if (caught.mock.calls.length) return t;
  }
  return Infinity;
}
