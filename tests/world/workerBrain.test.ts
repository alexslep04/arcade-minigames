import { describe, expect, it } from 'vitest';
import { TRASH_BIN_COUNT, VENDING_MACHINE_COUNT } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState, JobStatus, JobType, ShiftJob } from '../../src/sim/types';
import { BASE_WALK_SPEED_MPS } from '../../src/world/characterRig';
import { CrowdGrid, PLAYER_CLEARANCE_M, PLAYER_WAIT_GIVE_UP_S, StaticObstacleGrid, type CrowdContext, type XZ } from '../../src/world/crowd';
import { SPILL_SPOTS } from '../../src/world/jobSpots';
import {
  DOOR_REPLAN_SECONDS,
  REPAIR_REACH_M,
  ROUTE_RETRY_SECONDS,
  UNREACHABLE_RETRY_SECONDS,
  WORKER_HANDOFF_SECONDS,
  WORKER_LOOK_SECONDS,
  WORKER_REPORT_LINGER_SECONDS,
  WORKER_REST_SECONDS,
  WORKER_HURRY_SPEED_MPS,
  WORKER_WALK_SPEED_MPS,
  WORKER_WORK_SECONDS,
  WorkerBrain,
  pickWorkerJob,
  walkSpeed,
  workerBody,
  workerCount,
  workerJobOptions,
  type PriorityRepair,
  type WorkerAgent,
  type WorkerEvent,
  type WorkerJobOptions,
  type WorkerNav,
  type WorkerSite,
  type WorkerSites,
} from '../../src/world/workerBrain';
import workerBrainSource from '../../src/world/workerBrain.ts?raw';

const DT = 0.05;
/** One frame, with room for rounding. */
const FRAME = DT + 1e-6;

const site = (x: number, z: number, yaw = 0): WorkerSite => ({ x, z, yaw });
/** The rest seats are at the origin, one metre behind their approaches; everything else is east of them. */
const SITES: WorkerSites = {
  cabinets: Array.from({ length: 12 }, (_, i) => site(10, i, 1)),
  bins: Array.from({ length: 6 }, (_, i) => site(6, 20 + i, 2)),
  vending: Array.from({ length: 6 }, (_, i) => site(8, -20 - i, 3)),
  spills: Array.from({ length: 8 }, (_, i) => site(-10, i, 0)),
  fridge: site(3, -3, 0.5),
  disposal: site(3, 3, -0.5),
  restSeats: [0, 1, 2].map((z) => ({ seat: site(-1, z, 1.5), approach: { x: 0, z } })),
};
const NOTHING: WorkerJobOptions = { brokenSlots: [], bins: [], vending: [], spills: [] };
const only = (over: Partial<WorkerJobOptions>): WorkerJobOptions => ({ ...NOTHING, ...over });

function parkMiller(seed = 7) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
/** An rng that counts its draws and gives the listed values first, then 0. */
function counting(...values: number[]) {
  const rng = Object.assign(() => values[rng.draws++] ?? 0, { draws: 0 });
  return rng;
}

/** Straight lines over an open floor. `route` can be swapped; `plans` counts the calls. */
function openNav(over: Partial<WorkerNav> = {}) {
  const nav = {
    plans: 0,
    route(from: XZ, to: XZ): XZ[] | null {
      nav.plans++;
      return over.route ? over.route(from, to) : [{ x: to.x, z: to.z }];
    },
    doorAhead: over.doorAhead ?? (() => false),
    ...(over.clear ? { clear: over.clear } : {}),
  };
  return nav;
}

function crowdOf(over: Partial<CrowdContext> = {}): CrowdContext {
  return {
    grid: new CrowdGrid(), floor: new StaticObstacleGrid([]), player: null, chokepoints: [],
    waiting: new Set(), stepAside: new Map(), ghosts: new Set(), ...over,
  };
}

function brainOf(count: number, rng: () => number = parkMiller()): WorkerBrain {
  const brain = new WorkerBrain(rng);
  brain.reset(count, SITES);
  return brain;
}

/** Steps until `done`, and returns the seconds it took and the events on the way. */
function until(
  brain: WorkerBrain, options: WorkerJobOptions, done: () => boolean, nav: WorkerNav = openNav(), limit = 120,
): { seconds: number; events: WorkerEvent[] } {
  const events: WorkerEvent[] = [];
  let seconds = 0;
  while (!done()) {
    if (seconds > limit) throw new Error(`not done after ${limit} s`);
    events.push(...brain.step(DT, options, nav));
    seconds += DT;
  }
  return { seconds, events };
}
function run(brain: WorkerBrain, seconds: number, options: WorkerJobOptions, nav: WorkerNav = openNav(), crowd?: CrowdContext) {
  const events: WorkerEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) events.push(...brain.step(DT, options, nav, crowd));
  return events;
}

const gap = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const repairAt = (id: string, spot: WorkerSite, seconds = 30) => {
  const repair = { id, spot, seconds, done: 0, onDone: () => { repair.done++; } };
  return repair satisfies PriorityRepair;
};
const expectResting = (w: Readonly<WorkerAgent>) => {
  expect(w).toMatchObject({ mode: 'resting', seated: true, job: null, prop: null, priority: null });
  const { seat } = SITES.restSeats[w.seat!];
  expect({ x: w.x, z: w.z, yaw: w.yaw }).toEqual(seat);
};

