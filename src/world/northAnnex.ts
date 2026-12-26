import * as THREE from 'three';
import type { InteractableManager } from './interactables';
import { hangPanelClearOf } from './lighting';
import type { PhysicsWorld } from './physics';

/** The back (annex) face of the North wall, 0.5 m thick from its lobby face at z = -23. */
export const NORTH_WALL_BACK_Z = -23.5;
export const NORTH_ANNEX_HEIGHT = 3.2;
export const WALL_T = 0.34;
export const FRAME_T = 0.06;
/** Annex walls stop this far behind the lobby face, so the two never z-fight. */
export const LOBBY_FACE_INSET = 0.02;

/** A small room behind the North wall. `maxZ` is the wall's lobby face. */
export interface NorthAnnexBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly doorXMin: number;
  readonly doorXMax: number;
  readonly doorHeight: number;
}

export interface NorthAnnexLook {
  /** Text of the sign over the doorway, on the lobby side. */
  sign: string;
  floor: number;
  wall: number;
  frame: number;
  /** Its own light and ceiling panel, in the middle of the room; true by default. */
  light?: boolean;
}

/** A doorway through an annex's west wall, into the next annex. */
export interface SideDoorway {
  zMin: number;
  zMax: number;
  height: number;
}

/** The clear opening inside an annex's door frame, where its door hangs. */
export interface DoorOpening {
  xMin: number;
  xMax: number;
  height: number;
  roomZ: number;
}

