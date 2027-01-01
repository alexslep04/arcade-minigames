import * as THREE from 'three';
import { BYSTANDER_WITNESS_M, CUSTOMER_NPC_COUNT } from '../sim/config';
import type { MachineId } from '../sim/types';
import { CASINO_AREA } from './areas';
import type { AssetRegistry } from './assets';
import { applyWalkPose, findRig, walkPhaseRate, type CharacterRig } from './characterRig';
import {
  PLAYER_WAIT_GIVE_UP_S,
  bodyAt,
  createSteerState,
  crowdHold,
  stepSteer,
  walksIntoPlayer,
  type CrowdBody,
  type CrowdContext,
  type SteerInput,
  type SteerState,
  obstaclesAt,
  type XZ,
} from './crowd';
import { areaAt } from './doorRegistry';
import { moveToFloor } from './floorView';
import { CASINO_STAIRS, eyeLevelAt, floorOf, floorUnderfoot, floorsMeet, groundY, inRect, placeOf, placeOfEye, placeOfFeet, sameFloor, stairAt, type FloorId } from './floors';
import type { InteractableManager, MachineSlotInteractableId } from './interactables';
import type { CabinetAnchor } from './scene';
import { ReportMarkers } from './reportMarker';
import type { AnnexId } from './stallLayout';
import {
  RESTROOM_VISIT_CHANCE,
  STALL_DOOR_NPC_CLOSE_M,
  rollStallSeconds,
  type StallDoorId,
  type StallOccupancy,
} from './restroomTraffic';
import {
  CASINO_VISIT_CHANCE,
  rollGambleSeconds,
  type CasinoSeatSpot,
  type SeatOccupancy,
} from './casinoSeats';

/**
 * `gambling`: sitting or standing at a casino spot, or at a Token Tap bar or
 * lounge seat (spec 4.8). `reporting`: a tamper witness walking to Security
 * (spec 4.4); it waits at the end of its route.
 */
export type NpcActivity = 'roaming' | 'playing_machine' | 'lounging' | 'using_stall' | 'gambling' | 'reporting';

export type RestroomZone = `${AnnexId}_restroom`;

export type OccupiedCabinetId = MachineSlotInteractableId | MachineId;

export interface WaypointXZ {
  x: number;
  z: number;
  /** The middle one if missing. */
  floor?: FloorId;
  neighbors?: readonly number[];
  /** Customer-only restroom node: never a roaming destination or spawn point. */
  zone?: RestroomZone;
  /** Stall interior node: the stall door it sits behind. */
  stallId?: StallDoorId;
  /** Only a way through: nobody starts there, strolls there or has it as a patrol stop, so it shifts no draw. */
  passing?: boolean;
  /** The node on the floor below that it shares a patrol stop with. */
  over?: number;
}

export interface WaypointNode {
  x: number;
  z: number;
  /** The middle one if missing. */
  floor?: FloorId;
  neighbors: number[];
  zone?: RestroomZone;
  stallId?: StallDoorId;
  passing?: boolean;
  over?: number;
}

/** What a customer needs to use a restroom stall. */
export interface NpcRestroomContext {
  occupancy: StallOccupancy;
  /** False while the player is inside the stall or within 0.9 m of its door centre. */
  canCloseStall(id: StallDoorId): boolean;
  setStallDoor(id: StallDoorId, open: boolean, locked: boolean): void;
  /** Live door state: a customer never walks through a closed stall door. */
  isStallDoorOpen(id: StallDoorId): boolean;
  /** World XZ centre of the stall's closed door leaf. */
  stallDoorCenter(id: StallDoorId): { x: number; z: number };
}

/**
 * Spec 3.8: what a customer needs to gamble in a Lucky Lounge seat. Spots of
 * kind `stool` or `couch` are the Token Tap bar and lounge seats (spec 4.8).
 */
export interface NpcCasinoContext {
  occupancy: SeatOccupancy;
  spots: readonly CasinoSeatSpot[];
}

export interface MachineSpot {
  slotId: MachineSlotInteractableId;
  machineId: MachineId;
  x: number;
  z: number;
  yaw: number;
}

export interface NpcAgentState {
  id: string;
  activity: NpcActivity;
  floor?: FloorId;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  path: WaypointXZ[];
  targetSlotId: MachineSlotInteractableId | null;
  targetMachineId: MachineId | null;
  /** Stall reserved (walking to it) or occupied (using_stall) by this NPC. */
  targetStallId: StallDoorId | null;
  /** Stall just left: its door is closed behind the customer once clear of it. */
  exitingStallId: StallDoorId | null;
  /** Casino spot reserved (walking to it) or occupied (gambling) by this NPC. */
  targetSeatId: string | null;
  stateTimer: number;
  distracted: boolean;
  animPhase: number;
}

/** Moved to the sim (spec 3.5: one purse per customer); re-exported for world callers. */
export { CUSTOMER_NPC_COUNT };
/** Spec 4.8: chance a customer picking its next destination heads for a free bar or lounge seat. */
export const BAR_VISIT_CHANCE = 0.25;
/** Bar stools and couch seats (Token Tap and casino) take bar visits; every other spot is a casino spot. */
const isBarSeat = (spot: CasinoSeatSpot) => spot.kind === 'couch' || spot.kind === 'stool';

/** Seeded bar visit length: 20–45 s. */
export function rollBarVisitSeconds(rng: () => number): number {
  return 20 + rng() * 25;
}
const WALK_SPEED_MPS = 1.6;
/** Spec 4.4: a reporter heads for Security at a brisk walk. */
export const REPORTER_WALK_SPEED_MPS = 2.4;
const ARRIVAL_RADIUS_M = 0.15;
/** Spec 4.8: still seated poses (no card flick): mesh lift, hip and shoulder pitch. */
export const COUCH_POSE = { y: -0.22, leg: -1.25, arm: -0.25 } as const;
const STOOL_POSE = { y: 0.1, leg: -1.0, arm: -0.85 } as const;
const MACHINE_PICK_CHANCE = 0.55;
/** A way round the player needs this much clear floor to each side: the tightest nav edges leave 0.21 m. */
const DETOUR_CLEAR_RADIUS_M = 0.2;
const DETOUR_SAMPLE_M = 0.1;
/** Anyone held whose body moves slower than this is drawn standing, not walking on the spot. */
export const SHUFFLE_SPEED_MPS = 0.3;
const WITNESS_CONE_COS = Math.cos(55 * Math.PI / 180);

/** Whether someone standing at `at`, facing `yaw`, sees `eye`: on the same floor, within `rangeM`, in a 110 degree forward cone, nothing between. */
export function witnesses(
  at: XZ, yaw: number, eye: THREE.Vector3, world: InteractableManager, rangeM = BYSTANDER_WITNESS_M,
): boolean {
  if (!floorsMeet(at, placeOfEye(eye))) return false;
  const origin = new THREE.Vector3(at.x, eyeLevelAt(at), at.z);
  const dx = eye.x - at.x;
  const dz = eye.z - at.z;
  const facing = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  return origin.distanceTo(eye) <= rangeM && facing >= Math.hypot(dx, dz) * WITNESS_CONE_COS
    && world.hasLineOfSight(origin, eye);
}

