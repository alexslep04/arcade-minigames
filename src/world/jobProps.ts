/** Spill decals, Token Tap glasses and the return tray. All collider-free. */
import * as THREE from 'three';
import type { ShiftJobsState } from '../sim/types';
import type { InteractableId, InteractableManager } from './interactables';
import { GLASSES_RETURN, GLASSES_SETS, SPILL_SPOTS, type SpillArea } from './jobSpots';

/** Height of the floor overlay drawn in each spill area (bar boards, restroom tiles). */
const FLOOR_OVERLAY_Y: Record<SpillArea, number> = { bar: 0.007, restrooms: 0.008, snack: 0 };
const DECAL_LIFT_M = 0.002;
const SPILL_RADIUS_M = 0.42;
const GLASS_HEIGHT_M = 0.12;

interface Prop {
  id: InteractableId;
  object: THREE.Object3D;
}

/**
 * Every candidate prop is built once from shared geometries and materials;
 * `sync` only shows and registers the ones the open jobs call for. Hidden props
 * are unregistered, because the interaction raycast ignores visibility.
 */
export class JobProps {
  private readonly spillGeometry = new THREE.CircleGeometry(SPILL_RADIUS_M, 24);
  private readonly spillMaterial = new THREE.MeshBasicMaterial({
    color: 0xd9963f,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  private readonly glassGeometry = new THREE.CylinderGeometry(0.045, 0.034, GLASS_HEIGHT_M, 12);
  private readonly glassMaterial = new THREE.MeshStandardMaterial({
    color: 0xbdf3ff,
    emissive: 0x36d6ff,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.85,
  });
  private readonly trayGeometry = new THREE.BoxGeometry(0.34, 0.03, 0.44);
  private readonly trayMaterial = new THREE.MeshStandardMaterial({
    color: 0xc9d2de,
    emissive: 0x2a3644,
    roughness: 0.3,
    metalness: 0.8,
  });
  /** Never drawn: makes the small props easy to aim at. */
  private readonly glassHitGeometry = new THREE.CylinderGeometry(0.1, 0.1, 0.2, 8);
  private readonly trayHitGeometry = new THREE.BoxGeometry(0.34, 0.14, 0.44);
  private readonly hitMaterial = new THREE.MeshBasicMaterial({ visible: false });

  private readonly spills: Prop[];
  private readonly glasses: Prop[][];
  private readonly tray = new THREE.Group();
  private seen: string | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly interactables: InteractableManager,
  ) {
    this.spills = SPILL_SPOTS.map(({ x, z, area }, n) => {
      const decal = new THREE.Mesh(this.spillGeometry, this.spillMaterial);
      decal.rotation.x = -Math.PI / 2;
      decal.scale.set(1.15, 0.8, 1);
      decal.position.set(x, FLOOR_OVERLAY_Y[area] + DECAL_LIFT_M, z);
      return this.addHidden(`spill_${n}`, decal);
    });
    this.glasses = GLASSES_SETS.map((set, s) => set.map(({ x, y, z }, k) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      const glass = new THREE.Mesh(this.glassGeometry, this.glassMaterial);
      const hit = new THREE.Mesh(this.glassHitGeometry, this.hitMaterial);
      glass.position.y = GLASS_HEIGHT_M / 2;
      hit.position.y = 0.1;
      group.add(glass, hit);
      return this.addHidden(`glass_${s}_${k}`, group);
    }));

    const tray = new THREE.Mesh(this.trayGeometry, this.trayMaterial);
    const hit = new THREE.Mesh(this.trayHitGeometry, this.hitMaterial);
    tray.position.y = 0.015;
    hit.position.y = 0.07;
    this.tray.add(tray, hit);
    this.tray.name = 'glasses_return';
    this.tray.position.set(GLASSES_RETURN.x, GLASSES_RETURN.y, GLASSES_RETURN.z);
    scene.add(this.tray);
    interactables.register('glasses_return', this.tray);
  }

  /** Shows the props of the open jobs; cheap to call every frame. */
  sync(jobs: ShiftJobsState): void {
    const open = jobs.list.filter((j) => j.status === 'open');
    const signature = open.map((j) => `${j.type}:${j.target}:${j.progress}`).join();
    if (signature === this.seen) return;
    this.seen = signature;
    this.spills.forEach((prop, n) => {
      this.setShown(prop, open.some((j) => j.type === 'clean_spill' && j.target === n));
    });
    this.glasses.forEach((set, s) => {
      const job = open.find((j) => j.type === 'collect_glasses' && j.target === s);
      // The sim counts picked glasses, so they disappear in list order.
      set.forEach((prop, k) => this.setShown(prop, job !== undefined && k >= job.progress));
    });
  }

  dispose(): void {
    for (const prop of [...this.spills, ...this.glasses.flat()]) {
      this.setShown(prop, false);
      prop.object.removeFromParent();
    }
    this.interactables.unregister('glasses_return');
    this.tray.removeFromParent();
    this.seen = null;
    for (const resource of [
      this.spillGeometry, this.spillMaterial, this.glassGeometry, this.glassMaterial,
      this.trayGeometry, this.trayMaterial, this.glassHitGeometry, this.trayHitGeometry,
      this.hitMaterial,
    ]) resource.dispose();
  }

  private addHidden(id: InteractableId, object: THREE.Object3D): Prop {
    object.name = id;
    object.visible = false;
    this.scene.add(object);
    return { id, object };
  }

  private setShown({ id, object }: Prop, shown: boolean): void {
    if (object.visible === shown) return;
    object.visible = shown;
    if (shown) this.interactables.register(id, object);
    else this.interactables.unregister(id);
  }
}
