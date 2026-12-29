import { SLAB_BOTTOM_Y, STAIRS, cutForStairs, type FloorRect, type StairSpec } from './floors';
import type { PhysicsWorld } from './physics';

/** The character controller keeps its skin of 0.05 m from it, so a player on the ground never touches it. */
export const SLAB_TOP_Y = -0.05;
const HALF_T = (SLAB_TOP_Y - SLAB_BOTTOM_Y) / 2;
const CENTER_Y = -0.3;

/**
 * The middle floor's slab under a part of the building, by its middle and half its size, with a
 * hole for every flight that goes through it. Whoever is under it has it for a ceiling; who is on
 * it stands on the ground (`groundBelow`), hole or no hole.
 */
export function addMiddleSlab(
  physics: Pick<PhysicsWorld, 'addStaticBox'>, x: number, z: number, hx: number, hz: number, stairs: readonly StairSpec[] = STAIRS,
): void {
  const whole: FloorRect = { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
  const pieces = cutForStairs(whole, stairs);
  if (pieces[0] === whole) {
    physics.addStaticBox(x, CENTER_Y, z, hx, HALF_T, hz, true);
    return;
  }
  for (const { minX, maxX, minZ, maxZ } of pieces) {
    physics.addStaticBox((minX + maxX) / 2, CENTER_Y, (minZ + maxZ) / 2, (maxX - minX) / 2, HALF_T, (maxZ - minZ) / 2, true);
  }
}
