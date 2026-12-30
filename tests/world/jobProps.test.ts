import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { outOfOrderStalls, playerStallDoor } from '../../src/main';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, JobType } from '../../src/sim/types';
import {
  InteractableManager,
  isSoapDispenserId,
  isToiletId,
  isTrashBinId,
  type InteractableId,
} from '../../src/world/interactables';
import { JobProps } from '../../src/world/jobProps';
import { SOAP_DISPENSERS, TOILET_SPOTS, TRASH_BINS } from '../../src/world/jobSpots';
import { ALL_STALL_DOOR_IDS } from '../../src/world/restroomTraffic';
import { ScavengeProps } from '../../src/world/scavengeProps';
import { SCAVENGE_SPOTS } from '../../src/world/scavengeSpots';
import { ArcadeWorld, disposeObjectTree, type MachineSlotTransform } from '../../src/world/scene';
import { STALL_LOCAL, stallWorldPoint } from '../../src/world/stallLayout';
import { buildArcade } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';
import { expectNavEdgesWalkable, walkGap } from './walkClearance';

const PLAYER_RADIUS = 0.35;
const EYE_Y = 1.65;

type Registry = { objects: Map<InteractableId, THREE.Object3D> };

const shift = (specs: Array<[JobType, number]> = []): GameState => {
  const state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  return { ...state, jobs: { ...state.jobs, list: specs.map(([type, target], i) =>
    ({ id: `job_${i}`, type, target, status: 'open', progress: 0 })) } };
};
const every = (type: JobType, count: number) =>
  Array.from({ length: count }, (_, i): [JobType, number] => [type, i]);
const EVERY_TARGET = shift([
  ...every('take_trash', 6), ...every('refill_soap', 6), ...every('unclog_toilet', 10)]);

const registeredTargets = (interactables: InteractableManager) =>
  [...(interactables as unknown as Registry).objects.keys()]
    .filter((id) => isTrashBinId(id) || isSoapDispenserId(id) || isToiletId(id)).sort();

/** The props alone, in an empty scene. */
function standalone() {
  const scene = new THREE.Scene();
  const interactables = new InteractableManager();
  const props = new JobProps(scene, interactables);
  const at = (id: string) => scene.getObjectByName(id)!;
  const part = (id: string, name: string) => at(id).getObjectByName(name) as THREE.Mesh;
  return { scene, interactables, props, at, part };
}

let mock: ReturnType<typeof createMock2dDocument>;
beforeAll(() => { mock = createMock2dDocument(); });
afterAll(() => mock.restore());

