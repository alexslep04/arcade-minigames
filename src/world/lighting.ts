import * as THREE from 'three';

/** What every PointLight becomes in an outage, in its own slot, so no light is added or removed. */
export const EMERGENCY_LIGHT_COLOR = 0xff2a1f;
export const EMERGENCY_LIGHT_SCALE = 0.12;
export const OUTAGE_HEMISPHERE = { sky: 0x3a0d0d, ground: 0x0e0406, intensity: 0.3 } as const;
/** How much of its colour or glow neon keeps in an outage. */
export const OUTAGE_NEON_SCALE = 0.2;

export const EMERGENCY_PANEL_SIZE = { w: 0.6, h: 0.05, d: 0.25 } as const;
export const EMERGENCY_PANEL_COLOR = 0xff3020;
const PANEL_BELOW_CEILING_M = 0.03;
/** Panels where no light of its own hangs: the staff wing's corridor and the manager's office. */
export const EXTRA_EMERGENCY_PANELS = [
  { x: -24.0, y: 3.17, z: -24.5 },
  { x: -23.95, y: 3.17, z: -27.5 },
] as const;

/** Marks a material that an outage never dims: something on backup power, or a sign that must stay readable. */
export function keepLit(material: THREE.Material): void {
  material.userData.keepLit = true;
}

/** The ceiling over a light hung at `lightY`. */
export function emergencyCeilingY(lightY: number): number {
  if (lightY > 3.8) return 5.0;
  return lightY > 3.2 ? 3.8 : 3.2;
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
    const spots: THREE.Vector3[] = [];
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Light)) return;
      this.records.push({
        light: obj,
        color: obj.color.clone(),
        groundColor: obj instanceof THREE.HemisphereLight ? obj.groundColor.clone() : null,
        intensity: obj.intensity,
      });
      if (!(obj instanceof THREE.PointLight)) return;
      const spot = obj.getWorldPosition(new THREE.Vector3());
      spots.push(spot.setY(emergencyCeilingY(spot.y) - PANEL_BELOW_CEILING_M));
    });
    this.lights = this.records.map(({ light }) => light);
    for (const { x, y, z } of EXTRA_EMERGENCY_PANELS) spots.push(new THREE.Vector3(x, y, z));

    const { w, h, d } = EMERGENCY_PANEL_SIZE;
    const material = new THREE.MeshBasicMaterial({ color: EMERGENCY_PANEL_COLOR });
    keepLit(material);
    this.panels = new THREE.InstancedMesh(new THREE.BoxGeometry(w, h, d), material, spots.length);
    this.panels.name = 'emergency_panels';
    const matrix = new THREE.Matrix4();
    spots.forEach((spot, i) => this.panels.setMatrixAt(i, matrix.setPosition(spot)));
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
