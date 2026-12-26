import * as THREE from 'three';
import type { AssetRegistry } from './assets';
import { applyWalkPose, findRig, walkPhaseRate, type CharacterRig } from './characterRig';
import {
  createSteerState,
  crowdHold,
  displaced,
  stepSteer,
  type CrowdBody,
  type CrowdContext,
  type SteerInput,
  type SteerState,
  type XZ,
} from './crowd';
import { isInStaffArea } from './doorRegistry';
import { GuardVisitSchedule } from './guardVisits';
import type { DoorInteractableId, InteractableManager } from './interactables';
import { SECURITY_DOOR_FRONT, isInSecurityRoom } from './securityRoom';
import { COUCH_POSE, SHUFFLE_SPEED_MPS, type WaypointXZ } from './npcs';
import { SPAWN_POS } from './scene';
import { ESCORT_FOLLOW_DISTANCE_M } from '../stealthFlow';

export const GUARD_PATROL_SPEED_MPS = 1.8;
/** Pursuit and investigation speed. */
export const GUARD_CHASE_SPEED_MPS = 6.0;
/** A guard stands this long at a closed door before opening it. */
export const GUARD_DOOR_PAUSE_SECONDS = 0.4;
/**
 * After its first open, a guard still blocked this long gives up on the door
 * and re-plans. An open leaf then counts as a wall, so it routes around it.
 */
export const GUARD_DOOR_WAIT_CAP_SECONDS = 1.5;
/**
 * After the cap, the guard plans around that door for this long, even if it
 * is logically closed, so it never walks straight back into the same wait.
 */
export const GUARD_DOOR_AVOID_SECONDS = 5;
/**
 * How far ahead a walking guard checks for door leaves. It stops this close
 * to a door, well inside the 2.0 m radius that keeps a guard-opened door held,
 * rather than at a far nav node whose edge happens to cross the doorway.
 */
const GUARD_DOOR_LOOKAHEAD_M = 1.0;
/** Guards on duty: four in shifts 1-4, five from shift 5. */
export const guardCount = (shift: number): number => shift >= 5 ? 5 : 4;
/**
 * Guards start at least this far from the player's spawn, and from each other
 * while the floor has a node that far from everyone.
 */
const GUARD_START_SPACING_M = 8;
/**
 * The tail keeps this far behind a penalised player (V3C2 §3.4): beyond the
 * far end he closes in, under the near end he stands.
 */
export const TAIL_DISTANCE_M = [3, 6] as const;
/** Closing in, the tail stops this close (outside any doorway). */
const TAIL_STOP_M = 4.5;
/** The tail's id; he is the extra guard of a penalty shift. */
export const TAIL_GUARD_ID = 'guard_tail';
/** A guard sent to the desk who has not sat down by then gives up and patrols. */
const VISIT_WALK_LIMIT_SECONDS = 60;

/** Which doors guards may open, and how. Stall doors are never openable. */
export interface GuardDoorControl {
  canOpen(id: DoorInteractableId): boolean;
  /** Logical door state: an open door's leaf is planned around like any wall. */
  isOpen(id: DoorInteractableId): boolean;
  open(id: DoorInteractableId): void;
  /** A doorway or stall front the player may need: the tail never stands in one. */
  inDoorway?(point: WaypointXZ): boolean;
}

/** Where a guard sits at the security room desk, facing the monitors. */
export interface SecurityDesk { x: number; z: number; yaw: number }

interface Guard extends WaypointXZ {
  id: string;
  /** This guard's mesh, rig and walk phase. */
  slot: number;
  yaw: number;
  /**
   * `escorting`: walking a caught player to a shakedown cabinet (spec 3.7).
   * `visiting`: walking to the security room desk; `monitoring`: seated at it.
   * `tailing`: the penalty shift's extra guard, following the player.
   */
  mode: 'patrolling' | 'pursuing' | 'investigating' | 'escorting' | 'visiting' | 'monitoring' | 'tailing';
  lastKnownPlayerPos: WaypointXZ | null;
  path: WaypointXZ[];
  pathGoal: WaypointXZ | null;
  searchRemaining: number;
  retry: number;
  /** Seconds spent standing at a door in the way. */
  doorWait: number;
  /** Doors opened during the current wait, with the doorWait at their last open. */
  doorsOpened: Map<DoorInteractableId, number>;
  /** doorWait at the first open of the current wait; re-opens never move it. */
  doorFirstOpen: number | null;
  /** Doors given up on at the wait cap, with seconds left to plan around them. */
  doorsAvoided: Map<DoorInteractableId, number>;
  /** The tail only: closing in after the player got too far ahead. */
  closing: boolean;
  /** He covered ground on his route in the last frame. */
  moving: boolean;
  /** How far the crowd has moved the body off its route. x and z are the route's. */
  steer: SteerState;
}

