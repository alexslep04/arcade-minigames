import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import { CASINO_AREA, RESTROOM_AREAS } from '../../src/world/areas';
import { EMPLOYEE_RESTROOM_BOUNDS } from '../../src/world/employeeRestroom';
import { EMPLOYEE_ROOM_BOUNDS } from '../../src/world/employeeRoom';
import { FENCE_SEAT } from '../../src/world/fenceNpc';
import { EAST_STAIRS, FIRE_STAIRS, FLOOR_Y, floorOf, type FloorId } from '../../src/world/floors';
import { FloorView, floorGroup } from '../../src/world/floorView';
import { InteractableManager } from '../../src/world/interactables';
import { MAINTENANCE_ROOM_BOUNDS } from '../../src/world/maintenanceCloset';
import { ArcadeWorld } from '../../src/world/scene';
import {
  CAMERA_LAMP_FLASH_HZ,
  CAMERA_RANGE_M,
  CAMERA_VIEW_HALF_ANGLE_DEG,
  HALL_CAMERA_ID,
  MONITOR_FEED_HEIGHT,
  MONITOR_FEED_WIDTH,
  SECURITY_CAMERAS,
  SecurityCameras,
  SecurityMonitors,
  cameraForward,
  cameraSeesPoint,
  createFeedCamera,
  type SecurityCameraSpec,
} from '../../src/world/securityCameras';
import { SECURITY_DOORWAY, SECURITY_ROOM_BOUNDS } from '../../src/world/securityRoom';
import { BASEMENT_CEILING_Y, BASEMENT_LIGHTS, BASEMENT_SIGNS, ELECTRICAL_ROOM_BOUNDS, SERVICE_CORRIDOR, SOUTH_STAIRS_PASSAGE } from '../../src/world/basementLayout';
import {
  MANAGER_OFFICE_BOUNDS,
  STAFF_WING_BOUNDS,
  STAFF_WING_CORRIDOR,
  WING_CORRIDOR_END_X,
  WING_ROOM_DOORS,
  WING_ROOM_DOORWAY,
} from '../../src/world/staffWingLayout';
import { PRIZE_CAGE_BOUNDS, STORAGE_DOORWAYS, STORAGE_OPEN } from '../../src/world/storageLayout';
import { VAULT_CRATE_PLACE, VAULT_HALLWAY, VAULT_KEYPAD, VAULT_ROOM_BOUNDS } from '../../src/world/vaultLayout';
import { buildArcade } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

type Rect = { minX: number; maxX: number; minZ: number; maxZ: number; floor?: FloorId };
const VAULT_GROUND_Y = FLOOR_Y[-1];
const groundOf = (r: Rect) => FLOOR_Y[floorOf(r)];

/** The areas the cameras cover (scene.ts zone comments; the casino is CASINO_AREA): public ones, the electrical room, the staff hallway and the vault's. */
const ZONES: Record<SecurityCameraSpec['zone'], Rect> = {
  lobby: { minX: -15, maxX: 13, minZ: -23, maxZ: -13 },
  hall: { minX: -15, maxX: 13, minZ: -13, maxZ: 15 },
  snack: { minX: -15, maxX: 13, minZ: 15, maxZ: 23 },
  west: { minX: -31, maxX: -15, minZ: -23, maxZ: 2 },
  bar: { minX: -31, maxX: -15, minZ: 2, maxZ: 23 },
  casino: CASINO_AREA,
  electrical: ELECTRICAL_ROOM_BOUNDS,
  staff_hall: STAFF_WING_CORRIDOR,
  vault: VAULT_HALLWAY,
  corridor: SERVICE_CORRIDOR[1],
};
/** Those under a lower ceiling: the staff wing's or the basement's. */
const LOW_ZONES: readonly SecurityCameraSpec['zone'][] = ['electrical', 'staff_hall', 'vault', 'corridor'];

/** The one private room with its own camera (V4F). */
const ELECTRICAL_ROOM = 'electrical room';
/** The cameras that may see into a private room: its own. The hallway's sees into no room off it since it hangs in the corner (V7). */
const mayLookInto = (room: string): string[] => (room === ELECTRICAL_ROOM ? ['camera_electrical'] : []);

/** Eye heights over the room's floor a player's head can be at: low, standing, and at the top of a jump. */
const EYES_Y = [1.0, 1.65, 2.3];

function grid(r: Rect, step: number, ys: readonly number[] = EYES_Y): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (let x = r.minX; x <= r.maxX + 1e-9; x += step) {
    for (let z = r.minZ; z <= r.maxZ + 1e-9; z += step) {
      for (const y of ys) points.push(new THREE.Vector3(x, groundOf(r) + y, z));
    }
  }
  return points;
}

/** How far in from a private area's bounds the feed test samples. */
const INSET_M = 0.6;

const inRect = (r: Rect, p: { x: number; z: number }) => p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;

