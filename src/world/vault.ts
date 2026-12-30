import * as THREE from 'three';
import { BASEMENT_CEILING_M } from './basementLayout';
import { floorGroup } from './floorView';
import { FLOOR_Y } from './floors';
import { RECESS_MARGIN_M, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { hangPanelClearOf, keepLit } from './lighting';
import { box } from './northAnnex';
import type { PhysicsWorld } from './physics';
import {
  VAULT_DEED_SAFE,
  VAULT_DOOR,
  VAULT_DOORWAY_BOUNDS,
  VAULT_KEYPAD,
  VAULT_ROOM_BOUNDS,
  VAULT_SHELVES,
} from './vaultLayout';

const GROUND_Y = FLOOR_Y[-1];
/** How far the vault's steel stands out from the concrete round it, on every side. */
const LINING_T = 0.02;
/** The vault's floor over the concrete. */
const FLOOR_LIFT_M = 0.004;

/** The steel frame round the vault's door, and how far it stands out into the hallway. */
const VAULT_FRAME = { t: 0.1, proud: 0.1 } as const;
/**
 * The vault door's parts, by how far in front of the vault's side of the wall each reaches. The
 * round door is flush with the hallway's side, and the plate is all the vault sees of it.
 */
const DOOR_PLATE_M = 0.02;
const DOOR_SLAB_M = 0.14;
const DOOR_ROUND = { radius: 0.76, reach: 0.2, bolts: 10 } as const;
const DOOR_WHEEL = { radius: 0.27, reach: 0.3 } as const;
/** Kept clear round the door before it may close: a body's radius. */
const DOOR_CLEAR_M = 0.35;

type Corners = [number, number];
type Physics = Pick<PhysicsWorld, 'addStaticBox'>;

/** Adds pieces to `room`, a group on the basement's ground, that fill the space between two corners; a `solid` one stops bodies and sight too. */
function builder(room: THREE.Object3D, physics: Physics, interactables: InteractableManager) {
  const fill = (material: THREE.Material, [x0, x1]: Corners, [y0, y1]: Corners, [z0, z1]: Corners) => {
    const piece = box(x1 - x0, y1 - y0, z1 - z0, material, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    room.add(piece);
    return piece;
  };
  const solid = (material: THREE.Material, x: Corners, y: Corners, z: Corners) => {
    const piece = fill(material, x, y, z);
    interactables.registerOccluder(piece);
    physics.addStaticBox(piece.position.x, GROUND_Y + piece.position.y, piece.position.z,
      (x[1] - x[0]) / 2, (y[1] - y[0]) / 2, (z[1] - z[0]) / 2);
  };
  /** A lamp under the ceiling and the light it gives, without shadows. */
  const lamp = (name: string, x: number, z: number, intensity: number, distance: number) => {
    const height = BASEMENT_CEILING_M - LINING_T;
    fill(new THREE.MeshBasicMaterial({ color: 0xfff4e0 }), [x - 0.6, x + 0.6], [height - 0.05, height], [z - 0.15, z + 0.15])
      .name = `${name}_lamp`;
    const light = new THREE.PointLight(0xfff1dc, intensity, distance, 1.3);
    light.name = `${name}_light`;
    light.position.set(x, height - 0.3, z);
    hangPanelClearOf(light, 'z', z, 0.3);
    room.add(light);
  };
  return { fill, solid, lamp };
}

const wallMaterial = () => new THREE.MeshStandardMaterial({ color: 0x56606c, roughness: 0.85, metalness: 0.1 });
const ceilingMaterial = () => new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.9 });
const steelMaterial = (color: number, roughness: number) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.7 });

/**
 * The vault, and the hallway's side of the wall before it: the door's frame and the keypad. The
 * basement's shell is the walls, the floors and the ceilings round them, and the stairs build their
 * own doors. Returns the vault's door for the caller to register. Disposed with the scene.
 */
export function buildVault(scene: THREE.Scene, physics: Physics, interactables: InteractableManager): HingedDoor {
  const basement = floorGroup(scene, -1);
  buildVaultFront(basement, physics, interactables);
  buildVaultRoom(basement, physics, interactables);
  return buildVaultDoor(basement, physics, interactables);
}

/** A group whose own ground is the basement's. */
function groupBelow(root: THREE.Object3D, name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.y = GROUND_Y;
  root.add(group);
  return group;
}

function buildVaultFront(root: THREE.Object3D, physics: Physics, interactables: InteractableManager): void {
  const front = groupBelow(root, 'vault_hallway');
  const { solid } = builder(front, physics, interactables);
  const { minX: wallX, minZ: doorMinZ, maxZ: doorMaxZ } = VAULT_DOORWAY_BOUNDS;
  // The frame stands out far enough that the camera down the hallway never sees round it into the vault.
  const steelFrameMat = steelMaterial(0x3b434d, 0.45);
  const jambX: Corners = [wallX - VAULT_FRAME.proud, wallX];
  for (const z of [[doorMinZ - VAULT_FRAME.t, doorMinZ], [doorMaxZ, doorMaxZ + VAULT_FRAME.t]] as Corners[]) {
    solid(steelFrameMat, jambX, [0, VAULT_DOOR.height], z);
  }
  solid(steelFrameMat, jambX, [VAULT_DOOR.height, VAULT_DOOR.height + VAULT_FRAME.t], [doorMinZ - VAULT_FRAME.t, doorMaxZ + VAULT_FRAME.t]);
  buildKeypad(front, interactables);
}

