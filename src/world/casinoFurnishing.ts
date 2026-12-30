/**
 * The Lucky Lounge's furniture: an L-shaped couch and coffee table in the
 * North-West corner, suit signs, carpet runners, potted palms, a drinks cart
 * and wall sconces. Nothing here adds a light.
 */
import * as THREE from 'three';
import { FLOOR_Y } from './floors';
import type { CasinoSeatSpot } from './casinoSeats';
import type { InteractableManager } from './interactables';
import type { PhysicsWorld } from './physics';
import { addFittedColliders, buildSofa } from './tokenTapLounge';

/** Bounds of the whole L: the North arm runs the full width, the West arm on from its front to maxZ. */
export const CASINO_COUCH = {
  minX: 17.4, maxX: 21.0, minZ: -17.0, maxZ: -13.5, depth: 0.85,
  seatH: 0.45, backH: 0.9, backD: 0.2, armW: 0.16, armH: 0.6,
} as const;
export const CASINO_COUCH_TABLE = { x: 19.65, z: -14.8, w: 1.3, d: 0.8, h: 0.42 } as const;

const couchSeat = (index: number, spot: Pick<CasinoSeatSpot, 'x' | 'z' | 'yaw' | 'approach' | 'entry'>): CasinoSeatSpot =>
  ({ id: `casino_couch_seat_${index}`, interactableId: `casino_couch_seat_${index}`, kind: 'couch', ...spot, floor: 1 });

/** Where customers lounge: two on the North arm, one on the West arm. */
export const CASINO_COUCH_SEATS: readonly CasinoSeatSpot[] = [
  couchSeat(0, { x: 20.3, z: -16.525, yaw: 0, approach: { x: 20.75, z: -15.675 }, entry: { x: 20.3, z: -15.675 } }),
  couchSeat(1, { x: 19.3, z: -16.525, yaw: 0, approach: { x: 20.75, z: -15.675 }, entry: { x: 19.3, z: -15.675 } }),
  couchSeat(2, { x: 17.875, z: -14.8, yaw: Math.PI / 2, approach: { x: 18.625, z: -13.1 }, entry: { x: 18.625, z: -14.8 } }),
];

/** Flush on the East wall (facing West) and the North wall (facing South). */
export const CASINO_SUIT_SIGNS: readonly { suit: '♠' | '♥' | '♦' | '♣'; x: number; y: number; z: number; rotY: number }[] = [
  { suit: '♠', x: 28.97, y: 3.3, z: -14.7, rotY: -Math.PI / 2 },
  { suit: '♥', x: 28.97, y: 3.3, z: 10.5, rotY: -Math.PI / 2 },
  { suit: '♦', x: 20.0, y: 3.3, z: -16.97, rotY: 0 },
  { suit: '♣', x: 25.5, y: 3.3, z: -16.97, rotY: 0 },
];
const SIGN_SIZE = 1.1;

/** Along the West and East aisles. */
export const CASINO_RUNNERS: readonly { x: number; zMin: number; zMax: number }[] = [
  { x: 20.95, zMin: -12.9, zMax: 12.9 },
  { x: 26.0, zMin: -15.5, zMax: 12.8 },
];
export const CASINO_RUNNER_WIDTH = 1.2;
const RUNNER_Y = 0.012;
const RUNNER_TRIM_W = 0.07;

export const CASINO_PALMS: readonly { x: number; z: number }[] = [{ x: 28.4, z: -16.4 }, { x: 17.8, z: 16.4 }];
export const CASINO_DRINKS_CART = { x: 28.45, z: 14.3, w: 0.5, h: 0.95, d: 0.9 } as const;

/** 4 cm off the West, East and South walls, facing the room. */
export const CASINO_SCONCES: readonly { x: number; y: number; z: number; rotY: number }[] = [
  { x: 17.22, y: 2.7, z: -14.5, rotY: Math.PI / 2 },
  { x: 17.22, y: 2.7, z: 14.5, rotY: Math.PI / 2 },
  { x: 28.96, y: 2.7, z: -3.5, rotY: -Math.PI / 2 },
  { x: 28.96, y: 2.7, z: 3.5, rotY: -Math.PI / 2 },
  { x: 21.0, y: 2.7, z: 16.96, rotY: Math.PI },
  { x: 24.5, y: 2.7, z: 16.96, rotY: Math.PI },
];