export const RETRO_PALETTE: ReadonlyArray<{ shirt: number; hat: number }> = [
  { shirt: 0x00bbf9, hat: 0xfee440 },
  { shirt: 0xff006e, hat: 0x00f5d4 },
  { shirt: 0x8338ec, hat: 0xffbe0b },
  { shirt: 0x06d6a0, hat: 0xef476f },
  { shirt: 0xfb5607, hat: 0x3a86ff },
  { shirt: 0xffbe0b, hat: 0x7209b7 },
  { shirt: 0xef476f, hat: 0x118ab2 },
  { shirt: 0x3a86ff, hat: 0xff006e },
  { shirt: 0x00f5d4, hat: 0x8338ec },
  { shirt: 0x9b5de5, hat: 0x06d6a0 },
  { shirt: 0xf15bb5, hat: 0x00bbf9 },
  { shirt: 0x00e5ff, hat: 0xfb5607 },
  { shirt: 0x8ac926, hat: 0xff006e },
  { shirt: 0xff595e, hat: 0xfee440 },
];

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function pickRandomItem<T>(items: readonly T[], rng: () => number): T {
  const index = Math.min(
    items.length - 1,
    Math.max(0, Math.floor(rng() * items.length)),
  );
  return items[index];
}

function hasNavigationEdges(waypoints: readonly WaypointXZ[]): boolean {
  return waypoints.some(
    (wp) => Array.isArray(wp.neighbors) && wp.neighbors.length > 0,
  );
}

/**
 * The nearest waypoint on the point's own side of the restroom walls: a restroom's for a point in
 * it, an open floor one for any other. The slots' stands are nearer to the casino restroom's stalls,
 * behind the wall, than to the aisle's nodes. The casino lies over the food court, so a node counts only on the point's own floor.
 */
function findNearestWaypointIndex(
  at: XZ,
  waypoints: readonly WaypointXZ[],
): number {
  const { x, z } = at;
  const area = areaAt(at);
  const stair = stairAt(at);
  const zone = area?.customers ? area.id : undefined;
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < waypoints.length; i++) {
    const wp = waypoints[i];
    if (wp.zone !== zone || !sameFloor(wp, at)) continue;
    if (stair && wp.x !== stair.bottom.x) continue;
    if (!stair && stairAt(wp)) continue;
    // A bottom landing in the east corridor can be nearer to a cabinet across
    // the wall than the aisle is. Enter the corridor through its centre node.
    if (!stair && at.x < 13 && CASINO_STAIRS.some(({ bottom }) => wp.x === bottom.x && wp.z === bottom.z)) continue;
    const dx = waypoints[i].x - x;
    const dz = waypoints[i].z - z;
    const distSq = dx * dx + dz * dz;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Computes a BFS shortest-path node index sequence between two waypoint indices.
 * Returns null if no graph path exists.
 */
export function findWaypointIndexPath(
  waypoints: readonly WaypointXZ[],
  startIdx: number,
  goalIdx: number,
  canTraverse?: (from: WaypointXZ, to: WaypointXZ) => boolean,
): number[] | null {
  if (
    startIdx < 0 ||
    startIdx >= waypoints.length ||
    goalIdx < 0 ||
    goalIdx >= waypoints.length
  ) {
    return null;
  }
  if (startIdx === goalIdx) {
    return [startIdx];
  }

  const visited = new Uint8Array(waypoints.length);
  const parent = new Int32Array(waypoints.length).fill(-1);
  const queue: number[] = [startIdx];
  visited[startIdx] = 1;

  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    const neighbors = waypoints[current].neighbors;
    if (!neighbors) continue;

    for (const next of neighbors) {
      if (next < 0 || next >= waypoints.length || visited[next] === 1) {
        continue;
      }
      if (canTraverse && !canTraverse(waypoints[current], waypoints[next])) continue;
      visited[next] = 1;
      parent[next] = current;
      if (next === goalIdx) {
        const path: number[] = [];
        let cursor = goalIdx;
        while (cursor !== -1) {
          path.push(cursor);
          cursor = parent[cursor];
        }
        path.reverse();
        return path;
      }
      queue.push(next);
    }
  }

  return null;
}

function buildRouteToDestination(
  from: XZ,
  destination: XZ,
  waypoints: readonly WaypointXZ[],
  goalWaypointIndex?: number,
): WaypointXZ[] {
  const { x: fromX, z: fromZ } = from;
  const { x: destX, z: destZ } = destination;
  if (waypoints.length === 0 || !hasNavigationEdges(waypoints)) {
    return [placeOf(destination)];
  }

  const startIdx = findNearestWaypointIndex(from, waypoints);
  const goalIdx =
    goalWaypointIndex !== undefined
      ? goalWaypointIndex
      : findNearestWaypointIndex(destination, waypoints);

  const indexPath = findWaypointIndexPath(waypoints, startIdx, goalIdx);
  if (!indexPath || indexPath.length === 0) {
    return [placeOf(destination)];
  }

  const route: WaypointXZ[] = [];
  for (let i = 0; i < indexPath.length; i++) {
    const wp = waypoints[indexPath[i]];
    // Skip the starting node if the NPC is already standing right on it
    if (
      i === 0 &&
      Math.hypot(wp.x - fromX, wp.z - fromZ) <= ARRIVAL_RADIUS_M
    ) {
      continue;
    }
    route.push(placeOf(wp));
  }

  const last = route[route.length - 1];
  if (!last || Math.hypot(last.x - destX, last.z - destZ) > 1e-3) {
    route.push(placeOf(destination));
  }

  return route;
}

function isSpotOccupiedByPlayer(
  slotId: MachineSlotInteractableId | null,
  machineId: MachineId | null,
  occupiedByPlayer: OccupiedCabinetId | null,
): boolean {
  if (occupiedByPlayer === null) return false;
  if (slotId !== null && slotId === occupiedByPlayer) return true;
  if (
    !occupiedByPlayer.startsWith('cabinet_') &&
    machineId !== null &&
    machineId === occupiedByPlayer
  ) {
    return true;
  }
  return false;
}

function assignNpcRoute(
  npc: NpcAgentState,
  destX: number,
  destZ: number,
  slotId: MachineSlotInteractableId | null,
  machineId: MachineId | null,
  waypoints: readonly WaypointXZ[],
  goalWaypointIndex?: number,
  floor = goalWaypointIndex === undefined ? 0 : floorOf(waypoints[goalWaypointIndex]),
): void {
  const route = buildRouteToDestination(npc, { x: destX, z: destZ, floor }, waypoints, goalWaypointIndex);
  npc.targetSlotId = slotId;
  npc.targetMachineId = machineId;
  if (route.length > 0) {
    npc.targetX = route[0].x;
    npc.targetZ = route[0].z;
    npc.path = route.slice(1);
  } else {
    npc.targetX = destX;
    npc.targetZ = destZ;
    npc.path = [];
  }
}

function pickFreeWaypoint(
  npc: NpcAgentState,
  waypoints: readonly WaypointXZ[],
  rng: () => number,
): boolean {
  if (waypoints.length === 0) return false;
  // Restroom nodes are only reached through a stall reservation.
  const roamable = waypoints
    .map((wp, index) => ({ wp, index }))
    .filter(({ wp }) => wp.zone === undefined && !wp.passing && !stairAt(wp));
  const indexed = roamable.length > 0 ? roamable : waypoints.map((wp, index) => ({ wp, index }));
  const farWaypoints = indexed.filter(
    ({ wp }) => Math.hypot(wp.x - npc.x, wp.z - npc.z) > 0.3,
  );
  const pool = farWaypoints.length > 0 ? farWaypoints : indexed;
  const chosen = pickRandomItem(pool, rng);
  assignNpcRoute(
    npc,
    chosen.wp.x,
    chosen.wp.z,
    null,
    null,
    waypoints,
    chosen.index,
  );
  return true;
}

