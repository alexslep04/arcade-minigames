import * as THREE from 'three';
import { TOOL_LABELS } from '../sim/equipment';
import type { StaffState, ToolId } from '../sim/types';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { NORTH_WALL_BACK_Z, box, buildNorthAnnexShell, createSignTexture } from './northAnnex';
import type { PhysicsWorld } from './physics';

/**
 * The maintenance room: an exterior annex behind the North wall (z = -23),
 * entered through a door from the lobby, near the manager booth. The employee
 * room stands West of it.
 * `maxZ` is the lobby face of the North wall (0.5 m thick, to z = -23.5).
 */
export const MAINTENANCE_ROOM_BOUNDS = {
  minX: -9.0,
  maxX: -3.7,
  minZ: -27.3,
  maxZ: -23.0,
  doorXMin: -7.95,
  doorXMax: -6.45,
  doorHeight: 2.6,
} as const;

export const MAINTENANCE_DOOR_ID = 'closet_door';

/** A solid unit against the East wall, used from its -X side. `w` is along x, `d` along z. */
export interface MaintenanceUnit {
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Where a player or worker stands to use it. */
  readonly stand: { readonly x: number; readonly z: number };
}

/** The drinks crates for the SOLD OUT Fizz-O-Matics. */
export const MAINTENANCE_FRIDGE: MaintenanceUnit =
  { x: -4.075, z: -26.6, w: 0.75, d: 0.9, h: 1.95, stand: { x: -4.9, z: -26.6 } };
export const MAINTENANCE_SOAP_SHELF: MaintenanceUnit =
  { x: -3.875, z: -25.5, w: 0.35, d: 1.0, h: 1.5, stand: { x: -4.6, z: -25.5 } };
export const MAINTENANCE_DISPOSAL: MaintenanceUnit =
  { x: -4.25, z: -24.0, w: 1.0, d: 0.9, h: 1.3, stand: { x: -5.15, z: -24.0 } };

/** The keys' board on the room face of the North wall, facing -Z. `hooks` are x positions. */
export const MAINTENANCE_KEY_BOARD = {
  x: -8.5, y: 1.45, z: -23.515, w: 0.8, h: 0.5,
  hooks: { cabinetKey: -8.7, jukeboxKey: -8.3 },
  stand: { x: -8.4, z: -24.25 },
} as const;

/** The workbench under a pegboard on the back wall. `spots` are x positions, each used from (x, standZ). */
export const MAINTENANCE_TOOL_RACK = {
  x: -7.2, z: -27.075, w: 2.6, d: 0.45, benchH: 0.9,
  spots: { toolkit: -8.15, plunger: -7.5, wireClippers: -6.85, repairKit: -6.2 },
  standZ: -26.4,
} as const;

export const MAINTENANCE_MOP_BUCKET = { x: -5.55, z: -26.95 } as const;

/** The bench along the West wall. */
export const REST_BENCH = { x: -8.8, z: -25.7, w: 0.4, d: 1.8, seatH: 0.45 } as const;

/** Seats on the bench, facing the room, each with the floor point in front of it. */
export const MAINTENANCE_REST_SPOTS: readonly {
  x: number; z: number; yaw: number; approach: { x: number; z: number };
}[] = [-26.2, -25.7, -25.2].map((z) => ({ x: -8.78, z, yaw: Math.PI / 2, approach: { x: -8.2, z } }));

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
export function addToolSpot(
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

/** Turns a +Z-facing plate to face the room from the East wall (-X). */
const FACE_WEST = -Math.PI / 2;

/** A name plate, its texture drawn once. Disposed with the scene. */
function labelPlate(text: string, w: number, x: number, y: number, z: number, rotY = 0): THREE.Mesh {
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(w, w / 4), // the sign texture is 4:1
    new THREE.MeshBasicMaterial({ map: createSignTexture(text) }),
  );
  plate.name = 'maintenance_label';
  plate.position.set(x, y, z);
  plate.rotation.y = rotY;
  return plate;
}

/** Diagonal yellow and black warning stripes. */
function createHazardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffc21a';
  ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = '#17181c';
  for (let x = -48; x < 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 48);
    ctx.lineTo(x + 32, 48);
    ctx.lineTo(x + 80, 0);
    ctx.lineTo(x + 48, 0);
    ctx.closePath();
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function cylinder(
  rTop: number, rBottom: number, h: number, material: THREE.Material, x: number, y: number, z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, 14), material);
  mesh.position.set(x, y, z);
  return mesh;
}

