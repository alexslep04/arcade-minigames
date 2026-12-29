import * as THREE from 'three';
import { RESTROOM_AREAS } from './areas';
import { FLOOR_IDS, floorGroup, type FloorLights, type Point } from './floorView';
import { FLOOR_Y, floorOf, type FloorId } from './floors';
import { WING_CORRIDOR_MID_Z, WING_ROOMS_MID_Z } from './staffWingLayout';
import { NORTH_ANNEX_HEIGHT, NORTH_WALL_BACK_Z, RESTROOM_ANNEX_HEIGHT } from './stallLayout';
import { VAULT_LOBBY_BOUNDS, VAULT_ROOM_BOUNDS } from './vaultLayout';

/**
 * How many point lights the scene has, whatever the player sees: as many as the middle floor
 * had before there was a basement. More would cost every material, and no floor may declare more.
 */
export const LIGHT_POOL_SIZE = 29;

/** What every PointLight becomes in an outage, in its own slot, so no light is added or removed. */
export const EMERGENCY_LIGHT_COLOR = 0xff2a1f;
export const EMERGENCY_LIGHT_SCALE = 0.12;
export const OUTAGE_HEMISPHERE = { sky: 0x3a0d0d, ground: 0x0e0406, intensity: 0.3 } as const;
/** How much of its colour or glow neon keeps in an outage. */
export const OUTAGE_NEON_SCALE = 0.2;

export const EMERGENCY_PANEL_SIZE = { w: 0.6, h: 0.05, d: 0.25 } as const;
export const EMERGENCY_PANEL_COLOR = 0xff3020;
const PANEL_BELOW_CEILING_M = 0.04;
/** Room left between a panel and the fitting or beam beside it. */
const PANEL_GAP_M = 0.005;
const ARCADE_CEILING_Y = 5.0;
const BASEMENT_CEILING_Y = FLOOR_Y[-1] + 3.2;
/** Panels where no light of its own hangs: the staff wing's corridor and the manager's office. */
export const EXTRA_EMERGENCY_PANELS = [
  { x: -24.0, z: WING_CORRIDOR_MID_Z },
  { x: -23.95, z: WING_ROOMS_MID_Z },
] as const;

/** Marks a material that an outage never dims: something on backup power, or a sign that must stay readable. */
export function keepLit(material: THREE.Material): void {
  material.userData.keepLit = true;
}

