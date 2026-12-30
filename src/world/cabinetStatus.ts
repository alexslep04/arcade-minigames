import * as THREE from 'three';
import { CLAW_MACHINE_COUNT } from '../sim/config';
import { isJammedClaw } from '../sim/jobs';
import { isPowerOut } from '../sim/power';
import type { GameState } from '../sim/types';
import type { MachineSlotInteractableId } from './interactables';
import { keepLit } from './lighting';

/** `userData` key marking objects whose GPU resources this class disposes. */
export const CABINET_STATUS_FLAG = 'isCabinetStatus';

export interface CabinetStatusView {
  /** Broken, or without power. */
  outOfOrder: readonly boolean[];
  jobTargets: ReadonlySet<number>;
  boosted: readonly boolean[];
}

/** Where the markers sit on one kind of machine, in its local space. */
export interface StatusLayout {
  /** `null`: no floating sign (the machine's own screen says it). */
  signText: string | null;
  signWidth: number;
  signHeight: number;
  signY: number;
  signZ: number;
  wrenchY: number;
  wrenchZ: number;
}

export const CABINET_STATUS_LAYOUT: StatusLayout = {
  // An out-of-order cabinet's screen shows the OUT OF ORDER card instead.
  signText: null,
  signWidth: 0,
  signHeight: 0,
  signY: 0,
  signZ: 0,
  wrenchY: 2.28,
  wrenchZ: 0.2,
};

export const CLAW_STATUS_LAYOUT: StatusLayout = {
  signText: 'JAMMED',
  signWidth: 0.9,
  signHeight: 0.24,
  signY: 1.45,
  signZ: 0.615,
  wrenchY: 2.58,
  wrenchZ: 0.3,
};

/** The claws in a power outage: this sign takes the place of JAMMED. */
export const CLAW_OUTAGE_LAYOUT: StatusLayout = {
  ...CLAW_STATUS_LAYOUT,
  signText: 'OUT OF ORDER',
  signWidth: 1.1,
};

const SIGN_PX_PER_M = 400;
const BOB_AMPLITUDE_M = 0.05;
const BOB_RAD_PER_MS = 0.004;
/** Bobs a marker over a cabinet round height `y` whenever it is drawn. Offset by slot, so neighbours do not bob in step. */
export function bobMarker(marker: THREE.Mesh, y: number, slot: number): void {
  marker.onBeforeRender = () => {
    marker.position.y = y + Math.sin(performance.now() * BOB_RAD_PER_MS + slot) * BOB_AMPLITUDE_M;
    marker.updateMatrixWorld();
  };
}

/** Scattered over the front of a cabinet. */
const SPARKLE_POINTS: ReadonlyArray<readonly [number, number]> = [
  [-0.52, 1.05], [-0.56, 1.45], [-0.5, 1.82], [-0.34, 2.06], [-0.06, 2.1], [0.26, 2.05],
  [0.5, 1.86], [0.55, 1.52], [0.52, 1.12], [0.3, 0.84], [-0.02, 0.78], [-0.34, 0.86],
];

/** The overlays are decoration: prompts and line of sight must pass through them. */
const noRaycast = (): void => {};

function createSignTexture(layout: StatusLayout & { signText: string }): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const width = Math.round(layout.signWidth * SIGN_PX_PER_M);
  const height = Math.round(layout.signHeight * SIGN_PX_PER_M);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c1121f';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.strokeRect(5, 5, width - 10, height - 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(height * 0.52)}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(layout.signText, width / 2, height / 2, width - 24);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A flat spanner: round head with an open jaw on a straight handle, tilted 45 degrees. */
function createWrenchGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.028, -0.16);
  shape.lineTo(0.028, -0.16);
  shape.lineTo(0.028, 0.03);
  shape.lineTo(0.085, 0.07);
  shape.lineTo(0.085, 0.14);
  shape.lineTo(0.045, 0.175);
  shape.lineTo(0.032, 0.1);
  shape.lineTo(-0.032, 0.1);
  shape.lineTo(-0.045, 0.175);
  shape.lineTo(-0.085, 0.14);
  shape.lineTo(-0.085, 0.07);
  shape.lineTo(-0.028, 0.03);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
  geometry.translate(0, 0, -0.02);
  geometry.rotateZ(-Math.PI / 4);
  return geometry;
}

interface SlotMarkers {
  sign: THREE.Mesh | null;
  wrench: THREE.Mesh;
  sparkle: THREE.Points;
}

