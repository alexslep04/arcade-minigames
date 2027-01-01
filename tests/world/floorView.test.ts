import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { FloorView, floorGroup, floorsInView, moveToFloor, stairsGroup, viewpoint } from '../../src/world/floorView';
import { CASINO_STAIRS, groundY, stairLine, type FloorId, type StairSpec } from '../../src/world/floors';
import { InteractableManager } from '../../src/world/interactables';
import {
  EMERGENCY_LIGHT_COLOR,
  EMERGENCY_LIGHT_SCALE,
  LIGHT_POOL_SIZE,
  LightPool,
  LightingController,
  OUTAGE_NEON_SCALE,
  declareLights,
  declareStairLights,
  type LightSpec,
  type StairLights,
} from '../../src/world/lighting';
import type { ArcadeWorld } from '../../src/world/scene';
import { SecurityCameras, SecurityMonitors, cameraSeesPoint, type SecurityCameraSpec } from '../../src/world/securityCameras';
import { buildWorld } from './buildArcade';
import { createMock2dDocument } from './mock2d';

// This file makes up a basement of its own; the real one is in basement.test.ts.
vi.mock('../../src/world/basement', () => ({ buildBasement: () => {} }));

const MIDDLE: ReadonlySet<FloorId> = new Set([0]);
const BASEMENT: ReadonlySet<FloorId> = new Set([-1]);
const BOTH: ReadonlySet<FloorId> = new Set([0, -1]);

