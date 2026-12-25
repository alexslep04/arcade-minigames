import * as THREE from 'three';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { box, buildNorthAnnexShell, createSignTexture, type SideDoorway } from './northAnnex';
import type { PhysicsWorld } from './physics';

/**
 * The employee room: an exterior annex behind the North wall, just West of the
 * maintenance room (their side walls stand back to back). The employee
 * restroom opens off its west wall. `maxZ` is the lobby face of the North wall.
 */
export const EMPLOYEE_ROOM_BOUNDS = {
  minX: -14.2,
  maxX: -9.68,
  minZ: -27,
  maxZ: -23,
  doorXMin: -13.4,
  doorXMax: -11.9,
  doorHeight: 2.6,
} as const;

/** The employee restroom's doorway in the room's west wall, left of the lockers. */
export const EMPLOYEE_RESTROOM_DOOR: SideDoorway = { zMin: -26.4, zMax: -25.2, height: 2.4 };

const LOCKER_COUNT = 6;
const LOCKER_W = 0.45;
const LOCKER_H = 1.9;
const LOCKER_D = 0.5;
/** The player's locker, straight ahead of the doorway. */
const YOUR_LOCKER_INDEX = 3;

function createNameplateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fdf6e3';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#1b1d22';
  ctx.font = 'bold 44px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('YOU', 64, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * The employee room annex, its door, and what stands in it: six lockers on the
 * back wall (one marked YOU), a bench, a table and a noticeboard. Disposed with
 * the scene. Returns the door for the world's door registry.
 */
export function buildEmployeeRoom(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): HingedDoor {
  const { minX, maxX, minZ } = EMPLOYEE_ROOM_BOUNDS;
  const opening = buildNorthAnnexShell(scene, physics, interactables, EMPLOYEE_ROOM_BOUNDS,
    { sign: 'EMPLOYEES', floor: 0x5a4f45, wall: 0x4a5a66, frame: 0x8a6d1f }, EMPLOYEE_RESTROOM_DOOR);
  {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 0.3),
      new THREE.MeshBasicMaterial({ map: createSignTexture('BATHROOM') }),
    );
    sign.name = 'employee_restroom_sign';
    sign.rotation.y = Math.PI / 2;
    sign.position.set(minX + 0.02, 2.75, (EMPLOYEE_RESTROOM_DOOR.zMin + EMPLOYEE_RESTROOM_DOOR.zMax) / 2);
    scene.add(sign);
  }

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x8c96a3, roughness: 0.4, metalness: 0.7 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.7, metalness: 0.3 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9a7148, roughness: 0.75 });
  /** Adds a solid prop: its group is an occluder, with one collider from the floor to `height`. */
  const addProp = (name: string, prop: THREE.Group, x: number, z: number, w: number, height: number, d: number) => {
    prop.name = `employee_room_${name}`;
    scene.add(prop);
    interactables.registerOccluder(prop);
    physics.addStaticBox(x, height / 2, z, w / 2, height / 2, d / 2);
  };

  // Lockers side by side from the West wall along the back wall.
  const lockerMat = new THREE.MeshStandardMaterial({ color: 0x3d5a80, roughness: 0.5, metalness: 0.45 });
  const yourMat = new THREE.MeshStandardMaterial({ color: 0xe0752d, roughness: 0.5, metalness: 0.35 });
  const lockerZ = minZ + LOCKER_D / 2;
  const doorZ = minZ + LOCKER_D + 0.01;
  for (let i = 0; i < LOCKER_COUNT; i++) {
    const x = minX + LOCKER_W * (i + 0.5);
    const yours = i === YOUR_LOCKER_INDEX;
    const locker = new THREE.Group();
    locker.add(box(LOCKER_W, LOCKER_H, LOCKER_D, darkMat, x, LOCKER_H / 2, lockerZ));
    locker.add(box(LOCKER_W - 0.03, LOCKER_H - 0.1, 0.02, yours ? yourMat : lockerMat, x, LOCKER_H / 2 + 0.02, doorZ));
    for (const y of [1.66, 1.71, 1.76]) locker.add(box(0.24, 0.015, 0.01, darkMat, x, y, doorZ + 0.012));
    locker.add(box(0.025, 0.14, 0.03, steelMat, x + 0.15, 1.0, doorZ + 0.025));
    if (yours) {
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(0.26, 0.13),
        new THREE.MeshBasicMaterial({ map: createNameplateTexture() }),
      );
      plate.position.set(x, 1.5, doorZ + 0.012);
      locker.add(plate);
      interactables.register('employee_locker', locker);
    }
    addProp('locker', locker, x, lockerZ, LOCKER_W, LOCKER_H, LOCKER_D);
  }

  // Bench along the East wall.
  {
    const x = maxX - 0.2;
    const z = -24.9;
    const bench = new THREE.Group();
    bench.add(box(0.4, 0.06, 1.4, woodMat, x, 0.45, z));
    for (const dz of [-0.55, 0.55]) bench.add(box(0.34, 0.42, 0.06, steelMat, x, 0.21, z + dz));
    addProp('bench', bench, x, z, 0.4, 0.48, 1.4);
  }

  // Table in the back corner beside the lockers, with a mug, the noticeboard above it.
  const tableX = -10.5;
  {
    const z = minZ + 0.35;
    const table = new THREE.Group();
    table.add(box(1.2, 0.05, 0.7, woodMat, tableX, 0.725, z));
    for (const dx of [-0.55, 0.55]) {
      for (const dz of [-0.3, 0.3]) table.add(box(0.05, 0.7, 0.05, steelMat, tableX + dx, 0.35, z + dz));
    }
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 14),
      new THREE.MeshStandardMaterial({ color: 0xff2a9d, roughness: 0.4 }));
    mug.position.set(tableX + 0.32, 0.8, z + 0.08);
    table.add(mug);
    addProp('table', table, tableX, z, 1.2, 0.75, 0.7);
  }
  {
    const board = new THREE.Group();
    board.name = 'employee_room_noticeboard';
    board.add(box(1.3, 0.85, 0.03, woodMat, tableX, 1.6, minZ + 0.015));
    board.add(box(1.2, 0.75, 0.01, new THREE.MeshStandardMaterial({ color: 0xc79a62, roughness: 1 }),
      tableX, 1.6, minZ + 0.035));
    const notes: [number, number, number, number, number][] = [
      [-0.4, 0.12, 0.22, 0.3, 0xfdf6e3], [-0.08, 0.16, 0.2, 0.2, 0xffe066], [0.3, 0.1, 0.3, 0.38, 0xe8f1ff],
      [-0.12, -0.18, 0.28, 0.2, 0xffb3c6], [-0.46, -0.22, 0.16, 0.16, 0xb9fbc0],
    ];
    for (const [dx, dy, w, h, color] of notes) {
      board.add(box(w, h, 0.004, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
        tableX + dx, 1.6 + dy, minZ + 0.042));
    }
    scene.add(board);
  }

  // Hung on the West jamb: the leaf opens towards the near side wall, clear of the lockers.
  return buildHingedDoor(scene, physics, interactables,
    { id: 'employee_door', ...opening, hinge: 'west', color: 0x2f5d73 });
}
