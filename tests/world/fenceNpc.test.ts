import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import { addFenceNpc, buildFenceNpc, FENCE_SEAT } from '../../src/world/fenceNpc';
import { InteractableManager } from '../../src/world/interactables';
import { JobProps } from '../../src/world/jobProps';
import { GLASSES_SETS } from '../../src/world/jobSpots';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument } from './mock2d';

const EYE_Y = 1.65;
const REACH_M = 3;
/** The player capsule's radius: as close as the player can stand to anything solid. */
const CLEAR_M = 0.35;

describe('Dez in the real arcade', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  let dez: THREE.Object3D;
  let state: GameState;
  /** Where the player can stand in front of the back booth. */
  const stands: THREE.Vector3[] = [];
  const camera = new THREE.PerspectiveCamera();

  const aim = (eye: THREE.Vector3, target: THREE.Vector3, from: GameState = state) => {
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    return arcade.interactables.update(camera, from, P);
  };

  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
    dez = arcade.registered('fence')!;
    const base = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
    state = {
      ...base,
      jobs: {
        ...base.jobs,
        list: GLASSES_SETS.map((_, target) =>
          ({ id: `glasses_${target}`, type: 'collect_glasses', target, status: 'open', progress: 0 })),
      },
    };
    new JobProps(arcade.scene, arcade.interactables).sync(state.jobs);
    arcade.scene.updateMatrixWorld(true);
    const solid = arcade.staticBoxes.filter((b: StaticBox) => b.y + b.hy > 0.1 && b.y - b.hy < EYE_Y + 0.15);
    for (let x = -30.4; x <= -23.6; x += 0.2) {
      for (let z = 17.4; z <= 19.7; z += 0.2) {
        if (solid.every((b) => Math.hypot(Math.max(0, Math.abs(x - b.x) - b.hx),
          Math.max(0, Math.abs(z - b.z) - b.hz)) >= CLEAR_M)) stands.push(new THREE.Vector3(x, EYE_Y, z));
      }
    }
    expect(stands.length).toBeGreaterThan(0);
  }, 60_000);

  afterAll(() => mock.restore());

  it('seats Dez in the back booth facing North, with a collider', () => {
    expect(dez.name).toBe('fence_npc');
    expect(FENCE_SEAT.x).toBe(-27);
    expect(Math.abs(FENCE_SEAT.z - 21.4)).toBeLessThanOrEqual(0.2);
    expect([dez.position.x, dez.position.z]).toEqual([FENCE_SEAT.x, FENCE_SEAT.z]);
    const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(dez.getWorldQuaternion(new THREE.Quaternion()));
    expect(facing.z).toBeCloseTo(-1, 6);
    // His head and chest are solid; the booth's own collider covers his legs.
    for (const name of ['head', 'torso']) {
      const at = dez.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
      expect(arcade.staticBoxes.some((b) => Math.abs(at.x - b.x) <= b.hx && Math.abs(at.y - b.y) <= b.hy &&
        Math.abs(at.z - b.z) <= b.hz), name).toBe(true);
    }
  });

  it('can be aimed at from in front of the booth', () => {
    const chest = dez.getObjectByName('torso')!.getWorldPosition(new THREE.Vector3());
    const head = dez.getObjectByName('head')!.getWorldPosition(new THREE.Vector3());
    for (const target of [chest, head]) {
      const front = stands.filter((s) => Math.abs(s.x + 27) < 0.5 && s.distanceTo(target) < REACH_M);
      expect(front.length).toBeGreaterThan(0);
      expect(front.some((eye) => aim(eye, target)?.id === 'fence')).toBe(true);
    }
  });

  it("has no glass on his table, and takes no aim from the next table's glasses", () => {
    const targets = new Map<string, THREE.Vector3>();
    for (const [id, object] of (arcade.interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects) {
      const middle = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
      if (id !== 'fence' && Math.hypot(middle.x - FENCE_SEAT.x, middle.z - FENCE_SEAT.z) < 6) targets.set(id, middle);
    }
    for (const spot of GLASSES_SETS.flat()) {
      if (spot.place === 'booth') expect(Math.abs(spot.x - FENCE_SEAT.x)).toBeGreaterThan(0.8);
    }
    const glasses = ['glass_0_2', 'glass_3_2'];
    expect([...targets.keys()]).toEqual(expect.arrayContaining(glasses));

    const hits = () => [...targets].map(([id, target]) => [id,
      stands.filter((eye) => eye.distanceTo(target) < REACH_M && aim(eye, target)?.id === id).length] as const);
    const withDez = hits();
    for (const [id, count] of withDez) if (glasses.includes(id)) expect(count, id).toBeGreaterThan(0);
    arcade.interactables.unregister('fence');
    arcade.interactables.unregisterOccluder(dez);
    try {
      expect(hits()).toEqual(withDez);
    } finally {
      arcade.interactables.registerOccluder(dez);
      arcade.interactables.register('fence', dez);
    }
  }, 30_000);

  it('prompts by phase', () => {
    const head = dez.getObjectByName('head')!.getWorldPosition(new THREE.Vector3());
    const eye = new THREE.Vector3(FENCE_SEAT.x, EYE_Y, 19.4);
    expect(aim(eye, head)).toEqual({ id: 'fence', prompt: '[E] Talk to Dez', actionable: true });
    expect(aim(eye, head, { ...state, phase: 'pre_shift' })).toEqual({
      id: 'fence', prompt: 'Dez: "Catch me when you\'re on the clock."', actionable: false,
    });
  });

  it('shares his booth with no customer seat', () => {
    const { barSeatSpots } = arcade.populated as unknown as { barSeatSpots: CasinoSeatSpot[] };
    expect(barSeatSpots.length).toBeGreaterThan(0);
    for (const spot of barSeatSpots) {
      expect(Math.hypot(spot.x - FENCE_SEAT.x, spot.z - FENCE_SEAT.z), spot.id).toBeGreaterThan(2);
    }
  });

  it('blocks line of sight', () => {
    const chest = dez.getObjectByName('torso')!.getWorldPosition(new THREE.Vector3());
    const behind = chest.clone().setZ(chest.z + 0.16);
    const before = chest.clone().setZ(chest.z - 0.6);
    expect(arcade.interactables.hasLineOfSight(before, behind)).toBe(false);
    arcade.interactables.unregisterOccluder(dez);
    expect(arcade.interactables.hasLineOfSight(before, behind)).toBe(true);
    arcade.interactables.registerOccluder(dez);
  });
});

