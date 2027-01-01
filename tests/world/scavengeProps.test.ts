import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GLINT_RANGE_METERS, LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, ShiftJob } from '../../src/sim/types';
import { isScavengeSpotId, isSoapDispenserId, isToolSpotId, type InteractableId } from '../../src/world/interactables';
import { CASINO_STAIRS, FLOOR_Y } from '../../src/world/floors';
import { JobProps } from '../../src/world/jobProps';
import { GLASSES_SETS, SOAP_DISPENSERS, SPILL_SPOTS, TOILET_SPOTS, TRASH_BINS } from '../../src/world/jobSpots';
import { ScavengeProps } from '../../src/world/scavengeProps';
import { SCAVENGE_SPOTS } from '../../src/world/scavengeSpots';
import { createCustomerNavigationGraph, createGuardNavigationGraph, isGuardOpenableDoor, SPAWN_POS } from '../../src/world/scene';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument } from './mock2d';

const EYE_Y = 1.65;
const REACH_M = 2.8;
/** The player capsule's radius: as close as the player can stand to anything solid. */
const CLEAR_M = 0.35;
const CELL_M = 0.2;
/** A target further than this from every spot cannot have one in front of it. */
const NEAR_M = 2.5;
/** How near a player using a sink stands. */
const SINK_REACH_M = 1.5;

type Arcade = Awaited<ReturnType<typeof buildArcade>>;
type Registry = { objects: Map<InteractableId, THREE.Object3D> };

const shift = (): GameState =>
  dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });

/** A running shift with exactly these spots active and unfound. */
function withSpots(spots: readonly number[]): GameState {
  return {
    ...shift(),
    scavenge: { spots: spots.map((spot) => ({ spot, find: { kind: 'cash', cents: 50 }, found: false })) },
  };
}
const ALL = SCAVENGE_SPOTS.map((_, i) => i);

const registeredSpots = ({ interactables }: Pick<Arcade, 'interactables'>) =>
  [...(interactables as unknown as Registry).objects.keys()].filter(isScavengeSpotId);