describe('security cameras in the real arcade', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  let cameras: SecurityCameras;

  /** Every door open (finished swinging) or every door shut. */
  const setDoors = (open: boolean) => {
    for (const door of arcade.doors.values()) {
      door.isOpen = open;
      door.pivot.rotation.y = door.currentAngle = open ? door.openAngle : door.closedAngle;
      door.pivot.updateMatrixWorld(true);
    }
  };

  /** Each camera but the `exempt` that sees one of these points, with the first such point. */
  const seen = (points: readonly THREE.Vector3[], exempt: readonly string[] = []) => {
    const found: string[] = [];
    for (const cam of SECURITY_CAMERAS) {
      if (exempt.includes(cam.id)) continue;
      const point = points.find((p) => cameraSeesPoint(cam, p, arcade.interactables));
      if (point) found.push(`${cam.id} sees (${point.toArray().map((v) => v.toFixed(2)).join(', ')})`);
    }
    return found;
  };

  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
    cameras = arcade.populated.securityCameras;
    cameras.setLive(true);
  }, 60_000);

  afterAll(() => {
    clearCabinetScreenUpdaters();
    clearLiveScreenTextures();
    mock.restore();
  });

  it('has 12 cameras in the agreed zones', () => {
    expect([CAMERA_VIEW_HALF_ANGLE_DEG, CAMERA_RANGE_M, CAMERA_LAMP_FLASH_HZ]).toEqual([45, 14, 1.5]);
    expect(SECURITY_CAMERAS).toHaveLength(12);
    expect(new Set(SECURITY_CAMERAS.map((c) => c.id)).size).toBe(12);
    expect(SECURITY_CAMERAS[10]).toMatchObject({ id: 'camera_vault_lobby', zone: 'vault' });
    expect(SECURITY_CAMERAS[11]).toMatchObject({ id: 'camera_basement', zone: 'corridor', floor: -1 });
    expect(SECURITY_CAMERAS[8].zone).toBe('electrical');
    expect(SECURITY_CAMERAS[9]).toMatchObject({ id: HALL_CAMERA_ID, zone: 'staff_hall', yaw: -0.8901, y: 2.945 });
    const count = (zone: SecurityCameraSpec['zone']) => SECURITY_CAMERAS.filter((c) => c.zone === zone).length;
    expect({
      lobby: count('lobby'), hall: count('hall'), west: count('west'),
      snack: count('snack'), bar: count('bar'), casino: count('casino'), electrical: count('electrical'),
      staff_hall: count('staff_hall'), vault: count('vault'), corridor: count('corridor'),
    }).toEqual({ lobby: 1, hall: 2, west: 1, snack: 1, bar: 1, casino: 2, electrical: 1, staff_hall: 1, vault: 1, corridor: 1 });

    SECURITY_CAMERAS.forEach((cam, i) => {
      expect(inRect(ZONES[cam.zone], cam), cam.id).toBe(true);
      // Up by the ceiling, 5 m or its room's own, looking down into the room.
      const low = LOW_ZONES.includes(cam.zone);
      const ground = groundOf(ZONES[cam.zone]);
      expect(floorOf(cam), cam.id).toBe(floorOf(ZONES[cam.zone]));
      expect(cam.ceilingY, cam.id).toBe(low ? ground + 3.2 : cam.floor === 1 ? 10 : undefined);
      expect(cam.y - ground, cam.id).toBeGreaterThan(low ? 2.5 : 3.5);
      expect(cam.y - ground, cam.id).toBeLessThan(low ? 3.0 : 4.8);
      expect(cam.pitch, cam.id).toBeLessThan(0);
      // Each is built, with its lamp, and stays out of reach: no collider, nothing in the walkway.
      const group = arcade.scene.getObjectByName(`security_camera_${i}`);
      expect(group, cam.id).toBeDefined();
      expect(group!.getObjectByName(`security_camera_${i}_lamp`), cam.id).toBeDefined();
      expect(new THREE.Box3().setFromObject(group!).min.y - ground, cam.id).toBeGreaterThan(low ? 2.4 : 3.5);

      // It watches its own zone: a fair share of the zone's standing eyes is in view.
      const eyes = grid(ZONES[cam.zone], 0.5, [1.65]);
      const share = eyes.filter((p) => cameraSeesPoint(cam, p, arcade.interactables)).length / eyes.length;
      expect(share, cam.id).toBeGreaterThan(0.1);
    });
    // The cameras point at different places.
    const aims = SECURITY_CAMERAS.map((cam) => cameraForward(cam).multiplyScalar(8).add(new THREE.Vector3(cam.x, cam.y, cam.z)));
    for (let i = 0; i < aims.length; i++) {
      for (let k = i + 1; k < aims.length; k++) expect(aims[i].distanceTo(aims[k])).toBeGreaterThan(4);
    }
  });

  it('no camera sees into a restroom, the closet, the employee room, the security room or the vault', () => {
    const rooms: [string, Rect][] = [
      ['west restroom', RESTROOM_AREAS[0]],
      ['south restroom', RESTROOM_AREAS[1]],
      // Past the casino's 0.34 m wall: the grid's first row is on the wall's face, out in the casino.
      ['casino restroom', { ...RESTROOM_AREAS[2], minX: 29.34 }],
      ['closet', MAINTENANCE_ROOM_BOUNDS],
      ['employee room', EMPLOYEE_ROOM_BOUNDS],
      ['employee restroom', EMPLOYEE_RESTROOM_BOUNDS],
      ['security room', SECURITY_ROOM_BOUNDS],
      ["manager's office", MANAGER_OFFICE_BOUNDS],
      ['prize cage', PRIZE_CAGE_BOUNDS],
      [ELECTRICAL_ROOM, ELECTRICAL_ROOM_BOUNDS],
      ['vault', VAULT_ROOM_BOUNDS],
    ];
    for (const open of [false, true]) {
      setDoors(open);
      for (const [name, rect] of rooms) {
        const points = grid(rect, 0.25);
        const allowed = mayLookInto(name);
        expect(seen(points, allowed), `${name}, doors ${open ? 'open' : 'shut'}`).toEqual([]);
        // The live cameras together, as main.ts asks them.
        expect(points.some((p) => cameras.sees(p)), name).toBe(allowed.length > 0);
      }
    }
    setDoors(false);
    // The trespass check stays the guards' alone: a player at the monitors is unseen by every camera.
    expect(cameras.sees(new THREE.Vector3(15.3, 1.65, -20))).toBe(false);
  });

  it('no feed shows a private area: not in any feed frustum with a clear line from the lens', () => {
    // What the monitors show, not just what the cameras "see": the whole feed
    // frustum out to its far plane, at heights from the floor to above a head.
    const ys = [0.1, 1.0, 1.65, 2.4];
    const areas: [string, Rect][] = [
      ['west restroom', RESTROOM_AREAS[0]],
      ['south restroom', RESTROOM_AREAS[1]],
      ['casino restroom', RESTROOM_AREAS[2]],
      ['closet', MAINTENANCE_ROOM_BOUNDS],
      ['employee room', EMPLOYEE_ROOM_BOUNDS],
      ['employee restroom', EMPLOYEE_RESTROOM_BOUNDS],
      ['security room', SECURITY_ROOM_BOUNDS],
      ["manager's office", MANAGER_OFFICE_BOUNDS],
      ['prize cage', PRIZE_CAGE_BOUNDS],
      [ELECTRICAL_ROOM, ELECTRICAL_ROOM_BOUNDS],
      ['vault', VAULT_ROOM_BOUNDS],
      ["the spot in front of Dez", { minX: -30.4, maxX: -23.6, minZ: 17.4, maxZ: 19.7 }],
      ["Dez's booth", { minX: FENCE_SEAT.x - 1.5, maxX: FENCE_SEAT.x + 1.5, minZ: 19.7, maxZ: 23 }],
    ];
    const feeds = SECURITY_CAMERAS.map((cam) => {
      const camera = createFeedCamera(cam);
      expect(camera.far, cam.id).toBeGreaterThanOrEqual(CAMERA_RANGE_M);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      return { cam, camera, frustum };
    });
    const shown: string[] = [];
    for (const open of [false, true]) {
      setDoors(open);
      for (const [name, rect] of areas) {
        // The room itself: 0.6 m in from each bound, past the 0.5 m North wall and the
        // 0.34 m annex walls, so a wall's outer face or a door's recess is not the room.
        const points = grid({ minX: rect.minX + INSET_M, maxX: rect.maxX - INSET_M,
          minZ: rect.minZ + INSET_M, maxZ: rect.maxZ - INSET_M, floor: rect.floor }, 0.25, ys);
        for (const { cam, camera, frustum } of feeds) {
          if (mayLookInto(name).includes(cam.id)) continue;
          const point = points.find((p) => frustum.containsPoint(p) &&
            arcade.interactables.hasLineOfSight(camera.position, p));
          if (point) {
            shown.push(`${cam.id} shows ${name}, doors ${open ? 'open' : 'shut'}, at ` +
              `(${point.toArray().map((v) => v.toFixed(2)).join(', ')})`);
          }
        }
      }
    }
    setDoors(false);
    expect(shown).toEqual([]);
  });

  describe('the staff hallway camera (V5C)', () => {
    const HALL_CAMERA = SECURITY_CAMERAS[9];
    const { minX, maxX, minZ, maxZ } = STAFF_WING_CORRIDOR;

    it('sees the player before every hallway door, end to end', () => {
      const hidden: string[] = [];
      const check = (x: number, z: number, y: number) => {
        if (!cameraSeesPoint(HALL_CAMERA, new THREE.Vector3(x, y, z), arcade.interactables)) hidden.push(`(${x.toFixed(2)}, ${y}, ${z.toFixed(2)})`);
      };
      for (const open of [false, true]) {
        setDoors(open);
        for (const y of EYES_Y) {
          // Across each room door's opening, less a body, from the hallway's South wall to the threshold.
          const half = WING_ROOM_DOORWAY.width / 2 - 0.06 - 0.3;
          // The office's, the one of the stairs (V7), and the archway to the Break Room's door as far as the camera right over it can look down.
          const stairsX = -29.86;
          for (const [centreX, zs] of [
            [-22.9, [-23.8, -24.5, -25.2, -26, -26.3, minZ]],
            // The West door's leaf, all the way open, stands before the nearer half of it.
            [stairsX, [...(open ? [] : [-23.8, -24.5]), -25.2, -26, -26.3]],
            [-19.5, [-23.8, -24.5, -25.2]],
          ] as const) {
            for (const dx of [-half, 0, half]) for (const z of zs) check(centreX + dx, z, y);
          }
          // Inside both doors to the arcade, from the threshold on (V7).
          for (const x of [-28, -19.5]) for (const dx of [-half, 0, half]) for (const z of [-23.8, -24.5, -25]) check(x + dx, z, y);
          // Down the hallway from its West end to its East door: only the West door's own open leaf stands in the way.
          for (let x = open ? -28.4 : -30.3; x <= -20.6; x += 0.5) for (const z of [-23.8, -25, -26.2]) check(x, z, y);
        }
      }
      setDoors(false);
      expect(hidden).toEqual([]);
    });

    it('sees nothing in the lobby, the Break Room or a restroom, with every door open', () => {
      const open: Rect[] = [{ ...ZONES.west, maxZ: -9, minZ: maxZ + 0.01 }, ZONES.lobby];
      const rects: Rect[] = [...open, EMPLOYEE_ROOM_BOUNDS, EMPLOYEE_RESTROOM_BOUNDS, ...RESTROOM_AREAS];
      const camera = createFeedCamera(HALL_CAMERA);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const visible: string[] = [];
      for (const share of [0, 0.5, 1]) {
        for (const { pivot, openAngle, closedAngle } of arcade.doors.values()) {
          pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
          pivot.updateMatrixWorld(true);
        }
        for (const rect of rects) {
          for (const p of grid(rect, 0.25, [0.1, 1.0, 1.65, 2.4])) {
            // Its picture has both doors to the arcade in it (V7), so what shows through them open is the arcade's floor.
            const throughDoor = share > 0 && open.includes(rect);
            if (cameraSeesPoint(HALL_CAMERA, p, arcade.interactables) ||
              (!throughDoor && frustum.containsPoint(p) && arcade.interactables.hasLineOfSight(camera.position, p))) visible.push(p.toArray().join(', '));
          }
        }
      }
      setDoors(false);
      expect(visible).toEqual([]);
    });

    it('is silent with the cameras cut or nobody at the monitors', () => {
      const atDoor = new THREE.Vector3(-22.9, 1.65, -26.4);
      expect(cameras.sees(atDoor, HALL_CAMERA_ID)).toBe(true);
      // Its own eye only: another camera's view is not its.
      const spec = SECURITY_CAMERAS[0];
      const lobby = cameraForward(spec).multiplyScalar(6).add(new THREE.Vector3(spec.x, spec.y, spec.z));
      expect(cameras.sees(lobby)).toBe(true);
      expect(cameras.sees(lobby, HALL_CAMERA_ID)).toBe(false);
      cameras.setDown(true);
      expect(cameras.sees(atDoor, HALL_CAMERA_ID)).toBe(false);
      cameras.setDown(false);
      cameras.setLive(false);
      expect(cameras.sees(atDoor, HALL_CAMERA_ID)).toBe(false);
      cameras.setLive(true);
      expect(cameras.sees(atDoor, HALL_CAMERA_ID)).toBe(true);
    });

    it('hangs clear of the walls, the signs, the ceiling panels and every door however far open', () => {
      const group = arcade.scene.getObjectByName('security_camera_9')!;
      const parts = group.children.map((part) => new THREE.Box3().setFromObject(part));
      const [head, rod] = parts;
      expect(rod.max.y).toBeCloseTo(3.2, 6);
      expect(rod.min.y).toBeLessThan(head.max.y);
      expect(head.max.y).toBeLessThan(3.2 - 0.02);
      expect(head.min.x).toBeGreaterThan(minX + 0.01);
      expect(head.max.x).toBeLessThan(WING_CORRIDOR_END_X - 0.01);
      expect(WING_CORRIDOR_END_X).toBeLessThan(maxX);
      // In the corner by the East door (V7), over everybody's head.
      expect(head.min.z).toBeGreaterThan(minZ + 0.01);
      expect(head.max.z).toBeLessThan(-23.5 - 1);
      expect(head.min.y).toBeGreaterThan(2.7);
      expect(STAFF_WING_BOUNDS.minX).toBe(minX);
      const others = ['staff_wing_light_west_panel', 'staff_wing_light_east_panel', 'west_stairs_door_sign', 'office_door_sign', 'wing_archway_sign'].map((name) =>
        new THREE.Box3().setFromObject(arcade.scene.getObjectByName(name)!));
      for (const part of parts) for (const other of others) expect(part.intersectsBox(other)).toBe(false);
      const doors = [...WING_ROOM_DOORS.map(({ id }) => id), 'staff_wing_door', 'staff_wing_west_door', 'west_stairs_door'];
      for (const id of doors) {
        const { pivot, openAngle, closedAngle } = arcade.doors.get(id);
        for (let k = 0; k <= 10; k++) {
          pivot.rotation.y = closedAngle + (openAngle - closedAngle) * k / 10;
          pivot.updateMatrixWorld(true);
          expect(head.intersectsBox(new THREE.Box3().setFromObject(pivot)), `${id} ${k}/10`).toBe(false);
        }
      }
      setDoors(false);
    });
  });

  describe('the camera of the hallway before the vault (V5D, downstairs since V7)', () => {
    const HALLWAY_CAMERA = SECURITY_CAMERAS[10];
    /** One door alone, `share` of the way open. */
    const setDoor = (id: string, share: number) => {
      const { pivot, openAngle, closedAngle } = arcade.doors.get(id);
      pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
      pivot.updateMatrixWorld(true);
    };
    /** Every spot of the hallway's floor a body fits on, its corners included. */
    const spots = () => {
      const { minX, maxX, minZ, maxZ } = VAULT_HALLWAY;
      const floor = arcade.world.getStaticFloor(-1);
      const at = (from: number, to: number, steps: number) => Array.from({ length: steps + 1 }, (_, i) => from + (to - from) * i / steps);
      return at(minX + 0.36, maxX - 0.36, 20).flatMap((x) => at(minZ + 0.36, maxZ - 0.36, 60).map((z) => ({ x, z })))
        .filter(({ x, z }) => !floor.blockedDisc(x, z, 0.35));
    };
    const sees = (x: number, z: number, y = 1.65) =>
      cameraSeesPoint(HALLWAY_CAMERA, new THREE.Vector3(x, VAULT_GROUND_Y + y, z), arcade.interactables);
    const unseen = (places: { x: number; z: number }[]) => places.filter(({ x, z }) => !sees(x, z));

    it('sees whoever stands anywhere in the hallway, but right under it and at the stairs\' foot 14 m away', () => {
      expect(spots().length).toBeGreaterThan(1000);
      for (const vaultDoor of [0, 0.5, 1]) {
        setDoor('vault_door', vaultDoor);
        for (const { x, z } of unseen(spots())) {
          const label = `vault door ${vaultDoor}: ${x.toFixed(2)}, ${z.toFixed(2)}`;
          const under = z > 12.6;
          const far = Math.hypot(x - HALLWAY_CAMERA.x, 1.65 + VAULT_GROUND_Y - HALLWAY_CAMERA.y, z - HALLWAY_CAMERA.z) > CAMERA_RANGE_M;
          const keypad = Math.abs(z - VAULT_KEYPAD.z) < 0.5 && x > VAULT_HALLWAY.maxX - 0.4;
          expect(under || far || keypad, label).toBe(true);
        }
      }
      setDoors(false);
    });

    it('sees the way in to the vault and its keypad, whoever comes off the stairs or out of the passage, and nobody on the stairs', () => {
      for (const share of [0, 0.5, 1]) {
        setDoor('vault_lobby_door', share);
        setDoor('vault_door', share);
        for (const y of EYES_Y) {
          for (const [x, z] of [[29.8, 0.4], [30.6, 6.5], [31, 6.5], [30.8, 7.65], [29.8, 11.6], [28.8, 12.5]]) expect(sees(x, z, y), `${share}: ${x}, ${z}, ${y}`).toBe(true);
          for (const { x, z } of [...EAST_STAIRS.via, FIRE_STAIRS.bottom, ...FIRE_STAIRS.via]) expect(sees(x, z, y), `${share}: ${x}, ${z}, ${y}`).toBe(false);
        }
      }
      setDoors(false);
    });

    it('sees nothing of the vault, itself or on the monitor, however its door stands', () => {
      const camera = createFeedCamera(HALLWAY_CAMERA);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const inside = grid({ ...VAULT_ROOM_BOUNDS, minX: VAULT_ROOM_BOUNDS.minX + 0.02 }, 0.1, [0.1, 0.6, 1.0, 1.65, 2.1, 2.4]);
      const visible: string[] = [];
      for (const lobbyDoor of [0, 1]) for (const vaultDoor of [0, 0.25, 0.5, 0.75, 1]) {
        setDoor('vault_lobby_door', lobbyDoor);
        setDoor('vault_door', vaultDoor);
        for (const p of inside) {
          if (cameraSeesPoint(HALLWAY_CAMERA, p, arcade.interactables) ||
            (frustum.containsPoint(p) && arcade.interactables.hasLineOfSight(camera.position, p))) visible.push(p.toArray().map((v) => v.toFixed(2)).join(', '));
        }
      }
      setDoors(false);
      expect(visible).toEqual([]);
    });

    it('hangs clear of the walls, the lamp and both doors however far open', () => {
      const group = arcade.scene.getObjectByName('security_camera_10')!;
      const [head, rod] = group.children.map((part) => new THREE.Box3().setFromObject(part));
      const { minX, maxX, minZ, maxZ } = VAULT_HALLWAY;
      expect(rod.max.y).toBeCloseTo(BASEMENT_CEILING_Y, 6);
      expect(head.max.y).toBeLessThan(BASEMENT_CEILING_Y - 0.02);
      expect(head.min.x > minX + 0.36 && head.max.x < maxX && head.min.z > minZ && head.max.z < maxZ).toBe(true);
      const { floor: _floor, height, stands: _stands, ...crate } = VAULT_CRATE_PLACE;
      const others = [
        new THREE.Box3().setFromObject(arcade.scene.getObjectByName('vault_keypad')!),
        ...BASEMENT_LIGHTS.map(({ x, z }) => new THREE.Box3(new THREE.Vector3(x - 0.7, BASEMENT_CEILING_Y - 0.1, z - 0.7), new THREE.Vector3(x + 0.7, BASEMENT_CEILING_Y, z + 0.7))),
        // The crate's place, and whoever stands on one.
        new THREE.Box3(new THREE.Vector3(crate.minX, VAULT_GROUND_Y, crate.minZ), new THREE.Vector3(crate.maxX, VAULT_GROUND_Y + height, crate.maxZ)),
      ];
      for (const part of [head, rod]) for (const other of others) expect(part.intersectsBox(other)).toBe(false);
      for (const id of ['vault_lobby_door', 'vault_door']) {
        for (let k = 0; k <= 10; k++) {
          setDoor(id, k / 10);
          expect(head.intersectsBox(new THREE.Box3().setFromObject(arcade.doors.get(id).pivot)), `${id} ${k}/10`).toBe(false);
        }
      }
      setDoors(false);
    });
  });

  it('no camera sees the spot in front of Dez', () => {
    // fenceNpc.test's stand points (x -30.4..-23.6, z 17.4..19.7), its prompt
    // eye, and Dez's booth itself, with every door shut and open.
    const front = grid({ minX: -30.4, maxX: -23.6, minZ: 17.4, maxZ: 19.7 }, 0.2);
    front.push(new THREE.Vector3(FENCE_SEAT.x, 1.65, 19.4));
    front.push(...grid({ minX: FENCE_SEAT.x - 1.5, maxX: FENCE_SEAT.x + 1.5, minZ: 19.7, maxZ: 23 }, 0.25));
    for (const open of [false, true]) {
      setDoors(open);
      expect(seen(front), `doors ${open ? 'open' : 'shut'}`).toEqual([]);
    }
    setDoors(false);
  });

  describe('the camera of the service corridor (V7)', () => {
    const CORRIDOR_CAMERA = SECURITY_CAMERAS[11];
    const GROUND_Y = FLOOR_Y[-1];
    const [, EAST_SIDE, SOUTH_SIDE] = SERVICE_CORRIDOR;
    const sees = (x: number, z: number, y = 1.65) => cameraSeesPoint(CORRIDOR_CAMERA, new THREE.Vector3(x, GROUND_Y + y, z), arcade.interactables);
    const doorShares = [0, 0.5, 1];
    const setAll = (share: number) => {
      for (const { pivot, openAngle, closedAngle } of arcade.doors.values()) {
        pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
        pivot.updateMatrixWorld(true);
      }
    };

    it('nobody gets past it from the South stairs, or between the electrical room and the storage hall,', () => {
      for (const share of doorShares) {
        setAll(share);
        for (const y of [1.0, 1.65]) {
          // Across the whole width before the passage, both doors of the hall on its sides, and the electrical room's.
          for (let x = EAST_SIDE.minX + 0.35; x <= EAST_SIDE.maxX - 0.35; x += 0.1) for (let z = 15; z <= SOUTH_STAIRS_PASSAGE.maxZ; z += 0.2) expect(sees(x, z, y), `${share}: ${x}, ${z}, ${y}`).toBe(true);
          for (let x = -9; x <= -7; x += 0.2) for (let z = SOUTH_SIDE.minZ + 0.05; z <= 26.8; z += 0.1) expect(sees(x, z, y), `${share}: ${x}, ${z}, ${y}`).toBe(true);
        }
      }
      setDoors(false);
    });

    it('reports nobody in the storage hall, the electrical room, the passage or on the stairs, with every door open', () => {
      for (const share of doorShares) {
        setAll(share);
        for (const rect of [...STORAGE_OPEN, ...STORAGE_DOORWAYS, ELECTRICAL_ROOM_BOUNDS, SOUTH_STAIRS_PASSAGE]) {
          // The edges are the corridor's too.
          const inner = { ...rect, minX: rect.minX + 0.01, maxX: rect.maxX - 0.01, minZ: rect.minZ + 0.01, maxZ: rect.maxZ - 0.01 };
          expect(grid(inner, 0.2).filter((p) => cameraSeesPoint(CORRIDOR_CAMERA, p, arcade.interactables))).toEqual([]);
        }
      }
      setDoors(false);
    });

    it('sees nobody straight above, and is cut with the others', () => {
      expect(sees(-1.5, 22)).toBe(true);
      expect(cameraSeesPoint(CORRIDOR_CAMERA, new THREE.Vector3(-1.5, 1.65, 22), arcade.interactables)).toBe(false);
      const eye = new THREE.Vector3(-1.5, GROUND_Y + 1.65, 22);
      expect(cameras.sees(eye)).toBe(true);
      cameras.setDown(true);
      expect(cameras.sees(eye)).toBe(false);
      cameras.setDown(false);
      expect(cameras.sees(eye)).toBe(true);
    });

    it('hangs clear of the walls, the lamps and the signs, over everybody\'s head', () => {
      const [head, rod] = arcade.scene.getObjectByName('security_camera_11')!.children.map((part) => new THREE.Box3().setFromObject(part));
      expect(rod.max.y).toBeCloseTo(BASEMENT_CEILING_Y, 6);
      expect(head.max.y).toBeLessThan(BASEMENT_CEILING_Y - 0.02);
      expect(head.min.y - GROUND_Y).toBeGreaterThan(2.6);
      expect(head.max.x < EAST_SIDE.maxX - 0.01 && head.max.z < SOUTH_SIDE.maxZ - 0.01).toBe(true);
      const others = [
        ...BASEMENT_LIGHTS.map(({ x, z }) => new THREE.Box3(new THREE.Vector3(x - 0.7, BASEMENT_CEILING_Y - 0.1, z - 0.7), new THREE.Vector3(x + 0.7, BASEMENT_CEILING_Y, z + 0.7))),
        ...BASEMENT_SIGNS.map(({ x, z }) => new THREE.Box3(new THREE.Vector3(x - 0.05, GROUND_Y, z - 0.8), new THREE.Vector3(x + 0.05, BASEMENT_CEILING_Y, z + 0.8))),
      ];
      for (const part of [head, rod]) for (const other of others) expect(part.intersectsBox(other)).toBe(false);
    });
  });
});

