import * as THREE from 'three';
import { BASEMENT_CEILING_M } from './basementLayout';
import { BoxBatch, ColouredBatch, unseenBox } from './boxBatch';
import { floorGroup } from './floorView';
import { FLOOR_Y, type FloorRect } from './floors';
import type { HingedDoor } from './hingedDoor';
import type { InteractableId, InteractableManager } from './interactables';
import { FACE_WEST, labelPlate, matte } from './maintenanceCloset';
import { box, createSignTexture } from './northAnnex';
import type { PhysicsWorld } from './physics';
import { ShelfStock } from './shelfStock';
import type { WingSpot } from './staffWingLayout';
import { buildFramedDoor } from './stairs';
import {
  BOTTLE_SHELF,
  DRINKS_FRIDGE,
  PRIZE_CAGE_DOOR,
  PRIZE_CAGE_WEST_DOOR,
  PRIZE_CAGE_WIRE,
  SHELF_BOARD_M,
  SHELF_YS,
  SOAP_SHELF,
  STOCKROOM_BOXES,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_SHELVES,
  STOCKROOM_TICKET_CRATE,
  STORAGE_RACKS,
  STORAGE_RACK_HEIGHT_M,
  TICKET_ROLL_SHELF,
  type StorageRack,
} from './storageLayout';

const GROUND_Y = FLOOR_Y[-1];
const CAGE_DOOR_COLOR = 0x4a5a66;

/**
 * What stands in the storage hall (V7): its rows of shelves with goods to look at, the drinks fridge
 * and the soap shelf the jobs fetch from, and the prize cage with all that was in the old stockroom.
 * The basement builds the hall's walls and its lamps. Everything is in the basement's group and is
 * disposed with the scene.
 */
