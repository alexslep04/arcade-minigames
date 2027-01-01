/** Hiding-spot glints and their hit volumes. All collider-free. */
import * as THREE from 'three';
import { GLINT_RANGE_METERS } from '../sim/config';
import type { GameState } from '../sim/types';
import type { InteractableManager, ScavengeSpotId } from './interactables';
import { keepLit } from './lighting';
import { storeyAtY } from './floors';
import { SCAVENGE_SPOTS } from './scavengeSpots';

/** The aimable volume is a ball about 0.35 m wide. */
const HIT_RADIUS_M = 0.175;
/** Lifts the sparkle clear of the surface below it, still inside the hit ball. */
const GLINT_LIFT_M = 0.13;
const GLINT_RADIUS_M = 0.15;
const PULSE_SECONDS = 1.8;
const PULSE_MIN_SCALE = 0.55;

interface Spot {
  id: ScavengeSpotId;
  group: THREE.Group;
  glint: THREE.Mesh;
}

/**
 * A flat four-pointed sparkle over a soft round glow, facing +Z. Vertex
 * colours fade to black at the rim, which additive blending draws as nothing,
 * so it needs no texture.
 */
function sparkleGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  /** A fan around the origin: `rim(i)` gives each rim point's radius and shade. */
  const addFan = (points: number, middle: number, rim: (i: number) => [number, number]) => {
    const first = positions.length / 3;
    positions.push(0, 0, 0);
    colors.push(middle, middle, middle);
    for (let i = 0; i < points; i++) {
      const angle = (i * Math.PI * 2) / points;
      const [radius, shade] = rim(i);
      positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      colors.push(shade, shade, shade);
      index.push(first, first + 1 + i, first + 1 + ((i + 1) % points));
    }
  };
  addFan(16, 0.35, () => [GLINT_RADIUS_M * 0.8, 0]);
  addFan(8, 1, (i) => (i % 2 === 0 ? [GLINT_RADIUS_M, 0] : [GLINT_RADIUS_M * 0.16, 0.2]));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Every candidate spot is built once; `sync` shows and registers only the ones
 * still worth searching. Hidden spots are unregistered, because the
 * interaction raycast ignores visibility.
 */
export class ScavengeProps {
  private readonly glintGeometry = sparkleGeometry();
  private readonly glintMaterial = new THREE.MeshBasicMaterial({
    color: 0xffe9a8,
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  private readonly hitGeometry = new THREE.SphereGeometry(HIT_RADIUS_M, 8, 6);
  /** Never drawn: makes a small sparkle easy to aim at. */
  private readonly hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
  private readonly spots: Spot[];
  private seenFinds: GameState['scavenge'] | null = null;
  private seenPhase: GameState['phase'] | null = null;
  private elapsed = 0;

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly interactables: Pick<InteractableManager, 'register' | 'unregister'>,
    /** Where the casino's hang, as they are drawn only with it. */
    casino: THREE.Object3D = scene,
  ) {
    keepLit(this.glintMaterial);
    this.spots = SCAVENGE_SPOTS.map(({ x, y, z }, n) => {
      const id: ScavengeSpotId = `scavenge_${n}`;
      const group = new THREE.Group();
      group.name = id;
      group.position.set(x, y, z);
      group.visible = false;
      const glint = new THREE.Mesh(this.glintGeometry, this.glintMaterial);
      glint.name = 'glint';
      glint.position.y = GLINT_LIFT_M;
      glint.visible = false;
      group.add(glint, new THREE.Mesh(this.hitGeometry, this.hitMaterial));
      (storeyAtY(y) === 1 ? casino : this.scene).add(group);
      return { id, group, glint };
    });
  }

  /** Shows the unfound active spots of a running shift; cheap to call every frame. */
  sync(state: GameState): void {
    if (state.scavenge === this.seenFinds && state.phase === this.seenPhase) return;
    this.seenFinds = state.scavenge;
    this.seenPhase = state.phase;
    this.spots.forEach((spot, n) => {
      this.setShown(spot, state.phase === 'shift' &&
        state.scavenge.spots.some((s) => s.spot === n && !s.found));
    });
  }

  /** Pulses the glints within `rangeMeters` of `eye` and turns them to face it. Allocates nothing. */
  update(dt: number, eye: THREE.Vector3, rangeMeters = GLINT_RANGE_METERS): void {
    this.elapsed = (this.elapsed + dt) % PULSE_SECONDS;
    const wave = 0.5 + 0.5 * Math.sin((this.elapsed / PULSE_SECONDS) * Math.PI * 2);
    const scale = PULSE_MIN_SCALE + (1 - PULSE_MIN_SCALE) * wave;
    for (let i = 0; i < this.spots.length; i++) {
      const { group, glint } = this.spots[i];
      if (!group.visible) continue;
      const dx = eye.x - group.position.x;
      const dy = eye.y - group.position.y - GLINT_LIFT_M;
      const dz = eye.z - group.position.z;
      glint.visible = dx * dx + dy * dy + dz * dz <= rangeMeters * rangeMeters;
      if (!glint.visible) continue;
      glint.scale.setScalar(scale);
      glint.lookAt(eye);
    }
  }

  dispose(): void {
    for (const spot of this.spots) {
      this.setShown(spot, false);
      spot.group.removeFromParent();
    }
    this.seenFinds = null;
    this.seenPhase = null;
    for (const resource of [this.glintGeometry, this.glintMaterial, this.hitGeometry, this.hitMaterial]) {
      resource.dispose();
    }
  }

  private setShown({ id, group }: Spot, shown: boolean): void {
    if (group.visible === shown) return;
    group.visible = shown;
    if (shown) this.interactables.register(id, group);
    else this.interactables.unregister(id);
  }
}
