import { describe, expect, it } from 'vitest';
import {
  CHOKE_APPROACH_M,
  CHOKE_RADIUS_M,
  CROWD_BODY_RADIUS_M,
  CrowdGrid,
  BLOCK_MOVED_RATIO,
  GHOST_AFTER_S,
  GHOST_MIN_SECONDS,
  GHOST_RELEASE_M,
  PlayerBlockTracker,
  STEP_ASIDE_AFTER_S,
  StaticObstacleGrid,
  TURN_MAX_WAIT_S,
  TurnTaking,
  createSteerState,
  crowdHold,
  displaced,
  findOnePersonGaps,
  pursuitStepAsides,
  stepSteer,
  type Chokepoint,
  type CrowdBody,
  type CrowdContext,
  type PlayerMoveSample,
  type StaticBoxLike,
  type SteerInput,
  type SteerState,
  type XZ,
} from '../../src/world/crowd';

const DT = 0.05;
const WALK_MPS = 1.6;
const NORTH: XZ = { x: 0, z: 1 };
const SOUTH: XZ = { x: 0, z: -1 };

const body = (id: string, x: number, z: number, over: Partial<CrowdBody> = {}): CrowdBody => ({
  id, kind: 'customer', x, z, heading: null, fixed: false, pursuing: false, ...over,
});

const doorway = (): TurnTaking => new TurnTaking([{ id: 'door', x: 0, z: 0 }]);
const waits = (turns: TurnTaking, bodies: readonly CrowdBody[], dt = DT): string[] => [...turns.step(dt, bodies)].sort();

/** Whole frames that make up a time. */
const frames = (seconds: number, dt: number): number => Math.round(seconds / dt);