/** Reserves a free stall (the casino's own first, there), opens its door and routes to the stall interior node. */
function tryStartStallVisit(
  npc: NpcAgentState,
  waypoints: readonly WaypointXZ[],
  restroom: NpcRestroomContext,
  rng: () => number,
): boolean {
  // The food court and the casino above it share the east restroom.
  const east = inRect(npc, { ...CASINO_AREA, floor: floorOf(npc) });
  const id = restroom.occupancy.pickFree(rng, east ? 'casino' : undefined);
  if (!id) return false;
  const goal = waypoints.findIndex((wp) => wp.stallId === id);
  if (goal < 0 || !restroom.occupancy.reserve(id, npc.id)) return false;
  // Open it so the customer visibly walks in.
  restroom.setStallDoor(id, true, false);
  npc.targetStallId = id;
  assignNpcRoute(npc, waypoints[goal].x, waypoints[goal].z, null, null, waypoints, goal);
  return true;
}

/** Drops a stall reservation and heads back out of the restroom. */
function abandonStall(
  npc: NpcAgentState,
  waypoints: readonly WaypointXZ[],
  restroom: NpcRestroomContext | undefined,
  rng: () => number,
): void {
  if (npc.targetStallId !== null) restroom?.occupancy.release(npc.targetStallId, npc.id);
  npc.targetStallId = null;
  npc.activity = 'roaming';
  npc.distracted = false;
  if (!pickFreeWaypoint(npc, waypoints, rng)) {
    npc.targetX = npc.x;
    npc.targetZ = npc.z;
    npc.path = [];
  }
}

/**
 * Spec 3.8/4.8: reserves a free bar seat (`bar`) or casino spot and routes to
 * it through the nearest node, the spot's approach and its entry point.
 */
function tryStartCasinoVisit(
  npc: NpcAgentState,
  waypoints: readonly WaypointXZ[],
  casino: NpcCasinoContext,
  rng: () => number,
  bar: boolean,
): boolean {
  const spot = casino.occupancy.pickFree(casino.spots.filter((candidate) => isBarSeat(candidate) === bar), rng);
  if (!spot || !casino.occupancy.reserve(spot.id, npc.id)) return false;
  npc.targetSeatId = spot.id;
  // Customers only enter the lounge through roamable nodes, never a restroom node.
  let goal: number | undefined;
  let best = Infinity;
  waypoints.forEach((wp, index) => {
    const distance = Math.hypot(wp.x - spot.approach.x, wp.z - spot.approach.z);
    if (wp.zone === undefined && sameFloor(wp, spot) && distance < best) {
      best = distance;
      goal = index;
    }
  });
  assignNpcRoute(npc, spot.approach.x, spot.approach.z, null, null, waypoints, goal);
  let last = npc.path.length > 0 ? npc.path[npc.path.length - 1] : { x: npc.targetX, z: npc.targetZ };
  for (const point of [spot.entry, spot]) {
    if (Math.hypot(point.x - last.x, point.z - last.z) <= 1e-6) continue;
    npc.path.push(placeOf({ ...point, floor: spot.floor }));
    last = point;
  }
  return true;
}

/** Drops a casino reservation or seat and roams off. */
function leaveCasinoSeat(
  npc: NpcAgentState,
  waypoints: readonly WaypointXZ[],
  casino: NpcCasinoContext | undefined,
  rng: () => number,
): void {
  const id = npc.targetSeatId;
  const spot = id !== null ? casino?.spots.find((candidate) => candidate.id === id) : undefined;
  if (id !== null) casino?.occupancy.release(id, npc.id);
  npc.targetSeatId = null;
  npc.activity = 'roaming';
  npc.distracted = false;
  // On the spot: step back out the way we came in (entry, then the aisle
  // approach) and route on from there, so the walk never cuts through a table.
  const onSpot = spot !== undefined && Math.hypot(npc.x - spot.x, npc.z - spot.z) <= ARRIVAL_RADIUS_M;
  const { x, z } = npc;
  if (onSpot) {
    npc.x = spot.approach.x;
    npc.z = spot.approach.z;
  }
  const routed = pickFreeWaypoint(npc, waypoints, rng);
  npc.x = x;
  npc.z = z;
  if (!routed) {
    npc.targetX = npc.x;
    npc.targetZ = npc.z;
    npc.path = [];
    return;
  }
  if (onSpot) stepOutOfSpot(npc, spot);
}

/**
 * Prefixes the NPC's route with the spot's entry and aisle approach, so a
 * customer leaving a casino spot never walks through its table.
 */
function stepOutOfSpot(npc: NpcAgentState, spot: CasinoSeatSpot): void {
  const route = [
    { ...spot.entry, floor: spot.floor }, { ...spot.approach, floor: spot.floor },
    { x: npc.targetX, z: npc.targetZ, floor: npc.floor }, ...npc.path,
  ];
  const deduped: WaypointXZ[] = [];
  for (const point of route) {
    const prev = deduped[deduped.length - 1] ?? { x: npc.x, z: npc.z };
    if (Math.hypot(point.x - prev.x, point.z - prev.z) > 1e-6) deduped.push(placeOf(point));
  }
  npc.targetX = deduped[0]?.x ?? npc.x;
  npc.targetZ = deduped[0]?.z ?? npc.z;
  npc.path = deduped.slice(1);
}

/**
 * Drops the destination, with any stall or seat reservation, and roams off elsewhere. A
 * reporter goes on reporting: once there, it is sent to the guard again. With `canWalk` the
 * new way uses only legs that pass it; if there is none, the customer keeps the old one.
 */
export function giveUpDestination(
  npc: NpcAgentState,
  waypoints: readonly WaypointXZ[],
  restroom: NpcRestroomContext | undefined,
  casino: NpcCasinoContext | undefined,
  rng: () => number,
  canWalk?: (from: XZ, to: XZ) => boolean,
): void {
  const detour = canWalk ? pickDetour(npc, waypoints, rng, canWalk) : null;
  if (canWalk && !detour) return;
  if (npc.targetStallId !== null) restroom?.occupancy.release(npc.targetStallId, npc.id);
  if (npc.targetSeatId !== null) casino?.occupancy.release(npc.targetSeatId, npc.id);
  npc.targetStallId = npc.targetSeatId = null;
  npc.targetSlotId = npc.targetMachineId = null;
  if (detour) {
    npc.targetX = detour[0].x;
    npc.targetZ = detour[0].z;
    npc.path = detour.slice(1);
  } else if (!pickFreeWaypoint(npc, waypoints, rng)) {
    npc.targetX = npc.x;
    npc.targetZ = npc.z;
    npc.path = [];
  }
}

/** A route to a random waypoint over legs that pass `canWalk`, the first one from where the NPC stands. */
function pickDetour(
  npc: NpcAgentState,
  waypoints: readonly WaypointXZ[],
  rng: () => number,
  canWalk: (from: XZ, to: XZ) => boolean,
): WaypointXZ[] | null {
  const distance = (wp: WaypointXZ) => Math.hypot(wp.x - npc.x, wp.z - npc.z);
  let start = -1;
  waypoints.forEach((wp, i) => {
    // Never by way of a stall: its door may be shut.
    if (!sameFloor(wp, npc) || wp.stallId || (start >= 0 && distance(wp) >= distance(waypoints[start]))) return;
    if (canWalk(npc, wp)) start = i;
  });
  if (start < 0) return null;
  // Breadth first over everything within reach: each waypoint's way back to the start.
  const cameFrom = new Map<number, number>([[start, -1]]);
  for (const current of cameFrom.keys()) {
    for (const next of waypoints[current].neighbors ?? []) {
      if (!cameFrom.has(next) && canWalk(waypoints[current], waypoints[next])) cameFrom.set(next, current);
    }
  }
  const goals = waypoints.map((_, i) => i)
    .filter((i) => cameFrom.has(i) && waypoints[i].zone === undefined && !waypoints[i].passing && !stairAt(waypoints[i]) && distance(waypoints[i]) > 0.3);
  if (goals.length === 0) return null;
  const route: WaypointXZ[] = [];
  for (let i = pickRandomItem(goals, rng); i >= 0; i = cameFrom.get(i)!) {
    route.unshift(placeOf(waypoints[i]));
  }
  return route;
}

