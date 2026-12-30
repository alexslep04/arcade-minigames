import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BASEMENT_CEILING_Y,
  BASEMENT_EAST_BOUNDS,
  BASEMENT_EDGES,
  BASEMENT_NODES,
  BASEMENT_OPEN,
  BASEMENT_SIGNS,
  BASEMENT_WEST_BOUNDS,
  CORRIDOR_SEARCH_POINTS,
  ELECTRICAL_CAMERA_PANEL,
  ELECTRICAL_MAIN_PANEL,
  ELECTRICAL_ROOM_BOUNDS,
  SERVICE_CORRIDOR,
  STORAGE_HALL_BOUNDS,
  WEST_PASSAGE_SEARCH_POINT,
} from '../../src/world/basementLayout';
import {
  STORAGE_CRATE_PLACES, CORRIDOR_CRATE_PLACES,
  DRINKS_FRIDGE,
  LIFT_FLOOR,
  LIFT_SHAFT,
  PRIZE_CAGE_WIRE,
  SOAP_SHELF,
  STOCKROOM_BOXES,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_SHELVES,
  STOCKROOM_TICKET_CRATE,
  STORAGE_OPEN,
  STORAGE_RACKS,
} from '../../src/world/storageLayout';
import { AREA_SPECS, areaAt, areaSpec, doorSpec, isInStaffArea, isOffMiddleFloor, mayOpen } from '../../src/world/doorRegistry';
import { floorGroup } from '../../src/world/floorView';
import { EAST_STAIRS, SOUTH_STAIRS, STAIRS, distanceOnFloor, floorOf, groundY, inRect, stairAt, type XZ } from '../../src/world/floors';
import type { DoorInteractableId } from '../../src/world/interactables';
import { planRoute } from '../../src/world/navPlan';
import {
  ArcadeWorld,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  createWorkerNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import {
  VAULT_CRATE_PLACE, VAULT_DEED_SAFE,
  VAULT_HALLWAY,
  VAULT_PASSAGE,
  VAULT_SHELVES,
  VAULT_SIDE_OPEN,
} from '../../src/world/vaultLayout';
import { WAY_DOWN, walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { floorWalk } from './floorWalk';
import { HIDDEN, guardArcade } from './guardArcade';
import { createMock2dDocument } from './mock2d';

const { bottom, top } = SOUTH_STAIRS;
const WELLS = STAIRS.map(({ well }) => well!);
const FEET = WELLS.map(({ foot: { minX, maxX, minZ, maxZ } }) => ({ minX, maxX, minZ, maxZ, floor: -1 as const }));
const DOORS = ['electrical_door', 'electrical_storage_door', 'prize_cage_door', 'prize_cage_west_door'];
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
/** What stands on the storage hall's and the cage's floor, seen from above. */
const STANDING = [
  ...STORAGE_RACKS, PRIZE_CAGE_WIRE.west, PRIZE_CAGE_WIRE.south,
  VAULT_CRATE_PLACE,
  ...[...STORAGE_CRATE_PLACES, ...CORRIDOR_CRATE_PLACES, DRINKS_FRIDGE, SOAP_SHELF, STOCKROOM_SHELVES, STOCKROOM_TICKET_CRATE, STOCKROOM_DISGUISE_CRATE, STOCKROOM_BOXES]
    .map(({ x, z, w, d }) => ({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 })),
  // The goods lift's front wall, which stands out into the hall.
  { ...LIFT_SHAFT, minZ: LIFT_FLOOR.maxZ, maxZ: LIFT_SHAFT.minZ },
];
/** The middle line of the loop, a point every metre, from its North-East corner round by the South. */
const LOOP: XZ[] = [[-1.5, 3.6], [-1.5, 27.2], [-27.1, 27.2], [-27.1, 3.6], [-1.5, 3.6]].flatMap(([x, z], i, corners) => {
  const next = corners[i + 1];
  if (!next) return [];
  const length = Math.hypot(next[0] - x, next[1] - z);
  return Array.from({ length: Math.floor(length) }, (_, k) => below(x + (next[0] - x) * k / length, z + (next[1] - z) * k / length));
});

describe('the basement (V7)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => {
    mock.restore();
    vi.restoreAllMocks();
  });

  it('every basement room is reachable on foot from the arcade', async () => {
    // Down the stairs and to every room's points with the player's own body.
    const body = await walker(arcade);
    for (const id of [...DOORS, 'staff_wing_door', 'staff_wing_west_door', 'vault_door']) body.setDoorCollider(arcade.doors.get(id), false);
    const guard = createGuardNavigationGraph();
    const { interactables } = arcade;
    const rooms = AREA_SPECS.filter(({ bounds }) => bounds.some(({ floor }) => floor === -1));
    expect(rooms.map(({ id }) => id)).toEqual(['electrical_room', 'vault_lobby', 'vault', 'storage_hall', 'service_corridor', 'prize_cage']);
    for (const { id, searchPoints } of rooms) {
      for (const point of searchPoints) {
        body.put({ x: -1, z: 18.5 });
        const start = { x: -1, z: 18.5 };
        const route = planRoute(guard, start, point, (a, b) => interactables.canWalk(a, b, (door) => isGuardOpenableDoor(door, a)))!;
        expect(route, id).not.toBeNull();
        expect(body.walk(route, 1 / 60), `${id} ${point.x}, ${point.z}`).toBeNull();
        expect(body.physics.getPlayerPosition().y, id).toBeCloseTo(groundY(point), 2);
      }
    }
    body.physics.dispose();
    // And every open spot of each belongs to one space with the foot of the stairs, on either side.
    const reaches = floorWalk(arcade.world.getStaticFloor(-1)).reachableFrom([bottom, EAST_STAIRS.bottom]);
    for (const { minX, maxX, minZ, maxZ } of [...BASEMENT_OPEN, VAULT_HALLWAY, VAULT_PASSAGE].filter((r) => r.maxX - r.minX > 1 && r.maxZ - r.minZ > 1)) {
      // In the electrical room, from in front of the panels on its North wall.
      const north = minZ === ELECTRICAL_ROOM_BOUNDS.minZ ? 0.7 : 0.5;
      for (let x = minX + 0.5; x < maxX - 0.4; x += 0.8) for (let z = minZ + north; z < maxZ - 0.4; z += 0.8) {
        // Nobody stands in the shelves, nor against them with a part of him inside.
        if (STANDING.some((r) => x > r.minX - 0.45 && x < r.maxX + 0.45 && z > r.minZ - 0.45 && z < r.maxZ + 0.45)) continue;
        expect(reaches({ x, z }), `${x}, ${z}`).toBe(true);
      }
    }
  });

  it('the corridor is a loop: shut off at any one place, both sides can still be reached', () => {
    const floor = arcade.world.getStaticFloor(-1);
    for (const [k, shut] of LOOP.entries()) {
      // As if the 3 m of the corridor were filled up there.
      const blocked = Object.assign(Object.create(floor), {
        blockedDisc: (x: number, z: number, r: number) =>
          (Math.abs(x - shut.x) < 1.6 && Math.abs(z - shut.z) < 1.6) || floor.blockedDisc(x, z, r),
      }) as typeof floor;
      // From the stairs; where their own passage joins the loop is shut, from the loop itself.
      const atPassage = Math.abs(shut.x - -1.5) < 1 && Math.abs(shut.z - bottom.z) < 3.2;
      const reaches = floorWalk(blocked).reachableFrom([atPassage ? below(-27.1, 15) : bottom]);
      const missed = LOOP.filter((p) => Math.max(Math.abs(p.x - shut.x), Math.abs(p.z - shut.z)) > 2.2 && !reaches(p));
      expect(missed, `shut off at ${k}: ${shut.x}, ${shut.z}`).toEqual([]);
    }
    // And the guards' links go round it as well: no one of them is the only way.
    const corners = [1, 4, 6, 8];
    for (const gone of BASEMENT_EDGES.filter(([a, b]) => a < 11 && b < 11)) {
      const reached = new Set([0]);
      for (const i of reached) for (const e of BASEMENT_EDGES) if (e !== gone && e.includes(i)) reached.add(e[0] === i ? e[1] : e[0]);
      for (const corner of corners) expect(reached.has(corner), `${gone} gone, ${corner}`).toBe(true);
    }
  });

  it('is dug out of solid ground, with a ceiling over all of it, and nothing dug between the two sides', () => {
    // The leaves of the doors, and what stands in the rooms, are no ground.
    const leaves = new Set([...DOORS, 'vault_door'].map((id) => arcade.doors.get(id).collider.id - 1));
    const ground = arcade.staticBoxes.filter((b, i) => !leaves.has(i) &&
      ![ELECTRICAL_MAIN_PANEL, ELECTRICAL_CAMERA_PANEL, VAULT_DEED_SAFE, ...VAULT_SHELVES].some((p) => p.x === b.x && Math.abs(p.z - b.z) < 1e-9) &&
      !STANDING.some((r) => b.y < BASEMENT_CEILING_Y && b.x - b.hx > r.minX - 1e-6 && b.x + b.hx < r.maxX + 1e-6 && b.z - b.hz > r.minZ - 1e-6 && b.z + b.hz < r.maxZ + 1e-6));
    const solidAt = (x: number, y: number, z: number) =>
      ground.some((b) => Math.abs(b.x - x) <= b.hx && Math.abs(b.y - y) <= b.hy && Math.abs(b.z - z) <= b.hz);
    const open = [...BASEMENT_OPEN, ...VAULT_SIDE_OPEN, ...FEET];
    for (const { minX, maxX, minZ, maxZ } of [BASEMENT_WEST_BOUNDS, BASEMENT_EAST_BOUNDS]) for (let x = minX + 0.13; x < maxX; x += 0.7) {
      for (let z = minZ + 0.13; z < maxZ; z += 0.7) {
        // The goods lift has its own walls and ceilings (goodsLift.test.ts).
        if (inRect(below(x, z), LIFT_SHAFT)) continue;
        if (stairAt({ x, z }) || WELLS.some(({ head }) => inRect({ x, z }, head))) continue;
        const dug = open.some((r) => inRect(below(x, z), r));
        expect(solidAt(x, -3, z), `${x}, ${z}`).toBe(!dug);
        if (dug) expect(solidAt(x, BASEMENT_CEILING_Y + 0.05, z), `ceiling at ${x}, ${z}`).toBe(true);
      }
    }
    expect(BASEMENT_EAST_BOUNDS.minX - BASEMENT_WEST_BOUNDS.maxX).toBeGreaterThan(1);
    // The dug out part of the storage hall is in it, and the loop goes round all of it.
    for (const side of ['minX', 'minZ'] as const) {
      expect(Math.min(...STORAGE_OPEN.map((r) => r[side]))).toBeGreaterThanOrEqual(STORAGE_HALL_BOUNDS[side]);
      expect(Math.min(...SERVICE_CORRIDOR.map((r) => r[side]))).toBeLessThan(STORAGE_HALL_BOUNDS[side]);
    }
    for (const side of ['maxX', 'maxZ'] as const) {
      expect(Math.max(...STORAGE_OPEN.map((r) => r[side]))).toBeLessThanOrEqual(STORAGE_HALL_BOUNDS[side]);
      expect(Math.max(...SERVICE_CORRIDOR.map((r) => r[side]))).toBeGreaterThan(STORAGE_HALL_BOUNDS[side]);
    }
  });

  it('no customer route goes below', () => {
    const { interactables } = arcade;
    const customer = createCustomerNavigationGraph();
    const theirs = (id: DoorInteractableId) => mayOpen('customer', doorSpec(id)!.access);
    expect(customer.every((n) => floorOf(n) !== -1 && stairAt(n)?.bottom.floor !== -1 && distanceOnFloor(n, top) > 1)).toBe(true);
    for (const spec of ['storage_hall', 'service_corridor'].map((id) => areaSpec(id as 'storage_hall'))) {
      expect([spec.kind, spec.customers, spec.workers, spec.guardFollow]).toEqual(['staff_room', false, true, true]);
      expect(spec.waitPoint).toEqual(top);
      for (const point of spec.searchPoints) {
        expect(isInStaffArea(point)).toBe(true);
        expect(planRoute(customer, { x: 0, z: 0 }, point, (a, b) => interactables.canWalk(a, b, theirs))).toBeNull();
        // The basement's own floor not even with every door open; only the landing is in view of the lounge then.
        if (!stairAt(point)) expect(planRoute(customer, { x: 0, z: 0 }, point, (a, b) => interactables.canWalk(a, b, () => true))).toBeNull();
      }
    }
    // Nor is the wait point of the few who report to a guard down there anywhere but in the open lounge.
    expect(areaAt(top)).toBeNull();
    expect(customer.some((n) => interactables.canWalk(n, top))).toBe(true);
  });

  it("guards and workers find their way down and back, shut out only by a door that isn't theirs", () => {
    const { interactables } = arcade;
    for (const graph of [createGuardNavigationGraph(), createWorkerNavigationGraph()]) {
      for (const [from, to] of [[{ x: 0, z: 0 }, below(-27, 10)], [below(-27, 10), { x: 0, z: 0 }]] as const) {
        const route = planRoute(graph, from, to, (a, b) => interactables.canWalk(a, b, (id) => id === 'south_stairs_door'))!;
        expect(route).not.toBeNull();
        expect(route.some((p) => stairAt(p))).toBe(true);
        expect(planRoute(graph, from, to, (a, b) => interactables.canWalk(a, b))).toBeNull();
      }
    }
  });

  it('a copy of the graph says which floor each node is on', () => {
    const graph = createGuardNavigationGraph();
    const world = Object.assign(Object.create(ArcadeWorld.prototype), { navigationGraph: graph }) as ArcadeWorld;
    expect(world.getNavigationGraph()).toEqual(graph.map(({ x, z, floor, neighbors }) => ({ x, z, floor, neighbors })));
    expect(world.getNavigationGraph().filter((n) => n.floor === -1)).toHaveLength(45);
  });

  it('every link down here can be walked, and at every turn a sign shows the way out', () => {
    for (const [a, b] of BASEMENT_EDGES) {
      const doors = arcade.interactables.blockingDoors(BASEMENT_NODES[a], BASEMENT_NODES[b]);
      expect(doors, `${a} - ${b}`).toEqual(a === 12 ? ['electrical_door'] : a === 14 ? ['electrical_storage_door'] : []);
      expect(arcade.interactables.canWalk(BASEMENT_NODES[a], BASEMENT_NODES[b], isGuardOpenableDoor), `${a} - ${b}`).toBe(true);
    }
    // From each corner of the loop, and from the passage, a sign that says STAIRS is in view and faces him.
    for (const p of [...CORRIDOR_SEARCH_POINTS, WEST_PASSAGE_SEARCH_POINT, below(4, 23.6)]) {
      const eye = new THREE.Vector3(p.x, -4 + 1.65, p.z);
      const seen = BASEMENT_SIGNS.filter((s) => {
        const [dx, dz] = [p.x - s.x, p.z - s.z];
        return dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw) > 0.1 &&
          arcade.interactables.hasLineOfSight(eye, new THREE.Vector3(s.x + Math.sin(s.yaw) * 0.05, -4 + 2.2, s.z + Math.cos(s.yaw) * 0.05));
      });
      expect(seen.some(({ text }) => text.includes('STAIRS')), `${p.x}, ${p.z}`).toBe(true);
    }
  });

  it('has lamps as data alone, and leaves nothing of itself upstairs', () => {
    const basement = floorGroup(arcade.scene, -1);
    let meshes = 0;
    basement.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      expect(new THREE.Box3().setFromObject(o).max.y, o.name).toBeLessThan(0);
    });
    expect(meshes).toBeGreaterThan(20);
    expect(WAY_DOWN).toHaveLength(4);
  });

  it('guards on patrol never go down, nor to the door of the stairs', async () => {
    const { guards, world, interactables } = await guardArcade({ x: 0, z: 18 });
    const { SecurityGuardManager } = await import('../../src/world/securityGuards');
    let seed = 99;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const crew = await SecurityGuardManager.create(new THREE.Scene(), { instantiate: async () => new THREE.Group() } as never,
      createGuardNavigationGraph(), interactables, vi.fn(), vi.fn(), {
        canOpen: isGuardOpenableDoor, isOpen: () => true, open: () => {}, inShutStall: () => false,
      }, random);
    expect(guards).toBeDefined();
    crew.reset(5);
    // All but the basement's own, who stays down there (basementGuardWork.test.ts).
    const upstairs = crew.getAgents().filter(({ id }) => id !== 'guard_basement');
    const last = upstairs.map(() => null as unknown);
    let ends = 0;
    for (let i = 0; i < 4 * 60 * 10; i++) {
      crew.update(0.1, HIDDEN, false);
      upstairs.forEach((g, k) => {
        expect(isOffMiddleFloor(g), `${g.x}, ${g.z}`).toBe(false);
        const end = g.path[g.path.length - 1];
        if (end && end !== last[k]) {
          ends++;
          expect(isOffMiddleFloor(end)).toBe(false);
        }
        last[k] = end;
      });
    }
    expect(upstairs).toHaveLength(5);
    expect(crew.getAgents()).toHaveLength(6);
    expect(ends).toBeGreaterThan(50);
    expect(world).toBeDefined();
  }, 60_000);
});
