import { randomBreakdowns } from '../sim/cabinets';
import { TRASH_BIN_COUNT, VENDING_MACHINE_COUNT } from '../sim/config';
import { openJobTargets } from '../sim/jobs';
import type { GameState } from '../sim/types';
import {
  CROWD_BODY_RADIUS_M,
  PLAYER_CLEARANCE_M,
  PLAYER_WAIT_GIVE_UP_S,
  SEPARATION_RADIUS_M,
  bodyAt,
  createSteerState,
  crowdHold,
  distanceOnFloor,
  flatDistance,
  floorOf,
  obstaclesAt,
  placeOf,
  shifted,
  stepSteer,
  walkTowards,
  type CrowdBody,
  type CrowdContext,
  type FloorId,
  type SteerInput,
  type SteerState,
  type XZ,
} from './crowd';
import { SPILL_SPOTS } from './jobSpots';
import { routeLength } from './navPlan';

/** What the maintenance workers do and when (pure: no three, no rapier). */

/** As fast as customers walk. */
export const WORKER_WALK_SPEED_MPS = 1.6;
/** On a repair somebody is waiting for. */
export const WORKER_HURRY_SPEED_MPS = 3.2;
export const WORKER_WORK_SECONDS = [5, 15] as const;
/** Taking a crate at the fridge, or dumping a bag at the disposal. */
export const WORKER_HANDOFF_SECONDS = 2;
export const WORKER_REST_SECONDS = [15, 30] as const;
export const WORKER_REPORT_LINGER_SECONDS = 3;
export const WORKER_LOOK_SECONDS = 2;

/**
 * After a failed plan, the wait before the next one: for a priority repair no free worker can
 * walk to, a reporter's way, and a rested worker's next job.
 */
export const ROUTE_RETRY_SECONDS = 1;
/** Every worker leaves a job alone for this long after one could not get to it. */
export const UNREACHABLE_RETRY_SECONDS = 10;
/** A worker still waiting at a door after this long plans again; the next time at that door, he gives up. */
export const DOOR_REPLAN_SECONDS = 3;
/** Kept from his stand by the player, a worker on a priority repair may work from anywhere this near what he repairs. */
export const REPAIR_REACH_M = 1.2;
/** A way round the player this much longer than his own is no way round, but one by the other stairs, say. */
const WAY_ROUND_EXTRA_M = 10;
/** Such a spot is this far from the player, a little more than he needs to walk there. */
const BESIDE_PLAYER_M = PLAYER_CLEARANCE_M + 0.05;
/** And he looks for a way to this many of them, the nearest first. */
const BESIDE_SPOTS_TRIED = 12;
/** Waits this near each other are at the same door. */
const SAME_DOOR_M = 1.5;

const EPS = 1e-6;

export function workerCount(shift: number): number {
  return shift >= 5 ? 3 : 2;
}

export type WorkerJobKind = 'fix_cabinet' | 'empty_bin' | 'restock_vending' | 'mop_spill';
export type WorkerProp = 'toolkit' | 'trash_bag' | 'crate' | 'mop';

/** Where a worker stands, and which way he faces. */
export interface WorkerSite extends XZ { yaw: number }

/** Cabinets by slot; bins, vending machines and spills by job target. */
export interface WorkerSites {
  cabinets: readonly WorkerSite[];
  bins: readonly WorkerSite[];
  vending: readonly WorkerSite[];
  spills: readonly WorkerSite[];
  fridge: WorkerSite;
  disposal: WorkerSite;
  restSeats: readonly { seat: WorkerSite; approach: XZ }[];
}

/** The targets there are for each kind of job. */
export interface WorkerJobOptions {
  brokenSlots: readonly number[];
  bins: readonly number[];
  vending: readonly number[];
  spills: readonly number[];
}

