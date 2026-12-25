import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { TOOL_IDS } from '../../src/sim/equipment';
import type { GameState, ToolId } from '../../src/sim/types';
import type { JobBoardView } from '../../src/ui/jobBoardModel';
import { AssetRegistry } from '../../src/world/assets';
import { InteractableManager } from '../../src/world/interactables';
import { JobBoardFace } from '../../src/world/jobBoardFace';
import { MAINTENANCE_CLOSET_BOUNDS, ToolSpotItems } from '../../src/world/maintenanceCloset';
import { PhysicsWorld } from '../../src/world/physics';
import { QuotaBoard } from '../../src/world/quotaBoard';
import {
  ArcadeWorld,
  MANAGER_BOOTH_BOUNDS,
  createArcadeNavigationGraph,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { withTools } from '../sim/testHelpers';
import { createMock2dDocument } from './mock2d';

type StaticBox = { x: number; y: number; z: number; hx: number; hy: number; hz: number };

async function buildArcade() {
  const scene = new THREE.Scene();
  const staticBoxes: StaticBox[] = [];
  const physicsStub = {
    addStaticBox: vi.fn((x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
      staticBoxes.push({ x, y, z, hx, hy, hz });
      return { id: staticBoxes.length };
    }),
    setColliderEnabled: vi.fn(),
    getPlayerPosition: vi.fn(() => new THREE.Vector3(0, 0, 0)),
  };
  const assets = new AssetRegistry();
  const interactables = new InteractableManager();
  const register = vi.spyOn(interactables, 'register');
  const quotaBoard = new QuotaBoard();
  const doors = new Map();
  const worldClass = ArcadeWorld as unknown as {
    buildRoomShell: (s: THREE.Scene, p: unknown, i: InteractableManager) => void;
    buildZonePartitions: (s: THREE.Scene, p: unknown, i: InteractableManager, d: Map<string, unknown>) => void;
    populateArcade: (s: THREE.Scene, p: unknown, a: AssetRegistry, i: InteractableManager,
      q: QuotaBoard, d: Map<string, unknown>) => Promise<{ toolSpots: ToolSpotItems; jobBoardFace: JobBoardFace }>;
  };
  worldClass.buildRoomShell(scene, physicsStub, interactables);
  worldClass.buildZonePartitions(scene, physicsStub, interactables, doors);
  const populated = await worldClass.populateArcade(scene, physicsStub, assets, interactables, quotaBoard, doors);
  scene.updateMatrixWorld(true);
  quotaBoard.dispose();
  const registered = (id: string) => register.mock.calls.find(([rid]) => rid === id)?.[1];
  return { scene, staticBoxes, interactables, registered, doors, populated };
}

function shiftState(tools: ToolId[] = []): GameState {
  return withTools(dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P }), P, tools);
}

function aimFrom(eye: THREE.Vector3, target: THREE.Vector3): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera();
  camera.position.copy(eye);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  return camera;
}

const centreOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());

/** No solid below head height within a padded body radius of (x, z). */
const standable = (boxes: StaticBox[], x: number, z: number) => !boxes.some(b => b.y > 0 && b.y - b.hy < 1.8 &&
  Math.abs(b.x - x) < b.hx + 0.3 && Math.abs(b.z - z) < b.hz + 0.3);

const { managerX, managerZ, minZ: boothMinZ } = MANAGER_BOOTH_BOUNDS;
/** Where a player stands at the booth's customer-side counter, eye 1.6 m. */
const COUNTER_FRONT = new THREE.Vector3(managerX, 1.6, boothMinZ - 0.5);