describe('cameraSeesPoint', () => {
  const cam: SecurityCameraSpec = { id: 'test', zone: 'hall', x: 0, y: 4, z: 0, yaw: 0, pitch: 0 };
  const at = (deg: number, dist: number, c = cam) => {
    const a = THREE.MathUtils.degToRad(deg);
    return new THREE.Vector3(c.x + Math.sin(a) * dist, c.y, c.z + Math.cos(a) * dist);
  };

  it('a camera sees through its cone and range, and not through occluders', () => {
    const world = new InteractableManager();
    // Straight ahead, near the range limit and just past it.
    expect(cameraSeesPoint(cam, at(0, 5), world)).toBe(true);
    expect(cameraSeesPoint(cam, at(0, 13.9), world)).toBe(true);
    expect(cameraSeesPoint(cam, at(0, 14.1), world)).toBe(false);
    // The cone's edge, either side, then behind.
    for (const side of [-1, 1]) {
      expect(cameraSeesPoint(cam, at(side * 44, 6), world)).toBe(true);
      expect(cameraSeesPoint(cam, at(side * 46, 6), world)).toBe(false);
    }
    expect(cameraSeesPoint(cam, at(180, 3), world)).toBe(false);
    // The cone is 3D: pitched down 30°, it sees the floor ahead and not the ceiling.
    const down = { ...cam, pitch: -Math.PI / 6 };
    expect(cameraSeesPoint(down, new THREE.Vector3(0, 0.5, 6), world)).toBe(true);
    expect(cameraSeesPoint(cam, new THREE.Vector3(0, -1.5, 3), world)).toBe(false);
    expect(cameraSeesPoint(down, new THREE.Vector3(0, 9, 4), world)).toBe(false);
    // Yaw turns it like a guard's: yaw π/2 faces +X.
    const east = { ...cam, yaw: Math.PI / 2 };
    expect(cameraSeesPoint(east, new THREE.Vector3(6, 4, 0), world)).toBe(true);
    expect(cameraSeesPoint(east, new THREE.Vector3(0, 4, 6), world)).toBe(false);

    // A registered wall between them blocks the view, as it blocks a guard's.
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 8, 0.2), new THREE.MeshBasicMaterial());
    wall.position.set(0, 4, 3);
    wall.updateMatrixWorld(true);
    world.registerOccluder(wall);
    expect(cameraSeesPoint(cam, at(0, 5), world)).toBe(false);
    expect(cameraSeesPoint(cam, at(40, 6), world)).toBe(true);
    // The same rule is what SecurityCameras asks, and only while live.
    const scene = new THREE.Scene();
    const cameras = new SecurityCameras(scene, world);
    const spec = SECURITY_CAMERAS[0];
    const ahead = cameraForward(spec).multiplyScalar(6).add(new THREE.Vector3(spec.x, spec.y, spec.z));
    expect(cameras.sees(ahead)).toBe(false);
    cameras.setLive(true);
    expect(cameras.sees(ahead)).toBe(true);
    cameras.setLive(false);
    expect(cameras.sees(ahead)).toBe(false);
    cameras.dispose();
  });
});

