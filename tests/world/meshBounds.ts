import * as THREE from 'three';

export function meshBounds(mesh: THREE.Mesh): THREE.Box3[] {
  const { index, attributes } = mesh.geometry;
  // Dining room trim uses several boxes per draw call. Keep the empty space between them clear.
  if (mesh.parent?.name === 'food_court' && index && index.count > 36) {
    const at = (i: number) => new THREE.Vector3().fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(mesh.matrixWorld);
    const parts = [];
    for (let i = 0; i < index.count; i += 3) {
      parts.push(new THREE.Box3().setFromPoints([at(i), at(i + 1), at(i + 2)]));
    }
    return parts;
  }
  return [new THREE.Box3().setFromObject(mesh)];
}
