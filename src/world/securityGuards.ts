import * as THREE from 'three';
import type { AssetRegistry } from './assets';
import { applyWalkPose, findRig, walkPhaseRate, type CharacterRig } from './characterRig';
import type { InteractableManager } from './interactables';
import type { WaypointXZ } from './npcs';

interface Guard extends WaypointXZ {
  id: string;
  yaw: number;
  mode: 'patrolling' | 'pursuing' | 'investigating';
  lastKnownPlayerPos: WaypointXZ | null;
  path: WaypointXZ[];
  pathGoal: WaypointXZ | null;
  searchRemaining: number;
  retry: number;
}

function distance(a: WaypointXZ, b: WaypointXZ) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export class SecurityGuardManager {
  private guards: Guard[] = [];
  private caught = false;
  private wasWanted = false;
  private readonly rigs: CharacterRig[];
  private readonly phases: number[];

  private constructor(
    private readonly meshes: THREE.Object3D[],
    private readonly graph: readonly WaypointXZ[],
    private readonly world: InteractableManager,
    private readonly onCatchPlayer: (id: string) => void,
    private readonly onPursuit?: (id: string) => void,
  ) {
    this.rigs = meshes.map(findRig);
    this.phases = meshes.map(() => 0);
  }

  static async create(scene: THREE.Scene, assets: AssetRegistry,
    graph: readonly WaypointXZ[], world: InteractableManager,
    onCatchPlayer: (id: string) => void, onPursuit?: (id: string) => void) {
    const meshes = await Promise.all(Array.from({ length: 3 },
      () => assets.instantiate('security_guard_npc')));
    scene.add(...meshes);
    const manager = new SecurityGuardManager(meshes, graph, world, onCatchPlayer, onPursuit);
    manager.reset(1);
    return manager;
  }

  reset(shift: number): void {
    this.caught = false;
    this.wasWanted = false;
    this.guards = [];
    const count = shift >= 5 ? 3 : 2;
    this.meshes.forEach((mesh, i) => {
      mesh.visible = i < count;
      if (!mesh.visible) return;
      const start = Math.floor(i * this.graph.length / count);
      const candidates = [...this.graph.slice(start), ...this.graph.slice(0, start)];
      const { x, z } = candidates.find(node =>
        node.neighbors?.some(j => this.world.canWalk(node, this.graph[j])))
        ?? candidates[0] ?? { x: 0, z: 0 };
      this.guards.push({ id: 'guard_' + i, x, z, yaw: 0, mode: 'patrolling',
        lastKnownPlayerPos: null, path: [], pathGoal: null, searchRemaining: 0, retry: 0 });
      this.phases[i] = 0;
      applyWalkPose(this.rigs[i], 0, 0, x, z);
      mesh.rotation.y = 0;
    });
  }

  getAgents(): readonly Readonly<Guard>[] { return this.guards; }

  isPursuing(): boolean {
    return this.guards.some(g => g.mode === 'pursuing');
  }

  clearPursuit(): void {
    this.caught = false;
    for (const guard of this.guards) {
      if (guard.mode !== 'patrolling') this.resumePatrol(guard);
    }
  }

  private resumePatrol(g: Guard): void {
    g.mode = 'patrolling';
    g.lastKnownPlayerPos = null;
    g.path = [];
    g.pathGoal = null;
    g.searchRemaining = 0;
    g.retry = 0;
  }

  alert(position: WaypointXZ): void {
    for (const g of this.guards) {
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
    const start = heading >= 0 && this.world.canWalk(g, this.graph[heading])
      ? heading : byDistance(g).find(i => this.world.canWalk(g, this.graph[i]));
    if (start === undefined) return [];
    if (goal && distance(g, this.graph[start]) > .001 &&
        this.world.canWalk(this.graph[start], goal)) return [this.graph[start]];
    const parent = new Map<number, number>([[start, -1]]);
    for (const current of parent.keys()) {
      for (const next of this.graph[current].neighbors ?? []) {
        if (next < 0 || next >= this.graph.length || parent.has(next)) continue;
        if (this.world.canWalk(this.graph[current], this.graph[next])) parent.set(next, current);
      }
    }
    let end: number | undefined;
    if (goal) {
      const reachable = byDistance(goal).filter(i => parent.has(i));
      end = reachable.find(i => this.world.canWalk(this.graph[i], goal)) ?? reachable[0];
    } else {
      const options = [...parent.keys()].filter(i => i !== start);
      end = options[Math.floor(Math.random() * options.length)];
    }
    if (end === undefined) return [];
    const path: number[] = [];
    for (let i = end; i !== -1; i = parent.get(i)!) path.unshift(i);
    if (distance(g, this.graph[start]) < .001) path.shift();
    // Skip leading nodes when a later one is directly walkable from here.
    for (let k = path.length - 1; k > 0; k--) {
      if (this.world.canWalk(g, this.graph[path[k]])) return path.slice(k).map(i => this.graph[i]);
    }
    return path.map(i => this.graph[i]);
  }

  // Re-plan at once when a route is used up or its goal moves; only a failed
  // plan waits before retrying.
  private move(g: Guard, dt: number): void {
    const goal = g.lastKnownPlayerPos;
    const direct = goal && this.world.canWalk(g, goal);
    g.retry -= dt;
    if (direct) {
      g.path = [];
      g.pathGoal = null;
    } else {
      if (g.path.length && !this.world.canWalk(g, g.path[0])) g.path = [];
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
      if (g.mode === 'investigating') this.search(g, dt);
      return;
    }
    const step = Math.min(1, dt * (goal ? 6.8 : 1.8) / remaining);
    const focus = g.mode === 'pursuing' && goal ? goal : next;
    g.yaw = Math.atan2(focus.x - g.x, focus.z - g.z);
    g.x += (next.x - g.x) * step;
    g.z += (next.z - g.z) * step;
    if (step === 1 && !direct) g.path.shift();
  }

  private search(g: Guard, dt: number): void {
    g.yaw += dt * Math.PI * 2 / 3;
    g.searchRemaining -= dt;
    if (g.searchRemaining <= 1e-6) this.resumePatrol(g);
  }

  update(dt: number, eye: THREE.Vector3, wanted: boolean): void {
    // Only the wanted -> clean transition drops pursuit; reports about a
    // not-yet-flagged outfit still get investigated.
    if (this.wasWanted && !wanted) this.clearPursuit();
    this.wasWanted = wanted;
    if (this.caught || dt <= 0) return;
    for (const [i, g] of this.guards.entries()) {
      if (wanted && this.sees(g, eye, 16)) {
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
      if (g.mode === 'pursuing' && distance(g, eye) <= 1.3 &&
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