describe('SecurityCameras lamps', () => {
  it('each lamp is a 7 cm dome under the housing\'s front, in plain view from the floor it watches (R22)', () => {
    const scene = new THREE.Scene();
    const cameras = new SecurityCameras(scene, new InteractableManager());
    scene.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster();
    SECURITY_CAMERAS.forEach((cam, i) => {
      const group = scene.getObjectByName(`security_camera_${i}`)!;
      const lamp = group.getObjectByName(`security_camera_${i}_lamp`) as THREE.Mesh;
      expect((lamp.geometry as THREE.SphereGeometry).parameters.radius, cam.id).toBeCloseTo(0.07, 3);
      // It hangs from the housing's underside, below the lens however steeply that points down.
      const lens = new THREE.Vector3(cam.x, cam.y, cam.z);
      const lampBox = new THREE.Box3().setFromObject(lamp);
      expect(lamp.position.y - 0.07, cam.id).toBeLessThan(-0.1);
      expect(lampBox.min.y, cam.id).toBeLessThan(cam.ceilingY ? cam.y : cam.y - 0.1);
      // Standing anywhere along its view, 3–14 m out or as far as its own small room goes, nothing of the camera hides the lamp.
      const dome = lamp.localToWorld(new THREE.Vector3(0, -0.035, 0));
      const heading = new THREE.Vector3(Math.sin(cam.yaw), 0, Math.cos(cam.yaw));
      for (const d of cam.zone === 'electrical' ? [1, 1.75, 2.5] : cam.zone === 'staff_hall' ? [1, 3, 6, 10] : cam.zone === 'vault' ? [1, 3, 6, 10] : [3, 6, 10, 14]) {
        const viewer = lens.clone().addScaledVector(heading, d).setY(groundOf(ZONES[cam.zone]) + 1.65);
        raycaster.set(viewer, dome.clone().sub(viewer).normalize());
        const [first] = raycaster.intersectObject(group, true);
        expect(first?.object, `${cam.id} from ${d} m`).toBe(lamp);
      }
    });
    // One shared dome geometry and material, freed on dispose.
    const lamps = SECURITY_CAMERAS.map((_, i) => scene.getObjectByName(`security_camera_${i}_lamp`) as THREE.Mesh);
    expect(new Set(lamps.map((lamp) => lamp.geometry)).size).toBe(1);
    const geometryDispose = vi.spyOn(lamps[0].geometry, 'dispose');
    const materialDispose = vi.spyOn(lamps[0].material as THREE.Material, 'dispose');
    cameras.dispose();
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
  });

  it('lamps are dark when not live and flash at 1.5 Hz when live', () => {
    const scene = new THREE.Scene();
    const cameras = new SecurityCameras(scene, new InteractableManager());
    const lamps = SECURITY_CAMERAS.map((_, i) => scene.getObjectByName(`security_camera_${i}_lamp`) as THREE.Mesh);
    expect(lamps.every(Boolean)).toBe(true);
    const material = lamps[0].material as THREE.MeshBasicMaterial;
    // One shared material: they all flash together.
    expect(lamps.every((lamp) => lamp.material === material)).toBe(true);
    const dark = material.color.getHex();
    expect(cameras.isLampLit()).toBe(false);

    const dt = 1 / 60;
    for (let i = 0; i < 120; i++) cameras.update(dt);
    expect(cameras.isLampLit()).toBe(false);
    expect(material.color.getHex()).toBe(dark);

    // Lit the moment it goes live, then on for half of each 1/1.5 s period.
    cameras.setLive(true);
    expect(cameras.isLampLit()).toBe(true);
    const lit = material.color.getHex();
    expect(lit).not.toBe(dark);
    expect(new THREE.Color(lit).r).toBeGreaterThan(0.8);
    const trace: boolean[] = [];
    for (let i = 0; i < 240; i++) { // 4 s
      cameras.update(dt);
      trace.push(cameras.isLampLit());
      expect(material.color.getHex()).toBe(cameras.isLampLit() ? lit : dark);
    }
    const rises = trace.filter((on, i) => on && !trace[i - 1] && i > 0).length;
    expect(rises).toBe(Math.floor(4 * CAMERA_LAMP_FLASH_HZ)); // 6 flashes in 4 s
    expect(trace.filter(Boolean).length / trace.length).toBeCloseTo(0.5, 1);

    // The colour is written only when it changes, not every frame.
    const writes = vi.spyOn(material.color, 'setHex');
    for (let i = 0; i < 6; i++) cameras.update(dt);
    expect(writes.mock.calls.length).toBeLessThanOrEqual(1);
    writes.mockRestore();

    cameras.setLive(false);
    expect(cameras.isLampLit()).toBe(false);
    expect(material.color.getHex()).toBe(dark);
    for (let i = 0; i < 60; i++) cameras.update(dt);
    expect(cameras.isLampLit()).toBe(false);
    cameras.dispose();
  });
});

