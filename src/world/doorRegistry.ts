import { RESTROOM_AREAS } from './areas';
import {
  CORRIDOR_SEARCH_POINTS,
  ELECTRICAL_DOORS,
  ELECTRICAL_ROOM_BOUNDS,
  ELECTRICAL_SEARCH_POINTS,
  SERVICE_CORRIDOR,
  SOUTH_STAIRS_PASSAGE,
  WEST_PASSAGE_SEARCH_POINT,
  WEST_STAIRS_PASSAGE,
} from './basementLayout';
import type { Chokepoint, XZ } from './crowd';
import { EMPLOYEE_RESTROOM_BOUNDS, employeeStallPoint } from './employeeRestroom';
import { EMPLOYEE_RESTROOM_DOOR, EMPLOYEE_ROOM_BOUNDS } from './employeeRoom';
import { EAST_STAIRS, FIRE_STAIRS, SOUTH_STAIRS, STAIRS, WEST_STAIRS, distanceOnFloor, floorOf, inRect, isBehindLeaf, leafFace, placeOf, stairAt, type FloorRect, type Place, type StairDoor, type StairSpec } from './floors';
import type { DoorInteractableId } from './interactables';
import { MAINTENANCE_DOOR_ID, MAINTENANCE_ROOM_BOUNDS } from './maintenanceCloset';
import { NORTH_WALL_BACK_Z, WALL_T, type NorthAnnexBounds } from './northAnnex';
import {
  SECURITY_DOOR_CLOSE_SECONDS,
  SECURITY_DOOR_FRONT,
  SECURITY_DOORWAY,
  SECURITY_ROOM_BOUNDS,
} from './securityRoom';
import {
  BREAK_ROOM_WING_DOOR,
  BREAK_ROOM_WING_DOOR_INSIDE,
  MANAGER_OFFICE_BOUNDS,
  STAFF_WING_BOUNDS,
  STAFF_WING_CORRIDOR,
  STAFF_WING_WEST_DOOR,
  WING_CORRIDOR_MID_Z,
  WING_CORRIDOR_WALL,
  WING_PASSAGE_BOUNDS,
  WING_PASSAGE_MID,
  WING_ROOMS_MID_Z,
  WING_ROOM_DOORS,
} from './staffWingLayout';
import {
  CAGE_SEARCH_POINTS,
  LIFT,
  PRIZE_CAGE_BOUNDS,
  PRIZE_CAGE_DOOR,
  PRIZE_CAGE_WEST_DOOR,
  STORAGE_DOORWAYS,
  STORAGE_OPEN,
  STORAGE_SEARCH_POINTS,
} from './storageLayout';
import { liftCar } from './goodsLift';
import { STALL_LOCAL, STALL_ZS, annexWorldPoint, casinoStallWorldPoint, stallWorldPoint } from './stallLayout';
import {
  FIRE_EXIT_CLOSE_SECONDS,
  FIRE_EXIT_DOOR,
  FIRE_EXIT_DOOR_ID,
  VAULT_DOOR,
  VAULT_DOORWAY_BOUNDS,
  VAULT_DOOR_CLOSE_SECONDS,
  VAULT_HALLWAY,
  VAULT_LOBBY_DOORWAY,
  VAULT_LOBBY_FRONT,
  VAULT_LOBBY_SEARCH_POINTS,
  VAULT_PASSAGE,
  VAULT_ROOM_BOUNDS,
  VAULT_SEARCH_POINT,
} from './vaultLayout';

/**
 * Every door and every room behind one: who may open which door, who goes into
 * which area, and where a guard looks inside it. A new door is one row in
 * `DOOR_SPECS`, a new room one row in `AREA_SPECS`. Never import scene.ts here
 * (an import cycle).
 */

/**
 * `code`: the vault's. Guards open it; for the player its keypad does. `exit`: a fire exit, for the
 * player and guards from behind its leaf alone (`opensFrom`).
 */
export type DoorAccess = 'public' | 'staff' | 'keycard' | 'stall' | 'code' | 'exit';
export type DoorUser = 'customer' | 'worker' | 'guard';
export type AreaId = 'west_restroom' | 'south_restroom' | 'casino_restroom' | 'maintenance_room' | 'employee_room' |
  'security_room' | 'employee_restroom' | 'staff_wing' | 'manager_office' | 'electrical_room' |
  'vault_lobby' | 'vault' | 'storage_hall' | 'service_corridor' | 'prize_cage';