describe('addFenceNpc', () => {
  it('fits its colliders to him: none sticks out past his body', () => {
    const scene = new THREE.Scene();
    const addStaticBox = vi.fn();
    const npc = addFenceNpc(scene, { addStaticBox } as never, new InteractableManager());
    expect(npc.parent).toBe(scene);
    const body = new THREE.Box3().setFromObject(npc);
    expect(addStaticBox).toHaveBeenCalled();
    for (const [x, y, z, hx, hy, hz] of addStaticBox.mock.calls) {
      const box = new THREE.Box3(new THREE.Vector3(x - hx, y - hy, z - hz), new THREE.Vector3(x + hx, y + hy, z + hz));
      expect(body.clone().expandByScalar(0.001).containsBox(box)).toBe(true);
    }
  });

  it('wears the coat, a turned-up collar and dark glasses', () => {
    const colors = new Set<number>();
    buildFenceNpc().traverse((o) => {
      if (o instanceof THREE.Mesh) colors.add((o.material as THREE.MeshStandardMaterial).color.getHex());
    });
    expect([...colors]).toEqual(expect.arrayContaining([0x8a6a3f, 0x2b2b2b]));
    const parts = ['dez_coat_tails', 'dez_collar', 'dez_sunglasses'];
    const npc = buildFenceNpc();
    for (const part of parts) expect(npc.getObjectByName(part), part).toBeDefined();
  });
});
