/// <reference types="vite/client" />
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { STAFF_AREAS } from '../../src/reporters';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { followAreas } from '../../src/world/doorRegistry';
import { EMPLOYEE_ROOM_BOUNDS } from '../../src/world/employeeRoom';
import { isDoorInteractableId, isOuterDoorId, type InteractableId } from '../../src/world/interactables';
import { OUTAGE_NEON_SCALE } from '../../src/world/lighting';
import { LOUNGE_SLIDE_SECONDS, type LoungeSlide } from '../../src/world/loungeTvContent';
import { MAINTENANCE_ROOM_BOUNDS } from '../../src/world/maintenanceCloset';
import { createCustomerNavigationGraph, createGuardNavigationGraph, isGuardOpenableDoor } from '../../src/world/scene';
import { STAFF_WING_BOUNDS } from '../../src/world/staffWingLayout';
import { buildArcade, buildWorld, realPhysics } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

const ROOMS = [
  { id: 'closet_door', label: 'Maintenance Door', b: MAINTENANCE_ROOM_BOUNDS },
  { id: 'employee_door', label: 'Break Room Door', b: EMPLOYEE_ROOM_BOUNDS },
] as const;
const doorX = (b: { doorXMin: number; doorXMax: number }) => (b.doorXMin + b.doorXMax) / 2;
const FAR = { x: 0, z: 0 };
const shift = () => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });

type Arcade = Awaited<ReturnType<typeof buildArcade>>;

/** Builds the arcade under a 2D canvas mock and always restores the document. */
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

function aim(eye: THREE.Vector3, target: THREE.Vector3): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera();
  camera.position.copy(eye);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  return camera;
}

const centreOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());

