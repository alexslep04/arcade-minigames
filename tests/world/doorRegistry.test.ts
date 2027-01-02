import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STAFF_AREAS } from '../../src/reporters';
import { BODY_MAX_Y } from '../../src/world/crowd';
import {
  AREA_SPECS,
  DOOR_SPECS,
  areaAt,
  areaDoorways,
  areaSpec,
  doorChokepoints,
  doorSpec,
  followAreas,
  isInStaffArea,
  mayOpen,
  type DoorAccess,
} from '../../src/world/doorRegistry';
import { EMPLOYEE_RESTROOM_BOUNDS } from '../../src/world/employeeRestroom';
import { EMPLOYEE_ROOM_BOUNDS } from '../../src/world/employeeRoom';
import {
  CORRIDOR_SEARCH_POINTS,
  ELECTRICAL_ROOM_BOUNDS,
} from '../../src/world/basementLayout';
import { planRoute } from '../../src/world/navPlan';
import { SOUTH_STAIRS, distanceOnFloor, floorOf, groundY, placeOfFeet, sameFloor, type XZ } from '../../src/world/floors';
import { isOuterDoorId, type DoorInteractableId } from '../../src/world/interactables';
import { SPILL_SPOTS, TRASH_BINS, VENDING_MACHINES } from '../../src/world/jobSpots';
import {
  MAINTENANCE_DISPOSAL,
  MAINTENANCE_REST_SPOTS,
  MAINTENANCE_ROOM_BOUNDS,
} from '../../src/world/maintenanceCloset';
import { SECURITY_ROOM_BOUNDS } from '../../src/world/securityRoom';
import { MANAGER_OFFICE_BOUNDS, STAFF_WING_CORRIDOR, WING_PASSAGE_BOUNDS } from '../../src/world/staffWingLayout';
import { CAGE_SEARCH_POINTS, DRINKS_FRIDGE, STORAGE_SEARCH_POINTS } from '../../src/world/storageLayout';
import {
  createGuardNavigationGraph,
  createWorkerNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { VAULT_DOORWAY_BOUNDS, VAULT_HALLWAY, VAULT_PASSAGE, VAULT_ROOM_BOUNDS } from '../../src/world/vaultLayout';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument } from './mock2d';
import { walkGap } from './walkClearance';

type Arcade = Awaited<ReturnType<typeof buildArcade>>;
type Point = { x: number; z: number };

const FAR = { x: 0, z: 0 };
const NON_STALL = [
  'restroom_door', 'south_restroom_door', 'casino_restroom_door', 'closet_door', 'employee_door', 'security_door',
  'employee_restroom_door', 'staff_wing_door', 'office_door', 'electrical_door',
  'vault_lobby_door', 'vault_door', 'south_stairs_door',
  'staff_wing_west_door', 'west_stairs_door', 'electrical_storage_door', 'fire_exit_door',
  'break_room_wing_door', 'prize_cage_door', 'prize_cage_west_door',
];
const workerOpens = (id: DoorInteractableId) => mayOpen('worker', doorSpec(id)?.access ?? 'stall');

async function withArcade(run: (arcade: Arcade) => void | Promise<void>): Promise<void> {
  const mock = createMock2dDocument();
  try {
    await run(await buildArcade());
  } finally {
    mock.restore();
  }
}

/** Every solid a body can walk into, the doors' closed leaves left out. */
function solids({ doors, staticBoxes }: Arcade): StaticBox[] {
  const leaves = new Set([...doors.values()].map((door) => door.collider.id - 1));
  return staticBoxes.filter((s, i) => !leaves.has(i) && s.y + s.hy > 0.1 && s.y - s.hy < BODY_MAX_Y);
}

/** Swings every non-stall door fully open or shut. */
function swingDoors({ doors }: Arcade, open: boolean): void {
  for (const id of NON_STALL) {
    const door = doors.get(id);
    door.pivot.rotation.y = open ? door.openAngle : door.closedAngle;
    door.pivot.updateMatrixWorld(true);
  }
}

function openLeaf({ doors }: Arcade, id: string): StaticBox {
  const box = new THREE.Box3().setFromObject(doors.get(id).pivot.getObjectByName('door_leaf'));
  const c = box.getCenter(new THREE.Vector3());
  const h = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  return { x: c.x, y: c.y, z: c.z, hx: h.x, hy: h.y, hz: h.z };
}