describe('trash bin, soap dispenser and toilet props (V4B)', () => {
  it('only marked targets show and can be aimed at', () => {
    const { interactables, props, at, part } = standalone();
    const look = () => ({
      registered: registeredTargets(interactables),
      bins: TRASH_BINS.flatMap((_, i) => (at(`trash_bin_${i}`).visible ? [i] : [])),
      tags: SOAP_DISPENSERS.flatMap((_, i) => (part(`soap_dispenser_${i}`, 'soap_empty_tag').visible ? [i] : [])),
      plates: TOILET_SPOTS.flatMap((_, i) => (at(`toilet_${i}`).visible ? [i] : [])),
    });
    const nothing = { registered: [], bins: [], tags: [], plates: [] };
    expect(look()).toEqual(nothing);

    let state = shift([['take_trash', 2], ['refill_soap', 4], ['unclog_toilet', 7]]);
    props.sync(state.jobs);
    expect(look()).toEqual(
      { registered: ['soap_dispenser_4', 'toilet_7', 'trash_bin_2'], bins: [2], tags: [4], plates: [7] });

    // The bag is out of the bin: nothing left to pull.
    state = dispatch(state, { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' });
    props.sync(state.jobs);
    expect(look()).toEqual({ registered: ['soap_dispenser_4', 'toilet_7'], bins: [], tags: [4], plates: [7] });
    state = dispatch(state, { type: 'JOB_DELIVER_ITEM', playerId: P, jobId: 'job_0' });
    // A refill in hand leaves the dispenser marked until it is refilled.
    state = dispatch(state, { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_1' });
    props.sync(state.jobs);
    expect(look().tags).toEqual([4]);
    state = dispatch(state, { type: 'JOB_DELIVER_ITEM', playerId: P, jobId: 'job_1' });
    props.sync(state.jobs);
    expect(look()).toEqual({ registered: ['toilet_7'], bins: [], tags: [], plates: [7] });
    props.sync(shift().jobs);
    expect(look()).toEqual(nothing);
  });

  it('a marked bin sparkles gold above its lid', () => {
    const { props, at } = standalone();
    props.sync(EVERY_TARGET.jobs);
    TRASH_BINS.forEach(({ x, z }, i) => {
      const bin = at(`trash_bin_${i}`);
      expect(bin.position.toArray()).toEqual([x, 0, z]);
      const sparkle = bin.getObjectByName('trash_sparkle') as THREE.Points;
      const points = sparkle.geometry.getAttribute('position');
      expect(points.count).toBe(10);
      for (let p = 0; p < points.count; p++) {
        const offset = new THREE.Vector3().fromBufferAttribute(points, p);
        expect(offset.length()).toBeLessThanOrEqual(0.2);
      }
      expect(sparkle.position.y).toBe(1.05);
      expect((sparkle.material as THREE.PointsMaterial).size).toBe(0.12);
      const { width, height, depth } =
        ((bin.getObjectByName('job_hit') as THREE.Mesh).geometry as THREE.BoxGeometry).parameters;
      expect([width, height, depth]).toEqual([0.56, 0.9, 0.56]);
    });
  });

  it('the six dispensers always stand by their sinks; the empty one is red with an EMPTY tag', async () => {
    const { scene, interactables, staticBoxes } = await buildArcade();
    const props = new JobProps(scene, interactables);
    new ScavengeProps(scene, interactables).sync({
      ...shift(),
      scavenge: { spots: SCAVENGE_SPOTS.map((_, spot) => ({ spot, find: { kind: 'cash', cents: 50 }, found: false })) },
    });
    const body = (i: number) =>
      scene.getObjectByName(`soap_dispenser_${i}`)!.getObjectByName('soap_bottle') as THREE.Mesh;
    const color = (i: number) => (body(i).material as THREE.MeshStandardMaterial).color.getHex();
    const full = color(0);
    const solids = staticBoxes.filter((b) => b.y + b.hy > 0.1 && b.y - b.hy < 1.8);
    scene.updateMatrixWorld(true);

    SOAP_DISPENSERS.forEach((spot, i) => {
      const { x, y, z, restroom } = spot;
      const dispenser = scene.getObjectByName(`soap_dispenser_${i}`)!;
      expect(dispenser.position.toArray()).toEqual([x, y, z]);
      expect(dispenser.visible).toBe(true);
      // On the 0.86 m counter, neither floating nor sunk in.
      const box = new THREE.Box3().setFromObject(body(i));
      expect(box.min.y).toBeCloseTo(0.86, 5);
      expect(box.max.y - box.min.y).toBeCloseTo(0.16, 5);
      for (const s of SCAVENGE_SPOTS) {
        expect(new THREE.Vector3(s.x - x, s.y - y, s.z - z).length()).toBeGreaterThanOrEqual(0.3);
      }

      props.sync(shift([['refill_soap', i]]).jobs);
      scene.updateMatrixWorld(true);
      SOAP_DISPENSERS.forEach((_, k) => expect(color(k) === full, `${k} with ${i} empty`).toBe(k !== i));
      const red = (body(i).material as THREE.MeshStandardMaterial).color;
      expect(red.r).toBeGreaterThan(3 * Math.max(red.g, red.b));

      const stand = restroom === 'west' ? { x: x - 1.0, z } : { x, z: z + 1.0 };
      expect(walkGap(stand, stand, solids)).toBeGreaterThanOrEqual(PLAYER_RADIUS);
      const tag = dispenser.getObjectByName('soap_empty_tag') as THREE.Mesh;
      const { width, height } = (tag.geometry as THREE.PlaneGeometry).parameters;
      expect([width, height]).toEqual([0.24, 0.08]);
      expect(tag.getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(y + 0.2, 6);
      // It faces whoever stands at the sink.
      const facing = tag.getWorldDirection(new THREE.Vector3());
      expect(facing.x * (stand.x - x) + facing.z * (stand.z - z)).toBeCloseTo(1, 5);

      const camera = new THREE.PerspectiveCamera();
      camera.position.set(stand.x, EYE_Y, stand.z);
      camera.lookAt(x, y, z);
      camera.updateMatrixWorld(true);
      expect(interactables.update(camera, shift([['refill_soap', i]]), P)?.id).toBe(`soap_dispenser_${i}`);
    });
  });

  it('a marked bin is hit before the hiding spot beside it', async () => {
    const { scene, interactables, staticBoxes } = await buildArcade();
    const props = new JobProps(scene, interactables);
    const state: GameState = {
      ...EVERY_TARGET,
      scavenge: { spots: [10, 23].map((spot) => ({ spot, find: { kind: 'cash', cents: 50 }, found: false })) },
    };
    new ScavengeProps(scene, interactables).sync(state);
    const solids = staticBoxes.filter((b) => b.y + b.hy > 0.1 && b.y - b.hy < 1.8);
    const camera = new THREE.PerspectiveCamera();
    const aimed = (from: { x: number; z: number }, x: number, y: number, z: number) => {
      camera.position.set(from.x, EYE_Y, from.z);
      camera.lookAt(x, y, z);
      camera.updateMatrixWorld(true);
      return interactables.update(camera, state, P)?.id;
    };
    for (const [bin, spot] of [[1, 10], [5, 23]]) {
      const { x, z } = TRASH_BINS[bin];
      const stands = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12)
        .map((angle) => ({ x: x + 1.3 * Math.cos(angle), z: z + 1.3 * Math.sin(angle) }))
        .filter((stand) => walkGap(stand, stand, solids) >= PLAYER_RADIUS &&
          interactables.canWalk(stand, { x: x + (stand.x - x) * 0.6, z: z + (stand.z - z) * 0.6 }));
      expect(stands.length, `bin ${bin}`).toBeGreaterThan(4);
      // Unmarked, the bin is only an obstacle.
      props.sync(shift().jobs);
      scene.updateMatrixWorld(true);
      expect(aimed(stands[0], x, 0.45, z)).toBeUndefined();
      props.sync(EVERY_TARGET.jobs);
      scene.updateMatrixWorld(true);
      for (const stand of stands) {
        expect(aimed(stand, x, 0.45, z), `bin ${bin} from ${stand.x}, ${stand.z}`).toBe(`trash_bin_${bin}`);
      }
      // The spot beside it stays searchable.
      const hide = SCAVENGE_SPOTS[spot];
      expect(stands.some((stand) => aimed(stand, hide.x, hide.y, hide.z) === `scavenge_${spot}`), `spot ${spot}`)
        .toBe(true);
    }
  });

  it('the OUT OF ORDER plate sits on the marked stall\'s front, facing out', () => {
    const { scene, props, at, part } = standalone();
    props.sync(EVERY_TARGET.jobs);
    scene.updateMatrixWorld(true);
    TOILET_SPOTS.forEach(({ x, z, restroom, stall }, i) => {
      const plate = part(`toilet_${i}`, 'toilet_out_of_order');
      const { width, height } = (plate.geometry as THREE.PlaneGeometry).parameters;
      expect([width, height]).toEqual([0.5, 0.16]);
      const front = stallWorldPoint(stall, restroom === 'south', STALL_LOCAL.frontZ + 0.02);
      const pos = plate.getWorldPosition(new THREE.Vector3());
      expect(pos.distanceTo(new THREE.Vector3(front.x, 2.25, front.z)), `toilet ${i}`).toBeLessThan(1e-6);
      const out = plate.getWorldDirection(new THREE.Vector3());
      expect(out.distanceTo(restroom === 'west' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1)))
        .toBeLessThan(1e-6);

      const box = new THREE.Box3().setFromObject(at(`toilet_${i}`).getObjectByName('job_hit')!);
      const [along, across] = restroom === 'west' ? [0.35, 0.3] : [0.3, 0.35];
      const want = [x - along, 0, z - across, x + along, 0.9, z + across];
      [...box.min.toArray(), ...box.max.toArray()].forEach((v, k) => expect(v).toBeCloseTo(want[k], 5));
    });
  });

  it('a marked toilet is aimed at from inside its open stall, never through its plate or closed door', async () => {
    const { scene, interactables, world, doors } = await buildArcade();
    Object.assign(world, { jobProps: new JobProps(scene, interactables) });
    world.setJobProps(EVERY_TARGET.jobs);
    const camera = new THREE.PerspectiveCamera();
    TOILET_SPOTS.forEach(({ x, z, restroom, stall }, i) => {
      const south = restroom === 'south';
      const aimed = (along: number, target: [number, number, number]) => {
        const eye = stallWorldPoint(stall, south, along);
        scene.updateMatrixWorld(true);
        camera.position.set(eye.x, EYE_Y, eye.z);
        camera.lookAt(...target);
        camera.updateMatrixWorld(true);
        return interactables.update(camera, EVERY_TARGET, P)?.id;
      };
      const door = ALL_STALL_DOOR_IDS[i];
      const front = stallWorldPoint(stall, south, STALL_LOCAL.frontZ + 0.02);
      expect(aimed(1.6, [x, 0.45, z])).toBe(door);
      expect(aimed(1.6, [front.x, 2.25, front.z])).toBeUndefined();
      doors.get(door)!.pivot.rotation.y = doors.get(door)!.openAngle;
      expect(aimed(-0.25, [x, 0.45, z])).toBe(`toilet_${i}`);
      expect(aimed(1.2, [x, 0.45, z])).toBe(`toilet_${i}`);
    });
  });

  it('repeat calls do nothing, and each card is drawn once', () => {
    const { interactables, props, part } = standalone();
    props.sync(EVERY_TARGET.jobs);
    const register = vi.spyOn(interactables, 'register');
    props.sync(EVERY_TARGET.jobs);
    props.sync(structuredClone(EVERY_TARGET.jobs));
    expect(register).not.toHaveBeenCalled();
    props.sync(shift().jobs);
    props.sync(EVERY_TARGET.jobs);
    for (const [id, name, text] of [
      ['soap_dispenser_0', 'soap_empty_tag', 'EMPTY'], ['toilet_9', 'toilet_out_of_order', 'OUT OF ORDER'],
    ]) {
      const { map } = part(id, name).material as THREE.MeshBasicMaterial;
      const ctx = (map as THREE.CanvasTexture).image.getContext('2d') as unknown as Mock2dContext;
      expect(ctx.fillText.mock.calls.map(([t]) => t)).toEqual([text]);
    }
  });

  it('dispose frees every shared geometry, material and texture once', () => {
    const { scene, interactables, props } = standalone();
    const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
    const collect = () => scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Points)) return;
      resources.add(o.geometry).add(o.material);
      if (o.material.map) resources.add(o.material.map);
    });
    collect();
    // The red bottle is only on show while a dispenser is empty.
    props.sync(EVERY_TARGET.jobs);
    collect();
    // 11 geometries, 9 materials, 3 textures: spill, glass, sparkle, bottle, pump, tag, plate and hit volumes.
    expect(resources.size).toBe(23);
    const spies = [...resources].map((r) => vi.spyOn(r, 'dispose'));
    props.dispose();
    disposeObjectTree(scene);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(registeredTargets(interactables)).toEqual([]);
    expect(scene.children).toEqual([]);
  });

  it('every nav edge stays walkable', async () => {
    const arcade = await buildArcade();
    new JobProps(arcade.scene, arcade.interactables).sync(EVERY_TARGET.jobs);
    arcade.scene.updateMatrixWorld(true);
    expect(registeredTargets(arcade.interactables)).toHaveLength(22);
    expectNavEdgesWalkable(arcade);
  });
});

