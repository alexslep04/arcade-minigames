import * as THREE from 'three';
import {
  BASEMENT_CEILING_Y,
  BASEMENT_LIGHTS,
  BASEMENT_OPEN,
  BASEMENT_SIGNS,
  ELECTRICAL_DOORS,
  ELECTRICAL_DOORWAYS,
  SERVICE_CORRIDOR,
  SOUTH_STAIRS_PASSAGE,
  STORAGE_DOORWAY_HEIGHT_M,
  WEST_STAIRS_PASSAGE,
  basementGround,
} from './basementLayout';
import { BoxBatch, unseenBox } from './boxBatch';
import { floorGroup } from './floorView';
import { FLOOR_Y, SLAB_BOTTOM_Y, STAIRS, cutOut, type FloorRect } from './floors';
import type { InteractableManager } from './interactables';
import { declareLights } from './lighting';
import { createSignTexture } from './northAnnex';
import type { PhysicsWorld } from './physics';
import { VAULT_DOOR, VAULT_DOORWAY_BOUNDS, VAULT_SIDE_OPEN } from './vaultLayout';
import { STORAGE_DOORWAYS } from './storageLayout';

const GROUND_Y = FLOOR_Y[-1];
const LAMP = { color: 0xffbe7a, intensity: 8, distance: 10, below: 0.3, w: 0.9, d: 0.2, h: 0.06 } as const;
const SIGN = { w: 1.2, h: 0.3, wallY: GROUND_Y + 2.1, hungY: BASEMENT_CEILING_Y - 0.3 } as const;
const PIPE = { radius: 0.06, below: 0.14, offWall: [0.25, 0.45] } as const;
/** All the ground there is upstairs, for the rays that would go down through it. */
const MIDDLE_FLOOR: FloorRect = { minX: -39, maxX: 36.5, minZ: -34, maxZ: 30.5 };
/** Its top, under the box that `canWalk` takes a body to be on the first step down. */
const HIDING_TOP_Y = -0.2;

/**
 * The basement's shell: bare concrete round the open places, with a ceiling, pipes, warm low lamps
 * and signs to the ways out. Everything goes in the basement's group; the stairs build themselves.
 */
export function buildBasement(
  scene: THREE.Object3D, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager,
): void {
  const root = floorGroup(scene, -1);
  const [ground, floors, ceilings, stripes, pipes] = Array.from({ length: 5 }, () => new BoxBatch());

  const solid = (r: FloorRect, from: number, to: number, drawn: BoxBatch) => {
    drawn.add(r, from, to);
    const hiding = unseenBox(r, from, to);
    root.add(hiding);
    interactables.registerOccluder(hiding);
    physics.addStaticBox((r.minX + r.maxX) / 2, (from + to) / 2, (r.minZ + r.maxZ) / 2,
      (r.maxX - r.minX) / 2, (to - from) / 2, (r.maxZ - r.minZ) / 2);
  };
  const wells = STAIRS.flatMap(({ well }) => (well ? [well.block] : []));
  for (const piece of basementGround(wells)) solid(piece, GROUND_Y, SLAB_BOTTOM_Y, ground);
  for (const doorway of STORAGE_DOORWAYS) solid(doorway, GROUND_Y + STORAGE_DOORWAY_HEIGHT_M, SLAB_BOTTOM_Y, ground);
  ELECTRICAL_DOORWAYS.forEach((doorway, i) => solid(doorway, GROUND_Y + ELECTRICAL_DOORS[i].height, SLAB_BOTTOM_Y, ground));
  solid(VAULT_DOORWAY_BOUNDS, GROUND_Y + VAULT_DOOR.height, SLAB_BOTTOM_Y, ground);

  // No two pieces lie over each other, or they would flicker. A stairwell has its own.
  const places: FloorRect[] = [];
  for (const place of [...BASEMENT_OPEN, ...VAULT_SIDE_OPEN]) places.push(...cutOut(place, [...places, ...wells]));
  for (const place of places) {
    floors.add(place, GROUND_Y - 0.1, GROUND_Y);
    solid(place, BASEMENT_CEILING_Y, SLAB_BOTTOM_Y, ceilings);
  }

  addStripes(stripes);
  addPipes(pipes);
  const concrete = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.95 });
  const mesh = (name: string, batch: BoxBatch, material: THREE.Material) => {
    const built = batch.build(material);
    built.name = `basement_${name}`;
    root.add(built);
  };
  mesh('walls', ground, concrete(0x6f6b63));
  mesh('floor', floors, concrete(0x55524c));
  mesh('ceiling', ceilings, concrete(0x4a4843));
  mesh('stripes', stripes, concrete(0xc99a22));
  mesh('pipes', pipes, new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.5, metalness: 0.5 }));

  const lamps = new BoxBatch();
  for (const { x, z } of BASEMENT_LIGHTS) {
    lamps.add({ minX: x - LAMP.w / 2, maxX: x + LAMP.w / 2, minZ: z - LAMP.d / 2, maxZ: z + LAMP.d / 2 },
      BASEMENT_CEILING_Y - LAMP.h, BASEMENT_CEILING_Y);
  }
  mesh('lamps', lamps, new THREE.MeshBasicMaterial({ color: 0xffdca8 }));
  declareLights(scene, -1, BASEMENT_LIGHTS.map(({ name, x, z, aside }) => ({
    name, x, z, aside, y: BASEMENT_CEILING_Y - LAMP.below,
    color: LAMP.color, intensity: LAMP.intensity, distance: LAMP.distance, panel: { x, z: z + 0.3 },
  })));

  for (const { text, x, z, yaw, hung } of BASEMENT_SIGNS) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(SIGN.w, SIGN.h),
      new THREE.MeshBasicMaterial({ map: createSignTexture(text), side: hung ? THREE.DoubleSide : THREE.FrontSide }));
    sign.name = 'basement_sign';
    sign.position.set(x, hung ? SIGN.hungY : SIGN.wallY, z);
    sign.rotation.y = yaw;
    root.add(sign);
  }

  for (const piece of cutOut(MIDDLE_FLOOR, STAIRS.flatMap(({ flights }) => flights))) {
    const slab = unseenBox(piece, SLAB_BOTTOM_Y, HIDING_TOP_Y);
    slab.name = 'middle_floor_slab';
    root.add(slab);
    interactables.registerOccluder(slab);
  }
}

