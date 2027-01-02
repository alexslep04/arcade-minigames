import { SHELF_RACKS, type ShelfBay } from '../sim/shelves';
import type { ShelfBayId } from '../sim/types';
import { FLOOR_Y, type FloorRect, type StairDoor, type XZ } from './floors';
import { LIFT_CAR, LIFT_WALL_M, liftCar, type LiftSpec } from './goodsLift';
import type { WingPropSpot, WingSpot } from './staffWingLayout';
import type { VentEnds } from './vent';

/**
 * Where everything in the basement's storage hall is (V7, pure data, world coordinates): its rows of
 * shelves, the supplies, the prize cage with all that was in the old stockroom, and the places kept
 * free for what is still to come. The basement digs the hall out (basementLayout.ts, basement.ts);
 * storageProps.ts builds what stands in it.
 */

const GROUND_Y = FLOOR_Y[-1];
const below = (minX: number, maxX: number, minZ: number, maxZ: number): FloorRect => ({ minX, maxX, minZ, maxZ, floor: -1 });
const at = (x: number, z: number): XZ => ({ x, z, floor: -1 });

/** The hall from wall to wall: North and South of its wide part, and where it reaches down to the South doorway. */
const [WEST_X, EAST_X, NORTH_Z, SOUTH_Z] = [-25.3, -3.3, 10.4, 25.4];
/** The South wall of all but the hall's East part. The goods lift opens in it (`LIFT`). */
const LIFT_WALL_Z = 23.34;

/**
 * Inside the cage. To its North and East wall everything stands as it did in the old stockroom. The
 * West part is empty but for the second door: it has to swing clear of the boxes.
 */
export const PRIZE_CAGE_BOUNDS = below(-9, EAST_X, NORTH_Z, 14.6);
/** Its two walls of wire, up to the ceiling. The other two are the hall's own. */
export const CAGE_WIRE_M = 0.1;
export const PRIZE_CAGE_WIRE = {
  west: below(PRIZE_CAGE_BOUNDS.minX - CAGE_WIRE_M, PRIZE_CAGE_BOUNDS.minX, NORTH_Z, PRIZE_CAGE_BOUNDS.maxZ + CAGE_WIRE_M),
  south: below(PRIZE_CAGE_BOUNDS.minX, EAST_X, PRIZE_CAGE_BOUNDS.maxZ, PRIZE_CAGE_BOUNDS.maxZ + CAGE_WIRE_M),
} as const;
export const PRIZE_CAGE_DOOR: StairDoor = {
  id: 'prize_cage_door', wall: 'north', floor: -1, min: -6.05, max: -4.55, height: 2.4,
  outside: PRIZE_CAGE_WIRE.south.maxZ, inside: PRIZE_CAGE_BOUNDS.maxZ, hinge: 'east', sign: 'PRIZE CAGE',
};
/** On the aisle beside the cage, out of sight of whoever comes in by the other. Its leaf comes to rest along the South wire. */
export const PRIZE_CAGE_WEST_DOOR: StairDoor = {
  id: 'prize_cage_west_door', wall: 'east', floor: -1, min: 12.9, max: 14.4, height: 2.4,
  outside: PRIZE_CAGE_WIRE.west.minX, inside: PRIZE_CAGE_BOUNDS.minX, hinge: 'south', sign: 'PRIZE CAGE',
};

/** The hall's own floor, the cage left out. */
export const STORAGE_OPEN: readonly FloorRect[] = [
  below(WEST_X, PRIZE_CAGE_WIRE.west.minX, NORTH_Z, LIFT_WALL_Z),
  below(PRIZE_CAGE_WIRE.west.minX, EAST_X, PRIZE_CAGE_WIRE.south.maxZ, LIFT_WALL_Z),
  below(-12.3, EAST_X, LIFT_WALL_Z, SOUTH_Z),
];
/** Its three ways out, through the East, the South and the West wall. The West one is on the line of the cross aisle. */
export const STORAGE_DOORWAYS: readonly FloorRect[] =
  [below(EAST_X, -3, 19, 21), below(-9, -7, SOUTH_Z, 25.7), below(-25.6, WEST_X, 11.3, 13.3)];