function distance(a: WaypointXZ, b: WaypointXZ) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Ruling R21: the security room's nodes (53–55: before its door, just inside,
 * the desk) are never a patrol destination. Only a desk visit, or a pursuit or
 * escort whose target is in there, takes a guard through that door.
 */
function isSecurityRoomNode(node: WaypointXZ) {
  return isInSecurityRoom(node) || distance(node, SECURITY_DOOR_FRONT) < 1e-6;
}

/** Pursuit and investigation: the modes that answer a sighting or a report. */
const isHunting = (g: Guard) => g.mode === 'pursuing' || g.mode === 'investigating';

export class SecurityGuardManager {
  private guards: Guard[] = [];
  private caught = false;
  private wasWanted = false;
  /** The guard escorting a caught player, if any. */
  private escortId: string | null = null;
  /** pathDistance's graph distances from its last `from`; dropped every update and reset. */
  private distanceCache: { x: number; z: number; dist: number[] } | null = null;
  private readonly rigs: CharacterRig[];
  private readonly phases: number[];
  private desk: SecurityDesk | null = null;
  private readonly visits: GuardVisitSchedule;
  /** The guard sent to (or sitting at) the desk, if any. */
  private visitorId: string | null = null;
  /** Seconds the visitor has been walking to the desk. */
  private visitWalk = 0;

  private constructor(
    private readonly meshes: THREE.Object3D[],
    private readonly graph: readonly WaypointXZ[],
    private readonly world: InteractableManager,
    private readonly onCatchPlayer: (id: string) => void,
    private readonly onPursuit?: (id: string) => void,
    private readonly doors?: GuardDoorControl,
    private readonly rng: () => number = () => Math.random(),
  ) {
    this.rigs = meshes.map(findRig);
    this.phases = meshes.map(() => 0);
    this.visits = new GuardVisitSchedule(rng);
  }

  static async create(scene: THREE.Scene, assets: AssetRegistry,
    graph: readonly WaypointXZ[], world: InteractableManager,
    onCatchPlayer: (id: string) => void, onPursuit?: (id: string) => void,
    doors?: GuardDoorControl, rng: () => number = () => Math.random()) {
    // Every guard a shift can have, plus the penalty shift's tail.
    const meshes = await Promise.all(Array.from({ length: guardCount(Infinity) + 1 },
      () => assets.instantiate('security_guard_npc')));
    scene.add(...meshes);
    const manager = new SecurityGuardManager(meshes, graph, world, onCatchPlayer, onPursuit, doors, rng);
    manager.reset(1);
    return manager;
  }

  /**
   * A new shift's guards: four, or five from shift 5, plus the tail when
   * `opts.tail` is set (a penalty shift). Nobody is at the desk.
   */
  reset(shift: number, opts: { tail?: boolean } = {}): void {
    this.caught = false;
    this.wasWanted = false;
    this.escortId = null;
    this.distanceCache = null;
    this.visits.reset();
    this.visitorId = null;
    this.visitWalk = 0;
    this.guards = [];
    const count = guardCount(shift);
    const tailSlot = this.meshes.length - 1;
    // Out on the arcade floor: never in a staff room or a restroom annex, and
    // never on the node before a staff door.
    const onFloor = (node: WaypointXZ) => !isInStaffArea(node) && !node.zone &&
      !(node.neighbors ?? []).some(j => this.graph[j] && isInStaffArea(this.graph[j]));
    this.meshes.forEach((mesh, i) => {
      const tail = i === tailSlot;
      mesh.visible = tail ? !!opts.tail : i < count;
      if (!mesh.visible) return;
      const start = tail ? 0 : Math.floor(i * this.graph.length / count);
      const candidates = [...this.graph.slice(start), ...this.graph.slice(0, start)];
      const walkable = candidates.filter(node =>
        node.neighbors?.some(j => this.canWalk(node, this.graph[j])));
      const floor = walkable.filter(onFloor);
      const pick = tail
        // The floor node whose distance from the spawn is nearest the tail's stop distance.
        ? [...floor].sort((a, b) => Math.abs(distance(a, SPAWN_POS) - TAIL_STOP_M) -
          Math.abs(distance(b, SPAWN_POS) - TAIL_STOP_M))[0]
        // From this guard's share of the graph, the first floor node with room to start.
        : floor.find(node =>
          [SPAWN_POS, ...this.guards].every(other => distance(node, other) >= GUARD_START_SPACING_M))
          ?? this.roomiestStart(floor);
      const { x, z } = pick ?? walkable[0] ?? candidates[0] ?? { x: 0, z: 0 };
      this.guards.push({ id: tail ? TAIL_GUARD_ID : 'guard_' + i, slot: i, x, z, yaw: 0,
        mode: tail ? 'tailing' : 'patrolling',
        lastKnownPlayerPos: null, path: [], pathGoal: null, searchRemaining: 0, retry: 0,
        doorWait: 0, doorsOpened: new Map(), doorFirstOpen: null, doorsAvoided: new Map(), closing: false, moving: false,
        steer: createSteerState(x, z) });
      this.phases[i] = 0;
      applyWalkPose(this.rigs[i], 0, 0, x, z);
      mesh.rotation.y = 0;
    });
  }