/** A yellow line along both sides of the corridor's floor, but for its corners. */
function addStripes(stripes: BoxBatch): void {
  const [y, width, offWall] = [GROUND_Y + 0.004, 0.06, 0.3];
  const line = (r: FloorRect) => stripes.add(r, GROUND_Y - 0.01, y);
  for (const r of innerRuns()) {
    if (r.maxX - r.minX > r.maxZ - r.minZ) {
      for (const z of [r.minZ + offWall, r.maxZ - offWall]) line({ ...r, minZ: z - width / 2, maxZ: z + width / 2 });
    } else {
      for (const x of [r.minX + offWall, r.maxX - offWall]) line({ ...r, minX: x - width / 2, maxX: x + width / 2 });
    }
  }
}

/** Two pipes under the ceiling along each side of the loop, on its outer wall, the West ones on to the stairs there. */
function addPipes(pipes: BoxBatch): void {
  const y = BASEMENT_CEILING_Y - PIPE.below;
  const [north, east, south, west] = SERVICE_CORRIDOR;
  for (const off of PIPE.offWall) {
    for (const [r, z] of [[north, north.minZ + off], [south, south.maxZ - off]] as const) {
      pipes.addGeometry(new THREE.CylinderGeometry(PIPE.radius, PIPE.radius, r.maxX - r.minX, 8)
        .rotateZ(Math.PI / 2).translate((r.minX + r.maxX) / 2, y, z));
    }
    const x = west.minX + off;
    pipes.addGeometry(new THREE.CylinderGeometry(PIPE.radius, PIPE.radius, west.maxZ - WEST_STAIRS_PASSAGE.minZ, 8)
      .rotateX(Math.PI / 2).translate(x, y - 2 * PIPE.radius, (WEST_STAIRS_PASSAGE.minZ + west.maxZ) / 2));
    // The passage to the stairs opens in the East side's outer wall: over it they run on, under the ceiling.
    pipes.addGeometry(new THREE.CylinderGeometry(PIPE.radius, PIPE.radius, east.maxZ - east.minZ, 8)
      .rotateX(Math.PI / 2).translate(east.maxX - off, y - 2 * PIPE.radius, (east.minZ + east.maxZ) / 2));
  }
}

/** The corridor's straight runs without its corners, and the passages to the two stairs. */
function innerRuns(): FloorRect[] {
  const [north, east, south, west] = SERVICE_CORRIDOR;
  return [
    { ...north, minX: west.maxX, maxX: east.minX }, { ...south, minX: west.maxX, maxX: east.minX },
    { ...west, minZ: north.maxZ, maxZ: south.minZ }, { ...east, minZ: north.maxZ, maxZ: SOUTH_STAIRS_PASSAGE.minZ },
    SOUTH_STAIRS_PASSAGE, WEST_STAIRS_PASSAGE,
  ];
}