/** What is on a side of the shelves. */
export type StorageGoods = 'soda' | 'bottles' | 'rolls' | 'bulbs' | 'chips' | 'parts';
/** Shelves back to back with a board between them: goods on both long sides, and nobody sees through or over them. */
export interface StorageRack extends FloorRect {
  /** On its West and East side, or its North and South one; from one end to the other where there are two. */
  sides: readonly [readonly StorageGoods[], readonly StorageGoods[]];
  /** The signs at its ends; none where one only passes it. */
  sign?: string;
}
/** With the ceiling 0.6 m over them there is no room for anybody on top. */
export const STORAGE_RACK_HEIGHT_M = 2.6;
/** The four rows stand between the two cross aisles. */
const row = (minX: number): FloorRect => below(minX, minX + 1.2, 13.2, 20.5);
export const STORAGE_RACKS: readonly StorageRack[] = [
  { ...row(-23.1), sides: [['parts'], ['parts']], sign: 'SPARE PARTS' },
  { ...row(-19.7), sides: [['bulbs'], ['bulbs']], sign: 'BULBS' },
  { ...row(-16.3), sides: [['chips'], ['chips']], sign: 'CASINO CHIPS' },
  { ...row(-12.9), sides: [['soda'], ['soda']], sign: 'SODA' },
  { ...below(-9.9, -5.1, 16.6, 17.8), sides: [['soda', 'chips'], ['bottles', 'rolls']] },
];

/** The shelves of a rack, over the ground. The top board closes it. */
export const SHELF_YS = [0.12, 0.84, 1.46, 2.02] as const;
export const SHELF_BOARD_M = 0.04;
/** At each end of a rack, and as thick as its top. */
const RACK_END_M = 0.05;

/** Where a bay of `SHELF_RACKS` is: a stretch of one shelf on one long side of a rack. */
export interface ShelfBaySpot {
  /** Its shelf runs along z, not along x. */
  alongZ: boolean;
  /** Along the shelf. */
  from: number;
  to: number;
  /** The board it stands on and the one over it, over the ground. */
  low: number;
  high: number;
  /** The rack's side across the shelf, and which way the aisle is from there. */
  face: number;
  out: -1 | 1;
}

export function shelfBaySpot({ rack, side, tier, column }: Pick<ShelfBay, 'rack' | 'side' | 'tier' | 'column'>): ShelfBaySpot {
  const { minX, maxX, minZ, maxZ } = STORAGE_RACKS[rack];
  const alongZ = maxZ - minZ > maxX - minX;
  const [min, max] = alongZ ? [minZ, maxZ] : [minX, maxX];
  const wide = (max - min - 2 * RACK_END_M) / SHELF_RACKS[rack].columns;
  const from = min + RACK_END_M + column * wide;
  return {
    alongZ, from, to: from + wide,
    low: SHELF_YS[tier],
    high: tier + 1 < SHELF_YS.length ? SHELF_YS[tier + 1] - SHELF_BOARD_M : STORAGE_RACK_HEIGHT_M - RACK_END_M,
    face: alongZ ? [minX, maxX][side] : [minZ, maxZ][side],
    out: side === 0 ? -1 : 1,
  };
}

/** Which row a bay is in, as its sign has it: where to look for what was left there. */
export function shelfRowName(bay: ShelfBayId): string {
  const { sign } = STORAGE_RACKS[Number(bay.split('_')[1])];
  return sign ? `${sign} row` : 'row by the prize cage';
}

