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

/** Boxes and bottles of any colour, drawn as one mesh. */
export class ColouredBatch {
  private readonly batch = new BoxBatch();

  box({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number, color: number): void {
    this.add(new THREE.BoxGeometry(maxX - minX, to - from, maxZ - minZ)
      .translate((minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2), color);
  }

  /** Standing on `y`. */
  cylinder(x: number, y: number, z: number, radius: number, high: number, color: number, top = radius): void {
    this.add(new THREE.CylinderGeometry(top, radius, high, 8).translate(x, y + high / 2, z), color);
  }

  add(geometry: THREE.BufferGeometry, color: number): void {
    const { r, g, b } = new THREE.Color(color);
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: count }, () => [r, g, b]).flat()), 3));
    this.batch.addGeometry(geometry);
  }

  /** All added so far, merged. */
  geometry(): THREE.BufferGeometry {
    return this.batch.geometry();
  }

  build(): THREE.Mesh {
    return this.batch.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1 }));
  }
}

/** A box that rays meet but nobody sees. */
export function unseenBox({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(maxX - minX, to - from, maxZ - minZ), new THREE.MeshBasicMaterial());
  mesh.position.set((minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2);
  mesh.visible = false;
  return mesh;
}