  /** The node farthest from every guard placed so far, clear of the player's spawn. */
  private roomiestStart(floor: readonly WaypointXZ[]): WaypointXZ | undefined {
    let best: WaypointXZ | undefined;
    let bestRoom = 0;
    for (const node of floor) {
      if (distance(node, SPAWN_POS) < GUARD_START_SPACING_M) continue;
      const room = Math.min(...this.guards.map(g => distance(node, g)));
      if (room <= bestRoom) continue;
      best = node;
      bestRoom = room;
    }
    return best;
  }

  /** The guards on their routes. Their bodies may stand up to a step beside them: see `getBodies`. */
  getAgents(): readonly Readonly<Guard>[] { return this.guards; }

  /**
   * Every guard as the crowd sees it. While the guards are not `live` (an overlay has
   * paused them) each just stands there: solid, but clearing nobody's way and taking no turn.
   */
  getBodies(live: boolean): CrowdBody[] {
    return this.guards.map((g) => ({
      id: g.id,
      kind: 'guard',
      ...displaced(g.steer, g.x, g.z),
      heading: live ? this.headingOf(g) : null,
      fixed: g.mode === 'monitoring',
      pursuing: live && g.mode === 'pursuing',
      ...(live && g.mode === 'escorting' ? { escorting: true } : {}),
    }));
  }

  /** The way the guard is walking, also while he waits at a door; null when he stands. */
  private headingOf(g: Guard): XZ | null {
    const next = this.walkTarget(g);
    if (!next) return null;
    const d = distance(g, next);
    return { x: (next.x - g.x) / d, z: (next.z - g.z) / d };
  }

  /** The route point the guard is walking to, or null when he stands. */
  private walkTarget(g: Guard): XZ | null {
    if (g.mode === 'monitoring') return null;
    const goal = g.mode === 'visiting' ? this.desk : g.lastKnownPlayerPos;
    // `pathGoal` without a path: he has come as near to the goal as he can.
    const next = g.path[0] ?? (g.pathGoal ? null : goal);
    if (!next) return null;
    const d = distance(g, next);
    // An escort keeping pace is at the follow distance every frame, but he isn't standing.
    if (d < 1e-4 || (g.mode === 'escorting' && !g.moving && !g.path.length && d <= ESCORT_FOLLOW_DISTANCE_M + 1e-6)) return null;
    return next;
  }

  /** What the crowd steers a guard by. */
  private steerInput(g: Guard): SteerInput {
    return {
      id: g.id, kind: 'guard', x: g.x, z: g.z,
      target: this.walkTarget(g), fixed: g.mode === 'monitoring', pursuing: g.mode === 'pursuing',
    };
  }

  /** Where guards sit in the security room; null (the default) means no visits. */
  setSecurityDesk(desk: SecurityDesk | null): void {
    this.desk = desk && { x: desk.x, z: desk.z, yaw: desk.yaw };
    this.visits.reset();
  }

  /** A guard sits at the security room desk now. */
  isMonitoring(): boolean {
    return this.guards.some(g => g.mode === 'monitoring');
  }