/** Every aisle: the strip between two rows, or a row and a wall, open at both ends. */
export const STORAGE_AISLES: readonly (FloorRect & { axis: 'x' | 'z' })[] = [
  { ...below(WEST_X, -23.1, 13.2, 20.5), axis: 'z' },
  { ...below(-21.9, -19.7, 13.2, 20.5), axis: 'z' },
  { ...below(-18.5, -16.3, 13.2, 20.5), axis: 'z' },
  { ...below(-15.1, -12.9, 13.2, 20.5), axis: 'z' },
  // Round the row before the cage.
  { ...below(-11.7, -9.9, 16.6, 17.8), axis: 'z' },
  { ...below(-5.1, EAST_X, 16.6, 17.8), axis: 'z' },
  { ...below(-9.9, -5.1, PRIZE_CAGE_WIRE.south.maxZ, 16.6), axis: 'x' },
  // Beside the cage, before its West door.
  { ...below(-11.7, PRIZE_CAGE_WIRE.west.minX, 13.2, PRIZE_CAGE_WIRE.south.maxZ), axis: 'z' },
];

/**
 * The walk-in fridge between the North aisle and the cage: the drinks crates for the SOLD OUT
 * Fizz-O-Matics. `y` is a height in the world, like every spot's.
 */
export const DRINKS_FRIDGE: WingSpot = {
  id: 'maintenance_fridge', x: -10.8, z: NORTH_Z + 0.55, floor: -1, w: 3.4, d: 1.1, h: 2.5, y: GROUND_Y,
  stand: { ...at(-10.8, 12.05), yaw: Math.PI },
};
/** On the East wall, past the doorway. */
export const SOAP_SHELF: WingSpot = {
  id: 'soap_shelf', x: EAST_X - 0.175, z: 22.2, floor: -1, w: 0.35, d: 1.0, h: 1.5, y: GROUND_Y,
  stand: { ...at(-4.2, 22.2), yaw: Math.PI / 2 },
};
/**
 * Where the bottle crates and the ticket rolls are: the South side of the row before the cage. Each
 * is an unseen plate over its shelves, to aim at. It says nothing unless a job needs what is there.
 * Its middle is always full (`SHELF_RACKS`); beside that a bay can be free, and is aimed at first.
 */
const supplyFront = (id: string, x: number): WingSpot => ({
  id, x, z: 17.81, floor: -1, w: 2.3, d: 0.02, h: 1.9, y: GROUND_Y + 0.1, stand: { ...at(x, 18.45), yaw: Math.PI },
});
export const BOTTLE_SHELF = supplyFront('bottle_shelf', -8.7);
export const TICKET_ROLL_SHELF = supplyFront('ticket_roll_shelf', -6.3);

/** The z that far in front of the cage's back wall, to the millimetre. */
const fromBack = (metres: number): number => Math.round((PRIZE_CAGE_BOUNDS.minZ + metres) * 1000) / 1000;
/** The cage: shelves along the back wall, the two crates before them, and the prize boxes between the two doors. */
export const STOCKROOM_SHELVES: WingSpot = {
  id: 'stockroom_shelves', x: -5.35, z: fromBack(0.25), floor: -1, w: 3.7, d: 0.5, h: 2.2, y: GROUND_Y,
  stand: { ...at(-5.35, fromBack(1.3)), yaw: Math.PI },
};
export const STOCKROOM_TICKET_CRATE: WingPropSpot = {
  id: 'stockroom_ticket_crate', x: -6.7, z: fromBack(0.85), floor: -1, w: 0.7, d: 0.6, h: 0.6, y: GROUND_Y,
  // 0.1 m closer than the disguise crate's: the boxes' corner leaves a body no room there.
  stand: { ...at(-6.7, fromBack(1.6)), yaw: Math.PI },
};
export const STOCKROOM_DISGUISE_CRATE: WingPropSpot = {
  id: 'stockroom_disguise_crate', x: -4.1, z: fromBack(0.85), floor: -1, w: 0.7, d: 0.6, h: 0.6, y: GROUND_Y,
  stand: { ...at(-4.1, fromBack(1.7)), yaw: Math.PI },
};
export const STOCKROOM_BOXES: WingPropSpot = {
  id: 'stockroom_boxes', x: -7, z: fromBack(2.4), floor: -1, w: 0.6, d: 0.8, h: 0.9, y: GROUND_Y,
  stand: { ...at(-6.3, fromBack(2.3)), yaw: -Math.PI / 2 },
};

