import type { XZ } from './crowd';
import type { SearchPoint } from './doorRegistry';
import { EAST_STAIRS, FIRE_STAIRS, FLOOR_Y, type FloorRect } from './floors';

/**
 * Where the casino's vault is (V5C, V5D; downstairs since V7; pure data): the hallway at the foot
 * of the East stairs, the vault's door in its East wall and the vault behind it, and from the
 * hallway's South end a passage West under the food court to the fire stairs. All of it is on the
 * basement's floor, with solid ground between it and the West side.
 */

const below = <R extends { minX: number; maxX: number; minZ: number; maxZ: number }>(r: R): R & { floor: -1 } => ({ ...r, floor: -1 });
const GROUND_Y = FLOOR_Y[-1];

/** The doors of the two stairs: the first takes a keycard, the second opens from inside only. */
export const [VAULT_STAIRS_DOOR] = EAST_STAIRS.well.doors;
export const [FIRE_EXIT_DOOR] = FIRE_STAIRS.well.doors;
export const FIRE_EXIT_DOOR_ID = 'fire_exit_door';
/** Left open with nobody in its leaf's way, the fire exit shuts after this long. */
export const FIRE_EXIT_CLOSE_SECONDS = 4;

/** The middle of the East stairs' doorway, in the thickness of the food court's wall. */
export const VAULT_LOBBY_DOORWAY: XZ = {
  x: (VAULT_STAIRS_DOOR.outside + VAULT_STAIRS_DOOR.inside) / 2, z: (VAULT_STAIRS_DOOR.min + VAULT_STAIRS_DOOR.max) / 2,
};
/** In the casino, square before the doorway: a guard node too. */
export const VAULT_LOBBY_FRONT: XZ = EAST_STAIRS.top;

/** The vault's door, standing on the ground in the wall between the hallway and the vault. */
export const VAULT_DOOR = { x: 31.4, z: 6.5, floor: -1, width: 1.6, height: 2.2 } as const;

/** The vault. */
export const VAULT_ROOM_BOUNDS = below({ minX: 31.5, maxX: 35.6, minZ: 2.6, maxZ: 10 } as const);
/** The hallway before it, from the last step of the East stairs on. */
export const VAULT_HALLWAY = below({ minX: 28.3, maxX: 31.3, minZ: -0.8, maxZ: 14 } as const);
/** From the hallway's South end to the foot of the fire stairs, as wide as the hallway. */
export const VAULT_PASSAGE = below({ minX: 15.1, maxX: VAULT_HALLWAY.minX, minZ: 11, maxZ: 14 } as const);

/** The vault's doorway, in the thickness of that wall. It counts as the hallway, so that nobody between the two is in neither. */
export const VAULT_DOORWAY_BOUNDS = below({
  minX: VAULT_HALLWAY.maxX, maxX: VAULT_ROOM_BOUNDS.minX,
  minZ: VAULT_DOOR.z - VAULT_DOOR.width / 2, maxZ: VAULT_DOOR.z + VAULT_DOOR.width / 2,
});

/** Every place somebody can stand on this side of the basement, the stairwells aside. */
export const VAULT_SIDE_OPEN: readonly FloorRect[] = [VAULT_HALLWAY, VAULT_PASSAGE, VAULT_ROOM_BOUNDS, VAULT_DOORWAY_BOUNDS];

/** Left open with nobody in its way, the vault's door shuts after this long. */
export const VAULT_DOOR_CLOSE_SECONDS = 6;

/** The keypad on the hallway's East wall, beside the door. `y`, over the hallway's ground, and `z` are its middle. */
export const VAULT_KEYPAD = { y: 1.35, z: 7.65, w: 0.24, h: 0.34, d: 0.05 } as const;

const at = (x: number, z: number): XZ => ({ x, z, floor: -1 });
/** From just inside its door a guard sees all of the vault: a guard node too. */
export const VAULT_SEARCH_POINT: SearchPoint = { ...at(32.9, VAULT_DOOR.z), yaw: Math.PI / 2 };

const HALLWAY_X = EAST_STAIRS.bottom.x;
const PASSAGE_Z = FIRE_STAIRS.bottom.z;
/** The guards' nodes between the two stairs, which begin and end the row: before the vault's door, in the corner, and in the passage. */
export const VAULT_DOOR_FRONT: XZ = at(HALLWAY_X, VAULT_DOOR.z);
export const VAULT_CORNER: XZ = at(HALLWAY_X, PASSAGE_Z);
export const VAULT_PASSAGE_MIDDLE: XZ = at(22, PASSAGE_Z);

/**
 * Where a guard looks round: before the vault's door, at the foot of either stair, in the corner
 * and the passage between them, and on the landings, for whoever stands on the steps or behind a door.
 */
export const VAULT_LOBBY_SEARCH_POINTS: readonly SearchPoint[] = [
  { ...VAULT_DOOR_FRONT, yaw: 0 },
  { ...EAST_STAIRS.bottom, yaw: 0 },
  { ...VAULT_CORNER, yaw: -Math.PI / 2 },
  { ...VAULT_PASSAGE_MIDDLE, yaw: -Math.PI / 2 },
  { ...FIRE_STAIRS.bottom, yaw: 0 },
  { ...EAST_STAIRS.via[0], yaw: -Math.PI / 2 },
  { ...FIRE_STAIRS.via[0], yaw: Math.PI },
];

/** The deed's safe, against the back wall across from the door. All of these are too high to climb. */
export const VAULT_DEED_SAFE = { x: 35.3, z: VAULT_DOOR.z, w: 1.6, h: 2.2, d: 0.6 } as const;
/** Shelves along the two end walls, clear of the door's open leaf. */
export const VAULT_SHELVES = [
  { x: 34.1, z: VAULT_ROOM_BOUNDS.minZ + 0.225, w: 2.0, h: 2.3, d: 0.45 },
  { x: 34.1, z: VAULT_ROOM_BOUNDS.maxZ - 0.225, w: 2.0, h: 2.3, d: 0.45 },
] as const;

/**
 * Kept free in the hallway's South-East corner for a crate 1.2 m high, with a place to stand on its
 * two free sides. No camera, lamp, sign or route is in it.
 */
export const VAULT_CRATE_PLACE = {
  ...below({ minX: 30.2, maxX: VAULT_HALLWAY.maxX - 0.1, minZ: 12.7, maxZ: VAULT_HALLWAY.maxZ }), height: 1.2,
  stands: [{ ...at(29.75, 13.35), yaw: Math.PI / 2 }, { ...at(30.8, 12.3), yaw: 0 }],
} as const;

/** In the hallway's far corner, over the crate: it looks North along the vault's wall, past the door's frame, and into the mouth of the passage, and sees none of the vault. */
export const VAULT_LOBBY_CAMERA_MOUNT = { x: 30.95, y: GROUND_Y + 2.87, z: 13.65, yaw: -2.45, pitch: -0.35, floor: -1 } as const;
