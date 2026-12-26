import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { AssetRegistry } from './assets';
import { EMPLOYEE_RESTROOM_DOOR, EMPLOYEE_ROOM_BOUNDS } from './employeeRoom';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { hangPanelClearOf } from './lighting';
import { FRAME_T, LOBBY_FACE_INSET, NORTH_ANNEX_HEIGHT, NORTH_WALL_BACK_Z, WALL_T, addCeilingCollider, box } from './northAnnex';
import type { PhysicsWorld } from './physics';
import { STALL_LOCAL } from './stallLayout';

/**
 * The employee restroom: an annex behind the North wall, West of the employee
 * room and entered only from it. Its east wall is the employee room's west
 * wall. `maxZ` is the lobby face of the North wall. Customers and workers never
 * use it.
 */
export const EMPLOYEE_RESTROOM_BOUNDS = {
  minX: -16.8,
  maxX: -14.54,
  minZ: -27.0,
  maxZ: -23.0,
} as const;

/** The stall asset's origin. Unturned: its local +Z, toward the door, is world +Z. */
export const EMPLOYEE_STALL = { anchorX: -16.08, anchorZ: -25.55, rotY: 0 } as const;

const SINK = { x: -14.95, z: -23.725, w: 0.6, h: 0.86, d: 0.45 } as const;
const MIRROR_Y = 1.6;

export function isInEmployeeRestroom(p: { x: number; z: number }): boolean {
  const { minX, maxX, minZ, maxZ } = EMPLOYEE_RESTROOM_BOUNDS;
  return p.x >= minX && p.x <= maxX && p.z >= minZ && p.z <= maxZ;
}

/** A world point in the stall's frame: `along` toward its door, `across` from its centre line. */
export function employeeStallLocal(p: { x: number; z: number }): { along: number; across: number } {
  return { along: p.z - EMPLOYEE_STALL.anchorZ, across: p.x - EMPLOYEE_STALL.anchorX };
}

/**
 * The employee restroom: its shell, one stall, a sink with a mirror, and the
 * bathroom door in the employee room's west wall. Disposed with the scene.
 * Returns both doors for the world's door registry.
 */
export async function buildEmployeeRestroom(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
  assets: Pick<AssetRegistry, 'instantiate'>,
): Promise<{ door: HingedDoor; stall: { pivot: THREE.Object3D; collider: RAPIER.Collider } }> {
  const { minX, maxX, minZ, maxZ } = EMPLOYEE_RESTROOM_BOUNDS;
  const height = NORTH_ANNEX_HEIGHT;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;

  // Floor collider under the room and its two walls, top at y = -0.05.
  physics.addStaticBox((minX - WALL_T + maxX) / 2, -0.3, (minZ - WALL_T + maxZ) / 2,
    (maxX - minX + WALL_T) / 2, 0.25, (maxZ - minZ + WALL_T) / 2);

  // The tiles run on through the doorway to the employee room's floor.
  const floorMaxX = EMPLOYEE_ROOM_BOUNDS.minX;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(floorMaxX - minX, maxZ - minZ),
    new THREE.MeshStandardMaterial({ color: 0x8fa3ad, roughness: 0.55, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((minX + floorMaxX) / 2, 0.004, centerZ);
  scene.add(floor);
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(maxX - minX, maxZ - minZ),
    new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.9 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(centerX, height, centerZ);
  scene.add(ceiling);
  addCeilingCollider(physics, EMPLOYEE_RESTROOM_BOUNDS);
  const lightZ = (minZ + NORTH_WALL_BACK_Z) / 2;
  scene.add(box(1.2, 0.05, 0.3, new THREE.MeshBasicMaterial({ color: 0xfff4e0 }), centerX, height - 0.025, lightZ));
  const light = new THREE.PointLight(0xfff1dc, 10, 7, 1.3);
  light.position.set(centerX, height - 0.3, lightZ);
  hangPanelClearOf(light, 'z', lightZ, 0.3);
  scene.add(light);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5d7480, roughness: 0.7, metalness: 0.1 });
  const wall = (w: number, d: number, x: number, z: number, collides = true) => {
    const mesh = box(w, height, d, wallMat, x, height / 2, z);
    scene.add(mesh);
    interactables.registerOccluder(mesh);
    if (collides) physics.addStaticBox(x, height / 2, z, w / 2, height / 2, d / 2);
  };
  const frontZ = maxZ - LOBBY_FACE_INSET;
  wall(WALL_T, frontZ - minZ, minX - WALL_T / 2, (minZ + frontZ) / 2);
  // The back wall closes the west corner and meets the employee room's back wall.
  wall(maxX - minX + WALL_T, WALL_T, (minX - WALL_T + maxX) / 2, minZ - WALL_T / 2);
  // The room's face of the North wall, whose own collider is behind it.
  wall(maxX - minX, frontZ - NORTH_WALL_BACK_Z, centerX, (NORTH_WALL_BACK_Z + frontZ) / 2, false);

  const stall = await buildStall(scene, physics, interactables, assets);
  buildSink(scene, physics, interactables);

  // Hung on the South jamb: the leaf opens into the employee room, away from the lockers.
  const door = buildHingedDoor(scene, physics, interactables, {
    id: 'employee_restroom_door',
    wall: 'east',
    zMin: EMPLOYEE_RESTROOM_DOOR.zMin + FRAME_T,
    zMax: EMPLOYEE_RESTROOM_DOOR.zMax - FRAME_T,
    height: EMPLOYEE_RESTROOM_DOOR.height - FRAME_T,
    roomX: EMPLOYEE_ROOM_BOUNDS.minX,
    hinge: 'south',
    color: 0x3f6c85,
  });
  return { door, stall };
}