describe('TurnTaking', () => {
  it('two walkers meeting at a doorway: one goes, the other waits, then goes', () => {
    const turns = doorway();
    const a = body('a', 0, -1.5, { heading: NORTH });
    const b = body('b', 0, 1.5, { heading: SOUTH });
    let bWaited = 0;
    for (let i = 0; i < 100; i++) {
      const waiting = turns.step(DT, [a, b]);
      expect(waiting.has('a')).toBe(false);
      if (Math.abs(a.z) <= CHOKE_RADIUS_M) expect(waiting.has('b')).toBe(true);
      if (waiting.has('b')) bWaited += DT;
      for (const w of [a, b]) if (!waiting.has(w.id)) w.z += w.heading!.z * WALK_MPS * DT;
      expect(Math.abs(a.z) <= CHOKE_RADIUS_M && Math.abs(b.z) <= CHOKE_RADIUS_M).toBe(false);
    }
    expect(bWaited).toBeGreaterThan(1);
    expect(bWaited).toBeLessThan(TURN_MAX_WAIT_S);
    expect(b.z).toBeLessThan(-CHOKE_APPROACH_M);
    expect(turns.holderOf('door')).toBeNull();
  });

  it.each([1 / 60, 0.05, 0.1])('no doorway stalls longer than 3 s, frames of %f s', (dt) => {
    const turns = doorway();
    const bodies = [body('a', 0, 0, { heading: NORTH }), body('b', 0, 1.5, { heading: SOUTH })];
    for (let i = 0; i < frames(TURN_MAX_WAIT_S, dt); i++) expect(waits(turns, bodies, dt)).toEqual(['b']);
    for (let i = 0; i < 100; i++) expect(waits(turns, bodies, dt)).toEqual([]);
    expect(turns.holderOf('door')).toBe('a');
    // Leaving for good ends the pass.
    bodies[1].z = CHOKE_APPROACH_M + 3;
    for (let i = 0; i < frames(1, dt); i++) expect(waits(turns, bodies, dt)).toEqual([]);
    bodies[1].z = 1.5;
    expect(waits(turns, bodies, dt)).toEqual(['b']);
  });

  it('a pursuer never waits and takes the turn', () => {
    const turns = doorway();
    const customer = body('a', 0, -1, { heading: NORTH });
    const guard = body('guard_1', 0, 1.5, { kind: 'guard', heading: SOUTH, pursuing: true });
    expect(waits(turns, [customer])).toEqual([]);
    expect(turns.holderOf('door')).toBe('a');
    expect(waits(turns, [customer, guard])).toEqual(['a']);
    expect(turns.holderOf('door')).toBe('guard_1');
    // Two pursuers: neither waits, and the first keeps the turn.
    const second = body('guard_0', 0, 1.2, { kind: 'guard', heading: SOUTH, pursuing: true });
    expect(waits(turns, [customer, guard, second])).toEqual(['a']);
    expect(turns.holderOf('door')).toBe('guard_1');
  });

  it('the earliest approacher holds the turn; ties go by id', () => {
    const late = body('a', 0, -1, { heading: NORTH });
    const early = body('b', 0, 1.5, { heading: SOUTH });
    const inside = body('z', 0, 0, { heading: NORTH });
    const turns = doorway();
    waits(turns, [inside]);
    expect(waits(turns, [inside, early])).toEqual(['b']);
    expect(waits(turns, [inside, late, early])).toEqual(['a', 'b']);
    expect(waits(turns, [late, early])).toEqual(['a']);
    expect(turns.holderOf('door')).toBe('b');

    const tied = doorway();
    expect(waits(tied, [early, late])).toEqual(['b']);
    expect(tied.holderOf('door')).toBe('a');
  });

  it('bodies inside never wait, and the first of them by id takes a free turn', () => {
    const turns = doorway();
    const bodies = [
      body('a', 0, 1, { heading: SOUTH }), body('c', 0.3, 0, { heading: NORTH }), body('b', -0.3, 0, { heading: NORTH }),
    ];
    expect(waits(turns, bodies)).toEqual(['a']);
    expect(turns.holderOf('door')).toBe('b');
  });

  it('ignores fixed and standing bodies, and walkers going away', () => {
    const turns = doorway();
    const bodies = [
      body('a', 0, 0), body('b', 0, 0.2, { heading: NORTH, fixed: true }), body('c', 0, 1, { heading: NORTH }),
      body('d', 0, 1.2, { heading: SOUTH }),
    ];
    expect(waits(turns, bodies)).toEqual([]);
    expect(turns.holderOf('door')).toBe('d');
  });

  it('a holder that disappears passes the turn on, and its state is dropped', () => {
    const turns = doorway();
    const a = body('a', 0, 0, { heading: NORTH });
    const b = body('b', 0, 1.5, { heading: SOUTH });
    for (let i = 0; i < frames(2, DT); i++) waits(turns, [a, b]);
    expect(waits(turns, [a])).toEqual([]);
    // b is back: its 2 s of waiting are forgotten.
    for (let i = 0; i < frames(TURN_MAX_WAIT_S, DT); i++) expect(waits(turns, [a, b])).toEqual(['b']);
    expect(waits(turns, [b])).toEqual([]);
    expect(turns.holderOf('door')).toBe('b');
  });

  it('each point has its own turn, and reset forgets them all', () => {
    const turns = new TurnTaking([{ id: 'p', x: 0, z: 0 }, { id: 'q', x: 10, z: 0 }]);
    const bodies = [
      body('a', 0, 0, { heading: NORTH }), body('b', 0, 1.5, { heading: SOUTH }), body('c', 10, 1.5, { heading: SOUTH }),
    ];
    for (let i = 0; i < 100; i++) waits(turns, bodies);
    expect([turns.holderOf('p'), turns.holderOf('q'), turns.holderOf('none')]).toEqual(['a', 'c', null]);
    const waiting = turns.step(DT, [bodies[0], body('d', 0, 1.5, { heading: SOUTH })]);
    expect(waiting.size).toBe(1);
    turns.reset();
    expect(waiting.size).toBe(0);
    expect(turns.holderOf('p')).toBeNull();
    expect(waits(turns, bodies)).toEqual(['b']);
  });

  it('a frame of 0 s advances no wait', () => {
    const turns = doorway();
    const bodies = [body('a', 0, 0, { heading: NORTH }), body('b', 0, 1.5, { heading: SOUTH })];
    for (let i = 0; i < 500; i++) expect(waits(turns, bodies, 0)).toEqual(['b']);
  });
});

