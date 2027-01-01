import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AssetRegistry, clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import { CASINO_STAIRS, floorOf, placeOfEye, placeOfFeet, stairLine } from '../../src/world/floors';
import { InteractableManager, type DoorInteractableId } from '../../src/world/interactables';
import {
  BASEMENT_GUARD_ID,
  GUARD_CHASE_SPEED_MPS,
  GUARD_DOOR_AVOID_SECONDS,
  GUARD_DOOR_PAUSE_SECONDS,
  GUARD_DOOR_WAIT_CAP_SECONDS,
  GUARD_PATROL_SPEED_MPS,
  GUARD_SIGHT_RANGE_M,
  SecurityGuardManager,
  TAIL_DISTANCE_M,
  TAIL_GUARD_ID,
  guardCount,
} from '../../src/world/securityGuards';
import { ESCORT_FOLLOW_DISTANCE_M, lockedRoomTrespass, shakedownLeavesFollower } from '../../src/stealthFlow';
import {
  isInSecurityRoom,
  SECURITY_DESK_SEAT,
  SECURITY_DOOR_FRONT,
  SECURITY_DOOR_INSIDE,
  SECURITY_ROOM_BOUNDS,
} from '../../src/world/securityRoom';
import { createSteerState } from '../../src/world/crowd';
import { GUARD_FACE_TURN_RATE, GUARD_LOOK_TURN_RATE, areaSearchSeconds } from '../../src/world/guardSearch';
import { followAreas, isInStaffArea } from '../../src/world/doorRegistry';
import { lockedRoomAt } from '../../src/world/lockedRooms';
import { COUCH_POSE, NpcManager } from '../../src/world/npcs';
import { QuotaBoard } from '../../src/world/quotaBoard';
import {
  ArcadeWorld,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
  SPAWN_POS,
} from '../../src/world/scene';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { isAlarmActive } from '../../src/sim/staffWing';
import { LOCAL_PLAYER_ID, TOTAL_ARCADE_CABINET_SLOTS } from '../../src/sim/config';
import type { GameState } from '../../src/sim/types';
import { DT, HIDDEN, guardArcade, parkOthers } from './guardArcade';
import { createMock2dDocument } from './mock2d';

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
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, graph, world, caught,
    undefined, undefined, () => 0);
  return { guards, world, caught, guard: guards.getAgents()[0] };
}

it('a public patrol can take the stairs to a table or walk beneath it to the food court', async () => {
  const stair = CASINO_STAIRS[0];
  const aisle = { x: 20.95, z: -12.5 };
  const nodes = [
    { x: 14.9, z: 0, neighbors: [1, 2] },
    { ...aisle, neighbors: [0] },
    ...[...stairLine(stair)].reverse().map((point, i) => ({
      ...point, neighbors: [i === 0 ? 0 : i + 1, i + 3],
    })),
    { ...aisle, floor: 1 as const, neighbors: [5] },
  ];
  for (const draw of [0.25, 0.75]) {
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes,
      new InteractableManager(), vi.fn(), undefined, undefined, () => draw);
    const guard = guards.getAgents()[0];
    let reached = false;
    for (let i = 0; i < 400 && !reached; i++) {
      guards.update(0.05, eye(500, 500), false);
      reached = Math.hypot(guard.x - aisle.x, guard.z - aisle.z) < 0.2;
    }
    expect(reached).toBe(true);
    expect(floorOf(guard)).toBe(draw < 0.5 ? 0 : 1);
  }
});

it('V3C2: guards start out on the floor, never in a staff room or a restroom annex', async () => {
  // No geometry: every edge is walkable, so only the start rule picks the nodes.
  const nodes = createGuardNavigationGraph();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(),
    vi.fn(), undefined, undefined, () => 0);
  // Ruling R17: arcade floor nodes only, never the security door's front node 53.
  // V4D: four guards share the floor nodes in shifts 1-4, five from shift 5.
  // V7: the basement's own has a start of his own.
  const upstairs = () => guards.getAgents().filter(g => g.id !== BASEMENT_GUARD_ID);
  const startNodes = () => upstairs().map(g => nodes.findIndex(n => n.x === g.x && n.z === g.z));
  guards.reset(1);
  expect(startNodes()).toEqual([1, 9, 18, 27]);
  guards.reset(5);
  expect(startNodes()).toEqual([1, 7, 14, 22, 29]);
  for (const shift of [1, 5]) {
    guards.reset(shift);
    expect(startNodes().every(i => i >= 0 && i <= 36), `shift ${shift}`).toBe(true);
    expect(guards.getAgents()).toHaveLength(upstairs().length + 1);
    for (const g of upstairs()) {
      const node = nodes.find(n => n.x === g.x && n.z === g.z);
      expect(node, `${g.id} on a node`).toBeDefined();
      expect(node!.zone, `${g.id} in shift ${shift}`).toBeUndefined();
      expect(isInSecurityRoom(g), `${g.id} in shift ${shift}`).toBe(false);
      expect(g.z, `${g.id} in shift ${shift}`).toBeGreaterThan(-23);
    }
  }
  guards.dispose();
});

it('V4E: rooms added to the graph leave the guards\' starts alone', async () => {
  const starts = async (nodes: ReturnType<typeof createGuardNavigationGraph>) => {
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(),
      vi.fn(), undefined, undefined, () => 0);
    const at = [1, 5].map(shift => {
      guards.reset(shift, { tail: true });
      // The basement's own (V7) is not among them, and the graph without the basement has none.
      return guards.getAgents().filter(({ id }) => id !== BASEMENT_GUARD_ID).map(({ id, x, z }) => ({ id, x, z }));
    });
    guards.dispose();
    return at;
  };
  const graph = createGuardNavigationGraph();
  // Without the casino restroom and the staff rooms, then with 20 more nodes in a restroom and in a staff room.
  const fewer = graph.slice(0, 49).map(n => ({ ...n, neighbors: n.neighbors.filter(j => j < 49) }));
  const more = [...graph, ...Array.from({ length: 20 }, (_, i) => (i % 2
    ? { x: 31.4, z: -12 + i * .01, neighbors: [60], zone: 'casino_restroom' as const }
    : { x: -7.2, z: -25 + i * .01, neighbors: [50] }))];
  const usual = await starts(graph);
  expect(usual.map(shift => shift.length)).toEqual([5, 6]);
  expect(await starts(fewer)).toEqual(usual);
  expect(await starts(more)).toEqual(usual);
});

it('R21: a patrol never picks a security room node (53–55) as its destination', async () => {
  // No geometry: every edge is walkable, so only the destination rule keeps them out.
  const nodes = createGuardNavigationGraph();
  const room: { x: number; z: number }[] = [53, 54, 55].map(i => nodes[i]);
  expect(room.map(({ x, z }) => ({ x, z }))).toEqual([SECURITY_DOOR_FRONT, SECURITY_DOOR_INSIDE,
    { x: SECURITY_DESK_SEAT.x, z: SECURITY_DESK_SEAT.z }]);
  let picks = 0;
  for (let seed = 1; seed <= 20; seed++) {
    let s = seed;
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(),
      vi.fn(), undefined, undefined, () => (s = (s * 16807) % 2147483647) / 2147483647);
    let goals: ({ x: number; z: number } | undefined)[] = guards.getAgents().map(() => undefined);
    for (let t = 0; t < 300; t += 0.25) {
      guards.update(0.25, eye(1000, 1000), false);
      const now = guards.getAgents().map(g => g.path[g.path.length - 1]);
      now.forEach((goal, i) => {
        if (!goal || goal === goals[i]) return;
        picks++;
        expect(room.includes(goal), `seed ${seed}: node ${room.indexOf(goal) + 53}`).toBe(false);
      });
      goals = now;
    }
    guards.dispose();
  }
  expect(picks).toBeGreaterThan(500);
}, 60_000);

