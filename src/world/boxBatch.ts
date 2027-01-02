import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloorRect } from './floors';

/** Many boxes of one material, drawn as one. */
export class BoxBatch {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** The box over a rectangle, from one height to another. */
  add({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number): void {
    this.parts.push(new THREE.BoxGeometry(maxX - minX, to - from, maxZ - minZ)
      .translate((minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2));
  }

  addGeometry(geometry: THREE.BufferGeometry): void {
    this.parts.push(geometry);
  }

  /** All added so far, merged. */
  geometry(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts);
    for (const part of this.parts.splice(0)) part.dispose();
    return merged;
  }

  /** All added so far, as one mesh. */
  build(material: THREE.Material): THREE.Mesh {
    return new THREE.Mesh(this.geometry(), material);
  }
}

/** One thing in a `ColouredBatch`. All but `position` and the colour may be shared with others of its shape. */
interface Part {
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  uv: ArrayLike<number>;
  index: ArrayLike<number>;
  color: THREE.Color;
}

const numbersOf = (geometry: THREE.BufferGeometry): Omit<Part, 'color'> => ({
  position: geometry.getAttribute('position').array,
  normal: geometry.getAttribute('normal').array,
  uv: geometry.getAttribute('uv').array,
  index: geometry.index!.array,
});

/** Its corners are at 1 and -1, so half a size times them gives any box. */
const BOX = numbersOf(new THREE.BoxGeometry(2, 2, 2));

/**
 * Boxes and bottles of any colour, drawn as one mesh. The shelves of a day are some two thousand of
 * them, made as the next day begins: so the numbers go straight into the arrays of the mesh.
 */
export class ColouredBatch {
  private readonly parts: Part[] = [];
  private readonly cylinders = new Map<string, Omit<Part, 'color'>>();

  box({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number, color: number): void {
    const half = [(maxX - minX) / 2, (to - from) / 2, (maxZ - minZ) / 2];
    this.place(BOX, half, [(minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2], color);
  }

  /** Standing on `y`. */
  cylinder(x: number, y: number, z: number, radius: number, high: number, color: number, top = radius): void {
    const key = `${top} ${radius} ${high}`;
    let shape = this.cylinders.get(key);
    if (!shape) this.cylinders.set(key, shape = numbersOf(new THREE.CylinderGeometry(top, radius, high, 8)));
    this.place(shape, [1, 1, 1], [x, y + high / 2, z], color);
  }

  /** Anything else with an index, as it stands. */
  add(geometry: THREE.BufferGeometry, color: number): void {
    this.parts.push({ ...numbersOf(geometry), color: new THREE.Color(color) });
  }

  private place(shape: Omit<Part, 'color'>, scale: readonly number[], at: readonly number[], color: number): void {
    const position = new Float32Array(shape.position.length);
    // Rounded to 32 bits before it is moved too, as three.js does.
    for (let i = 0; i < position.length; i++) position[i] = Math.fround(shape.position[i] * scale[i % 3]) + at[i % 3];
    this.parts.push({ ...shape, position, color: new THREE.Color(color) });
  }

  /** All added so far, merged. */
  geometry(): THREE.BufferGeometry {
    const parts = this.parts.splice(0);
    const corners = parts.reduce((sum, { position }) => sum + position.length / 3, 0);
    const position = new Float32Array(corners * 3);
    const normal = new Float32Array(corners * 3);
    const uv = new Float32Array(corners * 2);
    const color = new Float32Array(corners * 3);
    const index = new (corners > 0xffff ? Uint32Array : Uint16Array)(parts.reduce((sum, part) => sum + part.index.length, 0));
    let first = 0;
    let at = 0;
    for (const part of parts) {
      position.set(part.position, first * 3);
      normal.set(part.normal, first * 3);
      uv.set(part.uv, first * 2);
      for (let i = 0; i < part.index.length; i++) index[at++] = first + part.index[i];
      const end = first + part.position.length / 3;
      for (; first < end; first++) part.color.toArray(color, first * 3);
    }
    return new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(position, 3))
      .setAttribute('normal', new THREE.BufferAttribute(normal, 3))
      .setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      .setAttribute('color', new THREE.BufferAttribute(color, 3))
      .setIndex(new THREE.BufferAttribute(index, 1));
  }

  build(): THREE.Mesh {
    return new THREE.Mesh(this.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1 }));
  }
}

/** A box that rays meet but nobody sees. */
export function unseenBox({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(maxX - minX, to - from, maxZ - minZ), new THREE.MeshBasicMaterial());
  mesh.position.set((minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2);
  mesh.visible = false;
  return mesh;
}