/** Every random breakdown, and every bin, machine and spill spot that is not an open player job. */
export function workerJobOptions(state: GameState): WorkerJobOptions {
  const free = (count: number, type: 'take_trash' | 'restock_vending' | 'clean_spill'): number[] => {
    const taken = openJobTargets(state, type);
    return Array.from({ length: count }, (_, i) => i).filter((i) => !taken.includes(i));
  };
  return {
    brokenSlots: randomBreakdowns(state),
    bins: free(TRASH_BIN_COUNT, 'take_trash'),
    vending: free(VENDING_MACHINE_COUNT, 'restock_vending'),
    spills: free(SPILL_SPOTS.length, 'clean_spill'),
  };
}

export interface WorkerLeg {
  site: WorkerSite;
  seconds: number;
  /** In hand on the way there and at work. */
  prop: WorkerProp | null;
}

export interface WorkerJob {
  kind: WorkerJobKind | 'priority' | 'trolley';
  /** The slot or index of its kind; -1 for a priority repair. */
  target: number;
  legs: readonly WorkerLeg[];
}

const between = (rng: () => number, [min, max]: readonly [number, number]): number => min + (max - min) * rng();

const pick = <T>(rng: () => number, items: readonly T[]): T =>
  items[Math.min(items.length - 1, Math.floor(rng() * items.length))];

/** Draws the kind (only when nothing is broken), the target, then the seconds of work. Null, drawing nothing, with no targets. */
export function pickWorkerJob(rng: () => number, options: WorkerJobOptions, sites: WorkerSites): WorkerJob | null {
  const { brokenSlots, bins, vending, spills } = options;
  let kind: WorkerJobKind = 'fix_cabinet';
  let targets = brokenSlots;
  if (!brokenSlots.length) {
    const kinds = ([['empty_bin', bins], ['restock_vending', vending], ['mop_spill', spills]] as const)
      .filter(([, of]) => of.length > 0);
    if (!kinds.length) return null;
    [kind, targets] = pick(rng, kinds);
  }
  const target = pick(rng, targets);
  const seconds = between(rng, WORKER_WORK_SECONDS);
  const handoff = WORKER_HANDOFF_SECONDS;
  switch (kind) {
    case 'fix_cabinet':
      return { kind, target, legs: [{ site: sites.cabinets[target], seconds, prop: 'toolkit' }] };
    case 'empty_bin':
      return { kind, target, legs: [
        { site: sites.bins[target], seconds, prop: 'trash_bag' },
        { site: sites.disposal, seconds: handoff, prop: 'trash_bag' },
      ] };
    case 'restock_vending':
      return { kind, target, legs: [
        { site: sites.fridge, seconds: handoff, prop: null },
        { site: sites.vending[target], seconds, prop: 'crate' },
      ] };
    case 'mop_spill':
      return { kind, target, legs: [{ site: sites.spills[target], seconds, prop: 'mop' }] };
  }
}

/** A repair that comes before everything else. `onDone` runs once, when it is finished. */
export interface PriorityRepair {
  id: string;
  spot: WorkerSite;
  /** What he repairs, for when the player stands on `spot`; without it, `spot` itself. */
  at?: XZ;
  seconds: number;
  onDone: () => void;
  /** Whether he is to hurry there now: asked all the way. */
  urgent?: () => boolean;
}

export interface WorkerNav {
  /** The way there, ending at `to`; null when there is none. With `player`, one that goes round them. */
  route(from: XZ, to: XZ, player?: XZ): XZ[] | null;
  /** True while a shut door the worker may open is in the next metre. The nav opens it; the worker waits. */
  doorAhead(from: XZ, to: XZ): boolean;
  /** False once a door leaf stands in the way of the leg he walks, or he would meet a door askew: he plans again. */
  clear?(from: XZ, to: XZ): boolean;
}

export type WorkerMode = 'resting' | 'walking' | 'working' | 'reporting' | 'watching';

/** `x` and `z` are the route's; the body may stand up to a step beside them: see `workerBody`. */
export interface WorkerAgent {
  id: string;
  x: number;
  z: number;
  /** The middle one if missing. */
  floor?: FloorId;
  yaw: number;
  mode: WorkerMode;
  /** Null while he walks to rest. */
  job: WorkerJob | null;
  leg: number;
  /** Seconds left to rest, work or watch. */
  timer: number;
  /** The points still to walk to. */
  path: XZ[];
  /** His rest seat, from setting off for it until he stands up. */
  seat: number | null;
  seated: boolean;
  priority: PriorityRepair | null;
  prop: WorkerProp | null;
  steer: SteerState;
}

