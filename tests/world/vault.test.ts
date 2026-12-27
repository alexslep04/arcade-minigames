import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { STAFF_AREAS, reporterDestination } from '../../src/reporters';
import { createInitialState } from '../../src/sim/engine';
import { DEFAULT_KEY_BINDINGS, formatPrompt } from '../../src/ui/keybinds';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import { areaAt, areaSpec, followAreas, isLockedRoomNode } from '../../src/world/doorRegistry';
import { InteractableManager } from '../../src/world/interactables';
import { emergencyCeilingY } from '../../src/world/lighting';
import { lockedRoomAt } from '../../src/world/lockedRooms';
import { NORTH_ANNEX_HEIGHT } from '../../src/world/northAnnex';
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
import { buildVaultLobby } from '../../src/world/vault';
import {
  VAULT_DOOR,
  VAULT_LOBBY_BOUNDS,
  VAULT_LOBBY_DOORWAY,
  VAULT_LOBBY_DOOR_HEIGHT,
  VAULT_ROOM_BOUNDS,
} from '../../src/world/vaultLayout';
import { buildArcade, realPhysics, type StaticBox } from './buildArcade';
import { DT, HIDDEN, guardArcade } from './guardArcade';
import { createMock2dDocument } from './mock2d';
import { walkGap } from './walkClearance';

type Point = { x: number; z: number };

const EYE_Y = 1.65;
/** The East face of the casino's 0.34 m wall: the lobby's floor starts here. */
const INNER_X = 29.34;
const { maxX, minZ, maxZ, doorZMin, doorZMax } = VAULT_LOBBY_BOUNDS;
const LONG = 60_000;

const covers = (b: StaticBox, x: number, y: number, z: number) =>
  Math.abs(x - b.x) <= b.hx + 1e-9 && Math.abs(y - b.y) <= b.hy + 1e-9 && Math.abs(z - b.z) <= b.hz + 1e-9;
const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const inLobby = (p: Point) => areaAt(p)?.id === 'vault_lobby';
const eyeAt = ({ x, z }: Point, y = EYE_Y) => new THREE.Vector3(x, y, z);

