import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CROWD_BODY_RADIUS_M, GAP_DOOR_SKIP_M, ONE_PERSON_GAP_M, type StaticObstacleGrid } from '../../src/world/crowd';
import { floorOf, type XZ } from '../../src/world/floors';
import type { AssetRegistry } from '../../src/world/assets';
import { InteractableManager } from '../../src/world/interactables';
import { DELUXE_MACHINE, VENDING_MACHINES } from '../../src/world/jobSpots';
import { planRoute } from '../../src/world/navPlan';
import { createCustomerNpcState, findWaypointIndexPath, stepNpcAgent } from '../../src/world/npcs';
import { PLAYER_RADIUS_M } from '../../src/world/physics';
import { DINER_BENCHES, DINER_TABLES, PLAYER_SEATS } from '../../src/world/playerSeats';
import { createCustomerNavigationGraph, createGuardNavigationGraph, isGuardOpenableDoor } from '../../src/world/scene';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { VAULT_LOBBY_FRONT } from '../../src/world/vaultLayout';
import { walker } from './basementWalk';
import { buildArcade, buildWorld } from './buildArcade';
import { floorWalk } from './floorWalk';
import { guardArcade, leaveOne, startAgain } from './guardArcade';
import { createMock2dDocument } from './mock2d';

const gap = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const inCourt = ({ x, z, floor }: XZ) => (floor ?? 0) === 0 && x > 17 && x < 29 && Math.abs(z) < 17;
const SEATS = PLAYER_SEATS.filter(({ id }) => id.startsWith('diner_bench_'));
const [WEST_X, EAST_X] = [Math.min(...DINER_TABLES.map(({ x }) => x)), Math.max(...DINER_TABLES.map(({ x }) => x))];
const MIDDLE_X = (WEST_X + EAST_X) / 2;
/** Before the counter's middle and its two ends. */
const COUNTER: readonly XZ[] = [20.8, 23, 25.2].map((x) => ({ x, z: -15 }));
const DISPENSERS: readonly XZ[] = [...VENDING_MACHINES, DELUXE_MACHINE].map(({ stand }) => stand);
const RESTROOM_FRONT: XZ = { x: 27.6, z: -12 };
const GOALS: readonly XZ[] = [...DISPENSERS, ...COUNTER, RESTROOM_FRONT, VAULT_LOBBY_FRONT, { x: 15, z: 0 }];
/** Inside both east doors. */
const BEHIND_DOORS: readonly XZ[] = [{ x: 30.2, z: -12 }, { x: 30.4, z: -2 }];

/** The casino's aisles and stairs, as they were while they were still copied from the food court. `joins` counts from the first. */
const CASINO_ROUTES: readonly { x: number; z: number; floor?: 1; joins: readonly number[] }[] = [
  { x: 20.95, z: 0, floor: 1, joins: [1, 3, 5] },
  { x: 20.95, z: -12.5, floor: 1, joins: [0, 2, 11] },
  { x: 26, z: -12.5, floor: 1, joins: [1, 3] },
  { x: 26, z: 0, floor: 1, joins: [0, 2, 4] },
  { x: 26, z: 6.6, floor: 1, joins: [3, 5, 7] },
  { x: 20.6, z: 6.6, floor: 1, joins: [0, 4, 6] },
  { x: 20.6, z: 11.5, floor: 1, joins: [5, 7, 15] },
  { x: 26, z: 11.5, floor: 1, joins: [4, 6] },
  ...[-1, 1].flatMap((side, i) => [
    { x: 14.9, z: 2.5 * side, joins: [9 + 4 * i] }, // and the corridor's own node
    { x: 14.9, z: 7.75 * side, floor: 1 as const, joins: [8 + 4 * i, 10 + 4 * i] },
    { x: 14.9, z: 14 * side, floor: 1 as const, joins: [9 + 4 * i, 11 + 4 * i] },
    { x: 18, z: 12.6 * side, floor: 1 as const, joins: [10 + 4 * i, side < 0 ? 1 : 6] },
  ]),
];

