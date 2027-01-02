import * as THREE from 'three';
import { SHELF_RACKS, shelfLayout, type ShelfBay } from '../sim/shelves';
import type { JobItemKind, ShelfBayId, ShelfItem, ShelvesState, ToolId } from '../sim/types';
import { ColouredBatch } from './boxBatch';
import { FLOOR_Y } from './floors';
import type { InteractableManager } from './interactables';
import { shelfBaySpot, STORAGE_RACKS, type ShelfBaySpot, type StorageGoods } from './storageLayout';

const GROUND_Y = FLOOR_Y[-1];
/** What is aimed at stands this far before the rack, so that the rack does not hide it. */
const TARGET_M = 0.02;
/** And this much further out, clear of the job supplies' own plates (storageLayout.ts), which it is aimed at before. */
const TARGET_GAP_M = 0.005;
/** Kept clear at both ends of a bay, so two side by side are never mixed up. */
const TARGET_MARGIN_M = 0.03;
/** Where a thing put on a shelf stands: so far behind its front. */
const ITEM_DEPTH_M = 0.2;

const SODA_COLORS = [0xe53935, 0x3949ab, 0x43a047, 0x8e24aa, 0xfb8c00] as const;
const CRATE = 0x8a5f38;
const PLANK = 0xa9794a;
const STEEL = 0x8c96a3;
const DARK = 0x23262d;
const WOOD = 0x8d6038;

/**
 * V9: what is on the storage hall's shelves. The racks and the arcade's own goods for the day are one mesh, drawn
 * again only when the day's layout changes; what the player puts in a free bay is a mesh of its own.
 * Every free bay has an unseen plate before it to aim at.
 */
