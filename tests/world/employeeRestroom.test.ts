import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import {
  EMPLOYEE_RESTROOM_BOUNDS,
  EMPLOYEE_STALL,
  employeeStallLocal,
  isInEmployeeRestroom,
} from '../../src/world/employeeRestroom';
import { EMPLOYEE_RESTROOM_DOOR, EMPLOYEE_ROOM_BOUNDS } from '../../src/world/employeeRoom';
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
const DOOR_Z = (EMPLOYEE_RESTROOM_DOOR.zMin + EMPLOYEE_RESTROOM_DOOR.zMax) / 2;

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
  it('the annex fills x -16.8..-14.54 behind the North wall, leaving x -31..-17.14 to the staff wing', () =>
    withArcade((arcade) => {
      const { scene, staticBoxes } = arcade;
      expect(b).toEqual({ minX: -16.8, maxX: -14.54, minZ: -27.0, maxZ: -23.0 });
      expect(b.maxX).toBeCloseTo(EMPLOYEE_ROOM_BOUNDS.minX - 0.34, 6);
      // Walls: west, back and east collide from floor to ceiling, and block sight.
      for (const [x, z] of [[-16.97, -25], [-15.7, -27.17], [-14.37, -26.7], [-14.37, -24.4]]) {
        for (const y of [0.05, 1.6, 3.15]) expect(solidAt(staticBoxes, x, y, z), `${x},${y},${z}`).not.toHaveLength(0);
      }
      expect(sightline(arcade, [-16, 2.6, -24], [-17.5, 2.6, -24])).toBe(false);
      expect(sightline(arcade, [-15, 2.6, -26], [-15, 2.6, -27.6])).toBe(false);
      expect(sightline(arcade, [-15, 2.6, -24.4], [-13.8, 2.6, -24.4])).toBe(false);
      expect(sightline(arcade, [-16, 2.6, -24], [-16, 2.6, -22.5])).toBe(false);
      // Floor under every corner and the walls, its top at -0.05.
      const floors = staticBoxes.filter(f => Math.abs(f.y + f.hy + 0.05) < 1e-6);
      for (const x of [-17.1, b.minX, -15.7, b.maxX, -14.37]) {
        for (const z of [-27.3, b.minZ, -25, -23.1]) {
          expect(floors.some(f => Math.abs(f.x - x) <= f.hx && Math.abs(f.z - z) <= f.hz), `floor ${x},${z}`).toBe(true);
        }
      }
      // The staff wing's East wall ends 2 cm short of it, and nothing stands across the two.
      for (const s of staticBoxes) {
        if (s.z >= -23.5 || s.x < -31) continue;
        if (s.x + s.hx <= -17.16 + 1e-6) continue; // the wing's own
        expect(s.x - s.hx, JSON.stringify(s)).toBeGreaterThanOrEqual(-17.14 - 1e-6);
      }
      const lights: THREE.PointLight[] = [];
      scene.traverse(o => { if (o instanceof THREE.PointLight && isInEmployeeRestroom(o.position)) lights.push(o); });
      expect(lights).toHaveLength(1);
      expect(lights[0].position.toArray()).toEqual([-15.67, 2.9, -25.25].map(v => expect.closeTo(v, 6)));
      expect([lights[0].color.getHex(), lights[0].intensity, lights[0].distance, lights[0].decay])
        .toEqual([0xfff1dc, 10, 7, 1.3]);
    }));

  it('a BATHROOM door in the employee room\'s west wall, left of the lockers, opens into the employee room', () =>
    withArcade((arcade) => {
      const { scene, staticBoxes, interactables, registered, world, doors } = arcade;
      expect(EMPLOYEE_RESTROOM_DOOR).toEqual({ zMin: -26.4, zMax: -25.2, height: 2.4 });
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
      for (const x of [-12.9, -14.97]) {
        expect(aimed(new THREE.Vector3(x, 1.65, DOOR_Z)))
          .toEqual({ id: DOOR, prompt: '[E] Open Bathroom Door', actionable: true });
      }

      // The frame: the wall either side, both jambs, the head and the lintel are solid and block sight.
      for (const [y, z] of [[1, -26.7], [1, -24.5], [1, -26.37], [1, -25.23], [2.37, DOOR_Z], [2.8, DOOR_Z]]) {
        expect(solidAt(staticBoxes, -14.4, y, z), `${y},${z}`).not.toHaveLength(0);
      }
      expect(sightline(arcade, [-15, 1.65, DOOR_Z], [-13.5, 1.65, DOOR_Z])).toBe(false);
      const closed = colliderOf(arcade, DOOR);
      expect([closed.x + closed.hx, closed.z - closed.hz, closed.z + closed.hz].map(v => +v.toFixed(4)))
        .toEqual([-14.2, -26.34, -25.26]);

      // The leaf's whole sweep stays in the employee room, off every other solid.
      const door = doors.get(DOOR);
      const e = EMPLOYEE_ROOM_BOUNDS;
      for (let k = 0; k <= 12; k++) {
        door.pivot.rotation.y = door.closedAngle + (door.openAngle - door.closedAngle) * k / 12;
        door.pivot.updateMatrixWorld(true);
        const swept = new THREE.Box3().setFromObject(leaf);
        expect(swept.max.x).toBeLessThan(e.maxX);
        // Clear of the lockers' faces and handles (z -26.45), and of the open employee door.
        expect(swept.min.z).toBeGreaterThan(-26.4);
        expect(swept.max.z).toBeLessThan(-24.95);
        for (const s of staticBoxes) {
          if (s === closed || s.y + s.hy <= 0) continue;
          expect(toBox3(s).expandByScalar(-0.015).intersectsBox(swept), `${k}: ${JSON.stringify(s)}`).toBe(false);
        }
      }
      expect(new THREE.Box3().setFromObject(leaf).max.x).toBeGreaterThan(-13.2);
      world.toggleDoor(DOOR);
      settle(arcade);
      expect(sightline(arcade, [-15, 1.65, DOOR_Z], [-13.5, 1.65, DOOR_Z])).toBe(true);
      expect(aimed(new THREE.Vector3(-12.6, 1.65, -26))).toMatchObject({ id: DOOR, prompt: '[E] Close Bathroom Door' });

      const sign = scene.getObjectByName('employee_restroom_sign') as THREE.Mesh;
      expect(sign.position.toArray()).toEqual([-14.18, 2.75, -25.8].map(v => expect.closeTo(v, 6)));
      expect(new THREE.Vector3(0, 0, 1).applyQuaternion(sign.quaternion).x).toBeCloseTo(1);
      const signBox = new THREE.Box3().setFromObject(sign);
      expect(signBox.min.y).toBeGreaterThanOrEqual(EMPLOYEE_RESTROOM_DOOR.height);
      expect(signBox.max.y).toBeLessThan(3.2);
    }));

  it('one stall and a sink: 1.3 m between the toilet and the closed door', () => withArcade((arcade) => {
    const { scene, staticBoxes } = arcade;
    expect(EMPLOYEE_STALL).toEqual({ anchorX: -16.08, anchorZ: -25.55, rotY: 0 });
    expect(EMPLOYEE_STALL.anchorZ + STALL_LOCAL.backWallZ).toBeCloseTo(b.minZ, 6);
    const door = colliderOf(arcade, STALL_DOOR);
    expect(door.z).toBeCloseTo(-24.83, 6);
    const [toilet] = solidAt(staticBoxes, -16.08, 0.4, -26.55);
    expect([toilet.z, toilet.hz, toilet.hx]).toEqual([
      expect.closeTo(-26.55, 6), STALL_LOCAL.toiletHalf.along, STALL_LOCAL.toiletHalf.across]);
    expect((door.z - door.hz) - (toilet.z + toilet.hz)).toBeGreaterThanOrEqual(STALL_MIN_CLEAR_M);
    for (const [x, outer] of [[-16.73, -16.78], [-15.43, -15.38]]) {
      const [partition] = solidAt(staticBoxes, x, 1, -25.8);
      expect(partition.x + Math.sign(outer - x) * partition.hx).toBeCloseTo(outer, 6);
      expect((partition.z - partition.hz) - b.minZ).toBeLessThan(0.15);
      expect(partition.z + partition.hz).toBeGreaterThan(door.z);
    }
    // The model stands where its colliders do.
    const pivot = arcade.doors.get(STALL_DOOR).pivot as THREE.Object3D;
    const model = new THREE.Box3().setFromObject(pivot.parent!);
    expect(model.min.z).toBeCloseTo(EMPLOYEE_STALL.anchorZ + STALL_LOCAL.backZ, 6);
    expect(new THREE.Box3().setFromObject(pivot).getCenter(new THREE.Vector3()).z).toBeCloseTo(-24.83, 1);

    const [sink] = solidAt(staticBoxes, -14.95, 0.4, -23.725);
    expect(sink).toEqual({ x: -14.95, y: 0.43, z: -23.725, hx: 0.3, hy: 0.43, hz: 0.225 });
    expect(sightline(arcade, [-15.6, 0.5, -23.7], [-14.6, 0.5, -23.7])).toBe(false);
    const mirror = scene.getObjectByName('employee_restroom_mirror') as THREE.Mesh;
    expect(mirror.position.y).toBeCloseTo(1.6);
    expect(mirror.position.z).toBeLessThan(-23.5);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(mirror.quaternion).z).toBeCloseTo(-1);

    // The open stall door stays inside the room, clear of the sink and the walls.
    arcade.world.toggleDoor(STALL_DOOR);
    settle(arcade);
    const open = new THREE.Box3().setFromObject(pivot);
    expect(open.min.x).toBeGreaterThan(b.minX);
    expect(open.max.z).toBeLessThan(-23.5);
    expect(toBox3(sink).intersectsBox(open)).toBe(false);
  }));

  it('the player walks from the employee room to the sink and into the stall, with room to spare', () =>
    withArcade(async (arcade) => {
      const { staticBoxes, doors } = arcade;
      const route: Point[] = [
        { x: -12.65, z: -24.6 }, { x: -12.9, z: -25.8 }, { x: -14.96, z: -25.8 }, { x: -14.96, z: -24.35 },
        { x: EMPLOYEE_STALL.anchorX, z: -24.35 }, { x: EMPLOYEE_STALL.anchorX, z: -25.8 },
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
        for (const to of route.slice(1, 5)) expect(walk(to), `${to.x},${to.z}`).toBeLessThan(0.05);
        expect(walk(route[5]), 'closed stall').toBeGreaterThan(0.8);
        setDoorCollider(doors.get(STALL_DOOR), false);
        expect(walk(route[5])).toBeLessThan(0.05);
        setDoorCollider(doors.get(STALL_DOOR), true);
        expect(walk(route[4]), 'shut in').toBeGreaterThan(0.8);
      } finally {
        physics.dispose();
      }
    }));

  it('is a restroom for changing disguises, with its stall counted as a stall', () => withArcade((arcade) => {
    const { world, doors } = arcade;
    expect(world.getPlayerRestroom({ x: -15.0, z: -24.2 })).toBe('employee_restroom');
    expect(world.getPlayerStallState({ x: -15.0, z: -24.2 }))
      .toEqual({ insideStall: false, doorClosed: false, restroom: 'employee', doorId: null });
    const inside = { x: -16.08, z: -26.2 };
    expect(employeeStallLocal(inside)).toEqual({ along: expect.closeTo(-0.65, 6), across: expect.closeTo(0, 6) });
    const shut = { insideStall: true, doorClosed: true, restroom: 'employee', doorId: STALL_DOOR };
    expect(world.getPlayerStallState(inside)).toEqual(shut);
    // To the back wall and the door plane, and as wide as the partitions allow.
    for (const p of [{ x: -16.08, z: -26.95 }, { x: -15.5, z: -25.5 }, { x: -16.66, z: -24.85 }]) {
      expect(world.getPlayerStallState(p), JSON.stringify(p)).toEqual(shut);
    }
    for (const p of [{ x: -16.08, z: -24.8 }, { x: -15.45, z: -25.5 }, { x: -14.97, z: -25.8 }]) {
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
    expect(guard).toHaveLength(70);
    expect(guard[56]).toEqual({ x: -12.9, z: -25.8, neighbors: [52, 57] });
    expect(guard[57]).toEqual({ x: -14.97, z: -25.8, neighbors: [56] });
    expect(guard[52].neighbors).toContain(56);
    expect(isGuardOpenableDoor(DOOR)).toBe(true);
    expect(isGuardOpenableDoor(STALL_DOOR)).toBe(false);
    expect(interactables.canWalk(guard[56], guard[57])).toBe(false);
    expect(interactables.canWalk(guard[56], guard[57], isGuardOpenableDoor)).toBe(true);
    expect(interactables.blockingDoors(guard[56], guard[57])).toEqual([DOOR]);
    expect(world.openDoorForGuard(STALL_DOOR)).toBe(false);
    const inStall = { x: -16.08, z: -25.8 };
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
    world.updateOuterDoorTraffic([{ x: -14.37, z: DOOR_Z }], FAR, []);
    expect(world.isDoorOpen(DOOR)).toBe(false);
    expect(isDoorInteractableId(STALL_DOOR)).toBe(true);
    expect(isOuterDoorId(STALL_DOOR)).toBe(false);
    expect(ALL_STALL_DOOR_IDS as readonly string[]).not.toContain(STALL_DOOR);
    // The tail keeps out of the player's way here as at any doorway or stall front.
    expect(world.isInDoorway({ x: -14.37, z: DOOR_Z })).toBe(true);
    expect(world.isInDoorway({ x: -16.08, z: -24.3 })).toBe(true);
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
    // The six lockers stay put, the marked one still aimable past the new door.
    const lockers = staticBoxes.filter(s => Math.abs(s.z - -26.75) < 1e-6 && Math.abs(s.hy - 0.95) < 1e-6);
    expect(lockers.map(s => +s.x.toFixed(3))).toEqual([-13.975, -13.525, -13.075, -12.625, -12.175, -11.725]);
    expect(registered('employee_locker')).toBeDefined();
  }));
});