/** The point lights as they were before there were floors (V6): x, y, z, colour, intensity, distance, decay. */
const V6_LIGHTS = [
  [-34.55, 3.45, -13, 0xfff1dc, 14, 14, 1.25],
  [-34.55, 3.45, -8, 0xfff1dc, 14, 14, 1.25],
  [-1, 3.45, 26.55, 0xfff1dc, 22, 15, 1.25],
  [32.5, 3.45, -12.2, 0xfff1dc, 14, 10, 1.25],
  [34.05, 2.9, -2.2, 0xfff1dc, 16, 8, 1.3], // the vault's
  [30.57, 2.9, -2, 0xfff1dc, 10, 7, 1.3], // and its lobby's
  [-6.35, 2.9, -25.4, 0xfff1dc, 10, 7, 1.3],
  [-13.24, 2.9, -25.6, 0xfff1dc, 14, 9.5, 1.3],
  [15, 4.4, -19, 0xdfe8ff, 9, 6, 1.3],
  [-21, 2.9, -27.4, 0xfff1dc, 10, 8, 1.3],
  [-28.4, 2.9, -25.7, 0xfff1dc, 10, 7, 1.3], // V7: from the old electrical room into the hallway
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
/** Those still up here: the vault went downstairs, and its lobby is gone (V7). */
const UPSTAIRS = V6_LIGHTS.filter(([x, , z]) => !(x > 30 && z > -3 && z < 0));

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
const litRows = (scene: THREE.Object3D) => sorted(pointsOf(scene).filter((light) => light.intensity > 0).map(row));

/** Three's getDistanceAttenuation, and what reaches a surface square to the light, by colour. */
const lightAt = (lights: readonly THREE.PointLight[], at: THREE.Vector3): number[] => {
  const sum = [0, 0, 0];
  for (const { color, intensity, distance, decay, position } of lights) {
    const far = position.distanceTo(at);
    const falloff = intensity / Math.max(far ** decay, 0.01) *
      THREE.MathUtils.clamp(1 - (far / distance) ** 4, 0, 1) ** 2;
    color.toArray().forEach((c, i) => { sum[i] += c * falloff; });
  }
  return sum;
};
/** The middle floor's lights as data: V6's fill the whole pool. */
const specsOf = (rows: readonly (readonly number[])[]) => rows.map(([x, y, z, color, intensity, distance, decay], i): LightSpec =>
  ({ name: `up_${i}`, x, y, z, color, intensity, distance, decay }));
const V6_SPECS = specsOf(V6_LIGHTS);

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
  let interactables: InteractableManager;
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
      // The vault brings its own lamp along (V7).
      s.getObjectByName('vault_light')!.removeFromParent();
      neon = new THREE.MeshBasicMaterial({ color: 0xffffff });
      floorGroup(s, -1).add(new THREE.Mesh(new THREE.BoxGeometry(), neon));
      declareLights(s, -1, CELLAR.slice(0, 1));
      declareLights(s, -1, CELLAR.slice(1));
    });
    const built = await buildWorld();
    patched.mockRestore();
    ({ world, scene, interactables } = built);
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
    expect(litRows(scene)).toEqual(sorted(UPSTAIRS));
    // And again after a walk downstairs.
    view.show(BASEMENT);
    view.show(BOTH, { x: 0, y: -2, z: 0 });
    view.show(MIDDLE);
    expect(litRows(scene)).toEqual(sorted(UPSTAIRS));
    expect(countedLights(scene).filter((light) => light instanceof THREE.HemisphereLight)).toHaveLength(1);
  });

  it('the light count is the same on each floor and on the stairs', () => {
    // Two are spare since the vault and its lobby went downstairs.
    expect(LIGHT_POOL_SIZE).toBe(UPSTAIRS.length + 2);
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

  describe('near the stairs the rooms in view stay as bright as they were', () => {
    type Rect = readonly [minX: number, maxX: number, minZ: number, maxZ: number];
    /** The four ways down with their own lamps, as built. */
    const stairLights = () => stairsGroup(scene).userData.lights as StairLights[];
    const AREAS: Readonly<Record<string, Rect>> = {
      lobby: [-14.5, 12.5, -22.5, -13.5], hall: [-14.5, 12.5, -12.5, 14.5], south_lounge: [-14.5, 12.5, 15.5, 22.5],
      west_wing: [-30.5, -15.5, -22.5, 1.5], token_tap: [-30.5, -15.5, 2.5, 22.5], corridor: [13.5, 16.5, -2.5, 2.5],
      casino: [17.5, 28.5, -16.5, 16.5], staff_hallway: [-30, -19, -26.2, -24.2],
    };
    /** `seen` is in view through the arch, past what the occluders cover. */
    const VIEWS: readonly [from: string, x: number, z: number, area: string, seen?: string][] = [
      ['the South lounge', 9, 19, 'south_lounge', 'lobby'], ["the hall's East side", 10, 8, 'hall'],
      ['the staff hallway', -28, -25.4, 'staff_hallway'], ['the casino, near the East stairs', 25, -2, 'casino'],
    ];
    const spots = ([minX, maxX, minZ, maxZ]: Rect): THREE.Vector3[] => {
      const found: THREE.Vector3[] = [];
      for (let x = minX; x <= maxX; x += 1.5) for (let z = minZ; z <= maxZ; z += 1.5) found.push(new THREE.Vector3(x, 1, z));
      return found;
    };
    /** From the middle floor's own lights: a stair's lamps must not make up for what is missing. */
    const lightOf = (p: LightPool, area: string) => {
      const own = p.lights.filter(({ name }) => name.startsWith('up_'));
      return spots(AREAS[area]).reduce((sum, at) => sum + lightAt(own, at).reduce((a, c) => a + c), 0);
    };

    const makePool = () =>
      new LightPool(Array.from({ length: LIGHT_POOL_SIZE }, () => new THREE.PointLight()), { 0: specsOf(UPSTAIRS), [-1]: [], 1: [] }, stairLights());

    it.each(VIEWS)('from %s', (_from, x, z, own, seen) => {
      const p = makePool();
      const today = Object.fromEntries(Object.keys(AREAS).map((area) => [area, lightOf(p, area)]));
      const eye = new THREE.Vector3(x, 1.65, z);
      const inView = Object.keys(AREAS).filter((area) => area === own || area === seen || spots(AREAS[area]).some((at) =>
        [1, 2.5, 4].some((y) => interactables.hasLineOfSight(eye, at.clone().setY(y)))));
      p.show(MIDDLE, { x, y: 0, z });
      // The stairs near by do take their lamps' places.
      expect(p.lights.some(({ name }) => /^(west|south|east|fire)_/.test(name))).toBe(true);
      const kept = Object.fromEntries(inView.map((area) => [area, lightOf(p, area) / today[area]]));
      for (const area of inView) {
        // R23: the third lamp on the East stairs takes one more light from the far West wing. Without it those lights go out in one flick on the steps.
        const fromEastStairs = x === 25 && z === -2;
        const least = area === own ? 0.95 : fromEastStairs && area === 'west_wing' ? 0.86 : 0.9;
        expect(kept[area], JSON.stringify(kept)).toBeGreaterThanOrEqual(least);
      }
    });

    it('and walking past the stairs changes no place by more than 1% of full light in a 5 cm step, or 5% beyond 40 m', () => {
      const places = Object.values(AREAS).flatMap(spots);
      const full = Math.max(...places.flatMap((at) => lightAt(makePool().lights, at)));
      for (const corners of [
        [[9, 22], [9, 19], [11.3, 13], [10, 0], [23, 0], [27.6, -2], [20, 8], [26, 15]], [[-20, -25.4], [-29, -25.4]], [[-27.5, -10], [-28, -22.5]],
      ]) {
        const p = makePool();
        let before: number[][] | null = null;
        for (let i = 1; i < corners.length; i++) {
          const [[x0, z0], [x1, z1]] = [corners[i - 1], corners[i]];
          const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.05);
          for (let k = 0; k <= steps; k++) {
            const at = { x: x0 + ((x1 - x0) * k) / steps, y: 0, z: z0 + ((z1 - z0) * k) / steps };
            p.show(MIDDLE, at);
            const now = places.map((place) => lightAt(p.lights, place));
            if (before) {
              const was = before;
              const over = places.filter((place, j) => {
                const change = Math.max(...now[j].map((c, m) => Math.abs(c - was[j][m]))) / full;
                return change > (Math.hypot(place.x - at.x, place.z - at.z) < 40 ? 0.01 : 0.05);
              });
              expect(over, `at ${at.x.toFixed(2)}, ${at.z.toFixed(2)}`).toEqual([]);
            }
            before = now;
          }
        }
      }
    });
  });

  it('each storey has its own group, and only the lights stay in the scene itself', () => {
    const others = scene.children.filter((child) => !(child instanceof THREE.Light)).map(({ name }) => name).sort();
    expect(others).toEqual(['floor_-1', 'floor_0', 'floor_1', 'stairs_between_floors']);
    expect(world.getFloorGroup(0).children.length).toBeGreaterThan(500);
    expect(world.getFloorGroup(0).children.filter(({ name }) => name.startsWith('ticket_roll_mark_'))).toHaveLength(48);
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
    expect(allPanels.map((panels) => panels.parent)).toEqual([floorGroup(scene, 0), floorGroup(scene, 1), basement(), stairsGroup(scene)]);
    expect(allPanels[2].count).toBe(CELLAR.length);
    // Under the basement's ceiling, the second moved aside as it says.
    const matrix = new THREE.Matrix4();
    allPanels[2].getMatrixAt(1, matrix);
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
    expect(litRows(scene)).toEqual(sorted(UPSTAIRS));

    // And the other way round: cut downstairs, over once he is up.
    view.show(BASEMENT);
    world.setPowerOut(true);
    view.show(MIDDLE);
    expect(pointsOf(scene).filter((light) => light.intensity > 0).every((light) => light.color.getHex() === EMERGENCY_LIGHT_COLOR)).toBe(true);
    world.setPowerOut(false);
    expect(litRows(scene)).toEqual(sorted(UPSTAIRS));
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
      expect(sorted(drawn[1].lights.filter((r) => r[4] > 0))).toEqual(sorted(UPSTAIRS));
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
    // Nor has the first walk up to the casino.
    expect(compiled.filter((object) => object === floorGroup(scene, 1))).toHaveLength(2);
  });
});

