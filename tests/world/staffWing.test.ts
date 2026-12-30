import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import type { AssetRegistry } from '../../src/world/assets';
import { CROWD_BODY_RADIUS_M, STATIC_GRID_BOUNDS } from '../../src/world/crowd';
import {
  DOOR_SPECS,
  areaAt,
  areaSpec,
  doorSpec,
  followAreas,
  isInStaffArea,
  isLockedRoomNode,
  mayOpen,
  type Rect,
} from '../../src/world/doorRegistry';
import { EMPLOYEE_RESTROOM_BOUNDS } from '../../src/world/employeeRestroom';
import { EMPLOYEE_ROOM_BOUNDS } from '../../src/world/employeeRoom';
import { FLOOR_Y, SOUTH_STAIRS, WEST_STAIRS, distanceOnFloor, floorOf, groundY, inRect, placeOf, placeOfFeet } from '../../src/world/floors';
import { areaSearchSeconds } from '../../src/world/guardSearch';
import { InteractableManager, isOuterDoorId, type DoorInteractableId } from '../../src/world/interactables';
import {
  ArcadeWorld,
  RESTROOM_ANNEX_BOUNDS,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  createWorkerNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { buildStaffWing } from '../../src/world/staffWing';
import {
  ELECTRICAL_CAMERA_MOUNT,
  ELECTRICAL_CAMERA_PANEL,
  ELECTRICAL_DOOR_ID,
  ELECTRICAL_MAIN_PANEL,
  ELECTRICAL_ROOM_BOUNDS,
} from '../../src/world/basementLayout';
import {
  MANAGER_OFFICE_BOUNDS,
  OFFICE_CABINET,
  OFFICE_CHAIR,
  OFFICE_DESK,
  OFFICE_DESK_DRAWER,
  OFFICE_SAFE,
  STAFF_WING_BOUNDS,
  STAFF_WING_CORRIDOR,
  WING_ARCHWAY,
  WING_CORRIDOR_END_X,
  WING_PASSAGE_BOUNDS,
  WING_ROOM_DOORS,
} from '../../src/world/staffWingLayout';
import {
  PRIZE_CAGE_BOUNDS,
  STOCKROOM_BOXES,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_SHELVES,
  STOCKROOM_TICKET_CRATE,
} from '../../src/world/storageLayout';
import { buildArcade, type StaticBox } from './buildArcade';
import { DT, HIDDEN, guardArcade, parkOthers } from './guardArcade';
import { createMock2dDocument } from './mock2d';
import { walkGap } from './walkClearance';

type Arcade = Awaited<ReturnType<typeof buildArcade>>;
type Point = { x: number; z: number };

/** Its own doors, and since V7 the ones off its hallway to the stairs and the Break Room. The electrical room is downstairs, and so is what was in the stockroom. */
const WING_DOORS = ['staff_wing_door', 'office_door', 'staff_wing_west_door', 'west_stairs_door', 'break_room_wing_door'] as const;
const ELECTRICAL = ['electrical_door', 'electrical_storage_door'] as const;
const BASEMENT_Y = FLOOR_Y[-1];
const FAR = { x: 0, z: 0 };
/** Guard node -> the first wing node's index, and the value table's nodes with their neighbours. */
const NODES: [number, number, number, number[]][] = [
  [63, -19.5, -21.2, [16, 64]],
  [64, -19.5, -25, [63, 65, 67]],
  [65, -22.9, -25, [64, 66, 68]],
  [66, -28, -25.4, [65, 69, 95]],
  [67, -19.5, -27.65, [64, 128]],
  [68, -22.9, -28.5, [65]],
  [69, -28, -21.2, [25, 66]],
];
const workerOpens = (id: DoorInteractableId) => mayOpen('worker', doorSpec(id)!.access);

describe('the staff wing (V4E)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Arcade;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => mock.restore());
  beforeEach(() => {
    arcade.world.closeStaffDoors();
    swing(0);
  });

  /** Turns the wing's leaves to `share` of the way open. */
  const swing = (share: number, ids: readonly string[] = WING_DOORS) => {
    for (const id of ids) {
      const { pivot, openAngle, closedAngle } = arcade.doors.get(id);
      pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
      pivot.updateMatrixWorld(true);
    }
  };
  /** Everything solid at body height but the doors' leaves. */
  const solids = (ground = 0): StaticBox[] => {
    const leaves = new Set([...arcade.doors.values()].map((d) => d.collider.id - 1));
    return arcade.staticBoxes.filter((b, i) => !leaves.has(i) && b.y + b.hy > ground + 0.1 && b.y - b.hy < ground + 1.8);
  };
  const boxAt = (id: string): StaticBox => {
    const b = new THREE.Box3().setFromObject(arcade.doors.get(id).pivot.getObjectByName('door_leaf'));
    const c = b.getCenter(new THREE.Vector3());
    const h = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    return { x: c.x, y: c.y, z: c.z, hx: h.x, hy: h.y, hz: h.z };
  };

  it('the wing fits behind the North wall: west of the employee room and its restroom, inside the floor', () => {
    const { minX, maxX, minZ, maxZ, doorXMin, doorXMax, doorHeight } = STAFF_WING_BOUNDS;
    expect([minX, maxX, minZ, maxZ, doorXMin, doorXMax, doorHeight]).toEqual([-30.66, -17.5, -30.3, -23, -20.25, -18.75, 2.6]);
    for (const east of [EMPLOYEE_ROOM_BOUNDS, EMPLOYEE_RESTROOM_BOUNDS]) {
      expect(maxX + 0.34).toBeLessThanOrEqual(east.minX - 0.34 + 0.02 + 1e-9);
    }
    expect(minX - 0.34).toBeGreaterThanOrEqual(-31.0 - 1e-9);
    // Its back wall is on the crowd's grid.
    expect(minZ - 0.34).toBeGreaterThan(STATIC_GRID_BOUNDS.minZ);
    // The West annex starts well South of the wing.
    expect(RESTROOM_ANNEX_BOUNDS.minZ).toBeGreaterThan(maxZ);
    // Ground under every corner, level with the arcade's.
    for (const x of [minX, maxX]) {
      for (const z of [minZ, -27, -23.5]) {
        const under = arcade.staticBoxes.filter((b) => b.y < 0 && b.y > -0.55 && b.y + b.hy < 1 && Math.abs(x - b.x) <= b.hx && Math.abs(z - b.z) <= b.hz);
        // The West stairs go down in its North-West corner (V7).
        if (inRect({ x, z }, WEST_STAIRS.well.block)) {
          expect(under.filter((b) => Math.abs(x - b.x) < b.hx - 1e-6 && Math.abs(z - b.z) < b.hz - 1e-6), `${x}, ${z}`).toEqual([]);
        }
        else expect(under.length, `${x}, ${z}`).toBeGreaterThan(0);
        for (const b of under) expect(b.y + b.hy).toBeCloseTo(-0.05, 6);
      }
    }
  });

  it('the STAFF ONLY doorway is in the North wall at x < -17.5 and walkable', () => {
    const { interactables } = arcade;
    const front = { x: -19.5, z: -21.2 };
    const inside = { x: -19.5, z: -25 };
    expect(STAFF_WING_BOUNDS.doorXMax).toBeLessThan(-17.5);
    expect(interactables.canWalk(front, inside)).toBe(false);
    expect(interactables.blockingDoors(front, inside)).toEqual(['staff_wing_door']);
    expect(interactables.canWalk(front, inside, isGuardOpenableDoor)).toBe(true);
    swing(1);
    expect(interactables.canWalk(front, inside)).toBe(true);
    // Nothing solid but the leaf in the clear opening; a lintel over it; wall either side.
    for (const x of [-20.17, -19.5, -18.83]) expect(walkGap({ x, z: -22.9 }, { x, z: -23.6 }, solids()), `${x}`).toBeGreaterThan(0);
    const covered = (x: number, y: number) => arcade.staticBoxes.some((b) =>
      Math.abs(x - b.x) <= b.hx && Math.abs(y - b.y) <= b.hy && Math.abs(-23.25 - b.z) <= b.hz);
    expect(covered(-19.5, 3)).toBe(true);
    for (const x of [-20.6, -18.4, -13.8, -30]) expect(covered(x, 1), `${x}`).toBe(true);
    // The lobby side is clear out to the waiting spot and the aisle.
    expect(walkGap(front, { x: -17.5, z: -19.5 }, solids())).toBeGreaterThan(0.6);
    expect(walkGap(front, { x: -19.5, z: -23.0 }, solids())).toBeGreaterThan(0.6);
  });

  it('the hallway is 3 m clear between its walls along its whole length (V5C)', () => {
    const walls = solids().filter((b) => b.y - b.hy < 1 && b.y + b.hy > 1);
    /** Where the first solid is, going from the hallway's middle towards `dir`. */
    const face = (x: number, dir: 1 | -1) => {
      const hits = walls.filter((b) => Math.abs(x - b.x) < b.hx && (b.z + 25) * dir > 0).map((b) => b.z - dir * b.hz);
      return dir > 0 ? Math.min(...hits) : Math.max(...hits);
    };
    const inDoorway = (x: number, centre: number) => Math.abs(x - centre) < 0.76;
    let measured = 0;
    for (let x = STAFF_WING_BOUNDS.minX + 0.05; x < WING_CORRIDOR_END_X; x += 0.05) {
      const south = face(x, 1);
      const north = face(x, -1);
      // The frames stand 2 cm proud of the walls; a doorway has no wall to measure to.
      if (!inDoorway(x, -19.5) && !inDoorway(x, -28)) expect(south, `${x}`).toBeCloseTo(-23.5, 6);
      const inArchway = x > WING_ARCHWAY.minX - 0.05 && x < WING_ARCHWAY.maxX + 0.05;
      if (!inArchway && !inDoorway(x, -28) && !inDoorway(x, -29.86) && !WING_ROOM_DOORS.some((d) => inDoorway(x, d.centreX))) {
        expect(north, `${x}`).toBeCloseTo(-26.5, 6);
        expect(south - north, `${x}`).toBeCloseTo(3, 6);
        measured++;
      }
    }
    expect(measured).toBeGreaterThan(100);
  });

  it('the office kept its size, and everything in them its place from the back wall (V5C), the prize cage downstairs too (V7)', () => {
    const [back, cageBack] = [STAFF_WING_BOUNDS.minZ, PRIZE_CAGE_BOUNDS.minZ];
    // The cage is wider and deeper than the stockroom was, for its second door.
    expect([MANAGER_OFFICE_BOUNDS, PRIZE_CAGE_BOUNDS].map((r) => [r.maxX - r.minX, r.maxZ - r.minZ].map((v) => +v.toFixed(6)))).toEqual([[4.3, 3.6], [5.7, 4.2]]);
    expect(MANAGER_OFFICE_BOUNDS.minZ).toBe(back);
    const offset = (z: number) => +(z - back).toFixed(6);
    const inCage = (z: number) => +(z - cageBack).toFixed(6);
    expect([OFFICE_DESK, OFFICE_DESK_DRAWER, OFFICE_SAFE].map((s) => [s.id, offset(s.z), offset(s.stand.z)])).toEqual([
      ['office_desk', 1.2, 2.3],
      ['office_desk_drawer', 1.53, 2.3],
      ['office_safe', 0.35, 1.5],
    ]);
    const stock = [STOCKROOM_SHELVES, STOCKROOM_TICKET_CRATE, STOCKROOM_DISGUISE_CRATE, STOCKROOM_BOXES];
    expect(stock.map((s) => [s.id, inCage(s.z), inCage(s.stand.z)])).toEqual([
      ['stockroom_shelves', 0.25, 1.3],
      ['stockroom_ticket_crate', 0.85, 1.6],
      ['stockroom_disguise_crate', 0.85, 1.7],
      ['stockroom_boxes', 2.4, 2.3],
    ]);
    expect([OFFICE_CHAIR, OFFICE_CABINET].map(({ z }) => offset(z))).toEqual([0.35, 0.3]);
    const guard = createGuardNavigationGraph();
    expect(offset(guard[68].z)).toBe(1.8);
    expect(areaSpec('manager_office').searchPoints.map((p) => offset(p.z))).toEqual([1.8, 1.9]);
    expect(guard.filter((n) => areaAt(n)?.id === 'prize_cage').map((n) => inCage(n.z))).toEqual([1.8, 3.25, 3.25]);
    expect(areaSpec('prize_cage').searchPoints.map((p) => inCage(p.z))).toEqual([1.8, 1.7, 3.25]);
    // The electrical room went downstairs (V7) as it was: its size, and what is in it from its back wall.
    const room = ELECTRICAL_ROOM_BOUNDS;
    const below = (z: number) => +(z - room.minZ).toFixed(6);
    expect([room.maxX - room.minX, room.maxZ - room.minZ].map((v) => +v.toFixed(6))).toEqual([4.36, 3.6]);
    expect([ELECTRICAL_MAIN_PANEL, ELECTRICAL_CAMERA_PANEL].map((s) => [s.id, below(s.z), below(s.stand.z)])).toEqual([
      ['electrical_main_panel', 0.15, 1.1],
      ['electrical_camera_panel', 0.125, 1.1],
    ]);
    expect([ELECTRICAL_CAMERA_MOUNT.z, guard[90].z, ...areaSpec('electrical_room').searchPoints.map((p) => p.z)].map(below))
      .toEqual([2.1, 1.8, 1.8, 1.7]);
  });

  it('the office and the stairs are off one corridor, each behind its own hinged door, and the passage to the Break Room is part of it', () => {
    expect(MANAGER_OFFICE_BOUNDS).toEqual({ minX: -26.1, maxX: -21.8, minZ: -30.3, maxZ: -26.7 });
    expect(WING_PASSAGE_BOUNDS).toEqual({ minX: -21.6, maxX: -17.5, minZ: -28.7, maxZ: -26.5 });
    expect(STAFF_WING_CORRIDOR).toEqual({ minX: -30.66, maxX: -17.5, minZ: -26.5, maxZ: -23.0 });
    expect(WING_ROOM_DOORS.map((d) => [d.id, d.centreX, d.hinge, d.sign])).toEqual([
      ['office_door', -22.9, 'west', 'MANAGER'],
    ]);
    const { interactables } = arcade;
    const all = () => true;
    for (const { id, centreX, hinge } of WING_ROOM_DOORS) {
      const from = { x: centreX, z: -25 };
      const to = { x: centreX, z: -28.5 };
      expect(interactables.blockingDoors(from, to), id).toEqual([id]);
      // The leaf is flush with the frame's room side, 1.38 m wide, and swings into the room.
      const shut = boxAt(id);
      expect(shut.hx * 2, id).toBeCloseTo(1.37, 6);
      expect(shut.z - shut.hz, id).toBeCloseTo(-26.72, 6);
      swing(1, [id]);
      const open = boxAt(id);
      expect(open.x > centreX, id).toBe(hinge === 'east');
      expect(open.z - open.hz, id).toBeCloseTo(-28.09, 1);
      expect(interactables.canWalk(from, to), id).toBe(true);
      // No other way in: not through the wall beside the door, nor from the room next to it.
      const beside = MANAGER_OFFICE_BOUNDS.minX + 0.3;
      expect(interactables.canWalk({ x: beside, z: -25 }, { x: beside, z: -28.5 }, all), id).toBe(false);
      expect(interactables.canWalk({ x: -19.5, z: -28 }, { x: centreX, z: -28 }, all), id).toBe(false);
    }
    // Nothing shuts the passage off from the corridor, and nobody gets to it but through the archway.
    expect(interactables.canWalk({ x: -19.5, z: -25 }, { x: -19.5, z: -27.65 })).toBe(true);
    expect(interactables.canWalk({ x: -21.2, z: -25 }, { x: -21.2, z: -27.65 }, all)).toBe(false);
    expect(WEST_STAIRS.well.doors.map(({ id, min, max, hinge, sign }) => [id, +((min + max) / 2).toFixed(6), hinge, sign]))
      .toEqual([['west_stairs_door', -29.86, 'west', 'STAIRS']]);
    for (const id of [...WING_ROOM_DOORS.map((d) => d.id), 'west_stairs_door', ...ELECTRICAL]) expect(arcade.scene.getObjectByName(`${id}_sign`), id).toBeDefined();
  });

  /** Where a body can walk to from `start` among `boxes`, on a 0.1 m grid: the first spot outside `room`, or null. */
  const wayOutOf = (room: Rect, start: Point, boxes: readonly StaticBox[], height = 1): Point | null => {
    const solid = boxes.filter((b) => b.y - b.hy < height && b.y + b.hy > height);
    const free = (p: Point) => solid.every((b) =>
      Math.hypot(Math.max(0, Math.abs(p.x - b.x) - b.hx), Math.max(0, Math.abs(p.z - b.z) - b.hz)) >= CROWD_BODY_RADIUS_M);
    const cells: [number, number][] = [[0, 0]];
    const seen = new Set(['0,0']);
    for (const [i, k] of cells) {
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${i + di},${k + dk}`;
        const p = { x: start.x + (i + di) * 0.1, z: start.z + (k + dk) * 0.1 };
        if (seen.has(key) || !free(p)) continue;
        if (p.x < room.minX || p.x > room.maxX || p.z < room.minZ || p.z > room.maxZ) return p;
        seen.add(key);
        cells.push([i + di, k + dk]);
      }
    }
    expect(cells.length).toBeGreaterThan(100);
    return null;
  };

  it('the colliders close the corridor, its rooms and the prize cage off while the doors are shut', () => {
    // The corridor's clear floor with the passage's: from the North wall's back to the passage's.
    const corridor = { ...STAFF_WING_CORRIDOR, minZ: WING_PASSAGE_BOUNDS.minZ, maxZ: -23.5 };
    const starts: [string, Rect, Point, number?][] = [
      ['corridor', corridor, { x: -22.9, z: -25 }],
      ['electrical room', ELECTRICAL_ROOM_BOUNDS, { x: 2.46, z: 20 }, BASEMENT_Y],
      ['office', MANAGER_OFFICE_BOUNDS, { x: -22.9, z: -28.5 }],
      ['prize cage', PRIZE_CAGE_BOUNDS, { x: -5.3, z: 12.2 }, BASEMENT_Y],
    ];
    for (const [name, room, start, ground = 0] of starts) {
      expect(wayOutOf(room, start, arcade.staticBoxes, ground + 1), name).toBeNull();
      // The doors' own colliders are all that shuts them in.
      expect(wayOutOf(room, start, solids(ground), ground + 1), `${name}, doors gone`).not.toBeNull();
    }
  });

  it('every wing door is registered with the table access, the keycard doors auto-close in 4 s', () => {
    const { world, doors, physics } = arcade;
    expect([...WING_DOORS, ...ELECTRICAL].map((id) => {
      const { access, doorway, area, autoCloseSeconds } = doorSpec(id)!;
      return [id, access, +doorway.x.toFixed(6), +doorway.z.toFixed(6), area, autoCloseSeconds];
    })).toEqual([
      ['staff_wing_door', 'staff', -19.5, -23.25, 'staff_wing', undefined],
      ['office_door', 'keycard', -22.9, -26.6, 'manager_office', 4],
      ['staff_wing_west_door', 'staff', -28, -23.25, 'staff_wing', undefined],
      ['west_stairs_door', 'staff', -29.86, -26.6, 'service_corridor', undefined],
      ['break_room_wing_door', 'staff', -17.35, -27.65, 'employee_room', undefined],
      ['electrical_door', 'keycard', 2.46, 21.95, 'electrical_room', 4],
      ['electrical_storage_door', 'keycard', 0.15, 20.95, 'electrical_room', 4],
    ]);
    expect(ELECTRICAL_DOOR_ID).toBe('electrical_door');
    expect(doorSpec('security_door')).toMatchObject({ access: 'keycard', autoCloseSeconds: 4 });
    for (const id of [...WING_DOORS, ...ELECTRICAL]) {
      expect(isOuterDoorId(id), id).toBe(true);
      const locked = doorSpec(id)!.access === 'keycard';
      expect(world.openDoorForGuard(id), id).toBe(true);
      world.updateOuterDoorTraffic([], FAR, [], 0);
      expect(world.isDoorOpen(id), id).toBe(false);
      expect(world.toggleDoor(id), id).toBe(true);
      expect(world.getDoorOpenStates()[id], id).toBe(true);
      world.updateOuterDoorTraffic([], FAR, [], 3.75);
      expect(world.isDoorOpen(id), id).toBe(true);
      world.updateOuterDoorTraffic([], FAR, [], 0.25);
      expect(world.isDoorOpen(id), id).toBe(!locked);
      if (locked) expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(doors.get(id).collider, true);
      world.closeStaffDoors();
      expect(world.isDoorOpen(id), id).toBe(false);
    }
  });

  it('guard nodes 63–69 are where the table says and every edge is walkable', () => {
    const { interactables } = arcade;
    const guard = createGuardNavigationGraph();
    expect(guard).toHaveLength(129);
    expect(guard[16]).toMatchObject({ x: -17.5, z: -19.5 });
    expect(guard[16].neighbors).toContain(63);
    expect(guard[25].neighbors).toContain(69);
    const walls = solids();
    // The link on down the West stairs has its own test (westStairs.test.ts): these are the wing's.
    const links = (neighbors: readonly number[]) => neighbors.filter((j) => j !== 95);
    for (const [i, x, z, neighbors] of NODES) {
      expect(guard[i], `${i}`).toEqual({ x, z, neighbors: expect.any(Array) });
      expect([...guard[i].neighbors].sort(), `${i}`).toEqual([...neighbors].sort());
      expect(walkGap(guard[i], guard[i], walls), `${i}`).toBeGreaterThan(CROWD_BODY_RADIUS_M + 0.05);
      expect(arcade.world.getStaticFloor().blockedDisc(x, z, CROWD_BODY_RADIUS_M), `${i}`).toBe(false);
    }
    // Shut, half way and open: only a leaf itself is ever in the way, and at rest it is not.
    for (const share of [0, 0.5, 1]) {
      swing(share);
      for (const [i, , , neighbors] of NODES) {
        for (const j of links(neighbors)) {
          const label = `${i} -> ${j}, ${share} open`;
          expect(interactables.canWalk(guard[i], guard[j], isGuardOpenableDoor), label).toBe(true);
          if (share === 1) expect(interactables.canWalk(guard[i], guard[j]), label).toBe(true);
          expect(walkGap(guard[i], guard[j], walls), label).toBeGreaterThan(CROWD_BODY_RADIUS_M);
        }
      }
    }
    // No door's leaf, wherever it is, reaches a leg that does not go through its doorway.
    for (const id of WING_DOORS) {
      const { doorway } = doorSpec(id)!;
      for (const share of [0, 0.25, 0.5, 0.75, 1]) {
        swing(share, [id]);
        for (const [i, , , neighbors] of NODES) {
          for (const j of links(neighbors)) {
            if (walkGap(guard[i], guard[j], [{ ...doorway, y: 1, hx: 0, hy: 1, hz: 0 }]) < 0.05) continue;
            const blocked = interactables.blockingDoors(guard[i], guard[j]).includes(id);
            // Through nodes 64 and 66, the leaves of the wing's own doors pass over the corridor before they come to rest.
            if (!(id.startsWith('staff_wing') && share < 1)) expect(blocked, `${id} at ${share}: ${i} -> ${j}`).toBe(false);
          }
        }
      }
      swing(0, [id]);
    }
    // The new doors are the only new chokepoints: no false one-person gap in the wing.
    const chokes = arcade.world.getChokepoints();
    expect(chokes).toHaveLength(21);
    expect(chokes.slice(7, 10).map((c) => c.id)).toEqual(['staff_wing_door', 'office_door', 'electrical_door']);
    expect(chokes.slice(10, 12).map((c) => c.id)).toEqual(['vault_lobby_door', 'vault_door']);
    expect(chokes[12].id).toBe('south_stairs_door');
    expect(chokes.slice(13, 20).map((c) => c.id))
      .toEqual(['staff_wing_west_door', 'west_stairs_door', 'electrical_storage_door', 'fire_exit_door', 'break_room_wing_door', 'prize_cage_door', 'prize_cage_west_door']);
    expect(chokes[20].id).toBe('gap_0');
    expect(chokes[20].x).toBeCloseTo(15.26, 1);
  });

  it('nobody fits behind the open wing door, and every room has a way round its own', () => {
    const { interactables } = arcade;
    const stands = (p: Point) => interactables.canWalk(p, { x: p.x, z: p.z + 1e-3 });
    // The corridor ends where the wing's leaf comes to rest.
    for (let z = -23.6; z > -26.5; z -= 0.1) {
      for (let x = -18.75; x < -17.5; x += 0.05) expect(stands({ x, z }), `${x}, ${z}`).toBe(false);
    }
    // Behind a room's open leaf there is room to walk out past its end, for the player's 0.35 m too.
    for (const { id, centreX, hinge } of WING_ROOM_DOORS) {
      swing(1, [id]);
      const leaf = boxAt(id);
      const side = hinge === 'east' ? 1 : -1;
      const behind = { x: leaf.x + side * 0.6, z: -27.3 };
      // Cut the corner at the leaf's end: in the office the desk stands across a square one.
      const round = [behind, { x: behind.x, z: -28.1 }, { x: behind.x - side * 0.7, z: -28.8 }, { x: centreX, z: -28.5 }];
      for (let i = 1; i < round.length; i++) {
        expect(walkGap(round[i - 1], round[i], [...solids(), leaf]), `${id} ${i}`).toBeGreaterThan(0.35);
      }
      swing(0, [id]);
    }
  });

  it('guards follow into the wing and every locked room; the worker graph reaches every wing room', () => {
    const wing = ['staff_wing', 'prize_cage', 'manager_office', 'electrical_room'] as const;
    const rows = wing.map((id) => {
      const { kind, customers, workers, guardFollow, waitPoint } = areaSpec(id);
      expect([customers, workers, guardFollow], id).toEqual([false, true, true]);
      // What is downstairs is waited for before the door of the South stairs (V7).
      const [x, z] = id === 'electrical_room' || id === 'prize_cage' ? [9.95, 21.4] : [-19.5, -21.2];
      expect(waitPoint!.x).toBeCloseTo(x, 6);
      expect(waitPoint!.z).toBeCloseTo(z, 6);
      return [id, kind];
    });
    expect(rows).toEqual([
      ['staff_wing', 'staff_room'], ['prize_cage', 'staff_room'],
      ['manager_office', 'locked_room'], ['electrical_room', 'locked_room'],
    ]);
    expect(followAreas().map((a) => a.id)).toEqual(expect.arrayContaining([...wing, 'security_room']));

    const graph = createWorkerNavigationGraph();
    const seen = new Set([0]);
    for (const i of seen) {
      for (const j of graph[i].neighbors) {
        expect(arcade.interactables.canWalk(graph[i], graph[j], workerOpens), `${i} -> ${j}`).toBe(true);
        seen.add(j);
      }
    }
    expect(seen.size).toBe(graph.length);
    for (const id of wing) expect([...seen].some((i) => areaAt(graph[i])?.id === id), id).toBe(true);
    // The workers' own two waypoints are still last, each on the guard node it was made for.
    expect(graph.slice(-2).map(({ x, z }) => [x, z])).toEqual([[-6.6, -25.45], [11.4, -12.5]]);
    expect(graph.slice(-2).map(({ neighbors: [n] }) => [graph[n].x, graph[n].z])).toEqual([[-7.2, -24.6], [-1, -11]]);
    // Customers have no node in the wing or before its door.
    expect(createCustomerNavigationGraph().some((n) => isInStaffArea(n) || (n.x === -19.5 && n.z < -20))).toBe(false);
  });

  it('the wing has two lights and no shell light; getStaffWingLights returns both with their panels', () => {
    const lights: THREE.PointLight[] = [];
    const { minX, maxX, minZ, maxZ } = STAFF_WING_BOUNDS;
    arcade.scene.traverse((o) => {
      if (o instanceof THREE.PointLight && o.position.x > minX && o.position.x < maxX &&
        o.position.z > minZ && o.position.z < maxZ) lights.push(o);
    });
    expect(lights.map((l) => [l.name, l.color.getHex(), l.intensity, l.distance, l.decay, l.castShadow, l.position.toArray()])).toEqual([
      ['staff_wing_light_east', 0xfff1dc, 10, 8, 1.3, false, [-21.0, 2.9, -27.4]],
      ['staff_wing_light_west', 0xfff1dc, 10, 7, 1.3, false, [-28.4, 2.9, -25.7]],
    ]);
    const { staffWing } = arcade.populated as unknown as { staffWing: ReturnType<typeof buildStaffWing> };
    const wing = ArcadeWorld.prototype.getStaffWingLights.call({ staffWing } as unknown as ArcadeWorld);
    expect(wing.lights).toEqual(lights);
    expect(wing.panels).toHaveLength(2);
    wing.panels.forEach((panel, i) => {
      expect(arcade.scene.getObjectById(panel.id)).toBe(panel);
      expect([panel.position.x, panel.position.z]).toEqual([lights[i].position.x, lights[i].position.z]);
      expect(panel.position.y).toBeGreaterThan(lights[i].position.y);
      const material = panel.material as THREE.MeshStandardMaterial;
      expect(material.emissive.getHex()).not.toBe(0);
      expect(material.emissiveIntensity).toBeGreaterThan(0);
      // Within its own room, the corridor or the passage (V7).
      expect([MANAGER_OFFICE_BOUNDS, WING_PASSAGE_BOUNDS, STAFF_WING_CORRIDOR].some((r) => panel.position.x - 0.5 > r.minX && panel.position.x + 0.5 < r.maxX &&
        panel.position.z > r.minZ && panel.position.z < r.maxZ)).toBe(true);
    });
  });

  it('frees what it shares once, and leaves the scene sweep nothing of it', () => {
    const scene = new THREE.Scene();
    const wing = buildStaffWing(scene, { addStaticBox: vi.fn(() => ({}) as never) }, new InteractableManager());
    const group = scene.getObjectByName('staff_wing')!;
    const freed = new Map<object, number>();
    group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const { map } = o.material as THREE.MeshBasicMaterial;
      for (const resource of [o.geometry, o.material, ...(map ? [map] : [])]) {
        if (freed.has(resource)) continue;
        freed.set(resource, 0);
        resource.addEventListener('dispose', () => freed.set(resource, freed.get(resource)! + 1));
      }
    });
    expect(freed.size).toBeGreaterThan(8);
    wing.dispose();
    expect([...freed.values()].every((n) => n === 1)).toBe(true);
    expect(scene.getObjectByName('staff_wing')).toBeUndefined();
  });

  it('the electrical panels and camera mount sit inside ELECTRICAL_ROOM_BOUNDS, clear of the door sweep', () => {
    const b = ELECTRICAL_ROOM_BOUNDS;
    const { inSweep } = arcade.doors.get('electrical_door');
    const rows = [ELECTRICAL_MAIN_PANEL, ELECTRICAL_CAMERA_PANEL].map((p) => {
      expect(p.x - p.w / 2).toBeGreaterThanOrEqual(b.minX);
      expect(p.x + p.w / 2).toBeLessThanOrEqual(b.maxX);
      expect(p.z - p.d / 2, 'against the back wall').toBeCloseTo(b.minZ, 6);
      for (const x of [p.x - p.w / 2, p.x, p.x + p.w / 2]) expect(inSweep({ x, z: p.z + p.d / 2 }), p.id).toBe(false);
      expect(inSweep(p.stand), p.id).toBe(false);
      // Clear to stand at, reached from the room's node, and facing the panel.
      expect(walkGap(p.stand, p.stand, solids(BASEMENT_Y)), p.id).toBeGreaterThan(0.35);
      expect(arcade.interactables.canWalk({ x: 2.46, z: 20, floor: -1 }, p.stand), p.id).toBe(true);
      expect(p.stand.x).toBe(p.x);
      // A solid mesh as big as its collider.
      const mesh = arcade.scene.getObjectByName(p.id)!;
      const box = new THREE.Box3().setFromObject(mesh);
      const collider = arcade.staticBoxes.find((s) => s.x === p.x && Math.abs(s.z - p.z) < 1e-9)!;
      expect(collider.y - collider.hy).toBeCloseTo(box.min.y, 6);
      expect(collider.y + collider.hy).toBeCloseTo(box.max.y, 6);
      expect([collider.hx * 2, collider.hz * 2]).toEqual([p.w, p.d]);
      return [p.id, p.x, p.w, p.h, p.d, +(p.z + p.d / 2).toFixed(6), p.y, +(p.y + p.h).toFixed(6), p.stand.x, p.stand.z, p.stand.yaw];
    });
    expect(rows).toEqual([
      ['electrical_main_panel', 1.36, 1.0, 1.6, 0.3, 18.5, -3.4, -1.8, 1.36, 19.3, Math.PI],
      ['electrical_camera_panel', 3.36, 0.8, 1.2, 0.25, 18.45, -3.1, -1.9, 3.36, 19.3, Math.PI],
    ]);
    const m = ELECTRICAL_CAMERA_MOUNT;
    expect({ ...m, y: +m.y.toFixed(6) }).toEqual({ x: 0.65, y: -1.18, z: 20.3, yaw: 2.28, pitch: -0.77, floor: -1 });
    expect(m.x > b.minX && m.x < b.maxX && m.z > b.minZ && m.z < b.maxZ && m.y < BASEMENT_Y + 3.2).toBe(true);
    expect(inSweep(m)).toBe(false);
  });

  it('each room door sweep is clear of every prop collider', () => {
    // The doors' own frames and the wall they hang in aside, no solid is where a leaf goes.
    for (const id of [...WING_DOORS, ...ELECTRICAL]) {
      const walls = solids(groundY(doorSpec(id)!.doorway));
      for (let k = 1; k <= 20; k++) {
        swing(k / 20, [id]);
        const leaf = arcade.doors.get(id).pivot.getObjectByName('door_leaf') as THREE.Mesh;
        const width = (leaf.geometry as THREE.BoxGeometry).parameters.width;
        for (const t of [-0.2, 0, 0.25, 0.5]) {
          const p = leaf.localToWorld(new THREE.Vector3(width * t * (leaf.position.x < 0 ? -1 : 1), 0, 0));
          expect(walkGap(p, p, walls), `${id}, ${k / 20} open, at ${p.x}, ${p.z}`).toBeGreaterThan(0.03);
        }
      }
      swing(0, [id]);
    }
  });

  it('patrols skip the security room, office, electrical room and vault, and visit the corridor and the passage off it', async () => {
    const nodes = createGuardNavigationGraph();
    // The vault's nodes, and those of its hallway, passage and two stairs (V7), are the last ones.
    const skipped = [53, 54, 55, 68, 70, 71, 72, 90, 91, 99, 100, 101, 102, 103, 104, 105, 106, 107];
    expect(nodes.flatMap((n, i) => (isLockedRoomNode(n) ? [i] : []))).toEqual(skipped);
    const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
    const picked = new Set<number>();
    // No geometry: every edge is walkable, so only the destination rule keeps them out.
    for (let seed = 1; seed <= 12; seed++) {
      let s = seed;
      const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(),
        vi.fn(), undefined, undefined, () => (s = (s * 16807) % 2147483647) / 2147483647);
      for (let t = 0; t < 300; t += 0.25) {
        guards.update(0.25, new THREE.Vector3(1000, 1.65, 1000), false);
        for (const { path } of guards.getAgents()) if (path.length) picked.add(nodes.indexOf(path[path.length - 1] as never));
      }
      guards.dispose();
    }
    for (const i of skipped) expect(picked.has(i), `${i}`).toBe(false);
    for (const i of [63, 64, 65, 66, 67, 69]) expect(picked.has(i), `${i}`).toBe(true);
  });
});

describe('a guard in the staff wing (V4E)', () => {
  const LONG = 60_000;

  it('from the west aisle he catches a player standing behind the west pillar', async () => {
    const { guards, guard, nodes, step, world } = await guardArcade({ x: -27.5, z: -19.5 });
    const bad: string[] = [];
    for (const node of [25, 26, 27]) {
      for (const [x, z] of [[-26.4, -22.2], [-26, -22], [-25.7, -22.1]]) {
        guards.reset(1);
        parkOthers(guards);
        // The arcade's steps drive `guard`: he stays the manager's own.
        const fresh = guards.getAgents()[0];
        Object.assign(guard, fresh, { x: nodes[node].x, z: nodes[node].z, yaw: Math.atan2(x - nodes[node].x, z - nodes[node].z) });
        (guards.getAgents() as unknown[])[0] = guard;
        world.closeStaffDoors();
        guards.alert({ x, z });
        const player = new THREE.Vector3(x, 1.65, z);
        let seconds = 0;
        while (seconds < 20 && Math.hypot(guard.x - x, guard.z - z) > 1.3) {
          step(player, true);
          seconds += DT;
        }
        if (seconds > 7) bad.push(`node ${node} to ${x}, ${z}: ${seconds} s, at ${guard.x}, ${guard.z}`);
      }
    }
    expect(bad).toEqual([]);
  }, LONG);

  it('catches a player he sees anywhere on the floor of a room, behind the furniture too', async () => {
    const { guards, guard, step, world, interactables, nodes, caught } = await guardArcade({ x: -22.9, z: -28.5 });
    const cage = nodes.findIndex((n) => areaAt(n)?.id === 'prize_cage');
    const rooms = [[cage, PRIZE_CAGE_BOUNDS], [68, MANAGER_OFFICE_BOUNDS], [90, ELECTRICAL_ROOM_BOUNDS], [67, WING_PASSAGE_BOUNDS]] as const;
    const bad: string[] = [];
    for (const [node, room] of rooms) {
      const from = placeOf(nodes[node]);
      const floor = floorOf(from);
      const grid = world.getStaticFloor(floor);
      let tried = 0;
      for (let x = room.minX + 0.36; x < room.maxX - 0.35; x += 0.3) {
        for (let z = room.minZ + 0.36; z < room.maxZ - 0.35; z += 0.3) {
          if (grid.blockedDisc(x, z, 0.35) || !interactables.canWalk({ x, z, floor }, { x, z: z + 1e-3, floor })) continue;
          tried++;
          guards.reset(1);
          parkOthers(guards);
          world.closeStaffDoors();
          // He faces the player: this is about getting to him, not finding him.
          Object.assign(guard, guards.getAgents()[0], { ...from, yaw: Math.atan2(x - from.x, z - from.z) });
          (guards.getAgents() as unknown[])[0] = guard;
          guards.alert({ x, z, floor });
          const player = new THREE.Vector3(x, FLOOR_Y[floor] + 1.65, z);
          let seconds = 0;
          caught.mockClear();
          // Or he has him already, over the prize boxes: those stand free now (V7).
          while (seconds < 5 && !caught.mock.calls.length && !(Math.hypot(guard.x - x, guard.z - z) <= 1.3 && interactables.canWalk(guard, placeOfFeet(player)))) {
            step(player, true);
            seconds += DT;
          }
          if (seconds >= 5) bad.push(`node ${node}, ${x.toFixed(2)}, ${z.toFixed(2)}: at ${guard.x.toFixed(2)}, ${guard.z.toFixed(2)}`);
        }
      }
      expect(tried, `${node}`).toBeGreaterThan(40);
    }
    expect(bad).toEqual([]);
  }, LONG);

  it('catches a player anywhere in the hallway, against either wall and at both ends (V5C)', async () => {
    const { guards, guard, step, world, interactables, nodes } = await guardArcade({ x: -22.9, z: -25 });
    const bad: string[] = [];
    const [west, east] = [STAFF_WING_BOUNDS.minX + 0.36, WING_CORRIDOR_END_X - 0.36];
    for (let i = 0; i <= 12; i++) {
      const x = west + (east - west) * i / 12;
      for (const z of [-23.86, -25, -26.14]) {
        guards.reset(1);
        parkOthers(guards);
        world.closeStaffDoors();
        const from = nodes[65];
        Object.assign(guard, guards.getAgents()[0], { x: from.x, z: from.z, yaw: Math.atan2(x - from.x, z - from.z) });
        (guards.getAgents() as unknown[])[0] = guard;
        guards.alert({ x, z });
        const player = new THREE.Vector3(x, 1.65, z);
        let seconds = 0;
        while (seconds < 5 && !(Math.hypot(guard.x - x, guard.z - z) <= 1.3 && interactables.canWalk(guard, placeOfFeet(player)))) {
          step(player, true);
          seconds += DT;
        }
        if (seconds >= 5) bad.push(`${x.toFixed(2)}, ${z}: at ${guard.x.toFixed(2)}, ${guard.z.toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  }, LONG);

  it('searches each room and comes out again, doors shut or one held open', async () => {
    const { guards, guard, opened, step, search, world } = await guardArcade({ x: -19.5, z: -21.2 });
    const rooms = [
      ['staff_wing', { x: -20.5, z: -25 }, []],
      ['prize_cage', { x: -5, z: 12, floor: -1 }, []],
      ['manager_office', { x: -24, z: -28 }, []],
      // Somebody in the lobby holds the wing's door open.
      ['manager_office', { x: -24, z: -28 }, [{ x: -19.5, z: -22.6 }]],
      ['electrical_room', { x: 1, z: 19.5, floor: -1 }, []],
    ] as const;
    const state = createInitialState(() => 0.5);
    /** Lets the doors come to rest, held by `holders` alone. */
    const settle = (holders: readonly Point[]) => {
      for (let i = 0; i < 6 / DT; i++) {
        world.updateOuterDoorTraffic([], FAR, holders, DT);
        world.update(DT, state);
      }
    };
    for (const [id, seen, held] of rooms) {
      const holders: Point[] = [...held];
      if (holders.length) world.openDoorForGuard('staff_wing_door');
      settle(holders);
      const { points } = followAreas().find((a) => a.id === id)!;
      guards.investigateAt(seen, 1);
      expect(guard.lastKnownPlayerPos, id).toMatchObject({ x: points[0].x, z: points[0].z });
      const { looked, seconds } = search(points, holders);
      expect(new Set(looked).size, id).toBe(points.length);
      expect(Math.abs(seconds - areaSearchSeconds(points.length)), id).toBeLessThanOrEqual(0.2);
      const door = DOOR_SPECS.find((d) => d.area === id)!;
      if (id !== 'staff_wing') expect(opened, id).toContain(door.id);
      // Called to the aisle outside, he gets there: from downstairs it is before the South stairs (V7).
      const [aisle, limit] = id === 'electrical_room' || id === 'prize_cage' ? [SOUTH_STAIRS.top, 18] : [{ x: -17.5, z: -19.5 }, 12];
      guards.investigateAt(aisle, 1);
      let out = false;
      for (let i = 0; i < limit / DT && !out; i++) {
        step(HIDDEN, true, holders);
        out = distanceOnFloor(guard, aisle) < 0.01;
      }
      expect(out, `out of ${id}`).toBe(true);
      Object.assign(guard, { x: -19.5, z: -21.2, floor: 0 });
      settle([]);
    }
  }, LONG);

  it('a lead never ends in another area: seen in the corridor going past a shut office, he searches the corridor', async () => {
    const { guards, guard } = await guardArcade({ x: -19.5, z: -25 });
    guards.investigateAt({ x: -21.6, z: -24.9 }, 1, { x: -1, z: 0 });
    expect(areaAt(guard.lastKnownPlayerPos!)?.id).toBe('staff_wing');
    // Through the office door, he goes in after them.
    guards.investigateAt({ x: -22.9, z: -25.1 }, 1, { x: 0, z: -1 });
    expect(areaAt(guard.lastKnownPlayerPos!)?.id).toBe('manager_office');
    // Outside, passing the wing's door, he stays out.
    guards.investigateAt({ x: -21, z: -21.5 }, 1, { x: 1, z: 0 });
    expect(areaAt(guard.lastKnownPlayerPos!)).toBeNull();
  }, LONG);
});