describe('closet and employee room doors (V3C)', () => {
  it('are outer doors, like the restroom entrances and unlike the stalls', () => {
    for (const id of ['closet_door', 'employee_door', 'employee_restroom_door', 'restroom_door', 'south_restroom_door']) {
      expect(isOuterDoorId(id), id).toBe(true);
      expect(isDoorInteractableId(id as InteractableId), id).toBe(true);
    }
    for (const id of ['stall_door_0', 'south_stall_door_4', 'employee_stall_door', 'employee_locker', 'manager']) {
      expect(isOuterDoorId(id), id).toBe(false);
    }
  });

  it('both doors start closed, toggle with E and switch their collider', () => withArcade((arcade) => {
    const { world, doors, physics } = arcade;
    for (const { id } of ROOMS) {
      const door = doors.get(id);
      expect(world.isDoorOpen(id), id).toBe(false);
      expect(door.pivot.rotation.y).toBe(door.closedAngle);
      expect(world.toggleDoor(id)).toBe(true);
      expect(world.getDoorOpenStates()[id]).toBe(true);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(door.collider, false);
      world.updateOuterDoorTraffic([], FAR, []);
      expect(world.isDoorOpen(id), 'stays open with nobody near').toBe(true);
      expect(world.toggleDoor(id)).toBe(false);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(door.collider, true);
    }
  }));

  it.each(ROOMS)('$id: a closed door blocks sight and an open one does not', ({ id, b }) => withArcade((arcade) => {
    const { world, interactables } = arcade;
    const lobby = new THREE.Vector3(doorX(b), 1.65, b.maxZ + 1.5);
    const seen = (dx: number, y: number) =>
      interactables.hasLineOfSight(lobby, new THREE.Vector3(doorX(b) + dx, y, b.maxZ - 1.8));
    // Straight through, low, high and beside each jamb: no gap round the closed leaf.
    const targets = [[0, 1.65], [0, 0.1], [0.4, 2.4], [-0.6, 1], [0.6, 1]];
    for (const [dx, y] of targets) expect(seen(dx, y), `closed ${dx},${y}`).toBe(false);
    world.toggleDoor(id);
    settle(arcade);
    expect(seen(0, 1.65)).toBe(true);
    expect(seen(0, 0.1)).toBe(true);
  }));

  it.each(ROOMS)('$id: prompts name the door, from both sides', ({ id, label, b }) => withArcade((arcade) => {
    const { world, interactables, registered } = arcade;
    const hit = (eyeZ: number) => interactables.update(
      aim(new THREE.Vector3(doorX(b), 1.65, eyeZ), centreOf(registered(id)!)), shift(), P,
      { doorOpenStates: world.getDoorOpenStates() });
    for (const z of [b.maxZ + 1.2, b.maxZ - 2]) {
      expect(hit(z)).toEqual({ id, prompt: `[E] Open ${label}`, actionable: true });
    }
    world.toggleDoor(id);
    settle(arcade);
    for (const z of [b.maxZ + 1.2, b.maxZ - 2]) {
      expect(hit(z)).toEqual({ id, prompt: `[E] Close ${label}`, actionable: true });
    }
  }));

  it('both close at a new shift, whoever was holding them; restroom doors keep their state', () =>
    withArcade((arcade) => {
      const { world, doors, physics } = arcade;
      world.toggleDoor('restroom_door');
      // Held by the player's choice on one, by a guard on the other, and a guard in each swing.
      world.toggleDoor('closet_door');
      world.openDoorForGuard('employee_door');
      world.updateOuterDoorTraffic([], FAR, ROOMS.map(({ b }) => ({ x: doorX(b), z: b.maxZ - 1 })));
      settle(arcade);

      world.closeStaffDoors();
      for (const { id } of ROOMS) {
        const door = doors.get(id);
        expect(world.isDoorOpen(id), id).toBe(false);
        expect(physics.setColliderEnabled).toHaveBeenCalledWith(door.collider, true);
        expect([door.playerOpen, door.guardOpened, door.guardInSwing], id).toEqual([false, false, false]);
        expect([door.currentAngle, door.pivot.rotation.y], id).toEqual([door.closedAngle, door.closedAngle]);
      }
      expect(world.isDoorOpen('restroom_door')).toBe(true);
      world.updateOuterDoorTraffic([], FAR, []);
      for (const { id } of ROOMS) expect(world.isDoorOpen(id), `${id} stays closed`).toBe(false);
      // V3C2: the security door shuts with them.
      world.toggleDoor('security_door');
      world.closeStaffDoors();
      expect(world.isDoorOpen('security_door')).toBe(false);
      expect(world.isDoorOpen('restroom_door')).toBe(true);
      // One press opens it again.
      for (const { id } of ROOMS) expect(world.toggleDoor(id), id).toBe(true);
    }));

  it('customers never open them and never enter', () => withArcade(({ world, physics }) => {
    // Every reporter wait point, the doorways themselves and a step either side.
    const agents = [
      ...STAFF_AREAS.map(area => area.waitPoint),
      ...ROOMS.flatMap(({ b }) => [0.6, 0, -0.25, -1].map(dz => ({ x: doorX(b), z: b.maxZ + dz }))),
    ];
    world.updateOuterDoorTraffic(agents, FAR, []);
    for (const { id } of ROOMS) expect(world.isDoorOpen(id), id).toBe(false);
    expect(physics.setColliderEnabled).not.toHaveBeenCalled();
    // A customer in front does not hold an open one either.
    for (const { id } of ROOMS) {
      world.openDoorForGuard(id);
      world.updateOuterDoorTraffic(agents, FAR, []);
      expect(world.isDoorOpen(id), id).toBe(false);
    }
    expect(createCustomerNavigationGraph().every(n => n.z > -23)).toBe(true);
  }));

  it.each(ROOMS)('$id: a door never closes on the player or a guard, anywhere its leaf sweeps', ({ id, b }) =>
    withArcade((arcade) => {
      const { world, doors, physics } = arcade;
      const door = doors.get(id);
      // Sample the leaf's far half through its whole swing, plus the doorway itself.
      const spots = [{ x: doorX(b), z: -23.25 }, { x: doorX(b), z: b.maxZ + 0.4 }];
      for (let k = 0; k <= 6; k++) {
        door.pivot.rotation.y = door.closedAngle + (door.openAngle - door.closedAngle) * k / 6;
        door.pivot.updateMatrixWorld(true);
        const leaf = door.pivot.getObjectByName('door_leaf') as THREE.Mesh;
        for (const t of [0.25, 0, -0.25, 0.5, -0.5]) {
          const width = (leaf.geometry as THREE.BoxGeometry).parameters.width;
          const p = leaf.localToWorld(new THREE.Vector3(width * t, 0, 0));
          spots.push({ x: p.x, z: p.z });
        }
      }
      settle(arcade);
      for (const spot of spots) {
        const at = `${spot.x.toFixed(2)},${spot.z.toFixed(2)}`;
        // The player's own close is held until they step clear.
        physics.getPlayerPosition.mockReturnValue(new THREE.Vector3(FAR.x, 0, FAR.z));
        expect(world.toggleDoor(id)).toBe(true);
        physics.getPlayerPosition.mockReturnValue(new THREE.Vector3(spot.x, 0, spot.z));
        expect(world.toggleDoor(id), `player at ${at}`).toBe(true);
        world.updateOuterDoorTraffic([], spot, []);
        expect(world.isDoorOpen(id), `player at ${at}`).toBe(true);
        // ...and a guard there holds it as well.
        world.updateOuterDoorTraffic([], FAR, [spot]);
        expect(world.isDoorOpen(id), `guard at ${at}`).toBe(true);
        world.updateOuterDoorTraffic([], FAR, []);
        expect(world.isDoorOpen(id), 'closes once clear').toBe(false);
      }
    }));

  it.each(ROOMS)('$id: a guard-opened door closes behind the guard', ({ id, b }) => withArcade(({ world }) => {
    expect(world.openDoorForGuard(id)).toBe(true);
    world.updateOuterDoorTraffic([], FAR, [{ x: doorX(b), z: b.maxZ + 1 }]);
    expect(world.isDoorOpen(id)).toBe(true);
    world.updateOuterDoorTraffic([], FAR, [{ x: doorX(b), z: b.maxZ + 4 }]);
    expect(world.isDoorOpen(id)).toBe(false);
  }));

  it.each(ROOMS)('$id: the open leaf stays inside the room, clear of its walls and props', ({ id, b }) =>
    withArcade((arcade) => {
      const { world, doors, staticBoxes } = arcade;
      world.toggleDoor(id);
      settle(arcade);
      const leaf = new THREE.Box3().setFromObject(doors.get(id).pivot);
      expect(leaf.min.x).toBeGreaterThan(b.minX);
      expect(leaf.max.x).toBeLessThan(b.maxX);
      expect(leaf.min.z).toBeGreaterThan(b.minZ);
      expect(leaf.max.z).toBeLessThan(-23.45);
      const own = staticBoxes[doors.get(id).collider.id - 1];
      for (const s of staticBoxes) {
        if (s === own || s.y + s.hy <= 0) continue;
        const solid = new THREE.Box3(
          new THREE.Vector3(s.x - s.hx, s.y - s.hy, s.z - s.hz), new THREE.Vector3(s.x + s.hx, s.y + s.hy, s.z + s.hz));
        expect(solid.expandByScalar(-0.015).intersectsBox(leaf), JSON.stringify(s)).toBe(false);
      }
    }));
});

