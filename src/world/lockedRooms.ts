import { canEnterLockedRoom, type LockedRoomId } from '../sim/staffWing';
import type { GameState, PlayerId } from '../sim/types';
import type { XZ } from './crowd';
import { areaAt, doorSpec } from './doorRegistry';
import { distanceOnFloor, inRect } from './floors';
import { STAFF_WING_CORRIDOR } from './staffWingLayout';

/** The locked rooms' doors, and which of them open to the player (V4 E2). Pure: no three.js, no physics. */

export type KeycardDoorId = 'security_door' | 'office_door' | 'electrical_door' | 'vault_lobby_door' | 'electrical_storage_door';

/** Each keycard door and the locked room behind it. */
export const KEYCARD_DOORS = {
  security_door: 'security_room',
  office_door: 'manager_office',
  electrical_door: 'electrical_room',
  vault_lobby_door: 'vault_lobby',
  electrical_storage_door: 'electrical_room',
} as const satisfies Record<KeycardDoorId, LockedRoomId>;

const DOOR_IDS = Object.keys(KEYCARD_DOORS) as KeycardDoorId[];
/** The vault's own door takes a code. */
const LOCKED_ROOM_IDS: readonly LockedRoomId[] = [...new Set<LockedRoomId>(Object.values(KEYCARD_DOORS)), 'vault'];

export function isKeycardDoorId(id: string): id is KeycardDoorId {
  return Object.prototype.hasOwnProperty.call(KEYCARD_DOORS, id);
}

/** The locked room the point is in, or null. */
export function lockedRoomAt(p: XZ): LockedRoomId | null {
  const id = areaAt(p)?.id;
  return LOCKED_ROOM_IDS.find((room) => room === id) ?? null;
}

/** Anywhere on the vault's side of the basement, both stairs included, from the leaves of their doors on: where a catch is the heist's. */
export function isInVault(p: XZ): boolean {
  const room = lockedRoomAt(p);
  return room === 'vault' || room === 'vault_lobby';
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

/** V5C: the rooms off the staff hallway that nobody may be seen going into. The electrical room has moved downstairs (V7), and its own camera watches it. */
export const HALL_WATCHED_ROOMS = ['manager_office'] as const satisfies readonly LockedRoomId[];

const isHallWatched = (room: LockedRoomId | null): boolean => HALL_WATCHED_ROOMS.some((watched) => watched === room);

/** The hallway camera looks for the player this near a watched door's middle. */
const HALL_WATCH_RANGE_M = 2;
const WATCHED_DOORWAYS: readonly XZ[] =
  DOOR_IDS.filter((id) => isHallWatched(KEYCARD_DOORS[id])).map((id) => doorSpec(id)!.doorway);

const inHallway = (p: XZ): boolean => inRect(p, STAFF_WING_CORRIDOR);

/**
 * Whether the hallway camera saw the player in his last frame on the hallway's floor by a watched
 * door. In the doorway itself the frame hides him, so what it saw before that stands.
 */
export class HallCameraWatch {
  private seen = false;

  /**
   * Once a frame. `sees`, the camera's sight check, runs only in the hallway near a watched door.
   * With the cameras not `live` it has seen nobody, however long he waits in the doorway.
   */
  step(player: XZ, live: boolean, sees: () => boolean): void {
    if (!live) {
      this.seen = false;
      return;
    }
    const near = WATCHED_DOORWAYS.some((door) => distanceOnFloor(player, door) <= HALL_WATCH_RANGE_M);
    if (inHallway(player)) this.seen = near && sees();
    else if (!near && lockedRoomAt(player) === null) this.seen = false;
  }

  /** Whether it saw him at the door, once: the next entry takes a new look. */
  takeSeen(): boolean {
    const { seen } = this;
    this.seen = false;
    return seen;
  }
}

/**
 * V5C: going from the hallway into a watched room before its camera sounds the alarm on that
 * frame, keycard or not. An open job for the room or an escort lets him in.
 */
export function hallCameraTrespass(i: {
  wasRoom: LockedRoomId | null;
  room: LockedRoomId | null;
  seenAtDoor: boolean;
  hasPass: boolean;
  escorted: boolean;
  alarmActive: boolean;
}): boolean {
  return i.wasRoom === null && isHallWatched(i.room) && i.seenAtDoor && !i.hasPass && !i.escorted && !i.alarmActive;
}