describe('the casino upstairs keeps its own ways', () => {
  it.each([
    ['customers', createCustomerNavigationGraph, 67], ['guards', createGuardNavigationGraph, 129],
  ] as const)('the nodes of the %s there are pinned', (_, graph, first) => {
    const nodes = graph();
    CASINO_ROUTES.forEach(({ joins, ...at }, i) => {
      const corridor = i === 8 || i === 12 ? [23] : [];
      expect(nodes[first + i], `node ${first + i}`).toMatchObject({ ...at, neighbors: [...corridor, ...joins.map((j) => first + j)] });
      expect(nodes[first + i].floor, `node ${first + i}`).toBe(at.floor);
    });
    expect(nodes.filter(({ floor }) => floor === 1)).toHaveLength(14);
  });
});

describe('the food court and its two rows of booths (V9)', () => {
  let arcade: Awaited<ReturnType<typeof buildWorld>>;
  let floor: StaticObstacleGrid;
  const openDoors = (built: { doors: Map<string, { pivot: THREE.Object3D; openAngle: number }> }) => {
    for (const { pivot, openAngle } of built.doors.values()) {
      pivot.rotation.y = openAngle;
      pivot.updateMatrixWorld(true);
    }
  };
  beforeAll(async () => {
    const mock = createMock2dDocument();
    arcade = await buildWorld();
    mock.restore();
    vi.unstubAllGlobals();
    floor = arcade.world.getStaticFloor();
  });

  it('has eight tables and sixteen benches in two rows, for 32 people', () => {
    expect(DINER_TABLES).toHaveLength(8);
    expect(DINER_BENCHES.map(({ name }) => name)).toEqual(Array.from({ length: 16 }, (_, i) => `diner_bench_${i}`));
    expect(SEATS.map(({ id }) => id)).toEqual(Array.from({ length: 32 }, (_, i) => `diner_bench_${i >> 1}_seat_${i % 2}`));
    // The old row, with its ids, is the West one. Its partner stands across the aisle from it.
    const rows = [DINER_TABLES.slice(0, 4), DINER_TABLES.slice(4)];
    for (const [i, row] of rows.entries()) {
      expect(row.map(({ z }) => z)).toEqual([-9.1, -4.6, 4.6, 9.1]);
      expect(new Set(row.map(({ x }) => x))).toEqual(new Set([[WEST_X, EAST_X][i]]));
    }
    expect(WEST_X).toBeLessThan(23.4);
    expect(EAST_X).toBeGreaterThan(23.4);
    for (const { x, z } of DINER_TABLES) {
      const tops = arcade.staticBoxes.filter((b) => b.x === x && b.z === z && Math.abs(b.y - 0.76) < 1e-6);
      expect(tops, `${x}, ${z}`).toHaveLength(1);
    }
  });

  it('draws the second row in the same baked trim: only its table tops and vinyl are more', () => {
    const court = arcade.scene.getObjectByName('food_court')!;
    let draws = 0;
    court.traverse((o) => { if (o instanceof THREE.Mesh) draws++; });
    const one = (name: RegExp) => { const found: THREE.Object3D[] = []; court.traverse((o) => { if (name.test(o.name)) found.push(o); }); return found; };
    expect(one(/^diner_table$/)).toHaveLength(8);
    for (const bench of one(/^diner_bench_/)) expect(bench.children).toHaveLength(1);
    // 38 with one row: what it costs is the four table tops.
    expect(draws).toBe(42);
  });

  it('two can pass on every aisle and crossing at any angle, and nobody waits his turn on one', () => {
    const graphs = [createCustomerNavigationGraph(), createGuardNavigationGraph()];
    const edges: [XZ, XZ][] = graphs.flatMap((nodes) => nodes.flatMap((a, i) =>
      a.neighbors.filter((j) => j > i && inCourt(a) && inCourt(nodes[j])).map((j): [XZ, XZ] => [a, nodes[j]])));
    const ends = { minZ: -14, maxZ: 14 };
    for (const x of [19.25, MIDDLE_X, 27.2]) edges.push([{ x, z: ends.minZ }, { x, z: ends.maxZ }]);
    for (const z of [-6.85, 0, 6.6]) edges.push([{ x: 18.9, z }, { x: 28.1, z }]);
    edges.push([{ x: 15, z: 0 }, { x: 28, z: 0 }]);
    const doorways = [{ x: 29.17, z: -12 }, { x: 29.17, z: -2 }];
    for (const [from, to] of edges) {
      const steps = Math.ceil(gap(from, to) / 0.1);
      for (let i = 0; i <= steps; i++) {
        const [x, z] = [from.x + ((to.x - from.x) * i) / steps, from.z + ((to.z - from.z) * i) / steps];
        expect(floor.blockedDisc(x, z, CROWD_BODY_RADIUS_M), `${x}, ${z}`).toBe(false);
        if (doorways.some((door) => gap(door, { x, z }) < GAP_DOOR_SKIP_M)) continue;
        for (let turned = 0; turned < 180; turned += 5) {
          const angle = THREE.MathUtils.degToRad(turned);
          const wide = floor.clearWidth(x, z, Math.cos(angle), Math.sin(angle), ONE_PERSON_GAP_M);
          if (wide < ONE_PERSON_GAP_M) expect.fail(`${wide} m at ${x.toFixed(2)}, ${z.toFixed(2)}, ${turned} degrees`);
        }
      }
    }
    expect(arcade.world.getChokepoints().filter(inCourt)).toEqual([]);
  });

  it('every seat has a way out of its own, and all 32 can get up at once', () => {
    const ways = SEATS.map(({ stand }) => stand[0]);
    ways.forEach((a, i) => {
      expect(floor.blockedDisc(a.x, a.z, PLAYER_RADIUS_M), SEATS[i].id).toBe(false);
      for (const b of ways.slice(i + 1)) expect(gap(a, b), `${SEATS[i].id}: ${a.x}, ${a.z} and ${b.x}, ${b.z}`).toBeGreaterThanOrEqual(0.7);
    });
    const reached = floorWalk(floor).reachableFrom([{ x: 15, z: 0 }]);
    for (const at of [...ways, ...GOALS]) expect(reached(at), `${at.x}, ${at.z}`).toBe(true);
  });

  it('from every way up there is a route to each dispenser, the counter and through both east doors', () => {
    openDoors(arcade);
    const nodes = createGuardNavigationGraph();
    for (const { id, stand } of SEATS) for (const from of stand) for (const to of [...GOALS, ...BEHIND_DOORS]) {
      const label = `${id} to ${to.x}, ${to.z}`;
      const route = planRoute(nodes, from, to, (a, b) => arcade.interactables.canWalk(a, b));
      expect(route, label).not.toBeNull();
      // No way round by the corridor and back.
      const metres = [from, ...route!].reduce((sum, p, i, all) => (i ? sum + gap(all[i - 1], p) : 0), 0);
      expect(metres, label).toBeLessThan(gap(from, to) + 11);
    }
  });

  it('the player walks those routes with his own body, both east doors open', async () => {
    const mock = createMock2dDocument();
    const built = await buildArcade();
    mock.restore();
    openDoors(built);
    const nodes = createGuardNavigationGraph();
    const body = await walker(built);
    for (const id of ['casino_restroom_door', 'vault_lobby_door']) body.setDoorCollider(built.doors.get(id), false);
    try {
      // One seat of every table and side, each to other goals.
      const goals = [...GOALS, ...BEHIND_DOORS];
      SEATS.forEach(({ id, stand }, i) => {
        for (const to of [goals[i % goals.length], goals[(i + 5) % goals.length]]) {
          const route = planRoute(nodes, stand[0], to, (a, b) => built.interactables.canWalk(a, b))!;
          body.put(stand[0]);
          expect(body.walk(route, 1 / 60), `${id} to ${to.x}, ${to.z}`).toBeNull();
        }
      });
      // The middle aisle from end to end, and the crossings.
      body.put({ x: MIDDLE_X, z: -14 });
      expect(body.walk([{ x: MIDDLE_X, z: 14 }, { x: MIDDLE_X, z: 6.6 }, { x: 28, z: 6.6 }, { x: 18.9, z: 6.6 },
        { x: 19.25, z: -6.85 }, { x: 28, z: -6.85 }], 1 / 60)).toBeNull();
    } finally {
      body.physics.dispose();
    }
  });

  it('customers cross it in both directions and never touch a booth', () => {
    openDoors(arcade);
    const nodes = createCustomerNavigationGraph();
    const stops = nodes.flatMap((n, i) => (inCourt(n) ? [i] : []));
    for (const from of stops) for (const to of stops) {
      if (from === to) continue;
      const npc = createCustomerNpcState('c', nodes[from].x, nodes[from].z);
      const way = findWaypointIndexPath(nodes, from, to)!;
      for (const i of way) {
        npc.targetX = nodes[i].x;
        npc.targetZ = nodes[i].z;
        npc.path = [];
        for (let t = 0; t < 400 && gap(npc, nodes[i]) > 0.25; t++) {
          stepNpcAgent(npc, 0.05, nodes, [], null, undefined, () => 0.99);
          expect(floor.blockedDisc(npc.x, npc.z, CROWD_BODY_RADIUS_M), `${from} to ${to} at ${npc.x}, ${npc.z}`).toBe(false);
        }
      }
    }
  });

  it('from anywhere on its aisles the nearest node is in sight, so nobody sets out through a booth', () => {
    const nodes = createCustomerNavigationGraph().filter((n) => !n.zone && inCourt(n));
    const behind: string[] = [];
    // Not from behind the bin on the West wall or the jukebox on the East one, which stand off the aisles.
    for (let x = 18.6; x <= 28.2; x += 0.2) for (let z = -16.5; z <= 15.3; z += 0.2) {
      if (floor.blockedDisc(x, z, 0.5)) continue;
      const nearest = nodes.reduce((best, n) => (gap(n, { x, z }) < gap(best, { x, z }) ? n : best));
      if (!arcade.interactables.canWalk({ x, z }, nearest)) behind.push(`${x.toFixed(1)}, ${z.toFixed(1)} to ${nearest.x}, ${nearest.z}`);
    }
    expect(behind).toEqual([]);
  });

  it('a guard catches the player in the middle aisle, on a crossing, in a seat and at the counter', async () => {
    const chase = await guardArcade({ x: 15, z: 0 });
    const { guards, guard, interactables, caught, step, nodes } = chase;
    const spots: XZ[] = [{ x: MIDDLE_X, z: -9 }, { x: MIDDLE_X, z: -4.6 }, { x: MIDDLE_X, z: 9 }, { x: WEST_X, z: -6.85 }, { x: EAST_X, z: 6.6 },
      { x: 27.2, z: 9 }, COUNTER[1], DELUXE_MACHINE.stand, SEATS[1].stand[0], SEATS[30].stand[0], { x: SEATS[9].x, z: SEATS[9].z }];
    for (const at of spots) for (const from of [{ x: 15, z: 0 }, RESTROOM_FRONT, { x: 19.25, z: 11.5 }]) {
      const label = `${at.x}, ${at.z} from ${from.x}, ${from.z}`;
      startAgain(chase, from, Math.PI / 2);
      if (!SEATS.some((seat) => gap(seat, at) < 1e-6)) {
        expect(planRoute(nodes, from, at, (a, b) => interactables.canWalk(a, b, isGuardOpenableDoor)), label).not.toBeNull();
        expect(guards.pathDistance(from, at), label).toBeLessThan(30);
      }
      Object.assign(guard, { mode: 'pursuing', lastKnownPlayerPos: at });
      const eye = new THREE.Vector3(at.x, 1.65, at.z);
      for (let t = 0; t < 14 * 32 && !caught.mock.calls.length; t++) step(eye, true);
      expect(caught, label).toHaveBeenCalled();
    }
  }, 60_000);
});