describe('employee room (V3C)', () => {
  const b = EMPLOYEE_ROOM_BOUNDS;

  it('uses the agreed bounds, between the staff wing and the closet', () => {
    expect(b).toEqual({ minX: -16.8, maxX: -9.68, minZ: -28.6, maxZ: -23, doorXMin: -13.4, doorXMax: -11.9, doorHeight: 2.6 });
    expect(b.maxX).toBeLessThan(MAINTENANCE_ROOM_BOUNDS.minX);
    // Two 0.34 m walls stand back to back, 2 cm apart.
    expect(b.minX - 0.34).toBeGreaterThanOrEqual(STAFF_WING_BOUNDS.maxX + 0.34 + 0.02 - 1e-9);
  });

  it('the room has a floor collider at y = -0.05 and solid walls', () => withArcade(async ({ staticBoxes, doors }) => {
    const floors = staticBoxes.filter(f => Math.abs(f.y + f.hy + 0.05) < 1e-6);
    for (const x of [b.minX + 0.05, doorX(b), b.maxX - 0.05]) {
      for (const z of [b.minZ + 0.05, -26, b.maxZ - 0.2]) {
        expect(floors.some(f => Math.abs(f.x - x) <= f.hx && Math.abs(f.z - z) <= f.hz), `${x},${z}`).toBe(true);
      }
    }
    const { physics, setDoorCollider } = await realPhysics(staticBoxes);
    try {
      const push = (from: { x: number; z: number }, dx: number, dz: number) => {
        physics.setPlayerPosition(from.x, 0, from.z);
        for (let i = 0; i < 100; i++) {
          expect(physics.movePlayer(new THREE.Vector3(dx * 0.05, 0, dz * 0.05)).y).toBeCloseTo(0);
        }
        return physics.getPlayerPosition();
      };
      const lobby = { x: doorX(b), z: b.maxZ + 1.8 };
      const middle = { x: doorX(b), z: -24.8 };
      expect(push(lobby, 0, -1).z).toBeGreaterThan(-23.3); // the closed door stops the player
      expect(push(middle, 0, 1).z).toBeLessThan(-23.5);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, -1], [1, -1], [-1, -1], [1, 1], [-1, 1]]) {
        const p = push(middle, dx, dz);
        expect(p.x, `${dx},${dz}`).toBeGreaterThan(b.minX);
        expect(p.x, `${dx},${dz}`).toBeLessThan(b.maxX);
        expect(p.z, `${dx},${dz}`).toBeGreaterThan(b.minZ);
        expect(p.z, `${dx},${dz}`).toBeLessThan(b.maxZ);
      }
      setDoorCollider(doors.get('employee_door'), false);
      expect(push(lobby, 0, -1).z).toBeLessThan(-25); // open: straight in...
      expect(push(middle, 0, 1).z).toBeGreaterThan(b.maxZ); // ...and out again
    } finally {
      physics.dispose();
    }
  }));

  it.each(['closed', 'open'])('the marked locker is aimable from inside with the door %s and prompts for the shift only', (doorState) =>
    withArcade((arcade) => {
      const { world, interactables, registered } = arcade;
      if (doorState === 'open') {
        world.toggleDoor('employee_door');
        settle(arcade);
      }
      const locker = registered('employee_locker')!;
      const centre = centreOf(locker);
      expect(centre.x).toBeGreaterThan(b.minX);
      expect(centre.x).toBeLessThan(b.maxX);
      const inside = createGuardNavigationGraph().find(n => n.z < -23 && n.x < b.maxX)!;
      // Straight ahead of the doorway, seen from the lobby side of it with the door open.
      expect(Math.abs(centre.x - doorX(b))).toBeLessThan(0.05);
      const face = new THREE.Vector3(centre.x, 1.5, centre.z + 0.4);
      expect(interactables.hasLineOfSight(new THREE.Vector3(doorX(b), 1.65, b.maxZ + 1), face)).toBe(doorState === 'open');
      expect(inside.x).toBeCloseTo(doorX(b));
      const eye = new THREE.Vector3(inside.x, 1.6, centre.z + 2.2);
      expect(interactables.update(aim(eye, centre), createInitialState(() => 0.5), P)).toEqual(
        { id: 'employee_locker', prompt: 'Your Locker — Opens when your shift starts', actionable: false });
      expect(interactables.update(aim(eye, centre), shift(), P))
        .toEqual({ id: 'employee_locker', prompt: '[E] Open Your Locker', actionable: true });
    }));

  it('bench, plant and every nav edge stay clear of the new doorway', () => withArcade(({ interactables, staticBoxes, doors }) => {
    const own = staticBoxes[doors.get('employee_door').collider.id - 1];
    // No solid in a door-wide corridor from 1.6 m inside to 2.5 m out in the lobby.
    const inCorridor = staticBoxes.filter(s => s !== own && s.y + s.hy > 0 && s.y - s.hy < 1.8 &&
      s.x + s.hx > b.doorXMin + 0.07 && s.x - s.hx < b.doorXMax - 0.07 && s.z + s.hz > -24.6 && s.z - s.hz < -20.5);
    expect(inCorridor).toEqual([]);
    const guard = createGuardNavigationGraph();
    const inside = guard.findIndex(n => n.z < -23 && n.x < b.maxX);
    const front = guard[inside].neighbors[0];
    expect(guard[front].x).toBeCloseTo(doorX(b));
    expect(guard[front].neighbors).toContain(1);
    guard.forEach((node, i) => {
      for (const j of node.neighbors) {
        expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `${i} -> ${j}`).toBe(true);
      }
    });
    expect(interactables.blockingDoors(guard[front], guard[inside])).toEqual(['employee_door']);
  }));

  it('the lobby wall is whole around the doorway: panels, lintel, colliders and trim', () =>
    withArcade(({ scene, staticBoxes }) => {
      const caster = new THREE.Raycaster();
      /** The first surface a lobby ray at (x, y) meets, as a world z. */
      const surface = (x: number, y: number) => {
        caster.set(new THREE.Vector3(x, y, -22.5), new THREE.Vector3(0, 0, -1));
        return caster.intersectObject(scene, true)[0]?.point.z ?? -Infinity;
      };
      const walls = [b.doorXMin - 0.02, b.doorXMax + 0.02, b.minX - 0.1, -9.34, -9.1,
        MAINTENANCE_ROOM_BOUNDS.doorXMin - 0.02, MAINTENANCE_ROOM_BOUNDS.doorXMax + 0.02];
      for (const x of walls) {
        for (const y of [0.05, 2.62, 4.9]) expect(surface(x, y), `${x},${y}`).toBeGreaterThan(-23.001);
        expect(staticBoxes.some(s => Math.abs(s.x - x) <= s.hx && Math.abs(s.z - -23.25) <= s.hz &&
          s.y - s.hy <= 0 && s.y + s.hy >= 5), `collider at ${x}`).toBe(true);
      }
      for (const { b: room } of ROOMS) {
        for (const x of [room.doorXMin + 0.02, doorX(room), room.doorXMax - 0.02]) {
          expect(surface(x, 2.62), `lintel ${x}`).toBeGreaterThan(-23.001);
          expect(staticBoxes.some(s => Math.abs(s.x - x) <= s.hx && Math.abs(s.z - -23.25) <= s.hz &&
            s.y - s.hy <= 2.62 && s.y + s.hy >= 5), `lintel collider ${x}`).toBe(true);
          expect(surface(x, 4.55), `upper strip ${x}`).toBeGreaterThan(-22.96);
        }
        // The lower strip breaks for the doorway: only the recessed door is there.
        expect(surface(doorX(room), 1.05)).toBeLessThan(-23.3);
      }
      expect(surface(-9.5, 1.05), 'lower strip between the doorways').toBeGreaterThan(-22.96);
    }));

  it('has six lockers with one marked, a bench, a table, a noticeboard and one 9.5 m light', () => withArcade(({ scene }) => {
    const named = (name: string) => {
      const found: THREE.Object3D[] = [];
      scene.traverse(o => { if (o.name === name) found.push(o); });
      return found;
    };
    expect(named('employee_room_locker')).toHaveLength(6);
    expect(named('employee_room_locker').filter(o => o.userData.interactableId === 'employee_locker')).toHaveLength(1);
    for (const name of ['employee_room_bench', 'employee_room_table', 'employee_room_noticeboard']) {
      expect(named(name), name).toHaveLength(1);
      const c = centreOf(named(name)[0]);
      expect(c.x).toBeGreaterThan(b.minX);
      expect(c.x).toBeLessThan(b.maxX);
    }
    const lights: THREE.PointLight[] = [];
    scene.traverse(o => {
      if (o instanceof THREE.PointLight && o.position.z < b.maxZ && o.position.z > b.minZ && o.position.x < b.maxX && o.position.x > b.minX) lights.push(o);
    });
    expect(lights.map(l => l.distance)).toEqual([9.5]);
    // Something along each wall: lockers behind, the bench West, the table and its board East.
    const [bench] = named('employee_room_bench').map(centreOf);
    const [table] = named('employee_room_table').map(centreOf);
    const board = new THREE.Box3().setFromObject(named('employee_room_noticeboard')[0]);
    expect(bench.x - b.minX).toBeLessThan(0.5);
    expect(b.maxX - table.x).toBeLessThan(0.5);
    expect(board.max.x).toBeCloseTo(b.maxX, 6);
    expect(board.max.x - board.min.x).toBeLessThan(0.05);
    expect(board.getCenter(new THREE.Vector3()).z).toBeCloseTo(table.z, 6);
  }));

  it('the middle is open: 5.8 m by 3.2 m of clear floor, but for the front of the couch', () => withArcade(({ scene, staticBoxes, doors }) => {
    const own = staticBoxes[doors.get('employee_door').collider.id - 1];
    const inside = staticBoxes.filter(s => s !== own && s.y + s.hy > 0 && s.y - s.hy < 1.8 &&
      s.x + s.hx > -16.35 && s.x - s.hx < -10.45 && s.z + s.hz > -28.0 && s.z - s.hz < -24.0);
    // V5C: only the couch's own parts, in the corner between the doorway and the East wall.
    const couch = new THREE.Box3().setFromObject(scene.getObjectByName('employee_room_couch')!).expandByScalar(1e-6);
    const other = inside.filter(s => !couch.containsBox(new THREE.Box3(
      new THREE.Vector3(s.x - s.hx, s.y - s.hy, s.z - s.hz), new THREE.Vector3(s.x + s.hx, s.y + s.hy, s.z + s.hz))));
    expect(other).toEqual([]);
    expect(couch.min.x).toBeGreaterThan(-11.5);
    expect(couch.min.z).toBeGreaterThan(-24.4);
  }));
});