  /**
   * The guard the player could pickpocket (V3C2 §3.3), with the customers'
   * rules: within 2 m, from behind (both facing the same way, the guard ahead)
   * and in line of sight; any mode but pursuing or escorting. The nearest wins.
   */
  findPickpocketTarget(eye: THREE.Vector3, forward: THREE.Vector3,
    isEmpty: (id: string) => boolean = () => false): { id: string; distance: number } | null {
    const look = forward.clone().setY(0).normalize();
    // Ruling R23: a guard `isEmpty` says has no key only wins when no guard in reach has one.
    const best: Record<'full' | 'empty', { id: string; distance: number } | null> = { full: null, empty: null };
    for (const g of this.guards) {
      if (g.mode === 'pursuing' || g.mode === 'escorting') continue;
      const { x, z } = displaced(g.steer, g.x, g.z);
      const offset = new THREE.Vector3(x - eye.x, 0, z - eye.z);
      const reach = offset.length();
      const kind = isEmpty(g.id) ? 'empty' : 'full';
      const current = best[kind];
      if (reach > 2 || (current && reach >= current.distance)) continue;
      const facing = new THREE.Vector3(Math.sin(g.yaw), 0, Math.cos(g.yaw));
      if (look.dot(facing) <= .2 || offset.dot(facing) <= 0 || offset.dot(look) <= 0 ||
          !this.world.hasLineOfSight(eye, new THREE.Vector3(x, 1.65, z))) continue;
      best[kind] = { id: g.id, distance: reach };
    }
    return best.full ?? best.empty;
  }

  /**
   * Route planning: a closed door the guard can open counts as passable, as
   * does a door it is opening right now (its leaf is still swinging). Any
   * other open door's leaf is a wall to plan around.
   */
  private canWalk(from: WaypointXZ, to: WaypointXZ, g?: Guard): boolean {
    return this.world.canWalk(from, to, id => this.passes(id, g));
  }

  private passes(id: DoorInteractableId, g?: Guard): boolean {
    const doors = this.doors;
    if (!doors || !doors.canOpen(id) || g?.doorsAvoided.has(id)) return false;
    return !doors.isOpen(id) || (g?.doorsOpened.has(id) ?? false);
  }

  isPursuing(): boolean {
    return this.guards.some(g => g.mode === 'pursuing');
  }

  /**
   * Drops pursuit and investigation. An escort only ends through `endEscort`;
   * a desk visit and the tail carry on.
   */
  clearPursuit(): void {
    this.caught = false;
    for (const guard of this.guards) {
      if (isHunting(guard)) this.resumePatrol(guard);
    }
  }

  /**
   * The catching guard escorts the player; every other guard goes back to
   * patrol (the tail to tailing). An escort cuts a desk visit short.
   */
  beginEscort(guardId: string): void {
    const escort = this.guards.find(g => g.id === guardId);
    if (!escort) return;
    this.escortId = guardId;
    for (const g of this.guards) {
      this.resumePatrol(g);
      if (g !== escort) continue;
      g.mode = 'escorting';
      g.steer.asideLeft = 0; // no more standing aside
    }
  }

  /** Everyone but a desk visitor patrols again (the tail tails) and a later catch can fire. */
  endEscort(): void {
    this.escortId = null;
    this.caught = false;
    for (const g of this.guards) {
      if (g.mode !== 'visiting' && g.mode !== 'monitoring') this.resumePatrol(g);
    }
  }

  getEscortGuard(): Readonly<Guard> | null {
    return this.escortId === null ? null : this.guards.find(g => g.id === this.escortId) ?? null;
  }

  /** Back to the guard's own duty: patrol, or following the player for the tail. */
  private resumePatrol(g: Guard): void {
    g.mode = g.id === TAIL_GUARD_ID ? 'tailing' : 'patrolling';
    g.closing = false;
    g.lastKnownPlayerPos = null;
    g.path = [];
    g.pathGoal = null;
    g.searchRemaining = 0;
    g.retry = 0;
    g.doorsAvoided.clear();
  }

  /**
   * Walking distance over the guard graph with the guards' door rule (closed
   * openable doors pass, stall doors and open leaves block). Off-graph
   * endpoints connect only through walkable segments. Infinity if unreachable.
   */
  pathDistance(from: WaypointXZ, to: WaypointXZ): number {
    if (this.canWalk(from, to)) return distance(from, to);
    const dist = this.graphDistancesFrom(from);
    let best = Infinity;
    for (let i = 0; i < this.graph.length; i++) {
      if (dist[i] + distance(this.graph[i], to) >= best) continue;
      if (this.canWalk(this.graph[i], to)) best = dist[i] + distance(this.graph[i], to);
    }
    return best;
  }

