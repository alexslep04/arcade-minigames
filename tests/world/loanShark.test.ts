import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { findRig } from '../../src/world/characterRig';
import { InteractableManager } from '../../src/world/interactables';
import {
  addFrankCorner,
  buildFrank,
  FRANK_ARMCHAIR,
  FRANK_SEAT,
  FRANK_SIDE_TABLE,
} from '../../src/world/loanShark';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import { COUCH_POSE } from '../../src/world/npcs';
import {
  createArcadeNavigationGraph,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  disposeObjectTree,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument } from './mock2d';

/** Where the player walks up to Frank. */
const WALK_UP = { x: 26.7, z: 13 };

let mock: ReturnType<typeof createMock2dDocument>;
let arcade: Awaited<ReturnType<typeof buildArcade>>;
let frank: THREE.Object3D;

beforeAll(async () => {
  mock = createMock2dDocument();
  arcade = await buildArcade();
  frank = arcade.registered('loan_shark')!;
}, 60_000);

afterAll(() => mock.restore());

const boundsOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object, true);
const covers = (b: StaticBox, at: THREE.Vector3) =>
  Math.abs(at.x - b.x) <= b.hx && Math.abs(at.y - b.y) <= b.hy && Math.abs(at.z - b.z) <= b.hz;

describe('Frank', () => {
  it('Frank sits on the humanoid rig at his corner', () => {
    const body = buildFrank();
    expect(body.name).toBe('loan_shark_npc');
    expect(body.position.y).toBe(COUCH_POSE.y);
    const { leftLeg, rightLeg, leftArm, rightArm } = findRig(body);
    for (const leg of [leftLeg, rightLeg]) expect(leg!.rotation.x).toBe(COUCH_POSE.leg);
    for (const arm of [leftArm, rightArm]) expect(arm!.rotation.x).toBe(COUCH_POSE.arm);

    expect(FRANK_SEAT).toEqual({ x: 26.7, z: 14.4, yaw: -Math.PI * 0.72 });
    expect(frank.name).toBe('loan_shark_npc');
    expect(frank.position.toArray()).toEqual([FRANK_SEAT.x, COUCH_POSE.y, FRANK_SEAT.z]);
    expect(frank.rotation.y).toBe(FRANK_SEAT.yaw);
    expect((arcade.populated as unknown as { loanSharkObject: THREE.Object3D }).loanSharkObject).toBe(frank);
  });

  it('wears the pinstripe suit, tie, shades, watch and a level fedora clear of his head', () => {
    const body = buildFrank();
    body.updateMatrixWorld(true);
    const named = (name: string) => {
      const mesh = body.getObjectByName(name);
      expect(mesh, name).toBeInstanceOf(THREE.Mesh);
      return mesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    };
    const suit = named('torso').material.map;
    expect(suit).toBeInstanceOf(THREE.Texture);
    expect((body.getObjectByName('left_leg')!.children[0] as typeof body & THREE.Mesh<THREE.BufferGeometry,
      THREE.MeshStandardMaterial>).material.map).toBe(suit);
    for (const name of ['frank_shirt_front', 'frank_tie', 'frank_pocket_square', 'frank_shades']) named(name);
    expect(named('frank_watch').parent!.name).toBe('left_arm');

    const headTop = boundsOf(named('head')).max.y;
    expect(boundsOf(named('hat_brim')).min.y - headTop).toBeGreaterThanOrEqual(0.01 - 1e-6);
    for (const name of ['hat_brim', 'hat_crown', 'hat_band']) {
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(named(name).getWorldQuaternion(new THREE.Quaternion()));
      expect(up.y, name).toBeCloseTo(1, 9);
    }
  });

  it('he sits in an armchair with a small side table beside him, both solid', () => {
    expect(FRANK_ARMCHAIR).toEqual({
      x: 26.74, z: 14.43, size: 0.8, seatH: 0.48, backH: 0.95, backD: 0.16, armW: 0.12, armH: 0.62,
    });
    expect(FRANK_SIDE_TABLE).toEqual({ x: 26.15, z: 15.05, radius: 0.24, height: 0.55 });
    const { scene, staticBoxes, interactables } = arcade;
    const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
    const chair = scene.getObjectByName('frank_armchair')!;
    const table = scene.getObjectByName('frank_side_table')!;
    expect([chair.position.x, chair.position.z, chair.rotation.y])
      .toEqual([FRANK_ARMCHAIR.x, FRANK_ARMCHAIR.z, FRANK_SEAT.yaw]);
    expect([table.position.x, table.position.z]).toEqual([FRANK_SIDE_TABLE.x, FRANK_SIDE_TABLE.z]);
    for (const object of [chair, table, frank]) expect(occluders.has(object), object.name).toBe(true);

    // Every part of the chair stands inside a box, and so do his chest and head.
    for (const part of [...chair.children, frank.getObjectByName('torso')!, frank.getObjectByName('head')!]) {
      const middle = boundsOf(part).getCenter(new THREE.Vector3());
      expect(staticBoxes.some((b) => covers(b, middle)), part.name).toBe(true);
    }
    expect(boundsOf(chair).max.y).toBeCloseTo(0.95, 6);
    expect(staticBoxes).toContainEqual({ x: 26.15, y: 0.275, z: 15.05, hx: 0.24, hy: 0.275, hz: 0.24 });
    const top = boundsOf(table);
    expect(top.min.y).toBeCloseTo(0, 6);
    expect(top.max.y).toBeCloseTo(0.55, 6);
    // Beside the chair, not inside it.
    expect(Math.hypot(table.position.x - chair.position.x, table.position.z - chair.position.z))
      .toBeGreaterThan(FRANK_ARMCHAIR.size / 2 + FRANK_SIDE_TABLE.radius);
    // The standing Frank's box is gone.
    expect(staticBoxes).not.toContainEqual({ x: 26.7, y: 0.9, z: 14.4, hx: 0.35, hy: 0.9, hz: 0.35 });
  });

  it('the corner blocks no nav edge and keeps the walk-up spot clear', () => {
    const { interactables, staticBoxes, doors } = arcade;
    const guard = createGuardNavigationGraph();
    guard.forEach((node, i) => {
      for (const j of node.neighbors) {
        expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
      }
    });
    const swing = (angleOf: (entry: { openAngle: number }) => number) => {
      for (const entry of doors.values()) {
        entry.pivot.rotation.y = angleOf(entry);
        entry.pivot.updateMatrixWorld(true);
      }
    };
    swing((entry) => entry.openAngle);
    try {
      const customer = createCustomerNavigationGraph();
      customer.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
      });
    } finally {
      swing(() => 0);
    }
    expect(staticBoxes.filter((b) => b.y > 0 && b.y - b.hy < 1.8 &&
      Math.abs(b.x - WALK_UP.x) < b.hx + 0.3 && Math.abs(b.z - WALK_UP.z) < b.hz + 0.3)).toEqual([]);
  });

  it('the walk to the two Monte seats beside him stays 0.3 m clear of everything solid, low furniture included', () => {
    const { casinoSeatSpots } = arcade.populated as unknown as { casinoSeatSpots: CasinoSeatSpot[] };
    const solid = arcade.staticBoxes.filter((b) => b.y + b.hy > 0);
    const nodes = createArcadeNavigationGraph();
    for (const id of ['monte_seat_1', 'monte_seat_2']) {
      const spot = casinoSeatSpots.find((s) => s.id === id)!;
      const from = (n: { x: number; z: number }) => Math.hypot(n.x - spot.approach.x, n.z - spot.approach.z);
      const nearest = nodes.reduce((best, n) => (from(n) < from(best) ? n : best));
      const stops = [nearest, spot.approach, spot.entry, spot];
      for (let leg = 0; leg < stops.length - 1; leg++) {
        const [a, b] = [stops[leg], stops[leg + 1]];
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.01);
        let gap = Infinity;
        for (let i = 0; i <= steps; i++) {
          const x = a.x + (b.x - a.x) * (i / steps);
          const z = a.z + (b.z - a.z) * (i / steps);
          for (const s of solid) {
            gap = Math.min(gap, Math.hypot(Math.max(0, Math.abs(x - s.x) - s.hx), Math.max(0, Math.abs(z - s.z) - s.hz)));
          }
        }
        expect(gap, `${id} leg ${leg}`).toBeGreaterThanOrEqual(0.3);
      }
    }
  });

  it('his prompts are unchanged and he is aimable at his seated height', () => {
    const base = createInitialState(() => 0.5);
    const shift = dispatch(base, { type: 'START_SHIFT', playerId: P });
    const player = shift.players[P];
    const owing: GameState = {
      ...shift, players: { ...shift.players, [P]: { ...player, loan: { ...player.loan, debtCents: 1000 } } },
    };
    const camera = new THREE.PerspectiveCamera();
    const aim = (state: GameState, target: THREE.Vector3) => {
      camera.position.set(WALK_UP.x, 1.65, WALK_UP.z);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      return arcade.interactables.update(camera, state, P);
    };
    for (const name of ['torso', 'head']) {
      const at = frank.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
      expect(aim(shift, at), name).toEqual({
        id: 'loan_shark', prompt: '[E] Talk to Frank (VIP Cash Loans)', actionable: true,
      });
    }
    const chest = new THREE.Vector3(FRANK_SEAT.x, 1.15, FRANK_SEAT.z);
    expect(aim(owing, chest)?.prompt).toBe('[E] Talk to Frank — Debt: $10.00');
    expect(aim(base, chest)).toEqual({
      id: 'loan_shark', prompt: 'Frank: "Come see me during your shift if you need cash."', actionable: false,
    });
  });

  it('dispose frees the shared suit texture', () => {
    const scene = new THREE.Scene();
    const body = addFrankCorner(scene, { addStaticBox: vi.fn() } as never, new InteractableManager());
    const resources = new Set<{ dispose: () => void }>();
    const suits = new Set<THREE.Texture>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      resources.add(o.geometry);
      resources.add(o.material);
      if (o.material.map) suits.add(o.material.map);
    });
    expect(body.parent).toBe(scene);
    expect(suits.size).toBe(1);
    const spies = [...resources, ...suits].map((r) => vi.spyOn(r, 'dispose'));
    disposeObjectTree(scene);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
