import { WING_HOLD_RANGE_M } from '../sim/config';
import type { XZ } from './crowd';
import type { Rect, SearchPoint } from './doorRegistry';
import { WEST_STAIRS, floorsMeet, type FloorId, type StairDoor } from './floors';
import type { ElectricalPanelId, OuterDoorId, WingPropId } from './interactables';
import type { NorthAnnexBounds } from './northAnnex';
import { NORTH_WALL_BACK_Z } from './stallLayout';

/**
 * Where everything in the staff wing is (V4E, pure data): a corridor behind the
 * North wall, West of the employee room and its restroom, with the West stairs (V7), the
 * manager's office and the passage to the Break Room (V7, where the prize stockroom was) in a row
 * off it, and a door to the arcade at each end.
 */

/** The whole wing. `maxZ` is the lobby face of the North wall. */
export const STAFF_WING_BOUNDS = {
  minX: -30.66,
  maxX: -17.5,
  minZ: -30.3,
  maxZ: -23.0,
  doorXMin: -20.25,
  doorXMax: -18.75,
  doorHeight: 2.6,
} as const satisfies NorthAnnexBounds;

/** The corridor's second door (V7), into the West wing: between the plant and the pillar there. */
export const STAFF_WING_WEST_DOOR = { doorXMin: -28.75, doorXMax: -27.25, doorHeight: STAFF_WING_BOUNDS.doorHeight } as const;

/** The wall between the corridor and the rooms, and the one between the rooms. The West stairs have walls of their own. */
export const WING_CORRIDOR_WALL = { minZ: -26.7, maxZ: -26.5 } as const;
export const WING_ROOM_WALL = { minX: -21.8, maxX: -21.6 } as const;

/** The corridor is walled off here, just past its door: a leaf standing open there would trap whoever was behind it. */
export const WING_CORRIDOR_END_X = -18.6;

/** The corridor, its doorway through the North wall included. */
export const STAFF_WING_CORRIDOR: Rect =
  { minX: STAFF_WING_BOUNDS.minX, maxX: STAFF_WING_BOUNDS.maxX, minZ: WING_CORRIDOR_WALL.maxZ, maxZ: STAFF_WING_BOUNDS.maxZ };

const room = (minX: number, maxX: number): Rect =>
  ({ minX, maxX, minZ: STAFF_WING_BOUNDS.minZ, maxZ: WING_CORRIDOR_WALL.minZ });
export const MANAGER_OFFICE_BOUNDS: Rect = room(WEST_STAIRS.well.block.maxX, WING_ROOM_WALL.minX);

/** The passage to the Break Room, an open part of the hallway: its archway in the hallway's wall included. */
export const WING_PASSAGE_BOUNDS: Rect =
  { minX: WING_ROOM_WALL.maxX, maxX: STAFF_WING_BOUNDS.maxX, minZ: -28.7, maxZ: WING_CORRIDOR_WALL.maxZ };
/** The archway, two bodies wide, over which the way on is written. */
export const WING_ARCHWAY = { minX: -20.7, maxX: -18.7, height: 2.4, sign: 'BREAK ROOM' } as const;
/**
 * The Break Room's second door, through its own West wall and the wing's East one. The leaf hangs in
 * the passage's half of them, so that open it ends short of the way to the restroom, along the end
 * of the bench. Its room is the Break Room.
 */
export const BREAK_ROOM_WING_DOOR: StairDoor = {
  id: 'break_room_wing_door', wall: 'east', min: -28.4, max: -26.9, height: 2.4,
  outside: STAFF_WING_BOUNDS.maxX, inside: -17.2, hinge: 'south', sign: 'BREAK ROOM',
};
/** Where one stands before it, on either side. */
const BREAK_ROOM_WING_DOOR_Z = (BREAK_ROOM_WING_DOOR.min + BREAK_ROOM_WING_DOOR.max) / 2;
export const WING_PASSAGE_MID = { x: -19.5, z: BREAK_ROOM_WING_DOOR_Z } as const;
export const BREAK_ROOM_WING_DOOR_INSIDE = { x: -15.2, z: BREAK_ROOM_WING_DOOR_Z } as const;

/** The middle of the corridor's 3 m of clear floor, and the middle of the rooms' floor. */
export const WING_CORRIDOR_MID_Z = (NORTH_WALL_BACK_Z + WING_CORRIDOR_WALL.maxZ) / 2;
export const WING_ROOMS_MID_Z = (STAFF_WING_BOUNDS.minZ + WING_CORRIDOR_WALL.minZ) / 2;

/** The z that far in front of the rooms' back wall, to the millimetre. */
const fromBack = (metres: number): number => Math.round((STAFF_WING_BOUNDS.minZ + metres) * 1000) / 1000;

/** A room's door off the corridor. */
export interface WingDoor {
  id: OuterDoorId;
  centreX: number;
  hinge: 'east' | 'west';
  sign: string;
}

export const WING_ROOM_DOORS: readonly WingDoor[] = [
  { id: 'office_door', centreX: -22.9, hinge: 'west', sign: 'MANAGER' },
];
/** The room doorways' width with the frame, their height, and the frames' room-side face. */
export const WING_ROOM_DOORWAY = { width: 1.5, height: 2.4, roomZ: WING_CORRIDOR_WALL.minZ - 0.02 } as const;

