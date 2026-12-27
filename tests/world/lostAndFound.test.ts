import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { lobbyCounterAction } from '../../src/main';
import { ScavengeActions } from '../../src/scavengeActions';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { pocketAreaAt } from '../../src/world/areas';
import { InteractableManager } from '../../src/world/interactables';
import { LOST_AND_FOUND_BIN, buildLostAndFound } from '../../src/world/lostAndFound';
import {
  CLAW_MACHINE_PLACEMENTS,
  MANAGER_BOOTH_BOUNDS,
  PRIZE_COUNTER_PLACEMENT,
  RESTROOM_ANNEX_BOUNDS,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

/** North face of the lobby divider, behind the bin. */
const DIVIDER_FACE_Z = -13.18;
/** Task 10's security room, from the plan's value table. */
const SECURITY_ROOM = { minX: 13.18, maxX: 16.82, minZ: -23, maxZ: -15.18 };
/** Player capsule radius. */
const BODY_M = 0.35;

type Arcade = Awaited<ReturnType<typeof buildArcade>>;

async function withArcade(run: (arcade: Arcade) => void | Promise<void>): Promise<void> {
  const mock = createMock2dDocument();
  try {
    await run(await buildArcade());
  } finally {
    mock.restore();
  }
}

function camera(eye: THREE.Vector3, target: THREE.Vector3): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera();
  cam.position.copy(eye);
  cam.lookAt(target);
  cam.updateMatrixWorld(true);
  return cam;
}

const shift = (): GameState => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
const withWallets = (state: GameState, count: number): GameState => {
  state.players[P].pockets = {
    wallets: Array.from({ length: count }, (_, n) => ({ id: `wallet_1_${n}`, cashCents: 500 + n })),
    plushies: 0,
    securityKeys: [],
    radios: 0,
    counterfeits: 0,
  };
  return state;
};

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const boxAt = (boxes: readonly StaticBox[], x: number, z: number) => boxes.filter(b => near(b.x, x) && near(b.z, z));
/** Other solids whose collider overlaps this one. */
const overlapping = (boxes: readonly StaticBox[], own: StaticBox) => boxes.filter(b => b !== own &&
  Math.abs(b.x - own.x) < b.hx + own.hx - 1e-3 && Math.abs(b.y - own.y) < b.hy + own.hy - 1e-3 &&
  Math.abs(b.z - own.z) < b.hz + own.hz - 1e-3);

