import * as THREE from 'three';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { hangPanelClearOf, keepLit } from './lighting';
import { addToolSpot, type ToolSpotItems } from './maintenanceCloset';
import { box, createSignTexture } from './northAnnex';
import type { PhysicsWorld } from './physics';
import { SECURITY_CAMERAS } from './securityCameras';
import type { WingPropSpot } from './staffWingLayout';

/**
 * The security room (V3C2 §3.1): the 4 m gap between the lobby's east wall
 * (room face x = 13.18) and the casino's west wall (room face x = 16.82), from
 * the North wall's lobby face to a new south wall at z = -15. Its door is in
 * the lobby's east wall, where the east pillar and its TV pair stood.
 */
export const SECURITY_ROOM_BOUNDS = {
  minX: 13.18,
  maxX: 16.82,
  minZ: -23,
  maxZ: -15.18,
  doorZMin: -18.25,
  doorZMax: -16.75,
  doorHeight: 2.6,
} as const;

/** The door shuts itself this long after nobody is in its doorway or swing. */
export const SECURITY_DOOR_CLOSE_SECONDS = 4;

/** Where a guard sits at the desk, facing the monitor wall at x = 16.82. */
export const SECURITY_DESK_SEAT = { x: 15.3, z: -20.0, yaw: Math.PI / 2 } as const;

/** Guard nav nodes: in the lobby before the door (also where reporters wait), and just inside. */
export const SECURITY_DOOR_FRONT = { x: 11.4, z: -17.5 } as const;
export const SECURITY_DOOR_INSIDE = { x: 14.4, z: -17.5 } as const;

/** The middle of the doorway through the lobby's east wall (x = 13). */
export const SECURITY_DOORWAY = {
  x: 13,
  z: (SECURITY_ROOM_BOUNDS.doorZMin + SECURITY_ROOM_BOUNDS.doorZMax) / 2,
} as const;

/** V4 E5: what guards confiscate this shift goes in here. Against the North wall, West of the desk. */
export const EVIDENCE_LOCKER: WingPropSpot = {
  id: 'evidence_locker', x: 14.0, z: -22.75, w: 0.9, d: 0.5, h: 1.9, y: 0,
  stand: { x: 14.0, z: -21.7, yaw: Math.PI },
};

/**
 * The monitor wall, facing the desk: a screen for each camera in rows of 4, the two rows at the
 * desk's height first, then the one above them. `frame` is the bezel's edge round a screen.
 */
const MONITOR_COLS = 4;
const MONITOR_ROWS_Y = [1.95, 1.45, 2.45] as const;
const MONITOR_PITCH = 0.78;
export const MONITOR_WALL = {
  screenW: 0.72,
  screenH: 0.42,
  frame: 0.02,
  backing: { y: 1.95, h: 1.6, d: MONITOR_COLS * MONITOR_PITCH + 0.1 },
  slots: MONITOR_COLS * MONITOR_ROWS_Y.length,
} as const;

/** Where each of `count` screens goes on the wall: every row centred on the desk, full or not. */
export function monitorSpots(count: number): { y: number; z: number }[] {
  if (count > MONITOR_WALL.slots) throw new Error(`The monitor wall has no room for ${count} screens`);
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / MONITOR_COLS);
    const inRow = Math.min(MONITOR_COLS, count - row * MONITOR_COLS);
    return { y: MONITOR_ROWS_Y[row], z: SECURITY_DESK_SEAT.z + (i % MONITOR_COLS - (inRow - 1) / 2) * MONITOR_PITCH };
  });
}

/** The player counts as near the room inside it or this close to the doorway centre. */
const NEAR_DOORWAY_M = 2.5;
const WALL_X = 13;
const WALL_HALF_T = 0.18;
const SOUTH_WALL_Z = -15;
const ROOM_HEIGHT = 5;
const FRAME_T = 0.06;
const FRAME_HALF_D = 0.19;

type Point = { x: number; z: number };

export function isInSecurityRoom({ x, z }: Point): boolean {
  const b = SECURITY_ROOM_BOUNDS;
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
}

export function nearSecurityRoom(p: Point): boolean {
  return isInSecurityRoom(p) ||
    Math.hypot(p.x - SECURITY_DOORWAY.x, p.z - SECURITY_DOORWAY.z) <= NEAR_DOORWAY_M;
}

/**
 * The room and what stands in it: the south wall, a door frame and the
 * `SECURITY` sign on the lobby side, a desk and chair, the monitors on the east
 * wall, the Skimmer shelf on the south wall, the evidence locker and one light. The lobby wall
 * around the doorway is built with the arcade's partitions. Disposed with the scene.
 */