/** The keypad beside the vault's door. Its screen has a battery of its own and stays lit in an outage. */
function buildKeypad(hallway: THREE.Object3D, interactables: InteractableManager): void {
  const { y, z, w, h, d } = VAULT_KEYPAD;
  const { minX: wallX } = VAULT_DOORWAY_BOUNDS;
  const keypad = new THREE.Group();
  keypad.name = 'vault_keypad';
  keypad.position.set(wallX, y, z);
  keypad.add(box(d, h, w, steelMaterial(0x2a3038, 0.5), -d / 2, 0, 0));
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x56f4df });
  keepLit(screenMat);
  const screen = box(0.006, 0.05, w - 0.06, screenMat, -d - 0.003, h / 2 - 0.05, 0);
  screen.name = 'vault_keypad_screen';
  keypad.add(screen);
  const keyShape = new THREE.BoxGeometry(0.008, 0.038, 0.045);
  const keyMat = new THREE.MeshStandardMaterial({ color: 0xc8ced8, roughness: 0.6 });
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const key = new THREE.Mesh(keyShape, keyMat);
      key.position.set(-d - 0.004, 0.05 - row * 0.055, (col - 1) * 0.06);
      keypad.add(key);
    }
  }
  hallway.add(keypad);
  interactables.register('vault_keypad', keypad);
}

/** The vault: a closed steel room with the deed's safe at the back and a shelf along each end. */
function buildVaultRoom(root: THREE.Object3D, physics: Physics, interactables: InteractableManager): void {
  const { minX, maxX, minZ, maxZ } = VAULT_ROOM_BOUNDS;
  const { minX: doorMinX, minZ: doorMinZ, maxZ: doorMaxZ } = VAULT_DOORWAY_BOUNDS;
  const height = BASEMENT_CEILING_M;
  const vault = groupBelow(root, 'vault');
  const { fill, lamp } = builder(vault, physics, interactables);
  const wallMat = wallMaterial();

  // Steel on the concrete, which is the solid of it. The floor goes on under the door.
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.7, metalness: 0.3 });
  fill(floorMat, [minX, maxX], [-LINING_T, FLOOR_LIFT_M], [minZ, maxZ]);
  fill(floorMat, [doorMinX, minX], [-LINING_T, FLOOR_LIFT_M], [doorMinZ, doorMaxZ]);
  fill(ceilingMaterial(), [minX, maxX], [height - LINING_T, height], [minZ, maxZ]);
  const walls: [Corners, Corners][] = [
    [[minX, maxX], [minZ, minZ + LINING_T]], [[minX, maxX], [maxZ - LINING_T, maxZ]], [[maxX - LINING_T, maxX], [minZ, maxZ]],
    [[minX, minX + LINING_T], [minZ, doorMinZ]], [[minX, minX + LINING_T], [doorMaxZ, maxZ]],
  ];
  for (const [x, z] of walls) fill(wallMat, x, [0, height], z);
  fill(wallMat, [minX, minX + LINING_T], [VAULT_DOOR.height, height], [doorMinZ, doorMaxZ]);

  lamp('vault', (minX + maxX) / 2, (minZ + maxZ) / 2, 16, 8);

  const shelfMat = steelMaterial(0x6b7480, 0.6);
  const goldMat = steelMaterial(0xd4af37, 0.3);
  for (const { x, z, w, h, d } of VAULT_SHELVES) {
    const shelf = new THREE.Group();
    shelf.name = 'vault_shelf';
    vault.add(shelf);
    const { fill: put } = builder(shelf, physics, interactables);
    const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
    for (const y of [0.1, 0.8, 1.5, h - 0.04]) put(shelfMat, [x0, x1], [y, y + 0.04], [z0, z1]);
    for (const side of [[x0, x0 + 0.04], [x1 - 0.04, x1]] as Corners[]) put(shelfMat, side, [0, h], [z0, z1]);
    for (const [y, count] of [[0.14, 4], [0.84, 3], [1.54, 2]] as const) {
      for (let i = 0; i < count; i++) {
        const at = x0 + (i + 1) * w / (count + 1);
        put(goldMat, [at - 0.12, at + 0.12], [y, y + 0.14], [z - 0.1, z + 0.1]);
      }
    }
    interactables.registerOccluder(shelf);
    physics.addStaticBox(x, GROUND_Y + h / 2, z, w / 2, h / 2, d / 2);
  }

  const { x, z, w, h, d } = VAULT_DEED_SAFE;
  const safe = new THREE.Group();
  safe.name = 'vault_deed_safe';
  safe.position.set(x, 0, z);
  safe.add(box(d, h, w, steelMaterial(0x3b434d, 0.45), 0, h / 2, 0));
  const face = -d / 2;
  const dialShape = new THREE.CylinderGeometry(0.15, 0.15, 0.03, 32);
  const dialMat = steelMaterial(0x8c96a3, 0.35);
  for (let i = 0; i < 3; i++) {
    const dial = new THREE.Mesh(dialShape, dialMat);
    dial.name = `vault_dial_${i}`;
    dial.rotation.z = Math.PI / 2;
    dial.position.set(face - 0.015, 1.4, (i - 1) * 0.45);
    safe.add(dial, box(0.012, 0.12, 0.02, goldMat, face - 0.036, 1.45, (i - 1) * 0.45));
  }
  safe.add(box(0.03, 0.05, 0.5, goldMat, face - 0.015, 0.95, 0));
  vault.add(safe);
  interactables.registerOccluder(safe);
  interactables.register('vault_dials', safe);
  physics.addStaticBox(x, GROUND_Y + h / 2, z, d / 2, h / 2, w / 2);
}

