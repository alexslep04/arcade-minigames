import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import {
  buildCasinoFurnishing,
  CASINO_COUCH,
  CASINO_COUCH_SEATS,
  CASINO_COUCH_TABLE,
  CASINO_DRINKS_CART,
  CASINO_PALMS,
  CASINO_RUNNER_WIDTH,
  CASINO_RUNNERS,
  CASINO_SCONCES,
  CASINO_SUIT_SIGNS,
} from '../../src/world/casinoFurnishing';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import { InteractableManager } from '../../src/world/interactables';
import { disposeObjectTree } from '../../src/world/scene';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';
import { expectNavEdgesWalkable, seatWalk, walkGap } from './walkClearance';

/** The furnishing on its own, recording its colliders. */
function buildAlone() {
  const scene = new THREE.Scene();
  const interactables = new InteractableManager();
  const boxes: StaticBox[] = [];
  const furnishing = buildCasinoFurnishing(scene, {
    addStaticBox: (x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
      boxes.push({ x, y, z, hx, hy, hz });
      return {} as never;
    },
  }, interactables);
  scene.updateMatrixWorld(true);
  return { scene, interactables, boxes, furnishing };
}

const occludersOf = (interactables: InteractableManager) =>
  (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
const boundsOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object, true);
const expectBounds = (object: THREE.Object3D, min: number[], max: number[]) => {
  const b = boundsOf(object);
  min.forEach((v, i) => expect(b.min.getComponent(i), `${object.name} min ${i}`).toBeCloseTo(v + (i === 1 ? 5 : 0), 6));
  max.forEach((v, i) => expect(b.max.getComponent(i), `${object.name} max ${i}`).toBeCloseTo(v + (i === 1 ? 5 : 0), 6));
};

let mock: ReturnType<typeof createMock2dDocument>;
let arcade: Awaited<ReturnType<typeof buildArcade>>;
let alone: ReturnType<typeof buildAlone>;
const named = (name: string) => {
  const object = arcade.scene.getObjectByName(name);
  expect(object, name).toBeDefined();
  return object!;
};

beforeAll(async () => {
  mock = createMock2dDocument();
  arcade = await buildArcade();
  alone = buildAlone();
}, 60_000);

afterAll(() => mock.restore());