export function buildSecurityRoom(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
  toolSpots: ToolSpotItems,
): { door: HingedDoor; monitorScreens: THREE.Mesh[] } {
  const { minX, maxX, minZ, maxZ, doorZMin, doorZMax, doorHeight } = SECURITY_ROOM_BOUNDS;
  const centerX = (minX + maxX) / 2;
  const doorZ = SECURITY_DOORWAY.z;

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x2c3442, roughness: 0.85, metalness: 0.1 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x8c96a3, roughness: 0.4, metalness: 0.7 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.6, metalness: 0.35 });
  const deskMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.55, metalness: 0.3 });

  /** A solid prop: its group occludes, with one collider from the floor to `height`. */
  const addProp = (name: string, prop: THREE.Group, x: number, z: number, w: number, height: number, d: number) => {
    prop.name = `security_room_${name}`;
    scene.add(prop);
    interactables.registerOccluder(prop);
    physics.addStaticBox(x, height / 2, z, w / 2, height / 2, d / 2);
  };

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(maxX - minX, maxZ - minZ),
    new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.9, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(centerX, 0.004, (minZ + maxZ) / 2);
  scene.add(floor);

  // The south wall, closing the gap between the lobby and casino walls.
  const south = box(maxX - minX + 2 * WALL_HALF_T, ROOM_HEIGHT, 2 * WALL_HALF_T, wallMat,
    centerX, ROOM_HEIGHT / 2, SOUTH_WALL_Z);
  south.name = 'security_room_south_wall';
  scene.add(south);
  interactables.registerOccluder(south);
  physics.addStaticBox(centerX, ROOM_HEIGHT / 2, SOUTH_WALL_Z, (maxX - minX) / 2 + WALL_HALF_T, ROOM_HEIGHT / 2, WALL_HALF_T);

  // Door frame through the lobby wall, solid like the annex frames.
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x8a6d1f, roughness: 0.5, metalness: 0.4 });
  const frame = (h: number, d: number, y: number, z: number) => {
    const piece = box(FRAME_HALF_D * 2, h, d, frameMat, WALL_X, y, z);
    scene.add(piece);
    interactables.registerOccluder(piece);
    physics.addStaticBox(WALL_X, y, z, FRAME_HALF_D, h / 2, d / 2);
  };
  for (const jz of [doorZMin + FRAME_T / 2, doorZMax - FRAME_T / 2]) frame(doorHeight, FRAME_T, doorHeight / 2, jz);
  frame(FRAME_T, doorZMax - doorZMin, doorHeight - FRAME_T / 2, doorZ);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 0.4),
    new THREE.MeshBasicMaterial({ map: createSignTexture('SECURITY') }),
  );
  sign.name = 'security_sign';
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(WALL_X - WALL_HALF_T - 0.02, 3.0, doorZ);
  scene.add(sign);

  // Desk against the monitor wall, the chair at the seat facing it.
  {
    const x = 16.1;
    const z = SECURITY_DESK_SEAT.z;
    const w = 0.8; // along x
    const d = 2.2; // along z
    const h = 0.76;
    const desk = new THREE.Group();
    desk.add(box(w, 0.05, d, deskMat, x, h - 0.025, z));
    for (const dz of [-d / 2 + 0.04, d / 2 - 0.04]) desk.add(box(w - 0.06, h - 0.05, 0.04, darkMat, x, (h - 0.05) / 2, z + dz));
    desk.add(box(0.03, 0.4, d - 0.1, darkMat, x + w / 2 - 0.05, h - 0.25, z));
    desk.add(box(0.18, 0.02, 0.5, darkMat, x - 0.2, h + 0.01, z)); // keyboard
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 14),
      new THREE.MeshStandardMaterial({ color: 0x1e88e5, roughness: 0.4 }));
    mug.position.set(x - 0.1, h + 0.05, z + 0.6);
    desk.add(mug);
    addProp('desk', desk, x, z, w, h, d);
  }
  {
    const { x, z } = SECURITY_DESK_SEAT;
    const chair = new THREE.Group();
    chair.name = 'security_room_chair';
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.05, 16), darkMat);
    base.position.set(x, 0.05, z);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 10), steelMat);
    post.position.set(x, 0.27, z);
    chair.add(base, post);
    chair.add(box(0.46, 0.08, 0.46, darkMat, x, 0.5, z));
    chair.add(box(0.06, 0.5, 0.44, darkMat, x - 0.22, 0.85, z)); // backrest, behind the seated guard
    scene.add(chair);
    // Solid for the player; not a nav occluder, since the guard's seat node is in it.
    physics.addStaticBox(x, 0.55, z, 0.25, 0.55, 0.25);
  }

  // The monitor wall on the east wall, facing the desk.
  const monitorScreens: THREE.Mesh[] = [];
  {
    const faceX = maxX;
    const { screenW, screenH, frame: edge, backing } = MONITOR_WALL;
    const wall = new THREE.Group();
    wall.add(box(0.03, backing.h, backing.d, darkMat, faceX - 0.015, backing.y, SECURITY_DESK_SEAT.z));
    const bezelGeometry = new THREE.BoxGeometry(0.03, screenH + 2 * edge, screenW + 2 * edge);
    const screenGeometry = new THREE.PlaneGeometry(screenW, screenH);
    monitorSpots(SECURITY_CAMERAS.length).forEach(({ y, z }, i) => {
      const bezel = new THREE.Mesh(bezelGeometry, darkMat);
      bezel.position.set(faceX - 0.045, y, z);
      wall.add(bezel);
      const screenMat = new THREE.MeshBasicMaterial({ color: 0x0b1a24 });
      keepLit(screenMat);
      const screen = new THREE.Mesh(screenGeometry, screenMat);
      screen.name = `security_monitor_${i}`;
      screen.rotation.y = -Math.PI / 2;
      screen.position.set(faceX - 0.062, y, z);
      wall.add(screen);
      monitorScreens.push(screen);
    });
    wall.name = 'security_room_monitor_wall';
    scene.add(wall);
    interactables.registerOccluder(wall);
    physics.addStaticBox(faceX - 0.035, backing.y, SECURITY_DESK_SEAT.z, 0.035, backing.h / 2, backing.d / 2);
  }

  // The Skimmer shelf: a steel shelf unit against the south wall's inside face,
  // East of where the open door leaf rests.
  {
    const x = 15.9;
    const w = 1.0; // along x
    const d = 0.4; // along z
    const h = 1.1;
    const z = maxZ - d / 2;
    const shelf = new THREE.Group();
    shelf.add(box(w, h, 0.02, steelMat, x, h / 2, maxZ - 0.01));
    for (const dx of [-w / 2 + 0.015, w / 2 - 0.015]) shelf.add(box(0.03, h, d, steelMat, x + dx, h / 2, z));
    for (const y of [0.05, 0.55, h - 0.015]) shelf.add(box(w, 0.03, d, steelMat, x, y, z));
    for (const [dx, y, color] of [[-0.3, 0.68, 0x3949ab], [0.2, 0.66, 0x6d4c41], [0.0, 0.18, 0x37474f]] as const) {
      shelf.add(box(0.26, y === 0.18 ? 0.22 : 0.2, 0.3, new THREE.MeshStandardMaterial({ color, roughness: 0.8 }),
        x + dx, y, z));
    }
    const skimmer = new THREE.Group();
    skimmer.add(box(0.2, 0.06, 0.13, new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.4, metalness: 0.6 }),
      x, h + 0.03, z));
    skimmer.add(box(0.08, 0.012, 0.05, new THREE.MeshBasicMaterial({ color: 0x00ff88 }), x, h + 0.066, z));
    shelf.add(skimmer);
    addToolSpot(scene, interactables, toolSpots, 'skimmer', shelf, skimmer);
    physics.addStaticBox(x, h / 2, z, w / 2, h / 2, d / 2);
  }

  // The evidence locker: two steel doors with their handles together, under an EVIDENCE plate.
  {
    const { id, x, z, w, d, h } = EVIDENCE_LOCKER;
    const front = z + d / 2;
    const locker = new THREE.Group();
    locker.add(box(w, h, d - 0.03, darkMat, x, h / 2, z - 0.015));
    for (const side of [-1, 1]) {
      locker.add(box(w / 2 - 0.03, h - 0.08, 0.015, steelMat, x + side * (w / 4 - 0.005), h / 2, front - 0.0225));
      locker.add(box(0.03, 0.2, 0.015, darkMat, x + side * 0.05, h * 0.5, front - 0.0075));
    }
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.6, 0.15),
      new THREE.MeshBasicMaterial({ map: createSignTexture('EVIDENCE') }),
    );
    plate.position.set(x, h - 0.25, front - 0.01);
    locker.add(plate);
    addProp(id, locker, x, z, w, h, d);
    interactables.register(id, locker);
  }

  // One cool ceiling light, its glow panel above the middle of the room.
  {
    const lightZ = -19;
    scene.add(box(1.2, 0.05, 0.3, new THREE.MeshBasicMaterial({ color: 0xe8f1ff }), centerX, ROOM_HEIGHT - 0.025, lightZ));
    const light = new THREE.PointLight(0xdfe8ff, 9, 6, 1.3);
    light.position.set(centerX, ROOM_HEIGHT - 0.6, lightZ);
    hangPanelClearOf(light, 'z', lightZ, 0.3);
    scene.add(light);
  }

  // Hung on the south jamb: the open leaf rests along the south side, clear of the way to the desk.
  const door = buildHingedDoor(scene, physics, interactables, {
    id: 'security_door',
    wall: 'east',
    zMin: doorZMin + FRAME_T,
    zMax: doorZMax - FRAME_T,
    height: doorHeight - FRAME_T,
    roomX: WALL_X + FRAME_HALF_D,
    hinge: 'south',
    color: 0x3b4a5e,
  });
  return { door, monitorScreens };
}
