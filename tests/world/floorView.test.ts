import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { FloorView, floorGroup, floorsInView, stairsGroup } from '../../src/world/floorView';
import type { FloorId, StairSpec } from '../../src/world/floors';
import { InteractableManager } from '../../src/world/interactables';
import {
  EMERGENCY_LIGHT_COLOR,
  EMERGENCY_LIGHT_SCALE,
  LIGHT_POOL_SIZE,
  LightPool,
  LightingController,
  OUTAGE_NEON_SCALE,
  declareLights,
  type LightSpec,
} from '../../src/world/lighting';
import type { ArcadeWorld } from '../../src/world/scene';
import { SecurityCameras, SecurityMonitors, cameraSeesPoint, type SecurityCameraSpec } from '../../src/world/securityCameras';
import { buildWorld } from './buildArcade';
import { createMock2dDocument } from './mock2d';

const MIDDLE: ReadonlySet<FloorId> = new Set([0]);
const BASEMENT: ReadonlySet<FloorId> = new Set([-1]);
const BOTH: ReadonlySet<FloorId> = new Set([0, -1]);

/** The point lights as they were before there were floors (V6): x, y, z, colour, intensity, distance, decay. */
const V6_LIGHTS = [
  [-34.55, 3.45, -13, 0xfff1dc, 14, 14, 1.25],
  [-34.55, 3.45, -8, 0xfff1dc, 14, 14, 1.25],
  [-1, 3.45, 26.55, 0xfff1dc, 22, 15, 1.25],
  [32.5, 3.45, -12.2, 0xfff1dc, 14, 10, 1.25],
  [34.05, 2.9, -2.2, 0xfff1dc, 16, 8, 1.3],
  [30.57, 2.9, -2, 0xfff1dc, 10, 7, 1.3],
  [-6.35, 2.9, -25.4, 0xfff1dc, 10, 7, 1.3],
  [-13.24, 2.9, -25.6, 0xfff1dc, 14, 9.5, 1.3],
  [15, 4.4, -19, 0xdfe8ff, 9, 6, 1.3],
  [-21, 2.9, -27.4, 0xfff1dc, 10, 8, 1.3],
  [-28.4, 2.9, -27.4, 0xfff1dc, 10, 7, 1.3],
  [-14.5, 2.9, -30.77, 0xfff1dc, 13, 7.5, 1.3],
  [-1, 4.3, -18, 0xdceeff, 18, 28, 1.25],
  [-9.5, 3.8, -15, 0xffe199, 14, 18, 1.3],
  [-8, 4.2, -6, 0xc77dff, 18, 26, 1.3],
  [4, 4.2, -6, 0x00e5ff, 18, 26, 1.3],
  [-1, 4.2, 2, 0xff4da6, 16, 26, 1.3],
  [0, 4.2, 11.5, 0x00ffaa, 16, 26, 1.3],
  [-1, 4.1, 18.5, 0xffd166, 14, 24, 1.3],
  [-23, 4.2, -16, 0x00e5ff, 18, 24, 1.25],
  [-23, 4.2, -5, 0xff4da6, 18, 24, 1.25],
  [-23, 4, 12, 0xffa94d, 18, 24, 1.25],
  [-27.5, 3.2, 12, 0xff7b29, 12, 16, 1.35],
  [-22.5, 3.6, 19.5, 0xffb866, 12, 18, 1.3],
  [15, 3.8, 0, 0xffb84d, 12, 14, 1.3],
  [23, 4.2, -13.5, 0xffb84d, 18, 24, 1.25],
  [24, 4.2, -4.5, 0xffd166, 16, 22, 1.25],
  [23, 4.2, 5.5, 0xffaa44, 18, 24, 1.25],
  [25, 4, 15.5, 0xff3355, 16, 24, 1.25],
];

/** The lights the renderer would count: a hidden parent takes its lights with it. */
function countedLights(scene: THREE.Object3D): THREE.Light[] {
  const found: THREE.Light[] = [];
  scene.traverseVisible((obj) => { if (obj instanceof THREE.Light) found.push(obj); });
  return found;
}
const pointsOf = (scene: THREE.Object3D) =>
  countedLights(scene).filter((light): light is THREE.PointLight => light instanceof THREE.PointLight);