describe('worker jobs', () => {
  it('the worker values match the plan', () => {
    expect(WORKER_WALK_SPEED_MPS).toBe(1.6);
    expect(WORKER_WALK_SPEED_MPS).toBe(BASE_WALK_SPEED_MPS);
    expect(WORKER_WORK_SECONDS).toEqual([5, 15]);
    expect(WORKER_REST_SECONDS).toEqual([15, 30]);
    expect([WORKER_HANDOFF_SECONDS, WORKER_REPORT_LINGER_SECONDS, WORKER_LOOK_SECONDS]).toEqual([2, 3, 2]);
  });

  it('workerCount: 2 in shifts 1–4, 3 from shift 5', () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(workerCount)).toEqual([2, 2, 2, 2, 3, 3, 3]);
  });

  it('workerJobOptions leaves out every open player job target', () => {
    const base = createInitialState(() => 0.5);
    const job = (type: JobType, target: number, status: JobStatus = 'open'): ShiftJob =>
      ({ id: `${type}_${target}`, type, target, status, progress: 0 });
    const state: GameState = {
      ...base,
      phase: 'shift',
      cabinets: { ...base.cabinets, broken: base.cabinets.broken.map((_, slot) => slot === 9 || slot === 12) },
      jobs: {
        ...base.jobs,
        list: [
          job('take_trash', 2), job('restock_vending', 4), job('clean_spill', 6), job('repair', 9),
          job('take_trash', 5, 'done'), job('refill_soap', 1),
        ],
      },
    };
    expect(workerJobOptions(state)).toEqual({
      brokenSlots: [12], bins: [0, 1, 3, 4, 5], vending: [0, 1, 2, 3, 5], spills: [0, 1, 2, 3, 4, 5, 7, 8],
    });
    const { bins, vending, spills } = workerJobOptions({ ...state, jobs: { ...state.jobs, list: [] } });
    expect([bins.length, vending.length, spills.length])
      .toEqual([TRASH_BIN_COUNT, VENDING_MACHINE_COUNT, SPILL_SPOTS.length]);
  });

  it('a breakdown always comes first; otherwise one draw for the kind and one for the target', () => {
    const odd = { bins: [0, 3], vending: [1], spills: [2, 5] };
    let rng = counting(0.99, 0.5);
    expect(pickWorkerJob(rng, { ...odd, brokenSlots: [7] }, SITES)).toEqual({
      kind: 'fix_cabinet', target: 7, legs: [{ site: SITES.cabinets[7], seconds: 10, prop: 'toolkit' }],
    });
    expect(rng.draws).toBe(2);
    rng = counting(0.99, 0.6, 0);
    expect(pickWorkerJob(rng, { ...odd, brokenSlots: [] }, SITES)).toMatchObject({ kind: 'mop_spill', target: 5 });
    expect(rng.draws).toBe(3);
    // Only the kinds with targets share the draw.
    rng = counting(0.5, 0, 0);
    expect(pickWorkerJob(rng, only({ bins: [3], spills: [2] }), SITES)).toMatchObject({ kind: 'mop_spill', target: 2 });
    rng = counting();
    expect(pickWorkerJob(rng, NOTHING, SITES)).toBeNull();
    expect(rng.draws).toBe(0);
  });

  it('a job\'s legs: the roll is on the main one, the handoffs take 2 s', () => {
    expect(pickWorkerJob(counting(0, 0, 1), only({ bins: [3] }), SITES)!.legs).toEqual([
      { site: SITES.bins[3], seconds: 15, prop: 'trash_bag' },
      { site: SITES.disposal, seconds: 2, prop: 'trash_bag' },
    ]);
    expect(pickWorkerJob(counting(0, 0, 0), only({ vending: [4] }), SITES)!.legs).toEqual([
      { site: SITES.fridge, seconds: 2, prop: null },
      { site: SITES.vending[4], seconds: 5, prop: 'crate' },
    ]);
    expect(pickWorkerJob(counting(0, 0, 0.5), only({ spills: [6] }), SITES)!.legs).toEqual([
      { site: SITES.spills[6], seconds: 10, prop: 'mop' },
    ]);
  });
});

