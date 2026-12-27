import type { XZ } from './crowd';
import type { Rect, SearchPoint } from './doorRegistry';

/**
 * Where the casino's vault is (V5C, pure data): a short lobby off the casino's East wall, on the
 * doorway the restroom had, and the vault's door in the lobby's far wall.
 */

/** The lobby. `minX` is the casino's face of its East wall; the doorway in it is open. */
export const VAULT_LOBBY_BOUNDS = {
  minX: 29.0, maxX: 31.8, minZ: -4.4, maxZ: 0.4, doorZMin: -2.9, doorZMax: -1.1,
} as const satisfies Rect & { doorZMin: number; doorZMax: number };

export const VAULT_LOBBY_DOOR_HEIGHT = 2.6;

const DOORWAY_Z = (VAULT_LOBBY_BOUNDS.doorZMin + VAULT_LOBBY_BOUNDS.doorZMax) / 2;
/** The middle of the doorway, in the thickness of the casino's wall. */
export const VAULT_LOBBY_DOORWAY: XZ = { x: VAULT_LOBBY_BOUNDS.minX + 0.17, z: DOORWAY_Z };
/** In the casino, square before the doorway. */
export const VAULT_LOBBY_FRONT: XZ = { x: 27.6, z: DOORWAY_Z };

/**
 * From here a guard sees the whole lobby. It is on the line from the casino's East aisle through the
 * middle of the doorway, so the guards' graph needs no node of its own in here.
 */
export const VAULT_LOBBY_SEARCH_POINT: SearchPoint = { x: 30.4, z: -2.5, yaw: 0 };

/** Kept free for the vault itself. Nothing is built here yet. */
export const VAULT_ROOM_BOUNDS = { minX: 32.0, maxX: 36.1, minZ: -5.9, maxZ: 1.5 } as const satisfies Rect;

/** The vault's door, standing on the floor in the middle of the wall between the two. */
export const VAULT_DOOR = { x: 31.9, z: -2.0, width: 1.6, height: 2.2 } as const;
