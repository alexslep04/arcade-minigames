import { canEnterLockedRoom, type LockedRoomId } from '../sim/staffWing';
import type { GameState, PlayerId } from '../sim/types';
import type { XZ } from './crowd';
import { areaAt } from './doorRegistry';

/** The locked rooms' doors, and which of them open to the player (V4 E2). Pure: no three.js, no physics. */

export type KeycardDoorId = 'security_door' | 'office_door' | 'electrical_door';

/** Each keycard door and the locked room behind it. */
export const KEYCARD_DOORS: Readonly<Record<KeycardDoorId, LockedRoomId>> = {
  security_door: 'security_room',
  office_door: 'manager_office',
  electrical_door: 'electrical_room',
};

const DOOR_IDS = Object.keys(KEYCARD_DOORS) as KeycardDoorId[];

export function isKeycardDoorId(id: string): id is KeycardDoorId {
  return Object.prototype.hasOwnProperty.call(KEYCARD_DOORS, id);
}

/** The locked room the point is in, or null. */
export function lockedRoomAt(p: XZ): LockedRoomId | null {
  const id = areaAt(p)?.id;
  return Object.values(KEYCARD_DOORS).find((room) => room === id) ?? null;
}

/**
 * Whether the player at `pos` may open the door, or hold it open (ruling R21): with a keycard
 * valid this shift or a job pass for its room, and always from inside, so nobody is shut in.
 */
export function keycardDoorUnlocked(state: GameState, playerId: PlayerId, door: KeycardDoorId, pos: XZ): boolean {
  const room = KEYCARD_DOORS[door];
  return lockedRoomAt(pos) === room || canEnterLockedRoom(state, playerId, room);
}

export function unlockedKeycardDoors(state: GameState, playerId: PlayerId, pos: XZ): Set<KeycardDoorId> {
  return new Set(DOOR_IDS.filter((door) => keycardDoorUnlocked(state, playerId, door, pos)));
}