describe('the Break Room (V5C)', () => {
  const b = EMPLOYEE_ROOM_BOUNDS;
  const boxOf = (scene: THREE.Scene, name: string) => {
    const object = scene.getObjectByName(name);
    expect(object, name).toBeDefined();
    return new THREE.Box3().setFromObject(object!);
  };

  it('the sign over its door reads BREAK ROOM', () => withArcade(({ scene }) => {
    const signs: string[] = [];
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || Math.hypot(o.position.x - doorX(b), o.position.y - 3, o.position.z - b.maxZ) > 0.1) return;
      const canvas = (o.material as THREE.MeshBasicMaterial).map?.image as { getContext(id: '2d'): Mock2dContext } | undefined;
      for (const [text] of canvas?.getContext('2d').fillText.mock.calls ?? []) signs.push(text);
    });
    expect(signs).toEqual(['BREAK ROOM']);
  }));

  it('no text in the game says employee room, employees or staff room', () => {
    const banned = /\bemployees?['\u2019]? room\b|\bemployees\b|\bstaff room\b/i;
    const files = Object.entries(import.meta.glob<string>(['../../src/**/*.ts', '../../index.html'],
      { query: '?raw', import: 'default', eager: true }));
    expect(files.length).toBeGreaterThan(100);
    const found = files.flatMap(([file, code]) => code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((line) => line.replace(/(^|[^:])\/\/.*/, '$1'))
      .filter((line) => banned.test(line))
      .map((line) => `${file}: ${line.trim()}`));
    expect(found).toEqual([]);
  });

  it('a solid two-seat couch faces the TV on the back wall, and the couch is only for sitting on', () =>
    withArcade(({ scene, interactables, staticBoxes }) => {
      const couch = boxOf(scene, 'employee_room_couch');
      const tv = boxOf(scene, 'employee_room_tv');
      const [couchAt, tvAt] = [couch, tv].map((box) => box.getCenter(new THREE.Vector3()));
      const width = couch.max.x - couch.min.x;
      expect(width).toBeGreaterThan(1.4);
      expect(width).toBeLessThan(2);
      // In the room, its back to the front wall with no way in behind it or beside it.
      expect(couch.max.z).toBeCloseTo(-23.5, 6);
      expect(couch.min.x).toBeGreaterThan(b.doorXMax);
      expect(couch.max.x).toBeLessThanOrEqual(b.maxX);
      expect(b.maxX - couch.max.x).toBeLessThan(0.3);
      // The TV: on the back wall straight across from it, clear of the lockers and over every head-high step.
      expect(tvAt.x).toBeCloseTo(couchAt.x, 6);
      expect(tv.min.z - b.minZ).toBeGreaterThanOrEqual(0);
      expect(tv.min.z - b.minZ).toBeLessThan(0.02);
      expect(tv.max.z - tv.min.z).toBeLessThan(0.1);
      expect(tv.min.x).toBeGreaterThan(-11.5);
      expect(tv.max.x).toBeLessThan(b.maxX);
      expect(tv.min.y).toBeGreaterThan(1.6);
      expect(tv.max.y).toBeLessThan(3.1);
      const screen = scene.getObjectByName('employee_room_tv_screen')!;
      expect(screen.getWorldDirection(new THREE.Vector3()).z).toBeCloseTo(1);
      const seated = new THREE.Vector3(couchAt.x, 1.2, couchAt.z);
      const picture = screen.getWorldPosition(new THREE.Vector3());
      expect(interactables.hasLineOfSight(seated, picture)).toBe(true);
      // Something stops a body all along the couch's front.
      for (let x = couch.min.x + 0.05; x < couch.max.x; x += 0.1) {
        expect(staticBoxes.some(s => Math.abs(s.x - x) <= s.hx && s.z - s.hz <= couch.min.z + 0.05 && s.z + s.hz > couch.min.z &&
          s.y - s.hy <= 0.01 && s.y + s.hy > 0.35), `${x}`).toBe(true);
      }
      for (const name of ['employee_room_couch', 'employee_room_tv']) {
        scene.getObjectByName(name)!.traverse(o => expect(o.userData.interactableId, name).toBeUndefined());
      }
      expect(interactables.update(aim(new THREE.Vector3(couchAt.x, 1.65, -25.2), couchAt), shift(), P))
        .toEqual({ id: expect.stringMatching(/^break_room_couch_seat_[01]$/), prompt: '[E] Sit', actionable: true });
    }));

  it('the player and a guard walk to the locker, the bench, the table, the couch, the TV and the bathroom door', () =>
    withArcade(async ({ staticBoxes, interactables, doors }) => {
      const inside = { x: doorX(b), z: -24.6 };
      const stops = {
        locker: { x: doorX(b), z: -27.7 }, 'bathroom door': { x: -15.3, z: -27.9 }, bench: { x: -16.0, z: -26.0 },
        table: { x: -10.8, z: -26.0 }, couch: { x: -10.6, z: -24.75 }, 'the corner by the couch': { x: -10.05, z: -24.9 },
        'under the TV': { x: -10.6, z: -28.2 },
      };
      const { physics, setDoorCollider } = await realPhysics(staticBoxes);
      try {
        setDoorCollider(doors.get('employee_door'), false);
        const walk = (from: { x: number; z: number }, to: { x: number; z: number }) => {
          physics.setPlayerPosition(from.x, 0, from.z);
          for (let i = 0; i < 200; i++) {
            const p = physics.getPlayerPosition();
            const left = Math.hypot(to.x - p.x, to.z - p.z);
            if (left < 0.01) return 0;
            const k = Math.min(0.05, left) / left;
            physics.movePlayer(new THREE.Vector3((to.x - p.x) * k, 0, (to.z - p.z) * k));
          }
          const p = physics.getPlayerPosition();
          return Math.hypot(to.x - p.x, to.z - p.z);
        };
        for (const [name, at] of Object.entries(stops)) {
          expect(walk(inside, at), `to the ${name}`).toBeLessThan(0.05);
          expect(walk(at, inside), `back from the ${name}`).toBeLessThan(0.05);
          expect(interactables.canWalk(inside, at), `a guard to the ${name}`).toBe(true);
        }
        for (const point of followAreas().find(({ id }) => id === 'employee_room')!.points) {
          expect(interactables.canWalk(inside, point, isGuardOpenableDoor), `${point.x}, ${point.z}`).toBe(true);
        }
      } finally {
        physics.dispose();
      }
    }));

  it('from his search points a guard sees a player anywhere on the floor or up on the couch', () => withArcade((arcade) => {
    const { interactables, world, scene, staticBoxes } = arcade;
    world.toggleDoor('employee_door');
    settle(arcade);
    const { points } = followAreas().find(({ id }) => id === 'employee_room')!;
    const couch = boxOf(scene, 'employee_room_couch');
    const seen = (x: number, y: number, z: number) => points.some((p) =>
      interactables.hasLineOfSight(new THREE.Vector3(p.x, 1.65, p.z), new THREE.Vector3(x, y, z)));
    const unseen: string[] = [];
    for (let x = b.minX + 0.35; x < b.maxX - 0.3; x += 0.3) {
      for (let z = b.minZ + 0.35; z < -23.8; z += 0.3) {
        const inSolid = staticBoxes.some(s => s.y + s.hy > 0.1 && s.y - s.hy < 1.8 &&
          Math.abs(s.x - x) < s.hx + 0.3 && Math.abs(s.z - z) < s.hz + 0.3);
        if (!inSolid && !seen(x, 1.65, z)) unseen.push(`${x.toFixed(2)}, ${z.toFixed(2)}`);
      }
    }
    for (let x = couch.min.x; x <= couch.max.x + 0.01; x += 0.2) {
      for (const [z, feet] of [[-24.1, 0.45], [-23.85, 0.85]]) if (!seen(x, feet + 1.65, z)) unseen.push(`on the couch ${x.toFixed(2)}, ${z}`);
    }
    expect(unseen).toEqual([]);
  }));

  it("the TV shows the lounge TV's own picture, and goes dark with it in a power cut", async () => {
    const mock = createMock2dDocument();
    try {
      const { world, scene } = await buildWorld();
      const [lounge, breakRoom] = ['lounge_tv_screen', 'employee_room_tv_screen']
        .map((name) => scene.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>);
      // One material and one canvas for both: drawn once a slide.
      expect(breakRoom.material).toBe(lounge.material);
      const map = breakRoom.material.map!;
      const slides: LoungeSlide[] = [{ kind: 'league' }, { kind: 'ad' }];
      world.updateLoungeTv(0.1, slides);
      const { version } = map;
      for (let i = 0; i < 20; i++) world.updateLoungeTv(0.1, slides);
      expect(map.version).toBe(version);
      world.updateLoungeTv(LOUNGE_SLIDE_SECONDS, slides);
      expect(map.version).toBe(version + 1);

      const lit = breakRoom.material.color.clone();
      world.setPowerOut(true);
      expect(breakRoom.material.color.r).toBeCloseTo(lit.r * OUTAGE_NEON_SCALE, 6);
      world.setPowerOut(false);
      expect(breakRoom.material.color.equals(lit)).toBe(true);
    } finally {
      mock.restore();
      vi.unstubAllGlobals();
    }
  });
});

