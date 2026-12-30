import * as THREE from 'three';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { NORTH_WALL_BACK_Z, box, buildNorthAnnexShell, createSignTexture, type BackDoorway } from './northAnnex';
import type { PhysicsWorld } from './physics';
import { BREAK_ROOM_WING_DOOR } from './staffWingLayout';
import { addFittedColliders, buildSofa } from './tokenTapLounge';

/**
 * The employee room, which the player knows as the Break Room: an exterior
 * annex behind the North wall, just West of the maintenance room (their side
 * walls stand back to back) and just East of the staff wing, with a door to its
 * hallway (V7, built with the wing). The employee
 * restroom is behind it, off its back wall. `maxZ` is the lobby face of the
 * North wall.
 */
export const EMPLOYEE_ROOM_BOUNDS = {
  minX: -16.8,
  maxX: -9.68,
  minZ: -28.6,
  maxZ: -23,
  doorXMin: -13.4,
  doorXMax: -11.9,
  doorHeight: 2.6,
} as const;

/** The employee restroom's doorway in the room's back wall, left of the lockers. */
export const EMPLOYEE_RESTROOM_DOOR: BackDoorway = { xMin: -15.9, xMax: -14.7, height: 2.4 };

/** A little to the front: the restroom's light reaches the back of the room too. */
const LIGHT = { intensity: 14, distance: 9.5, z: -25.6 } as const;

const LOCKER_COUNT = 6;
const LOCKER_W = 0.45;
const LOCKER_H = 1.9;
const LOCKER_D = 0.5;
/** The West side of the first locker, clear of the restroom's doorway. */
const LOCKERS_MIN_X = -14.2;
/** The player's locker, straight ahead of the doorway. */
const YOUR_LOCKER_INDEX = 3;

/** Against the front wall between the doorway and the East wall, facing the TV across the room. */
export const EMPLOYEE_COUCH = { x: -10.59, z: NORTH_WALL_BACK_Z - 0.425, width: 1.7, depth: 0.85, seatH: 0.45, backH: 0.85, backD: 0.2, armW: 0.14, armH: 0.6 } as const;
/** Along the West wall, past the open door's leaf. */
export const EMPLOYEE_BENCH = { x: EMPLOYEE_ROOM_BOUNDS.minX + 0.2, z: -26.0, w: 0.4, d: 1.4, seatH: 0.48 } as const;
/** On the back wall East of the lockers, its bottom edge over anyone's step beneath it. */
const TV = { x: EMPLOYEE_COUCH.x, y: 2.15, width: 1.5, height: 1.5 * 9 / 16, bezel: 0.05, depth: 0.06 } as const;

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
 * The guidebook, open at two pages, its underside at the origin and its foot toward a reader to the West.
 * It lies on the solid table like the mug, so it is no occluder and has no collider. The gold ribbon
 * shines a little on its own: hiding spots glint with a sparkle, which this never has.
 */
function buildGuidebookProp(): THREE.Group {
  const book = new THREE.Group();
  book.name = 'employee_room_guidebook';
  const coverMat = new THREE.MeshStandardMaterial({ color: 0x1f6f78, roughness: 0.6 });
  const pageMat = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.9 });
  const inkMat = new THREE.MeshStandardMaterial({ color: 0x4a4f63, roughness: 0.9 });
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: 0xffc83d, roughness: 0.35, metalness: 0.5, emissive: 0xffa600, emissiveIntensity: 0.35,
  });
  book.add(box(0.32, 0.01, 0.46, coverMat, 0, 0.005, 0));
  for (const side of [-1, 1]) {
    const page = box(0.29, 0.02, 0.21, pageMat, 0, 0.02, side * 0.109);
    page.name = 'guidebook_page';
    book.add(page);
    // A heading, then lines of text down the page, toward the reader.
    book.add(box(0.016, 0.002, 0.11, coverMat, 0.11, 0.031, side * 0.109));
    for (let i = 0; i < 6; i++) {
      book.add(box(0.006, 0.002, i === 5 ? 0.09 : 0.16, inkMat, 0.075 - i * 0.032, 0.031, side * 0.109));
    }
  }
  book.add(box(0.31, 0.003, 0.012, ribbonMat, -0.003, 0.032, 0));
  return book;
}

/**
 * The employee room annex, its door, and what stands in it: six lockers on the
 * back wall (one marked YOU), a bench along the West wall, a table with the
 * guidebook under a noticeboard at the East wall, and a couch at the front wall. Disposed with the
 * scene. Returns the door for the world's door registry.
 */