/** A place kept clear for a thing still to come, and where people stand to use it. */
export interface ReservedPlace { x: number; z: number; w: number; d: number; stand: readonly XZ[] }
/** A big crate against the wall behind it, with room to stand at either side. */
const cratePlace = (x: number, z: number, side = 1.07): ReservedPlace =>
  ({ x, z, w: 1.3, d: 1, stand: [at(x - side, z), at(x + side, z)] });
/** V7 task 10, the hiding crates: five in the hall, two in the corridor. */
export const STORAGE_CRATE_PLACES: readonly ReservedPlace[] = [
  cratePlace(-19.1, NORTH_Z + 0.6), cratePlace(-14.2, NORTH_Z + 0.6),
  cratePlace(-16.6, LIFT_WALL_Z - 0.6), cratePlace(-10.8, SOUTH_Z - 0.6), cratePlace(-5.2, SOUTH_Z - 0.6),
];
export const CORRIDOR_CRATE_PLACES: readonly ReservedPlace[] = [cratePlace(-15.5, 2.7), cratePlace(-15.5, 28.1)];
/**
 * V7 task 11: where the crate on its trolley stands, beside the lift. Its way there is no straight run:
 * it comes out to z 22.4 or less first, clear of the lift's front, which stands out into the hall.
 */
export const TROLLEY_PLACE: ReservedPlace = cratePlace(-23.6, LIFT_WALL_Z - 0.6);
/**
 * V7 A3: the goods lift, behind the Token Tap's South wall between two of its booths. The wall its
 * doors are in stands in the ground upstairs, and out into this hall below: the car starts at the
 * same line on both floors.
 */
export const LIFT: LiftSpec = { x: -20.25, z: LIFT_WALL_Z + LIFT_CAR.d / 2, faces: 'north' };
const CAR = liftCar(LIFT);
/** In its car's room, on whichever floor. No guard sets foot in there. */
export const isInLiftCar = ({ x, z }: XZ): boolean => x >= CAR.minX && x <= CAR.maxX && z >= CAR.minZ && z <= CAR.maxZ;
/** What it takes up of the ground, its walls included, and the floor kept free before its doors. */
export const LIFT_SHAFT = below(-21.6, -18.9, LIFT_WALL_Z, SOUTH_Z);
export const LIFT_FLOOR = below(-21.6, -18.9, 21.54, LIFT_WALL_Z - LIFT_WALL_M);
/** The floor kept free before the vent. */
export const VENT_FLOOR = below(-23.2, -22, NORTH_Z, 11.6);
/** V7 A3: the vent, from the West restroom's East wall, across from the first stalls, to this hall's North wall. */
export const VENT_ENDS: VentEnds = [
  { id: 'vent_restroom', x: -31.35, z: -14, floor: 0, yaw: -Math.PI / 2, stand: [{ x: -32.1, z: -14 }, { x: -32.1, z: -13.1 }, { x: -32.1, z: -14.9 }] },
  { id: 'vent_storage', x: -22.6, z: NORTH_Z, floor: -1, yaw: 0, stand: [{ x: -22.6, z: 11.15 }, { x: -21.7, z: 11.15 }] },
];