describe('TurnTaking with nudged waiters', () => {
  const stuck = body('a', 0, 0, { heading: NORTH });

  /** Seconds b is told to wait over 20 s, when `nudge` moves it for one frame every 2 s, or for good from 1 s on. */
  function waitOf(dt: number, nudge: Partial<CrowdBody>, always = false): number {
    const turns = doorway();
    let waited = 0;
    for (let i = 1; i <= frames(20, dt); i++) {
      const nudged = always ? i > frames(1, dt) && i % 2 === 0 : i % frames(2, dt) === 0;
      const b = body('b', 0, 1.59, { heading: SOUTH, ...(nudged ? nudge : {}) });
      if (turns.step(dt, [stuck, b]).has('b')) waited += dt;
    }
    return waited;
  }

  it.each([1 / 60, 0.05])('a nudged waiter keeps its clock, frames of %f s', (dt) => {
    for (const nudge of [{ z: 1.65 }, { z: 2.2 }, { heading: null }, { heading: NORTH }]) {
      expect(waitOf(dt, nudge)).toBeCloseTo(TURN_MAX_WAIT_S);
      expect(waitOf(dt, nudge, true)).toBeCloseTo(TURN_MAX_WAIT_S);
    }
  });

  it('a waiter pushed just outside for a while keeps its clock', () => {
    const turns = doorway();
    const b = body('b', 0, 1.5, { heading: SOUTH });
    for (let i = 0; i < frames(2, DT); i++) expect(waits(turns, [stuck, b])).toEqual(['b']);
    b.z = 2;
    for (let i = 0; i < frames(5, DT); i++) expect(waits(turns, [stuck, b])).toEqual([]);
    b.z = 1.5;
    for (let i = 0; i < frames(1, DT); i++) expect(waits(turns, [stuck, b])).toEqual(['b']);
    expect(waits(turns, [stuck, b])).toEqual([]);
  });

  it('a waiter that leaves, turns away or stops for good is forgotten', () => {
    for (const gone of [{ z: 5 }, { heading: NORTH }, { heading: null }, { fixed: true }]) {
      const turns = doorway();
      const b = body('b', 0, 1.5, { heading: SOUTH });
      for (let i = 0; i < frames(2, DT); i++) waits(turns, [stuck, b]);
      for (let i = 0; i < frames(1, DT); i++) expect(waits(turns, [stuck, { ...b, ...gone }])).toEqual([]);
      for (let i = 0; i < frames(TURN_MAX_WAIT_S, DT); i++) expect(waits(turns, [stuck, b])).toEqual(['b']);
      expect(waits(turns, [stuck, b])).toEqual([]);
    }
  });

  it('a holder nudged outside loses the turn, as before', () => {
    const turns = doorway();
    const a = body('a', 0, -1.5, { heading: NORTH });
    const b = body('b', 0, 1.5, { heading: SOUTH });
    expect(waits(turns, [a, b])).toEqual(['b']);
    expect(waits(turns, [{ ...a, z: -1.7 }, b])).toEqual([]);
    expect(turns.holderOf('door')).toBe('b');
  });
});