/** Whether a customer can walk straight from `a` to `b`: clear floor, and not into the player. */
function clearWayRound(crowd: CrowdContext, a: XZ, b: XZ): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  const { player } = crowd;
  if (!floorsMeet(a, b)) return false;
  const floor = obstaclesAt(crowd, a);
  if (player && walksIntoPlayer(player, a, b)) return false;
  const steps = Math.max(1, Math.ceil(length / DETOUR_SAMPLE_M));
  for (let i = 0; i <= steps; i++) {
    if (floor.blockedDisc(a.x + (dx * i) / steps, a.z + (dz * i) / steps, DETOUR_CLEAR_RADIUS_M)) return false;
  }
  return true;
}

function pickNextDestination(
  npc: NpcAgentState,
  waypoints: readonly WaypointXZ[],
  machineSpots: readonly MachineSpot[],
  occupiedByPlayer: OccupiedCabinetId | null,
  takenSlots: ReadonlySet<string> | undefined,
  rng: () => number,
  restroom?: NpcRestroomContext,
  casino?: NpcCasinoContext,
): void {
  if (restroom && rng() < RESTROOM_VISIT_CHANCE && tryStartStallVisit(npc, waypoints, restroom, rng)) {
    return;
  }
  // Spec 4.8: the bar visit roll comes first, and only where there is a bar.
  if (casino && casino.spots.some(isBarSeat) && rng() < BAR_VISIT_CHANCE &&
    tryStartCasinoVisit(npc, waypoints, casino, rng, true)) {
    return;
  }
  if (casino && rng() < CASINO_VISIT_CHANCE && tryStartCasinoVisit(npc, waypoints, casino, rng, false)) {
    return;
  }

  const availableSpots = machineSpots.filter(
    (spot) =>
      !isSpotOccupiedByPlayer(spot.slotId, spot.machineId, occupiedByPlayer) &&
      !takenSlots?.has(spot.slotId),
  );

  if (rng() < MACHINE_PICK_CHANCE && availableSpots.length > 0) {
    const spot = pickRandomItem(availableSpots, rng);
    assignNpcRoute(npc, spot.x, spot.z, spot.slotId, spot.machineId, waypoints);
    return;
  }

  if (pickFreeWaypoint(npc, waypoints, rng)) {
    return;
  }

  if (availableSpots.length > 0) {
    const spot = pickRandomItem(availableSpots, rng);
    assignNpcRoute(npc, spot.x, spot.z, spot.slotId, spot.machineId, waypoints);
    return;
  }

  npc.targetX = npc.x;
  npc.targetZ = npc.z;
  npc.path = [];
  npc.targetSlotId = null;
  npc.targetMachineId = null;
}

/**
 * Walks toward the current target at `speed`, taking the next hop on arrival.
 * Returns true once the whole route has been walked.
 */
function advanceAlongRoute(npc: NpcAgentState, dt: number, speed: number): boolean {
  const dx = npc.targetX - npc.x;
  const dz = npc.targetZ - npc.z;
  const dist = Math.hypot(dx, dz);

  if (dist > 1e-4) {
    const desiredYaw = Math.atan2(dx, dz);
    npc.yaw += shortestAngleDiff(npc.yaw, desiredYaw) * Math.min(1, dt * 10);
    const step = Math.min(dist, speed * dt);
    npc.x += (dx / dist) * step;
    npc.z += (dz / dist) * step;
    npc.floor = floorUnderfoot(npc);
  }

  if (Math.hypot(npc.targetX - npc.x, npc.targetZ - npc.z) > ARRIVAL_RADIUS_M) return false;
  if (npc.path.length > 0) {
    const nextHop = npc.path.shift()!;
    npc.targetX = nextHop.x;
    npc.targetZ = nextHop.z;
    return false;
  }
  return true;
}

/** On the last hop and within the arrival radius of it. */
function routeWalked(npc: NpcAgentState): boolean {
  return npc.path.length === 0 &&
    Math.hypot(npc.targetX - npc.x, npc.targetZ - npc.z) <= ARRIVAL_RADIUS_M;
}

/** Sitting, playing or in a stall: the body stays on its spot. */
const isFixed = ({ activity }: NpcAgentState): boolean =>
  activity === 'playing_machine' || activity === 'gambling' || activity === 'using_stall';

/** The route point being walked to, or null when standing. */
function walkTarget(npc: NpcAgentState): XZ | null {
  if (npc.activity !== 'roaming' && npc.activity !== 'reporting') return null;
  const { targetX: x, targetZ: z } = npc;
  return Math.hypot(x - npc.x, z - npc.z) > 1e-4 ? { x, z, floor: npc.floor } : null;
}

/** What the crowd steers a customer by. */
function steerInput(npc: NpcAgentState): SteerInput {
  return {
    id: npc.id, kind: 'customer', x: npc.x, z: npc.z, floor: npc.floor,
    target: walkTarget(npc), fixed: isFixed(npc), pursuing: false,
  };
}

/**
 * Creates a deterministic initial customer NPC state at the given XZ spawn position.
 */
export function createCustomerNpcState(
  id: string,
  spawnX: number,
  spawnZ: number,
): NpcAgentState {
  return {
    id,
    activity: 'roaming',
    x: spawnX,
    z: spawnZ,
    yaw: 0,
    targetX: spawnX,
    targetZ: spawnZ,
    path: [],
    targetSlotId: null,
    targetMachineId: null,
    targetStallId: null,
    exitingStallId: null,
    targetSeatId: null,
    stateTimer: 0,
    distracted: false,
    animPhase: 0,
  };
}

/**
 * Advances a single customer NPC state machine by `dt` seconds.
 * Returns the slot whose machine session ran out during this step, else null.
 * With `hold` a walking customer stays where it is, but every timer still runs.
 */