describe('odd jobs and rest', () => {
  it('reset seats every worker, with one rest draw each and nothing carried over', () => {
    const rng = counting(0, 1);
    const brain = new WorkerBrain(rng);
    brain.reset(2, SITES);
    expect(rng.draws).toBe(2);
    expect(brain.getAgents().map((w) => [w.id, w.seat, w.timer])).toEqual([['worker_0', 0, 15], ['worker_1', 1, 30]]);
    brain.getAgents().forEach(expectResting);

    const repair = repairAt('panel', site(5, 0));
    brain.requestPriorityRepair(repair);
    brain.requestPriorityRepair(repairAt('other', site(5, 0)));
    brain.requestPriorityRepair(repairAt('third', site(5, 0)));
    run(brain, 1, NOTHING);
    const { steer } = brain.getAgents()[0];
    brain.reset(3, SITES);
    expect(brain.getAgents()).toHaveLength(3);
    brain.getAgents().forEach(expectResting);
    expect(brain.getAgents()[0].steer).not.toBe(steer);
    expect(['panel', 'other', 'third'].map((id) => brain.priorityRepairStatus(id))).toEqual([null, null, null]);
    run(brain, 60, NOTHING);
    expect(repair.done).toBe(0);
  });

  it('a fix takes its rolled seconds on site and emits repaired_cabinet once', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const options = only({ brokenSlots: [3] });
    brain.step(DT, options, openNav());
    expect(w).toMatchObject({ mode: 'walking', seated: false, seat: null, prop: 'toolkit' });
    const { seconds } = w.job!.legs[0];
    expect(seconds).toBeGreaterThanOrEqual(5);
    expect(seconds).toBeLessThanOrEqual(15);

    const walk = until(brain, options, () => w.mode === 'working');
    expect(walk.seconds).toBeCloseTo(gap({ x: 0, z: 0 }, SITES.cabinets[3]) / 1.6, 0);
    expect(walk.events).toEqual([]);
    expect({ x: w.x, z: w.z, yaw: w.yaw }).toEqual(SITES.cabinets[3]);

    const work = until(brain, options, () => w.mode !== 'working');
    expect(Math.abs(work.seconds - seconds)).toBeLessThanOrEqual(FRAME);
    expect(work.events).toEqual([{ kind: 'repaired_cabinet', slot: 3, workerId: 'worker_0' }]);
    expect(w).toMatchObject({ job: null, prop: null });
    // The sim has mended it by the next frame.
    expect(until(brain, NOTHING, () => w.mode === 'resting').events).toEqual([]);
    expectResting(w);
  });

  it('two workers never share a target', () => {
    const brain = brainOf(3);
    const options = only({ bins: [0, 1], vending: [2], spills: [3] });
    const picked = new Set<string>();
    for (let t = 0; t < 600; t += DT) {
      brain.step(DT, options, openNav());
      const targets = brain.getAgents().filter((w) => w.job).map((w) => `${w.job!.kind}:${w.job!.target}`);
      expect(new Set(targets).size).toBe(targets.length);
      targets.forEach((target) => picked.add(target));
    }
    expect(picked.size).toBe(4);
  });

  it('one breakdown sends one worker, and is not taken again on the frame it is fixed', () => {
    const brain = brainOf(2);
    let broken = [4];
    const events: WorkerEvent[] = [];
    for (let t = 0; t < 60; t += DT) {
      const step = brain.step(DT, only({ brokenSlots: broken }), openNav());
      if (step.length) broken = [];
      events.push(...step);
      expect(brain.getAgents().filter((w) => w.job).length).toBeLessThanOrEqual(step.length ? 0 : 1);
    }
    expect(events).toHaveLength(1);
  });

  it('a bin run carries the bag to the disposal; a restock takes a crate from the fridge', () => {
    for (const { options, stops } of [
      { options: only({ bins: [1] }), stops: [[SITES.bins[1], 'trash_bag'], [SITES.disposal, 'trash_bag']] as const },
      { options: only({ vending: [2] }), stops: [[SITES.fridge, null], [SITES.vending[2], 'crate']] as const },
    ]) {
      const brain = brainOf(1);
      const [w] = brain.getAgents();
      until(brain, options, () => w.job !== null);
      const legs = w.job!.legs;
      stops.forEach(([stop, prop], leg) => {
        expect(w).toMatchObject({ mode: 'walking', leg, prop });
        until(brain, options, () => w.mode === 'working');
        expect(w).toMatchObject({ ...stop, leg, prop });
        const { seconds, events } = until(brain, options, () => w.mode !== 'working');
        expect(Math.abs(seconds - legs[leg].seconds)).toBeLessThanOrEqual(FRAME);
        expect(events).toEqual([]);
      });
      expect(legs.map((l) => l.seconds)).toContain(WORKER_HANDOFF_SECONDS);
      expect(w).toMatchObject({ job: null, prop: null, mode: 'walking' });
    }
  });

  it('workers rest 15–30 s between jobs, and a new breakdown ends a rest at once', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const options = only({ spills: [0, 1] });
    const rests: number[] = [];
    for (let i = 0; i < 8; i++) {
      until(brain, options, () => w.seated);
      rests.push(until(brain, options, () => !w.seated).seconds);
    }
    for (const rest of rests) {
      expect(rest).toBeGreaterThanOrEqual(15 - FRAME);
      expect(rest).toBeLessThanOrEqual(30 + FRAME);
    }
    expect(Math.max(...rests) - Math.min(...rests)).toBeGreaterThan(2);

    until(brain, options, () => w.seated);
    run(brain, 1, options);
    expectResting(w);
    brain.step(DT, only({ spills: [0, 1], brokenSlots: [5] }), openNav());
    expect(w).toMatchObject({ mode: 'walking', job: { kind: 'fix_cabinet', target: 5 } });
  });

  it('a breakdown turns back a worker on the way to his rest, but not one on a job', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const spills = only({ spills: [0] });
    const broken = only({ spills: [0], brokenSlots: [5] });
    until(brain, spills, () => w.mode === 'working');
    run(brain, 1, broken);
    expect(w.job!.kind).toBe('mop_spill');
    until(brain, spills, () => w.job === null);
    brain.step(DT, broken, openNav());
    expect(w.job!.kind).toBe('fix_cabinet');
  });

  it('a fix whose cabinet works again is dropped with no event', () => {
    for (const mode of ['walking', 'working'] as const) {
      const brain = brainOf(1);
      const [w] = brain.getAgents();
      const options = only({ brokenSlots: [3] });
      until(brain, options, () => w.mode === mode);
      expect(until(brain, NOTHING, () => w.seated).events).toEqual([]);
      expectResting(w);
    }
  });

  it('takes the lowest free seat, never one that is taken', () => {
    const brain = brainOf(3);
    until(brain, only({ brokenSlots: [1, 2, 3] }), () => brain.getAgents().every((w) => w.job !== null));
    until(brain, NOTHING, () => brain.getAgents().every((w) => w.seated));
    expect(brain.getAgents().map((w) => w.seat).sort()).toEqual([0, 1, 2]);
    // Two get up. The first to go back takes the lower of their seats.
    const [w0, , w2] = brain.getAgents();
    brain.requestPriorityRepair(repairAt('panel', site(0, 2), 1));
    brain.step(DT, NOTHING, openNav());
    brain.startReport(w0.priority ? w2.id : w0.id, { x: 5, z: 5 });
    const free = [0, 1, 2].filter((i) => !brain.getAgents().some((w) => w.seat === i));
    expect(free).toHaveLength(2);
    brain.cancelPriorityRepair('panel');
    expect(brain.getAgents().map((w) => w.seat)).toContain(Math.min(...free));
  });

  it('standing up starts at the approach, with fresh steering, and sitting down does too', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const seatSteer = w.steer;
    const from: XZ[] = [];
    const nav = openNav({ route: (a, b) => { from.push({ ...a }); return [b]; } });
    brain.step(0.001, only({ brokenSlots: [0] }), nav);
    expect(from[0]).toEqual(SITES.restSeats[0].approach);
    expect(gap(w, SITES.restSeats[0].approach)).toBeLessThan(0.01);
    expect(w.steer).not.toBe(seatSteer);
    const { steer } = w;
    until(brain, NOTHING, () => w.seated, nav);
    expect(w.steer).not.toBe(steer);
    expect(w.steer).toMatchObject({ ox: 0, oz: 0, legFrom: { x: w.x, z: w.z } });
  });

  it('workers walk at 1.6 m/s and never faster', () => {
    const brain = brainOf(3);
    const corner = openNav({ route: (a, b) => [{ x: a.x, z: b.z }, { x: b.x, z: b.z }] });
    let most = 0;
    let before = brain.getAgents().map((w) => ({ x: w.x, z: w.z, mode: w.mode }));
    for (let t = 0; t < 200; t += DT) {
      brain.step(DT, only({ bins: [0, 1, 2], vending: [3], brokenSlots: [2] }), corner);
      const now = brain.getAgents().map((w) => ({ x: w.x, z: w.z, mode: w.mode }));
      now.forEach((w, i) => {
        // Taking or leaving a seat is a snap, not a walk.
        if (w.mode === 'walking' && before[i].mode === 'walking') most = Math.max(most, gap(w, before[i]) / DT);
      });
      before = now;
    }
    expect(most).toBeCloseTo(1.6, 6);
  });
});

