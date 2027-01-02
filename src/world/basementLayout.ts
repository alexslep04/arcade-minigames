import { FLOOR_Y, WEST_STAIRS, cutOut, floorOf, type FloorRect, type StairDoor, type XZ } from './floors';
import { liftCar } from './goodsLift';
import type { SignArrow, SignLabel } from './routeSign';
import type { ElectricalPanelSpot } from './staffWingLayout';
import { VAULT_CORNER, VAULT_HALLWAY, VAULT_SIDE_OPEN } from './vaultLayout';
import { LIFT, PRIZE_CAGE_BOUNDS, PRIZE_CAGE_WIRE, STORAGE_DOORWAYS, STORAGE_LAMPS, STORAGE_MID, STORAGE_OPEN } from './storageLayout';

/**
 * Where everything in the basement is (V7, pure data, world coordinates). What is not one of the
 * open places here is solid ground, so a room that has no use yet is simply not in `BASEMENT_OPEN`.
 */

export const BASEMENT_CEILING_M = 3.2;
export const BASEMENT_CEILING_Y = FLOOR_Y[-1] + BASEMENT_CEILING_M;

const below = (minX: number, maxX: number, minZ: number, maxZ: number): FloorRect => ({ minX, maxX, minZ, maxZ, floor: -1 });

/** All of the West side, with the ground round it: North to where the West stairs come down. */
export const BASEMENT_WEST_BOUNDS = below(-31, 12, -27.5, 30.3);
/** The vault's side, with the ground round it (`vaultLayout.ts`). Solid ground stays between the two. */
export const BASEMENT_EAST_BOUNDS = below(13.18, 36.5, -17, 23);

/** On the West side of the basement, the lower half of its stairs included. */
export const isWestSide = (p: XZ): boolean => floorOf(p) === -1 && p.x <= BASEMENT_WEST_BOUNDS.maxX;

/** All that the loop goes round: the storage hall (storageLayout.ts) and the ground left solid beside it. */
export const STORAGE_HALL_BOUNDS = below(-25.3, -3.3, 5.4, 25.4);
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

/** As wide as the loop's West side, from its North end on to the foot of the West stairs. */
export const WEST_STAIRS_PASSAGE = below(-28.6, -25.6, WEST_STAIRS.well.block.maxZ, 2.1);

/** The electrical room, in the corner between the loop's East side and the passage to the South stairs. */
export const ELECTRICAL_ROOM_BOUNDS = below(0.3, 4.66, 18.2, 21.8);
export const ELECTRICAL_DOOR_ID = 'electrical_door';
export const ELECTRICAL_STORAGE_DOOR_ID = 'electrical_storage_door';
/** Its two doors: to the passage, and to the corridor across from the storage hall. Both leaves swing into the room. */
export const ELECTRICAL_DOORS: readonly StairDoor[] = [
  {
    id: ELECTRICAL_DOOR_ID, wall: 'north', floor: -1, min: 1.71, max: 3.21, height: 2.4,
    outside: SOUTH_STAIRS_PASSAGE.minZ, inside: ELECTRICAL_ROOM_BOUNDS.maxZ, hinge: 'east', sign: 'ELECTRICAL',
  },
  {
    // Its leaf comes to rest along the room's South wall, short of the other door.
    id: ELECTRICAL_STORAGE_DOOR_ID, wall: 'east', floor: -1, min: 20.2, max: 21.7, height: 2.4,
    outside: 0, inside: ELECTRICAL_ROOM_BOUNDS.minX, hinge: 'south', sign: 'ELECTRICAL',
  },
];
export const ELECTRICAL_DOORWAYS: readonly FloorRect[] = ELECTRICAL_DOORS.map(({ wall, min, max, outside, inside }) => {
  const [near, far] = [Math.min(outside, inside), Math.max(outside, inside)];
  return wall === 'east' ? below(near, far, min, max) : below(min, max, near, far);
});

/** The z that far in front of the room's back wall, to the millimetre. */
const fromBack = (metres: number): number => Math.round((ELECTRICAL_ROOM_BOUNDS.minZ + metres) * 1000) / 1000;
/** On the electrical room's back wall, the North one. `y` is a height in the world, like every spot's. */
export const ELECTRICAL_MAIN_PANEL: ElectricalPanelSpot = {
  id: 'electrical_main_panel', x: 1.36, z: fromBack(0.15), floor: -1, w: 1.0, d: 0.3, h: 1.6, y: FLOOR_Y[-1] + 0.6,
  stand: { x: 1.36, z: fromBack(1.1), floor: -1, yaw: Math.PI },
};
export const ELECTRICAL_CAMERA_PANEL: ElectricalPanelSpot = {
  id: 'electrical_camera_panel', x: 3.36, z: fromBack(0.125), floor: -1, w: 0.8, d: 0.25, h: 1.2, y: FLOOR_Y[-1] + 0.9,
  stand: { x: 3.36, z: fromBack(1.1), floor: -1, yaw: Math.PI },
};
/**
 * Where the electrical room's camera hangs: on the West wall by the door there, high enough for its
 * leaf to pass under. Looking down at the panels it sees over the other leaf, and out of neither door.
 */
