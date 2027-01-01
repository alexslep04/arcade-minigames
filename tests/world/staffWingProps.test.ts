import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { DISGUISE_CARRY_REFUSAL } from '../../src/sim/wardrobe';
import { DEFAULT_KEY_BINDINGS, formatPrompt, rebind } from '../../src/ui/keybinds';
import { CROWD_BODY_RADIUS_M, type XZ } from '../../src/world/crowd';
import { areaSpec, type AreaId } from '../../src/world/doorRegistry';
import { distanceOnFloor, groundY } from '../../src/world/floors';
import {
  InteractableManager,
  isWingPropId,
  wingContext,
  type InteractableContext,
  type WingPropId,
} from '../../src/world/interactables';
import { createGuardNavigationGraph } from '../../src/world/scene';
import { EVIDENCE_LOCKER, SECURITY_ROOM_BOUNDS } from '../../src/world/securityRoom';
import { ELECTRICAL_CAMERA_PANEL, ELECTRICAL_MAIN_PANEL, ELECTRICAL_ROOM_BOUNDS } from '../../src/world/basementLayout';
import {
  MANAGER_OFFICE_BOUNDS,
  OFFICE_CABINET,
  OFFICE_CHAIR,
  OFFICE_DESK,
  OFFICE_DESK_DRAWER,
  OFFICE_SAFE,
  type WingSpot,
} from '../../src/world/staffWingLayout';
import {
  PRIZE_CAGE_BOUNDS,
  STOCKROOM_BOXES,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_SHELVES,
  STOCKROOM_TICKET_CRATE,
  STORAGE_NODES,
} from '../../src/world/storageLayout';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument } from './mock2d';
import { walkGap } from './walkClearance';

type Point = { x: number; z: number };

const PLAYER_RADIUS_M = 0.35;
const EYE_M = 1.65;
const SOLID_SPOTS: readonly Omit<WingSpot, 'stand'>[] = [
  OFFICE_DESK, OFFICE_CABINET, OFFICE_SAFE, STOCKROOM_SHELVES, STOCKROOM_TICKET_CRATE, STOCKROOM_DISGUISE_CRATE, STOCKROOM_BOXES,
  EVIDENCE_LOCKER,
];
/** Guard node inside each room (or where it is), its door, and the spots used from there. */
const ROOMS = [
  { area: 'manager_office', node: 68, door: 'office_door', bounds: MANAGER_OFFICE_BOUNDS, spots: [OFFICE_DESK, OFFICE_DESK_DRAWER, OFFICE_SAFE] },
  {
    area: 'prize_cage', node: STORAGE_NODES.cage, door: 'prize_cage_door', bounds: PRIZE_CAGE_BOUNDS,
    spots: [STOCKROOM_SHELVES, STOCKROOM_TICKET_CRATE, STOCKROOM_DISGUISE_CRATE, STOCKROOM_BOXES],
  },
  { area: 'security_room', node: 54, door: 'security_door', bounds: SECURITY_ROOM_BOUNDS, spots: [EVIDENCE_LOCKER] },
] as const satisfies readonly { area: AreaId; node: number | XZ; door: string; bounds: object; spots: readonly WingSpot[] }[];

const shift = () => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });

/** [min x, max x, min y, max y, min z, max z], to a tenth of a millimetre. */
const envelope = (x: number, y: number, z: number, hx: number, hy: number, hz: number) =>
  [x - hx, x + hx, y - hy, y + hy, z - hz, z + hz].map((v) => Math.round(v * 1e4) / 1e4);
const spotEnvelope = ({ x, z, w, d, h, y }: Omit<WingSpot, 'stand'>) => envelope(x, y + h / 2, z, w / 2, h / 2, d / 2);
const boxEnvelope = (b: StaticBox) => envelope(b.x, b.y, b.z, b.hx, b.hy, b.hz);
const meshEnvelope = (object: THREE.Object3D) => {
  const box = new THREE.Box3().setFromObject(object);
  const c = box.getCenter(new THREE.Vector3());
  const h = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  return envelope(c.x, c.y, c.z, h.x, h.y, h.z);
};

/** The graph's node of a room. */
const nodeOf = (graph: ReturnType<typeof createGuardNavigationGraph>, node: number | XZ) =>
  typeof node === 'number' ? graph[node] : graph.find((n) => distanceOnFloor(n, node) < 1e-6)!;

function aim(eye: XZ, target: THREE.Vector3): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(eye.x, groundY(eye) + EYE_M, eye.z);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  return camera;
}