describe('SecurityCameras down (V4F)', () => {
  it('cameras down: blind even while monitored, lamps dark and still; back up they flash again', () => {
    const scene = new THREE.Scene();
    const cameras = new SecurityCameras(scene, new InteractableManager());
    const lamp = scene.getObjectByName('security_camera_8_lamp') as THREE.Mesh;
    const color = (lamp.material as THREE.MeshBasicMaterial).color;
    const dark = color.getHex();
    const spec = SECURITY_CAMERAS[0];
    const ahead = cameraForward(spec).multiplyScalar(6).add(new THREE.Vector3(spec.x, spec.y, spec.z));
    const expectBlind = () => {
      const writes = vi.spyOn(color, 'setHex');
      for (let i = 0; i < 60; i++) {
        cameras.update(1 / 60);
        expect(cameras.isLampLit()).toBe(false);
        expect(cameras.sees(ahead)).toBe(false);
      }
      expect(writes).not.toHaveBeenCalled();
      writes.mockRestore();
      expect(color.getHex()).toBe(dark);
    };

    cameras.setLive(true);
    expect(cameras.isDown()).toBe(false);
    expect(cameras.isLampLit()).toBe(true);
    cameras.setDown(true);
    expect(cameras.isDown()).toBe(true);
    expectBlind();
    // A guard sitting down at the dead monitors lights nothing.
    cameras.setLive(false);
    cameras.setLive(true);
    expectBlind();
    // The desk was tracked meanwhile: still monitored, they see at once and flash.
    cameras.setDown(false);
    expect(cameras.isDown()).toBe(false);
    expect(cameras.isLampLit()).toBe(true);
    expect(cameras.sees(ahead)).toBe(true);
    const trace: boolean[] = [];
    for (let i = 0; i < 60; i++) {
      cameras.update(1 / 60);
      trace.push(cameras.isLampLit());
    }
    expect(new Set(trace).size).toBe(2);
    // Left while down: they come back up dark.
    cameras.setDown(true);
    cameras.setLive(false);
    cameras.setDown(false);
    expectBlind();
    cameras.dispose();
  });
});

