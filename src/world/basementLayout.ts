import { FLOOR_Y, cutOut, type FloorRect, type XZ } from './floors';

/**
 * Where everything in the basement is (V7, pure data, world coordinates). What is not one of the
 * open places here is solid ground, so a room that has no use yet is simply not in `BASEMENT_OPEN`.
 */

export const BASEMENT_CEILING_M = 3.2;
export const BASEMENT_CEILING_Y = FLOOR_Y[-1] + BASEMENT_CEILING_M;

const below = (minX: number, maxX: number, minZ: number, maxZ: number): FloorRect => ({ minX, maxX, minZ, maxZ, floor: -1 });

/** All of the West side, with the ground round it: North to where the West stairs come down. */
export const BASEMENT_WEST_BOUNDS = below(-31, 12, -27.5, 30.3);
/** The vault's side, solid until the vault moves here. Solid ground stays between the two. */
export const BASEMENT_EAST_BOUNDS = below(13.18, 36.5, -17, 23);

/** The whole of the storage hall. */
export const STORAGE_HALL_BOUNDS = below(-25.3, -3.3, 5.4, 25.4);
/** The part of it that is dug out; the rest is still solid. */
export const STORAGE_OPEN = below(-12.3, -3.3, 16.4, 25.4);
/** Its two ways out, through the hall's East and South walls. */
export const STORAGE_DOORWAYS: readonly FloorRect[] = [below(-3.3, -3, 19, 21), below(-9, -7, 25.4, 25.7)];
export const STORAGE_DOORWAY_HEIGHT_M = 2.5;

/** 3 m wide, all the way round the storage hall: North, East, South and West. */
export const SERVICE_CORRIDOR: readonly FloorRect[] = [
  below(-28.6, 0, 2.1, 5.1),
  below(-3, 0, 2.1, 28.7),
  below(-28.6, 0, 25.7, 28.7),
  below(-28.6, -25.6, 2.1, 28.7),
];
/** From the loop's East side to the foot of the South stairs. */
export const SOUTH_STAIRS_PASSAGE = below(0, 8.95, 22.1, 25.1);

/** Every place somebody can stand in the West side, the stairwells aside. */
export const BASEMENT_OPEN: readonly FloorRect[] =
  [...SERVICE_CORRIDOR, SOUTH_STAIRS_PASSAGE, STORAGE_OPEN, ...STORAGE_DOORWAYS];

/** What is left of the West side when the open places and `wells` are dug out of it. */
export function basementGround(wells: readonly FloorRect[]): FloorRect[] {
  return cutOut(BASEMENT_WEST_BOUNDS, [...BASEMENT_OPEN, ...wells]);
}

const [NORTH_Z, EAST_X, SOUTH_Z, WEST_X] = [3.6, -1.5, 27.2, -27.1];
const PASSAGE_Z = 23.6;
const STORAGE_MID = { x: -8, z: 20, floor: -1 } as const;
const at = (x: number, z: number): XZ => ({ x, z, floor: -1 });

/**
 * The guards' and workers' nodes down here, and their links by index. The first is before the
 * foot of the South stairs. The loop has one at each corner and between, the storage hall one.
 */
export const BASEMENT_NODES: readonly XZ[] = [
  /* 0  */ at(EAST_X, PASSAGE_Z),
  /* 1  */ at(EAST_X, SOUTH_Z),
  /* 2  */ at(STORAGE_MID.x, SOUTH_Z),
  /* 3  */ at(-17.5, SOUTH_Z),
  /* 4  */ at(WEST_X, SOUTH_Z),
  /* 5  */ at(WEST_X, 15.4),
  /* 6  */ at(WEST_X, NORTH_Z),
  /* 7  */ at(-14.3, NORTH_Z),
  /* 8  */ at(EAST_X, NORTH_Z),
  /* 9  */ at(EAST_X, 11.8),
  /* 10 */ at(EAST_X, STORAGE_MID.z),
  /* 11 */ STORAGE_MID,
];
export const BASEMENT_EDGES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 0], [10, 11], [2, 11],
];

/** Where a guard looks round: where the passage from the stairs meets the loop, and its corners. */
export const CORRIDOR_SEARCH_POINTS: readonly (XZ & { yaw: number })[] = [
  { ...BASEMENT_NODES[0], yaw: Math.PI },
  { ...BASEMENT_NODES[8], yaw: -Math.PI / 2 },
  { ...BASEMENT_NODES[6], yaw: 0 },
  { ...BASEMENT_NODES[4], yaw: Math.PI / 2 },
  { ...BASEMENT_NODES[1], yaw: -Math.PI / 2 },
];
export const STORAGE_SEARCH_POINTS: readonly (XZ & { yaw: number })[] = [
  { ...STORAGE_MID, yaw: -Math.PI / 2 },
  { x: -10.8, z: 23.9, floor: -1, yaw: Math.PI / 2 },
];

export interface BasementLight { name: string; x: number; z: number }
const lamps = (name: string, spots: readonly (readonly [number, number])[]): BasementLight[] =>
  spots.map(([x, z], i) => ({ name: `${name}_light_${i}`, x, z }));
/** Under the ceiling, all alike. */
export const BASEMENT_LIGHTS: readonly BasementLight[] = [
  ...lamps('stairs_passage', [[4.5, PASSAGE_Z]]),
  ...lamps('corridor_east', [[EAST_X, 23.6], [EAST_X, 14.5]]),
  ...lamps('corridor_north', [[EAST_X, NORTH_Z], [-10, NORTH_Z], [-18.5, NORTH_Z]]),
  ...lamps('corridor_west', [[WEST_X, NORTH_Z], [WEST_X, 11.5], [WEST_X, 19.3]]),
  ...lamps('corridor_south', [[WEST_X, SOUTH_Z], [-18.5, SOUTH_Z], [-10, SOUTH_Z]]),
  ...lamps('storage', [[STORAGE_MID.x, STORAGE_MID.z]]),
];

/** A sign on a wall, or hanging where `hung`; it faces the way of `yaw`, atan2(dx, dz). */
export interface BasementSign { text: string; x: number; z: number; yaw: number; hung?: true }
const [NORTH, EAST, SOUTH, WEST] = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
const OFF_WALL = 0.02;
export const BASEMENT_SIGNS: readonly BasementSign[] = [
  { text: 'STAIRS UP', x: 7.95, z: 24.9, yaw: NORTH, hung: true },
  { text: 'STAIRS UP', x: 0.1, z: PASSAGE_Z, yaw: WEST, hung: true },
  // At each corner of the loop, straight ahead of whoever comes the shorter way round to the stairs or the longer.
  { text: 'STAIRS →', x: 0 - OFF_WALL, z: NORTH_Z, yaw: WEST },
  { text: '← STAIRS', x: 0 - OFF_WALL, z: SOUTH_Z, yaw: WEST },
  { text: 'STAIRS →', x: WEST_X, z: 2.1 + OFF_WALL, yaw: SOUTH },
  { text: '← STAIRS', x: WEST_X, z: 28.7 - OFF_WALL, yaw: NORTH },
  { text: 'STORAGE', x: -3 + OFF_WALL, z: 18, yaw: EAST },
  { text: 'STORAGE', x: -6, z: 25.7 + OFF_WALL, yaw: SOUTH },
];