export type WorkerEvent =
  | { kind: 'repaired_cabinet'; slot: number; workerId: string }
  | { kind: 'priority_done'; id: string; workerId: string };

interface Worker extends WorkerAgent {
  /** Where the walk ends. */
  goal: XZ;
  /** Whether `path` leads to `goal`. */
  planned: boolean;
  /** Seconds until he may plan again. */
  retry: number;
  /** Seconds spent waiting at doors since he last moved. */
  doorWait: number;
  /** Where doors have made him plan this walk again. */
  doorStops: XZ[];
  /** A priority repair only: seconds the player has kept him from getting on since he last did something about it. */
  kept: number;
  /** What he has done about it on this walk. */
  dodge: Dodge;
  /** What a watching worker goes back to; null is his rest. */
  resume: { mode: WorkerMode; timer: number; yaw: number } | null;
}

/**
 * How a worker on a priority repair, which must end, gets past a player who won't move: round
 * them, or to a spot beside them, once each. After that they no longer hold him.
 */
interface Dodge {
  wentRound: boolean;
  /** He walks on past them, however close. */
  pushing: boolean;
  movedOver: boolean;
  /** He works at his stand with them on it. */
  sharesStand: boolean;
}
const noDodge = (): Dodge => ({ wentRound: false, pushing: false, movedOver: false, sharesStand: false });

interface QueuedRepair { repair: PriorityRepair; retry: number }

const jobKey = (kind: WorkerJob['kind'], target: number): string => `${kind}:${target}`;

/** The route point he is walking to, also while held or waiting at a door; null when he stands. */
function walkTarget(w: Readonly<WorkerAgent>): XZ | null {
  if (w.mode !== 'walking' && w.mode !== 'reporting') return null;
  const next = w.path[0];
  return next && flatDistance(w, next) > EPS ? next : null;
}

/** How fast he walks now, in metres a second. */
export const walkSpeed = (w: Readonly<WorkerAgent>): number => (w.priority?.urgent?.() ? WORKER_HURRY_SPEED_MPS : WORKER_WALK_SPEED_MPS);

/** On a seat or at work. A worker resting on his feet, with no way to a seat, can be moved out of the way. */
const isFixed = (w: Readonly<WorkerAgent>): boolean => w.seated || w.mode === 'working';

/**
 * Whether the player stands where he is about to work. He waits then even if they don't collide:
 * a body switched off for touching the player isn't held, and would work inside them.
 */
function playerOnStand(w: Readonly<Worker>, { player }: CrowdContext): boolean {
  if (!player || !w.job || w.path.length !== 1 || distanceOnFloor(player, w.goal) >= PLAYER_CLEARANCE_M) return false;
  // On his route or beside it: at work he stands on the route.
  return Math.min(distanceOnFloor(player, w), distanceOnFloor(player, bodyAt(w.steer, w))) < PLAYER_CLEARANCE_M;
}

/** The worker as the crowd sees him. */
export function workerBody(w: Readonly<WorkerAgent>): CrowdBody {
  const next = walkTarget(w);
  const d = next ? flatDistance(w, next) : 0;
  return {
    id: w.id,
    kind: 'worker',
    ...bodyAt(w.steer, w),
    // Kept while he is held, or he would lose his turn at a doorway.
    heading: next && { x: (next.x - w.x) / d, z: (next.z - w.z) / d },
    fixed: isFixed(w),
    pursuing: false,
  };
}

function steerInput(w: Readonly<WorkerAgent>): SteerInput {
  return {
    id: w.id, kind: 'worker', x: w.x, z: w.z, floor: w.floor,
    target: walkTarget(w), fixed: isFixed(w), pursuing: false,
  };
}

export class WorkerBrain {
  private workers: Worker[] = [];

