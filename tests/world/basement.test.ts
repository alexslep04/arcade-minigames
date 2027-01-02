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
  basementGround,
  CORRIDOR_SEARCH_POINTS,
  ELECTRICAL_CAMERA_PANEL,
  ELECTRICAL_DOORS,
  ELECTRICAL_DOORWAYS,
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
  STORAGE_DOORWAYS,
  STORAGE_OPEN,
  STORAGE_RACKS,
} from '../../src/world/storageLayout';
import { basementPipes } from '../../src/world/basement';
import { AREA_SPECS, areaAt, areaSpec, doorSpec, isInStaffArea, isOffMiddleFloor, mayOpen } from '../../src/world/doorRegistry';
import { floorGroup, stairsGroup } from '../../src/world/floorView';
import { EAST_STAIRS, FIRE_STAIRS, SOUTH_STAIRS, STAIRS, WEST_STAIRS, distanceOnFloor, floorOf, groundY, inRect, stairAt, type XZ } from '../../src/world/floors';
import { ROUTE_SIGN, type SignLabel } from '../../src/world/routeSign';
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

/** Every side a sign can be read from, with the way it faces and its reader's right hand. */
const SIGN_FACES = BASEMENT_SIGNS.flatMap(({ x, z, yaw, front, back }) => {
  const face = (label: SignLabel, turned: number) => {
    const normal = { x: Math.round(Math.sin(turned)), z: Math.round(Math.cos(turned)) };
    // He looks the other way, (-x, -z), and his right is that way crossed with up.
    return { label, x, z, normal, right: { x: normal.z, z: -normal.x }, hung: !!back, name: `${label.lines.join(' ')} at ${x}, ${z}, facing ${normal.x}, ${normal.z}` };
  };
  return back ? [face(front, yaw), face(back, yaw + Math.PI)] : [face(front, yaw)];
});
/** Where each name leads: the places to get to, each with the way on from there. */
const LEADS_TO: Readonly<Record<string, readonly (readonly XZ[])[]>> = {
  'SOUTH STAIRCASE TO THE LOUNGE': [[SOUTH_STAIRS.bottom, ...[...SOUTH_STAIRS.via].reverse()]],
  'WEST STAIRCASE TO THE STAFF HALL': [[WEST_STAIRS.bottom, ...[...WEST_STAIRS.via].reverse()]],
  'EAST STAIRCASE TO THE FOOD COURT': [[EAST_STAIRS.bottom, ...[...EAST_STAIRS.via].reverse()]],
  'FIRE EXIT': [[FIRE_STAIRS.bottom, ...[...FIRE_STAIRS.via].reverse()]],
  STORAGE: STORAGE_DOORWAYS.map((r) => [below((r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2)]),
};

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
    // From each corner of the loop, and from the passage, a sign that says STAIRCASE is in view and faces him.
    for (const p of [...CORRIDOR_SEARCH_POINTS, WEST_PASSAGE_SEARCH_POINT, below(4, 23.6)]) {
      const eye = new THREE.Vector3(p.x, -4 + 1.65, p.z);
      const seen = SIGN_FACES.filter(({ x, z, normal }) => (p.x - x) * normal.x + (p.z - z) * normal.z > 0.1 &&
        arcade.interactables.hasLineOfSight(eye, new THREE.Vector3(x + normal.x * 0.05, -4 + 2.2, z + normal.z * 0.05)));
      expect(seen.some(({ label }) => label.lines[0].includes('STAIRCASE')), `${p.x}, ${p.z}`).toBe(true);
    }
  });

  it('every arrow points the way one walks to what the sign names, whichever side it is read from', () => {
    const { interactables } = arcade;
    const graph = createGuardNavigationGraph();
    const canWalk = (a: XZ, b: XZ) => interactables.canWalk(a, b, isGuardOpenableDoor);
    const metres = (route: readonly XZ[]) => route.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - route[i].x, p.z - route[i].z), 0);
    for (const { label, x, z, normal, right, hung, name } of SIGN_FACES) {
      const ends = LEADS_TO[label.lines.join(' ')];
      expect(ends, name).toBeDefined();
      if (!label.arrow) {
        // A plate beside the doorway it names, on the same wall.
        expect(Math.min(...ends.map(([p]) => Math.hypot(p.x - x, p.z - z))), name).toBeLessThan(2.3);
        continue;
      }
      let readers = 0;
      for (const away of [0.8, 1.2, 1.7, 2.5, 4]) for (const aside of [-0.5, 0, 0.5]) {
        const reader = below(x + normal.x * away + right.x * aside, z + normal.z * away + right.z * aside);
        // Only where he can stand and come from the sign's own front.
        if (!canWalk(below(x + normal.x * 0.5, z + normal.z * 0.5), reader)) continue;
        const routes = ends.flatMap(([first, ...on]) => {
          const way = planRoute(graph, reader, first, canWalk);
          return way ? [[reader, ...way, ...on]] : [];
        }).sort((a, b) => metres(a) - metres(b));
        expect(routes.length, name).toBeGreaterThan(0);
        // The first time the route leaves the sign's line by over a metre: to which hand, and how far past the sign.
        let turn: { hand: number; past: number } | undefined;
        for (let i = 1; i < routes[0].length && !turn; i++) {
          const [a, b] = [routes[0][i - 1], routes[0][i]];
          const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05));
          for (let k = 0; k <= steps && !turn; k++) {
            const [dx, dz] = [a.x + (b.x - a.x) * k / steps - x, a.z + (b.z - a.z) * k / steps - z];
            const hand = dx * right.x + dz * right.z;
            if (Math.abs(hand) > 1) turn = { hand, past: -(dx * normal.x + dz * normal.z) };
          }
        }
        const arrow = !turn || turn.past > 3 ? '\u2191' : turn.hand > 0 ? '\u2192' : '\u2190';
        expect(label.arrow, `${name}, read from ${reader.x}, ${reader.z}`).toBe(arrow);
        readers++;
      }
      expect(readers, name).toBeGreaterThan(2);
      // Straight on is through a sign that hangs, never through a wall.
      if (!hung) expect(label.arrow, name).not.toBe('\u2191');
    }
    // All three ways up are named, and the one that is only a way out is called nothing else.
    expect(new Set(SIGN_FACES.map(({ label }) => label.lines.join(' ')))).toEqual(new Set(Object.keys(LEADS_TO)));
  });

  it('every sign reads the right way round from its own side alone, clear of its panel, the ceiling and heads', () => {
    const meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
    floorGroup(arcade.scene, -1).traverse((o) => {
      if (o.name === 'basement_sign') meshes.push(o as (typeof meshes)[number]);
    });
    for (const mesh of meshes) {
      const at = mesh.getWorldPosition(new THREE.Vector3());
      const normal = new THREE.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld);
      const along = new THREE.Vector3(1, 0, 0).transformDirection(mesh.matrixWorld);
      // Each side it is drawn on: there the picture's left to right has to be the reader's too.
      const sides = mesh.material.side === THREE.DoubleSide ? [1, -1] : [1];
      for (const side of sides) {
        const looking = normal.clone().multiplyScalar(-side);
        const right = looking.cross(new THREE.Vector3(0, 1, 0));
        expect(along.dot(right), `mirrored at ${at.x}, ${at.z}`).toBeCloseTo(1, 6);
      }
      const { width, height } = mesh.geometry.parameters;
      const image = mesh.material.map!.image as { width: number; height: number };
      expect(image.width / image.height).toBeCloseTo(width / height, 2);
      expect([width, height]).toEqual([ROUTE_SIGN.w, ROUTE_SIGN.h]);
    }
    expect(meshes).toHaveLength(SIGN_FACES.length);

    // Seen with the thing that hides them: a hanging sign's panel stands between its two faces.
    const panels = floorGroup(arcade.scene, -1).getObjectByName('basement_sign_panels') as THREE.Mesh;
    for (const { x, z, normal, right, hung, name } of SIGN_FACES) {
      const out = new THREE.Vector3(normal.x, 0, normal.z);
      const mine = meshes.filter((m) => Math.hypot(m.position.x - x, m.position.z - z) < 0.1);
      expect(mine, name).toHaveLength(hung ? 2 : 1);
      const face = mine.find((m) => new THREE.Vector3(0, 0, 1).transformDirection(m.matrixWorld).dot(out) > 0.99)!;
      expect(face, name).toBeDefined();
      const middle = face.position.clone();
      const ray = new THREE.Raycaster(middle.clone().addScaledVector(out, 1), out.clone().negate(), 0, 2);
      const hits = ray.intersectObjects([...mine, panels]);
      expect(hits[0].object === face, name).toBe(true);
      if (hung) {
        // The other face, turned away, is not met at all.
        expect(hits.every(({ object }) => object === face || object === panels), name).toBe(true);
        expect(hits.find(({ object }) => object === panels)!.distance - hits[0].distance, name).toBeGreaterThan(0.005);
        // A jump lifts him 5.8 m/s squared over twice 16: his head, at 1.8 m, goes under it.
        const box = new THREE.Box3().setFromObject(face);
        expect(box.min.y - -4, name).toBeGreaterThan(1.8 + 5.8 ** 2 / 32);
        expect(box.max.y, name).toBeLessThan(BASEMENT_CEILING_Y);
      }
      // Whole in view for somebody before it.
      const reader = below(x + normal.x * 1.5, z + normal.z * 1.5);
      const eye = new THREE.Vector3(reader.x, groundY(reader) + 1.65, reader.z);
      for (const side of [-1, 1]) for (const up of [-1, 1]) {
        const corner = middle.clone().addScaledVector(new THREE.Vector3(right.x, 0, right.z), side * ROUTE_SIGN.w / 2)
          .addScaledVector(out, 0.005).setY(middle.y + up * ROUTE_SIGN.h / 2);
        expect(arcade.interactables.hasLineOfSight(eye, corner), `${name}, corner ${side}, ${up}`).toBe(true);
      }
    }
  });

  describe('with everything that is drawn down here in the way', () => {
    type Sign = THREE.Mesh<THREE.PlaneGeometry>;
    const signs: Sign[] = [];
    /** Every triangle drawn. */
    const drawn: { mesh: THREE.Mesh; box: THREE.Box3; corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; oneSided: boolean }[] = [];
    beforeAll(() => {
      for (const group of [floorGroup(arcade.scene, -1), stairsGroup(arcade.scene)]) {
        for (const child of group.children) child.traverseVisible((o) => {
          if (!(o instanceof THREE.Mesh) || ![o.material].flat().some((m: THREE.Material) => m.visible)) return;
          if (['basement_sign', 'storage_sign'].includes(o.name)) signs.push(o as Sign);
          const { index, attributes: { position } } = o.geometry as THREE.BufferGeometry;
          const oneSided = [o.material].flat().every((m: THREE.Material) => m.side === THREE.FrontSide);
          for (let i = 0; i < (index?.count ?? position.count); i += 3) {
            const corner = (k: number) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
            const corners: (typeof drawn)[number]['corners'] = [corner(0), corner(1), corner(2)];
            drawn.push({ mesh: o, box: new THREE.Box3().setFromPoints(corners), corners, oneSided });
          }
        });
      }
    });
    const nameOf = (sign: Sign) => `${sign.name} at ${sign.position.toArray().map((v) => v.toFixed(2))}, turned ${sign.rotation.y.toFixed(2)}`;

    it('from near and far on every approach no letter or arrow is behind a pipe, a lamp or anything else', () => {
      expect([...new Set(drawn.map(({ mesh }) => mesh.name))]).toEqual(expect.arrayContaining(['basement_pipes', 'basement_lamps', 'basement_walls', 'basement_sign_panels']));
      expect(signs).toHaveLength(SIGN_FACES.length + 10);
      const [ray, hit] = [new THREE.Ray(), new THREE.Vector3()];
      const hidden: string[] = [];
      for (const sign of signs) {
        const normal = new THREE.Vector3(0, 0, 1).transformDirection(sign.matrixWorld);
        const right = new THREE.Vector3(1, 0, 0).transformDirection(sign.matrixWorld);
        const { width, height } = sign.geometry.parameters;
        const spot = (away: number, aside: number) => {
          const at = sign.position.clone().addScaledVector(normal, away).addScaledVector(right, aside);
          return below(at.x, at.z);
        };
        let readers = 0;
        for (const away of [1, 1.5, 2, 2.5, 3, 4, 6, 8, 10, 12]) for (const aside of [-1, 0, 1]) {
          const reader = spot(away, aside);
          if (!arcade.interactables.canWalk(spot(0.5, 0), reader)) continue;
          const eye = new THREE.Vector3(reader.x, groundY(reader) + 1.65, reader.z);
          // Higher up the steps than the sign hangs: he comes to it further down.
          if (eye.y > sign.position.y - height / 2) continue;
          readers++;
          const by = new Map<string, number>();
          const between = new THREE.Box3().setFromObject(sign).expandByPoint(eye);
          const near = drawn.filter(({ mesh, box }) => mesh !== sign && box.intersectsBox(between));
          // All over the letters and the arrow, in both lines.
          for (const u of [-0.46, -0.41, -0.35, -0.2, -0.05, 0.1, 0.25, 0.38, 0.43, 0.46]) for (const v of [0.35, 0.17, 0, -0.22, -0.35]) {
            const to = sign.position.clone().addScaledVector(right, u * width).setY(sign.position.y + v * height);
            ray.set(eye, to.clone().sub(eye).normalize());
            const met = near.find(({ corners, oneSided }) =>
              ray.intersectTriangle(...corners, oneSided, hit) && hit.distanceTo(eye) < to.distanceTo(eye) - 0.003);
            if (met) by.set(met.mesh.name, (by.get(met.mesh.name) ?? 0) + 2);
          }
          for (const [what, percent] of by) hidden.push(`${nameOf(sign)}: ${percent}% behind ${what || 'something'} from ${away} m, ${aside} m aside`);
        }
        expect(readers, nameOf(sign)).toBeGreaterThan(1);
      }
      expect(hidden).toEqual([]);
    });

    it('no sign or panel goes through a pipe, a lamp or anything else', () => {
      const met = new Set<string>();
      for (const sign of signs) {
        const hangs = signs.filter((other) => other.position.distanceTo(sign.position) < 0.1);
        // Two faces, with the panel between them.
        const room = hangs.reduce((box, face) => box.expandByObject(face), new THREE.Box3()).expandByScalar(0.004);
        for (const { mesh, box, corners } of drawn) {
          if (hangs.includes(mesh as Sign) || mesh.name === 'basement_sign_panels' || !box.intersectsBox(room)) continue;
          if (room.intersectsTriangle(new THREE.Triangle(...corners))) met.add(`${nameOf(sign)}: ${mesh.name}`);
        }
      }
      expect([...met]).toEqual([]);
    });

    it('every pipe ends inside a wall, and hangs in the open from there to its other end', () => {
      const ground = basementGround(WELLS.map(({ block }) => block));
      // The wall goes on over the electrical room's doors, and the pipes are up there.
      ground.push(...ELECTRICAL_DOORWAYS);
      const lintel = -4 + Math.max(...ELECTRICAL_DOORS.map(({ height }) => height));
      const inGround = ({ x, z }: { x: number; z: number }) => ground.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
      for (const { y, line } of basementPipes()) {
        const name = JSON.stringify(line);
        expect(y, name).toBeGreaterThan(lintel + 0.1);
        expect([inGround(line[0]), inGround(line[line.length - 1])], name).toEqual([true, true]);
        for (let i = 1; i < line.length; i++) {
          const [from, to] = [line[i - 1], line[i]];
          const length = Math.abs(to.x - from.x) + Math.abs(to.z - from.z);
          expect(from.x === to.x || from.z === to.z, name).toBe(true);
          for (let d = i === 1 ? 0.05 : 0; d < length - (i === line.length - 1 ? 0.05 : 0); d += 0.05) {
            expect(inGround({ x: from.x + (to.x - from.x) * d / length, z: from.z + (to.z - from.z) * d / length }), name).toBe(false);
          }
        }
      }
    });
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