export function buildEmployeeRoom(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): HingedDoor {
  const { minX, maxX, minZ } = EMPLOYEE_ROOM_BOUNDS;
  const opening = buildNorthAnnexShell(scene, physics, interactables, EMPLOYEE_ROOM_BOUNDS,
    { sign: 'BREAK ROOM', floor: 0x5a4f45, wall: 0x4a5a66, frame: 0x8a6d1f, light: LIGHT },
    EMPLOYEE_RESTROOM_DOOR, { sideDoor: { side: 'west', ...BREAK_ROOM_WING_DOOR } });
  // The way through to the staff hallway: the floor between the two rooms' own, and the sign on this side.
  {
    const { min, max, outside, height } = BREAK_ROOM_WING_DOOR;
    const threshold = new THREE.Mesh(new THREE.PlaneGeometry(minX - outside, max - min),
      new THREE.MeshStandardMaterial({ color: 0x5a4f45, roughness: 0.9, metalness: 0.05 }));
    threshold.name = 'break_room_threshold';
    threshold.rotation.x = -Math.PI / 2;
    threshold.position.set((outside + minX) / 2, 0.004, (min + max) / 2);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshBasicMaterial({ map: createSignTexture('HALLWAY') }));
    sign.name = 'break_room_hallway_sign';
    sign.position.set(minX + 0.02, height + 0.3, (min + max) / 2);
    sign.rotation.y = Math.PI / 2;
    scene.add(threshold, sign);
  }
  {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 0.3),
      new THREE.MeshBasicMaterial({ map: createSignTexture('BATHROOM') }),
    );
    sign.name = 'employee_restroom_sign';
    sign.position.set((EMPLOYEE_RESTROOM_DOOR.xMin + EMPLOYEE_RESTROOM_DOOR.xMax) / 2, 2.75, minZ + 0.02);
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

  // Lockers side by side along the back wall, from the restroom's doorway eastward.
  const lockerMat = new THREE.MeshStandardMaterial({ color: 0x3d5a80, roughness: 0.5, metalness: 0.45 });
  const yourMat = new THREE.MeshStandardMaterial({ color: 0xe0752d, roughness: 0.5, metalness: 0.35 });
  const lockerZ = minZ + LOCKER_D / 2;
  const doorZ = minZ + LOCKER_D + 0.01;
  for (let i = 0; i < LOCKER_COUNT; i++) {
    const x = LOCKERS_MIN_X + LOCKER_W * (i + 0.5);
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

  {
    const { x, z, w, d, seatH } = EMPLOYEE_BENCH;
    const bench = new THREE.Group();
    bench.add(box(w, 0.06, d, woodMat, x, seatH - 0.03, z));
    for (const dz of [-0.55, 0.55]) bench.add(box(0.34, 0.42, 0.06, steelMat, x, 0.21, z + dz));
    addProp('bench', bench, x, z, w, seatH, d);
  }

  // Table against the East wall, with a mug, the noticeboard above it.
  const tableZ = -26.0;
  {
    const x = maxX - 0.35;
    const table = new THREE.Group();
    table.add(box(0.7, 0.05, 1.2, woodMat, x, 0.725, tableZ));
    for (const dx of [-0.3, 0.3]) {
      for (const dz of [-0.55, 0.55]) table.add(box(0.05, 0.7, 0.05, steelMat, x + dx, 0.35, tableZ + dz));
    }
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 14),
      new THREE.MeshStandardMaterial({ color: 0xff2a9d, roughness: 0.4 }));
    mug.position.set(x - 0.08, 0.8, tableZ + 0.32);
    table.add(mug);
    addProp('table', table, x, tableZ, 0.7, 0.75, 1.2);

    const book = buildGuidebookProp();
    book.position.set(x - 0.07, 0.75, tableZ - 0.1);
    scene.add(book);
    interactables.register('guidebook', book);
  }
  {
    const board = new THREE.Group();
    board.name = 'employee_room_noticeboard';
    // Built facing +Z, its middle at the origin, then hung on the East wall facing -X.
    board.position.set(maxX, 1.6, tableZ);
    board.rotation.y = -Math.PI / 2;
    board.add(box(1.3, 0.85, 0.03, woodMat, 0, 0, 0.015));
    board.add(box(1.2, 0.75, 0.01, new THREE.MeshStandardMaterial({ color: 0xc79a62, roughness: 1 }), 0, 0, 0.035));
    const notes: [number, number, number, number, number][] = [
      [-0.4, 0.12, 0.22, 0.3, 0xfdf6e3], [-0.08, 0.16, 0.2, 0.2, 0xffe066], [0.3, 0.1, 0.3, 0.38, 0xe8f1ff],
      [-0.12, -0.18, 0.28, 0.2, 0xffb3c6], [-0.46, -0.22, 0.16, 0.16, 0xb9fbc0],
    ];
    for (const [dx, dy, w, h, color] of notes) {
      board.add(box(w, h, 0.004, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }), dx, dy, 0.042));
    }
    scene.add(board);
  }

  // Couch in the corner East of the doorway, its back to the front wall.
  {
    const { group, parts } = buildSofa(EMPLOYEE_COUCH.width, EMPLOYEE_COUCH.depth, EMPLOYEE_COUCH,
      new THREE.MeshStandardMaterial({ color: 0x7a4a2b, roughness: 0.85 }),
      new THREE.MeshStandardMaterial({ color: 0x96603a, roughness: 0.9 }), 2);
    group.name = 'employee_room_couch';
    group.position.set(EMPLOYEE_COUCH.x, 0, EMPLOYEE_COUCH.z);
    group.rotation.y = Math.PI;
    scene.add(group);
    interactables.registerOccluder(group);
    addFittedColliders(physics, parts);
  }

  // Hung on the West jamb: the leaf opens clear of the lockers, the bench and the way to the restroom.
  return buildHingedDoor(scene, physics, interactables,
    { id: 'employee_door', ...opening, hinge: 'west', color: 0x2f5d73 });
}

/**
 * The TV facing the couch. It shares the lounge TV's `picture`, so it draws nothing of its own and goes
 * dark with that one in an outage. Disposed with the scene.
 */
export function hangEmployeeRoomTv(scene: THREE.Scene, picture: THREE.Material): void {
  const { x, y, width, height, bezel, depth } = TV;
  const tv = new THREE.Group();
  tv.name = 'employee_room_tv';
  tv.position.set(x, y, EMPLOYEE_ROOM_BOUNDS.minZ + 0.005);
  tv.add(box(width + 2 * bezel, height + 2 * bezel, depth,
    new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.25, metalness: 0.4 }), 0, 0, depth / 2));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(width, height), picture);
  screen.name = 'employee_room_tv_screen';
  screen.position.z = depth + 0.002;
  tv.add(screen);
  scene.add(tv);
}
