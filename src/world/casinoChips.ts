import * as THREE from 'three';

/**
 * Casino chip stack rendering shared by the walk-up Roulette and High-Low Dice felts.
 */

const CHIP_SEGMENTS = 14;
const MAX_CHIPS_PER_STACK = 10;
const CHIP_STACK_GAP = 0.0005;

export interface ChipDenomSpec {
  cents: number;
  label: string;
  bodyHex: string;
  bodyColor: number;
  accentHex: string;
}

export const CHIP_DENOMS: readonly ChipDenomSpec[] = [
  {
    cents: 2500,
    label: '$25',
    bodyHex: '#6b21a8',
    bodyColor: 0x6b21a8,
    accentHex: '#facc15',
  },
  {
    cents: 500,
    label: '$5',
    bodyHex: '#b91c1c',
    bodyColor: 0xb91c1c,
    accentHex: '#fef3c7',
  },
  {
    cents: 100,
    label: '$1',
    bodyHex: '#1d4ed8',
    bodyColor: 0x1d4ed8,
    accentHex: '#fde047',
  },
  {
    cents: 50,
    label: '50¢',
    bodyHex: '#d97706',
    bodyColor: 0xd97706,
    accentHex: '#fefce8',
  },
];

export interface ChipStack {
  x: number;
  z: number;
  cents: number;
}

interface CachedChipMaterials {
  texture: THREE.CanvasTexture | null;
  sideMaterial: THREE.MeshStandardMaterial;
  capMaterial: THREE.MeshStandardMaterial;
}

export function createChipTopTexture(
  spec: ChipDenomSpec,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || !document.createElement) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const cx = 64;
  const cy = 64;

  ctx.fillStyle = spec.bodyHex;
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = spec.accentHex;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillRect(-6, -62, 12, 14);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 40, 0, Math.PI * 2);
  ctx.fillStyle = '#faf7ed';
  ctx.fill();
  ctx.strokeStyle = spec.accentHex;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = spec.bodyHex;
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.label, cx, cy + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Greedy largest-denomination breakdown, capped at 10 chips per stack. */
export function buildChipBreakdown(betCents: number): ChipDenomSpec[] {
  if (betCents <= 0) {
    return [];
  }
  const chips: ChipDenomSpec[] = [];
  let remaining = betCents;

  for (const denom of CHIP_DENOMS) {
    while (remaining >= denom.cents && chips.length < MAX_CHIPS_PER_STACK) {
      chips.push(denom);
      remaining -= denom.cents;
    }
  }
  if (chips.length === 0) {
    chips.push(CHIP_DENOMS[CHIP_DENOMS.length - 1]);
  }
  return chips;
}

/**
 * Builds chip stack meshes into a group. Owns one shared chip geometry and a
 * per-denomination material cache, both released by `dispose()`.
 */
export class ChipStackRenderer {
  private readonly chipHeight: number;
  private readonly chipGeometry: THREE.CylinderGeometry;
  private readonly materialCache = new Map<number, CachedChipMaterials>();

  constructor(chipRadius: number, chipHeight: number) {
    this.chipHeight = chipHeight;
    this.chipGeometry = new THREE.CylinderGeometry(
      chipRadius,
      chipRadius,
      chipHeight,
      CHIP_SEGMENTS,
    );
  }

  /** Replaces the group's children with one chip stack per entry, resting on `baseY`. */
  render(group: THREE.Group, stacks: readonly ChipStack[], baseY: number): void {
    this.clear(group);
    for (const stack of stacks) {
      const chips = buildChipBreakdown(stack.cents);
      for (let i = 0; i < chips.length; i++) {
        const mats = this.getMaterials(chips[i]);
        const chipMesh = new THREE.Mesh(this.chipGeometry, [
          mats.sideMaterial,
          mats.capMaterial,
          mats.capMaterial,
        ]);
        chipMesh.position.set(
          stack.x,
          baseY + this.chipHeight / 2 + i * (this.chipHeight + CHIP_STACK_GAP),
          stack.z,
        );
        chipMesh.rotation.y = (i * 0.45) % (Math.PI * 2);
        group.add(chipMesh);
      }
    }
  }

  clear(group: THREE.Group): void {
    while (group.children.length > 0) {
      group.remove(group.children[group.children.length - 1]);
    }
  }

  dispose(): void {
    this.chipGeometry.dispose();
    for (const cached of this.materialCache.values()) {
      cached.sideMaterial.dispose();
      cached.capMaterial.dispose();
      cached.texture?.dispose();
    }
    this.materialCache.clear();
  }

  private getMaterials(spec: ChipDenomSpec): CachedChipMaterials {
    const cached = this.materialCache.get(spec.cents);
    if (cached) {
      return cached;
    }

    const texture = createChipTopTexture(spec);
    const sideMaterial = new THREE.MeshStandardMaterial({
      color: spec.bodyColor,
      roughness: 0.42,
      metalness: 0.1,
    });
    const capMaterial = new THREE.MeshStandardMaterial({
      map: texture ?? undefined,
      color: texture ? 0xffffff : spec.bodyColor,
      roughness: 0.4,
      metalness: 0.1,
    });

    const entry: CachedChipMaterials = { texture, sideMaterial, capMaterial };
    this.materialCache.set(spec.cents, entry);
    return entry;
  }
}