/**
 * The round steel door with its wheel, in a square steel slab that fills the opening. It swings
 * half a turn, flat against the vault's front wall, so that nobody can stand behind it.
 */
function buildVaultDoor(root: THREE.Object3D, physics: Physics, interactables: InteractableManager): HingedDoor {
  const { x, z, width, height } = VAULT_DOOR;
  const { minX: frontX, maxX: backX, minZ, maxZ: hingeZ } = VAULT_DOORWAY_BOUNDS;
  // Everything below is measured from the hinge: the slab's South edge, on the vault's side.
  const pivot = new THREE.Group();
  pivot.name = 'vault_door_pivot';
  pivot.position.set(backX, GROUND_Y, hingeZ);
  const slabMat = steelMaterial(0x4a525d, 0.5);
  const roundMat = steelMaterial(0x8c96a3, 0.35);
  const brassMat = steelMaterial(0xd4af37, 0.3);
  const midY = height / 2;
  const midZ = -width / 2;

  const leaf = box(DOOR_SLAB_M - DOOR_PLATE_M, height, width, slabMat, -(DOOR_SLAB_M + DOOR_PLATE_M) / 2, midY, midZ);
  leaf.name = 'door_leaf';
  pivot.add(leaf, box(DOOR_PLATE_M, 0.5, 0.3, brassMat, -DOOR_PLATE_M / 2, midY, midZ - 0.4));
  /** A disc or a rod along X, standing out towards the hallway from `from`. */
  const barrel = (shape: THREE.CylinderGeometry, from: number, material: THREE.Material, y: number, dz: number) => {
    const part = new THREE.Mesh(shape, material);
    part.rotation.z = Math.PI / 2;
    part.position.set(-from - shape.parameters.height / 2, y, midZ + dz);
    pivot.add(part);
  };
  const { radius, reach, bolts } = DOOR_ROUND;
  barrel(new THREE.CylinderGeometry(radius, radius, reach - DOOR_SLAB_M, 48), DOOR_SLAB_M, roundMat, midY, 0);
  const bolt = new THREE.CylinderGeometry(0.035, 0.035, 0.02, 12);
  for (let i = 0; i < bolts; i++) {
    const angle = i * 2 * Math.PI / bolts;
    barrel(bolt, reach, slabMat, midY + (radius - 0.1) * Math.sin(angle), (radius - 0.1) * Math.cos(angle));
  }
  barrel(new THREE.CylinderGeometry(0.06, 0.06, DOOR_WHEEL.reach - reach + 0.03, 16), reach, brassMat, midY, 0);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(DOOR_WHEEL.radius, 0.025, 10, 36), brassMat);
  rim.rotation.y = Math.PI / 2;
  rim.position.set(-DOOR_WHEEL.reach, midY, midZ);
  pivot.add(rim);
  const spokeShape = new THREE.BoxGeometry(0.03, DOOR_WHEEL.radius * 2, 0.035);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeShape, brassMat);
    spoke.position.copy(rim.position);
    spoke.rotation.x = i * Math.PI / 3;
    pivot.add(spoke);
  }
  root.add(pivot);
  interactables.register('vault_door', pivot);

  return {
    id: 'vault_door',
    pivot,
    // The whole thickness of the wall; the wheel is too small to stop anyone.
    collider: physics.addStaticBox(x, GROUND_Y + midY, z, (backX - frontX) / 2, midY, width / 2),
    closedAngle: 0,
    openAngle: -Math.PI,
    inSweep: (point) => (point.x > backX
      ? Math.hypot(point.x - backX, point.z - hingeZ) <= width + DOOR_CLEAR_M
      : point.x >= frontX - RECESS_MARGIN_M && point.z >= minZ - DOOR_CLEAR_M && point.z <= hingeZ + DOOR_CLEAR_M),
  };
}