describe('maintenance closet annex (V3B2)', () => {
  it('is an exterior annex of about 3.5 x 3 m off the North wall, near the manager booth, with its floor extended', async () => {
    const mock = createMock2dDocument();
    try {
      const { staticBoxes } = await buildArcade();
      const b = MAINTENANCE_CLOSET_BOUNDS;
      expect(b.maxZ).toBeLessThanOrEqual(-23);
      expect(b.maxX - b.minX).toBeGreaterThanOrEqual(3.2);
      expect(b.maxX - b.minX).toBeLessThanOrEqual(4.0);
      expect(b.maxZ - b.minZ).toBeGreaterThanOrEqual(2.8);
      expect(b.maxZ - b.minZ).toBeLessThanOrEqual(3.6);
      expect(b.doorXMin).toBeGreaterThan(b.minX);
      expect(b.doorXMax).toBeLessThan(b.maxX);
      expect(b.doorXMax - b.doorXMin).toBeGreaterThanOrEqual(1.2);
      const doorX = (b.doorXMin + b.doorXMax) / 2;
      expect(Math.hypot(doorX - managerX, -23 - managerZ)).toBeLessThan(10);
      // V3D's staff wing needs North wall span beside it: everything West of the closet stays free.
      expect(b.minX + 31).toBeGreaterThanOrEqual(15);

      // A floor collider with its top at y = -0.05 covers the whole closet floor.
      const floors = staticBoxes.filter(f => Math.abs(f.y + f.hy + 0.05) < 1e-6);
      for (const [x, z] of [[b.minX + 0.05, b.minZ + 0.05], [b.maxX - 0.05, b.minZ + 0.05], [doorX, b.maxZ - 0.2]]) {
        expect(floors.some(f => Math.abs(f.x - x) <= f.hx && Math.abs(f.z - z) <= f.hz), `${x},${z}`).toBe(true);
      }
      // The doorway is open: no solid below the lintel in the wall's thickness.
      expect(staticBoxes.filter(s => s.y - s.hy < 2.5 && s.y + s.hy > 0 &&
        Math.abs(s.x - doorX) < s.hx + 0.5 && Math.abs(s.z - -23.25) < s.hz + 0.2)).toEqual([]);
      // The door frame trim is solid too: a thin collider on each jamb.
      for (const jx of [b.doorXMin + 0.03, b.doorXMax - 0.03]) {
        expect(staticBoxes.some(s => Math.abs(s.x - jx) < 1e-6 && s.hx <= 0.05 && s.y - s.hy <= 0 &&
          s.y + s.hy >= b.doorHeight - 0.01 && Math.abs(s.z - -23.25) <= s.hz), `jamb at x=${jx}`).toBe(true);
      }
      // ...but the wall either side of it is still solid.
      for (const x of [b.doorXMin - 0.3, b.doorXMax + 0.3, -20, 10]) {
        expect(staticBoxes.some(s => s.y - s.hy < 1 && s.y + s.hy > 1 &&
          Math.abs(s.x - x) <= s.hx && Math.abs(s.z - -23.25) <= s.hz), `wall at x=${x}`).toBe(true);
      }
    } finally {
      mock.restore();
    }
  });

  it('closet doorway edge is walkable, for the nav sweep and the real player collider', async () => {
    const mock = createMock2dDocument();
    try {
      const { interactables, staticBoxes } = await buildArcade();
      const guard = createGuardNavigationGraph();
      const inside = guard.findIndex(n => n.z < -23);
      expect(inside).toBeGreaterThanOrEqual(0);
      const b = MAINTENANCE_CLOSET_BOUNDS;
      expect(guard[inside].x).toBeGreaterThan(b.minX);
      expect(guard[inside].x).toBeLessThan(b.maxX);
      expect(guard[inside].z).toBeGreaterThan(b.minZ);
      const front = guard[inside].neighbors.find(j => guard[j].z > -23);
      expect(front).toBeDefined();
      expect(interactables.canWalk(guard[front!], guard[inside])).toBe(true);
      expect(interactables.canWalk(guard[inside], guard[front!])).toBe(true);
      // The front node joins the lobby graph.
      expect(guard[front!].neighbors.some(j => j < 37)).toBe(true);

      const physics = await PhysicsWorld.create();
      try {
        for (const { x, y, z, hx, hy, hz } of staticBoxes) physics.addStaticBox(x, y, z, hx, hy, hz);
        physics.setPlayerPosition(guard[front!].x, 0, guard[front!].z);
        for (let i = 0; i < 80; i++) {
          expect(physics.movePlayer(new THREE.Vector3(0, 0, -0.05)).y).toBeCloseTo(0);
        }
        const z = physics.getPlayerPosition().z;
        expect(z).toBeLessThan(-24.5);
        expect(z).toBeGreaterThan(b.minZ);
      } finally {
        physics.dispose();
      }
    } finally {
      mock.restore();
    }
  });

  it('key hook and closet props block no nav edge', async () => {
    const mock = createMock2dDocument();
    try {
      const { interactables, doors } = await buildArcade();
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

  it('each tool spot is within 3.0 m of a walkable point, aimable from it and solid', async () => {
    const mock = createMock2dDocument();
    try {
      const { interactables, registered, staticBoxes } = await buildArcade();
      const guard = createGuardNavigationGraph();
      const closetNode = guard.find(n => n.z < -23)!;
      const stands: Record<ToolId, THREE.Vector3> = {
        cabinetKey: COUNTER_FRONT,
        toolkit: new THREE.Vector3(closetNode.x, 1.6, closetNode.z),
        mop: new THREE.Vector3(closetNode.x, 1.6, closetNode.z),
        skimmer: new THREE.Vector3(closetNode.x, 1.6, closetNode.z),
      };
      const state = shiftState();
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      for (const tool of TOOL_IDS) {
        const spot = registered(`tool_spot_${tool}`);
        expect(spot, tool).toBeDefined();
        expect(occluders.has(spot!), tool).toBe(true);
        const stand = stands[tool];
        expect(standable(staticBoxes, stand.x, stand.z), tool).toBe(true);
        expect(guard.some(n => interactables.canWalk(n, stand)), tool).toBe(true);
        const centre = centreOf(spot!);
        expect(stand.distanceTo(centre), tool).toBeLessThanOrEqual(3.0);
        expect(interactables.update(aimFrom(stand, centre), state, P), tool).toMatchObject({
          id: `tool_spot_${tool}`, actionable: true,
        });
        // The spot has a collider under its footprint (the mop bucket is a 0.4 m floor item).
        expect(staticBoxes.some(s => Math.abs(s.x - centre.x) <= s.hx + 0.05 &&
          Math.abs(s.z - centre.z) <= s.hz + 0.05 && s.y + s.hy > 0.3 && s.y - s.hy < 0.1), tool).toBe(true);
      }
      // The key hook stands on the booth's customer side, in front of the counter.
      const hook = registered('tool_spot_cabinetKey')!;
      expect(centreOf(hook).z).toBeLessThan(boothMinZ);
      // Its colliders together cover the whole prop: base disc, post, key board and key.
      const hookBox = new THREE.Box3().setFromObject(hook);
      const near = staticBoxes.filter(s => s.y > 0 && Math.abs(s.x - hookBox.getCenter(new THREE.Vector3()).x) < 0.3 &&
        Math.abs(s.z - hookBox.getCenter(new THREE.Vector3()).z) < 0.3);
      const union = new THREE.Box3();
      for (const s of near) union.union(new THREE.Box3(
        new THREE.Vector3(s.x - s.hx, s.y - s.hy, s.z - s.hz), new THREE.Vector3(s.x + s.hx, s.y + s.hy, s.z + s.hz)));
      expect(union.containsBox(hookBox.clone().expandByScalar(-0.005))).toBe(true);
      // Closet spots are inside the closet.
      const b = MAINTENANCE_CLOSET_BOUNDS;
      for (const tool of ['toolkit', 'mop', 'skimmer'] as const) {
        const c = centreOf(registered(`tool_spot_${tool}`)!);
        expect(c.x, tool).toBeGreaterThan(b.minX);
        expect(c.x, tool).toBeLessThan(b.maxX);
        expect(c.z, tool).toBeGreaterThan(b.minZ);
        expect(c.z, tool).toBeLessThan(-23.5);
      }
    } finally {
      mock.restore();
    }
  });

  it('shows each item on its spot only while it is not carried, touching visibility only on change', async () => {
    const mock = createMock2dDocument();
    try {
      const { populated, registered } = await buildArcade();
      const items = Object.fromEntries(TOOL_IDS.map(tool => {
        const item = registered(`tool_spot_${tool}`)!.getObjectByName(`tool_item_${tool}`);
        expect(item, tool).toBeDefined();
        return [tool, item!];
      })) as Record<ToolId, THREE.Object3D>;
      const staff = (tools: ToolId[]) => shiftState(tools).players[P].staff;
      populated.toolSpots.sync(staff([]));
      for (const tool of TOOL_IDS) expect(items[tool].visible, tool).toBe(true);
      populated.toolSpots.sync(staff(['toolkit', 'cabinetKey']));
      expect(items.toolkit.visible).toBe(false);
      expect(items.cabinetKey.visible).toBe(false);
      expect(items.mop.visible).toBe(true);
      expect(items.skimmer.visible).toBe(true);

      // An unchanged sync never writes visible (a hand-set value survives it).
      items.mop.visible = false;
      populated.toolSpots.sync(staff(['toolkit', 'cabinetKey']));
      expect(items.mop.visible).toBe(false);
    } finally {
      mock.restore();
    }
  });
});

describe('wall job board (V3B2)', () => {
  it('hangs 2.4 x 1.4 m on the divider behind the manager, bottom edge about 2.0 m, with no separate sign', async () => {
    const mock = createMock2dDocument();
    try {
      const { registered, scene, interactables } = await buildArcade();
      const board = registered('job_board')!;
      const bounds = new THREE.Box3().setFromObject(board);
      const size = bounds.getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(2.4, 1);
      expect(size.y).toBeCloseTo(1.4, 1);
      expect(bounds.min.y).toBeGreaterThanOrEqual(1.9);
      expect(bounds.min.y).toBeLessThanOrEqual(2.1);
      expect((bounds.min.x + bounds.max.x) / 2).toBeCloseTo(managerX, 1);
      expect(bounds.max.z).toBeCloseTo(MANAGER_BOOTH_BOUNDS.maxZ, 2);
      expect(bounds.min.z).toBeGreaterThan(MANAGER_BOOTH_BOUNDS.maxZ - 0.15);
      expect(scene.getObjectByName('job_board_sign')).toBeUndefined();
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      expect(occluders.has(board)).toBe(true);
    } finally {
      mock.restore();
    }
  });

  it('job_board is hit from the counter-front stand point (beyond 3.0 m) and still at 4.4 m', async () => {
    const mock = createMock2dDocument();
    try {
      const { registered, interactables } = await buildArcade();
      const centre = centreOf(registered('job_board')!);
      const state = createInitialState(() => 0.5);
      expect(COUNTER_FRONT.distanceTo(centre)).toBeGreaterThan(3.0);
      expect(interactables.update(aimFrom(COUNTER_FRONT, centre), state, P))
        .toEqual({ id: 'job_board', prompt: '[E] Job Board', actionable: true });

      // Step back from the counter along the board's axis until the board is 4.4 m away.
      const dy = centre.y - COUNTER_FRONT.y;
      const back = new THREE.Vector3(managerX, COUNTER_FRONT.y, centre.z - Math.sqrt(4.4 ** 2 - dy ** 2));
      expect(back.distanceTo(centre)).toBeCloseTo(4.4, 3);
      // The near face is a few centimetres closer than the centre.
      expect(interactables.update(aimFrom(back, centre), state, P)?.id).toBe('job_board');
      const tooFar = new THREE.Vector3(managerX, COUNTER_FRONT.y, centre.z - Math.sqrt(4.7 ** 2 - dy ** 2));
      expect(interactables.update(aimFrom(tooFar, centre), state, P)).toBeNull();
    } finally {
      mock.restore();
    }
  });

  it('manager does not occlude the board, and stays aimable himself', async () => {
    const mock = createMock2dDocument();
    try {
      const { registered, interactables } = await buildArcade();
      const board = registered('job_board')!;
      const bounds = new THREE.Box3().setFromObject(board);
      const manager = registered('manager')!;
      const managerTop = new THREE.Box3().setFromObject(manager).max.y;
      const state = createInitialState(() => 0.5);
      // Aim across the board's lower edge, the line that passes closest over the manager's head.
      for (const x of [bounds.min.x + 0.1, managerX, bounds.max.x - 0.1]) {
        const target = new THREE.Vector3(x, bounds.min.y + 0.05, bounds.max.z);
        const t = (managerZ - COUNTER_FRONT.z) / (target.z - COUNTER_FRONT.z);
        expect(COUNTER_FRONT.y + t * (target.y - COUNTER_FRONT.y), `ray height over the manager at x=${x}`)
          .toBeGreaterThan(managerTop);
        expect(interactables.update(aimFrom(COUNTER_FRONT, target), state, P)?.id, `x=${x}`).toBe('job_board');
      }
      expect(interactables.update(aimFrom(COUNTER_FRONT, new THREE.Vector3(managerX, 1.4, managerZ)), state, P)?.id)
        .toBe('manager');
    } finally {
      mock.restore();
    }
  });
});

describe('JobBoardFace', () => {
  const view = (statuses: JobBoardView['jobs'][number]['status'][]): JobBoardView => ({
    jobs: statuses.map((status, i) => ({ label: `Job ${i} — 30 Tickets`, status })),
    bonusAwarded: false,
  });

  it('JobBoardFace.update with an unchanged view does not redraw', () => {
    const mock = createMock2dDocument();
    try {
      const draw = vi.fn();
      const face = new JobBoardFace({ draw });
      const texture = ((face.object.getObjectByName('job_board_face') as THREE.Mesh)
        .material as THREE.MeshBasicMaterial).map!;
      const drawsBefore = draw.mock.calls.length;
      const versionBefore = texture.version;

      face.update(view(['open', 'open']));
      expect(draw.mock.calls.length).toBe(drawsBefore + 1);
      expect(texture.version).toBe(versionBefore + 1);
      expect(draw.mock.lastCall![1]).toEqual([
        { text: 'Job 0 — 30 Tickets', tag: 'OPEN' }, { text: 'Job 1 — 30 Tickets', tag: 'OPEN' },
      ]);

      // A fresh but equal view object is no change.
      face.update(view(['open', 'open']));
      expect(draw.mock.calls.length).toBe(drawsBefore + 1);
      expect(texture.version).toBe(versionBefore + 1);

      face.update(view(['open', 'done']));
      expect(draw.mock.calls.length).toBe(drawsBefore + 2);
      expect(texture.version).toBe(versionBefore + 2);
      face.dispose();
    } finally {
      mock.restore();
    }
  });

  it('draws the JOB BOARD header and every job line with its tag', () => {
    const mock = createMock2dDocument();
    try {
      const face = new JobBoardFace();
      face.update(view(['carrying', 'failed']));
      const material = (face.object.getObjectByName('job_board_face') as THREE.Mesh).material as THREE.MeshBasicMaterial;
      const ctx = (material.map!.image as { getContext: () => { fillText: ReturnType<typeof vi.fn> } })
        .getContext();
      const texts = ctx.fillText.mock.calls.map(([text]) => text);
      expect(texts).toContain('JOB BOARD');
      expect(texts).toEqual(expect.arrayContaining(['CARRYING', 'FAILED']));
      expect(texts.join(' ')).toContain('Job 0');
      expect(texts.join(' ')).toContain('Job 1');
      face.dispose();
    } finally {
      mock.restore();
    }
  });

  it('dispose frees its geometry, materials and texture and leaves the scene', () => {
    const mock = createMock2dDocument();
    try {
      const face = new JobBoardFace();
      const parent = new THREE.Group();
      parent.add(face.object);
      const disposed: string[] = [];
      face.object.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.addEventListener('dispose', () => disposed.push('geometry'));
        for (const m of [o.material].flat()) {
          m.addEventListener('dispose', () => disposed.push('material'));
          const map = (m as THREE.MeshBasicMaterial).map;
          map?.addEventListener('dispose', () => disposed.push('texture'));
        }
      });
      face.dispose();
      expect(face.object.parent).toBeNull();
      expect(disposed).toContain('geometry');
      expect(disposed).toContain('material');
      expect(disposed).toContain('texture');
    } finally {
      mock.restore();
    }
  });
});
