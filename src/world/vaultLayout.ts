import type { XZ } from './crowd';
import type { Rect, SearchPoint } from './doorRegistry';

/**
 * Where the casino's vault is (V5C, V5D, pure data): a short lobby off the casino's East wall, on
 * the doorway the restroom had, the vault's door in the lobby's far wall, and the vault behind it.
 */

/** The lobby. `minX` is the casino's face of its East wall, whose doorway takes a keycard. */
export const VAULT_LOBBY_BOUNDS = {
  minX: 29.0, maxX: 31.8, minZ: -4.4, maxZ: 0.4, doorZMin: -2.9, doorZMax: -1.1,
} as const satisfies Rect & { doorZMin: number; doorZMax: number };

export const VAULT_LOBBY_DOOR_HEIGHT = 2.6;

const DOORWAY_Z = (VAULT_LOBBY_BOUNDS.doorZMin + VAULT_LOBBY_BOUNDS.doorZMax) / 2;
/** The middle of the doorway, in the thickness of the casino's wall. */
export const VAULT_LOBBY_DOORWAY: XZ = { x: VAULT_LOBBY_BOUNDS.minX + 0.17, z: DOORWAY_Z };
/** In the casino, square before the doorway: a guard node too. */
export const VAULT_LOBBY_FRONT: XZ = { x: 27.6, z: DOORWAY_Z };

/**
 * Where a guard looks round the lobby: past the end of its door's open leaf, on the line through both
 * doorways (a guard node too), then in the corner behind that leaf.
 */
export const VAULT_LOBBY_SEARCH_POINTS: readonly SearchPoint[] = [
  { x: 31.3, z: DOORWAY_Z, yaw: 0 },
  { x: 31.42, z: -3.4, yaw: -Math.PI / 2 },
];

/** The vault. */
export const VAULT_ROOM_BOUNDS = { minX: 32.0, maxX: 36.1, minZ: -5.9, maxZ: 1.5 } as const satisfies Rect;

/** The vault's door, standing on the floor in the middle of the wall between the two. */
export const VAULT_DOOR = { x: 31.9, z: -2.0, width: 1.6, height: 2.2 } as const;

/** Its doorway, in the thickness of that wall. It counts as the lobby, so that nobody between the two is in neither. */
export const VAULT_DOORWAY_BOUNDS = {
  minX: VAULT_LOBBY_BOUNDS.maxX, maxX: VAULT_ROOM_BOUNDS.minX,
  minZ: VAULT_DOOR.z - VAULT_DOOR.width / 2, maxZ: VAULT_DOOR.z + VAULT_DOOR.width / 2,
} as const satisfies Rect;

/** Left open with nobody in its way, the vault's door shuts after this long. */
export const VAULT_DOOR_CLOSE_SECONDS = 6;

/** The keypad on the lobby's far wall, beside the door. `y` and `z` are its middle. */
export const VAULT_KEYPAD = { y: 1.35, z: -0.85, w: 0.24, h: 0.34, d: 0.05 } as const;

/** From just inside its door a guard sees all of the vault: a guard node too. */
export const VAULT_SEARCH_POINT: SearchPoint = { x: 33.4, z: DOORWAY_Z, yaw: Math.PI / 2 };

/** The deed's safe, against the back wall across from the door. All of these are too high to climb. */
export const VAULT_DEED_SAFE = { x: 35.8, z: DOORWAY_Z, w: 1.6, h: 2.2, d: 0.6 } as const;
/** Shelves along the two end walls, clear of the door's open leaf. */
export const VAULT_SHELVES = [
  { x: 34.6, z: VAULT_ROOM_BOUNDS.minZ + 0.225, w: 2.0, h: 2.3, d: 0.45 },
  { x: 34.6, z: VAULT_ROOM_BOUNDS.maxZ - 0.225, w: 2.0, h: 2.3, d: 0.45 },
] as const;

/** In the corner past the keypad: the one place that sees all of the lobby's floor and, with that door behind its shoulder, none of the vault. */
export const VAULT_LOBBY_CAMERA_MOUNT = { x: 31.52, y: 2.87, z: 0.07, yaw: -2.55, pitch: -0.75 } as const;
