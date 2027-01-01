import { describe, expect, it } from 'vitest';
import { workerRouteFilter } from '../../src/world/workers';
import { floorOf, placeOf } from '../../src/world/floors';
import type { XZ } from '../../src/world/crowd';
import { doorSpec, mayOpen } from '../../src/world/doorRegistry';
import type { DoorInteractableId } from '../../src/world/interactables';
import { SPILL_SPOTS, VENDING_MACHINES } from '../../src/world/jobSpots';
import { MAINTENANCE_DISPOSAL, MAINTENANCE_REST_SPOTS } from '../../src/world/maintenanceCloset';
import { planRoute, routeLength } from '../../src/world/navPlan';
import navPlanSource from '../../src/world/navPlan.ts?raw';
import type { WaypointXZ } from '../../src/world/npcs';
import { createWorkerNavigationGraph } from '../../src/world/scene';
import { DRINKS_FRIDGE } from '../../src/world/storageLayout';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';

/** A wall along x = 0 from z = -5 to `end`. */
const wallTo = (end: number) => (a: XZ, b: XZ): boolean => {
  if ((a.x < 0) === (b.x < 0)) return true;
  const t = a.x / (a.x - b.x);
  const z = a.z + (b.z - a.z) * t;
  return z < -5 || z > end;
};
/** Links node i to the nodes listed. */
const graphOf = (nodes: readonly [x: number, z: number, neighbors: number[]][]): WaypointXZ[] =>
  nodes.map(([x, z, neighbors]) => ({ x, z, neighbors }));

const WEST = { x: -2, z: 0 };
const EAST = { x: 2, z: 0 };

describe('planRoute', () => {
  it('planRoute walks the graph around a wall and returns null when sealed off', () => {
    // North of the wall past z = -5 is the short way round; south past z = 9 the long one.
    const graph = graphOf([[-2, -6, [1]], [2, -6, [0]], [-2, 10, [3]], [2, 10, [2]]]);
    const route = planRoute(graph, WEST, EAST, wallTo(9));
    expect(route).toEqual([{ x: -2, z: -6 }, { x: 2, z: -6 }, EAST]);
    expect(routeLength(WEST, route!)).toBeCloseTo(16, 9);
    expect(planRoute(graph, WEST, EAST, (a, b) => (a.x < 0) === (b.x < 0))).toBeNull();
    expect(planRoute([], WEST, EAST, wallTo(9))).toBeNull();
  });

  it('a direct walk is just the target, copied, for one check', () => {
    let checks = 0;
    const to = { x: 1, z: 7 };
    const route = planRoute(graphOf([[0, 0, []]]), WEST, to, () => ++checks > 0)!;
    expect(route).toEqual([to]);
    expect(route[0]).not.toBe(to);
    expect(checks).toBe(1);
    expect(planRoute([], WEST, WEST, () => false)).toEqual([WEST]);
  });

  it('takes the shortest way, not the one with the fewest nodes', () => {
    // 0 -> 1 -> 4 swings far out; 0 -> 2 -> 3 -> 4 stays near.
    const graph = graphOf([[0, 0, [1, 2]], [10, 20, [0, 4]], [3, 1, [0, 3]], [6, 1, [2, 4]], [9, 0, [1, 3]]]);
    const linked = (a: XZ, b: XZ) => {
      const at = (p: XZ) => graph.findIndex((n) => n.x === p.x && n.z === p.z);
      if (at(a) >= 0 && at(b) >= 0) return graph[at(a)].neighbors!.includes(at(b));
      return Math.hypot(a.x - b.x, a.z - b.z) <= 1;
    };
    expect(planRoute(graph, { x: -1, z: 0 }, { x: 10, z: 0 }, linked)).toEqual([
      { x: 0, z: 0 }, { x: 3, z: 1 }, { x: 6, z: 1 }, { x: 9, z: 0 }, { x: 10, z: 0 },
    ]);
  });

  it('has no leg of no length when an end stands on a node', () => {
    const graph = graphOf([[-2, 0, [1]], [-2, -6, [0, 2]], [2, -6, [1, 3]], [2, 0, [2]]]);
    expect(planRoute(graph, WEST, EAST, wallTo(9))).toEqual([{ x: -2, z: -6 }, { x: 2, z: -6 }, EAST]);
  });

  it('a target no node sees costs one check a node', () => {
    const graph = graphOf(Array.from({ length: 60 }, (_, i): [number, number, number[]] => [i, 0, [i - 1, i + 1].filter((j) => j >= 0 && j < 60)]));
    let checks = 0;
    const sealed = { x: 30, z: 50 };
    expect(planRoute(graph, WEST, sealed, (a, b) => { checks++; return a.z === b.z; })).toBeNull();
    expect(checks).toBeLessThanOrEqual(61);
  });

  it('a target only nodes out of reach see costs at most one check an end and one a link', () => {
    // Two rows of 30: he can walk the near one, only the far one sees the target, and no link crosses.
    const row = (z: number, first: number) => Array.from({ length: 30 }, (_, i): [number, number, number[]] =>
      [i, z, [first + i - 1, first + i + 1, (first + i + 30) % 60].filter((j) => j >= 0 && j < 60)]);
    const graph = graphOf([...row(0, 0), ...row(10, 30)]);
    const links = graph.reduce((n, { neighbors }) => n + neighbors!.length, 0);
    let checks = 0;
    const sameSide = (a: XZ, b: XZ) => { checks++; return (a.z < 5) === (b.z < 5); };
    expect(planRoute(graph, { x: 3, z: 1 }, { x: 20, z: 11 }, sameSide)).toBeNull();
    expect(checks).toBeLessThanOrEqual(1 + 2 * graph.length + links);
    // Shut in where he sees no node at all.
    checks = 0;
    const shutIn = (a: XZ, b: XZ) => { checks++; return a.z > -5 && b.z > -5; };
    expect(planRoute(graph, { x: 3, z: -9 }, { x: 20, z: 11 }, shutIn)).toBeNull();
    expect(checks).toBeLessThanOrEqual(2 + graph.length);
  });

  it('imports no three and no rapier', () => {
    expect(navPlanSource).not.toMatch(/^import (?!type\b)(?!.* from '\.\/floors';)/m);
  });
});

