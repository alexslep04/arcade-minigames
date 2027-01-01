/** The casino's walls and roof, and the diner under it. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DINER_TABLES, DINER_BENCHES } from './playerSeats';
import { CASINO_CEILING_Y, CASINO_DECK, CASINO_STAIRS, FLOOR_Y, cutOut, type FloorRect } from './floors';
import { floorGroup, stairsGroup } from './floorView';
import type { PhysicsWorld } from './physics';
import type { InteractableManager } from './interactables';

type Physics = Pick<PhysicsWorld, 'addStaticBox'>;
type SignTexture = (text: string, background: string, frame: string, textColor: string, font?: string) => THREE.Texture;

const deck = FLOOR_Y[1];
const paint = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.65 });
const glow = (color: number) => new THREE.MeshBasicMaterial({ color });

function box(parent: THREE.Object3D, mat: THREE.Material,
  x: number, y: number, z: number, w: number, h: number, d: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** How thick the arcade's ceiling is: thinner than a step, so nobody on the floor above walks into its edge. */
const CEILING_T = 0.05;

/**
 * The arcade's ceiling, and the casino over the food court: its slab, four walls and roof. The only
 * ways in are the doorways on to the turns of its two stairs, whose own walls `buildStairs` puts up.
 */
export function buildCasinoShell(scene: THREE.Scene, physics: Physics, interactables: InteractableManager): void {
  const upper = floorGroup(scene, 1);
  const shell = stairsGroup(scene);
  const midnight = paint(0x101329);
  const wine = paint(0x361221);
  const brass = new THREE.MeshStandardMaterial({ color: 0xf2b949, metalness: 0.55, roughness: 0.3 });
  /** A piece that closes the view: what one sees, what stops a look and what stops a body are the same box. */
  const closed = (parent: THREE.Object3D, material: THREE.Material, r: FloorRect, from: number, to: number) => {
    const [x, y, z] = [(r.minX + r.maxX) / 2, (from + to) / 2, (r.minZ + r.maxZ) / 2];
    const [w, h, d] = [r.maxX - r.minX, to - from, r.maxZ - r.minZ];
    interactables.registerOccluder(box(parent, material, x, y, z, w, h, d));
    physics.addStaticBox(x, y, z, w / 2, h / 2, d / 2);
  };
  // Over the arcade as far as the food court, which the slab covers, but not the stairs that go through.
  for (const piece of cutOut({ minX: -31, maxX: CASINO_DECK.minX, minZ: -23, maxZ: 23 },
    CASINO_STAIRS.map(({ shaft }) => shaft.block))) {
    closed(scene, midnight, piece, deck, deck + CEILING_T);
  }

  // The carpet and gold edging sit above this slab. Its collider ends a controller skin below it.
  const { minX, maxX, minZ, maxZ, thickness } = CASINO_DECK;
  const slab = box(shell, midnight, (minX + maxX) / 2, deck - thickness / 2, (minZ + maxZ) / 2,
    maxX - minX, thickness, maxZ - minZ);
  slab.name = 'casino_deck';
  physics.addStaticBox(23, deck - 0.065, 0, 6, 0.015, 17);
  interactables.registerOccluder(slab);
  closed(upper, midnight, CASINO_DECK, CASINO_CEILING_Y, CASINO_CEILING_Y + 0.2);
  const wall = (x: number, z: number, w: number, d: number) =>
    closed(upper, wine, { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }, deck, CASINO_CEILING_Y);
  wall(29.17, 0, 0.34, 34);
  for (const side of [-1, 1]) {
    wall(23, side * 17.17, 12.68, 0.34);
    for (const h of [1, 4.55]) box(upper, brass, 23, deck + h, side * 16.97, 11.6, 0.055, 0.04);
  }
  for (const h of [1, 4.55]) box(upper, brass, 28.97, deck + h, 0, 0.04, 0.055, 34);
  // The West wall, from one stair's doorway to the other's, and beyond both to the corners.
  const [north, south] = CASINO_STAIRS.map(({ shaft }) => shaft.door);
  // Those last two are thin, flush with the casino's side, to leave more room round the fin on the turn.
  for (const [from, to] of [[minZ, north.minZ], [south.maxZ, maxZ]]) wall(minX + 0.09, (from + to) / 2, 0.18, to - from);
  const middle = (north.maxZ + south.minZ) / 2;
  const length = south.minZ - north.maxZ;
  wall(minX, middle, 0.36, length);
  for (const h of [1, 4.55]) box(upper, brass, minX + 0.2, deck + h, middle, 0.04, 0.055, length);
}

