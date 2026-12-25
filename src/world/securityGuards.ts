import * as THREE from 'three';
import type { AssetRegistry } from './assets';
import { applyWalkPose, findRig, walkPhaseRate, type CharacterRig } from './characterRig';
import { EMPLOYEE_ROOM_BOUNDS } from './employeeRoom';
import type { DoorInteractableId, InteractableManager } from './interactables';
import { MAINTENANCE_CLOSET_BOUNDS } from './maintenanceCloset';
import { SECURITY_ROOM_BOUNDS } from './securityRoom';
import type { WaypointXZ } from './npcs';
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
/** Guards on duty: three in shifts 1-4, four from shift 5. */
const guardCount = (shift: number) => shift >= 5 ? 4 : 3;
/** Guards start at least this far from each other and from the player's spawn. */
const GUARD_START_SPACING_M = 8;

/** Which doors guards may open, and how. Stall doors are never openable. */
export interface GuardDoorControl {
  canOpen(id: DoorInteractableId): boolean;
  /** Logical door state: an open door's leaf is planned around like any wall. */
  isOpen(id: DoorInteractableId): boolean;
  open(id: DoorInteractableId): void;
}

interface Guard extends WaypointXZ {
  id: string;
  yaw: number;
  /** `escorting`: walking a caught player to a shakedown cabinet (spec 3.7). */
  mode: 'patrolling' | 'pursuing' | 'investigating' | 'escorting';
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
}

function distance(a: WaypointXZ, b: WaypointXZ) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function inStaffRoom({ x, z }: WaypointXZ) {
  return [MAINTENANCE_CLOSET_BOUNDS, EMPLOYEE_ROOM_BOUNDS, SECURITY_ROOM_BOUNDS]
    .some(room => x >= room.minX && x <= room.maxX && z >= room.minZ && z <= room.maxZ);
}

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
  }

  static async create(scene: THREE.Scene, assets: AssetRegistry,
    graph: readonly WaypointXZ[], world: InteractableManager,
    onCatchPlayer: (id: string) => void, onPursuit?: (id: string) => void,
    doors?: GuardDoorControl, rng: () => number = () => Math.random()) {
    const meshes = await Promise.all(Array.from({ length: guardCount(Infinity) },
      () => assets.instantiate('security_guard_npc')));
    scene.add(...meshes);
    const manager = new SecurityGuardManager(meshes, graph, world, onCatchPlayer, onPursuit, doors, rng);
    manager.reset(1);
    return manager;
  }

  reset(shift: number): void {
    this.caught = false;
    this.wasWanted = false;
    this.escortId = null;
    this.distanceCache = null;
    this.guards = [];
    const count = guardCount(shift);
    this.meshes.forEach((mesh, i) => {
      mesh.visible = i < count;
      if (!mesh.visible) return;
      const start = Math.floor(i * this.graph.length / count);
      const candidates = [...this.graph.slice(start), ...this.graph.slice(0, start)];
      const walkable = candidates.filter(node =>
        node.neighbors?.some(j => this.canWalk(node, this.graph[j])));
      // From this guard's share of the graph, the first node with room to start,
      // out on the floor: never in a staff room or a restroom annex.
      const { x, z } = walkable.find(node => !inStaffRoom(node) && !node.zone &&
        [SPAWN_POS, ...this.guards].every(other => distance(node, other) >= GUARD_START_SPACING_M))
        ?? walkable[0] ?? candidates[0] ?? { x: 0, z: 0 };
      this.guards.push({ id: 'guard_' + i, x, z, yaw: 0, mode: 'patrolling',
        lastKnownPlayerPos: null, path: [], pathGoal: null, searchRemaining: 0, retry: 0,
        doorWait: 0, doorsOpened: new Map(), doorFirstOpen: null, doorsAvoided: new Map() });
      this.phases[i] = 0;
      applyWalkPose(this.rigs[i], 0, 0, x, z);
      mesh.rotation.y = 0;
    });
  }

  getAgents(): readonly Readonly<Guard>[] { return this.guards; }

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

  /** Drops pursuit and investigation. An escort only ends through `endEscort`. */
  clearPursuit(): void {
    this.caught = false;
    for (const guard of this.guards) {
      if (guard.mode !== 'patrolling' && guard.mode !== 'escorting') this.resumePatrol(guard);
    }
  }

  /** The catching guard escorts the player; every other guard goes back to patrol. */
  beginEscort(guardId: string): void {
    const escort = this.guards.find(g => g.id === guardId);
    if (!escort) return;
    this.escortId = guardId;
    for (const g of this.guards) {
      this.resumePatrol(g);
      if (g === escort) g.mode = 'escorting';
    }
  }

  /** Everyone patrols again and a later catch can fire. */
  endEscort(): void {
    this.escortId = null;
    this.caught = false;
    for (const g of this.guards) this.resumePatrol(g);
  }

  getEscortGuard(): Readonly<Guard> | null {
    return this.escortId === null ? null : this.guards.find(g => g.id === this.escortId) ?? null;
  }

  private resumePatrol(g: Guard): void {
    g.mode = 'patrolling';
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
      // The escort stays on the player it is walking.
      if (g.mode === 'escorting') continue;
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

  private sees(g: Guard, eye: THREE.Vector3, range: number): boolean {
    const origin = new THREE.Vector3(g.x, 1.65, g.z);
    const dot = (eye.x - g.x) * Math.sin(g.yaw) + (eye.z - g.z) * Math.cos(g.yaw);
    return origin.distanceTo(eye) <= range && dot >= distance(g, eye) * Math.cos(55 * Math.PI / 180)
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
      const options = [...parent.keys()].filter(i => i !== start);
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
    const goal = g.lastKnownPlayerPos;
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
    const speed = goal ? GUARD_CHASE_SPEED_MPS : GUARD_PATROL_SPEED_MPS;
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
    const focus = g.mode === 'pursuing' && goal ? goal : next;
    g.yaw = Math.atan2(focus.x - g.x, focus.z - g.z);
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

  update(dt: number, eye: THREE.Vector3, wanted: boolean): void {
    this.distanceCache = null;
    // Only the wanted -> clean transition drops pursuit; reports about a
    // not-yet-flagged outfit still get investigated.
    if (this.wasWanted && !wanted) this.clearPursuit();
    this.wasWanted = wanted;
    // A catch freezes everyone until the escort begins (or pursuit clears);
    // during an escort guards keep moving, but nobody pursues or catches.
    const escorting = this.escortId !== null;
    if ((this.caught && !escorting) || dt <= 0) return;
    for (const [i, g] of this.guards.entries()) {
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
          this.onPursuit?.(g.id);
        }
        g.lastKnownPlayerPos = { x: eye.x, z: eye.z };
      } else if (g.mode === 'pursuing') {
        this.investigate(g);
      }
      const fromX = g.x;
      const fromZ = g.z;
      this.move(g, dt);
      // Animate from the distance actually covered: sprinting guards stride
      // faster and wider, a guard spinning in place stands neutral.
      const speed = Math.hypot(g.x - fromX, g.z - fromZ) / dt;
      this.phases[i] += dt * walkPhaseRate(speed);
      applyWalkPose(this.rigs[i], this.phases[i], speed, g.x, g.z);
      this.meshes[i].rotation.y = g.yaw;
      if (!escorting && g.mode === 'pursuing' && distance(g, eye) <= 1.3 &&
          this.world.canWalk(g, eye) && this.sees(g, eye, 16)) {
        this.caught = true;
        this.onCatchPlayer(g.id);
        return;
      }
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
