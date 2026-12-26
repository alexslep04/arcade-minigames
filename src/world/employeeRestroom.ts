import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { AssetRegistry } from './assets';
import { EMPLOYEE_RESTROOM_DOOR, EMPLOYEE_ROOM_BOUNDS } from './employeeRoom';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { hangPanelClearOf } from './lighting';
import { FRAME_T, NORTH_ANNEX_HEIGHT, WALL_T, addCeilingCollider, box } from './northAnnex';
import type { PhysicsWorld } from './physics';
import { STALL_LOCAL } from './stallLayout';

/**
 * The employee restroom: behind the employee room and entered only from it. Its
 * front wall is the employee room's back wall, whose face is at `maxZ`.
 * Customers and workers never use it.
 */
export const EMPLOYEE_RESTROOM_BOUNDS = {
  minX: -16.8,
  maxX: -12.2,
  minZ: -32.6,
  maxZ: EMPLOYEE_ROOM_BOUNDS.minZ - WALL_T,
} as const;

/**
 * The stall asset's origin, in the back corner against the East wall. Turned so that its local +Z,
 * toward the door, is world -X: the door is hung next to the back wall and opens along it.
 */
export const EMPLOYEE_STALL = { anchorX: -13.65, anchorZ: -31.88, rotY: -Math.PI / 2 } as const;

/** Against the East wall: `w` along Z, `d` along X. */
const SINK = { x: -12.425, z: -30.05, w: 0.6, h: 0.86, d: 0.45 } as const;
const MIRROR_Y = 1.6;

export function isInEmployeeRestroom(p: { x: number; z: number }): boolean {
  const { minX, maxX, minZ, maxZ } = EMPLOYEE_RESTROOM_BOUNDS;
  return p.x >= minX && p.x <= maxX && p.z >= minZ && p.z <= maxZ;
}

/** A world point in the stall's frame: `along` toward its door, `across` from its centre line. */
export function employeeStallLocal(p: { x: number; z: number }): { along: number; across: number } {
  return { along: EMPLOYEE_STALL.anchorX - p.x, across: p.z - EMPLOYEE_STALL.anchorZ };
}

/** The world point there in the stall's frame: the inverse of `employeeStallLocal`. */
export function employeeStallPoint(along: number, across = 0): { x: number; z: number } {
  return { x: EMPLOYEE_STALL.anchorX - along, z: EMPLOYEE_STALL.anchorZ + across };
}

/**
 * The employee restroom: its shell, one stall, a sink with a mirror, and the
 * bathroom door in the employee room's back wall. Disposed with the scene.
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

  // Floor collider under the room and its three walls, top at y = -0.05, up to the employee room's.
  physics.addStaticBox(centerX, -0.3, (minZ - WALL_T + maxZ) / 2,
    (maxX - minX) / 2 + WALL_T, 0.25, (maxZ - minZ + WALL_T) / 2);

  // The tiles run on through the doorway to the employee room's floor.
  const floorMaxZ = EMPLOYEE_ROOM_BOUNDS.minZ;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(maxX - minX, floorMaxZ - minZ),
    new THREE.MeshStandardMaterial({ color: 0x8fa3ad, roughness: 0.55, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(centerX, 0.004, (minZ + floorMaxZ) / 2);
  scene.add(floor);
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(maxX - minX, maxZ - minZ),
    new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.9 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(centerX, height, centerZ);
  scene.add(ceiling);
  addCeilingCollider(physics, EMPLOYEE_RESTROOM_BOUNDS, maxZ);
  scene.add(box(1.2, 0.05, 0.3, new THREE.MeshBasicMaterial({ color: 0xfff4e0 }), centerX, height - 0.025, centerZ));
  const light = new THREE.PointLight(0xfff1dc, 13, 7.5, 1.3);
  light.position.set(centerX, height - 0.3, centerZ);
  hangPanelClearOf(light, 'z', centerZ, 0.3);
  scene.add(light);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5d7480, roughness: 0.7, metalness: 0.1 });
  const wall = (w: number, d: number, x: number, z: number) => {
    const mesh = box(w, height, d, wallMat, x, height / 2, z);
    scene.add(mesh);
    interactables.registerOccluder(mesh);
    physics.addStaticBox(x, height / 2, z, w / 2, height / 2, d / 2);
  };
  // The side walls stop at the employee room's back wall, which closes the front.
  for (const x of [minX - WALL_T / 2, maxX + WALL_T / 2]) wall(WALL_T, maxZ - minZ, x, centerZ);
  wall(maxX - minX + WALL_T * 2, WALL_T, centerX, minZ - WALL_T / 2);

  const stall = await buildStall(scene, physics, interactables, assets);
  buildSink(scene, physics, interactables);

  // Hung on the West jamb: the leaf opens into the restroom towards the near side wall, clear of the stall.
  const door = buildHingedDoor(scene, physics, interactables, {
    id: 'employee_restroom_door',
    xMin: EMPLOYEE_RESTROOM_DOOR.xMin + FRAME_T,
    xMax: EMPLOYEE_RESTROOM_DOOR.xMax - FRAME_T,
    height: EMPLOYEE_RESTROOM_DOOR.height - FRAME_T,
    roomZ: maxZ,
    hinge: 'west',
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

  /** A collider in the stall's frame, `half.up` tall each way from the middle and standing on the floor. */
  const solid = (along: number, across: number, half: { along: number; across: number; up: number }) => {
    const { x, z } = employeeStallPoint(along, across);
    return physics.addStaticBox(x, half.up, z, half.along, half.up, half.across);
  };
  for (const side of [-1, 1]) solid(partitionZ, side * halfWidth, partitionHalf);
  solid(toiletZ, 0, toiletHalf);

  const pivot = stall.getObjectByName('stall_door_pivot');
  if (!pivot) throw new Error('bathroom_stall has no stall_door_pivot');
  interactables.register('employee_stall_door', pivot);
  const collider = solid(doorZ, 0, doorHalf);
  return { pivot, collider };
}

/** The sink against the East wall, its mirror above it. */
function buildSink(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): void {
  const { x, z, w, h, d } = SINK;
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.18, metalness: 0.9 });
  const sink = new THREE.Group();
  sink.name = 'employee_restroom_sink';
  sink.add(box(d, h, w, new THREE.MeshStandardMaterial({ color: 0x3b4d5e, roughness: 0.35, metalness: 0.15 }),
    x, h / 2, z));
  const basin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.13, 0.06, 16),
    new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.2, metalness: 0.05 }),
  );
  basin.position.set(x - 0.02, h + 0.01, z);
  sink.add(basin);
  sink.add(box(0.12, 0.14, 0.04, chromeMat, x + d / 2 - 0.06, h + 0.07, z));
  scene.add(sink);
  interactables.registerOccluder(sink);
  physics.addStaticBox(x, h / 2, z, d / 2, h / 2, w / 2);

  const { maxX } = EMPLOYEE_RESTROOM_BOUNDS;
  scene.add(box(0.03, 0.9, w, chromeMat, maxX - 0.015, MIRROR_Y, z));
  const mirror = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.08, 0.82),
    new THREE.MeshStandardMaterial({
      color: 0xcfe8f7, roughness: 0.06, metalness: 0.94, emissive: 0x162a38, emissiveIntensity: 0.35,
    }),
  );
  mirror.name = 'employee_restroom_mirror';
  mirror.rotation.y = -Math.PI / 2;
  mirror.position.set(maxX - 0.035, MIRROR_Y, z);
  scene.add(mirror);
}
