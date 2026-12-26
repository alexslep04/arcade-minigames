import * as THREE from 'three';
import type { CasinoSeatSpot } from './casinoSeats';
import type { InteractableManager } from './interactables';
import { JUKEBOX_SPOT } from './jobSpots';
import { keepLit } from './lighting';
import { LoungeTv } from './loungeTv';
import type { PhysicsWorld } from './physics';

/**
 * Spec 4.10: the Token Tap lounge in the bar's open North-West corner, North
 * of the U-counter. Two couches face each other across a coffee table on a
 * rug, an armchair closes the East end, and all of them face the big TV on
 * the West wall. Dressing: two floor lamps, two plants, a TOKEN TAP neon sign
 * on the North wall, a jukebox and a dartboard on the East wall. Wall-mounted
 * items have no floor collider; nothing here casts shadows or adds a light.
 */

/** Interior wall faces of the Token Tap. */
const WEST_WALL_X = -31.0;
const NORTH_WALL_Z = 2.17;
const EAST_WALL_X = -15.18;

const TABLE = { x: -27.6, z: 5.6, w: 1.3, d: 0.6, h: 0.45 } as const;
const COUCH = { length: 2.3, depth: 0.9, seatH: 0.5, backH: 0.95, backD: 0.22, armW: 0.16, armH: 0.64 } as const;
/** Couch centres: fronts at z 4.65 and 6.55, 0.65 m clear of the table. */
const NORTH_COUCH_Z = 4.2;
const SOUTH_COUCH_Z = 7.0;
const SEAT_XS = [-28.15, -27.05] as const;
/** Where a customer sits: 5 cm in front of the couch centre, toward the table. */
const SEAT_INSET = 0.05;
const ARMCHAIR = { x: -25.0, z: TABLE.z, size: 0.66, seatH: 0.48, backH: 0.9, backD: 0.16, armW: 0.12, armH: 0.62 } as const;
/**
 * Customers reach the couches through the gaps between couch and table,
 * entering from this x, East of the armchair, on the line from the nearest
 * Token Tap node (-23, 6).
 */
const LOUNGE_APPROACH_X = -24.0;
const TV = { z: TABLE.z, y: 2.0 } as const;

const northGapZ = (NORTH_COUCH_Z + COUCH.depth / 2 + TABLE.z - TABLE.d / 2) / 2;
const southGapZ = (SOUTH_COUCH_Z - COUCH.depth / 2 + TABLE.z + TABLE.d / 2) / 2;

function couchSeat(id: string, x: number, couchZ: number, gapZ: number): CasinoSeatSpot {
  const towardTable = Math.sign(gapZ - couchZ);
  return {
    id,
    interactableId: id,
    kind: 'couch',
    x,
    z: couchZ + towardTable * SEAT_INSET,
    yaw: towardTable > 0 ? 0 : Math.PI,
    approach: { x: LOUNGE_APPROACH_X, z: gapZ },
    entry: { x, z: gapZ },
  };
}

/** The 4 couch seats customers lounge in: 2 on the North couch, then 2 on the South couch. */
export const TOKEN_TAP_LOUNGE_SEATS: readonly CasinoSeatSpot[] = [
  ...SEAT_XS.map((x, i) => couchSeat(`lounge_seat_${i}`, x, NORTH_COUCH_Z, northGapZ)),
  ...SEAT_XS.map((x, i) => couchSeat(`lounge_seat_${i + 2}`, x, SOUTH_COUCH_Z, southGapZ)),
];

export const BAR_STOOL_SEAT_IDS = ['bar_stool_0', 'bar_stool_1', 'bar_stool_2', 'bar_stool_3'] as const;

/** Spec 4.8: every Token Tap seat, the 4 stools then the 4 lounge seats. */
export const BAR_SEAT_IDS: readonly string[] = [
  ...BAR_STOOL_SEAT_IDS,
  ...TOKEN_TAP_LOUNGE_SEATS.map((seat) => seat.id),
];

/** How far East of its stool (into the open floor) a customer lines up. */
const STOOL_BACK_OFF_M = 0.8;

/** The bar stools at (stoolX, z), facing the counter (West); a customer steps on from the East. */
export function barStoolSeatSpots(stoolX: number, stoolZs: readonly number[]): CasinoSeatSpot[] {
  return stoolZs.map((z, i) => {
    const id = BAR_STOOL_SEAT_IDS[i] ?? `bar_stool_${i}`;
    const entry = { x: stoolX + STOOL_BACK_OFF_M, z };
    return { id, interactableId: id, kind: 'stool', x: stoolX, z, yaw: -Math.PI / 2, approach: { ...entry }, entry };
  });
}