  // Dijkstra from an off-graph point; cached for repeated targets from the same spot.
  private graphDistancesFrom(from: WaypointXZ): number[] {
    const cached = this.distanceCache;
    if (cached && cached.x === from.x && cached.z === from.z) return cached.dist;
    const n = this.graph.length;
    const dist = this.graph.map(node => this.canWalk(from, node) ? distance(from, node) : Infinity);
    const done = new Array<boolean>(n).fill(false);
    for (;;) {
      let current = -1;
      for (let i = 0; i < n; i++) {
        if (!done[i] && Number.isFinite(dist[i]) && (current < 0 || dist[i] < dist[current])) current = i;
      }
      if (current < 0) break;
      done[current] = true;
      for (const next of this.graph[current].neighbors ?? []) {
        if (next < 0 || next >= n || done[next]) continue;
        const via = dist[current] + distance(this.graph[current], this.graph[next]);
        if (via < dist[next] && this.canWalk(this.graph[current], this.graph[next])) dist[next] = via;
      }
    }
    this.distanceCache = { x: from.x, z: from.z, dist };
    return dist;
  }

  alert(position: WaypointXZ): void {
    for (const g of this.guards) {
      // The escort stays on the player it is walking; the guard at the desk
      // stays at the monitors (he still pursues a wanted player he sees).
      if (g.mode === 'escorting' || g.mode === 'monitoring') continue;
      g.lastKnownPlayerPos = { x: position.x, z: position.z };
      if (g.mode !== 'pursuing') this.investigate(g);
    }
  }

  private investigate(g: Guard): void {
    g.mode = 'investigating';
    g.path = [];
    g.pathGoal = null;
    g.retry = 0;
    g.searchRemaining = 3;
  }

  /** He sees from where his body stands. */
  private sees(g: Guard, eye: THREE.Vector3, range: number): boolean {
    const at = displaced(g.steer, g.x, g.z);
    const origin = new THREE.Vector3(at.x, 1.65, at.z);
    const dot = (eye.x - at.x) * Math.sin(g.yaw) + (eye.z - at.z) * Math.cos(g.yaw);
    return origin.distanceTo(eye) <= range && dot >= distance(at, eye) * Math.cos(55 * Math.PI / 180)
      && this.world.hasLineOfSight(origin, eye);
  }

  hasLineOfSight(eye: THREE.Vector3, range = 16): boolean {
    return this.guards.some(g => this.sees(g, eye, range));
  }

  // Connect off-graph endpoints only through walkable segments. Cache the
  // resulting route so a guard between nodes never doubles back each frame.
  // An unreachable goal falls back to the reachable node closest to it.
  private route(g: Guard, goal: WaypointXZ | null): WaypointXZ[] {
    const byDistance = (point: WaypointXZ) => this.graph.map((_, i) => i)
      .sort((a, b) => distance(point, this.graph[a]) - distance(point, this.graph[b]));
    // Keep progress: while the node being walked to is still reachable, plan
    // from it rather than from the nearest node, usually the one just left.
    const heading = g.path.length ? this.graph.indexOf(g.path[0]) : -1;
    const start = heading >= 0 && this.canWalk(g, this.graph[heading], g)
      ? heading : byDistance(g).find(i => this.canWalk(g, this.graph[i], g));
    if (start === undefined) return [];
    if (goal && distance(g, this.graph[start]) > .001 &&
        this.canWalk(this.graph[start], goal, g)) return [this.graph[start]];
    const parent = new Map<number, number>([[start, -1]]);
    for (const current of parent.keys()) {
      for (const next of this.graph[current].neighbors ?? []) {
        if (next < 0 || next >= this.graph.length || parent.has(next)) continue;
        if (this.canWalk(this.graph[current], this.graph[next], g)) parent.set(next, current);
      }
    }
    let end: number | undefined;
    if (goal) {
      const reachable = byDistance(goal).filter(i => parent.has(i));
      end = reachable.find(i => this.canWalk(this.graph[i], goal, g)) ?? reachable[0];
    } else {
      const options = [...parent.keys()].filter(i => i !== start && !isSecurityRoomNode(this.graph[i]));
      end = options[Math.min(options.length - 1, Math.floor(this.rng() * options.length))];
    }
    if (end === undefined) return [];
    const path: number[] = [];
    for (let i = end; i !== -1; i = parent.get(i)!) path.unshift(i);
    if (distance(g, this.graph[start]) < .001) path.shift();
    // Skip leading nodes when a later one is directly walkable from here.
    for (let k = path.length - 1; k > 0; k--) {
      if (this.canWalk(g, this.graph[path[k]], g)) return path.slice(k).map(i => this.graph[i]);
    }
    return path.map(i => this.graph[i]);
  }