const standard = (color: number, roughness: number, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material,
  x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function buildCouch(): { group: THREE.Group; parts: THREE.Object3D[] } {
  const { minX, maxX, minZ, maxZ, depth } = CASINO_COUCH;
  const velvet = standard(0x5a1226, 0.8);
  const cushion = standard(0x7d1d38, 0.85);
  const westLength = maxZ - (minZ + depth);
  const north = buildSofa(maxX - minX, depth, CASINO_COUCH, velvet, cushion, 3);
  north.group.position.set((minX + maxX) / 2, 0, minZ + depth / 2);
  const west = buildSofa(westLength, depth, CASINO_COUCH, velvet, cushion, 2);
  west.group.position.set(minX + depth / 2, 0, maxZ - westLength / 2);
  west.group.rotation.y = Math.PI / 2;
  const group = new THREE.Group();
  group.add(north.group, west.group);
  return { group, parts: [...north.parts, ...west.parts] };
}

function buildCoffeeTable(gold: THREE.Material): THREE.Group {
  const { w, d, h } = CASINO_COUCH_TABLE;
  const topH = 0.05;
  const table = new THREE.Group();
  add(table, new THREE.BoxGeometry(w, topH, d), standard(0x261114, 0.35), 0, h - topH / 2, 0);
  const leg = new THREE.BoxGeometry(0.05, h - topH, 0.05);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) add(table, leg, gold, sx * (w / 2 - 0.07), (h - topH) / 2, sz * (d / 2 - 0.07));
  }
  return table;
}

function createSuitTexture(suit: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#14060c';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 12;
  ctx.strokeRect(12, 12, size - 24, size - 24);
  const color = suit === '♥' || suit === '♦' ? '#ff3b52' : '#ffe9b8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 180px serif';
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.fillStyle = color;
  // U+FE0E: the text glyph, never the colour emoji.
  ctx.fillText(`${suit}\uFE0E`, size / 2, size / 2 + 8);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A pot, a slim trunk and two rings of drooping fronds, all within 0.5 m of the trunk. */
function buildPalm(gold: THREE.Material, trunk: THREE.Material, leaf: THREE.Material): THREE.Group {
  const palm = new THREE.Group();
  add(palm, new THREE.CylinderGeometry(0.27, 0.2, 0.46, 16), gold, 0, 0.23, 0);
  add(palm, new THREE.CylinderGeometry(0.04, 0.06, 1.0, 8), trunk, 0, 0.92, 0);
  const length = 0.55;
  // Origin at the frond's root, so it swings from the top of the trunk.
  const frond = new THREE.ConeGeometry(0.09, length, 4).translate(0, length / 2, 0).scale(1, 1, 0.2);
  for (const [count, tilt, turn] of [[7, 1.15, 0], [5, 0.5, 0.4]] as const) {
    for (let i = 0; i < count; i++) {
      const mesh = add(palm, frond, leaf, 0, 1.38, 0);
      mesh.rotation.set(tilt, turn + (i / count) * Math.PI * 2, 0, 'YXZ');
    }
  }
  return palm;
}

function buildDrinksCart(gold: THREE.Material): THREE.Group {
  const { w, h, d } = CASINO_DRINKS_CART;
  const cart = new THREE.Group();
  const post = new THREE.BoxGeometry(0.03, h, 0.03);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) add(cart, post, gold, sx * (w / 2 - 0.015), h / 2, sz * (d / 2 - 0.015));
  }
  const wood = standard(0x3a1a14, 0.4);
  const shelf = new THREE.BoxGeometry(w - 0.02, 0.03, d - 0.02);
  for (const y of [0.2, 0.62]) add(cart, shelf, wood, 0, y, 0);
  const bottle = new THREE.CylinderGeometry(0.035, 0.04, 0.2, 10);
  const neck = new THREE.CylinderGeometry(0.014, 0.018, 0.08, 8);
  [0x2f7d4f, 0x8c4a12, 0x9fd3e8].forEach((color, i) => {
    const glass = standard(color, 0.15, 0.1);
    const z = -0.28 + i * 0.14;
    add(cart, bottle, glass, 0.08, 0.735, z);
    add(cart, neck, glass, 0.08, 0.875, z);
    add(cart, bottle, glass, 0, 0.315, z);
  });
  const tumbler = new THREE.CylinderGeometry(0.035, 0.03, 0.09, 10);
  const clear = standard(0xe8f4ff, 0.1, 0.2);
  for (const x of [-0.1, 0, 0.1]) add(cart, tumbler, clear, x, 0.68, 0.26);
  return cart;
}

