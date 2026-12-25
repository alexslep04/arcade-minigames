import * as THREE from 'three';
import type { StaffState, ToolId } from '../sim/types';
import type { InteractableManager } from './interactables';
import type { PhysicsWorld } from './physics';

/**
 * The maintenance closet: an exterior annex behind the North wall (z = -23),
 * entered through an open doorway from the lobby, near the manager booth.
 * Everything West of it on the North wall stays free for V3D's staff wing.
 * `maxZ` is the lobby face of the North wall (0.5 m thick, to z = -23.5).
 */
export const MAINTENANCE_CLOSET_BOUNDS = {
  minX: -9.0,
  maxX: -5.5,
  minZ: -26.4,
  maxZ: -23.0,
  doorXMin: -7.95,
  doorXMax: -6.45,
  doorHeight: 2.6,
} as const;

const CLOSET_HEIGHT = 3.2;
const DOOR_HEIGHT = MAINTENANCE_CLOSET_BOUNDS.doorHeight;
const WALL_T = 0.34;
/** The closet face of the North wall. */
const NORTH_WALL_BACK_Z = -23.5;

type StaticBoxes = Pick<PhysicsWorld, 'addStaticBox'>;
type ToolCarried = Pick<StaffState, 'heldTool'>;

/**
 * Each tool's item mesh on its home spot: shown while the tool is on the spot,
 * hidden while carried. `sync` is cheap per frame and writes only on change.
 */
export class ToolSpotItems {
  private readonly items = new Map<ToolId, THREE.Object3D>();
  private readonly shown = new Map<ToolId, boolean>();

  add(tool: ToolId, item: THREE.Object3D): void {
    this.items.set(tool, item);
    this.shown.set(tool, item.visible);
  }

  sync(staff: ToolCarried): void {
    for (const [tool, item] of this.items) {
      const show = staff.heldTool !== tool;
      if (this.shown.get(tool) === show) continue;
      this.shown.set(tool, show);
      item.visible = show;
    }
  }
}

/** Registers a tool's home spot as a solid, promptable prop showing `item`. */
function addToolSpot(
  scene: THREE.Scene,
  interactables: InteractableManager,
  toolSpots: ToolSpotItems,
  tool: ToolId,
  spot: THREE.Group,
  item: THREE.Object3D,
): void {
  spot.name = `tool_spot_${tool}`;
  item.name = `tool_item_${tool}`;
  scene.add(spot);
  interactables.registerOccluder(spot);
  interactables.register(`tool_spot_${tool}`, spot);
  toolSpots.add(tool, item);
}

function box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