/** Every standing point the player can walk to from spawn or the casino landing, treating doors as open. */
function reachableStands({ staticBoxes, doors }: Arcade, floor: 0 | 1): { x: number; z: number }[] {
  const origin = floor === 1 ? CASINO_STAIRS[0].top : SPAWN_POS;
  const base = FLOOR_Y[floor];
  const doorBoxes = new Set([...doors.values()].map((d) => staticBoxes[d.collider.id - 1]));
  const solid = staticBoxes.filter((b: StaticBox) =>
    !doorBoxes.has(b) && b.y + b.hy > base + 0.1 && b.y - b.hy < base + EYE_Y + 0.15);
  const clear = (x: number, z: number) => solid.every((b) =>
    Math.hypot(Math.max(0, Math.abs(x - b.x) - b.hx), Math.max(0, Math.abs(z - b.z) - b.hz)) >= CLEAR_M);
  const seen = new Set<string>();
  const queue: [number, number][] = [[Math.round(origin.x / CELL_M), Math.round(origin.z / CELL_M)]];
  const stands: { x: number; z: number }[] = [];
  while (queue.length > 0) {
    const [i, j] = queue.pop()!;
    const key = `${i},${j}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const x = i * CELL_M;
    const z = j * CELL_M;
    if (Math.abs(x) > 45 || Math.abs(z) > 35) throw new Error(`the flood fill escaped the building at ${x}, ${z}`);
    // Keep the upper flood in the casino, off its two stairs.
    if (floor === 1 && (x < 17 || x > 29 || Math.abs(z) > 17)) continue;
    if (!clear(x, z)) continue;
    stands.push({ x, z });
    queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  return stands;
}

describe('ScavengeProps in the real arcade', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Arcade;
  let stands: { x: number; z: number }[][];
  const floorAt = (target: THREE.Vector3) => target.y >= FLOOR_Y[1] ? 1 : 0;
  let props: ScavengeProps;
  /** Per target near a spot: the standing points where aiming at its middle hit it before any spot existed. */
  const baseline: { id: InteractableId; target: THREE.Vector3; eyes: THREE.Vector3[] }[] = [];
  const camera = new THREE.PerspectiveCamera();
  const spots = withSpots(ALL);
  // The front entrance is a target only to somebody with the deed in hand.
  const state: GameState = { ...spots, heist: { ...spots.heist, deed: 'hands' } };

  const aimedId = (eye: THREE.Vector3, target: THREE.Vector3) => {
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    return arcade.interactables.update(camera, state, P)?.id;
  };

  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
    stands = [reachableStands(arcade, 0), reachableStands(arcade, 1)];
    // The job props share the floor, tables, bins and sinks with the spots, so put all of them out.
    const jobs = (type: ShiftJob['type'], count: number) => Array.from({ length: count }, (_, target) =>
      ({ id: `${type}_${target}`, type, target, status: 'open' as const, progress: 0 }));
    new JobProps(arcade.scene, arcade.interactables).sync({
      ...state.jobs,
      list: [
        ...jobs('clean_spill', SPILL_SPOTS.length), ...jobs('collect_glasses', GLASSES_SETS.length),
        ...jobs('take_trash', TRASH_BINS.length), ...jobs('refill_soap', SOAP_DISPENSERS.length),
        ...jobs('unclog_toilet', TOILET_SPOTS.length),
      ],
    });
    arcade.scene.updateMatrixWorld(true);

    const box = new THREE.Box3();
    for (const [id, object] of (arcade.interactables as unknown as Registry).objects) {
      box.setFromObject(object);
      if (!SCAVENGE_SPOTS.some((s) => box.distanceToPoint(new THREE.Vector3(s.x, s.y, s.z)) < NEAR_M)) continue;
      const target = box.getCenter(new THREE.Vector3());
      const eyes = stands[floorAt(target)]
        .filter(({ x, z }) => Math.hypot(x - target.x, z - target.z) < REACH_M)
        .map(({ x, z }) => new THREE.Vector3(x, FLOOR_Y[floorAt(target)] + EYE_Y, z))
        .filter((eye) => aimedId(eye, target) === id);
      baseline.push({ id, target, eyes });
    }

    props = new ScavengeProps(arcade.scene, arcade.interactables);
    props.sync(state);
    arcade.scene.updateMatrixWorld(true);
  }, 60_000);

  afterAll(() => mock.restore());

  it('keeps every spot at least 0.6 m from spill spots, tool spots and other scavenge spots', () => {
    const tools = [...(arcade.interactables as unknown as Registry).objects]
      .filter(([id]) => isToolSpotId(id))
      .map(([, object]) => object.getWorldPosition(new THREE.Vector3()));
    expect(tools.length).toBeGreaterThan(0);
    const others: { x: number; z: number }[] = [...SPILL_SPOTS, ...tools];
    SCAVENGE_SPOTS.forEach((a, i) => {
      for (const b of others) expect(Math.hypot(a.x - b.x, a.z - b.z), `${i}`).toBeGreaterThanOrEqual(0.6);
      SCAVENGE_SPOTS.slice(i + 1).forEach((b, k) => {
        expect(Math.hypot(a.x - b.x, a.z - b.z), `${i} and ${i + 1 + k}`).toBeGreaterThanOrEqual(0.6);
      });
    });
  });

  it('every spot can be aimed at from a clear standing point the player can walk to', () => {
    expect(registeredSpots(arcade)).toHaveLength(25);
    const unreachable = ALL.filter((n) => {
      const target = new THREE.Vector3(SCAVENGE_SPOTS[n].x, SCAVENGE_SPOTS[n].y, SCAVENGE_SPOTS[n].z);
      return !stands[floorAt(target)].some(({ x, z }) => {
        const eye = new THREE.Vector3(x, FLOOR_Y[floorAt(target)] + EYE_Y, z);
        return eye.distanceTo(target) <= REACH_M && aimedId(eye, target) === `scavenge_${n}`;
      });
    });
    expect(unreachable).toEqual([]);
    // The camera is still on the last spot.
    const hit = (from: GameState) => arcade.interactables.update(camera, from, P);
    expect(hit(state)).toEqual({ id: 'scavenge_24', prompt: '[Hold E] Search', actionable: true });
    expect(hit({ ...state, phase: 'pre_shift' })).toEqual({ id: 'scavenge_24', prompt: '', actionable: false });
  });

  it('no spot takes over a target near it: aiming at its middle still gives its own prompt', () => {
    const ids = baseline.map((b) => b.id);
    expect(ids).toEqual(expect.arrayContaining([
      'prize_counter', 'lost_and_found', 'restroom_door', 'glass_1_0', 'glass_2_2',
      'trash_bin_1', 'trash_bin_5', 'soap_dispenser_0', 'soap_dispenser_2', 'soap_dispenser_4',
    ]));
    expect(ids.some((id) => id.startsWith('cabinet_'))).toBe(true);
    expect(ids.some((id) => id.startsWith('slots_'))).toBe(true);
    for (const { id, target, eyes } of baseline) {
      expect(eyes.length, `${id} has a standing point`).toBeGreaterThan(0);
      // Seen along the counter from further off, the spot by the sink is in front of the soap.
      const from = isSoapDispenserId(id)
        ? eyes.filter((eye) => Math.hypot(eye.x - target.x, eye.z - target.z) < SINK_REACH_M)
        : eyes;
      expect(from.length, `${id} has a near standing point`).toBeGreaterThan(0);
      const stolen = from.filter((eye) => aimedId(eye, target) !== id);
      expect(stolen, id).toEqual([]);
    }
  }, 20_000); // thousands of whole-arcade raycasts: a few seconds, more on a busy machine

  it('every nav edge stays walkable with all 25 spots registered', () => {
    const { interactables, doors } = arcade;
    const guard = createGuardNavigationGraph();
    guard.forEach((node, i) => {
      for (const j of node.neighbors) {
        expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
      }
    });
    const turn = (open: boolean) => {
      for (const { pivot, openAngle, closedAngle } of doors.values()) {
        pivot.rotation.y = open ? openAngle : closedAngle;
        pivot.updateMatrixWorld(true);
      }
    };
    turn(true);
    const customer = createCustomerNavigationGraph();
    customer.forEach((node, i) => {
      for (const j of node.neighbors) {
        expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
      }
    });
    turn(false);
  });
});

describe('ScavengeProps', () => {
  function setup() {
    const scene = new THREE.Scene();
    const register = vi.fn();
    const unregister = vi.fn();
    const live = new Set<string>();
    register.mockImplementation((id: string) => live.add(id));
    unregister.mockImplementation((id: string) => live.delete(id));
    const props = new ScavengeProps(scene, { register, unregister } as never);
    return { scene, props, live, register, unregister };
  }
  const glint = (scene: THREE.Scene, n: number) => scene.getObjectByName(`scavenge_${n}`)!.getObjectByName('glint')!;
  const isShown = (o: THREE.Object3D | null): boolean => !o || (o.visible && isShown(o.parent));

  it('hangs the casino\'s spot with its own floor, and the rest with the arcade', () => {
    const [arcade, casino] = [new THREE.Group(), new THREE.Group()];
    new ScavengeProps(arcade, { register: vi.fn(), unregister: vi.fn() }, casino);
    const upstairs = SCAVENGE_SPOTS.flatMap(({ y }, n) => (y >= FLOOR_Y[1] ? [`scavenge_${n}`] : []));
    expect(upstairs).toHaveLength(1);
    expect(casino.children.map(({ name }) => name)).toEqual(upstairs);
    expect(arcade.children).toHaveLength(SCAVENGE_SPOTS.length - 1);
  });

  it('registers only active, unfound spots, and only during a shift', () => {
    const { props, live } = setup();
    const running = withSpots([0, 5, 19]);
    props.sync({ ...running, phase: 'pre_shift' });
    expect([...live]).toEqual([]);
    props.sync(running);
    expect([...live].sort()).toEqual(['scavenge_0', 'scavenge_19', 'scavenge_5']);
    const searched = dispatch(running, { type: 'SEARCH_SPOT', playerId: P, spot: 5 });
    props.sync(searched);
    expect([...live].sort()).toEqual(['scavenge_0', 'scavenge_19']);
    props.sync({ ...searched, phase: 'report' });
    expect([...live]).toEqual([]);
    props.sync(withSpots([7]));
    expect([...live]).toEqual(['scavenge_7']);
  });

  it('does no work when the finds and phase have not changed', () => {
    const { props, register, unregister } = setup();
    const running = withSpots([0, 5]);
    props.sync(running);
    register.mockClear();
    props.sync({ ...running, timeRemainingSeconds: 10 });
    expect(register).not.toHaveBeenCalled();
    expect(unregister).not.toHaveBeenCalled();
  });

  it('shows a glint only within 6 m of the eye', () => {
    const { scene, props } = setup();
    props.sync(withSpots([0]));
    const at = (metres: number, n = 0) => {
      const p = glint(scene, n).getWorldPosition(new THREE.Vector3());
      props.update(0.016, p.setX(p.x + metres));
      return isShown(glint(scene, n));
    };
    expect(at(GLINT_RANGE_METERS - 0.05)).toBe(true);
    expect(at(GLINT_RANGE_METERS + 0.05)).toBe(false);
    expect(at(1)).toBe(true);
    // An inactive spot never glints, however close.
    expect(at(1, 1)).toBe(false);
  });

  it('Glow Grape shows glints from 10 m', () => {
    const { scene, props } = setup();
    props.sync(withSpots([0]));
    const at = (metres: number, range?: number) => {
      const p = glint(scene, 0).getWorldPosition(new THREE.Vector3());
      props.update(0.016, p.setX(p.x + metres), range);
      return isShown(glint(scene, 0));
    };
    expect(at(8)).toBe(false);
    expect(at(8, 10)).toBe(true);
    expect(at(10.05, 10)).toBe(false);
  });

  it('pulses by scale alone: faint, additive, and hidden by walls', () => {
    const { scene, props } = setup();
    props.sync(withSpots([0]));
    const mesh = glint(scene, 0) as THREE.Mesh;
    const material = mesh.material as THREE.MeshBasicMaterial;
    expect(material).toMatchObject({ blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false });
    expect(material).toBe((glint(scene, 23) as THREE.Mesh).material);
    const eye = new THREE.Vector3(SCAVENGE_SPOTS[0].x, EYE_Y, SCAVENGE_SPOTS[0].z + 1);
    const sizes = Array.from({ length: 60 }, () => {
      props.update(1 / 30, eye);
      return mesh.scale.x;
    });
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeGreaterThan(0.2);
    expect(Math.min(...sizes)).toBeGreaterThan(0);
  });

  it('dispose unregisters every spot and frees shared resources', () => {
    const { scene, props, live } = setup();
    props.sync(withSpots(ALL));
    expect(live.size).toBe(25);
    const resources = new Set<THREE.BufferGeometry | THREE.Material>();
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) resources.add(o.geometry).add(o.material as THREE.Material);
    });
    // One geometry and material for the glints, one of each for the hit volumes.
    expect(resources.size).toBe(4);
    const spies = [...resources].map((r) => vi.spyOn(r, 'dispose'));
    props.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(live.size).toBe(0);
    expect(scene.children).toEqual([]);
  });
});