it('patrols past clean outfits and scales with shift', async () => {
  const { guards, guard, caught } = await setup();
  expect(guards.getAgents()).toHaveLength(4);
  guards.update(.1, eye(1), false);
  expect(guard.mode).toBe('patrolling');
  expect(guard.x).toBeGreaterThan(0);
  expect(caught).not.toHaveBeenCalled();
  guards.reset(5);
  expect(guards.getAgents()).toHaveLength(5);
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

it('in the dark a guard spots a wanted player at 5 m but not at 8 m, and catches only within sight', async () => {
  const { guards, guard, caught } = await setup();
  const facing = () => Object.assign(guard, { x: 0, z: 0, yaw: 0 });
  guards.setSightRange(6);
  facing();
  expect(guards.hasLineOfSight(eye(6))).toBe(true);
  expect(guards.hasLineOfSight(eye(6.01))).toBe(false);
  expect(guards.hasLineOfSight(eye(5), 4), 'a shorter asked range').toBe(false);
  guards.update(.01, eye(8), true);
  expect(guard.mode).toBe('patrolling');
  facing();
  guards.update(.01, eye(5), true);
  expect(guard.mode).toBe('pursuing');
  expect(caught).not.toHaveBeenCalled();
  // Off into the dark: he goes to where he last saw them.
  guards.update(.01, eye(8), true);
  expect(guard.mode).toBe('investigating');
  // A new shift keeps the range; the lights bring it back.
  guards.reset(2);
  Object.assign(guards.getAgents()[0], { x: 0, z: 0, yaw: 0 });
  expect(guards.hasLineOfSight(eye(8))).toBe(false);
  guards.setSightRange(GUARD_SIGHT_RANGE_M);
  expect(guards.hasLineOfSight(eye(16))).toBe(true);
  // However near, never farther than he sees.
  guards.reset(1);
  const [near] = guards.getAgents();
  guards.setSightRange(1);
  Object.assign(near, { x: 0, z: 0, yaw: 0 });
  guards.update(.001, eye(1.2), true);
  expect(caught).not.toHaveBeenCalled();
  guards.setSightRange(6);
  Object.assign(near, { x: 0, z: 0, yaw: 0 });
  guards.update(.001, eye(1.2), true);
  expect(caught).toHaveBeenCalledOnce();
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

it('checks behind, facing, distraction and turning', async () => {
  const world = new InteractableManager();
  const npcs = await NpcManager.create(new THREE.Scene(), assets, graph, []);
  const forward = new THREE.Vector3(0, 0, 1);
  const find = (z: number) => npcs.findPickpocketTarget(eye(z), forward, world);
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

it('R23: an emptied customer nearer than a lootable one in reach does not hide it', async () => {
  const world = new InteractableManager();
  const npcs = await NpcManager.create(new THREE.Scene(), assets, graph, []);
  const agents = npcs.getAgents();
  agents.forEach((a, i) => Object.assign(a, { x: 1000 + i * 10, z: -1000 }));
  // Both facing +Z, ahead of the player: customer_0 at 0.5 m, customer_1 at 1.3 m.
  Object.assign(agents[0], { x: 0, z: 0, yaw: 0 });
  Object.assign(agents[1], { x: 0, z: 0.8, yaw: 0 });
  const find = (isEmpty?: (id: string) => boolean) =>
    npcs.findPickpocketTarget(eye(-0.5), new THREE.Vector3(0, 0, 1), world, isEmpty)?.id;
  expect(find()).toBe(agents[0].id);
  expect(find(id => id === agents[0].id)).toBe(agents[1].id);
  // Nothing to take from either: the nearest, for the message.
  expect(find(() => true)).toBe(agents[0].id);
  expect(find(id => id === agents[1].id)).toBe(agents[0].id);
});

it('investigates reports without seeing or catching through a closed wall', async () => {
  const { guards, guard, world, caught } = await setup();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(20, 4, .1));
  wall.position.set(0, 1, .5);
  world.registerOccluder(wall);
  guards.alert(placeOfEye(eye(1)));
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
  guards.alert(placeOfEye(eye(40, 3)));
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
  guards.alert(placeOfEye(eye(3.4)));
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
      securityCameras: { update: vi.fn() },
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

  it('V3C guards open the North wall staff doors and patrol inside each room, the V4B employee restroom too', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, world } = await buildArcade();
      const state = createInitialState();
      // The lobby corner of the real guard graph: nodes 0 and 1, the four closet and
      // employee room nodes and the employee restroom's two (the security room's 53-55 have their own test).
      const all = createGuardNavigationGraph();
      const keep = [0, 1, 49, 50, 51, 52, 56, 57];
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
          if (g.z < -24) {
            visited.add(g.x > -9.34 ? 'closet' : g.z > -28.77 ? 'employee room' : 'employee restroom');
          }
        }
      }
      expect([...opened].sort()).toEqual(['closet_door', 'employee_door', 'employee_restroom_door']);
      expect([...visited].sort()).toEqual(['closet', 'employee restroom', 'employee room']);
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

    it('holding, then leading off: only the second one follows him anywhere, and nobody else is called off', async () => {
      const { guards } = await setup();
      const [escortGuard, other] = guards.getAgents();
      guards.beginEscort(escortGuard.id, { hold: true });
      Object.assign(other, { mode: 'visiting' });
      guards.beginEscort(escortGuard.id);
      expect(escortGuard.mode).toBe('escorting');
      expect(other.mode).toBe('visiting');
      const from = escortGuard.z;
      for (let i = 0; i < 20; i++) guards.update(.1, eye(from + 8), true);
      expect(escortGuard.z).toBeGreaterThan(from + 5);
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
        expect(anchors).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
        const from = { x: nodes[0].x, z: nodes[0].z };
        for (const anchor of anchors) {
          expect(guards.pathDistance(from, placeOfFeet(anchor.position)), anchor.slotId).toBeLessThan(Infinity);
        }
        const hall = anchors[0].position;
        expect(guards.pathDistance(from, placeOfFeet(hall))).toBeGreaterThanOrEqual(Math.hypot(hall.x - from.x, hall.z - from.z) - 1e-6);
        const t2 = createCustomerNavigationGraph().find(n => n.stallId === 'stall_door_2')!;
        expect(guards.pathDistance(from, { x: t2.x, z: t2.z })).toBe(Infinity);
      } finally {
        mockDoc.restore();
      }
    }, SLOW);
  });
  describe('V3C2 in the real arcade (Task 11)', () => {
    const seededRng = (seed: number) => {
      let s = seed;
      return () => (s = (s * 16807) % 2147483647) / 2147483647;
    };

    async function arcadeGuards(rng: () => number, opts: { tail?: boolean; desk?: boolean } = {}) {
      const { interactables, world } = await buildArcade();
      const state = createInitialState();
      const opened: { id: DoorInteractableId; by: string }[] = [];
      const nodes = createGuardNavigationGraph();
      const scene = new THREE.Scene();
      const caught = vi.fn();
      let opener = '';
      const guards = await SecurityGuardManager.create(scene, assets, nodes, interactables, caught, undefined, {
        canOpen: isGuardOpenableDoor,
        isOpen: id => world.isDoorOpen(id),
        open: id => { opened.push({ id, by: opener }); world.openDoorForGuard(id); },
        inDoorway: p => world.isInDoorway(p),
      }, rng);
      if (opts.desk) guards.setSecurityDesk(SECURITY_DESK_SEAT);
      guards.reset(1, { tail: opts.tail });
      const tail = guards.getAgents().find(g => g.id === TAIL_GUARD_ID);
      const dt = 1 / 32;
      let t = 0;
      /** One frame: the guards, then door traffic, then the world. */
      const step = (player: { x: number; z: number }, wanted = false, unlocked = false) => {
        t += dt;
        opener = '';
        guards.update(dt, new THREE.Vector3(player.x, 1.65, player.z), wanted);
        world.updateOuterDoorTraffic([], player, guards.getAgents(), dt, new Set(unlocked ? ['security_door'] as const : []));
        world.update(dt, state);
      };
      /** Lets door leaves finish their swing, guards frozen and the clock stopped. */
      const settleDoors = (player: { x: number; z: number }) => {
        for (let i = 0; i < 64; i++) {
          world.updateOuterDoorTraffic([], player, guards.getAgents(), dt);
          world.update(dt, state);
        }
      };
      return { guards, world, scene, opened, caught, tail, step, settleDoors, dt, nodes, time: () => t };
    }

    /** Walks `player` along `route` at `speed` for one frame; true once at the end. */
    function walk(player: { x: number; z: number }, route: { x: number; z: number }[], speed: number, dt: number) {
      let budget = speed * dt;
      while (route.length && budget > 1e-12) {
        const [next] = route;
        const d = Math.hypot(next.x - player.x, next.z - player.z);
        if (d <= budget) {
          Object.assign(player, next);
          route.shift();
          budget -= d;
        } else {
          player.x += (next.x - player.x) * budget / d;
          player.z += (next.z - player.z) * budget / d;
          budget = 0;
        }
      }
      return route.length === 0;
    }

    it('a guard walks through the security door to the desk, sits facing the monitors, and leaves on release', async () => {
      const mockDoc = createMock2dDocument();
      try {
        const { guards, world, scene, opened, step, dt, time } = await arcadeGuards(seededRng(3), { desk: true });
        const spawn = { x: SPAWN_POS.x, z: SPAWN_POS.z };
        const traces = new Map<string, { x: number; z: number }[]>();
        while (!guards.isMonitoring() && time() < 150) {
          step(spawn);
          for (const g of guards.getAgents()) traces.set(g.id, [...traces.get(g.id) ?? [], { x: g.x, z: g.z }]);
        }
        const visitor = guards.getAgents().find(g => g.mode === 'monitoring')!;
        expect(visitor, 'a guard sat down').toBeDefined();
        expect({ x: visitor.x, z: visitor.z, yaw: visitor.yaw }).toEqual(SECURITY_DESK_SEAT);
        expect(scene.children[visitor.slot].position.y).toBeCloseTo(COUCH_POSE.y);
        // He came in from the lobby, through the doorway, which a guard opened.
        const trace = traces.get(visitor.id)!;
        expect(trace.some(p => !isInSecurityRoom(p))).toBe(true);
        expect(trace.some(p => Math.abs(p.x - 13) < 0.3 &&
          p.z > SECURITY_ROOM_BOUNDS.doorZMin && p.z < SECURITY_ROOM_BOUNDS.doorZMax)).toBe(true);
        expect(opened.map(o => o.id)).toContain('security_door');
        // He sits until the release (30–60 s), then patrols out of the room.
        const sat = time();
        while (visitor.mode === 'monitoring' && time() < sat + 70) step(spawn);
        expect(time() - sat).toBeGreaterThanOrEqual(30 - dt);
        expect(time() - sat).toBeLessThanOrEqual(60 + dt);
        expect(visitor.mode).toBe('patrolling');
        const left = time();
        while (isInSecurityRoom(visitor) && time() < left + 20) step(spawn);
        expect(isInSecurityRoom(visitor)).toBe(false);
        // The door shuts itself behind him.
        for (let i = 0; i < 8 / dt; i++) step(spawn);
        expect(world.isDoorOpen('security_door')).toBe(false);
      } finally {
        mockDoc.restore();
      }
    }, SLOW);

    it('R21: a keyless player waiting by the doorway cannot hold the door behind a visiting guard', async () => {
      const mockDoc = createMock2dDocument();
      try {
        const { guards, world, opened, step, time } = await arcadeGuards(seededRng(3), { desk: true });
        // Lobby side, within 1.2 m of the doorway centre, clear of the guard's line and the leaf's swing.
        const wait = { x: 12.2, z: -18.2 };
        expect(Math.hypot(wait.x - 13, wait.z + 17.5)).toBeLessThan(1.2);
        let wasOpen = false;
        while (!guards.isMonitoring() && time() < 150) {
          step(wait);
          wasOpen ||= world.isDoorOpen('security_door');
        }
        expect(guards.isMonitoring(), 'a guard sat down').toBe(true);
        expect(opened.map(o => o.id)).toContain('security_door');
        expect(wasOpen).toBe(true);
        // He is at the desk, clear of the doorway: the door has shut on the waiting player.
        expect(world.isDoorOpen('security_door')).toBe(false);
      } finally {
        mockDoc.restore();
      }
    }, SLOW);

    /**
     * Per frame: the gap, whether the tail moved toward the player, and whether
     * he stands (not counting the pause before opening a door) in a doorway.
     */
    type TailFrame = { t: number; gap: number; closer: boolean; still: boolean; doorway: boolean; mode: string;
      x: number; z: number };
    function record(frames: TailFrame[], t: number, tail: { x: number; z: number; mode: string; doorWait: number },
      before: { x: number; z: number }, player: { x: number; z: number }, doorway: boolean) {
      const dx = tail.x - before.x;
      const dz = tail.z - before.z;
      const moved = Math.hypot(dx, dz);
      frames.push({
        t, gap: Math.hypot(tail.x - player.x, tail.z - player.z),
        closer: moved > 1e-9 && dx * (player.x - before.x) + dz * (player.z - before.z) > 0,
        still: moved <= 1e-9 && tail.doorWait === 0, doorway, mode: tail.mode, x: tail.x, z: tail.z,
      });
    }

    it('the tail keeps 3–6 m behind and follows through the closet door', async () => {
      const mockDoc = createMock2dDocument();
      try {
        const { guards, world, opened, caught, tail, step, settleDoors, dt, nodes, time } =
          await arcadeGuards(seededRng(5), { tail: true });
        // Both in the open closet: the tail just inside the door, the player at the back.
        const player = { x: -6.3, z: -25.9 };
        world.toggleDoor('closet_door');
        settleDoors(player);
        Object.assign(tail!, { x: nodes[50].x, z: nodes[50].z });
        const route = [{ x: -7.2, z: -24.0 }, { x: -7.2, z: -21.0 }, { x: -1, z: -19.5 }, { x: 9.5, z: -19.5 },
          { x: 9.5, z: -15.5 }, { x: -1, z: -15.5 }, { x: -1, z: -5 }]; // along the nav edges
        const frames: TailFrame[] = [];
        let closed = false;
        while (time() < 16) {
          walk(player, route, 4.8, dt);
          // Out of the swing, the player shuts the closet behind him.
          if (!closed && player.z >= -21.0) {
            world.toggleDoor('closet_door');
            closed = true;
          }
          const before = { x: tail!.x, z: tail!.z };
          step(player);
          record(frames, time(), tail!, before, player, world.isInDoorway(tail!));
        }
        expect(closed).toBe(true);
        expect(caught).not.toHaveBeenCalled();
        expect(frames.every(f => f.mode === 'tailing')).toBe(true);
        // He came out through the closet door after the player and stands 3–6 m behind.
        expect(opened.map(o => o.id)).toContain('closet_door');
        expect(tail!.z).toBeGreaterThan(-23);
        const last = frames.at(-1)!;
        expect(last.gap).toBeGreaterThanOrEqual(3);
        expect(last.gap).toBeLessThanOrEqual(6);
        // Out in the lobby, once he caught up, he never let the walking player get more than 6 m ahead.
        const out = frames.findIndex(f => f.z > -22);
        const caughtUp = frames.findIndex((f, i) => i > out && f.gap <= 6);
        expect(frames[caughtUp].t).toBeLessThan(6);
        expect(frames.slice(caughtUp).every(f => f.gap <= 6 + 1e-6 && f.gap >= 3)).toBe(true);
        // He only ever moved closer while at least 3 m off, and never stood in a doorway.
        expect(frames.filter(f => f.closer).every(f => f.gap >= 3 - GUARD_CHASE_SPEED_MPS * dt)).toBe(true);
        expect(frames.filter(f => f.still).every(f => !f.doorway)).toBe(true);
        guards.dispose();
      } finally {
        mockDoc.restore();
      }
    }, SLOW);

    it.each([
      ['out of the room', { x: -7.2, z: -24.6 }],
      ['into the room', { x: -7.2, z: -21.6 }],
    ])('V5A: an escort that ends in a doorway beside the player leaves a follower who clears it, %s', async (_way, player) => {
      const mockDoc = createMock2dDocument();
      try {
        const { guards, world, step, settleDoors } = await arcadeGuards(seededRng(5));
        world.toggleDoor('closet_door');
        const guard = guards.getAgents().find(g => g.id === 'guard_1')!;
        const start = { x: -7.2, z: -23 };
        Object.assign(guard, start);
        settleDoors(player);
        guards.beginEscort('guard_1');
        step(player);
        expect(world.isInDoorway(guard)).toBe(true);
        const gap = () => Math.hypot(guard.x - player.x, guard.z - player.z);
        expect(gap()).toBeLessThan(TAIL_DISTANCE_M[0]);
        expect(guards.followPlayer('guard_1')).toBe(true);
        guards.endEscort();
        let frames = 0;
        while (world.isInDoorway(guard) && frames < 96) {
          const before = gap();
          step(player);
          expect(gap()).toBeGreaterThan(before); // backing away, never through the player
          frames++;
        }
        expect(world.isInDoorway(guard)).toBe(false);
        // Clear of it he stands and watches.
        const { x, z } = guard;
        for (let i = 0; i < 32; i++) step(player);
        expect({ x: guard.x, z: guard.z }).toEqual({ x, z });
        expect(guard.mode).toBe('tailing');
        guards.dispose();
      } finally {
        mockDoc.restore();
      }
    }, SLOW);

    it('waits outside a stall', async () => {
      const mockDoc = createMock2dDocument();
      try {
        const { guards, world, opened, caught, tail, step, dt, nodes, time } =
          await arcadeGuards(seededRng(9), { tail: true });
        Object.assign(tail!, { x: nodes[17].x, z: nodes[17].z }); // 10 m east, in the West Wing aisle
        const player = { x: -27.5, z: -10.5 };
        world.toggleDoor('restroom_door');
        const frames: TailFrame[] = [];
        const run = (until: number, route: { x: number; z: number }[]) => {
          while (time() < until) {
            walk(player, route, 4.8, dt);
            const before = { x: tail!.x, z: tail!.z };
            step(player);
            record(frames, time(), tail!, before, player, world.isInDoorway(tail!));
            expect(world.getPlayerStallState(tail!).insideStall).toBe(false);
          }
        };
        // Into the annex and up to stall 2; open it, step in and shut it.
        run(4, [{ x: -32.2, z: -10.5 }, { x: -33.4, z: -11.0 }]);
        world.toggleDoor('stall_door_2');
        run(5, [{ x: -36.9, z: -11.0 }]);
        world.toggleDoor('stall_door_2');
        expect(world.getPlayerStallState(player)).toMatchObject({ insideStall: true, doorClosed: false });
        const inStall = frames.length;
        run(17, []);
        expect(world.getPlayerStallState(player).doorClosed).toBe(true);
        // While the player sits in the stall, the tail stands outside it, still and out of every doorway.
        const waiting = frames.slice(inStall + 64);
        expect(waiting.every(f => f.still && !f.doorway && f.gap >= 3 && f.gap <= 6)).toBe(true);
        // Out again: he follows back into the West Wing.
        world.toggleDoor('stall_door_2');
        run(27, [{ x: -33.4, z: -11.0 }, { x: -32.2, z: -10.5 }, { x: -22, z: -10.5 }]);
        expect(tail!.x).toBeGreaterThan(-31);
        expect(frames.at(-1)!.gap).toBeLessThanOrEqual(6);
        expect(frames.at(-1)!.gap).toBeGreaterThanOrEqual(3);
        expect(opened.every(o => !o.id.includes('stall_door'))).toBe(true);
        expect(caught).not.toHaveBeenCalled();
        expect(frames.every(f => f.mode === 'tailing')).toBe(true);
        expect(frames.filter(f => f.still).every(f => !f.doorway)).toBe(true);
        guards.dispose();
      } finally {
        mockDoc.restore();
      }
    }, SLOW);
  });
});

