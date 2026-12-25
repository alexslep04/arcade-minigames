import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AssetRegistry, clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import { InteractableManager, type DoorInteractableId } from '../../src/world/interactables';
import {
  GUARD_CHASE_SPEED_MPS,
  GUARD_DOOR_AVOID_SECONDS,
  GUARD_DOOR_PAUSE_SECONDS,
  GUARD_DOOR_WAIT_CAP_SECONDS,
  GUARD_PATROL_SPEED_MPS,
  SecurityGuardManager,
} from '../../src/world/securityGuards';
import { ESCORT_FOLLOW_DISTANCE_M } from '../../src/stealthFlow';
import { isInSecurityRoom } from '../../src/world/securityRoom';
import { NpcManager } from '../../src/world/npcs';
import { QuotaBoard } from '../../src/world/quotaBoard';
import {
  ArcadeWorld,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
  SPAWN_POS,
} from '../../src/world/scene';
import { createInitialState } from '../../src/sim/engine';
import { createMock2dDocument } from './mock2d';

const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
const eye = (z: number, x = 0) => new THREE.Vector3(x, 1.65, z);
const graph = [
  { x: 0, z: 0, neighbors: [1] },
  { x: 3, z: 0, neighbors: [0, 2] },
  { x: 3, z: 30, neighbors: [1] },
];
/** Moves every guard but the first far off the fixture, facing away from it. */
function parkOthers(guards: SecurityGuardManager) {
  guards.getAgents().slice(1).forEach((g, i) => Object.assign(g, { x: 1000 + i * 10, z: -1000 }));
}
async function setup() {
  const world = new InteractableManager();
  const caught = vi.fn();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, graph, world, caught,
    undefined, undefined, () => 0);
  return { guards, world, caught, guard: guards.getAgents()[0] };
}

it('V3C2: guards start out on the floor, never in a staff room or a restroom annex', async () => {
  // No geometry: every edge is walkable, so only the start rule picks the nodes.
  const nodes = createGuardNavigationGraph();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(),
    vi.fn(), undefined, undefined, () => 0);
  for (const shift of [1, 5]) {
    guards.reset(shift);
    for (const g of guards.getAgents()) {
      const node = nodes.find(n => n.x === g.x && n.z === g.z);
      expect(node, `${g.id} on a node`).toBeDefined();
      expect(node!.zone, `${g.id} in shift ${shift}`).toBeUndefined();
      expect(isInSecurityRoom(g), `${g.id} in shift ${shift}`).toBe(false);
      expect(g.z, `${g.id} in shift ${shift}`).toBeGreaterThan(-23);
    }
  }
  guards.dispose();
});

it('patrols past clean outfits and scales with shift', async () => {
  const { guards, guard, caught } = await setup();
  expect(guards.getAgents()).toHaveLength(3);
  guards.update(.1, eye(1), false);
  expect(guard.mode).toBe('patrolling');
  expect(guard.x).toBeGreaterThan(0);
  expect(caught).not.toHaveBeenCalled();
  guards.reset(5);
  expect(guards.getAgents()).toHaveLength(4);
  guards.dispose();
  expect(guards.getAgents()).toHaveLength(0);
});

it('sprints indefinitely, catches once and stops on clearance', async () => {
  const { guards, guard, caught } = await setup();
  parkOthers(guards);
  for (let i = 0; i < 150; i++) guards.update(.1, eye(guard.z + 9), true);
  expect(guard.z).toBeCloseTo(90); // 150 x 0.1 s at 6.0 m/s
  guards.update(.1, eye(guard.z + 1), true);
  expect(caught).toHaveBeenCalledTimes(1);
  guards.update(.1, eye(guard.z + 1), false);
  expect(guard.mode).toBe('patrolling');
});

it('investigates a fixed last sighting, then searches for three seconds', async () => {
  const { guards, guard } = await setup();
  guards.update(.1, eye(3.4), true);
  // 6 updates x 0.6 m at 6.0 m/s reach the 3.4 m sighting.
  for (let i = 0; i < 5; i++) guards.update(.1, eye(-20), true);
  expect(guard.z).toBeCloseTo(3.4);
  for (let i = 0; i < 29; i++) guards.update(.1, eye(-20), true);
  expect(guard.mode).toBe('investigating');
  guards.update(.1, eye(-20), true);
  expect(guard.mode).toBe('patrolling');
});

it('checks cone, range, swinging doors and replacement cabinets', async () => {
  const { guards, world } = await setup();
  expect(guards.hasLineOfSight(eye(-1))).toBe(false);
  expect(guards.hasLineOfSight(eye(1, -2))).toBe(false);
  expect(guards.hasLineOfSight(eye(16.01))).toBe(false);
  expect(guards.hasLineOfSight(eye(16))).toBe(true);
  const door = new THREE.Mesh(new THREE.BoxGeometry(10, 3, .1));
  door.position.set(0, 1.5, 2);
  world.register('south_stall_door_0', door);
  expect(guards.hasLineOfSight(eye(4), 4)).toBe(false);
  door.position.x = 10;
  expect(guards.hasLineOfSight(eye(4), 4)).toBe(true);
  const cabinet = door.clone();
  cabinet.position.x = 0;
  world.register('cabinet_0', cabinet);
  expect(guards.hasLineOfSight(eye(4), 4)).toBe(false);
  world.unregister('cabinet_0');
  expect(guards.hasLineOfSight(eye(4), 4)).toBe(true);
});

it('detours around low counters even with eye contact', async () => {
  const { guards, guard, world } = await setup();
  const counter = new THREE.Mesh(new THREE.BoxGeometry(2, 1, .4));
  counter.position.set(0, .5, 2);
  world.registerOccluder(counter);
  guards.update(.1, eye(5), true);
  expect(guard.mode).toBe('pursuing');
  expect(guard.x).toBeGreaterThan(0);
});