const matte = (color: number, roughness = 0.6, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

/**
 * The maintenance room, its door and what stands in it: the key board, the tool
 * rack, the mop bucket, the drinks fridge, the soap shelf, the garbage disposal
 * and a bench. The Skimmer is in the security room.
 * Disposed with the scene. Returns the door for the world's door registry.
 */
export function buildMaintenanceRoom(
  scene: THREE.Scene,
  physics: StaticBoxes,
  interactables: InteractableManager,
  toolSpots: ToolSpotItems,
): HingedDoor {
  const { minZ } = MAINTENANCE_ROOM_BOUNDS;
  const opening = buildNorthAnnexShell(scene, physics, interactables, MAINTENANCE_ROOM_BOUNDS,
    { sign: 'MAINTENANCE', floor: 0x4a4d55, wall: 0x3a4250, frame: 0x8a6d1f });

  const steelMat = matte(0x8c96a3, 0.4, 0.7);
  const darkMat = matte(0x23262d, 0.7, 0.3);
  const woodMat = matte(0xb08a5a, 0.9);
  // Raycasts still hit a fully transparent mesh, so small tools can be aimed at.
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });

  /** Adds a solid prop: its group is an occluder, with one collider from the floor to `h`. */
  const addProp = (name: string, prop: THREE.Group, x: number, z: number, w: number, h: number, d: number) => {
    prop.name = `maintenance_room_${name}`;
    scene.add(prop);
    interactables.registerOccluder(prop);
    physics.addStaticBox(x, h / 2, z, w / 2, h / 2, d / 2);
  };
  /** Adds a tool's home spot: `extras` stay put, `item` leaves with the tool. */
  const addSpot = (tool: ToolId, item: THREE.Group, x: number, y: number, z: number, ...extras: THREE.Object3D[]) => {
    const spot = new THREE.Group();
    const hit = box(0.45, 0.5, 0.35, hitMat, x, y, z);
    hit.name = 'tool_spot_hit';
    spot.add(...extras, item, hit);
    addToolSpot(scene, interactables, toolSpots, tool, spot, item);
  };

  // Key board beside the door: wall-mounted, so no collider or occluder of its own.
  {
    const { x, y, z, w, h, hooks } = MAINTENANCE_KEY_BOARD;
    const faceZ = z - 0.015;
    const board = new THREE.Group();
    board.name = 'maintenance_room_key_board';
    board.add(box(w, h, 0.03, woodMat, x, y, z));
    scene.add(board);
    const hookMat = matte(0xd4af37, 0.3, 0.85);
    const keys = [
      ['cabinetKey', 'CABINET KEY', hookMat],
      ['jukeboxKey', 'JUKEBOX KEY', matte(0xff4fa3, 0.3, 0.6)],
    ] as const;
    for (const [tool, label, keyMat] of keys) {
      const hx = hooks[tool];
      board.add(labelPlate(label, 0.38, hx, y - 0.17, faceZ - 0.005, Math.PI));
      const key = new THREE.Group();
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.01, 8, 16), keyMat);
      bow.position.set(hx, y + 0.1, faceZ - 0.035);
      key.add(bow);
      key.add(box(0.016, 0.12, 0.008, keyMat, hx, y + 0.01, faceZ - 0.035));
      for (const dy of [-0.045, -0.015]) key.add(box(0.036, 0.014, 0.008, keyMat, hx + 0.018, y + dy, faceZ - 0.035));
      addSpot(tool, key, hx, y, NORTH_WALL_BACK_Z - 0.175,
        box(0.02, 0.02, 0.06, hookMat, hx, y + 0.13, faceZ - 0.03));
    }
  }

  // Tool rack on the back wall, facing the doorway: a workbench under a pegboard.
  {
    const { x, z, w, d, benchH, spots } = MAINTENANCE_TOOL_RACK;
    const bench = new THREE.Group();
    bench.add(box(w, 0.05, d, darkMat, x, benchH - 0.025, z));
    for (const dx of [-w / 2 + 0.04, 0, w / 2 - 0.04]) {
      bench.add(box(0.05, benchH - 0.05, d - 0.04, steelMat, x + dx, (benchH - 0.05) / 2, z));
    }
    addProp('tool_rack', bench, x, z, w, benchH, d);

    const pegboard = new THREE.Group();
    pegboard.name = 'maintenance_room_pegboard';
    pegboard.add(box(w, 1.0, 0.03, woodMat, x, 1.45, minZ + 0.015));
    for (const tool of ['toolkit', 'plunger', 'wireClippers', 'repairKit'] as const) {
      pegboard.add(labelPlate(TOOL_LABELS[tool].toUpperCase(), 0.4, spots[tool], 1.9, minZ + 0.036));
    }
    scene.add(pegboard);

    /** A carry case standing on the bench, `trim` its handle and latches. */
    const toolCase = (cx: number, cw: number, color: number, trim: THREE.Material) => {
      const item = new THREE.Group();
      item.add(box(cw, 0.2, 0.24, matte(color, 0.5, 0.3), cx, benchH + 0.1, z));
      item.add(box(cw * 0.52, 0.04, 0.04, trim, cx, benchH + 0.22, z));
      for (const dx of [-cw / 4, cw / 4]) item.add(box(0.04, 0.06, 0.01, trim, cx + dx, benchH + 0.13, z + 0.122));
      return item;
    };
    addSpot('toolkit', toolCase(spots.toolkit, 0.5, 0xc4282b, darkMat), spots.toolkit, benchH + 0.25, z);
    addSpot('repairKit', toolCase(spots.repairKit, 0.44, 0x1f7a5c, matte(0xffd166, 0.5)),
      spots.repairKit, benchH + 0.25, z);

    // The plunger and the clippers hang on the pegboard.
    const wallZ = minZ + 0.11;
    const hitZ = minZ + 0.175;
    const peg = (px: number, y: number) => box(0.02, 0.02, 0.1, steelMat, px, y, minZ + 0.075);
    const plunger = new THREE.Group();
    plunger.add(cylinder(0.015, 0.015, 0.4, woodMat, spots.plunger, 1.48, wallZ));
    plunger.add(cylinder(0.035, 0.075, 0.1, matte(0xb3372f, 0.8), spots.plunger, 1.25, wallZ));
    addSpot('plunger', plunger, spots.plunger, 1.45, hitZ, peg(spots.plunger, 1.7));

    const clippers = new THREE.Group();
    const gripMat = matte(0xff7a1a, 0.7);
    for (const side of [-1, 1]) {
      const grip = box(0.028, 0.24, 0.025, gripMat, spots.wireClippers + side * 0.04, 1.35, wallZ);
      grip.rotation.z = side * 0.2;
      const jaw = box(0.024, 0.12, 0.022, steelMat, spots.wireClippers + side * 0.014, 1.53, wallZ);
      jaw.rotation.z = side * -0.12;
      clippers.add(grip, jaw);
    }
    clippers.add(box(0.05, 0.05, 0.03, steelMat, spots.wireClippers, 1.47, wallZ));
    addSpot('wireClippers', clippers, spots.wireClippers, 1.45, hitZ, peg(spots.wireClippers, 1.6));
  }

  // Mop bucket beside the rack, the mop standing in it.
  {
    const { x, z } = MAINTENANCE_MOP_BUCKET;
    const mop = new THREE.Group();
    mop.add(cylinder(0.02, 0.02, 1.4, matte(0x3b6fd1, 0.5), x, 0.75, z));
    mop.add(cylinder(0.12, 0.16, 0.2, matte(0xe8e2d0, 1), x, 0.26, z));
    addSpot('mop', mop, x, 0.61, z, cylinder(0.22, 0.19, 0.36, matte(0xffc21a, 0.55), x, 0.18, z));
    physics.addStaticBox(x, 0.2, z, 0.23, 0.2, 0.23);
    scene.add(labelPlate('MOP', 0.4, x, 1.6, minZ + 0.006));
  }

  // Drinks fridge: cans on four shelves behind a glass door, two crates below.
  {
    const { x, z, w, d, h } = MAINTENANCE_FRIDGE;
    const front = x - w / 2;
    const casing = matte(0xd9dee6, 0.4, 0.3);
    const fridge = new THREE.Group();
    fridge.add(box(0.04, h, d, casing, x + w / 2 - 0.02, h / 2, z));
    for (const dz of [-d / 2 + 0.02, d / 2 - 0.02]) fridge.add(box(w, h, 0.04, casing, x, h / 2, z + dz));
    fridge.add(box(w, 0.06, d, casing, x, h - 0.03, z));
    fridge.add(box(w, 0.04, d, casing, x, 0.02, z));
    fridge.add(box(0.02, 0.02, d - 0.12, new THREE.MeshBasicMaterial({ color: 0xe8f6ff }), front + 0.1, h - 0.08, z));

    const canGeometry = new THREE.CylinderGeometry(0.04, 0.04, 0.15, 12);
    const canMats = [0xe53935, 0x3949ab, 0x43a047, 0x8e24aa, 0xfb8c00].map((color) => matte(color, 0.35, 0.5));
    [0.72, 1.0, 1.28, 1.56].forEach((shelfY, row) => {
      fridge.add(box(w - 0.1, 0.02, d - 0.08, steelMat, x + 0.02, shelfY, z));
      for (let i = 0; i < 5; i++) {
        const can = new THREE.Mesh(canGeometry, canMats[(i + row) % canMats.length]);
        can.position.set(front + 0.18, shelfY + 0.085, z + (i - 2) * 0.15);
        fridge.add(can);
      }
    });
    for (const y of [0.18, 0.5]) {
      fridge.add(box(0.5, 0.24, 0.66, matte(0x1565c0, 0.7), x, y, z));
      fridge.add(box(0.51, 0.04, 0.24, darkMat, x, y + 0.05, z)); // hand slots
    }
    fridge.add(box(0.012, h - 0.12, d - 0.08, new THREE.MeshStandardMaterial({
      color: 0xbfe6ff, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.18, depthWrite: false,
    }), front + 0.026, h / 2, z));
    fridge.add(box(0.02, 0.4, 0.03, darkMat, front + 0.01, 1.1, z + d / 2 - 0.1));
    addProp('fridge', fridge, x, z, w, h, d);
    interactables.register('maintenance_fridge', fridge);
  }

  // Soap shelf: refill bottles on three shelves under its label.
  {
    const { x, z, w, d, h } = MAINTENANCE_SOAP_SHELF;
    const front = x - w / 2;
    const shelf = new THREE.Group();
    shelf.add(box(0.02, h, d, steelMat, x + w / 2 - 0.01, h / 2, z));
    for (const dz of [-d / 2 + 0.015, d / 2 - 0.015]) shelf.add(box(w, h, 0.03, steelMat, x, h / 2, z + dz));
    shelf.add(box(w, 0.03, d, steelMat, x, h - 0.015, z));
    shelf.add(box(0.02, 0.16, d - 0.06, darkMat, front + 0.015, h - 0.11, z));
    shelf.add(labelPlate('SOAP', 0.4, front + 0.002, h - 0.11, z, FACE_WEST));
    const bottleGeometry = new THREE.CylinderGeometry(0.05, 0.055, 0.22, 12);
    const capGeometry = new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8);
    const soapMats = [0x7fd8e8, 0xf7a8c9, 0xb6e388].map((color) => matte(color, 0.3));
    const capMat = matte(0xffffff, 0.5);
    [0.08, 0.5, 0.92].forEach((shelfY, row) => {
      shelf.add(box(w, 0.03, d, steelMat, x, shelfY, z));
      for (let i = 0; i < 5; i++) {
        const bottle = new THREE.Mesh(bottleGeometry, soapMats[row]);
        bottle.position.set(x - 0.05, shelfY + 0.125, z + (i - 2) * 0.17);
        const cap = new THREE.Mesh(capGeometry, capMat);
        cap.position.set(x - 0.05, shelfY + 0.26, z + (i - 2) * 0.17);
        shelf.add(bottle, cap);
      }
    });
    addProp('soap_shelf', shelf, x, z, w, h, d);
    interactables.register('soap_shelf', shelf);
  }

  // Garbage disposal: a compactor with its chute hatch facing the room.
  {
    const { x, z, w, d, h } = MAINTENANCE_DISPOSAL;
    const face = x - w / 2 + 0.06; // the hatch and its handle stand proud, inside `w`
    const disposal = new THREE.Group();
    disposal.add(box(w - 0.06, h - 0.06, d - 0.04, matte(0x4f6b5a, 0.6, 0.4), x + 0.03, (h - 0.06) / 2, z));
    disposal.add(box(w, 0.06, d, darkMat, x, h - 0.03, z));
    disposal.add(box(0.02, 0.44, 0.6, darkMat, face - 0.01, 0.72, z));
    disposal.add(box(0.02, 0.36, 0.52, steelMat, face - 0.03, 0.72, z));
    disposal.add(box(0.02, 0.03, 0.3, matte(0xffc21a, 0.5), face - 0.05, 0.85, z));
    const stripes = new THREE.Mesh(
      new THREE.PlaneGeometry(d - 0.06, 0.16),
      new THREE.MeshBasicMaterial({ map: createHazardTexture() }),
    );
    stripes.name = 'maintenance_hazard_stripes';
    stripes.position.set(face - 0.005, 0.32, z);
    stripes.rotation.y = FACE_WEST;
    disposal.add(stripes);
    disposal.add(labelPlate('GARBAGE DISPOSAL', 0.8, face - 0.005, 1.08, z, FACE_WEST));
    addProp('disposal', disposal, x, z, w, h, d);
    interactables.register('garbage_disposal', disposal);
  }

  // Bench along the West wall.
  {
    const { x, z, w, d, seatH } = REST_BENCH;
    const bench = new THREE.Group();
    bench.add(box(w, 0.06, d, woodMat, x, seatH - 0.03, z));
    for (const dz of [-0.7, 0.7]) bench.add(box(w - 0.06, seatH - 0.06, 0.06, steelMat, x, (seatH - 0.06) / 2, z + dz));
    addProp('bench', bench, x, z, w, seatH, d);
  }

  // Hung on the East jamb: the open leaf rests along the doorway's East side.
  return buildHingedDoor(scene, physics, interactables,
    { id: MAINTENANCE_DOOR_ID, ...opening, hinge: 'east', color: 0x6b6f4a });
}