describe('V4D four and five guards (Task 6)', () => {
  const nodes = createGuardNavigationGraph();
  const openWorld = () => new InteractableManager();
  const create = async (rng: () => number = () => 0) => {
    const scene = new THREE.Scene();
    const guards = await SecurityGuardManager.create(scene, assets, nodes, openWorld(), vi.fn(),
      undefined, undefined, rng);
    return { guards, scene };
  };

  it('has 4 guards in shifts 1–4 and 5 from shift 5', async () => {
    const { guards, scene } = await create();
    // Five guards at most, plus the penalty shift's tail, plus the basement's own (V7).
    expect(scene.children).toHaveLength(7);
    for (const [shiftNumber, count] of [[1, 4], [2, 4], [4, 4], [5, 5], [9, 5], [1, 4]]) {
      expect(guardCount(shiftNumber)).toBe(count);
      guards.reset(shiftNumber);
      expect(guards.getAgents().filter(g => g.home === 0), `shift ${shiftNumber}`).toHaveLength(count);
      expect(guards.getAgents().filter(g => g.home !== 0).map(g => g.id), `shift ${shiftNumber}`).toEqual([BASEMENT_GUARD_ID]);
      expect(scene.children.filter(mesh => mesh.visible), `shift ${shiftNumber}`).toHaveLength(count + 1);
    }
    guards.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('starts guards on distinct floor nodes, 8 m apart in shift 1 and at least 6 m apart in shift 5', async () => {
    const { guards } = await create();
    const other = await create(() => 0.999);
    for (const shiftNumber of [1, 5]) {
      guards.reset(shiftNumber);
      other.guards.reset(shiftNumber);
      const startsOf = (all: SecurityGuardManager) => all.getAgents().map(({ x, z, home }) => ({ x, z, home }));
      // Deterministic: the rng only picks patrol destinations.
      expect(startsOf(other.guards)).toEqual(startsOf(guards));
      // The basement's own (V7) is a floor away from them all.
      const starts = startsOf(guards).filter(({ home }) => home === 0);
      expect(starts).toHaveLength(guardCount(shiftNumber));
      starts.forEach((a, i) => {
        expect(nodes.some(n => n.x === a.x && n.z === a.z), `guard ${i} on a node`).toBe(true);
        expect(Math.hypot(a.x - SPAWN_POS.x, a.z - SPAWN_POS.z), `guard ${i} and spawn`).toBeGreaterThanOrEqual(8);
        expect(isInStaffArea(a), `guard ${i} outside the staff rooms`).toBe(false);
        for (const b of starts.slice(i + 1)) {
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(shiftNumber === 1 ? 8 : 6);
        }
      });
    }
  });

  it('a guard with no node 8 m clear starts on the one farthest from the others, away from the spawn', async () => {
    // Joined in a line; the last node is far from every guard, but beside the player's spawn.
    const row = [{ x: 0, z: 0 }, { x: 0, z: 5 }, { x: 0, z: 12 }, { x: 0, z: 18 }, { x: SPAWN_POS.x, z: SPAWN_POS.z + 3 }]
      .map((node, i) => ({ ...node, neighbors: [i - 1, i + 1].filter(j => j >= 0 && j < 5) }));
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, row, openWorld(), vi.fn(),
      undefined, undefined, () => 0);
    // 0 and 12 have room. Then 18 is 6 m from the nearest guard and 5 only 5 m.
    expect(guards.getAgents().map(g => g.z)).toEqual([0, 12, 18, 5]);
  });
});

describe('V3C2 desk visits, guard keys and the tail (Task 11)', () => {
  /** Park-Miller: a seeded rng, never Math.random. */
  const seeded = (seed: number) => {
    let s = seed;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  };
  const visitorsOf = (guards: SecurityGuardManager) =>
    guards.getAgents().filter(g => g.mode === 'visiting' || g.mode === 'monitoring');

  it('a penalty shift adds guard_tail on the floor node nearest 4.5 m from the spawn', async () => {
    const nodes = createGuardNavigationGraph();
    const scene = new THREE.Scene();
    const guards = await SecurityGuardManager.create(scene, assets, nodes, new InteractableManager(), vi.fn(),
      undefined, undefined, () => 0);
    expect(TAIL_DISTANCE_M).toEqual([3, 6]);
    expect(scene.children).toHaveLength(7); // with the basement's own (V7)
    for (const shift of [1, 5]) {
      guards.reset(shift, { tail: true });
      const tail = guards.getAgents().find(g => g.id === TAIL_GUARD_ID)!;
      expect(guards.getAgents()).toHaveLength(shift >= 5 ? 7 : 6);
      expect(tail.mode).toBe('tailing');
      expect({ x: tail.x, z: tail.z }).toEqual({ x: -1, z: -15.5 }); // node 3, 5.5 m from the spawn
      expect(scene.children[5].visible).toBe(true);
      guards.reset(shift);
      expect(guards.getAgents().some(g => g.id === TAIL_GUARD_ID)).toBe(false);
      expect(scene.children[5].visible).toBe(false);
    }
    guards.dispose();
  });

  it('only one guard visits at a time, and the tail and escort never do', async () => {
    const nodes = createGuardNavigationGraph();
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(),
      vi.fn(), undefined, undefined, seeded(7));
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    guards.reset(5, { tail: true });
    const escortGuard = guards.getAgents()[0];
    guards.beginEscort(escortGuard.id);
    const player = eye(-21, -1);
    const visitors = new Set<string>();
    let monitored = 0;
    for (let t = 0; t < 600; t += .25) {
      guards.update(.25, player, false);
      const now = visitorsOf(guards);
      expect(now.length).toBeLessThanOrEqual(1);
      for (const g of now) visitors.add(g.id);
      if (guards.isMonitoring()) monitored += .25;
      expect(guards.getAgents().find(g => g.id === TAIL_GUARD_ID)!.mode).toBe('tailing');
      expect(escortGuard.mode).toBe('escorting');
    }
    expect(visitors.size).toBeGreaterThanOrEqual(2);
    expect(visitors.has(TAIL_GUARD_ID)).toBe(false);
    expect(visitors.has(escortGuard.id)).toBe(false);
    expect(monitored / 600).toBeGreaterThan(0.3);
    // The escort cut a visit short at its start; it never ends one begun during it.
    guards.endEscort();
    expect(visitorsOf(guards).length).toBeLessThanOrEqual(1);
  });

  it('an escort or a pursuit cuts a visit short', async () => {
    const nodes = createGuardNavigationGraph();
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(),
      vi.fn(), undefined, undefined, () => 0);
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    guards.reset(1);
    const far = eye(1000, 1000);
    for (let t = 0; t < 120 && !guards.isMonitoring(); t += .25) guards.update(.25, far, false);
    const [visitor] = visitorsOf(guards);
    expect(visitor.mode).toBe('monitoring');
    const other = guards.getAgents().find(g => g !== visitor)!;
    guards.beginEscort(other.id);
    expect(visitor.mode).toBe('patrolling');
    guards.update(.25, far, false);
    expect(visitorsOf(guards)).toHaveLength(0);
    guards.endEscort();
    // The next visit comes after a fresh 20 s gap.
    for (let t = 0; t < 19.5; t += .25) {
      guards.update(.25, far, false);
      expect(visitorsOf(guards)).toHaveLength(0);
    }
    guards.update(.5, far, false);
    expect(visitorsOf(guards)).toHaveLength(1);
  });

  it('closing the desk sends whoever is on his way to it, or at it, back to patrol, and reopening sends one guard', async () => {
    const nodes = createGuardNavigationGraph();
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(),
      vi.fn(), undefined, undefined, () => 0);
    guards.reset(1);
    const far = eye(1000, 1000);
    for (const mode of ['visiting', 'monitoring'] as const) {
      guards.setSecurityDesk(SECURITY_DESK_SEAT);
      const visitor = () => guards.getAgents().find(g => g.mode === mode);
      for (let t = 0; t < 120 && !visitor(); t += .25) guards.update(.25, far, false);
      const sent = visitor()!;
      expect(sent.mode).toBe(mode);
      guards.setSecurityDesk(null);
      expect(sent).toMatchObject({ mode: 'patrolling', path: [], lastKnownPlayerPos: null });
      const from = { x: sent.x, z: sent.z };
      for (let t = 0; t < 60; t += .25) {
        guards.update(.25, far, false);
        expect(visitorsOf(guards)).toHaveLength(0);
      }
      expect(Math.hypot(sent.x - from.x, sent.z - from.z)).toBeGreaterThan(1);
    }
    // Reopened: a whole gap first, then one guard and no other.
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    for (let t = 0; t < 19.5; t += .25) {
      guards.update(.25, far, false);
      expect(visitorsOf(guards)).toHaveLength(0);
    }
    let seated = false;
    for (let t = 0; t < 70; t += .25) {
      guards.update(.25, far, false);
      expect(visitorsOf(guards).length).toBeLessThanOrEqual(1);
      seated ||= guards.isMonitoring();
    }
    expect(seated).toBe(true);
  });

  it('a monitoring guard ignores alerts but pursues a wanted player he sees', async () => {
    const onPursuit = vi.fn();
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, graph, new InteractableManager(),
      vi.fn(), onPursuit, undefined, () => 0);
    const [guard] = guards.getAgents();
    parkOthers(guards);
    guards.setSecurityDesk({ x: 3, z: 10, yaw: 0 });
    const behind = eye(-40, 3);
    for (let t = 0; t < 60 && !guards.isMonitoring(); t += .1) guards.update(.1, behind, false);
    expect(guard.mode).toBe('monitoring');
    expect({ x: guard.x, z: guard.z, yaw: guard.yaw }).toEqual({ x: 3, z: 10, yaw: 0 });
    guards.alert({ x: 0, z: -5 });
    expect(guard.mode).toBe('monitoring');
    expect(guards.getAgents().slice(1).every(g => g.mode === 'investigating')).toBe(true);
    for (let i = 0; i < 10; i++) guards.update(.1, behind, true); // wanted, but behind him
    expect(guard.mode).toBe('monitoring');
    guards.update(.1, eye(14, 3), false); // in sight, but clean
    expect(guard.mode).toBe('monitoring');
    expect(guards.isMonitoring()).toBe(true);
    guards.update(.1, eye(14, 3), true);
    expect(guard.mode).toBe('pursuing');
    expect(onPursuit).toHaveBeenCalledWith(guard.id);
    expect(guards.isMonitoring()).toBe(false);
  });

  it('a seated guard takes the couch pose; standing up he walks again', async () => {
    const scene = new THREE.Scene();
    const guards = await SecurityGuardManager.create(scene, assets, graph, new InteractableManager(),
      vi.fn(), undefined, undefined, () => 0);
    const [guard] = guards.getAgents();
    parkOthers(guards);
    guards.setSecurityDesk({ x: 3, z: 10, yaw: Math.PI / 2 });
    for (let t = 0; t < 60 && !guards.isMonitoring(); t += .1) guards.update(.1, eye(-40, 3), false);
    const mesh = scene.children[guard.slot];
    expect(mesh.position.y).toBeCloseTo(COUCH_POSE.y);
    expect(mesh.rotation.y).toBeCloseTo(Math.PI / 2);
    // The 30 s visit (rng 0) ends with a release: he stands and patrols.
    for (let t = 0; t < 31 && guard.mode === 'monitoring'; t += .1) guards.update(.1, eye(-40, 3), false);
    expect(guard.mode).toBe('patrolling');
    expect(mesh.position.y).toBeGreaterThanOrEqual(0);
  });

  it('guards are pickpocket targets only from behind, within 2 m, with line of sight', async () => {
    const { guards, guard, world } = await setup();
    parkOthers(guards);
    Object.assign(guard, { x: 0, z: 0, yaw: 0 }); // facing +Z
    const ahead = new THREE.Vector3(0, 0, 1);
    expect(guards.findPickpocketTarget(eye(-1), ahead)).toEqual({ id: guard.id, distance: 1 });
    expect(guards.findPickpocketTarget(eye(-1.99), ahead)?.id).toBe(guard.id);
    expect(guards.findPickpocketTarget(eye(-2.1), ahead)).toBeNull(); // beyond 2 m
    expect(guards.findPickpocketTarget(eye(1), ahead)).toBeNull(); // in front of him
    expect(guards.findPickpocketTarget(eye(-1), new THREE.Vector3(0, 0, -1))).toBeNull(); // looking away
    expect(guards.findPickpocketTarget(eye(-1), new THREE.Vector3(1, 0, 0))).toBeNull(); // side on
    for (const mode of ['patrolling', 'investigating', 'visiting', 'monitoring', 'tailing'] as const) {
      Object.assign(guard, { mode });
      expect(guards.findPickpocketTarget(eye(-1), ahead)?.id, mode).toBe(guard.id);
    }
    for (const mode of ['pursuing', 'escorting'] as const) {
      Object.assign(guard, { mode });
      expect(guards.findPickpocketTarget(eye(-1), ahead), mode).toBeNull();
    }
    Object.assign(guard, { mode: 'patrolling' });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, .1));
    wall.position.set(0, 1.5, -.5);
    world.registerOccluder(wall);
    expect(guards.findPickpocketTarget(eye(-1), ahead)).toBeNull();
  });

  it('R23: a guard whose key is lifted does not hide one in reach who has his', async () => {
    const { guards } = await setup();
    const [first, second] = guards.getAgents();
    parkOthers(guards);
    Object.assign(first, { x: 0, z: 0, yaw: 0 });
    Object.assign(second, { x: 0, z: 0.8, yaw: 0 });
    const find = (isEmpty?: (id: string) => boolean) =>
      guards.findPickpocketTarget(eye(-0.5), new THREE.Vector3(0, 0, 1), isEmpty);
    expect(find()).toEqual({ id: first.id, distance: 0.5 });
    expect(find(id => id === first.id)?.id).toBe(second.id);
    expect(find(() => true)?.id).toBe(first.id);
    expect(find(id => id === second.id)?.id).toBe(first.id);
  });

  it('a trespasser seen by a guard sounds the alarm, once, and is wanted', async () => {
    const { guards, guard } = await setup();
    parkOthers(guards);
    Object.assign(guard, { ...SECURITY_DOOR_INSIDE, yaw: Math.PI / 2 }); // just inside, facing the monitors
    const inside = eye(-18.5, 16);
    expect(isInSecurityRoom(placeOfFeet(inside))).toBe(true);
    const spotted = (at: THREE.Vector3, alarmActive = false) => lockedRoomTrespass({
      room: lockedRoomAt(placeOfFeet(at)), hasPass: false, alarmActive, escorted: false, securitySees: () => guards.hasLineOfSight(at),
    });
    expect(spotted(inside)).toBe(true);
    let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
    state = dispatch(state, { type: 'TRESPASS_ALARM', playerId: LOCAL_PLAYER_ID });
    const { wardrobe } = state.players[LOCAL_PLAYER_ID];
    expect(wardrobe.wantedOutfitsThisShift).toContain(wardrobe.equipped);
    // With the alarm on, nothing new; unseen or outside the room, no crime.
    expect(spotted(inside, isAlarmActive(state.players[LOCAL_PLAYER_ID]))).toBe(false);
    expect(spotted(eye(-18.5, 12))).toBe(false); // in the lobby, in plain sight
    Object.assign(guard, { yaw: -Math.PI / 2 });
    expect(spotted(inside)).toBe(false);
    expect(SECURITY_ROOM_BOUNDS.minX).toBeLessThan(16);
  });

  it('the tail never catches an honest player', async () => {
    const { guards, caught } = await setupGraph([
      { x: 0, z: 0, neighbors: [1] },
      { x: 10, z: 0, neighbors: [0, 2] },
      { x: 10, z: 10, neighbors: [1] },
    ]);
    guards.reset(1, { tail: true });
    parkOthers(guards);
    const tail = guards.getAgents().find(g => g.id === TAIL_GUARD_ID)!;
    Object.assign(tail, { x: 0, z: 0, yaw: 0 });
    // The player walks straight at him, through him and circles him, and a
    // report sends him running to the player's spot.
    const dt = 1 / 20;
    for (let t = 0; t < 30; t += dt) {
      const player = t < 10 ? eye(8 - t, 0) : eye(Math.sin(t) * 1.2, Math.cos(t) * 1.2);
      if (Math.abs(t - 12) < dt / 2) guards.alert(placeOfFeet(player));
      guards.update(dt, player, false);
      expect(tail.mode).not.toBe('pursuing');
    }
    expect(caught).not.toHaveBeenCalled();
    // A wanted player in sight is another matter: he sees and pursues like any guard.
    const inSight = eye(tail.z + 3 * Math.cos(tail.yaw), tail.x + 3 * Math.sin(tail.yaw));
    for (let i = 0; i < 40 && !caught.mock.calls.length; i++) guards.update(.1, inSight, true);
    expect(caught).toHaveBeenCalledExactlyOnceWith(TAIL_GUARD_ID);
  });

  it('the tail closes to 4.5 m from beyond 6 m and stands under 3 m', async () => {
    const { guards } = await setupGraph([
      { x: 0, z: 0, neighbors: [1] },
      { x: 0, z: 40, neighbors: [0] },
    ]);
    guards.reset(1, { tail: true });
    parkOthers(guards);
    const tail = guards.getAgents().find(g => g.id === TAIL_GUARD_ID)!;
    Object.assign(tail, { x: 0, z: 0 });
    const gap = (z: number) => Math.hypot(tail.x, tail.z - z);
    // 5 m off: he stays put.
    for (let i = 0; i < 20; i++) guards.update(.05, eye(5), false);
    expect({ x: tail.x, z: tail.z }).toEqual({ x: 0, z: 0 });
    // 10 m off: he runs up and settles 4.5 m behind, facing the player.
    let z = 10;
    for (let i = 0; i < 40; i++) guards.update(.05, eye(z), false);
    expect(gap(z)).toBeGreaterThan(4.5 - GUARD_CHASE_SPEED_MPS * .05);
    expect(gap(z)).toBeLessThanOrEqual(4.5);
    expect(Math.cos(tail.yaw)).toBeCloseTo(1);
    // The player walks away at 4.8 m/s: the tail keeps 3–6 m behind.
    for (let i = 0; i < 100; i++) {
      z += 4.8 * .05;
      guards.update(.05, eye(z), false);
      expect(gap(z)).toBeLessThanOrEqual(6 + 1e-9);
      expect(gap(z)).toBeGreaterThanOrEqual(3);
    }
    // The player walks up to him: he stands his ground.
    const at = { x: tail.x, z: tail.z };
    for (let i = 0; i < 20; i++) guards.update(.05, eye(tail.z + 1), false);
    expect({ x: tail.x, z: tail.z }).toEqual(at);
  });
});