describe('glasses of two open jobs (V5A)', () => {
  const SET_1 = ['glass_1_0', 'glass_1_1', 'glass_1_2'];
  const SET_3 = ['glass_3_0', 'glass_3_1', 'glass_3_2'];

  /** Two glasses jobs, driven through the sim as the game does. */
  function glasses(specs: Array<[JobType, number]> = [['collect_glasses', 1], ['collect_glasses', 3], ['repair', 0]]) {
    const { scene, interactables, props } = standalone();
    let state = shift(specs);
    props.sync(state.jobs);
    const act = (next: GameState) => {
      expect(next).not.toBe(state);
      state = next;
      props.sync(state.jobs);
    };
    return {
      props,
      get jobs() { return state.jobs; },
      pick(set: number, index: number) {
        expect(props.pickGlass(set, index)).toBe(true);
        act(dispatch(state, { type: 'JOB_PICK_GLASS', playerId: P }));
      },
      /** Counts a glass in the sim alone. */
      count: () => act(dispatch(state, { type: 'JOB_PICK_GLASS', playerId: P })),
      finish: (jobId: string) => act(dispatch(state, { type: 'JOB_COMPLETE', playerId: P, jobId })),
      visible() {
        const names = scene.children.filter((o) => o.name.startsWith('glass_') && o.visible).map((o) => o.name).sort();
        const ids = [...(interactables as unknown as Registry).objects.keys()].filter((id) => id.startsWith('glass_'));
        expect(ids.sort()).toEqual(names);
        return names;
      },
    };
  }

  it('mixed sets: the three left on the tables finish the second job', () => {
    const t = glasses();
    expect(t.visible()).toEqual([...SET_1, ...SET_3]);
    t.pick(1, 0);
    t.pick(1, 1);
    t.pick(3, 0);
    expect(t.visible()).toEqual(['glass_1_2', 'glass_3_1', 'glass_3_2']);
    t.finish('job_0');
    expect(t.visible()).toEqual(['glass_1_2', 'glass_3_1', 'glass_3_2']);
    expect(t.props.pickGlass(1, 0)).toBe(false);
    t.pick(3, 2);
    t.pick(1, 2);
    t.pick(3, 1);
    expect(t.visible()).toEqual([]);
    t.finish('job_1');
    expect(t.jobs.list.map((j) => j.status)).toEqual(['done', 'done', 'open']);
  });

  it('a done job keeps its whole set out when every pick came from the other', () => {
    const t = glasses();
    for (const index of [0, 1, 2]) t.pick(3, index);
    t.finish('job_0');
    expect(t.visible()).toEqual(SET_1);
  });

  it('every glass hides once the last glasses job is done', () => {
    const t = glasses();
    for (const index of [0, 1, 2]) t.pick(1, index);
    t.finish('job_0');
    for (const index of [0, 1, 2]) t.pick(3, index);
    t.finish('job_1');
    expect(t.visible()).toEqual([]);
    // Even one that no pick accounts for.
    const { list } = t.jobs;
    t.props.sync({ ...t.jobs, list: list.map((j) => ({ ...j, progress: 0 })) });
    expect(t.visible()).toEqual([]);
  });

  it('progress with no pick behind it hides glasses in job list order', () => {
    const t = glasses([['collect_glasses', 3], ['collect_glasses', 1], ['repair', 0]]);
    t.pick(3, 1);
    t.count();
    t.count();
    expect(t.visible()).toEqual(SET_1);
    t.finish('job_0');
    t.count();
    expect(t.visible()).toEqual(['glass_1_1', 'glass_1_2']);
  });

  it('a new shift with the same jobs puts every glass back', () => {
    const t = glasses();
    t.pick(1, 2);
    t.pick(3, 0);
    t.props.sync({ ...t.jobs, list: t.jobs.list.map((j) => ({ ...j, progress: 0 })) });
    expect(t.visible()).toEqual([...SET_1, ...SET_3]);
  });
});

