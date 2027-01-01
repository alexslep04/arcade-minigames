import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SCAVENGE_SPOT_ZONES } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import { CASINO_AREA, RESTROOM_AREAS, pocketAreaAt } from '../../src/world/areas';
import { CASINO_PALMS, CASINO_SCONCES, CASINO_SUIT_SIGNS } from '../../src/world/casinoFurnishing';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import { CROWD_BODY_RADIUS_M, SEPARATION_RADIUS_M } from '../../src/world/crowd';
import { areaAt, areaSpec, doorChokepoints, followAreas } from '../../src/world/doorRegistry';
import { EAST_STAIRS, SOUTH_STAIRS, placeOfEye } from '../../src/world/floors';
import { InteractableManager, type DoorInteractableId } from '../../src/world/interactables';
import { createCustomerNpcState, stepNpcAgent, type NpcRestroomContext } from '../../src/world/npcs';
import { ALL_STALL_DOOR_IDS, StallOccupancy, annexOf, type StallDoorId } from '../../src/world/restroomTraffic';
import { SPILL_SPOTS } from '../../src/world/jobSpots';
import { SCAVENGE_SPOTS } from '../../src/world/scavengeSpots';
import { ScavengeProps } from '../../src/world/scavengeProps';
import {
  ARCADE_TV_MOUNTS,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { SECURITY_CAMERAS, cameraSeesPoint, createFeedCamera } from '../../src/world/securityCameras';
import {
  CASINO_ANNEX_ROOT,
  CASINO_RESTROOM_BOUNDS,
  CASINO_STALL_LAYOUT_KS,
  STALL_LOCAL,
  annexLayoutPoint,
  annexWorldPoint,
  casinoStallWorldPoint,
} from '../../src/world/stallLayout';
import { buildArcade, type StaticBox } from './buildArcade';
import { DT, guardArcade } from './guardArcade';
import { createMock2dDocument } from './mock2d';
import { walkGap } from './walkClearance';

type Arcade = Awaited<ReturnType<typeof buildArcade>>;
type Point = { x: number; z: number };

const CASINO_STALLS = ['casino_stall_door_0', 'casino_stall_door_1', 'casino_stall_door_2'] as const;
const DOORWAY = { x: 29.17, z: -12 };
const FAR = { x: 0, z: 0 };
const EYE_Y = 1.65;

/**
 * Every collider past the arcade's west and south walls (the walls included)
 * before the annexes shared a spec: x, y, z and half extents.
 */
const WEST_AND_SOUTH_BOXES: readonly (readonly number[])[] = [
  // V7 cuts the goods lift's doorway into it: the wall on both sides and over it, the lift's door, and the ceiling of its car.
  [-26.075, 2.5, 23.17, 4.925, 2.5, 0.17],
  [-10.625, 2.5, 23.17, 8.725, 2.5, 0.17],
  [-20.25, 3.6, 23.17, 0.9, 1.4, 0.17],
  [-20.25, 1.1, 23.26, 0.9, 1.1, 0.02],
  [-20.25, 2.575, 24.29, 1.2, 0.075, 0.95],
  // V7 cuts the doorway of the South stairs into it: the wall on both sides and over it.
  [4.55, 2.5, 23.17, 4.65, 2.5, 0.17],
  [13.85, 2.5, 23.17, 3.15, 2.5, 0.17],
  [9.95, 3.7, 23.17, 0.75, 1.3, 0.17],
  [-1, 3.8, 23.17, 0.9, 1.2, 0.17],
  [-31.17, 2.5, -17.45, 0.17, 2.5, 6.05],
  [-31.17, 2.5, 6.95, 0.17, 2.5, 16.55],
  [-31.17, 3.8, -10.5, 0.17, 1.2, 0.9],
  [-34.72, 1.9, -16.17, 3.72, 1.9, 0.17],
  [-34.72, 1.9, -4.83, 3.72, 1.9, 0.17],
  [-38.27, 1.9, -10.5, 0.17, 1.9, 5.67],
  [-31.06, 1.26, -10.5, 0.1, 1.26, 0.9],
  [-31.72, 0.45, -7.2, 0.36, 0.45, 1.62],
  [-6.67, 1.9, 26.72, 0.17, 1.9, 3.72],
  [4.67, 1.9, 26.72, 0.17, 1.9, 3.72],
  [-1, 1.9, 30.27, 5.67, 1.9, 0.17],
  [-1, 1.26, 23.06, 0.9, 1.26, 0.1],
  [2.3, 0.45, 23.72, 1.62, 0.45, 0.36],
  [-36.95, 1.05, -15.45, 1.04, 1.05, 0.05],
  [-36.95, 1.05, -14.15, 1.04, 1.05, 0.05],
  [-37.65, 0.45, -14.8, 0.32, 0.45, 0.25],
  [-35.93, 1.1, -14.8, 0.08, 1.1, 0.56],
  [-36.95, 1.05, -13.55, 1.04, 1.05, 0.05],
  [-36.95, 1.05, -12.25, 1.04, 1.05, 0.05],
  [-37.65, 0.45, -12.9, 0.32, 0.45, 0.25],
  [-35.93, 1.1, -12.9, 0.08, 1.1, 0.56],
  [-36.95, 1.05, -11.65, 1.04, 1.05, 0.05],
  [-36.95, 1.05, -10.35, 1.04, 1.05, 0.05],
  [-37.65, 0.45, -11, 0.32, 0.45, 0.25],
  [-35.93, 1.1, -11, 0.08, 1.1, 0.56],
  [-36.95, 1.05, -9.75, 1.04, 1.05, 0.05],
  [-36.95, 1.05, -8.45, 1.04, 1.05, 0.05],
  [-37.65, 0.45, -9.1, 0.32, 0.45, 0.25],
  [-35.93, 1.1, -9.1, 0.08, 1.1, 0.56],
  [-36.95, 1.05, -7.85, 1.04, 1.05, 0.05],
  [-36.95, 1.05, -6.55, 1.04, 1.05, 0.05],
  [-37.65, 0.45, -7.2, 0.32, 0.45, 0.25],
  [-35.93, 1.1, -7.2, 0.08, 1.1, 0.56],
  [-5.95, 1.05, 28.95, 0.05, 1.05, 1.04],
  [-4.65, 1.05, 28.95, 0.05, 1.05, 1.04],
  [-5.3, 0.45, 29.65, 0.25, 0.45, 0.32],
  [-5.3, 1.1, 27.93, 0.56, 1.1, 0.08],
  [-4.05, 1.05, 28.95, 0.05, 1.05, 1.04],
  [-2.75, 1.05, 28.95, 0.05, 1.05, 1.04],
  [-3.4, 0.45, 29.65, 0.25, 0.45, 0.32],
  [-3.4, 1.1, 27.93, 0.56, 1.1, 0.08],
  [-2.15, 1.05, 28.95, 0.05, 1.05, 1.04],
  [-0.85, 1.05, 28.95, 0.05, 1.05, 1.04],
  [-1.5, 0.45, 29.65, 0.25, 0.45, 0.32],
  [-1.5, 1.1, 27.93, 0.56, 1.1, 0.08],
  [-0.25, 1.05, 28.95, 0.05, 1.05, 1.04],
  [1.05, 1.05, 28.95, 0.05, 1.05, 1.04],
  [0.4, 0.45, 29.65, 0.25, 0.45, 0.32],
  [0.4, 1.1, 27.93, 0.56, 1.1, 0.08],
  [1.65, 1.05, 28.95, 0.05, 1.05, 1.04],
  [2.95, 1.05, 28.95, 0.05, 1.05, 1.04],
  [2.3, 0.45, 29.65, 0.25, 0.45, 0.32],
  [2.3, 1.1, 27.93, 0.56, 1.1, 0.08],
];

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const covers = (b: StaticBox, x: number, y: number, z: number) =>
  Math.abs(x - b.x) <= b.hx && Math.abs(y - b.y) <= b.hy && Math.abs(z - b.z) <= b.hz;

describe('the casino restroom (V4E)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Arcade;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => mock.restore());

  /** Swings `ids` fully open or shut. */
  const swing = (open: boolean, ids: Iterable<string> = arcade.doors.keys()) => {
    for (const id of ids) {
      const { pivot, openAngle, closedAngle } = arcade.doors.get(id);
      pivot.rotation.y = open ? openAngle : closedAngle;
      pivot.updateMatrixWorld(true);
    }
  };
  /** What the arcade registered under `id`. */
  const registered = (id: string) =>
    (arcade.interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects.get(id)!;
  /** Everything solid at body height but the doors' leaves. */
  const solids = () => {
    const leaves = new Set([...arcade.doors.values()].map((d) => d.collider.id - 1));
    return arcade.staticBoxes.filter((b, i) => !leaves.has(i) && b.y + b.hy > 0.1 && b.y - b.hy < 1.8);
  };

  it('the casino annex mirrors the West layout half a turn', () => {
    expect(CASINO_ANNEX_ROOT).toEqual({ x: -2.0, z: -22.5 });
    const entry = annexWorldPoint('casino', { x: -32.2, z: -10.5 });
    expect(entry.x).toBeCloseTo(30.2, 6);
    expect(entry.z).toBeCloseTo(-12.0, 6);
    for (const annex of ['west', 'south', 'casino'] as const) {
      const back = annexLayoutPoint(annex, annexWorldPoint(annex, { x: -33.4, z: -9.1 }));
      expect(back.x, annex).toBeCloseTo(-33.4, 6);
      expect(back.z, annex).toBeCloseTo(-9.1, 6);
    }
    expect(CASINO_STALL_LAYOUT_KS).toEqual([1, 2, 3]);
    ([-9.6, -11.5, -13.4] as const).forEach((z, i) => {
      const door = casinoStallWorldPoint(i as 0 | 1 | 2, STALL_LOCAL.doorZ);
      expect(door.x).toBeCloseTo(33.93, 6);
      expect(door.z).toBeCloseTo(z, 6);
      expect(arcade.world.getStallDoorCenter(CASINO_STALLS[i])).toEqual(door);
    });
    // The shell's corners land on the bounds.
    const { minX, maxX, minZ, maxZ, doorZMin, doorZMax } = CASINO_RESTROOM_BOUNDS;
    expect([minX, maxX, minZ, maxZ, doorZMin, doorZMax]).toEqual([29.0, 36.1, -15.9, -8.5, -12.9, -11.1]);
    for (const [x, z] of [[minX + 1, minZ - 0.17], [minX + 1, maxZ + 0.17], [maxX + 0.17, -12.2]]) {
      expect(arcade.staticBoxes.filter((b) => covers(b, x, 1, z)), `${x}, ${z}`).toHaveLength(1);
    }
    for (const [x, z] of [[minX + 1.5, minZ + 0.1], [minX + 1, maxZ - 0.1], [maxX - 0.1, -8.7]]) {
      expect(arcade.staticBoxes.filter((b) => covers(b, x, 1, z)), `${x}, ${z}`).toHaveLength(0);
    }
  });

  it('builds three casino stalls with doors that open and lock like the others', async () => {
    expect(ALL_STALL_DOOR_IDS.slice(10)).toEqual(CASINO_STALLS);
    expect(ALL_STALL_DOOR_IDS.map(annexOf)).toEqual(
      [...Array(5).fill('west'), ...Array(5).fill('south'), ...Array(3).fill('casino')]);
    const { world, doors, staticBoxes } = arcade;
    const west = doors.get('stall_door_1');
    for (const id of CASINO_STALLS) {
      const door = doors.get(id);
      expect(registered(id), id).toBe(door.pivot);
      expect([door.closedAngle, door.openAngle, door.outer]).toEqual([west.closedAngle, west.openAngle, false]);
      const box = staticBoxes[door.collider.id - 1];
      const centre = world.getStallDoorCenter(id);
      expect(near(box, centre), id).toBeLessThan(1e-6);
      expect([box.hx, box.hz], id).toEqual([STALL_LOCAL.doorHalf.along, STALL_LOCAL.doorHalf.across]);
      expect(world.isInDoorway(centre), id).toBe(true);
      // The leaf hangs in its collider, and opens out into the hallway, away from the toilet.
      const leaf = () => new THREE.Box3().setFromObject(door.pivot).getCenter(new THREE.Vector3());
      expect(near(leaf(), centre), id).toBeLessThan(0.15);
      swing(true, [id]);
      expect(leaf().x, id).toBeLessThan(centre.x - 0.3);
      swing(false, [id]);

      expect(world.toggleDoor(id), id).toBe(true);
      expect(world.getDoorOpenStates()[id], id).toBe(true);
      expect(world.toggleDoor(id), id).toBe(false);
      world.setStallDoorState(id, false, true);
      expect(world.toggleDoor(id), id).toBe(false);
      expect(world.getLockedDoors(), id).toContain(id);
      world.setStallDoorState(id, false, false);
      expect(world.openDoorForGuard(id), id).toBe(false);
      expect(world.openDoorForWorker(id), id).toBe(false);
    }
  });

  it("the West and South annexes' colliders are unchanged", async () => {
    const boxes = arcade.staticBoxes.filter((b) => b.y > 0 && (b.x < -31 || b.z > 23) &&
      // The South stairs' well stands beside the annex, their door and its frame in the wall (V7).
      !(b.x > SOUTH_STAIRS.well.block.minX && b.z > SOUTH_STAIRS.well.block.minZ) &&
      !(Math.abs(b.x - 9.95) < 0.75 && b.y + b.hy <= 2.4 + 1e-6));
    expect(boxes).toHaveLength(WEST_AND_SOUTH_BOXES.length);
    for (const row of WEST_AND_SOUTH_BOXES) {
      const same = boxes.filter((b) => [b.x, b.y, b.z, b.hx, b.hy, b.hz].every((v, i) => Math.abs(v - row[i]) < 1e-4));
      expect(same, row.join()).toHaveLength(1);
    }
  });

  it('no annex end wall shows its end in the plane of the arcade wall it meets', () => {
    // Each annex's two end walls: a point inside, and the arcade wall's face with the way into the annex.
    const walls: [string, THREE.Vector3, 'x' | 'z', number, 1 | -1][] = [
      ['west north', new THREE.Vector3(-34.5, 1, -16.17), 'x', -31, -1],
      ['west south', new THREE.Vector3(-34.5, 1, -4.83), 'x', -31, -1],
      ['south west', new THREE.Vector3(-6.67, 1, 26.5), 'z', 23, 1],
      ['south east', new THREE.Vector3(4.67, 1, 26.5), 'z', 23, 1],
      ['casino north', new THREE.Vector3(32.5, 1, -16.07), 'x', 29, 1],
      ['casino south', new THREE.Vector3(32.5, 1, -8.33), 'x', 29, 1],
    ];
    const boxes: THREE.Box3[] = [];
    arcade.scene.traverse((o) => { if (o instanceof THREE.Mesh) boxes.push(new THREE.Box3().setFromObject(o)); });
    for (const [name, inside, axis, face, inward] of walls) {
      const [wall, ...others] = boxes.filter((b) => b.containsPoint(inside));
      expect(others, name).toEqual([]);
      const end = inward > 0 ? wall.min[axis] : wall.max[axis];
      expect((end - face) * inward, name).toBeCloseTo(0.02, 6);
    }
  });

  it('the doorway is clear: wall, trim and lintel split, TV, sconces and slots untouched', async () => {
    const { scene, staticBoxes, doors } = arcade;
    const leaf = doors.get('casino_restroom_door').collider.id - 1;
    const at = (x: number, y: number, z: number) => staticBoxes.filter((b, i) => i !== leaf && covers(b, x, y, z));
    for (const z of [-12.85, -12, -11.15]) {
      for (const y of [0.1, 1.05, 2.5]) expect(at(29.17, y, z), `${y}, ${z}`).toEqual([]);
      expect(at(29.17, 2.7, z), `lintel, ${z}`).toHaveLength(1);
    }
    for (const z of [-17, -12.95, -11.05, 17]) expect(at(29.17, 1.05, z), `wall, ${z}`).toHaveLength(1);

    // What shows: nothing but the door and its frame stands in the opening, seen from the casino.
    const visible: THREE.Box3[] = [];
    scene.updateMatrixWorld(true);
    const door = doors.get('casino_restroom_door').pivot as THREE.Object3D;
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === door) return;
      visible.push(new THREE.Box3().setFromObject(o));
    });
    const opening = new THREE.Box3(new THREE.Vector3(28.9, 0.1, -12.8), new THREE.Vector3(29.4, 2.5, -11.2));
    expect(visible.filter((b) => b.intersectsBox(opening))).toEqual([]);

    // The sign hangs between the first slot machine and the spade sign, clear of everything on the wall.
    const sign = scene.getObjectByName('casino_restroom_sign')!;
    const signBox = new THREE.Box3().setFromObject(sign);
    expect(signBox.max.z - signBox.min.z).toBeCloseTo(1.6, 6);
    expect((signBox.max.y + signBox.min.y) / 2).toBeCloseTo(3.05, 6);
    const tv = ARCADE_TV_MOUNTS.find((m) => m.id === 'tv_wall_lucky_lounge')!;
    expect(tv).toMatchObject({ x: 29.0 - 0.33, y: 3.1, z: 0 });
    for (const name of ['casino_sconce_2', 'casino_sconce_3', ...CASINO_SUIT_SIGNS.map((_, i) => `casino_suit_sign_${i}`)]) {
      const box = new THREE.Box3().setFromObject(scene.getObjectByName(name)!);
      expect(box.intersectsBox(signBox), name).toBe(false);
      expect(box.intersectsBox(opening), name).toBe(false);
    }
    expect(CASINO_SCONCES.filter((s) => s.x > 28).map((s) => s.z)).toEqual([-3.5, 3.5]);
    expect(CASINO_PALMS[0]).toEqual({ x: 28.4, z: -16.4 });
    [-10, -8.6, -7.2, -5.8, 3, 4.4, 5.8, 7.2].forEach((z, i) => {
      expect(registered(`slots_${i}`).position).toMatchObject({ x: 28.2, z });
    });

    // One light, one floor collider under all of it, level with the arcade's.
    const light = scene.getObjectByName('casino_restroom_light') as THREE.PointLight;
    expect([light.color.getHex(), light.intensity, light.distance, light.decay, light.castShadow])
      .toEqual([0xfff1dc, 14, 10, 1.25, false]);
    const p = light.getWorldPosition(new THREE.Vector3());
    [32.5, 3.45, -12.2].forEach((v, i) => expect(p.toArray()[i]).toBeCloseTo(v, 6));
    const floor = staticBoxes.find((b) => near(b, { x: 32.72, z: -12.2 }) < 1e-6)!;
    expect(floor).toEqual({ x: 32.72, y: -0.3, z: -12.2, hx: 3.72, hy: 0.25, hz: 4.04 });
    // The vanity: two sinks.
    const counter = at(29.72, 0.5, -14.8);
    expect(counter).toHaveLength(1);
    expect(counter[0].x).toBeCloseTo(29.72, 6);
    expect(counter[0].z).toBeCloseTo(-14.8, 6);
  });

  it('every new customer and guard edge is walkable; guard nodes 49–57 keep their positions', async () => {
    const { interactables, world } = arcade;
    const customer = createCustomerNavigationGraph();
    const guard = createGuardNavigationGraph();
    const table: [number, number, number[], StallDoorId?][] = [
      [27.6, -12.0, [28, 29, 60]], [30.2, -12.0, [59, 62, 63]],
      [31.4, -9.6, [62, 64]], [31.4, -11.5, [60, 61, 63, 65]], [31.4, -13.4, [60, 62, 66]],
      [34.9, -9.6, [61], CASINO_STALLS[0]], [34.9, -11.5, [62], CASINO_STALLS[1]], [34.9, -13.4, [63], CASINO_STALLS[2]],
    ];
    expect(customer).toHaveLength(59 + table.length + 16 + 2 + 6);
    table.forEach(([x, z, neighbors, stallId], i) => {
      const node = customer[59 + i];
      expect(near(node, { x, z }), `customer ${59 + i}`).toBeLessThan(1e-6);
      expect([...node.neighbors].sort((a, b) => a - b), `customer ${59 + i}`).toEqual(neighbors);
      expect([node.zone, node.stallId]).toEqual(['casino_restroom', stallId]);
    });
    expect(guard).toHaveLength(151);
    expect(guard.slice(49, 58).map(({ x, z }) => [x, z])).toEqual([
      [-7.2, -21.2], [-7.2, -24.6], [-12.65, -21.2], [-12.65, -24.6],
      [11.4, -17.5], [14.4, -17.5], [15.3, -20], [-15.3, -27.9], [-15.3, -30.0],
    ]);
    ([[28, 29, 59], [58, 61, 62], [61], [59, 60, 62], [59, 61]] as const).forEach((neighbors, i) => {
      const node = guard[58 + i];
      expect(near(node, customer[59 + i]), `guard ${58 + i}`).toBeLessThan(1e-6);
      expect([...node.neighbors].sort((a, b) => a - b), `guard ${58 + i}`).toEqual([...neighbors]);
      expect(node.zone).toBe('casino_restroom');
      expect(node.stallId).toBeUndefined();
    });
    for (const i of [28, 29, 58, 59, 60, 61, 62]) {
      for (const j of guard[i].neighbors) {
        expect(guard[j].neighbors, `${j} <-> ${i}`).toContain(i);
        expect(interactables.canWalk(guard[i], guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
      }
    }
    swing(true);
    for (let i = 59; i < 67; i++) {
      for (const j of customer[i].neighbors) {
        expect(customer[j].neighbors, `${j} <-> ${i}`).toContain(i);
        expect(interactables.canWalk(customer[i], customer[j]), `customer ${i} -> ${j}`).toBe(true);
        // A body fits all along it, the open leaves aside.
        expect(walkGap(customer[i], customer[j], solids()), `customer ${i} -> ${j}`)
          .toBeGreaterThan(CROWD_BODY_RADIUS_M);
      }
    }
    swing(false);
    // One new place to take turns: the door. No gap inside, so nobody at a stall holds up the hallway.
    const inside = world.getChokepoints().filter((c) => near(c, { x: 32.5, z: -12.2 }) < 6);
    expect(inside).toEqual([{ id: 'casino_restroom_door', ...DOORWAY }]);
    expect(world.getChokepoints()).toHaveLength(doorChokepoints().length + 1);
  });

  it('guards search the casino restroom from the spine and never enter a stall', async () => {
    const points = areaSpec('casino_restroom').searchPoints;
    const expected = [[30.2, -12.0], [31.4, -9.6], [31.4, -13.4], [31.4, -14.9]];
    expect(points).toHaveLength(4);
    points.forEach((p, i) => {
      expect(near(p, { x: expected[i][0], z: expected[i][1] })).toBeLessThan(1e-6);
      expect(p.yaw).toBe(Math.PI / 2);
    });
    expect(followAreas().map((a) => a.id)).toContain('casino_restroom');

    const { guards, guard, world, interactables, opened, search, nodes } = await guardArcade({ x: 26, z: -12 });
    // Seen in the doorway, running in.
    guards.investigateAt({ x: 28.4, z: -12 }, 1, { x: 1, z: 0 });
    expect(guard.mode).toBe('investigating');
    const { looked, seconds } = search(points);
    expect(looked.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(seconds).toBeLessThan(12);
    expect([...new Set(opened)]).toEqual(['casino_restroom_door']);
    for (const id of CASINO_STALLS) {
      expect(isGuardOpenableDoor(id)).toBe(false);
      expect(world.isDoorOpen(id)).toBe(false);
      const interior = world.getStallInteriorPoint(id);
      expect(nodes.some((n) => interactables.canWalk(n, interior, isGuardOpenableDoor)), id).toBe(false);
    }
  });

  /** The live arcade's stall doors, as main.ts hands them to the customers. */
  function restroomContext(): NpcRestroomContext & { occupancy: StallOccupancy } {
    const { world } = arcade;
    return {
      occupancy: new StallOccupancy(),
      canCloseStall: () => true,
      setStallDoor: (id, open, locked) => world.setStallDoorState(id, open, locked),
      isStallDoorOpen: (id) => world.isDoorOpen(id),
      stallDoorCenter: (id) => world.getStallDoorCenter(id),
    };
  }

  it('a casino customer visits the casino restroom and uses a casino stall', () => {
    const { world, interactables } = arcade;
    const nodes = createCustomerNavigationGraph();
    const state = createInitialState(() => 0.5);
    const ctx = restroomContext();
    const rng = () => 0;
    const customer = (at: Point) => {
      const one = createCustomerNpcState('npc-wc', at.x, at.z);
      one.floor = at.x >= CASINO_AREA.minX ? 1 : 0;
      one.activity = 'lounging';
      return one;
    };

    // At a slot machine when the need comes.
    const npc = customer({ x: 27.3, z: -8.6 });
    const step = () => {
      const from = { x: npc.x, z: npc.z, floor: npc.floor };
      stepNpcAgent(npc, 0.05, nodes, [], null, undefined, rng, ctx);
      world.updateOuterDoorTraffic([npc], FAR, [], 0.05);
      world.update(0.05, state);
      // Doors still swinging aside: he opens the outer one 2 m off, walking up to it.
      expect(interactables.canWalk(from, npc, () => true), `${npc.x}, ${npc.z}`).toBe(true);
    };
    const runUntil = (done: () => boolean, seconds: number) => {
      for (let t = 0; t < seconds && !done(); t += 0.05) step();
      return done();
    };
    step();
    expect(npc.targetStallId).toBe('casino_stall_door_0');
    expect(world.isDoorOpen('casino_stall_door_0')).toBe(true);
    let doorHeld = false;
    expect(runUntil(() => {
      if (near(npc, DOORWAY) < 0.3) doorHeld = world.isDoorOpen('casino_restroom_door');
      return npc.activity === 'using_stall';
    }, 60)).toBe(true);
    expect(doorHeld).toBe(true);
    expect(near(npc, world.getStallInteriorPoint('casino_stall_door_0'))).toBeLessThan(1e-6);
    expect(Math.sin(npc.yaw)).toBeCloseTo(-1, 6); // facing the stall door, west of him
    expect(world.isDoorLocked('casino_stall_door_0')).toBe(true);
    expect(ctx.occupancy.isLocked('casino_stall_door_0')).toBe(true);
    // Out again: the stall shuts behind him, unlocked, then the outer door once he is gone.
    expect(runUntil(() => npc.activity !== 'using_stall', 7)).toBe(true);
    expect(npc.targetStallId).toBeNull();
    expect(runUntil(() => npc.x < 26, 10)).toBe(true);
    expect([world.isDoorOpen('casino_stall_door_0'), world.isDoorLocked('casino_stall_door_0')]).toEqual([false, false]);
    expect(world.isDoorOpen('casino_restroom_door')).toBe(false);
    expect(ctx.occupancy.freeStalls()).toEqual(ALL_STALL_DOOR_IDS);

    /** The stall a customer at `at` heads for. */
    const pick = (at: Point) => {
      const one = customer(at);
      stepNpcAgent(one, 0.01, nodes, [], null, undefined, rng, ctx);
      const id = one.targetStallId!;
      if (id) {
        ctx.occupancy.release(id, one.id);
        world.setStallDoorState(id, false, false);
      }
      return id;
    };
    expect(pick({ x: CASINO_AREA.minX, z: 0 })).toBe('casino_stall_door_0');
    expect(pick({ x: CASINO_AREA.minX - 0.1, z: 0 })).toBe('stall_door_0');
    // Some casino stalls taken: the next one. All taken: anywhere, as before.
    ctx.occupancy.reserve('casino_stall_door_0', 'other');
    ctx.occupancy.setPlayerStall('casino_stall_door_1');
    expect(pick({ x: 23, z: 0 })).toBe('casino_stall_door_2');
    ctx.occupancy.setOutOfOrder(['casino_stall_door_2']);
    expect(pick({ x: 23, z: 0 })).toBe('stall_door_0');
  });

  it('a stall pick draws once, wherever the customer is', () => {
    const occupancy = new StallOccupancy();
    const rng = vi.fn(() => 0.999);
    expect(occupancy.pickFree(rng, 'casino')).toBe('casino_stall_door_2');
    expect(occupancy.pickFree(rng, 'south')).toBe('south_stall_door_4');
    expect(occupancy.pickFree(rng)).toBe('casino_stall_door_2');
    for (const id of CASINO_STALLS) occupancy.reserve(id, id);
    expect(occupancy.pickFree(rng, 'casino')).toBe('south_stall_door_4');
    expect(rng).toHaveBeenCalledTimes(4);
  });

  it('getPlayerRestroom and getPlayerStallState report the casino restroom and its stalls', async () => {
    const { world } = arcade;
    expect(world.getPlayerRestroom({ x: 31.4, z: -12 })).toBe('casino_restroom');
    expect(world.getPlayerRestroom({ x: 28.5, z: -12 })).toBeNull();
    expect(world.getPlayerStallState({ x: 31.4, z: -12 }))
      .toEqual({ insideStall: false, doorClosed: false, restroom: 'casino', doorId: null });
    CASINO_STALLS.forEach((id, i) => {
      const inside = world.getStallInteriorPoint(id);
      expect(near(inside, { x: 34.9, z: [-9.6, -11.5, -13.4][i] }), id).toBeLessThan(1e-6);
      expect(world.getPlayerRestroom(inside), id).toBe('casino_restroom');
      expect(world.getPlayerStallState(inside), id)
        .toEqual({ insideStall: true, doorClosed: true, restroom: 'casino', doorId: id });
      expect(world.getPlayerStallState({ x: 35.95, z: inside.z }), id).toMatchObject({ insideStall: true, doorId: id });
      expect(world.getPlayerStallState({ x: 33.8, z: inside.z }).insideStall, id).toBe(false);
      world.setStallDoorState(id, true, false);
      expect(world.getPlayerStallState(inside).doorClosed, id).toBe(false);
      world.setStallDoorState(id, false, false);
    });
  });

  it('pocketAreaAt counts the casino restroom as restroom', () => {
    const { minX, maxX, minZ, maxZ } = CASINO_RESTROOM_BOUNDS;
    expect(RESTROOM_AREAS[2]).toEqual({ minX, maxX, minZ, maxZ });
    expect(pocketAreaAt(31.4, -12)).toBe('restroom');
    expect(pocketAreaAt(34.9, -9.6)).toBe('restroom');
    expect(pocketAreaAt(28, -12)).toBe('arcade');
    expect(pocketAreaAt(28, -12, 1)).toBe('casino');
    expect(areaAt({ x: 31.4, z: -12 })).toMatchObject(
      { id: 'casino_restroom', kind: 'restroom', customers: true, workers: true, guardFollow: true });
  });

  it('no camera sees into the casino restroom', async () => {
    const spots = createCustomerNavigationGraph().slice(60, 67);
    expect(spots).toHaveLength(7);
    for (const open of [false, true]) {
      swing(open);
      for (const { x, z } of spots) {
        const eye = new THREE.Vector3(x, EYE_Y, z);
        expect(SECURITY_CAMERAS.filter((cam) => cameraSeesPoint(cam, eye, arcade.interactables)).map((c) => c.id),
          `${x}, ${z}, doors ${open ? 'open' : 'shut'}`).toEqual([]);
        expect(arcade.populated.securityCameras.sees(eye)).toBe(false);
      }
    }
    swing(false);
  });

  it('the 25th scavenge spot sits by the casino sink and is registered', async () => {
    expect(SCAVENGE_SPOTS).toHaveLength(25);
    expect(SCAVENGE_SPOTS[24]).toEqual({ x: 29.7, y: 0.92, z: -14.3, zone: 'restroom', where: 'by the sink' });
    expect(SCAVENGE_SPOT_ZONES[24]).toBe('restroom');
    const props = new ScavengeProps(arcade.scene, arcade.interactables);
    props.sync({
      ...createInitialState(() => 0.5),
      phase: 'shift',
      scavenge: { spots: [{ spot: 24, find: { kind: 'cash', cents: 50 }, found: false }] },
    });
    expect(registered('scavenge_24').getWorldPosition(new THREE.Vector3()).toArray()).toEqual([29.7, 0.92, -14.3]);
    props.dispose();
  });

  it('the casino spill lies on open floor, clear of the fixtures and of every door as it swings', () => {
    const spot = SPILL_SPOTS[8];
    const { minX, maxX, minZ, maxZ } = CASINO_RESTROOM_BOUNDS;
    expect(spot.x > minX && spot.x < maxX && spot.z > minZ && spot.z < maxZ).toBe(true);
    expect(areaAt(spot)?.id).toBe('casino_restroom');
    const puddle = 0.42;
    expect(walkGap(spot, spot, solids())).toBeGreaterThan(puddle);
    for (const id of ['casino_restroom_door', ...CASINO_STALLS] as const) {
      const { pivot, openAngle, closedAngle } = arcade.doors.get(id);
      const hinge = pivot.getWorldPosition(new THREE.Vector3());
      // As far as the leaf's far edge ever reaches from its hinge.
      swing(false, [id]);
      const { min, max } = new THREE.Box3().setFromObject(pivot);
      const reach = Math.max(...[min.x, max.x].flatMap((x) => [min.z, max.z].map((z) => near(hinge, { x, z }))));
      expect(openAngle, id).not.toBe(closedAngle);
      expect(near(hinge, spot) - reach, id).toBeGreaterThan(puddle);
    }
    // The way in is past the open leaf to the spine, then along it.
    swing(true, ['casino_restroom_door']);
    const way = [{ x: 27.6, z: -12 }, { x: 30.2, z: -12 }, { x: 31.4, z: -11.5 }, spot];
    way.slice(1).forEach((to, i) => expect(arcade.interactables.canWalk(way[i], to), `leg ${i}`).toBe(true));
    swing(false, ['casino_restroom_door']);
  });

  it('the casino restroom door swings into the annex and holds for whoever is in it', () => {
    const { world, doors, interactables } = arcade;
    const id: DoorInteractableId = 'casino_restroom_door';
    const door = doors.get(id);
    swing(true, [id]);
    const leaf = new THREE.Box3().setFromObject(door.pivot);
    expect(leaf.min.x).toBeGreaterThan(28.9);
    expect(leaf.max.x).toBeGreaterThan(30.5);
    // Clear of the way through.
    expect(interactables.canWalk({ x: 27.6, z: -12 }, { x: 30.2, z: -12 })).toBe(true);
    swing(false, [id]);
    expect(interactables.canWalk({ x: 27.6, z: -12 }, { x: 30.2, z: -12 })).toBe(false);
    expect(interactables.blockingDoors({ x: 27.6, z: -12 }, { x: 30.2, z: -12 })).toEqual([id]);
    expect(world.toggleDoor(id)).toBe(true);
    world.updateOuterDoorTraffic([], DOORWAY);
    expect(world.toggleDoor(id)).toBe(false);
    expect(world.isDoorOpen(id)).toBe(false);
  });

  it('V5C: a customer walks from the casino\'s South end to each stall and back out', () => {
    const { world, interactables } = arcade;
    const nodes = createCustomerNavigationGraph();
    const state = createInitialState(() => 0.5);
    for (const id of CASINO_STALLS) {
      const ctx = restroomContext();
      for (const other of CASINO_STALLS) if (other !== id) ctx.occupancy.reserve(other, 'other');
      const npc = createCustomerNpcState('npc-south', nodes[34].x, nodes[34].z);
      npc.floor = 1;
      npc.activity = 'lounging';
      const runUntil = (done: () => boolean, seconds: number) => {
        for (let t = 0; t < seconds; t += 0.05) {
          const from = { x: npc.x, z: npc.z, floor: npc.floor };
          stepNpcAgent(npc, 0.05, nodes, [], null, undefined, () => 0, ctx);
          world.updateOuterDoorTraffic([npc], FAR, [], 0.05);
          world.update(0.05, state);
          expect(interactables.canWalk(from, npc, () => true), `${id}: ${npc.x}, ${npc.z}`).toBe(true);
          if (done()) return true;
        }
        return false;
      };
      expect(runUntil(() => npc.activity === 'using_stall', 75), id).toBe(true);
      expect(npc.targetStallId).toBe(id);
      expect(near(npc, world.getStallInteriorPoint(id)), id).toBeLessThan(1e-6);
      expect(runUntil(() => npc.activity !== 'using_stall' && npc.x < 28, 20), `${id}, out again`).toBe(true);
      expect(world.isDoorLocked(id), id).toBe(false);
    }
    swing(false);
  });

  it('V5C: from every slot machine and table a customer starts for a stall on his own side of the wall', () => {
    const { interactables, populated } = arcade;
    const { casinoSeatSpots } = populated as unknown as { casinoSeatSpots: CasinoSeatSpot[] };
    const nodes = createCustomerNavigationGraph();
    const from = casinoSeatSpots.flatMap((s) => [s.approach, ...(s.id.startsWith('slots') ? [s] : [])]);
    expect(from.length).toBeGreaterThan(40);
    for (const { x, z } of from) {
      const npc = createCustomerNpcState('npc-start', x, z);
      npc.floor = 1;
      npc.activity = 'lounging';
      stepNpcAgent(npc, 0.001, nodes, [], null, undefined, () => 0, restroomContext());
      expect(npc.targetStallId, `${x}, ${z}`).toBe('casino_stall_door_0');
      const way = [{ x, z, floor: npc.floor }, { x: npc.targetX, z: npc.targetZ, floor: npc.floor }];
      expect(interactables.canWalk(way[0], way[1]), `${x}, ${z} -> ${npc.targetX}, ${npc.targetZ}`).toBe(true);
    }
    swing(false);
    for (const id of CASINO_STALLS) arcade.world.setStallDoorState(id, false, false);
  });

  it('V5C: a guard follows the player to the last stall and catches him in it', async () => {
    const { guards, guard, world, step, opened, caught } = await guardArcade({ x: 26, z: -3 });
    const last = 'casino_stall_door_2';
    const spine = createCustomerNavigationGraph()[63];
    world.setStallDoorState(last, true, false);
    guards.alert({ x: 26, z: -11 });
    const route = [{ x: 27.6, z: -12 }, { x: 30.2, z: -12 }, { x: spine.x, z: spine.z }, world.getStallInteriorPoint(last)];
    const player = new THREE.Vector3(26, 1.65, -11.5);
    let seconds = 0;
    while (caught.mock.calls.length === 0 && seconds < 20) {
      // The player opens the door for himself and runs, until he is in the stall.
      const next = route[0];
      if (next) {
        const left = near(player, next);
        const go = Math.min(1, 4 * DT / left);
        player.set(player.x + (next.x - player.x) * go, 1.65, player.z + (next.z - player.z) * go);
        if (go === 1) route.shift();
      }
      step(player, true, [placeOfEye(player)]);
      seconds += DT;
    }
    expect(route).toEqual([]);
    expect(caught).toHaveBeenCalled();
    expect(near(guard, player)).toBeLessThan(2);
    expect(areaAt(guard)?.id).toBe('casino_restroom');
    expect(opened.every((id) => id === 'casino_restroom_door')).toBe(true);
  });

  it('V5C: neither cone nor feed shows any point of the restroom, however far its door is open', () => {
    const { minX, maxX, minZ, maxZ } = CASINO_RESTROOM_BOUNDS;
    // From the inner face of the 0.34 m wall, out to every other wall.
    const points: THREE.Vector3[] = [];
    for (let x = minX + 0.34; x <= maxX; x += 0.2) {
      for (let z = minZ; z <= maxZ + 1e-9; z += 0.2) for (const y of [0.05, 0.8, EYE_Y, 2.3]) points.push(new THREE.Vector3(x, y, z));
    }
    // The opening itself, whatever its door hides.
    const opening: THREE.Vector3[] = [];
    for (let z = -12.9; z <= -11.1 + 1e-9; z += 0.1) for (let y = 0; y <= 2.6 + 1e-9; y += 0.1) opening.push(new THREE.Vector3(29.17, y, z));
    const open = new InteractableManager();
    const views = SECURITY_CAMERAS.filter((cam) => cam.zone === 'casino').map((cam) => {
      const camera = createFeedCamera(cam);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      return { cam, camera, frustum };
    });
    expect(views).toHaveLength(2);
    for (const { cam, frustum } of views) {
      expect(opening.filter((at) => cameraSeesPoint(cam, at, open) || frustum.containsPoint(at)), cam.id).toEqual([]);
    }
    const seen: string[] = [];
    const { pivot, openAngle, closedAngle } = arcade.doors.get('casino_restroom_door');
    for (const share of [0, 0.25, 0.5, 0.75, 1]) {
      pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
      pivot.updateMatrixWorld(true);
      for (const { cam, camera, frustum } of views) {
        const p = points.find((at) => cameraSeesPoint(cam, at, arcade.interactables) ||
          (frustum.containsPoint(at) && arcade.interactables.hasLineOfSight(camera.position, at)));
        if (p) seen.push(`${cam.id}, door ${share} open: ${p.toArray().map((v) => v.toFixed(2)).join(', ')}`);
      }
    }
    swing(false);
    expect(seen).toEqual([]);
  });

  it('V5C: the way to the doorway leaves everybody at the Blackjack tables room', () => {
    const { casinoSeatSpots } = arcade.populated as unknown as { casinoSeatSpots: CasinoSeatSpot[] };
    const players = casinoSeatSpots.filter((s) => s.id.startsWith('blackjack'));
    expect(players).toHaveLength(6);
    const nodes = createCustomerNavigationGraph();
    for (const [a, b] of [[30, 29], [28, 59], [29, 59], [59, 60]]) {
      // Nobody who sits there, or lines up behind a seat, has to move for those who walk past.
      for (const s of players) {
        const people = [s, s.entry].map(({ x, z }) => ({ x, y: 1, z, hx: 0, hy: 1, hz: 0 }));
        expect(walkGap(nodes[a], nodes[b], people), `${s.id}, ${a} -> ${b}`).toBeGreaterThan(SEPARATION_RADIUS_M);
      }
      expect(walkGap(nodes[a], nodes[b], solids()), `${a} -> ${b}`).toBeGreaterThan(CROWD_BODY_RADIUS_M);
    }
  });

  it('V5C: the open leaf walls nobody in, in the casino or before the doorway', () => {
    const { doors, interactables, world } = arcade;
    const { pivot, openAngle, closedAngle } = doors.get('casino_restroom_door');
    // It never swings out into the casino.
    for (let k = 0; k <= 10; k++) {
      pivot.rotation.y = closedAngle + (openAngle - closedAngle) * k / 10;
      pivot.updateMatrixWorld(true);
      expect(new THREE.Box3().setFromObject(pivot).min.x, `${k}/10`).toBeGreaterThan(28.9);
    }
    // Wherever one can get away from in the casino with the door shut, one can with it open.
    const nodes = createGuardNavigationGraph();
    const floor = world.getStaticFloor();
    const free = () => {
      const spots: string[] = [];
      for (let x = 24.8; x < 29; x += 0.2) {
        for (let z = -16.8; z < -9; z += 0.2) {
          if (floor.blockedDisc(x, z, 0.35) || !nodes.some((n) => interactables.canWalk({ x, z }, n))) continue;
          spots.push(`${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
      }
      return spots;
    };
    swing(false, ['casino_restroom_door']);
    const shut = free();
    expect(shut.length).toBeGreaterThan(300);
    swing(true, ['casino_restroom_door']);
    expect(free()).toEqual(expect.arrayContaining(shut));
    swing(false, ['casino_restroom_door']);
  });

  it('V5C: the old doorway opens on the stairs down to the vault (V7), with nothing of the old rooms behind it', () => {
    const { scene, staticBoxes } = arcade;
    for (let i = 0; i <= 35; i++) {
      const z = -3.5 + i / 10;
      // Off the very edges of the opening and of its frame.
      if ([-2.9, -1.1].some((edge) => Math.abs(z - edge) < 0.07)) continue;
      const open = z > -2.9 && z < -1.1;
      for (const y of [0.05, 1.3, 2.5, 2.65, 4.9]) {
        expect(staticBoxes.filter((b) => covers(b, 29.17, y, z)), `${y}, ${z}`).toHaveLength(open && y < 2.6 ? 0 : 1);
      }
    }
    // The stairwell with its walls (V7). What is downstairs is under all this.
    const rooms = [{ ...EAST_STAIRS.well.block, minX: -Infinity }];
    const E = 1e-6;
    const isTheirs = (minX: number, maxX: number, minZ: number, maxZ: number) => rooms.some((room) =>
      minX >= room.minX - E && maxX <= room.maxX + E && minZ >= room.minZ - E && maxZ <= room.maxZ + E);
    // No collider, mesh or light of the old room, all of which stood East of the wall. The arcade's own floor runs under it.
    expect(staticBoxes.filter((b) => b.y + b.hy > 0 && b.x + b.hx > 29.35 && b.z + b.hz > -8.15 && b.hx < 30 &&
      !isTheirs(b.x - b.hx, b.x + b.hx, b.z - b.hz, b.z + b.hz))).toEqual([]);
    scene.updateMatrixWorld(true);
    const left: string[] = [];
    scene.traverse((o) => {
      if (o instanceof THREE.Light && o.getWorldPosition(new THREE.Vector3()).x > 29 && o.getWorldPosition(new THREE.Vector3()).y > 0 &&
        o.getWorldPosition(new THREE.Vector3()).z > -8.5) left.push(o.name);
      if (!(o instanceof THREE.Mesh)) return;
      const box = new THREE.Box3().setFromObject(o);
      if (box.max.y > 0.05 && box.max.x > 29.35 && box.max.z > -8.1 && box.min.x > 17 && !isTheirs(box.min.x, box.max.x, box.min.z, box.max.z)) left.push(`${o.name} ${JSON.stringify(box)}`);
    });
    expect(left).toEqual([]);
  });
});