describe('V5A the guard who caught the player follows them', () => {
  /** A straight 40 m aisle, the guards parked far off but for guard_1 at z 0. */
  async function caughtBy1(opts: { tail?: boolean } = {}) {
    const { guards, caught } = await setupGraph([
      { x: 0, z: 0, neighbors: [1] },
      { x: 0, z: 40, neighbors: [0] },
    ]);
    guards.reset(1, opts);
    guards.getAgents().forEach((g, i) => Object.assign(g, { x: 1000 + i * 10, z: -1000 }));
    const follower = guards.getAgents().find(g => g.id === 'guard_1')!;
    Object.assign(follower, { x: 0, z: 0, yaw: 0 });
    return { guards, caught, follower };
  }
  const modes = (guards: SecurityGuardManager) =>
    Object.fromEntries(guards.getAgents().map(g => [g.id, g.mode]));
  const tailing = (guards: SecurityGuardManager) =>
    guards.getAgents().filter(g => g.mode === 'tailing').map(g => g.id);

  it('he tails them after the escort, and the others patrol', async () => {
    const { guards } = await caughtBy1();
    guards.beginEscort('guard_1');
    expect(guards.followPlayer('guard_1')).toBe(true);
    expect(guards.getEscortGuard()?.id).toBe('guard_1'); // the escort is still his until it ends
    expect(modes(guards)).toMatchObject({ guard_1: 'escorting' });
    guards.endEscort();
    expect(modes(guards)).toEqual({
      guard_0: 'patrolling', guard_1: 'tailing', guard_2: 'patrolling', guard_3: 'patrolling',
    });
  });

  it('a catch settled with no escort is followed too', async () => {
    const { guards, caught, follower } = await caughtBy1();
    for (let i = 0; i < 40 && !caught.mock.calls.length; i++) guards.update(.1, eye(3), true);
    expect(caught).toHaveBeenCalledExactlyOnceWith('guard_1');
    // As main.ts settles it: nowhere to play.
    expect(guards.followPlayer('guard_1')).toBe(true);
    guards.endEscort();
    guards.clearPursuit();
    guards.holdCatches();
    expect(follower.mode).toBe('tailing');
    expect(tailing(guards)).toEqual(['guard_1']);
  });

  it('keeps to the tail distance from wherever the escort ended', async () => {
    const { guards, follower } = await caughtBy1();
    guards.beginEscort('guard_1');
    let z = 5;
    for (let i = 0; i < 40; i++) guards.update(.05, eye(z), false);
    expect(Math.abs(follower.z - z)).toBeCloseTo(ESCORT_FOLLOW_DISTANCE_M, 6);
    guards.followPlayer('guard_1');
    guards.endEscort();
    // He stands while they are near, then never lets them more than 6 m ahead.
    const { z: stood } = follower;
    guards.update(.05, eye(z), false);
    expect(follower.z).toBe(stood);
    for (let i = 0; i < 100; i++) {
      z += 4.8 * .05;
      guards.update(.05, eye(z), false);
      expect(z - follower.z).toBeLessThanOrEqual(6 + 1e-9);
    }
    for (let i = 0; i < 40; i++) guards.update(.05, eye(z), false);
    expect(z - follower.z).toBeGreaterThanOrEqual(TAIL_DISTANCE_M[0]);
    expect(z - follower.z).toBeLessThanOrEqual(TAIL_DISTANCE_M[1]);
  });

  it('there is only ever one follower, the first', async () => {
    const { guards } = await caughtBy1();
    expect(guards.hasTail()).toBe(false);
    expect(guards.followPlayer('guard_9')).toBe(false); // nobody by that name, so the place is still free
    expect(guards.hasTail()).toBe(false);
    expect(guards.followPlayer('guard_1')).toBe(true);
    // A second catch, by another guard and then by the follower himself.
    for (const id of ['guard_2', 'guard_1']) {
      guards.beginEscort(id);
      expect(guards.followPlayer(id)).toBe(false);
      guards.endEscort();
      expect(tailing(guards)).toEqual(['guard_1']);
    }
  });

  it('on a penalty shift the tail stays the only follower', async () => {
    const { guards } = await caughtBy1({ tail: true });
    for (const id of ['guard_1', TAIL_GUARD_ID]) {
      guards.beginEscort(id);
      expect(guards.followPlayer(id)).toBe(false);
      guards.endEscort();
      expect(tailing(guards)).toEqual([TAIL_GUARD_ID]);
    }
  });

  it("V5D: the first catch perk leaves a penalty shift's tail in place", async () => {
    const base = createInitialState(() => 0.5);
    const me = base.players[LOCAL_PLAYER_ID];
    // The shift's first catch, settled.
    const settled: GameState = {
      ...base,
      phase: 'shift',
      deed: { ...base.deed, payments: 3 },
      players: { [LOCAL_PLAYER_ID]: { ...me, crime: { ...me.crime, arrestsThisShift: 1 } } },
    };
    for (const id of ['guard_1', TAIL_GUARD_ID]) {
      const { guards } = await caughtBy1({ tail: true });
      guards.beginEscort(id);
      // As main.ts settles it.
      const followed = shakedownLeavesFollower(settled, LOCAL_PLAYER_ID, false) && guards.followPlayer(id);
      expect(followed).toBe(false);
      guards.endEscort();
      guards.clearPursuit();
      expect(guards.hasTail()).toBe(true);
      expect(tailing(guards)).toEqual([TAIL_GUARD_ID]);
    }
  });

  it('after chasing the player he goes back to following', async () => {
    const { guards, follower } = await caughtBy1();
    guards.followPlayer('guard_1');
    guards.update(.05, eye(10), true);
    expect(follower.mode).toBe('pursuing');
    guards.clearPursuit();
    expect(follower.mode).toBe('tailing');
    // Nor does losing them, or a report that comes to nothing, end it.
    guards.alert({ x: 0, z: 5 });
    expect(follower.mode).toBe('investigating');
    for (let i = 0; i < 200; i++) guards.update(.05, HIDDEN, false);
    expect(follower.mode).toBe('tailing');
  });

  it('beside a player whose outfit was cleared he starts no catch, until they are wanted again', async () => {
    const { guards, caught, follower } = await caughtBy1();
    for (let i = 0; i < 40 && !caught.mock.calls.length; i++) guards.update(.1, eye(3), true);
    guards.beginEscort('guard_1');
    guards.followPlayer('guard_1');
    guards.endEscort();
    guards.clearPursuit();
    const near = eye(follower.z + 1); // in his sight and his reach, with no hold on catches
    expect(guards.catchesHeld()).toBe(false);
    for (let i = 0; i < 100; i++) {
      guards.update(.05, near, false);
      expect(follower.mode).toBe('tailing');
    }
    expect(caught).toHaveBeenCalledTimes(1);
    guards.update(.05, near, true);
    expect(caught.mock.calls).toEqual([['guard_1'], ['guard_1']]);
  });

  it('the follower is never sent to the monitors, nor to a camera sighting', async () => {
    const { guards, follower } = await caughtBy1();
    guards.setSecurityDesk({ x: 0, z: 20, yaw: 0 });
    guards.followPlayer('guard_1');
    // The others stand farther from the desk, so he would be the one sent.
    guards.getAgents().filter(g => g !== follower).forEach(g => Object.assign(g, { x: 0, z: 39 }));
    const visitors = new Set<string>();
    for (let t = 0; t < 240; t += .25) {
      guards.update(.25, eye(16), false);
      for (const g of guards.getAgents()) if (g.mode === 'visiting' || g.mode === 'monitoring') visitors.add(g.id);
      expect(follower.mode).toBe('tailing');
    }
    expect(visitors.size).toBeGreaterThan(0);
    expect(visitors.has('guard_1')).toBe(false);
    expect(guards.investigateAt(follower, 9)).not.toContain('guard_1');
  });

  it.each([['on his way to the desk', 'visiting'], ['at the monitors', 'monitoring']] as const)(
    'caught by a guard %s with nowhere to play, he leaves it to follow, and the desk is free again',
    async (_where, mode) => {
      const { guards } = await caughtBy1();
      guards.setSecurityDesk({ x: 0, z: 20, yaw: 0 });
      guards.getAgents().forEach((g, i) => Object.assign(g, { x: 0, z: i }));
      const visitor = () => guards.getAgents().find(g => g.mode === mode);
      for (let t = 0; t < 120 && !visitor(); t += .1) guards.update(.1, eye(-50), false);
      const { id } = visitor()!;
      expect(guards.followPlayer(id)).toBe(true);
      guards.endEscort();
      guards.clearPursuit();
      expect(tailing(guards)).toEqual([id]);
      expect(guards.isMonitoring()).toBe(false);
      const next = () => guards.getAgents().find(g => g.mode === 'visiting');
      for (let t = 0; t < 120 && !next(); t += .1) guards.update(.1, eye(-50), false);
      expect(next()).toBeDefined();
      expect(tailing(guards)).toEqual([id]);
    });

  it('a new shift frees him, and the next catch brings a follower again', async () => {
    const { guards } = await caughtBy1();
    guards.followPlayer('guard_1');
    // Also while he is after them.
    guards.update(.05, eye(10), true);
    expect(tailing(guards)).toEqual([]);
    expect(guards.hasTail()).toBe(true);
    guards.reset(4);
    expect(guards.hasTail()).toBe(false);
    expect(guards.getAgents().every(g => g.mode === 'patrolling')).toBe(true);
    guards.beginEscort('guard_1');
    guards.endEscort();
    expect(tailing(guards)).toEqual([]);
    expect(guards.followPlayer('guard_2')).toBe(true);
    // A penalty shift's tail takes over from him.
    guards.reset(5, { tail: true });
    expect(guards.hasTail()).toBe(true); // before any frame
    expect(tailing(guards)).toEqual([TAIL_GUARD_ID]);
  });
});