  /** Only somebody between jobs goes for the truck. He walks there by the ordinary doors. */
  fetchTrolley(site: WorkerSite, nav: WorkerNav): string | null {
    if (this.queue.length) return null;
    for (const w of this.workers) {
      if (w.job || (w.mode !== 'resting' && w.mode !== 'walking')) continue;
      const path = nav.route(this.startOf(w), site);
      if (!path) continue;
      this.begin(w, { kind: 'trolley', target: -1, legs: [{ site, prop: null, seconds: Infinity }] }, path);
      return w.id;
    }
    return null;
  }

  trolleyStatus(id: string) {
    const w = this.byId(id);
    if (w?.job?.kind !== 'trolley') return null;
    if (this.queue.length || this.workers.some(other => other.priority)) return 'busy' as const;
    return w.mode === 'working' ? 'ready' as const : 'coming' as const;
  }

  pushTrolley(id: string, at: WorkerSite): void {
    const w = this.byId(id);
    if (w?.job?.kind !== 'trolley') return;
    Object.assign(w, at);
    w.steer = createSteerState(w.x, w.z);
  }

  releaseTrolley(id: string): void {
    const w = this.byId(id);
    if (w?.job?.kind === 'trolley') this.goToRest(w);
  }
  private sites: WorkerSites | null = null;
  private queue: QueuedRepair[] = [];
  /** Jobs nobody could get to, by key, with the seconds they are left alone for. */
  private readonly unreachable = new Map<string, number>();
  /** Slots fixed in this step: the sim hears of them only after it. */
  private readonly justFixed = new Set<number>();
  /** Priority repairs finished in this step, whose `onDone` is still to run. */
  private finished: { repair: PriorityRepair; workerId: string }[] = [];

  constructor(private readonly rng: () => number) {}

  /** A new shift: worker i on rest seat i, with no job, report or priority repair left. */
  reset(count: number, sites: WorkerSites): void {
    this.sites = sites;
    this.queue = [];
    this.finished = [];
    this.unreachable.clear();
    this.workers = Array.from({ length: count }, (_, i) => {
      const { seat } = sites.restSeats[i];
      const { x, z, yaw } = seat;
      return {
        id: `worker_${i}`, x, z, floor: floorOf(seat), yaw, mode: 'resting', job: null, leg: 0,
        timer: between(this.rng, WORKER_REST_SECONDS), path: [], seat: i, seated: true,
        priority: null, prop: null, steer: createSteerState(x, z),
        goal: placeOf(seat), planned: true, retry: 0, doorWait: 0, doorStops: [],
        kept: 0, dodge: noDodge(), resume: null,
      };
    });
  }

  getAgents(): readonly Readonly<WorkerAgent>[] {
    return this.workers;
  }

  /** With `crowd` (this frame's) the workers steer round everyone and wait their turn at doorways. */
  step(dt: number, options: WorkerJobOptions, nav: WorkerNav, crowd?: CrowdContext): WorkerEvent[] {
    const events: WorkerEvent[] = [];
    if (dt <= 0) return events;
    this.justFixed.clear();
    for (const [key, left] of this.unreachable) {
      if (left - dt <= EPS) this.unreachable.delete(key);
      else this.unreachable.set(key, left - dt);
    }
    this.assignPriority(dt, nav);
    for (const w of this.workers) {
      this.stepWorker(w, dt, options, nav, crowd, events);
      if (crowd) stepSteer(w.steer, steerInput(w), crowd, dt);
    }
    // Last, since a callback may ask for more, cancel one of these, or reset the workers.
    while (this.finished.length) {
      const { repair, workerId } = this.finished.shift()!;
      events.push({ kind: 'priority_done', id: repair.id, workerId });
      repair.onDone();
    }
    return events;
  }

  /** Queues a repair. An id that is queued or under way already is ignored. */
  requestPriorityRepair(repair: PriorityRepair): void {
    if (this.priorityRepairStatus(repair.id) === null) this.queue.push({ repair, retry: 0 });
  }

