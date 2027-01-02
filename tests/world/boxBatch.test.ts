import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { afterEach, expect, it, vi } from 'vitest';
import { ColouredBatch } from '../../src/world/boxBatch';
import type { InteractableManager } from '../../src/world/interactables';
import { ShelfStock } from '../../src/world/shelfStock';

afterEach(() => { vi.restoreAllMocks(); });

/** The plain way: a three.js geometry for each part, a colour for each corner, then all merged. Slow, but easy to trust. */
class PlainBatch implements Pick<ColouredBatch, 'box' | 'cylinder' | 'add' | 'geometry'> {
  readonly parts: THREE.BufferGeometry[] = [];

  box({ minX, maxX, minZ, maxZ }: Parameters<ColouredBatch['box']>[0], from: number, to: number, color: number): void {
    this.add(new THREE.BoxGeometry(maxX - minX, to - from, maxZ - minZ)
      .translate((minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2), color);
  }

  cylinder(x: number, y: number, z: number, radius: number, high: number, color: number, top = radius): void {
    this.add(new THREE.CylinderGeometry(top, radius, high, 8).translate(x, y + high / 2, z), color);
  }

  add(geometry: THREE.BufferGeometry, color: number): void {
    const { r, g, b } = new THREE.Color(color);
    const { count } = geometry.getAttribute('position');
    this.parts.push(geometry.clone().setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3)));
  }

  geometry(): THREE.BufferGeometry {
    return mergeGeometries(this.parts);
  }
}

function expectSame(made: THREE.BufferGeometry, wanted: THREE.BufferGeometry): void {
  expect(Object.keys(made.attributes).sort()).toEqual(Object.keys(wanted.attributes).sort());
  for (const name of [...Object.keys(wanted.attributes), 'index']) {
    const [a, b] = [made, wanted].map((geometry) => (name === 'index' ? geometry.index! : geometry.getAttribute(name)));
    expect([a.array.constructor, a.itemSize, a.count, a.normalized], name).toEqual([b.array.constructor, b.itemSize, b.count, b.normalized]);
    // Every number, without printing them all on a difference.
    expect(a.array.findIndex((value: number, i: number) => value !== b.array[i]), name).toBe(-1);
  }
}

it('a day of shelf goods is the same mesh as its boxes and bottles merged the plain way', () => {
  const plain = new PlainBatch();
  const both = <K extends 'box' | 'cylinder'>(key: K) => {
    const real = ColouredBatch.prototype[key] as (...args: unknown[]) => void;
    vi.spyOn(ColouredBatch.prototype, key).mockImplementation(function (this: ColouredBatch, ...args: unknown[]) {
      (plain[key] as (...args: unknown[]) => void)(...args);
      real.apply(this, args);
    } as never);
  };
  both('box');
  both('cylinder');
  const root = new THREE.Group();
  const interactables = { register: vi.fn(), unregister: vi.fn() } as unknown as InteractableManager;
  new ShelfStock(root, interactables, (batch) => batch.box({ minX: 0, maxX: 1, minZ: 2, maxZ: 3 }, 0, 2, 0x5f6975))
    .sync({ seed: 12345, stored: {} });
  expect(plain.parts.length).toBeGreaterThan(1000);
  expectSame((root.getObjectByName('storage_goods') as THREE.Mesh).geometry, plain.geometry());
});

it('so are a turned part among others, and more corners than a short index counts', () => {
  const [plain, made] = [new PlainBatch(), new ColouredBatch()];
  for (const batch of [plain, made]) {
    batch.cylinder(0.1, 0.2, -3.3, 0.05, 0.12, 0xe53935, 0.018);
    batch.cylinder(0.4, 0.2, -3.3, 0.05, 0.12, 0xe53935);
    batch.cylinder(0.4, 0.2, -3.3, 0.06, 0.12, 0xe53935);
    batch.cylinder(0.4, 0.2, -3.3, 0.06, 0.2, 0xe53935);
    batch.cylinder(0.4, 0.2, -3.3, 0.06, 0.12, 0xe53935, 0.018);
    batch.add(new THREE.CylinderGeometry(0.02, 0.02, 0.46, 8).rotateZ(Math.PI / 2).translate(0.1, 0.04, 0.07), 0x3b6fd1);
    batch.add(new THREE.TorusGeometry(0.045, 0.012, 8, 16).rotateX(-1).translate(-0.08, 0.065, 0), 0xd4af37);
    for (let i = 0; i < 3000; i++) batch.box({ minX: i * 0.1, maxX: i * 0.1 + 0.07, minZ: -0.3, maxZ: 0.41 }, 0.1, 0.33, i * 5000);
  }
  const geometry = made.geometry();
  expect(geometry.index!.array).toBeInstanceOf(Uint32Array);
  expectSame(geometry, plain.geometry());
});
