/** Dez the fence: a trench coat, a cap and dark glasses in the Token Tap's back booth. */
import * as THREE from 'three';
import { buildHumanoid } from './assets';
import type { InteractableManager } from './interactables';
import { COUCH_POSE } from './npcs';
import type { PhysicsWorld } from './physics';

/** On the bench of the back booth, facing North across the table to the room. */
export const FENCE_SEAT = { x: -27, z: 21.4, yaw: Math.PI } as const;

const COAT = 0x8a6a3f;
const COAT_SHADE = 0x5e4526;
/** Forearms on the table, hands short of the nearer row of glasses. */
const ARM_PITCH = -1.4;

/**
 * Dez, already sitting: place him on a bench, facing local +Z. He is not an
 * `NpcManager` customer, so he can be neither pickpocketed nor a witness.
 */
export function buildFenceNpc(): THREE.Group {
  const dez = buildHumanoid({ shirt: COAT, pants: 0x2b2b2b, hat: 0x241d16, headwear: 'cap' });
  dez.name = 'fence_npc';
  const coat = dez.userData.shirtMaterial as THREE.Material;
  const shade = new THREE.MeshStandardMaterial({ color: COAT_SHADE, roughness: 0.8 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0c0c10, roughness: 0.25, metalness: 0.3 });
  const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    return mesh;
  };
  const part = (name: string, ...meshes: THREE.Mesh[]) => {
    const group = new THREE.Group();
    group.name = name;
    group.add(...meshes);
    dez.add(group);
  };

  // Turned up to the jaw, with wide lapels over a black shirt.
  const lapels = [-1, 1].map((side) => {
    const lapel = box(0.1, 0.34, 0.02, shade, side * 0.09, 1.11, 0.13);
    lapel.rotation.z = side * -0.22;
    return lapel;
  });
  part('dez_collar',
    box(0.4, 0.17, 0.05, shade, 0, 1.34, -0.165),
    box(0.05, 0.17, 0.27, shade, -0.185, 1.34, -0.01),
    box(0.05, 0.17, 0.27, shade, 0.185, 1.34, -0.01),
    box(0.13, 0.36, 0.01, black, 0, 1.1, 0.122),
    ...lapels);
  // Spread on the bench either side of him.
  part('dez_coat_tails',
    box(0.24, 0.05, 0.3, coat, -0.32, 0.69, 0),
    box(0.24, 0.05, 0.3, coat, 0.32, 0.69, 0),
    box(0.48, 0.06, 0.26, shade, 0, 0.8, 0));
  part('dez_sunglasses',
    box(0.31, 0.085, 0.03, black, 0, 1.485, 0.155),
    box(0.02, 0.03, 0.2, black, -0.155, 1.5, 0.06),
    box(0.02, 0.03, 0.2, black, 0.155, 1.5, 0.06));

  const skin = (dez.getObjectByName('head') as THREE.Mesh).material as THREE.Material;
  for (const side of ['left', 'right']) {
    const arm = dez.getObjectByName(`${side}_arm`)!;
    // A customer's sleeve stops at the elbow; the coat runs to the wrist.
    (arm.children[1] as THREE.Mesh).material = coat;
    arm.add(box(0.13, 0.05, 0.14, shade, 0, -0.44, 0), box(0.08, 0.07, 0.09, skin, 0, -0.5, 0));
    arm.rotation.x = ARM_PITCH;
    dez.getObjectByName(`${side}_leg`)!.rotation.x = COUCH_POSE.leg;
  }
  dez.position.y = COUCH_POSE.y;
  return dez;
}

/** Seats Dez in the back booth. The scene owns and disposes his resources. */
export function addFenceNpc(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): THREE.Group {
  const dez = buildFenceNpc();
  dez.position.set(FENCE_SEAT.x, dez.position.y, FENCE_SEAT.z);
  dez.rotation.y = FENCE_SEAT.yaw;
  scene.add(dez);
  dez.updateMatrixWorld(true);
  // Chest and head: from the waist down he is inside the booth's own collider.
  const bounds = new THREE.Box3();
  const centre = new THREE.Vector3();
  const half = new THREE.Vector3();
  for (const name of ['torso', 'head']) {
    bounds.setFromObject(dez.getObjectByName(name)!);
    bounds.getCenter(centre);
    bounds.getSize(half).multiplyScalar(0.5);
    physics.addStaticBox(centre.x, centre.y, centre.z, half.x, half.y, half.z);
  }
  interactables.registerOccluder(dez);
  interactables.register('fence', dez);
  return dez;
}