  /** Drops a repair without `onDone`. Its worker goes to rest. */
  cancelPriorityRepair(id: string): void {
    this.queue = this.queue.filter(({ repair }) => repair.id !== id);
    this.finished = this.finished.filter(({ repair }) => repair.id !== id);
    const w = this.workers.find(({ priority }) => priority?.id === id);
    if (w) this.goToRest(w);
  }

  priorityRepairStatus(id: string): 'queued' | 'walking' | 'working' | null {
    if (this.queue.some(({ repair }) => repair.id === id)) return 'queued';
    const w = this.workers.find(({ priority }) => priority?.id === id);
    if (!w) return null;
    return w.mode === 'working' ? 'working' : 'walking';
  }

  /**
   * He drops his odd job and walks to `target`. Called again, it sends the reporter there
   * from where he is; if that is where he was going, he carries on. False on a priority repair.
   */
  startReport(id: string, target: XZ): boolean {
    const w = this.byId(id);
    if (!w || w.priority || w.job?.kind === 'trolley') return false;
    if (w.mode === 'reporting' && distanceOnFloor(w.goal, target) <= EPS) return true;
    // Until the next step plans the new way he keeps the old one, and so his turn at a
    // doorway. After a failed plan he still waits before the next.
    const { path, retry } = w.mode === 'reporting' ? w : { path: [], retry: 0 };
    this.dropJob(w);
    this.standUp(w);
    this.walkTo(w, target);
    w.path = path;
    w.retry = retry;
    w.mode = 'reporting';
    return true;
  }

  /** The report landed: he lingers a moment, then goes to rest. */
  endReport(id: string): void {
    const w = this.byId(id);
    if (w?.mode !== 'reporting') return;
    w.mode = 'watching';
    w.timer = WORKER_REPORT_LINGER_SECONDS;
    w.path = [];
    w.resume = null;
  }

  /** The report was dropped: he goes to rest at once. */
  cancelReport(id: string): void {
    const w = this.byId(id);
    if (w?.mode === 'reporting') this.goToRest(w);
  }

  /**
   * True once he has walked the whole way and waits there, and while he waits to look again
   * for a way there is none of: either way he can be sent somewhere else.
   */
  reportWalkDone(id: string): boolean {
    const w = this.byId(id);
    return w?.mode === 'reporting' && (w.planned ? !w.path.length : w.retry > EPS);
  }

  /** He looks that way for a moment, then goes on with what he was doing. */
  turnToward(id: string, at: Pick<XZ, 'x' | 'z'>): void {
    const w = this.byId(id);
    if (!w || w.priority || w.job?.kind === 'trolley' || w.mode === 'reporting') return;
    if (w.mode !== 'watching') w.resume = { mode: w.mode, timer: w.timer, yaw: w.yaw };
    w.timer = w.mode === 'watching' ? Math.max(w.timer, WORKER_LOOK_SECONDS) : WORKER_LOOK_SECONDS;
    w.mode = 'watching';
    const { x, z } = bodyAt(w.steer, w);
    w.yaw = Math.atan2(at.x - x, at.z - z);
  }

  private byId(id: string): Worker | null {
    return this.workers.find((w) => w.id === id) ?? null;
  }

  private stepWorker(
    w: Worker, dt: number, options: WorkerJobOptions, nav: WorkerNav, crowd: CrowdContext | undefined,
    events: WorkerEvent[],
  ): void {
    if (w.mode === 'watching') {
      w.timer -= dt;
      if (w.timer > EPS) return;
      if (w.resume) Object.assign(w, w.resume);
      else this.goToRest(w);
      w.resume = null;
      return;
    }
    if (w.job?.kind === 'fix_cabinet' && !options.brokenSlots.includes(w.job.target)) this.goToRest(w);
    if (w.mode === 'resting') w.timer = Math.max(0, w.timer - dt);
    if (!w.job && w.mode !== 'reporting') this.lookForWork(w, options, nav);

    if (w.mode === 'working') {
      w.timer -= dt;
      if (w.timer <= EPS) this.finishLeg(w, events);
    } else if (w.mode === 'walking' || w.mode === 'reporting') {
      this.walk(w, dt, nav, crowd);
    }
  }

