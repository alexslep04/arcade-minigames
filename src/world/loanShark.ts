/** Frank the loan shark: a pinstripe suit and fedora in the casino's South-East corner. */
import * as THREE from 'three';
import { FLOOR_Y } from './floors';
import { buildHumanoid, createPinstripeSuitTexture } from './assets';
import type { InteractableManager } from './interactables';
import { COUCH_POSE } from './npcs';
import type { PhysicsWorld } from './physics';
import { addFittedColliders, buildSofa } from './tokenTapLounge';

/** In his armchair, facing North-West across the casino. */
export const FRANK_SEAT = { x: 26.7, z: 14.4, yaw: -Math.PI * 0.72 } as const;
/** Shares Frank's yaw. */
export const FRANK_ARMCHAIR = {
  x: 26.74, z: 14.43, size: 0.8, seatH: 0.48, backH: 0.95, backD: 0.16, armW: 0.12, armH: 0.62,
} as const;
export const FRANK_SIDE_TABLE = { x: 26.15, z: 15.05, radius: 0.24, height: 0.55 } as const;

const standard = (color: number, roughness: number, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** Frank, already sitting: place him on a chair, facing local +Z. */
export function buildFrank(): THREE.Group {
  const frank = buildHumanoid({ shirt: 0xffffff, pants: 0xffffff, hat: 0x16161d, skin: 0xe3b38d, headwear: 'none' });
  frank.name = 'loan_shark_npc';
  const { shirtMaterial: suit, pantsMaterial: trousers, hatMaterial: felt } =
    frank.userData as Record<string, THREE.MeshStandardMaterial>;
  const pinstripe = createPinstripeSuitTexture();
  for (const cloth of [suit, trousers]) {
    cloth.map = pinstripe;
    cloth.roughness = 0.65;
    cloth.metalness = 0.1;
  }
  const crimson = standard(0x9e1b2d, 0.45);
  const gold = standard(0xd4af37, 0.25, 0.85);
  const black = standard(0x08080c, 0.15, 0.85);
  const add = (parent: THREE.Object3D, name: string, geometry: THREE.BufferGeometry, material: THREE.Material,
    x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  add(frank, 'frank_shirt_front', new THREE.BoxGeometry(0.16, 0.26, 0.03), standard(0xebe6dd, 0.7), 0, 1.145, 0.12);
  add(frank, 'frank_tie', new THREE.BoxGeometry(0.065, 0.34, 0.035), crimson, 0, 1.09, 0.13);
  add(frank, 'frank_pocket_square', new THREE.BoxGeometry(0.07, 0.04, 0.02), crimson, 0.15, 1.12, 0.125);

  // Two lenses over the rig's eyes, a gold bridge and a subtle smirk.
  const lens = new THREE.BoxGeometry(0.11, 0.065, 0.035);
  for (const x of [-0.075, 0.075]) add(frank, 'frank_shades', lens, black, x, 1.48, 0.155);
  add(frank, 'frank_shades_bridge', new THREE.BoxGeometry(0.05, 0.02, 0.03), gold, 0, 1.49, 0.16);
  add(frank, 'frank_smirk', new THREE.BoxGeometry(0.1, 0.02, 0.02), felt, 0.01, 1.38, 0.145).rotation.z = 0.12;

  // A level fedora. The brim clears the head top (y 1.61) by just over 1 cm;
  // the crown runs down through it so no daylight shows in between.
  add(frank, 'hat_brim', new THREE.CylinderGeometry(0.28, 0.3, 0.035, 16), felt, 0, 1.64, 0);
  add(frank, 'hat_crown', new THREE.CylinderGeometry(0.16, 0.19, 0.21, 14), felt, 0, 1.705, 0);
  add(frank, 'hat_band', new THREE.CylinderGeometry(0.184, 0.19, 0.04, 14), crimson, 0, 1.677, 0);

  // The rig's sleeve stops at the elbow; a short cuff carries the jacket just past it (to arm-local y -0.32).
  // The bare forearm runs on to y -0.50, mostly hidden by the armrest.
  const cuff = new THREE.BoxGeometry(0.12, 0.06, 0.13);
  for (const side of ['left', 'right']) {
    const arm = frank.getObjectByName(`${side}_arm`)!;
    add(arm, 'frank_cuff', cuff, suit, 0, -0.29, 0);
    arm.rotation.x = COUCH_POSE.arm;
    frank.getObjectByName(`${side}_leg`)!.rotation.x = COUCH_POSE.leg;
  }
  add(frank.getObjectByName('left_arm')!, 'frank_watch', new THREE.BoxGeometry(0.125, 0.03, 0.135), gold, 0, -0.335, 0);
  frank.position.y = COUCH_POSE.y;
  return frank;
}

function buildSideTable(): THREE.Group {
  const { radius, height } = FRANK_SIDE_TABLE;
  const topH = 0.04;
  const footH = 0.03;
  const gold = standard(0xd4af37, 0.28, 0.82);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, topH, 20), standard(0x261114, 0.4));
  top.position.y = height - topH / 2;
  const stemH = height - topH - footH;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, stemH, 12), gold);
  stem.position.y = footH + stemH / 2;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, footH, 20), gold);
  foot.position.y = footH / 2;
  const table = new THREE.Group();
  table.add(top, stem, foot);
  return table;
}

/** Builds Frank, his armchair and his side table. The scene owns and disposes their resources. */
export function addFrankCorner(
  scene: THREE.Object3D,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): THREE.Group {
  const { group: armchair, parts } = buildSofa(FRANK_ARMCHAIR.size, FRANK_ARMCHAIR.size, FRANK_ARMCHAIR,
    standard(0x4a1520, 0.6, 0.05), standard(0x6b2230, 0.7, 0.05), 1);
  armchair.name = 'frank_armchair';
  armchair.position.set(FRANK_ARMCHAIR.x, FLOOR_Y[1], FRANK_ARMCHAIR.z);
  armchair.rotation.y = FRANK_SEAT.yaw;
  scene.add(armchair);
  addFittedColliders(physics, parts);
  interactables.registerOccluder(armchair);

  const { x, z, radius, height } = FRANK_SIDE_TABLE;
  const sideTable = buildSideTable();
  sideTable.name = 'frank_side_table';
  sideTable.position.set(x, FLOOR_Y[1], z);
  scene.add(sideTable);
  physics.addStaticBox(x, FLOOR_Y[1] + height / 2, z, radius, height / 2, radius);
  interactables.registerOccluder(sideTable);

  const frank = buildFrank();
  frank.position.set(FRANK_SEAT.x, FLOOR_Y[1] + frank.position.y, FRANK_SEAT.z);
  frank.rotation.y = FRANK_SEAT.yaw;
  scene.add(frank);
  // Chest and head: from the waist down he is inside the armchair's colliders.
  addFittedColliders(physics, [frank.getObjectByName('torso')!, frank.getObjectByName('head')!]);
  interactables.registerOccluder(frank);
  interactables.register('loan_shark', frank);
  return frank;
}