export interface TokenTapLounge {
  /** Every top-level prop, named `lounge_*`. */
  readonly props: readonly THREE.Object3D[];
  readonly tv: LoungeTv;
  /** Darkens the jukebox's lights and shows its OUT OF ORDER plate; cheap to call every frame. */
  setJukeboxBroken(broken: boolean, powerOut?: boolean): void;
  /** Detaches the lounge, unregisters its occluders and frees every geometry, material and texture. */
  dispose(): void;
}

type StaticBoxes = Pick<PhysicsWorld, 'addStaticBox'>;

function box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

const standard = (color: number, roughness = 0.7, metalness = 0.05) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** One static box per part, each fitted to the part's world bounds. */
export function addFittedColliders(physics: StaticBoxes, parts: readonly THREE.Object3D[]): void {
  const bounds = new THREE.Box3();
  const centre = new THREE.Vector3();
  const half = new THREE.Vector3();
  for (const part of parts) {
    part.updateWorldMatrix(true, true);
    bounds.setFromObject(part);
    bounds.getCenter(centre);
    bounds.getSize(half).multiplyScalar(0.5);
    physics.addStaticBox(centre.x, centre.y, centre.z, half.x, half.y, half.z);
  }
}

/**
 * A couch (or armchair) facing local +Z, its back along local -Z. Returns the
 * group and its collider parts: the seat block, the back and both arms.
 */
export function buildSofa(
  width: number,
  depth: number,
  dims: { seatH: number; backH: number; backD: number; armW: number; armH: number },
  fabric: THREE.Material,
  cushion: THREE.Material,
  cushions: number,
): { group: THREE.Group; parts: THREE.Object3D[] } {
  const group = new THREE.Group();
  const seat = new THREE.Group();
  const baseH = dims.seatH - 0.1;
  seat.add(box(width, baseH, depth, fabric, 0, baseH / 2, 0));
  const innerW = width - 2 * dims.armW;
  const cushionW = innerW / cushions;
  for (let i = 0; i < cushions; i++) {
    seat.add(box(cushionW - 0.02, 0.1, depth - dims.backD - 0.02, cushion,
      -innerW / 2 + cushionW * (i + 0.5), baseH + 0.05, dims.backD / 2));
  }
  const back = box(width, dims.backH, dims.backD, fabric, 0, dims.backH / 2, -depth / 2 + dims.backD / 2);
  const arms = [-1, 1].map((side) =>
    box(dims.armW, dims.armH, depth, fabric, side * (width / 2 - dims.armW / 2), dims.armH / 2, 0));
  group.add(seat, back, ...arms);
  return { group, parts: [seat, back, ...arms] };
}

function createNeonSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b0610';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 150px sans-serif';
  ctx.shadowColor = '#ff2fa0';
  ctx.shadowBlur = 36;
  ctx.fillStyle = '#ff5cc0';
  ctx.fillText('TOKEN TAP', 512, 122, 960);
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffe3f4';
  ctx.fillText('TOKEN TAP', 512, 122, 960);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(140, 216, 744, 8);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createDartboardTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, size, size);
  const wedge = (r: number, a0: number, a1: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, r, a0, a1);
    ctx.closePath();
    ctx.fill();
  };
  const step = (Math.PI * 2) / 20;
  for (let i = 0; i < 20; i++) {
    const a0 = i * step - step / 2;
    const a1 = a0 + step;
    const even = i % 2 === 0;
    wedge(118, a0, a1, even ? '#c8202b' : '#1e7a3a'); // double ring
    wedge(108, a0, a1, even ? '#161616' : '#efe3c0');
    wedge(74, a0, a1, even ? '#c8202b' : '#1e7a3a'); // treble ring
    wedge(66, a0, a1, even ? '#161616' : '#efe3c0');
  }
  for (const [r, color] of [[14, '#1e7a3a'], [6, '#c8202b']] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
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

/** The jukebox's lights: side tubes, trim strip and record window. */
const JUKEBOX_GLOW_COLORS = [0xff9f1c, 0xff2fa0, 0x00e5ff] as const;
const JUKEBOX_DARK_COLOR = 0x0b0b10;

/** Builds the lounge into `scene`, registering occluders and colliders. */
export function buildTokenTapLounge(
  scene: THREE.Scene,
  physics: StaticBoxes,
  interactables: InteractableManager,
): TokenTapLounge {
  const root = new THREE.Group();
  root.name = 'token_tap_lounge';
  scene.add(root);
  const props: THREE.Object3D[] = [];
  const occluders: THREE.Object3D[] = [];
  const addProp = (name: string, prop: THREE.Object3D, occludes = true) => {
    prop.name = name;
    root.add(prop);
    prop.updateWorldMatrix(true, true);
    props.push(prop);
    if (occludes) {
      interactables.registerOccluder(prop);
      occluders.push(prop);
    }
    return prop;
  };

  // Rug under the couches: a border and an inner field, flat on the bar floor.
  {
    const rug = new THREE.Group();
    const border = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 4.4), standard(0x5b1530, 0.95));
    border.rotation.x = -Math.PI / 2;
    border.position.y = 0.011;
    const field = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.0), standard(0x203a5c, 0.95));
    field.rotation.x = -Math.PI / 2;
    field.position.y = 0.013;
    rug.add(border, field);
    rug.position.set(-27.4, 0, TABLE.z);
    addProp('lounge_rug', rug, false);
  }

  const fabric = standard(0x6a2a52, 0.85);
  const cushion = standard(0x8c3a6c, 0.9);

  // Two couches facing each other across the table.
  for (const [name, z, yaw] of [
    ['lounge_couch_north', NORTH_COUCH_Z, 0],
    ['lounge_couch_south', SOUTH_COUCH_Z, Math.PI],
  ] as const) {
    const { group, parts } = buildSofa(COUCH.length, COUCH.depth, COUCH, fabric, cushion, 2);
    group.position.set(TABLE.x, 0, z);
    group.rotation.y = yaw;
    addProp(name, group);
    addFittedColliders(physics, parts);
  }

  // Low coffee table with a bowl of tokens.
  {
    const table = new THREE.Group();
    const wood = standard(0x4a2a17, 0.45, 0.1);
    table.add(box(TABLE.w, 0.05, TABLE.d, wood, 0, TABLE.h - 0.025, 0));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        table.add(box(0.05, TABLE.h - 0.05, 0.05, wood, sx * (TABLE.w / 2 - 0.06), (TABLE.h - 0.05) / 2, sz * (TABLE.d / 2 - 0.06)));
      }
    }
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.09, 0.07, 16), standard(0xd4af37, 0.3, 0.8));
    bowl.position.set(0.25, TABLE.h + 0.035, 0);
    table.add(bowl);
    table.position.set(TABLE.x, 0, TABLE.z);
    addProp('lounge_coffee_table', table);
    addFittedColliders(physics, [table]);
  }

  // Armchair at the open East end, facing the TV (West).
  {
    const { group, parts } = buildSofa(ARMCHAIR.size, ARMCHAIR.size, ARMCHAIR, standard(0x2f4f6f, 0.85),
      standard(0x3f6a8f, 0.9), 1);
    group.position.set(ARMCHAIR.x, 0, ARMCHAIR.z);
    group.rotation.y = -Math.PI / 2;
    addProp('lounge_armchair', group);
    addFittedColliders(physics, parts);
  }

  // The big TV, flush on the West wall, facing the lounge (+X).
  const tv = new LoungeTv();
  tv.object.position.set(WEST_WALL_X + 0.005, TV.y, TV.z);
  tv.object.rotation.y = Math.PI / 2;
  addProp('lounge_tv', tv.object);

  // Two floor lamps flanking the TV end, glowing shades only (no light).
  const lampMetal = standard(0x2b2b30, 0.4, 0.7);
  const shadeMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  [[-29.35, 3.75], [-29.35, 7.45]].forEach(([x, z], i) => {
    const lamp = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 20), lampMetal);
    base.position.y = 0.02;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.45, 8), lampMetal);
    pole.position.y = 0.04 + 1.45 / 2;
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.3, 20, 1, true), shadeMat);
    shade.position.y = 1.5;
    lamp.add(base, pole, shade);
    lamp.position.set(x, 0, z);
    addProp(`lounge_floor_lamp_${i}`, lamp);
    addFittedColliders(physics, [lamp]);
  });

  // Two potted snake plants.
  const potMat = standard(0x2d2d33, 0.6, 0.2);
  const leafMat = standard(0x2e8b57, 0.6);
  [[-30.2, 8.3], [-21.2, 2.6]].forEach(([x, z], i) => {
    const plant = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.42, 16), potMat);
    pot.position.y = 0.21;
    plant.add(pot);
    for (let k = 0; k < 7; k++) {
      const angle = (k / 7) * Math.PI * 2;
      const h = 0.7 + (k % 3) * 0.15;
      const leaf = box(0.07, h, 0.02, leafMat, Math.sin(angle) * 0.09, 0.42 + h / 2, Math.cos(angle) * 0.09);
      leaf.rotation.set(Math.cos(angle) * 0.18, angle, -Math.sin(angle) * 0.18);
      plant.add(leaf);
    }
    plant.position.set(x, 0, z);
    addProp(`lounge_plant_${i}`, plant);
    addFittedColliders(physics, [plant]);
  });

  // Neon TOKEN TAP sign on the North wall above the lounge.
  {
    const sign = new THREE.Group();
    sign.add(box(2.5, 0.7, 0.04, standard(0x120a14, 0.5), 0, 0, 0.02));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6),
      new THREE.MeshBasicMaterial({ map: createNeonSignTexture() }));
    face.position.z = 0.041;
    sign.add(face);
    sign.position.set(-28.0, 3.55, NORTH_WALL_Z + 0.002);
    addProp('lounge_neon_sign', sign);
  }

  // Jukebox against the North wall, facing the room.
  const jukeboxGlow = JUKEBOX_GLOW_COLORS.map((color) => new THREE.MeshBasicMaterial({ color }));
  const jukeboxPlateMat = new THREE.MeshBasicMaterial({ map: createOutOfOrderPlateTexture() });
  keepLit(jukeboxPlateMat);
  const jukeboxPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), jukeboxPlateMat);
  {
    const jukebox = new THREE.Group();
    const w = 0.95;
    const d = 2 * (JUKEBOX_SPOT.frontZ - JUKEBOX_SPOT.z);
    const bodyH = 1.3;
    const body = standard(0x5a1a12, 0.4, 0.3);
    const chrome = standard(0xd8dde6, 0.2, 0.9);
    jukebox.add(box(w, bodyH, d, body, 0, bodyH / 2, 0));
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, d, 24, 1, false, Math.PI / 2, Math.PI), body);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = bodyH;
    jukebox.add(crown);
    // Glowing side tubes, a record window and a speaker grille on the front face.
    for (const side of [-1, 1]) jukebox.add(box(0.06, bodyH - 0.1, 0.02, jukeboxGlow[0], side * (w / 2 - 0.08), bodyH / 2 + 0.05, d / 2 + 0.011));
    jukebox.add(box(0.62, 0.34, 0.02, jukeboxGlow[2], 0, 1.05, d / 2 + 0.011));
    jukebox.add(box(0.62, 0.06, 0.02, jukeboxGlow[1], 0, 0.8, d / 2 + 0.011));
    jukebox.add(box(0.62, 0.5, 0.02, chrome, 0, 0.4, d / 2 + 0.011));
    jukebox.position.set(JUKEBOX_SPOT.x, 0, JUKEBOX_SPOT.z);
    addProp('lounge_jukebox', jukebox);
    addFittedColliders(physics, [jukebox]);
    interactables.register('jukebox', jukebox);
    // Over the record window; added after the collider is fitted, which it is no part of.
    jukeboxPlate.name = 'jukebox_out_of_order';
    jukeboxPlate.position.set(0, 1.05, d / 2 + 0.025);
    jukeboxPlate.visible = false;
    jukebox.add(jukeboxPlate);
  }

  // Dartboard on the East wall's North segment, facing West.
  {
    const dartboard = new THREE.Group();
    dartboard.add(box(0.64, 0.64, 0.04, standard(0x3a2414, 0.7), 0, 0, 0.02));
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 32), standard(0x111111, 0.6));
    ring.rotation.x = Math.PI / 2;
    ring.position.z = 0.055;
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.225, 40),
      new THREE.MeshStandardMaterial({ map: createDartboardTexture(), roughness: 0.8 }));
    face.position.z = 0.071;
    dartboard.add(ring, face);
    dartboard.position.set(EAST_WALL_X - 0.002, 1.73, 5.0);
    dartboard.rotation.y = -Math.PI / 2;
    addProp('lounge_dartboard', dartboard);
  }

  let jukeboxLit = true;
  let disposed = false;
  return {
    props,
    tv,
    setJukeboxBroken(broken, powerOut = false) {
      jukeboxPlate.visible = broken;
      // An outage dims a lit one with the rest of the neon; one mended in the dark waits for the power.
      const lit = !broken && (jukeboxLit || !powerOut);
      if (lit === jukeboxLit) return;
      jukeboxLit = lit;
      jukeboxGlow.forEach((light, i) => light.color.setHex(lit ? JUKEBOX_GLOW_COLORS[i] : JUKEBOX_DARK_COLOR));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const prop of occluders) interactables.unregisterOccluder(prop);
      interactables.unregister('jukebox');
      tv.dispose();
      root.removeFromParent();
      const resources = new Set<{ dispose: () => void }>();
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        resources.add(obj.geometry);
        for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
          resources.add(material);
          const map = (material as THREE.MeshBasicMaterial).map;
          if (map) resources.add(map);
        }
      });
      for (const resource of resources) resource.dispose();
    },
  };
}