  /** Resting, or on the way to it: a breakdown nobody has claimed calls him at once, an odd job once he is rested. */
  private lookForWork(w: Worker, options: WorkerJobOptions, nav: WorkerNav): void {
    const rested = w.mode === 'resting' && w.timer <= EPS;
    if (!rested && !options.brokenSlots.length) return;
    const claimed = new Set(this.workers.flatMap(({ job }) => (job ? [jobKey(job.kind, job.target)] : [])));
    const free = (kind: WorkerJobKind, targets: readonly number[]): number[] =>
      targets.filter((target) => !claimed.has(jobKey(kind, target)) && !this.unreachable.has(jobKey(kind, target)));
    const brokenSlots = free('fix_cabinet', options.brokenSlots).filter((slot) => !this.justFixed.has(slot));
    if (!rested && !brokenSlots.length) return;
    const job = pickWorkerJob(this.rng, {
      brokenSlots,
      bins: free('empty_bin', options.bins),
      vending: free('restock_vending', options.vending),
      spills: free('mop_spill', options.spills),
    }, this.sites!);
    if (!job) {
      // Nothing to do. On his feet he tries for a seat again.
      if (!w.seated) this.goToRest(w);
      return;
    }
    const path = nav.route(this.startOf(w), job.legs[0].site);
    if (path) {
      this.begin(w, job, path);
      return;
    }
    this.unreachable.set(jobKey(job.kind, job.target), UNREACHABLE_RETRY_SECONDS);
    if (rested) w.timer = ROUTE_RETRY_SECONDS; // no new plan every frame
  }

  /** Sends the nearest free worker to each queued repair, the oldest first. */
  private assignPriority(dt: number, nav: WorkerNav): void {
    for (const queued of [...this.queue]) {
      queued.retry -= dt;
      if (queued.retry > EPS) continue;
      const { spot } = queued.repair;
      const free = this.workers.filter((w) => !w.priority && w.mode !== 'reporting' && w.job?.kind !== 'trolley');
      if (!free.length) continue;
      free.sort((a, b) => flatDistance(this.startOf(a), spot) - flatDistance(this.startOf(b), spot));
      let best: { w: Worker; path: XZ[]; length: number } | null = null;
      for (const w of free) {
        const from = this.startOf(w);
        // No route is shorter than the straight line, so the rest are farther.
        if (best && flatDistance(from, spot) > best.length + EPS) break;
        const path = nav.route(from, spot);
        if (!path) continue;
        const length = routeLength(from, path);
        if (!best || length < best.length - EPS || (length <= best.length + EPS && w.id < best.w.id)) {
          best = { w, path, length };
        }
      }
      if (!best) {
        queued.retry = ROUTE_RETRY_SECONDS;
        continue;
      }
      this.queue.splice(this.queue.indexOf(queued), 1);
      const { repair } = queued;
      const legs: WorkerLeg[] = [{ site: repair.spot, seconds: repair.seconds, prop: 'toolkit' }];
      this.begin(best.w, { kind: 'priority', target: -1, legs }, best.path);
      best.w.priority = repair;
    }
  }

  /** Where his next walk starts: a seated worker stands up at the seat's approach. */
  private startOf(w: Worker): XZ {
    return w.seated ? this.sites!.restSeats[w.seat!].approach : w;
  }

  private standUp(w: Worker): void {
    if (w.seated) {
      walkTowards(w, this.startOf(w), 1);
      w.steer = createSteerState(w.x, w.z);
    }
    w.seated = false;
    w.seat = null;
  }

  private dropJob(w: Worker): void {
    w.job = null;
    w.priority = null;
    w.prop = null;
    w.leg = 0;
    w.resume = null;
  }

  private begin(w: Worker, job: WorkerJob, path: XZ[]): void {
    this.dropJob(w);
    this.standUp(w);
    w.job = job;
    this.walkTo(w, job.legs[0].site, path);
    w.prop = job.legs[0].prop;
  }