/** The ceiling of the room at a point: the basement's, a restroom annex, a room behind the north wall, the vault or its lobby, or the arcade itself. */
export function emergencyCeilingY({ x, z, floor }: { x: number; z: number; floor?: FloorId }): number {
  if (floorOf({ floor }) === -1) return BASEMENT_CEILING_Y;
  const inside = (r: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
    x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
  if (z < NORTH_WALL_BACK_Z || inside(VAULT_LOBBY_BOUNDS) || inside(VAULT_ROOM_BOUNDS)) return NORTH_ANNEX_HEIGHT;
  return RESTROOM_AREAS.some(inside) ? RESTROOM_ANNEX_HEIGHT : ARCADE_CEILING_Y;
}

/**
 * Moves a light's emergency panel along one axis, by the least that clears a ceiling
 * fitting or beam `size` across at `centre`; a light in the middle goes to the lower side.
 * All in the light's parent's coordinates.
 */
export function hangPanelClearOf(light: THREE.PointLight, axis: 'x' | 'z', centre: number, size: number): void {
  const panelSize = axis === 'x' ? EMERGENCY_PANEL_SIZE.w : EMERGENCY_PANEL_SIZE.d;
  const clear = (size + panelSize) / 2 + PANEL_GAP_M;
  const offset = light.position[axis] - centre;
  if (Math.abs(offset) >= clear) return;
  light.userData.emergencyPanelShift = new THREE.Vector3().setComponent(
    axis === 'x' ? 0 : 2, (offset > 0 ? clear : -clear) - offset);
}

/** One point light of a floor, as data, in world coordinates. */
export interface LightSpec {
  name: string;
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  distance: number;
  /** How fast it fades; 1.3 by default, as in most rooms. */
  decay?: number;
  /** Where its emergency panel hangs, clear of any fitting; right above the light by default. */
  panel?: { x: number; z: number };
}

const DEFAULT_DECAY = 1.3;

/** Adds a room's lights to its floor. Call it while the arcade is built: the LightingController reads them once. */
export function declareLights(scene: THREE.Object3D, floor: FloorId, lights: readonly LightSpec[]): void {
  const { userData } = floorGroup(scene, floor);
  userData.lights = [...declaredLights(scene, floor), ...lights];
}

function declaredLights(scene: THREE.Object3D, floor: FloorId): readonly LightSpec[] {
  return (floorGroup(scene, floor).userData.lights as readonly LightSpec[] | undefined) ?? [];
}

/** A light built as an object, as data. */
function specOf(light: THREE.PointLight): LightSpec {
  const { x, y, z } = light.getWorldPosition(new THREE.Vector3());
  const { name, intensity, distance, decay } = light;
  return { name, x, y, z, color: light.color.getHex(), intensity, distance, decay };
}

/**
 * The scene's point lights, always the same ones, standing in for those of the floor in view. A
 * light left over is at intensity 0. On a stair the nearest of both floors' share them.
 */
export class LightPool implements FloorLights {
  private inUse: readonly LightSpec[] = [];
  private shown: ReadonlySet<FloorId> | null = null;
  private powerOut = false;

  constructor(
    readonly lights: readonly THREE.PointLight[],
    private readonly declared: Readonly<Record<FloorId, readonly LightSpec[]>>,
  ) {
    for (const floor of FLOOR_IDS) {
      const { length } = declared[floor];
      if (length > lights.length) throw new Error(`Floor ${floor} declares ${length} lights; the pool has ${lights.length}`);
    }
    this.show(new Set([0]));
  }

  show(floors: ReadonlySet<FloorId>, at?: Point): void {
    const several = floors.size > 1;
    // The nearest change with every step; one floor's stay as they are.
    if (!several && floors === this.shown) return;
    this.shown = floors;
    const wanted = FLOOR_IDS.flatMap((floor) => (floors.has(floor) ? this.declared[floor] : []));
    if (several && at && wanted.length > this.lights.length) {
      const far = ({ x, y, z }: LightSpec) => Math.hypot(x - at.x, y - at.y, z - at.z);
      wanted.sort((a, b) => far(a) - far(b));
    }
    this.inUse = wanted.slice(0, this.lights.length);
    this.apply();
  }

  /** Every light in use goes to the red emergency glow, and so does every one shown until the power is back. */
  setPowerOut(out: boolean): void {
    this.powerOut = out;
    this.apply();
  }

  private apply(): void {
    this.lights.forEach((light, i) => {
      const spec = this.inUse[i];
      if (!spec) {
        light.intensity = 0;
        return;
      }
      light.name = spec.name;
      light.position.set(spec.x, spec.y, spec.z);
      light.color.setHex(this.powerOut ? EMERGENCY_LIGHT_COLOR : spec.color);
      light.intensity = spec.intensity * (this.powerOut ? EMERGENCY_LIGHT_SCALE : 1);
      light.distance = spec.distance;
      light.decay = spec.decay ?? DEFAULT_DECAY;
    });
  }
}

/** Where a light's panel hangs, turned with its room. */
function panelMatrix(light: THREE.PointLight, floor: FloorId): THREE.Matrix4 {
  light.updateWorldMatrix(true, false);
  const shift = light.userData.emergencyPanelShift as THREE.Vector3 | undefined;
  const spot = (shift?.clone() ?? new THREE.Vector3()).applyMatrix4(light.matrixWorld);
  return new THREE.Matrix4().extractRotation(light.matrixWorld).setPosition(underCeiling(spot, floor));
}

function underCeiling({ x, z }: { x: number; z: number }, floor: FloorId): THREE.Vector3 {
  return new THREE.Vector3(x, emergencyCeilingY({ x, z, floor }) - PANEL_BELOW_CEILING_M, z);
}

function isUnder(object: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let at: THREE.Object3D | null = object; at; at = at.parent) if (at === root) return true;
  return false;
}