describe('priority repairs', () => {
  it('a priority repair interrupts a resting worker and the nearest one goes', () => {
    const brain = brainOf(2);
    const [w0, w1] = brain.getAgents();
    const repair = repairAt('panel', site(0, 6, 0.7));
    // The walls make worker 0's way 20 m and worker 1's 5 m.
    const nav = openNav({
      route: (a, b) => (a.x === 0 && a.z === 0 ? [{ x: 7, z: 0 }, { x: 7, z: 6 }, b] : [b]),
    });
    brain.requestPriorityRepair(repair);
    expect(brain.priorityRepairStatus('panel')).toBe('queued');
    brain.step(DT, NOTHING, nav);
    expect(w1).toMatchObject({ mode: 'walking', prop: 'toolkit', seated: false, seat: null, priority: { id: 'panel' } });
    expectResting(w0);
    expect(brain.priorityRepairStatus('panel')).toBe('walking');
    const walk = until(brain, NOTHING, () => w1.mode === 'working', nav);
    expect(walk.seconds).toBeCloseTo(5 / 1.6, 0);
    expect(w1.yaw).toBe(0.7);
    expect(brain.priorityRepairStatus('panel')).toBe('working');
    const work = until(brain, NOTHING, () => w1.mode !== 'working', nav);
    expect(Math.abs(work.seconds - 30)).toBeLessThanOrEqual(FRAME);
    expect(work.events).toEqual([{ kind: 'priority_done', id: 'panel', workerId: 'worker_1' }]);
    expect(repair.done).toBe(1);
    expect(brain.priorityRepairStatus('panel')).toBeNull();
    until(brain, NOTHING, () => w1.seated, nav);
    expectResting(w1);
    expect(run(brain, 60, NOTHING, nav)).toEqual([]);
    expect(repair.done).toBe(1);
  });

  it('interrupts an odd job, whose target is free again', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const options = only({ spills: [4] });
    until(brain, options, () => w.mode === 'working');
    brain.requestPriorityRepair(repairAt('panel', site(5, 0), 1));
    brain.step(DT, options, openNav());
    expect(w.job).toMatchObject({ kind: 'priority', legs: [{ prop: 'toolkit', seconds: 1 }] });
    until(brain, options, () => w.priority === null);
    until(brain, options, () => w.job?.kind === 'mop_spill');
  });

  it('equally near workers: the lower id goes', () => {
    const brain = brainOf(2);
    brain.requestPriorityRepair(repairAt('panel', site(5, 0.5)));
    brain.step(DT, NOTHING, openNav());
    expect(brain.getAgents().map((w) => w.priority?.id ?? null)).toEqual(['panel', null]);
  });

  it('a second request waits for a free worker; cancel drops it', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const [a, b, c] = ['a', 'b', 'c'].map((id) => repairAt(id, site(5, 0), 2));
    for (const repair of [a, b, c]) brain.requestPriorityRepair(repair);
    const nav = openNav();
    run(brain, 1, NOTHING, nav);
    expect(nav.plans).toBe(1); // nobody is free for b, so nothing is planned
    expect(['a', 'b', 'c'].map((id) => brain.priorityRepairStatus(id))).toEqual(['walking', 'queued', 'queued']);
    brain.cancelPriorityRepair('b');
    expect(brain.priorityRepairStatus('b')).toBeNull();
    const { events } = until(brain, NOTHING, () => c.done > 0);
    expect(events.map((e) => (e.kind === 'priority_done' ? e.id : e.kind))).toEqual(['a', 'c']);
    expect([a.done, b.done]).toEqual([1, 0]);

    // Cancelling the one under way sends its worker to rest.
    const d = repairAt('d', site(5, 0), 2);
    brain.requestPriorityRepair(d);
    until(brain, NOTHING, () => brain.priorityRepairStatus('d') === 'working');
    brain.cancelPriorityRepair('d');
    expect(brain.priorityRepairStatus('d')).toBeNull();
    expect(w).toMatchObject({ mode: 'walking', priority: null, job: null, prop: null });
    expect(until(brain, NOTHING, () => w.seated).events).toEqual([]);
    expect(d.done).toBe(0);
  });

  it('onDone may ask for the next repair, or reset the workers', () => {
    const brain = brainOf(1);
    const next = repairAt('next', site(5, 0), 1);
    brain.requestPriorityRepair({ ...repairAt('first', site(5, 0), 1), onDone: () => brain.requestPriorityRepair(next) });
    until(brain, NOTHING, () => next.done === 1);
    brain.requestPriorityRepair({ ...repairAt('last', site(5, 0), 1), onDone: () => brain.reset(2, SITES) });
    until(brain, NOTHING, () => brain.getAgents().length === 2);
    brain.getAgents().forEach(expectResting);
  });

  it('of two repairs finished in one step, the first onDone can reset or cancel the second', () => {
    for (const stop of ['reset', 'cancel', 'nothing'] as const) {
      const brain = brainOf(2);
      const second = repairAt('second', site(5, 1), 1);
      brain.requestPriorityRepair({
        ...repairAt('first', site(5, 0), 1),
        onDone: () => {
          if (stop === 'reset') brain.reset(2, SITES);
          if (stop === 'cancel') brain.cancelPriorityRepair('second');
        },
      });
      brain.requestPriorityRepair(second);
      const events = run(brain, 10, NOTHING).map((e) => (e.kind === 'priority_done' ? e.id : e.kind));
      expect(second.done, stop).toBe(stop === 'nothing' ? 1 : 0);
      expect(events, stop).toEqual(stop === 'nothing' ? ['first', 'second'] : ['first']);
    }
  });

  it('an onDone that always asks for another repair ends the step', () => {
    const brain = brainOf(1);
    let done = 0;
    const again = (): void => brain.requestPriorityRepair({
      id: 'again', spot: site(0, 0), seconds: 0, onDone: () => { done++; again(); },
    });
    again();
    for (let i = 0; i < 100; i++) {
      const before = done;
      brain.step(DT, NOTHING, openNav());
      expect(done - before).toBeLessThanOrEqual(1);
    }
    expect(done).toBeGreaterThan(1);
  });

  it('a request nobody can reach stays queued, is planned rarely, and holds up no other', () => {
    const brain = brainOf(3);
    const walled = site(50, 0);
    let open = false;
    const nav = openNav({ route: (_, to) => (to.x === 50 && !open ? null : [to]) });
    brain.requestPriorityRepair(repairAt('walled', walled));
    brain.requestPriorityRepair(repairAt('panel', site(5, 0)));
    brain.step(DT, NOTHING, nav);
    expect(['walled', 'panel'].map((id) => brain.priorityRepairStatus(id))).toEqual(['queued', 'walking']);
    nav.plans = 0;
    run(brain, 10, NOTHING, nav);
    expect(nav.plans).toBeLessThanOrEqual(3 * Math.ceil(10 / ROUTE_RETRY_SECONDS));
    expect(brain.priorityRepairStatus('walled')).toBe('queued');
    open = true;
    run(brain, ROUTE_RETRY_SECONDS + DT, NOTHING, nav);
    expect(brain.priorityRepairStatus('walled')).toBe('walking');
  });
});