export function buildStorage(
  scene: THREE.Object3D, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager,
): { doors: HingedDoor[]; shelfStock: ShelfStock } {
  const root = floorGroup(scene, -1);
  const steelMat = matte(0x8c96a3, 0.4, 0.7);
  const darkMat = matte(0x23262d, 0.7, 0.3);
  /** What stops a body over a rectangle, up to a height over the ground. */
  const collide = ({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number) => physics.addStaticBox(
    (minX + maxX) / 2, GROUND_Y + (from + to) / 2, (minZ + maxZ) / 2, (maxX - minX) / 2, (to - from) / 2, (maxZ - minZ) / 2);

  /** A solid prop filling its spot's box, made of parts whose heights are over its foot. Parts must reach every side of the box. */
  const prop = ({ id, x, z, w, d, h, y }: WingSpot, parts: readonly THREE.Object3D[]) => {
    const group = new THREE.Group();
    group.name = id;
    group.position.y = y;
    group.add(...parts);
    root.add(group);
    interactables.registerOccluder(group);
    physics.addStaticBox(x, y + h / 2, z, w / 2, h / 2, d / 2);
    return group;
  };
  const usable = (spot: WingSpot, parts: readonly THREE.Object3D[]) =>
    interactables.register(spot.id as InteractableId, prop(spot, parts));

  const shelfStock = new ShelfStock(root, interactables, (batch) => STORAGE_RACKS.forEach((rack) => addRack(batch, rack)));
  // The rows of shelves, all drawn as one: to a ray and to a body each is one solid box.
  {
    for (const rack of STORAGE_RACKS) {
      const hiding = unseenBox(rack, GROUND_Y, GROUND_Y + STORAGE_RACK_HEIGHT_M);
      hiding.name = 'storage_rack';
      root.add(hiding);
      interactables.registerOccluder(hiding);
      collide(rack, 0, STORAGE_RACK_HEIGHT_M);
    }
    // Any day's, till the state's own are shown.
    shelfStock.sync({ seed: 0, stored: {} });
  }
  addRackSigns(root);
  // The bottles and the ticket rolls on one of them are fetched for jobs: an unseen plate before each to aim
  // at. A free bay in front of one comes first when there is something to put there or take.
  for (const { id, x, z, w, d, h, y } of [BOTTLE_SHELF, TICKET_ROLL_SHELF]) {
    const plate = unseenBox({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }, y, y + h);
    plate.name = id;
    root.add(plate);
    interactables.register(id as InteractableId, plate);
  }

  // The walk-in fridge: its front with a steel door and a window, the cans and crates behind it.
  {
    const { x, z, w, d, h } = DRINKS_FRIDGE;
    const front = z + d / 2;
    const casing = matte(0xd9dee6, 0.4, 0.3);
    const parts: THREE.Object3D[] = [
      box(w, h, d - 0.35, casing, x, h / 2, z - 0.175),
      box(w, 0.3, 0.35, casing, x, h - 0.15, front - 0.175),
      box(w, 0.12, 0.35, casing, x, 0.06, front - 0.175),
      ...[[-w / 2, -w / 2 + 0.1], [0.1, 0.3], [w / 2 - 0.1, w / 2]].map(([a, b]) =>
        box(b - a, h - 0.42, 0.35, casing, x + (a + b) / 2, h / 2 - 0.09, front - 0.175)),
      // The door, in the East half.
      box(w / 2 - 0.4, h - 0.42, 0.3, matte(0xb8c0ca, 0.35, 0.6), x + w / 4 + 0.1, h / 2 - 0.09, front - 0.17),
      box(0.05, 0.5, 0.02, darkMat, x + 0.42, 1.1, front - 0.01),
      box(w / 2, 0.02, 0.02, new THREE.MeshBasicMaterial({ color: 0xe8f6ff }), x - w / 4 + 0.05, h - 0.32, front - 0.1),
    ];
    const cans = new ColouredBatch();
    const [left, right] = [x - w / 2 + 0.14, x + 0.06];
    for (const [row, shelfY] of [0.95, 1.35, 1.75].entries()) {
      cans.box({ minX: left, maxX: right, minZ: front - 0.33, maxZ: front - 0.06 }, shelfY - 0.02, shelfY, 0x8c96a3);
      for (let i = 0; i < 14; i++) cans.cylinder(left + 0.06 + i * 0.112, shelfY, front - 0.16, 0.04, 0.15, SODA_COLORS[(i + row) % SODA_COLORS.length]);
    }
    for (const [i, crateX] of [left + 0.28, left + 0.85, left + 1.32].entries()) {
      cans.box({ minX: crateX - 0.22, maxX: crateX + 0.22, minZ: front - 0.33, maxZ: front - 0.06 }, 0.12, 0.42 + (i % 2) * 0.28, 0x1565c0);
    }
    const glass = box(right - left + 0.08, h - 0.42, 0.012, new THREE.MeshStandardMaterial({
      color: 0xbfe6ff, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.18, depthWrite: false,
    }), (left + right) / 2, h / 2 - 0.09, front - 0.03);
    // A finger's breadth proud of the casing's front, so neither shows through the other.
    const label = labelPlate('DRINKS', 0.8, x, h - 0.15, front + 0.004);
    usable(DRINKS_FRIDGE, [...parts, cans.build(), glass]);
    label.position.y += GROUND_Y;
    root.add(label);
  }

  // The soap shelf: refill bottles on three shelves under its label.
  {
    const { x, z, w, d, h } = SOAP_SHELF;
    const front = x - w / 2;
    const shelf = new THREE.Group();
    shelf.add(box(0.02, h, d, steelMat, x + w / 2 - 0.01, h / 2, z));
    for (const dz of [-d / 2 + 0.015, d / 2 - 0.015]) shelf.add(box(w, h, 0.03, steelMat, x, h / 2, z + dz));
    shelf.add(box(w, 0.03, d, steelMat, x, h - 0.015, z));
    shelf.add(box(0.02, 0.16, d - 0.06, darkMat, front + 0.015, h - 0.11, z));
    shelf.add(labelPlate('SOAP', 0.4, front + 0.002, h - 0.11, z, FACE_WEST));
    const bottles = new ColouredBatch();
    [0.08, 0.5, 0.92].forEach((shelfY, row) => {
      shelf.add(box(w, 0.03, d, steelMat, x, shelfY, z));
      for (let i = 0; i < 5; i++) {
        const at = z + (i - 2) * 0.17;
        bottles.cylinder(x - 0.05, shelfY + 0.015, at, 0.055, 0.22, [0x7fd8e8, 0xf7a8c9, 0xb6e388][row], 0.05);
        bottles.cylinder(x - 0.05, shelfY + 0.235, at, 0.018, 0.05, 0xffffff);
      }
    });
    usable(SOAP_SHELF, [shelf, bottles.build()]);
  }

  // The cage: posts, rails and thin bars, one mesh. To a body and to a hand it is a wall, to a look nothing.
  {
    const wire = new BoxBatch();
    const { west, south } = PRIZE_CAGE_WIRE;
    const [front, side] = [PRIZE_CAGE_DOOR, PRIZE_CAGE_WEST_DOOR];
    // On both sides of each door, and over it.
    const panels: [FloorRect, number][] = [
      [{ ...south, minX: west.maxX, maxX: front.min }, 0], [{ ...south, minX: front.max }, 0], [{ ...south, minX: front.min, maxX: front.max }, front.height],
      [{ ...west, maxZ: side.min }, 0], [{ ...west, minZ: side.max }, 0], [{ ...west, minZ: side.min, maxZ: side.max }, side.height],
    ];
    for (const [rect, from] of panels) {
      addWire(wire, rect, GROUND_Y + from, GROUND_Y + BASEMENT_CEILING_M);
      const fence = unseenBox(rect, GROUND_Y + from, GROUND_Y + BASEMENT_CEILING_M);
      fence.name = 'prize_cage_fence';
      root.add(fence);
      interactables.registerFence(fence);
      collide(rect, from, BASEMENT_CEILING_M);
    }
    const drawn = wire.build(matte(0x9aa3ad, 0.45, 0.6));
    drawn.name = 'prize_cage_wire';
    root.add(drawn);
  }
  const caseMat = matte(0x5d6672, 0.45, 0.6);
  const coverMat = matte(0x8c96a3, 0.4, 0.7);
  const woodMat = matte(0x5b3a24, 0.6, 0.05);
  const plankMat = matte(0xa9794a, 0.85);
  const cardMat = matte(0xb98d5a, 0.95);
  const goldMat = matte(0xffd166, 0.4, 0.5);
  const purpleMat = matte(0x7b2cbf, 0.7);
  // The shelves: posts and boards, with boxed prizes on them.
  {
    const { x, z, w, d, h } = STOCKROOM_SHELVES;
    const parts: THREE.Mesh[] = [];
    // The posts stand 1 cm inside the boards' edges.
    for (const px of [-w / 2 + 0.04, 0, w / 2 - 0.04]) {
      for (const pz of [-d / 2 + 0.04, d / 2 - 0.04]) parts.push(box(0.06, h - 0.01, 0.06, caseMat, x + px, (h - 0.01) / 2, z + pz));
    }
    const boards = [0.12, 0.8, 1.48, h - 0.02];
    for (const y of boards) parts.push(box(w, 0.04, d, coverMat, x, y, z));
    const goods = [0xb98d5a, 0x7b2cbf, 0xffd166, 0xb98d5a, 0xd62828, 0xb98d5a];
    const boxed = new ColouredBatch();
    boards.slice(0, 3).forEach((y, row) => goods.forEach((_, i) => {
      const size = 0.28 + ((i + row) % 3) * 0.06;
      const at = x + (i - 2.5) * 0.58;
      boxed.box({ minX: at - size / 2, maxX: at + size / 2, minZ: z - 0.17, maxZ: z + 0.17 }, y + 0.02, y + 0.02 + size, goods[(i + row * 2) % goods.length]);
    }));
    prop(STOCKROOM_SHELVES, [...parts, boxed.build()]);
  }
  // The crates: a plank frame round a box, with a lid stripe for what is inside.
  for (const [spot, stripe] of [[STOCKROOM_TICKET_CRATE, goldMat], [STOCKROOM_DISGUISE_CRATE, purpleMat]] as const) {
    const { x, z, w, d, h } = spot;
    usable(spot, [
      box(w - 0.04, h - 0.02, d - 0.04, woodMat, x, (h - 0.02) / 2, z),
      ...[0.06, h - 0.06].map((y) => box(w, 0.12, d, plankMat, x, y, z)),
      box(w - 0.3, 0.16, d - 0.02, stripe, x, h / 2, z),
    ]);
  }
  // The prize boxes: two side by side and one on top, taped shut.
  {
    const { x, z, w, d, h } = STOCKROOM_BOXES;
    usable(STOCKROOM_BOXES, [
      ...[-1, 1].map((side) => box(w, 0.5, d / 2 - 0.01, cardMat, x, 0.25, z + side * (d / 4 + 0.005))),
      box(w - 0.06, h - 0.51, d * 0.6, cardMat, x, 0.5 + (h - 0.51) / 2, z),
      box(0.08, 0.01, d * 0.6, plankMat, x, h - 0.005, z),
    ]);
  }

  return { shelfStock, doors: [PRIZE_CAGE_DOOR, PRIZE_CAGE_WEST_DOOR].map((door) => buildFramedDoor(door, root, physics, interactables, CAGE_DOOR_COLOR)) };
}

const SODA_COLORS = [0xe53935, 0x3949ab, 0x43a047, 0x8e24aa, 0xfb8c00] as const;
const STEEL = 0x5f6975;

/**
 * A row of shelves: its two ends, a board down its middle and one over the top, and on both of its
 * long sides empty shelves (shelfStock.ts fills them). Nothing sticks out of it.
 */
function addRack(batch: ColouredBatch, rack: StorageRack): void {
  const alongZ = rack.maxZ - rack.minZ > rack.maxX - rack.minX;
  const [min, max] = alongZ ? [rack.minZ, rack.maxZ] : [rack.minX, rack.maxX];
  const [near, far] = alongZ ? [rack.minX, rack.maxX] : [rack.minZ, rack.maxZ];
  const middle = (near + far) / 2;
  /** `a` to `b` along the row, `c` to `d` across it, heights over the ground. */
  const block = (a: number, b: number, c: number, d: number, from: number, to: number, color: number) => batch.box(
    alongZ ? { minX: c, maxX: d, minZ: a, maxZ: b } : { minX: a, maxX: b, minZ: c, maxZ: d }, GROUND_Y + from, GROUND_Y + to, color);
  const top = STORAGE_RACK_HEIGHT_M;
  block(min, min + 0.05, near, far, 0, top, STEEL);
  block(max - 0.05, max, near, far, 0, top, STEEL);
  block(min + 0.05, max - 0.05, middle - 0.02, middle + 0.02, 0, top - 0.05, STEEL);
  block(min + 0.05, max - 0.05, near, far, top - 0.05, top, STEEL);

  rack.sides.forEach((kinds, side) => {
    const [c, d] = side === 0 ? [near + 0.01, middle - 0.02] : [middle + 0.02, far - 0.01];
    for (const y of SHELF_YS) block(min + 0.05, max - 0.05, c, d, y - SHELF_BOARD_M, y, STEEL);
    const part = (max - min - 0.1) / kinds.length;
    for (let k = 1; k < kinds.length; k++) {
      const post = min + 0.05 + k * part;
      block(post - 0.02, post + 0.02, c, d, 0, top - 0.05, STEEL);
    }
  });
}

/** What is in each row, on both of its ends; and over the bottles and the rolls. */
function addRackSigns(root: THREE.Object3D): void {
  const size = { w: 1.12, h: 0.28 };
  const y = GROUND_Y + 2.25;
  const plate = new THREE.PlaneGeometry(size.w, size.h);
  const put = (material: THREE.Material, x: number, at: number, z: number, yaw: number) => {
    const sign = new THREE.Mesh(plate, material);
    sign.name = 'storage_sign';
    sign.position.set(x, at, z);
    sign.rotation.y = yaw;
    root.add(sign);
  };
  const face = (text: string) => new THREE.MeshBasicMaterial({ map: createSignTexture(text) });
  for (const { minX, maxX, minZ, maxZ, sign } of STORAGE_RACKS) {
    if (!sign) continue;
    const material = face(sign);
    put(material, (minX + maxX) / 2, y, minZ - 0.01, Math.PI);
    put(material, (minX + maxX) / 2, y, maxZ + 0.01, 0);
  }
  for (const { x, z } of [BOTTLE_SHELF, TICKET_ROLL_SHELF]) {
    put(face(x === BOTTLE_SHELF.x ? 'BOTTLES' : 'TICKET ROLLS'), x, GROUND_Y + STORAGE_RACK_HEIGHT_M - 0.15, z, 0);
  }
}

/** A panel of wire: a post at each end, a rail at the top and the bottom, and thin bars both ways between. */
function addWire(batch: BoxBatch, rect: FloorRect, from: number, to: number): void {
  const alongX = rect.maxX - rect.minX > rect.maxZ - rect.minZ;
  const [min, max] = alongX ? [rect.minX, rect.maxX] : [rect.minZ, rect.maxZ];
  const across = alongX ? (rect.minZ + rect.maxZ) / 2 : (rect.minX + rect.maxX) / 2;
  const bar = (a: number, b: number, thick: number, low: number, high: number) => {
    const [c, d] = [across - thick / 2, across + thick / 2];
    batch.add(alongX ? { minX: a, maxX: b, minZ: c, maxZ: d } : { minX: c, maxX: d, minZ: a, maxZ: b }, low, high);
  };
  const [POST, WIRE, MESH] = [0.06, 0.008, 0.12];
  for (const a of [min, max - POST]) bar(a, a + POST, POST, from, to);
  for (const low of [from, to - POST]) bar(min + POST, max - POST, POST * 0.9, low, low + POST);
  const inner = [min + POST, max - POST, from + POST, to - POST];
  const uprights = Math.round((inner[1] - inner[0]) / MESH);
  for (let i = 1; i < uprights; i++) {
    const a = inner[0] + ((inner[1] - inner[0]) * i) / uprights;
    bar(a - WIRE / 2, a + WIRE / 2, WIRE, inner[2], inner[3]);
  }
  const levels = Math.round((inner[3] - inner[2]) / MESH);
  for (let i = 1; i < levels; i++) {
    const y = inner[2] + ((inner[3] - inner[2]) * i) / levels;
    bar(inner[0], inner[1], WIRE * 0.8, y - WIRE / 2, y + WIRE / 2);
  }
}