it('V4D: getBodies tells the crowd where each guard walks, and when he stands', async () => {
  const { guards, guard } = await setup();
  parkOthers(guards);
  guards.update(.1, eye(1), false);
  expect(guard.path[0]).toMatchObject({ x: 3, z: 0 });
  const body = () => guards.getBodies(true)[0];
  expect(guards.getBodies(true)).toHaveLength(guards.getAgents().length);
  expect(body()).toEqual({
    id: guard.id, kind: 'guard', x: guard.x, z: guard.z, heading: { x: 1, z: 0 }, fixed: false, pursuing: false,
  });
  // After a wanted player he can see.
  Object.assign(guard, { x: 0, z: 0, yaw: 0 });
  guards.update(.1, eye(10), true);
  expect(body()).toMatchObject({ heading: { x: 0, z: 1 }, pursuing: true });
  // An escort stands once he is at the player's side, and walks on after them.
  guards.beginEscort(guard.id);
  for (let i = 0; i < 40; i++) guards.update(.1, eye(10), true);
  expect(body()).toMatchObject({ heading: null, pursuing: false });
  guards.update(.01, eye(14), true);
  expect(body().heading!.z).toBeCloseTo(1, 6);
  // Seated at the monitors.
  Object.assign(guard, { mode: 'monitoring' });
  expect(body()).toMatchObject({ heading: null, fixed: true });
  guards.dispose();
});