describe('a steered crowd at a doorway', () => {
  const FLOOR = new StaticObstacleGrid([]);
  interface Walker { s: SteerState; in: SteerInput; speed: number; waited: number; waitedInside: number; doneAt: number }

  /** A walker along the z axis to the far side. */
  const walker = (id: string, z: number, speed = WALK_MPS): Walker => ({
    s: createSteerState(0, z),
    in: { id, kind: 'customer', x: 0, z, target: { x: 0, z: z > 0 ? -8 : 8 }, fixed: false, pursuing: false },
    speed, waited: 0, waitedInside: 0, doneAt: Infinity,
  });

  /** Frames as the managers run them: bodies, turns, then hold, advance and steer. */
  function simulate(walkers: readonly Walker[], chokepoints: readonly Chokepoint[], dt: number, seconds = 40): void {
    const turns = new TurnTaking(chokepoints);
    const grid = new CrowdGrid();
    for (let i = 1; i <= frames(seconds, dt); i++) {
      const bodies = walkers.map(({ s, in: w }): CrowdBody => {
        const to = w.target ? Math.sign(w.target.z - w.z) : 0;
        return { ...w, ...displaced(s, w.x, w.z), heading: to === 0 ? null : { x: 0, z: to } };
      });
      grid.rebuild(bodies);
      const waiting = turns.step(dt, bodies);
      const ctx: CrowdContext = {
        grid, floor: FLOOR, player: null, chokepoints, waiting, stepAside: new Map(), ghosts: new Set(),
      };
      walkers.forEach((w, k) => {
        if (waiting.has(w.in.id)) {
          w.waited += dt;
          if (chokepoints.some((c) => Math.hypot(bodies[k].x - c.x, bodies[k].z - c.z) <= CHOKE_RADIUS_M)) w.waitedInside += dt;
        }
        if (!crowdHold(w.s, w.in, ctx, dt) && w.in.target) {
          const left = w.in.target.z - w.in.z;
          w.in.z += Math.sign(left) * Math.min(Math.abs(left), w.speed * dt);
          if (w.in.z === w.in.target.z) {
            w.in.target = null;
            w.doneAt = i * dt;
          }
        }
        stepSteer(w.s, w.in, ctx, dt);
      });
    }
  }
  const DOOR: readonly Chokepoint[] = [{ id: 'door', x: 0, z: 0 }];

  it.each([1 / 60, 0.05])('nobody waits longer than 3 s, frames of %f s', (dt) => {
    for (const spacing of [0.4, 0.55, 0.7, 0.9]) {
      const queue = [1, 2, 3].map((k) => walker(`q${k}`, 2 + k * spacing));
      simulate([walker('holder', 0, 0), ...queue], DOOR, dt);
      const both = [0, 1, 2, 3].flatMap((k) => [walker(`n${k}`, 2 + k * spacing), walker(`s${k}`, -2 - k * spacing)]);
      simulate(both, DOOR, dt);
      for (const w of [...queue, ...both]) {
        expect(w.waited, `${w.in.id}, spacing ${spacing}`).toBeLessThan(TURN_MAX_WAIT_S + 2 * dt);
        expect(w.doneAt).toBeLessThan(40);
      }
    }
  });

  it.each([1 / 60, 0.05])('points close together don\'t lock opposed walkers, frames of %f s', (dt) => {
    for (const apart of [1.5, 1.75, 2.25]) {
      const points = [{ id: 'p', x: 0, z: -apart / 2 }, { id: 'q', x: 0, z: apart / 2 }];
      const pair = [walker('a', -4), walker('b', 4)];
      simulate(pair, points, dt);
      for (const w of pair) {
        expect(w.waitedInside, `${w.in.id}, ${apart} m apart`).toBe(0);
        expect(w.waited).toBeLessThan(1);
        expect(w.doneAt).toBeLessThan(12 / WALK_MPS + 1);
      }
    }
  });
});