/** Does the XZ segment a -> b pass within `pad` of the box (slab test on the padded box)? */
function segmentNearBox(a: { x: number; z: number }, b: { x: number; z: number }, box: StaticBox, pad: number): boolean {
  const lo = [box.x - box.hx - pad, box.z - box.hz - pad];
  const hi = [box.x + box.hx + pad, box.z + box.hz + pad];
  const p = [a.x, a.z];
  const d = [b.x - a.x, b.z - a.z];
  let t0 = 0;
  let t1 = 1;
  for (let k = 0; k < 2; k++) {
    if (Math.abs(d[k]) < 1e-9) {
      if (p[k] < lo[k] || p[k] > hi[k]) return false;
      continue;
    }
    let ta = (lo[k] - p[k]) / d[k];
    let tb = (hi[k] - p[k]) / d[k];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

describe('buildLostAndFound', () => {
  function build() {
    const mock = createMock2dDocument();
    try {
      const scene = new THREE.Scene();
      const boxes: StaticBox[] = [];
      const physics = { addStaticBox: vi.fn((x, y, z, hx, hy, hz) => { boxes.push({ x, y, z, hx, hy, hz }); }) };
      const interactables = new InteractableManager();
      const register = vi.spyOn(interactables, 'register');
      const occluder = vi.spyOn(interactables, 'registerOccluder');
      buildLostAndFound(scene, physics as never, interactables);
      scene.updateMatrixWorld(true);
      return { scene, boxes, register, occluder };
    } finally {
      mock.restore();
    }
  }

  it('builds a low bin with a matching collider and occluder, registered as the Lost & Found', () => {
    const { boxes, register, occluder } = build();
    expect(LOST_AND_FOUND_BIN).toMatchObject({ x: MANAGER_BOOTH_BOUNDS.lostFoundX, z: MANAGER_BOOTH_BOUNDS.lostFoundZ });
    expect(register).toHaveBeenCalledTimes(1);
    const [id, bin] = register.mock.calls[0];
    expect(id).toBe('lost_and_found');
    expect(occluder).toHaveBeenCalledWith(bin);

    const bounds = new THREE.Box3().setFromObject(bin);
    const size = bounds.getSize(new THREE.Vector3());
    const centre = bounds.getCenter(new THREE.Vector3());
    expect(size.x).toBeCloseTo(0.8, 2);
    expect(size.y).toBeCloseTo(0.7, 2);
    expect(size.z).toBeCloseTo(0.6, 2);
    expect(bounds.min.y).toBeCloseTo(0, 3);
    expect(centre.x).toBeCloseTo(-11.6);
    expect(centre.z).toBeCloseTo(-14.6);

    expect(boxes).toHaveLength(1);
    const [solid] = boxes;
    expect([solid.x, solid.y, solid.z]).toEqual([centre.x, centre.y, centre.z].map(v => expect.closeTo(v, 3)));
    expect([solid.hx, solid.hy, solid.hz]).toEqual([size.x / 2, size.y / 2, size.z / 2].map(v => expect.closeTo(v, 3)));
  });

  it('hangs a LOST AND FOUND canvas sign on the divider face above the bin, facing the lobby', () => {
    const { scene } = build();
    const sign = scene.getObjectByName('lost_and_found_sign') as THREE.Mesh;
    expect(sign).toBeInstanceOf(THREE.Mesh);
    const map = (sign.material as THREE.MeshBasicMaterial).map as THREE.CanvasTexture;
    expect(map).toBeInstanceOf(THREE.CanvasTexture);
    const ctx = (map.image as unknown as { getContext(kind: '2d'): Mock2dContext }).getContext('2d');
    expect(ctx.fillText.mock.calls.map(([text]) => text)).toContain('LOST AND FOUND');

    const bounds = new THREE.Box3().setFromObject(sign);
    expect(bounds.max.z).toBeLessThanOrEqual(DIVIDER_FACE_Z);
    expect(bounds.min.z).toBeGreaterThan(DIVIDER_FACE_Z - 0.05);
    expect(bounds.min.y).toBeGreaterThan(LOST_AND_FOUND_BIN.height);
    expect(bounds.max.y).toBeLessThan(2.4);
    expect(bounds.getCenter(new THREE.Vector3()).x).toBeCloseTo(LOST_AND_FOUND_BIN.x);
    const facing = new THREE.Vector3(0, 0, 1).transformDirection(sign.matrixWorld);
    expect(facing.z).toBeCloseTo(-1);
  });
});

describe('V3C2 lobby layout', () => {
  it('the lobby bench between the staff doors is gone', () => withArcade(({ staticBoxes, scene }) => {
    expect(staticBoxes.filter(b => near(b.x, -10.5) && near(b.y, 0.42) && near(b.z, -21.8))).toEqual([]);
    // The other lobby bench stays.
    expect(staticBoxes.filter(b => near(b.x, 8.0) && near(b.y, 0.42) && near(b.z, -21.8))).toHaveLength(1);
    const benches: THREE.Vector3[] = [];
    scene.traverse(o => {
      if (o.parent === scene && o.position.distanceTo(new THREE.Vector3(-10.5, 0, -21.8)) < 0.01) benches.push(o.position);
    });
    expect(benches).toEqual([]);
  }));

  it('the Lost and Found bin and sign stand where the kiosk stood', () => withArcade(({ staticBoxes, registered, scene }) => {
    const { lostFoundX: x, lostFoundZ: z } = MANAGER_BOOTH_BOUNDS;
    const bin = registered('lost_and_found');
    expect(bin).toBeDefined();
    const centre = new THREE.Box3().setFromObject(bin!).getCenter(new THREE.Vector3());
    expect([centre.x, centre.z]).toEqual([expect.closeTo(x, 3), expect.closeTo(z, 3)]);
    // Only the bin's own low collider stands there now: the kiosk's 1.6 m box is gone.
    const solids = boxAt(staticBoxes, x, z);
    expect(solids).toHaveLength(1);
    expect(solids[0].y + solids[0].hy).toBeCloseTo(0.7);
    expect(overlapping(staticBoxes, solids[0])).toEqual([]);
    expect(registered('prize_counter')!.position.distanceTo(new THREE.Vector3(x, 0, z))).toBeGreaterThan(1);

    const sign = scene.getObjectByName('lost_and_found_sign')!;
    const signBox = new THREE.Box3().setFromObject(sign);
    expect(signBox.getCenter(new THREE.Vector3()).x).toBeCloseTo(x);
    expect(signBox.max.z).toBeLessThanOrEqual(DIVIDER_FACE_Z);
    expect(signBox.min.y).toBeGreaterThan(0.7);
  }));

  it('the Prize Counter stands at the old claw spot facing the lobby, with its collider', () =>
    withArcade(({ staticBoxes, registered }) => {
      expect(PRIZE_COUNTER_PLACEMENT).toEqual({ x: -13.6, z: -13.8, rotY: Math.PI });
      const { x, z, rotY } = PRIZE_COUNTER_PLACEMENT;
      const kiosk = registered('prize_counter')!;
      expect([kiosk.position.x, kiosk.position.z]).toEqual([x, z]);
      expect(kiosk.rotation.y).toBeCloseTo(rotY);
      // Its screen faces the lobby (-Z).
      expect(new THREE.Vector3(0, 0, 1).transformDirection(kiosk.matrixWorld).z).toBeCloseTo(-1);
      const solids = boxAt(staticBoxes, x, z);
      expect(solids).toEqual([{ x, y: 0.81, z, hx: 0.45, hy: 0.81, hz: 0.36 }]);
      expect(overlapping(staticBoxes, solids[0])).toEqual([]);
      // The collider wraps the model.
      const bounds = new THREE.Box3().setFromObject(kiosk);
      expect(bounds.min.x).toBeGreaterThanOrEqual(x - 0.45);
      expect(bounds.max.x).toBeLessThanOrEqual(x + 0.45);
      expect(bounds.min.z).toBeGreaterThanOrEqual(z - 0.36);
      expect(bounds.max.z).toBeLessThanOrEqual(z + 0.36);
      expect(bounds.max.y).toBeCloseTo(1.62, 4);
      // No claw machine is left in the corner.
      for (const claw of CLAW_MACHINE_PLACEMENTS) expect(Math.hypot(claw.x - x, claw.z - z), claw.id).toBeGreaterThan(5);
    }));

  it('Prize Claw #2 stands on a public wall, aimable, clear of doorways and nav edges', () =>
    withArcade(({ staticBoxes, interactables, doors, registered }) => {
      const claw = CLAW_MACHINE_PLACEMENTS.find(p => p.id === 'claw_machine_1')!;
      const solid = boxAt(staticBoxes, claw.x, claw.z).find(b => near(b.y + b.hy, 2.3))!;
      expect(solid).toBeDefined();
      // Back to the West wall (x = -31), in the West Wing's public floor.
      expect(solid.x - solid.hx - -31).toBeGreaterThan(0);
      expect(solid.x - solid.hx - -31).toBeLessThan(0.15);
      expect(pocketAreaAt(claw.x, claw.z)).toBe('arcade');
      expect(claw.x).toBeLessThan(-15);
      // Out of Task 10's security room.
      const inRoom = (px: number, pz: number) => px >= SECURITY_ROOM.minX - 1 && px <= SECURITY_ROOM.maxX + 1 &&
        pz >= SECURITY_ROOM.minZ - 1 && pz <= SECURITY_ROOM.maxZ + 1;
      expect(inRoom(claw.x, claw.z)).toBe(false);
      // At least 1.5 m from the restroom doorway along the wall.
      const { doorZMin, doorZMax } = RESTROOM_ANNEX_BOUNDS;
      expect(Math.min(Math.abs(solid.z - solid.hz - doorZMax), Math.abs(solid.z + solid.hz - doorZMin)))
        .toBeGreaterThanOrEqual(1.5);
      // Clear of every door's swing.
      const clawBounds = new THREE.Box3().setFromObject(registered('claw_machine_1')!);
      for (const [id, { pivot }] of doors) {
        const swing = new THREE.Box3().setFromObject(pivot).expandByScalar(1.6);
        expect(swing.intersectsBox(clawBounds), id).toBe(false);
      }
      // No nav edge, customer or guard, comes within a body radius of it.
      for (const graph of [createCustomerNavigationGraph(), createGuardNavigationGraph()]) {
        graph.forEach((node, i) => {
          for (const j of node.neighbors) {
            expect(segmentNearBox(node, graph[j], solid, BODY_M), `${i} -> ${j}`).toBe(false);
          }
        });
      }
      // Aimable from the floor in front of it, during a shift.
      const state = shift();
      state.jobs.list = [];
      state.tickets = 150;
      const front = new THREE.Vector3(Math.sin(claw.rotY), 0, Math.cos(claw.rotY));
      const eye = new THREE.Vector3(claw.x, 1.65, claw.z).addScaledVector(front, 0.6 + 1.1);
      expect(interactables.update(camera(eye, new THREE.Vector3(claw.x, 1.2, claw.z)), state, P)?.id)
        .toBe('claw_machine_1');
    }));

  it('every nav edge stays walkable and both new spots can be aimed at', () =>
    withArcade(({ interactables, doors }) => {
      const guard = createGuardNavigationGraph();
      guard.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
        }
      });
      // Customers walk through doors as they open them, so swing every door open.
      for (const { pivot, openAngle } of doors.values()) {
        pivot.rotation.y = openAngle;
        pivot.updateMatrixWorld(true);
      }
      const customer = createCustomerNavigationGraph();
      customer.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
        }
      });
      const { lostFoundX, lostFoundZ } = MANAGER_BOOTH_BOUNDS;
      const binEye = new THREE.Vector3(lostFoundX, 1.65, lostFoundZ - 1.6);
      const binHit = interactables.update(camera(binEye, new THREE.Vector3(lostFoundX, 0.35, lostFoundZ)),
        withWallets(shift(), 1), P);
      expect(binHit).toEqual({ id: 'lost_and_found', prompt: '[E] Lost & Found — Return Wallet (+100 Tickets)', actionable: true });
      const { x, z } = PRIZE_COUNTER_PLACEMENT;
      const kioskEye = new THREE.Vector3(x, 1.65, z - 1.6);
      const kioskHit = interactables.update(camera(kioskEye, new THREE.Vector3(x, 1.2, z)), createInitialState(() => 0.5), P);
      expect(kioskHit).toEqual({ id: 'prize_counter', prompt: '[E] Prize Counter — Team Upgrades', actionable: true });
    }));
});