/** Builds the furnishing. The scene owns the meshes; `dispose` frees the sign textures. */
export function buildCasinoFurnishing(
  scene: THREE.Object3D,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): { props: readonly THREE.Object3D[]; dispose(): void } {
  const props: THREE.Object3D[] = [];
  const place = (name: string, prop: THREE.Object3D, x = 0, y = 0, z = 0, rotY = 0) => {
    prop.name = name;
    prop.position.set(x, FLOOR_Y[1] + y, z);
    prop.rotation.y = rotY;
    scene.add(prop);
    prop.updateWorldMatrix(true, true);
    props.push(prop);
  };
  const gold = standard(0xd4af37, 0.28, 0.82);

  const { group: couch, parts } = buildCouch();
  place('casino_couch', couch);
  addFittedColliders(physics, parts);
  interactables.registerOccluder(couch);

  const addSolid = (name: string, prop: THREE.Object3D, x: number, z: number, w: number, h: number, d: number) => {
    place(name, prop, x, 0, z);
    physics.addStaticBox(x, FLOOR_Y[1] + h / 2, z, w / 2, h / 2, d / 2);
    interactables.registerOccluder(prop);
  };
  const { x: tableX, z: tableZ, w: tableW, h: tableH, d: tableD } = CASINO_COUCH_TABLE;
  addSolid('casino_couch_table', buildCoffeeTable(gold), tableX, tableZ, tableW, tableH, tableD);
  const trunk = standard(0x6b4a2b, 0.9);
  const leaf = standard(0x2a8a50, 0.6);
  CASINO_PALMS.forEach(({ x, z }, i) => addSolid(`casino_palm_${i}`, buildPalm(gold, trunk, leaf), x, z, 0.6, 1.3, 0.6));
  const { x: cartX, z: cartZ, w: cartW, h: cartH, d: cartD } = CASINO_DRINKS_CART;
  addSolid('casino_drinks_cart', buildDrinksCart(gold), cartX, cartZ, cartW, cartH, cartD);

  const backing = new THREE.BoxGeometry(SIGN_SIZE, SIGN_SIZE, 0.026);
  const face = new THREE.PlaneGeometry(SIGN_SIZE, SIGN_SIZE);
  const faceMaterials = CASINO_SUIT_SIGNS.map(({ suit, x, y, z, rotY }, i) => {
    const material = new THREE.MeshBasicMaterial({ map: createSuitTexture(suit) });
    const sign = new THREE.Group();
    add(sign, backing, gold, 0, 0, -0.015);
    add(sign, face, material, 0, 0, 0).name = 'casino_suit_face';
    place(`casino_suit_sign_${i}`, sign, x, y, z, rotY);
    return material;
  });

  const crimson = standard(0x7a0f24, 0.95);
  const trim = standard(0xc79a2e, 0.8, 0.2);
  CASINO_RUNNERS.forEach(({ x, zMin, zMax }, i) => {
    const length = zMax - zMin;
    const runner = new THREE.Group();
    // Side by side at one height: overlapping layers this close would flicker.
    const strip = (width: number, material: THREE.Material, atX: number) => {
      add(runner, new THREE.PlaneGeometry(width, length), material, atX, 0, 0).rotation.x = -Math.PI / 2;
    };
    strip(CASINO_RUNNER_WIDTH - 2 * RUNNER_TRIM_W, crimson, 0);
    for (const side of [-1, 1]) strip(RUNNER_TRIM_W, trim, side * (CASINO_RUNNER_WIDTH - RUNNER_TRIM_W) / 2);
    place(`casino_runner_${i}`, runner, x, RUNNER_Y, (zMin + zMax) / 2);
  });

  const plate = new THREE.BoxGeometry(0.14, 0.4, 0.035);
  const shade = new THREE.CylinderGeometry(0.1, 0.06, 0.26, 14);
  const glow = new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffb347, emissiveIntensity: 1.6 });
  CASINO_SCONCES.forEach(({ x, y, z, rotY }, i) => {
    const sconce = new THREE.Group();
    add(sconce, plate, gold, 0, 0, -0.0215);
    add(sconce, shade, glow, 0, 0.04, 0.1);
    place(`casino_sconce_${i}`, sconce, x, y, z, rotY);
  });

  return {
    props,
    dispose() {
      for (const material of faceMaterials) {
        material.map?.dispose();
        // So the scene sweep does not free it again.
        material.map = null;
      }
    },
  };
}