const row = (light: THREE.PointLight) => [
  ...light.getWorldPosition(new THREE.Vector3()).toArray().map((n) => Number(n.toFixed(3)) + 0),
  light.color.getHex(), light.intensity, light.distance, light.decay,
];
const sorted = (rows: number[][]) => rows.map((r) => r.join()).sort();

const spec = (name: string, x: number, y: number, z = 0): LightSpec =>
  ({ name, x, y, z, color: 0x88aaff, intensity: 8, distance: 9 });

const CELLAR: readonly LightSpec[] = [
  spec('cellar_a', -20, -1.1), { ...spec('cellar_b', -10, -1.1), decay: 1.1, panel: { x: -10, z: 0.4 } },
];

describe('one floor drawn at a time, in the built arcade with a made-up basement', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let world: ArcadeWorld;
  let scene: THREE.Scene;
  let view: FloorView;
  let neon: THREE.MeshBasicMaterial;
  let feet: THREE.Vector3;
  let drawn: { target: unknown; middle: boolean; basement: boolean; lights: number[][] }[];
  const basement = () => floorGroup(scene, -1);

  beforeAll(async () => {
    mock = createMock2dDocument();
    // The made-up basement joins before the world is finished, as a real one will.
    const { ArcadeWorld: worldClass } = await import('../../src/world/scene');
    const statics = worldClass as unknown as { buildLighting(scene: THREE.Scene): void };
    const real = statics.buildLighting;
    const patched = vi.spyOn(statics, 'buildLighting').mockImplementation((s) => {
      real.call(worldClass, s);
      neon = new THREE.MeshBasicMaterial({ color: 0xffffff });
      floorGroup(s, -1).add(new THREE.Mesh(new THREE.BoxGeometry(), neon));
      declareLights(s, -1, CELLAR.slice(0, 1));
      declareLights(s, -1, CELLAR.slice(1));
    });
    const built = await buildWorld();
    patched.mockRestore();
    ({ world, scene } = built);
    feet = new THREE.Vector3();
    built.physics.getPlayerPosition.mockImplementation(() => feet.clone());
    view = (world as unknown as { floorView: FloorView }).floorView;
    let target: unknown = null;
    Object.assign((world as unknown as { renderer: object }).renderer, {
      getRenderTarget: () => target,
      setRenderTarget: (next: unknown) => { target = next; },
      render: () => {
        drawn.push({
          target, middle: floorGroup(scene, 0).visible, basement: basement().visible, lights: pointsOf(scene).map(row),
        });
      },
    });
  });
  beforeEach(() => { drawn = []; });
  afterEach(() => {
    world.setPowerOut(false);
    view.show(MIDDLE);
  });
  afterAll(() => {
    mock.restore();
    vi.unstubAllGlobals();
  });

  it("the middle floor's lights are exactly today's", () => {
    view.show(MIDDLE);
    expect(sorted(pointsOf(scene).map(row))).toEqual(sorted(V6_LIGHTS));
    // And again after a walk downstairs.
    view.show(BASEMENT);
    view.show(BOTH, { x: 0, y: -2, z: 0 });
    view.show(MIDDLE);
    expect(sorted(pointsOf(scene).map(row))).toEqual(sorted(V6_LIGHTS));
    expect(countedLights(scene).filter((light) => light instanceof THREE.HemisphereLight)).toHaveLength(1);
  });

  it('the light count is the same on each floor and on the stairs', () => {
    expect(LIGHT_POOL_SIZE).toBe(V6_LIGHTS.length);
    const same = pointsOf(scene);
    const total = countedLights(scene).length;
    expect(same).toHaveLength(LIGHT_POOL_SIZE);
    for (const floors of [BASEMENT, BOTH, MIDDLE, BASEMENT]) {
      view.show(floors, { x: 0, y: -2, z: 0 });
      expect(pointsOf(scene)).toEqual(same);
      expect(countedLights(scene)).toHaveLength(total);
    }
  });

  it("the basement has only its own lights, and the rest of the pool is out", () => {
    view.show(BASEMENT);
    const lit = pointsOf(scene).filter((light) => light.intensity > 0);
    expect(lit.map(row)).toEqual([
      [-20, -1.1, 0, 0x88aaff, 8, 9, 1.3],
      [-10, -1.1, 0, 0x88aaff, 8, 9, 1.1],
    ]);
  });

  it('everything built is on the middle floor, and only the lights stay in the scene itself', () => {
    const others = scene.children.filter((child) => !(child instanceof THREE.Light)).map(({ name }) => name).sort();
    expect(others).toEqual(['floor_-1', 'floor_0', 'stairs']);
    expect(world.getFloorGroup(0).children.length).toBeGreaterThan(500);
    expect(world.getFloorGroup(-1)).toBe(basement());
  });

  it('a frame draws the floor the player is on', () => {
    world.render();
    feet.set(0, -4, 0);
    world.render();
    feet.set(0, 0, 0);
    world.render();
    expect(drawn.map(({ middle, basement: below }) => [middle, below])).toEqual([[true, false], [false, true], [true, false]]);
  });

  it('an outage begun upstairs is dark downstairs, and ends in both', () => {
    const { allPanels, pool } = world.getLighting();
    expect(allPanels.map((panels) => panels.parent)).toEqual([floorGroup(scene, 0), basement()]);
    expect(allPanels[1].count).toBe(CELLAR.length);
    // Under the basement's ceiling, the second moved aside as it says.
    const matrix = new THREE.Matrix4();
    allPanels[1].getMatrixAt(1, matrix);
    const at = new THREE.Vector3().setFromMatrixPosition(matrix);
    expect([at.x, at.z]).toEqual([-10, expect.closeTo(0.4, 5)]);
    expect(at.y).toBeCloseTo(-0.84, 5);

    world.setPowerOut(true);
    view.show(BASEMENT);
    expect(pool.lights.slice(0, 3).map(({ intensity }) => intensity))
      .toEqual([8 * EMERGENCY_LIGHT_SCALE, 8 * EMERGENCY_LIGHT_SCALE, 0]);
    expect(pool.lights[0].color.getHex()).toBe(EMERGENCY_LIGHT_COLOR);
    expect(neon.color.r).toBe(OUTAGE_NEON_SCALE);
    expect(allPanels.every((panels) => panels.visible)).toBe(true);

    // The power comes back while he is down there.
    world.setPowerOut(false);
    expect(pool.lights[0]).toMatchObject({ intensity: 8 });
    expect(pool.lights[0].color.getHex()).toBe(0x88aaff);
    expect(neon.color.r).toBe(1);
    expect(allPanels.some((panels) => panels.visible)).toBe(false);
    view.show(MIDDLE);
    expect(sorted(pointsOf(scene).map(row))).toEqual(sorted(V6_LIGHTS));

    // And the other way round: cut downstairs, over once he is up.
    view.show(BASEMENT);
    world.setPowerOut(true);
    view.show(MIDDLE);
    expect(pointsOf(scene).every((light) => light.color.getHex() === EMERGENCY_LIGHT_COLOR)).toBe(true);
    world.setPowerOut(false);
    expect(sorted(pointsOf(scene).map(row))).toEqual(sorted(V6_LIGHTS));
  });

  it("a feed of another floor leaves the player's view as it was", () => {
    const cameras: SecurityCameraSpec[] = [
      { id: 'below', zone: 'electrical', x: -20, y: -1.3, z: 0, yaw: 0, pitch: 0, floor: -1 },
      { id: 'above', zone: 'lobby', x: 0, y: 4, z: 0, yaw: 0, pitch: 0 },
    ];
    const screens = cameras.map(() => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()));
    const monitors = new SecurityMonitors(screens, cameras);
    const { renderer } = world as unknown as { renderer: THREE.WebGLRenderer };
    const now = () => [floorGroup(scene, 0).visible, basement().visible,
      pointsOf(scene).filter((light) => light.intensity > 0).map(row)];
    for (const floors of [MIDDLE, BOTH, BASEMENT]) {
      drawn = [];
      view.show(floors, { x: 0, y: -2, z: 0 });
      const before = now();
      for (let i = 0; i < 2; i++) {
        monitors.update(renderer, scene, true, false, view);
        expect(now()).toEqual(before);
      }
      expect(drawn.map(({ middle, basement: below }) => [middle, below])).toEqual([[false, true], [true, false]]);
      expect(drawn[0].lights.filter((r) => r[4] > 0)).toHaveLength(CELLAR.length);
      expect(sorted(drawn[1].lights)).toEqual(sorted(V6_LIGHTS));
    }
    // A failed draw puts things back too.
    view.show(MIDDLE);
    const before = now();
    expect(() => view.around(-1, () => { throw new Error('context lost'); })).toThrow('context lost');
    expect(now()).toEqual(before);
    monitors.dispose();
  });

  it('the first walk down has no shader to wait for', () => {
    const compiled: THREE.Object3D[] = [];
    world.getLighting().warmUp({
      getRenderTarget: () => null, setRenderTarget: () => {},
      compile: (object: THREE.Object3D) => { compiled.push(object); return new Set<THREE.Material>(); },
    }, new THREE.PerspectiveCamera());
    expect(compiled.filter((object) => object === basement())).toHaveLength(2);
  });
});