  // Re-plan at once when a route is used up or its goal moves; only a failed
  // plan waits before retrying.
  private move(g: Guard, dt: number): void {
    const goal = g.mode === 'visiting' ? this.desk : g.lastKnownPlayerPos;
    const direct = goal && this.canWalk(g, goal, g);
    g.retry -= dt;
    if (direct) {
      g.path = [];
      g.pathGoal = null;
    } else {
      if (g.path.length && !this.canWalk(g, g.path[0], g)) g.path = [];
      const moved = !!goal && (!g.pathGoal || distance(goal, g.pathGoal) > 1);
      if (moved || (!g.path.length && g.retry <= 0)) {
        g.path = this.route(g, goal);
        g.pathGoal = goal && { x: goal.x, z: goal.z };
        g.retry = g.path.length ? 0 : .3;
      }
    }
    const next = direct ? goal : g.path[0];
    if (!next) {
      if (g.mode === 'investigating') this.search(g, dt);
      return;
    }
    const remaining = distance(g, next);
    if (remaining < 1e-6) {
      // Standing on a route node: move on to the next one.
      if (!direct) g.path.shift();
      else if (g.mode === 'investigating') this.search(g, dt);
      return;
    }
    // A guard walks to the desk; after the player he runs.
    const speed = goal && g.mode !== 'visiting' ? GUARD_CHASE_SPEED_MPS : GUARD_PATROL_SPEED_MPS;
    // An escort walks straight at the player only up to the follow distance.
    const travel = g.mode === 'escorting' && direct
      ? Math.max(0, remaining - ESCORT_FOLLOW_DISTANCE_M) : remaining;
    if (travel < 1e-9) {
      // Close enough: stand by and keep an eye on the player.
      g.yaw = Math.atan2(next.x - g.x, next.z - g.z);
      g.doorWait = 0;
      g.doorsOpened.clear();
      g.doorFirstOpen = null;
      return;
    }
    if (this.waitAtDoor(g, next, remaining, speed * dt, dt)) return;
    // Snap onto a node within float error so the route always advances.
    const step = dt * speed >= travel - 1e-9 ? travel / remaining : dt * speed / remaining;
    if (g.mode === 'pursuing' && goal) {
      // Eyes on the player from where his body stands, however far that is off the route.
      const at = displaced(g.steer, g.x, g.z);
      g.yaw = Math.atan2(goal.x - at.x, goal.z - at.z);
    } else {
      g.yaw = Math.atan2(next.x - g.x, next.z - g.z);
    }
    g.x += (next.x - g.x) * step;
    g.z += (next.z - g.z) * step;
    if (step === 1 && !direct) g.path.shift();
  }

  /**
   * A closed openable door ahead: stand still, open it after the pause, and
   * keep waiting (no extra pause) until its leaf has swung clear.
   */
  private waitAtDoor(g: Guard, next: WaypointXZ, remaining: number, stride: number, dt: number): boolean {
    const doors = this.doors;
    if (!doors) return false;
    const reach = Math.min(1, Math.max(GUARD_DOOR_LOOKAHEAD_M, stride) / remaining);
    const probe = { x: g.x + (next.x - g.x) * reach, z: g.z + (next.z - g.z) * reach };
    const blocking = this.world.blockingDoors(g, probe).filter(id => this.passes(id, g));
    if (!blocking.length) {
      g.doorWait = 0;
      g.doorsOpened.clear();
      g.doorFirstOpen = null;
      return false;
    }
    g.yaw = Math.atan2(next.x - g.x, next.z - g.z);
    g.doorWait += dt;
    const pause = GUARD_DOOR_PAUSE_SECONDS - 1e-9;
    if (g.doorWait < pause) return true;
    // Open each blocking door once, and again after another pause if the
    // traffic rule has shut it meanwhile.
    for (const id of blocking) {
      const last = g.doorsOpened.get(id);
      if (last !== undefined && (doors.isOpen(id) || g.doorWait - last < pause)) continue;
      g.doorsOpened.set(id, g.doorWait);
      g.doorFirstOpen ??= g.doorWait;
      doors.open(id);
    }
    if (g.doorFirstOpen !== null &&
        g.doorWait - g.doorFirstOpen >= GUARD_DOOR_WAIT_CAP_SECONDS - 1e-9) {
      // Still blocked: give up on these doors for a while and re-plan from here.
      for (const id of blocking) g.doorsAvoided.set(id, GUARD_DOOR_AVOID_SECONDS);
      g.doorWait = 0;
      g.doorsOpened.clear();
      g.doorFirstOpen = null;
      g.path = [];
      g.pathGoal = null;
      g.retry = 0;
    }
    return true;
  }