it('checks behind, facing, distraction, exclusion and turning', async () => {
  const world = new InteractableManager();
  const npcs = await NpcManager.create(new THREE.Scene(), assets, graph, []);
  const forward = new THREE.Vector3(0, 0, 1);
  const find = (z: number) => npcs.findPickpocketTarget(eye(z), forward, world, new Set());
  expect(find(1)).toBeNull();
  expect(find(-1)?.id).toBe('customer_0');
  const [npc] = npcs.getAgents();
  const onlyFirst = (agent: typeof npc) => agent === npc;
  expect(npcs.hasWitness(eye(1), world, npc.id, onlyFirst)).toBe(false);
  expect(npcs.hasWitness(eye(1), world, undefined, onlyFirst)).toBe(true);
  npc.activity = 'playing_machine';
  npc.distracted = true;
  expect(find(-1)?.isPlayingMachine).toBe(true);
  expect(npcs.hasWitness(eye(1), world, undefined, onlyFirst)).toBe(false);
  npcs.turnToward(npc.id, eye(-1));
  expect(npcs.getCustomers()[0].facing.z).toBeCloseTo(-1);
});

it('investigates reports without seeing or catching through a closed wall', async () => {
  const { guards, guard, world, caught } = await setup();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(20, 4, .1));
  wall.position.set(0, 1, .5);
  world.registerOccluder(wall);
  guards.alert(eye(1));
  guards.update(.1, eye(1), true);
  expect(guard.mode).toBe('investigating');
  expect(guards.isPursuing()).toBe(false);
  expect(caught).not.toHaveBeenCalled();
  expect(guard.z).toBeLessThan(.5);
  guards.clearPursuit();
  expect(guard.mode).toBe('patrolling');
});

it('refreshes the moving child of an already cached stall', async () => {
  const { guards, world } = await setup();
  const stall = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.position.set(-1, 1.5, 2);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(2, 3, .1));
  panel.position.x = 1;
  pivot.add(panel);
  stall.add(pivot);
  world.registerOccluder(stall);
  world.register('stall_door_0', pivot);
  expect(guards.hasLineOfSight(eye(4), 4)).toBe(false);
  pivot.rotation.y = Math.PI / 2;
  expect(guards.hasLineOfSight(eye(4), 4)).toBe(true);
  pivot.rotation.y = 0;
  expect(guards.hasLineOfSight(eye(4), 4)).toBe(false);
});

async function setupGraph(nodes: { x: number; z: number; neighbors?: number[] }[]) {
  const world = new InteractableManager();
  const caught = vi.fn();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, world, caught,
    undefined, undefined, () => 0);
  return { guards, world, caught, guard: guards.getAgents()[0] };
}

it('heads for the closest reachable node when the last sighting is sealed off', async () => {
  const { guards, guard, world } = await setup();
  // A closed box around (3, 40): no node can walk straight to it.
  for (const [w, d, x, z] of [[4, .1, 3, 38], [4, .1, 3, 42], [.1, 4, 1, 40], [.1, 4, 5, 40]]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d));
    wall.position.set(x, 2, z);
    world.registerOccluder(wall);
  }
  guards.alert(eye(40, 3));
  for (let i = 0; i < 20; i++) guards.update(.1, eye(40, 3), true);
  expect(guard.mode).toBe('investigating');
  expect(guard.searchRemaining).toBe(3);
  expect(guard.z).toBeGreaterThan(5);
  for (let i = 0; i < 40; i++) guards.update(.1, eye(40, 3), true);
  expect(guard.x).toBeCloseTo(3);
  expect(guard.z).toBeCloseTo(30);
});

it('re-plans a pursuit route when the sighted player moves', async () => {
  const { guards, guard, world } = await setupGraph([
    { x: 0, z: 0, neighbors: [1, 2] },
    { x: 2.5, z: 0, neighbors: [0] },
    { x: -2.5, z: 0, neighbors: [0] },
  ]);
  // Spans x -1..2: node (2.5,0) can reach (2.5,15) but not (-2.5,15).
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3, 1, .2));
  counter.position.set(.5, .5, 2);
  world.registerOccluder(counter);
  guards.update(.1, eye(15, 2.5), true);
  expect(guard.mode).toBe('pursuing');
  const x = guard.x;
  expect(x).toBeGreaterThan(0);
  guards.update(.1, eye(15, -2.5), true);
  guards.update(.1, eye(15, -2.5), true);
  expect(guard.mode).toBe('pursuing');
  expect(guard.x).toBeLessThan(x);
});

it('keeps moving when a short route is used up', async () => {
  const { guards, guard } = await setupGraph([
    { x: 0, z: 0, neighbors: [1] },
    { x: .2, z: 0, neighbors: [0] },
  ]);
  for (let i = 0; i < 12; i++) {
    const before = { x: guard.x, z: guard.z };
    guards.update(.05, eye(-20), false);
    expect(Math.hypot(guard.x - before.x, guard.z - before.z)).toBeGreaterThan(0);
  }
});

it('keeps investigating a report while the outfit is not wanted', async () => {
  const { guards, guard } = await setup();
  guards.alert(eye(3.4));
  guards.update(.1, eye(3.4), false);
  expect(guard.mode).toBe('investigating');
  expect(guard.z).toBeGreaterThan(0);
  expect(guards.isPursuing()).toBe(false);
  guards.update(.1, eye(3.4), true);
  guards.update(.1, eye(3.4), false);
  expect(guard.mode).toBe('patrolling');
});

// Reviewer scenario: a long low counter gives sight but no walk, so the
// guard must route around its end while the player moves.
async function chase(playerX: (t: number) => number) {
  const { guards, world, caught } = await setupGraph([
    { x: 0, z: 0, neighbors: [1] },
    { x: 10, z: 0, neighbors: [0, 2] },
    { x: 10, z: 5, neighbors: [1] },
  ]);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(18, 1, .2));
  counter.position.set(-1, .5, 2.5);
  world.registerOccluder(counter);
  const [guard, other] = guards.getAgents() as readonly { x: number; z: number }[];
  Object.assign(guard, { x: 2, z: 0 });
  Object.assign(other, { x: 1000, z: -1000 });
  for (let frame = 1; frame <= 600; frame++) {
    guards.update(1 / 60, eye(5, playerX(frame / 60)), true);
    if (caught.mock.calls.length) return { at: frame / 60, by: caught.mock.calls[0][0] };
  }
  return { at: Infinity, by: undefined };
}
const pace = (speed: number) => (t: number) => {
  const p = (t * speed) % 12;
  return p < 6 ? -3 + p : 9 - p;
};

it('catches a player who stands still behind the counter', async () => {
  const { at, by } = await chase(() => 0);
  expect(by).toBe('guard_0');
  expect(at).toBeLessThan(4.5);
});

it('catches a player walking away along the counter', async () => {
  const { at, by } = await chase(t => Math.max(-6, -3 * t));
  expect(by).toBe('guard_0');
  expect(at).toBeLessThan(5.5);
});

