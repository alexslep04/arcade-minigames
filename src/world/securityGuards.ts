import * as THREE from 'three';
import type { AssetRegistry } from './assets';
import type { InteractableManager } from './interactables';
import { findWaypointIndexPath, type WaypointXZ } from './npcs';

interface Guard extends WaypointXZ {
  id: string;
  yaw: number;
  mode: 'patrolling' | 'pursuing' | 'investigating';
  lastKnownPlayerPos: WaypointXZ | null;
  path: WaypointXZ[];
  searchRemaining: number;
  retry: number;
}

function distance(a: WaypointXZ, b: WaypointXZ) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export class SecurityGuardManager {
  private guards: Guard[] = [];
  private caught = false;

  private constructor(
    private readonly meshes: THREE.Object3D[],
    private readonly graph: readonly WaypointXZ[],
    private readonly world: InteractableManager,
    private readonly onCatchPlayer: (id: string) => void,
    private readonly onPursuit?: (id: string) => void,
  ) {}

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
        lastKnownPlayerPos: null, path: [], searchRemaining: 0, retry: 0 });
      mesh.position.set(x, 0, z);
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
  private route(g: Guard, goal: WaypointXZ | null): WaypointXZ[] {
    const indices = this.graph.map((_, i) => i);
    const nearest = (point: WaypointXZ, skip?: number) => indices
      .sort((a, b) => distance(point, this.graph[a]) - distance(point, this.graph[b]))
      .find(i => i !== skip && this.world.canWalk(point, this.graph[i]));
    const start = nearest(g);
    if (start === undefined) return [];
    if (goal && distance(g, this.graph[start]) > .001 &&
        this.world.canWalk(this.graph[start], goal)) return [this.graph[start]];
    const options = indices.filter(i => i !== start);
    const end = goal ? nearest(goal, start) : options[Math.floor(Math.random() * options.length)];
    if (end === undefined) return [];
    const path = findWaypointIndexPath(this.graph, start, end,
      (from, to) => this.world.canWalk(from, to)) ?? [];
    if (distance(g, this.graph[start]) < .001) path.shift();
    return path.map(i => this.graph[i]);
  }

  private move(g: Guard, dt: number): void {
    const goal = g.lastKnownPlayerPos;
    const direct = goal && this.world.canWalk(g, goal);
    if (direct) g.path = [];
    g.retry -= dt;
    if (!direct && !g.path.length && g.retry <= 0) {
      g.path = this.route(g, goal);
      g.retry = .3;
    }
    const next = direct ? goal : g.path[0];
    if (!next || (!direct && !this.world.canWalk(g, next))) {
      g.path = [];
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
    if (!wanted) this.clearPursuit();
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
      this.move(g, dt);
      this.meshes[i].position.set(g.x, 0, g.z);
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
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material.dispose();
      });
    }
    this.meshes.length = this.guards.length = 0;
  }
}