/** Out-of-order sign (if the layout has one), job wrench and boost sparkle for each machine slot. */
export class CabinetStatusOverlays {
  private readonly signParts: {
    texture: THREE.CanvasTexture;
    geometry: THREE.PlaneGeometry;
    material: THREE.MeshBasicMaterial;
  } | null;
  private readonly wrenchGeometry = createWrenchGeometry();
  private readonly wrenchMaterial = new THREE.MeshBasicMaterial({ color: 0xffd60a });
  private readonly sparkleGeometry = new THREE.BufferGeometry();
  private readonly sparkleMaterial = new THREE.PointsMaterial({
    color: 0xfff1a8,
    size: 0.03,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly slots: SlotMarkers[];
  /** Inputs of the last update; sim arrays are replaced, never mutated. */
  private seen: {
    outOfOrder: readonly boolean[];
    boosted: readonly boolean[];
    targets: string;
  } | null = null;

  constructor(slotCount: number, layout: StatusLayout = CABINET_STATUS_LAYOUT) {
    keepLit(this.wrenchMaterial);
    const { signText } = layout;
    if (signText === null) {
      this.signParts = null;
    } else {
      const texture = createSignTexture({ ...layout, signText });
      this.signParts = {
        texture,
        geometry: new THREE.PlaneGeometry(layout.signWidth, layout.signHeight),
        material: new THREE.MeshBasicMaterial({ map: texture }),
      };
      keepLit(this.signParts.material);
    }
    const signParts = this.signParts;
    this.sparkleGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(SPARKLE_POINTS.flatMap(([x, y]) => [x, y, 0.45]), 3),
    );
    this.slots = Array.from({ length: slotCount }, (_, slot) => {
      let sign: THREE.Mesh | null = null;
      if (signParts) {
        sign = new THREE.Mesh(signParts.geometry, signParts.material);
        sign.name = 'status_sign';
        sign.position.set(0, layout.signY, layout.signZ);
      }

      const wrench = new THREE.Mesh(this.wrenchGeometry, this.wrenchMaterial);
      wrench.name = 'status_wrench';
      wrench.position.set(0, layout.wrenchY, layout.wrenchZ);
      bobMarker(wrench, layout.wrenchY, slot);

      const sparkle = new THREE.Points(this.sparkleGeometry, this.sparkleMaterial);
      sparkle.name = 'status_sparkle';

      for (const marker of [sign, wrench, sparkle]) {
        if (!marker) continue;
        marker.visible = false;
        marker.raycast = noRaycast;
        marker.userData[CABINET_STATUS_FLAG] = true;
      }
      return { sign, wrench, sparkle };
    });
  }

  /** Moves the slot's markers onto `cabinet` and reapplies them on the next update. */
  attach(slot: number, cabinet: THREE.Object3D): void {
    const markers = this.slots[slot];
    if (!markers) return;
    if (markers.sign) cabinet.add(markers.sign);
    cabinet.add(markers.wrench, markers.sparkle);
    this.seen = null;
  }

  update({ outOfOrder, jobTargets, boosted }: CabinetStatusView): void {
    const targets = [...jobTargets].sort((a, b) => a - b).join();
    const seen = this.seen;
    if (seen && seen.outOfOrder === outOfOrder && seen.boosted === boosted && seen.targets === targets) {
      return;
    }
    this.seen = { outOfOrder, boosted, targets };
    this.slots.forEach(({ sign, wrench, sparkle }, slot) => {
      if (sign) sign.visible = outOfOrder[slot] === true;
      wrench.visible = jobTargets.has(slot);
      sparkle.visible = boosted[slot] === true;
    });
  }

  dispose(): void {
    for (const { sign, wrench, sparkle } of this.slots) {
      sign?.removeFromParent();
      wrench.removeFromParent();
      sparkle.removeFromParent();
    }
    this.slots.length = 0;
    if (this.signParts) {
      const { texture, geometry, material } = this.signParts;
      for (const resource of [texture, geometry, material]) resource.dispose();
    }
    for (const resource of [
      this.wrenchGeometry, this.wrenchMaterial, this.sparkleGeometry, this.sparkleMaterial,
    ]) resource.dispose();
  }
}

export interface CabinetStatus {
  cabinets: CabinetStatusView;
  jammedClaws: readonly boolean[];
  clawJobTargets: ReadonlySet<number>;
  /** The power is out, so no claw works. */
  clawsOut: boolean;
  /** Out-of-order slots: nobody may play them or be sent to them. */
  blockedSlots: ReadonlySet<MachineSlotInteractableId>;
}

/**
 * Derives what the world shows from the sim state. The same object comes back
 * until `cabinets` or `jobs` is replaced or the power goes or returns, so consumers can compare by identity.
 */
export function createCabinetStatusSelector(): (state: GameState) => CabinetStatus {
  let cabinets: GameState['cabinets'] | null = null;
  let jobs: GameState['jobs'] | null = null;
  let clawsOut = false;
  /** Every cabinet in an outage: one array, so a breakdown in the dark changes nothing on show. */
  let allOut: readonly boolean[] = [];
  let status: CabinetStatus;
  return (state) => {
    const outage = isPowerOut(state);
    if (state.cabinets === cabinets && state.jobs === jobs && outage === clawsOut) return status;
    ({ cabinets, jobs } = state);
    clawsOut = outage;
    if (outage && allOut.length !== cabinets.broken.length) allOut = cabinets.broken.map(() => true);
    const outOfOrder = outage ? allOut : cabinets.broken;
    const open = jobs.list.filter((j) => j.status === 'open');
    const jammedClaws = Array.from(
      { length: CLAW_MACHINE_COUNT }, (_, claw) => isJammedClaw(state, claw));
    status = {
      cabinets: {
        outOfOrder,
        boosted: cabinets.boostRunsLeft.map((runs) => runs > 0),
        jobTargets: new Set(open.filter((j) => j.type === 'repair').map((j) => j.target)),
      },
      jammedClaws,
      clawJobTargets: new Set(open.filter((j) => j.type === 'unjam_claw').map((j) => j.target)),
      clawsOut,
      blockedSlots: new Set(outOfOrder.flatMap(
        (out, slot) => (out ? [`cabinet_${slot}` as const] : []))),
    };
    return status;
  };
}