describe('the vault lobby (V5C)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  let scene: THREE.Scene;
  let mock: ReturnType<typeof createMock2dDocument>;
  let built: Awaited<ReturnType<typeof buildArcade>>;
  /** What the canvas under the lobby's sign was asked to write. */
  let signText: unknown[];

  beforeAll(async () => {
    arcade = await guardArcade({ x: 26, z: 0 });
    mock = createMock2dDocument();
    built = await buildArcade();
    ({ scene } = built);
    scene.updateMatrixWorld(true);
    const sign = scene.getObjectByName('vault_lobby_sign') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    const ctx = (sign.material.map!.image as HTMLCanvasElement).getContext('2d') as unknown as { fillText: ReturnType<typeof vi.fn> };
    // Now: the mocks forget their calls between tests.
    signText = ctx.fillText.mock.calls.map(([text]) => text);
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

  /** Spots a body fits on, all over the lobby's floor, its corners included. */
  const spots = (step: number): Point[] => {
    const floor = built.world.getStaticFloor();
    const at = (from: number, to: number) => {
      const n = Math.ceil((to - from) / step);
      return Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n);
    };
    return at(INNER_X + 0.36, maxX - 0.36).flatMap((x) => at(minZ + 0.36, maxZ - 0.36).map((z) => ({ x, z })))
      .filter(({ x, z }) => !floor.blockedDisc(x, z, 0.35));
  };

  it('stands on the old doorway, with room behind its wall for the vault', () => {
    expect(VAULT_LOBBY_BOUNDS).toEqual({ minX: 29.0, maxX: 31.8, minZ: -4.4, maxZ: 0.4, doorZMin: -2.9, doorZMax: -1.1 });
    expect(VAULT_ROOM_BOUNDS).toEqual({ minX: 32.0, maxX: 36.1, minZ: -5.9, maxZ: 1.5 });
    expect(VAULT_DOOR).toEqual({ x: 31.9, z: -2.0, width: 1.6, height: 2.2 });
    expect(VAULT_LOBBY_DOORWAY.x).toBeCloseTo(29.17, 6);
    expect(VAULT_LOBBY_DOORWAY.z).toBeCloseTo(-2.0, 6);
    // The restroom's doorway, over again.
    expect(doorZMax - doorZMin).toBeCloseTo(CASINO_RESTROOM_BOUNDS.doorZMax - CASINO_RESTROOM_BOUNDS.doorZMin, 6);
    expect(VAULT_LOBBY_DOOR_HEIGHT).toBe(2.6);
  });

  it('nothing stands where the vault will be', () => {
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = VAULT_ROOM_BOUNDS;
    const room = new THREE.Box3(new THREE.Vector3(x0 + 1e-4, -1, z0 + 1e-4), new THREE.Vector3(x1 - 1e-4, 6, z1 - 1e-4));
    expect(meshBoxes().filter(({ box }) => box.intersectsBox(room)).map(({ name }) => name)).toEqual([]);
    expect(built.staticBoxes.filter((b) => b.x + b.hx > x0 + 1e-4 && b.x - b.hx < x1 - 1e-4 &&
      b.z + b.hz > z0 + 1e-4 && b.z - b.hz < z1 - 1e-4)).toEqual([]);
    scene.traverse((o) => {
      if (o instanceof THREE.Light) expect(room.containsPoint(o.getWorldPosition(new THREE.Vector3())), o.name).toBe(false);
    });
  });

  it('the doorway is open: no wall, trim, TV, sconce, slot machine or sign in it or before it', () => {
    const { staticBoxes, interactables } = built;
    const at = (x: number, y: number, z: number) => staticBoxes.filter((b) => covers(b, x, y, z));
    for (const z of [doorZMin + 0.07, -2, doorZMax - 0.07]) {
      for (const y of [0.1, 1.05, 2.5]) expect(at(29.17, y, z), `${y}, ${z}`).toEqual([]);
      expect(at(29.17, 2.7, z).length, `lintel, ${z}`).toBeGreaterThan(0);
    }
    for (const z of [doorZMin - 0.05, doorZMax + 0.05]) expect(at(29.17, 1.05, z).length, `wall, ${z}`).toBeGreaterThan(0);
    // On both faces of the wall, and a body's way out into the casino.
    const way = new THREE.Box3(new THREE.Vector3(27, 0.1, doorZMin + 0.07), new THREE.Vector3(31, 2.5, doorZMax - 0.07));
    expect(meshBoxes().filter(({ box }) => box.intersectsBox(way)).map(({ name }) => name)).toEqual([]);
    expect(interactables.canWalk({ x: 27.6, z: -2 }, { x: 30.4, z: -2 })).toBe(true);
    expect(interactables.hasLineOfSight(eyeAt({ x: 27.6, z: -2 }), eyeAt({ x: 30.4, z: -2 }))).toBe(true);

    const sign = new THREE.Box3().setFromObject(scene.getObjectByName('vault_lobby_sign')!);
    expect(sign.min.y).toBeGreaterThan(VAULT_LOBBY_DOOR_HEIGHT);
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
    const doorways = [CASINO_RESTROOM_BOUNDS, VAULT_LOBBY_BOUNDS];
    // The restroom's shut door hangs 0.11 m into its own annex.
    expect(open.length).toBeGreaterThan(30);
    expect(open.filter((z) => !doorways.some((d) => z > d.doorZMin && z < d.doorZMax))).toEqual([]);
    for (const y of [0, 1.6, 3.19]) {
      for (let x = 29.0; x <= 32.0; x += 0.05) {
        for (const z of [minZ - 0.01, minZ - 0.33, maxZ + 0.01, maxZ + 0.33]) expect(solid(x, y, z), `${x}, ${y}, ${z}`).toBe(true);
      }
      for (let z = minZ - 0.33; z <= maxZ + 0.33; z += 0.05) {
        for (const x of [maxX + 0.01, 31.99]) expect(solid(x, y, z), `${x}, ${y}, ${z}`).toBe(true);
      }
    }
    for (let x = 29.0; x <= maxX; x += 0.2) {
      for (let z = minZ; z <= maxZ; z += 0.2) {
        // Level with the casino's floor.
        const under = staticBoxes.filter((b) => b.y < 0 && covers(b, x, b.y, z));
        expect(Math.max(...under.map((b) => b.y + b.hy)), `${x}, ${z}`).toBeCloseTo(-0.05, 9);
        expect(solid(x, NORTH_ANNEX_HEIGHT + 0.1, z), `ceiling, ${x}, ${z}`).toBe(true);
      }
    }
    // Nobody sees out but through the doorway.
    const eye = eyeAt({ x: 30.5, z: -2 });
    for (let k = 0; k < 360; k++) {
      const angle = k * Math.PI / 180;
      const to = { x: eye.x + 8 * Math.cos(angle), z: eye.z + 8 * Math.sin(angle) };
      const crossing = eye.z + (29.17 - eye.x) * Math.tan(angle);
      const through = Math.cos(angle) < 0 && crossing > doorZMin && crossing < doorZMax;
      if (!through) expect(interactables.hasLineOfSight(eye, eyeAt(to)), `${k} degrees`).toBe(false);
    }
    // And two shells side by side never meet.
    expect(CASINO_RESTROOM_BOUNDS.maxZ + 0.34).toBeLessThan(minZ - 0.34);
  });

  it('its floor and ceiling show over the whole of it, the floor from the casino\'s edge on', () => {
    const boxes = meshBoxes();
    const flat = (y: number) => boxes.filter(({ box }) => box.max.y - box.min.y < 1e-6 && Math.abs(box.min.y - y) < 0.02 &&
      box.min.x >= 29.0 - 1e-6 && box.max.x < 33 && box.min.z > -5 && box.max.z < 1).map(({ box }) => box);
    const [floor, ...otherFloors] = flat(0);
    const [ceiling, ...otherCeilings] = flat(NORTH_ANNEX_HEIGHT);
    expect([...otherFloors, ...otherCeilings]).toEqual([]);
    expect([floor.min.x, floor.max.x, floor.min.z, floor.max.z].map((v) => +v.toFixed(6))).toEqual([29, 31.8, -4.4, 0.4]);
    expect(floor.min.y).toBeGreaterThan(0.002); // over the arcade's carpet, which runs on under it to x = 31
    expect(ceiling.min.x).toBeLessThanOrEqual(INNER_X + 1e-6);
    expect([ceiling.max.x, ceiling.min.z, ceiling.max.z].map((v) => +v.toFixed(6))).toEqual([31.8, -4.4, 0.4]);
    expect(emergencyCeilingY({ x: 30.5, z: -2 })).toBe(NORTH_ANNEX_HEIGHT);
    expect(emergencyCeilingY({ x: 28, z: -2 })).toBe(5);
  });

  it('one light of its own, no shadows, reaches every corner', () => {
    const lights: THREE.PointLight[] = [];
    scene.traverse((o) => { if (o instanceof THREE.PointLight && inLobby(o.getWorldPosition(new THREE.Vector3()))) lights.push(o); });
    expect(lights.map((l) => [l.name, l.castShadow])).toEqual([['vault_lobby_light', false]]);
    const [{ intensity, distance, decay, position: at }] = lights;
    const lit = spots(0.4).map(({ x, z }) => {
      const far = Math.hypot(at.x - x, at.y, at.z - z);
      return intensity * far ** -decay * Math.max(0, 1 - (far / distance) ** 4) ** 2 * at.y / far;
    });
    expect(Math.min(...lit)).toBeGreaterThan(1.2);
    expect(Math.max(...lit) / Math.min(...lit)).toBeLessThan(3);
  });

  it('aiming at the vault door shows Locked, with no key to press', () => {
    const camera = new THREE.PerspectiveCamera();
    const state = createInitialState(() => 0.5);
    const aim = (from: Point, to: THREE.Vector3) => {
      camera.position.copy(eyeAt(from));
      camera.lookAt(to);
      camera.updateMatrixWorld(true);
      return built.interactables.update(camera, state);
    };
    // The wheel, the round door and the steel at each corner of it.
    for (const [dy, dz] of [[1.1, 0], [1.6, 0.3], [0.1, -0.75], [2.1, 0.75]]) {
      const hit = aim({ x: 30.4, z: -2 }, new THREE.Vector3(VAULT_DOOR.x - 0.1, dy, VAULT_DOOR.z + dz));
      expect(hit, `${dy}, ${dz}`).toEqual({ id: 'vault_door', prompt: 'Locked', actionable: false });
      expect(formatPrompt(hit!.prompt, DEFAULT_KEY_BINDINGS)).toBe('Locked');
    }
    expect(aim({ x: 30.4, z: -2 }, new THREE.Vector3(31.8, 1.1, 0.2))).toBeNull(); // the wall beside it
    expect(aim({ x: 26, z: -2 }, new THREE.Vector3(31.8, 1.1, -2))).toBeNull(); // from the casino
  });

  it('the vault door is solid, hides what is behind it, and fits its frame', () => {
    const { interactables, staticBoxes } = built;
    const { x, z, width, height } = VAULT_DOOR;
    const box = new THREE.Box3().setFromObject(registered('vault_door'));
    expect(box.max.x).toBeLessThanOrEqual(VAULT_ROOM_BOUNDS.minX + 1e-6);
    expect(box.min.x).toBeGreaterThan(31.4);
    expect([box.min.y, box.max.y, box.min.z, box.max.z].map((v) => +v.toFixed(6) + 0))
      .toEqual([0, height, z - width / 2, z + width / 2]);
    for (let dz = -1.5; dz <= 1.5; dz += 0.1) {
      for (const y of [0.05, 0.6, 1.1, 1.65, 2.15, 2.25, 3.1]) {
        expect(staticBoxes.some((b) => covers(b, x, y, z + dz)), `${y}, ${dz}`).toBe(true);
        expect(interactables.hasLineOfSight(new THREE.Vector3(30.5, y, z + dz), new THREE.Vector3(33, y, z + dz)), `${y}, ${dz}`)
          .toBe(false);
      }
      expect(interactables.canWalk({ x: 30.8, z: z + dz }, { x: 32.6, z: z + dz })).toBe(false);
    }
  });

  it('the player walks in on the level and gets no farther than the vault door', async () => {
    const { physics } = await realPhysics(built.staticBoxes);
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
        expect(Math.abs(y), `${x}, ${z}`).toBeLessThan(0.02);
        expect(x).toBeLessThan(maxX);
      }
      return physics.getPlayerPosition();
    };
    physics.setPlayerPosition(27, 0, -2);
    expect(run(-Math.PI / 2, 2).x).toBeGreaterThan(31);
    // Into each corner, and out again.
    expect(run(0, 1.5).z).toBeLessThan(minZ + 0.5);
    expect(run(Math.PI, 2).z).toBeGreaterThan(maxZ - 0.5);
    physics.setPlayerPosition(30.5, 0, -2);
    expect(run(Math.PI / 2, 1).x).toBeLessThan(28.5);
    physics.dispose();
  });

  it('it is nobody\'s locked room; customers and workers have no business in it', () => {
    const spec = areaSpec('vault_lobby');
    expect([spec.customers, spec.workers, spec.guardFollow]).toEqual([false, false, true]);
    expect(spec.searchPoints).toHaveLength(1);
    expect(lockedRoomAt({ x: 30.5, z: -2 })).toBeNull();
    expect(isLockedRoomNode({ x: 30.5, z: -2 })).toBe(false);
    expect(built.world.getPlayerRestroom({ x: 30.5, z: -2 })).toBeNull();

    const { casinoSeatSpots } = built.populated as unknown as { casinoSeatSpots: CasinoSeatSpot[] };
    const customer = createCustomerNavigationGraph();
    for (const p of [...customer, ...createWorkerNavigationGraph(), ...createGuardNavigationGraph(),
      ...casinoSeatSpots.flatMap((s) => [s, s.approach, s.entry]), ...built.populated.cabinetAnchors.map((c) => c.position)]) {
      expect(inLobby(p), `${p.x}, ${p.z}`).toBe(false);
    }
    // Nor does any leg between two nodes pass through its doorway.
    const doorway = [{ ...VAULT_LOBBY_DOORWAY, y: 1, hx: 0.17, hy: 1, hz: 0.9 }];
    customer.forEach((node, i) => {
      for (const j of node.neighbors) if (j > i) expect(walkGap(node, customer[j], doorway), `${i} -> ${j}`).toBeGreaterThan(1);
    });
  });

  it('a customer reporting to a guard in the lobby waits outside it, in the casino', () => {
    const wait = areaSpec('vault_lobby').waitPoint!;
    expect(STAFF_AREAS[STAFF_AREAS.length - 1].waitPoint).toEqual(wait);
    // Inside, in a corner, or in the doorway.
    for (const guard of [{ x: 30.5, z: -2 }, { x: 31.4, z: 0 }, { x: 28.95, z: -2 }]) {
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
    Object.assign(guard, { x: 26, z: -1 });
    guards.investigateAt({ x: 28.4, z: -2 }, 1, { x: 1, z: 0 });
    expect(guard.lastKnownPlayerPos).toEqual(area.points[0]);
    const { looked, seconds } = search(area.points);
    expect(looked).toEqual([0]);
    expect(seconds).toBeLessThan(8);
    // Out again, by himself.
    for (let i = 0; i < 6 / DT && (inLobby(guard) || guard.x > 28); i++) arcade.step(HIDDEN, false);
    expect(guard.x).toBeLessThanOrEqual(28);

    guards.clearPursuit();
    guards.investigateAt({ x: 28.4, z: -2 }, 1, { x: 0, z: 1 });
    expect(inLobby(guard.lastKnownPlayerPos!)).toBe(false);
    guards.clearPursuit();
  });

  it.each([['lit', GUARD_SIGHT_RANGE_M], ['dark', 6]])('a guard sent by the alarm catches a player anywhere in it, %s', (_, range) => {
    const { guards, guard, caught, step } = arcade;
    guards.setSightRange(range as number);
    const bad: string[] = [];
    const places = spots(0.7);
    expect(places.length).toBeGreaterThan(15);
    for (const from of [{ x: 26, z: 6.6 }, { x: 20.95, z: -12.5 }]) {
      for (const spot of places) {
        guards.endEscort();
        guards.clearPursuit();
        caught.mockClear();
        Object.assign(guard, from);
        const eye = eyeAt(spot);
        guards.raiseAlarm(eye);
        let t = 0;
        while (t < 15 && !caught.mock.calls.length) {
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
    const { guards, guard, step, anchors } = arcade;
    for (const spot of [{ x: 29.8, z: -4 }, { x: 31.3, z: -4 }, { x: 31.3, z: 0 }, { x: 29.8, z: 0 }]) {
      guards.endEscort();
      guards.clearPursuit();
      Object.assign(guard, { x: spot.x, z: spot.z > -2 ? spot.z - 0.8 : spot.z + 0.8 });
      // There is a walk to a cabinet from where they stand.
      const start = guards.escortStart(guard.id)!;
      expect(Math.min(...anchors.map(({ position }) => guards.pathDistance(start, position)))).toBeLessThan(60);
      guards.beginEscort(guard.id);
      const player = eyeAt(spot);
      const route = [{ x: 30.4, z: -2 }, { x: 27.6, z: -2 }, { x: 26, z: 0 }, { x: 20.95, z: 0 }];
      for (let t = 0; t < 12 && route.length; t += DT) {
        const left = near(player, route[0]);
        const go = Math.min(1, 2 * DT / left);
        player.set(player.x + (route[0].x - player.x) * go, EYE_Y, player.z + (route[0].z - player.z) * go);
        if (go === 1) route.shift();
        step(player, false);
      }
      for (let i = 0; i < 2 / DT; i++) step(player, false);
      expect(route).toEqual([]);
      expect(near(guard, player), `${spot.x}, ${spot.z}`).toBeLessThan(3);
    }
    guards.endEscort();
  });

  it('everything it builds is freed with the scene, each thing once', () => {
    const own = new THREE.Scene();
    buildVaultLobby(own, { addStaticBox: vi.fn() } as never, new InteractableManager());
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
