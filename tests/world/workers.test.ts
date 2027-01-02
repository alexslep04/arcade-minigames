import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workersLive } from '../../src/main';
import { queueReport, rerouteReporters, stepReports } from '../../src/reporters';
import { dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { AssetRegistry, buildMaintenanceWorker } from '../../src/world/assets';
import { createBystanders } from '../../src/world/bystanders';
import {
  CHOKE_RADIUS_M, GHOST_AFTER_S, PLAYER_CLEARANCE_M, STEP_ASIDE_AFTER_S, displaced,
  type CrowdBody, type PlayerMoveSample, type XZ,
} from '../../src/world/crowd';
import { areaAt, doorChokepoints } from '../../src/world/doorRegistry';
import { floorOf, placeOfFeet } from '../../src/world/floors';
import { MAINTENANCE_REST_SPOTS } from '../../src/world/maintenanceCloset';
import { SPILL_SPOTS, TRASH_BINS, VENDING_MACHINES } from '../../src/world/jobSpots';
import { planRoute } from '../../src/world/navPlan';
import { COUCH_POSE, RETRO_PALETTE, type NpcManager } from '../../src/world/npcs';
import { People } from '../../src/world/people';
import type { PhysicsWorld } from '../../src/world/physics';
import { createGuardNavigationGraph } from '../../src/world/scene';
import { workerJobOptions, type WorkerEvent, type WorkerProp } from '../../src/world/workerBrain';
import { WorkerManager } from '../../src/world/workers';
import { realPhysics } from './buildArcade';
import { DT, NO_JOBS, gap, standAt, workerArcade, workerOpens } from './workerArcade';

const LONG = 60_000;
const PROPS: readonly WorkerProp[] = ['toolkit', 'trash_bag', 'crate', 'mop'];

const physicsWorlds: PhysicsWorld[] = [];
afterEach(() => {
  for (const world of physicsWorlds.splice(0)) world.dispose();
});

const figures = (scene: THREE.Scene) => scene.children.filter((child) => child.getObjectByName('torso'));
/** The props a figure shows, by name. */
const inHand = (figure: THREE.Object3D) =>
  PROPS.filter((prop) => figure.getObjectByName('right_arm')!.getObjectByName(`worker_${prop}`)!.visible);
const colorOf = (root: THREE.Object3D, name: string) =>
  ((root.getObjectByName(name) as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex();

/** A shift with only `slots` broken, and no jobs for the player. */
function brokenShift(base: GameState, slots: readonly number[]): GameState {
  return {
    ...base,
    phase: 'shift',
    jobs: { ...base.jobs, list: [] },
    cabinets: { ...base.cabinets, broken: base.cabinets.broken.map((_, i) => slots.includes(i)) },
  };
}

it('a worker reads as a worker', async () => {
  const worker = buildMaintenanceWorker();
  expect(colorOf(worker, 'torso')).toBe(0xd9661a);
  const legs = worker.getObjectByName('left_leg')!.children[0] as THREE.Mesh;
  expect((legs.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xd9661a);
  expect(colorOf(worker, 'hat_crown')).toBe(0x1f3a5f);
  expect(colorOf(worker, 'worker_chest_patch')).toBe(0xe6e6e6);
  // On the chest, not in it.
  const patch = new THREE.Box3().setFromObject(worker.getObjectByName('worker_chest_patch')!);
  const size = patch.getSize(new THREE.Vector3());
  expect([size.x, size.y]).toEqual([expect.closeTo(0.16, 6), expect.closeTo(0.1, 6)]);
  expect(patch.max.z).toBeGreaterThan(new THREE.Box3().setFromObject(worker.getObjectByName('torso')!).max.z);

  const assets = new AssetRegistry();
  expect(colorOf(await assets.instantiate('maintenance_worker_npc'), 'worker_chest_patch')).toBe(0xe6e6e6);
  // Nobody else wears it: customers are tinted from a palette with no such orange.
  const guard = await assets.instantiate('security_guard_npc');
  expect([colorOf(guard, 'torso'), colorOf(guard, 'hat_crown')]).not.toContain(0xd9661a);
  expect(RETRO_PALETTE.map(({ shirt }) => shirt)).not.toContain(0xd9661a);
});

describe('workers in the arcade (V4D)', () => {
  it('2 workers in shift 1 and 3 in shift 5 start seated in the maintenance room', async () => {
    const { workers, sites, scene } = await workerArcade();
    expect(figures(scene)).toHaveLength(3);
    for (const [shift, count] of [[1, 2], [5, 3], [4, 2]]) {
      workers.reset(shift, sites);
      const agents = workers.getAgents();
      expect(agents.map((w) => w.id)).toEqual(['worker_0', 'worker_1', 'worker_2'].slice(0, count));
      expect(figures(scene).map((f) => f.visible)).toEqual([true, true, count === 3]);
      agents.forEach((w, i) => {
        const { x, z, yaw } = MAINTENANCE_REST_SPOTS[i];
        expect(w).toMatchObject({ x, z, yaw, mode: 'resting', seated: true, job: null });
        expect(areaAt(w)?.id).toBe('maintenance_room');
        const figure = figures(scene)[i];
        expect(figure.position).toMatchObject({ x, y: COUCH_POSE.y, z });
        expect(figure.rotation.y).toBe(yaw);
        expect(figure.getObjectByName('left_leg')!.rotation.x).toBe(COUCH_POSE.leg);
        expect(inHand(figure)).toEqual([]);
      });
      expect(workers.getBodies()).toEqual(agents.map(({ id, x, z }) =>
        ({ id, kind: 'worker', x, z, heading: null, fixed: true, pursuing: false })));
    }
    workers.dispose();
  }, LONG);

  it('worker sites follow the plan', async () => {
    const { sites, populated } = await workerArcade();
    expect(sites.cabinets).toHaveLength(50);
    populated.cabinetAnchors.forEach(({ slotId, position, facingYaw }) => {
      const slot = Number(slotId.slice('cabinet_'.length));
      expect(sites.cabinets[slot], slotId).toEqual({ x: position.x, z: position.z, yaw: facingYaw });
    });
    expect(sites.fridge).toEqual({ x: -10.8, z: 12.05, floor: -1, yaw: Math.PI });
    expect(sites.disposal).toEqual({ x: -5.15, z: -24.0, yaw: Math.PI / 2 });
    expect(sites.spills).toEqual(SPILL_SPOTS.map(({ x, z }) => ({ x, z, yaw: 0 })));
    expect(sites.vending).toHaveLength(6);
    for (const { yaw } of sites.vending) expect(Math.cos(yaw)).toBeCloseTo(1);
    sites.vending.forEach(({ x, z }, i) => expect({ x, z }).toEqual(VENDING_MACHINES[i].stand));
    expect(sites.bins).toHaveLength(TRASH_BINS.length);
    sites.bins.forEach((stand, i) => {
      expect(gap(stand, TRASH_BINS[i])).toBeCloseTo(0.75, 6);
      const ahead = { x: stand.x + Math.sin(stand.yaw) * 0.75, z: stand.z + Math.cos(stand.yaw) * 0.75 };
      expect(gap(ahead, TRASH_BINS[i]), `bin ${i}`).toBeLessThan(1e-6);
    });
    expect(sites.restSeats).toEqual(MAINTENANCE_REST_SPOTS.map(({ x, z, yaw, approach }) =>
      ({ seat: { x, z, yaw }, approach: { ...approach } })));
  }, LONG);

  it('a bin with no clear stand throws', async () => {
    const { world } = await workerArcade();
    Object.assign(world, { workerBinStands: null, staticFloor: { blockedDisc: () => true } });
    expect(() => world.getWorkerSites()).toThrow(/bin/);
  }, LONG);

  it('every worker site is clear and reachable on the worker graph', async () => {
    const { world, workers, sites, graph, interactables, setDoors, leafOf } = await workerArcade();
    workers.reset(1, sites);
    const all: [string, XZ, boolean][] = [
      // A cabinet's anchor may touch its own cabinet.
      ...sites.cabinets.map((s, i): [string, XZ, boolean] => [`cabinet ${i}`, s, false]),
      ...sites.bins.map((s, i): [string, XZ, boolean] => [`bin ${i}`, s, true]),
      ...sites.vending.map((s, i): [string, XZ, boolean] => [`vending ${i}`, s, true]),
      ...sites.spills.map((s, i): [string, XZ, boolean] => [`spill ${i}`, s, true]),
      ['fridge', sites.fridge, true],
      ['disposal', sites.disposal, true],
      ...sites.restSeats.map((s, i): [string, XZ, boolean] => [`rest ${i}`, s.approach, true]),
    ];
    expect(all).toHaveLength(50 + 6 + 6 + 9 + 2 + 3);
    const node50 = createGuardNavigationGraph()[50];
    for (const open of [false, true]) {
      setDoors(open);
      expect(leafOf('closet_door').isOpen).toBe(open);
      for (const [name, spot, clear] of all) {
        const where = `${name}, doors ${open ? 'open' : 'shut'}`;
        if (clear) expect(world.getStaticFloor(floorOf(spot)).blockedDisc(spot.x, spot.z, 0.3), where).toBe(false);
        // Open leaves are walls; shut doors open.
        const route = planRoute(graph, node50, spot, (a, b) => interactables.canWalk(a, b, open ? undefined : workerOpens));
        expect(route, where).not.toBeNull();
        expect(gap(route!.at(-1)!, spot), where).toBe(0);
      }
    }
  }, LONG);

  it('nobody works or sits in a doorway or a one-person gap', async () => {
    const { world, sites } = await workerArcade();
    const fixed: [string, XZ][] = [
      ...sites.cabinets.map((s, i): [string, XZ] => [`cabinet ${i}`, s]),
      ...sites.bins.map((s, i): [string, XZ] => [`bin ${i}`, s]),
      ...sites.vending.map((s, i): [string, XZ] => [`vending ${i}`, s]),
      ...sites.spills.map((s, i): [string, XZ] => [`spill ${i}`, s]),
      ['fridge', sites.fridge], ['disposal', sites.disposal],
      ...sites.restSeats.map((s, i): [string, XZ] => [`seat ${i}`, s.seat]),
    ];
    expect(world.getChokepoints().length).toBeGreaterThanOrEqual(doorChokepoints().length);
    for (const point of world.getChokepoints()) {
      for (const [name, spot] of fixed) expect(gap(point, spot), `${name} in ${point.id}`).toBeGreaterThan(CHOKE_RADIUS_M);
    }
  }, LONG);

  it('a worker opens the maintenance door, walks out to a broken cabinet, works with the toolkit and the slot is repaired', async () => {
    const { workers, scene, opened, step, state: base, sites, interactables, settled } = await workerArcade();
    let state = brokenShift(base, [12]);
    const repairs: Extract<WorkerEvent, { kind: 'repaired_cabinet' }>[] = [];
    let worked = 0;
    let steps = 0;
    for (; steps < 60 / DT && state.cabinets.broken[12]; steps++) {
      const before = workers.getAgents().map(({ x, z, seated }) => ({ x, z, seated }));
      for (const e of step(workerJobOptions(state))) {
        if (e.kind !== 'repaired_cabinet') continue;
        repairs.push(e);
        state = dispatch(state, { type: 'WORKER_REPAIR_CABINET', slotIndex: e.slot });
      }
      workers.getAgents().forEach((w, i) => {
        const figure = figures(scene)[i];
        if (!w.seated && !before[i].seated) {
          // He walks where a body fits; only a leaf on the swing may brush him.
          expect(interactables.canWalk(before[i], w, (id) => !settled(id)), `${w.x}, ${w.z}`).toBe(true);
        }
        expect(inHand(figure)).toEqual(w.prop && !w.seated ? [w.prop] : []);
        if (w.mode !== 'working') return;
        worked += DT;
        expect(w).toMatchObject({ x: sites.cabinets[12].x, z: sites.cabinets[12].z, prop: 'toolkit' });
        expect(figure.rotation.y).toBe(sites.cabinets[12].yaw);
        expect(figure.getObjectByName('left_arm')!.rotation.x).toBe(-0.6);
        expect(figure.getObjectByName('right_arm')!.rotation.x).toBe(-0.6);
      });
    }
    expect(repairs).toEqual([{ kind: 'repaired_cabinet', slot: 12, workerId: expect.any(String) }]);
    expect(state.cabinets.broken.every((b) => !b)).toBe(true);
    expect(opened).toEqual(['closet_door']);
    expect(worked).toBeGreaterThanOrEqual(5 - 2 * DT);
    expect(worked).toBeLessThanOrEqual(15 + 2 * DT);
    // Then back to a seat, with nothing more to repair.
    const mended = workers.getAgent(repairs[0].workerId)!;
    for (let i = 0; i < 60 / DT && !mended.seated; i++) {
      expect(step(workerJobOptions(state)).filter((e) => e.kind === 'repaired_cabinet')).toEqual([]);
    }
    expect(mended).toMatchObject({ seated: true, job: null, prop: null });
    workers.dispose();
  }, LONG);

  it('workers never open a stall door, never enter the employee room or its restroom', async () => {
    const { workers, opened, step, state: base } = await workerArcade({ shift: 5, seed: 3 });
    const kinds = new Set<string>();
    const stuck = new Map<string, number>();
    let longest = 0;
    let state = brokenShift(base, []);
    // Twelve minutes of odd jobs, and a breakdown now and then.
    for (let i = 0; i < 720 / DT; i++) {
      if (i % (150 / DT) === 0) state = brokenShift(base, [(i / (150 / DT)) * 11]);
      const before = workers.getAgents().map(({ x, z }) => ({ x, z }));
      for (const e of step(workerJobOptions(state))) {
        if (e.kind === 'repaired_cabinet') state = dispatch(state, { type: 'WORKER_REPAIR_CABINET', slotIndex: e.slot });
      }
      workers.getAgents().forEach((w, k) => {
        expect(['employee_room', 'employee_restroom']).not.toContain(areaAt(w)?.id);
        if (w.mode === 'working' && w.job) kinds.add(w.job.kind);
        const still = w.mode === 'walking' && gap(w, before[k]) < 1e-6 ? (stuck.get(w.id) ?? 0) + DT : 0;
        stuck.set(w.id, still);
        longest = Math.max(longest, still);
        if (w.mode === 'resting') expect(w.seated, `${w.id} has no way to a seat from ${w.x}, ${w.z}`).toBe(true);
      });
    }
    expect([...kinds].sort()).toEqual(['empty_bin', 'fix_cabinet', 'mop_spill', 'restock_vending']);
    expect(opened.length).toBeGreaterThan(5);
    // The drinks are in the basement (V7), so he takes either stairs, and the staff hallway to the West ones.
    const theirs = ['closet_door', 'restroom_door', 'south_restroom_door', 'casino_restroom_door',
      'south_stairs_door', 'west_stairs_door', 'staff_wing_door', 'staff_wing_west_door'];
    expect(opened.filter((id) => !theirs.includes(id))).toEqual([]);
    // As long as a leaf somebody else opened takes to swing.
    expect(longest).toBeLessThan(0.8);
    workers.dispose();
  }, LONG);

  it('a repair in progress at the bell never lands', async () => {
    const { workers, sites, step, state: base, scene } = await workerArcade();
    let state = brokenShift(base, [12]);
    for (let i = 0; i < 60 / DT && workers.getAgents()[0].mode !== 'working' && workers.getAgents()[1].mode !== 'working'; i++) {
      step(workerJobOptions(state));
    }
    expect(workers.getAgents().filter((w) => w.mode === 'working')).toHaveLength(1);
    const onDone = vi.fn();
    workers.requestPriorityRepair({ id: 'panel', spot: sites.spills[7], seconds: 0.1, onDone });
    step(workerJobOptions(state));
    expect(workers.priorityRepairStatus('panel')).toBe('walking');

    // The bell, as handleShiftEnded does it.
    state = { ...state, phase: 'report' };
    workers.reset(state.shift, sites);
    const seated = () => {
      for (const [i, w] of workers.getAgents().entries()) {
        expect(w).toMatchObject({ mode: 'resting', seated: true, seat: i, job: null, priority: null, prop: null });
        expect(inHand(figures(scene)[i])).toEqual([]);
      }
    };
    seated();
    expect(workers.priorityRepairStatus('panel')).toBeNull();
    // And had a frame slipped through, nothing would come of it.
    for (let i = 0; i < 5 / DT; i++) expect(step(NO_JOBS)).toEqual([]);
    expect(onDone).not.toHaveBeenCalled();
    expect(state.cabinets.broken[12]).toBe(true);
    expect(dispatch(state, { type: 'WORKER_REPAIR_CABINET', slotIndex: 12 })).toBe(state);

    workers.reset(state.shift + 1, sites);
    seated();
    workers.dispose();
  }, LONG);

  it('a worker witnesses like a customer and reports to a guard', async () => {
    const { workers, interactables, step } = await workerArcade();
    const nobody = { findWitness: () => null } as unknown as NpcManager;
    const bystanders = createBystanders(nobody, workers);
    const w = workers.getAgents()[0] as { x: number; z: number; yaw: number; steer: { ox: number } };
    const spot = { x: -6, z: 16.6 }; // the South hall
    standAt(workers.getAgents()[0], spot);
    w.yaw = Math.PI / 2;
    const eye = (dx: number, dz = 0) => new THREE.Vector3(spot.x + dx, 1.65, spot.z + dz);
    expect(bystanders.findWitness(eye(6), interactables)).toBe('worker_0');
    expect(bystanders.hasWitness(eye(6), interactables)).toBe(true);
    expect(bystanders.hasWitness(eye(6), interactables, 'worker_0')).toBe(false);
    // His pocket is picked from behind, not while he goes to report.
    const aim = new THREE.Vector3(1, 0, 0);
    expect(workers.findPickpocketTarget(eye(-1), aim, interactables)).toEqual({ id: 'worker_0', distance: 1 });
    expect(workers.findPickpocketTarget(eye(1), aim.clone().negate(), interactables)).toBeNull();
    const agent = workers.getAgents()[0] as { mode: string };
    const { mode } = agent;
    agent.mode = 'reporting';
    expect(workers.findPickpocketTarget(eye(-1), aim, interactables)).toBeNull();
    agent.mode = mode;
    expect(workers.findWitness(eye(8.1), interactables), 'too far').toBeNull();
    expect(workers.findWitness(eye(-3), interactables), 'behind').toBeNull();
    expect(workers.findWitness(eye(1, 1.4), interactables), '54.5 degrees off').toBe('worker_0');
    expect(workers.findWitness(eye(1, 1.46), interactables), '55.6 degrees off').toBeNull();
    // In an outage they see 3 m.
    expect(bystanders.findWitness(eye(5), interactables, undefined, 3)).toBeNull();
    expect(bystanders.hasWitness(eye(5), interactables, undefined, 3)).toBe(false);
    expect(workers.hasWitness(eye(5), interactables, undefined, 3)).toBe(false);
    expect(bystanders.findWitness(eye(2.5), interactables, undefined, 3)).toBe('worker_0');
    // From where his body stands.
    w.steer.ox = -0.5;
    expect(workers.findWitness(eye(7.8), interactables), 'too far from his body').toBeNull();
    w.steer.ox = 0;
    // The one on the bench can't see through the wall.
    expect(workers.findWitness(new THREE.Vector3(-7.2, 1.65, -20), interactables)).toBeNull();

    const guard = { x: spot.x + 6, z: spot.z };
    expect(bystanders.startReport('worker_0', guard)).toBe(true);
    expect(workers.findWitness(eye(2), interactables), 'reporting').toBeNull();
    const from = { x: w.x, z: w.z };
    for (let i = 0; i < 1 / DT; i++) step();
    expect(gap(from, w)).toBeCloseTo(1.6, 6);
    for (let i = 0; i < 4 / DT && !bystanders.reportWalkDone('worker_0'); i++) step();
    expect(gap(w, guard)).toBeLessThan(1e-6);

    // The guard walked on: the re-router sends the worker after him.
    const movedOn = { x: guard.x, z: guard.z + 2 };
    const reports = [{ npcId: 'worker_0', outfit: 'default' as never, at: guard, elapsed: 0 }];
    rerouteReporters(reports, bystanders, [movedOn]);
    expect(bystanders.reportWalkDone('worker_0')).toBe(false);
    for (let i = 0; i < 2 / DT; i++) step();
    expect(gap(w, movedOn)).toBeLessThan(1e-6);
    bystanders.endReport('worker_0');
    expect(workers.getAgent('worker_0')!.mode).toBe('watching');

    // On a priority repair he won't go.
    workers.requestPriorityRepair({ id: 'p', spot: { x: spot.x, z: spot.z, yaw: 0 }, seconds: 5, onDone: () => {} });
    step();
    const busy = workers.getAgents().find((a) => a.priority)!;
    expect(bystanders.startReport(busy.id, guard)).toBe(false);
    workers.dispose();
  }, LONG);

  it('a reporting worker shows the same marker as a customer, until the report ends', async () => {
    const { workers, sites, scene, step } = await workerArcade();
    const marker = (i: number) => figures(scene)[i].getObjectByName('report_marker') as THREE.Sprite | undefined;
    const [a, b] = workers.getAgents();
    expect([marker(0), marker(1)]).toEqual([undefined, undefined]);
    const report = () => expect(workers.startReport(a.id, { x: -7.2, z: -21.2 })).toBe(true);
    report();
    const sprite = marker(0)!;
    expect(sprite.visible).toBe(true);
    expect(sprite.position.y).toBeGreaterThan(1.9);
    expect(marker(1)).toBeUndefined();
    step();
    expect(sprite.visible).toBe(true);
    workers.endReport(a.id);
    expect(sprite.visible).toBe(false);
    report();
    expect(marker(0)).toBe(sprite);
    expect(sprite.visible).toBe(true);
    workers.cancelReport(a.id);
    expect(sprite.visible).toBe(false);
    // The bell and the next shift.
    report();
    workers.reset(1, sites);
    expect(sprite.visible).toBe(false);
    step();
    expect(sprite.visible).toBe(false);
    // One texture and material for everybody, freed once.
    report();
    workers.startReport(b.id, { x: -7.2, z: -21.2 });
    expect(marker(1)!.material).toBe(sprite.material);
    const freed = [vi.fn(), vi.fn()];
    sprite.material.addEventListener('dispose', freed[0]);
    sprite.material.map!.addEventListener('dispose', freed[1]);
    workers.dispose();
    workers.dispose();
    for (const f of freed) expect(f).toHaveBeenCalledTimes(1);
  }, LONG);

  it('a reporter with no way to the guard is sent on as soon as the guard can be reached', async () => {
    const { workers, step } = await workerArcade();
    const by = createBystanders({} as NpcManager, workers);
    const w = workers.getAgents()[0];
    standAt(w, { x: -7.2, z: -21.2 });
    // In the employee restroom's doorway, where no worker goes.
    const guard = { x: -15.3, z: -28.77 };
    by.startReport(w.id, guard);
    let reports = queueReport([], w.id, 'default', guard);
    const tick = (at: XZ) => {
      const { pending, landed } = stepReports(reports, DT, (id) => gap(by.getAgent(id)!, at));
      reports = pending;
      if (!landed.length) rerouteReporters(pending, by, [at]);
      step();
      return landed.length > 0;
    };
    for (let i = 0; i < 3 / DT; i++) expect(tick(guard)).toBe(false);
    // Outside the room's door meanwhile, not frozen where he was.
    expect(gap(w, { x: -12.65, z: -21.2 })).toBeLessThan(2.5);
    const away = { x: 6, z: -17.5 };
    let landed = Infinity;
    for (let i = 0; i < 20 / DT && landed === Infinity; i++) {
      if (tick(away)) landed = i * DT;
      if (landed < Infinity) expect(gap(w, away)).toBeLessThanOrEqual(1.5 + 0.06);
    }
    expect(landed).toBeLessThan(15);
    workers.dispose();
  }, LONG);

  it('is seated or walking for a moment, never striding on the spot', async () => {
    const { workers, scene, step } = await workerArcade();
    const w = workers.getAgents()[0];
    standAt(w, { x: -6, z: 16.6 });
    step();
    step();
    const leg = figures(scene)[0].getObjectByName('left_leg')!;
    expect(leg.rotation.x).toBe(0);
    workers.startReport(w.id, { x: 4, z: 16.6 });
    let swing = 0;
    for (let i = 0; i < 2 / DT; i++) {
      step();
      swing = Math.max(swing, Math.abs(leg.rotation.x));
    }
    expect(swing).toBeGreaterThan(0.4);
    expect(swing).toBeLessThanOrEqual(0.45 + 1e-6);
    workers.endReport(w.id);
    step();
    expect(leg.rotation.x).toBe(0);
    // His body, not his route, is what one sees.
    Object.assign(w.steer, { ox: 0.3, oz: -0.2 });
    step();
    expect(figures(scene)[0].position).toMatchObject({ x: w.x + 0.3, z: w.z - 0.2 });
    workers.dispose();
  }, LONG);

  it('each prop keeps off the floor while he walks and works', async () => {
    const { workers, scene, sites, step } = await workerArcade();
    const w = workers.getAgents()[0] as { job: unknown; timer: number; mode: string; prop: WorkerProp | null };
    const figure = figures(scene)[0];
    for (const prop of PROPS) {
      for (const mode of ['resting', 'working']) {
        standAt(workers.getAgents()[0], sites.spills[7]);
        Object.assign(w, {
          mode, prop, timer: 100, leg: 0, job: { kind: 'mop_spill', target: 7, legs: [{ site: sites.spills[7], seconds: 9, prop }] },
        });
        step();
        expect(inHand(figure)).toEqual([prop]);
        figure.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(figure.getObjectByName(`worker_${prop}`)!);
        expect(box.min.y, `${prop}, ${mode}`).toBeGreaterThanOrEqual(0);
        if (prop === 'mop' && mode === 'working') expect(box.min.y).toBeLessThan(0.05);
      }
    }
    workers.dispose();
  }, LONG);

  it('a worker is solid, and steps aside for a blocked player', async () => {
    const { workers, world, staticBoxes } = await workerArcade();
    const { physics } = await realPhysics(staticBoxes);
    physicsWorlds.push(physics);
    const people = new People(physics, world.getStaticFloor(), world.getChokepoints());
    const id = 'worker_0';
    const w = workers.getAgents()[0];
    /** The player walks +X into the worker for `seconds`. When did he step aside, and when was the player past? */
    const push = (at: XZ, seconds: number) => {
      people.reset();
      physics.setPlayerPosition(at.x - 1.2, 0, at.z);
      let move: PlayerMoveSample | null = null;
      const result = { aside: Infinity, past: Infinity, ghost: Infinity, closest: Infinity };
      for (let t = 0; t < seconds; t += DT) {
        const p = physics.getPlayerPosition();
        const ctx = people.beginFrame(DT, workers.getBodies(), placeOfFeet(p), move);
        people.syncBodies(workers.getBodies(), placeOfFeet(p), new Set());
        const desired = { x: 3 * DT, z: 0 };
        const to = physics.movePlayer(new THREE.Vector3(desired.x, 0, 0));
        move = { desired, moved: { x: to.x - p.x, z: to.z - p.z } };
        workers.update(DT, NO_JOBS, ctx);
        const body = displaced(w.steer, w.x, w.z);
        if (people.isSolid(id)) result.closest = Math.min(result.closest, gap(body, placeOfFeet(to)));
        else result.ghost = Math.min(result.ghost, t);
        if (gap(body, at) > 0.3) result.aside = Math.min(result.aside, t);
        if (to.x > at.x + 0.7) result.past = Math.min(result.past, t);
      }
      return result;
    };
    const hall = { x: -6, z: 16.6 };
    standAt(w, hall);
    const moved = push(hall, 4);
    expect(moved.closest).toBeGreaterThan(PLAYER_CLEARANCE_M - 0.05);
    expect(moved.aside).toBeGreaterThanOrEqual(STEP_ASIDE_AFTER_S);
    expect(moved.aside).toBeLessThan(STEP_ASIDE_AFTER_S + 1);
    expect(moved.past).toBeLessThan(GHOST_AFTER_S);
    expect(moved.ghost).toBe(Infinity);

    // At work he stays put, and lets the player through at 3 s.
    const site = { ...hall, yaw: 0 };
    standAt(w, hall);
    Object.assign(w, { mode: 'working', timer: 100, leg: 0, prop: 'mop',
      job: { kind: 'mop_spill', target: 0, legs: [{ site, seconds: 100, prop: 'mop' }] } });
    const working = push(hall, 5);
    expect(working.aside).toBe(Infinity);
    expect(working.ghost).toBeGreaterThanOrEqual(GHOST_AFTER_S);
    expect(working.past).toBeLessThan(GHOST_AFTER_S + 1.2);
    people.dispose();
    workers.dispose();
  }, LONG);

  it('workers run in every mode of a shift but Pause, the title and the guidebook', () => {
    type Mode = Parameters<typeof workersLive>[1];
    // Every mode main.ts has: one it gains or loses fails to compile here.
    const live: Record<Mode, boolean> = {
      title: false, pause: false, guidebook: false,
      walking: true, sitting: true, hiding: true, crawling: true, minigame: true, blackjack: true, roulette: true, baccarat: true, high_low_dice: true, slots: true,
      money_wheel: true, casino_war: true, plinko: true, three_card_monte: true, scratch_off: true,
      shop: true, bar: true, loan_shark: true, claw_machine: true, pickpocket: true, wardrobe: true, shakedown: true,
      inventory: true, locker: true, job_board: true, cabinet_panel: true, fence: true, wiring: true, safe: true, vault_keypad: true, report: true, ending: true,
    };
    for (const mode of Object.keys(live) as Mode[]) {
      expect(workersLive('shift', mode), mode).toBe(live[mode]);
      // The bell stops them in whatever mode it finds the player.
      for (const phase of ['pre_shift', 'report', 'fired'] as const) expect(workersLive(phase, mode), mode).toBe(false);
    }
  });

  it('while the player is in a game, a repair lands and a report reaches a guard who stands still', async () => {
    const { workers, world, sites, step, state: base, opened } = await workerArcade();
    const physics = { addAgentBody: vi.fn(() => ({})), setAgentBody: vi.fn(), removeAgentBody: vi.fn(), stepAgents: vi.fn() };
    const people = new People(physics as unknown as PhysicsWorld, world.getStaticFloor(), world.getChokepoints());
    // As main.ts runs an overlay: the player stands at the cabinet and asks for no move, and guards take no turns.
    const player = sites.cabinets[0];
    const guard = { x: 0, z: -14 };
    let state = brokenShift(base, [1]);
    const frame = () => {
      const bodies: CrowdBody[] = [
        { id: 'guard_0', kind: 'guard', ...guard, heading: null, fixed: false, pursuing: false }, ...workers.getBodies()];
      const ctx = people.beginFrame(DT, bodies, player, null);
      people.syncBodies(bodies, player, new Set());
      for (const e of step(workerJobOptions(state), [guard], ctx)) {
        if (e.kind === 'repaired_cabinet') state = dispatch(state, { type: 'WORKER_REPAIR_CABINET', slotIndex: e.slot });
      }
      for (const w of workers.getAgents()) {
        if (w.mode === 'working') expect(gap(w, player)).toBeGreaterThan(PLAYER_CLEARANCE_M);
      }
    };
    const reporter = 'worker_1';
    expect(workers.startReport(reporter, guard)).toBe(true);
    let reports = queueReport([], reporter, 'default', { x: 0, z: 0 });
    let seconds = 0;
    for (; reports.length && seconds < 24; seconds += DT) {
      frame();
      const { pending, landed } = stepReports(reports, DT, (id) => gap(workers.getAgent(id)!, guard));
      reports = pending;
      for (const { npcId } of landed) workers.endReport(npcId);
    }
    expect(reports).toEqual([]);
    expect(seconds).toBeLessThan(20);
    expect(opened).toContain('closet_door');
    for (let i = 0; i < 60 / DT && state.cabinets.broken[1]; i++) frame();
    expect(state.cabinets.broken[1]).toBe(false);
    people.dispose();
    workers.dispose();
  }, LONG);

  it('paused workers hold nobody: no heading, no turn', async () => {
    const { workers, step } = await workerArcade();
    const w = workers.getAgents()[0];
    standAt(w, { x: -6, z: 16.6 });
    workers.startReport(w.id, { x: 4, z: 16.6 });
    step();
    expect(workers.getBodies()[0].heading).toEqual({ x: 1, z: 0 });
    expect(workers.getBodies(false)[0]).toEqual({ ...workers.getBodies()[0], heading: null });
    const at = { x: w.x, z: w.z };
    expect(workers.update(0, NO_JOBS)).toEqual([]);
    expect({ x: w.x, z: w.z }).toEqual(at);
    workers.dispose();
  }, LONG);

  it('dispose frees each shared geometry and material once', async () => {
    const { workers, scene } = await workerArcade();
    const freed = new Map<object, number>();
    let meshes = 0;
    let shared = 0;
    scene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      meshes++;
      for (const resource of [child.geometry, child.material] as THREE.BufferGeometry[]) {
        if (freed.has(resource)) { shared++; continue; }
        freed.set(resource, 0);
        resource.addEventListener('dispose', () => freed.set(resource, freed.get(resource)! + 1));
      }
    });
    expect(meshes).toBeGreaterThan(30);
    // The three workers' props are the same geometries and materials.
    expect(shared).toBeGreaterThan(20);
    workers.dispose();
    expect([...freed.values()].every((n) => n === 1)).toBe(true);
    expect(scene.children).toHaveLength(0);
    expect(workers.getAgents()).toHaveLength(0);
    expect(workers.getBodies()).toHaveLength(0);
    workers.dispose();
    expect([...freed.values()].every((n) => n === 1)).toBe(true);
  }, LONG);
});

it('bystanders asks customers first, then workers, and routes calls by id', () => {
  const stub = (seen: string | null) => ({
    findWitness: vi.fn(() => seen), hasWitness: vi.fn(() => seen !== null), turnToward: vi.fn(),
    getAgent: vi.fn((id: string) => ({ id, x: 1, z: 2, steer: { ox: 0.25, oz: 0 } })),
    startReport: vi.fn(() => true), endReport: vi.fn(), cancelReport: vi.fn(), reportWalkDone: vi.fn(() => true),
  });
  const eye = new THREE.Vector3();
  const world = {} as never;
  const make = (customer: string | null, worker: string | null) => {
    const customers = stub(customer);
    const workers = stub(worker);
    return { customers, workers,
      by: createBystanders(customers as unknown as NpcManager, workers as unknown as WorkerManager) };
  };
  const both = make('customer_3', 'worker_0');
  expect(both.by.findWitness(eye, world, 'customer_9')).toBe('customer_3');
  expect(both.customers.findWitness).toHaveBeenCalledWith(eye, world, 'customer_9');
  expect(both.workers.findWitness).not.toHaveBeenCalled();
  const dark = make(null, null);
  expect(dark.by.hasWitness(eye, world, 'customer_9', 3)).toBe(false);
  expect(dark.customers.findWitness).toHaveBeenCalledWith(eye, world, 'customer_9', undefined, 3);
  expect(dark.workers.findWitness).toHaveBeenCalledWith(eye, world, 'customer_9', 3);
  const second = make(null, 'worker_1');
  expect(second.by.findWitness(eye, world)).toBe('worker_1');
  expect(second.by.hasWitness(eye, world)).toBe(true);
  expect(make(null, null).by.hasWitness(eye, world)).toBe(false);

  for (const [id, asked, other] of [
    ['customer_1', both.customers, both.workers], ['worker_1', both.workers, both.customers],
  ] as const) {
    for (const mock of [asked, other]) for (const f of Object.values(mock)) f.mockClear();
    both.by.turnToward(id, eye);
    expect(both.by.startReport(id, { x: 5, z: 6 })).toBe(true);
    both.by.endReport(id);
    both.by.cancelReport(id);
    expect(both.by.reportWalkDone(id)).toBe(true);
    // A worker is where his body stands.
    expect(both.by.getAgent(id)).toMatchObject({ x: id === 'worker_1' ? 1.25 : 1, z: 2 });
    expect(asked.turnToward).toHaveBeenCalledWith(id, eye);
    expect(asked.startReport).toHaveBeenCalledWith(id, { x: 5, z: 6 });
    for (const name of ['endReport', 'cancelReport', 'reportWalkDone', 'getAgent'] as const) {
      expect(asked[name], name).toHaveBeenCalledWith(id);
    }
    for (const f of Object.values(other)) expect(f).not.toHaveBeenCalled();
  }

  // Before the workers are there.
  const alone = createBystanders(both.customers as unknown as NpcManager, null);
  both.customers.findWitness.mockReturnValue(null);
  expect(alone.findWitness(eye, world)).toBeNull();
  expect(alone.getAgent('worker_0')).toBeNull();
  expect(alone.startReport('worker_0', { x: 0, z: 0 })).toBe(false);
  expect(alone.reportWalkDone('worker_0')).toBe(false);
  expect(() => { alone.turnToward('worker_0', eye); alone.endReport('worker_0'); alone.cancelReport('worker_0'); }).not.toThrow();
});
