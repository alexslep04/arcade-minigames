import * as THREE from 'three';
import type { InteractableManager } from './interactables';
import { box } from './northAnnex';
import type { PhysicsWorld } from './physics';

/**
 * The Lost & Found bin beside the Manager booth, where the Prize Counter kiosk
 * stood until V3C2. Its open top faces up, its label faces the lobby (-Z).
 */
export const LOST_AND_FOUND_BIN = { x: -11.6, z: -14.6, width: 0.8, height: 0.7, depth: 0.6 } as const;

/** North face of the lobby divider, behind the bin. */
const DIVIDER_FACE_Z = -13.18;
const RIM_H = 0.08;
const SLOT_H = 0.004;
const BODY_INSET = 0.02;
const SIGN = { width: 1.3, height: 0.34, y: 1.55 } as const;

function createSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#14122b';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#c9a2ff';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f1e6ff';
  ctx.font = 'bold 52px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LOST AND FOUND', 256, 66, 470);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Builds the bin (solid, occluding, `lost_and_found`) and its sign on the divider. Disposed with the scene. */
export function buildLostAndFound(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): void {
  const { x, z, width, height, depth } = LOST_AND_FOUND_BIN;
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2b3a67, roughness: 0.6, metalness: 0.3 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x1a2238, roughness: 0.4, metalness: 0.5 });
  const labelMat = new THREE.MeshBasicMaterial({ color: 0xc9a2ff });

  // A box body under a wider rim (the rim sets the footprint), and the drop slot
  // just proud of the rim (it sets the height).
  const bin = new THREE.Group();
  const rimTop = height - SLOT_H;
  const bodyH = rimTop - RIM_H;
  bin.add(box(width - BODY_INSET * 2, bodyH, depth - BODY_INSET * 2, bodyMat, 0, bodyH / 2, 0));
  bin.add(box(width, RIM_H, depth, rimMat, 0, rimTop - RIM_H / 2, 0));
  bin.add(box(width * 0.5, SLOT_H, depth * 0.3, new THREE.MeshBasicMaterial({ color: 0x05060d }),
    0, height - SLOT_H / 2, 0));
  // A glowing label band on the lobby face, inside the rim's outline.
  bin.add(box(width * 0.6, 0.12, BODY_INSET, labelMat, 0, bodyH * 0.6, -(depth - BODY_INSET) / 2));
  bin.position.set(x, 0, z);
  scene.add(bin);
  interactables.registerOccluder(bin);
  interactables.register('lost_and_found', bin);
  physics.addStaticBox(x, height / 2, z, width / 2, height / 2, depth / 2);

  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(SIGN.width, SIGN.height),
    new THREE.MeshBasicMaterial({ map: createSignTexture() }),
  );
  sign.name = 'lost_and_found_sign';
  sign.position.set(x, SIGN.y, DIVIDER_FACE_Z - 0.01);
  sign.rotation.y = Math.PI; // face the lobby (-Z)
  scene.add(sign);
}