export type AreaKind = 'restroom' | 'staff_room' | 'locked_room';

export type Rect = FloorRect;

export interface DoorSpec {
  id: DoorInteractableId;
  access: DoorAccess;
  /** The middle of the doorway. */
  doorway: Place;
  /** The area behind the door; null for a stall. */
  area: AreaId | null;
  /** The area it opens from, if not the open floor. */
  from?: AreaId;
  /** It leads from one area on into another: whoever goes back by it is followed into `from` too. */
  bothWays?: true;
  /** A self-closing door shuts this long after its doorway clears. */
  autoCloseSeconds?: number;
  /** It also shuts once the player has come in through it. */
  shutsBehindPlayer?: boolean;
}

/** Where a searching guard stands to look all round him, and which way he turns first: `yaw` is atan2(dx, dz). */
export interface SearchPoint extends XZ { yaw: number }

export interface AreaSpec {
  id: AreaId;
  kind: AreaKind;
  bounds: readonly Rect[];
  /** The middles of the ways in that have no door, from the area `from`. */
  openings?: readonly XZ[];
  from?: AreaId;
  /** Whether customers go in. */
  customers: boolean;
  /** Whether maintenance workers go in. */
  workers: boolean;
  /** Whether a guard follows a wanted player in and searches it. */
  guardFollow: boolean;
  /** He follows through its door someone last seen this near it, if not the usual 2.5 m. */
  followRadiusM?: number;
  /** Too big for a round that always starts at the first point: he starts where they were last seen. */
  searchFromSighting?: true;
  searchPoints: readonly SearchPoint[];
  /** Outside the doorway, where a customer reporting to a guard inside waits. Required when `customers` is false. */
  waitPoint: XZ | null;
  /** Parts of it that are waited for elsewhere: those by another of its ways in. */
  otherWaits?: readonly { bounds: readonly Rect[]; waitPoint: XZ }[];
}

/** What a guard needs to follow someone into an area and search it. */
export interface SearchArea {
  id: AreaId;
  bounds: readonly Rect[];
  doorways: readonly XZ[];
  points: readonly SearchPoint[];
  /** The area its door opens from; undefined for the open floor. */
  from?: AreaId;
  /** Its doors to an area that has other ways in as well (`bothWays`). */
  passages?: readonly { from: AreaId; door: XZ }[];
  followRadiusM?: number;
  /** See `searchFromSighting`. */
  fromSighting?: true;
}

const doorCentreX = (room: Pick<NorthAnnexBounds, 'doorXMin' | 'doorXMax'>) => (room.doorXMin + room.doorXMax) / 2;

/** Middle of a doorway through the 0.5 m North wall. */
const northDoorway = (room: Pick<NorthAnnexBounds, 'doorXMin' | 'doorXMax' | 'maxZ'>): Place =>
  ({ x: doorCentreX(room), z: (room.maxZ + NORTH_WALL_BACK_Z) / 2 });

/** The lobby in front of a North wall staff room's door. */
const lobbyWaitPoint = (room: NorthAnnexBounds): XZ => ({ x: doorCentreX(room), z: room.maxZ + 1.8 });

/** Middle of a room's doorway off the staff wing's corridor. */
const wingDoorway = (id: DoorInteractableId): Place => ({
  x: WING_ROOM_DOORS.find((door) => door.id === id)!.centreX,
  z: (WING_CORRIDOR_WALL.minZ + WING_CORRIDOR_WALL.maxZ) / 2,
});

/** The locked rooms off the staff wing and downstairs, and the stairs to the vault shut their doors this long after the doorway clears. */
const LOCKED_DOOR_CLOSE_SECONDS = 4;
/** The staff hallway is 3 m deep: seen running in from the lobby, the player is followed to the room ahead. */
const WING_FOLLOW_RADIUS_M = 3.5;

const stallDoors = (south: boolean): DoorSpec[] => STALL_ZS.map((_, k) => ({
  id: `${south ? 'south_' : ''}stall_door_${k}` as DoorInteractableId,
  access: 'stall',
  doorway: stallWorldPoint(k, south, STALL_LOCAL.doorZ),
  area: null,
}));