describe('reports and looks', () => {
  it('a worker on a priority repair refuses to report', () => {
    const brain = brainOf(1);
    brain.requestPriorityRepair(repairAt('panel', site(5, 0)));
    brain.step(DT, NOTHING, openNav());
    expect(brain.startReport('worker_0', { x: 9, z: 9 })).toBe(false);
    expect(brain.startReport('nobody', { x: 9, z: 9 })).toBe(false);
    expect(brain.getAgents()[0]).toMatchObject({ mode: 'walking', priority: { id: 'panel' } });
  });

  it('a reporter walks at customer speed, lingers 3 s and rests; the odd job is dropped', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const options = only({ spills: [0], brokenSlots: [] });
    until(brain, options, () => w.mode === 'working');
    const from = { x: w.x, z: w.z };
    const guard = { x: 6, z: 0 };
    expect(brain.startReport(w.id, guard)).toBe(true);
    expect(w).toMatchObject({ mode: 'reporting', job: null, prop: null });
    expect(brain.reportWalkDone(w.id)).toBe(false);
    const { seconds } = until(brain, options, () => brain.reportWalkDone(w.id));
    expect(seconds).toBeCloseTo(gap(from, guard) / 1.6, 0);
    expect(gap(w, guard)).toBeLessThan(1e-6);
    // He waits there, whatever breaks or needs a repair.
    brain.requestPriorityRepair(repairAt('panel', site(5, 0)));
    run(brain, 5, only({ brokenSlots: [1] }));
    expect(w.mode).toBe('reporting');
    brain.cancelPriorityRepair('panel');

    brain.endReport(w.id);
    expect(w.mode).toBe('watching');
    expect(brain.reportWalkDone(w.id)).toBe(false);
    const linger = until(brain, NOTHING, () => w.mode !== 'watching').seconds;
    expect(Math.abs(linger - 3)).toBeLessThanOrEqual(FRAME);
    until(brain, NOTHING, () => w.seated);
    expectResting(w);
  });

  it('a reporter who has arrived is sent on to where the guard is now', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    brain.startReport(w.id, { x: 6, z: 0 });
    until(brain, NOTHING, () => brain.reportWalkDone(w.id));
    expect(brain.startReport(w.id, { x: 6, z: 8 })).toBe(true);
    expect(w.mode).toBe('reporting');
    expect(brain.reportWalkDone(w.id)).toBe(false);
    const { seconds } = until(brain, NOTHING, () => brain.reportWalkDone(w.id));
    expect(seconds).toBeCloseTo(8 / 1.6, 0);
    expect(gap(w, { x: 6, z: 8 })).toBeLessThan(1e-6);
  });

  it('a reporter sent elsewhere mid-walk turns there from where he is, and keeps his turn at a doorway', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    brain.startReport(w.id, { x: 6, z: 0 });
    run(brain, 1, NOTHING);
    const { x, z } = w;
    expect(brain.startReport(w.id, { x, z: 8 })).toBe(true);
    expect(w).toMatchObject({ mode: 'reporting', x, z });
    expect(workerBody(w).heading).not.toBeNull();
    expect(brain.reportWalkDone(w.id)).toBe(false);
    until(brain, NOTHING, () => brain.reportWalkDone(w.id));
    expect(gap(w, { x, z: 8 })).toBeLessThan(1e-6);
    expect(w.x).toBeCloseTo(x, 9);
  });

  it('sending a reporter elsewhere every frame, with no way there, does not plan every frame', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const nav = openNav({ route: () => null });
    for (let i = 0; i < 100; i++) {
      brain.startReport(w.id, { x: 6, z: i });
      brain.step(DT, NOTHING, nav);
    }
    expect(nav.plans).toBeLessThanOrEqual(6);
    expect(workerBody(w).heading).toBeNull();
  });

  it('a cancelled report goes straight to rest; ending or cancelling none does nothing', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    brain.endReport(w.id);
    brain.cancelReport(w.id);
    expectResting(w);
    brain.startReport(w.id, { x: 6, z: 0 });
    expect(w).toMatchObject({ x: 0, z: 0, seated: false, seat: null });
    run(brain, 2, NOTHING);
    brain.cancelReport(w.id);
    expect(w.mode).toBe('walking');
    until(brain, NOTHING, () => w.seated);
    expectResting(w);
  });

  it('turnToward holds 2 s, then the job resumes', () => {
    for (const mode of ['walking', 'working'] as const) {
      const brain = brainOf(1);
      const [w] = brain.getAgents();
      const options = only({ brokenSlots: [3] });
      until(brain, options, () => w.mode === mode);
      run(brain, 1, options);
      const { x, z, timer, yaw } = w;
      brain.turnToward(w.id, { x: x - 3, z });
      expect(w).toMatchObject({ mode: 'watching', x, z, job: { kind: 'fix_cabinet' }, prop: 'toolkit' });
      expect(w.yaw).toBeCloseTo(-Math.PI / 2, 9);
      // A second look doesn't forget the job.
      run(brain, 1, options);
      brain.turnToward(w.id, { x: x - 3, z });
      const { seconds } = until(brain, options, () => w.mode !== 'watching');
      expect(Math.abs(seconds - 2)).toBeLessThanOrEqual(FRAME);
      expect(w).toMatchObject({ mode, x, z });
      if (mode === 'working') expect(w).toMatchObject({ timer, yaw });
      expect(until(brain, options, () => w.job === null).events).toHaveLength(1);
    }
  });

  it('a resting worker looks round from his seat and rests on; reporters and priority repairs ignore it', () => {
    const brain = brainOf(2);
    const [w0, w1] = brain.getAgents();
    const { timer } = w0;
    brain.turnToward(w0.id, { x: 5, z: 0 });
    expect(w0).toMatchObject({ mode: 'watching', seated: true, seat: 0 });
    until(brain, NOTHING, () => w0.mode !== 'watching');
    expect(w0.timer).toBe(timer);
    expectResting(w0);

    brain.startReport(w0.id, { x: 6, z: 0 });
    brain.requestPriorityRepair(repairAt('panel', site(5, 9)));
    run(brain, 1, NOTHING);
    brain.turnToward(w0.id, { x: -50, z: 0 });
    brain.turnToward(w1.id, { x: -50, z: 0 });
    expect([w0.mode, w1.mode]).toEqual(['reporting', 'walking']);
  });
});