export function stepNpcAgent(
  npc: NpcAgentState,
  dt: number,
  waypoints: readonly WaypointXZ[],
  machineSpots: readonly MachineSpot[],
  occupiedByPlayer: OccupiedCabinetId | null,
  takenSlots?: ReadonlySet<string>,
  rng: () => number = Math.random,
  restroom?: NpcRestroomContext,
  casino?: NpcCasinoContext,
  hold = false,
): MachineSlotInteractableId | null {
  if (dt <= 0) return null;

  npc.animPhase += dt;

  // Close the stall door behind us once clear of it, unless the player is in
  // or at that stall, or another customer has already reserved it.
  if (npc.exitingStallId !== null) {
    const id = npc.exitingStallId;
    const door = restroom?.stallDoorCenter(id);
    if (!restroom || !door) {
      npc.exitingStallId = null;
    } else if (Math.hypot(npc.x - door.x, npc.z - door.z) >= STALL_DOOR_NPC_CLOSE_M) {
      if (restroom.canCloseStall(id) && restroom.occupancy.holderOf(id) === null) {
        restroom.setStallDoor(id, false, false);
      }
      npc.exitingStallId = null;
    }
  }

  if (npc.activity === 'using_stall') {
    npc.stateTimer -= dt;
    if (npc.stateTimer <= 0) {
      if (npc.targetStallId !== null) {
        restroom?.setStallDoor(npc.targetStallId, true, false);
        npc.exitingStallId = npc.targetStallId;
      }
      abandonStall(npc, waypoints, restroom, rng);
    }
    return null;
  }

  if (npc.activity === 'playing_machine') {
    if (
      isSpotOccupiedByPlayer(
        npc.targetSlotId,
        npc.targetMachineId,
        occupiedByPlayer,
      )
    ) {
      npc.activity = 'roaming';
      npc.distracted = false;
      npc.targetSlotId = null;
      npc.targetMachineId = null;
      if (!pickFreeWaypoint(npc, waypoints, rng)) {
        npc.targetX = npc.x;
        npc.targetZ = npc.z;
        npc.path = [];
      }
      return null;
    }

    npc.stateTimer -= dt;
    if (npc.stateTimer <= 0) {
      const finishedSlotId = npc.targetSlotId;
      npc.activity = 'roaming';
      npc.distracted = false;
      npc.targetSlotId = null;
      npc.targetMachineId = null;
      pickNextDestination(
        npc,
        waypoints,
        machineSpots,
        occupiedByPlayer,
        takenSlots,
        rng,
        restroom,
        casino,
      );
      return finishedSlotId;
    }
    return null;
  }

  if (npc.activity === 'lounging') {
    npc.stateTimer -= dt;
    if (npc.stateTimer <= 0) {
      npc.activity = 'roaming';
      npc.distracted = false;
      npc.targetSlotId = null;
      npc.targetMachineId = null;
      pickNextDestination(
        npc,
        waypoints,
        machineSpots,
        occupiedByPlayer,
        takenSlots,
        rng,
        restroom,
        casino,
      );
    }
    return null;
  }

  if (npc.activity === 'gambling') {
    npc.stateTimer -= dt;
    if (npc.stateTimer <= 0) leaveCasinoSeat(npc, waypoints, casino, rng);
    return null;
  }

  if (npc.activity === 'reporting') {
    if (!hold) advanceAlongRoute(npc, dt, REPORTER_WALK_SPEED_MPS);
    return null;
  }

  // 'roaming'
  // Heading to a stall: give it up the moment the player takes it or shuts its
  // door, so the customer never walks through the leaf into the player's stall.
  if (
    npc.targetStallId !== null && restroom &&
    (restroom.occupancy.isPlayerStall(npc.targetStallId) ||
      !restroom.isStallDoorOpen(npc.targetStallId))
  ) {
    abandonStall(npc, waypoints, restroom, rng);
  }

  if (hold || !advanceAlongRoute(npc, dt, WALK_SPEED_MPS)) return null;

  if (npc.targetStallId !== null) {
    const id = npc.targetStallId;
    if (restroom && restroom.occupancy.occupy(id, npc.id) && restroom.canCloseStall(id)) {
      npc.activity = 'using_stall';
      npc.stateTimer = rollStallSeconds(rng);
      npc.distracted = true;
      // Stand on the stall node and face the door: its only neighbour is the spine node outside.
      const stallNode = waypoints.find((wp) => wp.stallId === id);
      if (stallNode) {
        npc.x = stallNode.x;
        npc.z = stallNode.z;
      }
      const outside = stallNode?.neighbors?.[0];
      if (outside !== undefined && waypoints[outside]) {
        npc.yaw = Math.atan2(waypoints[outside].x - npc.x, waypoints[outside].z - npc.z);
      }
      restroom.setStallDoor(id, false, true);
      return null;
    }
    abandonStall(npc, waypoints, restroom, rng);
    return null;
  }

  if (npc.targetSeatId !== null) {
    const id = npc.targetSeatId;
    const spot = casino?.spots.find((candidate) => candidate.id === id);
    if (casino && spot && casino.occupancy.occupy(id, npc.id)) {
      npc.activity = 'gambling';
      npc.stateTimer = isBarSeat(spot) ? rollBarVisitSeconds(rng) : rollGambleSeconds(rng);
      npc.distracted = true;
      npc.x = spot.x;
      npc.z = spot.z;
      npc.yaw = spot.yaw;
      return null;
    }
    leaveCasinoSeat(npc, waypoints, casino, rng);
    return null;
  }

  const targetSlotId = npc.targetSlotId;
  const matchedSpot =
    targetSlotId !== null
      ? machineSpots.find((spot) => spot.slotId === targetSlotId)
      : undefined;

  if (
    matchedSpot &&
    targetSlotId !== null &&
    !isSpotOccupiedByPlayer(
      matchedSpot.slotId,
      matchedSpot.machineId,
      occupiedByPlayer,
    ) &&
    !takenSlots?.has(targetSlotId)
  ) {
    npc.activity = 'playing_machine';
    npc.x = matchedSpot.x;
    npc.z = matchedSpot.z;
    npc.yaw = matchedSpot.yaw;
    npc.targetMachineId = matchedSpot.machineId;
    npc.distracted = true;
    npc.stateTimer = 8 + rng() * 10;
    return null;
  }

  npc.activity = 'lounging';
  npc.targetSlotId = null;
  npc.targetMachineId = null;
  npc.distracted = false;
  npc.stateTimer = 3 + rng() * 5;
  return null;
}

function isTintableStandardOrBasic(
  mat: THREE.Material,
): mat is THREE.MeshStandardMaterial | THREE.MeshBasicMaterial {
  return (
    mat instanceof THREE.MeshStandardMaterial ||
    mat instanceof THREE.MeshBasicMaterial
  );
}

function cloneAndTintCustomerMesh(
  root: THREE.Object3D,
  paletteIndex: number,
): void {
  const colors = RETRO_PALETTE[paletteIndex % RETRO_PALETTE.length];
  const clonedMaterials = new Map<THREE.Material, THREE.Material>();

  const cloneMaterial = (mat: THREE.Material): THREE.Material => {
    const existing = clonedMaterials.get(mat);
    if (existing) return existing;
    const copy = mat.clone();
    clonedMaterials.set(mat, copy);
    return copy;
  };

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.material) return;

    const role = obj.userData?.tintRole as string | undefined;
    const isShirt =
      role === 'shirt' ||
      (!role && /torso|shirt|sleeve/i.test(obj.name));
    const isHat =
      role === 'hat' || (!role && /hat|cap/i.test(obj.name));

    const applyCloneAndTint = (mat: THREE.Material): THREE.Material => {
      const cloned = cloneMaterial(mat);
      if (isTintableStandardOrBasic(cloned)) {
        if (isShirt) {
          cloned.color.setHex(colors.shirt);
        } else if (isHat) {
          cloned.color.setHex(colors.hat);
        }
      }
      return cloned;
    };

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(applyCloneAndTint);
    } else {
      obj.material = applyCloneAndTint(obj.material);
    }
  });

  if (root.userData.shirtMaterial instanceof THREE.Material) {
    root.userData.shirtMaterial =
      clonedMaterials.get(root.userData.shirtMaterial) ??
      root.userData.shirtMaterial;
  }
  if (root.userData.hatMaterial instanceof THREE.Material) {
    root.userData.hatMaterial =
      clonedMaterials.get(root.userData.hatMaterial) ??
      root.userData.hatMaterial;
  }
  if (root.userData.pantsMaterial instanceof THREE.Material) {
    root.userData.pantsMaterial =
      clonedMaterials.get(root.userData.pantsMaterial) ??
      root.userData.pantsMaterial;
  }
}

interface NpcEntry {
  state: NpcAgentState;
  mesh: THREE.Object3D;
  rig: CharacterRig;
  /** How far the crowd has moved the body off its route. */
  steer: SteerState;
  /** Held by the crowd and not shuffling aside either: drawn standing. */
  standing: boolean;
}

/** Seconds a reporter stands by the guard after its report lands. */
const REPORT_LINGER_SECONDS = 3;

/**
 * Manages the CUSTOMER_NPC_COUNT roaming/playing/gambling Customer NPCs and subtle idle animation for the Loan Shark.
 */