it('catches a player pacing quickly behind the counter', async () => {
  const { at, by } = await chase(pace(4.8));
  expect(by).toBe('guard_0');
  expect(at).toBeLessThan(5);
});

it('catches a player pacing slowly behind the counter', async () => {
  const { at, by } = await chase(pace(1.5));
  expect(by).toBe('guard_0');
  expect(at).toBeLessThan(4.5);
});

it('customer witnesses only see thefts inside a 110 degree facing cone', async () => {
  const world = new InteractableManager();
  const npcs = await NpcManager.create(new THREE.Scene(), assets, graph, []);
  const [npc] = npcs.getAgents();
  const onlyFirst = (agent: typeof npc) => agent === npc;
  Object.assign(npc, { x: 0, z: 0, yaw: 0 }); // facing +Z
  expect(npcs.hasWitness(eye(4), world, undefined, onlyFirst)).toBe(true);
  expect(npcs.hasWitness(eye(4, 4), world, undefined, onlyFirst)).toBe(true); // 45 degrees off
  expect(npcs.hasWitness(eye(-4), world, undefined, onlyFirst)).toBe(false); // behind
  expect(npcs.hasWitness(eye(0, 4), world, undefined, onlyFirst)).toBe(false); // 90 degrees off
  expect(npcs.hasWitness(eye(9), world, undefined, onlyFirst)).toBe(false); // beyond 8 m
});

describe('NpcManager.findWitness', () => {
  async function witnessSetup() {
    const world = new InteractableManager();
    const npcs = await NpcManager.create(new THREE.Scene(), assets, graph, []);
    const [npc] = npcs.getAgents();
    Object.assign(npc, { x: 0, z: 0, yaw: 0 }); // facing +Z
    const onlyFirst = (agent: typeof npc) => agent === npc;
    return { world, npcs, npc, onlyFirst };
  }

  it('names a facing customer within 8 m and agrees with hasWitness', async () => {
    const { world, npcs, npc, onlyFirst } = await witnessSetup();
    expect(npcs.findWitness(eye(4), world, undefined, onlyFirst)).toBe(npc.id);
    expect(npcs.findWitness(eye(7.9), world, undefined, onlyFirst)).toBe(npc.id);
    expect(npcs.hasWitness(eye(4), world, undefined, onlyFirst)).toBe(true);
    expect(npcs.findWitness(eye(4), world, npc.id, onlyFirst)).toBeNull();
  });

  it('returns null behind, beyond 8 m, or while playing a machine; a distracted seated gambler still witnesses (V3A 3.8)', async () => {
    const { world, npcs, npc, onlyFirst } = await witnessSetup();
    expect(npcs.findWitness(eye(-4), world, undefined, onlyFirst)).toBeNull();
    expect(npcs.findWitness(eye(9), world, undefined, onlyFirst)).toBeNull();
    Object.assign(npc, { activity: 'playing_machine', distracted: true });
    expect(npcs.findWitness(eye(4), world, undefined, onlyFirst)).toBeNull();
    expect(npcs.hasWitness(eye(4), world, undefined, onlyFirst)).toBe(false);
    Object.assign(npc, { activity: 'gambling', distracted: true });
    expect(npcs.findWitness(eye(4), world, undefined, onlyFirst)).toBe(npc.id);
    expect(npcs.findWitness(eye(-4), world, undefined, onlyFirst)).toBeNull();
  });

  it('is blocked by a closed stall door pivot and sees through once it swings open', async () => {
    const { world, npcs, npc, onlyFirst } = await witnessSetup();
    const pivot = new THREE.Group();
    pivot.position.set(-0.5, 0, 2);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1, 2.2, .05));
    leaf.position.set(0.5, 1.1, 0);
    pivot.add(leaf);
    world.register('stall_door_1', pivot);
    expect(npcs.findWitness(eye(4), world, undefined, onlyFirst)).toBeNull();
    pivot.rotation.y = -Math.PI / 2;
    expect(npcs.findWitness(eye(4), world, undefined, onlyFirst)).toBe(npc.id);
  });
});

describe('guard humanoid rig', () => {
  // Patrol routing picks a random destination; pin it for deterministic tests.
  beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0); });
  afterEach(() => { vi.restoreAllMocks(); });
  const colorsOf = (root: THREE.Object3D) => {
    const colors = new Set<number>();
    root.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) if ('color' in mat) colors.add((mat as THREE.MeshStandardMaterial).color.getHex());
    });
    return colors;
  };
  async function realSetup() {
    const scene = new THREE.Scene();
    const world = new InteractableManager();
    const guards = await SecurityGuardManager.create(scene, new AssetRegistry(), graph, world, vi.fn(),
      undefined, undefined, () => 0);
    const mesh = scene.children[0];
    return { guards, scene, mesh, guard: guards.getAgents()[0],
      phase: () => (guards as unknown as { phases: number[] }).phases[0] };
  }

  it('uses the shared NPC body with a navy and yellow uniform', async () => {
    const { mesh } = await realSetup();
    for (const name of ['left_leg', 'right_leg', 'left_arm', 'right_arm']) {
      expect(mesh.getObjectByName(name)).toBeDefined();
    }
    const colors = colorsOf(mesh);
    expect(colors.has(0x1b2a5c)).toBe(true);
    expect(colors.has(0xffce48)).toBe(true);
  });

  it('animates legs while patrolling and cycles them much faster when pursuing', async () => {
    const { guards, mesh, guard, phase } = await realSetup();
    const leftLeg = mesh.getObjectByName('left_leg')!;
    const rightLeg = mesh.getObjectByName('right_leg')!;
    let before = phase();
    guards.update(.1, eye(-20), false);
    expect(guard.mode).toBe('patrolling');
    expect(leftLeg.rotation.x).not.toBe(0);
    expect(Math.sign(rightLeg.rotation.x)).toBe(-Math.sign(leftLeg.rotation.x));
    const patrolDelta = phase() - before;
    expect(patrolDelta).toBeGreaterThan(0);

    const ahead = () => eye(guard.z + 9 * Math.cos(guard.yaw), guard.x + 9 * Math.sin(guard.yaw));
    guards.update(.1, ahead(), true);
    expect(guard.mode).toBe('pursuing');
    before = phase();
    guards.update(.1, ahead(), true);
    const pursuitDelta = phase() - before;
    // 6.0 m/s against 1.8 m/s.
    expect(pursuitDelta).toBeGreaterThanOrEqual(3 * patrolDelta);
  });

  it('rests in a neutral pose while spinning in place during a search', async () => {
    const { guards, mesh, guard } = await realSetup();
    guards.alert({ x: guard.x, z: guard.z });
    guards.update(.1, eye(-20), false);
    expect(guard.mode).toBe('investigating');
    expect(mesh.getObjectByName('left_leg')!.rotation.x).toBe(0);
    expect(mesh.position.y).toBe(0);
  });

  it('disposes each geometry and material exactly once', async () => {
    const { guards, scene } = await realSetup();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    let meshCount = 0;
    for (const root of [...scene.children]) {
      root.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        meshCount++;
        geometries.add(child.geometry);
        materials.add(child.material as THREE.Material);
      });
    }
    // Shared within a body, so naive per-mesh disposal would double-dispose.
    expect(geometries.size).toBeLessThan(meshCount);
    const geoSpies = [...geometries].map(g => vi.spyOn(g, 'dispose'));
    const matSpies = [...materials].map(m => vi.spyOn(m, 'dispose'));
    guards.dispose();
    for (const spy of [...geoSpies, ...matSpies]) expect(spy).toHaveBeenCalledTimes(1);
    expect(scene.children).toHaveLength(0);
  });
});