it('V4D: a guard is seen, sees and is robbed where his body stands, and walks his route', async () => {
  const { guards, guard, world } = await setup();
  parkOthers(guards);
  Object.assign(guard, { x: 0, z: 0, yaw: 0 });
  Object.assign(guard.steer, { ox: 0.5, oz: 0 });
  expect(guards.getBodies(true)[0]).toMatchObject({ x: 0.5, z: 0 });
  expect(guards.findPickpocketTarget(eye(-1, 0.5), new THREE.Vector3(0, 0, 1))).toEqual({ id: guard.id, distance: 1 });
  // A post right in front of his route, which his body looks past.
  const post = new THREE.Mesh(new THREE.BoxGeometry(.4, 3, .1));
  post.position.set(0, 1.5, 1);
  world.registerOccluder(post);
  expect(guards.hasLineOfSight(eye(4, 0.5))).toBe(true);
  Object.assign(guard.steer, { ox: 0 });
  expect(guards.hasLineOfSight(eye(4, 0))).toBe(false);
  // The route is measured from the logical position, whatever the offset.
  const to = { x: -3, z: 0 };
  const plain = guards.pathDistance(guard, to);
  Object.assign(guard.steer, { ox: 0.5 });
  expect(guards.pathDistance(guard, to)).toBe(plain);
  guards.reset(1);
  expect(guards.getAgents().every(g => g.steer.ox === 0 && g.steer.oz === 0)).toBe(true);
});

it('V4D: without a crowd guards move exactly as before', async () => {
  let s = 11;
  const scene = new THREE.Scene();
  // On the 58 nodes it was recorded with: later rooms' nodes come after them.
  const nodes = createGuardNavigationGraph().slice(0, 58)
    .map(n => ({ ...n, neighbors: n.neighbors.filter(j => j < 58) }));
  // And where the food court's stood until its second row of booths (V9).
  Object.entries({ 24: [20.95, 0], 28: [20.95, -12.5], 29: [26, -12.5], 30: [26, 0], 31: [26, 6.6], 32: [20.6, 6.6], 33: [20.6, 11.5], 34: [26, 11.5] })
    .forEach(([i, [x, z]]) => Object.assign(nodes[Number(i)], { x, z }));
  const guards = await SecurityGuardManager.create(scene, assets, nodes, new InteractableManager(),
    vi.fn(), undefined, undefined, () => (s = (s * 16807) % 2147483647) / 2147483647);
  guards.setSecurityDesk(SECURITY_DESK_SEAT);
  guards.reset(1);
  // And from where the guards started then.
  guards.getAgents().forEach((g, i) => {
    const { x, z } = nodes[[1, 14, 29, 2][i]];
    Object.assign(g, { x, z, steer: createSteerState(x, z) });
  });
  // A report at 15 s, and a wanted player for a second at 30 s.
  for (let i = 0; i < 1200; i++) {
    if (i === 300) guards.alert({ x: -11, z: 0 });
    guards.update(.05, eye(5, -11 + 4 * Math.sin(i * .01)), i > 600 && i < 620);
    for (const g of guards.getAgents()) {
      const { x, z } = scene.children[g.slot].position;
      expect({ x, z }).toEqual({ x: g.x, z: g.z });
    }
  }
  // Recorded from the code before the crowd, whose shift 5 had the same four guards.
  const end = [
    ['patrolling', -8.676957, -6.420703], ['visiting', -8.008039, -15.886841],
    ['patrolling', -2.237651, 8.708977], ['patrolling', -22.532072, -9.220705],
  ] as const;
  guards.getAgents().forEach((g, i) => {
    expect(g.mode).toBe(end[i][0]);
    expect(g.x).toBeCloseTo(end[i][1], 5);
    expect(g.z).toBeCloseTo(end[i][2], 5);
  });
  guards.dispose();
});