describe('never stuck', () => {
  it('a job nobody can walk to is left alone for a while, and he takes another', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const nav = openNav({ route: (_, to) => (to.x === 10 ? null : [to]) });
    const broken = only({ brokenSlots: [3] });
    run(brain, 10, broken, nav);
    expectResting(w);
    expect(nav.plans).toBeLessThanOrEqual(Math.ceil(10 / UNREACHABLE_RETRY_SECONDS) + 1);
    // The unreachable breakdown doesn't keep him from the odd jobs.
    until(brain, only({ brokenSlots: [3], spills: [0] }), () => w.job?.kind === 'mop_spill', nav);
  });

  it('with no way on to the next leg, he drops the job and rests', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const nav = openNav({ route: (_, to) => (to.x === SITES.disposal.x && to.z === SITES.disposal.z ? null : [to]) });
    const options = only({ bins: [0] });
    until(brain, options, () => w.mode === 'working', nav);
    until(brain, NOTHING, () => w.job === null, nav);
    until(brain, NOTHING, () => w.seated, nav);
    expectResting(w);
  });

  it('with no way back to his seat, he rests where he stands and works again', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    let sealed = true;
    const nav = openNav({ route: (_, to) => (to.x === 0 && sealed ? null : [to]) });
    const options = only({ spills: [0] });
    until(brain, options, () => w.mode === 'working', nav);
    until(brain, NOTHING, () => w.mode === 'resting', nav);
    expect(w).toMatchObject({ seated: false, seat: null, x: -10, z: 0 });
    expect(workerBody(w)).toMatchObject({ fixed: false, heading: null }); // he can be moved out of the way
    nav.plans = 0;
    run(brain, 10, NOTHING, nav);
    expect(nav.plans).toBe(0);
    until(brain, options, () => w.job !== null, nav);
    until(brain, NOTHING, () => w.mode === 'resting', nav);
    sealed = false;
    until(brain, NOTHING, () => w.seated, nav);
    expectResting(w);
  });

  it('a reporter with no way there keeps trying, not every frame, and can be let go', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    let sealed = true;
    const nav = openNav({ route: (_, to) => (to.x === 6 && sealed ? null : [to]) });
    brain.startReport(w.id, { x: 6, z: 0 });
    run(brain, 5, NOTHING, nav);
    expect(nav.plans).toBeGreaterThan(1);
    expect(nav.plans).toBeLessThanOrEqual(7);
    // He may be sent elsewhere while he waits.
    expect(brain.reportWalkDone(w.id)).toBe(true);
    sealed = false;
    run(brain, 1, NOTHING, nav);
    expect(brain.reportWalkDone(w.id)).toBe(false);
    until(brain, NOTHING, () => brain.reportWalkDone(w.id), nav);
  });

  it('a worker waits while a door ahead opens, then walks on', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    let shut = true;
    const nav = openNav({ doorAhead: (from) => shut && from.x >= 2 });
    const options = only({ brokenSlots: [0] });
    until(brain, options, () => w.x >= 2, nav);
    const { x } = w;
    run(brain, 1, options, nav);
    expect(w.x).toBe(x);
    expect(workerBody(w).heading!.x).toBeCloseTo(1, 9); // keeps his turn at the doorway
    shut = false;
    until(brain, options, () => w.mode === 'working', nav);
    expect(nav.plans).toBe(1);
  });

  it('a door that never opens: he plans again, then gives the job up and ends at rest', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const nav = openNav({ doorAhead: (from, to) => from.x >= 2 && to.x >= 2 });
    const options = only({ brokenSlots: [0] });
    until(brain, options, () => w.x >= 2, nav);
    run(brain, DOOR_REPLAN_SECONDS + DT, options, nav);
    expect(nav.plans).toBe(2);
    expect(w.job).not.toBeNull();
    until(brain, options, () => w.job === null, nav, DOOR_REPLAN_SECONDS + DT);
    until(brain, options, () => w.seated, nav);
    expectResting(w);
  });

  it('two slow doors on one walk don\'t cost him the job', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const slow = DOOR_REPLAN_SECONDS + 1;
    const waited = { 2: 0, 7: 0 };
    const nav = openNav({
      doorAhead: (from) => ([2, 7] as const).some((x) => from.x >= x && from.x < x + 0.1 && (waited[x] += DT) < slow),
    });
    const options = only({ brokenSlots: [0] });
    const { events } = until(brain, options, () => w.job !== null && w.mode === 'working', nav);
    expect(events).toEqual([]);
    expect(Math.min(waited[2], waited[7])).toBeGreaterThanOrEqual(slow);
    expect(nav.plans).toBe(3);
  });

  it('a stuck door ends in giving up, even when the new plan first leads him away from it', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    // Every new plan from the door goes 4 m back, then to the same door.
    const nav = openNav({
      route: (from, to) => (from.x >= 2 && to.x === 10 ? [{ x: -2, z: 0 }, to] : [to]),
      doorAhead: (from, to) => from.x >= 2 && to.x >= 2,
    });
    const options = only({ brokenSlots: [0] });
    until(brain, options, () => w.job !== null, nav);
    until(brain, options, () => w.job === null, nav, 20);
  });

  it('a priority repair behind a door that never opens goes back in the queue', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    let stuck = true;
    const nav = openNav({ doorAhead: (from, to) => stuck && from.x >= 2 && to.x >= 2 });
    const repair = repairAt('panel', site(5, 0), 1);
    brain.requestPriorityRepair(repair);
    until(brain, NOTHING, () => brain.priorityRepairStatus('panel') === 'walking', nav);
    until(brain, NOTHING, () => brain.priorityRepairStatus('panel') === 'queued', nav);
    expect(w.priority).toBeNull();
    stuck = false;
    until(brain, NOTHING, () => repair.done === 1, nav);
  });
});