/** The fill light of the whole building. */
interface HemisphereRecord {
  light: THREE.HemisphereLight;
  color: THREE.Color;
  groundColor: THREE.Color;
  intensity: number;
}

/**
 * Turns the building's lights off and on for a power outage, on every floor. Only uniforms and
 * the panels' `visible` flags change: the scene keeps its lights, and no shader recompiles.
 * Build it once every light is built or declared: it takes them all out of their rooms.
 */
export class LightingController {
  readonly lights: readonly THREE.Light[];
  readonly pool: LightPool;
  /** The middle floor's red ceiling panels, shown only in an outage. */
  readonly panels: THREE.InstancedMesh;
  /** Those of every floor that has any. */
  readonly allPanels: readonly THREE.InstancedMesh[];

  private readonly hemispheres: HemisphereRecord[] = [];
  private dimmedColors: { color: THREE.Color; original: THREE.Color; dimmed: THREE.Color }[] = [];
  private dimmedGlows: { material: THREE.MeshStandardMaterial; original: number; dimmed: number }[] = [];
  private powerOut = false;
  private disposed = false;

  constructor(private readonly scene: THREE.Scene) {
    const built: THREE.Light[] = [];
    scene.traverse((obj) => { if (obj instanceof THREE.Light) built.push(obj); });

    const basement = floorGroup(scene, -1);
    const lights: THREE.Light[] = [];
    const slots: THREE.PointLight[] = [];
    const declared: Record<FloorId, LightSpec[]> = { [-1]: [], 0: [] };
    const places: Record<FloorId, THREE.Matrix4[]> = { [-1]: [], 0: [] };
    for (const light of built) {
      if (light instanceof THREE.PointLight) {
        const floor: FloorId = isUnder(light, basement) ? -1 : 0;
        declared[floor].push(specOf(light));
        places[floor].push(panelMatrix(light, floor));
        // The middle floor's own lights are the pool, so its rooms keep them; another floor's are only data from here on.
        if (floor !== 0) {
          light.removeFromParent();
          continue;
        }
        slots.push(light);
      } else if (light instanceof THREE.HemisphereLight) {
        this.hemispheres.push({
          light, color: light.color.clone(), groundColor: light.groundColor.clone(), intensity: light.intensity,
        });
      }
      lights.push(light);
    }
    for (const floor of FLOOR_IDS) {
      for (const spec of declaredLights(scene, floor)) {
        declared[floor].push(spec);
        places[floor].push(new THREE.Matrix4().setPosition(underCeiling(spec.panel ?? spec, floor)));
      }
    }
    while (slots.length < LIGHT_POOL_SIZE) {
      const spare = new THREE.PointLight(0xffffff, 0);
      slots.push(spare);
      lights.push(spare);
    }
    if (slots.length > LIGHT_POOL_SIZE) throw new Error(`The middle floor has ${slots.length} lights; the pool has ${LIGHT_POOL_SIZE}`);
    // Straight in the scene, in the order they had: one in a hidden group would not count. The pool places them.
    for (const light of lights) scene.add(light);
    this.lights = lights;
    this.pool = new LightPool(slots, declared);
    for (const spot of EXTRA_EMERGENCY_PANELS) places[0].push(new THREE.Matrix4().setPosition(underCeiling(spot, 0)));

    const { w, h, d } = EMERGENCY_PANEL_SIZE;
    const geometry = new THREE.BoxGeometry(w, h, d);
    const material = new THREE.MeshBasicMaterial({ color: EMERGENCY_PANEL_COLOR });
    keepLit(material);
    const hang = (floor: FloorId): THREE.InstancedMesh => {
      const panels = new THREE.InstancedMesh(geometry, material, places[floor].length);
      panels.name = 'emergency_panels';
      places[floor].forEach((place, i) => panels.setMatrixAt(i, place));
      panels.visible = false;
      floorGroup(scene, floor).add(panels);
      return panels;
    };
    this.panels = hang(0);
    this.allPanels = places[-1].length > 0 ? [this.panels, hang(-1)] : [this.panels];
  }

