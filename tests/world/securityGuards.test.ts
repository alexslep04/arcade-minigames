import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { AssetRegistry } from '../../src/world/assets';
import { InteractableManager } from '../../src/world/interactables';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { NpcManager } from '../../src/world/npcs';

const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
const eye = (z: number, x = 0) => new THREE.Vector3(x, 1.65, z);
const graph = [
  { x: 0, z: 0, neighbors: [1] },
  { x: 3, z: 0, neighbors: [0, 2] },
  { x: 3, z: 30, neighbors: [1] },
];
async function setup() {
  const world = new InteractableManager();
  const caught = vi.fn();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, graph, world, caught);
  return { guards, world, caught, guard: guards.getAgents()[0] };
}

it('patrols past clean outfits and scales with shift', async () => {
  const { guards, guard, caught } = await setup();
  expect(guards.getAgents()).toHaveLength(2);
  guards.update(.1, eye(1), false);
  expect(guard.mode).toBe('patrolling');
  expect(guard.x).toBeGreaterThan(0);
  expect(caught).not.toHaveBeenCalled();
  guards.reset(5);
  expect(guards.getAgents()).toHaveLength(3);
  guards.dispose();
  expect(guards.getAgents()).toHaveLength(0);
});

it('sprints indefinitely, catches once and stops on clearance', async () => {
  const { guards, guard, caught } = await setup();
  for (let i = 0; i < 150; i++) guards.update(.1, eye(guard.z + 9), true);
  expect(guard.z).toBeCloseTo(102);
  guards.update(.1, eye(guard.z + 1), true);
  expect(caught).toHaveBeenCalledTimes(1);
  guards.update(.1, eye(guard.z + 1), false);
  expect(guard.mode).toBe('patrolling');
});

it('investigates a fixed last sighting, then searches for three seconds', async () => {
  const { guards, guard } = await setup();
  guards.update(.1, eye(3.4), true);
  for (let i = 0; i < 4; i++) guards.update(.1, eye(-20), true);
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
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, world, caught);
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
  const counter = new THREE.Mesh(new THREE.BoxGeometry(2, 1, .2));
  counter.position.set(0, .5, 2);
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