describe('door registry (V4D)', () => {
  it('who opens what', () => {
    const table: [DoorAccess, boolean, boolean, boolean][] = [
      // access, customer, worker, guard
      ['public', true, true, true],
      ['staff', false, true, true],
      ['keycard', false, true, true],
      ['stall', true, false, false],
      // The vault's: the player has its keypad.
      ['code', false, false, true],
      // From inside alone (`opensFrom`); the player pushes its bar.
      ['exit', false, false, true],
    ];
    for (const [access, customer, worker, guard] of table) {
      expect([mayOpen('customer', access), mayOpen('worker', access), mayOpen('guard', access)], access)
        .toEqual([customer, worker, guard]);
    }
  });

  it('every door in the scene is registered once, with the value-table access and doorway', () => withArcade(({ doors }) => {
    const ids = DOOR_SPECS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids)).toEqual(new Set(doors.keys()));
    const rows: [string, DoorAccess, number, number, string | null][] = [
      ['restroom_door', 'public', -31.0, -10.5, 'west_restroom'],
      ['south_restroom_door', 'public', -1.0, 23.0, 'south_restroom'],
      ['casino_restroom_door', 'public', 29.17, -12.0, 'casino_restroom'],
      ['closet_door', 'staff', -7.2, -23.25, 'maintenance_room'],
      ['employee_door', 'staff', -12.65, -23.25, 'employee_room'],
      ['security_door', 'keycard', 13, -17.5, 'security_room'],
      ['employee_restroom_door', 'staff', -15.3, -28.77, 'employee_restroom'],
      ['staff_wing_door', 'staff', -19.5, -23.25, 'staff_wing'],
      ['office_door', 'keycard', -22.9, -26.6, 'manager_office'],
      ['electrical_door', 'keycard', 2.46, 21.95, 'electrical_room'],
      ['vault_lobby_door', 'keycard', 29.17, -2.0, 'vault_lobby'],
      ['vault_door', 'code', 31.4, 6.5, 'vault'],
      ['south_stairs_door', 'staff', 9.95, 23.17, 'service_corridor'],
      ['staff_wing_west_door', 'staff', -28, -23.25, 'staff_wing'],
      ['west_stairs_door', 'staff', -29.86, -26.6, 'service_corridor'],
      ['electrical_storage_door', 'keycard', 0.15, 20.95, 'electrical_room'],
      ['fire_exit_door', 'exit', 13, 13, 'vault_lobby'],
      ['break_room_wing_door', 'staff', -17.35, -27.65, 'employee_room'],
      ['prize_cage_door', 'staff', -5.3, 14.65, 'prize_cage'],
      ['prize_cage_west_door', 'staff', -9.05, 13.65, 'prize_cage'],
      ...[-14.8, -12.9, -11.0, -9.1, -7.2].flatMap((z, k): [string, DoorAccess, number, number, null][] => [
        [`stall_door_${k}`, 'stall', -35.93, z, null],
        [`south_stall_door_${k}`, 'stall', z + 9.5, 27.93, null],
      ]),
      ...[-9.6, -11.5, -13.4].map((z, i): [string, DoorAccess, number, number, null] =>
        [`casino_stall_door_${i}`, 'stall', 33.93, z, null]),
      ['employee_stall_door', 'stall', -14.37, -31.88, null],
    ];
    expect(rows).toHaveLength(DOOR_SPECS.length);
    expect(ids.slice(0, 20)).toEqual(NON_STALL);
    for (const [id, access, x, z, area] of rows) {
      const spec = doorSpec(id)!;
      expect([spec.access, spec.area], id).toEqual([access, area]);
      expect(Math.hypot(spec.doorway.x - x, spec.doorway.z - z), id).toBeLessThan(0.05);
      expect(floorOf(spec.doorway), id).toBe(id.startsWith('electrical') || id.startsWith('prize_cage') || id === 'vault_door' ? -1 : 0);
      expect(spec.autoCloseSeconds, id).toBe(access === 'keycard' || access === 'exit' ? 4 : access === 'code' ? 6 : undefined);
      // The doors that swing with traffic are exactly the non-stall ones.
      expect(isOuterDoorId(id), id).toBe(access !== 'stall');
      expect(doors.get(id).outer, id).toBe(access !== 'stall');
    }
    expect(doorSpec('jukebox')).toBeNull();
  }));

  it('isGuardOpenableDoor agrees with the registry: never a stall door, the employee stall included', () => {
    for (const { id, access } of DOOR_SPECS) {
      expect(isGuardOpenableDoor(id), id).toBe(mayOpen('guard', access));
      expect(isGuardOpenableDoor(id), id).toBe(!id.includes('stall_door'));
    }
  });

  it('the areas: who goes in, who follows, and where a reporter waits', () => {
    expect(AREA_SPECS.map((a) => [a.id, a.kind, a.customers, a.workers, a.guardFollow])).toEqual([
      ['west_restroom', 'restroom', true, true, true],
      ['south_restroom', 'restroom', true, true, true],
      ['casino_restroom', 'restroom', true, true, true],
      ['maintenance_room', 'staff_room', false, true, true],
      ['employee_room', 'staff_room', false, false, true],
      ['security_room', 'locked_room', false, true, true],
      ['employee_restroom', 'restroom', false, false, true],
      ['staff_wing', 'staff_room', false, true, true],
      ['manager_office', 'locked_room', false, true, true],
      ['electrical_room', 'locked_room', false, true, true],
      ['vault_lobby', 'locked_room', false, false, true],
      ['vault', 'locked_room', false, false, true],
      ['storage_hall', 'staff_room', false, true, true],
      ['service_corridor', 'staff_room', false, true, true],
      ['prize_cage', 'staff_room', false, true, true],
    ]);
    for (const area of AREA_SPECS) {
      expect(areaSpec(area.id)).toBe(area);
      if (!area.customers) expect(area.waitPoint, area.id).not.toBeNull();
      expect(area.searchPoints.length, area.id).toBeGreaterThan(0);
      for (const p of area.searchPoints) {
        expect(areaAt(p)?.id, area.id).toBe(area.id);
        expect(isInStaffArea(p), area.id).toBe(!area.customers);
      }
    }
    expect(areaAt(FAR)).toBeNull();
    expect(isInStaffArea(FAR)).toBe(false);
  });

  it('the search points match the value table', () => {
    const { PI } = Math;
    const table: Record<string, [number, number, number][]> = {
      west_restroom: [[-32.2, -10.5, -PI / 2], [-33.4, -12.9, -PI / 2], [-33.4, -9.1, -PI / 2], [-33.4, -6.4, -PI / 2]],
      south_restroom: [[-1.0, 24.2, 0], [-3.4, 25.4, 0], [0.4, 25.4, 0], [3.1, 25.4, 0]],
      casino_restroom: [[30.2, -12.0, PI / 2], [31.4, -9.6, PI / 2], [31.4, -13.4, PI / 2], [31.4, -14.9, PI / 2]],
      maintenance_room: [[-7.2, -24.6, PI], [-5.6, -25.3, PI / 2], [-8.0, -25.4, -PI / 2]],
      employee_room: [[-12.65, -24.6, PI], [-11.4, -26.0, PI], [-14.6, -25.9, -0.8]],
      security_room: [[14.4, -17.5, PI / 2], [15.4, -16.9, -PI / 2]],
      employee_restroom: [[-15.3, -30.0, 3 * PI / 4], [-16.0, -31.4, 0]],
      staff_wing: [[-19.5, -25, -PI / 2], [-22.9, -25, -PI / 2], [-28, -25.4, -PI / 2], [-19.5, -27.65, PI / 2]],
      manager_office: [[-22.9, -28.5, PI], [-23.9, -28.4, 0]],
      electrical_room: [[2.46, 20, PI], [3.46, 19.9, 0]],
      vault_lobby: [[29.8, 6.5, 0], [29.8, 0.2, 0], [29.8, 12.5, -PI / 2], [22, 12.5, -PI / 2], [15.95, 12.5, 0],
        [35.2, -2, -PI / 2], [14.05, 17.9, PI]],
      vault: [[32.9, 6.5, PI / 2]],
      storage_hall: STORAGE_SEARCH_POINTS.map((p) => [p.x, p.z, p.yaw]),
      prize_cage: CAGE_SEARCH_POINTS.map((p) => [p.x, p.z, p.yaw]),
      service_corridor: [...CORRIDOR_SEARCH_POINTS.map((p): [number, number, number] => [p.x, p.z, p.yaw]),
        [9.95, 29, PI], [-27.1, -15, PI], [-27.46, -32.4, 0]],
    };
    for (const { id, searchPoints } of AREA_SPECS) {
      expect(searchPoints, id).toHaveLength(table[id].length);
      searchPoints.forEach((p, i) => {
        [p.x, p.z, p.yaw].forEach((v, k) => expect(v, `${id} ${i}`).toBeCloseTo(table[id][i][k], 6));
      });
    }
  });

  it('every area\'s search points are clear and reachable in turn', () => withArcade((arcade) => {
    const { interactables } = arcade;
    /** The walls at body height where he stands: down there, or on a landing. */
    const wallsAt = (p: XZ) => arcade.staticBoxes.filter((s, i) => !leaves.has(i) &&
      s.y + s.hy > groundY(p) + 0.1 && s.y - s.hy < groundY(p) + BODY_MAX_Y);
    const leaves = new Set([...arcade.doors.values()].map((door) => door.collider.id - 1));
    const guard = createGuardNavigationGraph();
    for (const area of AREA_SPECS) {
      const { id, searchPoints } = area;
      searchPoints.forEach((p, i) => {
        expect(walkGap(p, p, wallsAt(p)), `${id} ${i}`).toBeGreaterThanOrEqual(0.35);
        // On a landing, up a passage, in the next aisle round the hallway's corner or past the prize boxes: round corners from any other.
        if ((id === 'service_corridor' && i >= CORRIDOR_SEARCH_POINTS.length) || (id === 'storage_hall' && i > 0) || (id === 'staff_wing' && i === 3) || (id === 'prize_cage' && i === 2) || (id === 'vault_lobby' && i >= 5)) {
          expect(planRoute(guard, searchPoints[0], p, (a, b) => interactables.canWalk(a, b)), `${id} ${i}`).not.toBeNull();
          return;
        }
        if (i > 0) expect(interactables.canWalk(searchPoints[i - 1], p, isGuardOpenableDoor), `${id} ${i}`).toBe(true);
      });
      // From the nearest guard node outside the area, through its own door.
      const [doorway] = [...areaDoorways(area), ...(area.openings ?? [])];
      const from = (n: XZ) => distanceOnFloor(n, doorway);
      const outside = guard.filter((n) => areaAt(n)?.id !== id).reduce((best, n) => (from(n) < from(best) ? n : best));
      if (id === 'service_corridor' || id === 'vault_lobby') { // down the stairs and round the landing
        const way = (passDoor?: typeof isGuardOpenableDoor) =>
          planRoute(guard, outside, searchPoints[0], (a, b) => interactables.canWalk(a, b, passDoor));
        expect(way(isGuardOpenableDoor)).not.toBeNull();
        expect(way()).toBeNull();
        continue;
      }
      expect(interactables.canWalk(outside, searchPoints[0], isGuardOpenableDoor), id).toBe(true);
      // Only the storage hall has no door in its way in.
      expect(interactables.canWalk(outside, searchPoints[0]), id).toBe(area.openings !== undefined);
    }
  }));

  it('each door opens from the area on its other side, or from the open floor', () => {
    for (const { id, area, from, doorway } of DOOR_SPECS) {
      if (area === null) continue;
      // A step out of the doorway, straight away from the area's nearest point.
      const rects = areaSpec(area).bounds.filter((r) => sameFloor(r, doorway));
      const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => ({ x: doorway.x + x * 0.8, z: doorway.z + z * 0.8, floor: doorway.floor }));
      const outside = (p: Point) => Math.min(...rects.map((r) =>
        Math.hypot(Math.max(r.minX - p.x, 0, p.x - r.maxX), Math.max(r.minZ - p.z, 0, p.z - r.maxZ))));
      const step = steps.reduce((best, p) => (outside(p) > outside(best) ? p : best));
      expect(areaAt(step)?.id, id).toBe(from);
    }
  });

  it('followAreas: the follow areas with their doorways and points', () => {
    const areas = followAreas();
    expect(areas.map((a) => a.id))
      .toEqual([
        'west_restroom', 'south_restroom', 'casino_restroom', 'maintenance_room', 'employee_room',
        'security_room', 'employee_restroom', 'staff_wing', 'manager_office', 'electrical_room',
        'vault_lobby', 'vault', 'storage_hall', 'service_corridor', 'prize_cage',
      ]);
    for (const { id, bounds, doorways, points } of areas) {
      const doors = DOOR_SPECS.filter((d) => d.area === id);
      expect(doors.length, id).toBe(['employee_room', 'staff_wing', 'electrical_room', 'service_corridor', 'prize_cage', 'vault_lobby'].includes(id) ? 2 : areaSpec(id).openings ? 0 : 1);
      expect(doorways, id).toEqual(doors.length ? doors.filter((d) => d.access !== 'exit').map((d) => d.doorway) : areaSpec(id).openings);
      expect(bounds).toBe(areaSpec(id).bounds);
      expect(points).toBe(areaSpec(id).searchPoints);
    }
    expect(areas.filter((a) => a.from).map((a) => [a.id, a.from])).toEqual([
      ['employee_restroom', 'employee_room'], ['manager_office', 'staff_wing'],
      ['electrical_room', 'service_corridor'], ['vault', 'vault_lobby'], ['storage_hall', 'service_corridor'],
      ['prize_cage', 'storage_hall'],
    ]);
    // The one door between two areas that both have others.
    const door = doorSpec('break_room_wing_door')!.doorway;
    expect(areas.filter((a) => a.passages).map((a) => [a.id, a.passages])).toEqual([
      ['employee_room', [{ from: 'staff_wing', door }]], ['staff_wing', [{ from: 'employee_room', door }]],
    ]);
  });

  it('STAFF_AREAS keeps its order and wait points', () => {
    const rows = [
      [MAINTENANCE_ROOM_BOUNDS, -7.2, -21.2],
      [EMPLOYEE_ROOM_BOUNDS, -12.65, -21.2],
      [SECURITY_ROOM_BOUNDS, 11.4, -17.5],
      [EMPLOYEE_RESTROOM_BOUNDS, -12.65, -21.2],
      [STAFF_WING_CORRIDOR, -19.5, -21.2],
      [MANAGER_OFFICE_BOUNDS, -19.5, -21.2],
      [ELECTRICAL_ROOM_BOUNDS, SOUTH_STAIRS.top.x, SOUTH_STAIRS.top.z],
      [VAULT_HALLWAY, 27.6, -2.0],
      [VAULT_ROOM_BOUNDS, 27.6, -2.0],
    ] as const;
    // The basement's (V7) are waited for before the door of the South stairs.
    expect(STAFF_AREAS.slice(rows.length).map((area) => area.waitPoint)).toEqual(
      [SOUTH_STAIRS.top, SOUTH_STAIRS.top, SOUTH_STAIRS.top]);
    rows.forEach(([bounds, x, z], i) => {
      // The vault's hallway goes on with the passage and the vault's doorway, so that nobody between the two is in neither, and with the stairs.
      // The staff hallway goes on with its passage to the Break Room.
      const more = bounds === VAULT_HALLWAY ? [VAULT_PASSAGE, VAULT_DOORWAY_BOUNDS] : bounds === STAFF_WING_CORRIDOR ? [WING_PASSAGE_BOUNDS] : [];
      expect(STAFF_AREAS[i].bounds.slice(0, 1 + more.length)).toEqual([bounds, ...more]);
      expect(STAFF_AREAS[i].bounds.length > 1, `${i}`).toBe(more.length > 0);
      if (bounds !== VAULT_HALLWAY) expect(STAFF_AREAS[i].bounds).toHaveLength(1 + more.length);
      expect(STAFF_AREAS[i].waitPoint.x).toBeCloseTo(x, 6);
      expect(STAFF_AREAS[i].waitPoint.z).toBeCloseTo(z, 6);
    });
  });

  it('doorChokepoints lists the eighteen non-stall doors', () => {
    expect(doorChokepoints()).toEqual(NON_STALL.map((id) => ({ id, ...doorSpec(id)!.doorway })));
  });
});