describe('V4D guards follow up on the last known position (Task 7)', () => {
  const openGraph = [{ x: 0, z: 0, neighbors: [1] }, { x: 0, z: 40, neighbors: [0] }];

  it('a guard who loses a running player goes 2 m past where he last saw him', async () => {
    const { guards, guard } = await setupGraph(openGraph);
    parkOthers(guards);
    let z = 10;
    for (let i = 0; i < 10; i++) guards.update(.05, eye(z += 3 * .05), true);
    expect(guard.mode).toBe('pursuing');
    const goal = z + 2;
    let spun = 0;
    let arrived = false;
    for (let i = 0; i < 400 && guard.mode !== 'patrolling'; i++) {
      guards.update(.05, HIDDEN, true);
      if (Math.abs(guard.z - goal) < 1e-6 && guard.mode === 'investigating') {
        if (arrived) spun += .05;
        arrived = true;
      }
      expect(guard.z).toBeLessThan(goal + 1e-6);
    }
    expect(arrived).toBe(true);
    expect(spun).toBeCloseTo(3, 0);
    expect(guard.mode).toBe('patrolling');
  });

  it('a crowd that has moved his body aside does not bend the heading he remembers', async () => {
    const { guards, guard } = await setupGraph(openGraph);
    parkOthers(guards);
    for (let i = 0; i < 10; i++) {
      Object.assign(guard.steer, { ox: i % 2 ? .6 : -.6 });
      guards.update(.05, eye(10 + i * .15), true);
    }
    guards.update(.05, HIDDEN, true);
    expect(guard.lastKnownPlayerPos!.x).toBeCloseTo(0, 6);
    expect(guard.lastKnownPlayerPos!.z).toBeCloseTo(13.35, 6);
  });

  it('alert with a heading uses the same goal rule', async () => {
    const { guards, guard, world } = await setup();
    guards.alert({ x: 5, z: 5 }, { x: 1, z: 0 });
    for (const g of guards.getAgents()) {
      expect(g.mode).toBe('investigating');
      expect(g.lastKnownPlayerPos).toEqual({ x: 7, z: 5 });
    }
    guards.alert({ x: 5, z: 5 });
    expect(guard.lastKnownPlayerPos).toEqual({ x: 5, z: 5 });
    // A wall 1.6 m on shortens the lead.
    const wall = new THREE.Mesh(new THREE.BoxGeometry(.1, 4, 20));
    wall.position.set(6.6, 2, 5);
    world.registerOccluder(wall);
    guards.alert({ x: 5, z: 5 }, { x: 1, z: 0 });
    expect(guard.lastKnownPlayerPos).toEqual({ x: 6, z: 5 });
    // Into an area: its first point.
    guards.setSearchAreas([{ id: 'west_restroom', bounds: [{ minX: 4, maxX: 6, minZ: 4, maxZ: 6 }], doorways: [],
      points: [{ x: 4.5, z: 5, yaw: 1 }] }]);
    guards.alert({ x: 5, z: 5 }, { x: 1, z: 0 });
    expect(guard.lastKnownPlayerPos).toMatchObject({ x: 4.5, z: 5 });
  });

  it('a pursuer told of a spot leads from it once, and forgets it when he sees the player again', async () => {
    const { guards, guard } = await setupGraph(openGraph);
    parkOthers(guards);
    guards.update(.05, eye(10), true);
    guards.alert({ x: 0, z: 12 }, { x: 0, z: 1 });
    expect(guard.mode).toBe('pursuing');
    guards.update(.05, HIDDEN, true);
    expect(guard.lastKnownPlayerPos).toEqual({ x: 0, z: 14 });
    // Standing still in sight for longer than the trail.
    for (let i = 0; i < 12; i++) guards.update(.05, eye(14), true);
    guards.alert({ x: 0, z: 12 }, { x: 0, z: 1 });
    guards.update(.05, eye(14), true);
    guards.update(.05, HIDDEN, true);
    expect(guard.lastKnownPlayerPos).toEqual({ x: 0, z: 14 });
  });

  it('investigateAt sends the two nearest free guards and skips the pursuer, the escort, the monitor and the tail', async () => {
    const line = Array.from({ length: 9 }, (_, i) => ({ x: i * 10, z: 0, neighbors: [i - 1, i + 1].filter(j => j >= 0 && j < 9) }));
    const { guards } = await setupGraph(line);
    guards.reset(5, { tail: true });
    const all = guards.getAgents() as unknown as { id: string; mode: string; x: number; z: number }[];
    const place = (modes: string[]) => all.forEach((g, i) => Object.assign(g,
      { x: (i + 1) * 5, z: 0, mode: modes[i], lastKnownPlayerPos: null, path: [], pathGoal: null }));
    place(['pursuing', 'escorting', 'monitoring', 'patrolling', 'patrolling', 'tailing']);
    // The tail stands nearest of all.
    Object.assign(all[5], { x: 1 });
    expect(guards.investigateAt({ x: 0, z: 0 }, 2)).toEqual(['guard_3', 'guard_4']);
    expect(all.map(g => g.mode))
      .toEqual(['pursuing', 'escorting', 'monitoring', 'investigating', 'investigating', 'tailing']);
    // One already looking into something, or on his way to the desk, is free.
    place(['patrolling', 'visiting', 'investigating', 'patrolling', 'patrolling', 'tailing']);
    expect(guards.investigateAt({ x: 11, z: 0 }, 2, { x: 1, z: 0 })).toEqual(['guard_1', 'guard_2']);
    expect(guards.getAgents()[1].lastKnownPlayerPos).toEqual({ x: 13, z: 0 });
    // Ties go by id; fewer free guards than asked for is fine.
    place(['patrolling', 'patrolling', 'pursuing', 'pursuing', 'pursuing', 'tailing']);
    Object.assign(all[0], { x: 5 });
    Object.assign(all[1], { x: -5 });
    expect(guards.investigateAt({ x: 0, z: 0 }, 1)).toEqual(['guard_0']);
    expect(guards.investigateAt({ x: 0, z: 0 }, 5)).toEqual(['guard_0', 'guard_1']);
    expect(guards.investigateAt({ x: 0, z: 0 }, 0)).toEqual([]);
  });

  it('investigateAt sends the guards nearest in a straight line to a spot none can walk to', async () => {
    const { guards, world } = await setupGraph([{ x: 0, z: 0, neighbors: [1] }, { x: 10, z: 0, neighbors: [0] }]);
    const all = guards.getAgents() as unknown as { x: number; z: number; mode: string }[];
    all.forEach((g, i) => Object.assign(g, { x: 12 - i * 3, z: 0, mode: 'patrolling' }));
    vi.spyOn(world, 'canWalk').mockReturnValue(false);
    expect(guards.pathDistance({ x: 1, z: 0 }, all[0])).toBe(Infinity);
    // From x 1 they stand 11, 8, 5 and 2 m off.
    expect(guards.investigateAt({ x: 1, z: 0 }, 2)).toEqual(['guard_3', 'guard_2']);
    // Ties still go by id.
    all.forEach((g) => Object.assign(g, { x: 4, mode: 'patrolling' }));
    expect(guards.investigateAt({ x: 1, z: 0 }, 2)).toEqual(['guard_0', 'guard_1']);
  });

  it('hearNoise sends the one nearest free guard in earshot by walking distance, and marks nobody', async () => {
    const line = Array.from({ length: 9 }, (_, i) => ({ x: i * 10, z: 0, neighbors: [i - 1, i + 1].filter(j => j >= 0 && j < 9) }));
    const { guards, world } = await setupGraph(line);
    guards.reset(5, { tail: true });
    const all = guards.getAgents() as unknown as { id: string; mode: string; x: number; z: number; lastKnownPlayerPos: unknown }[];
    const place = (modes: string[], xs: number[]) => all.forEach((g, i) => Object.assign(g,
      { x: xs[i], z: 0, mode: modes[i], lastKnownPlayerPos: null, path: [], pathGoal: null }));
    const noise = () => guards.hearNoise({ x: 0, z: 0 }, 20);
    // One who chases, escorts, watches the monitors or tails the player hears nothing, however near.
    place(['pursuing', 'escorting', 'monitoring', 'patrolling', 'patrolling', 'tailing'], [2, 3, 4, 15, 12, 1]);
    expect(noise()).toBe('guard_4');
    expect(all.map(g => g.mode)).toEqual(['pursuing', 'escorting', 'monitoring', 'patrolling', 'investigating', 'tailing']);
    expect(all[4].lastKnownPlayerPos).toEqual({ x: 0, z: 0 });
    // As far as 20 m, and no farther.
    place(Array(6).fill('patrolling'), [20.1, 21, 22, 23, 24, 25]);
    expect(noise()).toBeNull();
    expect(all.every(g => g.mode === 'patrolling' && g.lastKnownPlayerPos === null)).toBe(true);
    Object.assign(all[3], { x: 20 });
    expect(noise()).toBe('guard_3');
    // Near in a straight line is not near enough.
    place(Array(6).fill('patrolling'), [2, 3, 4, 5, 6, 7]);
    const walk = vi.spyOn(world, 'canWalk').mockReturnValue(false);
    expect(noise()).toBeNull();
    walk.mockRestore();
  });

  it('told again and again where the player is, every guard goes on, and the tail still tails afterwards', async () => {
    const { guards } = await setupGraph(openGraph);
    guards.reset(1, { tail: true });
    const all = guards.getAgents();
    for (let call = 0; call < 3; call++) {
      guards.raiseAlarm(call % 2 ? { x: 0, z: 2 } : { x: 0, z: 12 });
      expect(all.every(g => g.mode === 'investigating')).toBe(true);
      for (let t = 0; t < 10; t += .05) {
        const before = all.map(({ x, z }) => ({ x, z }));
        guards.update(.05, HIDDEN, true);
        all.forEach((g, i) => expect(Math.hypot(g.x - before[i].x, g.z - before[i].z)).toBeLessThan(.31));
      }
    }
    for (let t = 0; t < 20; t += .05) guards.update(.05, HIDDEN, true);
    expect(all.map(g => g.mode).sort()).toEqual([...Array(4).fill('patrolling'), 'tailing']);
  });

  it('raiseAlarm sends every guard but the escort, the monitor and a shakedown', async () => {
    const line = Array.from({ length: 9 }, (_, i) => ({ x: i * 10, z: 0, neighbors: [i - 1, i + 1].filter(j => j >= 0 && j < 9) }));
    const { guards } = await setupGraph(line);
    guards.reset(5, { tail: true });
    const all = guards.getAgents() as unknown as { id: string; mode: string; x: number; z: number; lastKnownPlayerPos: unknown }[];
    const place = (modes: string[]) => all.forEach((g, i) => Object.assign(g,
      { x: (i + 1) * 5, z: 0, mode: modes[i], lastKnownPlayerPos: null, path: [], pathGoal: null }));
    place(['pursuing', 'patrolling', 'monitoring', 'visiting', 'investigating', 'tailing']);
    // The pursuer is told too, and counts; the guard at the monitors stays.
    expect(guards.raiseAlarm({ x: 40, z: 0 }, { x: 1, z: 0 })).toBe(5);
    expect(all.map(g => g.mode))
      .toEqual(['pursuing', 'investigating', 'monitoring', 'investigating', 'investigating', 'investigating']);
    expect(all[0].lastKnownPlayerPos).toEqual({ x: 40, z: 0 });
    for (const i of [1, 3, 4, 5]) expect(all[i].lastKnownPlayerPos).toEqual({ x: 42, z: 0 });
    // They run there.
    const { x } = all[1];
    guards.update(.1, HIDDEN, true);
    expect(all[1].x - x).toBeCloseTo(GUARD_CHASE_SPEED_MPS * .1);
    // The guard walking a caught player to a cabinet stays with him.
    place(['patrolling', 'patrolling', 'patrolling', 'patrolling', 'patrolling', 'tailing']);
    guards.beginEscort('guard_1');
    expect(guards.raiseAlarm({ x: 40, z: 0 })).toBe(5);
    expect(all.map(g => g.mode))
      .toEqual(['investigating', 'escorting', 'investigating', 'investigating', 'investigating', 'investigating']);
  });

  it('V4F: a cut leaves the chase, the escort and the monitors alone; a guard answering an alarm looks where it was made', async () => {
    const { guards } = await setup();
    const spot = { x: -28.5, z: -28.5 };
    const others = guards.getAgents();
    const [chaser, escort, monitor, alarmed] = others;
    parkOthers(guards);
    guards.setSightRange(16);
    Object.assign(chaser, { mode: 'pursuing' });
    Object.assign(escort, { mode: 'escorting' });
    Object.assign(monitor, { mode: 'monitoring' });
    Object.assign(alarmed, { mode: 'investigating' });
    // The power: the one at the monitors stays there too.
    guards.setSightRange(6);
    expect(guards.investigateAt(spot, 1)).toEqual([alarmed.id]);
    expect(others.map((g) => g.mode)).toEqual(['pursuing', 'escorting', 'monitoring', 'investigating']);
    expect(alarmed.lastKnownPlayerPos).toMatchObject(spot);
    // The cameras: he alone goes.
    expect(guards.sendMonitorTo(spot)).toBe(monitor.id);
    expect(others.map((g) => g.mode)).toEqual(['pursuing', 'escorting', 'investigating', 'investigating']);
    expect(monitor.lastKnownPlayerPos).toMatchObject(spot);
  });

  it('V4E: a guard answering the alarm pursues on sight', async () => {
    const { guards, guard } = await setupGraph(openGraph);
    parkOthers(guards);
    Object.assign(guard, { x: 0, z: 0, yaw: Math.PI });
    guards.raiseAlarm({ x: 0, z: 20 });
    guards.update(.05, eye(20), true);
    expect(guard.mode).toBe('investigating'); // still facing away
    for (let i = 0; i < 40 && guard.mode !== 'pursuing'; i++) guards.update(.05, eye(20), true);
    expect(guard.mode).toBe('pursuing');
  });

  it('the tail is free for investigateAt while a report has him investigating', async () => {
    const { guards } = await setup();
    guards.reset(1, { tail: true });
    const tail = guards.getAgents().find(g => g.id === TAIL_GUARD_ID)!;
    Object.assign(tail, { x: 0, z: -20 }); // away from the rest
    expect(guards.investigateAt(tail, 9)).not.toContain(TAIL_GUARD_ID);
    guards.alert({ x: 0, z: 5 });
    expect(tail.mode).toBe('investigating');
    expect(guards.investigateAt(tail, 1)).toEqual([TAIL_GUARD_ID]);
    // Afterwards he follows the player again.
    for (let i = 0; i < 200; i++) guards.update(.05, HIDDEN, false);
    expect(tail.mode).toBe('tailing');
  });

  it('a desk visit cut short by investigateAt frees the desk for the next visit', async () => {
    const { guards } = await setup();
    guards.setSecurityDesk({ x: 3, z: 25, yaw: 0 });
    let visitor;
    for (let t = 0; t < 60 && !visitor; t += .1) {
      guards.update(.1, eye(-50), false);
      visitor = guards.getAgents().find(g => g.mode === 'visiting');
    }
    expect(guards.investigateAt(visitor!, 1)).toEqual([visitor!.id]);
    expect(visitor!.mode).toBe('investigating');
    for (let t = 0; t < 15; t += .1) guards.update(.1, eye(-50), false);
    expect(guards.getAgents().some(g => g.mode === 'visiting' || g.mode === 'monitoring')).toBe(false);
    for (let t = 0; t < 40 && !guards.isMonitoring(); t += .1) guards.update(.1, eye(-50), false);
    expect(guards.isMonitoring()).toBe(true);
  });

  /** A wall-wide shut door at z = 3 that never opens, between the guard at the origin and whatever is past it. */
  async function shutDoor(nodes: { x: number; z: number; neighbors: number[] }[]) {
    const world = new InteractableManager();
    const door = new THREE.Mesh(new THREE.BoxGeometry(40, 3, .1));
    door.position.set(0, 1.5, 3);
    world.register('restroom_door', door);
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, world, vi.fn(), undefined,
      { canOpen: isGuardOpenableDoor, isOpen: () => false, open: () => {} }, () => 0);
    parkOthers(guards);
    const guard = guards.getAgents()[0];
    Object.assign(guard, { x: 0, z: 0 });
    return { guards, guard, world, route: vi.spyOn(guards as unknown as { route: (g: unknown) => unknown }, 'route') };
  }

  it('at a shut door, a goal that keeps moving gets a new route', async () => {
    const { guards, guard, world } = await shutDoor([
      { x: 0, z: 0, neighbors: [1] }, { x: 0, z: 6, neighbors: [0, 2] }, { x: 8, z: 6, neighbors: [1] },
    ]);
    // Hides the goal's end from the node past the door, but not from him.
    const screen = new THREE.Mesh(new THREE.BoxGeometry(.1, 3, 2.4));
    screen.position.set(4, 1.5, 8);
    world.registerOccluder(screen);
    guards.investigateAt({ x: 0, z: 8 }, 1);
    for (let i = 0; i < 32; i++) {
      guards.update(DT, HIDDEN, false);
      guard.lastKnownPlayerPos!.x += .25;
    }
    expect(guard.path[guard.path.length - 1]).toMatchObject({ x: 8, z: 6 });
  });

  it('at a shut door with no node past it, he does not plan every frame', async () => {
    const { guards, guard, route } = await shutDoor([{ x: 0, z: 0, neighbors: [1] }, { x: -4, z: 0, neighbors: [0] }]);
    guards.investigateAt({ x: 0, z: 8 }, 1);
    route.mockClear();
    for (let i = 0; i < 32; i++) guards.update(DT, HIDDEN, false);
    expect(guard.z).toBeGreaterThan(1.5); // straight at the door
    const plans = route.mock.calls.filter(([g]) => g === guard).length;
    expect(plans).toBeLessThanOrEqual(4);
  });

  /** An area of three points in the open, and a guard sent into it. */
  async function openArea(points = [
    { x: 0, z: 10, yaw: 1 }, { x: 2, z: 10, yaw: 2 }, { x: 4, z: 10, yaw: 3 },
  ]) {
    const made = await setupGraph(openGraph);
    parkOthers(made.guards);
    made.guards.setSearchAreas([{ id: 'west_restroom', bounds: [{ minX: -1, maxX: 5, minZ: 9, maxZ: 12 }], doorways: [], points }]);
    made.guards.investigateAt({ x: 1, z: 11 }, 1);
    return made;
  }

  it('an area search looks all round from each point in turn, turning smoothly', async () => {
    const { guards, guard } = await openArea();
    const looks: { at: number; turned: number; seconds: number }[] = [];
    let total = 0;
    for (let i = 0; i < 1000 && guard.mode === 'investigating'; i++) {
      const { x, z, yaw } = guard;
      const at = guard.areaSearch!.at;
      guards.update(DT, HIDDEN, false);
      if (guard.mode !== 'investigating') break;
      if (total || guard.z === 10) total += DT;
      if (guard.x !== x || guard.z !== z || guard.areaSearch!.at !== at) continue;
      if (looks[looks.length - 1]?.at !== at) looks.push({ at, turned: 0, seconds: 0 });
      const look = looks[looks.length - 1];
      // Briskly to the point's yaw, then slower round.
      const rate = guard.areaSearch!.faced && look.seconds > .5 ? GUARD_LOOK_TURN_RATE : GUARD_FACE_TURN_RATE;
      expect(Math.abs(guard.yaw - yaw)).toBeLessThan(rate * DT + 1e-9);
      expect(Math.abs(guard.yaw - yaw)).toBeGreaterThan(GUARD_LOOK_TURN_RATE * DT - 1e-9);
      look.turned += guard.yaw - yaw;
      look.seconds += DT;
    }
    expect(looks.slice(0, 3).map(l => l.at)).toEqual([0, 1, 2]);
    for (const { turned, seconds } of looks.slice(0, 3)) {
      // Always the one way, and with his 110 degree view the whole round.
      expect(Math.abs(turned) * 180 / Math.PI + 110).toBeGreaterThanOrEqual(360);
      expect(Math.abs(seconds - 2.2)).toBeLessThan(.1);
    }
    expect(Math.abs(total - 8.5)).toBeLessThan(.2);
    expect(guard.mode).toBe('patrolling');
  });

  it('turns by way of the point\'s yaw first, and the player slips by behind his back', async () => {
    const { guards, guard } = await openArea([{ x: 0, z: 10, yaw: Math.PI / 2 }]);
    for (let i = 0; i < 1000 && !guard.areaSearch!.begun; i++) guards.update(DT, HIDDEN, false);
    expect(guard.yaw).toBeGreaterThan(0); // he came along +Z and turns to +X
    const before = guard.yaw;
    // Always at his back, 4 m off: he is never noticed.
    for (let i = 0; i < 60; i++) {
      guards.update(DT, new THREE.Vector3(guard.x - Math.sin(guard.yaw) * 4, 1.65, guard.z - Math.cos(guard.yaw) * 4), true);
    }
    expect(guard.yaw).toBeGreaterThan(before + 3);
    expect(guard.mode).toBe('investigating');
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7])('notices a player standing still %i eighths round from a point', async eighth => {
    const { guards, guard } = await openArea([{ x: 0, z: 10, yaw: 1 }]);
    for (let i = 0; i < 1000 && !guard.areaSearch!.begun; i++) guards.update(DT, HIDDEN, false);
    const player = new THREE.Vector3(Math.sin(eighth * Math.PI / 4) * 5, 1.65, 10 + Math.cos(eighth * Math.PI / 4) * 5);
    let seconds = 0;
    while (guard.mode === 'investigating' && seconds < 6) {
      guards.update(DT, player, true);
      seconds += DT;
    }
    expect(guard.mode).toBe('pursuing');
    expect(seconds).toBeLessThan(2.2);
  });

  it('a wanted player in sight ends an area search at once', async () => {
    const { guards, guard } = await openArea();
    for (let i = 0; i < 80; i++) guards.update(DT, HIDDEN, false);
    expect(guard.areaSearch!.begun).toBe(true);
    guards.update(DT, new THREE.Vector3(guard.x + Math.sin(guard.yaw) * 5, 1.65, guard.z + Math.cos(guard.yaw) * 5), true);
    expect(guard.mode).toBe('pursuing');
    expect(guard.areaSearch).toBeNull();
  });

  describe('in the real arcade', () => {
    const LONG = 120_000;
    const westRestroom = followAreas().find(a => a.id === 'west_restroom')!;

    it('follows into the restroom, never into a stall', async () => {
      const { guard, opened, step, search } = await guardArcade({ x: -25, z: -10.5 });
      Object.assign(guard, { yaw: -Math.PI / 2 });
      // Seen running -X up to the door, then hidden in a closed stall.
      for (let i = 0; i < 16; i++) step(new THREE.Vector3(-30.4 + (15 - i) * .1, 1.65, -10.5), true);
      expect(guard.mode).toBe('pursuing');
      step(HIDDEN, true);
      expect(guard.lastKnownPlayerPos).toMatchObject({ x: -32.2, z: -10.5 });
      const { looked, seconds } = search(westRestroom.points);
      expect(looked.slice(0, 4).sort()).toEqual([0, 1, 2, 3]);
      expect(looked[0]).toBe(0);
      expect(Math.abs(seconds - 11.65)).toBeLessThanOrEqual(.2);
      expect(guard.mode).toBe('patrolling');
      expect(new Set(opened)).toEqual(new Set(['restroom_door']));
    }, LONG);

    it.each([
      ['maintenance_room', { x: -7.2, z: -19 }, { x: -7.2, z: -22 }, { x: 0, z: -1 }, 'closet_door'],
      ['employee_restroom', { x: -12.65, z: -24.6 }, { x: -15.3, z: -27.6 }, { x: 0, z: -1 }, 'employee_restroom_door'],
    ] as const)('follows into the %s and comes out again', async (id, start, seen, heading, door) => {
      const { guards, guard, opened, step, search } = await guardArcade(start);
      const { points } = followAreas().find(a => a.id === id)!;
      expect(guards.investigateAt(seen, 1, heading)).toEqual([guard.id]);
      expect(guard.lastKnownPlayerPos).toMatchObject({ x: points[0].x, z: points[0].z });
      const { looked, seconds } = search(points);
      // Every point, the one behind the open leaf too.
      expect(new Set(looked).size).toBe(points.length);
      // The restroom's door was shut on the player seen making for it, so he searches the room before it too,
      // some 1.5 s' walk away.
      const both = id === 'employee_restroom';
      const expected = areaSearchSeconds(points.length) + (both ? areaSearchSeconds(3) + 1.5 : 0);
      expect(Math.abs(seconds - expected)).toBeLessThanOrEqual(both ? .5 : .2);
      expect(opened).toContain(door);
      expect(opened.some(d => d.includes('stall'))).toBe(false);
      let out = false;
      for (let i = 0; i < 20 / DT && !out; i++) {
        step(HIDDEN, true);
        out = guard.z > -22;
      }
      expect(out).toBe(true);
    }, LONG);

    it('with the maintenance door held open he sees the far corner round the leaf, and gets back out', async () => {
      const { guards, guard, step, search } = await guardArcade({ x: -7.2, z: -19 });
      const holders = [{ x: -7.2, z: -22.6 }];
      const { points } = followAreas().find(a => a.id === 'maintenance_room')!;
      guards.investigateAt({ x: -7.2, z: -24.5 }, 1);
      expect(search(points, holders).looked).toEqual([0, 2, 1, 2]);
      // Left in the corner no nav node can see, he still finds his way.
      Object.assign(guard, { x: points[1].x, z: points[1].z });
      let out = false;
      for (let i = 0; i < 20 / DT && !out; i++) {
        step(HIDDEN, true, holders);
        out = guard.z > -22;
      }
      expect(out).toBe(true);
    }, LONG);

    it('V4E: follows into the security room, and comes out again', async () => {
      const { guards, guard, opened, step, search, world } = await guardArcade({ x: 6, z: -17.5 });
      const { points } = followAreas().find(a => a.id === 'security_room')!;
      guards.investigateAt({ x: 12.2, z: -17.5 }, 1, { x: 1, z: 0 });
      const { looked, seconds } = search(points);
      expect(looked.slice(0, 2)).toEqual([0, 1]);
      expect(Math.abs(seconds - 6)).toBeLessThanOrEqual(.2);
      expect(opened).toContain('security_door');
      expect(guard.mode).toBe('patrolling');
      let shut = false;
      for (let i = 0; i < 20 / DT && !shut; i++) {
        step(HIDDEN, true);
        shut = !isInSecurityRoom(guard) && !world.isDoorOpen('security_door');
      }
      expect(shut).toBe(true);
    }, LONG);
  });
});