export class ShelfStock {
  private readonly material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1 });
  private readonly goods = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
  private readonly targetGeometry = new THREE.BoxGeometry(1, 1, 1);
  private readonly targetMaterial = new THREE.MeshBasicMaterial();
  private readonly targets = new Map<ShelfBayId, THREE.Mesh>();
  /** Built at the first use and then kept, by what they show: two of a job supply can be out at once. */
  private readonly items = new Map<string, THREE.Mesh[]>();
  private readonly bays = new Map<ShelfBayId, ShelfBay>();
  private shown: ShelvesState = { seed: NaN, stored: {} };

  constructor(
    private readonly root: THREE.Object3D,
    private readonly interactables: InteractableManager,
    /** Draws the empty racks, in one mesh with what is on them. */
    private readonly addRacks: (batch: ColouredBatch) => void,
  ) {
    this.goods.name = 'storage_goods';
    root.add(this.goods);
  }

  /** Shows these shelves; cheap to call every frame. */
  sync(shelves: ShelvesState): void {
    const { seed, stored } = this.shown;
    this.shown = shelves;
    if (shelves.seed !== seed) this.layOut(shelfLayout(shelves.seed));
    if (shelves.seed !== seed || shelves.stored !== stored) this.showStored(shelves.stored);
  }

  private layOut(bays: readonly ShelfBay[]): void {
    for (const [id, target] of this.targets) {
      this.interactables.unregister(id);
      target.removeFromParent();
    }
    this.targets.clear();
    this.bays.clear();
    for (const bay of bays) this.bays.set(bay.id, bay);
    const batch = new ColouredBatch();
    this.addRacks(batch);
    for (let i = 0; i < bays.length; i++) {
      const bay = bays[i];
      if (bay.open) {
        this.addTarget(bay);
        continue;
      }
      // One lot of goods runs on over its bays, but not past the post between two kinds.
      const kind = goodsOf(bay);
      let last = bay;
      while (i + 1 < bays.length && sameLot(last, bays[i + 1]) && goodsOf(bays[i + 1]) === kind) last = bays[++i];
      stockShelf(batch, { ...shelfBaySpot(bay), to: shelfBaySpot(last).to }, bay, kind);
    }
    this.goods.geometry.dispose();
    this.goods.geometry = batch.geometry();
  }

  private addTarget(bay: ShelfBay): void {
    const { alongZ, from, to, low, high, face, out } = shelfBaySpot(bay);
    const target = new THREE.Mesh(this.targetGeometry, this.targetMaterial);
    target.name = bay.id;
    target.visible = false;
    const [along, across] = [(from + to) / 2, face + out * (TARGET_GAP_M + TARGET_M / 2)];
    target.position.set(alongZ ? across : along, GROUND_Y + (low + high) / 2, alongZ ? along : across);
    target.scale.set(alongZ ? TARGET_M : to - from - 2 * TARGET_MARGIN_M, high - low, alongZ ? to - from - 2 * TARGET_MARGIN_M : TARGET_M);
    this.root.add(target);
    target.updateWorldMatrix(true, false);
    this.interactables.register(bay.id, target);
    this.targets.set(bay.id, target);
  }

  private showStored(stored: ShelvesState['stored']): void {
    for (const mesh of [...this.items.values()].flat()) mesh.visible = false;
    for (const [id, entry] of Object.entries(stored) as [ShelfBayId, { item: ShelfItem }][]) {
      const bay = this.bays.get(id);
      if (!bay) continue;
      const mesh = this.itemMesh(entry.item);
      const { alongZ, from, to, low, face, out } = shelfBaySpot(bay);
      const [along, across] = [(from + to) / 2, face - out * ITEM_DEPTH_M];
      mesh.position.set(alongZ ? across : along, GROUND_Y + low, alongZ ? along : across);
      // Its front, +Z, to the aisle.
      mesh.rotation.y = alongZ ? out * Math.PI / 2 : out > 0 ? 0 : Math.PI;
      mesh.visible = true;
    }
  }

  /** One that is not in use yet. */
  private itemMesh(item: ShelfItem): THREE.Mesh {
    const key = item.kind === 'tool' ? item.tool : item.kind;
    const meshes = this.items.get(key) ?? [];
    this.items.set(key, meshes);
    const free = meshes.find((mesh) => !mesh.visible);
    if (free) return free;
    const batch = new ColouredBatch();
    ITEM_MODELS[key](batch);
    const mesh = new THREE.Mesh(meshes[0]?.geometry ?? batch.geometry(), this.material);
    mesh.name = `shelf_item_${key}`;
    meshes.push(mesh);
    this.root.add(mesh);
    return mesh;
  }
}

const sameLot = (a: ShelfBay, b: ShelfBay): boolean =>
  a.rack === b.rack && a.side === b.side && a.tier === b.tier && a.group === b.group && !b.open;

/** What a bay's shelf is for: one kind along a side, or two with a post between them. */
function goodsOf({ rack, side, column }: ShelfBay): StorageGoods {
  const kinds = STORAGE_RACKS[rack].sides[side];
  return kinds[Math.floor(column * kinds.length / SHELF_RACKS[rack].columns)];
}

/** One lot of goods, from `from` to `to` along its shelf: closed crates at the bottom, and the rack's own kind over them. */
function stockShelf(batch: ColouredBatch, { alongZ, from, to, low, face, out }: ShelfBaySpot, { tier, look }: ShelfBay, kind: StorageGoods): void {
  const across = (deep: number) => face - out * (0.01 + deep);
  const shelf: Shelf = {
    block: (a, b, deep, high, color, lift = 0, front = 0.04) => {
      const [c, d] = [across(front), across(front + deep)];
      const [near, far] = [Math.min(c, d), Math.max(c, d)];
      const y = GROUND_Y + low + lift;
      batch.box(alongZ ? { minX: near, maxX: far, minZ: a, maxZ: b } : { minX: a, maxX: b, minZ: near, maxZ: far }, y, y + high, color);
    },
    stand: (at, deep, radius, high, color, neck = radius, lift = 0) =>
      batch.cylinder(alongZ ? across(deep) : at, GROUND_Y + low + lift, alongZ ? at : across(deep), radius, high, color, neck),
  };
  if (tier > 0) {
    addGoods(kind, tier - 1 + look, from + 0.02, to - 0.02, shelf);
    return;
  }
  // A pair of planks round each.
  const crates = Math.round((to - from) / 0.85);
  for (let i = 0; i < crates; i++) {
    const at = from + ((i + 0.5) * (to - from)) / crates;
    const high = (i + look) % 4 === 0 ? 0.42 : 0.55;
    shelf.block(at - 0.35, at + 0.35, 0.48, high, CRATE, 0, 0.05);
    for (const plank of [0.05, high - 0.15]) shelf.block(at - 0.37, at + 0.37, 0.52, 0.1, PLANK, plank, 0.03);
  }
}