/** Middle of a stair door's doorway, or of one built like it. */
const stairDoorway = ({ wall, min, max, outside, inside, floor }: StairDoor): Place => {
  const [along, across] = [(min + max) / 2, (outside + inside) / 2];
  return placeOf(wall === 'east' ? { x: across, z: along, floor } : { x: along, z: across, floor });
};
/** The floor in the doorway of a stair's door, from its shut leaf on: the recess before that belongs to the room outside. */
const doorwayBounds = (door: StairDoor): Rect => {
  const { wall, min, max, inside, floor = 0 } = door;
  const [near, far] = [leafFace(door), inside].sort((a, b) => a - b);
  return wall === 'east' ? { minX: near, maxX: far, minZ: min, maxZ: max, floor } : { minX: min, maxX: max, minZ: near, maxZ: far, floor };
};
/** All of a stairwell between its doors, on both floors: a stair changes floors halfway. */
const stairwellBounds = ({ flights, well }: StairSpec): Rect[] =>
  [...flights.flatMap((flight): Rect[] => [{ ...flight, floor: 0 }, { ...flight, floor: -1 }]), ...(well ? [well.head, well.foot] : [])]
    .map(({ minX, maxX, minZ, maxZ, floor }) => ({ minX, maxX, minZ, maxZ, floor }));

/** What of the service corridor is by the West stairs: they and their doorway, the passage from them and the loop's West side. */
const WEST_STAIRS_SIDE: readonly Rect[] = [
  ...stairwellBounds(WEST_STAIRS), WEST_STAIRS_PASSAGE, SERVICE_CORRIDOR[3],
  ...WEST_STAIRS.well.doors.map(({ min, max, inside, outside }): Rect => ({ minX: min, maxX: max, minZ: inside, maxZ: outside })),
];
/** Those stairs are off the staff hallway, so it is before that one's door in the West wing. */
const WEST_STAIRS_WAIT_POINT: XZ = { x: doorCentreX(STAFF_WING_WEST_DOOR), z: STAFF_WING_BOUNDS.maxZ + 1.8 };

const middleOf = ({ minX, maxX, minZ, maxZ, floor }: Rect): Place => placeOf({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, floor });

const electricalDoor = (door: StairDoor): DoorSpec => ({
  id: door.id as DoorInteractableId, access: 'keycard', doorway: stairDoorway(door), area: 'electrical_room', from: 'service_corridor',
  autoCloseSeconds: LOCKED_DOOR_CLOSE_SECONDS,
});

