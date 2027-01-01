import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TvPortraitRenderer } from '../../src/world/arcadeTvs';
import { AREA_SPECS } from '../../src/world/doorRegistry';
import { floorGroup } from '../../src/world/floorView';
import { ALL_STAIRS, CASINO_CEILING_Y, CASINO_STAIRS } from '../../src/world/floors';
import type { InteractableManager } from '../../src/world/interactables';
import {
  EMERGENCY_LIGHT_COLOR,
  EMERGENCY_LIGHT_SCALE,
  EMERGENCY_PANEL_SIZE,
  EXTRA_EMERGENCY_PANELS,
  LightingController,
  OUTAGE_HEMISPHERE,
  OUTAGE_NEON_SCALE,
  emergencyCeilingY,
  keepLit,
} from '../../src/world/lighting';
import type { ArcadeWorld } from '../../src/world/scene';
import { buildWorld } from './buildArcade';
import { meshBounds } from './meshBounds';
import { createMock2dDocument } from './mock2d';

type Material = THREE.MeshBasicMaterial & THREE.MeshStandardMaterial;

const materialsOf = (root: THREE.Object3D): Material[] => {
  const found = new Set<Material>();
  root.traverse((obj) => {
    const { material } = obj as unknown as { material?: Material | Material[] };
    if (material) for (const each of [material].flat()) found.add(each);
  });
  return [...found];
};
const lightsOf = (root: THREE.Object3D): THREE.Light[] => {
  const found: THREE.Light[] = [];
  root.traverse((obj) => { if (obj instanceof THREE.Light) found.push(obj); });
  return found;
};
const lightValues = (lights: readonly THREE.Light[]) => lights.map((light) => ({
  color: light.color.toArray(),
  ground: light instanceof THREE.HemisphereLight ? light.groundColor.toArray() : null,
  intensity: light.intensity,
}));
const isBasic = (material: THREE.Material): boolean => material instanceof THREE.MeshBasicMaterial;
const look = (material: Material) => ({ color: material.color?.toArray(), glow: material.emissiveIntensity });