  private search(g: Guard, dt: number): void {
    g.yaw += dt * Math.PI * 2 / 3;
    g.searchRemaining -= dt;
    if (g.searchRemaining <= 1e-6) this.resumePatrol(g);
  }

  /** With `crowd` (this frame's) the guards steer round everyone and wait their turn at doorways. */
  update(dt: number, eye: THREE.Vector3, wanted: boolean, crowd?: CrowdContext): void {
    this.distanceCache = null;
    // Only the wanted -> clean transition drops pursuit; reports about a
    // not-yet-flagged outfit still get investigated.
    if (this.wasWanted && !wanted) this.clearPursuit();
    this.wasWanted = wanted;
    // A catch freezes everyone until the escort begins (or pursuit clears);
    // during an escort guards keep moving, but nobody pursues or catches.
    const escorting = this.escortId !== null;
    if ((this.caught && !escorting) || dt <= 0) return;
    this.stepVisits(dt);
    for (const g of this.guards) {
      const i = g.slot;
      for (const [id, left] of g.doorsAvoided) {
        if (left - dt <= 1e-9) g.doorsAvoided.delete(id);
        else g.doorsAvoided.set(id, left - dt);
      }
      if (g.mode === 'escorting') {
        g.lastKnownPlayerPos = { x: eye.x, z: eye.z };
      } else if (!escorting && wanted && this.sees(g, eye, 16)) {
        if (g.mode !== 'pursuing') {
          g.path = [];
          g.retry = 0;
          g.mode = 'pursuing';
          g.steer.asideLeft = 0; // no more standing aside
          this.onPursuit?.(g.id);
        }
        g.lastKnownPlayerPos = { x: eye.x, z: eye.z };
      } else if (g.mode === 'pursuing') {
        this.investigate(g);
      }
      const from = displaced(g.steer, g.x, g.z);
      const { x: fromX, z: fromZ } = g;
      // Before the hold, which looks at where he is heading.
      if (g.mode === 'tailing') this.aimTail(g, eye);
      // Nothing holds a pursuer or an escort: not a turn, the player or an order to step
      // aside. A player on the move is soon too far from a held escort, and fails for it.
      const held = crowd !== undefined &&
        g.mode !== 'monitoring' && g.mode !== 'pursuing' && g.mode !== 'escorting' &&
        crowdHold(g.steer, this.steerInput(g), crowd, dt);
      if (!held) {
        if (g.mode === 'tailing') this.tail(g, dt, eye);
        else if (g.mode !== 'monitoring') this.move(g, dt);
      } else if (g.mode === 'tailing') {
        const { x, z } = this.walkTarget(g) ?? eye;
        g.yaw = Math.atan2(x - g.x, z - g.z);
      }
      g.moving = Math.hypot(g.x - fromX, g.z - fromZ) > 1e-6;
      if (g.mode === 'visiting' && this.desk && distance(g, this.desk) < 1e-3) this.sit(g, this.desk);
      if (g.mode === 'monitoring') {
        this.applySeatedPose(i, g);
      } else {
        if (crowd) stepSteer(g.steer, this.steerInput(g), crowd, dt);
        // Animate from the distance actually covered: sprinting guards stride
        // faster and wider, a guard spinning in place stands neutral.
        const { x, z } = displaced(g.steer, g.x, g.z);
        const covered = Math.hypot(x - from.x, z - from.z) / dt;
        const speed = held && covered < SHUFFLE_SPEED_MPS ? 0 : covered;
        this.phases[i] += dt * walkPhaseRate(speed);
        applyWalkPose(this.rigs[i], this.phases[i], speed, x, z);
      }
      this.meshes[i].rotation.y = g.yaw;
      if (!escorting && g.mode === 'pursuing' && distance(g, eye) <= 1.3 &&
          this.world.canWalk(g, eye) && this.sees(g, eye, 16)) {
        this.caught = true;
        this.onCatchPlayer(g.id);
        return;
      }
    }
  }

