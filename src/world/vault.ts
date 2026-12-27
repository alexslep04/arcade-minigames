import * as THREE from 'three';
import type { InteractableManager } from './interactables';
import { hangPanelClearOf } from './lighting';
import { FRAME_T, LOBBY_FACE_INSET, NORTH_ANNEX_HEIGHT, WALL_T, box, createSignTexture } from './northAnnex';
import type { PhysicsWorld } from './physics';
import {
  VAULT_DOOR,
  VAULT_LOBBY_BOUNDS,
  VAULT_LOBBY_DOORWAY,
  VAULT_LOBBY_DOOR_HEIGHT,
  VAULT_ROOM_BOUNDS,
} from './vaultLayout';

const CEILING_T = 0.5;
const LINING_T = 0.02;
/** How far the doorway's frame stands out of the wall, on either side. */
const FRAME_PROUD_M = 0.03;

/** The vault door's parts, by how far each stands out of the wall into the lobby. */
const DOOR_SLAB_PROUD_M = 0.04;
const DOOR_ROUND = { radius: 0.76, proud: 0.14, bolts: 10 } as const;
const DOOR_WHEEL = { radius: 0.27, proud: 0.26 } as const;

/**
 * The vault's lobby, off the casino through an open doorway, in the staff wing's finish. The
 * casino's wall and its gap are built with the room shell, and the arcade's floor collider runs on
 * under here. Disposed with the scene.
 */
export function buildVaultLobby(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): void {
  const { minX, maxX, minZ, maxZ, doorZMin, doorZMax } = VAULT_LOBBY_BOUNDS;
  const height = NORTH_ANNEX_HEIGHT;
  const doorH = VAULT_LOBBY_DOOR_HEIGHT;
  const wallBackX = minX + WALL_T;
  const farX = VAULT_ROOM_BOUNDS.minX;
  const midZ = (minZ + maxZ) / 2;
  const lobby = new THREE.Group();
  lobby.name = 'vault_lobby';
  scene.add(lobby);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x56606c, roughness: 0.85, metalness: 0.1 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x8a6d1f, roughness: 0.5, metalness: 0.4 });
  /** A piece filling the space between two corners. */
  const fill = (material: THREE.Material, [x0, x1]: [number, number], [y0, y1]: [number, number], [z0, z1]: [number, number]) => {
    const piece = box(x1 - x0, y1 - y0, z1 - z0, material, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    lobby.add(piece);
    return piece;
  };
  const solid = (material: THREE.Material, x: [number, number], y: [number, number], z: [number, number]) => {
    const piece = fill(material, x, y, z);
    interactables.registerOccluder(piece);
    physics.addStaticBox(piece.position.x, piece.position.y, piece.position.z,
      (x[1] - x[0]) / 2, (y[1] - y[0]) / 2, (z[1] - z[0]) / 2);
  };

  // The floor starts at the edge of the casino's carpet, under the doorway.
  const plane = (from: number, y: number, material: THREE.Material, turn: 1 | -1) => {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(maxX - from, maxZ - minZ), material);
    face.rotation.x = turn * Math.PI / 2;
    face.position.set((from + maxX) / 2, y, midZ);
    lobby.add(face);
  };
  plane(minX, 0.004, new THREE.MeshStandardMaterial({ color: 0x4c5058, roughness: 0.9, metalness: 0.05 }), -1);
  plane(wallBackX, height, new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.9 }), 1);
  // Solid, as over every annex: nobody gets out over the walls.
  physics.addStaticBox((wallBackX + farX) / 2, height + CEILING_T / 2, midZ,
    (farX - wallBackX) / 2, CEILING_T / 2, (maxZ - minZ) / 2 + WALL_T);

  // The end walls run into the casino's wall, stopping short of its face.
  for (const z of [[minZ - WALL_T, minZ], [maxZ, maxZ + WALL_T]] as [number, number][]) {
    solid(wallMat, [minX + LOBBY_FACE_INSET, farX], [0, height], z);
  }
  // The far wall, round the vault's door.
  const doorMinZ = VAULT_DOOR.z - VAULT_DOOR.width / 2;
  const doorMaxZ = VAULT_DOOR.z + VAULT_DOOR.width / 2;
  solid(wallMat, [maxX, farX], [0, height], [minZ, doorMinZ]);
  solid(wallMat, [maxX, farX], [0, height], [doorMaxZ, maxZ]);
  solid(wallMat, [maxX, farX], [VAULT_DOOR.height, height], [doorMinZ, doorMaxZ]);
  // The lobby's face of the casino's wall, whose own colour is the arcade's.
  const lining: [number, number] = [wallBackX, wallBackX + LINING_T];
  fill(wallMat, lining, [0, height], [minZ, doorZMin]);
  fill(wallMat, lining, [0, height], [doorZMax, maxZ]);
  fill(wallMat, lining, [doorH, height], [doorZMin, doorZMax]);

  // The doorway's frame, and the sign over it on the casino's side.
  const frameX: [number, number] = [minX - FRAME_PROUD_M, wallBackX + FRAME_PROUD_M];
  solid(frameMat, frameX, [0, doorH - FRAME_T], [doorZMin, doorZMin + FRAME_T]);
  solid(frameMat, frameX, [0, doorH - FRAME_T], [doorZMax - FRAME_T, doorZMax]);
  solid(frameMat, frameX, [doorH - FRAME_T, doorH], [doorZMin, doorZMax]);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicMaterial({ map: createSignTexture('VAULT') }));
  sign.name = 'vault_lobby_sign';
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(minX - 0.02, 3.05, VAULT_LOBBY_DOORWAY.z);
  lobby.add(sign);

  const lightX = (wallBackX + maxX) / 2;
  const lamp = fill(new THREE.MeshBasicMaterial({ color: 0xfff4e0 }),
    [lightX - 0.6, lightX + 0.6], [height - 0.05, height], [midZ - 0.15, midZ + 0.15]);
  lamp.name = 'vault_lobby_lamp';
  const light = new THREE.PointLight(0xfff1dc, 10, 7, 1.3);
  light.name = 'vault_lobby_light';
  light.position.set(lightX, height - 0.3, midZ);
  hangPanelClearOf(light, 'z', midZ, 0.3);
  lobby.add(light);

  lobby.add(buildVaultDoor(physics, interactables));
}