describe('the lighting controller (V4F)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let world: ArcadeWorld;
  let scene: THREE.Scene;
  let lighting: LightingController;
  let interactables: InteractableManager;

  beforeAll(async () => {
    mock = createMock2dDocument();
    ({ world, scene, interactables } = await buildWorld());
    lighting = world.getLighting();
  });
  afterAll(() => {
    mock.restore();
    vi.unstubAllGlobals();
  });

  const meshes = (name: string | RegExp): THREE.Mesh[] => {
    const found: THREE.Mesh[] = [];
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && (typeof name === 'string' ? obj.name === name : name.test(obj.name))) found.push(obj);
    });
    expect(found.length, String(name)).toBeGreaterThan(0);
    return found;
  };
  const inTheDark = (check: () => void): void => {
    world.setPowerOut(true);
    try {
      check();
    } finally {
      world.setPowerOut(false);
    }
  };

  it("registers every light in the built arcade, the staff wing's included, and no TV portrait light", () => {
    expect([...lighting.lights]).toEqual(lightsOf(scene));
    expect(lighting.lights.filter((light) => light instanceof THREE.HemisphereLight)).toHaveLength(1);
    const wing = world.getStaffWingLights().lights;
    expect(wing.length).toBeGreaterThan(0);
    for (const light of wing) expect(lighting.lights).toContain(light);
    // The portrait renderer keeps its lights in a scene of its own.
    const portrait = new TvPortraitRenderer({} as unknown as THREE.WebGLRenderer);
    const portraitLights = lightsOf(portrait.scene);
    expect(portraitLights).toHaveLength(2);
    for (const light of portraitLights) expect(lighting.lights).not.toContain(light);
    portrait.dispose();
  });

  it('power out: every PointLight turns emergency red at 12%, the hemisphere dim red; power on restores exactly', () => {
    const before = lightValues(lighting.lights);
    const materials = materialsOf(scene);
    const looks = materials.map(look);
    const places = lighting.lights.map((light) => [...light.position, (light as THREE.PointLight).distance]);
    for (let cycle = 0; cycle < 5; cycle++) {
      world.setPowerOut(true);
      expect(lighting.isPowerOut()).toBe(true);
      lighting.lights.forEach((light, i) => {
        if (light instanceof THREE.HemisphereLight) {
          expect(light.color.getHex()).toBe(OUTAGE_HEMISPHERE.sky);
          expect(light.groundColor.getHex()).toBe(OUTAGE_HEMISPHERE.ground);
          expect(light.intensity).toBe(OUTAGE_HEMISPHERE.intensity);
        } else if (before[i].intensity === 0) {
          // A spare, for the floor with the most lights and for the stairs (V7).
          expect(light.intensity).toBe(0);
        } else {
          expect(light).toBeInstanceOf(THREE.PointLight);
          expect(light.color.getHex()).toBe(EMERGENCY_LIGHT_COLOR);
          expect(light.intensity).toBe(before[i].intensity * EMERGENCY_LIGHT_SCALE);
        }
      });
      expect(lighting.lights.map((light) => [...light.position, (light as THREE.PointLight).distance])).toEqual(places);
      world.setPowerOut(false);
      expect(lighting.isPowerOut()).toBe(false);
      expect(lightValues(lighting.lights)).toEqual(before);
      expect(materials.map(look)).toEqual(looks);
    }
  });

  it('neon and emissive dim to 20%, each material once; keepLit materials do not', () => {
    const materials = materialsOf(scene);
    const before = new Map(materials.map((material) => [material, look(material)]));
    inTheDark(() => {
      for (const material of materials) {
        const { color, glow } = before.get(material)!;
        const scale = material.userData.keepLit ? 1 : OUTAGE_NEON_SCALE;
        if (isBasic(material)) {
          expect(material.color.toArray()).toEqual(color!.map((c) => c * scale));
        } else if (glow !== undefined) {
          expect(material.emissiveIntensity).toBe(glow * scale);
        }
      }
      const isDim = (material: Material): boolean => material.emissiveIntensity === undefined
        ? !new THREE.Color().fromArray(before.get(material)!.color!).equals(material.color)
        : material.emissiveIntensity !== before.get(material)!.glow;
      // The neon along the South Hall's spine, and a cabinet's accent trim.
      const spineNeon = materials.filter((m) => isBasic(m) &&
        new THREE.Color().fromArray(before.get(m)!.color!).getHex() === 0x00e5ff);
      expect(spineNeon.length).toBeGreaterThan(0);
      expect(spineNeon.every(isDim)).toBe(true);
      const accents = materialsOf(meshes('status_wrench')[0].parent!).filter((m) => m.emissive && m.emissive.getHex() !== 0);
      expect(accents.length).toBeGreaterThan(0);
      expect(accents.every(isDim)).toBe(true);
      // The wing's ceiling panels share one material: dimmed once, not twice.
      const panels = world.getStaffWingLights().panels.map((panel) => panel.material as Material);
      expect(new Set(panels).size).toBe(1);
      expect(panels[0].emissiveIntensity).toBe(before.get(panels[0])!.glow! * OUTAGE_NEON_SCALE);
    });
  });

  it('only what must stay readable or on backup power is kept lit', () => {
    const lit = [
      'tv_screen', 'tv_portrait', /^security_monitor_\d+$/, /^security_monitor_\d+_rec$/, /^security_camera_\d+_lamp$/,
      'status_sign', 'status_wrench', /^ticket_roll_mark_\d+$/, 'vending_sold_out', 'toilet_out_of_order', 'soap_empty_tag',
      'jukebox_out_of_order', 'job_board_face', 'glint', 'emergency_panels',
      // The keypad has its own battery (V5D).
      'vault_keypad_screen',
    ];
    const kept = new Set<THREE.Object3D>();
    for (const name of lit) {
      for (const mesh of meshes(name)) {
        expect((mesh.material as Material).userData.keepLit, mesh.name).toBe(true);
        kept.add(mesh);
      }
    }
    // The 50 arcade cabinets' screens; a slot machine's goes dark with the machine.
    const screens = [...new Set(meshes('status_wrench').map((wrench) => wrench.parent!))].flatMap((cabinet) =>
      cabinet.children.filter((child) => child.userData.isLiveScreen) as THREE.Mesh[]);
    expect(screens).toHaveLength(50);
    for (const screen of screens) expect((screen.material as Material).userData.keepLit).toBe(true);
    // The goods lift's four buttons: they say that it has no power.
    for (const id of ['lift_call_middle', 'lift_call_basement', 'lift_down', 'lift_up']) for (const button of meshes(id)) kept.add(button);
    // Nothing else shares a kept-lit material, but the decorative cabinets' screens.
    const strays: THREE.Mesh[] = [];
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || kept.has(obj) || screens.includes(obj)) return;
      if ([obj.material].flat().some((material) => material.userData.keepLit)) strays.push(obj);
    });
    for (const stray of strays) {
      expect((stray.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 0.72, height: 0.54 });
    }
  });

  it('emergency panels: one over each PointLight plus the corridor and the office, visible only in an outage', () => {
    const { panels } = lighting;
    const points = lighting.lights.filter((light) => light instanceof THREE.PointLight && light.intensity > 0);
    // The vault's two lamps are downstairs since V7, and leave two of the 29 spare up here.
    expect(points).toHaveLength(27);
    expect(panels.count).toBe(points.length + 2);
    expect((panels.geometry as THREE.BoxGeometry).parameters).toMatchObject(
      { width: EMERGENCY_PANEL_SIZE.w, height: EMERGENCY_PANEL_SIZE.h, depth: EMERGENCY_PANEL_SIZE.d });
    const spots = Array.from({ length: panels.count }, (_, i) => {
      const matrix = new THREE.Matrix4();
      panels.getMatrixAt(i, matrix);
      return new THREE.Vector3().setFromMatrixPosition(matrix);
    });
    // Each hangs by its light, moved aside only as far as what is in its way.
    points.forEach((light, i) => {
      const at = light.getWorldPosition(new THREE.Vector3());
      expect(Math.hypot(spots[i].x - at.x, spots[i].z - at.z)).toBeLessThan(0.6);
    });
    EXTRA_EMERGENCY_PANELS.forEach(({ x, z }, i) => {
      expect(spots[points.length + i].x).toBeCloseTo(x, 5);
      expect(spots[points.length + i].z).toBeCloseTo(z, 5);
    });
    // The basement's lamps have their own (V7).
    const matrix = new THREE.Matrix4();
    const spotsOf = (hung: THREE.InstancedMesh) => Array.from({ length: hung.count }, (_, i) => {
      hung.getMatrixAt(i, matrix);
      return new THREE.Vector3().setFromMatrixPosition(matrix);
    });
    const [, casino, below, onStairs] = lighting.allPanels.map(spotsOf);
    expect(casino).toHaveLength(5);
    for (const panel of casino) expect(panel.y).toBeCloseTo(9.96, 5);
    for (const { id, bounds } of AREA_SPECS) {
      const over = bounds[0].floor === -1 ? below : spots;
      expect(over.some(({ x, z }) => bounds.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ)), id).toBe(true);
    }
    // As have the stairs', which belong to neither floor.
    for (const { id, flights } of ALL_STAIRS) {
      expect(onStairs.some(({ x, z }) => flights.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ)), id).toBe(true);
    }
    // The casino's two stairs have one each, under their own roof, and no lamp that would take one of the pool's places.
    const inShafts = onStairs.filter(({ x, z }) => CASINO_STAIRS.some(({ shaft: { block: r } }) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ) );
    expect(inShafts.filter(({ y }) => y > 5).map(({ y }) => Number(y.toFixed(3)))).toEqual([CASINO_CEILING_Y - 0.04, CASINO_CEILING_Y - 0.04]);
    expect(panels.visible).toBe(false);
    inTheDark(() => expect(panels.visible).toBe(true));
    expect(panels.visible).toBe(false);
    // Nothing aims at them, and they block no sight, step or aim.
    const { occluders, objects } = interactables as unknown as {
      occluders: Set<THREE.Object3D>; objects: Map<string, THREE.Object3D>;
    };
    for (const registered of [...occluders, ...objects.values()]) {
      let found = false;
      registered.traverse((obj) => { found ||= obj === panels; });
      expect(found, registered.name).toBe(false);
    }
    for (let obj: THREE.Object3D | null = panels; obj; obj = obj.parent) {
      expect(obj.userData.interactableId).toBeUndefined();
    }
  });

  it('the employee room and its restroom are lit evenly, corners too', () => {
    const points = lighting.lights.filter((light): light is THREE.PointLight => light instanceof THREE.PointLight)
      .map((light) => ({ light, at: light.getWorldPosition(new THREE.Vector3()) }));
    /** What the PointLights bring to a spot of floor, as three.js works it out. */
    const lit = (x: number, z: number) => points.reduce((sum, { light: { intensity, distance, decay }, at }) => {
      const far = Math.hypot(at.x - x, at.y, at.z - z);
      return sum + intensity * far ** -decay * Math.max(0, 1 - (far / distance) ** 4) ** 2 * at.y / far;
    }, 0);
    for (const { id, bounds: [r] } of AREA_SPECS.filter((area) => ['employee_room', 'employee_restroom'].includes(area.id))) {
      const floor: number[] = [];
      for (let x = r.minX + 0.1; x < r.maxX; x += 0.4) {
        for (let z = r.minZ + 0.1; z < Math.min(r.maxZ, -23.5); z += 0.4) floor.push(lit(x, z));
      }
      expect(Math.min(...floor), id).toBeGreaterThan(1.4);
      expect(Math.max(...floor) / Math.min(...floor), id).toBeLessThan(3);
    }
  });

  it('every panel hangs just under a real ceiling, clear of everything, and is seen whole from below', () => {
    const { panels } = lighting;
    scene.updateMatrixWorld(true);
    const isShown = (obj: THREE.Object3D | null): boolean => !obj || (obj.visible && isShown(obj.parent));
    const solid: THREE.Mesh[] = [];
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj !== panels && isShown(obj) &&
        [obj.material].flat().some((m) => m.visible && m.opacity > 0)) solid.push(obj);
    });
    const boxes = solid.flatMap((mesh) => meshBounds(mesh).map(box => ({ mesh, box })));
    const up = new THREE.Vector3(0, 1, 0);
    /** Above the cabinets, island tops and stalls: only what hangs from the ceiling can be in the way. */
    const overhead = 2.4;
    const stands = [1, 2, 3].flatMap((r) => Array.from({ length: 8 }, (_, k) =>
      new THREE.Vector3(r * Math.cos(k * Math.PI / 4), 0, r * Math.sin(k * Math.PI / 4))));
    for (let i = 0; i < panels.count; i++) {
      const matrix = new THREE.Matrix4();
      panels.getMatrixAt(i, matrix);
      const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(matrix);
      const { w, h, d } = EMERGENCY_PANEL_SIZE;
      const panel = new THREE.Box3().setFromPoints([at(-w / 2, -h / 2, -d / 2), at(w / 2, h / 2, d / 2)]);
      const name = `panel ${i} at ${panel.getCenter(new THREE.Vector3()).toArray().map((n) => n.toFixed(2))}`;
      expect(boxes.flatMap(({ mesh, box }) => (box.intersectsBox(panel) ? [mesh.name || mesh.uuid] : [])), name).toEqual([]);
      const undersides: THREE.Vector3[] = [];
      for (const fx of [-0.499, -0.25, 0, 0.25, 0.499]) {
        for (const fz of [-0.499, 0, 0.499]) {
          const above = new THREE.Raycaster(at(fx * w, h / 2, fz * d), up).intersectObjects(solid, false)[0];
          expect(above?.distance, `${name}: the ceiling`).toBeLessThan(0.02);
          const under = at(fx * w, -h / 2, fz * d);
          undersides.push(under);
          const ray = new THREE.Raycaster(under.clone().setY(overhead), up, 0, under.y - overhead);
          expect(ray.intersectObjects(solid, false).map((hit) => hit.object.name || hit.object.uuid), `${name}: from below`)
            .toEqual([]);
        }
      }
      // Someone standing nearby sees all of it.
      const seenWhole = stands.some((stand) => {
        const eye = at(0, 0, 0).setY(1.65).add(stand);
        // Test where a player can stand. A batch of trim can span the whole dining area.
        return !world.getStaticFloor().blockedDisc(eye.x, eye.z, 0.22) && undersides.every((under) => {
          const way = under.clone().sub(eye);
          const far = way.length() - 1e-3;
          return new THREE.Raycaster(eye, way.normalize(), 0, far).intersectObjects(solid, false).length === 0;
        });
      });
      expect(seenWhole, `${name}: from the floor`).toBe(true);
    }
  });

  it('the ceiling follows the room', () => {
    expect(emergencyCeilingY({ x: 23, z: 0 })).toBe(4.92);
    expect(emergencyCeilingY({ x: 23, z: 0, floor: 1 })).toBe(10);
    // The hall and the corridor have a ceiling of their own again (V9).
    expect(emergencyCeilingY({ x: 0, z: 0 })).toBe(5);
    expect(emergencyCeilingY({ x: 15, z: 0 })).toBe(5);
    expect(emergencyCeilingY({ x: -9.5, z: -15 })).toBe(5);
    expect(emergencyCeilingY({ x: 32.5, z: -12.2 })).toBe(3.8);
    expect(emergencyCeilingY({ x: -1, z: 26.55 })).toBe(3.8);
    expect(emergencyCeilingY({ x: -24, z: -25.0 })).toBe(3.2);
  });

  it('warming up compiles the hidden panels for the screen and for the feeds, and changes nothing else', () => {
    let target: unknown = null;
    const compiled: { target: unknown; object: THREE.Object3D; scene: unknown; visible: boolean }[] = [];
    const renderer = {
      getRenderTarget: () => target as THREE.WebGLRenderTarget | null,
      setRenderTarget: (next: unknown) => { target = next; },
      compile: (object: THREE.Object3D, _camera: THREE.Camera, targetScene?: THREE.Scene | null) => {
        compiled.push({ target, object, scene: targetScene, visible: object.visible });
        return new Set<THREE.Material>();
      },
    };
    const before = { lights: lightValues(lighting.lights), looks: materialsOf(scene).map(look) };
    lighting.warmUp(renderer, new THREE.PerspectiveCamera());
    // The panels, and the basement and the casino, which are hidden too (V7, V9).
    expect(compiled).toHaveLength(6);
    // The screen's last, so that it is the current one.
    expect(compiled.map((c) => c.target instanceof THREE.WebGLRenderTarget)).toEqual([true, true, true, false, false, false]);
    expect(compiled.map((c) => c.object)).toEqual([1, 2].flatMap(() =>
      [lighting.panels, floorGroup(scene, -1), floorGroup(scene, 1)]));
    for (const c of compiled.filter(({ object }) => object === lighting.panels)) expect(c.visible).toBe(false);
    expect(compiled.every((c) => c.scene === scene)).toBe(true);
    expect(target).toBeNull();
    expect(lighting.panels.visible).toBe(false);
    expect({ lights: lightValues(lighting.lights), looks: materialsOf(scene).map(look) }).toEqual(before);
  });

  it('an outage recompiles nothing and traverses once per change', () => {
    const versions = () => materialsOf(scene).map((material) => material.version);
    const before = versions();
    const lightCount = lightsOf(scene).length;
    const traverse = vi.spyOn(scene, 'traverse');
    world.setPowerOut(true);
    expect(traverse).toHaveBeenCalledTimes(1);
    traverse.mockClear();
    world.setPowerOut(true);
    expect(traverse).not.toHaveBeenCalled();
    traverse.mockRestore();
    expect(versions()).toEqual(before);
    expect(lightsOf(scene)).toHaveLength(lightCount);
    world.setPowerOut(false);
    expect(versions()).toEqual(before);
    expect(lightsOf(scene)).toHaveLength(lightCount);
  });

  it('the live camera lamps and REC dots flash at full strength in the dark', () => {
    const lamp = meshes(/^security_camera_0_lamp$/)[0].material as Material;
    world.setSecurityCamerasLive(true);
    const lit = lamp.color.getHex();
    world.setSecurityCamerasLive(false);
    inTheDark(() => {
      world.setSecurityCamerasLive(true);
      expect(lamp.color.getHex()).toBe(lit);
      world.setSecurityCamerasLive(false);
    });
  });

  it('a jukebox that breaks or is mended in the dark has the right lights once the power is back', () => {
    const jukebox = scene.getObjectByName('lounge_jukebox')!;
    const glow = () => materialsOf(jukebox).filter(isBasic).map((m) => m.color.getHex());
    const working = glow();
    world.setJukeboxBroken(true);
    const broken = glow();
    expect(broken).not.toEqual(working);
    inTheDark(() => world.setJukeboxBroken(false));
    expect(glow()).toEqual(working);
    inTheDark(() => world.setJukeboxBroken(true));
    expect(glow()).toEqual(broken);
    world.setJukeboxBroken(false);
    expect(glow()).toEqual(working);
  });

  it('a jukebox mended in the dark stays dark until the power is back, whichever of the two is set first', () => {
    const jukebox = scene.getObjectByName('lounge_jukebox')!;
    const lights = () => materialsOf(jukebox).filter((m) => isBasic(m) && !m.userData.keepLit).map((m) => m.color.getHex());
    const plate = meshes('jukebox_out_of_order')[0];
    const working = lights();
    for (const lightsFirst of [true, false]) {
      world.setJukeboxBroken(true, false);
      world.setPowerOut(true);
      world.setJukeboxBroken(true, true);
      const broken = lights();
      for (let i = 0; i < 3; i++) world.setJukeboxBroken(false, true);
      expect(plate.visible).toBe(false);
      expect(lights()).toEqual(broken);
      if (lightsFirst) world.setPowerOut(false);
      world.setJukeboxBroken(false, false);
      world.setPowerOut(false);
      expect(lights()).toEqual(working);
    }
    // One that worked when the power went only dims, like the rest of the neon.
    world.setPowerOut(true);
    const dimmed = lights();
    world.setJukeboxBroken(false, true);
    expect(lights()).toEqual(dimmed);
    world.setPowerOut(false);
    world.setJukeboxBroken(false, false);
    expect(lights()).toEqual(working);
  });

  it('is disposed with the world, even in the dark', async () => {
    const other = await buildWorld();
    const own = other.world.getLighting();
    const freed = vi.fn();
    own.panels.geometry.addEventListener('dispose', freed);
    (own.panels.material as THREE.Material).addEventListener('dispose', freed);
    other.world.setPowerOut(true);
    other.world.dispose();
    expect(freed).toHaveBeenCalledTimes(2);
    expect(() => other.world.setPowerOut(false)).not.toThrow();
  });
});