export class NpcManager {
  private readonly scene: THREE.Object3D;
  private readonly waypoints: WaypointXZ[];
  private readonly machineSpots: MachineSpot[];
  private readonly entries: NpcEntry[];
  private loanSharkObject: THREE.Object3D | null;
  private readonly loanSharkBaseY: number;
  private readonly loanSharkBaseRotY: number;
  private loanSharkPhase = 0;
  private loungeLizard = false;
  private readonly rng: () => number;
  /** Cabinets no customer may walk to or play (broken, or without power). */
  private blockedSlots: ReadonlySet<string> = new Set();
  /** Last restroom context passed to update, so turnToward can drop a reservation. */
  private restroom: NpcRestroomContext | undefined;
  /** Last casino context passed to update: turnToward releases seats, poses look up spot kinds. */
  private casino: NpcCasinoContext | undefined;
  private seatKindsFor: readonly CasinoSeatSpot[] | null = null;
  private readonly seatKinds = new Map<string, CasinoSeatSpot['kind']>();
  /** Shared by every reporter's "!" sprite; built on the first report, freed in dispose. */
  private readonly markers = new ReportMarkers();

  private constructor(
    scene: THREE.Object3D,
    waypoints: WaypointXZ[],
    machineSpots: MachineSpot[],
    entries: NpcEntry[],
    loanSharkObject: THREE.Object3D | null,
    rng: () => number,
  ) {
    this.scene = scene;
    this.rng = rng;
    this.waypoints = waypoints;
    this.machineSpots = machineSpots;
    this.entries = entries;
    this.loanSharkObject = loanSharkObject;
    this.loanSharkBaseY = loanSharkObject ? loanSharkObject.position.y : 0;
    this.loanSharkBaseRotY = loanSharkObject
      ? loanSharkObject.rotation.y
      : 0;
  }

  static async create(
    scene: THREE.Object3D,
    assets: AssetRegistry,
    waypoints: readonly (THREE.Vector3 | WaypointNode)[],
    cabinetAnchors: readonly CabinetAnchor[],
    loanSharkObject: THREE.Object3D | null = null,
    rng: () => number = Math.random,
  ): Promise<NpcManager> {
    const waypointsXZ: WaypointXZ[] = waypoints.map((wp) =>
      'neighbors' in wp
        ? {
          ...placeOf(wp),
          neighbors: [...wp.neighbors],
          ...(wp.zone ? { zone: wp.zone } : {}),
          ...(wp.stallId ? { stallId: wp.stallId } : {}),
          ...(wp.passing ? { passing: true } : {}),
        }
        : { x: wp.x, z: wp.z },
    );
    // Customers never spawn inside a restroom.
    const spawnPoints = waypointsXZ.filter((wp) => wp.zone === undefined && !wp.passing && !stairAt(wp));
    const machineSpots: MachineSpot[] = cabinetAnchors.map((anchor) => ({
      slotId: anchor.slotId,
      machineId: anchor.machineId,
      x: anchor.position.x,
      z: anchor.position.z,
      yaw: anchor.facingYaw,
    }));

    const entries: NpcEntry[] = [];
    const initialTaken = new Set<string>();

    for (let i = 0; i < CUSTOMER_NPC_COUNT; i++) {
      const spawn: WaypointXZ =
        spawnPoints.length > 0
          ? spawnPoints[Math.floor((i * spawnPoints.length) / CUSTOMER_NPC_COUNT)]
          : { x: 0, z: 0 };

      const state = createCustomerNpcState(`customer_${i}`, spawn.x, spawn.z);
      state.floor = floorOf(spawn);
      state.animPhase = i * 0.85;
      state.activity = 'lounging';
      state.stateTimer = 0;
      stepNpcAgent(state, 0.01, waypointsXZ, machineSpots, null, initialTaken, rng);
      if (state.targetSlotId !== null) {
        initialTaken.add(state.targetSlotId);
      }

      const mesh = await assets.instantiate('customer_npc');
      cloneAndTintCustomerMesh(mesh, i);
      mesh.position.set(state.x, groundY(state), state.z);
      mesh.rotation.y = state.yaw;
      scene.add(mesh);

      entries.push({
        state, mesh, rig: findRig(mesh), steer: createSteerState(state.x, state.z), standing: false,
      });
    }

    return new NpcManager(
      scene,
      waypointsXZ,
      machineSpots,
      entries,
      loanSharkObject,
      rng,
    );
  }

  /** With `crowd` (this frame's) the customers steer round each other, the staff and the player. */
  update(
    dt: number,
    activePlayerCabinet: OccupiedCabinetId | null,
    restroom?: NpcRestroomContext,
    casino?: NpcCasinoContext,
    crowd?: CrowdContext,
  ): readonly MachineSlotInteractableId[] {
    const finishedSlots: MachineSlotInteractableId[] = [];
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    if (clampedDt <= 0) return finishedSlots;
    this.restroom = restroom;
    this.casino = casino;

    const takenByOthers = new Set<string>();

    for (const entry of this.entries) {
      takenByOthers.clear();
      for (const slotId of this.blockedSlots) takenByOthers.add(slotId);
      for (const other of this.entries) {
        if (other !== entry && other.state.targetSlotId !== null) {
          takenByOthers.add(other.state.targetSlotId);
        }
      }

      const hold = crowd !== undefined && this.holdForCrowd(entry, crowd, clampedDt);
      const finishedSlotId = stepNpcAgent(
        entry.state,
        clampedDt,
        this.waypoints,
        this.machineSpots,
        activePlayerCabinet,
        takenByOthers,
        this.rng,
        restroom,
        casino,
        hold,
      );
      if (finishedSlotId !== null) finishedSlots.push(finishedSlotId);
      if (crowd) this.steer(entry, crowd, clampedDt, hold);

      this.applyVisualAnimation(entry);
    }

    if (this.loanSharkObject) {
      this.loanSharkPhase += clampedDt;
      this.loanSharkObject.position.y =
        this.loanSharkBaseY + Math.sin(this.loanSharkPhase * 2.2) * 0.012;
      this.loanSharkObject.rotation.y =
        this.loanSharkBaseRotY + Math.sin(this.loanSharkPhase * 0.9) * 0.04;
    }
    return finishedSlots;
  }

  /** Whether the customer pauses its route this frame. One the player has held for too long goes elsewhere. */
  private holdForCrowd({ state, steer }: NpcEntry, crowd: CrowdContext, dt: number): boolean {
    const hold = crowdHold(steer, steerInput(state), crowd, dt);
    if (steer.playerWait >= PLAYER_WAIT_GIVE_UP_S - 1e-6) {
      giveUpDestination(state, this.waypoints, this.restroom, this.casino, this.rng,
        (from, to) => clearWayRound(crowd, from, to));
      steer.playerWait = 0; // with no way round, it tries again after as long
    }
    return hold;
  }

  private steer(entry: NpcEntry, crowd: CrowdContext, dt: number, hold: boolean): void {
    const { state } = entry;
    // Someone who has just taken a machine, seat or stall is right on it.
    if (isFixed(state) && (entry.steer.ox !== 0 || entry.steer.oz !== 0)) {
      entry.steer = createSteerState(state.x, state.z);
    }
    const { ox, oz } = entry.steer;
    stepSteer(entry.steer, steerInput(state), crowd, dt);
    entry.standing = hold && Math.hypot(entry.steer.ox - ox, entry.steer.oz - oz) < SHUFFLE_SPEED_MPS * dt;
  }

  /** Puts every customer back on its route: a new shift, a restart or the bell. */
  resetSteering(): void {
    for (const entry of this.entries) {
      entry.steer = createSteerState(entry.state.x, entry.state.z);
      entry.standing = false;
      this.applyVisualAnimation(entry);
    }
  }

