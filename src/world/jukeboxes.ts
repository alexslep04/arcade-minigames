import * as THREE from 'three';
import { jukeboxVolume } from '../audio/sfx';
import type { XZ } from './crowd';
import { distanceOnFloor, stairAt, stairMetres } from './floors';
import type { InteractableManager } from './interactables';
import { JUKEBOX_SPOT } from './jobSpots';
import { keepLit } from './lighting';
import type { PhysicsWorld } from './physics';
import { addFittedColliders } from './tokenTapLounge';

/**
 * The jukeboxes around the building (V6 §C). They play one tune, as loud as the
 * nearest working one makes it. Only the Token Tap's breaks and is repaired.
 */

export type JukeboxId = 'jukebox' | `jukebox_${'arcade' | 'west_wing' | 'south_lounge' | 'casino' | 'break_room'}`;

/** The middle of its footprint; yaw 0 faces +Z, π/2 faces +X. */
export interface JukeboxSpot extends XZ { id: JukeboxId; yaw: number }

/** Each has its back to a wall, a centimetre or two off it or off the rail along it. */
export const JUKEBOX_SPOTS: readonly JukeboxSpot[] = [
  { id: 'jukebox', x: JUKEBOX_SPOT.x, z: JUKEBOX_SPOT.z, yaw: 0 },
  // The lobby divider's hall face, West of the way through.
  { id: 'jukebox_arcade', x: -7, z: -12.49, yaw: 0 },
  // The West wall, between the trash bin and the plant by the restroom.
  { id: 'jukebox_west_wing', x: -30.62, z: -13.65, yaw: Math.PI / 2 },
  // The South wall, between the West booth and the restroom door.
  { id: 'jukebox_south_lounge', x: -5, z: 22.62, yaw: Math.PI },
  // The East wall, between the TV and the slots.
  { id: 'jukebox_casino', x: 28.62, z: 1.3, yaw: -Math.PI / 2 },
  // The East wall, between the table and the floor under the TV: the one stretch no walk needs.
  { id: 'jukebox_break_room', x: -10.01, z: -27.45, yaw: -Math.PI / 2 },
];

export function isJukeboxId(id: string): id is JukeboxId {
  return JUKEBOX_SPOTS.some((spot) => spot.id === id);
}

/** 0..1: the loudest working jukebox at this point. None is heard through a floor. */
export function jukeboxesVolumeAt(at: XZ, brokenIds: ReadonlySet<JukeboxId>): number {
  const stair = stairAt(at);
  const walked = stair ? stairMetres(at, stair) : 0;
  let loudest = 0;
  for (const spot of JUKEBOX_SPOTS) {
    if (!brokenIds.has(spot.id)) loudest = Math.max(loudest, jukeboxVolume(distanceOnFloor(stair?.top ?? at, spot) + walked));
  }
  return loudest / (1 + walked);
}

const WIDTH = 0.95;
const DEPTH = 2 * (JUKEBOX_SPOT.frontZ - JUKEBOX_SPOT.z);
const BODY_H = 1.3;
/** The middle of the record window, which the OUT OF ORDER plate covers. */
const WINDOW_Y = 1.05;
/** The lights: side tubes, trim strip and record window. */
const GLOW_COLORS = [0xff9f1c, 0xff2fa0, 0x00e5ff] as const;
const DARK_COLOR = 0x0b0b10;

export interface Jukeboxes {
  /** In `JUKEBOX_SPOTS` order. */
  readonly props: readonly THREE.Object3D[];
  /** Darkens the Token Tap jukebox's lights and shows its OUT OF ORDER plate; cheap to call every frame. */
  setTokenTapBroken(broken: boolean, powerOut?: boolean): void;
  /** Detaches them all, unregisters them and frees every geometry, material and texture. */
  dispose(): void;
}

function createOutOfOrderPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c4141f';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#ffe9e0';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 484, 228);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OUT OF', 256, 84, 440);
  ctx.fillText('ORDER', 256, 176, 440);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Builds every jukebox into `scene`, solid and registered under its id. */