export const ELECTRICAL_CAMERA_MOUNT =
  { x: 0.65, y: BASEMENT_CEILING_Y - 0.38, z: fromBack(2.1), yaw: 2.28, pitch: -0.77, floor: -1 } as const;

/**
 * Where the corridor's own camera hangs: in its South-East corner, looking along both sides that meet
 * there. Whoever comes from the South stairs or goes between the electrical room and the storage hall
 * crosses its view; the West stairs' side is out of its range. It is turned a little to the North, or
 * its picture would show the prize cage through the hall's East doorway: whoever keeps to the South wall
 * it sees only at the corner.
 */
export const CORRIDOR_CAMERA_MOUNT = { x: -0.35, y: BASEMENT_CEILING_Y - 0.33, z: 28.3, yaw: -2.52, pitch: -0.17, floor: -1 } as const;

/** Every place somebody can stand in the West side, the stairwells aside. */
export const BASEMENT_OPEN: readonly FloorRect[] = [
  ...SERVICE_CORRIDOR, SOUTH_STAIRS_PASSAGE, ...STORAGE_OPEN, ...STORAGE_DOORWAYS,
  WEST_STAIRS_PASSAGE, ELECTRICAL_ROOM_BOUNDS, ...ELECTRICAL_DOORWAYS,
  PRIZE_CAGE_BOUNDS, PRIZE_CAGE_WIRE.west, PRIZE_CAGE_WIRE.south,
];

/** What is left of both sides, and of the ground between them, when the open places, the goods lift's car and `wells` are dug out. */
export function basementGround(wells: readonly FloorRect[]): FloorRect[] {
  return [
    ...cutOut(BASEMENT_WEST_BOUNDS, [...BASEMENT_OPEN, liftCar(LIFT), ...wells]),
    ...cutOut({ ...BASEMENT_EAST_BOUNDS, minX: BASEMENT_WEST_BOUNDS.maxX }, [...VAULT_SIDE_OPEN, ...wells]),
  ];
}

const [NORTH_Z, EAST_X, SOUTH_Z, WEST_X] = [3.6, -1.5, 27.2, -27.1];
const PASSAGE_Z = 23.6;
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
  // The electrical room: before its door to the passage, inside, and on both sides of its other one.
  /* 12 */ at(2.46, PASSAGE_Z),
  /* 13 */ at(2.46, 20),
  /* 14 */ at(1.1, 20.95),
  /* 15 */ at(EAST_X, 20.95),
  // On from the loop towards the West stairs.
  /* 16 */ at(WEST_X, -5),
  /* 17 */ at(WEST_X, -15),
];
export const BASEMENT_EDGES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 0], [10, 11], [2, 11],
  [0, 12], [12, 13], [13, 14], [14, 15], [15, 10], [15, 0], [6, 16], [16, 17],
];

/** Where a guard looks round: where the passage from the stairs meets the loop, and its corners. */
export const CORRIDOR_SEARCH_POINTS: readonly (XZ & { yaw: number })[] = [
  { ...BASEMENT_NODES[0], yaw: Math.PI },
  { ...BASEMENT_NODES[8], yaw: -Math.PI / 2 },
  { ...BASEMENT_NODES[6], yaw: 0 },
  { ...BASEMENT_NODES[4], yaw: Math.PI / 2 },
  { ...BASEMENT_NODES[1], yaw: -Math.PI / 2 },
];

/** Just inside, and then where neither open leaf hides anything. */
export const ELECTRICAL_SEARCH_POINTS: readonly (XZ & { yaw: number })[] = [
  { ...BASEMENT_NODES[13], yaw: Math.PI },
  { x: 3.46, z: 19.9, floor: -1, yaw: 0 },
];
/** In the passage from the West stairs to the loop. */
export const WEST_PASSAGE_SEARCH_POINT: XZ & { yaw: number } = { ...BASEMENT_NODES[17], yaw: Math.PI };

export interface BasementLight { name: string; x: number; z: number; aside?: true }
const lamps = (name: string, spots: readonly (readonly [number, number])[]): BasementLight[] =>
  spots.map(([x, z], i) => ({ name: `${name}_light_${i}`, x, z }));