describe('casino furnishing', () => {
  it('the L couch fills the NW corner, clear of blackjack 0', () => {
    expect(CASINO_COUCH).toEqual({
      minX: 17.4, maxX: 21.0, minZ: -17.0, maxZ: -13.5, depth: 0.85,
      seatH: 0.45, backH: 0.9, backD: 0.2, armW: 0.16, armH: 0.6,
    });
    const couch = named('casino_couch');
    expectBounds(couch, [17.4, 0, -17], [21, 0.9, -13.5]);
    expect(couch.children).toHaveLength(2);
    expectBounds(couch.children[0], [17.4, 0, -17], [21, 0.9, -16.15]);
    expectBounds(couch.children[1], [17.4, 0, -16.15], [18.25, 0.9, -13.5]);
    expect(couch.children.map((arm) => arm.rotation.y)).toEqual([0, Math.PI / 2]);
    expect(occludersOf(arcade.interactables).has(couch)).toBe(true);

    // One fitted box per seat block, back and armrest.
    const parts = couch.children.flatMap((arm) => arm.children);
    expect(parts).toHaveLength(8);
    for (const part of parts) {
      const b = boundsOf(part);
      const box = alone.boxes.find((s) => [[s.x - s.hx, b.min.x], [s.x + s.hx, b.max.x], [s.y - s.hy, b.min.y],
        [s.y + s.hy, b.max.y], [s.z - s.hz, b.min.z], [s.z + s.hz, b.max.z]].every(([p, q]) => Math.abs(p - q) < 1e-6));
      expect(box).toBeDefined();
      expect(arcade.staticBoxes).toContainEqual(box);
      expect(21.7 - b.max.x).toBeGreaterThanOrEqual(0.7 - 1e-6);
    }
    expect(arcade.staticBoxes).toContainEqual({ x: 23, y: 5.5, z: -15, hx: 1.3, hy: 0.5, hz: 0.68 });
  });

  it('each couch seat is reachable: nearest upper node → approach → entry stays ≥ 0.3 m from every solid box', () => {
    const north = { kind: 'couch', floor: 1, z: -16.525, yaw: 0, approach: { x: 20.75, z: -15.675 } };
    expect(CASINO_COUCH_SEATS).toEqual([
      { ...north, id: 'casino_couch_seat_0', interactableId: 'casino_couch_seat_0', x: 20.3, entry: { x: 20.3, z: -15.675 } },
      { ...north, id: 'casino_couch_seat_1', interactableId: 'casino_couch_seat_1', x: 19.3, entry: { x: 19.3, z: -15.675 } },
      { id: 'casino_couch_seat_2', interactableId: 'casino_couch_seat_2', kind: 'couch', floor: 1, x: 17.875, z: -14.8,
        yaw: Math.PI / 2, approach: { x: 18.625, z: -13.1 }, entry: { x: 18.625, z: -14.8 } },
    ]);
    const solid = arcade.staticBoxes.filter((b) => b.y + b.hy > 5.1 && b.y - b.hy < 6.8);
    for (const spot of CASINO_COUCH_SEATS) {
      const [node, approach, entry] = seatWalk(spot);
      expect(node).toMatchObject(spot.id.endsWith('_2') ? { x: 18, z: -12.6, floor: 1 } : { x: 20.95, z: -12.5, floor: 1 });
      for (const [a, b] of [[node, approach], [approach, entry]]) {
        expect(arcade.interactables.canWalk(a, b), spot.id).toBe(true);
        expect(walkGap(a, b, solid), spot.id).toBeGreaterThanOrEqual(0.3);
      }
      expect(Math.hypot(spot.x - entry.x, spot.z - entry.z), spot.id).toBeLessThanOrEqual(0.85 + 1e-9);
    }
  });

  it('the world hands out copies of the couch seats', () => {
    const spots = arcade.world.getCasinoCouchSeatSpots();
    expect(spots).toEqual(CASINO_COUCH_SEATS);
    spots[0].approach.x = 0;
    spots[0].entry.x = 0;
    spots[0].x = 0;
    expect(arcade.world.getCasinoCouchSeatSpots()).toEqual(CASINO_COUCH_SEATS);
    expect(CASINO_COUCH_SEATS[0].x).toBe(20.3);
  });

  it('signs hang on the east and north walls, flush, one per suit', () => {
    expect(CASINO_SUIT_SIGNS).toEqual([
      { suit: '♠', x: 28.97, y: 3.3, z: -14.7, rotY: -Math.PI / 2 },
      { suit: '♥', x: 28.97, y: 3.3, z: 10.5, rotY: -Math.PI / 2 },
      { suit: '♦', x: 20.0, y: 3.3, z: -16.97, rotY: 0 },
      { suit: '♣', x: 25.5, y: 3.3, z: -16.97, rotY: 0 },
    ]);
    const occluders = occludersOf(arcade.interactables);
    CASINO_SUIT_SIGNS.forEach(({ x, y, z, rotY }, i) => {
      const sign = named(`casino_suit_sign_${i}`);
      expect([...sign.position.toArray(), sign.rotation.y]).toEqual([x, 5 + y, z, rotY]);
      const size = boundsOf(sign).getSize(new THREE.Vector3());
      expect(size.y).toBeCloseTo(1.1, 6);
      expect(rotY === 0 ? size.x : size.z).toBeCloseTo(1.1, 6);
      // Behind the face, up to the wall but not into it.
      const wallGap = rotY === 0 ? boundsOf(sign).min.z - -17 : 29 - boundsOf(sign).max.x;
      expect(wallGap).toBeGreaterThan(0);
      expect(wallGap).toBeLessThan(0.005);
      expect(occluders.has(sign)).toBe(false);
    });

    // Drawn once at build; a frame of the world redraws nothing.
    const fresh = buildAlone();
    const faceMap = (root: THREE.Object3D, i: number) => {
      const face = root.getObjectByName(`casino_suit_sign_${i}`)!.getObjectByName('casino_suit_face');
      return (face as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.map as THREE.CanvasTexture;
    };
    const drawCalls = (texture: THREE.CanvasTexture) =>
      ((texture.image as HTMLCanvasElement).getContext('2d') as unknown as Mock2dContext).fillText.mock.calls;
    CASINO_SUIT_SIGNS.forEach(({ suit }, i) => {
      const calls = drawCalls(faceMap(fresh.scene, i));
      expect(calls).toHaveLength(1);
      expect(calls[0][0]).toContain(suit);
    });
    const live = CASINO_SUIT_SIGNS.map((_, i) => faceMap(arcade.scene, i));
    const drawnBefore = live.map((texture) => drawCalls(texture).length);
    arcade.world.update(0.016, createInitialState(() => 0.5));
    expect(live.map((texture) => drawCalls(texture).length)).toEqual(drawnBefore);
    expect(live.map((texture) => texture.version)).toEqual([1, 1, 1, 1]);
  });

  it('runners lie on the two aisles above the lounge carpet', () => {
    expect(CASINO_RUNNER_WIDTH).toBe(1.2);
    expect(CASINO_RUNNERS).toEqual([
      { x: 20.95, zMin: -12.9, zMax: 12.9 },
      { x: 26.0, zMin: -15.5, zMax: 12.8 },
    ]);
    CASINO_RUNNERS.forEach(({ x, zMin, zMax }, i) => {
      const runner = named(`casino_runner_${i}`);
      expectBounds(runner, [x - 0.6, 0.012, zMin], [x + 0.6, 0.012, zMax]);
      expect(occludersOf(arcade.interactables).has(runner)).toBe(false);
    });
  });

  it('palms, the drinks cart and the coffee table are solid', () => {
    expect(CASINO_PALMS).toEqual([{ x: 28.4, z: -16.4 }, { x: 17.8, z: 16.4 }]);
    expect(CASINO_DRINKS_CART).toEqual({ x: 28.45, z: 14.3, w: 0.5, h: 0.95, d: 0.9 });
    expect(CASINO_COUCH_TABLE).toEqual({ x: 19.65, z: -14.8, w: 1.3, d: 0.8, h: 0.42 });
    const occluders = occludersOf(arcade.interactables);
    const hasBox = (x: number, y: number, z: number, hx: number, hy: number, hz: number) =>
      expect(arcade.staticBoxes.some((b) => [b.x - x, b.y - 5 - y, b.z - z, b.hx - hx, b.hy - hy, b.hz - hz]
        .every((d) => Math.abs(d) < 1e-6)), `box at ${x}, ${z}`).toBe(true);

    CASINO_PALMS.forEach(({ x, z }, i) => {
      const palm = named(`casino_palm_${i}`);
      hasBox(x, 0.65, z, 0.3, 0.65, 0.3);
      expect(occluders.has(palm)).toBe(true);
      // Its fronds stay inside the room.
      const b = boundsOf(palm);
      expect(b.min.y).toBeCloseTo(5, 6);
      expect(b.min.x).toBeGreaterThan(17.18);
      expect(b.max.x).toBeLessThan(29);
      expect(b.min.z).toBeGreaterThan(-17);
      expect(b.max.z).toBeLessThan(17);
    });
    hasBox(28.45, 0.475, 14.3, 0.25, 0.475, 0.45);
    expectBounds(named('casino_drinks_cart'), [28.2, 0, 13.85], [28.7, 0.95, 14.75]);
    hasBox(19.65, 0.21, -14.8, 0.65, 0.21, 0.4);
    expectBounds(named('casino_couch_table'), [19, 0, -15.2], [20.3, 0.42, -14.4]);
    for (const name of ['casino_drinks_cart', 'casino_couch_table']) expect(occluders.has(named(name))).toBe(true);
    // The couch's 8, the table, 2 palms and the cart: signs, runners and sconces have no collider.
    expect(alone.boxes).toHaveLength(12);
    expect(occludersOf(alone.interactables).size).toBe(5);
  });

  it('sconces sit above head height with no light', () => {
    expect(CASINO_SCONCES).toEqual([
      { x: 17.22, y: 2.7, z: -14.5, rotY: Math.PI / 2 },
      { x: 17.22, y: 2.7, z: 14.5, rotY: Math.PI / 2 },
      { x: 28.96, y: 2.7, z: -3.5, rotY: -Math.PI / 2 },
      { x: 28.96, y: 2.7, z: 3.5, rotY: -Math.PI / 2 },
      { x: 21.0, y: 2.7, z: 16.96, rotY: Math.PI },
      { x: 24.5, y: 2.7, z: 16.96, rotY: Math.PI },
    ]);
    const room = new THREE.Box3(new THREE.Vector3(17.18, 5, -17), new THREE.Vector3(29, 10, 17));
    CASINO_SCONCES.forEach(({ x, y, z, rotY }, i) => {
      const sconce = named(`casino_sconce_${i}`);
      expect([...sconce.position.toArray(), sconce.rotation.y]).toEqual([x, 5 + y, z, rotY]);
      expect(boundsOf(sconce).min.y).toBeGreaterThan(7.3);
      expect(room.containsBox(boundsOf(sconce)), sconce.name).toBe(true);
      let glows = false;
      sconce.traverse((o) => {
        if (o instanceof THREE.Mesh && (o.material as THREE.MeshStandardMaterial).emissive?.getHex()) glows = true;
      });
      expect(glows).toBe(true);
    });
    alone.scene.traverse((o) => expect(o).not.toBeInstanceOf(THREE.Light));
  });

  it('every nav edge stays walkable and every casino seat stays reachable', () => {
    expectNavEdgesWalkable(arcade);
    const { casinoSeatSpots } = arcade.populated as unknown as { casinoSeatSpots: CasinoSeatSpot[] };
    expect(casinoSeatSpots).toHaveLength(34);
    for (const spot of casinoSeatSpots) {
      const stops = seatWalk(spot);
      expect(arcade.interactables.canWalk(stops[0], stops[1]), spot.id).toBe(true);
      expect(arcade.interactables.canWalk(stops[1], stops[2]), spot.id).toBe(true);
      // Ask for 0.3 m around the new pieces, wider than canWalk's body (0.22 m each side).
      for (let leg = 0; leg < stops.length - 1; leg++) {
        expect(walkGap(stops[leg], stops[leg + 1], alone.boxes), `${spot.id} leg ${leg}`).toBeGreaterThanOrEqual(0.3);
      }
    }
  });

  it('dispose frees every sign texture once', () => {
    const { scene, furnishing } = buildAlone();
    const textures = new Set<THREE.Texture>();
    const resources = new Set<{ dispose: () => void }>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      resources.add(o.geometry);
      resources.add(o.material);
      if (o.material.map) textures.add(o.material.map);
    });
    expect(textures.size).toBe(4);
    const textureSpies = [...textures].map((t) => vi.spyOn(t, 'dispose'));
    const meshSpies = [...resources].map((r) => vi.spyOn(r, 'dispose'));
    furnishing.dispose();
    furnishing.dispose();
    for (const spy of textureSpies) expect(spy).toHaveBeenCalledTimes(1);
    // The world's sweep then frees the meshes, and no texture a second time.
    disposeObjectTree(scene);
    for (const spy of [...textureSpies, ...meshSpies]) expect(spy).toHaveBeenCalledTimes(1);
  });
});