describe('in the crowd', () => {
  it('held by the player he waits for as long as it takes, facing his way, and keeps his route', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const options = only({ brokenSlots: [0] });
    const nav = openNav();
    until(brain, options, () => w.x >= 4, nav);
    const { x, z } = w;
    const crowd = crowdOf({ player: { x: x + 0.6, z } });
    run(brain, 20, options, nav, crowd);
    expect({ x: w.x, z: w.z }).toEqual({ x, z });
    expect(nav.plans).toBe(1);
    expect(workerBody(w)).toMatchObject({ id: 'worker_0', kind: 'worker', fixed: false, pursuing: false });
    expect(workerBody(w).heading!.x).toBeCloseTo(1, 9);
    run(brain, 1, options, nav, crowdOf());
    expect(w.x).toBeGreaterThan(x + 1);
  });

  describe('on a priority repair, which must end (V4F)', () => {
    /** The worker 4 m along his way to a panel on the wall x = 10.8, with these ways round the player. */
    const onTheWay = (round: (to: XZ, player: XZ) => XZ[] | null) => {
      const brain = brainOf(1);
      const [w] = brain.getAgents();
      const repair = Object.assign(repairAt('power', site(10, 0, Math.PI / 2), 5), { at: { x: 10.8, z: 0 } });
      const asked: { from: XZ; to: XZ; player: XZ }[] = [];
      const nav = openNav();
      const withRound: WorkerNav = { ...nav, route: (from, to, player) => {
        if (!player) return nav.route(from, to);
        asked.push({ from: { x: from.x, z: from.z }, to, player });
        return round(to, player);
      } };
      brain.requestPriorityRepair(repair);
      until(brain, NOTHING, () => w.x >= 4, withRound);
      const step = (seconds: number, player: XZ | null) => run(brain, seconds, NOTHING, withRound, crowdOf({ player }));
      return { brain, w, repair, asked, step };
    };

    it('held on the way for 3 s he takes the way round the player, once', () => {
      const { w, asked, step, repair } = onTheWay((to) => [{ x: 4.5, z: 2 }, { x: to.x, z: to.z }]);
      const { x } = w;
      const player = { x: x + 0.6, z: 0 };
      step(PLAYER_WAIT_GIVE_UP_S - 0.1, player);
      expect(asked).toEqual([]);
      step(0.15, player);
      expect(asked).toEqual([{ from: { x, z: 0 }, to: { x: 10, z: 0 }, player }]);
      expect(w.path[0]).toEqual({ x: 4.5, z: 2 });
      step(8, player);
      expect(repair.done).toBe(0);
      expect(w).toMatchObject({ mode: 'working', x: 10, z: 0 });
      step(5, player);
      expect([repair.done, asked.length]).toEqual([1, 1]);
    });

    it('with no way round, or held again, he walks on past the player', () => {
      const { w, asked, step } = onTheWay(() => null);
      const player = { x: w.x + 0.6, z: 0 };
      step(PLAYER_WAIT_GIVE_UP_S + 1, player);
      expect(w.x).toBeGreaterThan(player.x);
      expect(asked).toHaveLength(1);

      const again = onTheWay((to) => [{ x: to.x, z: to.z }]); // no real way round
      const { x } = again.w;
      again.step(2 * PLAYER_WAIT_GIVE_UP_S - 0.1, { x: x + 0.6, z: 0 });
      expect(again.w.x).toBe(x);
      again.step(1, { x: x + 0.6, z: 0 });
      expect(again.w.x).toBeGreaterThan(x);
      expect(again.asked).toHaveLength(1);
    });

    it('a way round is one of at most 10 m more; for any longer one he walks on past the player', () => {
      for (const [extra, taken] of [[9, true], [12, false]] as const) {
        const { w, asked, step } = onTheWay((to) => [{ x: 4, z: extra / 2 }, { x: to.x, z: extra / 2 }, { x: to.x, z: to.z }]);
        const player = { x: w.x + 0.6, z: 0 };
        step(PLAYER_WAIT_GIVE_UP_S + 1.5, player);
        expect(asked).toHaveLength(1);
        expect(w.z > 1, `${extra} m more`).toBe(taken);
        expect(w.x > player.x + 0.5, `${extra} m more`).toBe(!taken);
      }
    });

    it('while his repair is urgent he hurries at 3.2 m/s, and works no faster', () => {
      expect(WORKER_HURRY_SPEED_MPS).toBe(3.2);
      const brain = brainOf(1);
      const [w] = brain.getAgents();
      let urgent = false;
      const repair = Object.assign(repairAt('power', site(10, 0), 5), { urgent: () => urgent });
      brain.requestPriorityRepair(repair);
      until(brain, NOTHING, () => w.x >= 2);
      const covered = (seconds: number) => { const { x } = w; run(brain, seconds, NOTHING); return w.x - x; };
      expect(covered(0.5)).toBeCloseTo(0.8, 6);
      urgent = true;
      expect([covered(0.5), walkSpeed(w)]).toEqual([expect.closeTo(1.6, 6), 3.2]);
      urgent = false;
      expect([covered(0.5), walkSpeed(w)]).toEqual([expect.closeTo(0.8, 6), 1.6]);
      urgent = true;
      until(brain, NOTHING, () => w.mode === 'working');
      run(brain, 4.9, NOTHING);
      expect(repair.done).toBe(0);
      run(brain, 0.2, NOTHING);
      expect(repair.done).toBe(1);
      // On his way back to rest he takes his time.
      expect(walkSpeed(w)).toBe(1.6);
    });

    it('kept from his stand for 3 s he works from the nearest clear spot within reach, facing the repair', () => {
      const { w, asked, step, repair } = onTheWay((to) => [{ x: 9.2, z: to.z }, { x: to.x, z: to.z }]);
      const player = { x: 10, z: 0 };
      step(3.6, player); // he comes up to them
      expect(w.x).toBeCloseTo(10 - PLAYER_CLEARANCE_M, 0);
      const waited = { x: w.x, z: w.z };
      step(PLAYER_WAIT_GIVE_UP_S - 0.5, player);
      expect({ x: w.x, z: w.z }).toEqual(waited);
      step(3, player);
      expect(w.mode).toBe('working');
      expect(asked).toHaveLength(1);
      expect(gap(w, player)).toBeGreaterThanOrEqual(PLAYER_CLEARANCE_M);
      expect(gap(w, repair.at)).toBeLessThanOrEqual(REPAIR_REACH_M + 1e-9);
      expect(w.yaw).toBeCloseTo(Math.atan2(repair.at.x - w.x, repair.at.z - w.z), 9);
      step(5, player);
      expect(repair.done).toBe(1);
    });

    it('with no such spot to walk to, he works at the stand with the player on it', () => {
      const { w, step, repair } = onTheWay(() => null);
      step(10, { x: 10, z: 0 });
      expect(w).toMatchObject({ mode: 'working', x: 10, z: 0 });
      step(5, { x: 10, z: 0 });
      expect(repair.done).toBe(1);
    });

    it('short holds add up, so a player who steps in and out only delays him', () => {
      const { w, asked, step } = onTheWay(() => null);
      for (let i = 0; i < 7; i++) {
        step(0.5, { x: w.x + 0.6, z: 0 });
        step(0.05, null);
      }
      expect(asked).toHaveLength(1);
      const { x } = w;
      step(1, { x: x + 0.6, z: 0 });
      expect(w.x).toBeGreaterThan(x + 1);
    });
  });

  it('waits his turn at a doorway with his heading kept', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const options = only({ brokenSlots: [0] });
    run(brain, 1, options);
    const { x } = w;
    run(brain, 2, options, openNav(), crowdOf({ waiting: new Set(['worker_0']) }));
    expect(w.x).toBe(x);
    expect(workerBody(w).heading).not.toBeNull();
  });

  it('never works where the player stands, even one who no longer collides with him', () => {
    const brain = brainOf(1);
    const w = brain.getAgents()[0];
    const { x, z } = SITES.cabinets[4];
    const options = only({ brokenSlots: [4] });
    // The player is in a game beside the stand. The crowd has switched the worker's capsule off.
    const crowd = crowdOf({ player: { x, z: z + 0.35 }, ghosts: new Set([w.id]) });
    let closest = Infinity;
    for (let i = 0; i < 40 / DT; i++) {
      expect(brain.step(DT, options, openNav(), crowd)).toEqual([]);
      const body = workerBody(w);
      closest = Math.min(closest, Math.hypot(body.x - x, body.z - z - 0.35));
    }
    expect(w).toMatchObject({ mode: 'walking', job: { kind: 'fix_cabinet', target: 4 } });
    expect(closest).toBeGreaterThan(PLAYER_CLEARANCE_M - WORKER_WALK_SPEED_MPS * DT - 1e-6);
    // The player leaves, and he gets on with it.
    const events = run(brain, 20, options, openNav(), crowdOf());
    expect(events.filter((e) => e.kind === 'repaired_cabinet').length).toBeGreaterThan(0);
  });

  it('is fixed when seated or working, and his body stands where the crowd has moved it', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    expect(workerBody(w)).toMatchObject({ x: w.x, z: w.z, fixed: true, heading: null });
    const options = only({ brokenSlots: [0] });
    brain.step(DT, options, openNav());
    // Told to step aside, he stops and shuffles over; his route stays where it is.
    const { x, z } = w;
    brain.step(DT, options, openNav(), crowdOf({ stepAside: new Map([['worker_0', { x: 0, z: 1 }]]) }));
    run(brain, 1, options, openNav(), crowdOf());
    expect({ x: w.x, z: w.z }).toEqual({ x, z });
    expect(workerBody(w).z - z).toBeCloseTo(0.8, 6);
    until(brain, options, () => w.mode === 'working');
    expect(workerBody(w)).toMatchObject({ fixed: true, heading: null });
    // On site the offset eases out.
    run(brain, 2, options, openNav(), crowdOf());
    expect(gap(workerBody(w), w)).toBeLessThan(1e-6);
  });

  it('a paused frame changes nothing, and draws nothing', () => {
    const rng = counting(0.5);
    const brain = brainOf(1, rng);
    const before = structuredClone(brain.getAgents());
    expect(brain.step(0, only({ brokenSlots: [0] }), openNav())).toEqual([]);
    expect(brain.getAgents()).toEqual(before);
    expect(rng.draws).toBe(1);
  });
});