  /** Without a `path` he plans in his next walking frame. */
  private walkTo(w: Worker, goal: XZ, path: XZ[] | null = null): void {
    w.mode = 'walking';
    w.timer = 0;
    w.goal = placeOf(goal);
    w.path = path ? [...path] : [];
    w.planned = path !== null;
    w.retry = 0;
    w.doorWait = 0;
    w.doorStops = [];
    w.kept = 0;
    w.dodge = noDodge();
  }

  /** He heads for the lowest free seat; with none, he rests on his feet. */
  private goToRest(w: Worker): void {
    this.dropJob(w);
    this.standUp(w);
    const taken = new Set(this.workers.map(({ seat }) => seat));
    const seat = this.sites!.restSeats.findIndex((_, i) => !taken.has(i));
    if (seat < 0) {
      this.restStanding(w);
      return;
    }
    this.walkTo(w, this.sites!.restSeats[seat].approach);
    w.seat = seat;
  }

  private restStanding(w: Worker): void {
    w.mode = 'resting';
    w.seat = null;
    w.path = [];
    w.timer = between(this.rng, WORKER_REST_SECONDS);
  }

  private walk(w: Worker, dt: number, nav: WorkerNav, crowd: CrowdContext | undefined): void {
    const leg = w.path.find((p) => distanceOnFloor(w, p) > EPS);
    if (w.planned && leg && nav.clear?.(w, leg) === false) {
      w.planned = false;
      w.path = [];
    }
    if (!w.planned) {
      w.retry -= dt;
      if (w.retry > EPS) return;
      const path = nav.route(w, w.goal);
      if (!path) {
        w.path = [];
        this.giveUpWalk(w);
        return;
      }
      w.path = [...path];
      w.planned = true;
    }
    while (w.path.length && distanceOnFloor(w, w.path[0]) <= EPS) w.path.shift();
    const next = w.path[0];
    if (next) {
      if (crowd && this.isHeld(w, dt, nav, crowd)) return;
      w.yaw = Math.atan2(next.x - w.x, next.z - w.z);
      if (nav.doorAhead(w, next)) {
        this.waitAtDoor(w, dt);
        return;
      }
      w.doorWait = 0;
      const d = flatDistance(w, next);
      const stride = walkSpeed(w) * dt;
      walkTowards(w, next, d > stride ? stride / d : 1);
      if (d > stride) return;
      w.path.shift();
    }
    if (!w.path.length) this.arrive(w);
  }

  /** He waits for the player as long as it takes, unless he is on a priority repair; the crowd frees a player he blocks. */
  private isHeld(w: Worker, dt: number, nav: WorkerNav, crowd: CrowdContext): boolean {
    const { dodge } = w;
    const held = crowdHold(w.steer, steerInput(w), dodge.pushing ? { ...crowd, player: null } : crowd, dt);
    const onStand = !dodge.sharesStand && playerOnStand(w, crowd);
    if (!w.priority || !crowd.player || !(onStand || w.steer.playerWait > 0)) return held || onStand;
    w.kept += dt;
    if (w.kept >= PLAYER_WAIT_GIVE_UP_S - EPS) {
      w.kept = 0;
      this.dodgePlayer(w, crowd.player, nav, crowd);
    }
    return true;
  }

  private dodgePlayer(w: Worker, player: XZ, nav: WorkerNav, crowd: CrowdContext): void {
    const { dodge } = w;
    if (distanceOnFloor(player, w.goal) < PLAYER_CLEARANCE_M) {
      if (!dodge.movedOver && this.moveOver(w, player, nav, crowd)) return;
      dodge.sharesStand = true;
    } else if (!dodge.wentRound) {
      dodge.wentRound = true;
      const path = nav.route(w, w.goal, player);
      if (path && routeLength(w, path) <= routeLength(w, w.path) + WAY_ROUND_EXTRA_M) {
        w.path = [...path];
        return;
      }
    }
    dodge.pushing = true;
  }