describe('the lighting controller on a small scene', () => {
  const neonScene = (...materials: (THREE.Material | THREE.Material[])[]) => {
    const scene = new THREE.Scene();
    for (const material of materials) scene.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
    return { scene, lighting: new LightingController(scene) };
  };

  it('a material changed while dark keeps its new value when the power returns', () => {
    const neon = new THREE.MeshBasicMaterial({ color: 0xff2a9d });
    const other = new THREE.MeshBasicMaterial({ color: 0xff2a9d });
    const glow = new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 1.4 });
    const { lighting } = neonScene(neon, other, glow);
    lighting.setPowerOut(true);
    neon.color.setHex(0x00ff00);
    glow.emissiveIntensity = 0.7;
    lighting.setPowerOut(false);
    expect(neon.color.getHex()).toBe(0x00ff00);
    expect(glow.emissiveIntensity).toBe(0.7);
    expect(other.color.getHex()).toBe(0xff2a9d);
  });

  it('a shared or listed material dims once, and a kept one stays lit wherever it is used', () => {
    const shared = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const kept = new THREE.MeshBasicMaterial({ color: 0xffffff });
    keepLit(kept);
    const { lighting } = neonScene(shared, [shared, kept, shared], kept);
    lighting.setPowerOut(true);
    expect(shared.color.r).toBe(OUTAGE_NEON_SCALE);
    expect(kept.color.r).toBe(1);
    lighting.setPowerOut(false);
    expect(shared.color.r).toBe(1);
  });

  it('what joins in the dark keeps its brightness, and what leaves is restored without error', () => {
    const leaving = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const { scene, lighting } = neonScene(leaving);
    lighting.setPowerOut(true);
    scene.children.find((child) => child instanceof THREE.Mesh && child.material === leaving)!.removeFromParent();
    leaving.dispose();
    const joining = new THREE.MeshBasicMaterial({ color: 0xffffff });
    scene.add(new THREE.Mesh(new THREE.BufferGeometry(), joining));
    lighting.setPowerOut(false);
    expect(leaving.color.r).toBe(1);
    expect(joining.color.r).toBe(1);
    lighting.setPowerOut(true);
    expect(joining.color.r).toBe(OUTAGE_NEON_SCALE);
  });

  it('dispose frees the panel geometry and material once', () => {
    const { scene, lighting } = neonScene();
    const { panels } = lighting;
    const geometry = vi.fn();
    const material = vi.fn();
    panels.geometry.addEventListener('dispose', geometry);
    (panels.material as THREE.Material).addEventListener('dispose', material);
    lighting.dispose();
    lighting.dispose();
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(material).toHaveBeenCalledTimes(1);
    expect(scene.children).not.toContain(panels);
  });
});
