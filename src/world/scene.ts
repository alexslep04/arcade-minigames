import { MoneyWheel3D } from './moneyWheel3d';
import { buildCasinoFurnishing, CASINO_COUCH_SEATS } from './casinoFurnishing';
import { CasinoWarTable3D } from './casinoWarTable3d';
import { MonteTable3D } from './monteTable3d';
import { PlinkoMachine3D } from './plinkoMachine3d';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ALL_MACHINE_IDS,
  EXTRA_CABINET_SLOTS,
  GLINT_RANGE_METERS,
  LOCAL_PLAYER_ID,
} from '../sim/config';
import type { GameState, MachineId, ShelvesState, ShiftJobsState, StaffState, ToolId } from '../sim/types';
import type { JobBoardView } from '../ui/jobBoardModel';
import { JobProps } from './jobProps';
import { SPILL_SPOTS, TRASH_BINS, VENDING_MACHINES } from './jobSpots';
import { ScavengeProps } from './scavengeProps';
import { addFenceNpc } from './fenceNpc';
import { addFrankCorner } from './loanShark';
import { buildFoodCourt, buildCasinoShell } from './foodCourt';
import { LightingController, declareLights, hangPanelClearOf } from './lighting';
import { FloorView, floorGroup, floorsInView, groupByFloor, viewpoint } from './floorView';
import {
  AssetRegistry,
  MACHINE_ASSET_ID,
  bindLiveScreenTexture,
  clearCabinetScreenUpdaters,
  clearLiveScreenTextures,
  disposeOutOfOrderTexture,
  isOutOfOrderTexture,
  removeCabinetScreenUpdater,
  setCabinetScreenOutOfOrder,
  updateCabinetScreens,
  updateLiveScreenTextures,
} from './assets';
import {
  InteractableManager,
  type BaccaratSeatId,
  type BlackjackSeatId,
  type ClawMachineId,
  type DiceSeatId,
  type DoorInteractableId,
  type OuterDoorId,
  type InteractableContext,
  type InteractableHit,
  type MachineSlotInteractableId,
  type OutOfOrderId,
  type RouletteSeatId,
  type SlotInteractableId,
} from './interactables';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CabinetRecordPlates, RECORD_PLATE_FLAG } from './cabinetRecordPlates';
import {
  CABINET_STATUS_FLAG,
  CLAW_OUTAGE_LAYOUT,
  CLAW_STATUS_LAYOUT,
  CabinetStatusOverlays,
  type CabinetStatusView,
} from './cabinetStatus';
import {
  ArcadeTvManager,
  TV_BEZEL,
  TV_BEZEL_HEIGHT,
  TV_BEZEL_WIDTH,
  TvPortraitRenderer,
  tvMountScreens,
  type TvMount,
} from './arcadeTvs';
import type { TvFeed } from './tvContent';
import { BaccaratTable3D } from './baccaratTable3d';
import { DiceTable3D } from './diceTable3d';
import { CROWD_BODY_RADIUS_M, StaticObstacleGrid, findOnePersonGaps, type Chokepoint, type PlayerMoveSample, type XZ } from './crowd';
import { DOOR_SPECS, areaAt, doorChokepoints, doorSpec, mayOpen, opensFrom, type DoorSpec, type DoorUser } from './doorRegistry';
import { CASINO_STAIRS, EAST_STAIRS, EYE_HEIGHT_M, FIRE_STAIRS, FLOOR_Y, SOUTH_STAIRS, STAIRS, WEST_STAIRS, cutOut, distanceOnFloor, floorOf, floorsMeet, groundBelow, groundY, inRect, placeOf, placeOfFeet, sameFloor, shifted, type FloorId, type FloorRect } from './floors';
import { MouseJumpFilter } from './mouseJump';
import { isKeycardDoorId, type KeycardDoorId } from './lockedRooms';
import type { RestroomZone, WaypointNode } from './npcs';
import {
  CASINO_MONTE_APPROACH_X,
  CASINO_PLINKO_STAND_X,
  CASINO_SLOT_STAND_X,
  createCasinoSeatSpot,
  type CasinoSeatSpot,
} from './casinoSeats';
import { People } from './people';
import { addMiddleSlab } from './middleSlab';
import { PLAYER_RADIUS_M, PhysicsWorld } from './physics';
import {
  ALL_STALL_DOOR_IDS,
  OUTER_DOOR_NPC_RADIUS_M,
  OUTER_DOOR_PLAYER_CLEAR_M,
  STALL_DOOR_PLAYER_CLEAR_M,
  annexOf,
  resolveOuterDoorOpen,
  type StallDoorId,
} from './restroomTraffic';
import { QuotaBoard } from './quotaBoard';
import type { WorkerSite, WorkerSites } from './workerBrain';
import { JOB_BOARD_SIZE, JobBoardFace } from './jobBoardFace';
import {
  buildEmployeeRestroom,
  employeeStallLocal,
  employeeStallPoint,
  isInEmployeeRestroom,
} from './employeeRestroom';
import { EMPLOYEE_ROOM_BOUNDS, buildEmployeeRoom, hangEmployeeRoomTv } from './employeeRoom';
import { buildJukeboxes, type Jukeboxes } from './jukeboxes';
import { LOST_AND_FOUND_BIN, buildLostAndFound } from './lostAndFound';
import type { HingedDoor } from './hingedDoor';
import {
  MAINTENANCE_DISPOSAL,
  MAINTENANCE_REST_SPOTS,
  MAINTENANCE_ROOM_BOUNDS,
  ToolSpotItems,
  buildMaintenanceRoom,
} from './maintenanceCloset';
import {
  SECURITY_DESK_SEAT,
  SECURITY_DOOR_FRONT,
  SECURITY_DOOR_INSIDE,
  SECURITY_ROOM_BOUNDS,
  buildSecurityRoom,
  nearSecurityRoom,
} from './securityRoom';
import { SECURITY_CAMERAS, SecurityCameras, SecurityMonitors } from './securityCameras';
import {
  TOKEN_TAP_BAR_LAYOUT,
  TOKEN_TAP_LOUNGE_SEATS,
  barStoolSeatSpots,
  buildTokenTapLounge,
  type TokenTapLounge,
} from './tokenTapLounge';
import { buildStaffWing, type StaffWing } from './staffWing';
import { buildElectricalRoom } from './electricalRoom';
import { BREAK_ROOM_WING_DOOR_INSIDE, STAFF_WING_BOUNDS, STAFF_WING_WEST_DOOR, WING_GUARD_EDGES, WING_GUARD_NODES } from './staffWingLayout';
import { DRINKS_FRIDGE, STORAGE_EDGES, STORAGE_NODES, STORAGE_NODE_LIST } from './storageLayout';
import type { ShelfStock } from './shelfStock';
import { buildStorage } from './storageProps';
import type { LoungeSlide } from './loungeTvContent';
import { buildVault } from './vault';
import { buildBasement } from './basement';
import { BASEMENT_EDGES, BASEMENT_NODES } from './basementLayout';
import { buildStairs } from './stairs';
import {
  FIRE_EXIT_DOOR,
  VAULT_CORNER,
  VAULT_DOOR_FRONT,
  VAULT_LOBBY_FRONT,
  VAULT_PASSAGE_MIDDLE,
  VAULT_SEARCH_POINT,
  VAULT_STAIRS_DOOR,
} from './vaultLayout';
import { buildVendingMachines, type VendingMachines } from './vendingMachines';
import type { SeatAnchor } from './seatedTable';
import { LIFT_DOOR, liftDoor, type GoodsLift, type LiftButtonId } from './goodsLift';
import { HIDE_CRATES, HIDE_CRATE_SIZE, slitEye, type HideCrate, type Look } from './hideCrates';
import { touchesTrolley } from './rollingCrate';
import { HideCrates3d } from './hideCrates3d';
import { GoodsLift3d, VentGrilles3d } from './goodsLift3d';
import { LIFT, VENT_ENDS, isInLiftCar } from './storageLayout';
import { BAR_BOOTHS, DINER_ROWS_X, SEAT_FURNITURE, SOUTH_BOOTHS, WAITING_BENCHES, type PlayerSeat } from './playerSeats';
import { SeatGlide } from './seating';
import {
  DEFAULT_KEY_BINDINGS,
  normalizeCode,
  type KeyAction,
  type KeyBindings,
} from '../ui/keybinds';
import {
  createStaminaState,
  stepSprintStamina,
  type StaminaMods,
  type StaminaState,
} from './stamina';
import {
  CASINO_ANNEX_ROOT,
  CASINO_RESTROOM_BOUNDS,
  CASINO_STALL_LAYOUT_KS,
  RESTROOM_ANNEX_HEIGHT,
  STALL_ANCHOR_X,
  STALL_LOCAL,
  STALL_ZS,
  annexLayoutPoint,
  annexWorldPoint,
  type AnnexId,
} from './stallLayout';

export { STALL_ZS, TOKEN_TAP_BAR_LAYOUT };

/**
 * Builds the symmetric, collision-free navigable waypoint graph covering the
 * 62m x 46m dense 50-cabinet mega-arcade: North Grand Lobby, Central Retro
 * Arcade Hall, South Arcade Lounge, Reclaimed West Arcade Wing (with exterior
 * Restroom annex doorway at x = -31.0, z ∈ [-11.4, -9.6]), The Token Tap Bar,
 * and the East Corridor archway (x ∈ [13, 17], z ∈ [-3, 3]) as the sole
 * crossing into the Grand Lucky Lounge (x >= 17).
 * No edge crosses any wall, divider, 3-sided Manager booth, Lost & Found bin,
 * Prize Counter, cabinet island, pillar, potted tree, bench, vending machine, display case,
 * bar counter/stool, casino table, or VIP booth.
 */
export function createArcadeNavigationGraph(): WaypointNode[] {
  return [
    // Zone 1: North Grand Lobby (x ∈ [-15, 13], z ∈ [-23, -13])
    /* 0  */ { x: -1.0, z: -19.5, neighbors: [1, 2, 3] },
    /* 1  */ { x: -11.0, z: -19.5, neighbors: [0, 16] },
    /* 2  */ { x: 9.5, z: -19.5, neighbors: [0, 4] },
    /* 3  */ { x: -1.0, z: -15.5, neighbors: [0, 4, 5] },
    /* 4  */ { x: 9.5, z: -15.5, neighbors: [2, 3] },

    // Zone 2: Central Retro Arcade Hall (x ∈ [-15, 13], z ∈ [-13, 15])
    // North Cross Promenade (z = -11.0)
    /* 5  */ { x: -1.0, z: -11.0, neighbors: [3, 6, 7, 9, 35] },
    /* 6  */ { x: -11.0, z: -11.0, neighbors: [5, 8, 17] },
    /* 7  */ { x: 9.5, z: -11.0, neighbors: [5, 10] },
    // Mid-Hall Cross Promenade (z = 0.0, aligned with East Corridor archway)
    /* 8  */ { x: -11.0, z: 0.0, neighbors: [6, 9, 11, 18] },
    /* 9  */ { x: -1.0, z: 0.0, neighbors: [5, 8, 10, 12, 36] },
    /* 10 */ { x: 9.5, z: 0.0, neighbors: [7, 9, 13, 23] },
    // South-Hall Cross Promenade (z = 12.0, aligned with Bar East archway)
    /* 11 */ { x: -11.0, z: 12.0, neighbors: [8, 12, 14, 20] },
    /* 12 */ { x: -1.0, z: 12.0, neighbors: [9, 11, 13, 15] },
    /* 13 */ { x: 9.5, z: 12.0, neighbors: [10, 12] },

    // Zone 3: South Arcade Lounge / Snack Alcove (x ∈ [-15, 13], z ∈ [15, 23])
    /* 14 */ { x: -11.0, z: 18.0, neighbors: [11, 15] },
    /* 15 */ { x: -1.0, z: 18.0, neighbors: [12, 14] },

    // Zone 4: Reclaimed West Arcade Wing (x ∈ [-31, -15], z ∈ [-23, 2])
    // East Aisle (x = -17.5)
    /* 16 */ { x: -17.5, z: -19.5, neighbors: [1, 17, 25] },
    /* 17 */ { x: -17.5, z: -10.5, neighbors: [6, 16, 18, 26] },
    /* 18 */ { x: -17.5, z: -0.5, neighbors: [8, 17, 19, 27] },

    // Zone 5: South-West Wing — The Token Tap Bar (x ∈ [-31, -15], z ∈ [2, 23])
    /* 19 */ { x: -18.0, z: 6.0, neighbors: [18, 20, 21] },
    /* 20 */ { x: -18.0, z: 12.0, neighbors: [11, 19, 22] },
    /* 21 */ { x: -23.0, z: 6.0, neighbors: [19, 22] },
    /* 22 */ { x: -23.0, z: 12.0, neighbors: [20, 21] },

    // Zone 6: East Corridor (sole crossing of x ∈ [13, 17], z ∈ [-3, 3])
    /* 23 */ { x: 15.0, z: 0.0, neighbors: [10, 24] },

    // Food court (x ∈ [17, 29], z ∈ [-17, 17]): the aisles West and East of its booths
    /* 24 */ { x: 19.25, z: 0.0, neighbors: [23, 28, 30, 32] },

    // West Wing West Aisle (x = -27.5, fronting exterior Restroom doorway at x = -31, z = -10.5)
    /* 25 */ { x: -27.5, z: -19.5, neighbors: [16, 26] },
    /* 26 */ { x: -27.5, z: -10.5, neighbors: [17, 25, 27] },
    /* 27 */ { x: -27.5, z: -0.5, neighbors: [18, 26] },

    // Food court (continued)
    /* 28 */ { x: 19.25, z: -12.5, neighbors: [24, 29] },
    /* 29 */ { x: 27.2, z: -12.5, neighbors: [28, 30] },
    /* 30 */ { x: 27.2, z: 0.0, neighbors: [24, 29, 31] },
    /* 31 */ { x: 27.2, z: 6.6, neighbors: [30, 32, 34] },
    /* 32 */ { x: 19.25, z: 6.6, neighbors: [24, 31, 33] },
    /* 33 */ { x: 19.25, z: 11.5, neighbors: [32, 34] },
    /* 34 */ { x: 27.2, z: 11.5, neighbors: [31, 33] },

    // Island 1 East-side aisle (ensures cabinet_4..7 anchors at x = -6.27 route East of Island 1)
    /* 35 */ { x: -4.2, z: -9.5, neighbors: [5, 36] },
    /* 36 */ { x: -4.2, z: -4.5, neighbors: [9, 35] },
  ];
}

/**
 * The arcade graph plus customer restroom nodes in the West and South annexes
 * (indices 37-58) and the casino one (59-66). Guards use
 * createGuardNavigationGraph(), which drops the stall interiors.
 * Per annex (West layout frame): entry E, a spine S_k beside the stall
 * doors (E links to S2 and S3) and one stall interior T_k per stall, linked
 * only to S_k. The casino annex starts with a node square before its door,
 * joined to both lounge aisles.
 * Coordinates clear the vanity, partitions and toilets. Then come the casino's aisles and stairs
 * (67-82), the way round the South Hall's East island (83-84) and the food court's middle aisle (85-90).
 */
export function createCustomerNavigationGraph(): WaypointNode[] {
  const nodes = withCasinoRoutes(customerGroundRoutes());
  const first = nodes.length;
  for (const [i, { x, z, joins }] of EAST_ISLAND_NODES.entries()) {
    nodes[joins].neighbors.push(first + i);
    nodes.push({ x, z, neighbors: [joins, first + (1 - i)] });
  }
  return withMiddleAisle(nodes);
}

/**
 * The casino's aisles, each over the food court node it shares a patrol stop with and joined to the
 * ones over those of `joins`. They have places of their own: what moves downstairs moves nothing here.
 */
const CASINO_AISLE_NODES: readonly (XZ & { over: number; joins: readonly number[] })[] = [
  { x: 20.95, z: 0, over: 24, joins: [28, 30, 32] },
  { x: 20.95, z: -12.5, over: 28, joins: [24, 29] },
  { x: 26, z: -12.5, over: 29, joins: [28, 30] },
  { x: 26, z: 0, over: 30, joins: [24, 29, 31] },
  { x: 26, z: 6.6, over: 31, joins: [30, 32, 34] },
  // Both west of the aisle line, so a body has room to steer beside the roulette table.
  { x: 20.6, z: 6.6, over: 32, joins: [24, 31, 33] },
  { x: 20.6, z: 11.5, over: 33, joins: [32, 34] },
  { x: 26, z: 11.5, over: 34, joins: [31, 33] },
];

function withCasinoRoutes(nodes: WaypointNode[]): WaypointNode[] {
  const start = nodes.length;
  const upstairs = (id: number) => start + CASINO_AISLE_NODES.findIndex(({ over }) => over === id);
  for (const { x, z, over, joins } of CASINO_AISLE_NODES) {
    nodes.push({ x, z, floor: 1, over, neighbors: joins.map(upstairs) });
  }
  for (const stair of CASINO_STAIRS) {
    let previous = 23;
    for (const point of [stair.bottom, ...[...stair.via].reverse(), stair.top]) {
      nodes[previous].neighbors.push(nodes.length);
      previous = nodes.push({ ...point, neighbors: [previous] }) - 1;
    }
    const aisle = upstairs(stair.top.z < 0 ? 28 : 33);
    nodes[previous].neighbors.push(aisle);
    nodes[aisle].neighbors.push(previous);
  }
  return nodes;
}

/** The food court's North crossing and the aisle between its two rows of booths. `joins` are nodes, `next` counts within this list. */
const MIDDLE_AISLE_NODES: readonly (XZ & { joins: readonly number[]; next: readonly number[] })[] = (() => {
  const middle = (DINER_ROWS_X[0] + DINER_ROWS_X[1]) / 2;
  return [
    { x: 19.25, z: -6.85, joins: [24, 28], next: [1] },
    { x: middle, z: -6.85, joins: [], next: [0, 2, 3] },
    { x: 27.2, z: -6.85, joins: [29, 30], next: [1] },
    { x: middle, z: 0, joins: [24, 30], next: [1, 4] },
    { x: middle, z: 6.6, joins: [31, 32], next: [3, 5] },
    { x: middle, z: 11.5, joins: [33, 34], next: [4] },
  ];
})();

/**
 * Comes last, and only to walk through: patrols, strolls and starts are what they would be without it. Two
 * of its nodes join the guards' one before the door to the vault, or the walk round the booths would count as longer
 * than it is, and a noise down there would not be heard all over the food court.
 */
function withMiddleAisle(nodes: WaypointNode[]): WaypointNode[] {
  const first = nodes.length;
  for (const { x, z, joins, next } of MIDDLE_AISLE_NODES) {
    for (const join of joins) nodes[join].neighbors.push(nodes.length);
    nodes.push({ x, z, passing: true, neighbors: [...joins, ...next.map((i) => first + i)] });
  }
  const vaultFront = nodes.findIndex((node) => distanceOnFloor(node, VAULT_LOBBY_FRONT) < 1e-6);
  if (vaultFront >= 0) for (const i of [first + 2, first + 3]) {
    nodes[vaultFront].neighbors.push(i);
    nodes[i].neighbors.push(vaultFront);
  }
  return nodes;
}

function customerGroundRoutes(): WaypointNode[] {
  const nodes: WaypointNode[] = createArcadeNavigationGraph();
  const link = (a: number, b: number) => {
    nodes[a].neighbors.push(b);
    nodes[b].neighbors.push(a);
  };
  for (const [spec, bases, frontX] of [
    [WEST_ANNEX, [26], null], [SOUTH_ANNEX, [15], null], [CASINO_ANNEX, [28, 29], -29.6],
  ] as const) {
    const { annex, stallKs, stallDoorId } = spec;
    const zone = zoneOf(annex);
    const add = (x: number, z: number, stallId?: StallDoorId): number => {
      const p = annexWorldPoint(annex, { x, z });
      nodes.push({ x: p.x, z: p.z, neighbors: [], zone, ...(stallId ? { stallId } : {}) });
      return nodes.length - 1;
    };
    // Square before the door, if the arcade's own nodes are not.
    const front = frontX === null ? null : add(frontX, -10.5);
    const entry = add(-32.2, -10.5);
    for (const base of bases) link(base, front ?? entry);
    if (front !== null) link(front, entry);
    const spine = stallKs.map((k) => add(-33.4, STALL_ZS[k]));
    for (let i = 1; i < spine.length; i++) link(spine[i - 1], spine[i]);
    for (const k of [2, 3]) link(entry, spine[stallKs.indexOf(k)]);
    stallKs.forEach((k, i) => link(spine[i], add(STALL_INTERIOR_X, STALL_ZS[k], stallDoorId(i))));
  }
  return nodes;
}

/**
 * The guard graph: the arcade graph (0-36) plus each annex's entry and spine
 * (West 37-42, South 43-48), re-indexed from the customer graph with their
 * zone tags, then the staff rooms: maintenance room (49-50), employee room (51-52),
 * security room (53-55) and employee restroom (56-57), then the casino restroom's front, entry and spine
 * (58-62), the staff wing (63-69), the vault (70-72), the South stairs from the lounge down (73-76)
 * and the basement (77-88, 89-94), the West stairs (95-98), the way from the food court down the East
 * stairs, past the vault and up the fire stairs into the hall (99-108), the storage hall (109-127),
 * the Break Room's door to the staff hallway (128), the casino's aisles and stairs (129-144) and the
 * food court's middle aisle (145-150). Stall interiors are left out, so guards never
 * path into a stall.
 */
export function createGuardNavigationGraph(): WaypointNode[] {
  const customer = customerGroundRoutes();
  const remap = new Map<number, number>();
  const nodes: WaypointNode[] = [];
  /** Copies the customer nodes that pass `take`, linked to each other and to those copied before. */
  const copyNodes = (take: (node: WaypointNode) => boolean) => {
    const from = nodes.length;
    const taken = customer.map((_, i) => i).filter(i => !customer[i].stallId && take(customer[i]));
    taken.forEach((i, k) => remap.set(i, from + k));
    for (const i of taken) {
      const { zone, neighbors } = customer[i];
      const own = remap.get(i)!;
      nodes.push({ ...placeOf(customer[i]), neighbors: neighbors.filter(j => remap.has(j)).map(j => remap.get(j)!), ...(zone ? { zone } : {}) });
      for (const j of nodes[own].neighbors) if (j < from) nodes[j].neighbors.push(own);
    }
  };
  // The casino restroom's come last, so that the staff rooms' keep their indices.
  const inCasinoAnnex = (node: WaypointNode) => node.zone === 'casino_restroom';
  copyNodes(node => !inCasinoAnnex(node));
  // The staff rooms behind the North wall, maintenance room (49-50) then employee room
  // (51-52): a lobby node before each door and one inside. Customers never go in.
  const staffRooms = [
    { room: MAINTENANCE_ROOM_BOUNDS, lobbyNodes: [0, 1] },
    { room: EMPLOYEE_ROOM_BOUNDS, lobbyNodes: [1] },
  ];
  for (const { room, lobbyNodes } of staffRooms) {
    const doorX = (room.doorXMin + room.doorXMax) / 2;
    // 1.8 m out into the lobby, clear of the trash bin and plant; 1.6 m in, past the 0.5 m wall.
    const front = nodes.push({ x: doorX, z: room.maxZ + 1.8, neighbors: [...lobbyNodes] }) - 1;
    const inside = nodes.push({ x: doorX, z: room.maxZ - 1.6, neighbors: [front] }) - 1;
    nodes[front].neighbors.push(inside);
    for (const lobby of lobbyNodes) nodes[lobby].neighbors.push(front);
  }
  const employeeRoomInside = nodes.length - 1;
  // V3C2 security room (53-55): in front of its door on the lobby's east wall,
  // joined to lobby nodes 2 and 4, then just inside, then the desk seat.
  const front = nodes.push({ ...SECURITY_DOOR_FRONT, neighbors: [2, 4] }) - 1;
  const inside = nodes.push({ ...SECURITY_DOOR_INSIDE, neighbors: [front] }) - 1;
  const desk = nodes.push({ ...placeOf(SECURITY_DESK_SEAT), neighbors: [inside] }) - 1;
  nodes[front].neighbors.push(inside);
  nodes[inside].neighbors.push(desk);
  for (const lobby of [2, 4]) nodes[lobby].neighbors.push(front);
  // V4B employee restroom (56-57): in the employee room before its door, then just inside.
  const bathroomFront = nodes.push({ x: -15.3, z: -27.9, neighbors: [employeeRoomInside] }) - 1;
  const bathroomInside = nodes.push({ x: -15.3, z: -30.0, neighbors: [bathroomFront] }) - 1;
  nodes[employeeRoomInside].neighbors.push(bathroomFront);
  nodes[bathroomFront].neighbors.push(bathroomInside);
  copyNodes(inCasinoAnnex);
  // V4E staff wing (63-69), joined to the north-west aisle and, since V7, to the West one.
  const wing = nodes.length;
  nodes.push(...WING_GUARD_NODES.map((at) => ({ ...placeOf(at), neighbors: [] })));
  for (const [a, b] of [[16, wing], [25, wing + WING_GUARD_NODES.length - 1], ...WING_GUARD_EDGES.map(([i, j]) => [wing + i, wing + j])]) {
    nodes[a].neighbors.push(b);
    nodes[b].neighbors.push(a);
  }
  // V5D the vault (70-72): off the food court's east aisle (30) before the door of the stairs to it, and
  // downstairs since V7 before its own door and in it. The first keeps the aisle's node out of the
  // staff areas, where no guard starts.
  const vault = nodes.length;
  nodes[30].neighbors.push(vault);
  nodes.push(
    { ...placeOf(VAULT_LOBBY_FRONT), neighbors: [30] },
    { ...placeOf(VAULT_DOOR_FRONT), neighbors: [vault + 2] },
    { ...placeOf(VAULT_SEARCH_POINT), neighbors: [vault + 1] },
  );
  // V7 the South stairs (73-76), off the hall's South-East node (13), and the basement (77-88) at
  // their foot. An edge down the stairs is walked along their ground, like any other.
  let last = 13;
  for (const at of [SOUTH_STAIRS.top, ...SOUTH_STAIRS.via, SOUTH_STAIRS.bottom, BASEMENT_NODES[0]]) {
    nodes[last].neighbors.push(nodes.length);
    last = nodes.push({ ...placeOf(at), neighbors: [last] }) - 1;
  }
  const basement = last;
  nodes.push(...BASEMENT_NODES.slice(1).map((at) => ({ ...placeOf(at), neighbors: [] })));
  for (const [i, j] of BASEMENT_EDGES) {
    nodes[basement + i].neighbors.push(basement + j);
    nodes[basement + j].neighbors.push(basement + i);
  }
  // The West stairs (95-98), from the West end of the staff hallway (66) down to the last of those.
  const foot = nodes.length - 1;
  last = wing + 3;
  for (const at of [WEST_STAIRS.top, ...WEST_STAIRS.via, WEST_STAIRS.bottom]) {
    nodes[last].neighbors.push(nodes.length);
    last = nodes.push({ ...placeOf(at), neighbors: [last] }) - 1;
  }
  nodes[last].neighbors.push(foot);
  nodes[foot].neighbors.push(last);
  // The vault's side (99-108): down the East stairs from before their door, on from before the
  // vault's, and up the fire stairs to the hall's South-East node (13).
  const rows: [from: number, way: readonly XZ[], to: number][] = [
    [vault, [...EAST_STAIRS.via, EAST_STAIRS.bottom], vault + 1],
    [vault + 1, [VAULT_CORNER, VAULT_PASSAGE_MIDDLE, FIRE_STAIRS.bottom, ...[...FIRE_STAIRS.via].reverse(), FIRE_STAIRS.corner, FIRE_STAIRS.top], 13],
  ];
  for (const [from, way, to] of rows) {
    last = from;
    for (const at of way) {
      nodes[last].neighbors.push(nodes.length);
      last = nodes.push({ ...placeOf(at), neighbors: [last] }) - 1;
    }
    nodes[last].neighbors.push(to);
    nodes[to].neighbors.push(last);
  }
  // The storage hall and its cage (109-127), with the links to what is in the basement already.
  const link = (a: number, b: number) => {
    nodes[a].neighbors.push(b);
    nodes[b].neighbors.push(a);
  };
  const { westDoorway } = STORAGE_NODES;
  nodes.push(...STORAGE_NODE_LIST.map((at) => ({ ...placeOf(at), neighbors: [] })));
  const nodeAt = (at: XZ) => nodes.findIndex((node) => distanceOnFloor(node, at) < 1e-6);
  for (const [a, b] of [...STORAGE_EDGES, [westDoorway, BASEMENT_NODES[5]], [westDoorway, BASEMENT_NODES[6]]] as const) link(nodeAt(a), nodeAt(b));
  // And the Break Room's way on to the staff hallway (128), before its door there: from the passage, the restroom's door and the room's middle.
  const throughDoor = nodes.push({ ...BREAK_ROOM_WING_DOOR_INSIDE, neighbors: [] }) - 1;
  for (const near of [wing + 4, bathroomFront, employeeRoomInside]) link(throughDoor, near);
  return withMiddleAisle(withCasinoRoutes(nodes));
}