const aside = (lights: readonly BasementLight[]): BasementLight[] => lights.map((light) => ({ ...light, aside: true }));
/** Under the ceiling, all alike. */
export const BASEMENT_LIGHTS: readonly BasementLight[] = [
  ...lamps('stairs_passage', [[4.5, PASSAGE_Z]]),
  ...lamps('corridor_east', [[EAST_X, 23.6], [EAST_X, 14.5]]),
  ...lamps('corridor_north', [[EAST_X, NORTH_Z], [-10, NORTH_Z], [-18.5, NORTH_Z]]),
  ...lamps('corridor_west', [[WEST_X, NORTH_Z], [WEST_X, 11.5], [WEST_X, 19.3]]),
  ...lamps('corridor_south', [[WEST_X, SOUTH_Z], [-18.5, SOUTH_Z], [-10, SOUTH_Z]]),
  // Of the stairs only the South one's foot looks in here, from 18 m off.
  ...aside(lamps('storage', STORAGE_LAMPS)),
  ...lamps('electrical', [[2.46, 19.7]]),
  ...lamps('west_passage', [[WEST_X, -5], [WEST_X, -13.5], [WEST_X, -22]]),
  // The vault's side. The vault has its own.
  ...lamps('vault_hallway', [[VAULT_CORNER.x, 3.4], [VAULT_CORNER.x, 9.4]]),
  ...lamps('vault_passage', [[25.4, VAULT_CORNER.z], [19.4, VAULT_CORNER.z]]),
];

/** A sign, which faces the way of `yaw`, atan2(dx, dz). One with a `back` hangs from the ceiling and can be read from there too; any other is on a wall, or `overDoorway` above one of the storage hall's. */
export interface BasementSign { front: SignLabel; back?: SignLabel; overDoorway?: true; x: number; z: number; yaw: number }
const [NORTH, EAST, SOUTH, WEST] = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
const OFF_WALL = 0.02;
const to = (lines: SignLabel['lines']) => (arrow?: SignArrow): SignLabel => ({ lines, arrow });
const southStaircase = to(['SOUTH STAIRCASE', 'TO THE LOUNGE']);
const westStaircase = to(['WEST STAIRCASE', 'TO THE STAFF HALL']);
const eastStaircase = to(['EAST STAIRCASE', 'TO THE FOOD COURT']);
const fireExit = to(['FIRE EXIT']);
const storage = to(['STORAGE']);
/** Each arrow is as the one who reads that side sees it. The back of a sign before a staircase says what is ahead of whoever comes from there. */
export const BASEMENT_SIGNS: readonly BasementSign[] = [
  { front: southStaircase('↑'), back: storage('←'), x: 7.95, z: 24.9, yaw: NORTH },
  { front: southStaircase('↑'), back: storage('→'), x: 0.1, z: PASSAGE_Z, yaw: WEST },
  // At each corner of the loop, straight ahead of whoever comes the shorter way round to the stairs or the longer.
  { front: southStaircase('→'), x: 0 - OFF_WALL, z: NORTH_Z, yaw: WEST },
  { front: southStaircase('←'), x: 0 - OFF_WALL, z: SOUTH_Z, yaw: WEST },
  { front: westStaircase('↑'), back: storage('↑'), x: WEST_X, z: 2, yaw: SOUTH },
  { front: southStaircase('←'), x: WEST_X, z: 28.7 - OFF_WALL, yaw: NORTH },
  { front: westStaircase('↑'), back: storage('↑'), x: -27.46, z: -26.5, yaw: SOUTH },
  { front: storage(), x: -3 + OFF_WALL, z: 18, yaw: EAST },
  { front: storage(), x: -6, z: 25.7 + OFF_WALL, yaw: SOUTH },
  // The vault's side: at the hallway's two ends, and where the passage turns to the fire stairs.
  { front: eastStaircase('→'), x: VAULT_CORNER.x, z: VAULT_HALLWAY.minZ + OFF_WALL, yaw: SOUTH },
  { front: fireExit('→'), x: VAULT_CORNER.x, z: VAULT_HALLWAY.maxZ - OFF_WALL, yaw: NORTH },
  { front: fireExit('←'), back: eastStaircase('↑'), x: 17.4, z: VAULT_CORNER.z, yaw: EAST },
  // By the hall's West way in, and the ways out of it.
  { front: storage(), x: -25.6 - OFF_WALL, z: 14.3, yaw: WEST },
  // Over the East doorway, not beside it: there the row before the cage hid its end from afar.
  { front: southStaircase('→'), overDoorway: true, x: -3.3 - OFF_WALL, z: 20, yaw: WEST },
  { front: westStaircase('→'), x: -25.3 + OFF_WALL, z: 14.1, yaw: EAST },
];