describe('the light pool', () => {
  const pool = (size: number, middle: LightSpec[], basement: LightSpec[]) =>
    new LightPool(Array.from({ length: size }, () => new THREE.PointLight()), { 0: middle, [-1]: basement });
  const lit = ({ lights }: LightPool) => lights.filter((light) => light.intensity > 0).map(({ name }) => name).sort();

  it('on a stair the nearest lights of both floors share it, and follow the player', () => {
    const p = pool(3, [spec('up_far', 30, 4), spec('up_near', 1, 4), spec('up_mid', 9, 4)],
      [spec('down_near', 1, -1), spec('down_far', 30, -1)]);
    p.show(BOTH, { x: 0, y: -2, z: 0 });
    expect(lit(p)).toEqual(['down_near', 'up_mid', 'up_near']);
    p.show(BOTH, { x: 30, y: -3, z: 0 });
    expect(lit(p)).toEqual(['down_far', 'up_far', 'up_mid']);
  });

  it('a floor with more lights than the pool has is refused', () => {
    expect(() => pool(1, [], [spec('a', 0, -1), spec('b', 1, -1)])).toThrow('Floor -1 declares 2 lights');
  });

  it('a light built as an object in the basement becomes data, and never counts there', () => {
    const scene = new THREE.Scene();
    const room = new THREE.Group();
    room.position.set(5, -4, 0);
    const lamp = new THREE.PointLight(0xfff1dc, 10, 7, 1.2);
    lamp.position.y = 2.9;
    floorGroup(scene, -1).add(room.add(lamp));
    const lighting = new LightingController(scene);
    expect(lamp.parent).toBeNull();
    expect(pointsOf(scene)).toHaveLength(LIGHT_POOL_SIZE);
    lighting.pool.show(BASEMENT);
    expect(pointsOf(scene).filter((light) => light.intensity > 0).map(row)).toEqual([[5, -1.1, 0, 0xfff1dc, 10, 7, 1.2]]);
    lighting.dispose();
  });
});