export const DOOR_SPECS: readonly DoorSpec[] = [
  { id: 'restroom_door', access: 'public', doorway: { x: -31.0, z: -10.5 }, area: 'west_restroom' },
  { id: 'south_restroom_door', access: 'public', doorway: { x: -1.0, z: 23.0 }, area: 'south_restroom' },
  { id: 'casino_restroom_door', access: 'public', doorway: { x: 29.17, z: -12.0 }, area: 'casino_restroom' },
  {
    id: MAINTENANCE_DOOR_ID, access: 'staff',
    doorway: northDoorway(MAINTENANCE_ROOM_BOUNDS), area: 'maintenance_room',
  },
  { id: 'employee_door', access: 'staff', doorway: northDoorway(EMPLOYEE_ROOM_BOUNDS), area: 'employee_room' },
  {
    id: 'security_door', access: 'keycard', doorway: { ...SECURITY_DOORWAY }, area: 'security_room',
    autoCloseSeconds: SECURITY_DOOR_CLOSE_SECONDS,
  },
  {
    id: 'employee_restroom_door', access: 'staff',
    doorway: {
      x: (EMPLOYEE_RESTROOM_DOOR.xMin + EMPLOYEE_RESTROOM_DOOR.xMax) / 2,
      z: EMPLOYEE_ROOM_BOUNDS.minZ - WALL_T / 2,
    },
    area: 'employee_restroom', from: 'employee_room',
  },
  { id: 'staff_wing_door', access: 'staff', doorway: northDoorway(STAFF_WING_BOUNDS), area: 'staff_wing' },
  {
    id: 'office_door', access: 'keycard', doorway: wingDoorway('office_door'), area: 'manager_office', from: 'staff_wing',
    autoCloseSeconds: LOCKED_DOOR_CLOSE_SECONDS,
  },
  electricalDoor(ELECTRICAL_DOORS[0]),
  {
    id: 'vault_lobby_door', access: 'keycard', doorway: placeOf(VAULT_LOBBY_DOORWAY), area: 'vault_lobby',
    autoCloseSeconds: LOCKED_DOOR_CLOSE_SECONDS,
  },
  {
    id: 'vault_door', access: 'code', doorway: { x: VAULT_DOOR.x, z: VAULT_DOOR.z, floor: VAULT_DOOR.floor }, area: 'vault', from: 'vault_lobby',
    autoCloseSeconds: VAULT_DOOR_CLOSE_SECONDS, shutsBehindPlayer: true,
  },
  // The stairs behind it lead only to the basement, so to people they are a part of that.
  { id: 'south_stairs_door', access: 'staff', doorway: stairDoorway(SOUTH_STAIRS.well.doors[0]), area: 'service_corridor' },
  // V7: the staff wing's second door, the West stairs', a part of the basement like the South ones, and the electrical room's second one.
  {
    id: 'staff_wing_west_door', access: 'staff', doorway: northDoorway({ ...STAFF_WING_WEST_DOOR, maxZ: STAFF_WING_BOUNDS.maxZ }),
    area: 'staff_wing',
  },
  { id: 'west_stairs_door', access: 'staff', doorway: stairDoorway(WEST_STAIRS.well.doors[0]), area: 'service_corridor', from: 'staff_wing' },
  electricalDoor(ELECTRICAL_DOORS[1]),
  // V7, the vault's side: the way out by the fire stairs.
  {
    id: FIRE_EXIT_DOOR_ID, access: 'exit', doorway: stairDoorway(FIRE_EXIT_DOOR), area: 'vault_lobby',
    autoCloseSeconds: FIRE_EXIT_CLOSE_SECONDS,
  },
  // V7 storage: the way on from the staff hallway to the Break Room, and the cage in the storage hall.
  {
    id: 'break_room_wing_door', access: 'staff', doorway: stairDoorway(BREAK_ROOM_WING_DOOR), area: 'employee_room', from: 'staff_wing',
    bothWays: true,
  },
  { id: 'prize_cage_door', access: 'staff', doorway: stairDoorway(PRIZE_CAGE_DOOR), area: 'prize_cage', from: 'storage_hall' },
  { id: 'prize_cage_west_door', access: 'staff', doorway: stairDoorway(PRIZE_CAGE_WEST_DOOR), area: 'prize_cage', from: 'storage_hall' },
  ...stallDoors(false),
  ...stallDoors(true),
  ...([0, 1, 2] as const).map((i): DoorSpec => ({
    id: `casino_stall_door_${i}`,
    access: 'stall',
    doorway: casinoStallWorldPoint(i, STALL_LOCAL.doorZ),
    area: null,
  })),
  {
    id: 'employee_stall_door', access: 'stall',
    doorway: employeeStallPoint(STALL_LOCAL.doorZ), area: null,
  },
];

/** In the hallway beside the stalls, by way of their doors (-X). */
const HALLWAY_POINTS: readonly SearchPoint[] = [
  { x: -32.2, z: -10.5, yaw: -Math.PI / 2 },
  { x: -33.4, z: -12.9, yaw: -Math.PI / 2 },
  { x: -33.4, z: -9.1, yaw: -Math.PI / 2 },
];
/** The last one looks down the side of the last stall, where the others can't see. */
const WEST_RESTROOM_POINTS: readonly SearchPoint[] = [...HALLWAY_POINTS, { x: -33.4, z: -6.4, yaw: -Math.PI / 2 }];

/** The same spots in the South annex, a quarter turn round: its stall doors face -Z, so he looks +Z. */
const SOUTH_RESTROOM_POINTS: readonly SearchPoint[] = WEST_RESTROOM_POINTS.map(({ x, z }) =>
  ({ ...annexWorldPoint('south', { x, z }), yaw: 0 }));