describe('PlayerBlockTracker', () => {
  const PLAYER: XZ = { x: 0, z: 0 };
  const STUCK: PlayerMoveSample = { desired: { x: 0, z: 0.16 }, moved: { x: 0, z: 0 } };
  const FREE: PlayerMoveSample = { desired: { x: 0, z: 0.16 }, moved: { x: 0, z: 0.16 } };

  /** Runs whole frames and returns the times at which a step-aside fired. */
  function run(
    t: PlayerBlockTracker, seconds: number, move: PlayerMoveSample | null, bodies: readonly CrowdBody[], dt = DT,
  ): number[] {
    const fired: number[] = [];
    for (let i = 1; i <= frames(seconds, dt); i++) if (t.step(dt, PLAYER, move, bodies).stepAside.size > 0) fired.push(i * dt);
    return fired;
  }
  const ghosts = (t: PlayerBlockTracker, bodies: readonly CrowdBody[], player = PLAYER): string[] =>
    [...t.step(0, player, null, bodies).ghosts].sort();

  it.each([1 / 60, 0.05, 0.1])('a boxed-in player is free by 3 s, frames of %f s', (dt) => {
    const t = new PlayerBlockTracker();
    const bodies = [body('customer_1', 0, 0.7), body('customer_2', 0.5, 0.5, { fixed: true })];
    for (let i = 1; i <= frames(GHOST_AFTER_S, dt); i++) {
      const { stepAside, ghosts: now } = t.step(dt, PLAYER, STUCK, bodies);
      if (i === frames(STEP_ASIDE_AFTER_S, dt)) {
        expect([...stepAside]).toEqual([['customer_1', { x: -1, z: 0 }]]);
      } else {
        expect(stepAside.size).toBe(0);
      }
      expect([...now]).toEqual(i === frames(GHOST_AFTER_S, dt) ? ['customer_1', 'customer_2'] : []);
    }
    // One is clear at once, but both stay for 2 s; the other stays until it is clear.
    bodies[0].z = 3;
    for (let i = 1; i < frames(GHOST_MIN_SECONDS, dt); i++) {
      expect(t.step(dt, PLAYER, FREE, bodies).ghosts.size).toBe(2);
    }
    expect([...t.step(dt, PLAYER, FREE, bodies).ghosts]).toEqual(['customer_2']);
    run(t, 5, null, bodies, dt);
    expect(ghosts(t, bodies)).toEqual(['customer_2']);
    const away: XZ = { x: 0.5, z: 0.5 - GHOST_RELEASE_M };
    expect([...t.step(dt, { x: 0.5, z: away.z + 0.01 }, FREE, bodies).ghosts]).toEqual(['customer_2']);
    expect(t.step(dt, away, FREE, bodies).ghosts.size).toBe(0);
  });

  it('blockers step to their own side of the player\'s line', () => {
    const t = new PlayerBlockTracker();
    const move: PlayerMoveSample = { desired: { x: 0.16, z: 0 }, moved: { x: 0.04, z: 0 } };
    const bodies = [body('left', 0.6, -0.2), body('right', 0.6, 0.2), body('behind', -0.6, 0), body('far', 0.85, 0)];
    let asides: ReadonlyMap<string, XZ> = new Map();
    for (let i = 0; i < frames(STEP_ASIDE_AFTER_S, DT); i++) asides = t.step(DT, PLAYER, move, bodies).stepAside;
    expect([...asides]).toEqual([['left', { x: 0, z: -1 }], ['right', { x: 0, z: 1 }]]);
  });

  it('moving freely resets the block clock after 0.3 s', () => {
    const bodies = [body('customer_1', 0, 0.7)];
    for (const pause of [FREE, null]) {
      const short = new PlayerBlockTracker();
      run(short, 1.4, STUCK, bodies);
      run(short, 0.25, pause, bodies);
      expect(run(short, 0.1, STUCK, bodies)).toHaveLength(1);

      const long = new PlayerBlockTracker();
      run(long, 1.4, STUCK, bodies);
      run(long, 0.3, pause, bodies);
      expect(run(long, 1.45, STUCK, bodies)).toEqual([]);
      expect(run(long, 0.05, STUCK, bodies)).toHaveLength(1);
    }
  });

  it('the clock keeps running while the player tries other ways out', () => {
    const t = new PlayerBlockTracker();
    const bodies = [body('ahead', 0, 0.7), body('behind', 0, -0.7)];
    const back: PlayerMoveSample = { desired: { x: 0, z: -0.16 }, moved: { x: 0, z: 0 } };
    for (let i = 0; i < 3; i++) {
      run(t, 0.5, STUCK, bodies);
      run(t, 0.5, back, bodies);
    }
    expect(ghosts(t, bodies)).toEqual(['behind']);
    // Still stuck the other way: that blocker goes at once.
    run(t, DT, STUCK, bodies);
    expect(ghosts(t, bodies)).toEqual(['ahead', 'behind']);
  });

  it('a wall alone, or a wall with a ghost in front, never counts as a block', () => {
    const t = new PlayerBlockTracker();
    expect(run(t, 10, STUCK, [])).toEqual([]);
    const bodies = [body('customer_1', 0, 0.7)];
    expect(run(t, 3, STUCK, bodies)).toHaveLength(1);
    expect(run(t, 10, STUCK, bodies)).toEqual([]);
    expect(ghosts(t, bodies)).toEqual(['customer_1']);
  });

  it('a body that disappears is no longer a ghost, and reset clears everything', () => {
    const t = new PlayerBlockTracker();
    const bodies = [body('customer_1', 0, 0.7), body('customer_2', 0.1, 0.7)];
    run(t, 3, STUCK, bodies);
    expect([...t.step(DT, PLAYER, null, [bodies[0]]).ghosts]).toEqual(['customer_1']);
    t.reset();
    expect(ghosts(t, bodies)).toEqual([]);
    expect(run(t, 1.45, STUCK, bodies)).toEqual([]);
    expect(run(t, 0.05, STUCK, bodies)).toHaveLength(1);
  });

  it('a frame of 0 s advances no clock and repeats no step-aside', () => {
    const t = new PlayerBlockTracker();
    const bodies = [body('customer_1', 0, 0.7)];
    for (let i = 0; i < 500; i++) expect(t.step(0, PLAYER, STUCK, bodies).stepAside.size).toBe(0);
    run(t, STEP_ASIDE_AFTER_S, STUCK, bodies);
    expect(t.step(0, PLAYER, STUCK, bodies).stepAside.size).toBe(0);
  });
});