describe('which floors are in view', () => {
  const stairs: readonly StairSpec[] = [{
    id: 'made_up', top: { x: 0, z: 0 }, bottom: { x: 0, z: 6 }, via: [],
    flights: [{ minX: -1, maxX: 1, minZ: 1, maxZ: 5, axis: 'z', from: 0, to: -4 }],
  }];
  it("the player's floor, and both on a stair", () => {
    expect([...floorsInView({ x: 0, y: 0, z: 0.5 }, stairs)]).toEqual([0]);
    expect([...floorsInView({ x: 0, y: 0, z: 1.2 }, stairs)].sort()).toEqual([-1, 0]);
    expect([...floorsInView({ x: 0, y: -3.8, z: 4.8 }, stairs)].sort()).toEqual([-1, 0]);
    expect([...floorsInView({ x: 0, y: -4, z: 5.5 }, stairs)]).toEqual([-1]);
    // A jump is no change of floor.
    expect([...floorsInView({ x: 9, y: 1.1, z: 0 }, stairs)]).toEqual([0]);
  });

  it('the stairs themselves are drawn from either', () => {
    const scene = new THREE.Scene();
    const view = new FloorView({ 0: floorGroup(scene, 0), [-1]: floorGroup(scene, -1) });
    for (const floors of [MIDDLE, BASEMENT]) {
      view.show(floors);
      expect(stairsGroup(scene).visible).toBe(true);
    }
  });
});