describe('E at the lobby counters', () => {
  it('E on the bin returns the oldest wallet; E on the counter opens upgrades only before a shift', () => {
    expect(lobbyCounterAction('lost_and_found', 'shift')).toBe('return_wallet');
    expect(lobbyCounterAction('lost_and_found', 'pre_shift')).toBeNull();
    expect(lobbyCounterAction('prize_counter', 'pre_shift')).toBe('open_shop');
    expect(lobbyCounterAction('prize_counter', 'shift')).toBeNull();
    for (const phase of ['report', 'fired'] as const) {
      expect(lobbyCounterAction('lost_and_found', phase)).toBeNull();
      expect(lobbyCounterAction('prize_counter', phase)).toBeNull();
    }

    let state = withWallets(shift(), 2);
    const actions = new ScavengeActions({
      getState: () => state,
      applyAction: (action) => (state = dispatch(state, action)),
      toast: vi.fn(),
      sound: { playCoinInsert: vi.fn(), playTicketPayout: vi.fn(), playCorrect: vi.fn(), playLose: vi.fn() },
      securitySees: () => false,
      alertGuards: vi.fn(),
    });
    if (lobbyCounterAction('lost_and_found', state.phase) === 'return_wallet') actions.returnWallet();
    expect(state.players[P].pockets.wallets.map(w => w.id)).toEqual(['wallet_1_1']);
  });
});