/** Bake repeating diner details by finish. The solid pieces keep individual collision bounds. */
export function buildFoodCourt(scene: THREE.Scene, physics: Physics, interactables: InteractableManager,
  signTexture: SignTexture): void {
  const court = new THREE.Group();
  court.name = 'food_court';
  scene.add(court);
  const teal = paint(0x107575);
  const coral = paint(0xdb4251);
  const ivory = paint(0xffe6b7);
  const dark = paint(0x1b2330);
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd1dfe0, metalness: 0.5, roughness: 0.3 });
  const warm = glow(0xffdc8b);
  const pieces = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const trim = (material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    if (!pieces.has(material)) pieces.set(material, []);
    pieces.get(material)!.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  };
  const solid = (material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const mesh = box(court, material, x, y, z, w, h, d);
    physics.addStaticBox(x, y, z, w / 2, h / 2, d / 2);
    interactables.registerOccluder(mesh);
    return mesh;
  };
  const sign = (label: string, x: number, y: number, z: number, yaw: number, width: number) => {
    const map = signTexture(label, '#082c38', '#ff6773', '#ffe8ae', 'bold 50px sans-serif');
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4), new THREE.MeshBasicMaterial({ map }));
    panel.position.set(x, y, z);
    panel.rotation.y = yaw;
    panel.name = label;
    court.add(panel);
  };
  // A checkerboard tile and a double inlay around the room.
  const tiles = new THREE.DataTexture(new Uint8Array([
    186, 202, 191, 255, 123, 160, 161, 255, 123, 160, 161, 255, 186, 202, 191, 255,
  ]), 2, 2);
  tiles.colorSpace = THREE.SRGBColorSpace;
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  tiles.repeat.set(8, 23);
  tiles.generateMipmaps = true;
  tiles.minFilter = THREE.LinearMipmapLinearFilter;
  tiles.needsUpdate = true;
  const tile = new THREE.Mesh(new THREE.PlaneGeometry(11.83, 34), new THREE.MeshStandardMaterial({ map: tiles }));
  tile.position.set(23.085, 0.006, 0);
  tile.rotation.x = -Math.PI / 2;
  court.add(tile);
  for (const x of [17.6, 28.55]) {
    box(court, teal, x, 0.009, 0, 0.12, 0.002, 34);
    box(court, coral, x + 0.15, 0.009, 0, 0.05, 0.002, 34);
  }
  // Two rows of four booths leave an aisle along each wall and one between them, and the crossways to the exits.
  for (const { x, z, side, name } of DINER_BENCHES) {
    const vinyl = z < 0 ? coral : teal;
    const bench = new THREE.Group();
    bench.name = name;
    court.add(bench);
    bench.add(new THREE.Mesh(mergeGeometries([
      new THREE.BoxGeometry(2, 0.48, 0.57).translate(x, 0.24, z),
      new THREE.BoxGeometry(2, 0.56, 0.16).translate(x, 0.76, z + side * 0.2),
    ]), vinyl));
    physics.addStaticBox(x, 0.24, z, 1, 0.24, 0.285);
    physics.addStaticBox(x, 0.76, z + side * 0.2, 1, 0.28, 0.08);
    interactables.registerOccluder(bench);
    trim(ivory, x, 0.97, z + side * 0.2, 2.01, 0.045, 0.18);
    trim(dark, x, 0.09, z, 2.01, 0.18, 0.58);
  }
  for (const { x, z } of DINER_TABLES) {
    const vinyl = z < 0 ? coral : teal;
    solid(ivory, x, 0.76, z, 1.85, 0.085, 0.85).name = 'diner_table';
    trim(chrome, x, 0.697, z, 1.8, 0.041, 0.83);
    for (const dx of [-0.6, 0.6]) trim(chrome, x + dx, 0.35, z, 0.13, 0.7, 0.3);
    // Napkin dispenser and ketchup/mustard pair.
    trim(chrome, x, 0.91, z, 0.17, 0.215, 0.14);
    trim(ivory, x, 1.04, z, 0.14, 0.06, 0.02);
    for (const side of [-1, 1]) {
      trim(side < 0 ? coral : warm, x + side * 0.18, 0.9, z, 0.075, 0.2, 0.075);
      trim(ivory, x + side * 0.18, 1.03, z, 0.03, 0.06, 0.03);
    }
    trim(dark, x, 4.25, z, 0.035, 1.4, 0.035);
    trim(vinyl, x, 3.55, z, 1.6, 0.2, 0.55);
    trim(warm, x, 3.43, z, 1.47, 0.05, 0.43);
  }
  // North counter, striped canopy and backlit menu. The south end is reserved for the soda bank.
  solid(teal, 23, 0.52, -16.26, 5, 1.04, 1.46).name = 'diner_counter';
  trim(ivory, 23, 1.09, -16.19, 5.2, 0.1, 1.6);
  trim(warm, 23, 0.88, -15.51, 4.92, 0.05, 0.04);
  for (let i = 0; i < 17; i++) {
    const x = 23 + (i - 8) * 0.32;
    const stripe = i % 2 ? ivory : coral;
    trim(stripe, x, 3.45, -16.16, 0.32, 0.2, 1.65);
    trim(stripe, x, 3.23, -15.39, 0.32, 0.27, 0.11);
  }
  sign('BURGERS', 21.4, 2.45, -16.93, 0, 1.5);
  sign('FRIES', 23, 2.45, -16.93, 0, 1.5);
  sign('SHAKES', 24.6, 2.45, -16.93, 0, 1.5);
  sign('FOOD COURT', 16.785, 4.12, 0, -Math.PI / 2, 4.3);
  sign('SODA STATION', 23.5, 3.58, 16.93, Math.PI, 4.1);
  sign('CASINO UPSTAIRS', 17.215, 4.12, 0, Math.PI / 2, 4.3);
  for (const [material, geometries] of pieces) court.add(new THREE.Mesh(mergeGeometries(geometries), material));
}