describe('worker graph (V4D)', () => {
  it('the worker graph leaves out the employee room, its restroom and the vault', () => withArcade((arcade) => {
    const guard = createGuardNavigationGraph();
    const graph = createWorkerNavigationGraph();
    // Nodes 52, 56 and 57 go, the vault side's thirteen, those before its two doors included, and the one by the Break Room's second door; two waypoints only workers have come last (maintenance room, east hall bin).
    expect(graph).toHaveLength(guard.length - 17 + 2);
    const gone = [52, 56, 57, 70, 71, 72, ...Array.from({ length: 10 }, (_, i) => 99 + i), guard.findIndex((n) => n.x === -15.2 && n.z === -27.65)];
    const kept = guard.filter((_, i) => !gone.includes(i));
    expect(graph.slice(0, -2).map(({ x, z }) => ({ x, z }))).toEqual(kept.map(({ x, z }) => ({ x, z })));
    for (const node of graph) {
      expect(['employee_room', 'employee_restroom', 'vault_lobby', 'vault']).not.toContain(areaAt(node)?.id);
    }
    // The doors workers open, shut; then every leaf standing open as a wall.
    for (const open of [false, true]) {
      swingDoors(arcade, open);
      const seen = new Set([0]);
      for (const i of seen) {
        for (const j of graph[i].neighbors) {
          expect(graph[j].neighbors, `${j} -> ${i}`).toContain(i);
          expect(arcade.interactables.canWalk(graph[i], graph[j], open ? undefined : workerOpens), `${i} -> ${j}`).toBe(true);
          seen.add(j);
        }
      }
      expect(seen.size).toBe(graph.length);
    }
    // The same neighbours as in the guard graph, the removed ones aside.
    kept.forEach((node, i) => {
      const at = (nodes: readonly Point[], js: readonly number[]) => js.map((j) => `${nodes[j].x},${nodes[j].z}`);
      const removed = new Set(at(guard, gone));
      expect(at(graph, graph[i].neighbors.filter((j) => j < kept.length)))
        .toEqual(at(guard, node.neighbors).filter((p) => !removed.has(p)));
    });
  }));

  it('every place a worker goes is reachable with the doors shut and with their leaves open', () => withArcade((arcade) => {
    const { interactables, populated } = arcade;
    const walls = solids(arcade);
    const graph = createWorkerNavigationGraph();
    const spots: [string, Point][] = [
      ['disposal', MAINTENANCE_DISPOSAL.stand],
      ['fridge', DRINKS_FRIDGE.stand],
      ...MAINTENANCE_REST_SPOTS.map((s, i): [string, Point] => [`rest ${i}`, s.approach]),
      ...SPILL_SPOTS.map((s, i): [string, Point] => [`spill ${i}`, s]),
      ...VENDING_MACHINES.map((m, i): [string, Point] => [`vending ${i}`, m.stand]),
      ...populated.cabinetAnchors.map((c): [string, Point] => [c.slotId, placeOfFeet(c.position)]),
    ];
    for (const open of [false, true]) {
      swingDoors(arcade, open);
      const reachable = (p: Point) => graph.some((n) => interactables.canWalk(n, p, open ? undefined : workerOpens));
      for (const [name, p] of spots) expect(reachable(p), `${name}, doors ${open ? 'open' : 'shut'}`).toBe(true);
      TRASH_BINS.forEach((bin, i) => {
        const stands = [[0, 0.75], [0, -0.75], [0.75, 0], [-0.75, 0]].map(([dx, dz]) => ({ x: bin.x + dx, z: bin.z + dz }));
        expect(stands.some((p) => walkGap(p, p, walls) >= 0.3 && reachable(p)), `bin ${i}`).toBe(true);
      });
    }
  }));

  it('the workers\' own waypoints leave room for a body', () => withArcade((arcade) => {
    const { interactables } = arcade;
    swingDoors(arcade, true);
    const graph = createWorkerNavigationGraph();
    const waypoint = graph[graph.length - 2];
    expect(areaAt(waypoint)?.id).toBe('maintenance_room');
    const inside = graph[waypoint.neighbors[0]];
    // The straight line it replaces runs into the leaf.
    expect(interactables.canWalk(inside, MAINTENANCE_DISPOSAL.stand)).toBe(false);
    const blocks = [...solids(arcade), openLeaf(arcade, 'closet_door')];
    for (const end of [inside, MAINTENANCE_DISPOSAL.stand]) {
      expect(interactables.canWalk(waypoint, end)).toBe(true);
      expect(walkGap(waypoint, end, blocks)).toBeGreaterThan(0.32);
    }
    // East hall: in from node 5, on to the bin's clear side between the pillar and the wall.
    const [, , bin] = TRASH_BINS;
    const eastHall = graph[graph.length - 1];
    for (const end of [graph[eastHall.neighbors[0]], { x: bin.x, z: bin.z - 0.75 }]) {
      expect(interactables.canWalk(eastHall, end)).toBe(true);
      expect(walkGap(eastHall, end, blocks)).toBeGreaterThan(0.3);
    }
  }));
});