function createClosetSignTexture(): THREE.CanvasTexture {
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
  ctx.fillText('MAINTENANCE', 256, 66, 460);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * The closet annex (floor collider extension, walls, ceiling, light, sign) and
 * its three tool spots: the tool rack (toolkit), the mop bucket (mop) and the
 * open locker (skimmer). The lobby side of the North wall and its doorway gap
 * are built with the room shell. Disposed with the scene.
 */
export function buildMaintenanceCloset(
  scene: THREE.Scene,
  physics: StaticBoxes,
  interactables: InteractableManager,
  toolSpots: ToolSpotItems,
): void {
  const { minX, maxX, minZ, maxZ, doorXMin, doorXMax } = MAINTENANCE_CLOSET_BOUNDS;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const doorX = (doorXMin + doorXMax) / 2;

  // Floor collider extension under the closet and its walls, top at y = -0.05.
  physics.addStaticBox(centerX, -0.3, (minZ - WALL_T + maxZ) / 2,
    width / 2 + WALL_T, 0.25, (depth + WALL_T) / 2);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshStandardMaterial({ color: 0x4a4d55, roughness: 0.9, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(centerX, 0.004, centerZ);
  scene.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.9 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(centerX, CLOSET_HEIGHT, centerZ);
  scene.add(ceiling);
  scene.add(box(1.2, 0.05, 0.3, new THREE.MeshBasicMaterial({ color: 0xfff4e0 }),
    centerX, CLOSET_HEIGHT - 0.025, (minZ + NORTH_WALL_BACK_Z) / 2));

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: 0.85, metalness: 0.1 });
  const solidWall = (x: number, z: number, w: number, d: number) => {
    const wall = box(w, CLOSET_HEIGHT, d, wallMat, x, CLOSET_HEIGHT / 2, z);
    scene.add(wall);
    interactables.registerOccluder(wall);
    physics.addStaticBox(x, CLOSET_HEIGHT / 2, z, w / 2, CLOSET_HEIGHT / 2, d / 2);
  };
  // West and East walls run to the North wall's lobby face; the back wall closes the corners.
  solidWall(minX - WALL_T / 2, (minZ + maxZ) / 2, WALL_T, depth);
  solidWall(maxX + WALL_T / 2, (minZ + maxZ) / 2, WALL_T, depth);
  solidWall(centerX, minZ - WALL_T / 2, width + WALL_T * 2, WALL_T);

  // The closet face of the North wall around the doorway (its colliders are the
  // North wall's). 2 cm behind the lobby face so the two never z-fight.
  const frontZ = (NORTH_WALL_BACK_Z + maxZ - 0.02) / 2;
  const frontD = maxZ - 0.02 - NORTH_WALL_BACK_Z;
  for (const [left, right] of [[minX, doorXMin], [doorXMax, maxX]]) {
    const piece = box(right - left, CLOSET_HEIGHT, frontD, wallMat, (left + right) / 2, CLOSET_HEIGHT / 2, frontZ);
    scene.add(piece);
    interactables.registerOccluder(piece);
  }
  const header = box(doorXMax - doorXMin, CLOSET_HEIGHT - DOOR_HEIGHT, frontD, wallMat,
    doorX, DOOR_HEIGHT + (CLOSET_HEIGHT - DOOR_HEIGHT) / 2, frontZ);
  scene.add(header);
  interactables.registerOccluder(header);

  // Door frame trim and the MAINTENANCE sign over the doorway, on the lobby side.
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x8a6d1f, roughness: 0.5, metalness: 0.4 });
  const frameZ = (maxZ + NORTH_WALL_BACK_Z) / 2;
  for (const jx of [doorXMin + 0.03, doorXMax - 0.03]) {
    scene.add(box(0.06, DOOR_HEIGHT, 0.52, frameMat, jx, DOOR_HEIGHT / 2, frameZ));
    physics.addStaticBox(jx, DOOR_HEIGHT / 2, frameZ, 0.03, DOOR_HEIGHT / 2, 0.26);
  }
  scene.add(box(doorXMax - doorXMin, 0.06, 0.52, frameMat, doorX, DOOR_HEIGHT - 0.03, frameZ));
  physics.addStaticBox(doorX, DOOR_HEIGHT - 0.03, frameZ, (doorXMax - doorXMin) / 2, 0.03, 0.26);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 0.4),
    new THREE.MeshBasicMaterial({ map: createClosetSignTexture() }),
  );
  sign.position.set(doorX, 3.0, maxZ + 0.02);
  scene.add(sign);

  const light = new THREE.PointLight(0xfff1dc, 10, 7, 1.3);
  light.position.set(centerX, CLOSET_HEIGHT - 0.3, (minZ + NORTH_WALL_BACK_Z) / 2);
  scene.add(light);

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x8c96a3, roughness: 0.4, metalness: 0.7 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.7, metalness: 0.3 });

  // Tool rack on the back wall, facing the doorway: a workbench under a pegboard.
  {
    const benchW = 1.3;
    const benchD = 0.45;
    const benchH = 0.9;
    const z = minZ + benchD / 2;
    const rack = new THREE.Group();
    rack.add(box(benchW, 0.05, benchD, darkMat, doorX, benchH - 0.025, z));
    for (const lx of [-benchW / 2 + 0.04, benchW / 2 - 0.04]) {
      rack.add(box(0.05, benchH - 0.05, benchD - 0.04, steelMat, doorX + lx, (benchH - 0.05) / 2, z));
    }
    rack.add(box(benchW, 0.9, 0.03, new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.9 }),
      doorX, benchH + 0.6, minZ + 0.015));
    for (const [px, py] of [[-0.4, 1.7], [-0.15, 1.55], [0.2, 1.75], [0.45, 1.5]]) {
      rack.add(box(0.05, 0.24, 0.03, steelMat, doorX + px, py, minZ + 0.045));
    }
    const toolkit = new THREE.Group();
    toolkit.add(box(0.5, 0.2, 0.24, new THREE.MeshStandardMaterial({ color: 0xc4282b, roughness: 0.5, metalness: 0.3 }),
      doorX, benchH + 0.1, z));
    toolkit.add(box(0.26, 0.04, 0.04, darkMat, doorX, benchH + 0.22, z));
    rack.add(toolkit);
    addToolSpot(scene, interactables, toolSpots, 'toolkit', rack, toolkit);
    physics.addStaticBox(doorX, benchH / 2, z, benchW / 2, benchH / 2, benchD / 2);
  }

  // Mop bucket in the North-East corner, the mop standing in it.
  {
    const bx = maxX - 0.32;
    const bz = minZ + 0.75;
    const bucketGroup = new THREE.Group();
    const bucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.19, 0.36, 16),
      new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.55 }),
    );
    bucket.position.set(bx, 0.18, bz);
    bucketGroup.add(bucket);
    const mop = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x3b6fd1, roughness: 0.5 }));
    handle.position.set(bx, 0.75, bz);
    mop.add(handle);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.2, 10),
      new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 1 }));
    head.position.set(bx, 0.26, bz);
    mop.add(head);
    bucketGroup.add(mop);
    addToolSpot(scene, interactables, toolSpots, 'mop', bucketGroup, mop);
    physics.addStaticBox(bx, 0.2, bz, 0.23, 0.2, 0.23);
  }

  // Open locker against the West wall, the skimmer on its shelf.
  {
    const lockerW = 0.6; // along z
    const lockerD = 0.5; // along x
    const lockerH = 1.9;
    const lz = minZ + 1.1;
    const frontX = minX + lockerD;
    const locker = new THREE.Group();
    const lockerMat = new THREE.MeshStandardMaterial({ color: 0x3f6b5a, roughness: 0.5, metalness: 0.5 });
    locker.add(box(0.03, lockerH, lockerW, lockerMat, minX + 0.015, lockerH / 2, lz));
    for (const side of [-1, 1]) {
      locker.add(box(lockerD, lockerH, 0.03, lockerMat, minX + lockerD / 2, lockerH / 2, lz + side * (lockerW / 2 - 0.015)));
    }
    for (const y of [0.05, 1.1, lockerH - 0.015]) {
      locker.add(box(lockerD, 0.03, lockerW, lockerMat, minX + lockerD / 2, y, lz));
    }
    // The door stands open against the back wall side.
    locker.add(box(0.03, lockerH - 0.04, lockerW, lockerMat, frontX + 0.03, lockerH / 2, lz - lockerW));
    const skimmer = new THREE.Group();
    skimmer.add(box(0.2, 0.06, 0.13, new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.4, metalness: 0.6 }),
      minX + 0.25, 1.145, lz));
    skimmer.add(box(0.08, 0.012, 0.05, new THREE.MeshBasicMaterial({ color: 0x00ff88 }), minX + 0.25, 1.181, lz));
    locker.add(skimmer);
    addToolSpot(scene, interactables, toolSpots, 'skimmer', locker, skimmer);
    physics.addStaticBox(minX + lockerD / 2, lockerH / 2, lz, lockerD / 2, lockerH / 2, lockerW / 2);
    physics.addStaticBox(frontX + 0.03, lockerH / 2, lz - lockerW, 0.02, lockerH / 2, lockerW / 2);
  }
}

