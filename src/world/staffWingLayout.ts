import { WING_HOLD_RANGE_M } from '../sim/config';
import type { XZ } from './crowd';
import type { Rect, SearchPoint } from './doorRegistry';
import { floorsMeet, type FloorId } from './floors';
import type { ElectricalPanelId, OuterDoorId, WingPropId } from './interactables';
import type { NorthAnnexBounds } from './northAnnex';
import { NORTH_WALL_BACK_Z } from './stallLayout';

/**
 * Where everything in the staff wing is (V4E, pure data): a corridor behind the
 * North wall, West of the employee room and its restroom, with the electrical room, the
 * manager's office and the prize stockroom in a row off it.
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

/** The wall between the corridor and the rooms, and the two between the rooms. */
export const WING_CORRIDOR_WALL = { minZ: -26.7, maxZ: -26.5 } as const;
export const WING_ROOM_WALLS = [{ minX: -26.3, maxX: -26.1 }, { minX: -21.8, maxX: -21.6 }] as const;

/** The corridor is walled off here, just past its door: a leaf standing open there would trap whoever was behind it. */
export const WING_CORRIDOR_END_X = -18.6;

/** The corridor, its doorway through the North wall included. */
export const STAFF_WING_CORRIDOR: Rect =
  { minX: STAFF_WING_BOUNDS.minX, maxX: STAFF_WING_BOUNDS.maxX, minZ: WING_CORRIDOR_WALL.maxZ, maxZ: STAFF_WING_BOUNDS.maxZ };

const room = (minX: number, maxX: number): Rect =>
  ({ minX, maxX, minZ: STAFF_WING_BOUNDS.minZ, maxZ: WING_CORRIDOR_WALL.minZ });
export const ELECTRICAL_ROOM_BOUNDS: Rect = room(STAFF_WING_BOUNDS.minX, WING_ROOM_WALLS[0].minX);
export const MANAGER_OFFICE_BOUNDS: Rect = room(WING_ROOM_WALLS[0].maxX, WING_ROOM_WALLS[1].minX);
export const PRIZE_STOCKROOM_BOUNDS: Rect = room(WING_ROOM_WALLS[1].maxX, STAFF_WING_BOUNDS.maxX);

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

export const ELECTRICAL_DOOR_ID = 'electrical_door';
export const WING_ROOM_DOORS: readonly WingDoor[] = [
  { id: ELECTRICAL_DOOR_ID, centreX: -28.5, hinge: 'east', sign: 'ELECTRICAL' },
  { id: 'office_door', centreX: -22.9, hinge: 'west', sign: 'MANAGER' },
  { id: 'stockroom_door', centreX: -19.5, hinge: 'east', sign: 'STOCKROOM' },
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

/** One of the electrical room's two panels. */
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

/** The stockroom: shelves along the back wall, the two crates before them, and the prize boxes by the West wall. */
export const STOCKROOM_SHELVES: WingSpot = {
  id: 'stockroom_shelves', x: -19.55, z: fromBack(0.25), w: 3.7, d: 0.5, h: 2.2, y: 0,
  stand: { x: -19.55, z: fromBack(1.3), yaw: Math.PI },
};
export const STOCKROOM_TICKET_CRATE: WingPropSpot = {
  id: 'stockroom_ticket_crate', x: -20.9, z: fromBack(0.85), w: 0.7, d: 0.6, h: 0.6, y: 0,
  // 0.1 m closer than the disguise crate's: the boxes' corner leaves a body no room there.
  stand: { x: -20.9, z: fromBack(1.6), yaw: Math.PI },
};
export const STOCKROOM_DISGUISE_CRATE: WingPropSpot = {
  id: 'stockroom_disguise_crate', x: -18.3, z: fromBack(0.85), w: 0.7, d: 0.6, h: 0.6, y: 0,
  stand: { x: -18.3, z: fromBack(1.7), yaw: Math.PI },
};
export const STOCKROOM_BOXES: WingPropSpot = {
  id: 'stockroom_boxes', x: -21.2, z: fromBack(2.4), w: 0.6, d: 0.8, h: 0.9, y: 0,
  stand: { x: -20.5, z: fromBack(2.3), yaw: -Math.PI / 2 },
};

/** On the electrical room's back wall. */
export const ELECTRICAL_MAIN_PANEL: ElectricalPanelSpot = {
  id: 'electrical_main_panel', x: -29.6, z: fromBack(0.15), w: 1.0, d: 0.3, h: 1.6, y: 0.6,
  stand: { x: -29.6, z: fromBack(1.1), yaw: Math.PI },
};
export const ELECTRICAL_CAMERA_PANEL: ElectricalPanelSpot = {
  id: 'electrical_camera_panel', x: -27.6, z: fromBack(0.125), w: 0.8, d: 0.25, h: 1.2, y: 0.9,
  stand: { x: -27.6, z: fromBack(1.1), yaw: Math.PI },
};
/**
 * Where the electrical room's camera hangs: on the partition, just past the tip of the open door's
 * leaf, so that nobody at either panel is hidden behind it.
 */
export const ELECTRICAL_CAMERA_MOUNT = { x: -26.65, y: 2.9, z: fromBack(2.2), yaw: -2.2, pitch: -0.66 } as const;

/**
 * Where the hallway's camera hangs (V5C): as near its West end as the housing behind the lens fits,
 * in the middle, looking East. The pitch keeps even a jumping player by the first door in its cone.
 */
export const HALL_CAMERA_MOUNT =
  { x: STAFF_WING_BOUNDS.minX + 0.38, y: 2.9, z: WING_CORRIDOR_MID_Z, yaw: Math.PI / 2, pitch: -0.43 } as const;

/** Just inside the rooms, near enough to their wall to reach over it to the corridor's far side. */
const LIGHTS_Z = WING_CORRIDOR_WALL.minZ - 0.7;
/** The wing's lights, a glowing ceiling panel over each. */
export const WING_LIGHTS = [
  { name: 'staff_wing_light_east', x: -21.0, y: 2.9, z: LIGHTS_Z, distance: 8 },
  { name: 'staff_wing_light_west', x: -28.4, y: 2.9, z: LIGHTS_Z, distance: 7 },
] as const;

/** Guard nav nodes 63-69: before the wing's door, three along the corridor, then one in each room. */
export const WING_GUARD_NODES: readonly { x: number; z: number }[] = [
  { x: -19.5, z: -21.2 },
  { x: -19.5, z: WING_CORRIDOR_MID_Z },
  { x: -22.9, z: WING_CORRIDOR_MID_Z },
  { x: -28.5, z: WING_CORRIDOR_MID_Z },
  { x: -19.5, z: WING_ROOMS_MID_Z },
  { x: -22.9, z: WING_ROOMS_MID_Z },
  { x: -28.5, z: WING_ROOMS_MID_Z },
];
/** Links between them, by index. The first also joins the arcade's north-west aisle node. */
export const WING_GUARD_EDGES: readonly (readonly [number, number])[] = [[0, 1], [1, 2], [2, 3], [1, 4], [2, 5], [3, 6]];