export function buildJukeboxes(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): Jukeboxes {
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x5a1a12, roughness: 0.4, metalness: 0.3 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.2, metalness: 0.9 });
  const createGlow = () => GLOW_COLORS.map((color) => new THREE.MeshBasicMaterial({ color }));
  // The Token Tap's lights go dark alone when it breaks.
  const tokenTapGlow = createGlow();
  const sharedGlow = createGlow();

  const bodyGeo = new THREE.BoxGeometry(WIDTH, BODY_H, DEPTH);
  const crownGeo = new THREE.CylinderGeometry(WIDTH / 2, WIDTH / 2, DEPTH, 24, 1, false, Math.PI / 2, Math.PI);
  const tubeGeo = new THREE.BoxGeometry(0.06, BODY_H - 0.1, 0.02);
  const windowGeo = new THREE.BoxGeometry(0.62, 0.34, 0.02);
  const stripGeo = new THREE.BoxGeometry(0.62, 0.06, 0.02);
  const grilleGeo = new THREE.BoxGeometry(0.62, 0.5, 0.02);
  const plateGeo = new THREE.PlaneGeometry(0.6, 0.3);

  const plateTexture = createOutOfOrderPlateTexture();
  const plateMat = new THREE.MeshBasicMaterial({ map: plateTexture });
  keepLit(plateMat);
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.name = 'jukebox_out_of_order';
  plate.position.set(0, WINDOW_Y, DEPTH / 2 + 0.025);
  plate.visible = false;

  const props = JUKEBOX_SPOTS.map(({ id, x, z, yaw }) => {
    const [tubeMat, stripMat, windowMat] = id === 'jukebox' ? tokenTapGlow : sharedGlow;
    const jukebox = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, px: number, py: number, pz: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(px, py, pz);
      jukebox.add(mesh);
      return mesh;
    };
    const frontZ = DEPTH / 2 + 0.011;
    add(bodyGeo, bodyMat, 0, BODY_H / 2, 0);
    add(crownGeo, bodyMat, 0, BODY_H, 0).rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) add(tubeGeo, tubeMat, side * (WIDTH / 2 - 0.08), BODY_H / 2 + 0.05, frontZ);
    add(windowGeo, windowMat, 0, WINDOW_Y, frontZ);
    add(stripGeo, stripMat, 0, 0.8, frontZ);
    add(grilleGeo, chromeMat, 0, 0.4, frontZ);
    jukebox.name = id === 'jukebox' ? 'lounge_jukebox' : id;
    jukebox.position.set(x, 0, z);
    jukebox.rotation.y = yaw;
    scene.add(jukebox);
    addFittedColliders(physics, [jukebox]);
    // Over the record window; added after the collider is fitted, which it is no part of.
    if (id === 'jukebox') jukebox.add(plate);
    interactables.registerOccluder(jukebox);
    interactables.register(id, jukebox);
    return jukebox;
  });

  let lit = true;
  let disposed = false;
  return {
    props,
    setTokenTapBroken(broken, powerOut = false) {
      plate.visible = broken;
      // An outage dims a lit one with the rest of the neon; one mended in the dark waits for the power.
      const nowLit = !broken && (lit || !powerOut);
      if (nowLit === lit) return;
      lit = nowLit;
      tokenTapGlow.forEach((light, i) => light.color.setHex(lit ? GLOW_COLORS[i] : DARK_COLOR));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      props.forEach((jukebox, i) => {
        interactables.unregisterOccluder(jukebox);
        interactables.unregister(JUKEBOX_SPOTS[i].id);
        jukebox.removeFromParent();
      });
      for (const geometry of [bodyGeo, crownGeo, tubeGeo, windowGeo, stripGeo, grilleGeo, plateGeo]) geometry.dispose();
      for (const material of [bodyMat, chromeMat, ...tokenTapGlow, ...sharedGlow, plateMat]) material.dispose();
      plateTexture.dispose();
    },
  };
}