/** The round steel door with its wheel, in a square steel slab that fills the opening. */
function buildVaultDoor(physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager): THREE.Group {
  const { x, z, width, height } = VAULT_DOOR;
  const { maxX: faceX } = VAULT_LOBBY_BOUNDS;
  const { minX: backX } = VAULT_ROOM_BOUNDS;
  const door = new THREE.Group();
  door.name = 'vault_door';
  door.position.set(x, 0, z);
  const steel = (color: number, roughness: number) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.7 });
  const slabMat = steel(0x4a525d, 0.5);
  const roundMat = steel(0x8c96a3, 0.35);
  const brassMat = steel(0xd4af37, 0.3);

  const slabFront = faceX - DOOR_SLAB_PROUD_M;
  const roundFront = faceX - DOOR_ROUND.proud;
  const midY = height / 2;
  door.add(box(backX - slabFront, height, width, slabMat, (slabFront + backX) / 2 - x, midY, 0));
  /** A disc or a rod along X, standing out into the lobby from `from`. */
  const barrel = (shape: THREE.CylinderGeometry, from: number, material: THREE.Material, y: number, dz: number) => {
    const part = new THREE.Mesh(shape, material);
    part.rotation.z = Math.PI / 2;
    part.position.set(from - shape.parameters.height / 2 - x, y, dz);
    door.add(part);
  };
  const { radius, bolts } = DOOR_ROUND;
  barrel(new THREE.CylinderGeometry(radius, radius, slabFront - roundFront, 48), slabFront, roundMat, midY, 0);
  const bolt = new THREE.CylinderGeometry(0.035, 0.035, 0.02, 12);
  for (let i = 0; i < bolts; i++) {
    const angle = i * 2 * Math.PI / bolts;
    barrel(bolt, roundFront, slabMat, midY + (radius - 0.1) * Math.sin(angle), (radius - 0.1) * Math.cos(angle));
  }
  const wheelX = faceX - DOOR_WHEEL.proud;
  barrel(new THREE.CylinderGeometry(0.06, 0.06, roundFront - wheelX + 0.03, 16), roundFront, brassMat, midY, 0);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(DOOR_WHEEL.radius, 0.025, 10, 36), brassMat);
  rim.rotation.y = Math.PI / 2;
  rim.position.set(wheelX - x, midY, 0);
  door.add(rim);
  const spokeShape = new THREE.BoxGeometry(0.03, DOOR_WHEEL.radius * 2, 0.035);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeShape, brassMat);
    spoke.position.copy(rim.position);
    spoke.rotation.x = i * Math.PI / 3;
    door.add(spoke);
  }

  interactables.registerOccluder(door);
  interactables.register('vault_door', door);
  // Out to the round door's face; the wheel is too small to stop anyone.
  physics.addStaticBox((roundFront + backX) / 2, midY, z, (backX - roundFront) / 2, midY, width / 2);
  return door;
}
