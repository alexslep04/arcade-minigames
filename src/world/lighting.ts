import * as THREE from 'three';
import { RESTROOM_AREAS } from './areas';
import { WING_CORRIDOR_MID_Z, WING_ROOMS_MID_Z } from './staffWingLayout';
import { NORTH_ANNEX_HEIGHT, NORTH_WALL_BACK_Z, RESTROOM_ANNEX_HEIGHT } from './stallLayout';
import { VAULT_LOBBY_BOUNDS, VAULT_ROOM_BOUNDS } from './vaultLayout';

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
/** Panels where no light of its own hangs: the staff wing's corridor and the manager's office. */
export const EXTRA_EMERGENCY_PANELS = [
  { x: -24.0, z: WING_CORRIDOR_MID_Z },
  { x: -23.95, z: WING_ROOMS_MID_Z },
] as const;

/** Marks a material that an outage never dims: something on backup power, or a sign that must stay readable. */
export function keepLit(material: THREE.Material): void {
  material.userData.keepLit = true;
}

/** The ceiling of the room at a point: a restroom annex, a room behind the north wall, the vault or its lobby, or the arcade itself. */
export function emergencyCeilingY({ x, z }: { x: number; z: number }): number {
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

/** Where a light's panel hangs, turned with its room. */
function panelMatrix(light: THREE.PointLight): THREE.Matrix4 {
  light.updateWorldMatrix(true, false);
  const shift = light.userData.emergencyPanelShift as THREE.Vector3 | undefined;
  const spot = (shift?.clone() ?? new THREE.Vector3()).applyMatrix4(light.matrixWorld);
  return new THREE.Matrix4().extractRotation(light.matrixWorld).setPosition(underCeiling(spot));
}

function underCeiling({ x, z }: { x: number; z: number }): THREE.Vector3 {
  return new THREE.Vector3(x, emergencyCeilingY({ x, z }) - PANEL_BELOW_CEILING_M, z);
}

interface LightRecord {
  light: THREE.Light;
  color: THREE.Color;
  groundColor: THREE.Color | null;
  intensity: number;
}

/**
 * Turns the arcade's lights off and on for a power outage. Only uniforms and one
 * `visible` flag change: the scene keeps its lights, and no shader recompiles.
 * Build it once every light is in the scene.
 */
export class LightingController {
  readonly lights: readonly THREE.Light[];
  /** The red ceiling panels, shown only in an outage. */
  readonly panels: THREE.InstancedMesh;

  private readonly records: LightRecord[] = [];
  private dimmedColors: { color: THREE.Color; original: THREE.Color; dimmed: THREE.Color }[] = [];
  private dimmedGlows: { material: THREE.MeshStandardMaterial; original: number; dimmed: number }[] = [];
  private powerOut = false;
  private disposed = false;

  constructor(private readonly scene: THREE.Scene) {
    const places: THREE.Matrix4[] = [];
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Light)) return;
      this.records.push({
        light: obj,
        color: obj.color.clone(),
        groundColor: obj instanceof THREE.HemisphereLight ? obj.groundColor.clone() : null,
        intensity: obj.intensity,
      });
      if (obj instanceof THREE.PointLight) places.push(panelMatrix(obj));
    });
    this.lights = this.records.map(({ light }) => light);
    for (const spot of EXTRA_EMERGENCY_PANELS) places.push(new THREE.Matrix4().setPosition(underCeiling(spot)));

    const { w, h, d } = EMERGENCY_PANEL_SIZE;
    const material = new THREE.MeshBasicMaterial({ color: EMERGENCY_PANEL_COLOR });
    keepLit(material);
    this.panels = new THREE.InstancedMesh(new THREE.BoxGeometry(w, h, d), material, places.length);
    this.panels.name = 'emergency_panels';
    places.forEach((place, i) => this.panels.setMatrixAt(i, place));
    this.panels.visible = false;
    scene.add(this.panels);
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
    this.panels.visible = out;
    if (out) {
      this.dimLights();
      this.dimMaterials();
    } else {
      this.restoreLights();
      this.restoreMaterials();
    }
  }

  /**
   * Builds the panels' shaders while they are still hidden, so the first outage has none to wait
   * for: one for the screen and one for the security monitors' feeds. Draws nothing. Call it once
   * the renderer is set up.
   */
  warmUp(renderer: Pick<THREE.WebGLRenderer, 'compile' | 'getRenderTarget' | 'setRenderTarget'>, camera: THREE.Camera): void {
    const screen = renderer.getRenderTarget();
    const feed = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(feed);
    renderer.compile(this.panels, camera, this.scene);
    renderer.setRenderTarget(screen);
    renderer.compile(this.panels, camera, this.scene);
    feed.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.panels.removeFromParent();
    this.panels.geometry.dispose();
    (this.panels.material as THREE.Material).dispose();
    this.panels.dispose();
  }

  private dimLights(): void {
    for (const { light, intensity } of this.records) {
      if (light instanceof THREE.HemisphereLight) {
        light.color.setHex(OUTAGE_HEMISPHERE.sky);
        light.groundColor.setHex(OUTAGE_HEMISPHERE.ground);
        light.intensity = OUTAGE_HEMISPHERE.intensity;
      } else {
        light.color.setHex(EMERGENCY_LIGHT_COLOR);
        light.intensity = intensity * EMERGENCY_LIGHT_SCALE;
      }
    }
  }

  private restoreLights(): void {
    for (const { light, color, groundColor, intensity } of this.records) {
      light.color.copy(color);
      if (groundColor) (light as THREE.HemisphereLight).groundColor.copy(groundColor);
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
