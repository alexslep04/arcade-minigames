/** The open gallery over the arcade and the diner that shares its footprint. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DINER_TABLES, DINER_BENCHES } from './playerSeats';
import { ATRIUM, CASINO_DECK, FLOOR_Y, cutOut } from './floors';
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

/** The deck closes off the food court. Its west rail looks across a double-height central hall. */
export function buildCasinoShell(scene: THREE.Scene, physics: Physics, interactables: InteractableManager): void {
  const upper = floorGroup(scene, 1);
  const shell = stairsGroup(scene);
  const midnight = paint(0x101329);
  const wine = paint(0x361221);
  const brass = new THREE.MeshStandardMaterial({ color: 0xf2b949, metalness: 0.55, roughness: 0.3 });
  const neon = glow(0xff3865);
  // Keep the existing low ceilings over the security room, fire stairs, west wing and food court.
  const panels = cutOut({ minX: -31, maxX: 31, minZ: -23, maxZ: 23 }, [ATRIUM]);
  const ceiling = new THREE.Mesh(mergeGeometries(panels.map(({ minX, maxX, minZ, maxZ }) =>
    new THREE.PlaneGeometry(maxX - minX, maxZ - minZ).rotateX(Math.PI / 2)
      .translate((minX + maxX) / 2, deck, (minZ + maxZ) / 2))), midnight);
  scene.add(ceiling);

  // The carpet and gold edging sit above this slab. Its collider ends a controller skin below it.
  const { minX, maxX, minZ, maxZ, thickness } = CASINO_DECK;
  const slab = box(shell, midnight, (minX + maxX) / 2, deck - thickness / 2, (minZ + maxZ) / 2,
    maxX - minX, thickness, maxZ - minZ);
  slab.name = 'casino_deck';
  physics.addStaticBox(23, deck - 0.065, 0, 6, 0.015, 17);
  interactables.registerOccluder(slab);
  box(shell, midnight, 2, deck + 5.1, 0, 30, 0.2, 28);
  box(shell, midnight, 23, deck + 5.1, 0, 12, 0.2, 34);
  box(shell, midnight, -13.1, deck + 2.5, 0, 0.2, 5, 28);
  const wall = (x: number, z: number, w: number, d: number) => {
    const panel = box(upper, wine, x, deck + 2.5, z, w, 5, d);
    physics.addStaticBox(x, deck + 2.5, z, w / 2, 2.5, d / 2);
    interactables.registerOccluder(panel);
  };
  wall(29.17, 0, 0.34, 34);
  for (const side of [-1, 1]) {
    box(shell, midnight, 2, deck + 2.5, side * 14.1, 30, 5, 0.2);
    box(shell, neon, 2, deck + 4.55, side * 13.97, 30, 0.05, 0.06);
    wall(23, side * 17.17, 12.68, 0.34);
    wall(17, side * 15.35, 0.36, 3.3);
    for (const h of [1, 4.55]) box(upper, brass, 23, deck + h, side * 16.97, 11.6, 0.055, 0.04);
  }
  for (const h of [1, 4.55]) box(upper, brass, 28.97, deck + h, 0, 0.04, 0.055, 34);
  // A brass handrail terminates at the two stair openings. The continuous safety glass keeps
  // a jumping player on the gallery while leaving the view into the arcade open.
  const rail = new THREE.Group();
  rail.name = 'casino_balcony';
  upper.add(rail);
  const glass = new THREE.MeshStandardMaterial({ color: 0x8dbddd, transparent: true, opacity: 0.14, depthWrite: false });
  box(rail, glass, 17.05, deck + 0.95, 0, 0.045, 1.9, 23);
  box(rail, brass, 17.05, deck + 1.08, 0, 0.126, 0.095, 23);
  box(rail, neon, 17.05, deck + 0.1, 0, 0.12, 0.06, 23);
  const posts = Array.from({ length: 13 }, (_, i) =>
    new THREE.BoxGeometry(0.08, 1.08, 0.08).translate(17.05, deck + 0.54, -11.46 + i * 1.91));
  rail.add(new THREE.Mesh(mergeGeometries(posts), brass));
  interactables.registerFence(rail);
  physics.addStaticBox(17.05, deck + 0.95, 0, 0.065, 0.95, 11.5);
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
  // Two pairs of booths leave both long aisles and the crossways to the exits clear.
  for (const { x, z, side, name } of DINER_BENCHES) {
    const vinyl = z < 0 ? coral : teal;
    const bench = new THREE.Group();
    bench.name = name;
    court.add(bench);
    box(bench, vinyl, x, 0.24, z, 2, 0.48, 0.57);
    box(bench, vinyl, x, 0.76, z + side * 0.2, 2, 0.56, 0.16);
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
