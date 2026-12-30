import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STAFF_AREAS, reporterDestination } from '../../src/reporters';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { DEFAULT_KEY_BINDINGS, formatPrompt } from '../../src/ui/keybinds';
import { clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import { areaAt, areaSpec, followAreas, isLockedRoomNode, type Rect } from '../../src/world/doorRegistry';
import { BASEMENT_CEILING_M, BASEMENT_CEILING_Y, BASEMENT_LIGHTS, SERVICE_CORRIDOR } from '../../src/world/basementLayout';
import { floorGroup } from '../../src/world/floorView';
import { EAST_STAIRS, FIRE_STAIRS, groundY, placeOfEye, placeOfFeet, sameFloor, walkTowards, type XZ } from '../../src/world/floors';
import { InteractableManager, KEYCARD_DOOR_LOCKED_PROMPT, type InteractableId } from '../../src/world/interactables';
import { emergencyCeilingY } from '../../src/world/lighting';
import { isInVault, lockedRoomAt, unlockedKeycardDoors } from '../../src/world/lockedRooms';
import {
  ARCADE_TV_MOUNTS,
  ArcadeWorld,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  createWorkerNavigationGraph,
  disposeObjectTree,
} from '../../src/world/scene';
import { GUARD_SIGHT_RANGE_M } from '../../src/world/securityGuards';
import { CASINO_RESTROOM_BOUNDS } from '../../src/world/stallLayout';
import { buildVault } from '../../src/world/vault';
import {
  VAULT_DEED_SAFE,
  VAULT_DOOR,
  VAULT_HALLWAY, VAULT_CRATE_PLACE,
  VAULT_KEYPAD,
  VAULT_LOBBY_DOORWAY,
  VAULT_LOBBY_FRONT,
  VAULT_PASSAGE,
  VAULT_ROOM_BOUNDS,
  VAULT_STAIRS_DOOR,
} from '../../src/world/vaultLayout';
import { buildArcade, realPhysics, type StaticBox } from './buildArcade';
import { DT, HIDDEN, guardArcade, leaveOne } from './guardArcade';
import { createMock2dDocument } from './mock2d';
import { walkGap } from './walkClearance';

type Point = XZ;

const EYE_Y = 1.65;
const GROUND = -4;
const { min: doorZMin, max: doorZMax } = VAULT_STAIRS_DOOR;
const down = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const LONG = 120_000;
const FAR = { x: 0, z: 0 };

const covers = (b: StaticBox, x: number, y: number, z: number) =>
  Math.abs(x - b.x) <= b.hx + 1e-9 && Math.abs(y - b.y) <= b.hy + 1e-9 && Math.abs(z - b.z) <= b.hz + 1e-9;
const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const inLobby = (p: Point) => areaAt(p)?.id === 'vault_lobby';
const inVaultRoom = (p: Point) => areaAt(p)?.id === 'vault';
const eyeAt = (p: Point, y = EYE_Y) => new THREE.Vector3(p.x, groundY(p) + y, p.z);

describe('the vault and the hallway before it (V5C, downstairs since V7)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  let scene: THREE.Scene;
  let mock: ReturnType<typeof createMock2dDocument>;
  let built: Awaited<ReturnType<typeof buildArcade>>;
  /** What the canvas under the sign over the stairs' door was asked to write. */
  let signText: unknown[];

  beforeAll(async () => {
    arcade = await guardArcade({ x: 26, z: 0 });
    mock = createMock2dDocument();
    built = await buildArcade();
    ({ scene } = built);
    scene.updateMatrixWorld(true);
    const sign = scene.getObjectByName('vault_lobby_door_sign') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    const ctx = (sign.material.map!.image as HTMLCanvasElement).getContext('2d') as unknown as { fillText: ReturnType<typeof vi.fn> };
    // Now: the mocks forget their calls between tests.
    signText = ctx.fillText.mock.calls.map(([text]) => text);
    // And nobody looks at the cabinets' screens, which every step of the guards' would draw.
    clearCabinetScreenUpdaters();
    clearLiveScreenTextures();
  }, LONG);
  afterAll(() => mock.restore());

  /** What the arcade registered under `id`. */
  const registered = (id: string) =>
    (built.interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects.get(id)!;

  const meshBoxes = () => {
    const boxes: { name: string; box: THREE.Box3 }[] = [];
    scene.traverse((o) => { if (o instanceof THREE.Mesh) boxes.push({ name: o.name || o.uuid, box: new THREE.Box3().setFromObject(o) }); });
    return boxes;
  };

  /** Spots a body fits on, all over the floor of one of them, its corners included. */
  const spots = (step: number, room: Rect = VAULT_HALLWAY): Point[] => {
    const floor = built.world.getStaticFloor(-1);
    const at = (from: number, to: number) => {
      const n = Math.ceil((to - from) / step);
      return Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n);
    };
    return at(room.minX + 0.36, room.maxX - 0.36).flatMap((x) => at(room.minZ + 0.36, room.maxZ - 0.36).map((z) => down(x, z)))
      .filter(({ x, z }) => !floor.blockedDisc(x, z, 0.35));
  };

  it('the stairs start at the old doorway, and the vault keeps its size and its height downstairs', () => {
    expect([VAULT_HALLWAY, VAULT_PASSAGE]).toEqual([
      { minX: 28.3, maxX: 31.3, minZ: -0.8, maxZ: 14, floor: -1 }, { minX: 15.1, maxX: 28.3, minZ: 11, maxZ: 14, floor: -1 }]);
    expect(VAULT_ROOM_BOUNDS).toEqual({ minX: 31.5, maxX: 35.6, minZ: 2.6, maxZ: 10, floor: -1 });
    expect(VAULT_DOOR).toEqual({ x: 31.4, z: 6.5, floor: -1, width: 1.6, height: 2.2 });
    // As it was upstairs: 4.1 by 7.4 m, and 3.2 m high.
    expect([VAULT_ROOM_BOUNDS.maxX - VAULT_ROOM_BOUNDS.minX, VAULT_ROOM_BOUNDS.maxZ - VAULT_ROOM_BOUNDS.minZ, BASEMENT_CEILING_M]
      .map((m) => +m.toFixed(6))).toEqual([4.1, 7.4, 3.2]);
    expect(VAULT_LOBBY_DOORWAY.x).toBeCloseTo(29.17, 6);
    expect(VAULT_LOBBY_DOORWAY.z).toBeCloseTo(-2.0, 6);
    // The restroom's doorway, over again.
    expect(doorZMax - doorZMin).toBeCloseTo(CASINO_RESTROOM_BOUNDS.doorZMax - CASINO_RESTROOM_BOUNDS.doorZMin, 6);
    expect(VAULT_STAIRS_DOOR.height).toBe(2.6);
  });

  it('the vault holds the deed safe, two shelves and a light, and nothing of anybody else\'s', () => {
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = VAULT_ROOM_BOUNDS;
    const room = new THREE.Box3(new THREE.Vector3(x0 + 1e-4, GROUND + 0.02, z0 + 1e-4), new THREE.Vector3(x1 - 1e-4, BASEMENT_CEILING_Y - 1e-4, z1 - 1e-4));
    const top = (o: THREE.Object3D) => { while (o.parent && o.parent !== scene && o.parent !== floorGroup(scene, -1)) o = o.parent; return o.name; };
    scene.traverse((o) => {
      // The basement's shell is one mesh for every room; what is solid of it in here is counted below.
      if (!(o instanceof THREE.Mesh) || o.name.startsWith('basement_') || !new THREE.Box3().setFromObject(o).intersectsBox(room)) return;
      expect(['vault', 'emergency_panels'], o.name).toContain(top(o));
    });
    const inside = built.staticBoxes.filter((b) => b.x + b.hx > x0 + 1e-4 && b.x - b.hx < x1 - 1e-4 &&
      b.z + b.hz > z0 + 1e-4 && b.z - b.hz < z1 - 1e-4 && b.y + b.hy > GROUND + 0.02 && b.y - b.hy < BASEMENT_CEILING_Y - 1e-4);
    expect(inside).toHaveLength(3);
    // Too high for anybody to get up on, and against the walls.
    for (const b of inside) {
      expect(BASEMENT_CEILING_Y - (b.y + b.hy)).toBeLessThan(1.8);
      expect(Math.min(x1 - b.x - b.hx, b.z - b.hz - z0, z1 - b.z - b.hz)).toBeCloseTo(0, 6);
    }
    // The deed safe is at the back, across from the door, its three dials on its face.
    const safe = new THREE.Box3().setFromObject(registered('vault_dials'));
    expect(safe.max.x).toBeCloseTo(x1, 6);
    expect(safe.min.z).toBeLessThan(VAULT_DOOR.z);
    expect(safe.max.z).toBeGreaterThan(VAULT_DOOR.z);
    const dials = [0, 1, 2].map((i) => new THREE.Box3().setFromObject(scene.getObjectByName(`vault_dial_${i}`)!));
    for (const dial of dials) {
      expect(dial.max.x).toBeLessThan(VAULT_DEED_SAFE.x - VAULT_DEED_SAFE.d / 2 + 0.03);
      expect(dial.min.y - GROUND).toBeGreaterThan(0.9);
      expect(dial.max.y - GROUND).toBeLessThan(1.8);
    }
  });

  it('the vault is closed in: floor on the level, walls and ceiling with no gap', () => {
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = VAULT_ROOM_BOUNDS;
    const { staticBoxes, interactables } = built;
    const solid = (x: number, y: number, z: number) => staticBoxes.some((b) => covers(b, x, y, z));
    for (let x = x0; x <= x1 + 0.33; x += 0.1) {
      for (let z = z0 - 0.33; z <= z1 + 0.33; z += 0.1) {
        expect(groundY(down(x, z)), `${x}, ${z}`).toBe(GROUND);
        expect(solid(x, BASEMENT_CEILING_Y + 0.1, z), `ceiling, ${x}, ${z}`).toBe(true);
        for (const y of [0, 1.6, 3.19]) {
          if (x > x1 + 0.005 || z < z0 - 0.005 || z > z1 + 0.005) expect(solid(x, GROUND + y, z), `${x}, ${y}, ${z}`).toBe(true);
        }
      }
    }
    for (const y of [0, 1.6, 3.19]) {
      for (let z = z0; z <= z1; z += 0.05) for (const x of [31.31, 31.49]) expect(solid(x, GROUND + y, z), `${x}, ${y}, ${z}`).toBe(true);
    }
    const eye = eyeAt(down(32.9, 6.5));
    for (let k = 0; k < 360; k++) {
      const angle = k * Math.PI / 180;
      expect(interactables.hasLineOfSight(eye, new THREE.Vector3(eye.x + 9 * Math.cos(angle), eye.y, eye.z + 9 * Math.sin(angle))), `${k}`).toBe(false);
    }
    expect(emergencyCeilingY(down(33.5, 6.5))).toBe(BASEMENT_CEILING_Y);
    expect(emergencyCeilingY(down(33.5, 2.7))).toBe(BASEMENT_CEILING_Y);
  });

  it('the doorway holds only its door: no wall, trim, TV, sconce, slot machine or sign in it or before it', () => {
    const { staticBoxes, interactables } = built;
    const at = (x: number, y: number, z: number) => staticBoxes.filter((b) => covers(b, x, y, z));
    for (const z of [doorZMin + 0.07, -2, doorZMax - 0.07]) {
      for (const y of [0.1, 1.05, 2.5]) expect(at(29.17, y, z), `${y}, ${z}`).toEqual([]);
      expect(at(29.17, 2.7, z).length, `lintel, ${z}`).toBeGreaterThan(0);
    }
    for (const z of [doorZMin - 0.05, doorZMax + 0.05]) expect(at(29.17, 1.05, z).length, `wall, ${z}`).toBeGreaterThan(0);
    // On both faces of the wall, and a body's way out into the casino: with the door swung clear, nothing.
    const leaf = built.doors.get('vault_lobby_door');
    const swing = (open: boolean) => {
      leaf.pivot.rotation.y = open ? leaf.openAngle : leaf.closedAngle;
      leaf.pivot.updateMatrixWorld(true);
    };
    const [a, b] = [{ x: 27.6, z: -2 }, { x: 30.4, z: -2 }];
    expect(interactables.canWalk(a, b)).toBe(false);
    expect(interactables.hasLineOfSight(eyeAt(a), eyeAt(b))).toBe(false);
    swing(true);
    const way = new THREE.Box3(new THREE.Vector3(27, 0.1, doorZMin + 0.07), new THREE.Vector3(31, 2.5, doorZMax - 0.07));
    way.min.z += 0.12; // the open leaf and its handle stand at that side
    // The steps and the walls of the stairs behind it are one mesh each: nothing solid of them is in the way.
    const stairs = scene.getObjectByName('east_stairs')!;
    const parts = new Set<string>();
    stairs.traverse((o) => { parts.add(o.name || o.uuid); });
    expect(meshBoxes().filter(({ name, box }) => !parts.has(name) && box.intersectsBox(way)).map(({ name }) => name)).toEqual([]);
    const leafBox = staticBoxes[leaf.collider.id - 1];
    expect(staticBoxes.filter((s) => s !== leafBox && s.x + s.hx > way.min.x && s.x - s.hx < way.max.x && s.y + s.hy > way.min.y &&
      s.y - s.hy < way.max.y && s.z + s.hz > way.min.z && s.z - s.hz < way.max.z)).toEqual([]);
    expect(interactables.canWalk({ x: 27.6, z: -2 }, { x: 30.4, z: -2 })).toBe(true);
    expect(interactables.hasLineOfSight(eyeAt({ x: 27.6, z: -2 }), eyeAt({ x: 30.4, z: -2 }))).toBe(true);
    swing(false);

    const sign = new THREE.Box3().setFromObject(scene.getObjectByName('vault_lobby_door_sign')!);
    expect(sign.min.y).toBeGreaterThan(VAULT_STAIRS_DOOR.height);
    expect((sign.min.z + sign.max.z) / 2).toBeCloseTo(-2, 6);
    expect(sign.max.x).toBeLessThan(29.0); // on the casino's face
    const tv = ARCADE_TV_MOUNTS.find((m) => m.id === 'tv_wall_lucky_lounge')!;
    expect(tv.z).toBe(0);
    const hung = meshBoxes().filter(({ box }) => box.min.x > 27.5 && box.max.x < 29.2 && box.min.y > 1.2 &&
      box.min.z > -6 && box.max.z < 2 && !box.equals(sign));
    expect(hung.length).toBeGreaterThan(3); // the TV and the sconce
    // Nothing touches the sign, and nothing hangs straight before it.
    const before = sign.clone();
    before.min.x = 27;
    expect(hung.filter(({ box }) => box.intersectsBox(before)).map(({ name }) => name)).toEqual([]);
    for (const i of [3, 4]) {
      const slot = new THREE.Box3().setFromObject(registered(`slots_${i}`));
      expect(slot.max.z < doorZMin - 0.5 || slot.min.z > doorZMax + 0.5, `slot ${i}`).toBe(true);
    }
  });

  it('the sign reads VAULT', () => {
    expect(signText).toEqual(['VAULT']);
  });

  it('the shell has no gap: walls, ceiling and floor close it, and the casino wall is whole up to the restroom', () => {
    const { staticBoxes, interactables } = built;
    const solid = (x: number, y: number, z: number) => staticBoxes.some((b) => covers(b, x, y, z));
    // The casino's wall, end to end: open only at the two doorways.
    const open: number[] = [];
    for (let z = -17.2; z <= 17.2; z += 0.05) if (!solid(29.17, 1.05, z)) open.push(z);
    const doorways = [CASINO_RESTROOM_BOUNDS, { doorZMin, doorZMax }];
    // The restroom's shut door hangs 0.11 m into its own annex.
    expect(open.length).toBeGreaterThan(30);
    expect(open.filter((z) => !doorways.some((d) => z > d.doorZMin && z < d.doorZMax))).toEqual([]);
    // Downstairs: solid ground right behind every wall of the hallway and the passage, but at the doorway and the two feet.
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = VAULT_HALLWAY;
    const { minX: px, minZ: pz } = VAULT_PASSAGE;
    const foot = EAST_STAIRS.well!.foot;
    for (const y of [0.1, 1.6, 3.19]) {
      for (let x = x0; x <= x1; x += 0.05) expect(solid(x, GROUND + y, z0 - 0.01), `${x}, ${y}, North`).toBe(true);
      for (let x = 17; x <= x1; x += 0.05) expect(solid(x, GROUND + y, z1 + 0.01), `${x}, ${y}, South`).toBe(true);
      for (let x = px; x <= x0; x += 0.05) expect(solid(x, GROUND + y, pz - 0.01), `${x}, ${y}, the passage`).toBe(true);
      for (let z = z0; z <= pz; z += 0.05) expect(solid(x0 - 0.01, GROUND + y, z), `${z}, ${y}, West`).toBe(true);
      for (let z = foot.maxZ; z <= z1; z += 0.05) for (const x of [x1 + 0.01, x1 + 0.19]) expect(solid(x, GROUND + y, z), `${z}, ${y}, East`).toBe(true);
    }
    for (const p of [...spots(0.4), ...spots(0.4, VAULT_PASSAGE)]) {
      expect(groundY(p)).toBe(GROUND);
      expect(solid(p.x, BASEMENT_CEILING_Y + 0.1, p.z), `ceiling, ${p.x}, ${p.z}`).toBe(true);
    }
    // Nobody sees out of any of it with the doors shut, be it at the head of the stairs.
    for (const from of [{ x: 30.5, z: -2 }, down(30.5, 4)]) {
      const eye = eyeAt(from);
      for (let k = 0; k < 360; k++) {
        const angle = k * Math.PI / 180;
        const far = from.floor === -1 ? 18 : 8;
        const to = new THREE.Vector3(eye.x + far * Math.cos(angle), eye.y, eye.z + far * Math.sin(angle));
        expect(interactables.hasLineOfSight(eye, to), `${k} degrees`).toBe(false);
      }
    }
    // And two shells side by side never meet.
    expect(CASINO_RESTROOM_BOUNDS.maxZ + 0.34).toBeLessThan(EAST_STAIRS.well!.block.minZ);
  });

  it('its floor and ceiling show over the whole of the hallway and the passage, the stairs\' feet included', () => {
    const ray = new THREE.Raycaster();
    const drawn = ['basement_floor', 'basement_ceiling'].map((name) => scene.getObjectByName(name)!);
    const wells = [EAST_STAIRS, FIRE_STAIRS].map(({ id }) => scene.getObjectByName(id)!);
    for (const p of [...spots(0.3), ...spots(0.3, VAULT_PASSAGE)]) {
      for (const [dir, height] of [[-1, 0], [1, BASEMENT_CEILING_M]] as const) {
        ray.set(eyeAt(p), new THREE.Vector3(0, dir, 0));
        const [hit] = ray.intersectObjects([...drawn, ...wells], true);
        expect(hit?.point.y, `${p.x}, ${p.z}, ${dir}`).toBeCloseTo(GROUND + height, 6);
      }
    }
    expect(emergencyCeilingY(down(30.5, 4))).toBe(BASEMENT_CEILING_Y);
    expect(emergencyCeilingY({ x: 28, z: -2 })).toBe(4.92);
  });

  it('its lamps leave no spot of the hallway and the passage darker than the darkest of the service corridor', () => {
    const lit = (p: Point) => BASEMENT_LIGHTS.reduce((sum, { x, z }) => {
      const far = Math.hypot(x - p.x, 2.9, z - p.z);
      return sum + far ** -1.3 * Math.max(0, 1 - (far / 10) ** 4) ** 2 * 2.9 / far;
    }, 0);
    const own = [...spots(0.4), ...spots(0.4, VAULT_PASSAGE)].map(lit);
    const corridor = SERVICE_CORRIDOR.flatMap((r) => spots(0.4, r)).map(lit);
    expect(own.length).toBeGreaterThan(200);
    expect(Math.min(...own)).toBeGreaterThanOrEqual(Math.min(...corridor));
    // No light of either is an object the pool would not have.
    const lights: string[] = [];
    scene.traverse((o) => { if (o instanceof THREE.PointLight && o.getWorldPosition(new THREE.Vector3()).y < 0 && inLobby(down(o.getWorldPosition(new THREE.Vector3()).x, o.getWorldPosition(new THREE.Vector3()).z))) lights.push(o.name); });
    expect(lights).toEqual([]);
  });

  it('the vault has one light of its own too, no shadows, reaching every corner', () => {
    const lights: THREE.PointLight[] = [];
    scene.traverse((o) => { if (o instanceof THREE.PointLight && (o.name === 'vault_light' || inVaultRoom(placeOfFeet(o.getWorldPosition(new THREE.Vector3()))))) lights.push(o); });
    expect(lights.map((l) => [l.name, l.castShadow])).toEqual([['vault_light', false]]);
    const [{ intensity, distance, decay }] = lights;
    const at = lights[0].getWorldPosition(new THREE.Vector3());
    at.y -= GROUND;
    const lit = spots(0.4, VAULT_ROOM_BOUNDS).map(({ x, z }) => {
      const far = Math.hypot(at.x - x, at.y, at.z - z);
      return intensity * far ** -decay * Math.max(0, 1 - (far / distance) ** 4) ** 2 * at.y / far;
    });
    expect(Math.min(...lit)).toBeGreaterThan(0.8);
  });

  describe('what the player sees and does', () => {
    const shift = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });
    const heist = (over: Partial<GameState['heist']> = {}): GameState => {
      const s = shift();
      return { ...s, deed: { ...s.deed, payments: 3 }, heist: { ...s.heist, ...over } };
    };
    const owned = (): GameState => ({ ...heist(), deed: { ...heist().deed, owner: 'bought' } });
    const keyed = (s: GameState): GameState => ({ ...s, players: { ...s.players,
      [P]: { ...s.players[P], pockets: { ...s.players[P].pockets, securityKeys: [{ shift: s.shift }] } } } });
    /** What the player at `from` is shown, aiming at `to`: the context is the game's. */
    const aim = (from: Point, to: THREE.Vector3, state: GameState) => {
      const camera = new THREE.PerspectiveCamera();
      camera.position.copy(eyeAt(from));
      camera.lookAt(to);
      camera.updateMatrixWorld(true);
      return built.interactables.update(camera, state, P, {
        doorOpenStates: built.world.getDoorOpenStates(),
        unlockedKeycardDoors: unlockedKeycardDoors(state, P, from),
        inVaultRoom: lockedRoomAt(from) === 'vault',
      });
    };
    const centre = (id: InteractableId) => new THREE.Box3().setFromObject(registered(id)).getCenter(new THREE.Vector3());
    const LOBBY_SPOT = down(29.9, 6.5);
    const VAULT_SPOT = down(33.7, 6.5);
    /** Lets `seconds` go by with the player at `at`; where the doors stand then. */
    const wait = (at: Point, seconds: number, staff: Point[] = []) => {
      for (let t = 0; t < seconds - 1e-9; t += 0.25) {
        built.world.updateOuterDoorTraffic([], at, staff, 0.25, unlockedKeycardDoors(shift(), P, at));
        built.world.update(0.25, shift());
      }
      return built.world.isDoorOpen('vault_door');
    };
    beforeEach(() => built.world.closeStaffDoors());
    afterAll(() => built.world.closeStaffDoors());

    it('the door of the stairs asks for a keycard from outside, and always opens from inside', () => {
      const door = centre('vault_lobby_door');
      const CASINO = { x: 27.6, z: -2 };
      expect(aim(CASINO, door, shift())).toEqual({ id: 'vault_lobby_door', prompt: KEYCARD_DOOR_LOCKED_PROMPT, actionable: false });
      const open = { id: 'vault_lobby_door', prompt: '[E] Open Vault Stairs', actionable: true };
      expect(aim(CASINO, door, keyed(shift()))).toEqual(open);
      expect(aim({ x: 30.6, z: -2 }, door, shift())).toEqual(open);
    });

    it('the vault door from outside says why it is shut; from inside it always opens', () => {
      // The wheel, the round door and the steel at each corner of it.
      for (const [dy, dz] of [[1.1, 0], [1.6, 0.3], [0.1, -0.75], [2.1, 0.75]]) {
        const at = new THREE.Vector3(VAULT_DOOR.x - 0.1, GROUND + dy, VAULT_DOOR.z + dz);
        const back = new THREE.Vector3(VAULT_DOOR.x + 0.08, GROUND + dy, VAULT_DOOR.z + dz);
        for (const [state, prompt] of [[shift(), 'Locked'], [heist(), 'Locked — use the keypad'], [heist({ code: '0417' }), 'Locked — use the keypad'],
          [heist({ sealed: true }), 'Sealed until next shift'], [owned(), 'The arcade is already yours']] as const) {
          expect(aim(LOBBY_SPOT, at, state), `${dy}, ${dz}`).toEqual({ id: 'vault_door', prompt, actionable: false });
          expect(aim(VAULT_SPOT, back, state)).toEqual({ id: 'vault_door', prompt: '[E] Open Vault Door', actionable: true });
        }
      }
      expect(aim(LOBBY_SPOT, new THREE.Vector3(31.3, GROUND + 1.1, 4.3), heist())).toBeNull(); // the wall beside it
      expect(aim({ x: 28.6, z: 6.5 }, new THREE.Vector3(31.3, GROUND + 1.1, 6.5), heist())?.id).not.toBe('vault_door'); // from the casino, over it
    });

    it('the keypad gives the refusal, or the way to use it, in a power cut too', () => {
      const pad = centre('vault_keypad');
      expect([pad.x > 31.2 && pad.x < 31.3, pad.z]).toEqual([true, VAULT_KEYPAD.z]);
      for (const state of [heist(), heist({ code: '0417' })]) {
        for (const outage of [state.power.outage, true] as GameState['power']['outage'][]) {
          const hit = aim(down(30.4, 7.3), pad, { ...state, power: { ...state.power, outage } });
          expect(hit).toEqual({ id: 'vault_keypad', prompt: '[E] Enter the code', actionable: true });
          expect(formatPrompt(hit!.prompt, { ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ' })).toBe('[Q] Enter the code');
        }
      }
      for (const [state, prompt] of [[shift(), 'Locked'], [heist({ sealed: true }), 'Sealed until next shift'],
        [owned(), 'The arcade is already yours']] as const) {
        expect(aim(down(30.4, 7.3), pad, state)).toEqual({ id: 'vault_keypad', prompt, actionable: false });
      }
    });

    it('the dials name the next one, or why not; no code is asked for (R9)', () => {
      const dials = centre('vault_dials').setY(GROUND + 1.4);
      const at = down(33.9, 6.5);
      const state = heist();
      const deskJob = { ...state, players: { ...state.players, [P]: { ...state.players[P], staff: { ...state.players[P].staff, heldTool: 'mop' as const } } } };
      const rows: [GameState, string, boolean][] = [
        [heist(), '[E] Crack dial 1 of 3', true],
        [heist({ dialsOpen: 1 }), '[E] Crack dial 2 of 3', true],
        [heist({ dialsOpen: 2 }), '[E] Crack dial 3 of 3', true],
        [{ ...deskJob, heist: { ...deskJob.heist, dialsOpen: 2 } }, 'Deed Safe — Put back the Mop first', false],
        [heist({ dialsOpen: 3, deed: 'hands' }), 'Deed Safe — Already open', false],
        [heist({ sealed: true }), 'Deed Safe — Sealed until next shift', false],
        [owned(), 'Deed Safe — The arcade is already yours', false],
        [shift(), 'Deed Safe — Locked', false],
      ];
      for (const [s, prompt, actionable] of rows) expect(aim(at, dials, s)).toEqual({ id: 'vault_dials', prompt, actionable });
    });

    it('the code opens the door; it shuts once he is inside and clear of it', () => {
      const { world } = built;
      const keypad = down(30.7, VAULT_KEYPAD.z);
      world.openVaultDoor();
      world.openVaultDoor(); // a second code never shuts it
      expect(wait(keypad, 1)).toBe(true);
      // In the doorway, and where its leaf swings, it waits for him.
      for (const at of [down(31.4, 6.5), down(32.1, 6.5), down(32.7, 6.5)]) expect(wait(at, 10), `${at.x}`).toBe(true);
      expect(wait(VAULT_SPOT, 0.25)).toBe(false);
    });

    it('it shuts by itself after 6 seconds, but on nobody, and stays open that long for one leaving', () => {
      const { world } = built;
      world.openVaultDoor();
      expect(wait(LOBBY_SPOT, 5.75)).toBe(true);
      expect(wait(LOBBY_SPOT, 0.25)).toBe(false);
      // At the keypad, and right before the door, he holds nothing.
      for (const at of [down(30.7, VAULT_KEYPAD.z), down(30.8, 6.5)]) {
        world.openVaultDoor();
        expect(wait(at, 6)).toBe(false);
      }
      // A guard in the way holds it as the player does.
      world.openDoorForGuard('vault_door');
      expect(wait(FAR, 20, [down(32.1, 6.5)])).toBe(true);
      expect(wait(FAR, 6)).toBe(false);
      // From inside: the door he opened himself doesn't shut in his face.
      world.toggleDoor('vault_door');
      expect(wait(VAULT_SPOT, 5.75)).toBe(true);
      expect(wait(VAULT_SPOT, 0.25)).toBe(false);
      world.toggleDoor('vault_door');
      wait(VAULT_SPOT, 1);
      wait(down(32.1, 6.5), 1);
      expect(wait(LOBBY_SPOT, 2)).toBe(true);
      // And back in once more, it shuts behind him again.
      expect(wait(VAULT_SPOT, 0.25)).toBe(false);
    });

    it('a new shift finds both doors shut, however far open', () => {
      const { world, doors } = built;
      world.openVaultDoor();
      world.toggleDoor('vault_lobby_door');
      world.update(0.05, shift());
      world.closeStaffDoors();
      for (const id of ['vault_door', 'vault_lobby_door'] as const) {
        expect(world.isDoorOpen(id)).toBe(false);
        expect(doors.get(id).pivot.rotation.y).toBe(doors.get(id).closedAngle);
      }
      expect(wait(VAULT_SPOT, 1)).toBe(false);
    });

    it('a catch counts as one in the vault from the leaf of the stairs\' door to the vault\'s back wall, with no gap', () => {
      for (let x = 29.301; x < 36; x += 0.05) expect(isInVault({ x, z: -2 }), `${x}`).toBe(true);
      for (let z = -2; z < 0.2; z += 0.05) for (const floor of [0, -1] as const) expect(isInVault({ x: 35.2, z, floor }), `${z}`).toBe(true);
      for (let x = 28.4; x < 36; x += 0.05) expect(isInVault({ x, z: 0.2, floor: x < 32.8 ? -1 : 0 }), `${x}`).toBe(true);
      for (let z = 0.2; z < 13.9; z += 0.05) expect(isInVault(down(29.8, z)), `${z}`).toBe(true);
      for (let x = 28.4; x < 35.5; x += 0.05) expect(isInVault(down(x, 6.5)), `${x}`).toBe(true);
      // In the recess before the leaf he is still in the casino.
      for (let x = 28.9; x < 29.299; x += 0.05) expect(isInVault({ x, z: -2 }), `${x}`).toBe(false);
      for (const p of [{ x: 28.9, z: -2 }, VAULT_LOBBY_FRONT, { x: 33, z: -12 }, { x: -22.9, z: -28.5 }, { x: 33, z: 6.5 }]) expect(isInVault(p)).toBe(false);
    });
  });

  it('the vault door is solid, hides what is behind it, and fits its frame', () => {
    const { interactables, staticBoxes } = built;
    const { x, z, width, height } = VAULT_DOOR;
    const box = new THREE.Box3().setFromObject(registered('vault_door'));
    expect(box.max.x).toBeLessThanOrEqual(VAULT_ROOM_BOUNDS.minX + 1e-6);
    expect(box.min.x).toBeGreaterThan(30.9);
    expect([box.min.y - GROUND, box.max.y - GROUND, box.min.z, box.max.z].map((v) => +v.toFixed(6) + 0))
      .toEqual([0, height, z - width / 2, z + width / 2]);
    for (let dz = -1.5; dz <= 1.5; dz += 0.1) {
      for (const y of [0.05, 0.6, 1.1, 1.65, 2.15, 2.25, 3.1]) {
        expect(staticBoxes.some((b) => covers(b, x, GROUND + y, z + dz)), `${y}, ${dz}`).toBe(true);
        expect(interactables.hasLineOfSight(new THREE.Vector3(30, GROUND + y, z + dz), new THREE.Vector3(32.5, GROUND + y, z + dz)), `${y}, ${dz}`)
          .toBe(false);
      }
      expect(interactables.canWalk(down(30.3, z + dz), down(32.1, z + dz))).toBe(false);
    }
  });

  it('the player walks in on the level and gets no farther than a shut door', async () => {
    const { physics, setDoorCollider } = await realPhysics(built.staticBoxes);
    const door = (id: string, shut: boolean) => setDoorCollider(built.doors.get(id), shut);
    let ground = 0;
    // Shut out, he never gets as far as what counts as the vault's side, from where the door always opens.
    let farthest: number = VAULT_STAIRS_DOOR.outside;
    const player = Object.assign(Object.create(ArcadeWorld.prototype), {
      physics, keys: new Set(['KeyW', 'ShiftLeft']), keyBindings: DEFAULT_KEY_BINDINGS, yaw: -Math.PI / 2, pitch: 0,
      camera: new THREE.PerspectiveCamera(), grounded: true, verticalVelocity: 0,
      stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
    }) as { yaw: number; stamina: { value: number }; updateMovement(dt: number): void };
    const run = (yaw: number, seconds: number) => {
      player.yaw = yaw;
      for (let t = 0; t < seconds; t += 1 / 60) {
        player.stamina.value = 1;
        player.updateMovement(1 / 60);
        const { x, y, z } = physics.getPlayerPosition();
        expect(Math.abs(y - ground), `${x}, ${z}`).toBeLessThan(0.02);
        expect(x).toBeLessThan(farthest);
      }
      return physics.getPlayerPosition();
    };
    physics.setPlayerPosition(27, 0, -2);
    expect(run(-Math.PI / 2, 2).x).toBeGreaterThan(28.5);
    // Down in the hallway, the vault shut.
    ground = GROUND;
    farthest = VAULT_HALLWAY.maxX;
    physics.setPlayerPosition(28.8, GROUND, 6.5);
    expect(run(-Math.PI / 2, 2).x).toBeGreaterThan(30.5);
    // The crate now occupies the far corner.
    expect(run(Math.PI, 3).z).toBeCloseTo(VAULT_CRATE_PLACE.minZ - 0.4, 1);
    expect(run(Math.PI / 2, 0.3).x).toBeLessThan(30.5);
    expect(run(0, 3).z).toBeLessThan(VAULT_HALLWAY.minZ + 0.5);
    // On into the vault, to both ends of it, and back out.
    door('vault_door', false);
    farthest = VAULT_ROOM_BOUNDS.maxX;
    physics.setPlayerPosition(30, GROUND, 6.5);
    expect(run(-Math.PI / 2, 1).x).toBeGreaterThan(33.5);
    physics.setPlayerPosition(32.5, GROUND, 6.5);
    expect(run(0, 1.5).z).toBeLessThan(VAULT_ROOM_BOUNDS.minZ + 0.5);
    expect(run(Math.PI, 2.5).z).toBeGreaterThan(VAULT_ROOM_BOUNDS.maxZ - 0.5);
    physics.setPlayerPosition(33.5, GROUND, 6.5);
    expect(run(Math.PI / 2, 2).x).toBeLessThan(28.8);
    physics.dispose();
  });

  it('both are locked rooms; customers and workers have no business in them, and guards don\'t patrol there', () => {
    for (const [id, at] of [['vault_lobby', { x: 30.5, z: -2 }], ['vault_lobby', down(29.8, 4)], ['vault', down(33.5, 6.5)]] as const) {
      const spec = areaSpec(id);
      expect([spec.kind, spec.customers, spec.workers, spec.guardFollow]).toEqual(['locked_room', false, false, true]);
      expect(lockedRoomAt(at)).toBe(id);
      expect(isLockedRoomNode(at)).toBe(true);
      expect(built.world.getPlayerRestroom(at)).toBeNull();
    }
    // The guards' own: before the door of the stairs, before the vault's, in the vault, and those of the way round.
    const guardNodes = createGuardNavigationGraph();
    const front = guardNodes.findIndex((n) => near(n, VAULT_LOBBY_FRONT) < 1e-6 && sameFloor(n, VAULT_LOBBY_FRONT));
    expect(guardNodes.slice(front, front + 3).map((n) => areaAt(n)?.id ?? null)).toEqual([null, 'vault_lobby', 'vault']);
    expect(guardNodes[front + 2].neighbors).toEqual([front + 1]);
    expect(guardNodes[front + 1].neighbors).toContain(front + 2);
    expect(guardNodes[front].neighbors).not.toContain(front + 1); // the stairs are between them
    expect(guardNodes.slice(front, front + 3).every(isLockedRoomNode)).toBe(true);
    // Every one of them hangs together with the others there, or is before one of the two doors.
    const own = guardNodes.filter((n) => inLobby(n) || inVaultRoom(n));
    expect(own).toHaveLength(11);
    for (const n of own) {
      for (const j of n.neighbors) {
        const to = guardNodes[j];
        expect(inLobby(to) || inVaultRoom(to) || [EAST_STAIRS.top, FIRE_STAIRS.top].some((top) => near(top, to) < 1e-6)).toBe(true);
      }
    }
    // Workers have none of them, nor the way there.
    expect(createWorkerNavigationGraph().some((n) => near(n, VAULT_LOBBY_FRONT) < 1 || near(n, FIRE_STAIRS.top) < 1)).toBe(false);

    const { casinoSeatSpots } = built.populated as unknown as { casinoSeatSpots: CasinoSeatSpot[] };
    const customer = createCustomerNavigationGraph();
    for (const p of [...customer, ...createWorkerNavigationGraph(),
      ...casinoSeatSpots.flatMap((s) => [s, s.approach, s.entry]), ...built.populated.cabinetAnchors.map((c) => placeOfFeet(c.position))]) {
      expect(inLobby(p) || inVaultRoom(p), `${p.x}, ${p.z}`).toBe(false);
    }
    // Nor does any leg between two nodes pass through its doorway.
    const doorway = [{ ...VAULT_LOBBY_DOORWAY, y: 1, hx: 0.17, hy: 1, hz: 0.9 }];
    customer.forEach((node, i) => {
      for (const j of node.neighbors) if (j > i) expect(walkGap(node, customer[j], doorway), `${i} -> ${j}`).toBeGreaterThan(1);
    });
  });

  it('a customer reporting to a guard on the vault\'s side waits before its stairs, in the casino', () => {
    const wait = areaSpec('vault_lobby').waitPoint!;
    expect(STAFF_AREAS.find(({ bounds }) => bounds === areaSpec('vault_lobby').bounds)!.waitPoint).toEqual(wait);
    // Inside, in a corner, or in the doorway.
    for (const guard of [{ x: 30.5, z: -2 }, { x: 35.2, z: 0 }, { x: 28.95, z: -2 }, down(30, 2), down(16, 12), down(31.4, 6.5), down(34.5, 3.5)]) {
      expect(reporterDestination({ x: 22, z: -4 }, [guard])).toEqual(wait);
    }
    expect(areaAt(wait)).toBeNull();
    expect(built.world.getStaticFloor().blockedDisc(wait.x, wait.z, 0.35)).toBe(false);
    // He goes there from the floor node nearest to it.
    const last = createCustomerNavigationGraph().filter((n) => !n.zone)
      .reduce((best, n) => (near(n, wait) < near(best, wait) ? n : best));
    expect(built.interactables.canWalk(last, wait)).toBe(true);
  });

  it('a player seen running in is followed, one running past is not', () => {
    const area = followAreas().find(({ id }) => id === 'vault_lobby')!;
    expect(area.doorways).toEqual([VAULT_LOBBY_DOORWAY]);
    const { guards, guard, search } = arcade;
    guards.clearPursuit();
    Object.assign(guard, { x: 26, z: -1, floor: 0 });
    guards.investigateAt({ x: 28.4, z: -2 }, 1, { x: 1, z: 0 });
    // Down the stairs, as nobody stops there, and through all of it to the far ones.
    expect(area.points).toContain(guard.lastKnownPlayerPos);
    const { looked, seconds } = search(area.points);
    expect(new Set(looked).size).toBe(area.points.length);
    // 7 looks round of 2.2 s and 60 m at a run; the 30 s that a search may take in here at most.
    expect(seconds).toBeLessThan(30);
    // Out again, by himself.
    for (let i = 0; i < 60 / DT && areaAt(guard); i++) arcade.step(HIDDEN, false);
    expect(areaAt(guard)).toBeNull();

    guards.clearPursuit();
    Object.assign(guard, { x: 26, z: -1, floor: 0 });
    guards.investigateAt({ x: 28.4, z: -2 }, 1, { x: 0, z: 1 });
    expect(inLobby(guard.lastKnownPlayerPos!)).toBe(false);
    guards.clearPursuit();
  });

  it('from just inside the vault a guard sees all of it, its door open: nothing hides anybody', () => {
    const { interactables, doors } = built;
    const { pivot, openAngle, closedAngle } = doors.get('vault_door');
    pivot.rotation.y = openAngle;
    pivot.updateMatrixWorld(true);
    const [point] = areaSpec('vault').searchPoints;
    const places = spots(0.35, VAULT_ROOM_BOUNDS);
    expect(places.length).toBeGreaterThan(80);
    const hidden = places.filter((spot) => !interactables.hasLineOfSight(eyeAt(point), eyeAt(spot)));
    // The leaf stands flat against the wall beside the doorway, and nothing in the room stands before it.
    const deep = places.filter(({ x }) => x > 32.7);
    const fromDoor = deep.filter((spot) => !interactables.hasLineOfSight(eyeAt(down(31.6, 6.5)), eyeAt(spot)));
    pivot.rotation.y = closedAngle;
    pivot.updateMatrixWorld(true);
    expect([hidden, fromDoor]).toEqual([[], []]);
  });

  it('a guard who follows the player to the vault, or checks a noise in it, opens its door and looks in', () => {
    const area = followAreas().find(({ id }) => id === 'vault')!;
    expect(area.from).toBe('vault_lobby');
    const { guards, guard, world, opened, search } = arcade;
    const ways: [string, Point, () => void][] = [
      ['chasing', down(29.5, 6.5), () => guards.investigateAt(down(30.7, 6.5), 1, { x: 1, z: 0 })],
      ['a noise', { x: 26, z: 0, floor: 0 }, () => guards.investigateAt(down(34.5, 6.5), 1)],
    ];
    for (const [name, from, send] of ways) {
      guards.clearPursuit();
      world.closeStaffDoors();
      opened.length = 0;
      Object.assign(guard, from);
      send();
      expect(guard.lastKnownPlayerPos, name).toEqual(area.points[0]);
      expect(search(area.points).looked, name).toEqual([0]);
      expect(opened, name).toContain('vault_door');
      // Out again by himself, up either stair.
      for (let i = 0; i < 40 / DT && areaAt(guard); i++) arcade.step(HIDDEN, false);
      expect(areaAt(guard), name).toBeNull();
    }
    guards.clearPursuit();
  });

  it.each([
    ['the hallway, lit', GUARD_SIGHT_RANGE_M, VAULT_HALLWAY, 15], ['the hallway, dark', 6, VAULT_HALLWAY, 15],
    ['the passage, lit', GUARD_SIGHT_RANGE_M, VAULT_PASSAGE, 15], ['the passage, dark', 6, VAULT_PASSAGE, 15],
    ['the vault, lit', GUARD_SIGHT_RANGE_M, VAULT_ROOM_BOUNDS, 40], ['the vault, dark', 6, VAULT_ROOM_BOUNDS, 40],
  ] as const)('a guard sent by the alarm, both doors shut, catches a player anywhere in %s', (_, range, room, least) => {
    const { guards, guard, caught, step, world } = arcade;
    guards.setSightRange(range);
    leaveOne(guards);
    const bad: string[] = [];
    const places = spots(room === VAULT_ROOM_BOUNDS ? 0.7 : 2.2, room);
    expect(places.length).toBeGreaterThan(least);
    // From the foot of the stairs every spot; from the two places in the casino, the walk down being the same, every sixth.
    for (const [from, every] of [[EAST_STAIRS.bottom, 1], [{ x: 26, z: 6.6, floor: 0 }, 6], [{ x: 20.95, z: -12.5, floor: 0 }, 6]] as const) {
      for (const spot of places.filter((_, i) => i % every === 0)) {
        guards.endEscort();
        guards.clearPursuit();
        world.closeStaffDoors();
        caught.mockClear();
        Object.assign(guard, from);
        const eye = eyeAt(spot);
        guards.raiseAlarm(placeOfEye(eye));
        let t = 0;
        while (t < 25 && !caught.mock.calls.length) {
          step(eye, true);
          t += DT;
        }
        if (!caught.mock.calls.length) bad.push(`${spot.x.toFixed(2)}, ${spot.z.toFixed(2)} from ${from.x}: ${guard.mode} at ${guard.x.toFixed(2)}, ${guard.z.toFixed(2)}`);
      }
    }
    guards.setSightRange(GUARD_SIGHT_RANGE_M);
    guards.endEscort();
    guards.clearPursuit();
    expect(bad).toEqual([]);
  }, LONG);

  it('a player caught in any corner is led off to a cabinet, his guard behind him', () => {
    const { guards, guard, step, anchors, world } = arcade;
    for (const spot of [down(28.7, -0.4), down(30.9, 5), down(28.7, 13.6), down(30.9, 11.8), down(35.1, 3.5), down(31.9, 9.5)]) {
      guards.endEscort();
      guards.clearPursuit();
      world.closeStaffDoors();
      Object.assign(guard, { x: spot.x, z: spot.z > 6.5 ? spot.z - 0.8 : spot.z + 0.8, floor: -1 });
      // There is a walk to a cabinet from where they stand.
      const start = guards.escortStart(guard.id)!;
      expect(Math.min(...anchors.map(({ position }) => guards.pathDistance(start, placeOfFeet(position))))).toBeLessThan(75);
      guards.beginEscort(guard.id);
      const at: XZ = { ...spot };
      const player = eyeAt(at);
      const route: XZ[] = [...(inVaultRoom(spot) ? [down(33.5, 6.5)] : []), down(29.8, 6.5), EAST_STAIRS.bottom, ...[...EAST_STAIRS.via].reverse(),
        EAST_STAIRS.top, { x: 26, z: 0 }, { x: 20.95, z: 0 }];
      for (let t = 0; t < 30 && route.length; t += DT) {
        const left = near(at, route[0]);
        const go = Math.min(1, 2 * DT / left);
        walkTowards(at, route[0], go);
        player.copy(eyeAt(at));
        if (go === 1) route.shift();
        step(player, false);
      }
      for (let i = 0; i < 2 / DT; i++) step(player, false);
      expect(route).toEqual([]);
      expect(near(guard, player), `${spot.x}, ${spot.z}`).toBeLessThan(3);
    }
    guards.endEscort();
  }, LONG);

  it('everything it builds is freed with the scene, each thing once', () => {
    const own = new THREE.Scene();
    buildVault(own, { addStaticBox: vi.fn() } as never, new InteractableManager());
    const made = new Set<{ dispose(): void }>();
    own.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      made.add(o.geometry);
      for (const material of [o.material].flat() as THREE.MeshBasicMaterial[]) {
        made.add(material);
        if (material.map) made.add(material.map);
      }
    });
    expect(made.size).toBeGreaterThan(10);
    const spies = [...made].map((thing) => vi.spyOn(thing, 'dispose'));
    disposeObjectTree(own);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