describe('the nodes that are only a way through (V9)', () => {
  it('come last, so every other node keeps its number, and no walk between the others changes', () => {
    for (const [graph, first] of [[createCustomerNavigationGraph(), 85], [createGuardNavigationGraph(), 145]] as const) {
      const own = graph.flatMap((n, i) => (n.passing ? [i] : []));
      expect(own).toEqual(Array.from({ length: graph.length - first }, (_, i) => first + i));
      expect(own.length).toBeGreaterThan(0);
      const without = graph.slice(0, first).map((n) => ({ ...n, neighbors: n.neighbors.filter((j) => j < first) }));
      for (let i = 0; i < first; i++) for (let j = 0; j < first; j++) {
        expect(findWaypointIndexPath(graph, i, j), `${i} to ${j}`).toEqual(findWaypointIndexPath(without, i, j));
      }
    }
  });

  it('a customer never strolls to one', () => {
    const nodes = createCustomerNavigationGraph();
    const ends = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const npc = createCustomerNpcState('c', nodes[24].x, nodes[24].z);
      npc.activity = 'lounging';
      npc.stateTimer = 0;
      stepNpcAgent(npc, 0.01, nodes, [], null, undefined, () => (k + 0.5) / 400);
      const last = npc.path[npc.path.length - 1] ?? { x: npc.targetX, z: npc.targetZ };
      ends.add(`${last.x}, ${last.z}, ${floorOf(last)}`);
    }
    expect(ends.size).toBeGreaterThan(40);
    for (const { x, z } of nodes.filter((n) => n.passing)) expect(ends.has(`${x}, ${z}, 0`), `${x}, ${z}`).toBe(false);
  });

  it('every casino aisle still shares its patrol stop with the food court node below', () => {
    const nodes = createGuardNavigationGraph();
    expect(nodes.slice(129, 137).map(({ over }) => over)).toEqual([24, 28, 29, 30, 31, 32, 33, 34]);
    expect(nodes.filter(({ over }) => over !== undefined)).toHaveLength(8);
  });

  it('the same draw sends a patrolling guard to the same node as before the second row', async () => {
    const now = createGuardNavigationGraph();
    // As it was: the food court's nodes right under the casino's, sharing a stop by their place, and no middle aisle.
    const before = now.slice(0, 145).map(({ passing: _, over: __, ...n }) => ({ ...n, neighbors: n.neighbors.filter((j) => j < 145) }));
    for (const { x, z, over } of now.slice(129, 137)) Object.assign(before[over!], { x, z });
    const DRAWS = 180;
    const ends = async (graph: typeof now, start: number) => {
      let draw = 0;
      const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
      const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, graph, new InteractableManager(), vi.fn(), undefined, undefined, () => draw);
      leaveOne(guards);
      const [guard] = guards.getAgents() as unknown as { x: number; z: number; path: XZ[] }[];
      const found: number[] = [];
      for (let k = 0; k < DRAWS; k++) {
        draw = (k + 0.5) / DRAWS;
        Object.assign(guard, { x: graph[start].x, z: graph[start].z, floor: 0, path: [], pathGoal: null });
        guards.update(0.001, new THREE.Vector3(1000, 1.65, 1000), false);
        const end = guard.path[guard.path.length - 1];
        found.push(graph.findIndex((n) => gap(n, end) < 1e-6 && floorOf(n) === floorOf(end)));
      }
      guards.dispose();
      return found;
    };
    for (const start of [9, 31]) {
      const found = await ends(now, start);
      expect(found, `from ${start}`).toEqual(await ends(before, start));
      expect(new Set(found).size).toBeGreaterThan(40);
      expect(found.some((i) => now[i].floor === 1) && found.some((i) => now.some(({ over }) => over === i))).toBe(true);
    }
  });
});