  /** Every customer as the crowd sees it, standing ones included. */
  getBodies(): CrowdBody[] {
    return this.entries.map(({ state, steer }) => {
      const target = walkTarget(state);
      const length = target ? Math.hypot(target.x - state.x, target.z - state.z) : 0;
      return {
        id: state.id,
        kind: 'customer',
        ...bodyAt(steer, state),
        // Kept while it is held, or it would lose its turn at a doorway.
        heading: target && { x: (target.x - state.x) / length, z: (target.z - state.z) / length },
        fixed: isFixed(state),
        pursuing: false,
      };
    });
  }

  /** The customers' routes. Their bodies may stand up to a step beside them: see `getBodies`. */
  getAgents(): readonly NpcAgentState[] {
    return this.entries.map((entry) => entry.state);
  }

  /** While Lounge Lizard runs, customers standing about count as distracted too. */
  setLoungeLizard(active: boolean): void {
    this.loungeLizard = active;
  }

  getCustomers() {
    return this.entries.map(({ state, steer }) => ({
      id: state.id,
      position: new THREE.Vector3(state.x + steer.ox, groundY(bodyAt(steer, state)), state.z + steer.oz),
      facing: new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw)),
      isPlayingMachine: state.activity === 'playing_machine',
      /** Spec 3.1/3.8: playing a machine or gambling in a casino seat; lounging too with Lounge Lizard. */
      distracted: state.activity === 'playing_machine' || state.activity === 'gambling' ||
        (this.loungeLizard && state.activity === 'lounging'),
      inStall: state.activity === 'using_stall',
    }));
  }

  /**
   * The nearest customer the player can lift from: within 2 m, from behind,
   * in line of sight. Ruling R23: one `isEmpty` says has nothing left only
   * wins when no customer in reach has something.
   */
  findPickpocketTarget(eye: THREE.Vector3, forward: THREE.Vector3, world: InteractableManager,
    isEmpty: (id: string) => boolean = () => false) {
    const look = forward.clone().setY(0).normalize();
    type Customer = ReturnType<NpcManager['getCustomers']>[number];
    const best: Record<'full' | 'empty', { customer: Customer; distance: number } | null> = { full: null, empty: null };
    const player = placeOfEye(eye);
    for (const customer of this.getCustomers()) {
      const at = placeOfFeet(customer.position);
      if (!floorsMeet(at, player)) continue;
      const offset = customer.position.clone().sub(eye).setY(0);
      const distance = offset.length();
      const kind = isEmpty(customer.id) ? 'empty' : 'full';
      const current = best[kind];
      if (distance > 2 || (current && distance >= current.distance) || customer.inStall) continue;
      if (look.dot(customer.facing) <= .2 || offset.dot(customer.facing) <= 0 ||
          offset.dot(look) <= 0 || !world.canReach(eye, customer.position.clone().setY(eyeLevelAt(at)))) continue;
      best[kind] = { customer, distance };
    }
    return (best.full ?? best.empty)?.customer ?? null;
  }

  /** Returns the id of the first customer who can see `eye` within `rangeM`, or null. */
  findWitness(eye: THREE.Vector3, world: InteractableManager, excludeId?: string,
    filter?: (npc: NpcAgentState) => boolean, rangeM = BYSTANDER_WITNESS_M): string | null {
    const witness = this.entries.find(({ state, steer }) => {
      // Customers inside a stall never witness, whatever their facing. Seated
      // gamblers do, through their seat's facing cone (spec 3.8). A reporter
      // already has a report in flight (spec 4.4).
      if (state.id === excludeId || state.activity === 'playing_machine' ||
          state.activity === 'using_stall' || state.activity === 'reporting' ||
          (filter && !filter(state))) return false;
      // Same 110 degree forward cone as the guards: customers facing away miss it.
      return witnesses(bodyAt(steer, state), state.yaw, eye, world, rangeM);
    });
    return witness?.state.id ?? null;
  }

  hasWitness(eye: THREE.Vector3, world: InteractableManager, excludeId?: string,
    filter?: (npc: NpcAgentState) => boolean, rangeM = BYSTANDER_WITNESS_M): boolean {
    return this.findWitness(eye, world, excludeId, filter, rangeM) !== null;
  }

  turnToward(id: string, eye: THREE.Vector3): void {
    const entry = this.entries.find(({ state }) => state.id === id);
    if (!entry) return;
    const npc = entry.state;
    // A customer behind a locked stall door cannot turn to look; a reporter
    // keeps walking to Security.
    if (npc.activity === 'using_stall' || npc.activity === 'reporting') return;
    this.releaseReservations(npc);
    const { x, z } = bodyAt(entry.steer, npc);
    npc.yaw = Math.atan2(eye.x - x, eye.z - z);
    npc.activity = 'lounging';
    npc.stateTimer = 2;
    npc.distracted = false;
    npc.targetSlotId = npc.targetMachineId = null;
    npc.path = [];
    this.applyVisualAnimation(entry);
  }

  /** Drops the NPC's stall and casino reservations. */
  private releaseReservations(npc: NpcAgentState): void {
    if (npc.targetStallId !== null) {
      this.restroom?.occupancy.release(npc.targetStallId, npc.id);
      npc.targetStallId = null;
    }
    if (npc.targetSeatId !== null) {
      this.casino?.occupancy.release(npc.targetSeatId, npc.id);
      npc.targetSeatId = null;
    }
  }

  private entryOf(id: string): NpcEntry | null {
    for (const entry of this.entries) if (entry.state.id === id) return entry;
    return null;
  }

  /** The live state of customer `id`, or null. */
  getAgent(id: string): Readonly<NpcAgentState> | null {
    return this.entryOf(id)?.state ?? null;
  }

  /**
   * Spec 4.4: customer `id` stops what it is doing and walks the nav graph to
   * `target` (the nearest guard) at a brisk walk, "!" overhead, then waits
   * there until endReport or cancelReport. Calling it again re-routes the
   * reporter. A customer locked in a stall cannot report, and customers never report in the basement.
   */
  startReport(id: string, target: XZ): boolean {
    const entry = this.entryOf(id);
    if (!entry || entry.state.activity === 'using_stall' || floorOf(target) === -1) return false;
    const npc = entry.state;
    const seatId = npc.activity === 'gambling' ? npc.targetSeatId : null;
    const spot = seatId !== null ? this.casino?.spots.find((candidate) => candidate.id === seatId) : undefined;
    this.releaseReservations(npc);
    npc.activity = 'reporting';
    npc.distracted = false;
    npc.stateTimer = 0;
    // A seated gambler routes from its aisle approach and steps out the way it came in.
    const { x, z } = npc;
    if (spot) {
      npc.x = spot.approach.x;
      npc.z = spot.approach.z;
    }
    assignNpcRoute(npc, target.x, target.z, null, null, this.waypoints, undefined, floorOf(target));
    npc.x = x;
    npc.z = z;
    if (spot) stepOutOfSpot(npc, spot);
    this.markers.show(entry.mesh, true);
    this.applyVisualAnimation(entry);
    return true;
  }

  /** The report landed: the reporter lingers by the guard a moment, then roams on. */
  endReport(id: string): void {
    this.stopReport(id, REPORT_LINGER_SECONDS);
  }

  /** The report was dropped (shift end, restart, catch): the reporter resumes at once. */
  cancelReport(id: string): void {
    this.stopReport(id, 0);
  }

  isReporting(id: string): boolean {
    return this.entryOf(id)?.state.activity === 'reporting';
  }

  /** True once reporter `id` has walked its whole route (it is waiting at the target). */
  reportWalkDone(id: string): boolean {
    const npc = this.entryOf(id)?.state;
    return npc?.activity === 'reporting' && routeWalked(npc);
  }

  private stopReport(id: string, linger: number): void {
    const entry = this.entryOf(id);
    if (!entry || entry.state.activity !== 'reporting') return;
    const npc = entry.state;
    npc.activity = 'lounging';
    npc.stateTimer = linger;
    npc.path = [];
    npc.targetX = npc.x;
    npc.targetZ = npc.z;
    this.markers.show(entry.mesh, false);
    this.applyVisualAnimation(entry);
  }

  /**
   * Updates machine standing anchors (after daily cabinet reshuffle) and resets
   * any NPC playing or walking to a machine so none remain at stale locations.
   */
  setCabinetAnchors(anchors: readonly CabinetAnchor[]): void {
    this.machineSpots.length = 0;
    for (const anchor of anchors) {
      this.machineSpots.push({
        slotId: anchor.slotId,
        machineId: anchor.machineId,
        x: anchor.position.x,
        z: anchor.position.z,
        yaw: anchor.facingYaw,
      });
    }

    for (const entry of this.entries) {
      if (this.isAtOrBoundForMachine(entry.state)) this.releaseMachine(entry);
    }
  }

  /** Replaces the blocked set; a customer on a newly blocked slot is shooed off it. */
  setBlockedSlots(slots: ReadonlySet<string>): void {
    if (slots === this.blockedSlots) return;
    const previous = this.blockedSlots;
    this.blockedSlots = slots;
    for (const slotId of slots) {
      if (!previous.has(slotId)) this.shooFromCabinet(slotId as MachineSlotInteractableId);
    }
  }

  /**
   * Spec 3.7: clears the escort cabinet. Any NPC playing at, or walking to,
   * that slot stands up and roams off. Returns whether one was displaced.
   */
  shooFromCabinet(slotId: MachineSlotInteractableId): boolean {
    let displaced = false;
    for (const entry of this.entries) {
      if (entry.state.targetSlotId !== slotId || !this.isAtOrBoundForMachine(entry.state)) continue;
      this.releaseMachine(entry);
      displaced = true;
    }
    return displaced;
  }

  /** Playing a cabinet, or roaming toward one. */
  private isAtOrBoundForMachine(state: NpcAgentState): boolean {
    return state.activity === 'playing_machine' ||
      (state.activity === 'roaming' && state.targetSlotId !== null);
  }

  /** Drops the NPC's cabinet, sends it roaming and refreshes its pose at once. */
  private releaseMachine(entry: NpcEntry): void {
    const { state } = entry;
    state.activity = 'roaming';
    state.distracted = false;
    state.targetSlotId = null;
    state.targetMachineId = null;
    if (!pickFreeWaypoint(state, this.waypoints, this.rng)) {
      state.targetX = state.x;
      state.targetZ = state.z;
      state.path = [];
    }
    this.applyVisualAnimation(entry);
  }

  /**
   * Returns the set of individual cabinet slots (`cabinet_0..49`) currently being played by an NPC.
   */
  getOccupiedMachines(): ReadonlySet<string> {
    const occupied = new Set<string>();
    for (const entry of this.entries) {
      if (
        entry.state.activity === 'playing_machine' &&
        entry.state.targetSlotId !== null
      ) {
        occupied.add(entry.state.targetSlotId);
      }
    }
    return occupied;
  }

  /** The cabinets customers are playing or walking to. */
  getClaimedMachines(): ReadonlySet<MachineSlotInteractableId> {
    return new Set(this.entries.flatMap(({ state }) =>
      (state.targetSlotId !== null && this.isAtOrBoundForMachine(state) ? [state.targetSlotId] : [])));
  }

  dispose(): void {
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();

    for (const entry of this.entries) {
      this.scene.remove(entry.mesh);
      entry.mesh.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.geometry && !disposedGeos.has(obj.geometry)) {
          obj.geometry.dispose();
          disposedGeos.add(obj.geometry);
        }
        const mats = Array.isArray(obj.material)
          ? obj.material
          : [obj.material];
        for (const mat of mats) {
          if (mat && !disposedMats.has(mat)) {
            mat.dispose();
            disposedMats.add(mat);
          }
        }
      });
    }

    this.entries.length = 0;
    this.loanSharkObject = null;
    this.markers.dispose();
  }

  /** The kind of the casino spot `id` in the last casino context, or null. */
  private seatKindOf(id: string | null): CasinoSeatSpot['kind'] | null {
    if (id === null || !this.casino) return null;
    if (this.seatKindsFor !== this.casino.spots) {
      this.seatKinds.clear();
      for (const spot of this.casino.spots) this.seatKinds.set(spot.id, spot.kind);
      this.seatKindsFor = this.casino.spots;
    }
    return this.seatKinds.get(id) ?? null;
  }

  private applyVisualAnimation(entry: NpcEntry): void {
    const { state, mesh } = entry;
    const { leftLeg, rightLeg, leftArm, rightArm } = entry.rig;
    const at = bodyAt(entry.steer, state);
    const { x, z } = at;
    moveToFloor(mesh, at);
    const ground = groundY(at);
    mesh.rotation.y = state.yaw;

    if (!entry.standing && (state.activity === 'roaming' || (state.activity === 'reporting' && !routeWalked(state)))) {
      const speed = state.activity === 'reporting' ? REPORTER_WALK_SPEED_MPS : WALK_SPEED_MPS;
      // animPhase advances 1/s, so a roamer's phase is animPhase * 7 (unchanged look).
      applyWalkPose(entry.rig, state.animPhase * walkPhaseRate(speed), speed, x, z, ground);
      return;
    }

    const seatKind = state.activity === 'gambling' ? this.seatKindOf(state.targetSeatId) : null;
    if (seatKind === 'couch' || seatKind === 'stool') {
      // Couch: hips on the low cushion, knees bent toward the floor, hands in the lap.
      // Stool: hips up on the 0.77 m cushion, feet toward the footrest, forearms on the counter.
      const pose = seatKind === 'couch' ? COUCH_POSE : STOOL_POSE;
      mesh.position.set(x, ground + pose.y, z);
      if (leftLeg) leftLeg.rotation.x = pose.leg;
      if (rightLeg) rightLeg.rotation.x = pose.leg;
      if (leftArm) leftArm.rotation.x = pose.arm;
      if (rightArm) rightArm.rotation.x = pose.arm;
      return;
    }
    if (seatKind === 'seat') {
      // Seated at a table: thighs forward, hips dropped onto the stool, cards in hand.
      mesh.position.set(x, ground - 0.22, z);
      if (leftLeg) leftLeg.rotation.x = -Math.PI / 2;
      if (rightLeg) rightLeg.rotation.x = -Math.PI / 2;
      const flick = Math.sin(state.animPhase * 3) * 0.08;
      if (leftArm) leftArm.rotation.x = -0.5 + flick;
      if (rightArm) rightArm.rotation.x = -0.5 - flick;
      return;
    }

    if (state.activity === 'playing_machine' || state.activity === 'gambling') {
      const playBob = Math.abs(Math.sin(state.animPhase * 4)) * 0.015;
      mesh.position.set(x, ground + playBob, z);
      if (leftLeg) leftLeg.rotation.x = 0;
      if (rightLeg) rightLeg.rotation.x = 0;
      const tap = Math.sin(state.animPhase * 11) * 0.12;
      if (leftArm) leftArm.rotation.x = -0.55 + tap;
      if (rightArm) rightArm.rotation.x = -0.55 - tap;
      return;
    }

    // 'lounging' / 'using_stall' (hidden behind the locked stall door) / a reporter waiting / held by the crowd
    const idleShift = Math.sin(state.animPhase * 2) * 0.008 + 0.008;
    mesh.position.set(x, ground + idleShift, z);
    if (leftLeg) leftLeg.rotation.x = 0;
    if (rightLeg) rightLeg.rotation.x = 0;
    if (leftArm) leftArm.rotation.x = 0;
    if (rightArm) rightArm.rotation.x = 0;
  }
}