  /**
   * The desk schedule (V3C2 §3.1): on 'send' the nearest patrolling guard by
   * walking distance heads for the desk, on 'release' he patrols again.
   * Pursuit, an investigation or an escort cuts the visit short, as does a
   * walk that takes too long.
   */
  private stepVisits(dt: number): void {
    const desk = this.desk;
    if (!desk) return;
    let visitor = this.guards.find(g => g.id === this.visitorId) ?? null;
    if (visitor?.mode === 'visiting') this.visitWalk += dt;
    if (visitor && (visitor.mode !== 'visiting' && visitor.mode !== 'monitoring' ||
        this.visitWalk > VISIT_WALK_LIMIT_SECONDS)) {
      if (visitor.mode === 'visiting') this.resumePatrol(visitor);
      this.visits.abort();
      this.visitorId = null;
      visitor = null;
    }
    const event = this.visits.step(dt, visitor?.mode === 'monitoring');
    if (event === 'release' && visitor) {
      this.resumePatrol(visitor);
      this.visitorId = null;
    } else if (event === 'send') {
      let best: Guard | null = null;
      let bestDistance = Infinity;
      for (const g of this.guards) {
        // Never the tail or the escort: only a guard out on patrol.
        if (g.mode !== 'patrolling') continue;
        const walk = this.pathDistance(g, desk);
        if (walk < bestDistance) {
          best = g;
          bestDistance = walk;
        }
      }
      if (!best) {
        this.visits.abort();
        return;
      }
      this.resumePatrol(best);
      best.mode = 'visiting';
      this.visitorId = best.id;
      this.visitWalk = 0;
    }
  }

  /** Seated at the desk, facing the monitors. */
  private sit(g: Guard, desk: SecurityDesk): void {
    g.mode = 'monitoring';
    g.x = desk.x;
    g.z = desk.z;
    g.yaw = desk.yaw;
    g.path = [];
    g.pathGoal = null;
    g.steer = createSteerState(desk.x, desk.z);
  }

  private applySeatedPose(slot: number, g: Guard): void {
    const rig = this.rigs[slot];
    rig.root.position.set(g.x, COUCH_POSE.y, g.z);
    for (const leg of [rig.leftLeg, rig.rightLeg]) if (leg) leg.rotation.x = COUCH_POSE.leg;
    for (const arm of [rig.leftArm, rig.rightArm]) if (arm) arm.rotation.x = COUCH_POSE.arm;
  }

  /**
   * The tail (V3C2 §3.4): more than 6 m behind, he runs after the player
   * through any door a guard opens until within 4.5 m, then stands and
   * watches. He never stops in a doorway or a stall front the player may
   * need: there he walks on while at least 3 m off, and otherwise backs out.
   * A closed stall is never a door he opens, so he waits outside it.
   */
  private tail(g: Guard, dt: number, eye: THREE.Vector3): void {
    if (g.closing) {
      this.move(g, dt);
      return;
    }
    if (this.doors?.inDoorway?.(g)) this.backAway(g, dt, eye);
    g.yaw = Math.atan2(eye.x - g.x, eye.z - g.z);
  }

  /** Whether the tail closes in or stands, and where the player is now. */
  private aimTail(g: Guard, eye: THREE.Vector3): void {
    const [near, far] = TAIL_DISTANCE_M;
    const gap = distance(g, eye);
    const inDoorway = this.doors?.inDoorway?.(g) ?? false;
    if (gap > far + 1e-9) g.closing = true;
    else if (g.closing && (gap < near || (gap <= TAIL_STOP_M && !inDoorway))) g.closing = false;
    if (g.closing) {
      g.lastKnownPlayerPos = { x: eye.x, z: eye.z };
      return;
    }
    g.lastKnownPlayerPos = null;
    g.path = [];
    g.pathGoal = null;
    g.doorWait = 0;
    g.doorsOpened.clear();
    g.doorFirstOpen = null;
  }

  /** One walking step away from the player: straight back, else turned up to 90° off. */
  private backAway(g: Guard, dt: number, eye: THREE.Vector3): void {
    const away = Math.atan2(g.x - eye.x, g.z - eye.z);
    const stride = GUARD_PATROL_SPEED_MPS * dt;
    for (const turn of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
      const next = { x: g.x + Math.sin(away + turn) * stride, z: g.z + Math.cos(away + turn) * stride };
      if (!this.world.canWalk(g, next)) continue;
      g.x = next.x;
      g.z = next.z;
      return;
    }
  }

  dispose(): void {
    // Mirrored body parts share geometry, so dispose each resource once.
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        geometries.add(child.geometry);
        for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
          materials.add(material);
        }
      });
    }
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.meshes.length = this.guards.length = this.rigs.length = this.phases.length = 0;
  }
}
