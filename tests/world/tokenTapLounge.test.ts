import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { InteractableManager } from '../../src/world/interactables';
import { JUKEBOX_SPOT, SPILL_SPOTS } from '../../src/world/jobSpots';
import {
  TOKEN_TAP_BAR_LAYOUT,
  createArcadeNavigationGraph,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import {
  BAR_SEAT_IDS,
  BAR_STOOL_SEAT_IDS,
  TOKEN_TAP_LOUNGE_SEATS,
  buildTokenTapLounge,
  type TokenTapLounge,
} from '../../src/world/tokenTapLounge';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

interface Rect { minX: number; maxX: number; minZ: number; maxZ: number }

const rectOf = (box: THREE.Box3): Rect => ({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z });
const boxRect = (b: StaticBox): Rect => ({ minX: b.x - b.hx, maxX: b.x + b.hx, minZ: b.z - b.hz, maxZ: b.z + b.hz });

/** Floor-plan gap between two rectangles (0 when they overlap). */
const gap = (a: Rect, b: Rect) => Math.hypot(
  Math.max(0, a.minX - b.maxX, b.minX - a.maxX),
  Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ),
);

const bounds = (object: THREE.Object3D) => {
  object.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(object);
};

/** The U-counter (front run and both returns, patron overhang included) and the four stools. */
function barFootprints(): Rect[] {
  const L = TOKEN_TAP_BAR_LAYOUT;
  const patronX = L.counterX + L.counterHalfX + L.topOverhang;
  return [
    { minX: L.counterX - L.counterHalfX, maxX: patronX, minZ: L.frontMinZ, maxZ: L.frontMaxZ },
    { minX: L.returnMinX, maxX: patronX, minZ: L.northReturnZ[0] - L.topOverhang, maxZ: L.northReturnZ[1] },
    { minX: L.returnMinX, maxX: patronX, minZ: L.southReturnZ[0], maxZ: L.southReturnZ[1] + L.topOverhang },
    ...L.stoolZPositions.map(z => ({
      minX: L.stoolX - L.stoolHalfExtent, maxX: L.stoolX + L.stoolHalfExtent,
      minZ: z - L.stoolHalfExtent, maxZ: z + L.stoolHalfExtent,
    })),
  ];
}

const WALL_PROPS = ['lounge_tv', 'lounge_neon_sign', 'lounge_dartboard'];
const FLAT_PROPS = ['lounge_rug'];

function buildStandalone() {
  const scene = new THREE.Scene();
  const boxes: StaticBox[] = [];
  const physics = {
    addStaticBox: vi.fn((x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
      boxes.push({ x, y, z, hx, hy, hz });
      return { id: boxes.length };
    }),
  };
  const interactables = new InteractableManager();
  const lounge = buildTokenTapLounge(scene, physics as unknown as Parameters<typeof buildTokenTapLounge>[1], interactables);
  scene.updateMatrixWorld(true);
  return { scene, boxes, interactables, lounge };
}

const propNamed = (lounge: TokenTapLounge, name: string) => {
  const prop = lounge.props.find(p => p.name === name);
  if (!prop) throw new Error(`no prop ${name}`);
  return prop;
};