/** A monitor screen for each camera, as buildSecurityRoom makes them: planes with their own basic material. */
function makeScreens(): THREE.Mesh[] {
  const geometry = new THREE.PlaneGeometry(0.72, 0.42);
  return SECURITY_CAMERAS.map((_, i) => {
    const screen = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x0b1a24 }));
    screen.name = `security_monitor_${i}`;
    return screen;
  });
}

/** Records what a WebGLRenderer would be asked: each target set and each render with what was visible. */
function fakeRenderer(screens: readonly THREE.Mesh[]) {
  const previous = { name: 'previous target' } as unknown as THREE.WebGLRenderTarget;
  let current: THREE.WebGLRenderTarget | null = previous;
  const renders: { target: THREE.WebGLRenderTarget | null; camera: THREE.Camera; screensShown: boolean[] }[] = [];
  const renderer = {
    getRenderTarget: vi.fn(() => current),
    setRenderTarget: vi.fn((target: THREE.WebGLRenderTarget | null) => { current = target; }),
    render: vi.fn((_scene: THREE.Object3D, camera: THREE.Camera) => {
      renders.push({ target: current, camera, screensShown: screens.map((s) => s.visible) });
    }),
  };
  return { renderer, renders, previous, current: () => current, reset: (to: THREE.WebGLRenderTarget | null) => { current = to; } };
}