/** The stall, with the same partition, toilet and door colliders as the public ones. */
async function buildStall(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
  assets: Pick<AssetRegistry, 'instantiate'>,
): Promise<{ pivot: THREE.Object3D; collider: RAPIER.Collider }> {
  const { anchorX, anchorZ, rotY } = EMPLOYEE_STALL;
  const { halfWidth, partitionZ, partitionHalf, doorZ, doorHalf, toiletZ, toiletHalf } = STALL_LOCAL;
  const stall = await assets.instantiate('bathroom_stall');
  stall.position.set(anchorX, 0, anchorZ);
  stall.rotation.y = rotY;
  scene.add(stall);
  interactables.registerOccluder(stall);

  for (const side of [-1, 1]) {
    physics.addStaticBox(anchorX + side * halfWidth, partitionHalf.up, anchorZ + partitionZ,
      partitionHalf.across, partitionHalf.up, partitionHalf.along);
  }
  physics.addStaticBox(anchorX, toiletHalf.up, anchorZ + toiletZ, toiletHalf.across, toiletHalf.up, toiletHalf.along);

  const pivot = stall.getObjectByName('stall_door_pivot');
  if (!pivot) throw new Error('bathroom_stall has no stall_door_pivot');
  interactables.register('employee_stall_door', pivot);
  const collider = physics.addStaticBox(anchorX, doorHalf.up, anchorZ + doorZ,
    doorHalf.across, doorHalf.up, doorHalf.along);
  return { pivot, collider };
}

/** The sink against the North wall, its mirror above it. */
function buildSink(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): void {
  const { x, z, w, h, d } = SINK;
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.18, metalness: 0.9 });
  const sink = new THREE.Group();
  sink.name = 'employee_restroom_sink';
  sink.add(box(w, h, d, new THREE.MeshStandardMaterial({ color: 0x3b4d5e, roughness: 0.35, metalness: 0.15 }),
    x, h / 2, z));
  const basin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.13, 0.06, 16),
    new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.2, metalness: 0.05 }),
  );
  basin.position.set(x, h + 0.01, z - 0.02);
  sink.add(basin);
  sink.add(box(0.04, 0.14, 0.12, chromeMat, x, h + 0.07, z + d / 2 - 0.06));
  scene.add(sink);
  interactables.registerOccluder(sink);
  physics.addStaticBox(x, h / 2, z, w / 2, h / 2, d / 2);

  scene.add(box(w, 0.9, 0.03, chromeMat, x, MIRROR_Y, NORTH_WALL_BACK_Z - 0.015));
  const mirror = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.08, 0.82),
    new THREE.MeshStandardMaterial({
      color: 0xcfe8f7, roughness: 0.06, metalness: 0.94, emissive: 0x162a38, emissiveIntensity: 0.35,
    }),
  );
  mirror.name = 'employee_restroom_mirror';
  mirror.rotation.y = Math.PI;
  mirror.position.set(x, MIRROR_Y, NORTH_WALL_BACK_Z - 0.035);
  scene.add(mirror);
}