describe('V3A guards: speed constants and door opening', () => {
  // Each real arcade build registers global screen updaters; drop them so
  // ArcadeWorld.update stays cheap test after test.
  afterEach(() => {
    clearCabinetScreenUpdaters();
    clearLiveScreenTextures();
  });
  /** Real-arcade simulations run many seconds of game time. */
  const SLOW = 20000;
  it('pins the speed and door-pause constants', () => {
    expect(GUARD_PATROL_SPEED_MPS).toBe(1.8);
    expect(GUARD_CHASE_SPEED_MPS).toBe(6.0);
    expect(GUARD_DOOR_PAUSE_SECONDS).toBe(0.4);
    expect(GUARD_DOOR_WAIT_CAP_SECONDS).toBe(1.5);
    expect(GUARD_DOOR_AVOID_SECONDS).toBe(5);
  });

  it('a pursuing guard covers 6.0 m/s x dt per unobstructed update', async () => {
    const { guards, guard } = await setup();
    guards.update(.05, eye(guard.z + 12), true);
    expect(guard.mode).toBe('pursuing');
    for (let i = 0; i < 10; i++) {
      const before = { x: guard.x, z: guard.z };
      guards.update(.05, eye(guard.z + 12), true);
      expect(Math.hypot(guard.x - before.x, guard.z - before.z)).toBeCloseTo(6.0 * .05, 6);
    }
  });

  it('patrol destinations come from the injected rng, not Math.random', async () => {
    const rng = vi.fn(() => 0.99);
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, graph,
      new InteractableManager(), vi.fn(), undefined, undefined, rng);
    const random = vi.spyOn(Math, 'random');
    try {
      guards.update(.1, eye(-20), false);
      expect(rng).toHaveBeenCalled();
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });

  /**
   * A tiny world: A(0,0) - B(0,6) straight through a door leaf at z = 3, or
   * around it through C(4,0) - D(4,6). The stub door never moves its leaf.
   */
  async function doorway(onOpen: (state: Map<DoorInteractableId, boolean>) => void) {
    const world = new InteractableManager();
    const pivot = new THREE.Group();
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(2, 2.4, .06));
    leaf.position.set(0, 1.2, 3);
    pivot.add(leaf);
    world.register('restroom_door', pivot);
    const state = new Map<DoorInteractableId, boolean>();
    let t = 0;
    const calls: number[] = [];
    const doors = {
      canOpen: (id: DoorInteractableId) => isGuardOpenableDoor(id),
      isOpen: (id: DoorInteractableId) => state.get(id) ?? false,
      open: vi.fn((id: DoorInteractableId) => {
        calls.push(t);
        state.set(id, true);
        onOpen(state);
      }),
    };
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, [
      { x: 0, z: 0, neighbors: [1, 2] },
      { x: 0, z: 6, neighbors: [0, 3] },
      { x: 4, z: 0, neighbors: [0, 3] },
      { x: 4, z: 6, neighbors: [2, 1] },
    ], world, vi.fn(), undefined, doors, () => 0);
    const [guard, ...others] = guards.getAgents() as readonly { x: number; z: number; mode: string }[];
    Object.assign(guard, { x: 0, z: 0 });
    parkOthers(guards);
    guards.alert({ x: 0, z: 6 });
    for (const other of others) Object.assign(other, { mode: 'patrolling', lastKnownPlayerPos: null });
    const run = (seconds: number) => {
      const trace: { t: number; x: number; z: number; mode: string }[] = [];
      const end = t + seconds;
      while (t < end - 1e-9) {
        t += 1 / 32;
        guards.update(1 / 32, new THREE.Vector3(1000, 1.65, 1000), false);
        trace.push({ t, x: guard.x, z: guard.z, mode: guard.mode });
      }
      return trace;
    };
    return { doors, calls, run, guard, state };
  }

  it('re-arms: a door that is closed again while the guard waits is reopened after another pause, until the cap from the first open hands off to a re-plan around it', async () => {
    // Traffic shuts the door right after each open, and the leaf never clears.
    const { calls, run, guard } = await doorway(state => state.set('restroom_door', false));
    const trace = run(8);
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < calls.length; i++) {
      expect(calls[i] - calls[i - 1]).toBeGreaterThanOrEqual(GUARD_DOOR_PAUSE_SECONDS - 1e-9);
    }
    // Re-opens never extend the cap: it runs from the first open of the wait.
    expect(calls.at(-1)! - calls[0]).toBeLessThanOrEqual(GUARD_DOOR_WAIT_CAP_SECONDS + 1e-9);
    const capAt = calls[0] + GUARD_DOOR_WAIT_CAP_SECONDS;
    // Then the guard walks on: around the leaf's end, never through it, to B.
    const after = trace.filter(s => s.t > capAt + 1 / 32 + 1e-9);
    expect(Math.hypot(after[0].x - trace[0].x, after[0].z - trace[0].z)).toBeGreaterThan(0);
    const reached = trace.findIndex(s => Math.hypot(s.x, s.z - 6) < 0.05);
    expect(reached).toBeGreaterThanOrEqual(0);
    expect(Math.max(...trace.slice(0, reached).map(s => s.x))).toBeGreaterThan(1.5);
    expect(trace.some(s => Math.abs(s.x) < 1.1 && s.z > 2.5 && s.z < 3.5)).toBe(false);
    expect(guard.mode).toBe('patrolling');
  });

  it('wait cap: a door that stays open but still blocks is treated as a wall and the guard re-plans around it', async () => {
    const { doors, run, guard } = await doorway(() => {});
    const trace = run(10);
    expect(doors.open).toHaveBeenCalledTimes(1);
    const reached = trace.findIndex(s => Math.hypot(s.x, s.z - 6) < 0.05);
    expect(reached).toBeGreaterThanOrEqual(0);
    // It went around the leaf's end (x = 1 plus body width) via the C side, never through it.
    expect(Math.max(...trace.slice(0, reached).map(s => s.x))).toBeGreaterThan(1.5);
    expect(trace.some(s => Math.abs(s.x) < 1.1 && s.z > 2.5 && s.z < 3.5)).toBe(false);
    expect(trace[reached].t).toBeLessThan(0.4 + GUARD_DOOR_WAIT_CAP_SECONDS + 4);
    expect(guard.mode).toBe('patrolling');
  });

  async function buildArcade() {
    const scene = new THREE.Scene();
    const physicsStub = {
      addStaticBox: vi.fn(() => ({ id: 1 })),
      setColliderEnabled: vi.fn(),
      getPlayerPosition: vi.fn(() => new THREE.Vector3(0, 0, 0)),
    };
    const registry = new AssetRegistry();
    const interactables = new InteractableManager();
    const quotaBoard = new QuotaBoard();
    const doors = new Map();
    const worldClass = ArcadeWorld as unknown as {
      buildRoomShell: (s: THREE.Scene, p: unknown, i: InteractableManager) => void;
      buildZonePartitions: (s: THREE.Scene, p: unknown, i: InteractableManager, d: Map<string, unknown>) => void;
      populateArcade: (s: THREE.Scene, p: unknown, a: AssetRegistry, i: InteractableManager,
        q: QuotaBoard, d: Map<string, unknown>) => Promise<unknown>;
    };
    worldClass.buildRoomShell(scene, physicsStub, interactables);
    worldClass.buildZonePartitions(scene, physicsStub, interactables, doors);
    const populated = await worldClass.populateArcade(scene, physicsStub, registry, interactables, quotaBoard,
      doors) as { cabinetAnchors: { slotId: string; position: THREE.Vector3 }[] };
    scene.updateMatrixWorld(true);
    quotaBoard.dispose();
    const world = Object.assign(Object.create(ArcadeWorld.prototype), {
      doors,
      physics: physicsStub,
      inputEnabled: false,
      cameraOverride: true,
      stamina: { value: 1, exhausted: false },
      quotaBoard: { update: vi.fn() },
      interactables: { update: vi.fn(() => null) },
    }) as ArcadeWorld;
    return { interactables, world, anchors: populated.cabinetAnchors };
  }

  /**
   * One guard investigating from arcade node 26 with the real arcade, its real
   * doors (animated by ArcadeWorld.update) and the door traffic rule.
   */
  async function investigate(goal: { x: number; z: number } | null, seconds: number, opts: {
    start?: { x: number; z: number };
    /** A customer stands in the West doorway the whole time, holding the door open. */
    doorHeldOpen?: boolean;
    rng?: () => number;
  } = {}) {
    const { interactables, world } = await buildArcade();
    const state = createInitialState();
    const customers = opts.doorHeldOpen ? [{ x: -30.6, z: -10.5 }] : [];
    if (opts.doorHeldOpen) {
      // Let the leaf finish its swing first: a static open fin inside the annex.
      for (let i = 0; i < 64; i++) {
        world.updateOuterDoorTraffic(customers, { x: 0, z: 0 }, []);
        world.update(1 / 32, state);
      }
      expect(world.getDoorOpenStates().restroom_door).toBe(true);
    }
    const opened: { id: DoorInteractableId; t: number }[] = [];
    let t = 0;
    const doors = {
      canOpen: (id: DoorInteractableId) => isGuardOpenableDoor(id),
      isOpen: (id: DoorInteractableId) => world.isDoorOpen(id),
      open: vi.fn((id: DoorInteractableId) => {
        opened.push({ id, t });
        world.openDoorForGuard(id);
      }),
    };
    let seed = 11;
    const rng = opts.rng ?? (() => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    });
    const nodes = createGuardNavigationGraph();
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, interactables,
      vi.fn(), undefined, doors, rng);
    const [guard, other] = guards.getAgents() as readonly { x: number; z: number; mode: string }[];
    Object.assign(guard, opts.start ?? { x: nodes[26].x, z: nodes[26].z });
    if (goal) guards.alert(goal);
    // The second guard keeps patrolling the far side of the Lucky Lounge.
    Object.assign(other, { x: nodes[29].x, z: nodes[29].z, mode: 'patrolling', lastKnownPlayerPos: null,
      path: [], pathGoal: null });
    const far = new THREE.Vector3(1000, 1.65, 1000);
    const dt = 1 / 32;
    const trace: { t: number; x: number; z: number; mode: string }[] = [];
    while (t < seconds) {
      t += dt; // the time at the end of this frame, as seen by open()
      guards.update(dt, far, false);
      world.updateOuterDoorTraffic(customers, { x: 0, z: 0 }, guards.getAgents());
      world.update(dt, state);
      trace.push({ t, x: guard.x, z: guard.z, mode: guard.mode });
    }
    return { trace, opened, doors, guard, nodes };
  }

  /** Longest span the guard stood on one spot, in seconds. */
  function longestStill(trace: { t: number; x: number; z: number }[]) {
    let best = 0;
    let since = 0;
    for (let i = 1; i < trace.length; i++) {
      const moved = Math.hypot(trace[i].x - trace[i - 1].x, trace[i].z - trace[i - 1].z) > 1e-9;
      if (moved) since = trace[i].t;
      else best = Math.max(best, trace[i].t - since);
    }
    return best;
  }

  // The West door's open leaf is a fin at z ~ -11.35 reaching ~1.7 m into the
  // annex; straight lines between the entry E and the spine S0/S1 cross it.
  const westE = { x: -32.2, z: -10.5 };
  it.each([
    ['E -> S0', westE, { x: -33.4, z: -14.8 }],
    ['E -> S1', westE, { x: -33.4, z: -12.9 }],
    ['S0 -> E', { x: -33.4, z: -14.8 }, westE],
    ['S1 -> E', { x: -33.4, z: -12.9 }, westE],
  ])('with the West door held open, a guard investigating %s routes around the open leaf, searches and resumes patrol', async (_label, start, goal) => {
    const mockDoc = createMock2dDocument();
    try {
      const { trace, doors } = await investigate(goal, 12, { start, doorHeldOpen: true });
      const reached = trace.findIndex(s => Math.hypot(s.x - goal.x, s.z - goal.z) < 0.05);
      expect(reached, 'reaches the goal').toBeGreaterThanOrEqual(0);
      expect(trace[reached].t).toBeLessThan(4);
      expect(longestStill(trace.slice(0, reached + 1))).toBeLessThan(0.5);
      const patrolAt = trace.findIndex(s => s.mode === 'patrolling');
      expect(patrolAt).toBeGreaterThan(reached);
      expect(trace[patrolAt].t).toBeLessThan(8);
      expect(doors.open.mock.calls.every(([id]) => !id.includes('stall_door'))).toBe(true);
    } finally {
      mockDoc.restore();
    }
  }, SLOW);

  it.each([0, 0.2, 0.4, 0.6, 0.8])(
    'with the West door held open, a guard patrolling from E (rng %s) never stands stuck', async (r) => {
      const mockDoc = createMock2dDocument();
      try {
        const { trace } = await investigate(null, 15, { start: westE, doorHeldOpen: true, rng: () => r });
        expect(trace.every(s => s.mode === 'patrolling')).toBe(true);
        expect(longestStill(trace)).toBeLessThan(0.5);
      } finally {
        mockDoc.restore();
      }
    }, SLOW);

  it('investigating into the West restroom, the guard waits 0.4 s at the closed door, opens it, then walks in', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const goal = { x: -33.4, z: -10.0 };
      const { trace, opened, doors } = await investigate(goal, 6);
      expect(opened.length).toBeGreaterThan(0);
      expect(opened[0].id).toBe('restroom_door');
      expect(doors.open.mock.calls.every(([id]) => !id.includes('stall_door'))).toBe(true);
      // The guard stood still at the door for the pause before opening it.
      const openAt = opened[0].t;
      const before = trace.filter(s => s.t <= openAt + 1e-9);
      const lastMove = [...before].reverse().find((s, i, arr) => {
        const prev = arr[i + 1];
        return prev && Math.hypot(s.x - prev.x, s.z - prev.z) > 1e-9;
      });
      expect(lastMove).toBeDefined();
      expect(openAt - lastMove!.t).toBeGreaterThanOrEqual(GUARD_DOOR_PAUSE_SECONDS - 1e-9);
      // It waited near the doorway, on the arcade side, within reach of the door rule.
      expect(lastMove!.x).toBeGreaterThan(-31);
      expect(Math.hypot(lastMove!.x + 31, lastMove!.z + 10.5)).toBeLessThan(2.0);
      // ...then entered the annex and reached the investigation goal.
      expect(trace.some(s => s.x < -32)).toBe(true);
      expect(Math.min(...trace.map(s => Math.hypot(s.x - goal.x, s.z - goal.z)))).toBeLessThan(0.05);
    } finally {
      mockDoc.restore();
    }
  }, SLOW);

  it.each([
    ['closet_door', { x: -7.2, z: -24.6 }],
    ['employee_door', { x: -12.65, z: -24.6 }],
  ] as const)('V3C a guard investigating behind the closed %s pauses, opens it, looks inside and comes back out', async (id, goal) => {
    const mockDoc = createMock2dDocument();
    try {
      const { trace, opened, doors } = await investigate(goal, 20, { start: { x: -11, z: -19.5 } });
      expect(opened[0].id).toBe(id);
      expect(opened[0].t).toBeGreaterThanOrEqual(GUARD_DOOR_PAUSE_SECONDS);
      const reached = trace.findIndex(s => Math.hypot(s.x - goal.x, s.z - goal.z) < 0.05);
      expect(reached).toBeGreaterThanOrEqual(0);
      expect(trace[reached].t).toBeLessThan(4);
      expect(trace.slice(0, reached).every(s => s.z > -23 || s.t > opened[0].t)).toBe(true);
      expect(trace.slice(reached).some(s => s.mode === 'patrolling' && s.z > -22)).toBe(true);
      expect(doors.open.mock.calls.every(([d]) => !d.includes('stall_door'))).toBe(true);
    } finally {
      mockDoc.restore();
    }
  }, SLOW);

  it('V3C guards open both doors and patrol inside both rooms', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, world } = await buildArcade();
      const state = createInitialState();
      // The lobby corner of the real guard graph: nodes 0 and 1 and the four closet and
      // employee room nodes (the security room's 53-55 have their own test).
      const all = createGuardNavigationGraph();
      const keep = [0, 1, 49, 50, 51, 52];
      const nodes = keep.map(i => ({ ...all[i],
        neighbors: all[i].neighbors.filter(j => keep.includes(j)).map(j => keep.indexOf(j)) }));
      const opened = new Set<DoorInteractableId>();
      let seed = 5;
      const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, interactables, vi.fn(),
        undefined, {
          canOpen: isGuardOpenableDoor,
          isOpen: id => world.isDoorOpen(id),
          open: (id) => { opened.add(id); world.openDoorForGuard(id); },
        }, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
      const visited = new Set<string>();
      const far = new THREE.Vector3(1000, 1.65, 1000);
      for (let t = 0; t < 120; t += 1 / 16) {
        guards.update(1 / 16, far, false);
        world.updateOuterDoorTraffic([], { x: 0, z: 0 }, guards.getAgents());
        world.update(1 / 16, state);
        for (const g of guards.getAgents()) {
          expect(g.mode).toBe('patrolling');
          if (g.z < -24) visited.add(g.x > -9.34 ? 'closet' : 'employee room');
        }
      }
      expect([...opened].sort()).toEqual(['closet_door', 'employee_door']);
      expect([...visited].sort()).toEqual(['closet', 'employee room']);
    } finally {
      mockDoc.restore();
    }
  }, SLOW);

  it('a last-known position inside closed stall_door_2: the guard searches outside the stall and resumes patrol', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const t2 = createCustomerNavigationGraph().find(n => n.stallId === 'stall_door_2')!;
      const { trace, doors } = await investigate({ x: t2.x, z: t2.z }, 30);
      const patrolAt = trace.findIndex(s => s.mode === 'patrolling');
      expect(patrolAt).toBeGreaterThan(0);
      expect(trace.slice(0, patrolAt).some(s => s.x < -33)).toBe(true); // it went in to look
      for (const s of trace) expect(Math.hypot(s.x - t2.x, s.z - t2.z)).toBeGreaterThan(0.5);
      expect(doors.open).not.toHaveBeenCalledWith('stall_door_2');
      expect(doors.open.mock.calls.every(([id]) => !id.includes('stall_door'))).toBe(true);
    } finally {
      mockDoc.restore();
    }
  }, SLOW);

  describe('escort', () => {
    /** Guard 0 at (0,0) escorts; guard 1 at (3,0) faces +Z with a clear view of the player. */
    async function escortSetup() {
      const { guards, caught } = await setup();
      const [escortGuard, other] = guards.getAgents();
      guards.beginEscort(escortGuard.id);
      return { guards, caught, escortGuard, other };
    }

    it('beginEscort puts the catcher in escorting and everyone else in patrolling', async () => {
      const { guards, escortGuard, other } = await escortSetup();
      expect(escortGuard.mode).toBe('escorting');
      expect(other.mode).toBe('patrolling');
      expect(guards.getEscortGuard()).toBe(escortGuard);
      expect(guards.isPursuing()).toBe(false);
    });

    it('follows a stationary player to 1.5 m, never closer, never catching, while a second guard with LOS does not pursue', async () => {
      const { guards, caught, escortGuard, other } = await escortSetup();
      const player = eye(10, 3);
      expect(guards.hasLineOfSight(player)).toBe(true);
      let previous = Infinity;
      for (let i = 0; i < 60; i++) {
        guards.update(.1, player, true);
        const gap = Math.hypot(escortGuard.x - player.x, escortGuard.z - player.z);
        expect(gap).toBeGreaterThanOrEqual(ESCORT_FOLLOW_DISTANCE_M - 0.1);
        expect(gap).toBeLessThanOrEqual(previous + 1e-9);
        previous = gap;
        expect(other.mode).not.toBe('pursuing');
        expect(escortGuard.mode).toBe('escorting');
      }
      expect(previous).toBeLessThanOrEqual(ESCORT_FOLLOW_DISTANCE_M + 0.01);
      // It stopped and faces the player.
      expect(Math.sin(escortGuard.yaw) * (player.x - escortGuard.x) +
        Math.cos(escortGuard.yaw) * (player.z - escortGuard.z)).toBeCloseTo(previous, 3);
      expect(caught).not.toHaveBeenCalled();
      expect(guards.isPursuing()).toBe(false);
    });

    it('keeps within 6 m of a player walking away at 4.8 m/s for 3 s', async () => {
      const { guards, caught, escortGuard } = await escortSetup();
      let z = 1.5;
      for (let i = 0; i < 60; i++) {
        z += 4.8 * .05;
        const player = eye(z);
        guards.update(.05, player, true);
        expect(Math.hypot(escortGuard.x - player.x, escortGuard.z - player.z)).toBeLessThanOrEqual(6);
      }
      expect(caught).not.toHaveBeenCalled();
    });

    it('keeps moving after a catch: the caught early-return never freezes the escort guard', async () => {
      const { guards, guard, caught } = await setup();
      for (let i = 0; i < 40 && !caught.mock.calls.length; i++) guards.update(.1, eye(guard.z + 1), true);
      expect(caught).toHaveBeenCalledTimes(1);
      guards.beginEscort(guard.id);
      const before = guard.z;
      guards.update(.1, eye(guard.z + 8), true);
      expect(guard.z).toBeGreaterThan(before);
      expect(caught).toHaveBeenCalledTimes(1);
    });

    it('clearPursuit leaves the escort alone; endEscort puts everyone in patrolling and re-arms catching', async () => {
      const { guards, caught, escortGuard, other } = await escortSetup();
      guards.clearPursuit();
      expect(escortGuard.mode).toBe('escorting');
      other.doorsAvoided.set('restroom_door', 3);
      guards.endEscort();
      expect(guards.getAgents().every(g => g.mode === 'patrolling')).toBe(true);
      expect(guards.getEscortGuard()).toBeNull();
      expect(guards.getAgents().every(g => g.doorsAvoided.size === 0)).toBe(true);
      // Catching works again afterwards.
      for (let i = 0; i < 80 && !caught.mock.calls.length; i++) guards.update(.1, eye(other.z + 1, other.x), true);
      expect(caught).toHaveBeenCalledTimes(1);
    });

    it('reset drops the escort', async () => {
      const { guards } = await escortSetup();
      guards.reset(1);
      expect(guards.getEscortGuard()).toBeNull();
      expect(guards.getAgents().every(g => g.mode === 'patrolling')).toBe(true);
    });

    it('pathDistance runs over the graph: straight when walkable, around a wall, Infinity when sealed off', async () => {
      const world = new InteractableManager();
      const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, [
        { x: 0, z: 0, neighbors: [1] },
        { x: 4, z: 0, neighbors: [0, 2] },
        { x: 4, z: 6, neighbors: [1] },
      ], world, vi.fn(), undefined, undefined, () => 0);
      expect(guards.pathDistance({ x: 0, z: 0 }, { x: 0, z: 6 })).toBeCloseTo(6);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(6, 3, .2));
      wall.position.set(0, 1.5, 3);
      world.registerOccluder(wall);
      expect(guards.pathDistance({ x: 0, z: 0 }, { x: 0, z: 6 })).toBeCloseTo(4 + 6 + 4);
      expect(guards.pathDistance({ x: 0, z: 0 }, { x: 4, z: 6 })).toBeCloseTo(4 + 6);
      // A point boxed in on every side.
      for (const [x, z, w, d] of [[20, 18, 4, .2], [20, 22, 4, .2], [18, 20, .2, 4], [22, 20, .2, 4]]) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(w, 3, d));
        box.position.set(x, 1.5, z);
        world.registerOccluder(box);
      }
      expect(guards.pathDistance({ x: 0, z: 0 }, { x: 20, z: 20 })).toBe(Infinity);
    });

    it('in the real arcade, the escort follows a player out of the West annex through the closed outer door within 6 m', async () => {
      const mockDoc = createMock2dDocument();
      try {
        const { interactables, world } = await buildArcade();
        const state = createInitialState();
        expect(world.isDoorOpen('restroom_door')).toBe(false);
        const opened: DoorInteractableId[] = [];
        const nodes = createGuardNavigationGraph();
        const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, interactables,
          vi.fn(), undefined, {
            canOpen: (id: DoorInteractableId) => isGuardOpenableDoor(id),
            isOpen: (id: DoorInteractableId) => world.isDoorOpen(id),
            open: (id: DoorInteractableId) => { opened.push(id); world.openDoorForGuard(id); },
          }, () => 0.5);
        const [guard, other] = guards.getAgents() as readonly { x: number; z: number; mode: string }[];
        // Caught on the annex spine: the guard stands 1.9 m behind the player.
        Object.assign(guard, { x: -33.4, z: -14.8 });
        Object.assign(other, { x: nodes[29].x, z: nodes[29].z });
        guards.beginEscort('guard_0');
        // The player walks S1 -> E -> out through the doorway into the hall at 4.8 m/s,
        // opening the closed outer door from E (1.2 m from its centre).
        const route = [{ x: -33.4, z: -12.9 }, { x: -32.2, z: -10.5 }, { x: -29, z: -10.5 }, { x: -22, z: -10.5 }];
        const player = { ...route[0] };
        let leg = 1;
        let doorAsked = false;
        let maxGap = 0;
        const dt = 1 / 32;
        for (let t = 0; t < 6; t += dt) {
          if (leg < route.length) {
            const target = route[leg];
            const d = Math.hypot(target.x - player.x, target.z - player.z);
            const step = Math.min(d, 4.8 * dt);
            if (d > 1e-9) {
              player.x += (target.x - player.x) * step / d;
              player.z += (target.z - player.z) * step / d;
            }
            if (step >= d - 1e-9) {
              if (leg === 1 && !doorAsked) {
                world.toggleDoor('restroom_door');
                doorAsked = true;
              }
              leg++;
            }
          }
          guards.update(dt, new THREE.Vector3(player.x, 1.65, player.z), true);
          world.updateOuterDoorTraffic([], player, guards.getAgents());
          world.update(dt, state);
          maxGap = Math.max(maxGap, Math.hypot(guard.x - player.x, guard.z - player.z));
        }
        expect(doorAsked).toBe(true);
        expect(world.isDoorOpen('restroom_door')).toBe(true);
        expect(player.x).toBeCloseTo(-22);
        expect(guard.mode).toBe('escorting');
        expect(guard.x).toBeGreaterThan(-31); // it followed the player out into the hall
        expect(opened.every(id => !id.includes('stall_door'))).toBe(true);
        expect(maxGap, `max gap ${maxGap.toFixed(2)} m`).toBeLessThanOrEqual(6);
      } finally {
        mockDoc.restore();
      }
    }, SLOW);

    it('in the real arcade, pathDistance reaches every cabinet anchor from the hall and not a closed stall interior', async () => {
      const mockDoc = createMock2dDocument();
      try {
        const { interactables, world, anchors } = await buildArcade();
        const nodes = createGuardNavigationGraph();
        const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, interactables,
          vi.fn(), undefined, {
            canOpen: (id: DoorInteractableId) => isGuardOpenableDoor(id),
            isOpen: (id: DoorInteractableId) => world.isDoorOpen(id),
            open: (id: DoorInteractableId) => world.openDoorForGuard(id),
          }, () => 0.5);
        expect(anchors).toHaveLength(46);
        const from = { x: nodes[0].x, z: nodes[0].z };
        for (const anchor of anchors) {
          expect(guards.pathDistance(from, anchor.position), anchor.slotId).toBeLessThan(Infinity);
        }
        const hall = anchors[0].position;
        expect(guards.pathDistance(from, hall)).toBeGreaterThanOrEqual(Math.hypot(hall.x - from.x, hall.z - from.z) - 1e-6);
        const t2 = createCustomerNavigationGraph().find(n => n.stallId === 'stall_door_2')!;
        expect(guards.pathDistance(from, { x: t2.x, z: t2.z })).toBe(Infinity);
      } finally {
        mockDoc.restore();
      }
    }, SLOW);
  });
});