describe('SecurityMonitors', () => {
  it('feeds are 256×144, render one per frame in turn, and only near the room', () => {
    const scene = new THREE.Scene();
    const screens = makeScreens();
    const monitors = new SecurityMonitors(screens, SECURITY_CAMERAS);
    const fake = fakeRenderer(screens);

    // Inactive: nothing is rendered and the target is never touched.
    for (let i = 0; i < 5; i++) monitors.update(fake.renderer, scene, false, false);
    expect(fake.renderer.render).not.toHaveBeenCalled();
    expect(fake.renderer.setRenderTarget).not.toHaveBeenCalled();

    // Active: one feed a frame, each camera in turn, twice round.
    for (let i = 0; i < 2 * SECURITY_CAMERAS.length; i++) {
      monitors.update(fake.renderer, scene, true, false);
      expect(fake.renders).toHaveLength(i + 1);
      // The previous target is back after every feed.
      expect(fake.current()).toBe(fake.previous);
    }
    const targets = fake.renders.map((r) => r.target as THREE.WebGLRenderTarget);
    for (let i = 0; i < SECURITY_CAMERAS.length; i++) {
      const target = targets[i];
      expect(target).toBeInstanceOf(THREE.WebGLRenderTarget);
      expect([target.width, target.height]).toEqual([MONITOR_FEED_WIDTH, MONITOR_FEED_HEIGHT]);
      expect([MONITOR_FEED_WIDTH, MONITOR_FEED_HEIGHT]).toEqual([256, 144]);
      expect(targets[i + SECURITY_CAMERAS.length]).toBe(target);
      // Screen i shows camera i's feed.
      expect((screens[i].material as THREE.MeshBasicMaterial).map).toBe(target.texture);
      // Seen from camera i: fov 60, 16:9, at the camera, looking where it points.
      const camera = fake.renders[i].camera as THREE.PerspectiveCamera;
      const spec = SECURITY_CAMERAS[i];
      expect([camera.fov, camera.aspect]).toEqual([60, 16 / 9]);
      // It shows no farther than the camera watches.
      expect(camera.far).toBe(CAMERA_RANGE_M);
      expect(camera.position.toArray()).toEqual([spec.x, spec.y, spec.z]);
      const dir = camera.getWorldDirection(new THREE.Vector3());
      expect(dir.distanceTo(cameraForward(spec))).toBeLessThan(1e-6);
    }
    expect(new Set(targets).size).toBe(SECURITY_CAMERAS.length);
    // No feedback: every monitor screen is hidden while a feed renders, and shown again after.
    for (const r of fake.renders) expect(r.screensShown.every((shown) => !shown)).toBe(true);
    expect(screens.every((s) => s.visible)).toBe(true);
    // The renderer's own target (null, the canvas) is restored as well.
    fake.reset(null);
    monitors.update(fake.renderer, scene, true, false);
    expect(fake.current()).toBeNull();

    // Back to inactive: nothing more.
    const before = fake.renders.length;
    monitors.update(fake.renderer, scene, false, false);
    expect(fake.renders).toHaveLength(before);
    monitors.dispose();
  });

  it('a feed render that throws still restores the screens and the previous target', () => {
    const scene = new THREE.Scene();
    const screens = makeScreens();
    screens[3].visible = false; // whatever each screen was, it is again afterwards
    const monitors = new SecurityMonitors(screens, SECURITY_CAMERAS);
    const fake = fakeRenderer(screens);
    fake.renderer.render.mockImplementationOnce(() => { throw new Error('context lost'); });
    expect(() => monitors.update(fake.renderer, scene, true, false)).toThrow('context lost');
    expect(fake.current()).toBe(fake.previous);
    expect(screens.map((s) => s.visible)).toEqual(screens.map((_, i) => i !== 3));
    // The next frame goes on with the next feed.
    monitors.update(fake.renderer, scene, true, false);
    expect(fake.renders).toHaveLength(1);
    expect((screens[1].material as THREE.MeshBasicMaterial).map).toBe(fake.renders[0].target!.texture);
    expect(fake.current()).toBe(fake.previous);
    monitors.dispose();
  });

  it('a REC dot on each screen shows the lamp, with no canvas redraw', () => {
    const scene = new THREE.Scene();
    const screens = makeScreens();
    const monitors = new SecurityMonitors(screens, SECURITY_CAMERAS);
    const fake = fakeRenderer(screens);
    const dots = screens.map((s) => s.getObjectByName(`${s.name}_rec`) as THREE.Mesh);
    expect(dots.every(Boolean)).toBe(true);
    const material = dots[0].material as THREE.MeshBasicMaterial;
    expect(dots.every((d) => d.material === material && !(material.map))).toBe(true);
    monitors.update(fake.renderer, scene, false, false);
    const off = material.color.getHex();
    monitors.update(fake.renderer, scene, false, true);
    const on = material.color.getHex();
    expect(on).not.toBe(off);
    expect(new THREE.Color(on).r).toBeGreaterThan(0.8);
    monitors.update(fake.renderer, scene, true, false);
    expect(material.color.getHex()).toBe(off);
    monitors.dispose();
  });

  it('dispose frees every render target, lamp material and geometry', () => {
    const scene = new THREE.Scene();
    const cameras = new SecurityCameras(scene, new InteractableManager());
    const screens = makeScreens();
    const originalMaterials = screens.map((s) => s.material as THREE.MeshBasicMaterial);
    const monitors = new SecurityMonitors(screens, SECURITY_CAMERAS);
    const fake = fakeRenderer(screens);
    for (let i = 0; i < SECURITY_CAMERAS.length; i++) monitors.update(fake.renderer, scene, true, true);
    const targets = [...new Set(fake.renders.map((r) => r.target as THREE.WebGLRenderTarget))];
    expect(targets).toHaveLength(SECURITY_CAMERAS.length);

    const disposed = new Set<unknown>();
    const watch = (thing: { dispose(): void }) => {
      const original = thing.dispose.bind(thing);
      thing.dispose = () => { disposed.add(thing); original(); };
    };
    targets.forEach(watch);
    const cameraParts = new Set<{ dispose(): void }>();
    const dotParts = new Set<{ dispose(): void }>();
    for (const group of SECURITY_CAMERAS.map((_, i) => scene.getObjectByName(`security_camera_${i}`)!)) {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) { cameraParts.add(o.geometry); cameraParts.add(o.material as THREE.Material); }
      });
    }
    for (const screen of screens) {
      const dot = screen.getObjectByName(`${screen.name}_rec`) as THREE.Mesh;
      dotParts.add(dot.geometry);
      dotParts.add(dot.material as THREE.Material);
    }
    expect(cameraParts.size).toBeGreaterThanOrEqual(3);
    [...cameraParts, ...dotParts].forEach(watch);

    monitors.dispose();
    cameras.dispose();
    for (const target of targets) expect(disposed.has(target)).toBe(true);
    for (const part of [...cameraParts, ...dotParts]) expect(disposed.has(part)).toBe(true);
    // The lamps and cameras are gone from the scene; the screens are as the room built them.
    expect(scene.getObjectByName('security_camera_0')).toBeUndefined();
    screens.forEach((screen, i) => {
      expect(screen.material).toBe(originalMaterials[i]);
      expect(originalMaterials[i].map).toBeNull();
      expect(originalMaterials[i].color.getHex()).toBe(0x0b1a24);
      expect(screen.getObjectByName(`${screen.name}_rec`)).toBeUndefined();
    });
    // Nothing renders after dispose.
    const before = fake.renders.length;
    monitors.update(fake.renderer, scene, true, true);
    expect(fake.renders).toHaveLength(before);
  });
});