it('imports no three and no rapier', () => {
  expect(workerBrainSource).not.toMatch(/from ['"](three|@dimforge)/);
  const runtime = [...workerBrainSource.matchAll(/^import (?!type)[^;]*from '([^']+)'/gm)].map((m) => m[1]).sort();
  expect(runtime).toEqual(['../sim/cabinets', '../sim/config', '../sim/jobs', './crowd', './jobSpots', './navPlan']);
});

describe('an open leaf in the way (Task 10)', () => {
  it('he plans again from where he stands, once, and waits for no door', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    let shutOff = false;
    const nav = openNav({
      route: (from, to) => (shutOff ? [{ x: from.x, z: from.z + 2 }, { x: to.x, z: to.z }] : [{ x: to.x, z: to.z }]),
      // The straight line east is shut off; stepping aside first is not.
      clear: (_from, to) => !shutOff || to.x !== 9,
    });
    brain.startReport(w.id, { x: 9, z: 0 });
    run(brain, 1, NOTHING, nav);
    expect(nav.plans).toBe(1);
    const { x } = w;
    expect(x).toBeGreaterThan(1);
    shutOff = true;
    run(brain, 0.5, NOTHING, nav);
    expect(nav.plans).toBe(2);
    expect(w.x).toBe(x);
    expect(w.z).toBeCloseTo(0.8, 6);
    shutOff = false;
    run(brain, 10, NOTHING, nav);
    expect(nav.plans).toBe(2);
    expect(gap(w, { x: 9, z: 0 })).toBeLessThan(1e-6);
  });

  it('with no way round he gives up the job, and does not plan every frame', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    let shutOff = false;
    const nav = openNav({
      route: (_from, to) => (shutOff ? null : [{ x: to.x, z: to.z }]), clear: () => !shutOff,
    });
    until(brain, only({ brokenSlots: [3] }), () => w.x > 2, nav);
    shutOff = true;
    nav.plans = 0;
    run(brain, 5, only({ brokenSlots: [3] }), nav);
    expect(w).toMatchObject({ mode: 'resting', job: null, seated: false });
    expect(nav.plans).toBeLessThanOrEqual(2);
  });

  it('a reporter sent where he already is, or is going, just carries on', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const nav = openNav();
    brain.startReport(w.id, { x: 4, z: 0 });
    run(brain, 1, NOTHING, nav);
    expect(brain.startReport(w.id, { x: 4, z: 0 })).toBe(true);
    run(brain, 2, NOTHING, nav);
    expect(brain.reportWalkDone(w.id)).toBe(true);
    expect(brain.startReport(w.id, { x: 4, z: 0 })).toBe(true);
    expect(brain.reportWalkDone(w.id)).toBe(true);
    expect(nav.plans).toBe(1);
  });

  it('a reporter with no way there can be sent elsewhere, and still plans once a second', () => {
    const brain = brainOf(1);
    const [w] = brain.getAgents();
    const nav = openNav({ route: (_from, to) => (to.x === 6 ? null : [{ x: to.x, z: to.z }]) });
    brain.startReport(w.id, { x: 6, z: 0 });
    expect(brain.reportWalkDone(w.id)).toBe(false);
    run(brain, 5, NOTHING, nav);
    expect(nav.plans).toBeLessThanOrEqual(6);
    expect(brain.reportWalkDone(w.id)).toBe(true);
    brain.startReport(w.id, { x: 0, z: 6 });
    const { seconds } = until(brain, NOTHING, () => gap(w, { x: 0, z: 6 }) < 1e-6, nav);
    expect(seconds).toBeLessThan(ROUTE_RETRY_SECONDS + 6 / 1.6 + 2 * FRAME);
  });
});