  /** He goes to work from the nearest clear spot within reach of the repair instead. False if there is none. */
  private moveOver(w: Worker, player: XZ, nav: WorkerNav, crowd: CrowdContext): boolean {
    w.dodge.movedOver = true;
    const { spot, at = spot } = w.priority!;
    const floor = obstaclesAt(crowd, at);
    const others = this.workers.filter((other) => other !== w && other.priority);
    const spots: XZ[] = [];
    for (let reach = REPAIR_REACH_M; reach > 0.3; reach -= 0.2) {
      for (let i = 0; i < 24; i++) {
        const p = shifted(at, Math.sin((i * Math.PI) / 12) * reach, Math.cos((i * Math.PI) / 12) * reach);
        if (distanceOnFloor(p, player) < BESIDE_PLAYER_M || floor.blockedDisc(p.x, p.z, CROWD_BODY_RADIUS_M)) continue;
        if (others.every((other) => distanceOnFloor(p, other.goal) >= SEPARATION_RADIUS_M)) spots.push(p);
      }
    }
    spots.sort((a, b) => flatDistance(w, a) - flatDistance(w, b));
    for (const p of spots.slice(0, BESIDE_SPOTS_TRIED)) {
      const path = nav.route(w, p, player);
      if (!path) continue;
      const [leg] = w.job!.legs;
      w.job = { ...w.job!, legs: [{ ...leg, site: { ...p, yaw: Math.atan2(at.x - p.x, at.z - p.z) } }] };
      w.goal = p;
      w.path = [...path];
      return true;
    }
    return false;
  }

  private waitAtDoor(w: Worker, dt: number): void {
    w.doorWait += dt;
    if (w.doorWait < DOOR_REPLAN_SECONDS - EPS) return;
    w.doorWait = 0;
    // The places are kept for the whole walk: a new plan may lead him off and back to a stuck door.
    const again = w.doorStops.some((p) => distanceOnFloor(p, w) <= SAME_DOOR_M);
    if (again && w.mode !== 'reporting') {
      this.giveUpWalk(w);
      return;
    }
    if (!again) w.doorStops.push(placeOf(w));
    w.planned = false;
    w.path = [];
  }

  /** No way there. A priority repair goes back to the head of the queue, and a job is left alone for a while. */
  private giveUpWalk(w: Worker): void {
    if (w.mode === 'reporting') {
      w.retry = ROUTE_RETRY_SECONDS;
    } else if (w.priority) {
      this.queue.unshift({ repair: w.priority, retry: ROUTE_RETRY_SECONDS });
      this.goToRest(w);
    } else if (w.job) {
      this.unreachable.set(jobKey(w.job.kind, w.job.target), UNREACHABLE_RETRY_SECONDS);
      this.goToRest(w);
    } else {
      this.restStanding(w);
    }
  }

  private arrive(w: Worker): void {
    if (w.mode === 'reporting') return; // he waits here for the report to end
    if (w.job) {
      const { site, seconds } = w.job.legs[w.leg];
      w.mode = 'working';
      w.timer = seconds;
      w.yaw = site.yaw;
      return;
    }
    const { seat } = this.sites!.restSeats[w.seat!];
    const { x, z, yaw } = seat;
    Object.assign(w, { x, z, floor: floorOf(seat), yaw, seated: true, mode: 'resting' });
    w.timer = between(this.rng, WORKER_REST_SECONDS);
    w.steer = createSteerState(x, z);
  }

  private finishLeg(w: Worker, events: WorkerEvent[]): void {
    const job = w.job!;
    if (w.leg + 1 < job.legs.length) {
      w.leg++;
      const { site, prop } = job.legs[w.leg];
      this.walkTo(w, site);
      w.prop = prop;
      return;
    }
    if (w.priority) {
      this.finished.push({ repair: w.priority, workerId: w.id });
    } else if (job.kind === 'fix_cabinet') {
      events.push({ kind: 'repaired_cabinet', slot: job.target, workerId: w.id });
      this.justFixed.add(job.target);
    }
    this.goToRest(w);
  }
}
