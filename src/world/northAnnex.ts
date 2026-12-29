import * as THREE from 'three';
import type { InteractableManager } from './interactables';
import { hangPanelClearOf } from './lighting';
import { addMiddleSlab } from './middleSlab';
import type { PhysicsWorld } from './physics';
import { NORTH_ANNEX_HEIGHT, NORTH_WALL_BACK_Z } from './stallLayout';

export { NORTH_ANNEX_HEIGHT, NORTH_WALL_BACK_Z };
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
  /** Its own light under a ceiling panel; an ordinary one by default, none when false. */
  light?: AnnexLight | false;
}

export interface AnnexLight {
  readonly intensity: number;
  readonly distance: number;
  /** The middle of the room if left out. */
  readonly z?: number;
}

/** A doorway through an annex's back wall, into the room behind it. */
export interface BackDoorway {
  xMin: number;
  xMax: number;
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
const DEFAULT_LIGHT: AnnexLight = { intensity: 10, distance: 7 };

/**
 * Makes a North annex's ceiling solid, over its walls and up to `frontZ`, the North wall's back
 * unless given: props are high enough to jump over the walls from. Its underside is where the
 * ceiling's mesh is. It hides nothing (no occluder), and hangs too high to be an obstacle to the crowd.
 */
export function addCeilingCollider(
  physics: Pick<PhysicsWorld, 'addStaticBox'>, { minX, maxX, minZ }: Pick<NorthAnnexBounds, 'minX' | 'maxX' | 'minZ'>,
  frontZ: number = NORTH_WALL_BACK_Z,
): void {
  const backZ = minZ - WALL_T;
  physics.addStaticBox((minX + maxX) / 2, NORTH_ANNEX_HEIGHT + CEILING_HALF_T, (backZ + frontZ) / 2,
    (maxX - minX) / 2 + WALL_T, CEILING_HALF_T, (frontZ - backZ) / 2);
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
 * `backDoor`, the back wall is split around a framed doorway for the caller to
 * hang a door in. Disposed with the scene.
 */
export function buildNorthAnnexShell(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
  bounds: NorthAnnexBounds,
  look: NorthAnnexLook,
  backDoor?: BackDoorway,
): DoorOpening {
  const { minX, maxX, minZ, maxZ, doorXMin, doorXMax, doorHeight } = bounds;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const doorX = (doorXMin + doorXMax) / 2;
  const height = NORTH_ANNEX_HEIGHT;

  // Floor collider extension under the room and its walls, top at y = -0.05.
  addMiddleSlab(physics, centerX, (minZ - WALL_T + maxZ) / 2, width / 2 + WALL_T, (depth + WALL_T) / 2);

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
    const { intensity, distance, z: lightZ = (minZ + NORTH_WALL_BACK_Z) / 2 } = look.light ?? DEFAULT_LIGHT;
    scene.add(box(1.2, 0.05, 0.3, new THREE.MeshBasicMaterial({ color: 0xfff4e0 }),
      centerX, height - 0.025, lightZ));
    const light = new THREE.PointLight(0xfff1dc, intensity, distance, 1.3);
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
  for (const x of [minX - WALL_T / 2, maxX + WALL_T / 2]) solidWall(x, (minZ + frontZ) / 2, WALL_T, frontZ - minZ);
  const backZ = minZ - WALL_T / 2;
  if (backDoor) {
    const { xMin, xMax, height: doorH } = backDoor;
    const backDoorX = (xMin + xMax) / 2;
    for (const [from, to] of [[minX - WALL_T, xMin], [xMax, maxX + WALL_T]]) solidWall((from + to) / 2, backZ, to - from, WALL_T);
    solid(wallMat, xMax - xMin, height - doorH, WALL_T, backDoorX, (doorH + height) / 2, backZ); // lintel
    for (const jx of [xMin + FRAME_T / 2, xMax - FRAME_T / 2]) solid(frameMat, FRAME_T, doorH, WALL_T, jx, doorH / 2, backZ);
    solid(frameMat, xMax - xMin, FRAME_T, WALL_T, backDoorX, doorH - FRAME_T / 2, backZ);
  } else {
    solidWall(centerX, backZ, width + WALL_T * 2, WALL_T);
  }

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