describe('a new job board (V5B)', () => {
  it('its props appear and every one of the old board\'s is gone, even at a glass set just used', () => {
    const { interactables, props } = standalone();
    const shown = () => [...(interactables as unknown as Registry).objects.keys()].sort();
    const board = (specs: Array<[JobType, number]>, first: number) => {
      const { jobs } = shift(specs);
      return { ...jobs, list: jobs.list.map((j, i) => ({ ...j, id: `job_${first + i}` })) };
    };
    const old = board([['collect_glasses', 1], ['clean_spill', 2], ['take_trash', 3], ['refill_soap', 4]], 0);
    props.sync(old);
    expect(shown()).toEqual(['glass_1_0', 'glass_1_1', 'glass_1_2', 'soap_dispenser_4', 'spill_2', 'trash_bin_3']);
    for (const index of [0, 1, 2]) expect(props.pickGlass(1, index)).toBe(true);
    props.sync({ ...old, list: old.list.map((j) => ({ ...j, status: 'done', progress: j.type === 'collect_glasses' ? 3 : 0 })) });
    expect(shown()).toEqual([]);

    props.sync(board([['collect_glasses', 0], ['clean_spill', 5], ['unclog_toilet', 6], ['take_trash', 0]], 4));
    expect(shown()).toEqual(['glass_0_0', 'glass_0_1', 'glass_0_2', 'spill_5', 'toilet_6', 'trash_bin_0']);
    // Two boards on, a set may come round again: its glasses are back.
    props.sync(board([['collect_glasses', 1]], 8));
    expect(shown()).toEqual(['glass_1_0', 'glass_1_1', 'glass_1_2']);
    props.dispose();
  });
});