/** And in the casino annex, half a turn round: he looks +X. */
const CASINO_RESTROOM_POINTS: readonly SearchPoint[] = [...HALLWAY_POINTS, { x: -33.4, z: -7.6 }].map(({ x, z }) =>
  ({ ...annexWorldPoint('casino', { x, z }), yaw: Math.PI / 2 }));

export const AREA_SPECS: readonly AreaSpec[] = [
  {
    id: 'west_restroom', kind: 'restroom', bounds: [RESTROOM_AREAS[0]],
    customers: true, workers: true, guardFollow: true,
    searchPoints: WEST_RESTROOM_POINTS, waitPoint: null,
  },
  {
    id: 'south_restroom', kind: 'restroom', bounds: [RESTROOM_AREAS[1]],
    customers: true, workers: true, guardFollow: true,
    searchPoints: SOUTH_RESTROOM_POINTS, waitPoint: null,
  },
  {
    id: 'casino_restroom', kind: 'restroom', bounds: [RESTROOM_AREAS[2]],
    customers: true, workers: true, guardFollow: true,
    searchPoints: CASINO_RESTROOM_POINTS, waitPoint: null,
  },
  {
    id: 'maintenance_room', kind: 'staff_room', bounds: [MAINTENANCE_ROOM_BOUNDS],
    customers: false, workers: true, guardFollow: true,
    searchPoints: [
      { x: -7.2, z: -24.6, yaw: Math.PI },
      { x: -5.6, z: -25.3, yaw: Math.PI / 2 },
      { x: -8.0, z: -25.4, yaw: -Math.PI / 2 },
    ],
    waitPoint: lobbyWaitPoint(MAINTENANCE_ROOM_BOUNDS),
  },
  {
    id: 'employee_room', kind: 'staff_room', bounds: [EMPLOYEE_ROOM_BOUNDS],
    customers: false, workers: false, guardFollow: true,
    searchPoints: [
      { x: -12.65, z: -24.6, yaw: Math.PI },
      { x: -11.4, z: -26.0, yaw: Math.PI },
      // Past the open leaf, by way of the front corner behind it.
      { x: -14.6, z: -25.9, yaw: -0.8 },
    ],
    waitPoint: lobbyWaitPoint(EMPLOYEE_ROOM_BOUNDS),
  },
  {
    id: 'security_room', kind: 'locked_room', bounds: [SECURITY_ROOM_BOUNDS],
    customers: false, workers: true, guardFollow: true,
    // Just inside, then where the open leaf hides nothing; so too in the staff wing's rooms.
    searchPoints: [{ x: 14.4, z: -17.5, yaw: Math.PI / 2 }, { x: 15.4, z: -16.9, yaw: -Math.PI / 2 }],
    // The door is on the lobby's east wall; this is its guard nav front node.
    waitPoint: { ...SECURITY_DOOR_FRONT },
  },
  {
    id: 'employee_restroom', kind: 'restroom', bounds: [EMPLOYEE_RESTROOM_BOUNDS],
    customers: false, workers: false, guardFollow: true,
    searchPoints: [
      { x: -15.3, z: -30.0, yaw: Math.PI * 3 / 4 },
      // Before the stall, where he sees into it and behind the open leaf.
      { x: -16.0, z: -31.4, yaw: 0 },
    ],
    // Entered through the employee room, so the wait is before that room's door.
    waitPoint: lobbyWaitPoint(EMPLOYEE_ROOM_BOUNDS),
  },
  // The staff wing. Its rooms open off the corridor, so every wait is before the wing's own door.
  {
    id: 'staff_wing', kind: 'staff_room', bounds: [STAFF_WING_CORRIDOR, WING_PASSAGE_BOUNDS],
    customers: false, workers: true, guardFollow: true,
    searchPoints: [
      { x: -19.5, z: WING_CORRIDOR_MID_Z, yaw: -Math.PI / 2 },
      { x: -22.9, z: WING_CORRIDOR_MID_Z, yaw: -Math.PI / 2 },
      // On the line of its West door, clear of the leaf that opens there.
      { x: -28, z: -25.4, yaw: -Math.PI / 2 },
      // In the passage to the Break Room.
      { ...WING_PASSAGE_MID, yaw: Math.PI / 2 },
    ],
    waitPoint: lobbyWaitPoint(STAFF_WING_BOUNDS),
  },
  {
    id: 'manager_office', kind: 'locked_room', bounds: [MANAGER_OFFICE_BOUNDS],
    customers: false, workers: true, guardFollow: true, followRadiusM: WING_FOLLOW_RADIUS_M,
    searchPoints: [{ x: -22.9, z: WING_ROOMS_MID_Z, yaw: Math.PI }, { x: -23.9, z: WING_ROOMS_MID_Z + 0.1, yaw: 0 }],
    waitPoint: lobbyWaitPoint(STAFF_WING_BOUNDS),
  },
  {
    id: 'electrical_room', kind: 'locked_room', bounds: [ELECTRICAL_ROOM_BOUNDS],
    customers: false, workers: true, guardFollow: true,
    searchPoints: ELECTRICAL_SEARCH_POINTS,
    // Down in the basement, like the storage hall.
    waitPoint: placeOf(SOUTH_STAIRS.top),
  },
  {
    // All that is behind the keycard's door and the fire exit, but the vault: the two stairs, the hallway and the passage.
    id: 'vault_lobby', kind: 'locked_room',
    bounds: [
      VAULT_HALLWAY, VAULT_PASSAGE, VAULT_DOORWAY_BOUNDS,
      ...[EAST_STAIRS, FIRE_STAIRS].flatMap((stair) => [
        // The fire stairs' well starts inside the hall's wall, a little before the leaf.
        ...stairwellBounds(stair).map((r) => ({ ...r, minX: Math.max(r.minX, leafFace(stair.well.doors[0])) })),
        ...stair.well.doors.map(doorwayBounds),
      ]),
    ],
    customers: false, workers: false, guardFollow: true,
    searchPoints: VAULT_LOBBY_SEARCH_POINTS, searchFromSighting: true,
    waitPoint: { ...VAULT_LOBBY_FRONT },
  },
  {
    id: 'vault', kind: 'locked_room', bounds: [VAULT_ROOM_BOUNDS],
    customers: false, workers: false, guardFollow: true,
    searchPoints: [VAULT_SEARCH_POINT],
    // Entered by way of the East stairs, so the wait is before their door.
    waitPoint: { ...VAULT_LOBBY_FRONT },
  },
  // The basement. Customers never go down, so every wait is before the door of the stairs.
  {
    id: 'storage_hall', kind: 'staff_room', bounds: [...STORAGE_OPEN, ...STORAGE_DOORWAYS, { ...liftCar(LIFT), floor: -1 }],
    openings: STORAGE_DOORWAYS.map(middleOf), from: 'service_corridor',
    customers: false, workers: true, guardFollow: true,
    searchPoints: STORAGE_SEARCH_POINTS,
    searchFromSighting: true,
    waitPoint: placeOf(SOUTH_STAIRS.top),
  },
  {
    id: 'service_corridor', kind: 'staff_room',
    bounds: [...SERVICE_CORRIDOR, SOUTH_STAIRS_PASSAGE, WEST_STAIRS_PASSAGE, ...[SOUTH_STAIRS, WEST_STAIRS].flatMap(stairwellBounds)],
    customers: false, workers: true, guardFollow: true,
    // Those after the loop's are on the landings, for whoever stands on the stairs or behind their door, and in the passage to the West ones.
    searchPoints: [
      ...CORRIDOR_SEARCH_POINTS, { ...placeOf(SOUTH_STAIRS.via[0]), yaw: Math.PI },
      WEST_PASSAGE_SEARCH_POINT, { ...placeOf(WEST_STAIRS.via[1]), yaw: 0 },
    ],
    searchFromSighting: true,
    waitPoint: placeOf(SOUTH_STAIRS.top),
    otherWaits: [{ bounds: WEST_STAIRS_SIDE, waitPoint: WEST_STAIRS_WAIT_POINT }],
  },
  // V7 storage: the old stockroom's stock, fenced off in the storage hall.
  {
    id: 'prize_cage', kind: 'staff_room', bounds: [PRIZE_CAGE_BOUNDS],
    customers: false, workers: true, guardFollow: true,
    searchPoints: CAGE_SEARCH_POINTS,
    waitPoint: placeOf(SOUTH_STAIRS.top),
  },
];