interface Shelf {
  /** From `from` to `to` along the shelf, `deep` from its front inwards. */
  block(from: number, to: number, deep: number, high: number, color: number, lift?: number, front?: number): void;
  /** Something round standing `deep` behind the front. */
  stand(at: number, deep: number, radius: number, high: number, color: number, neck?: number, lift?: number): void;
}

/** One lot of a kind, from `a` to `b` along its shelf. Each kind has a look of its own from across the aisle. */
function addGoods(kind: StorageGoods, look: number, a: number, b: number, shelf: Shelf): void {
  const each = (pitch: number, put: (at: number, i: number) => void) => {
    const count = Math.max(1, Math.round((b - a) / pitch));
    for (let i = 0; i < count; i++) put(a + ((i + 0.5) * (b - a)) / count, i);
  };
  switch (kind) {
    case 'soda': // trays of cans under film
      return each(0.4, (at, i) => {
        const color = SODA_COLORS[(i + look) % SODA_COLORS.length];
        shelf.block(at - 0.18, at + 0.18, 0.4, 0.06, 0xb98d5a);
        shelf.block(at - 0.16, at + 0.16, 0.36, 0.2, color, 0.06);
        if ((i + look) % 3 !== 0) shelf.block(at - 0.16, at + 0.16, 0.36, 0.16, SODA_COLORS[(i + look + 2) % SODA_COLORS.length], 0.27);
      });
    case 'bottles':
      return each(0.17, (at, i) => {
        const color = [0x2e6b3f, 0x7a4a1f, 0x2e6b3f, 0x9fb7c4][(i + look) % 4];
        shelf.stand(at, 0.13, 0.05, 0.22, color);
        shelf.stand(at, 0.13, 0.035, 0.12, color, 0.018, 0.22);
      });
    case 'rolls': // tickets, wound up
      return each(0.36, (at, i) => {
        const color = [0xffb703, 0xef476f, 0xffb703, 0x06b6a4][(i + look) % 4];
        for (const lift of [0, 0.13]) shelf.stand(at, 0.2, 0.15, 0.12, lift && i % 2 ? 0xfdf3d8 : color, 0.15, lift);
      });
    case 'bulbs':
      return each(0.28, (at, i) => {
        shelf.block(at - 0.12, at + 0.12, 0.24, 0.24, (i + look) % 2 ? 0xf4ecd2 : 0xe8d48a);
        shelf.stand(at, 0.16, 0.05, 0.1, 0xfff7cf, 0.07, 0.24);
      });
    case 'chips': // racks of them, a colour each
      return each(0.4, (at, i) => {
        shelf.block(at - 0.17, at + 0.17, 0.3, 0.05, DARK);
        for (const [k, color] of [0xd62828, 0x1d6fd6, 0x1f9d55, 0x111318].entries()) {
          shelf.stand(at - 0.12 + k * 0.08, 0.16, 0.037, 0.12 + ((i + k + look) % 3) * 0.05, color, 0.037, 0.05);
        }
      });
    case 'parts': // tins and boxes, no two alike
      return each(0.43, (at, i) => {
        const high = 0.18 + ((i * 2 + look) % 3) * 0.08;
        shelf.block(at - 0.2, at + 0.08, 0.38, high, [0x3f5f7a, 0x8d5524, 0x59636e][(i + look) % 3]);
        shelf.stand(at + 0.14, 0.12, 0.06, 0.16, 0xc4282b);
      });
  }
}