describe('a player pressing between two standing bodies', () => {
  const PLAYER_RADIUS_M = 0.35;
  const STEP_M = 0.16;

  /** Moves a disc by (vx, vz), sliding along the discs it meets. `reach` is the distance between centres at contact. */
  function slide(p: XZ, vx: number, vz: number, discs: readonly XZ[], reach: number): XZ {
    let { x, z } = p;
    let left = 1;
    const wx = vx;
    const wz = vz;
    const normals: XZ[] = [];
    for (let pass = 0; pass < 4; pass++) {
      let hit: XZ | null = null;
      let first = 1;
      for (const d of discs) {
        const rx = x - d.x;
        const rz = z - d.z;
        const b = rx * vx + rz * vz;
        if (b >= -1e-12) continue; // moving away
        const a = vx * vx + vz * vz;
        const root = b * b - a * (rx * rx + rz * rz - reach * reach);
        if (root < 0) continue;
        const t = Math.max(0, (-b - Math.sqrt(root)) / a);
        if (t < first) {
          first = t;
          hit = d;
        }
      }
      x += vx * first;
      z += vz * first;
      if (!hit) break;
      const len = Math.hypot(x - hit.x, z - hit.z);
      const n = { x: (x - hit.x) / len, z: (z - hit.z) / len };
      // What is left of the push, less its part into this disc.
      left *= 1 - first;
      const into = wx * n.x + wz * n.z;
      vx = (wx - into * n.x) * left;
      vz = (wz - into * n.z) * left;
      // Sliding off one disc into another already touched: wedged.
      if (normals.some((m) => vx * m.x + vz * m.z < -1e-12)) break;
      normals.push(n);
    }
    return { x, z };
  }

  /** Presses +Z from z = -1.5 for 8 s. A ghost no longer stops the player. */
  function press(spacing: number, startX: number, skin: number) {
    const reach = PLAYER_RADIUS_M + CROWD_BODY_RADIUS_M + skin;
    const pair = [body('left', spacing / 2, 0), body('right', -spacing / 2, 0)];
    const level = body('level', 0, 0);
    const behind = body('behind', 0, 0);
    const t = new PlayerBlockTracker();
    const picked = new Set<string>();
    let player: XZ = { x: startX, z: -1.5 };
    let solid: readonly CrowdBody[] = pair;
    let stopped = 0;
    let longest = 0;
    let asideAt: number | null = null;
    let ghostAt: number | null = null;
    let stopDot = 1;
    for (let i = 0; i < frames(8, DT); i++) {
      const next = slide(player, 0, STEP_M, solid, reach);
      const moved = { x: next.x - player.x, z: next.z - player.z };
      player = next;
      stopped = Math.hypot(moved.x, moved.z) < BLOCK_MOVED_RATIO * STEP_M ? stopped + DT : 0;
      longest = Math.max(longest, stopped);
      if (stopped > 1) stopDot = Math.min(stopDot, -player.z / Math.hypot(player.x - spacing / 2, player.z));
      Object.assign(level, { x: player.x + 0.7, z: player.z });
      Object.assign(behind, { x: player.x - 0.6, z: player.z - 0.3 });
      const { stepAside, ghosts } = t.step(DT, player, { desired: { x: 0, z: STEP_M }, moved }, [...pair, level, behind]);
      for (const id of [...stepAside.keys(), ...ghosts]) picked.add(id);
      if (stepAside.size > 0) asideAt ??= stopped;
      if (ghosts.size > 0) ghostAt ??= stopped;
      solid = pair.filter((b) => !ghosts.has(b.id));
    }
    return { longest, asideAt, ghostAt, stopDot, picked: [...picked].sort(), through: player.z > 1 };
  }

  const SPACINGS = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.25, 1.26, 1.28, 1.29, 1.295, 1.3, 1.35, 1.38, 1.39, 1.41];

  // The player's character controller keeps a gap of 0.05 m.
  it.each([0, 0.05])('is freed whenever really stopped, contact gap %f m', (skin) => {
    for (const spacing of SPACINGS) {
      const r = press(spacing, 0, skin);
      const where = `spacing ${spacing}`;
      expect(r.through, where).toBe(true);
      if (spacing >= 2 * (PLAYER_RADIUS_M + CROWD_BODY_RADIUS_M + skin)) {
        expect(r.picked, where).toEqual([]); // room to walk through
        continue;
      }
      expect(r.asideAt, where).toBeCloseTo(STEP_ASIDE_AFTER_S);
      expect(r.ghostAt, where).toBeCloseTo(GHOST_AFTER_S);
      expect(r.longest, where).toBeCloseTo(GHOST_AFTER_S);
      expect(r.picked, where).toEqual(['left', 'right']);
    }
  });

  it('is freed when it slid off one body into the pocket, both bodies almost beside it', () => {
    for (const startX of [0.1, -0.1, 0.3]) {
      const r = press(1.28, startX, 0);
      expect(r.stopDot).toBeLessThan(0.2);
      expect(r.asideAt).toBeGreaterThan(0);
      expect(r.asideAt).toBeLessThan(STEP_ASIDE_AFTER_S + 1e-6);
      expect(r.longest).toBeLessThan(GHOST_AFTER_S + 1e-6);
      expect(r.picked).toEqual(['left', 'right']);
      expect(r.through).toBe(true);
    }
  });
});