describe('Token Tap lounge (V3B2 Task 9)', () => {
  it('has the furnishings the spec lists', () => {
    const mock = createMock2dDocument();
    try {
      const { lounge } = buildStandalone();
      const names = lounge.props.map(p => p.name).sort();
      expect(names).toEqual([
        'lounge_armchair', 'lounge_coffee_table', 'lounge_couch_north', 'lounge_couch_south',
        'lounge_dartboard', 'lounge_floor_lamp_0', 'lounge_floor_lamp_1', 'lounge_jukebox',
        'lounge_neon_sign', 'lounge_plant_0', 'lounge_plant_1', 'lounge_rug', 'lounge_tv',
      ]);
      lounge.dispose();
    } finally {
      mock.restore();
    }
  });

  it('props sit within x ∈ [-31,-15], z ∈ [2,23] and clear of the bar U-counter and stools by ≥0.6 m', () => {
    const mock = createMock2dDocument();
    try {
      const { lounge, boxes } = buildStandalone();
      const bar = barFootprints();
      for (const prop of lounge.props) {
        const box = bounds(prop);
        expect(box.min.x, prop.name).toBeGreaterThanOrEqual(-31);
        expect(box.max.x, prop.name).toBeLessThanOrEqual(-15);
        expect(box.min.z, prop.name).toBeGreaterThanOrEqual(2);
        expect(box.max.z, prop.name).toBeLessThanOrEqual(23);
        for (const part of bar) expect(gap(rectOf(box), part), prop.name).toBeGreaterThanOrEqual(0.6);
      }
      for (const b of boxes) {
        for (const part of bar) expect(gap(boxRect(b), part)).toBeGreaterThanOrEqual(0.6);
        // The bar's spill spots stay open floor for the mop.
        for (const spill of SPILL_SPOTS.filter(s => s.area === 'bar')) {
          expect(gap(boxRect(b), { minX: spill.x, maxX: spill.x, minZ: spill.z, maxZ: spill.z })).toBeGreaterThan(0.6);
        }
      }
      lounge.dispose();
    } finally {
      mock.restore();
    }
  });

  it('every floor prop has colliders that fit its mesh; flat and wall-mounted props have none; all solid props occlude', () => {
    const mock = createMock2dDocument();
    try {
      const { lounge, boxes, interactables } = buildStandalone();
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      const claimed = new Set<StaticBox>();
      for (const prop of lounge.props) {
        const box = bounds(prop);
        const inside = boxes.filter(b => box.clone().expandByScalar(1e-6).containsPoint(new THREE.Vector3(b.x, b.y, b.z)));
        if (FLAT_PROPS.includes(prop.name) || WALL_PROPS.includes(prop.name)) {
          expect(inside, prop.name).toEqual([]);
          if (WALL_PROPS.includes(prop.name)) expect(occluders.has(prop), prop.name).toBe(true);
          continue;
        }
        expect(occluders.has(prop), prop.name).toBe(true);
        expect(inside.length, prop.name).toBeGreaterThan(0);
        inside.forEach(b => claimed.add(b));
        // Union of its colliders matches the mesh bounds (floor to top, edge to edge).
        const union = new THREE.Box3();
        for (const b of inside) {
          union.expandByPoint(new THREE.Vector3(b.x - b.hx, b.y - b.hy, b.z - b.hz));
          union.expandByPoint(new THREE.Vector3(b.x + b.hx, b.y + b.hy, b.z + b.hz));
        }
        for (const axis of ['x', 'y', 'z'] as const) {
          expect(union.min[axis], `${prop.name} min ${axis}`).toBeCloseTo(box.min[axis], 2);
          expect(union.max[axis], `${prop.name} max ${axis}`).toBeCloseTo(box.max[axis], 2);
        }
        // No collider pokes outside its prop.
        for (const b of inside) {
          expect(b.x - b.hx).toBeGreaterThanOrEqual(box.min.x - 1e-3);
          expect(b.x + b.hx).toBeLessThanOrEqual(box.max.x + 1e-3);
          expect(b.z - b.hz).toBeGreaterThanOrEqual(box.min.z - 1e-3);
          expect(b.z + b.hz).toBeLessThanOrEqual(box.max.z + 1e-3);
        }
      }
      // Every collider belongs to a prop; none touches the floor collider (top y = -0.05).
      expect(claimed.size).toBe(boxes.length);
      for (const b of boxes) expect(b.y - b.hy).toBeGreaterThanOrEqual(-1e-6);
      lounge.dispose();
    } finally {
      mock.restore();
    }
  });

  it('the 2.6 m TV hangs on the West wall the lounge faces; the couches face each other across the coffee table', () => {
    const mock = createMock2dDocument();
    try {
      const { lounge } = buildStandalone();
      const tv = propNamed(lounge, 'lounge_tv');
      const tvBox = bounds(tv);
      expect(tvBox.min.x).toBeGreaterThanOrEqual(-31);
      expect(tvBox.max.x).toBeLessThan(-30.8);
      expect(tvBox.max.z - tvBox.min.z).toBeGreaterThan(2.55);
      expect(tvBox.max.z - tvBox.min.z).toBeLessThan(2.8);
      const table = bounds(propNamed(lounge, 'lounge_coffee_table')).getCenter(new THREE.Vector3());
      // The TV faces into the room (+X) and is level with the table.
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(tv.getWorldQuaternion(new THREE.Quaternion()));
      expect(facing.x).toBeCloseTo(1, 6);
      expect(Math.abs(tvBox.getCenter(new THREE.Vector3()).z - table.z)).toBeLessThan(0.3);
      // The armchair faces the TV.
      const chair = propNamed(lounge, 'lounge_armchair');
      const chairFacing = new THREE.Vector3(0, 0, 1).applyQuaternion(chair.getWorldQuaternion(new THREE.Quaternion()));
      expect(chairFacing.x).toBeCloseTo(-1, 6);

      expect(TOKEN_TAP_LOUNGE_SEATS).toHaveLength(4);
      expect(TOKEN_TAP_LOUNGE_SEATS.map(s => s.id)).toEqual(['lounge_seat_0', 'lounge_seat_1', 'lounge_seat_2', 'lounge_seat_3']);
      const north = bounds(propNamed(lounge, 'lounge_couch_north'));
      const south = bounds(propNamed(lounge, 'lounge_couch_south'));
      expect(north.max.z).toBeLessThan(table.z);
      expect(south.min.z).toBeGreaterThan(table.z);
      TOKEN_TAP_LOUNGE_SEATS.forEach((seat, i) => {
        expect(seat.kind).toBe('couch');
        expect(seat.interactableId).toBe(seat.id);
        const couch = i < 2 ? north : south;
        expect(couch.containsPoint(new THREE.Vector3(seat.x, 0.3, seat.z)), seat.id).toBe(true);
        // Each seat faces across the table.
        const toTable = Math.sign(table.z - seat.z);
        expect(Math.cos(seat.yaw)).toBeCloseTo(toTable, 6);
        expect(Math.sin(seat.yaw)).toBeCloseTo(0, 6);
      });
      lounge.dispose();
    } finally {
      mock.restore();
    }
  });

  it('BAR_SEAT_IDS are the 4 stools plus the 4 lounge seats', () => {
    expect(BAR_STOOL_SEAT_IDS).toEqual(['bar_stool_0', 'bar_stool_1', 'bar_stool_2', 'bar_stool_3']);
    expect([...BAR_SEAT_IDS]).toEqual([...BAR_STOOL_SEAT_IDS, ...TOKEN_TAP_LOUNGE_SEATS.map(s => s.id)]);
  });

  it('lounge props block no nav edge', async () => {
    const mock = createMock2dDocument();
    try {
      const { interactables, doors, populated } = await buildArcade();
      expect((populated as { lounge?: TokenTapLounge }).lounge).toBeDefined();
      const arcade = createArcadeNavigationGraph();
      arcade.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, arcade[j]), `arcade ${i} -> ${j}`).toBe(true);
      });
      const guard = createGuardNavigationGraph();
      guard.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
        }
      });
      for (const entry of doors.values()) {
        entry.pivot.rotation.y = entry.openAngle;
        entry.pivot.updateMatrixWorld(true);
      }
      const customer = createCustomerNavigationGraph();
      customer.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
      });
    } finally {
      mock.restore();
    }
  });

  it('every bar seat (4 stools, 4 couch seats) is reachable from its nearest customer node via approach and entry', async () => {
    const mock = createMock2dDocument();
    try {
      const { interactables, populated } = await buildArcade();
      const { lounge, barSeatSpots } = populated as unknown as { lounge: TokenTapLounge; barSeatSpots: CasinoSeatSpot[] };
      expect(barSeatSpots.map(s => s.id)).toEqual([...BAR_SEAT_IDS]);
      const L = TOKEN_TAP_BAR_LAYOUT;
      barSeatSpots.slice(0, 4).forEach((stool, i) => {
        expect(stool.kind).toBe('stool');
        expect(stool.x).toBe(L.stoolX);
        expect(stool.z).toBe(L.stoolZPositions[i]);
        // Faces the counter (West).
        expect(Math.sin(stool.yaw)).toBeCloseTo(-1, 6);
      });
      expect(barSeatSpots.slice(4)).toEqual(TOKEN_TAP_LOUNGE_SEATS);

      const nodes = createCustomerNavigationGraph().filter(n => n.zone === undefined);
      for (const spot of barSeatSpots) {
        const d = (n: { x: number; z: number }) => Math.hypot(n.x - spot.approach.x, n.z - spot.approach.z);
        const nearest = nodes.reduce((best, n) => (d(n) < d(best) ? n : best));
        // The nearest node is a Token Tap node, never one through the bar's North wall.
        expect(nearest.z, spot.id).toBeGreaterThan(2);
        expect(interactables.canWalk(nearest, spot.approach), `${spot.id} node -> approach`).toBe(true);
        expect(interactables.canWalk(spot.approach, spot.entry), `${spot.id} approach -> entry`).toBe(true);
        // The last step drops onto the seat: lift its own couch out so only the rest is tested.
        const own = lounge.props.filter(p => p.name.startsWith('lounge_couch') &&
          bounds(p).containsPoint(new THREE.Vector3(spot.x, 0.3, spot.z)));
        own.forEach(p => interactables.unregisterOccluder(p));
        try {
          expect(interactables.canWalk(spot.entry, spot), `${spot.id} entry -> seat`).toBe(true);
        } finally {
          own.forEach(p => interactables.registerOccluder(p));
        }
      }
    } finally {
      mock.restore();
    }
  });

  it('the broken jukebox is dark with an OUT OF ORDER light, and lights up when fixed', () => {
    const mock = createMock2dDocument();
    try {
      const { lounge, boxes } = buildStandalone();
      const jukebox = propNamed(lounge, 'lounge_jukebox');
      expect(jukebox.userData.interactableId).toBe('jukebox');
      expect([jukebox.position.x, jukebox.position.z]).toEqual([JUKEBOX_SPOT.x, JUKEBOX_SPOT.z]);
      const [solid] = boxes.filter(b => Math.abs(b.x - JUKEBOX_SPOT.x) < 0.1 && b.z < 3);
      expect(solid.z + solid.hz).toBeCloseTo(JUKEBOX_SPOT.frontZ, 1);

      const plate = jukebox.getObjectByName('jukebox_out_of_order') as THREE.Mesh;
      const { width, height } = (plate.geometry as THREE.PlaneGeometry).parameters;
      expect([width, height, plate.position.y]).toEqual([0.6, 0.3, 1.05]);
      const glows: THREE.MeshBasicMaterial[] = [];
      jukebox.traverse(o => {
        if (o !== plate && o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) glows.push(o.material);
      });
      const colours = () => glows.map(m => m.color.getHex());
      const lit = colours();
      expect(new Set(lit)).toEqual(new Set([0xff9f1c, 0xff2fa0, 0x00e5ff]));
      const ctx = ((plate.material as THREE.MeshBasicMaterial).map as THREE.CanvasTexture)
        .image.getContext('2d') as unknown as Mock2dContext;

      expect(plate.visible).toBe(false);
      for (let i = 0; i < 3; i++) lounge.setJukeboxBroken(true);
      expect(plate.visible).toBe(true);
      for (const m of glows) expect(Math.max(m.color.r, m.color.g, m.color.b)).toBeLessThan(0.05);
      // On top of the record window it covers.
      const hit = new THREE.Raycaster(
        new THREE.Vector3(JUKEBOX_SPOT.x, 1.05, 4), new THREE.Vector3(0, 0, -1)).intersectObject(jukebox, true)[0];
      expect(hit.object).toBe(plate);
      lounge.setJukeboxBroken(false);
      expect(plate.visible).toBe(false);
      expect(colours()).toEqual(lit);
      expect(ctx.fillText.mock.calls.map(([text]) => text).join(' ')).toBe('OUT OF ORDER');

      lounge.dispose();
      expect(jukebox.userData.interactableId).toBeUndefined();
    } finally {
      mock.restore();
    }
  });

  it('dispose detaches the lounge, unregisters its occluders and frees every geometry, material and texture', () => {
    const mock = createMock2dDocument();
    try {
      const { scene, lounge, interactables } = buildStandalone();
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      expect(occluders.size).toBeGreaterThan(0);
      const spies: ReturnType<typeof vi.spyOn>[] = [];
      const seen = new Set<object>();
      let textures = 0;
      scene.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const res of [obj.geometry, ...mats, ...mats.map(m => (m as THREE.MeshBasicMaterial).map)]) {
          if (!res || seen.has(res)) continue;
          seen.add(res);
          if (res instanceof THREE.Texture) textures++;
          spies.push(vi.spyOn(res as { dispose: () => void }, 'dispose'));
        }
      });
      expect(textures).toBeGreaterThanOrEqual(3); // TV screen, neon sign, dartboard
      lounge.dispose();
      for (const spy of spies) expect(spy).toHaveBeenCalled();
      expect(scene.children).toEqual([]);
      expect(occluders.size).toBe(0);
    } finally {
      mock.restore();
    }
  });
});