  isPowerOut(): boolean {
    return this.powerOut;
  }

  /**
   * Cuts or restores the lights and the neon; a no-op when unchanged. What joins
   * the scene during an outage keeps its own brightness.
   */
  setPowerOut(out: boolean): void {
    if (out === this.powerOut) return;
    this.powerOut = out;
    for (const panels of this.allPanels) panels.visible = out;
    this.pool.setPowerOut(out);
    if (out) {
      this.dimHemispheres();
      this.dimMaterials();
    } else {
      this.restoreHemispheres();
      this.restoreMaterials();
    }
  }

  /**
   * Builds the panels' shaders while they are still hidden, so the first outage has none to wait
   * for: one for the screen and one for the security monitors' feeds. The same for a basement with
   * something in it, so the first walk down has none either. Draws nothing. Call it once the
   * renderer is set up.
   */
  warmUp(renderer: Pick<THREE.WebGLRenderer, 'compile' | 'getRenderTarget' | 'setRenderTarget'>, camera: THREE.Camera): void {
    const basement = floorGroup(this.scene, -1);
    const hidden = basement.children.length > 0 ? [this.panels, basement] : [this.panels];
    const screen = renderer.getRenderTarget();
    const feed = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(feed);
    for (const object of hidden) renderer.compile(object, camera, this.scene);
    renderer.setRenderTarget(screen);
    for (const object of hidden) renderer.compile(object, camera, this.scene);
    feed.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.panels.geometry.dispose();
    (this.panels.material as THREE.Material).dispose();
    for (const panels of this.allPanels) {
      panels.removeFromParent();
      panels.dispose();
    }
  }

  private dimHemispheres(): void {
    for (const { light } of this.hemispheres) {
      light.color.setHex(OUTAGE_HEMISPHERE.sky);
      light.groundColor.setHex(OUTAGE_HEMISPHERE.ground);
      light.intensity = OUTAGE_HEMISPHERE.intensity;
    }
  }

  private restoreHemispheres(): void {
    for (const { light, color, groundColor, intensity } of this.hemispheres) {
      light.color.copy(color);
      light.groundColor.copy(groundColor);
      light.intensity = intensity;
    }
  }

  private dimMaterials(): void {
    const seen = new Set<THREE.Material>();
    this.scene.traverse((obj) => {
      const { material } = obj as Partial<THREE.Mesh>;
      if (!material) return;
      if (Array.isArray(material)) for (const each of material) this.dim(each, seen);
      else this.dim(material, seen);
    });
  }

  private dim(material: THREE.Material, seen: Set<THREE.Material>): void {
    if (seen.has(material)) return;
    seen.add(material);
    if (material.userData.keepLit) return;
    if (material instanceof THREE.MeshBasicMaterial) {
      const { color } = material;
      const original = color.clone();
      color.multiplyScalar(OUTAGE_NEON_SCALE);
      this.dimmedColors.push({ color, original, dimmed: color.clone() });
    } else if (material instanceof THREE.MeshStandardMaterial) {
      const original = material.emissiveIntensity;
      material.emissiveIntensity *= OUTAGE_NEON_SCALE;
      this.dimmedGlows.push({ material, original, dimmed: material.emissiveIntensity });
    }
  }

  /** Anything recoloured since it was dimmed keeps its new value. */
  private restoreMaterials(): void {
    for (const { color, original, dimmed } of this.dimmedColors) if (color.equals(dimmed)) color.copy(original);
    for (const { material, original, dimmed } of this.dimmedGlows) {
      if (material.emissiveIntensity === dimmed) material.emissiveIntensity = original;
    }
    this.dimmedColors = [];
    this.dimmedGlows = [];
  }
}