export function box(
  w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

const CEILING_HALF_T = 0.25;

/**
 * Makes a North annex's ceiling solid, over its walls and up to the North wall: props are high
 * enough to jump over the walls from. Its underside is where the ceiling's mesh is. It hides
 * nothing (no occluder), and hangs too high to be an obstacle to the crowd.
 */
export function addCeilingCollider(
  physics: Pick<PhysicsWorld, 'addStaticBox'>, { minX, maxX, minZ }: Pick<NorthAnnexBounds, 'minX' | 'maxX' | 'minZ'>,
): void {
  const backZ = minZ - WALL_T;
  physics.addStaticBox((minX + maxX) / 2, NORTH_ANNEX_HEIGHT + CEILING_HALF_T, (backZ + NORTH_WALL_BACK_Z) / 2,
    (maxX - minX) / 2 + WALL_T, CEILING_HALF_T, (NORTH_WALL_BACK_Z - backZ) / 2);
}

/** The gold-on-dark door sign texture of the staff rooms. */
export function createSignTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1d1a10';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 54px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66, 460);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * The shell shared by the rooms behind the North wall: floor collider
 * extension, walls, ceiling, one light (unless `look.light` is false), door frame and sign. The lobby side of
 * the North wall and its doorway gap are built with the room shell. With
 * `westDoor`, the west wall is split around a framed doorway for the caller to
 * hang a door in. Disposed with the scene.
 */
export function buildNorthAnnexShell(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
  bounds: NorthAnnexBounds,
  look: NorthAnnexLook,
  westDoor?: SideDoorway,
): DoorOpening {
  const { minX, maxX, minZ, maxZ, doorXMin, doorXMax, doorHeight } = bounds;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const doorX = (doorXMin + doorXMax) / 2;
  const height = NORTH_ANNEX_HEIGHT;

  // Floor collider extension under the room and its walls, top at y = -0.05.
  physics.addStaticBox(centerX, -0.3, (minZ - WALL_T + maxZ) / 2,
    width / 2 + WALL_T, 0.25, (depth + WALL_T) / 2);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshStandardMaterial({ color: look.floor, roughness: 0.9, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(centerX, 0.004, centerZ);
  scene.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.9 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(centerX, height, centerZ);
  scene.add(ceiling);
  addCeilingCollider(physics, bounds);
  if (look.light !== false) {
    const lightZ = (minZ + NORTH_WALL_BACK_Z) / 2;
    scene.add(box(1.2, 0.05, 0.3, new THREE.MeshBasicMaterial({ color: 0xfff4e0 }),
      centerX, height - 0.025, lightZ));
    const light = new THREE.PointLight(0xfff1dc, 10, 7, 1.3);
    light.position.set(centerX, height - 0.3, lightZ);
    hangPanelClearOf(light, 'z', lightZ, 0.3);
    scene.add(light);
  }

  const wallMat = new THREE.MeshStandardMaterial({ color: look.wall, roughness: 0.85, metalness: 0.1 });
  const frameMat = new THREE.MeshStandardMaterial({ color: look.frame, roughness: 0.5, metalness: 0.4 });
  const solid = (material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const piece = box(w, h, d, material, x, y, z);
    scene.add(piece);
    interactables.registerOccluder(piece);
    physics.addStaticBox(x, y, z, w / 2, h / 2, d / 2);
  };
  const solidWall = (x: number, z: number, w: number, d: number) => solid(wallMat, w, height, d, x, height / 2, z);
  // West and East walls run into the North wall; the back wall closes the corners.
  const frontZ = maxZ - LOBBY_FACE_INSET;
  const westX = minX - WALL_T / 2;
  if (westDoor) {
    const { zMin, zMax, height: doorH } = westDoor;
    const doorZ = (zMin + zMax) / 2;
    for (const [from, to] of [[minZ, zMin], [zMax, frontZ]]) solidWall(westX, (from + to) / 2, WALL_T, to - from);
    solid(wallMat, WALL_T, height - doorH, zMax - zMin, westX, (doorH + height) / 2, doorZ); // lintel
    for (const jz of [zMin + FRAME_T / 2, zMax - FRAME_T / 2]) solid(frameMat, WALL_T, doorH, FRAME_T, westX, doorH / 2, jz);
    solid(frameMat, WALL_T, FRAME_T, zMax - zMin, westX, doorH - FRAME_T / 2, doorZ);
  } else {
    solidWall(westX, (minZ + frontZ) / 2, WALL_T, frontZ - minZ);
  }
  solidWall(maxX + WALL_T / 2, (minZ + frontZ) / 2, WALL_T, frontZ - minZ);
  solidWall(centerX, minZ - WALL_T / 2, width + WALL_T * 2, WALL_T);

  // The room's face of the North wall around the doorway (its colliders are the North wall's).
  const liningZ = (NORTH_WALL_BACK_Z + frontZ) / 2;
  const liningD = frontZ - NORTH_WALL_BACK_Z;
  const lining = (w: number, h: number, x: number, y: number) => {
    const piece = box(w, h, liningD, wallMat, x, y, liningZ);
    scene.add(piece);
    interactables.registerOccluder(piece);
  };
  for (const [left, right] of [[minX, doorXMin], [doorXMax, maxX]]) {
    lining(right - left, height, (left + right) / 2, height / 2);
  }
  lining(doorXMax - doorXMin, height - doorHeight, doorX, (doorHeight + height) / 2);

  // Door frame, and the sign over it on the lobby side.
  const frameZ = (maxZ + NORTH_WALL_BACK_Z) / 2;
  const frameHalfD = 0.26;
  const frame = (w: number, h: number, x: number, y: number) => solid(frameMat, w, h, frameHalfD * 2, x, y, frameZ);
  for (const jx of [doorXMin + FRAME_T / 2, doorXMax - FRAME_T / 2]) frame(FRAME_T, doorHeight, jx, doorHeight / 2);
  frame(doorXMax - doorXMin, FRAME_T, doorX, doorHeight - FRAME_T / 2);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 0.4),
    new THREE.MeshBasicMaterial({ map: createSignTexture(look.sign) }),
  );
  sign.position.set(doorX, 3.0, maxZ + 0.02);
  scene.add(sign);

  return {
    xMin: doorXMin + FRAME_T,
    xMax: doorXMax - FRAME_T,
    height: doorHeight - FRAME_T,
    roomZ: frameZ - frameHalfD,
  };
}