describe('SecurityMonitors without a signal (V4F)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  beforeAll(() => { mock = createMock2dDocument(); });
  afterAll(() => mock.restore());

  function wall() {
    const scene = new THREE.Scene();
    const screens = makeScreens();
    const monitors = new SecurityMonitors(screens, SECURITY_CAMERAS);
    const fake = fakeRenderer(screens);
    const materials = screens.map((s) => s.material as THREE.MeshBasicMaterial);
    const dot = (screens[0].getObjectByName('security_monitor_0_rec') as THREE.Mesh).material as THREE.MeshBasicMaterial;
    return { scene, screens, monitors, fake, materials, dot, maps: () => materials.map((m) => m.map) };
  }

  it('every monitor shows one NO SIGNAL card, drawn once, with no feed and dark REC dots; then the feeds return', () => {
    const { scene, monitors, fake, materials, dot, maps } = wall();
    const feeds = maps();
    monitors.update(fake.renderer, scene, true, false);
    const dark = dot.color.getHex();
    monitors.update(fake.renderer, scene, true, true);
    expect(dot.color.getHex()).not.toBe(dark);
    fake.renders.length = 0;

    const versions = () => materials.map((m) => m.version);
    const before = versions();
    monitors.setNoSignal(true);
    expect(dot.color.getHex()).toBe(dark);
    const [card] = maps();
    expect(card).toBeInstanceOf(THREE.CanvasTexture);
    expect(new Set(maps())).toEqual(new Set([card]));
    expect(materials.every((m) => m.color.getHex() === 0xffffff)).toBe(true);
    const canvas = card!.image as unknown as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([256, 144]);
    const ctx = canvas.getContext('2d') as unknown as Mock2dContext;
    expect(ctx.fillText.mock.calls.map(([text]) => text)).toEqual(['NO SIGNAL']);
    for (let i = 0; i < 60; i++) {
      monitors.setNoSignal(true); // as often as every frame
      monitors.update(fake.renderer, scene, true, true);
      expect(dot.color.getHex()).toBe(dark);
    }
    expect(fake.renders).toHaveLength(0);
    // One swap each, no redraw.
    expect(versions()).toEqual(before.map((v) => v + 1));
    expect(ctx.fillText).toHaveBeenCalledTimes(1);

    monitors.setNoSignal(false);
    expect(maps()).toEqual(feeds);
    expect(versions()).toEqual(before.map((v) => v + 2));
    monitors.update(fake.renderer, scene, true, true);
    expect(fake.renders).toHaveLength(1);
    expect(dot.color.getHex()).not.toBe(dark);
    // A second cut, next shift, shows the same card.
    monitors.setNoSignal(true);
    expect(new Set(maps())).toEqual(new Set([card]));
    expect(ctx.fillText).toHaveBeenCalledTimes(1);
    monitors.dispose();
  });

  it('dispose frees the NO SIGNAL texture once, and hands the screens back as they were', () => {
    const { monitors, materials, maps } = wall();
    monitors.setNoSignal(true);
    const freed = vi.spyOn(maps()[0]!, 'dispose');
    monitors.dispose();
    monitors.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(maps().every((map) => map === null)).toBe(true);
    expect(materials.every((m) => m.color.getHex() === 0x0b1a24)).toBe(true);
    // Nothing more after dispose.
    monitors.setNoSignal(false);
    monitors.setNoSignal(true);
    expect(maps().every((map) => map === null)).toBe(true);
  });
});

describe('ArcadeWorld security feeds and cameras', () => {
  /** A world with only what render(), the camera accessors and dispose's camera part touch. */
  function world(player: { x: number; z: number }) {
    const scene = new THREE.Scene();
    const screens = makeScreens();
    const fake = fakeRenderer(screens);
    fake.reset(null);
    const position = new THREE.Vector3(player.x, 0, player.z);
    const interactables = new InteractableManager();
    const w = Object.assign(Object.create(ArcadeWorld.prototype), {
      renderer: fake.renderer,
      scene,
      camera: new THREE.PerspectiveCamera(),
      physics: { getPlayerPosition: () => position },
      securityCameras: new SecurityCameras(scene, interactables),
      securityFeeds: new SecurityMonitors(screens, SECURITY_CAMERAS),
      floorView: new FloorView({ 0: floorGroup(scene, 0), [-1]: floorGroup(scene, -1), 1: floorGroup(scene, 1) }),
    }) as ArcadeWorld;
    const feedRenders = () => fake.renders.filter((r) => r.target !== null).length;
    return { w, fake, position, feedRenders };
  }

  it('feeds are 256×144, render one per frame in turn, and only near the room', () => {
    const doorway = SECURITY_DOORWAY;
    const cases: [string, { x: number; z: number }, number][] = [
      ['at the desk', { x: 15.3, z: -20 }, 1],
      ['in the doorway', doorway, 1],
      ['2.4 m from the doorway', { x: doorway.x - 2.4, z: doorway.z }, 1],
      ['2.6 m from the doorway', { x: doorway.x - 2.6, z: doorway.z }, 0],
      ['in the lobby', { x: 0, z: -18 }, 0],
      ['in the casino', { x: 22, z: 0 }, 0],
    ];
    for (const [where, at, perFrame] of cases) {
      const { w, fake, feedRenders } = world(at);
      for (let i = 0; i < 4; i++) w.render();
      expect(feedRenders(), where).toBe(4 * perFrame);
      // The main view renders every frame, last, to the canvas.
      const main = fake.renders.filter((r) => r.target === null);
      expect(main, where).toHaveLength(4);
      expect(fake.renders.at(-1)!.target, where).toBeNull();
    }
  });

  it('feeds stop rendering when the player leaves the room', () => {
    const { w, fake, position, feedRenders } = world({ x: 15.3, z: -20 });
    for (let i = 0; i < 3; i++) w.render();
    expect(feedRenders()).toBe(3);
    const firstThree = fake.renders.filter((r) => r.target !== null).map((r) => r.target);
    position.set(0, 0, -18); // out into the lobby
    for (let i = 0; i < 10; i++) w.render();
    expect(feedRenders()).toBe(3);
    position.set(15.3, 0, -20); // back at the desk: the next feed in turn
    w.render();
    const feeds = fake.renders.filter((r) => r.target !== null).map((r) => r.target);
    expect(feeds).toHaveLength(4);
    expect(new Set(feeds).size).toBe(4);
    expect(feeds.slice(0, 3)).toEqual(firstThree);
  });

  it('the cameras are live only when told, and the REC dots and lamps follow', () => {
    const { w } = world({ x: 0, z: 0 });
    const spec = SECURITY_CAMERAS[0];
    const ahead = cameraForward(spec).multiplyScalar(6).add(new THREE.Vector3(spec.x, spec.y, spec.z));
    expect(w.securityCamerasSee(ahead)).toBe(false);
    w.setSecurityCamerasLive(true);
    expect(w.securityCamerasSee(ahead)).toBe(true);
    w.setSecurityCamerasLive(false);
    expect(w.securityCamerasSee(ahead)).toBe(false);
  });

  it('setCamerasDown blinds the live cameras and stops the feeds until they are back', () => {
    const mock = createMock2dDocument();
    try {
      const { w, fake, feedRenders } = world({ x: 15.3, z: -20 });
      const spec = SECURITY_CAMERAS[0];
      const ahead = cameraForward(spec).multiplyScalar(6).add(new THREE.Vector3(spec.x, spec.y, spec.z));
      w.setSecurityCamerasLive(true);
      w.render();
      expect(feedRenders()).toBe(1);
      w.setCamerasDown(true);
      for (let i = 0; i < 5; i++) {
        w.setSecurityCamerasLive(true); // main.ts sets it every frame
        w.render();
      }
      expect(w.securityCamerasSee(ahead)).toBe(false);
      expect(feedRenders()).toBe(1);
      expect(fake.renders).toHaveLength(7); // the main view still renders
      w.setCamerasDown(false);
      w.render();
      expect(w.securityCamerasSee(ahead)).toBe(true);
      expect(feedRenders()).toBe(2);
    } finally {
      mock.restore();
    }
  });
});