describe('pursuitStepAsides', () => {
  const chaser = body('guard_0', 0, 0, { kind: 'guard', heading: NORTH, pursuing: true });

  it('pursuitStepAsides clears customers in a pursuing guard\'s line only', () => {
    const asides = pursuitStepAsides([
      chaser,
      body('near', 0.2, 1.5), body('right', -0.2, 1.5), body('level', 0, 1),
      body('far', 0, 2.5), body('beside', 1, 1), body('behind', 0, -1),
      body('seated', 0.2, 1, { fixed: true }), body('worker_0', 0.2, 1, { kind: 'worker' }),
      body('guard_1', 0.2, 1, { kind: 'guard' }),
    ]);
    expect([...asides]).toEqual([['near', { x: 1, z: 0 }], ['right', { x: -1, z: 0 }], ['level', { x: -1, z: 0 }]]);
  });

  it('a guard who isn\'t pursuing, or stands still, clears nobody', () => {
    const customer = body('near', 0.2, 1.5);
    expect(pursuitStepAsides([{ ...chaser, pursuing: false }, customer]).size).toBe(0);
    expect(pursuitStepAsides([{ ...chaser, heading: null }, customer]).size).toBe(0);
  });
});

describe('findOnePersonGaps', () => {
  const wall = (x: number, hx: number, hz: number): StaticBoxLike => ({ x, y: 1, z: 0, hx, hy: 1, hz });
  /** Two boxes leaving a slot of this width around x = 0. */
  const slot = (width: number, hz = 0.2): StaticObstacleGrid =>
    new StaticObstacleGrid([wall(-width / 2 - 2, 2, hz), wall(width / 2 + 2, 2, hz)]);
  const THROUGH: readonly [XZ, XZ] = [{ x: 0, z: -4 }, { x: 0, z: 4 }];

  it('findOnePersonGaps finds a 1.0 m slot once and ignores doorways and open floor', () => {
    const edges = [THROUGH, [THROUGH[1], THROUGH[0]], [{ x: 0.2, z: -4 }, { x: 0.2, z: 4 }]] as const;
    const gaps = findOnePersonGaps(edges, slot(1), []);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].id).toBe('gap_0');
    expect(gaps[0].x).toBeCloseTo(0);
    expect(gaps[0].z).toBeCloseTo(0);
    expect(findOnePersonGaps(edges, slot(1), [{ x: 0, z: 0.5 }])).toEqual([]);
    expect(findOnePersonGaps(edges, slot(3), [])).toEqual([]);
    expect(findOnePersonGaps(edges, new StaticObstacleGrid([]), [])).toEqual([]);
  });

  it('marks a long narrow passage along its length, never closer than the merge distance', () => {
    const gaps = findOnePersonGaps([THROUGH], slot(1, 2), []);
    expect(gaps.map((g) => g.id)).toEqual(['gap_0', 'gap_1']);
    // Each end is known to within a sample.
    expect(Math.abs(gaps[0].z + 1)).toBeLessThan(0.25);
    expect(Math.abs(gaps[1].z - 1)).toBeLessThan(0.25);
  });

  it('works on slanted edges and skips an edge of no length', () => {
    const floor = slot(1, 0.5);
    expect(findOnePersonGaps([[{ x: -0.5, z: -3 }, { x: 0.5, z: 3 }]], floor, [])).toHaveLength(1);
    expect(findOnePersonGaps([[{ x: 0, z: 0 }, { x: 0, z: 0 }]], floor, [])).toEqual([]);
  });
});