describe('door traffic through the registry (V4D)', () => {
  it('customers hold public doors only; staff hold every door they may open', () => withArcade(({ world }) => {
    for (const { id, access, doorway, area } of DOOR_SPECS) {
      const inDoorway = { ...doorway };
      world.updateOuterDoorTraffic([inDoorway], FAR, []);
      expect(world.isDoorOpen(id), `customer at ${id}`).toBe(access === 'public');
      world.updateOuterDoorTraffic([], FAR, []);
      expect(world.isDoorOpen(id), id).toBe(false);

      // Staff standing there never open it; opening it is a separate step, refused at a stall.
      world.updateOuterDoorTraffic([], FAR, [inDoorway]);
      expect(world.isDoorOpen(id), id).toBe(false);
      expect(world.openDoorForWorker(id), id).toBe(access !== 'stall' && access !== 'code' && access !== 'exit');
      if (access === 'code' || access === 'exit') expect(world.openDoorForGuard(id), id).toBe(true);
      world.updateOuterDoorTraffic([], FAR, [inDoorway], 10);
      expect(world.isDoorOpen(id), `worker at ${id}`).toBe(area !== null);
      world.updateOuterDoorTraffic([], FAR, []);
      expect(world.isDoorOpen(id), id).toBe(false);
    }
    // A customer 1 m from the maintenance door.
    world.updateOuterDoorTraffic([{ x: -7.2, z: -22.25 }], FAR, []);
    expect(world.isDoorOpen('closet_door')).toBe(false);
  }));

  it('closeStaffDoors shuts the staff doors and leaves the restroom doors alone', () => withArcade(({ world, doors, physics }) => {
    for (const id of NON_STALL) expect(world.openDoorForGuard(id as DoorInteractableId)).toBe(true);
    world.setStallDoorState('stall_door_1', true, false);
    physics.setColliderEnabled.mockClear();
    world.closeStaffDoors();
    const open = [...doors.values()].filter((d) => d.isOpen).map((d) => d.id).sort();
    expect(open).toEqual(['casino_restroom_door', 'restroom_door', 'south_restroom_door', 'stall_door_1']);
    for (const id of NON_STALL.slice(3)) {
      expect(physics.setColliderEnabled).toHaveBeenCalledWith(doors.get(id).collider, true);
    }
    expect(physics.setColliderEnabled).toHaveBeenCalledTimes(17);
  }));

  it('closeAllDoors shuts the restroom doors and the stalls too, except one a customer is using', () => withArcade(({ world, doors, physics }) => {
    for (const id of NON_STALL) expect(world.openDoorForGuard(id as DoorInteractableId)).toBe(true);
    for (const id of ['stall_door_1', 'stall_door_2'] as const) world.setStallDoorState(id, true, false);
    world.setOutOfOrderStalls(['stall_door_1']);
    world.closeAllDoors((id) => id === 'stall_door_2');
    expect([...doors.values()].filter((d) => d.isOpen).map((d) => d.id)).toEqual(['stall_door_2']);
    for (const id of ['restroom_door', 'stall_door_1']) {
      const door = doors.get(id as DoorInteractableId);
      expect(physics.setColliderEnabled, id).toHaveBeenCalledWith(door.collider, true);
      expect([door.currentAngle, door.playerOpen, door.outOfOrder], id).toEqual([door.closedAngle, false, false]);
    }
  }));
});
