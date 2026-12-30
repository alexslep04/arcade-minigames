import * as THREE from 'three';
import { ELECTRICAL_CAMERA_PANEL, ELECTRICAL_DOORS, ELECTRICAL_MAIN_PANEL } from './basementLayout';
import { floorGroup } from './floorView';
import type { HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { box } from './northAnnex';
import type { PhysicsWorld } from './physics';
import { buildFramedDoor } from './stairs';

const LEAF_COLOR = 0x8a6a1f;

/**
 * What is in the electrical room (V4F, in the basement since V7): its two keycard doors and, on the
 * back wall, the two panels. The basement builds its walls, its ceiling and its lamp.
 */
export function buildElectricalRoom(
  scene: THREE.Object3D, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager,
): { doors: HingedDoor[] } {
  const root = floorGroup(scene, -1);
  // A steel case with its door proud of it, and a lever or a lamp strip.
  const caseMat = new THREE.MeshStandardMaterial({ color: 0x5d6672, roughness: 0.45, metalness: 0.6 });
  const coverMat = new THREE.MeshStandardMaterial({ color: 0x8c96a3, roughness: 0.4, metalness: 0.7 });
  const lever = { material: new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.5 }), w: 0.08, h: 0.3 };
  const lamps = { material: new THREE.MeshBasicMaterial({ color: 0x4cc9f0 }), w: ELECTRICAL_CAMERA_PANEL.w - 0.3, h: 0.05 };
  for (const [spot, detail] of [[ELECTRICAL_MAIN_PANEL, lever], [ELECTRICAL_CAMERA_PANEL, lamps]] as const) {
    const { id, x, z, w, d, h, y } = spot;
    const front = z + d / 2;
    const midY = y + h / 2;
    const panel = box(w, h, d, caseMat, x, midY, z);
    panel.name = id;
    root.add(panel,
      box(w - 0.12, h - 0.12, 0.012, coverMat, x, midY, front + 0.006),
      box(detail.w, detail.h, 0.02, detail.material, x, midY + h / 4, front + 0.022));
    interactables.registerOccluder(panel);
    interactables.register(id, panel);
    physics.addStaticBox(x, midY, z, w / 2, h / 2, d / 2);
  }
  return { doors: ELECTRICAL_DOORS.map((door) => buildFramedDoor(door, root, physics, interactables, LEAF_COLOR)) };
}
