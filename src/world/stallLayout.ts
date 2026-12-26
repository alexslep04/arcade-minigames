/**
 * Restroom stall numbers shared by the model, colliders, nav nodes and rules.
 * Pure data, no imports. Room coordinates are in the West annex layout frame;
 * the South annex maps them through scene.ts's annex transform.
 */

/** Centre z of each stall. */
export const STALL_ZS = [-14.8, -12.9, -11.0, -9.1, -7.2] as const;

/** World x of the stall asset origin. The stall runs further back than forward from it. */
export const STALL_ANCHOR_X = -36.65;

/** How much deeper the stalls are than the original 1.46 m ones, all of it at the back. */
export const STALL_EXTENSION_M = 0.6;

/** Stall-local metres; +Z points toward the door. */
export const STALL_LOCAL = {
  halfWidth: 0.65,
  /** Partition ends. */
  frontZ: 0.73,
  backZ: -1.33,
  doorZ: 0.72,
  /** Inner face of the annex wall behind the stall. */
  backWallZ: -1.45,
  /** Toilet collider centre and half extents. */
  toiletZ: -1.0,
  toiletHalf: { along: 0.32, across: 0.25, up: 0.45 },
  /** Where a customer stands while using the stall. */
  interiorZ: -0.25,
} as const;

/** World origin of the South annex root, a quarter turn of the West layout frame. */
export const SOUTH_ANNEX_ROOT = { x: 9.5, z: -8 } as const;

/** World point on the centre line of stall `k`, `localAlong` metres along its local z. */
export function stallWorldPoint(k: number, south: boolean, localAlong: number): { x: number; z: number } {
  const x = STALL_ANCHOR_X + localAlong;
  const z = STALL_ZS[k];
  return south ? { x: z + SOUTH_ANNEX_ROOT.x, z: SOUTH_ANNEX_ROOT.z - x } : { x, z };
}

/** Half thickness of the door collider. */
const DOOR_HALF_THICKNESS = 0.08;

/** Least floor to leave between the toilet and the closed door. */
export const STALL_MIN_CLEAR_M = 1.3;

/** Clear floor from the toilet's front to the closed door's inner face. */
export function stallToiletClearance(): number {
  return (STALL_LOCAL.doorZ - DOOR_HALF_THICKNESS) - (STALL_LOCAL.toiletZ + STALL_LOCAL.toiletHalf.along);
}