describe('the mark on a cabinet that waits for a ticket roll (V7)', () => {
  it('floats over the front of its own cabinet until the roll is loaded', async () => {
    const { scene, interactables, populated } = await buildArcade();
    const slots = (populated as unknown as { machineSlots: MachineSlotTransform[] }).machineSlots;
    const props = new JobProps(scene, interactables, slots);
    const marks = slots.map((_, i) => scene.getObjectsByProperty('name', `ticket_roll_mark_${i}`).at(-1) as THREE.Mesh);
    const shown = () => marks.flatMap((mark, i) => (mark.visible ? [i] : []));
    let state = shift([['load_ticket_rolls', 4], ['load_ticket_rolls', 40]]);
    expect(shown()).toEqual([]);
    props.sync(state.jobs);
    expect(shown()).toEqual([4, 40]);
    slots.forEach(({ x, z, rotY }, i) => {
      const { position } = marks[i];
      expect(position.y).toBeGreaterThan(2);
      expect((position.x - x) * Math.sin(rotY) + (position.z - z) * Math.cos(rotY)).toBeCloseTo(0.2);
      expect(Math.hypot(position.x - x, position.z - z)).toBeCloseTo(0.2);
    });
    // It bobs like the repair wrench.
    const heights = [0, 200, 400, 600].map((ms) => {
      vi.spyOn(performance, 'now').mockReturnValueOnce(ms);
      (marks[4].onBeforeRender as () => void)();
      return marks[4].position.y;
    });
    expect(new Set(heights).size).toBe(4);
    for (const y of heights) expect(Math.abs(y - 2.28)).toBeLessThanOrEqual(0.05 + 1e-9);
    // The crosshair goes through it to the cabinet.
    const hits: THREE.Intersection[] = [];
    marks[4].raycast(new THREE.Raycaster(marks[4].position.clone(), new THREE.Vector3(0, -1, 0)), hits);
    expect(hits).toEqual([]);

    state = dispatch(state, { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' });
    props.sync(state.jobs);
    expect(shown()).toEqual([4, 40]);
    state = dispatch(state, { type: 'JOB_DELIVER_ITEM', playerId: P, jobId: 'job_1' });
    props.sync(state.jobs);
    expect(shown()).toEqual([4]);

    const freed = [vi.spyOn(marks[0].geometry, 'dispose'), vi.spyOn(marks[0].material as THREE.Material, 'dispose')];
    props.dispose();
    expect(marks.every((mark) => mark.parent === null)).toBe(true);
    for (const spy of freed) expect(spy).toHaveBeenCalledOnce();
  });
});

describe('an out-of-order stall (V4B)', () => {
  const ID = 'stall_door_1';

  it('its door is held open once nobody is inside, and works again after the job', async () => {
    const { world, doors, physics } = await buildArcade();
    const entry = doors.get(ID)!;
    const colliderCalls = () => physics.setColliderEnabled.mock.calls;
    // A customer is inside when the job opens: they finish first.
    world.setStallDoorState(ID, false, true);
    world.setOutOfOrderStalls([ID]);
    expect([world.isDoorOpen(ID), world.isDoorLocked(ID)]).toEqual([false, true]);
    // They come out, then close the door behind them.
    world.setStallDoorState(ID, true, false);
    world.setStallDoorState(ID, false, false);
    world.setOutOfOrderStalls([ID]);
    expect(world.isDoorOpen(ID)).toBe(true);
    expect(colliderCalls().at(-1)).toEqual([entry.collider, false]);

    const calls = colliderCalls().length;
    world.setOutOfOrderStalls([ID]);
    expect(world.toggleDoor(ID)).toBe(true);
    expect(world.isDoorOpen(ID)).toBe(true);
    expect(colliderCalls()).toHaveLength(calls);
    for (const other of ALL_STALL_DOOR_IDS) if (other !== ID) expect(world.isDoorOpen(other), other).toBe(false);

    world.setOutOfOrderStalls([]);
    expect(world.toggleDoor(ID)).toBe(false);
    expect(world.toggleDoor(ID)).toBe(true);
  });

  it('opens a stall whose door was shut when the job opened, South ones too', async () => {
    const { world } = await buildArcade();
    world.setOutOfOrderStalls(['south_stall_door_4']);
    expect(ALL_STALL_DOOR_IDS.filter((id) => world.isDoorOpen(id))).toEqual(['south_stall_door_4']);
  });

  it('the stalls come from the open toilet jobs of a running shift', () => {
    const state = shift([['unclog_toilet', 7], ['refill_soap', 1], ['unclog_toilet', 1]]);
    expect(outOfOrderStalls(state)).toEqual(['south_stall_door_2', 'stall_door_1']);
    expect(outOfOrderStalls({ ...state, phase: 'pre_shift' })).toEqual([]);
    expect(outOfOrderStalls({ ...state, phase: 'report' })).toEqual([]);
    expect(outOfOrderStalls(shift())).toEqual([]);
  });

  it('only a customer stall counts as the player\'s for customers', async () => {
    const { world } = await buildArcade();
    const at = (x: number, z: number) => playerStallDoor(ArcadeWorld.prototype.getPlayerStallState.call(world, { x, z }));
    const south = stallWorldPoint(2, true, -0.25);
    expect(at(south.x, south.z)).toBe('south_stall_door_2');
    expect(world.getPlayerStallState({ x: -13.4, z: -31.88 }).doorId).toBe('employee_stall_door');
    expect(at(-13.4, -31.88)).toBeNull();
    expect(at(0, 0)).toBeNull();
  });
});