/** A thing at (x, z), `w` along X by `d` along Z, from `y` up to `y + h`, and where someone stands to use it. */
export interface WingSpot {
  id: string;
  x: number;
  z: number;
  /** Its stand is on it too; the middle one if missing. */
  floor?: FloorId;
  w: number;
  d: number;
  h: number;
  y: number;
  stand: SearchPoint;
}

/** Whether the player is near enough to hold a key there: near the stand, or near any side of the thing itself. */
export function inHoldReach({ x, z, floor, w, d, stand }: Omit<WingSpot, 'id'>, player: XZ): boolean {
  if (!floorsMeet({ x, z, floor }, player)) return false;
  const toStand = Math.hypot(player.x - stand.x, player.z - stand.z);
  const toProp = Math.hypot(
    Math.max(0, Math.abs(player.x - x) - w / 2),
    Math.max(0, Math.abs(player.z - z) - d / 2),
  );
  return Math.min(toStand, toProp) <= WING_HOLD_RANGE_M;
}

/** A spot the player does something at. */
export type WingPropSpot = WingSpot & { id: WingPropId };

/** One of the electrical room's two panels, down in the basement (basementLayout.ts). */
export type ElectricalPanelSpot = WingSpot & { id: ElectricalPanelId };

/** The manager's desk, his chair behind it. The drawer is in its South face, towards the door. */
export const OFFICE_DESK: WingSpot = {
  id: 'office_desk', x: -25.0, z: fromBack(1.2), w: 1.6, d: 0.7, h: 0.76, y: 0,
  stand: { x: -25.0, z: fromBack(2.3), yaw: Math.PI },
};
export const OFFICE_DESK_DRAWER: WingPropSpot = {
  id: 'office_desk_drawer', x: -25.0, z: fromBack(1.53), w: 0.7, d: 0.04, h: 0.22, y: 0.48,
  stand: { x: -25.0, z: fromBack(2.3), yaw: Math.PI },
};
/**
 * With the cabinet it fills the strip behind the desk, so that nobody stands there. Whoever sits in it
 * (playerSeats.ts) gets up on the door side.
 * `x`, `z` is its middle, 0.5 m square.
 */
export const OFFICE_CHAIR = { x: -25.35, z: fromBack(0.35) } as const;
export const OFFICE_CABINET: Omit<WingSpot, 'stand'> = {
  id: 'office_cabinet', x: -24.625, z: fromBack(0.3), w: 0.85, d: 0.6, h: 1.3, y: 0,
};
export const OFFICE_SAFE: WingPropSpot = {
  id: 'office_safe', x: -22.15, z: fromBack(0.35), w: 0.6, d: 0.6, h: 0.9, y: 0,
  stand: { x: -22.15, z: fromBack(1.5), yaw: Math.PI },
};

/**
 * Where the hallway's camera hangs (V5C): since V7 in the corner by the East door, as near as the
 * housing behind the lens fits, looking down the hallway to its South side: both doors to the
 * arcade, the office's and the one of the stairs are in its cone, over their whole width, for a
 * head at any height. It can't see who stands right under it, in the last metre before the
 * archway to the Break Room's door. There is hardly any play in these numbers: the cone's edges run along that and the East door.
 */
export const HALL_CAMERA_MOUNT =
  { x: WING_CORRIDOR_END_X - 0.335, y: 2.945, z: WING_CORRIDOR_WALL.maxZ + 0.33, yaw: -0.8901, pitch: -0.4695 } as const;

/**
 * The wing's lights, a glowing ceiling panel over each. The East one is just inside the passage, near
 * enough to their wall to reach over it to the corridor's far side; the West one hangs in the
 * corridor, since the stairs beside it have lamps of their own.
 */
export const WING_LIGHTS = [
  { name: 'staff_wing_light_east', x: -21.0, y: 2.9, z: WING_CORRIDOR_WALL.minZ - 0.7, distance: 8 },
  { name: 'staff_wing_light_west', x: -28.4, y: 2.9, z: WING_CORRIDOR_WALL.maxZ + 0.8, distance: 7 },
] as const;

/** The West end of the corridor, on the line of its door and far enough off the leaf that stands open there. */
const WEST_END = { x: (STAFF_WING_WEST_DOOR.doorXMin + STAFF_WING_WEST_DOOR.doorXMax) / 2, z: -25.4 };

/** Guard nav nodes 63-69: before the wing's East door, three along the corridor, one in the passage and one in the office, and before its West door. */
export const WING_GUARD_NODES: readonly { x: number; z: number }[] = [
  { x: -19.5, z: -21.2 },
  { x: -19.5, z: WING_CORRIDOR_MID_Z },
  { x: -22.9, z: WING_CORRIDOR_MID_Z },
  WEST_END,
  WING_PASSAGE_MID,
  { x: -22.9, z: WING_ROOMS_MID_Z },
  { x: WEST_END.x, z: -21.2 },
];
/** Links between them, by index. The first also joins the arcade's north-west aisle node, the last the West aisle's. */
export const WING_GUARD_EDGES: readonly (readonly [number, number])[] = [[0, 1], [1, 2], [2, 3], [1, 4], [2, 5], [3, 6]];