describe('V3C one more guard (Task 5)', () => {
  const nodes = createGuardNavigationGraph();
  const openWorld = () => new InteractableManager();
  const create = async (rng: () => number = () => 0) => {
    const scene = new THREE.Scene();
    const guards = await SecurityGuardManager.create(scene, assets, nodes, openWorld(), vi.fn(),
      undefined, undefined, rng);
    return { guards, scene };
  };

  it('has 3 guards in shifts 1–4 and 4 from shift 5', async () => {
    const { guards, scene } = await create();
    expect(scene.children).toHaveLength(4);
    for (const [shiftNumber, count] of [[1, 3], [2, 3], [4, 3], [5, 4], [9, 4], [1, 3]]) {
      guards.reset(shiftNumber);
      expect(guards.getAgents(), `shift ${shiftNumber}`).toHaveLength(count);
      expect(scene.children.filter(mesh => mesh.visible), `shift ${shiftNumber}`).toHaveLength(count);
    }
    guards.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('starts guards on distinct nodes at least 8 m apart, none within 8 m of the player spawn', async () => {
    const { guards } = await create();
    const other = await create(() => 0.999);
    for (const shiftNumber of [1, 5]) {
      guards.reset(shiftNumber);
      other.guards.reset(shiftNumber);
      const starts = guards.getAgents().map(({ x, z }) => ({ x, z }));
      // Deterministic: the rng only picks patrol destinations.
      expect(other.guards.getAgents().map(({ x, z }) => ({ x, z }))).toEqual(starts);
      starts.forEach((a, i) => {
        expect(nodes.some(n => n.x === a.x && n.z === a.z), `guard ${i} on a node`).toBe(true);
        expect(Math.hypot(a.x - SPAWN_POS.x, a.z - SPAWN_POS.z), `guard ${i} and spawn`).toBeGreaterThanOrEqual(8);
        // The closet and employee room lie behind the North wall.
        expect(a.z, `guard ${i} outside the staff rooms`).toBeGreaterThan(-23);
        for (const b of starts.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(8);
      });
    }
  });
});