describe('the guidebook on the Break Room table (V6)', () => {
  const boxOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object);

  it('lies open on the table, two pages, clear of its edges and of the mug', () => withArcade(({ scene, registered }) => {
    const book = registered('guidebook')!;
    const table = scene.getObjectByName('employee_room_table')!;
    const at = boxOf(book);
    const top = boxOf(table.children[0]);
    expect(at.min.y).toBeCloseTo(top.max.y, 3);
    expect(at.max.y - at.min.y).toBeLessThan(0.06);
    expect(at.min.x).toBeGreaterThan(top.min.x);
    expect(at.max.x).toBeLessThan(top.max.x);
    expect(at.min.z).toBeGreaterThan(top.min.z);
    expect(at.max.z).toBeLessThan(top.max.z);
    // Longer than deep, across the reader who stands West of it.
    expect(at.max.z - at.min.z).toBeGreaterThan(at.max.x - at.min.x);
    const pages = book.children.filter(({ name }) => name === 'guidebook_page').map(boxOf);
    expect(pages).toHaveLength(2);
    const mug = boxOf(table.children.find((o) => (o as THREE.Mesh).geometry instanceof THREE.CylinderGeometry)!);
    expect(mug.min.z - at.max.z).toBeGreaterThan(0.05);
    // It has its own shine, but none of a hiding spot's, and adds no light.
    book.traverse((o) => {
      expect(o).not.toBeInstanceOf(THREE.Light);
      expect(o.name).not.toBe('glint');
    });
  }));

  it('prompts from everywhere at the table, before a shift and during one, and wins over the table under it', () => withArcade((arcade) => {
    const { interactables, registered } = arcade;
    const book = centreOf(registered('guidebook')!);
    const read = { id: 'guidebook', prompt: '[E] Read the Guidebook', actionable: true };
    for (const [x, z] of [[-10.75, -26], [-10.75, -25.3], [-10.75, -26.7], [-11.6, -26], [-12.4, -25], [-10.4, -24.85]]) {
      const camera = aim(new THREE.Vector3(x, 1.65, z), book);
      for (const state of [createInitialState(() => 0.5), shift()]) {
        expect(interactables.update(camera, state, P), `${x}, ${z}`).toEqual(read);
      }
    }
    // Beside it, only the table is there.
    const edge = aim(new THREE.Vector3(-10.75, 1.65, -26), new THREE.Vector3(-10.1, 0.75, -26.5));
    expect(interactables.update(edge, shift(), P)).toBeNull();
    // Not through the wall from the maintenance room.
    expect(interactables.update(aim(new THREE.Vector3(-8.6, 1.65, -26), book), shift(), P)?.id).not.toBe('guidebook');
  }));

  it('hides nobody and blocks no walk: it is no occluder', () => withArcade(({ interactables, registered }) => {
    const { x, y, z } = centreOf(registered('guidebook')!);
    expect(interactables.hasLineOfSight(new THREE.Vector3(x, y, z - 0.3), new THREE.Vector3(x, y, z + 0.3))).toBe(true);
  }));

  it('goes with the world', async () => {
    const mock = createMock2dDocument();
    try {
      const { world, registered } = await buildWorld();
      const disposed: string[] = [];
      const meshes: THREE.Mesh[] = [];
      registered('guidebook')!.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
      expect(meshes.length).toBeGreaterThan(2);
      for (const mesh of meshes) mesh.geometry.addEventListener('dispose', () => disposed.push(mesh.uuid));
      world.dispose();
      expect(new Set(disposed)).toEqual(new Set(meshes.map(({ uuid }) => uuid)));
    } finally {
      mock.restore();
      vi.unstubAllGlobals();
    }
  });
});
