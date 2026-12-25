import * as THREE from 'three';
import type { StaffState, ToolId } from '../sim/types';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { box, buildNorthAnnexShell } from './northAnnex';
import type { PhysicsWorld } from './physics';

/**
 * The maintenance closet: an exterior annex behind the North wall (z = -23),
 * entered through a door from the lobby, near the manager booth. The employee
 * room stands West of it.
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

type StaticBoxes = Pick<PhysicsWorld, 'addStaticBox'>;
type ToolCarried = Pick<StaffState, 'heldTool'>;

/**
 * Each tool's item mesh on its home spot: shown while the tool is on the spot,
 * hidden while carried or in the locker. `sync` is cheap per frame and writes only on change.
 */
export class ToolSpotItems {
  private readonly items = new Map<ToolId, THREE.Object3D>();
  private readonly shown = new Map<ToolId, boolean>();

  add(tool: ToolId, item: THREE.Object3D): void {
    this.items.set(tool, item);
    this.shown.set(tool, item.visible);
  }

  sync(staff: ToolCarried, stored: ToolId | null = null): void {
    for (const [tool, item] of this.items) {
      const show = staff.heldTool !== tool && stored !== tool;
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

/**
 * The closet annex, its door and its three tool spots: the tool rack (toolkit),
 * the mop bucket (mop) and the open locker (skimmer). Disposed with the scene.
 * Returns the door for the world's door registry.
 */
export function buildMaintenanceCloset(
  scene: THREE.Scene,
  physics: StaticBoxes,
  interactables: InteractableManager,
  toolSpots: ToolSpotItems,
): HingedDoor {
  const { minX, maxX, minZ, doorXMin, doorXMax } = MAINTENANCE_CLOSET_BOUNDS;
  const doorX = (doorXMin + doorXMax) / 2;
  const opening = buildNorthAnnexShell(scene, physics, interactables, MAINTENANCE_CLOSET_BOUNDS,
    { sign: 'MAINTENANCE', floor: 0x4a4d55, wall: 0x3a4250, frame: 0x8a6d1f });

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

  // Hung on the East jamb: opened from the West one, the leaf would hide the skimmer's locker.
  return buildHingedDoor(scene, physics, interactables,
    { id: 'closet_door', ...opening, hinge: 'east', color: 0x6b6f4a });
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