/** A box from its middle and its foot. */
const block = (batch: ColouredBatch, x: number, y: number, z: number, w: number, h: number, d: number, color: number) =>
  batch.box({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }, y, y + h, color);
/** A rod lying along the shelf. */
const rod = (batch: ColouredBatch, x: number, y: number, z: number, radius: number, long: number, color: number) =>
  batch.add(new THREE.CylinderGeometry(radius, radius, long, 8).rotateZ(Math.PI / 2).translate(x, y + radius, z), color);

const toolCase = (w: number, color: number, trim: number) => (batch: ColouredBatch): void => {
  block(batch, 0, 0, 0, w, 0.2, 0.24, color);
  block(batch, 0, 0.2, 0, w * 0.52, 0.04, 0.04, trim);
  for (const dx of [-w / 4, w / 4]) block(batch, dx, 0.1, 0.122, 0.04, 0.06, 0.01, trim);
};
/** On a tray, or a key would be lost on a shelf. */
const keyOnTray = (color: number) => (batch: ColouredBatch): void => {
  block(batch, 0, 0, 0, 0.34, 0.03, 0.22, DARK);
  batch.add(new THREE.TorusGeometry(0.045, 0.012, 8, 16).rotateX(-Math.PI / 2 + 0.5).translate(-0.08, 0.065, 0), color);
  block(batch, 0.05, 0.03, 0.01, 0.17, 0.02, 0.022, color);
  for (const x of [0.08, 0.12]) block(batch, x, 0.03, 0.035, 0.016, 0.02, 0.04, color);
};

/** Every thing that fits on a shelf, as at its home spot: its foot at 0, its front to +Z. None is wider than a bay or higher than a shelf. */
const ITEM_MODELS: Readonly<Record<ToolId | Extract<JobItemKind, 'soap' | 'ticket_roll'>, (batch: ColouredBatch) => void>> = {
  toolkit: toolCase(0.5, 0xc4282b, DARK),
  repairKit: toolCase(0.44, 0x1f7a5c, 0xffd166),
  cabinetKey: keyOnTray(0xd4af37),
  jukeboxKey: keyOnTray(0xff4fa3),
  // Its handle in two.
  mop: (batch) => {
    for (const z of [0, 0.07]) rod(batch, 0.1, 0.02, z, 0.02, 0.46, 0x3b6fd1);
    batch.cylinder(-0.22, 0, 0.03, 0.12, 0.17, 0xe8e2d0, 0.07);
  },
  skimmer: (batch) => {
    block(batch, 0, 0, 0, 0.26, 0.08, 0.17, 0x1b1d22);
    block(batch, 0, 0.08, 0, 0.1, 0.012, 0.06, 0x00ff88);
  },
  plunger: (batch) => {
    batch.cylinder(0, 0, 0, 0.085, 0.11, 0xb3372f, 0.035);
    batch.cylinder(0, 0.11, 0, 0.015, 0.34, WOOD);
  },
  wireClippers: (batch) => {
    for (const side of [-1, 1]) {
      batch.add(new THREE.BoxGeometry(0.24, 0.03, 0.03).rotateY(side * 0.2).translate(-0.12, 0.02, side * 0.035), 0xff7a1a);
      batch.add(new THREE.BoxGeometry(0.13, 0.025, 0.025).rotateY(side * -0.12).translate(0.08, 0.02, side * 0.014), STEEL);
    }
    block(batch, 0, 0, 0, 0.05, 0.04, 0.05, STEEL);
  },
  soap: (batch) => {
    batch.cylinder(0, 0, 0, 0.07, 0.26, 0x7fd8e8, 0.064);
    batch.cylinder(0, 0.26, 0, 0.022, 0.06, 0xffffff);
  },
  ticket_roll: (batch) => {
    batch.cylinder(0, 0, 0, 0.15, 0.12, 0xffd60a);
    batch.cylinder(0, 0.12, 0, 0.05, 0.01, DARK);
  },
};