/**
 * Waypoints of the workers alone, each joined to one guard node: a guard node
 * here would shift where guards start.
 */
const WORKER_WAYPOINTS: readonly (XZ & { guardNode: number })[] = [
  // Round the end of the open maintenance door's leaf, which stands between node 50 and the disposal.
  { x: -6.6, z: -25.45, guardNode: 50 },
  // Behind the east hall pillar, beside the trash bin no guard node reaches.
  { x: 11.4, z: -12.5, guardNode: 5 },
];

/** Before the two doors on the way to the vault, where no worker has any business. */
const VAULT_WAYS_IN: readonly XZ[] = [VAULT_LOBBY_FRONT, FIRE_STAIRS.top];

/**
 * The worker graph: the guard graph without the rooms workers never enter and the ways to the vault,
 * plus their own waypoints (last), so every spot they work at can be reached
 * with the doors on the way open or closed.
 */
export function createWorkerNavigationGraph(): WaypointNode[] {
  const guard = createGuardNavigationGraph();
  const remap = new Map<number, number>();
  guard.forEach((node, i) => {
    const toVault = VAULT_WAYS_IN.some((at) => node.x === at.x && node.z === at.z && sameFloor(node, at));
    if (areaAt(node)?.workers !== false && !toVault) remap.set(i, remap.size);
  });
  // Without `over`: only patrols ask for it, and its number is the guard graph's.
  const nodes: WaypointNode[] = guard.filter((_, i) => remap.has(i)).map(({ over: _, ...node }) => ({
    ...node,
    neighbors: node.neighbors.filter(j => remap.has(j)).map(j => remap.get(j)!),
  }));
  for (const at of WORKER_WAYPOINTS) {
    const from = remap.get(at.guardNode)!;
    nodes[from].neighbors.push(nodes.length);
    nodes.push({ ...placeOf(at), neighbors: [from] });
  }
  return nodes;
}

/** A worker empties a bin from this far off, on the first of these sides with room for him: +Z, -Z, +X, -X. */
const BIN_STAND_M = 0.75;
const BIN_SIDES = [[0, 1], [0, -1], [1, 0], [-1, 0]] as const;

/** Where a worker stands at `spot` to use what is at `thing`. */
const facing = (spot: XZ, thing: XZ): WorkerSite =>
  ({ ...placeOf(spot), yaw: Math.atan2(thing.x - spot.x, thing.z - spot.z) });

/** Guards may open any door except a stall door; the fire exit not from the hall, where `from` is his place, if it matters. */
export function isGuardOpenableDoor(id: DoorInteractableId, from?: XZ): boolean {
  const spec = doorSpec(id);
  return spec !== null && mayOpen('guard', spec.access) && (from === undefined || opensFrom(spec, from));
}

export interface MachineSlotTransform {
  x: number;
  z: number;
  rotY: number;
}

export interface CabinetAnchor {
  slotId: MachineSlotInteractableId;
  machineId: MachineId;
  /** World standing spot directly in front of the cabinet screen. */
  position: THREE.Vector3;
  /** Three.js Y-rotation for a +Z-facing NPC to look straight at the cabinet. */
  facingYaw: number;
}

export const RESTROOM_ANNEX_BOUNDS = {
  minX: -38.1,
  maxX: -31.0,
  minZ: -16.0,
  maxZ: -5.0,
  doorZMin: -11.4,
  doorZMax: -9.6,
  stallCount: 5,
} as const;

export const SOUTH_RESTROOM_ANNEX_BOUNDS = {
  minX: -6.5, maxX: 4.5, minZ: 23, maxZ: 30.1,
  doorXMin: -1.9, doorXMax: -0.1, stallCount: 5,
} as const;

/** What sets one restroom annex apart; the rest is the shared West layout. All z are layout z. */
interface RestroomAnnexSpec {
  annex: AnnexId;
  /** The shell's ends. */
  minZ: number;
  maxZ: number;
  /** Indices into `STALL_ZS`; `stallDoorId` takes the position in this list. */
  stallKs: readonly number[];
  doorId: OuterDoorId;
  stallDoorId(i: number): StallDoorId;
  /** The sinks along the vanity, evenly spaced. */
  sinks: readonly number[];
  signWidth: number;
  /** Ceiling light panels. */
  panels: readonly number[];
  lights: readonly { name: string; x: number; z: number; intensity: number; distance: number }[];
}

const FIVE_STALL_ANNEX = {
  minZ: RESTROOM_ANNEX_BOUNDS.minZ,
  maxZ: RESTROOM_ANNEX_BOUNDS.maxZ,
  stallKs: [0, 1, 2, 3, 4],
  sinks: [-8.2, -7.2, -6.2],
  signWidth: 2.1,
  panels: [-13.2, -7.8],
} as const;

const WEST_ANNEX: RestroomAnnexSpec = {
  ...FIVE_STALL_ANNEX,
  annex: 'west',
  doorId: 'restroom_door',
  stallDoorId: (i) => `stall_door_${i}` as StallDoorId,
  lights: [
    { name: 'west_restroom_light_north', x: -34.55, z: -13.0, intensity: 14, distance: 14 },
    { name: 'west_restroom_light_south', x: -34.55, z: -8.0, intensity: 14, distance: 14 },
  ],
};

const SOUTH_ANNEX: RestroomAnnexSpec = {
  ...FIVE_STALL_ANNEX,
  annex: 'south',
  doorId: 'south_restroom_door',
  stallDoorId: (i) => `south_stall_door_${i}` as StallDoorId,
  lights: [{ name: 'south_restroom_light', x: -34.55, z: -10.5, intensity: 22, distance: 15 }],
};

const CASINO_ANNEX: RestroomAnnexSpec = {
  annex: 'casino',
  minZ: CASINO_ANNEX_ROOT.z - CASINO_RESTROOM_BOUNDS.maxZ,
  maxZ: CASINO_ANNEX_ROOT.z - CASINO_RESTROOM_BOUNDS.minZ,
  stallKs: CASINO_STALL_LAYOUT_KS,
  doorId: 'casino_restroom_door',
  stallDoorId: (i) => `casino_stall_door_${i}` as StallDoorId,
  sinks: [-8.2, -7.2],
  // Between the casino's first slot machine and a suit sign.
  signWidth: 1.6,
  panels: [-10.3],
  lights: [{ name: 'casino_restroom_light', x: -34.5, z: -10.3, intensity: 14, distance: 10 }],
};

/** The customers' restroom annexes, in `ALL_STALL_DOOR_IDS` order. */
const RESTROOM_ANNEXES: readonly RestroomAnnexSpec[] = [WEST_ANNEX, SOUTH_ANNEX, CASINO_ANNEX];

/** The casino's ring chandeliers, one at each z. */
const CHANDELIERS = { x: 23, zs: [-12, -4, 4, 12], radius: 1.15, bulbRadius: 0.115 } as const;

/** The ceiling beam along the west wing, above its islands. */
const WEST_WING_TRUSS = { x: -23.0, z: -10.2, w: 0.24, d: 22.0 } as const;

/** How deep each annex's glowing ceiling panels are. */
const ANNEX_LIGHT_PANEL_DEPTH_M = 0.48;

/** How far each annex's end walls stop short of the arcade side, so they never z-fight with its wall. */
const ANNEX_END_WALL_INSET_M = 0.02;

/** Turns of the West layout about +Y. */
const ANNEX_YAW: Readonly<Record<AnnexId, number>> = { west: 0, south: Math.PI / 2, casino: Math.PI };

/** A group and a box collider builder in `annex`'s layout frame: local hinges, door angles and fixtures work in all. */
function annexFrame(scene: THREE.Scene, physics: PhysicsWorld, annex: AnnexId) {
  const root = new THREE.Group();
  scene.add(root);
  const origin = annexWorldPoint(annex, { x: 0, z: 0 });
  root.rotation.y = ANNEX_YAW[annex];
  root.position.set(origin.x, 0, origin.z);
  const quarterTurn = annex === 'south';
  const addBox = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
    const p = annexWorldPoint(annex, { x, z });
    return physics.addStaticBox(p.x, y, p.z, quarterTurn ? hz : hx, hy, quarterTurn ? hx : hz);
  };
  return { root, addBox };
}

/** Layout x where a customer stands inside a stall (the interior nav nodes). */
const STALL_INTERIOR_X = STALL_ANCHOR_X + STALL_LOCAL.interiorZ;

const zoneOf = (annex: AnnexId): RestroomZone => `${annex}_restroom`;

/** World point on the centre line of a customers' stall, `localAlong` metres along its local z. */
function stallPoint(id: StallDoorId, localAlong: number): XZ {
  const annex = annexOf(id);
  const { stallKs } = RESTROOM_ANNEXES.find((spec) => spec.annex === annex)!;
  return annexWorldPoint(annex, { x: STALL_ANCHOR_X + localAlong, z: STALL_ZS[stallKs[Number(id.slice(-1))]] });
}

export interface PlayerStallState {
  insideStall: boolean;
  /** True only while the stall door is shut and its pivot has finished swinging closed. */
  doorClosed: boolean;
  /** Restroom containing the player, whether or not they are in a stall. */
  restroom: AnnexId | 'employee' | null;
  /** The stall's door. */
  doorId: DoorInteractableId | null;
}

export type { RestroomZone };
/** The customers' restrooms and the employees' own. */
export type PlayerRestroomZone = RestroomZone | 'employee_restroom';

/** The restroom containing the point (stalls included), else null. */
export function getPlayerRestroom(pos: XZ): PlayerRestroomZone | null {
  if (inRect(pos, RESTROOM_ANNEX_BOUNDS)) return 'west_restroom';
  if (inRect(pos, SOUTH_RESTROOM_ANNEX_BOUNDS)) return 'south_restroom';
  if (inRect(pos, CASINO_RESTROOM_BOUNDS)) return 'casino_restroom';
  if (isInEmployeeRestroom(pos)) return 'employee_restroom';
  return null;
}

/**
 * 3 Prize Claw cabinets (1.4 x 2.3 x 1.2 m, model faces +Z). All stand against
 * walls, clear of nav edges, doorways and the restroom entrance.
 */
export const CLAW_MACHINE_PLACEMENTS = [
  // North Grand Lobby: north wall just East of the entrance doors, facing the hall.
  { id: 'claw_machine_0', x: 3.6, z: -22.3, rotY: 0 },
  // West Wing: back to the West wall between the restroom doorway's plant and the
  // vending machines, facing into the wing (V3C2: the Prize Counter took its lobby corner).
  { id: 'claw_machine_1', x: -30.3, z: -6.4, rotY: Math.PI / 2 },
  // South Arcade Lounge: south wall East of the restroom doorway, facing North.
  { id: 'claw_machine_2', x: 3.2, z: 22.3, rotY: Math.PI },
] as const satisfies ReadonlyArray<{ id: ClawMachineId; x: number; z: number; rotY: number }>;

const TV_PAIR_Y = 3.1; // screen centre; the tilted bezel bottom stays above 2.6 m

/**
 * 5 ceiling-hung back-to-back pairs (screens tv_0..tv_9) over open floor
 * 1.4 m out from the pillars that used to carry the TVs, and 2 wall-arm TVs
 * (tv_10, tv_11): the Token Tap north wall (face z = 2.17) and the Lucky
 * Lounge east wall (face x = 29.0). Clear of the quota board, menu board,
 * signs, trusses and every cabinet. V3C2: the lobby's east pair made way for
 * the security room door.
 */
export const ARCADE_TV_MOUNTS: readonly TvMount[] = [
  { id: 'tv_pair_lobby_west', kind: 'ceiling_pair', x: -11.8, z: -17.5, rotY: Math.PI / 2, screenY: TV_PAIR_Y },
  // Shifted 0.4 m north of the z = -9.2 truss (0.24 m deep) so the drop pole clears it.
  { id: 'tv_pair_hall_west', kind: 'ceiling_pair', x: -11.8, z: -9.6, rotY: Math.PI / 2, screenY: TV_PAIR_Y },
  { id: 'tv_pair_hall_east', kind: 'ceiling_pair', x: 9.8, z: 11.8, rotY: -Math.PI / 2, screenY: TV_PAIR_Y },
  { id: 'tv_pair_west_wing', kind: 'ceiling_pair', x: -19.8, z: -19.8, rotY: 0, screenY: TV_PAIR_Y },
  { id: 'tv_pair_south_lounge', kind: 'ceiling_pair', x: -11.8, z: 16.5, rotY: Math.PI / 2, screenY: TV_PAIR_Y },
  // Both wall arms stand 0.33 m off the wall face, so each 0.02 m plate sits flush on it.
  { id: 'tv_wall_token_tap', kind: 'wall_arm', x: -24.5, y: 3.1, z: 2.17 + 0.33, rotY: 0 },
  { id: 'tv_wall_lucky_lounge', kind: 'wall_arm', x: 29.0 - 0.33, y: 3.1, z: 0, rotY: -Math.PI / 2 },
];

export const MANAGER_BOOTH_BOUNDS = {
  minX: -10.0,
  maxX: -6.2,
  minZ: -16.0,
  maxZ: -13.18, // North face of the lobby divider
  managerX: -8.1,
  managerZ: -14.7,
  lostFoundX: LOST_AND_FOUND_BIN.x,
  lostFoundZ: LOST_AND_FOUND_BIN.z,
} as const;

/** The divider behind the South Hall's North-facing West row; slots 46-47 back onto its South side. */
export const SOUTH_HALL_SPINE = { x: -5.5, z: 15.08, w: 5.2, d: 0.14 } as const;
/** The same behind the East row, with slots 48-49. */
export const SOUTH_HALL_EAST_SPINE = { ...SOUTH_HALL_SPINE, x: 4.5 } as const;

/**
 * Where customers go round the South side of the East island: before slots 48-49, and past the
 * island's East end to the hall. In the customers' graph alone: another guard node would change
 * where the guards start and patrol. So far South that nobody before the North-facing row has one
 * for his nearest node, behind the divider.
 */
const EAST_ISLAND_NODES: readonly (XZ & { joins: number })[] = [
  { x: 4.5, z: 19, joins: 15 },
  { x: 9.5, z: 19, joins: 13 },
];

/** The Prize Counter kiosk in the lobby's West corner, back to the divider, facing the lobby. */
export const PRIZE_COUNTER_PLACEMENT = { x: -13.6, z: -13.8, rotY: Math.PI } as const;

export const ROOM_WIDTH = 62;
export const ROOM_DEPTH = 46;
export const ROOM_HEIGHT = 5.0;

const MOVE_SPEED = 4.8;
const SPRINT_SPEED = 7.6;
/** A shorter step is the controller settling against a wall, not a move. */
const PLAYER_MOVE_MIN_M = 1e-3;
const PLAYER_HEADING_SECONDS = 0.5;
const JUMP_VELOCITY = 5.8;
const GRAVITY = -16.0;
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(80);
export const SPAWN_POS = new THREE.Vector3(-1, 0, -21.0);
const SPAWN_YAW = Math.PI;

function createRetroCarpetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#120d26';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  let seed = 42;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const palette = ['#00e5ff', '#ff2a9d', '#ffd166', '#7b2cbf', '#00ff88'];

  for (let i = 0; i < 65; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const color = palette[Math.floor(rand() * palette.length)];
    const shape = i % 3;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);

    if (shape === 0) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(11, 9);
      ctx.lineTo(-11, 9);
      ctx.closePath();
      ctx.stroke();
    } else if (shape === 1) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-14, -4);
      ctx.lineTo(-5, 4);
      ctx.lineTo(5, -4);
      ctx.lineTo(14, 4);
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(31, 23);
  return texture;
}

function createBarWoodFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2d1a10';
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal warm wood planks
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = (y / 32) % 2 === 0 ? '#362014' : '#2a170e';
    ctx.fillRect(0, y, 256, 30);
    ctx.fillStyle = '#1b0e08';
    ctx.fillRect(0, y + 30, 256, 2);
    const seamX = ((y * 3) % 192) + 32;
    ctx.fillRect(seamX, y, 2, 32);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(8, 10);
  return texture;
}

function createCasinoCarpetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3d0b16';
  ctx.fillRect(0, 0, 256, 256);

  // Gold diamond casino carpet motif
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.22)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 64) {
    for (let x = 0; x <= 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y - 24);
      ctx.lineTo(x + 24, y);
      ctx.lineTo(x, y + 24);
      ctx.lineTo(x - 24, y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(7, 22);
  return texture;
}

function createCheckeredTileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const tile = 64;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#d8e2ec' : '#263445';
      ctx.fillRect(c * tile, r * tile, tile, tile);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(8, 11);
  return texture;
}

function createBathroomWallTileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c5d6e3';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(42, 64, 84, 0.35)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Teal accent stripe
  ctx.fillStyle = '#2d7a8f';
  ctx.fillRect(0, 128, 256, 24);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 2);
  return texture;
}

function createZoneSignTexture(
  title: string,
  bgColor: string,
  borderColor: string,
  textColor: string,
  font = 'bold 46px serif',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.strokeStyle = textColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, 480, 96);

  ctx.fillStyle = textColor;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 66, 460);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface InteractiveDoorEntry {
  id: DoorInteractableId;
  pivot: THREE.Object3D;
  collider: RAPIER.Collider;
  closedAngle: number;
  openAngle: number;
  currentAngle: number;
  isOpen: boolean;
  /** Outer doors: the player's own open/close choice (NPC traffic may also hold it open). */
  playerOpen: boolean;
  /** Last traffic update saw a customer within OUTER_DOOR_NPC_RADIUS_M (outer doors only). */
  npcNear: boolean;
  /** A guard or worker stands in the swing (holds an open door; standing there never opens it). */
  guardInSwing: boolean;
  /** Outer doors: a guard or worker opened it and one is still within OUTER_DOOR_NPC_RADIUS_M. */
  guardOpened: boolean;
  /** Stall doors: occupied by an NPC; toggles are ignored. */
  locked: boolean;
  /** Stall doors: held open by an unclog job; toggles are ignored. */
  outOfOrder: boolean;
  outer: boolean;
  /** Staff room doors: whether a body is in the leaf's way where it swings into the room. */
  inSweep?: HingedDoor['inSweep'];
  /** Self-closing doors: seconds open with nobody in the doorway or the swing. */
  clearSeconds: number;
  /** A door that shuts behind the player: he has been outside its area since it opened. */
  playerWasOut: boolean;
}

/** The arcade's carpet, its pattern as on one whole sheet, without the stairwells that go down through it. */
function carpetGeometry(): THREE.BufferGeometry {
  const whole: FloorRect = { minX: -ROOM_WIDTH / 2, maxX: ROOM_WIDTH / 2, minZ: -ROOM_DEPTH / 2, maxZ: ROOM_DEPTH / 2 };
  const pieces = cutOut(whole, STAIRS.flatMap(({ well }) => (well ? [well.block] : [])));
  // A plane's own Y is minus Z in the world, once it lies on the floor.
  return mergeGeometries(pieces.map(({ minX, maxX, minZ, maxZ }) => {
    const piece = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ).translate((minX + maxX) / 2, -(minZ + maxZ) / 2, 0);
    const { position, uv } = piece.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / ROOM_WIDTH + 0.5, position.getY(i) / ROOM_DEPTH + 0.5);
    return piece;
  }));
}

/** The player, a guard or a worker here keeps an open outer door from closing. */
function isInOuterDoorSwing(entry: InteractiveDoorEntry, point: XZ): boolean {
  const center = doorSpec(entry.id)?.doorway;
  return (!!center && distanceOnFloor(point, center) <= OUTER_DOOR_PLAYER_CLEAR_M) || isInDoorSweep(entry, point);
}

/** In the way of the leaf itself. The leaf's own check sees the floor from above, whichever floor it is. */
function isInDoorSweep({ id, inSweep }: InteractiveDoorEntry, point: XZ): boolean {
  const doorway = doorSpec(id)?.doorway;
  return !!inSweep && !!doorway && floorsMeet(point, doorway) && inSweep(point);
}

function registerHingedDoor(doors: Map<DoorInteractableId, InteractiveDoorEntry>, door: HingedDoor): void {
  doors.set(door.id, {
    ...door,
    currentAngle: door.closedAngle,
    isOpen: false,
    playerOpen: false,
    npcNear: false,
    guardInSwing: false,
    guardOpened: false,
    locked: false,
    outOfOrder: false,
    outer: true,
    clearSeconds: 0,
    playerWasOut: false,
  });
}

function registerStallDoor(
  doors: Map<DoorInteractableId, InteractiveDoorEntry>,
  id: DoorInteractableId,
  pivot: THREE.Object3D,
  collider: RAPIER.Collider,
): void {
  doors.set(id, {
    id,
    pivot,
    collider,
    closedAngle: 0,
    openAngle: -Math.PI * 0.5, // swings outward, out of the stall
    currentAngle: 0,
    isOpen: false,
    playerOpen: false,
    npcNear: false,
    guardInSwing: false,
    guardOpened: false,
    locked: false,
    outOfOrder: false,
    outer: false,
    clearSeconds: 0,
    playerWasOut: false,
  });
}

/** `setClawStatus` flags: stable arrays, so an unchanged frame costs nothing. */
const NO_CLAWS: readonly boolean[] = [];
const EVERY_CLAW: readonly boolean[] = CLAW_MACHINE_PLACEMENTS.map(() => true);
const NO_JOB_TARGETS: ReadonlySet<number> = new Set();

interface PlacedCabinet {
  slotId: MachineSlotInteractableId;
  machineId: MachineId;
  object: THREE.Object3D;
}

function createCabinetAnchor(
  slotId: MachineSlotInteractableId,
  machineId: MachineId,
  slot: MachineSlotTransform,
): CabinetAnchor {
  const frontX = Math.sin(slot.rotY);
  const frontZ = Math.cos(slot.rotY);
  return {
    slotId,
    machineId,
    position: new THREE.Vector3(
      slot.x + frontX * 1.18,
      0,
      slot.z + frontZ * 1.18,
    ),
    facingYaw: Math.atan2(-frontX, -frontZ),
  };
}

/** Each leaf seen from its hinge, where that is, and how far the leaf reaches from it: only its turn ever changes. */
const leafShapes = new WeakMap<THREE.Object3D, { shape: THREE.Box3; hinge: THREE.Vector3; reach: number }>();