describe('a hidden floor and rays', () => {
  /** A wall at x = 0 and a door behind it, on a hidden middle floor. */
  function hidden() {
    const scene = new THREE.Scene();
    const interactables = new InteractableManager();
    const block = (x: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3, 4), new THREE.MeshBasicMaterial());
      mesh.position.set(x, 1.5, 0);
      floorGroup(scene, 0).add(new THREE.Group().add(mesh));
      return mesh;
    };
    const wall = block(0);
    interactables.registerOccluder(wall);
    const bin = block(5);
    interactables.register('job_board', bin);
    new FloorView({ 0: floorGroup(scene, 0), [-1]: floorGroup(scene, -1) }).show(BASEMENT);
    expect(floorGroup(scene, 0).visible).toBe(false);
    scene.updateMatrixWorld(true);
    return { interactables };
  }
  const eye = (x: number) => new THREE.Vector3(x, 1.65, 0);

  it('sight and steps still stop at its walls', () => {
    const { interactables } = hidden();
    expect(interactables.hasLineOfSight(eye(-2), eye(2))).toBe(false);
    expect(interactables.canWalk({ x: -2, z: 0 }, { x: 2, z: 0 })).toBe(false);
    expect(interactables.hasLineOfSight(eye(1), eye(3))).toBe(true);
  });

  it('aim still meets what is there, and its walls still hide what is behind', () => {
    const { interactables } = hidden();
    const state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
    const aimFrom = (x: number) => {
      const camera = new THREE.PerspectiveCamera();
      camera.position.copy(eye(x));
      camera.lookAt(eye(x + 1));
      camera.updateMatrixWorld(true);
      return interactables.update(camera, state, P)?.id ?? null;
    };
    expect(aimFrom(3.5)).toBe('job_board');
    expect(aimFrom(-1)).toBeNull();
  });
});

describe('cameras on two floors', () => {
  const camera = (y: number, floor?: FloorId): SecurityCameraSpec =>
    ({ id: 'c', zone: 'lobby', x: 0, y, z: 0, yaw: 0, pitch: -0.6, ...(floor === undefined ? {} : { floor }) });
  const open = { hasLineOfSight: () => true };

  it('one sees only its own floor, even with nothing in between', () => {
    const above = new THREE.Vector3(0, 1.65, 4);
    const below = new THREE.Vector3(0, -2.35, 5);
    expect(cameraSeesPoint(camera(4.2), above, open)).toBe(true);
    expect(cameraSeesPoint(camera(4.2), below, open)).toBe(false);
    expect(cameraSeesPoint(camera(-1.1, -1), below, open)).toBe(true);
    expect(cameraSeesPoint(camera(4.2, -1), above, open)).toBe(false);
  });

  it('each hangs in its floor’s group and is taken down from there', () => {
    const scene = new THREE.Scene();
    const cameras = new SecurityCameras(scene, new InteractableManager());
    expect(floorGroup(scene, 0).getObjectByName('security_camera_0')).toBeDefined();
    cameras.dispose();
    expect(scene.getObjectByName('security_camera_0')).toBeUndefined();
  });
});