const OPENS: Readonly<Record<DoorUser, readonly DoorAccess[]>> = {
  customer: ['public', 'stall'],
  worker: ['public', 'staff', 'keycard'],
  guard: ['public', 'staff', 'keycard', 'code', 'exit'],
};

export function mayOpen(user: DoorUser, access: DoorAccess): boolean {
  return OPENS[user].includes(access);
}

const DOORS_BY_ID: ReadonlyMap<string, DoorSpec> = new Map(DOOR_SPECS.map((door) => [door.id, door]));

export function doorSpec(id: string): DoorSpec | null {
  return DOORS_BY_ID.get(id) ?? null;
}

export function areaSpec(id: AreaId): AreaSpec {
  return AREA_SPECS.find((area) => area.id === id)!;
}

/** The middles of an area's doorways that lead in. */
export function areaDoorways({ id }: Pick<AreaSpec, 'id'>): XZ[] {
  return DOOR_SPECS.filter((door) => door.area === id && door.access !== 'exit').map((door) => door.doorway);
}

/** Whether a shut door has anything to open it by where `from` is: a fire exit only behind its leaf, and not in its doorway's recess. */
export function opensFrom({ id, access, area }: Pick<DoorSpec, 'id' | 'access' | 'area'>, from: XZ): boolean {
  if (access !== 'exit') return true;
  const door = STAIRS.flatMap(({ well }) => well?.doors ?? []).find((each) => each.id === id);
  return door !== undefined && isBehindLeaf(from, door) && areaAt(from)?.id === area;
}