function leafShape(pivot: THREE.Object3D) {
  let leaf = leafShapes.get(pivot);
  if (!leaf) {
    pivot.updateWorldMatrix(true, true);
    const toHinge = pivot.matrixWorld.clone().invert();
    const shape = new THREE.Box3();
    pivot.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      part.geometry.computeBoundingBox();
      shape.union(part.geometry.boundingBox!.clone().applyMatrix4(toHinge.clone().multiply(part.matrixWorld)));
    });
    const reach = Math.hypot(Math.max(-shape.min.x, shape.max.x), Math.max(-shape.min.z, shape.max.z));
    leaf = { shape, hinge: pivot.getWorldPosition(new THREE.Vector3()), reach };
    leafShapes.set(pivot, leaf);
  }
  return leaf;
}

/** Whether a door's leaf, wherever it has swung to, is that near to a point at body height. */
function isLeafNear(pivot: THREE.Object3D, p: XZ, radius: number): boolean {
  const { shape, hinge, reach } = leafShape(pivot);
  if (Math.hypot(p.x - hinge.x, p.z - hinge.z) > reach + radius) return false;
  return shape.distanceToPoint(pivot.worldToLocal(new THREE.Vector3(p.x, groundY(p) + 1, p.z))) < radius;
}

/** Frees every geometry, material and texture under `root`, each once. */
export function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    // Record plates and status markers outlive their cabinet; their owners dispose them.
    if (obj.userData?.[RECORD_PLATE_FLAG] || obj.userData?.[CABINET_STATUS_FLAG]) return;
    if (obj.geometry && !disposedGeos.has(obj.geometry)) {
      obj.geometry.dispose();
      disposedGeos.add(obj.geometry);
    }
    if (obj.userData?.attractTexture instanceof THREE.Texture) {
      const attractTex = obj.userData.attractTexture;
      if (!disposedTextures.has(attractTex) && !isOutOfOrderTexture(attractTex)) {
        attractTex.dispose();
        disposedTextures.add(attractTex);
      }
      delete obj.userData.attractTexture;
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || disposedMats.has(mat)) continue;
      if ('map' in mat && mat.map instanceof THREE.Texture) {
        // The shared OUT OF ORDER card outlives every cabinet; the world disposes it.
        if (!disposedTextures.has(mat.map) && !isOutOfOrderTexture(mat.map)) {
          mat.map.dispose();
          disposedTextures.add(mat.map);
        }
      }
      mat.dispose();
      disposedMats.add(mat);
    }
  });
}

interface PopulateResult {
  liveScreenTargets: Map<
    MachineSlotInteractableId | SlotInteractableId,
    THREE.Object3D
  >;
  machineSlots: MachineSlotTransform[];
  cabinetAnchors: CabinetAnchor[];
  placedCabinets: PlacedCabinet[];
  navigationGraph: WaypointNode[];
  roomWaypoints: THREE.Vector3[];
  blackjackTable: THREE.Object3D;
  secondBlackjackTable: THREE.Object3D;
  casinoFixtures: {
    moneyWheel: MoneyWheel3D;
    casinoWar: CasinoWarTable3D;
    monte: MonteTable3D;
    plinko: [PlinkoMachine3D, PlinkoMachine3D];
  };
  rouletteTable: THREE.Object3D;
  baccaratTable: BaccaratTable3D;
  diceTable: DiceTable3D;
  loanSharkObject: THREE.Object3D;
  casinoFurnishing: ReturnType<typeof buildCasinoFurnishing>;
  doors: Map<DoorInteractableId, InteractiveDoorEntry>;
  tvManager: ArcadeTvManager;
  recordPlates: CabinetRecordPlates;
  cabinetStatus: CabinetStatusOverlays;
  clawStatus: CabinetStatusOverlays;
  clawOutage: CabinetStatusOverlays;
  casinoSeatSpots: CasinoSeatSpot[];
  /** Spec 4.8: the 4 bar stools then the 4 lounge couch seats. */
  barSeatSpots: CasinoSeatSpot[];
  lounge: TokenTapLounge;
  jukeboxes: Jukeboxes;
  vendingMachines: VendingMachines;
  jobBoardFace: JobBoardFace;
  toolSpots: ToolSpotItems;
  shelfStock: ShelfStock;
  /** The security room's monitor screens, one per camera: security_monitor_0 and up. */
  securityMonitors: THREE.Mesh[];
  staffWing: StaffWing;
  /** V3C2 §3.2: the cameras over the public areas, V4F's in the electrical room and V5C's in the staff hallway. */
  securityCameras: SecurityCameras;
  /** V7 A3: the goods lift, and the vent's grilles. */
  hideCrates: HideCrates3d;
  goodsLift: GoodsLift3d;
  ventGrilles: VentGrilles3d;
}

export class ArcadeWorld {
  readonly assetRegistry: AssetRegistry;

  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly physics: PhysicsWorld;
  private readonly interactables: InteractableManager;
  private readonly quotaBoard: QuotaBoard;

  private readonly liveScreenTargets: Map<
    MachineSlotInteractableId | SlotInteractableId,
    THREE.Object3D
  >;
  private readonly machineSlots: MachineSlotTransform[];
  private readonly cabinetAnchors: CabinetAnchor[];
  private readonly placedCabinets: PlacedCabinet[];
  private targetMachineAssignment: MachineId[];
  private assignmentEpoch = 0;
  private readonly navigationGraph: WaypointNode[];
  private readonly roomWaypoints: THREE.Vector3[];
  readonly casinoFixtures: PopulateResult['casinoFixtures'];
  private readonly secondBlackjackTable: THREE.Object3D;
  private readonly blackjackTable: THREE.Object3D;
  private readonly rouletteTable: THREE.Object3D;
  private readonly baccaratTable: BaccaratTable3D;
  private readonly diceTable: DiceTable3D;
  private readonly loanSharkObject: THREE.Object3D;
  private readonly casinoFurnishing: PopulateResult['casinoFurnishing'];
  private readonly staffWing: StaffWing;
  private readonly doors: Map<DoorInteractableId, InteractiveDoorEntry>;
  private readonly tvManager: ArcadeTvManager;
  private readonly recordPlates: CabinetRecordPlates;
  private readonly cabinetStatus: CabinetStatusOverlays;
  /** Each slot's out-of-order flag as last shown on its cabinet screen. */
  private outOfOrderScreens: readonly boolean[] = [];
  private readonly clawStatus: CabinetStatusOverlays;
  /** The claws' OUT OF ORDER signs, shown in a power outage. */
  private readonly clawOutage: CabinetStatusOverlays;
  private readonly jobProps: JobProps;
  private readonly scavengeProps: ScavengeProps;
  private readonly casinoSeatSpots: CasinoSeatSpot[];
  private readonly barSeatSpots: CasinoSeatSpot[];
  private readonly lounge: TokenTapLounge;
  private readonly jukeboxes: Jukeboxes;
  private readonly vendingMachines: VendingMachines;
  private readonly jobBoardFace: JobBoardFace;
  private readonly toolSpots: ToolSpotItems;
  private readonly shelfStock: ShelfStock;
  private readonly securityMonitors: THREE.Mesh[];
  private readonly securityCameras: SecurityCameras;
  readonly hideCrates: HideCrates3d;
  private hiding = false;
  private trolley?: { box: HideCrate; model: HideCrates3d; move: (at: THREE.Vector3) => void };
  private readonly goodsLift: GoodsLift3d;
  private readonly ventGrilles: VentGrilles3d;
  /** The camera feeds on the monitor screens. */
  private readonly securityFeeds: SecurityMonitors;
  private readonly lighting: LightingController;
  private readonly floorView: FloorView;

  private yaw = 0;
  private pitch = 0;
  private mouseSensitivity = 0.0011;
  private readonly mouseJumps = new MouseJumpFilter((x, y) =>
    console.warn(`Ignored a false mouse jump of ${x}, ${y} pixels.`));
  private inputEnabled = false;
  private cameraOverride = false;
  private movementHeld = false;
  /** V6: his view's way down to the seat he is in, there until he gets up. Null on his feet. */
  private sitting: SeatGlide | null = null;
  /** Held, he has come down on what is under him. */
  private heldLanded = false;
  private readonly keys = new Set<string>();
  private keyBindings: KeyBindings = DEFAULT_KEY_BINDINGS;
  private readonly desiredDelta = new THREE.Vector3();
  /** The last step's, or null when the player didn't ask to walk. */
  private moveSample: PlayerMoveSample | null = null;
  /** The way of the last real move, and the seconds since. */
  private playerHeading: XZ | null = null;
  private playerHeadingAge = 0;

  private staticFloor: StaticObstacleGrid | null = null;
  private staticCasino: StaticObstacleGrid | null = null;
  private staticBasement: StaticObstacleGrid | null = null;
  private chokepoints: readonly Chokepoint[] | null = null;
  private workerBinStands: readonly WorkerSite[] | null = null;
  /** The goods lift, as last shown. */
  private shownLift: GoodsLift | null = null;

  private verticalVelocity = 0;
  private grounded = true;
  private readonly stamina: StaminaState = createStaminaState();

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onWindowBlurBound: () => void;
  private readonly onResizeBound: () => void;

