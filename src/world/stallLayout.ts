/**
 * Restroom stall numbers shared by the model, colliders, nav nodes and rules,
 * the frames of the customers' annexes, and the size of the rooms behind the
 * North wall. Pure data, no imports. Room
 * coordinates are in the West annex layout frame; `annexWorldPoint` maps them
 * into the other annexes.
 */

/** The back (annex) face of the North wall, 0.5 m thick from its lobby face at z = -23. */
export const NORTH_WALL_BACK_Z = -23.5;
export const NORTH_ANNEX_HEIGHT = 3.2;

type XZ = { x: number; z: number };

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
  /** Side partition collider centre and half extents. */
  partitionZ: -0.3,
  partitionHalf: { along: 1.04, across: 0.05, up: 1.05 },
  /** Door collider centre and half extents. */
  doorZ: 0.72,
  doorHalf: { along: 0.08, across: 0.56, up: 1.1 },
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

/** World origin of the casino annex root, half a turn of the West layout frame. */
export const CASINO_ANNEX_ROOT = { x: -2.0, z: -22.5 } as const;

/** The casino annex has three stalls: these ones of `STALL_ZS`. */
export const CASINO_STALL_LAYOUT_KS = [1, 2, 3] as const;

/** The ceiling height of the three customers' restrooms. */
export const RESTROOM_ANNEX_HEIGHT = 3.8;

/** The casino annex in world coordinates: its doorway is in the casino's east wall, beside the Blackjack tables. */
export const CASINO_RESTROOM_BOUNDS = {
  minX: 29.0, maxX: 36.1, minZ: -15.9, maxZ: -8.5, doorZMin: -12.9, doorZMax: -11.1,
} as const;

/** The customers' restroom annexes, all built from the one West layout. */
export type AnnexId = 'west' | 'south' | 'casino';

/** World point of a layout point in `annex`. */
export function annexWorldPoint(annex: AnnexId, { x, z }: XZ): XZ {
  if (annex === 'south') return { x: z + SOUTH_ANNEX_ROOT.x, z: SOUTH_ANNEX_ROOT.z - x };
  if (annex === 'casino') return { x: CASINO_ANNEX_ROOT.x - x, z: CASINO_ANNEX_ROOT.z - z };
  return { x, z };
}

/** Layout point of a world point in `annex`: the inverse of `annexWorldPoint`. */
export function annexLayoutPoint(annex: AnnexId, { x, z }: XZ): XZ {
  if (annex === 'south') return { x: SOUTH_ANNEX_ROOT.z - z, z: x - SOUTH_ANNEX_ROOT.x };
  // Half a turn undoes itself.
  if (annex === 'casino') return annexWorldPoint(annex, { x, z });
  return { x, z };
}

/** World point on the centre line of stall `k`, `localAlong` metres along its local z. */
export function stallWorldPoint(k: number, south: boolean, localAlong: number): XZ {
  return annexWorldPoint(south ? 'south' : 'west', { x: STALL_ANCHOR_X + localAlong, z: STALL_ZS[k] });
}

/** The same for the casino annex's stall `casino_stall_door_${i}`. */
export function casinoStallWorldPoint(i: 0 | 1 | 2, localAlong: number): XZ {
  return annexWorldPoint('casino', { x: STALL_ANCHOR_X + localAlong, z: STALL_ZS[CASINO_STALL_LAYOUT_KS[i]] });
}

/** Least floor to leave between the toilet and the closed door. */
export const STALL_MIN_CLEAR_M = 1.3;

/** Clear floor from the toilet's front to the closed door's inner face. */
export function stallToiletClearance(): number {
  return (STALL_LOCAL.doorZ - STALL_LOCAL.doorHalf.along) - (STALL_LOCAL.toiletZ + STALL_LOCAL.toiletHalf.along);
}