/**
 * The Cabinet Key's home: a hook post on the booth's customer side at (x, z),
 * the key hanging on a small board facing the customers (-Z).
 */
export function buildKeyHook(
  scene: THREE.Scene,
  physics: StaticBoxes,
  interactables: InteractableManager,
  toolSpots: ToolSpotItems,
  x: number,
  z: number,
): void {
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.3, metalness: 0.85 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x2e3556, roughness: 0.35, metalness: 0.5 });
  const hook = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 20), postMat);
  base.position.set(x, 0.02, z);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 12), postMat);
  post.position.set(x, 0.75, z);
  hook.add(base, post);
  hook.add(box(0.3, 0.22, 0.03, new THREE.MeshStandardMaterial({ color: 0x00e5ff, roughness: 0.4 }),
    x, 1.42, z - 0.05));
  hook.add(box(0.02, 0.02, 0.06, brassMat, x, 1.4, z - 0.09));

  const key = new THREE.Group();
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 8, 16), brassMat);
  bow.position.set(x, 1.36, z - 0.115);
  key.add(bow);
  key.add(box(0.012, 0.09, 0.006, brassMat, x, 1.29, z - 0.115));
  key.add(box(0.03, 0.012, 0.006, brassMat, x + 0.014, 1.255, z - 0.115));
  hook.add(key);
  addToolSpot(scene, interactables, toolSpots, 'cabinetKey', hook, key);
  // The base disc, the post, and the key board with the key hanging in front of it.
  physics.addStaticBox(x, 0.02, z, 0.18, 0.02, 0.18);
  physics.addStaticBox(x, 0.77, z, 0.035, 0.73, 0.035);
  physics.addStaticBox(x, 1.39, z - 0.08, 0.15, 0.14, 0.045);
}
