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

  /** All added so far, as one mesh. */
  build(material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(mergeGeometries(this.parts), material);
    for (const part of this.parts.splice(0)) part.dispose();
    return mesh;
  }
}

/** A box that rays meet but nobody sees. */
export function unseenBox({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(maxX - minX, to - from, maxZ - minZ), new THREE.MeshBasicMaterial());
  mesh.position.set((minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2);
  mesh.visible = false;
  return mesh;
}