  private constructor(
    container: HTMLElement,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    assetRegistry: AssetRegistry,
    interactables: InteractableManager,
    quotaBoard: QuotaBoard,
    populated: PopulateResult,
  ) {
    this.container = container;
    this.renderer = renderer;
    this.scene = scene;
    const floors = groupByFloor(scene);
    this.camera = camera;
    this.physics = physics;
    this.assetRegistry = assetRegistry;
    this.interactables = interactables;
    this.quotaBoard = quotaBoard;

    this.liveScreenTargets = populated.liveScreenTargets;
    this.machineSlots = populated.machineSlots;
    this.cabinetAnchors = populated.cabinetAnchors;
    this.placedCabinets = populated.placedCabinets;
    this.targetMachineAssignment = populated.placedCabinets.map(
      (cab) => cab.machineId,
    );
    this.navigationGraph = populated.navigationGraph;
    this.roomWaypoints = populated.roomWaypoints;
    this.blackjackTable = populated.blackjackTable;
    this.secondBlackjackTable = populated.secondBlackjackTable;
    this.casinoFixtures = populated.casinoFixtures;
    this.rouletteTable = populated.rouletteTable;
    this.baccaratTable = populated.baccaratTable;
    this.diceTable = populated.diceTable;
    this.loanSharkObject = populated.loanSharkObject;
    this.casinoFurnishing = populated.casinoFurnishing;
    this.doors = populated.doors;
    this.tvManager = populated.tvManager;
    this.recordPlates = populated.recordPlates;
    this.cabinetStatus = populated.cabinetStatus;
    this.clawStatus = populated.clawStatus;
    this.clawOutage = populated.clawOutage;
    this.jobProps = new JobProps(floors[0], interactables, populated.machineSlots);
    this.scavengeProps = new ScavengeProps(floors[0], interactables, floors[1]);
    this.casinoSeatSpots = populated.casinoSeatSpots;
    this.barSeatSpots = populated.barSeatSpots;
    this.lounge = populated.lounge;
    this.jukeboxes = populated.jukeboxes;
    this.vendingMachines = populated.vendingMachines;
    this.jobBoardFace = populated.jobBoardFace;
    this.toolSpots = populated.toolSpots;
    this.shelfStock = populated.shelfStock;
    this.securityMonitors = populated.securityMonitors;
    this.securityCameras = populated.securityCameras;
    this.hideCrates = populated.hideCrates;
    this.goodsLift = populated.goodsLift;
    this.ventGrilles = populated.ventGrilles;
    this.staffWing = populated.staffWing;
    this.securityFeeds = new SecurityMonitors(populated.securityMonitors, SECURITY_CAMERAS);

    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (!this.inputEnabled) return;
      const code = normalizeCode(e.code);
      if (code === normalizeCode(this.keyBindings.jump)) {
        e.preventDefault();
      }
      this.keys.add(code);
    };
    this.onKeyUpBound = (e: KeyboardEvent) => {
      this.keys.delete(normalizeCode(e.code));
    };
    this.onMouseMoveBound = (e: MouseEvent) => {
      if (!this.inputEnabled || this.cameraOverride || !this.isPointerLocked()) {
        this.mouseJumps.reset();
        return;
      }
      const moved = this.mouseJumps.pass(e.movementX, e.movementY, e.timeStamp);
      this.yaw -= moved.x * this.mouseSensitivity;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - moved.y * this.mouseSensitivity,
        -MAX_PITCH_RAD,
        MAX_PITCH_RAD,
      );
      this.applyCameraOrientation();
    };
    this.onWindowBlurBound = () => {
      this.keys.clear();
    };
    this.onResizeBound = () => {
      const width = this.container.clientWidth || window.innerWidth;
      const height = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    document.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('blur', this.onWindowBlurBound);
    window.addEventListener('resize', this.onResizeBound);

    this.resetPlayerPosition();
    // Last: it takes every light out of its room.
    this.lighting = new LightingController(scene);
    this.floorView = new FloorView(floors, this.lighting.pool);
  }

  static async create(container: HTMLElement): Promise<ArcadeWorld> {
    const physics = await PhysicsWorld.create();
    physics.setGround(groundBelow);
    const assetRegistry = new AssetRegistry();
    const interactables = new InteractableManager();
    const quotaBoard = new QuotaBoard();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0b18);
    scene.fog = new THREE.FogExp2(0x0b0b18, 0.009);

    const camera = new THREE.PerspectiveCamera(72, width / height, 0.08, 120);
    camera.rotation.order = 'YXZ';

    const doors = new Map<DoorInteractableId, InteractiveDoorEntry>();
    ArcadeWorld.buildRoomShell(scene, physics, interactables);
    ArcadeWorld.buildZonePartitions(scene, physics, interactables, doors);
    ArcadeWorld.buildLighting(scene);
    const populated = await ArcadeWorld.populateArcade(
      scene,
      physics,
      assetRegistry,
      interactables,
      quotaBoard,
      doors,
      new TvPortraitRenderer(renderer),
    );

    const world = new ArcadeWorld(
      container,
      renderer,
      scene,
      camera,
      physics,
      assetRegistry,
      interactables,
      quotaBoard,
      populated,
    );
    world.lighting.warmUp(renderer, camera);
    return world;
  }

  private static buildRoomShell(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interactables: InteractableManager,
  ): void {
    // Main retro arcade carpet floor (62m x 46m)
    const carpetTex = createRetroCarpetTexture();
    const floor = new THREE.Mesh(
      carpetGeometry(),
      new THREE.MeshStandardMaterial({
        map: carpetTex,
        roughness: 0.92,
        metalness: 0.05,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Continuous floor under the West and South annexes, top at -0.05 for the controller skin.
    addMiddleSlab(physics, -3.5, 3.25, 35.5, 27.25);
    // The casino annex's own, level with it.
    addMiddleSlab(physics, 32.72, -12.2, 3.72, 4.04);

    buildCasinoShell(scene, physics, interactables);

    // Perimeter walls
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x17192d,
      roughness: 0.85,
      metalness: 0.1,
    });

    // North wall x ∈ [-31, 17], split around the staff wing's two, the employee room's and
    // the maintenance room's doorways (a lintel above each) into their exterior annexes.
    const northDoorways = [STAFF_WING_WEST_DOOR, STAFF_WING_BOUNDS, EMPLOYEE_ROOM_BOUNDS, MAINTENANCE_ROOM_BOUNDS]; // West to East
    const northSegments = [-31, ...northDoorways.map(door => door.doorXMax)]
      .map((left, i) => [left, northDoorways[i]?.doorXMin ?? 17]);
    const northPanel = (left: number, right: number, base: number) => {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(right - left, ROOM_HEIGHT - base), wallMat);
      panel.position.set((left + right) / 2, (base + ROOM_HEIGHT) / 2, -ROOM_DEPTH / 2);
      scene.add(panel);
      interactables.registerOccluder(panel);
    };
    for (const [left, right] of northSegments) northPanel(left, right, 0);
    for (const door of northDoorways) northPanel(door.doorXMin, door.doorXMax, door.doorHeight);

    const { doorXMin, doorXMax } = SOUTH_RESTROOM_ANNEX_BOUNDS;
    const southSegments = [[-31, doorXMin], [doorXMax, 17]];
    const perimeter = (x: number, z: number, w: number, d: number, base = 0) => {
      const h = ROOM_HEIGHT - base;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      wall.position.set(x, base + h / 2, z);
      scene.add(wall);
      interactables.registerOccluder(wall);
      physics.addStaticBox(x, base + h / 2, z, w / 2, h / 2, d / 2);
    };
    // The Token Tap's part is split once more, round the goods lift's doors, and the lounge's round the door of the stairs.
    const [stairsDoor] = SOUTH_STAIRS.well.doors;
    const lift = liftDoor(LIFT);
    const southWall = [[-31, lift.minX], [lift.maxX, doorXMin], [doorXMax, stairsDoor.min], [stairsDoor.max, 17]];
    for (const [left, right] of southWall) {
      perimeter((left + right) / 2, 23.17, right - left, 0.34);
    }
    perimeter((doorXMin + doorXMax) / 2, 23.17, doorXMax - doorXMin, 0.34, 2.6);
    perimeter((lift.minX + lift.maxX) / 2, 23.17, lift.maxX - lift.minX, 0.34, LIFT_DOOR.h);
    perimeter((stairsDoor.min + stairsDoor.max) / 2, 23.17, stairsDoor.max - stairsDoor.min, 0.34, stairsDoor.height);
    for (const z of [-17.17, 17.17]) perimeter(23, z, 12, 0.34);
    // The food court's east wall, split around the doorways of its restroom and the stairs to the vault
    // (North to South), with a lintel over each.
    const casinoDoorways = [{ ...CASINO_RESTROOM_BOUNDS, height: 2.6 }, { doorZMin: VAULT_STAIRS_DOOR.min, doorZMax: VAULT_STAIRS_DOOR.max, height: VAULT_STAIRS_DOOR.height }];
    const casinoEastSegments = (end: number) => [-end, ...casinoDoorways.map((door) => door.doorZMax)]
      .map((from, i) => [from, casinoDoorways[i]?.doorZMin ?? end]);
    for (const [from, to] of casinoEastSegments(17.34)) perimeter(29.17, (from + to) / 2, 0.34, to - from);
    for (const { doorZMin, doorZMax, height } of casinoDoorways) {
      perimeter(29.17, (doorZMin + doorZMax) / 2, 0.34, doorZMax - doorZMin, height);
    }

    // West exterior wall at x = -31 split ONLY around the single Restroom doorway cutout
    // (z ∈ [-11.4, -9.6], height 2.6m, lintel y ∈ [2.6, 5.0]) leading to the exterior annex.
    const westNorthLen = RESTROOM_ANNEX_BOUNDS.doorZMin - -ROOM_DEPTH / 2; // 11.6m
    const westNorthCenterZ = (-ROOM_DEPTH / 2 + RESTROOM_ANNEX_BOUNDS.doorZMin) / 2; // -17.2
    const westWallNorth = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, ROOM_HEIGHT, westNorthLen),
      wallMat,
    );
    westWallNorth.position.set(-ROOM_WIDTH / 2 - 0.17, ROOM_HEIGHT / 2, westNorthCenterZ);
    scene.add(westWallNorth);
    interactables.registerOccluder(westWallNorth);

    const westSouthLen = ROOM_DEPTH / 2 - RESTROOM_ANNEX_BOUNDS.doorZMax; // 32.6m
    const westSouthCenterZ = (RESTROOM_ANNEX_BOUNDS.doorZMax + ROOM_DEPTH / 2) / 2; // 6.7
    const westWallSouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, ROOM_HEIGHT, westSouthLen),
      wallMat,
    );
    westWallSouth.position.set(-ROOM_WIDTH / 2 - 0.17, ROOM_HEIGHT / 2, westSouthCenterZ);
    scene.add(westWallSouth);
    interactables.registerOccluder(westWallSouth);

    const doorWidth = RESTROOM_ANNEX_BOUNDS.doorZMax - RESTROOM_ANNEX_BOUNDS.doorZMin; // 1.8m
    const doorCenterZ = (RESTROOM_ANNEX_BOUNDS.doorZMin + RESTROOM_ANNEX_BOUNDS.doorZMax) / 2; // -10.5
    const doorHeight = 2.6;
    const westWallLintel = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, ROOM_HEIGHT - doorHeight, doorWidth),
      wallMat,
    );
    westWallLintel.position.set(
      -ROOM_WIDTH / 2 - 0.17,
      doorHeight + (ROOM_HEIGHT - doorHeight) / 2,
      doorCenterZ,
    );
    scene.add(westWallLintel);
    interactables.registerOccluder(westWallLintel);


    // Perimeter wall neon trim strips
    const cyanTrimMat = new THREE.MeshBasicMaterial({ color: 0x00d9ff });
    const magentaTrimMat = new THREE.MeshBasicMaterial({ color: 0xff2a9d });
    const goldTrimMat = new THREE.MeshBasicMaterial({ color: 0xd4af37 });

    const addWallTrim = (
      x: number,
      z: number,
      width: number,
      rotY: number,
      upperMat: THREE.Material | null,
      lowerMat: THREE.Material | null,
    ): void => {
      if (upperMat) {
        const upper = new THREE.Mesh(
          new THREE.BoxGeometry(width, 0.06, 0.04),
          upperMat,
        );
        upper.position.set(x, 4.55, z);
        upper.rotation.y = rotY;
        scene.add(upper);
      }

      if (lowerMat) {
        const lower = new THREE.Mesh(
          new THREE.BoxGeometry(width, 0.05, 0.04),
          lowerMat,
        );
        lower.position.set(x, 1.05, z);
        lower.rotation.y = rotY;
        scene.add(lower);
      }
    };

    // The upper strip runs whole over the lintels; the lower one breaks for each doorway.
    addWallTrim(-7, -ROOM_DEPTH / 2 + 0.03, 48, 0, cyanTrimMat, null);
    for (const [left, right] of northSegments) {
      addWallTrim((left + right) / 2, -ROOM_DEPTH / 2 + 0.03, right - left, 0, null, magentaTrimMat);
    }
    for (const [left, right] of southSegments) addWallTrim((left + right) / 2, 22.97, right - left, Math.PI, cyanTrimMat, null);
    for (const [left, right] of southWall) addWallTrim((left + right) / 2, 22.97, right - left, Math.PI, null, magentaTrimMat);
    addWallTrim(-ROOM_WIDTH / 2 + 0.03, westNorthCenterZ, westNorthLen, Math.PI / 2, cyanTrimMat, magentaTrimMat);
    addWallTrim(-ROOM_WIDTH / 2 + 0.03, westSouthCenterZ, westSouthLen, Math.PI / 2, cyanTrimMat, magentaTrimMat);
    addWallTrim(28.97, 0, 34, -Math.PI / 2, goldTrimMat, null);
    for (const [from, to] of casinoEastSegments(17)) {
      addWallTrim(28.97, (from + to) / 2, to - from, -Math.PI / 2, null, goldTrimMat);
    }
    for (const z of [-16.97, 16.97]) addWallTrim(23, z, 12, 0, goldTrimMat, goldTrimMat);

    // Remaining perimeter colliders
    const halfW = ROOM_WIDTH / 2;
    const halfD = ROOM_DEPTH / 2;
    const northCollider = (left: number, right: number, base: number) =>
      physics.addStaticBox((left + right) / 2, (base + ROOM_HEIGHT) / 2, -(halfD + 0.25),
        (right - left) / 2, (ROOM_HEIGHT - base) / 2, 0.25);
    northSegments.forEach(([left, right], i) => northCollider(
      i === 0 ? left - 0.5 : left, // past the corners at both ends
      i === northSegments.length - 1 ? right + 0.5 : right, 0));
    for (const door of northDoorways) northCollider(door.doorXMin, door.doorXMax, door.doorHeight);

    physics.addStaticBox(
      -(halfW + 0.17),
      ROOM_HEIGHT / 2,
      (-(halfD + 0.5) + RESTROOM_ANNEX_BOUNDS.doorZMin) / 2,
      0.17,
      ROOM_HEIGHT / 2,
      (RESTROOM_ANNEX_BOUNDS.doorZMin - -(halfD + 0.5)) / 2,
    ); // West North
    physics.addStaticBox(
      -(halfW + 0.17),
      ROOM_HEIGHT / 2,
      (RESTROOM_ANNEX_BOUNDS.doorZMax + (halfD + 0.5)) / 2,
      0.17,
      ROOM_HEIGHT / 2,
      (halfD + 0.5 - RESTROOM_ANNEX_BOUNDS.doorZMax) / 2,
    ); // West South
    physics.addStaticBox(
      -(halfW + 0.17),
      doorHeight + (ROOM_HEIGHT - doorHeight) / 2,
      doorCenterZ,
      0.17,
      (ROOM_HEIGHT - doorHeight) / 2,
      doorWidth / 2,
    ); // West Lintel
  }

  private static buildZonePartitions(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interactables: InteractableManager,
    doors: Map<DoorInteractableId, InteractiveDoorEntry>,
  ): void {
    const arcadeExteriorMat = new THREE.MeshStandardMaterial({
      color: 0x1a1d35,
      roughness: 0.8,
      metalness: 0.12,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.3,
      metalness: 0.8,
    });
    const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const magentaGlowMat = new THREE.MeshBasicMaterial({ color: 0xff2a9d });

    // ------------------------------------------------------------------------
    // 0. North Grand Lobby Entrance Doors & Lobby-to-Hall Neon Archway (z = -13.0)
    // ------------------------------------------------------------------------
    const doorGlassMat = new THREE.MeshStandardMaterial({
      color: 0x1a2a44,
      roughness: 0.18,
      metalness: 0.55,
    });
    const entrance = new THREE.Group();
    entrance.name = 'front_entrance';
    scene.add(entrance);
    interactables.register('front_entrance', entrance);
    const entranceFrame = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 3.2, 0.14),
      arcadeExteriorMat,
    );
    entranceFrame.position.set(-1.0, 1.6, -22.92);
    entrance.add(entranceFrame);
    for (const dx of [-1.05, 1.05]) {
      const doorLeaf = new THREE.Mesh(
        new THREE.BoxGeometry(1.95, 2.9, 0.08),
        doorGlassMat,
      );
      doorLeaf.position.set(-1.0 + dx, 1.48, -22.86);
      entrance.add(doorLeaf);
    }
    const exitSignTex = createZoneSignTexture(
      '★ PIXEL PALACE MEGA-ARCADE ★',
      '#100d24',
      '#00e5ff',
      '#ffd166',
      'bold 30px monospace',
    );
    const entranceSign = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.72, 0.16),
      [
        arcadeExteriorMat,
        arcadeExteriorMat,
        arcadeExteriorMat,
        arcadeExteriorMat,
        new THREE.MeshBasicMaterial({ map: exitSignTex }),
        arcadeExteriorMat,
      ],
    );
    entranceSign.position.set(-1.0, 3.65, -22.88);
    scene.add(entranceSign);

    // Lobby-to-Hall divider wall at z = -13.0 (x ∈ [-15, -5] and x ∈ [3, 13], 8m archway x ∈ [-5, 3])
    const lobbyDivWest = new THREE.Mesh(
      new THREE.BoxGeometry(10.0, ROOM_HEIGHT, 0.36),
      arcadeExteriorMat,
    );
    lobbyDivWest.position.set(-10.0, ROOM_HEIGHT / 2, -13.0);
    scene.add(lobbyDivWest);
    interactables.registerOccluder(lobbyDivWest);
    physics.addStaticBox(-10.0, ROOM_HEIGHT / 2, -13.0, 5.0, ROOM_HEIGHT / 2, 0.18);

    const lobbyDivEast = new THREE.Mesh(
      new THREE.BoxGeometry(10.0, ROOM_HEIGHT, 0.36),
      arcadeExteriorMat,
    );
    lobbyDivEast.position.set(8.0, ROOM_HEIGHT / 2, -13.0);
    scene.add(lobbyDivEast);
    interactables.registerOccluder(lobbyDivEast);
    physics.addStaticBox(8.0, ROOM_HEIGHT / 2, -13.0, 5.0, ROOM_HEIGHT / 2, 0.18);

    // Overhead archway lintel at z = -13.0 (x ∈ [-5, 3], y ∈ [3.4, 5.0])
    const lobbyArchHeader = new THREE.Mesh(
      new THREE.BoxGeometry(8.0, ROOM_HEIGHT - 3.4, 0.4),
      arcadeExteriorMat,
    );
    lobbyArchHeader.position.set(-1.0, 3.4 + (ROOM_HEIGHT - 3.4) / 2, -13.0);
    scene.add(lobbyArchHeader);
    interactables.registerOccluder(lobbyArchHeader);

    for (const px of [-5.0, 3.0]) {
      const archPillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 3.45, 0.44),
        arcadeExteriorMat,
      );
      archPillar.position.set(px, 1.725, -13.0);
      scene.add(archPillar);
      interactables.registerOccluder(archPillar);

      const neonStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 3.35, 0.48),
        px < 0 ? cyanGlowMat : magentaGlowMat,
      );
      neonStrip.position.set(px + (px < 0 ? 0.13 : -0.13), 1.725, -13.0);
      scene.add(neonStrip);
    }

    // ------------------------------------------------------------------------
    // 1. East Corridor (x ∈ [13, 17], z ∈ [-3, 3]) → Grand Lucky Lounge (x ∈ [17, 29])
    // ------------------------------------------------------------------------
    const loungeWallMat = new THREE.MeshStandardMaterial({
      color: 0x331019,
      roughness: 0.78,
      metalness: 0.14,
    });
    const redGlowMat = new THREE.MeshBasicMaterial({ color: 0xff3b5c });

    // West face of East Corridor (x = 13.0): North z ∈ [-23, -3], South z ∈ [3, 23].
    // V3C2: the North run splits around the security room doorway, with a lintel over it.
    const { doorZMin: secDoorZMin, doorZMax: secDoorZMax, doorHeight: secDoorH } = SECURITY_ROOM_BOUNDS;
    const lobbyEastPanel = (zMin: number, zMax: number, yMin: number) => {
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, ROOM_HEIGHT - yMin, zMax - zMin),
        loungeWallMat,
      );
      panel.position.set(13.0, (yMin + ROOM_HEIGHT) / 2, (zMin + zMax) / 2);
      scene.add(panel);
      interactables.registerOccluder(panel);
      physics.addStaticBox(13.0, (yMin + ROOM_HEIGHT) / 2, (zMin + zMax) / 2,
        0.18, (ROOM_HEIGHT - yMin) / 2, (zMax - zMin) / 2);
    };
    lobbyEastPanel(-23.0, secDoorZMin, 0);
    lobbyEastPanel(secDoorZMax, -3.0, 0);
    lobbyEastPanel(secDoorZMin, secDoorZMax, secDoorH);

    // V7: the South run splits round the fire exit's doorway in the same way.
    lobbyEastPanel(3.0, FIRE_EXIT_DOOR.min, 0);
    lobbyEastPanel(FIRE_EXIT_DOOR.max, 23.0, 0);
    lobbyEastPanel(FIRE_EXIT_DOOR.min, FIRE_EXIT_DOOR.max, FIRE_EXIT_DOOR.height);

    // Overhead lintel at x = 13.0 (z ∈ [-3, 3], y ∈ [3.4, 5.0])
    const westArchHeader = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, ROOM_HEIGHT - 3.4, 6.0),
      loungeWallMat,
    );
    westArchHeader.position.set(13.0, 3.4 + (ROOM_HEIGHT - 3.4) / 2, 0.0);
    scene.add(westArchHeader);
    interactables.registerOccluder(westArchHeader);

    // Each side of the corridor opens onto a stair to the casino.
    for (const z of [-3, 3]) {
      for (const [from, to] of [[13, 13.9], [15.9, 17]]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(to - from, ROOM_HEIGHT, 0.36), loungeWallMat);
        pier.position.set((from + to) / 2, ROOM_HEIGHT / 2, z);
        scene.add(pier);
        interactables.registerOccluder(pier);
        physics.addStaticBox(pier.position.x, ROOM_HEIGHT / 2, z, (to - from) / 2, ROOM_HEIGHT / 2, 0.18);
      }
    }

    // East face of East Corridor (x = 17.0): North z ∈ [-23, -3], South z ∈ [3, 23]
    const loungeEastNorth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 20.0),
      loungeWallMat,
    );
    loungeEastNorth.position.set(17.0, ROOM_HEIGHT / 2, -13.0);
    scene.add(loungeEastNorth);
    interactables.registerOccluder(loungeEastNorth);
    physics.addStaticBox(17.0, ROOM_HEIGHT / 2, -13.0, 0.18, ROOM_HEIGHT / 2, 10.0);

    const loungeEastSouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 20.0),
      loungeWallMat,
    );
    loungeEastSouth.position.set(17.0, ROOM_HEIGHT / 2, 13.0);
    scene.add(loungeEastSouth);
    interactables.registerOccluder(loungeEastSouth);
    physics.addStaticBox(17.0, ROOM_HEIGHT / 2, 13.0, 0.18, ROOM_HEIGHT / 2, 10.0);

    // Overhead lintel at x = 17.0 (z ∈ [-3, 3], y ∈ [3.4, 5.0])
    const eastArchHeader = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, ROOM_HEIGHT - 3.4, 6.0),
      loungeWallMat,
    );
    eastArchHeader.position.set(17.0, 3.4 + (ROOM_HEIGHT - 3.4) / 2, 0.0);
    scene.add(eastArchHeader);
    interactables.registerOccluder(eastArchHeader);

    // Glowing gold/crimson archway pillars at both ends of East Corridor
    for (const ax of [13.0, 17.0]) {
      for (const pz of [-3.0, 3.0]) {
        const pillar = new THREE.Mesh(
          new THREE.BoxGeometry(0.44, 3.45, 0.2),
          goldMat,
        );
        pillar.position.set(ax, 1.725, pz);
        scene.add(pillar);
        interactables.registerOccluder(pillar);

        const neonStrip = new THREE.Mesh(
          new THREE.BoxGeometry(0.48, 3.35, 0.05),
          redGlowMat,
        );
        neonStrip.position.set(ax, 1.725, pz + (pz < 0 ? 0.12 : -0.12));
        scene.add(neonStrip);
      }
    }

    // Both destinations share the arch.
    const archSignTex = createZoneSignTexture(
      'FOOD COURT   /   CASINO UP',
      '#1c080c',
      '#ff4444',
      '#ffd166',
      'bold 38px serif',
    );
    const archSignBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.84, 4.6),
      [
        new THREE.MeshBasicMaterial({ map: archSignTex }), // +X Corridor side
        new THREE.MeshBasicMaterial({ map: archSignTex }), // -X Main Hall side
        goldMat,
        goldMat,
        goldMat,
        goldMat,
      ],
    );
    archSignBox.position.set(13.0, 4.05, 0.0);
    scene.add(archSignBox);

    const upper = floorGroup(scene, 1);
    const deck = FLOOR_Y[1];
    buildFoodCourt(scene, physics, interactables, createZoneSignTexture);
    // Gold ring chandeliers with warm bulbs and velvet entry ropes.
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffdf94 });
    const { x: ringX, radius: ringR, bulbRadius } = CHANDELIERS;
    for (const z of CHANDELIERS.zs) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(ringR, 0.055, 8, 40), goldMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(ringX, deck + 4, z);
      upper.add(ring);
      for (let i = 0; i < 10; i++) {
        const angle = i * Math.PI / 5;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(bulbRadius, 10, 8), bulbMat);
        bulb.position.set(ringX + ringR * Math.cos(angle), deck + 4, z + ringR * Math.sin(angle));
        upper.add(bulb);
        if (i % 2 === 0) {
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1), goldMat);
          rod.position.copy(bulb.position);
          rod.position.y = deck + 4.5;
          upper.add(rod);
        }
      }
    }
    for (const z of [-2.5, 2.5]) {
      const divider = new THREE.Group();
      for (const x of [17.4, 19]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.1, 1), goldMat);
        post.position.set(x, 0.5, z);
        divider.add(post);
      }
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(17.4, 0.95, z), new THREE.Vector3(18.2, 0.45, z),
        new THREE.Vector3(19, 0.95, z),
      );
      divider.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.055, 8),
        new THREE.MeshStandardMaterial({ color: 0xc21035 })));
      divider.position.y = deck;
      upper.add(divider);
      interactables.registerOccluder(divider);
      physics.addStaticBox(18.2, deck + 0.5, z, 0.9, 0.5, 0.1);
    }

    // Velvet corridor carpet (x ∈ [13.0, 17.0], z ∈ [-2.82, 2.82])
    const loungeCarpetTex = createCasinoCarpetTexture();
    const corridorCarpet = new THREE.Mesh(
      new THREE.PlaneGeometry(4.05, 5.64),
      new THREE.MeshStandardMaterial({
        map: loungeCarpetTex,
        roughness: 0.94,
      }),
    );
    corridorCarpet.rotation.x = -Math.PI / 2;
    corridorCarpet.position.set(15.0, 0.006, 0);
    scene.add(corridorCarpet);

    // Crimson carpet and gold border
    const loungeCarpet = new THREE.Mesh(
      new THREE.PlaneGeometry(11.8, 33.8),
      new THREE.MeshStandardMaterial({
        map: loungeCarpetTex,
        roughness: 0.94,
      }),
    );
    loungeCarpet.rotation.x = -Math.PI / 2;
    loungeCarpet.position.set(23.0, deck + 0.006, 0);
    upper.add(loungeCarpet);

    const loungeBorder = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 34),
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.4,
        metalness: 0.6,
      }),
    );
    loungeBorder.rotation.x = -Math.PI / 2;
    loungeBorder.position.set(23.0, deck + 0.003, 0);
    upper.add(loungeBorder);

    // ------------------------------------------------------------------------
    // The customers' restroom annexes
    for (const spec of RESTROOM_ANNEXES) ArcadeWorld.buildAnnex(scene, physics, interactables, doors, spec);
    registerHingedDoor(doors, buildVault(scene, physics, interactables));
    ArcadeWorld.buildBar(scene, physics, interactables, arcadeExteriorMat, goldMat);
  }

  private static buildAnnex(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interactables: InteractableManager,
    doors: Map<DoorInteractableId, InteractiveDoorEntry>,
    spec: RestroomAnnexSpec,
  ) {
    const { root, addBox } = annexFrame(scene, physics, spec.annex);
    const entranceId = spec.doorId;
    const annexMinX = RESTROOM_ANNEX_BOUNDS.minX; // -38.1
    const annexMaxX = RESTROOM_ANNEX_BOUNDS.maxX; // -31.0
    const annexMinZ = spec.minZ; // -16.0 (West)
    const annexMaxZ = spec.maxZ; // -5.0 (West)
    const annexW = annexMaxX - annexMinX; // 7.1
    const annexD = annexMaxZ - annexMinZ;
    const annexCenterX = (annexMinX + annexMaxX) / 2; // -34.55
    const annexCenterZ = (annexMinZ + annexMaxZ) / 2;
    const annexHeight = RESTROOM_ANNEX_HEIGHT;
    const doorZMin = RESTROOM_ANNEX_BOUNDS.doorZMin; // -11.4
    const doorZMax = RESTROOM_ANNEX_BOUNDS.doorZMax; // -9.6
    const doorCenterZ = (doorZMin + doorZMax) / 2; // -10.5

    const tileFloorTex = createCheckeredTileTexture();
    const bathFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(annexW, annexD),
      new THREE.MeshStandardMaterial({
        map: tileFloorTex,
        roughness: 0.35,
        metalness: 0.08,
      }),
    );
    bathFloor.rotation.x = -Math.PI / 2;
    bathFloor.position.set(annexCenterX, 0.008, annexCenterZ);
    root.add(bathFloor);

    const bathCeiling = new THREE.Mesh(
      new THREE.PlaneGeometry(annexW, annexD),
      new THREE.MeshStandardMaterial({
        color: 0xdbe6f0,
        roughness: 0.85,
      }),
    );
    bathCeiling.rotation.x = Math.PI / 2;
    bathCeiling.position.set(annexCenterX, annexHeight, annexCenterZ);
    root.add(bathCeiling);

    // Warm ceiling light panels inside annex
    const annexLightPanelMat = new THREE.MeshBasicMaterial({ color: 0xfff4e0 });
    for (const lz of spec.panels) {
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 0.06, ANNEX_LIGHT_PANEL_DEPTH_M),
        annexLightPanelMat,
      );
      panel.position.set(annexCenterX, annexHeight - 0.03, lz);
      root.add(panel);
    }
    for (const { name, x, z, intensity, distance } of spec.lights) {
      const light = new THREE.PointLight(0xfff1dc, intensity, distance, 1.25);
      light.name = name;
      light.position.set(x, 3.45, z);
      for (const lz of spec.panels) hangPanelClearOf(light, 'z', lz, ANNEX_LIGHT_PANEL_DEPTH_M);
      root.add(light);
    }

    const bathWallTex = createBathroomWallTileTexture();
    const bathWallMat = new THREE.MeshStandardMaterial({
      map: bathWallTex,
      roughness: 0.45,
      metalness: 0.08,
    });
    const doorFrameMat = new THREE.MeshStandardMaterial({
      color: 0x263242,
      roughness: 0.5,
      metalness: 0.3,
    });

    // Annex North wall: z = -16.0, x ∈ [-38.44, -31.02] (its collider runs on to x = -31.0)
    const bathNorthWall = new THREE.Mesh(
      new THREE.BoxGeometry(annexW + 0.34 - ANNEX_END_WALL_INSET_M, annexHeight, 0.34),
      bathWallMat,
    );
    bathNorthWall.position.set(annexCenterX - 0.17 - ANNEX_END_WALL_INSET_M / 2, annexHeight / 2, annexMinZ - 0.17);
    root.add(bathNorthWall);
    interactables.registerOccluder(bathNorthWall);
    addBox(
      annexCenterX - 0.17,
      annexHeight / 2,
      annexMinZ - 0.17,
      (annexW + 0.34) / 2,
      annexHeight / 2,
      0.17,
    );

    // Annex South wall: z = -5.0, x ∈ [-38.44, -31.02] (its collider runs on to x = -31.0)
    const bathSouthWall = new THREE.Mesh(
      new THREE.BoxGeometry(annexW + 0.34 - ANNEX_END_WALL_INSET_M, annexHeight, 0.34),
      bathWallMat,
    );
    bathSouthWall.position.set(annexCenterX - 0.17 - ANNEX_END_WALL_INSET_M / 2, annexHeight / 2, annexMaxZ + 0.17);
    root.add(bathSouthWall);
    interactables.registerOccluder(bathSouthWall);
    addBox(
      annexCenterX - 0.17,
      annexHeight / 2,
      annexMaxZ + 0.17,
      (annexW + 0.34) / 2,
      annexHeight / 2,
      0.17,
    );

    // Annex West wall: x = -38.1, z ∈ [-16.0, -5.0]
    const bathWestWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, annexHeight, annexD + 0.34),
      bathWallMat,
    );
    bathWestWall.position.set(annexMinX - 0.17, annexHeight / 2, annexCenterZ);
    root.add(bathWestWall);
    interactables.registerOccluder(bathWestWall);
    addBox(
      annexMinX - 0.17,
      annexHeight / 2,
      annexCenterZ,
      0.17,
      annexHeight / 2,
      (annexD + 0.34) / 2,
    );

    // Annex East interior tile overlays on the annex side of x = -31.34
    const eastNorthLen = doorZMin - annexMinZ;
    const bathEastNorthTile = new THREE.Mesh(
      new THREE.PlaneGeometry(eastNorthLen, annexHeight),
      bathWallMat,
    );
    bathEastNorthTile.rotation.y = -Math.PI / 2;
    bathEastNorthTile.position.set(
      annexMaxX - 0.35,
      annexHeight / 2,
      (annexMinZ + doorZMin) / 2,
    );
    root.add(bathEastNorthTile);

    const eastSouthLen = annexMaxZ - doorZMax;
    const bathEastSouthTile = new THREE.Mesh(
      new THREE.PlaneGeometry(eastSouthLen, annexHeight),
      bathWallMat,
    );
    bathEastSouthTile.rotation.y = -Math.PI / 2;
    bathEastSouthTile.position.set(
      annexMaxX - 0.35,
      annexHeight / 2,
      (doorZMax + annexMaxZ) / 2,
    );
    root.add(bathEastSouthTile);

    const bathEastHeaderTile = new THREE.Mesh(
      new THREE.PlaneGeometry(doorZMax - doorZMin, annexHeight - 2.6),
      bathWallMat,
    );
    bathEastHeaderTile.rotation.y = -Math.PI / 2;
    bathEastHeaderTile.position.set(
      annexMaxX - 0.35,
      2.6 + (annexHeight - 2.6) / 2,
      doorCenterZ,
    );
    root.add(bathEastHeaderTile);

    // Door jamb trim posts & top frame around z ∈ [-11.4, -9.6], y ∈ [0, 2.6]
    for (const jz of [doorZMin + 0.04, doorZMax - 0.04]) {
      const jamb = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 2.62, 0.08),
        doorFrameMat,
      );
      jamb.position.set(annexMaxX - 0.17, 1.31, jz);
      root.add(jamb);
    }
    const topJamb = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.08, doorZMax - doorZMin + 0.06),
      doorFrameMat,
    );
    topJamb.position.set(annexMaxX - 0.17, 2.6, doorCenterZ);
    root.add(topJamb);

    // Interactive hinged Restroom Entrance Door (hinged at north jamb z = -11.34, swings inward -X)
    const restroomDoorPivot = new THREE.Group();
    restroomDoorPivot.name = `${entranceId}_pivot`;
    restroomDoorPivot.position.set(annexMaxX - 0.06, 0, doorZMin + 0.08);

    const restroomDoorMat = new THREE.MeshStandardMaterial({
      color: 0x2c4a63,
      roughness: 0.45,
      metalness: 0.2,
    });
    const brassHandleMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.25,
      metalness: 0.85,
    });

    const doorLeafWidth = doorZMax - doorZMin - 0.16; // 1.64m
    const restroomDoorPanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 2.52, doorLeafWidth),
      restroomDoorMat,
    );
    restroomDoorPanel.position.set(0, 1.26, doorLeafWidth / 2);
    restroomDoorPivot.add(restroomDoorPanel);

    for (const hx of [-0.055, 0.055]) {
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.04, 0.16),
        brassHandleMat,
      );
      handle.position.set(hx, 1.06, doorLeafWidth - 0.18);
      restroomDoorPivot.add(handle);
    }

    const doorPlaque = new THREE.Mesh(
      new THREE.BoxGeometry(0.015, 0.16, 0.42),
      brassHandleMat,
    );
    doorPlaque.position.set(0.036, 1.62, doorLeafWidth / 2);
    restroomDoorPivot.add(doorPlaque);

    root.add(restroomDoorPivot);
    interactables.register(entranceId, restroomDoorPivot);

    const restroomDoorCollider = addBox(
      annexMaxX - 0.06,
      1.26,
      doorCenterZ,
      0.1,
      1.26,
      (doorZMax - doorZMin) / 2,
    );
    doors.set(entranceId, {
      id: entranceId,
      pivot: restroomDoorPivot,
      collider: restroomDoorCollider,
      closedAngle: 0,
      openAngle: -Math.PI * 0.52,
      currentAngle: 0,
      isOpen: false,
      playerOpen: false,
      npcNear: false,
      guardInSwing: false,
      guardOpened: false,
      locked: false,
      outOfOrder: false,
      outer: true,
      clearSeconds: 0,
      playerWasOut: false,
    });

    // Flush "RESTROOM" sign on interior face of West exterior wall (x = -31.0)
    const restroomSignTex = createZoneSignTexture(
      'RESTROOM',
      '#0b1d2a',
      '#00e5ff',
      '#e0fbff',
      'bold 56px monospace',
    );
    const restroomSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.52 * (spec.signWidth / 2.1), spec.signWidth),
      [
        new THREE.MeshBasicMaterial({ map: restroomSignTex }), // +X facing West Arcade Wing
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
      ],
    );
    restroomSign.name = `${spec.annex}_restroom_sign`;
    restroomSign.position.set(annexMaxX + 0.05, 3.05, doorCenterZ);
    root.add(restroomSign);

    // Vanity counter with sinks & mirror along East interior annex wall, 0.6 m past the sinks at each end
    const vanityZ = (spec.sinks[0] + spec.sinks[spec.sinks.length - 1]) / 2;
    const vanityLen = Math.abs(spec.sinks[spec.sinks.length - 1] - spec.sinks[0]) + 1.2;
    const counterMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d5e,
      roughness: 0.35,
      metalness: 0.15,
    });
    const porcelainMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8fc,
      roughness: 0.2,
      metalness: 0.05,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd8e0ea,
      roughness: 0.18,
      metalness: 0.9,
    });

    const sinkCounter = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.86, vanityLen),
      counterMat,
    );
    sinkCounter.position.set(annexMaxX - 0.72, 0.43, vanityZ);
    root.add(sinkCounter);
    interactables.registerOccluder(sinkCounter);
    addBox(annexMaxX - 0.72, 0.45, vanityZ, 0.36, 0.45, vanityLen / 2 + 0.02);

    for (const sz of spec.sinks) {
      const basin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.15, 0.06, 16),
        porcelainMat,
      );
      basin.position.set(annexMaxX - 0.72, 0.87, sz);
      root.add(basin);

      const faucet = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.04),
        chromeMat,
      );
      faucet.position.set(annexMaxX - 0.48, 0.94, sz);
      root.add(faucet);
    }

    const mirrorFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 1.1, vanityLen - 0.2),
      chromeMat,
    );
    mirrorFrame.position.set(annexMaxX - 0.39, 1.62, vanityZ);
    root.add(mirrorFrame);

    const mirrorGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(vanityLen - 0.34, 0.98),
      new THREE.MeshStandardMaterial({
        color: 0xcfe8f7,
        roughness: 0.06,
        metalness: 0.94,
        emissive: 0x162a38,
        emissiveIntensity: 0.35,
      }),
    );
    mirrorGlass.rotation.y = -Math.PI / 2;
    mirrorGlass.position.set(annexMaxX - 0.425, 1.62, vanityZ);
    root.add(mirrorGlass);

    const vanityLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, vanityLen - 0.4),
      new THREE.MeshBasicMaterial({ color: 0xfff5e4 }),
    );
    vanityLight.position.set(annexMaxX - 0.42, 2.3, vanityZ);
    root.add(vanityLight);
  }

  private static buildBar(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interactables: InteractableManager,
    arcadeExteriorMat: THREE.Material,
    goldMat: THREE.Material,
  ): void {
    // 3. South-West Wing: "The Token Tap" Expanded Sit-Down Bar (x ∈ [-31, -15], z ∈ [2, 23])
    // ------------------------------------------------------------------------
    const barFloorTex = createBarWoodFloorTexture();
    const barFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(15.95, 20.95),
      new THREE.MeshStandardMaterial({
        map: barFloorTex,
        roughness: 0.65,
        metalness: 0.08,
      }),
    );
    barFloor.rotation.x = -Math.PI / 2;
    barFloor.position.set(-23.0, 0.007, 12.5);
    scene.add(barFloor);

    const barWallMat = new THREE.MeshStandardMaterial({
      color: 0x3b2316,
      roughness: 0.72,
      metalness: 0.08,
    });
    const amberGlowMat = new THREE.MeshBasicMaterial({ color: 0xffa630 });

    // Bar North wall (z = 2.0): West segment x ∈ [-31, -20] (len 11m), archway x ∈ [-20, -16], East stub x ∈ [-16, -15] (len 1m)
    const barNorthWest = new THREE.Mesh(
      new THREE.BoxGeometry(11.0, ROOM_HEIGHT, 0.34),
      [
        barWallMat,
        barWallMat,
        barWallMat,
        barWallMat,
        barWallMat,
        arcadeExteriorMat,
      ],
    );
    barNorthWest.position.set(-25.5, ROOM_HEIGHT / 2, 2.0);
    scene.add(barNorthWest);
    interactables.registerOccluder(barNorthWest);
    physics.addStaticBox(-25.5, ROOM_HEIGHT / 2, 2.0, 5.5, ROOM_HEIGHT / 2, 0.17);

    const barNorthEastStub = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, ROOM_HEIGHT, 0.34),
      [
        barWallMat,
        barWallMat,
        barWallMat,
        barWallMat,
        barWallMat,
        arcadeExteriorMat,
      ],
    );
    barNorthEastStub.position.set(-15.5, ROOM_HEIGHT / 2, 2.0);
    scene.add(barNorthEastStub);
    interactables.registerOccluder(barNorthEastStub);
    physics.addStaticBox(-15.5, ROOM_HEIGHT / 2, 2.0, 0.5, ROOM_HEIGHT / 2, 0.17);

    const barNorthArchHeader = new THREE.Mesh(
      new THREE.BoxGeometry(4.0, ROOM_HEIGHT - 3.3, 0.38),
      barWallMat,
    );
    barNorthArchHeader.position.set(-18.0, 3.3 + (ROOM_HEIGHT - 3.3) / 2, 2.0);
    scene.add(barNorthArchHeader);
    interactables.registerOccluder(barNorthArchHeader);

    // Bar East partition wall (x = -15.0) with wide glowing archway z ∈ [10.0, 14.0]
    // North segment: z ∈ [2.0, 10.0] (length 8.0m)
    const barEastNorth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 8.0),
      barWallMat,
    );
    barEastNorth.position.set(-15.0, ROOM_HEIGHT / 2, 6.0);
    scene.add(barEastNorth);
    interactables.registerOccluder(barEastNorth);
    physics.addStaticBox(-15.0, ROOM_HEIGHT / 2, 6.0, 0.18, ROOM_HEIGHT / 2, 4.0);

    // South segment: z ∈ [14.0, 23.0] (length 9.0m)
    const barEastSouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 9.0),
      barWallMat,
    );
    barEastSouth.position.set(-15.0, ROOM_HEIGHT / 2, 18.5);
    scene.add(barEastSouth);
    interactables.registerOccluder(barEastSouth);
    physics.addStaticBox(-15.0, ROOM_HEIGHT / 2, 18.5, 0.18, ROOM_HEIGHT / 2, 4.5);

    // Overhead Bar East Archway lintel: z ∈ [10.0, 14.0], y ∈ [3.3, 5.0]
    const barArchHeader = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, ROOM_HEIGHT - 3.3, 4.0),
      barWallMat,
    );
    barArchHeader.position.set(-15.0, 3.3 + (ROOM_HEIGHT - 3.3) / 2, 12.0);
    scene.add(barArchHeader);
    interactables.registerOccluder(barArchHeader);

    for (const pz of [10.0, 14.0]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 3.35, 0.18),
        goldMat,
      );
      pillar.position.set(-15.0, 1.675, pz);
      scene.add(pillar);
      interactables.registerOccluder(pillar);

      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 3.25, 0.04),
        amberGlowMat,
      );
      strip.position.set(-15.0, 1.675, pz + (pz < 12.0 ? 0.1 : -0.1));
      scene.add(strip);
    }

    // Glowing "THE TOKEN TAP" sign protruding cleanly outside the lintel at x = -15.0
    const barSignTex = createZoneSignTexture(
      'THE TOKEN TAP',
      '#211108',
      '#ffa630',
      '#ffe5a3',
      'bold 48px serif',
    );
    const barSignBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.78, 3.4),
      [
        new THREE.MeshBasicMaterial({ map: barSignTex }),
        new THREE.MeshBasicMaterial({ map: barSignTex }),
        goldMat,
        goldMat,
        goldMat,
        goldMat,
      ],
    );
    barSignBox.position.set(-15.0, 4.0, 12.0);
    scene.add(barSignBox);

    // Backlit bottle shelves mounted on the West Bar wall (x = -30.82, z = 12.0)
    const backBarShelf = new THREE.Group();
    const shelfBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 2.0, 5.2),
      barWallMat,
    );
    shelfBack.position.set(0, 1.9, 0);
    backBarShelf.add(shelfBack);

    const shelfGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(5.0, 1.75),
      new THREE.MeshBasicMaterial({ color: 0x5c3012 }),
    );
    shelfGlow.rotation.y = Math.PI / 2;
    shelfGlow.position.set(0.065, 1.9, 0);
    backBarShelf.add(shelfGlow);

    const bottleColors = [0x2ec4b6, 0xff9f1c, 0xe71d36, 0x8ac926, 0x9b5de5];
    for (let row = 0; row < 3; row++) {
      const sy = 1.25 + row * 0.54;
      const plank = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.05, 5.1),
        barWallMat,
      );
      plank.position.set(0.16, sy, 0);
      backBarShelf.add(plank);

      for (let b = 0; b < 10; b++) {
        const bottle = new THREE.Mesh(
          new THREE.CylinderGeometry(0.04, 0.045, 0.24, 8),
          new THREE.MeshStandardMaterial({
            color: bottleColors[(row * 3 + b) % bottleColors.length],
            roughness: 0.22,
            metalness: 0.15,
          }),
        );
        bottle.position.set(0.18, sy + 0.15, -2.0 + b * 0.44);
        backBarShelf.add(bottle);
      }
    }
    backBarShelf.position.set(-30.82, 0, 12.0);
    scene.add(backBarShelf);

    // Neon Drink Menu Board above the back-bar shelves
    const menuSignTex = createZoneSignTexture(
      'ESPRESSO • SODA • COLD BREW • MILKSHAKE',
      '#1a0d06',
      '#ffa630',
      '#fff0c2',
      'bold 22px monospace',
    );
    const menuBoard = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.72, 4.4),
      [
        new THREE.MeshBasicMaterial({ map: menuSignTex }),
        barWallMat,
        goldMat,
        goldMat,
        goldMat,
        goldMat,
      ],
    );
    menuBoard.position.set(-30.78, 3.45, 12.0);
    scene.add(menuBoard);
  }

  private static buildLighting(scene: THREE.Scene): void {
    // Broad hemisphere ambient fill so all 6 zones read crisply
    const hemi = new THREE.HemisphereLight(0x9cb6ff, 0x251a3a, 0.95);
    scene.add(hemi);

    // Zone 1: North Grand Lobby lighting
    const lobbyCenterLight = new THREE.PointLight(0xdceeff, 18, 28, 1.25);
    lobbyCenterLight.position.set(-1.0, 4.3, -18.0);
    scene.add(lobbyCenterLight);

    const managerBoothLight = new THREE.PointLight(0xffe199, 14, 18, 1.3);
    managerBoothLight.position.set(-9.5, 3.8, -15.0);
    scene.add(managerBoothLight);

    // Zone 2: Central Retro Arcade Hall neon pools
    const hallNWLight = new THREE.PointLight(0xc77dff, 18, 26, 1.3);
    hallNWLight.position.set(-8.0, 4.2, -6.0);
    scene.add(hallNWLight);

    const hallNELight = new THREE.PointLight(0x00e5ff, 18, 26, 1.3);
    hallNELight.position.set(4.0, 4.2, -6.0);
    scene.add(hallNELight);

    const hallCenterLight = new THREE.PointLight(0xff4da6, 16, 26, 1.3);
    hallCenterLight.position.set(-1.0, 4.2, 2.0);
    scene.add(hallCenterLight);

    const hallSouthLight = new THREE.PointLight(0x00ffaa, 16, 26, 1.3);
    hallSouthLight.position.set(0.0, 4.2, 11.5);
    scene.add(hallSouthLight);

    // Zone 3: South Arcade Lounge / Snack Alcove
    const southLoungeLight = new THREE.PointLight(0xffd166, 14, 24, 1.3);
    southLoungeLight.position.set(-1.0, 4.1, 18.5);
    scene.add(southLoungeLight);

    // Zone 4: Reclaimed West Arcade Wing (each restroom annex builds its own lights)
    const westWingNorthLight = new THREE.PointLight(0x00e5ff, 18, 24, 1.25);
    westWingNorthLight.position.set(-23.0, 4.2, -16.0);
    hangPanelClearOf(westWingNorthLight, 'x', WEST_WING_TRUSS.x, WEST_WING_TRUSS.w);
    scene.add(westWingNorthLight);

    const westWingSouthLight = new THREE.PointLight(0xff4da6, 18, 24, 1.25);
    westWingSouthLight.position.set(-23.0, 4.2, -5.0);
    hangPanelClearOf(westWingSouthLight, 'x', WEST_WING_TRUSS.x, WEST_WING_TRUSS.w);
    scene.add(westWingSouthLight);

    // Zone 5: South-West Wing — The Token Tap Bar warm amber glow
    const barMainLight = new THREE.PointLight(0xffa94d, 18, 24, 1.25);
    barMainLight.position.set(-23.0, 4.0, 12.0);
    scene.add(barMainLight);

    const barCounterLight = new THREE.PointLight(0xff7b29, 12, 16, 1.35);
    barCounterLight.position.set(-27.5, 3.2, 12.0);
    scene.add(barCounterLight);

    const barBoothLight = new THREE.PointLight(0xffb866, 12, 18, 1.3);
    barBoothLight.position.set(-22.5, 3.6, 19.5);
    scene.add(barBoothLight);

    // Zone 6: East Corridor and food court. Keep the middle floor light count fixed.
    const eastCorridorLight = new THREE.PointLight(0xffb84d, 12, 14, 1.3);
    eastCorridorLight.position.set(15.0, 3.8, 0.0);
    scene.add(eastCorridorLight);

    const loungeNorthLight = new THREE.PointLight(0xffb84d, 18, 24, 1.25);
    loungeNorthLight.position.set(23.0, 4.2, -13.5);
    scene.add(loungeNorthLight);

    const loungeMidNorthLight = new THREE.PointLight(0xffd166, 16, 22, 1.25);
    loungeMidNorthLight.position.set(24.0, 4.2, -4.5);
    // Its emergency panel hangs over the middle aisle, clear of the booths' lamps.
    scene.add(loungeMidNorthLight);

    const loungeMidSouthLight = new THREE.PointLight(0xffaa44, 18, 24, 1.25);
    loungeMidSouthLight.position.set(23.0, 4.2, 5.5);
    scene.add(loungeMidSouthLight);

    const loungeSouthLight = new THREE.PointLight(0xff3355, 16, 24, 1.25);
    loungeSouthLight.position.set(25.0, 4.0, 15.5);
    scene.add(loungeSouthLight);

    const y = FLOOR_Y[1] + 4.2;
    declareLights(scene, 1, [
      { name: 'casino_north', x: 23, y, z: -13.5, color: 0xffb84d, intensity: 18, distance: 24 },
      { name: 'casino_mid_north', x: 24, y, z: -4.5, color: 0xffd166, intensity: 16, distance: 22,
        panel: { x: 26, z: -4.5 } },
      { name: 'casino_mid_south', x: 23, y, z: 5.5, color: 0xffaa44, intensity: 18, distance: 24 },
      { name: 'casino_south', x: 25, y, z: 15.5, color: 0xff3355, intensity: 16, distance: 24 },
      { name: 'casino_west', x: 18, y, z: 0, color: 0xffd166, intensity: 13, distance: 17 },
    ]);
  }

  private static async populateStalls(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interactables: InteractableManager,
    doors: Map<DoorInteractableId, InteractiveDoorEntry>,
    assets: AssetRegistry,
    spec: RestroomAnnexSpec,
  ) {
    const { root, addBox } = annexFrame(scene, physics, spec.annex);
    // The stall asset faces +Z and is turned to face +X, so its local z adds to the anchor x.
    const { halfWidth, partitionZ, partitionHalf, doorZ, doorHalf, toiletZ, toiletHalf } = STALL_LOCAL;
    for (const [i, k] of spec.stallKs.entries()) {
      const sz = STALL_ZS[k];
      const stall = await assets.instantiate('bathroom_stall');
      stall.position.set(STALL_ANCHOR_X, 0, sz);
      stall.rotation.y = Math.PI / 2; // faces East (+X) into the annex corridor
      root.add(stall);

      // Side partition colliders so the player can walk INSIDE each stall when open
      for (const side of [-1, 1]) {
        addBox(STALL_ANCHOR_X + partitionZ, partitionHalf.up, sz + side * halfWidth,
          partitionHalf.along, partitionHalf.up, partitionHalf.across);
      }
      // Toilet collider near the West back wall of the stall
      addBox(STALL_ANCHOR_X + toiletZ, toiletHalf.up, sz, toiletHalf.along, toiletHalf.up, toiletHalf.across);

      // Register stall side walls as raycast occluders
      interactables.registerOccluder(stall);

      const doorId = spec.stallDoorId(i);
      const doorPivot =
        stall.getObjectByName('stall_door_pivot') ??
        (() => {
          let found: THREE.Object3D | null = null;
          stall.traverse((obj) => {
            if (!found && obj.userData?.stallDoorPivot === true) {
              found = obj;
            }
          });
          return found;
        })();

      if (doorPivot) {
        interactables.register(doorId, doorPivot);
        const doorCollider = addBox(
          STALL_ANCHOR_X + doorZ,
          doorHalf.up,
          sz,
          doorHalf.along,
          doorHalf.up,
          doorHalf.across,
        );
        registerStallDoor(doors, doorId, doorPivot, doorCollider);
      }
    }

  }

  private static registerTableSeats<
    T extends BlackjackSeatId | RouletteSeatId | BaccaratSeatId | DiceSeatId,
  >(
    table: THREE.Object3D,
    seatIds: readonly T[],
    fallbackPositions: readonly Array<{ x: number; z: number }>[number][],
    interactables: InteractableManager,
  ): THREE.Object3D[] {
    return seatIds.map((seatId, idx) => {
      let seatObj: THREE.Object3D | null = table.getObjectByName(seatId.replace('blackjack_1_', 'blackjack_')) ?? null;
      if (!seatObj) {
        table.traverse((child) => {
          if (!seatObj && child.userData?.seatIndex === idx) {
            seatObj = child;
          }
        });
      }
      if (!seatObj) {
        // Fallback transparent seat hitbox if a custom GLB lacks seat markers
        const fallback = new THREE.Mesh(
          new THREE.BoxGeometry(0.72, 1.15, 0.92),
          new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false,
            colorWrite: false,
          }),
        );
        fallback.name = seatId;
        fallback.userData.seatIndex = idx;
        fallback.position.set(
          fallbackPositions[idx]?.x ?? 0,
          0.62,
          fallbackPositions[idx]?.z ?? 0.96,
        );
        table.add(fallback);
        seatObj = fallback;
      }
      interactables.register(seatId, seatObj);
      return seatObj;
    });
  }

  private static async populateArcade(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    assets: AssetRegistry,
    interactables: InteractableManager,
    quotaBoard: QuotaBoard,
    doors: Map<DoorInteractableId, InteractiveDoorEntry>,
    tvPortrait: TvPortraitRenderer | null = null,
  ): Promise<PopulateResult> {
    const liveScreenTargets = new Map<
      MachineSlotInteractableId | SlotInteractableId,
      THREE.Object3D
    >();
    const cabinetAnchors: CabinetAnchor[] = [];

    // ========================================================================
    // 1. North Grand Lobby (x ∈ [-15, 13], z ∈ [-23, -13])
    //    3-Sided Enclosed Manager Booth, the Lost & Found bin beside it, and the Prize Counter
    // ========================================================================
    const boothBaseMat = new THREE.MeshStandardMaterial({
      color: 0x1d223b,
      roughness: 0.55,
      metalness: 0.25,
    });
    const boothTopMat = new THREE.MeshStandardMaterial({
      color: 0x2e3556,
      roughness: 0.28,
      metalness: 0.4,
    });
    const boothNeonCyan = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const boothNeonPink = new THREE.MeshBasicMaterial({ color: 0xff2a9d });

    const {
      minX: mbMinX,
      maxX: mbMaxX,
      minZ: mbMinZ,
      managerX,
      managerZ,
    } = MANAGER_BOOTH_BOUNDS;
    const mbCenterX = (mbMinX + mbMaxX) / 2; // -8.1
    const rearZ = MANAGER_BOOTH_BOUNDS.maxZ;
    const mbCenterZ = (mbMinZ + rearZ) / 2;
    const mbWidth = mbMaxX - mbMinX; // 3.8
    const mbDepth = rearZ - mbMinZ;
    const counterH = 1.06;
    const counterT = 0.36;

    const addManagerCounterWall = (
      x: number,
      z: number,
      w: number,
      d: number,
      neonMat: THREE.Material,
    ): void => {
      const wallGroup = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, counterH, d),
        boothBaseMat,
      );
      body.position.y = counterH / 2;
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.06, 0.08, d + 0.06),
        boothTopMat,
      );
      top.position.y = counterH + 0.04;
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.04, 0.05, d + 0.04),
        neonMat,
      );
      trim.position.y = counterH - 0.14;
      wallGroup.add(body, top, trim);
      wallGroup.position.set(x, 0, z);
      scene.add(wallGroup);
      interactables.registerOccluder(wallGroup);
      physics.addStaticBox(x, counterH / 2, z, w / 2, counterH / 2, d / 2);
    };

    // The lobby divider closes the back.
    addManagerCounterWall(mbCenterX, mbMinZ, mbWidth + counterT, counterT, boothNeonCyan);
    addManagerCounterWall(mbMinX, mbCenterZ, counterT, mbDepth, boothNeonPink);
    addManagerCounterWall(mbMaxX, mbCenterZ, counterT, mbDepth, boothNeonPink);

    // Job Board on the lobby divider's north face behind the manager, centred
    // on him, bottom edge 2.0 m so his body never blocks the aim from the counter.
    const jobBoardFace = new JobBoardFace();
    const board = jobBoardFace.object;
    const boardY = 2.0 + JOB_BOARD_SIZE.height / 2;
    const boardZ = rearZ - JOB_BOARD_SIZE.depth / 2;
    board.position.set(managerX, boardY, boardZ);
    board.rotation.y = Math.PI; // face the customers (-Z)
    scene.add(board);
    interactables.registerOccluder(board);
    interactables.register('job_board', board);
    physics.addStaticBox(managerX, boardY, boardZ,
      JOB_BOARD_SIZE.width / 2, JOB_BOARD_SIZE.height / 2, JOB_BOARD_SIZE.depth / 2);

    // The staff rooms, and the tools' home spots in them.
    const toolSpots = new ToolSpotItems();
    registerHingedDoor(doors, buildMaintenanceRoom(scene, physics, interactables, toolSpots));
    registerHingedDoor(doors, buildEmployeeRoom(scene, physics, interactables));
    const securityRoom = buildSecurityRoom(scene, physics, interactables, toolSpots);
    registerHingedDoor(doors, securityRoom.door);
    const staffWing = buildStaffWing(scene, physics, interactables);
    for (const door of staffWing.doors) registerHingedDoor(doors, door);
    const securityCameras = new SecurityCameras(scene, interactables);

    const managerNpc = await assets.instantiate('manager_npc');
    managerNpc.position.set(managerX, 0, managerZ);
    managerNpc.rotation.y = Math.PI;
    scene.add(managerNpc);
    physics.addStaticBox(managerX, 0.9, managerZ, 0.3, 0.9, 0.3);
    interactables.register('manager', managerNpc);

    // The Lost & Found bin beside the booth, and the Prize Counter / Team Upgrade
    // Station kiosk in the lobby's West corner.
    buildLostAndFound(scene, physics, interactables);
    const prize = PRIZE_COUNTER_PLACEMENT;
    const prizeTerminal = await assets.instantiate('prize_terminal');
    prizeTerminal.position.set(prize.x, 0, prize.z);
    prizeTerminal.rotation.y = prize.rotY;
    scene.add(prizeTerminal);
    interactables.registerOccluder(prizeTerminal);
    physics.addStaticBox(prize.x, 0.81, prize.z, 0.45, 0.81, 0.36); // the 1.62 m kiosk
    interactables.register('prize_counter', prizeTerminal);

    // Overhead Quota Board mounted above the Lobby-to-Hall neon archway, facing North toward spawn
    quotaBoard.mesh.position.set(-1.0, 4.05, -13.28);
    quotaBoard.mesh.rotation.y = Math.PI;
    scene.add(quotaBoard.mesh);

    // ========================================================================
    // 2. Dense 50-Cabinet Arcade Floor (Central Hall + Reclaimed West Wing)
    //    50 Playable Cabinet Slots (cabinet_0..49), two of each game and a third of two + 4 Decorative Out-of-Order
    // ========================================================================
    const slotTransforms: MachineSlotTransform[] = [
      // Island 1 (Central Hall NW, spine x = -8.0, z ∈ [-9.6, -2.4]): 8 slots
      { x: -8.55, z: -8.7, rotY: -Math.PI / 2 },
      { x: -8.55, z: -6.9, rotY: -Math.PI / 2 },
      { x: -8.55, z: -5.1, rotY: -Math.PI / 2 },
      { x: -8.55, z: -3.3, rotY: -Math.PI / 2 },
      { x: -7.45, z: -8.7, rotY: Math.PI / 2 },
      { x: -7.45, z: -6.9, rotY: Math.PI / 2 },
      { x: -7.45, z: -5.1, rotY: Math.PI / 2 },
      { x: -7.45, z: -3.3, rotY: Math.PI / 2 },
      // Island 2 (Central Hall NE, spine x = 4.0, z ∈ [-9.6, -2.4]): 8 slots
      { x: 3.45, z: -8.7, rotY: -Math.PI / 2 },
      { x: 3.45, z: -6.9, rotY: -Math.PI / 2 },
      { x: 3.45, z: -5.1, rotY: -Math.PI / 2 },
      { x: 3.45, z: -3.3, rotY: -Math.PI / 2 },
      { x: 4.55, z: -8.7, rotY: Math.PI / 2 },
      { x: 4.55, z: -6.9, rotY: Math.PI / 2 },
      { x: 4.55, z: -5.1, rotY: Math.PI / 2 },
      { x: 4.55, z: -3.3, rotY: Math.PI / 2 },
      // Island 3 (Central Hall SW, spine z = 5.5, x ∈ [-8.8, -2.0]): 4 playable North-facing slots
      { x: -8.0, z: 4.95, rotY: Math.PI },
      { x: -6.2, z: 4.95, rotY: Math.PI },
      { x: -4.4, z: 4.95, rotY: Math.PI },
      { x: -2.6, z: 4.95, rotY: Math.PI },
      // Island 4 (Central Hall SE, spine z = 5.5, x ∈ [2.0, 8.8]): 4 playable North-facing slots
      { x: 2.6, z: 4.95, rotY: Math.PI },
      { x: 4.4, z: 4.95, rotY: Math.PI },
      { x: 6.2, z: 4.95, rotY: Math.PI },
      { x: 8.0, z: 4.95, rotY: Math.PI },
      // Central Hall East Wall Bank (x = 12.1, facing West): 4 slots
      { x: 12.1, z: -10.0, rotY: -Math.PI / 2 },
      { x: 12.1, z: -8.2, rotY: -Math.PI / 2 },
      { x: 12.1, z: 6.4, rotY: -Math.PI / 2 },
      { x: 12.1, z: 8.2, rotY: -Math.PI / 2 },
      // Island 5 (Reclaimed West Arcade Wing North, spine x = -23.0, z ∈ [-18.6, -13.4]): 6 slots
      { x: -23.55, z: -17.8, rotY: -Math.PI / 2 },
      { x: -23.55, z: -16.0, rotY: -Math.PI / 2 },
      { x: -23.55, z: -14.2, rotY: -Math.PI / 2 },
      { x: -22.45, z: -17.8, rotY: Math.PI / 2 },
      { x: -22.45, z: -16.0, rotY: Math.PI / 2 },
      { x: -22.45, z: -14.2, rotY: Math.PI / 2 },
      // Island 6 (Reclaimed West Arcade Wing South, spine x = -23.0, z ∈ [-7.8, -2.6]): 6 slots
      { x: -23.55, z: -7.0, rotY: -Math.PI / 2 },
      { x: -23.55, z: -5.2, rotY: -Math.PI / 2 },
      { x: -23.55, z: -3.4, rotY: -Math.PI / 2 },
      { x: -22.45, z: -7.0, rotY: Math.PI / 2 },
      { x: -22.45, z: -5.2, rotY: Math.PI / 2 },
      { x: -22.45, z: -3.4, rotY: Math.PI / 2 },
      // South Hall rows, 3 + 3 either side of the restroom doorway, facing North into the hall
      { x: -7.3, z: 14.5, rotY: Math.PI },
      { x: -5.5, z: 14.5, rotY: Math.PI },
      { x: -3.7, z: 14.5, rotY: Math.PI },
      { x: 2.7, z: 14.5, rotY: Math.PI },
      { x: 4.5, z: 14.5, rotY: Math.PI },
      { x: 6.3, z: 14.5, rotY: Math.PI },
      // Behind the West row across its spine, facing South into the snack lounge
      { x: -6.4, z: 15.66, rotY: 0 },
      { x: -4.6, z: 15.66, rotY: 0 },
      // And behind the East row
      { x: 3.6, z: 15.66, rotY: 0 },
      { x: 5.4, z: 15.66, rotY: 0 },
    ];

    const defaultMachines: MachineId[] = [...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS.slice(0, EXTRA_CABINET_SLOTS)];

    const machineSlots: MachineSlotTransform[] = slotTransforms.map(
      ({ x, z, rotY }) => ({ x, z, rotY }),
    );

    const placedCabinets: PlacedCabinet[] = [];
    const recordPlates = new CabinetRecordPlates(machineSlots.length);
    const cabinetStatus = new CabinetStatusOverlays(machineSlots.length);

    for (let slotIdx = 0; slotIdx < machineSlots.length; slotIdx++) {
      const slot = machineSlots[slotIdx];
      const machineId = defaultMachines[slotIdx % defaultMachines.length];
      const slotId = `cabinet_${slotIdx}` as MachineSlotInteractableId;
      const cab = await assets.instantiate(MACHINE_ASSET_ID[machineId]);
      cab.position.set(slot.x, 0, slot.z);
      cab.rotation.y = slot.rotY;
      scene.add(cab);
      recordPlates.attach(slotIdx, cab);
      cabinetStatus.attach(slotIdx, cab);

      const isSideFacing = Math.abs(Math.sin(slot.rotY)) > 0.5;
      physics.addStaticBox(
        slot.x,
        1.0,
        slot.z,
        isSideFacing ? 0.5 : 0.52,
        1.0,
        isSideFacing ? 0.52 : 0.5,
      );

      interactables.registerMachineSlot(slotId, machineId, cab);
      liveScreenTargets.set(slotId, cab);
      placedCabinets.push({ slotId, machineId, object: cab });
      cabinetAnchors.push(createCabinetAnchor(slotId, machineId, slot));
    }

    // Glowing divider spines inside the 6 back-to-back arcade islands and the South Hall rows
    const spineMat = new THREE.MeshStandardMaterial({
      color: 0x16192c,
      roughness: 0.6,
      metalness: 0.3,
    });
    const spineNeonCyan = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const spineNeonPink = new THREE.MeshBasicMaterial({ color: 0xff2a9d });

    const addIslandSpine = (
      x: number,
      z: number,
      w: number,
      d: number,
      neonMat: THREE.Material,
    ): void => {
      const spine = new THREE.Mesh(
        new THREE.BoxGeometry(w, 2.25, d),
        spineMat,
      );
      spine.position.set(x, 1.125, z);
      scene.add(spine);
      interactables.registerOccluder(spine);
      physics.addStaticBox(x, 1.125, z, w / 2, 1.125, d / 2);

      const topBar = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.04, 0.08, d + 0.04),
        neonMat,
      );
      topBar.position.set(x, 2.28, z);
      scene.add(topBar);
    };

    // Central Hall Islands 1-4
    addIslandSpine(-8.0, -6.0, 0.14, 7.2, spineNeonCyan);
    addIslandSpine(4.0, -6.0, 0.14, 7.2, spineNeonPink);
    addIslandSpine(-5.4, 5.5, 6.8, 0.14, spineNeonCyan);
    addIslandSpine(5.4, 5.5, 6.8, 0.14, spineNeonPink);
    // Reclaimed West Wing Islands 5-6
    addIslandSpine(-23.0, -16.0, 0.14, 5.2, spineNeonCyan);
    addIslandSpine(-23.0, -5.2, 0.14, 5.2, spineNeonPink);
    // South Hall rows
    for (const { x, z, w, d } of [SOUTH_HALL_SPINE, SOUTH_HALL_EAST_SPINE]) addIslandSpine(x, z, w, d, spineNeonPink);

    // 4 decorative Out-of-Order filler cabinets (out_of_order_0..3) on South faces of Islands 3 & 4
    const oooPlacements: Array<{ x: number; z: number; rotY: number }> = [
      { x: -6.8, z: 6.05, rotY: 0 },
      { x: -4.0, z: 6.05, rotY: 0 },
      { x: 4.0, z: 6.05, rotY: 0 },
      { x: 6.8, z: 6.05, rotY: 0 },
    ];

    for (let oooIdx = 0; oooIdx < oooPlacements.length; oooIdx++) {
      const p = oooPlacements[oooIdx];
      const cab = await assets.instantiate('out_of_order_cabinet');
      cab.position.set(p.x, 0, p.z);
      cab.rotation.y = p.rotY;
      scene.add(cab);

      const isSideFacing = Math.abs(Math.sin(p.rotY)) > 0.5;
      physics.addStaticBox(
        p.x,
        1.0,
        p.z,
        isSideFacing ? 0.5 : 0.52,
        1.0,
        isSideFacing ? 0.52 : 0.5,
      );
      interactables.register(`out_of_order_${oooIdx}` as OutOfOrderId, cab);
    }

    // 10 Architectural Neon Pillars across Lobby, West Wing, Central Hall & South Lounge
    // (V3C2: the lobby's east pillar made way for the security room door;
    // V4E: the west wing's north-east one for the staff wing's).
    const pillarPositions: Array<[number, number]> = [
      // Lobby (1)
      [-13.2, -17.5],
      // Reclaimed West Arcade Wing (3)
      [-26.2, -21.2],
      [-26.2, 0.8],
      [-19.8, 0.8],
      // Central Hall (4)
      [-13.2, -9.2],
      [11.2, -11.8],
      [-13.2, 8.8],
      [11.2, 11.8],
      // South Lounge (2)
      [-13.2, 16.5],
      [11.2, 14.2],
    ];
    for (const [px, pz] of pillarPositions) {
      const pillar = await assets.instantiate('neon_pillar');
      pillar.position.set(px, 0, pz);
      scene.add(pillar);
      interactables.registerOccluder(pillar);
      physics.addStaticBox(px, ROOM_HEIGHT / 2, pz, 0.32, ROOM_HEIGHT / 2, 0.32);
    }

    // 12 arcade TV screens: 5 ceiling-hung pairs and 2 wall arms showing live
    // info cards and the WANTED poster. One static box per screen over its
    // bezel (axis-aligned, tilt ignored); poles and arms sit above head height.
    const tvManager = new ArcadeTvManager(tvPortrait);
    for (const mount of ARCADE_TV_MOUNTS) {
      const group = tvManager.addMount(mount);
      scene.add(group);
      interactables.registerOccluder(group);
      for (const screen of tvMountScreens(mount)) {
        const sideways = Math.abs(Math.sin(screen.rotY)) > 0.5;
        const halfW = TV_BEZEL_WIDTH / 2;
        const halfD = TV_BEZEL.depth / 2;
        physics.addStaticBox(
          screen.x, screen.y, screen.z,
          sideways ? halfD : halfW, TV_BEZEL_HEIGHT / 2, sideways ? halfW : halfD,
        );
      }
    }

    // Overhead ceiling light beams / trusses spanning Central Hall & West Wing
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x181c34,
      roughness: 0.7,
      metalness: 0.4,
    });
    const ceilingTrussSpecs: Array<{
      x: number;
      z: number;
      w: number;
      d: number;
      glowMat: THREE.Material;
    }> = [
      { x: -1.0, z: -9.2, w: 24.4, d: 0.24, glowMat: spineNeonCyan },
      { x: -1.0, z: 8.8, w: 24.4, d: 0.24, glowMat: spineNeonPink },
      { ...WEST_WING_TRUSS, glowMat: spineNeonCyan },
    ];
    for (const tr of ceilingTrussSpecs) {
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(tr.w, 0.22, tr.d),
        trussMat,
      );
      beam.position.set(tr.x, ROOM_HEIGHT - 0.14, tr.z);
      scene.add(beam);

      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(tr.w * 0.96, 0.05, tr.d * 0.6),
        tr.glowMat,
      );
      strip.position.set(tr.x, ROOM_HEIGHT - 0.27, tr.z);
      scene.add(strip);
    }

    // The food court vending bank
    const vendingMachines = await buildVendingMachines(scene, physics, interactables, assets);

    // 2 Waiting Benches (North Grand Lobby East & West Wing)
    for (const [i, bp] of WAITING_BENCHES.entries()) {
      const bench = await assets.instantiate('arcade_bench');
      bench.name = `waiting_bench_${i}`;
      bench.position.set(bp.x, 0, bp.z);
      bench.rotation.y = bp.yaw;
      scene.add(bench);
      interactables.registerOccluder(bench);
      physics.addStaticBox(bp.x, 0.42, bp.z, 1.02, 0.42, 0.34);
    }

    // ========================================================================
    // 2B. South Arcade Lounge / Snack Alcove (x ∈ [-15, 13], z ∈ [15, 23])
    //     Decorative Seating Booths + Trophy/Prize Display Cases
    // ========================================================================
    const boothWoodMat = new THREE.MeshStandardMaterial({
      color: 0x2a1b3d,
      roughness: 0.65,
      metalness: 0.15,
    });
    const boothCushionMat = new THREE.MeshStandardMaterial({
      color: 0xb5179e,
      roughness: 0.78,
      metalness: 0.05,
    });
    const southBoothTopMat = new THREE.MeshStandardMaterial({
      color: 0x1a1f36,
      roughness: 0.35,
      metalness: 0.25,
    });
    for (const [i, { x: bx, z: bz }] of SOUTH_BOOTHS.entries()) {
      const booth = new THREE.Group();
      booth.name = `south_booth_${i}`;
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.46, 0.78),
        boothCushionMat,
      );
      seat.position.set(0, 0.23, 0.55);
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 1.15, 0.22),
        boothWoodMat,
      );
      back.position.set(0, 0.575, 0.92);
      const tableTop = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 0.08, 0.84),
        southBoothTopMat,
      );
      tableTop.position.set(0, 0.76, -0.35);
      const tableLeg = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.74, 0.42),
        boothWoodMat,
      );
      tableLeg.position.set(0, 0.37, -0.35);
      booth.add(seat, back, tableTop, tableLeg);
      booth.position.set(bx, 0, bz);
      scene.add(booth);
      interactables.registerOccluder(booth);
      physics.addStaticBox(bx, 0.58, bz, 1.32, 0.58, 0.95);
    }

    // 4 Trophy / Prize Display Cases (South-East Lounge wall + East Lobby wall)
    const caseBaseMat = new THREE.MeshStandardMaterial({
      color: 0x1b2238,
      roughness: 0.5,
      metalness: 0.35,
    });
    const caseGlassMat = new THREE.MeshStandardMaterial({
      color: 0x90e0ef,
      roughness: 0.12,
      metalness: 0.2,
      transparent: true,
      opacity: 0.32,
    });
    const trophyGoldMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      roughness: 0.22,
      metalness: 0.85,
    });
    const addDisplayCase = (x: number, z: number, rotY: number): void => {
      const displayCase = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.86, 1.36),
        caseBaseMat,
      );
      base.position.y = 0.43;
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 1.05, 1.3),
        caseGlassMat,
      );
      glass.position.y = 1.38;
      const trophy = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.09, 0.42, 12),
        trophyGoldMat,
      );
      trophy.position.y = 1.12;
      displayCase.add(base, glass, trophy);
      displayCase.position.set(x, 0, z);
      displayCase.rotation.y = rotY;
      scene.add(displayCase);
      interactables.registerOccluder(displayCase);
      const isRotated = Math.abs(Math.sin(rotY)) > 0.5;
      physics.addStaticBox(
        x,
        0.95,
        z,
        isRotated ? 0.7 : 0.4,
        0.95,
        isRotated ? 0.4 : 0.7,
      );
    };
    addDisplayCase(12.2, 19.8, 0);
    addDisplayCase(12.2, 21.6, 0);
    addDisplayCase(5.0, -14.2, Math.PI / 2);
    addDisplayCase(8.2, -14.2, Math.PI / 2);

    // 17 Potted Trees framing Lobby, West Wing, Central Hall, South Lounge, Bar & Lucky Lounge
    const plantPositions: Array<[number, number]> = [
      // Lobby (4)
      [-14.0, -21.8],
      [11.8, -21.8],
      [-4.4, -13.9],
      [2.4, -13.9],
      // Reclaimed West Wing (4)
      [-29.8, -21.8],
      [-29.8, -12.4],
      [-29.8, -8.6],
      [-29.8, 1.0],
      // Central Hall (4)
      [-14.0, -12.0],
      [12.0, -4.2],
      [12.0, 4.2],
      [-14.0, 1.0],
      // South Lounge & Token Tap Bar (3): the stairs' door took the lounge's East one
      [-13.8, 21.8],
      [-30.0, 3.2],
      [-16.0, 15.2],
      // Grand Lucky Lounge (2)
      [18.2, -4.2],
      [18.2, 4.2],
    ];
    for (const [px, pz] of plantPositions) {
      const plant = await assets.instantiate('potted_plant');
      plant.position.set(px, 0, pz);
      scene.add(plant);
      interactables.registerOccluder(plant);
      physics.addStaticBox(px, 0.65, pz, 0.3, 0.65, 0.3);
    }

    // 6 Trash Bins
    for (const { x, z } of TRASH_BINS) {
      const bin = await assets.instantiate('trash_bin');
      bin.position.set(x, 0, z);
      scene.add(bin);
      interactables.registerOccluder(bin);
      physics.addStaticBox(x, 0.4, z, 0.24, 0.4, 0.24);
    }

    // ========================================================================
    // 3. "The Token Tap" Expanded Sit-Down Bar (South-West, x ∈ [-31, -15], z ∈ [2, 23])
    // ========================================================================
    // One seamless U-shaped counter (front run + north/south returns): a single
    // occluder group with one Rapier box per body block plus its patron overhang.
    const {
      counterX, counterZ, counterHalfX, frontMinZ, frontMaxZ,
      returnMinX, northReturnZ, southReturnZ, topOverhang,
    } = TOKEN_TAP_BAR_LAYOUT;
    const barCounter = await assets.instantiate('bar_counter');
    barCounter.position.set(counterX, 0, counterZ);
    barCounter.rotation.y = 0;
    scene.add(barCounter);
    interactables.registerOccluder(barCounter);
    const patronX = counterX + counterHalfX + topOverhang;
    const addBarCollider = (minX: number, maxX: number, minZ: number, maxZ: number) => {
      physics.addStaticBox((minX + maxX) / 2, 0.55, (minZ + maxZ) / 2,
        (maxX - minX) / 2, 0.55, (maxZ - minZ) / 2);
    };
    addBarCollider(counterX - counterHalfX, patronX, frontMinZ, frontMaxZ);
    addBarCollider(returnMinX, patronX, northReturnZ[0] - topOverhang, northReturnZ[1]);
    addBarCollider(returnMinX, patronX, southReturnZ[0], southReturnZ[1] + topOverhang);

    const bartenderNpc = await assets.instantiate('bartender_npc');
    bartenderNpc.position.set(
      TOKEN_TAP_BAR_LAYOUT.bartenderX,
      0,
      TOKEN_TAP_BAR_LAYOUT.bartenderZ,
    );
    bartenderNpc.rotation.y = Math.PI / 2;
    scene.add(bartenderNpc);
    physics.addStaticBox(
      TOKEN_TAP_BAR_LAYOUT.bartenderX,
      0.9,
      TOKEN_TAP_BAR_LAYOUT.bartenderZ,
      TOKEN_TAP_BAR_LAYOUT.bartenderHalfX,
      0.9,
      TOKEN_TAP_BAR_LAYOUT.bartenderHalfX,
    );
    interactables.register('bartender', bartenderNpc);

    // 4 Bar Stools in front of the counter (1.52m center walk-up gap >= 1.2m)
    for (const [i, sz] of TOKEN_TAP_BAR_LAYOUT.stoolZPositions.entries()) {
      const stool = await assets.instantiate('bar_stool');
      stool.name = `bar_stool_${i}`;
      stool.position.set(TOKEN_TAP_BAR_LAYOUT.stoolX, 0, sz);
      scene.add(stool);
      physics.addStaticBox(
        TOKEN_TAP_BAR_LAYOUT.stoolX,
        0.38,
        sz,
        TOKEN_TAP_BAR_LAYOUT.stoolHalfExtent,
        0.38,
        TOKEN_TAP_BAR_LAYOUT.stoolHalfExtent,
      );
    }

    // Spec 4.8/4.10: the lounge North of the counter; bar visits take a stool or a couch seat.
    const lounge = buildTokenTapLounge(scene, physics, interactables);
    hangEmployeeRoomTv(scene, lounge.tv.screenMaterial);
    const jukeboxes = buildJukeboxes(scene, physics, interactables);
    const barSeatSpots = [
      ...barStoolSeatSpots(TOKEN_TAP_BAR_LAYOUT.stoolX, TOKEN_TAP_BAR_LAYOUT.stoolZPositions),
      ...TOKEN_TAP_LOUNGE_SEATS.map((spot) => ({ ...spot, approach: { ...spot.approach }, entry: { ...spot.entry } })),
    ];

    // 3 Cozy Sit-Down Booth Tables along the South wall of The Token Tap (z = 20.6)
    const barTablePedestalMat = new THREE.MeshStandardMaterial({
      color: 0x26262e,
      roughness: 0.45,
      metalness: 0.6,
    });
    const barTableTopMat = new THREE.MeshStandardMaterial({
      color: 0x5c2e17,
      roughness: 0.35,
      metalness: 0.1,
    });
    const barBoothLeatherMat = new THREE.MeshStandardMaterial({
      color: 0x6b1e1e,
      roughness: 0.65,
      metalness: 0.08,
    });
    for (const [i, { x: tx, z: tz }] of BAR_BOOTHS.entries()) {
      const boothTable = new THREE.Group();
      boothTable.name = `bar_booth_${i}`;
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.24, 0.78, 12),
        barTablePedestalMat,
      );
      ped.position.y = 0.39;
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(1.45, 0.07, 0.85),
        barTableTopMat,
      );
      top.position.y = 0.8;
      const benchSeat = new THREE.Mesh(
        new THREE.BoxGeometry(1.65, 0.44, 0.62),
        barBoothLeatherMat,
      );
      benchSeat.position.set(0, 0.22, 0.82);
      const benchBack = new THREE.Mesh(
        new THREE.BoxGeometry(1.65, 1.05, 0.18),
        barBoothLeatherMat,
      );
      benchBack.position.set(0, 0.525, 1.12);
      boothTable.add(ped, top, benchSeat, benchBack);
      boothTable.position.set(tx, 0, tz);
      scene.add(boothTable);
      interactables.registerOccluder(boothTable);
      physics.addStaticBox(tx, 0.52, tz + 0.25, 0.85, 0.52, 0.82);
    }
    addFenceNpc(scene, physics, interactables);

    // ========================================================================
    const upper = floorGroup(scene, 1);
    const deck = FLOOR_Y[1];
    // Spec 3.8: every casino seat a customer can gamble in, with its table.
    const casinoSeatSources: Array<{ id: string; seat: THREE.Object3D; table: THREE.Object3D }> = [];
    const addSeatSources = (table: THREE.Object3D, ids: readonly string[], seats: readonly THREE.Object3D[]) => {
      ids.forEach((id, i) => casinoSeatSources.push({ id, seat: seats[i], table }));
    };

    // Two Blackjack tables share local seat markers but use distinct interaction IDs.
    const addBlackjack = async (index: 0 | 1, z: number) => {
      const table = await assets.instantiate('blackjack_table');
      table.name = `blackjack_${index}`;
      table.position.set(23, deck, z);
      upper.add(table);
      interactables.registerOccluder(table);
      physics.addStaticBox(23, deck + 0.5, z, 1.3, 0.5, 0.68);
      const seatIds = index === 0 ? ['blackjack_seat_0', 'blackjack_seat_1', 'blackjack_seat_2'] as const
        : ['blackjack_1_seat_0', 'blackjack_1_seat_1', 'blackjack_1_seat_2'] as const;
      addSeatSources(table, seatIds, ArcadeWorld.registerTableSeats(
        table,
        seatIds,
        [-0.78, 0, 0.78].map(x => ({ x, z: 0.94 })),
        interactables,
      ));
      return table;
    };
    const blackjackTable = await addBlackjack(0, -15);
    const secondBlackjackTable = await addBlackjack(1, -11);

    // Physical 3D Baccarat Table (3 seats) at (23.0, 0, -7)
    const baccaratTable = new BaccaratTable3D([23.0, deck, -7], 0);
    upper.add(baccaratTable.group);
    interactables.registerOccluder(baccaratTable.group);
    physics.addStaticBox(23.0, deck + 0.5, -7, 1.3, 0.5, 0.68);
    const baccaratSeatIds = ['baccarat_seat_0', 'baccarat_seat_1', 'baccarat_seat_2'] as const;
    addSeatSources(baccaratTable.group, baccaratSeatIds, ArcadeWorld.registerTableSeats(
      baccaratTable.group,
      baccaratSeatIds,
      [
        { x: -0.78, z: 0.94 },
        { x: 0, z: 0.94 },
        { x: 0.78, z: 0.94 },
      ],
      interactables,
    ));

    // Physical 3D Extended Roulette (6 seats, 3.60m x 1.60m) at (23.0, 0, 4)
    const rouletteTable = await assets.instantiate('roulette_table');
    rouletteTable.position.set(23.0, deck, 4);
    rouletteTable.rotation.y = Math.PI;
    upper.add(rouletteTable);
    interactables.registerOccluder(rouletteTable);
    physics.addStaticBox(23.0, deck + 0.5, 4, 1.84, 0.5, 0.84);
    const rouletteSeatIds = [
      'roulette_seat_0',
      'roulette_seat_1',
      'roulette_seat_2',
      'roulette_seat_3',
      'roulette_seat_4',
      'roulette_seat_5',
    ] as const;
    addSeatSources(rouletteTable, rouletteSeatIds, ArcadeWorld.registerTableSeats(
      rouletteTable,
      rouletteSeatIds,
      [
        { x: -1.05, z: 1.12 },
        { x: 0.12, z: 1.12 },
        { x: 1.18, z: 1.12 },
        { x: -1.05, z: -1.12 },
        { x: 0.12, z: -1.12 },
        { x: 1.18, z: -1.12 },
      ],
      interactables,
    ));

    // Physical 3D High-Low Dice Table (3 seats) at (23.0, 0, 9)
    const diceTable = new DiceTable3D([23.0, deck, 9], Math.PI);
    upper.add(diceTable.group);
    interactables.registerOccluder(diceTable.group);
    physics.addStaticBox(23.0, deck + 0.5, 9, 1.3, 0.5, 0.68);
    const diceSeatIds = ['dice_seat_0', 'dice_seat_1', 'dice_seat_2'] as const;
    addSeatSources(diceTable.group, diceSeatIds, ArcadeWorld.registerTableSeats(
      diceTable.group,
      diceSeatIds,
      [
        { x: -0.78, z: 0.94 },
        { x: 0, z: 0.94 },
        { x: 0.78, z: 0.94 },
      ],
      interactables,
    ));

    const casinoFixtures: PopulateResult['casinoFixtures'] = {
      moneyWheel: new MoneyWheel3D(),
      casinoWar: new CasinoWarTable3D(),
      monte: new MonteTable3D(),
      plinko: [new PlinkoMachine3D(), new PlinkoMachine3D()],
    };
    const { moneyWheel, casinoWar, monte, plinko } = casinoFixtures;
    for (const [table, id, z] of [[casinoWar, 'casino_war', -3], [monte, 'monte', 13]] as const) {
      table.group.position.set(23, deck, z);
      upper.add(table.group);
      interactables.registerOccluder(table.group);
      physics.addStaticBox(23, deck + 0.5, z, 1.2, 0.5, 0.7);
      for (const seat of [0, 1, 2] as const) {
        interactables.register(`${id}_seat_${seat}`, table.getSeatMesh(seat));
        casinoSeatSources.push({ id: `${id}_seat_${seat}`, seat: table.getSeatMesh(seat), table: table.group });
      }
    }

    const scratch = await assets.instantiate('scratch_kiosk');
    for (const [object, id, z, halfWidth] of [
      [moneyWheel.group, 'money_wheel', -8, 1],
      [plinko[0].group, 'plinko_0', 7, 0.9],
      [plinko[1].group, 'plinko_1', 10, 0.9],
      [scratch, 'scratch_kiosk', 14.8, 0.48],
    ] as const) {
      object.position.set(18, deck, z);
      object.rotation.y = Math.PI / 2;
      upper.add(object);
      physics.addStaticBox(18, deck + 1.3, z, 0.4, 1.3, halfWidth);
      interactables.register(id, object);
      interactables.registerOccluder(object);
    }

    const slotZs = [-10, -8.6, -7.2, -5.8, 3, 4.4, 5.8, 7.2];
    for (const [index, z] of slotZs.entries()) {
      const id = `slots_${index}` as SlotInteractableId;
      const slot = await assets.instantiate('slot_machine');
      slot.position.set(28.2, deck, z);
      slot.rotation.y = -Math.PI / 2;
      upper.add(slot);
      physics.addStaticBox(28.2, deck + 1, z, 0.44, 1, 0.45);
      interactables.register(id, slot);
      interactables.registerOccluder(slot);
      liveScreenTargets.set(id, slot);
    }

    const loanSharkObject = addFrankCorner(upper, physics, interactables);

    // Decorative VIP velvet booth divider & cocktail table next to Frank
    const vipBooth = new THREE.Group();
    const vipPedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.18, 0.84, 12),
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.28,
        metalness: 0.82,
      }),
    );
    vipPedestal.position.y = 0.42;
    const vipTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 0.06, 18),
      new THREE.MeshStandardMaterial({ color: 0x261114, roughness: 0.4 }),
    );
    vipTop.position.y = 0.86;
    const vipBackdrop = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 1.55, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x4f0e1c, roughness: 0.72 }),
    );
    vipBackdrop.position.set(0, 0.775, 1.15);
    vipBooth.add(vipPedestal, vipTop, vipBackdrop);
    vipBooth.position.set(27.5, deck, 15.2);
    upper.add(vipBooth);
    interactables.registerOccluder(vipBooth);
    physics.addStaticBox(27.5, deck + 0.78, 16.35, 1.2, 0.78, 0.12);
    physics.addStaticBox(27.5, deck + 0.45, 15.2, 0.45, 0.45, 0.45);

    const casinoFurnishing = buildCasinoFurnishing(upper, physics, interactables);

    // ========================================================================
    // 4B. Three Prize Claw cabinets (Lobby, West Wing, South Lounge)
    // ========================================================================
    const clawStatus = new CabinetStatusOverlays(CLAW_MACHINE_PLACEMENTS.length, CLAW_STATUS_LAYOUT);
    const clawOutage = new CabinetStatusOverlays(CLAW_MACHINE_PLACEMENTS.length, CLAW_OUTAGE_LAYOUT);
    for (const [index, { id, x, z, rotY }] of CLAW_MACHINE_PLACEMENTS.entries()) {
      const claw = await assets.instantiate('claw_machine');
      claw.position.set(x, 0, z);
      claw.rotation.y = rotY;
      scene.add(claw);
      const sideways = Math.abs(Math.sin(rotY)) > 0.5;
      physics.addStaticBox(x, 1.15, z, sideways ? 0.6 : 0.7, 1.15, sideways ? 0.7 : 0.6);
      // Registered interactables already block guard sight and walking.
      interactables.register(id, claw);
      clawStatus.attach(index, claw);
      clawOutage.attach(index, claw);
    }

    // ========================================================================
    // 5. The walk-in stalls of each restroom annex
    // ========================================================================
    for (const spec of RESTROOM_ANNEXES) {
      await ArcadeWorld.populateStalls(scene, physics, interactables, doors, assets, spec);
    }
    // V4B: the employee restroom's own stall, which customers never use.
    const employeeRestroom = await buildEmployeeRestroom(scene, physics, interactables, assets);
    registerHingedDoor(doors, employeeRestroom.door);
    registerStallDoor(doors, 'employee_stall_door', employeeRestroom.stall.pivot, employeeRestroom.stall.collider);

    // V7: the basement, and every stair down to it.
    buildBasement(scene, physics, interactables);
    for (const stair of [...STAIRS, ...CASINO_STAIRS]) {
      for (const door of buildStairs(stair, scene, physics, interactables).doors) registerHingedDoor(doors, door);
    }
    for (const door of buildElectricalRoom(scene, physics, interactables).doors) registerHingedDoor(doors, door);
    const { doors: cageDoors, shelfStock } = buildStorage(scene, physics, interactables);
    for (const door of cageDoors) registerHingedDoor(doors, door);
    const hideCrates = new HideCrates3d(scene, HIDE_CRATES);
    for (const { id, x, z, floor, yaw } of HIDE_CRATES) {
      const { w, h, d } = HIDE_CRATE_SIZE;
      const side = Math.abs(Math.sin(yaw)) > 0.5;
      physics.addStaticBox(x, FLOOR_Y[floor] + h / 2, z, (side ? d : w) / 2, h / 2, (side ? w : d) / 2);
      interactables.register(id, hideCrates.group(id)!);
      interactables.registerOccluder(hideCrates.solid(id)!);
    }
    const goodsLift = new GoodsLift3d(scene, physics, interactables, LIFT);
    for (const id of ['lift_call_middle', 'lift_call_basement', 'lift_down', 'lift_up'] satisfies LiftButtonId[]) {
      interactables.register(id, goodsLift.button(id));
    }
    const ventGrilles = new VentGrilles3d(scene, VENT_ENDS);
    for (const { id } of VENT_ENDS) interactables.register(id, ventGrilles.grille(id));

    // ========================================================================
    // 6. Collision-Free Navigation Graph & Room Waypoints for Customer NPCs
    // ========================================================================
    const navigationGraph = createArcadeNavigationGraph();
    const roomWaypoints: THREE.Vector3[] = navigationGraph.map(
      (node) => new THREE.Vector3(node.x, 0, node.z),
    );

    // Spec 3.8: 24 table seats facing their table centre, then 10 standing
    // spots in front of the slots (facing +X) and the plinko boards (facing -X).
    const seatWorld = new THREE.Vector3();
    const tableWorld = new THREE.Vector3();
    const casinoSeatSpots: CasinoSeatSpot[] = casinoSeatSources.map(({ id, seat, table }) => {
      table.updateWorldMatrix(true, true);
      seat.getWorldPosition(seatWorld);
      table.getWorldPosition(tableWorld);
      const yaw = Math.atan2(tableWorld.x - seatWorld.x, tableWorld.z - seatWorld.z);
      const spot = createCasinoSeatSpot(id, 'seat', seatWorld.x, seatWorld.z, yaw, tableWorld.z);
      // Frank's side table stands on the East aisle's South end, so these two are reached from West of it.
      if (id === 'monte_seat_1' || id === 'monte_seat_2') spot.approach.x = CASINO_MONTE_APPROACH_X;
      return spot;
    });
    slotZs.forEach((z, index) => {
      casinoSeatSpots.push(createCasinoSeatSpot(`slots_${index}`, 'stand', CASINO_SLOT_STAND_X, z, Math.PI / 2));
    });
    for (const [index, z] of [7, 10].entries()) {
      casinoSeatSpots.push(createCasinoSeatSpot(`plinko_${index}`, 'stand', CASINO_PLINKO_STAND_X, z, -Math.PI / 2));
    }

    // V6: the seats the player can take, on the furniture built above.
    for (const { name, seats } of SEAT_FURNITURE) interactables.registerSeats(scene.getObjectByName(name)!, seats);

    return {
      liveScreenTargets,
      machineSlots,
      cabinetAnchors,
      placedCabinets,
      navigationGraph,
      roomWaypoints,
      blackjackTable,
      secondBlackjackTable,
      casinoFixtures,
      rouletteTable,
      baccaratTable,
      diceTable,
      loanSharkObject,
      casinoFurnishing,
      staffWing,
      doors,
      tvManager,
      recordPlates,
      cabinetStatus,
      clawStatus,
      clawOutage,
      casinoSeatSpots,
      barSeatSpots,
      lounge,
      jukeboxes,
      vendingMachines,
      jobBoardFace,
      toolSpots,
      shelfStock,
      securityMonitors: securityRoom.monitorScreens,
      securityCameras,
      hideCrates, goodsLift,
      ventGrilles,
    };
  }

  // ==========================================================================
  // V2A World Accessors & Live Cabinet Screen Binding
  // ==========================================================================

  setLiveCabinetScreen(
    targetId: MachineSlotInteractableId | MachineId | SlotInteractableId,
    sourceCanvas: HTMLCanvasElement | null,
  ): void {
    const directTarget = this.liveScreenTargets.get(
      targetId as MachineSlotInteractableId | SlotInteractableId,
    );
    if (directTarget) {
      bindLiveScreenTexture(directTarget, sourceCanvas);
      return;
    }
    const fallbackCabinet = this.placedCabinets.find(
      (cab) => cab.machineId === targetId,
    );
    if (!fallbackCabinet) return;
    bindLiveScreenTexture(fallbackCabinet.object, sourceCanvas);
  }

  /** Refreshes the cabinet record plates; cheap to call every frame. */
  setCabinetRecords(
    records: readonly number[],
    assignment: readonly MachineId[],
    challengeMachineId: MachineId | null,
  ): void {
    this.recordPlates.update(records, assignment, challengeMachineId);
  }

  /** Out-of-order screens, job wrenches and boost sparkle; cheap to call every frame. */
  setCabinetStatus(view: CabinetStatusView): void {
    this.cabinetStatus.update(view);
    const { outOfOrder } = view;
    if (outOfOrder === this.outOfOrderScreens) return;
    this.placedCabinets.forEach((cab, slot) => {
      const isOut = outOfOrder[slot] === true;
      if (isOut !== (this.outOfOrderScreens[slot] === true)) {
        setCabinetScreenOutOfOrder(cab.object, isOut);
      }
    });
    this.outOfOrderScreens = outOfOrder;
  }

  /** Spills, glasses and marked bins, dispensers and toilets for the open jobs; cheap to call every frame. */
  setJobProps(jobs: ShiftJobsState): void {
    this.jobProps.sync(jobs);
  }

  /** The SOLD OUT cards on the Fizz-O-Matics, by machine index; cheap to call every frame. */
  setVendingSoldOut(soldOut: readonly boolean[]): void {
    this.vendingMachines.setSoldOut(soldOut);
  }

  /** The Token Tap jukebox's broken look; mended in an outage, it lights up when the power returns. Cheap to call every frame. */
  setJukeboxBroken(broken: boolean, powerOut = false): void {
    this.jukeboxes.setTokenTapBroken(broken, powerOut);
  }

  /** Shows the searchable hiding spots and animates the glints near the camera; call every frame. */
  updateScavengeSpots(dt: number, state: GameState, glintRangeMeters = GLINT_RANGE_METERS): void {
    this.scavengeProps.sync(state);
    this.scavengeProps.update(dt, this.camera.position, glintRangeMeters);
  }

  /** Redraws the wall job board's face when the view's lines or bonus changed. */
  setJobBoardView(view: JobBoardView): void {
    this.jobBoardFace.update(view);
  }

  /** The security room's monitor screens, in camera order (feeds come in V3C2 Task 12). */
  getSecurityMonitorScreens(): readonly THREE.Mesh[] {
    return this.securityMonitors;
  }

  /** V3C2 §3.2: the cameras are live (lamps flashing, seeing) while a guard is at the monitors. */
  setSecurityCamerasLive(live: boolean): void {
    this.securityCameras.setLive(live);
  }

  /** Whether the cameras see: somebody is at the monitors and they are not cut. */
  areSecurityCamerasWatching(): boolean {
    return this.securityCameras.isWatching();
  }

  /** V4 F2: a cut to the cameras' wires blinds them and leaves every monitor on NO SIGNAL. Cheap to call every frame. */
  setCamerasDown(down: boolean): void {
    this.securityCameras.setDown(down);
    this.securityFeeds.setNoSignal(down);
  }

  /** Whether a live camera (only the one named, if any) sees this eye, as a guard would. Never while they are down. */
  securityCamerasSee(eye: THREE.Vector3, only?: string): boolean {
    return this.securityCameras.sees(eye, only);
  }

  /** A power outage: the lights go to the red emergency glow, and back. Cheap to call every frame. */
  setPowerOut(out: boolean): void {
    this.lighting.setPowerOut(out);
  }

  getLighting(): LightingController {
    return this.lighting;
  }

  /** Shows each tool on its home spot unless carried, stored or `shelved`; cheap to call every frame. */
  setToolSpots(staff: StaffState, stored: ToolId | null, shelved: readonly ToolId[]): void {
    this.toolSpots.sync(staff, stored, shelved);
  }

  /** The storage hall's shelves: the day's goods and gaps, and what was put in them. Cheap to call every frame. */
  setShelves(shelves: ShelvesState): void {
    this.shelfStock.sync(shelves);
  }

  /** Picks up that glass of a set; false if it is not out. */
  pickGlass(set: number, index: number): boolean {
    return this.jobProps.pickGlass(set, index);
  }

  /** JAMMED signs (OUT OF ORDER ones on every claw in an outage) and job wrenches, by claw index. */
  setClawStatus(jammed: readonly boolean[], jobTargets: ReadonlySet<number>, powerOut = false): void {
    this.clawStatus.update({ outOfOrder: powerOut ? NO_CLAWS : jammed, jobTargets, boosted: NO_CLAWS });
    this.clawOutage.update({ outOfOrder: powerOut ? EVERY_CLAW : NO_CLAWS, jobTargets: NO_JOB_TARGETS, boosted: NO_CLAWS });
  }

  getSlotMachineId(slotId: MachineSlotInteractableId): MachineId | null {
    return this.interactables.getSlotMachineId(slotId);
  }

  /**
   * Replaces the 50 playable arcade cabinets (`cabinet_0..49`) to match `assignment`,
   * cleanly disposing old cabinet GPU resources, live screen bindings, and attract
   * updaters while keeping the fixed Rapier slot colliders untouched.
   * Returns `true` when the assignment was applied, or `false` if skipped
   * (already matching or superseded by a newer assignment call).
   */
  async applyMachineSlotAssignment(
    assignment: readonly MachineId[],
  ): Promise<boolean> {
    if (assignment.length !== this.machineSlots.length) {
      throw new Error(
        `Expected ${this.machineSlots.length} machine IDs for cabinet slots, got ${assignment.length}`,
      );
    }

    const matchesTarget =
      this.targetMachineAssignment.length === assignment.length &&
      this.targetMachineAssignment.every(
        (id, idx) => id === assignment[idx],
      );
    const matchesPlaced =
      this.placedCabinets.length === assignment.length &&
      this.placedCabinets.every(
        (cab, idx) => cab.machineId === assignment[idx],
      );
    if (matchesTarget && matchesPlaced) {
      return false;
    }

    const epoch = ++this.assignmentEpoch;
    this.targetMachineAssignment = [...assignment];

    const newCabinets = await Promise.all(
      assignment.map((machineId) =>
        this.assetRegistry.instantiate(MACHINE_ASSET_ID[machineId]),
      ),
    );

    if (epoch !== this.assignmentEpoch) {
      for (const cab of newCabinets) {
        removeCabinetScreenUpdater(cab);
        disposeObjectTree(cab);
      }
      return false;
    }

    for (const old of this.placedCabinets) {
      bindLiveScreenTexture(old.object, null);
      removeCabinetScreenUpdater(old.object);
      this.interactables.unregister(old.slotId);
      this.liveScreenTargets.delete(old.slotId);
      old.object.removeFromParent();
      disposeObjectTree(old.object);
    }

    this.placedCabinets.length = 0;
    this.cabinetAnchors.length = 0;

    for (let i = 0; i < assignment.length; i++) {
      const machineId = assignment[i];
      const slotId = `cabinet_${i}` as MachineSlotInteractableId;
      const slot = this.machineSlots[i];
      const cab = newCabinets[i];

      cab.position.set(slot.x, 0, slot.z);
      cab.rotation.y = slot.rotY;
      floorGroup(this.scene, 0).add(cab);
      this.recordPlates.attach(i, cab);
      this.cabinetStatus.attach(i, cab);

      this.interactables.registerMachineSlot(slotId, machineId, cab);
      this.liveScreenTargets.set(slotId, cab);
      this.placedCabinets.push({ slotId, machineId, object: cab });
      this.cabinetAnchors.push(createCabinetAnchor(slotId, machineId, slot));
      // The new cabinet starts on its attract screen; an out-of-order slot keeps the card.
      if (this.outOfOrderScreens[i] === true) setCabinetScreenOutOfOrder(cab, true);
    }

    return true;
  }

  getScene(): THREE.Scene {
    return this.scene;
  }

  /** V7: where whoever or whatever is on that floor goes, in world coordinates, so that it is drawn only with the floor. */
  getFloorGroup(floor: FloorId): THREE.Group {
    return floorGroup(this.scene, floor);
  }

  getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  getPlayerPosition(): THREE.Vector3 {
    return this.physics.getPlayerPosition();
  }

  /** Where the player stands, his floor included. */
  getPlayerPlace(): XZ {
    return placeOfFeet(this.physics.getPlayerPosition());
  }

  /**
   * How the player's last step went, for telling whether someone is in their way.
   * Null when they asked for no horizontal move, or an overlay had the controls.
   */
  getPlayerMoveSample(): PlayerMoveSample | null {
    return this.moveSample;
  }

  /** The way the player last really moved (a unit vector), or null after 0.5 s without a move. */
  getPlayerHeading(): XZ | null {
    return this.playerHeading;
  }

  private forgetPlayerMove(): void {
    this.moveSample = null;
    this.playerHeading = null;
  }

  setPlayerPose(position: THREE.Vector3, yaw: number, pitch = 0): void {
    this.hiding = false;
    this.sitting = null;
    this.physics.setPlayerPosition(position.x, position.y, position.z);
    this.forgetPlayerMove();
    this.verticalVelocity = 0;
    this.grounded = true;
    this.yaw = yaw;
    this.pitch = THREE.MathUtils.clamp(pitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);

    if (!this.cameraOverride) {
      this.camera.position.set(
        position.x,
        position.y + EYE_HEIGHT_M,
        position.z,
      );
      this.applyCameraOrientation();
    }
  }

  crateModel(id: HideCrate['id']): HideCrates3d {
    return this.trolley?.box.id === id ? this.trolley.model : this.hideCrates;
  }

  clearCrateView(): void {
    this.hideCrates.showInside(null);
    this.trolley?.model.showInside(null);
  }

  showTrolley(box: HideCrate, riding: boolean): void {
    const { id, x, z, floor } = box;
    const before = this.trolley?.box;
    if (before && before.floor === floor && before.x === x && before.z === z) return;
    if (!this.trolley) {
      const model = new HideCrates3d(this.scene, [box]);
      model.addTruck(id);
      this.interactables.register(id, model.group(id)!);
      this.trolley = { box, model, move: this.physics.movingBox(0.65, 0.68, 0.5) };
    }
    const { model, move } = this.trolley;
    this.trolley.box = box;
    const group = model.group(id)!;
    const solid = model.solid(id)!;
    this.interactables.unregisterOccluder(solid);
    const parent = floorGroup(this.scene, floor);
    if (group.parent !== parent) parent.add(group);
    group.position.set(x, FLOOR_Y[floor] + 0.16, z);
    group.updateWorldMatrix(true, true);
    this.interactables.registerOccluder(solid);
    move(new THREE.Vector3(x, FLOOR_Y[floor] + 0.68, z));
    if (riding) this.putInCrate(box);
  }

  putInCrate(crate: HideCrate): void {
    this.hiding = true;
    this.physics.setPlayerPosition(crate.x, FLOOR_Y[crate.floor], crate.z);
    this.forgetPlayerMove();
    this.verticalVelocity = 0;
    const eye = slitEye(crate);
    this.camera.position.set(eye.x, eye.y + (this.trolley?.box.id === crate.id ? 0.16 : 0), eye.z);
  }

  look(): Look { return { yaw: this.yaw, pitch: this.pitch }; }

  turn({ yaw, pitch }: Look): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.applyCameraOrientation();
  }

  /** V6: into a seat, his view gliding down to it and round to the way it faces. He can still look about. */
  sitPlayer(seat: PlayerSeat): void {
    const { x, y, z } = this.camera.position;
    const ground = FLOOR_Y[floorOf(seat)];
    const turn = THREE.MathUtils.euclideanModulo(seat.yaw + Math.PI - this.yaw + Math.PI, 2 * Math.PI) - Math.PI;
    this.sitting = new SeatGlide({ x, y, z }, { x: seat.x, y: ground + seat.eyeY, z: seat.z }, { yaw: turn, pitch: -this.pitch });
    this.physics.setPlayerPosition(seat.x, ground, seat.z);
    this.forgetPlayerMove();
    this.verticalVelocity = 0;
    this.grounded = true;
  }

  /** V6: out of his seat and on his feet at `at`, looking the way he looked. Off the ground, he falls to it. */
  standPlayer(at: { x: number; y: number; z: number }): void {
    this.setPlayerPose(new THREE.Vector3(at.x, at.y, at.z), this.yaw, this.pitch);
    this.grounded = at.y <= groundBelow(at.x, at.z, at.y) + 0.001;
  }

  /** V7: to the same spot of that floor, a storey up or down, his speed and his look as they are. */
  shiftPlayer(floor: FloorId): void {
    const { x, y, z } = this.physics.getPlayerPosition();
    const by = FLOOR_Y[floor] - FLOOR_Y[floorOf(placeOfFeet({ x, y, z }))];
    this.physics.setPlayerPosition(x, y + by, z);
    this.camera.position.y += by;
  }

  /** V7: he looks that way, level: 0 is +Z. */
  facePlayer(yaw: number): void {
    this.yaw = yaw + Math.PI;
    this.pitch = 0;
    this.applyCameraOrientation();
  }

  /** V7: the goods lift as it is now, its doors a wall or none. `inside`: the player is in the car. */
  showLift(lift: GoodsLift, inside: boolean, powerOut: boolean): void {
    this.shownLift = lift;
    this.goodsLift.show(lift, inside, powerOut);
  }

  private stepGlide(dt: number): void {
    const step = this.sitting?.step(dt);
    if (!step) return;
    this.camera.position.set(step.x, step.y, step.z);
    this.yaw += step.yaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + step.pitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);
    this.applyCameraOrientation();
  }

  setCameraOverride(active: boolean): void {
    this.cameraOverride = active;
    if (active) {
      this.keys.clear();
    } else {
      const pos = this.physics.getPlayerPosition();
      this.camera.position.set(pos.x, pos.y + EYE_HEIGHT_M, pos.z);
      this.applyCameraOrientation();
    }
  }

  /** Held, the player neither walks nor jumps, but still falls and looks round. */
  setMovementHeld(held: boolean): void {
    this.movementHeld = held;
    this.heldLanded = false;
  }

  getMachineSlots(): MachineSlotTransform[] {
    return this.machineSlots.map((slot) => ({ ...slot }));
  }

  getCabinetAnchors(): CabinetAnchor[] {
    return this.cabinetAnchors.map((anchor) => ({
      slotId: anchor.slotId,
      machineId: anchor.machineId,
      position: anchor.position.clone(),
      facingYaw: anchor.facingYaw,
    }));
  }

  /** Spec 3.8: the 34 Lucky Lounge spots customers gamble at (24 seats, 10 stands). */
  getCasinoSeatSpots(): CasinoSeatSpot[] {
    return this.casinoSeatSpots.map((spot) => ({
      ...spot, approach: { ...spot.approach }, entry: { ...spot.entry },
    }));
  }

  /** Spec 4.8: the 8 Token Tap seats a bar visit can take (4 stools, then 4 lounge couch seats). */
  getBarSeatSpots(): CasinoSeatSpot[] {
    return this.barSeatSpots.map((spot) => ({
      ...spot, approach: { ...spot.approach }, entry: { ...spot.entry },
    }));
  }

  /** The 3 seats on the casino's corner couch, taken by a bar visit like the Token Tap's. */
  getCasinoCouchSeatSpots(): CasinoSeatSpot[] {
    return CASINO_COUCH_SEATS.map((spot) => ({
      ...spot, approach: { ...spot.approach }, entry: { ...spot.entry },
    }));
  }

  /** Advances the lounge TV carousel; it redraws only when its slide or content changes. */
  updateLoungeTv(dt: number, slides: readonly LoungeSlide[]): void {
    this.lounge.tv.update(dt, slides);
  }

  getRoomWaypoints(): THREE.Vector3[] {
    return this.roomWaypoints.map((wp) => wp.clone());
  }

  getNavigationGraph(): WaypointNode[] {
    return this.navigationGraph.map((node) => ({
      ...placeOf(node),
      neighbors: [...node.neighbors],
    }));
  }

  /** Customer graph: the arcade graph plus the restroom nodes, stall interiors included. */
  getCustomerNavigationGraph(): WaypointNode[] {
    return createCustomerNavigationGraph();
  }

  /** Guard graph: the arcade graph plus the restroom common areas, never stall interiors. */
  getGuardNavigationGraph(): WaypointNode[] {
    return createGuardNavigationGraph();
  }

  /** Worker graph: the guard graph without the rooms workers never enter, plus their own waypoints. */
  getWorkerNavigationGraph(): WaypointNode[] {
    return createWorkerNavigationGraph();
  }

  /** Where the maintenance workers work and rest. */
  getWorkerSites(): WorkerSites {
    const cabinets: WorkerSite[] = [];
    for (const { slotId, position, facingYaw } of this.cabinetAnchors) {
      cabinets[Number(slotId.slice('cabinet_'.length))] = { x: position.x, z: position.z, yaw: facingYaw };
    }
    return {
      cabinets,
      bins: this.workerBinStands ??= this.findWorkerBinStands(),
      vending: VENDING_MACHINES.map((machine) => facing(machine.stand, machine)),
      spills: SPILL_SPOTS.map((spot) => ({ ...placeOf(spot), yaw: 0 })),
      fridge: facing(DRINKS_FRIDGE.stand, DRINKS_FRIDGE),
      disposal: facing(MAINTENANCE_DISPOSAL.stand, MAINTENANCE_DISPOSAL),
      restSeats: MAINTENANCE_REST_SPOTS.map(({ yaw, approach, ...seat }) => ({ seat: { ...placeOf(seat), yaw }, approach: { ...approach } })),
    };
  }

  /** Beside each bin, a spot with room for a body that a worker can walk to. Throws if a bin has none. */
  private findWorkerBinStands(): WorkerSite[] {
    const graph = createWorkerNavigationGraph();
    const opens = (id: DoorInteractableId) => mayOpen('worker', doorSpec(id)?.access ?? 'stall');
    return TRASH_BINS.map((bin, i) => {
      const stand = BIN_SIDES.map(([dx, dz]) => shifted(bin, dx * BIN_STAND_M, dz * BIN_STAND_M))
        .find((p) => !this.getStaticFloor(floorOf(p)).blockedDisc(p.x, p.z, CROWD_BODY_RADIUS_M) &&
          graph.some((node) => this.interactables.canWalk(node, p, opens)));
      if (!stand) throw new Error(`No room for a worker at trash bin ${i}`);
      return facing(stand, bin);
    });
  }

  /**
   * V7: whether the player's body fits there with everything as it stands now: walls and furniture,
   * the doors' leaves, shut or open, and the goods lift, whose car is no place to be behind its shut doors.
   */
  isOpenFloor(p: XZ): boolean {
    if (this.trolley && touchesTrolley(this.trolley.box, p)) return false;
    if (this.getStaticFloor(floorOf(p)).blockedDisc(p.x, p.z, PLAYER_RADIUS_M)) return false;
    if (this.shownLift?.doorShut(floorOf(p)) !== false) {
      if (isInLiftCar(p)) return false;
      const { minX, maxX, minZ, maxZ } = liftDoor(LIFT);
      if (Math.hypot(Math.max(minX - p.x, 0, p.x - maxX), Math.max(minZ - p.z, 0, p.z - maxZ)) < PLAYER_RADIUS_M) return false;
    }
    return ![...this.doors.values()].some(({ pivot }) => isLeafNear(pivot, p, PLAYER_RADIUS_M));
  }

  /** Everything solid at body height on a floor but the doors, for steering. Built once each: the arcade's solids never move. */
  getStaticFloor(floor: FloorId = 0): StaticObstacleGrid {
    const build = () => {
      const leaves = new Set([...[...this.doors.values()].map((door) => door.collider), ...(this.goodsLift?.doorColliders() ?? [])]);
      return new StaticObstacleGrid(this.physics.getStaticBoxes().filter((b) => !leaves.has(b.collider)), floor);
    };
    if (floor === 1) return this.staticCasino ??= build();
    return floor === -1 ? (this.staticBasement ??= build()) : (this.staticFloor ??= build());
  }

  /** Where people pass one at a time: the doorways, and the narrow gaps on customer and guard routes. */
  getChokepoints(): readonly Chokepoint[] {
    if (!this.chokepoints) {
      const edges = [createCustomerNavigationGraph(), createGuardNavigationGraph()].flatMap((nodes) =>
        nodes.flatMap((node, i) => node.neighbors.filter((j) => j > i).map((j) => [node, nodes[j]] as const)));
      const doorways = DOOR_SPECS.map((door) => door.doorway);
      this.chokepoints = [...doorChokepoints(), ...findOnePersonGaps(edges, this.getStaticFloor(), doorways, this.getStaticFloor(-1), this.getStaticFloor(1))];
    }
    return this.chokepoints;
  }

  /** The crowd of this world. Dispose of it before the world. */
  createPeople(): People {
    return new People(this.physics, this.getStaticFloor(), this.getChokepoints(), this.getStaticFloor(-1), this.getStaticFloor(1));
  }

  getBlackjackTableObject(index = 0): THREE.Object3D {
    return index === 1 ? this.secondBlackjackTable : this.blackjackTable;
  }

  getRouletteTableObject(): THREE.Object3D {
    return this.rouletteTable;
  }

  getBaccaratTable(): BaccaratTable3D {
    return this.baccaratTable;
  }

  getDiceTable(): DiceTable3D {
    return this.diceTable;
  }

  /** Pushes this frame's TV cards; canvases redraw only when a card changes. */
  setTvFeed(feed: TvFeed): void {
    this.tvManager.update(feed);
  }

  getBaccaratSeatAnchor(seatId: BaccaratSeatId): SeatAnchor | null {
    return this.baccaratTable.seats.find((seat) => seat.id === seatId) ?? null;
  }

  getDiceSeatAnchor(seatId: DiceSeatId): SeatAnchor | null {
    return this.diceTable.seats.find((seat) => seat.id === seatId) ?? null;
  }

  getLoanSharkObject(): THREE.Object3D {
    return this.loanSharkObject;
  }

  getInteractableManager(): InteractableManager {
    return this.interactables;
  }

  toggleDoor(id: DoorInteractableId): boolean {
    const entry = this.doors.get(id);
    if (!entry) return false;
    if (entry.locked || entry.outOfOrder) return entry.isOpen;
    if (entry.outer) {
      // The player asks for the opposite of what they see. A customer walking
      // through, or the player standing in the swing, may still hold it open;
      // traffic updates finish the close once both are clear.
      entry.playerOpen = !entry.isOpen;
      entry.isOpen = resolveOuterDoorOpen({
        playerOpen: entry.playerOpen,
        npcNear: entry.npcNear,
        playerInSwing: isInOuterDoorSwing(entry, placeOfFeet(this.physics.getPlayerPosition())),
        guardInSwing: entry.guardInSwing,
        guardOpened: entry.guardOpened,
        currentlyOpen: entry.isOpen,
      });
    } else {
      entry.isOpen = !entry.isOpen;
    }
    this.physics.setColliderEnabled(entry.collider, !entry.isOpen);
    return entry.isOpen;
  }

  /** The keypad took the code. It never shuts a door that already stands open. */
  openVaultDoor(): void {
    if (!this.isDoorOpen('vault_door')) this.toggleDoor('vault_door');
  }

  /**
   * A guard opens an outer door with the normal swing and collider toggle. It
   * stays held while a guard or worker is within OUTER_DOOR_NPC_RADIUS_M of the
   * doorway; updateOuterDoorTraffic closes it after. Stall doors never open for guards.
   */
  openDoorForGuard(id: DoorInteractableId): boolean {
    return this.openDoorForStaff('guard', id);
  }

  /** The same for a maintenance worker, through the doors workers may open. */
  openDoorForWorker(id: DoorInteractableId): boolean {
    return this.openDoorForStaff('worker', id);
  }

  private openDoorForStaff(user: DoorUser, id: DoorInteractableId): boolean {
    const entry = this.doors.get(id);
    if (!entry || !entry.outer || !mayOpen(user, doorSpec(id)?.access ?? 'stall')) return false;
    entry.guardOpened = true;
    if (!entry.isOpen) {
      entry.isOpen = true;
      this.physics.setColliderEnabled(entry.collider, false);
    }
    return true;
  }

  /**
   * A new shift shuts every staff door, whoever was holding it.
   * The player is back at spawn, so no swing needs to be waited out.
   */
  closeStaffDoors(): void {
    this.shutDoors(({ access }) => access !== 'public' && access !== 'stall');
  }

  /**
   * Another run is played from now on: every door shuts, but not a stall for which `inUse` says a
   * customer has it. One walking through a restroom's door has it open again the next frame.
   */
  closeAllDoors(inUse: (id: DoorInteractableId) => boolean): void {
    this.shutDoors(({ id, access }) => access !== 'stall' || !inUse(id));
  }

  private shutDoors(which: (door: DoorSpec) => boolean): void {
    for (const spec of DOOR_SPECS) {
      const entry = this.doors.get(spec.id);
      if (!entry || !which(spec)) continue;
      // `isOpen` and the collider always change together, so only an open door's is off.
      if (entry.isOpen) this.physics.setColliderEnabled(entry.collider, true);
      entry.isOpen = entry.playerOpen = entry.guardOpened = entry.guardInSwing = false;
      entry.clearSeconds = 0;
      // Of a stall alone: the next frame marks those to be unclogged now.
      entry.playerWasOut = entry.outOfOrder = false;
      entry.currentAngle = entry.pivot.rotation.y = entry.closedAngle;
    }
  }

  /** NPC stall use: opens or closes a stall door and sets its occupied lock. */
  setStallDoorState(id: StallDoorId, open: boolean, locked: boolean): void {
    const entry = this.doors.get(id);
    if (!entry) return;
    entry.isOpen = open;
    entry.locked = locked;
    this.physics.setColliderEnabled(entry.collider, !entry.isOpen);
  }

  /**
   * Holds the doors of the stalls being unclogged open; one a customer is still
   * using opens after they leave. Cheap to call every frame.
   */
  setOutOfOrderStalls(ids: readonly StallDoorId[]): void {
    for (const id of ALL_STALL_DOOR_IDS) {
      const entry = this.doors.get(id);
      if (!entry) continue;
      entry.outOfOrder = ids.includes(id);
      if (entry.outOfOrder && !entry.locked && !entry.isOpen) this.setStallDoorState(id, true, false);
    }
  }

  /**
   * A doorway the player may need (the tail never stands in one): where a body
   * keeps an outer door from closing (near its doorway or in a staff door's
   * swing), or right in front of a stall door.
   */
  isInDoorway(point: XZ): boolean {
    for (const entry of this.doors.values()) {
      if (entry.outer && isInOuterDoorSwing(entry, point)) return true;
    }
    const stallDoors = [
      ...ALL_STALL_DOOR_IDS.map((id) => this.getStallDoorCenter(id)),
      employeeStallPoint(STALL_LOCAL.doorZ),
    ];
    return stallDoors.some((door) => distanceOnFloor(point, door) <= STALL_DOOR_PLAYER_CLEAR_M);
  }

  /** The staff wing's lights and, in the same order, the ceiling panels that glow with them. */
  getStaffWingLights(): { lights: readonly THREE.PointLight[]; panels: readonly THREE.Mesh[] } {
    const { lights, panels } = this.staffWing;
    return { lights, panels };
  }

  /** Logical door state (the leaf may still be swinging). */
  isDoorOpen(id: DoorInteractableId): boolean {
    return this.doors.get(id)?.isOpen ?? false;
  }

  isDoorLocked(id: DoorInteractableId): boolean {
    return this.doors.get(id)?.locked ?? false;
  }

  getLockedDoors(): ReadonlySet<DoorInteractableId> {
    const locked = new Set<DoorInteractableId>();
    for (const entry of this.doors.values()) if (entry.locked) locked.add(entry.id);
    return locked;
  }

  /** World XZ centre of a stall door's closed leaf. */
  getStallDoorCenter(id: StallDoorId): { x: number; z: number } {
    return stallPoint(id, STALL_LOCAL.doorZ);
  }

  /** World XZ where someone stands inside a stall, clear of the toilet: its interior nav node. */
  getStallInteriorPoint(id: StallDoorId): { x: number; z: number } {
    return stallPoint(id, STALL_LOCAL.interiorZ);
  }

  /**
   * Traffic for the outer doors: a customer within 2.0 m of a restroom doorway
   * centre holds its door open (staff doors ignore customers), and an open door
   * never closes while the player or one of the `staff` (guards and workers)
   * stands within 1.2 m or in a staff door's swing. A door one of them opened
   * stays held until none is within 2.0 m, then closes once nobody is in the
   * swing, so the collider never comes back on an agent.
   * A self-closing door (a locked room's) also drops whoever opened it once
   * it has stood open `autoCloseSeconds` of `dt` with nobody in its doorway or
   * swing; anyone there restarts that clock.
   * Ruling R21: the player near a keycard doorway holds it only if he may open
   * it (it is in `playerDoors`), so a keyless player cannot keep it open behind
   * a guard; the player in its leaf's swing always holds it, so it never closes
   * on anyone. The vault's door and the fire exit he holds only from in their way;
   * once he is in the vault and clear of its door, that shuts behind him at once.
   */
  updateOuterDoorTraffic(
    agents: readonly XZ[],
    player: XZ,
    staff: readonly XZ[] = [],
    dt = 0,
    playerDoors: ReadonlySet<KeycardDoorId> = new Set(),
  ): void {
    for (const spec of DOOR_SPECS) {
      const { id, access, doorway, area, autoCloseSeconds, shutsBehindPlayer } = spec;
      if (access === 'stall') continue;
      const entry = this.doors.get(id);
      if (!entry) continue;
      const near = (p: XZ) => distanceOnFloor(p, doorway) <= OUTER_DOOR_NPC_RADIUS_M;
      entry.npcNear = mayOpen('customer', access) && agents.some(near);
      // A fire exit waits for anybody in its leaf's way, customers too, and for nobody else, or a crowd in the hall would hold it open.
      entry.guardInSwing = access === 'exit'
        ? [...staff, ...agents].some((p) => isInDoorSweep(entry, p))
        : staff.some((p) => isInOuterDoorSwing(entry, p));
      if (entry.guardOpened && !staff.some(near)) entry.guardOpened = false;
      const playerInSwing = access !== 'code' && access !== 'exit' && (!isKeycardDoorId(id) || playerDoors.has(id))
        ? isInOuterDoorSwing(entry, player)
        : isInDoorSweep(entry, player);
      if (autoCloseSeconds !== undefined) {
        if (!entry.isOpen || playerInSwing || entry.guardInSwing) {
          entry.clearSeconds = 0;
        } else {
          entry.clearSeconds += dt;
          const playerCameIn = shutsBehindPlayer === true && entry.playerWasOut && areaAt(player)?.id === area;
          if (playerCameIn || entry.clearSeconds >= autoCloseSeconds - 1e-9) {
            entry.playerOpen = entry.guardOpened = false;
            entry.clearSeconds = 0;
          }
        }
      }
      const open = resolveOuterDoorOpen({
        playerOpen: entry.playerOpen,
        npcNear: entry.npcNear,
        playerInSwing,
        guardInSwing: entry.guardInSwing,
        guardOpened: entry.guardOpened,
        currentlyOpen: entry.isOpen,
      });
      if (!open) entry.clearSeconds = 0;
      entry.playerWasOut = open && (entry.playerWasOut || areaAt(player)?.id !== area);
      if (open === entry.isOpen) continue;
      entry.isOpen = open;
      this.physics.setColliderEnabled(entry.collider, !entry.isOpen);
    }
  }

  getPlayerRestroom(pos: XZ): PlayerRestroomZone | null {
    return getPlayerRestroom(pos);
  }

  getPlayerStallState(pos: XZ): PlayerStallState {
    const zone = getPlayerRestroom(pos);
    if (!zone) return { insideStall: false, doorClosed: false, restroom: null, doorId: null };
    // Stall interior runs from the back wall to the closed door plane, between partitions.
    const insideStall = (along: number, across: number) => Math.abs(across) <= 0.6 &&
      along >= STALL_LOCAL.backWallZ && along <= STALL_LOCAL.doorZ;
    let restroom: PlayerStallState['restroom'];
    let doorId: DoorInteractableId | null = null;
    if (zone === 'employee_restroom') {
      restroom = 'employee';
      const { along, across } = employeeStallLocal(pos);
      if (insideStall(along, across)) doorId = 'employee_stall_door';
    } else {
      const { annex, stallKs, stallDoorId } = RESTROOM_ANNEXES.find((spec) => zoneOf(spec.annex) === zone)!;
      restroom = annex;
      const local = annexLayoutPoint(annex, pos);
      const i = stallKs.findIndex((k) => insideStall(local.x - STALL_ANCHOR_X, local.z - STALL_ZS[k]));
      if (i >= 0) doorId = stallDoorId(i);
    }
    if (!doorId) return { insideStall: false, doorClosed: false, restroom, doorId: null };
    const door = this.doors.get(doorId);
    const doorClosed = !!door && !door.isOpen &&
      Math.abs(door.currentAngle - door.closedAngle) < 0.01;
    return { insideStall: true, doorClosed, restroom, doorId };
  }

  /** In a stall whose door has swung shut: no guard gets anybody there. */
  isInShutStall(pos: XZ): boolean {
    const { insideStall, doorClosed } = this.getPlayerStallState(pos);
    return insideStall && doorClosed;
  }

  getDoorOpenStates(): Readonly<Record<DoorInteractableId, boolean>> {
    return {
      restroom_door: this.doors.get('restroom_door')?.isOpen ?? false,
      south_restroom_door: this.doors.get('south_restroom_door')?.isOpen ?? false,
      closet_door: this.doors.get('closet_door')?.isOpen ?? false,
      employee_door: this.doors.get('employee_door')?.isOpen ?? false,
      employee_restroom_door: this.doors.get('employee_restroom_door')?.isOpen ?? false,
      employee_stall_door: this.doors.get('employee_stall_door')?.isOpen ?? false,
      security_door: this.doors.get('security_door')?.isOpen ?? false,
      staff_wing_door: this.doors.get('staff_wing_door')?.isOpen ?? false,
      office_door: this.doors.get('office_door')?.isOpen ?? false,
      electrical_door: this.doors.get('electrical_door')?.isOpen ?? false,
      vault_lobby_door: this.doors.get('vault_lobby_door')?.isOpen ?? false,
      vault_door: this.doors.get('vault_door')?.isOpen ?? false,
      south_stairs_door: this.doors.get('south_stairs_door')?.isOpen ?? false,
      staff_wing_west_door: this.doors.get('staff_wing_west_door')?.isOpen ?? false,
      west_stairs_door: this.doors.get('west_stairs_door')?.isOpen ?? false,
      electrical_storage_door: this.doors.get('electrical_storage_door')?.isOpen ?? false,
      fire_exit_door: this.doors.get('fire_exit_door')?.isOpen ?? false,
      break_room_wing_door: this.doors.get('break_room_wing_door')?.isOpen ?? false,
      prize_cage_door: this.doors.get('prize_cage_door')?.isOpen ?? false,
      prize_cage_west_door: this.doors.get('prize_cage_west_door')?.isOpen ?? false,
      casino_restroom_door: this.doors.get('casino_restroom_door')?.isOpen ?? false,
      casino_stall_door_0: this.doors.get('casino_stall_door_0')?.isOpen ?? false,
      casino_stall_door_1: this.doors.get('casino_stall_door_1')?.isOpen ?? false,
      casino_stall_door_2: this.doors.get('casino_stall_door_2')?.isOpen ?? false,
      south_stall_door_0: this.doors.get('south_stall_door_0')?.isOpen ?? false,
      south_stall_door_1: this.doors.get('south_stall_door_1')?.isOpen ?? false,
      south_stall_door_2: this.doors.get('south_stall_door_2')?.isOpen ?? false,
      south_stall_door_3: this.doors.get('south_stall_door_3')?.isOpen ?? false,
      south_stall_door_4: this.doors.get('south_stall_door_4')?.isOpen ?? false,
      stall_door_0: this.doors.get('stall_door_0')?.isOpen ?? false,
      stall_door_1: this.doors.get('stall_door_1')?.isOpen ?? false,
      stall_door_2: this.doors.get('stall_door_2')?.isOpen ?? false,
      stall_door_3: this.doors.get('stall_door_3')?.isOpen ?? false,
      stall_door_4: this.doors.get('stall_door_4')?.isOpen ?? false,
    };
  }

  // ==========================================================================
  // Input, Lifecycle & Rendering
  // ==========================================================================

  requestPointerLock(): void {
    const el = this.renderer.domElement;
    if (!el.requestPointerLock) return;
    try {
      const result = el.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Pointer lock rejection is expected if user pressed Escape or not in user gesture.
        });
      }
    } catch {
      // Ignore pointer lock errors outside user gesture.
    }
  }

  exitPointerLock(): void {
    if (this.isPointerLocked() && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  isPointerLocked(): boolean {
    return document.pointerLockElement === this.renderer.domElement;
  }

  setMouseSensitivity(sensitivity: number): void {
    this.mouseSensitivity = Math.max(0.0002, Math.min(0.015, sensitivity));
  }

  setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (!enabled) {
      this.keys.clear();
    }
  }

  getStaminaState(): Readonly<StaminaState> {
    return {
      value: this.stamina.value,
      exhausted: this.stamina.exhausted,
    };
  }

  resetPlayerPosition(): void {
    this.hiding = false;
    this.sitting = null;
    this.physics.setPlayerPosition(SPAWN_POS.x, SPAWN_POS.y, SPAWN_POS.z);
    this.forgetPlayerMove();
    this.verticalVelocity = 0;
    this.grounded = true;
    this.stamina.value = 1;
    this.stamina.exhausted = false;
    this.yaw = SPAWN_YAW;
    this.pitch = 0;
    if (!this.cameraOverride) {
      this.camera.position.set(
        SPAWN_POS.x,
        SPAWN_POS.y + EYE_HEIGHT_M,
        SPAWN_POS.z,
      );
      this.applyCameraOrientation();
    }
  }

  update(
    dt: number,
    state: GameState,
    context?: InteractableContext,
    options?: { espressoActive?: boolean; paused?: boolean; stamina?: StaminaMods },
  ): InteractableHit | null {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);

    this.moveSample = null;
    if (!options?.paused) {
      this.playerHeadingAge += clampedDt;
      if (this.playerHeadingAge >= PLAYER_HEADING_SECONDS - 1e-9) this.playerHeading = null;
      this.hideCrates?.update(clampedDt);
      this.trolley?.model.update(clampedDt);
      if (this.sitting) this.stepGlide(clampedDt);
      if (this.inputEnabled && !this.cameraOverride && !this.sitting && !this.hiding) {
        this.updateMovement(clampedDt, options?.espressoActive, options?.stamina);
      } else {
        stepSprintStamina(
          this.stamina,
          false,
          false,
          clampedDt,
          options?.espressoActive,
          options?.stamina,
        );
      }
      this.diceTable?.update(clampedDt);
    }
    this.securityCameras.update(options?.paused ? 0 : clampedDt);

    // Smoothly animate the interactive doors
    for (const door of this.doors.values()) {
      const target = door.isOpen ? door.openAngle : door.closedAngle;
      const diff = target - door.currentAngle;
      if (Math.abs(diff) > 0.002) {
        door.currentAngle += diff * Math.min(1, clampedDt * 10);
        door.pivot.rotation.y = door.currentAngle;
      } else if (door.currentAngle !== target) {
        door.currentAngle = target;
        door.pivot.rotation.y = target;
      }
    }

    updateCabinetScreens(clampedDt);
    updateLiveScreenTextures();
    this.quotaBoard.update(state);

    if (this.cameraOverride || this.sitting || this.hiding) {
      return null;
    }

    return this.interactables.update(this.camera, state, LOCAL_PLAYER_ID, {
      ...context,
      doorOpenStates: this.getDoorOpenStates(),
      lockedDoors: this.getLockedDoors(),
    });
  }

  render(): void {
    const player = this.physics.getPlayerPosition();
    this.floorView.show(floorsInView(player), viewpoint(player));
    // At most one camera feed a frame, and only with the player in or at the security room.
    this.securityFeeds.update(this.renderer, this.scene,
      nearSecurityRoom(placeOfFeet(player)), this.securityCameras.isLampLit(), this.floorView);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.assignmentEpoch++;
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    document.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('blur', this.onWindowBlurBound);
    window.removeEventListener('resize', this.onResizeBound);

    this.exitPointerLock();
    this.keys.clear();
    clearLiveScreenTextures();
    clearCabinetScreenUpdaters();

    const { moneyWheel, casinoWar, monte, plinko } = this.casinoFixtures;
    for (const fixture of [moneyWheel, casinoWar, monte, ...plinko]) fixture.dispose();
    this.baccaratTable?.dispose();
    this.diceTable?.dispose();
    this.quotaBoard.dispose();
    this.physics.dispose();
    this.tvManager.dispose();
    this.recordPlates.dispose();
    this.cabinetStatus.dispose();
    this.clawStatus.dispose();
    this.clawOutage.dispose();
    this.jobProps.dispose();
    this.scavengeProps.dispose();
    this.jobBoardFace.dispose();
    this.lounge.dispose();
    this.jukeboxes.dispose();
    this.vendingMachines.dispose();
    this.casinoFurnishing.dispose();
    this.staffWing.dispose();
    // Before the scene sweep: the feeds hand the screens back their own materials.
    this.securityFeeds.dispose();
    this.securityCameras.dispose();
    this.trolley?.model.dispose();
    this.hideCrates.dispose();
    this.goodsLift.dispose();
    this.ventGrilles.dispose();
    this.lighting.dispose();

    disposeObjectTree(this.scene);
    disposeOutOfOrderTexture();

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  /** Applies the player's live key bindings to movement, sprint and jump. */
  setKeyBindings(bindings: KeyBindings): void {
    this.keyBindings = bindings;
    this.keys.clear();
  }

  private isActionHeld(action: KeyAction): boolean {
    return this.keys.has(normalizeCode(this.keyBindings[action]));
  }

  private updateMovement(dt: number, espressoActive?: boolean, stamina?: StaminaMods): void {
    let forwardInput = 0;
    let rightInput = 0;

    if (!this.movementHeld) {
      if (this.isActionHeld('moveForward')) forwardInput += 1;
      if (this.isActionHeld('moveBack')) forwardInput -= 1;
      if (this.isActionHeld('moveRight')) rightInput += 1;
      if (this.isActionHeld('moveLeft')) rightInput -= 1;

      if (this.isActionHeld('jump') && this.grounded) {
        this.verticalVelocity = JUMP_VELOCITY;
        this.grounded = false;
      }
    }

    const isHorizontalMoving = forwardInput !== 0 || rightInput !== 0;
    const wantsSprint = this.isActionHeld('sprint');
    const staminaStep = stepSprintStamina(
      this.stamina,
      wantsSprint,
      isHorizontalMoving,
      dt,
      espressoActive,
      stamina,
    );

    if (!isHorizontalMoving && this.grounded && this.verticalVelocity === 0) {
      return;
    }
    if (this.movementHeld && this.heldLanded) return;

    let dx = 0;
    let dz = 0;
    if (isHorizontalMoving) {
      const sinYaw = Math.sin(this.yaw);
      const cosYaw = Math.cos(this.yaw);

      // Forward on XZ plane is (-sin(yaw), 0, -cos(yaw))
      // Right on XZ plane is (cos(yaw), 0, -sin(yaw))
      const moveX = -sinYaw * forwardInput + cosYaw * rightInput;
      const moveZ = -cosYaw * forwardInput - sinYaw * rightInput;

      const len = Math.hypot(moveX, moveZ);
      const speed = staminaStep.canSprint
        ? SPRINT_SPEED * staminaStep.speedMultiplier
        : MOVE_SPEED;
      const step = speed * dt;

      dx = (moveX / len) * step;
      dz = (moveZ / len) * step;
    }

    if (!this.grounded || this.verticalVelocity !== 0) {
      this.verticalVelocity += GRAVITY * dt;
    }
    const dy = this.verticalVelocity * dt;

    this.desiredDelta.set(dx, dy, dz);
    const previous = this.physics.getPlayerPosition();
    const nextPos = this.physics.movePlayer(this.desiredDelta);
    if (isHorizontalMoving) {
      const moved = { x: nextPos.x - previous.x, z: nextPos.z - previous.z };
      this.moveSample = { desired: { x: dx, z: dz }, moved };
      const distance = Math.hypot(moved.x, moved.z);
      if (distance >= PLAYER_MOVE_MIN_M) {
        this.playerHeading = { x: moved.x / distance, z: moved.z / distance };
        this.playerHeadingAge = 0;
      }
    }

    // A head against a ceiling: the jump is over, or it would hang there until gravity caught up.
    if (this.physics.hitCeiling()) this.verticalVelocity = 0;

    if (this.verticalVelocity < 0 && this.physics.isOnGround()) this.verticalVelocity = 0;
    // Keep probing beneath furniture and moving bodies, without accumulating a fall while at rest.
    else if (this.verticalVelocity < -1 && this.physics.isGrounded() && previous.y - nextPos.y < 1e-4) this.verticalVelocity = -1;
    this.grounded = this.physics.isGrounded() && this.verticalVelocity <= 0;
    // Grounded comes a few centimetres early.
    this.heldLanded = this.grounded && previous.y - nextPos.y < 1e-4;

    this.camera.position.set(nextPos.x, nextPos.y + EYE_HEIGHT_M, nextPos.z);
  }

  private applyCameraOrientation(): void {
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }
}