describe('the light pool', () => {
  const pool = (size: number, middle: LightSpec[], basement: LightSpec[]) =>
    new LightPool(Array.from({ length: size }, () => new THREE.PointLight()), { 0: middle, [-1]: basement, 1: [] });
  const lit = ({ lights }: LightPool) => lights.filter((light) => light.intensity > 0).map(({ name }) => name).sort();

  it('on a stair the nearest lights of both floors share it, and follow the player', () => {
    const p = pool(3, [spec('up_far', 30, 4), spec('up_near', 1, 4), spec('up_mid', 9, 4)],
      [spec('down_near', 1, -1), spec('down_far', 30, -1)]);
    p.show(BOTH, { x: 0, y: -2, z: 0 });
    expect(lit(p)).toEqual(['down_near', 'up_mid', 'up_near']);
    // Lower down, what is upstairs counts as farther off.
    p.show(BOTH, { x: 30, y: -3, z: 0 });
    expect(lit(p)).toEqual(['down_far', 'down_near', 'up_far']);
  });

  it('one floor shown inside another goes back to that one', () => {
    const scene = new THREE.Scene();
    const groups = { 0: floorGroup(scene, 0), [-1]: floorGroup(scene, -1), 1: floorGroup(scene, 1) };
    const view = new FloorView(groups);
    const now = () => [groups[0].visible, groups[-1].visible];
    view.show(BOTH);
    view.around(-1, () => {
      view.around(0, () => expect(now()).toEqual([true, false]));
      expect(now()).toEqual([false, true]);
    });
    expect(now()).toEqual([true, true]);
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

describe('the light on the way down', () => {
  /** Two flights and a landing by the West stairs' place, 0.05 m a step. */
  const stair: StairSpec = {
    id: 'made_up', top: { x: -28, z: -26 }, bottom: { x: -26, z: -26 }, via: [{ x: -27, z: -31 }],
    flights: [
      { minX: -29, maxX: -27, minZ: -30, maxZ: -26, axis: 'z', from: -2, to: 0 },
      { minX: -29, maxX: -25, minZ: -32, maxZ: -30, axis: 'x', from: -2, to: -2 },
      { minX: -27, maxX: -25, minZ: -30, maxZ: -26, axis: 'z', from: -2, to: -4 },
    ],
  };
  const middle = V6_SPECS;
  const basement = Array.from({ length: 15 }, (_, i): LightSpec => ({
    name: `down_${i}`, x: -26 + 9 * (i % 5), y: -1.1, z: -24 + 14 * Math.floor(i / 5), color: 0xfff1dc, intensity: 12, distance: 12,
  }));
  const lamps: LightSpec[] = [
    { name: 'stair_top', x: -28, y: 2.6, z: -28, color: 0xfff1dc, intensity: 8, distance: 7 },
    { name: 'stair_landing', x: -27, y: 1, z: -31, color: 0xfff1dc, intensity: 8, distance: 7 },
  ];
  const STEP_M = 0.05;
  /** From well before the stair's top to well past its bottom, and the feet's height all the way. */
  const way = (() => {
    const corners = [[-28, -10], [-28, -31], [-26, -31], [-26, -10]];
    const feet: { x: number; y: number; z: number }[] = [];
    let below = false;
    for (let i = 1; i < corners.length; i++) {
      const [[x0, z0], [x1, z1]] = [corners[i - 1], corners[i]];
      const steps = Math.round(Math.hypot(x1 - x0, z1 - z0) / STEP_M);
      if (i === 3) below = true;
      for (let k = 0; k <= steps; k++) {
        const [x, z] = [x0 + ((x1 - x0) * k) / steps, z0 + ((z1 - z0) * k) / steps];
        feet.push({ x, y: groundY({ x, z, floor: below ? -1 : 0 }, [stair]), z });
      }
    }
    return feet;
  })();
  /** Points on both floors: a grid over the building, and the stairs themselves. */
  const points = [
    ...[0, -4].flatMap((y) => [-34, -28, -26, -20, -10, 0, 10, 23, 32].flatMap((x) =>
      [-31, -28, -25, -18, -6, 2, 12, 20].map((z) => new THREE.Vector3(x, y + 1, z)))),
    new THREE.Vector3(-28, -0.5, -28), new THREE.Vector3(-27, -1.5, -31), new THREE.Vector3(-26, -2.5, -28),
  ];
  /** Another stair, passed on the way but never walked on. */
  const other: StairLights = {
    stair: { ...stair, id: 'other', flights: [{ minX: -20, maxX: -18, minZ: -24, maxZ: -18, axis: 'z', from: 0, to: -4 }] },
    lights: [{ name: 'other_lamp', x: -19, y: 0, z: -21, color: 0xfff1dc, intensity: 8, distance: 7 }],
  };
  const makePool = (...others: StairLights[]) => new LightPool(Array.from({ length: LIGHT_POOL_SIZE }, () => new THREE.PointLight()),
    { 0: middle, [-1]: basement, 1: [] }, [...others, { stair, lights: lamps }]);
  const stand = (p: LightPool, feet: { x: number; y: number; z: number }) =>
    p.show(floorsInView(feet, [stair]), viewpoint(feet, [stair]));
  /** The brightest any of the points ever is, to measure a change against. */
  const FULL = Math.max(...points.flatMap((at) => {
    const all = [...middle, ...basement].map((s) => {
      const light = new THREE.PointLight(s.color, s.intensity, s.distance, s.decay ?? 1.3);
      light.position.set(s.x, s.y, s.z);
      return light;
    });
    return lightAt(all, at);
  }));
  /**
   * The most the light may change in a 5 cm step: within 40 m of the stair, and beyond, where the
   * lamps that make room for the other floor's are. Measured against the brightest spot of all
   * (`FULL`), not the place's own light, so a dim place changes by more of its own than this says.
   */
  const MOST = { near: 0.025, far: 0.06 };
  const isNear = ({ x, z }: { x: number; z: number }) => Math.hypot(x + 27, z + 29) < 40;

  it('never jumps: in a 5 cm step no point changes by more than 2.5% of full light, or 6% beyond 40 m, down or up', () => {
    for (const others of [[], [other]]) {
      for (const walk of [way, [...way].reverse()]) {
        const p = makePool(...others);
        let before: number[][] | null = null;
        const worst = { near: { change: 0, where: '' }, far: { change: 0, where: '' } };
        for (const feet of walk) {
          stand(p, feet);
          const now = points.map((at) => lightAt(p.lights, at));
          before?.forEach((was, i) => was.forEach((c, k) => {
            const change = Math.abs(now[i][k] - c) / FULL;
            const range = isNear(points[i]) ? 'near' : 'far';
            if (change > worst[range].change) {
              worst[range] = { change, where: `${points[i].toArray()}, feet at ${[feet.x, feet.y, feet.z].map((n) => n.toFixed(2))}` };
            }
          }));
          before = now;
        }
        expect(worst.near.change, worst.near.where).toBeLessThan(MOST.near);
        expect(worst.far.change, worst.far.where).toBeLessThan(MOST.far);
      }
    }
  });

  it('each end of the way has its own floor alone, at full strength', () => {
    const p = makePool();
    const lit = () => p.lights.filter((light) => light.intensity > 0).map(({ name, intensity }) => `${name} ${intensity}`).sort();
    const all = (specs: readonly LightSpec[]) => specs.map(({ name, intensity }) => `${name} ${intensity}`).sort();
    stand(p, way[0]);
    expect(lit()).toEqual(all(middle));
    stand(p, way[way.length - 1]);
    expect(lit()).toEqual(all(basement));
  });

  it("the stair's own lamps are fully lit everywhere on it and at its doors, and nowhere far off", () => {
    const p = makePool();
    const lampsLit = () => lamps.map(({ name }) => p.lights.find((light) => light.name === name && light.intensity > 0)?.intensity);
    for (const [x, y, z] of [[-28, 0, -24], [-28, -0.5, -27], [-27, -2, -31], [-26, -3.5, -27], [-26, -4, -24]]) {
      stand(p, { x, y, z });
      expect(lampsLit(), `${[x, y, z]}`).toEqual([8, 8]);
    }
    stand(p, { x: -28, y: 0, z: -10 });
    expect(lampsLit()).toEqual([undefined, undefined]);
  });

  it('a jump at the edge changes no light', () => {
    const p = makePool();
    const values = () => p.lights.map(({ name, intensity }) => `${name} ${intensity}`);
    stand(p, { x: -26, y: -4, z: -26 });
    const before = values();
    stand(p, { x: -26, y: -3, z: -26 });
    expect(values()).toEqual(before);
  });

  it('standing still touches no light, and two floors need to know where the player is', () => {
    const p = makePool();
    stand(p, { x: -28, y: -1, z: -28 });
    const set = vi.spyOn(p.lights[0].position, 'set');
    stand(p, { x: -28, y: -1, z: -28 });
    expect(set).not.toHaveBeenCalled();
    stand(p, { x: -28, y: 0, z: 0 });
    set.mockClear();
    // Nor does walking about one floor, away from the stairs.
    stand(p, { x: 0, y: 0, z: 0 });
    expect(set).not.toHaveBeenCalled();
    expect(() => p.show(BOTH)).toThrow('where the player is');
  });

  it('in the scene they are data on the stairs, with panels that come on in an outage, and never a light of their own', () => {
    const scene = new THREE.Scene();
    declareStairLights(scene, stair, lamps);
    const lighting = new LightingController(scene);
    expect(pointsOf(scene)).toHaveLength(LIGHT_POOL_SIZE);
    const panels = lighting.allPanels.find((each) => each.parent === stairsGroup(scene))!;
    expect(panels.count).toBe(lamps.length);
    lighting.setPowerOut(true);
    expect(panels.visible).toBe(true);
    stand(lighting.pool, { x: -27, y: -2, z: -31 });
    expect(pointsOf(scene).filter((light) => light.intensity > 0).map(({ intensity }) => intensity))
      .toEqual([8 * EMERGENCY_LIGHT_SCALE, 8 * EMERGENCY_LIGHT_SCALE]);
    lighting.dispose();
    stairsGroup(scene).add(new THREE.PointLight());
    expect(() => new LightingController(scene)).toThrow('declareStairLights');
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

  it('a floor shown is that floor alone, the casino and the arcade too, wherever it is seen from', () => {
    const scene = new THREE.Scene();
    const groups = { 0: floorGroup(scene, 0), [-1]: floorGroup(scene, -1), 1: floorGroup(scene, 1) };
    const view = new FloorView(groups);
    const shown = () => ([-1, 0, 1] as const).filter((floor) => groups[floor].visible);
    for (const floor of [0, 1, -1] as const) {
      for (const at of [undefined, { x: 0, y: 0, z: 0 }, { x: 15, y: 5, z: 12 }, { x: 23, y: 5, z: 0 }]) {
        view.show(new Set([floor]), at);
        expect(shown()).toEqual([floor]);
        view.around(1, () => expect(shown()).toEqual([1]), at);
        view.around(0, () => expect(shown()).toEqual([0]), at);
      }
    }
    view.show(new Set([0, 1]), { x: 15, y: 2, z: 8 });
    expect(shown()).toEqual([0, 1]);
  });

  it('somebody on the turn at the head of a casino stair is drawn from below too', () => {
    const scene = new THREE.Scene();
    const figure = new THREE.Group();
    floorGroup(scene, 1).add(figure);
    for (const { via: [turn], top } of CASINO_STAIRS) {
      moveToFloor(figure, turn);
      expect(figure.parent).toBe(stairsGroup(scene));
      moveToFloor(figure, top);
      expect(figure.parent).toBe(floorGroup(scene, 1));
    }
  });

  it('no light jumps on the way to the casino and back', () => {
    const specs = { 0: V6_SPECS, [-1]: [], 1: [-13.5, -4.5, 5.5, 15.5].map((z, i) => ({ ...spec(`casino_${i}`, 23, 9.2, z), intensity: 18, distance: 24 })) };
    const places = [[0, 1, 0], [15, 1, 0], [23, 1, 0], [15, 4, 8], [15, 6, 12], [20, 6, 12], [23, 6, 0]].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    for (const stair of CASINO_STAIRS) {
      const pool = new LightPool(Array.from({ length: LIGHT_POOL_SIZE }, () => new THREE.PointLight()), specs);
      const line = [...stairLine(stair)].reverse();
      let before: number[] | null = null;
      for (let i = 1; i < line.length; i++) for (let k = 0; k <= 100; k++) {
        const p = { x: line[i - 1].x + ((line[i].x - line[i - 1].x) * k) / 100, z: line[i - 1].z + ((line[i].z - line[i - 1].z) * k) / 100 };
        const feet = { ...p, y: groundY({ ...p, floor: Math.abs(p.z) > 11.5 || p.x > 16 ? 1 : 0 }) };
        pool.show(floorsInView(feet), viewpoint(feet));
        const now = places.map((place) => lightAt(pool.lights, place).reduce((a, c) => a + c));
        const was = before ?? now;
        now.forEach((light, j) => expect(Math.abs(light - was[j]), `${JSON.stringify(feet)} at ${places[j].toArray()}`).toBeLessThan(0.5));
        before = now;
      }
    }
  });

  it('the stairs themselves are drawn from either', () => {
    const scene = new THREE.Scene();
    const view = new FloorView({ 0: floorGroup(scene, 0), [-1]: floorGroup(scene, -1), 1: floorGroup(scene, 1) });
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
    new FloorView({ 0: floorGroup(scene, 0), [-1]: floorGroup(scene, -1), 1: floorGroup(scene, 1) }).show(BASEMENT);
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
