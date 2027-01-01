import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import {
  EMPLOYEE_RESTROOM_BOUNDS,
  EMPLOYEE_STALL,
  employeeStallLocal,
  employeeStallPoint,
  isInEmployeeRestroom,
} from '../../src/world/employeeRestroom';
import { isBreakRoomShortCut } from '../../src/world/doorRegistry';
import { EMPLOYEE_RESTROOM_DOOR, EMPLOYEE_ROOM_BOUNDS } from '../../src/world/employeeRoom';
import { placeOfFeet } from '../../src/world/floors';
import { isDoorInteractableId, isOuterDoorId } from '../../src/world/interactables';
import { ALL_STALL_DOOR_IDS } from '../../src/world/restroomTraffic';
import {
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { STALL_LOCAL, STALL_MIN_CLEAR_M } from '../../src/world/stallLayout';
import { buildArcade, realPhysics, type StaticBox } from './buildArcade';
import { createMock2dDocument } from './mock2d';
import { expectNavEdgesWalkable, walkGap } from './walkClearance';

type Arcade = Awaited<ReturnType<typeof buildArcade>>;
type Point = { x: number; z: number };

const DOOR = 'employee_restroom_door';
const STALL_DOOR = 'employee_stall_door';
const FAR = { x: 0, z: 0 };
const PLAYER_RADIUS = 0.35;
const b = EMPLOYEE_RESTROOM_BOUNDS;
const DOOR_X = (EMPLOYEE_RESTROOM_DOOR.xMin + EMPLOYEE_RESTROOM_DOOR.xMax) / 2;
const DOOR_Z = -28.77;

async function withArcade(run: (arcade: Arcade) => void | Promise<void>): Promise<void> {
  const mock = createMock2dDocument();
  try {
    await run(await buildArcade());
  } finally {
    mock.restore();
  }
}

/** Finishes every door's swing. */
function settle({ doors }: Arcade): void {
  for (const door of doors.values()) {
    door.pivot.rotation.y = door.currentAngle = door.isOpen ? door.openAngle : door.closedAngle;
    door.pivot.updateMatrixWorld(true);
  }
}

const covers = (s: StaticBox, x: number, y: number, z: number) =>
  Math.abs(s.x - x) <= s.hx && Math.abs(s.y - y) <= s.hy && Math.abs(s.z - z) <= s.hz;
const solidAt = (boxes: readonly StaticBox[], x: number, y: number, z: number) => boxes.filter(s => covers(s, x, y, z));
const toBox3 = (s: StaticBox) => new THREE.Box3(
  new THREE.Vector3(s.x - s.hx, s.y - s.hy, s.z - s.hz), new THREE.Vector3(s.x + s.hx, s.y + s.hy, s.z + s.hz));
const colliderOf = ({ doors, staticBoxes }: Arcade, id: string) => staticBoxes[doors.get(id).collider.id - 1];
const sightline = ({ interactables }: Arcade, a: [number, number, number], c: [number, number, number]) =>
  interactables.hasLineOfSight(new THREE.Vector3(...a), new THREE.Vector3(...c));

describe('employee restroom (V4B)', () => {
  it('fills x -16.8..-12.2 behind the employee room, bigger both ways than the old 2.26 x 3.5 m one', () =>
    withArcade((arcade) => {
      const { scene, staticBoxes } = arcade;
      expect(b).toEqual({ minX: -16.8, maxX: -12.2, minZ: -32.6, maxZ: expect.closeTo(-28.94, 6) });
      expect(b.maxZ).toBeCloseTo(EMPLOYEE_ROOM_BOUNDS.minZ - 0.34, 6);
      // Walls: west, back, east and front (the employee room's back wall) collide from floor to ceiling, and block sight.
      for (const [x, z] of [[-16.97, -31], [-14.5, -32.77], [-12.03, -31], [-16.4, -28.77], [-14.0, -28.77], [-10.5, -28.77]]) {
        for (const y of [0.05, 1.6, 3.15]) expect(solidAt(staticBoxes, x, y, z), `${x},${y},${z}`).not.toHaveLength(0);
      }
      expect(sightline(arcade, [-16, 2.6, -30], [-17.5, 2.6, -30])).toBe(false);
      expect(sightline(arcade, [-15, 2.6, -32], [-15, 2.6, -33.2])).toBe(false);
      expect(sightline(arcade, [-13, 2.6, -30], [-11.5, 2.6, -30])).toBe(false);
      expect(sightline(arcade, [-13, 2.6, -30], [-13, 2.6, -28])).toBe(false);
      // Floor under every corner and the walls, its top at -0.05, on through to the employee room's.
      const floors = staticBoxes.filter(f => Math.abs(f.y + f.hy + 0.05) < 1e-6);
      for (const x of [-17.1, b.minX, -14.5, b.maxX, -11.9]) {
        for (const z of [-32.9, b.minZ, -30.5, b.maxZ, -28.7, -28.5]) {
          expect(floors.some(f => Math.abs(f.x - x) <= f.hx + 1e-6 && Math.abs(f.z - z) <= f.hz + 1e-6), `floor ${x},${z}`).toBe(true);
        }
      }
      // The staff wing's East wall ends 2 cm short of both rooms, and nothing stands across the two.
      for (const s of staticBoxes) {
        if (s.z >= -23.5 || s.x < -31) continue;
        if (s.x + s.hx <= -17.16 + 1e-6) continue; // the wing's own
        expect(s.x - s.hx, JSON.stringify(s)).toBeGreaterThanOrEqual(-17.14 - 1e-6);
      }
      const lights: THREE.PointLight[] = [];
      scene.traverse(o => { if (o instanceof THREE.PointLight && isInEmployeeRestroom({ x: o.position.x, z: o.position.z })) lights.push(o); });
      expect(lights).toHaveLength(1);
      expect(lights[0].position.toArray()).toEqual([-14.5, 2.9, -30.77].map(v => expect.closeTo(v, 6)));
      expect([lights[0].color.getHex(), lights[0].intensity, lights[0].distance, lights[0].decay])
        .toEqual([0xfff1dc, 13, 7.5, 1.3]);
    }));

  it('a BATHROOM door in the employee room\'s back wall, left of the lockers, opens into the restroom', () =>
    withArcade((arcade) => {
      const { scene, staticBoxes, interactables, registered, world, doors } = arcade;
      expect(EMPLOYEE_RESTROOM_DOOR).toEqual({ xMin: -15.9, xMax: -14.7, height: 2.4 });
      expect(isOuterDoorId(DOOR)).toBe(true);
      const leaf = registered(DOOR)!.getObjectByName('door_leaf')!;
      const aimed = (eye: THREE.Vector3) => {
        const camera = new THREE.PerspectiveCamera();
        camera.position.copy(eye);
        camera.lookAt(new THREE.Box3().setFromObject(leaf).getCenter(new THREE.Vector3()));
        camera.updateMatrixWorld(true);
        return interactables.update(camera,
          dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P }), P,
          { doorOpenStates: world.getDoorOpenStates() });
      };
      for (const z of [-27.3, -30.3]) {
        expect(aimed(new THREE.Vector3(DOOR_X, 1.65, z)))
          .toEqual({ id: DOOR, prompt: '[E] Open Bathroom Door', actionable: true });
      }

      // The frame: the wall either side, both jambs, the head and the lintel are solid and block sight.
      for (const [y, x] of [[1, -16.2], [1, -14.4], [1, -15.87], [1, -14.73], [2.37, DOOR_X], [2.8, DOOR_X]]) {
        expect(solidAt(staticBoxes, x, y, -28.75), `${y},${x}`).not.toHaveLength(0);
      }
      expect(sightline(arcade, [DOOR_X, 1.65, -27.9], [DOOR_X, 1.65, -29.6])).toBe(false);
      const closed = colliderOf(arcade, DOOR);
      expect([closed.z - closed.hz, closed.x - closed.hx, closed.x + closed.hx].map(v => +v.toFixed(4)))
        .toEqual([-28.94, -15.84, -14.76]);

      // The leaf's whole sweep stays in the restroom, off every other solid and the open stall door.
      world.toggleDoor(STALL_DOOR);
      settle(arcade);
      const stallLeaf = new THREE.Box3().setFromObject(doors.get(STALL_DOOR).pivot);
      const door = doors.get(DOOR);
      for (let k = 0; k <= 12; k++) {
        door.pivot.rotation.y = door.closedAngle + (door.openAngle - door.closedAngle) * k / 12;
        door.pivot.updateMatrixWorld(true);
        const swept = new THREE.Box3().setFromObject(leaf);
        expect(swept.min.x).toBeGreaterThan(b.minX);
        expect(swept.max.z).toBeLessThan(EMPLOYEE_ROOM_BOUNDS.minZ);
        expect(swept.min.z).toBeGreaterThan(-30.1);
        expect(swept.intersectsBox(stallLeaf)).toBe(false);
        for (const s of staticBoxes) {
          if (s === closed || s.y + s.hy <= 0) continue;
          expect(toBox3(s).expandByScalar(-0.015).intersectsBox(swept), `${k}: ${JSON.stringify(s)}`).toBe(false);
        }
      }
      expect(new THREE.Box3().setFromObject(leaf).min.z).toBeLessThan(-29.9);
      world.toggleDoor(DOOR);
      settle(arcade);
      expect(sightline(arcade, [DOOR_X, 1.65, -27.9], [DOOR_X, 1.65, -29.6])).toBe(true);
      expect(aimed(new THREE.Vector3(-14.9, 1.65, -27.6))).toMatchObject({ id: DOOR, prompt: '[E] Close Bathroom Door' });

      const sign = scene.getObjectByName('employee_restroom_sign') as THREE.Mesh;
      expect(sign.position.toArray()).toEqual([DOOR_X, 2.75, -28.58].map(v => expect.closeTo(v, 6)));
      expect(new THREE.Vector3(0, 0, 1).applyQuaternion(sign.quaternion).z).toBeCloseTo(1);
      const signBox = new THREE.Box3().setFromObject(sign);
      expect(signBox.min.y).toBeGreaterThanOrEqual(EMPLOYEE_RESTROOM_DOOR.height);
      expect(signBox.max.y).toBeLessThan(3.2);
    }));

  it('one stall and a sink: 1.3 m between the toilet and the closed door, 2 m clear before each', () => withArcade((arcade) => {
    const { scene, staticBoxes } = arcade;
    expect(EMPLOYEE_STALL).toEqual({ anchorX: -13.65, anchorZ: -31.88, rotY: -Math.PI / 2 });
    expect(EMPLOYEE_STALL.anchorX - STALL_LOCAL.backWallZ).toBeCloseTo(b.maxX, 6);
    // The frame turns with the model: its +Z is `along`, its +X `across`.
    const turn = new THREE.Vector3(0.3, 0, 0.7).applyAxisAngle(new THREE.Vector3(0, 1, 0), EMPLOYEE_STALL.rotY);
    const there = { x: EMPLOYEE_STALL.anchorX + turn.x, z: EMPLOYEE_STALL.anchorZ + turn.z };
    expect(employeeStallLocal(there)).toEqual({ along: expect.closeTo(0.7, 6), across: expect.closeTo(0.3, 6) });
    expect(employeeStallPoint(0.7, 0.3)).toEqual({ x: expect.closeTo(there.x, 6), z: expect.closeTo(there.z, 6) });
    const stalls: THREE.Object3D[] = [];
    scene.traverse(o => { if (o.name === 'stall_door_pivot' && isInEmployeeRestroom(placeOfFeet(o.getWorldPosition(new THREE.Vector3())))) stalls.push(o); });
    expect(stalls).toHaveLength(1);
    const door = colliderOf(arcade, STALL_DOOR);
    expect(door.x).toBeCloseTo(-14.37, 6);
    expect([door.hx, door.hz]).toEqual([STALL_LOCAL.doorHalf.along, STALL_LOCAL.doorHalf.across]);
    const [toilet] = solidAt(staticBoxes, -12.65, 0.4, -31.88);
    expect([toilet.x, toilet.hx, toilet.hz]).toEqual([
      expect.closeTo(-12.65, 6), STALL_LOCAL.toiletHalf.along, STALL_LOCAL.toiletHalf.across]);
    expect((toilet.x - toilet.hx) - (door.x + door.hx)).toBeGreaterThanOrEqual(STALL_MIN_CLEAR_M);
    for (const [z, outer] of [[-32.53, -32.58], [-31.23, -31.18]]) {
      const [partition] = solidAt(staticBoxes, -13.4, 1, z);
      expect(partition.z + Math.sign(outer - z) * partition.hz).toBeCloseTo(outer, 6);
      expect(b.maxX - (partition.x + partition.hx)).toBeLessThan(0.15);
      expect(partition.x - partition.hx).toBeLessThan(door.x);
    }
    // The model stands where its colliders do.
    const pivot = arcade.doors.get(STALL_DOOR).pivot as THREE.Object3D;
    const model = new THREE.Box3().setFromObject(pivot.parent!);
    expect(model.max.x).toBeCloseTo(EMPLOYEE_STALL.anchorX - STALL_LOCAL.backZ, 6);
    expect(model.min.z).toBeGreaterThan(b.minZ);
    expect(new THREE.Box3().setFromObject(pivot).getCenter(new THREE.Vector3()).x).toBeCloseTo(-14.37, 1);

    const [sink] = solidAt(staticBoxes, -12.425, 0.4, -30.05);
    expect(sink).toEqual({ x: -12.425, y: 0.43, z: -30.05, hx: 0.225, hy: 0.43, hz: 0.3 });
    expect(sightline(arcade, [-12.4, 0.5, -29.5], [-12.4, 0.5, -30.6])).toBe(false);
    const mirror = scene.getObjectByName('employee_restroom_mirror') as THREE.Mesh;
    expect(mirror.position.y).toBeCloseTo(1.6);
    expect(mirror.position.x).toBeLessThan(b.maxX);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(mirror.quaternion).x).toBeCloseTo(-1);

    // Two clear metres in front of the stall and of the sink.
    const shut = [DOOR, STALL_DOOR].map(id => colliderOf(arcade, id));
    const inside = staticBoxes.filter(s => !shut.includes(s) && s.y + s.hy > 0 && s.y - s.hy < 1.8);
    expect(walkGap({ x: -14.9, z: -31.88 }, { x: -16.4, z: -31.88 }, inside)).toBeGreaterThanOrEqual(PLAYER_RADIUS);
    expect(walkGap({ x: -13.05, z: -30.05 }, { x: -14.65, z: -30.05 }, inside)).toBeGreaterThanOrEqual(PLAYER_RADIUS);

    // The open stall door lies along the back wall, clear of it and of the sink.
    arcade.world.toggleDoor(STALL_DOOR);
    settle(arcade);
    const open = new THREE.Box3().setFromObject(pivot);
    expect(open.min.x).toBeGreaterThan(b.minX);
    expect(open.min.z).toBeGreaterThan(b.minZ);
    expect(open.max.z).toBeLessThan(-32.3);
    expect(toBox3(sink).intersectsBox(open)).toBe(false);
  }));

  it('the player walks from the employee room to the sink and into the stall, with room to spare', () =>
    withArcade(async (arcade) => {
      const { staticBoxes, doors } = arcade;
      const route: Point[] = [
        { x: -12.65, z: -24.6 }, { x: DOOR_X, z: -27.9 }, { x: DOOR_X, z: -30.05 }, { x: -13.05, z: -30.05 },
        { x: -15.0, z: -30.05 }, { x: -15.0, z: EMPLOYEE_STALL.anchorZ }, { x: -13.4, z: EMPLOYEE_STALL.anchorZ },
      ];
      const closed = [DOOR, STALL_DOOR].map(id => colliderOf(arcade, id));
      // Everything between the floor and the top of a head: not the lintel or the door frame's head.
      const solids = staticBoxes.filter(s => !closed.includes(s) && s.y + s.hy > 0 && s.y - s.hy < 1.8);
      for (let i = 1; i < route.length; i++) {
        expect(walkGap(route[i - 1], route[i], solids), `leg ${i}`).toBeGreaterThanOrEqual(PLAYER_RADIUS);
      }
      const { physics, setDoorCollider } = await realPhysics(staticBoxes);
      try {
        const walk = (to: Point) => {
          for (let i = 0; i < 100; i++) {
            const p = physics.getPlayerPosition();
            const [dx, dz] = [to.x - p.x, to.z - p.z];
            const left = Math.hypot(dx, dz);
            if (left < 0.01) break;
            const step = Math.min(0.05, left) / left;
            expect(physics.movePlayer(new THREE.Vector3(dx * step, 0, dz * step)).y).toBeCloseTo(0);
          }
          const p = physics.getPlayerPosition();
          return Math.hypot(to.x - p.x, to.z - p.z);
        };
        physics.setPlayerPosition(route[0].x, 0, route[0].z);
        walk(route[1]);
        expect(walk(route[2]), 'closed bathroom door').toBeGreaterThan(1);
        setDoorCollider(doors.get(DOOR), false);
        for (const to of route.slice(1, 6)) expect(walk(to), `${to.x},${to.z}`).toBeLessThan(0.05);
        expect(walk(route[6]), 'closed stall').toBeGreaterThan(0.8);
        setDoorCollider(doors.get(STALL_DOOR), false);
        expect(walk(route[6])).toBeLessThan(0.05);
        setDoorCollider(doors.get(STALL_DOOR), true);
        expect(walk(route[5]), 'shut in').toBeGreaterThan(0.8);
      } finally {
        physics.dispose();
      }
    }));

  it('is a restroom for changing disguises, with its stall counted as a stall', () => withArcade((arcade) => {
    const { world, doors } = arcade;
    expect(world.getPlayerRestroom({ x: -15.0, z: -30.2 })).toBe('employee_restroom');
    expect(world.getPlayerStallState({ x: -15.0, z: -30.2 }))
      .toEqual({ insideStall: false, doorClosed: false, restroom: 'employee', doorId: null });
    const inside = { x: -13.0, z: -31.88 };
    expect(employeeStallLocal(inside)).toEqual({ along: expect.closeTo(-0.65, 6), across: expect.closeTo(0, 6) });
    const shut = { insideStall: true, doorClosed: true, restroom: 'employee', doorId: STALL_DOOR };
    expect(world.getPlayerStallState(inside)).toEqual(shut);
    // To the back wall and the door plane, and as wide as the partitions allow.
    for (const p of [{ x: -12.25, z: -31.88 }, { x: -13.7, z: -31.3 }, { x: -14.35, z: -32.46 }]) {
      expect(world.getPlayerStallState(p), JSON.stringify(p)).toEqual(shut);
    }
    for (const p of [{ x: -14.4, z: -31.88 }, { x: -13.7, z: -31.25 }, { x: -15.3, z: -30.0 }]) {
      expect(world.getPlayerStallState(p).insideStall, JSON.stringify(p)).toBe(false);
    }
    // It opens and shuts like any stall; only a finished swing counts as closed.
    const door = doors.get(STALL_DOOR);
    expect(world.toggleDoor(STALL_DOOR)).toBe(true);
    expect(world.getDoorOpenStates()[STALL_DOOR]).toBe(true);
    expect(world.getPlayerStallState(inside).doorClosed).toBe(false);
    settle(arcade);
    expect(world.toggleDoor(STALL_DOOR)).toBe(false);
    expect(door.currentAngle).not.toBe(door.closedAngle);
    expect(world.getPlayerStallState(inside).doorClosed).toBe(false);
    settle(arcade);
    expect(world.getPlayerStallState(inside)).toEqual(shut);
  }));

  it('guards open the bathroom door but never the stall; customers never come in', () => withArcade((arcade) => {
    const { interactables, world } = arcade;
    const guard = createGuardNavigationGraph();
    expect(guard).toHaveLength(151);
    // And on to the Break Room's door to the staff hallway (V7).
    expect(guard[56]).toEqual({ x: -15.3, z: -27.9, neighbors: [52, 57, guard.findIndex((n) => isBreakRoomShortCut(n))] });
    expect(guard[57]).toEqual({ x: -15.3, z: -30.0, neighbors: [56] });
    expect(guard[52].neighbors).toContain(56);
    expect(isGuardOpenableDoor(DOOR)).toBe(true);
    expect(isGuardOpenableDoor(STALL_DOOR)).toBe(false);
    expect(interactables.canWalk(guard[56], guard[57])).toBe(false);
    expect(interactables.canWalk(guard[56], guard[57], isGuardOpenableDoor)).toBe(true);
    expect(interactables.blockingDoors(guard[56], guard[57])).toEqual([DOOR]);
    expect(world.openDoorForGuard(STALL_DOOR)).toBe(false);
    const inStall = { x: -13.4, z: -31.88 };
    expect(guard.some(n => interactables.canWalk(n, inStall, isGuardOpenableDoor))).toBe(false);

    expect(world.openDoorForGuard(DOOR)).toBe(true);
    settle(arcade);
    // The open leaf leaves both the way through and the way to the door clear.
    expect(interactables.canWalk(guard[56], guard[57])).toBe(true);
    expect(interactables.canWalk(guard[52], guard[56])).toBe(true);
    world.updateOuterDoorTraffic([], FAR, [guard[57]]);
    expect(world.isDoorOpen(DOOR)).toBe(true);
    world.updateOuterDoorTraffic([], FAR, []);
    expect(world.isDoorOpen(DOOR)).toBe(false);

    // Customers: no node, no door traffic, no stall visits.
    expect(createCustomerNavigationGraph().some(isInEmployeeRestroom)).toBe(false);
    world.updateOuterDoorTraffic([{ x: DOOR_X, z: DOOR_Z }], FAR, []);
    expect(world.isDoorOpen(DOOR)).toBe(false);
    expect(isDoorInteractableId(STALL_DOOR)).toBe(true);
    expect(isOuterDoorId(STALL_DOOR)).toBe(false);
    expect(ALL_STALL_DOOR_IDS as readonly string[]).not.toContain(STALL_DOOR);
    // The tail keeps out of the player's way here as at any doorway or stall front.
    expect(world.isInDoorway({ x: DOOR_X, z: DOOR_Z })).toBe(true);
    expect(world.isInDoorway({ x: -14.9, z: -31.88 })).toBe(true);
  }));

  it('closeStaffDoors shuts the bathroom door at a new shift', () => withArcade((arcade) => {
    const { world, doors, physics } = arcade;
    world.toggleDoor(DOOR);
    settle(arcade);
    world.closeStaffDoors();
    const door = doors.get(DOOR);
    expect(world.isDoorOpen(DOOR)).toBe(false);
    expect(door.pivot.rotation.y).toBe(door.closedAngle);
    expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(expect.anything(), true);
    expect(physics.setColliderEnabled).toHaveBeenCalledWith(door.collider, true);
    world.updateOuterDoorTraffic([], FAR, []);
    expect(world.isDoorOpen(DOOR)).toBe(false);
  }));

  it('every nav edge stays walkable and the employee room still works', () => withArcade((arcade) => {
    expectNavEdgesWalkable(arcade);
    const { staticBoxes, registered } = arcade;
    // The six lockers along the back wall, East of the bathroom door.
    const lockers = staticBoxes.filter(s => Math.abs(s.z - -28.35) < 1e-6 && Math.abs(s.hy - 0.95) < 1e-6);
    expect(lockers.map(s => +s.x.toFixed(3))).toEqual([-13.975, -13.525, -13.075, -12.625, -12.175, -11.725]);
    expect(registered('employee_locker')).toBeDefined();
  }));
});