describe('the staff wing props (V4E)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => mock.restore());
  beforeEach(() => {
    for (const { door } of ROOMS) swing(door, 0);
  });

  const swing = (id: string, share: number) => {
    const { pivot, openAngle, closedAngle } = arcade.doors.get(id);
    pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
    pivot.updateMatrixWorld(true);
  };
  /** What stops a body: every collider but the doors', plus the leaf of `openDoor` where it rests. */
  const solids = (openDoor?: string, ground = 0): StaticBox[] => {
    const leaves = new Set([...arcade.doors.values()].map((d) => d.collider.id - 1));
    const boxes = arcade.staticBoxes.filter((b, i) => !leaves.has(i) && b.y + b.hy > ground + 0.1 && b.y - b.hy < ground + 1.8);
    if (!openDoor) return boxes;
    swing(openDoor, 1);
    const box = new THREE.Box3().setFromObject(arcade.doors.get(openDoor).pivot.getObjectByName('door_leaf'));
    const c = box.getCenter(new THREE.Vector3());
    const h = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    return [...boxes, { x: c.x, y: c.y, z: c.z, hx: h.x, hy: h.y, hz: h.z }];
  };
  const occludes = (object: THREE.Object3D) =>
    (arcade.interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders.has(object);
  /** What the ray finds under this id. (`arcade.registered` reads a spy, which is cleared before each test.) */
  const registered = (id: string) =>
    (arcade.interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects.get(id);
  const objectOf = (id: string) => registered(id) ?? arcade.scene.getObjectByName(id)!;

  it('every prop has a collider matching its mesh and an occluder', async () => {
    // The value table's bounds: x, then height, then z.
    expect(SOLID_SPOTS.map((s) => [s.id, ...spotEnvelope(s)])).toEqual([
      ['office_desk', -25.8, -24.2, 0, 0.76, -29.45, -28.75],
      ['office_cabinet', -25.05, -24.2, 0, 1.3, -30.3, -29.7],
      ['office_safe', -22.45, -21.85, 0, 0.9, -30.25, -29.65],
      ['stockroom_shelves', -7.2, -3.5, -4, -1.8, 10.4, 10.9],
      ['stockroom_ticket_crate', -7.05, -6.35, -4, -3.4, 10.95, 11.55],
      ['stockroom_disguise_crate', -4.45, -3.75, -4, -3.4, 10.95, 11.55],
      ['stockroom_boxes', -7.3, -6.7, -4, -3.1, 12.4, 13.2],
      ['evidence_locker', 13.55, 14.45, 0, 1.9, -23, -22.5],
    ]);
    const boxes = arcade.staticBoxes.map(boxEnvelope);
    for (const spot of SOLID_SPOTS) {
      const object = objectOf(spot.id);
      expect(meshEnvelope(object), spot.id).toEqual(spotEnvelope(spot));
      expect(boxes.filter((b) => `${b}` === `${spotEnvelope(spot)}`), spot.id).toHaveLength(1);
      expect(occludes(object), spot.id).toBe(true);
    }
    // The drawer is in the desk's South face, part of the desk's own solid.
    const drawer = meshEnvelope(registered('office_desk_drawer')!);
    expect(drawer).toEqual(spotEnvelope(OFFICE_DESK_DRAWER));
    const desk = spotEnvelope(OFFICE_DESK);
    for (const i of [0, 2, 4]) expect(drawer[i]).toBeGreaterThanOrEqual(desk[i]);
    for (const i of [1, 3, 5]) expect(drawer[i]).toBeLessThanOrEqual(desk[i]);
    expect(drawer[5]).toBe(desk[5]);
    let parent: THREE.Object3D | null = registered('office_desk_drawer')!;
    while (parent && parent.name !== 'office_desk') parent = parent.parent;
    expect(parent).not.toBeNull();
    // The chair, behind the desk.
    expect(OFFICE_CHAIR).toEqual({ x: -25.35, z: -29.95 });
    const chair = arcade.scene.getObjectByName('office_chair')!;
    expect(boxes.map((b) => `${b}`)).toContain(`${meshEnvelope(chair)}`);
    const [minX, maxX, , , minZ, maxZ] = meshEnvelope(chair);
    expect([(minX + maxX) / 2, (minZ + maxZ) / 2]).toEqual([expect.closeTo(-25.35, 3), expect.closeTo(-29.95, 3)]);
    expect([minZ > -30.3, maxZ < desk[4]]).toEqual([true, true]);
    expect(occludes(chair)).toBe(true);
  });

  it('no two parts of a prop show different materials in the same face', () => {
    const extents = (mesh: THREE.Object3D) => {
      const { min, max } = new THREE.Box3().setFromObject(mesh);
      return [[min.x, max.x], [min.y, max.y], [min.z, max.z]];
    };
    const clashes: string[] = [];
    for (const id of [...SOLID_SPOTS.map((s) => s.id), 'office_chair']) {
      const parts: THREE.Mesh[] = [];
      objectOf(id).traverse((o) => { if (o instanceof THREE.Mesh) parts.push(o); });
      parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
        if (a.material === b.material) return;
        const [ea, eb] = [extents(a), extents(b)];
        for (const axis of [0, 1, 2]) {
          const overlap = [0, 1, 2].every((k) => k === axis || Math.min(ea[k][1], eb[k][1]) - Math.max(ea[k][0], eb[k][0]) > 1e-3);
          // The floor hides what faces down onto it.
          const same = [0, 1].some((side) => Math.abs(ea[axis][side] - eb[axis][side]) < 2e-3 && !(axis === 1 && side === 0));
          if (overlap && same) clashes.push(`${id}, axis ${axis}: ${a.position.toArray()} and ${b.position.toArray()}`);
        }
      }));
    }
    expect(clashes).toEqual([]);
  });

  it('every stand is clear (0.35 m), reachable from its room node, and faces its prop', async () => {
    const { interactables } = arcade;
    const guard = createGuardNavigationGraph();
    for (const { node, door, spots } of ROOMS) {
      for (const spot of spots) {
        const { id, stand } = spot;
        const from = nodeOf(guard, node);
        const ground = groundY(from);
        swing(door, 0);
        expect(walkGap(stand, stand, solids(undefined, ground)), id).toBeGreaterThanOrEqual(PLAYER_RADIUS_M - 1e-6);
        expect(walkGap(from, stand, solids(undefined, ground)), id).toBeGreaterThanOrEqual(PLAYER_RADIUS_M - 1e-6);
        expect(interactables.canWalk(from, stand), id).toBe(true);
        // Straight ahead of the stand is the prop, close enough to use.
        const reach = { x: stand.x + Math.sin(stand.yaw) * 1.0, z: stand.z + Math.cos(stand.yaw) * 1.0 };
        const [minX, maxX, minY, maxY, minZ, maxZ] = spotEnvelope(spot);
        const own: StaticBox = {
          x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2,
          hx: (maxX - minX) / 2, hy: (maxY - minY) / 2, hz: (maxZ - minZ) / 2,
        };
        expect(walkGap(stand, reach, [own]), id).toBe(0);
        // Aimed at from there, whether the door is shut or open, it is what the player gets.
        if (!isWingPropId(id)) continue;
        const middle = new THREE.Box3().setFromObject(registered(id)!).getCenter(new THREE.Vector3());
        for (const share of [0, 1]) {
          swing(door, share);
          expect(interactables.update(aim(stand, middle), shift(), P)?.id, `${id}, door ${share}`).toBe(id);
        }
      }
    }
  });

  it('no furniture or open leaf cuts off floor anybody could be standing on', async () => {
    const guard = createGuardNavigationGraph();
    const STEP = 0.05;
    for (const { area, node, door, bounds, spots } of ROOMS) {
      for (const open of [false, true]) {
        const start = nodeOf(guard, node);
        const walls = solids(open ? door : undefined, groundY(start)).filter((b) =>
          b.x + b.hx > bounds.minX - 1 && b.x - b.hx < bounds.maxX + 1 && b.z + b.hz > bounds.minZ - 1 && b.z - b.hz < bounds.maxZ + 1);
        for (const radius of [CROWD_BODY_RADIUS_M, PLAYER_RADIUS_M]) {
          const label = `${area}, door ${open ? 'open' : 'shut'}, ${radius} m`;
          const at = (i: number, k: number) => ({ x: start.x + i * STEP, z: start.z + k * STEP });
          const free = ({ x, z }: Point) =>
            x - radius >= bounds.minX && x + radius <= bounds.maxX && z - radius >= bounds.minZ && z + radius <= bounds.maxZ &&
            walkGap({ x, z }, { x, z }, walls) >= radius - 1e-6;
          const cells: [number, number][] = [[0, 0]];
          const seen = new Set(['0,0']);
          for (const [i, k] of cells) {
            for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const key = `${i + di},${k + dk}`;
              if (seen.has(key) || !free(at(i + di, k + dk))) continue;
              seen.add(key);
              cells.push([i + di, k + dk]);
            }
          }
          for (const { id, stand } of spots) {
            expect(cells.some(([i, k]) => Math.hypot(at(i, k).x - stand.x, at(i, k).z - stand.z) < 0.08), `${label}: ${id}`).toBe(true);
          }
          const cut: string[] = [];
          for (let i = -200; i <= 200; i++) {
            for (let k = -200; k <= 200; k++) {
              const p = at(i, k);
              if (p.x < bounds.minX || p.x > bounds.maxX || p.z < bounds.minZ || p.z > bounds.maxZ) continue;
              if (seen.has(`${i},${k}`) || !free(p)) continue;
              cut.push(`${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
            }
          }
          expect(cut, label).toEqual([]);
        }
      }
    }
  });

  it('the evidence locker fits the security room without blocking the desk, shelf or door', async () => {
    const { interactables } = arcade;
    const guard = createGuardNavigationGraph();
    const b = SECURITY_ROOM_BOUNDS;
    const [minX, maxX, , , minZ, maxZ] = spotEnvelope(EVIDENCE_LOCKER);
    expect([minX >= b.minX, maxX <= b.maxX, minZ, maxZ <= b.maxZ]).toEqual([true, true, b.minZ, true]);
    expect(EVIDENCE_LOCKER.stand).toEqual({ x: 14.0, z: -21.7, yaw: Math.PI });
    const locker = arcade.staticBoxes.find((s) => `${boxEnvelope(s)}` === `${spotEnvelope(EVIDENCE_LOCKER)}`)!;
    // Clear of the door's swing, and at least two bodies away from the guard's legs, his seat and the search point.
    const { inSweep } = arcade.doors.get('security_door');
    for (const x of [minX, maxX]) for (const z of [minZ, maxZ]) expect(inSweep({ x, z })).toBe(false);
    const [front, inside, seat] = [guard[53], guard[54], guard[55]];
    const [search] = areaSpec('security_room').searchPoints;
    const shelf = { x: 15.9, z: b.maxZ - 0.75 };
    for (const [from, to] of [[front, inside], [inside, seat], [search, search], [inside, shelf]]) {
      expect(walkGap(from, to, [locker])).toBeGreaterThan(4 * CROWD_BODY_RADIUS_M);
    }
    swing('security_door', 1);
    for (const [from, to] of [[front, inside], [inside, seat], [seat, inside], [inside, shelf], [seat, EVIDENCE_LOCKER.stand]]) {
      expect(interactables.canWalk(from, to), `${from.x},${from.z} -> ${to.x},${to.z}`).toBe(true);
    }
    // It touches no other solid. The ceiling is far over it.
    for (const s of arcade.staticBoxes) {
      if (s === locker || s.y + s.hy <= 0 || s.y - s.hy > locker.y + locker.hy) continue;
      const apart = Math.abs(s.x - locker.x) >= s.hx + locker.hx - 1e-6 || Math.abs(s.z - locker.z) >= s.hz + locker.hz - 1e-6;
      expect(apart, JSON.stringify(s)).toBe(true);
    }
  });

  it('prompts follow the context and the live keybinds', () => {
    const base = shift();
    const read = (id: WingPropId, state: GameState, context: InteractableContext | undefined = { wing: wingContext(state, P) }) => {
      const manager = new InteractableManager();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
      mesh.updateMatrixWorld(true);
      manager.register(id, mesh);
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(0, 0, 1.5);
      camera.updateMatrixWorld(true);
      const hit = manager.update(camera, state, P, context)!;
      expect(hit.id).toBe(id);
      return [hit.prompt, hit.actionable];
    };
    const security = (change: Partial<GameState['security']>): GameState => ({ ...base, security: { ...base.security, ...change } });

    expect(read('office_safe', base)).toEqual(['[E] Crack the Safe', true]);
    expect(read('office_safe', security({ safeCracked: true }))).toEqual(['Safe (empty)', false]);
    expect(read('office_desk_drawer', base)).toEqual(['Hold [E] Search the Desk Drawer', true]);
    expect(read('office_desk_drawer', security({ drawerTaken: true }))).toEqual(['Desk drawer (empty)', false]);

    expect(read('stockroom_ticket_crate', base)).toEqual(['Hold [E] Take 150 Tickets', true]);
    expect(read('stockroom_disguise_crate', base)).toEqual(['Hold [E] Take an Outfit', true]);
    const raided = security({ stockroomTaken: true });
    for (const id of ['stockroom_ticket_crate', 'stockroom_disguise_crate'] as const) {
      expect(read(id, raided)).toEqual(['Prize cage already raided this shift', false]);
    }
    // A refusal is the disguise crate's alone, whatever its text.
    const wing = wingContext(base, P);
    expect(wing).toEqual({
      safeCracked: false, drawerTaken: false, stockroomTaken: false, stockroomDisguiseRefusal: null,
      evidence: { cashCents: 0, tickets: 0, wallets: 0 },
    });
    const refused = { wing: { ...wing, stockroomDisguiseRefusal: 'No room' } };
    expect(read('stockroom_disguise_crate', base, refused)).toEqual(['No room', false]);
    expect(read('stockroom_ticket_crate', base, refused)).toEqual(['Hold [E] Take 150 Tickets', true]);
    // From the real rule: two disguises carried already.
    const player = base.players[P];
    const laden: GameState = { ...base, players: { ...base.players, [P]: { ...player,
      wardrobe: { ...player.wardrobe, unlocked: ['default', 'trench_coat', 'neon_shades'] } } } };
    expect(read('stockroom_disguise_crate', laden)).toEqual([DISGUISE_CARRY_REFUSAL, false]);

    expect(read('evidence_locker', base)).toEqual(['Evidence locker (empty)', false]);
    const wallets = [{ id: 'wallet_1_0', cashCents: 500 }, { id: 'wallet_1_1', cashCents: 300 }];
    expect(read('evidence_locker', security({ evidence: { cashCents: 1250, tickets: 80, wallets } })))
      .toEqual(['Hold [E] Take Evidence ($12.50, 80 tickets, 2 wallets)', true]);
    // Any one of the three is something to take.
    expect(read('evidence_locker', security({ evidence: { cashCents: 0, tickets: 0, wallets: wallets.slice(1) } })))
      .toEqual(['Hold [E] Take Evidence ($0.00, 0 tickets, 1 wallet)', true]);
    expect(read('evidence_locker', security({ evidence: { cashCents: 5, tickets: 0, wallets: [] } }))[1]).toBe(true);
    expect(read('evidence_locker', security({ evidence: { cashCents: 0, tickets: 1, wallets: [] } })))
      .toEqual(['Hold [E] Take Evidence ($0.00, 1 ticket, 0 wallets)', true]);

    // Nothing for the boxes without a restock job, and nothing for any of them outside a shift or without the wing's state.
    const ids: WingPropId[] = ['office_safe', 'office_desk_drawer', 'stockroom_ticket_crate', 'stockroom_disguise_crate',
      'stockroom_boxes', 'evidence_locker'];
    expect(read('stockroom_boxes', base)).toEqual(['', false]);
    for (const id of ids) {
      expect(isWingPropId(id), id).toBe(true);
      expect(read(id, { ...base, phase: 'pre_shift' }), id).toEqual(['', false]);
      expect(read(id, base, {}), id).toEqual(['', false]);
    }

    // Shown with the key bound now, not the one it was written with.
    const rebound = rebind(DEFAULT_KEY_BINDINGS, 'interact', 'KeyQ');
    const stocked = security({ evidence: { cashCents: 1250, tickets: 80, wallets } });
    for (const id of ids.filter((i) => i !== 'stockroom_boxes')) {
      const [prompt] = read(id, stocked) as [string, boolean];
      expect(formatPrompt(prompt, rebound), id).toBe(prompt.replace('[E]', '[Q]'));
      expect(formatPrompt(prompt, rebound), id).toContain('[Q]');
    }
  });

  it('the two electrical panels are all there is to use in their room', () => {
    for (const { id } of [ELECTRICAL_MAIN_PANEL, ELECTRICAL_CAMERA_PANEL]) {
      expect(registered(id), id).toBeDefined();
      // Not one of the wing's thefts, which `StaffWingActions` handles.
      expect(isWingPropId(id), id).toBe(false);
    }
    const { minX, maxX, minZ, maxZ } = ELECTRICAL_ROOM_BOUNDS;
    const inRoom: string[] = [];
    arcade.scene.traverse((o) => {
      const { interactableId } = o.userData;
      if (!interactableId || interactableId === 'electrical_door') return;
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      if (c.x > minX && c.x < maxX && c.z > minZ && c.z < maxZ) inRoom.push(interactableId);
    });
    expect(inRoom.sort()).toEqual(['electrical_camera_panel', 'electrical_main_panel']);
  });
});