it('routes between a worker\'s places in the real arcade stay walkable and cheap to plan', async () => {
  const mock = createMock2dDocument();
  try {
    const { interactables, populated } = await buildArcade();
    const graph = createWorkerNavigationGraph();
    const opens = (id: DoorInteractableId) => mayOpen('worker', doorSpec(id)?.access ?? 'stall');
    let checks = 0;
    // As his own planner has it, no leg between two places upstairs goes by the basement (V7), and none is looked at.
    // To and from the drinks fridge down there he has to.
    let allowed: (p: XZ) => boolean;
    const canWalk = (a: XZ, b: XZ) => {
      if (!allowed(a) || !allowed(b)) return false;
      checks++;
      return interactables.canWalk(a, b, opens);
    };
    const places: XZ[] = [
      MAINTENANCE_REST_SPOTS[0].approach, DRINKS_FRIDGE.stand, MAINTENANCE_DISPOSAL.stand,
      ...SPILL_SPOTS, ...VENDING_MACHINES.map((m) => m.stand),
      ...populated.cabinetAnchors.filter((_, i) => i % 6 === 0).map(({ position: { x, z } }) => ({ x, z })),
    ].map((p) => placeOf(p));
    let most = 0;
    let mostByStairs = 0;
    let total = 0;
    let plans = 0;
    for (const from of places) {
      for (const to of places) {
        checks = 0;
        allowed = workerRouteFilter(from, to);
        const stairs = floorOf(from) !== floorOf(to);
        const route = planRoute(graph, from, to, canWalk);
        if (stairs) mostByStairs = Math.max(mostByStairs, checks);
        else {
          most = Math.max(most, checks);
          total += checks;
          plans++;
        }
        expect(route, `${from.x},${from.z} -> ${to.x},${to.z}`).not.toBeNull();
        expect(route!.at(-1)).toEqual(to);
        let at = from;
        for (const p of route!) {
          expect(interactables.canWalk(at, p, opens)).toBe(true);
          at = p;
        }
      }
    }
    // The longest are between the West and the casino restrooms, at either end of the arcade. The casino's
    // only entrance is at z 0, so the way to its restroom doubles back North (V5C) and more nodes look promising;
    // and since V7 the staff hallway leads through to the West wing, which is one more way to look at.
    // The food court's middle aisle is one more again (V9): 170 in place of 158 at the most, and 41.5 in place of 38.3 on average.
    expect(most).toBeLessThanOrEqual(170);
    expect(total / plans).toBeLessThanOrEqual(42);
    // One plan for each restocking.
    expect(mostByStairs).toBeLessThanOrEqual(200);

    // Shut in the maintenance room by a door he can't pass: nodes see every place, he can't reach them.
    const shutIn = (a: XZ, b: XZ) => { checks++; return interactables.canWalk(a, b); };
    let mostCutOff = 0;
    for (const to of places.slice(3)) {
      checks = 0;
      expect(planRoute(graph, places[0], to, shutIn), `${to.x},${to.z}`).toBeNull();
      mostCutOff = Math.max(mostCutOff, checks);
    }
    expect(mostCutOff).toBeLessThanOrEqual(100);
  } finally {
    mock.restore();
  }
});