/** The cross aisles' middle lines, clear of the crates' places along the walls. */
const [NORTH_LANE_Z, SOUTH_LANE_Z] = [12.3, 21.4];
const AISLE_XS = [-24.2, -20.8, -17.4, -14] as const;
/** The middle of the hall's East part, a node of the basement's own (basementLayout.ts). */
export const STORAGE_MID = { x: -8, z: 20, floor: -1 } as const;
/** The guards' and workers' nodes in the hall and the cage, but for `STORAGE_MID`. */
export const STORAGE_NODES = {
  northLane: AISLE_XS.map((x) => at(x, NORTH_LANE_Z)),
  southLane: AISLE_XS.map((x) => at(x, SOUTH_LANE_Z)),
  fridge: at(-10.4, NORTH_LANE_Z),
  cageWestDoor: at(-10.4, 13.65),
  cageAisleWest: at(-10.8, 15.65),
  southWest: at(-10.8, SOUTH_LANE_Z),
  cageDoor: at(-5.3, 15.65),
  cage: at(-5.3, 12.2),
  /** Where the ways in by its two doors meet, clear of the boxes: so many nodes from each that the shorter way is the one taken. */
  cageCorner: at(-5.3, 13.65),
  cageWest: at(-8.3, 13.65),
  cageAisleEast: at(-4.2, 15.65),
  southEast: at(-4.2, 19.4),
  /** Out in the corridor, before the West doorway. */
  westDoorway: at(-27.1, NORTH_LANE_Z),
} as const;
export const STORAGE_NODE_LIST: readonly XZ[] = Object.values(STORAGE_NODES).flatMap((spots) => spots as XZ | readonly XZ[]);
const { northLane, southLane, fridge, cageWestDoor, cageAisleWest, southWest, cageDoor, cage, cageCorner, cageWest, cageAisleEast, southEast, westDoorway } = STORAGE_NODES;
const inTurn = (spots: readonly XZ[]): (readonly [XZ, XZ])[] => spots.slice(1).map((spot, i) => [spots[i], spot]);
/** Their links, each other and `STORAGE_MID`; the corridor's to `westDoorway` are added with its nodes. */
export const STORAGE_EDGES: readonly (readonly [XZ, XZ])[] = [
  // From the middle to the cage's South door the short way comes first: round by the West is as many nodes.
  ...inTurn([STORAGE_MID, southEast, cageAisleEast, cageDoor, cageCorner, cageWest, cageWestDoor]),
  ...inTurn([westDoorway, ...northLane, fridge, cageWestDoor, cageAisleWest, southWest, STORAGE_MID]),
  [cageCorner, cage],
  ...inTurn([...southLane, southWest]),
  ...AISLE_XS.map((_, i) => [northLane[i], southLane[i]] as const),
  [cageAisleWest, cageDoor],
];

/** The middle of the aisles between the rows. */
const AISLE_MID_Z = (13.2 + 20.5) / 2;
/** Round the hall's East part, along both cross aisles, and down each aisle from its middle. */
export const STORAGE_SEARCH_POINTS: readonly (XZ & { yaw: number })[] = [
  { ...STORAGE_MID, yaw: -Math.PI / 2 },
  { ...southEast, yaw: Math.PI },
  // Off the fridge's corner, so as to see beside it as well as before it.
  { ...at(-11.3, NORTH_LANE_Z), yaw: -Math.PI / 2 },
  // At the cage's corner, for both of the aisles before its doors.
  { ...cageAisleWest, yaw: Math.PI / 2 },
  { ...southLane[2], yaw: -Math.PI / 2 },
  ...AISLE_XS.map((x) => ({ ...at(x, AISLE_MID_Z), yaw: 0 })),
];
/** Just inside, and then where the open leaf hides nothing: as in the old stockroom. The last is for whoever comes in by the West door. */
export const CAGE_SEARCH_POINTS: readonly (XZ & { yaw: number })[] = [
  { ...cage, yaw: Math.PI },
  { ...at(-4.5, 12.1), yaw: 0 },
  { ...cageWest, yaw: Math.PI / 2 },
];
/** Lamps, with the one over `STORAGE_MID`: over the cross aisles, and in the cage, whose wire lets its light out to the fridge. */
export const STORAGE_LAMPS: readonly (readonly [number, number])[] = [
  [STORAGE_MID.x, STORAGE_MID.z], [-20.8, NORTH_LANE_Z], [-14, NORTH_LANE_Z], [-20.8, SOUTH_LANE_Z], [-14, SOUTH_LANE_Z], [-6.9, 13],
];