/** The area containing the point, or null out on the floor. */
export function areaAt(p: XZ): AreaSpec | null {
  return AREA_SPECS.find((area) => area.bounds.some((r) => inRect(p, r))) ?? null;
}

/** Inside a room customers never enter. */
export function isInStaffArea(p: XZ): boolean {
  return areaAt(p)?.customers === false;
}

/**
 * Nodes no patrol picks as its destination: inside a locked room, and the one before the security
 * door (ruling R21) or that of the stairs to the vault. A desk visit, a pursuit, a search or an escort still goes there.
 */
export function isLockedRoomNode(p: XZ): boolean {
  return areaAt(p)?.kind === 'locked_room' ||
    [SECURITY_DOOR_FRONT, VAULT_LOBBY_FRONT].some((front) => distanceOnFloor(p, front) < 1e-6);
}

/**
 * And nodes off the middle floor's patrols alone: the basement's, the stairs' and the ones before
 * and behind their doors. A guard who came down after somebody goes back up by himself.
 */
export function isOffMiddleFloor(p: XZ): boolean {
  return floorOf(p) === -1 || stairAt(p, STAIRS) !== null || STAIRS.some(({ top, corner }) => [top, corner].some((at) => at !== undefined && distanceOnFloor(p, at) < 1e-6));
}

/** The node just inside the Break Room by its door to the staff hallway: nobody without a reason to takes that way. */
export function isBreakRoomShortCut(p: XZ): boolean {
  return distanceOnFloor(p, BREAK_ROOM_WING_DOOR_INSIDE) < 1e-6;
}

/** The doorways people take in turn: every door but the stalls'. */
export function doorChokepoints(): Chokepoint[] {
  return DOOR_SPECS.filter((door) => door.access !== 'stall').map(({ id, doorway }) => ({ id, ...doorway }));
}

/** An area's doors that lead on from another one, or back from it. */
function withPassages(id: AreaId): Pick<SearchArea, 'passages'> {
  const passages = DOOR_SPECS.filter((door) => door.bothWays).flatMap(({ area, from, doorway }) =>
    (area === id ? [{ from: from!, door: doorway }] : from === id ? [{ from: area!, door: doorway }] : []));
  return passages.length > 0 ? { passages } : {};
}

/** The areas a guard follows a wanted player into. */
export function followAreas(): SearchArea[] {
  return AREA_SPECS.filter((area) => area.guardFollow).map(({ id, bounds, searchPoints, followRadiusM, openings = [], from, searchFromSighting }) => ({
    id,
    bounds,
    doorways: [...areaDoorways({ id }), ...openings],
    points: searchPoints,
    from: from ?? DOOR_SPECS.find((door) => door.area === id)?.from,
    ...withPassages(id),
    followRadiusM,
    ...(searchFromSighting ? { fromSighting: true } : {}),
  }));
}
