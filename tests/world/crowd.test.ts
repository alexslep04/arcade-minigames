import { describe, expect, it } from 'vitest';
import {
  CROWD_BODY_RADIUS_M,
  CrowdGrid,
  LANE_OFFSET_M,
  MAX_STEER_OFFSET_M,
  STATIC_GRID_BOUNDS,
  STEER_EASE_MPS,
  STEP_ASIDE_M,
  StaticObstacleGrid,
  createSteerState,
  crowdHold,
  displaced,
  stepSteer,
  type CrowdBody,
  type CrowdContext,
  type StaticBoxLike,
  type SteerInput,
  type SteerState,
  type XZ,
} from '../../src/world/crowd';
import { AREA_SPECS } from '../../src/world/doorRegistry';
import { createGuardNavigationGraph, createWorkerNavigationGraph } from '../../src/world/scene';
import crowdSource from '../../src/world/crowd.ts?raw';

const DT = 0.05;
const WALK_MPS = 1.6;
const OPEN_FLOOR = new StaticObstacleGrid([]);

const body = (id: string, x: number, z: number, over: Partial<CrowdBody> = {}): CrowdBody => ({
  id, kind: 'customer', x, z, heading: null, fixed: false, pursuing: false, ...over,
});

const input = (id: string, x: number, z: number, over: Partial<SteerInput> = {}): SteerInput => ({
  id, kind: 'customer', x, z, target: null, fixed: false, pursuing: false, ...over,
});

function context(bodies: readonly CrowdBody[] = [], over: Partial<CrowdContext> = {}): CrowdContext {
  const grid = new CrowdGrid();
  grid.rebuild(bodies);
  return {
    grid, floor: OPEN_FLOOR, player: null, chokepoints: [],
    waiting: new Set(), stepAside: new Map(), ghosts: new Set(), ...over,
  };
}

interface Walker { s: SteerState; in: SteerInput; speed?: number }

const walker = (id: string, x: number, z: number, over: Partial<SteerInput> = {}): Walker =>
  ({ s: createSteerState(x, z), in: input(id, x, z, over) });

const at = (w: Walker): XZ => displaced(w.s, w.in.x, w.in.z);
const gap = (a: XZ, b: XZ): number => Math.hypot(a.x - b.x, a.z - b.z);

/** One frame as the managers run it: one grid for everybody, then hold, advance and steer each walker. */
function frame(walkers: readonly Walker[], over: Partial<CrowdContext> = {}, dt = DT): void {
  const ctx = context(walkers.map((w) => {
    const t = w.in.target;
    const d = t ? Math.hypot(t.x - w.in.x, t.z - w.in.z) : 0;
    const heading = t && d > 0 ? { x: (t.x - w.in.x) / d, z: (t.z - w.in.z) / d } : null;
    return { ...w.in, ...at(w), heading };
  }), over);
  for (const w of walkers) {
    const t = w.in.target;
    if (!crowdHold(w.s, w.in, ctx, dt) && t) {
      const dx = t.x - w.in.x;
      const dz = t.z - w.in.z;
      const d = Math.hypot(dx, dz);
      const k = d > 0 ? Math.min(1, ((w.speed ?? WALK_MPS) * dt) / d) : 0;
      w.in.x += dx * k;
      w.in.z += dz * k;
    }
    stepSteer(w.s, w.in, ctx, dt);
  }
}

describe('crowd grids', () => {
  it('CrowdGrid finds neighbours across cell borders and nothing beyond the radius', () => {
    const grid = new CrowdGrid();
    grid.rebuild([body('a', 0, 0), body('b', 0.95, 0), body('c', 1.05, 0), body('d', 3, 0)]);
    const ids = (x: number, z: number, r: number): string[] => grid.near(x, z, r).map((b) => b.id);
    expect(ids(0, 0, 1)).toEqual(['a', 'b']);
    expect(ids(1, 0, 0.1)).toEqual(['b', 'c']);
    expect(ids(2, 0, 1)).toEqual(['c', 'd']); // d sits exactly on the radius
  });

  it('CrowdGrid keeps insertion order, reuses the out array and forgets the last frame', () => {
    const grid = new CrowdGrid();
    grid.rebuild([body('late', 0.5, 0.5), body('west', -0.5, -0.5), body('same', 0.4, 0.4), body('north', 0.5, -0.5)]);
    const out = [body('stale', 0, 0)];
    expect(grid.near(0, 0, 2, out)).toBe(out);
    expect(out.map((b) => b.id)).toEqual(['late', 'west', 'same', 'north']);
    grid.rebuild([body('only', -20, 20)]);
    expect(grid.near(0, 0, 2, out)).toEqual([]);
    expect(grid.near(-20, 20, 0).map((b) => b.id)).toEqual(['only']);
  });

  it('StaticObstacleGrid blocks discs against tall boxes only', () => {
    const floor: StaticBoxLike = { x: 0, y: -0.3, z: 0, hx: 20, hy: 0.25, hz: 16 };
    const mat: StaticBoxLike = { x: 4, y: 0.04, z: 0, hx: 1, hy: 0.04, hz: 1 };
    const lintel: StaticBoxLike = { x: 8, y: 2.4, z: 0, hx: 1, hy: 0.4, hz: 1 };
    const open = new StaticObstacleGrid([floor, mat, lintel]);
    for (let x = -15; x <= 15; x += 0.5) expect(open.blockedDisc(x, 0, 0.3)).toBe(false);

    const counter = new StaticObstacleGrid([floor, { x: 0, y: 0.55, z: 0, hx: 1, hy: 0.55, hz: 0.3 }]);
    expect(counter.blockedDisc(0, 0.55, 0.3)).toBe(true);
    expect(counter.blockedDisc(0, 0.65, 0.3)).toBe(false);
    expect(counter.blockedDisc(0, 0, 0.05)).toBe(true);
    expect(counter.blockedDisc(1.25, 0.55, 0.3)).toBe(false); // past the corner, not just past the faces
    expect(counter.blockedDisc(50, 0, 0.3)).toBe(true);
    expect(counter.blockedDisc(NaN, 5, 0.3)).toBe(true);
    expect(counter.blockedDisc(5, NaN, 0.3)).toBe(true);
    expect(counter.blockedDisc(5, 5, NaN)).toBe(true);
    expect(counter.blockedDisc(STATIC_GRID_BOUNDS.maxX - 0.2, 0, 0.3)).toBe(true);
  });

  it('the grid covers every area and every nav node, a body and all', () => {
    const { minX, maxX, minZ, maxZ } = STATIC_GRID_BOUNDS;
    const points = [
      ...AREA_SPECS.flatMap(({ id, bounds }) => bounds.flatMap((r) =>
        [{ at: id, x: r.minX, z: r.minZ }, { at: id, x: r.maxX, z: r.maxZ }])),
      ...createGuardNavigationGraph().map(({ x, z }, i) => ({ at: `guard node ${i}`, x, z })),
      ...createWorkerNavigationGraph().map(({ x, z }, i) => ({ at: `worker node ${i}`, x, z })),
      // V4E's casino restroom: a point outside the grid counts as blocked.
      { at: 'the casino restroom', x: 36.1, z: -10 },
    ];
    const M = CROWD_BODY_RADIUS_M;
    expect(points.filter(({ x, z }) => !(x - M >= minX && x + M <= maxX && z - M >= minZ && z + M <= maxZ))).toEqual([]);
  });

  it('a wall thinner than a cell still blocks', () => {
    const thin = new StaticObstacleGrid([{ x: 0.05, y: 1, z: 0, hx: 0.01, hy: 1, hz: 2 }]);
    expect(thin.blockedDisc(0.05, 0, 0.02)).toBe(true);
    expect(thin.blockedDisc(0.25, 0, 0.3)).toBe(true);
    expect(thin.blockedDisc(0.5, 0, 0.3)).toBe(false);
  });

  it('clearWidth measures a 1.2 m gap between two walls', () => {
    const walls = new StaticObstacleGrid([
      { x: -1.1, y: 1, z: 0, hx: 0.5, hy: 1, hz: 2 },
      { x: 1.1, y: 1, z: 0, hx: 0.5, hy: 1, hz: 2 },
    ]);
    expect(Math.abs(walls.clearWidth(0, 0, 1, 0, 3) - 1.2)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(walls.clearWidth(0.4, 0, -1, 0, 3) - 1.2)).toBeLessThanOrEqual(0.1);
    expect(walls.clearWidth(0, 0, 0, 1, 3)).toBeCloseTo(6, 5);
    expect(walls.clearWidth(1.1, 0, 1, 0, 3)).toBe(0);
  });
});

/** Walkers on one straight route, 60 m long: the closest any two came, and what happened after `settleS`. */
function walkInFile(starts: readonly { back: number; speed?: number }[], seconds: number, settleS: number, dt: number) {
  const walkers = starts.map(({ back, speed }, i): Walker => (
    { ...walker(`customer_${i}`, 0, -28 - back, { target: { x: 0, z: 32 } }), speed }));
  const result = { min: Infinity, settledMin: Infinity, settledMove: 0, under055: 0, walkers };
  for (let i = 0; i * dt < seconds; i++) {
    const before = walkers.map((w) => ({ x: w.s.ox, z: w.s.oz }));
    frame(walkers, {}, dt);
    let closest = Infinity;
    walkers.forEach((w, a) => {
      for (const other of walkers.slice(a + 1)) closest = Math.min(closest, gap(at(w), at(other)));
    });
    result.min = Math.min(result.min, closest);
    if (closest < 0.55) result.under055 += dt;
    if (i * dt < settleS) continue;
    result.settledMin = Math.min(result.settledMin, closest);
    walkers.forEach((w, a) => {
      result.settledMove = Math.max(result.settledMove, gap({ x: w.s.ox, z: w.s.oz }, before[a]));
    });
  }
  return result;
}

describe.each([1 / 60, DT])('walkers in file, frames of %f s', (dt) => {
  it('two at one speed, 0.4 m apart, draw apart and settle', () => {
    const r = walkInFile([{ back: 0 }, { back: 0.4 }], 15, 5, dt);
    expect(r.min).toBeGreaterThan(0.4); // never closer than they started
    expect(r.settledMin).toBeGreaterThanOrEqual(0.69);
    expect(r.settledMove).toBeLessThan(0.001);
    for (const w of r.walkers) expect(w.s.ox).toBeCloseTo(-LANE_OFFSET_M, 2); // both back in the lane
  });

  it('a slightly faster follower passes without overlapping for long', () => {
    const near = walkInFile([{ back: 0 }, { back: 0.4, speed: 1.8 }], 12, 5, dt);
    expect(near.min).toBeGreaterThan(0.4);
    expect(near.under055).toBeLessThan(0.3);
    expect(near.walkers[1].in.z).toBeGreaterThan(near.walkers[0].in.z + 1);

    const caughtUp = walkInFile([{ back: 0 }, { back: 1.5, speed: 1.8 }], 15, 5, dt);
    expect(caughtUp.min).toBeGreaterThanOrEqual(0.64);
    expect(caughtUp.walkers[1].in.z).toBeGreaterThan(caughtUp.walkers[0].in.z + 1);
  });

  it('three in file stay stable', () => {
    const r = walkInFile([{ back: 0 }, { back: 0.4 }, { back: 0.8 }], 15, 5, dt);
    expect(r.min).toBeGreaterThan(0.4);
    expect(r.settledMin).toBeGreaterThanOrEqual(0.65);
    expect(r.settledMove).toBeLessThan(0.001);
  });
});

describe('steering', () => {
  it('two walkers on one line keep to their right and pass 0.7 m apart', () => {
    const a = walker('customer_0', 0, -5, { target: { x: 0, z: 5 } });
    const b = walker('customer_1', 0, 5, { target: { x: 0, z: -5 } });
    let closest = Infinity;
    let aOx = 0;
    let bOx = 0;
    for (let t = 0; t < 6; t += DT) {
      frame([a, b]);
      const d = gap(at(a), at(b));
      if (d < closest) { closest = d; aOx = a.s.ox; bOx = b.s.ox; }
    }
    expect(closest).toBeGreaterThanOrEqual(0.65);
    expect(aOx).toBeCloseTo(-LANE_OFFSET_M, 1);
    expect(bOx).toBeCloseTo(LANE_OFFSET_M, 1);
    expect(a.in.z).toBeGreaterThan(4);
    expect(b.in.z).toBeLessThan(-4);
  });

  it('the lane tapers to zero at the leg ends and near a chokepoint', () => {
    const w = walker('customer_0', 0, 0, { target: { x: 0, z: 10 } });
    const settleAt = (z: number, over: Partial<CrowdContext> = {}): number => {
      w.in.z = z;
      for (let i = 0; i < 40; i++) stepSteer(w.s, w.in, context([], over), DT);
      return Math.hypot(w.s.ox, w.s.oz);
    };
    expect(settleAt(0)).toBe(0);
    expect(settleAt(5)).toBeCloseTo(LANE_OFFSET_M, 6);
    expect(settleAt(9.5)).toBeCloseTo(LANE_OFFSET_M / 2, 6);
    expect(settleAt(10)).toBe(0);
    const chokepoints = [{ id: 'door', x: 0, z: 5 }];
    expect(settleAt(5, { chokepoints })).toBe(0);
    expect(settleAt(5.7, { chokepoints })).toBeCloseTo(0, 6);
    expect(settleAt(6.2, { chokepoints })).toBeCloseTo(LANE_OFFSET_M / 2, 6);
    expect(settleAt(7, { chokepoints })).toBeCloseTo(LANE_OFFSET_M, 6);
  });

  it('a new route point starts a new leg, even when the target object is reused', () => {
    const target = { x: 0, z: 10 };
    const w = walker('customer_0', 0, 5, { target });
    stepSteer(w.s, w.in, context(), DT);
    target.x = 10;
    target.z = 5;
    w.in.z = 5.5;
    stepSteer(w.s, w.in, context(), DT);
    expect(w.s.legFrom).toEqual({ x: 0, z: 5.5 });
    expect(w.s.legTo).toEqual({ x: 10, z: 5 });
    w.in.target = null;
    stepSteer(w.s, w.in, context(), DT);
    expect(w.s.legTo).toBeNull();
  });

  it('separation eases two idle bodies on one point apart, the lower id toward +X', () => {
    const a = walker('customer_0', 0, 0);
    const b = walker('customer_1', 0, 0);
    frame([a, b]);
    expect(gap(at(a), at(b))).toBeCloseTo(2 * STEER_EASE_MPS * DT, 6); // eased, not snapped
    for (let t = 0; t < 2; t += DT) frame([a, b]);
    expect(gap(at(a), at(b))).toBeGreaterThanOrEqual(0.69);
    expect(a.s.ox).toBeGreaterThan(0);
    // Settled, with no jitter.
    const settled = a.s.ox;
    for (let i = 0; i < 10; i++) {
      frame([a, b]);
      expect(a.s.ox).toBeCloseTo(settled, 3);
    }
  });

  it('an idle crowd on one point spreads within the offset cap and settles', () => {
    const crowd = [0, 1, 2, 3].map((i) => walker(`customer_${i}`, i * 0.05, (i % 2) * 0.05));
    const dt = 1 / 60;
    for (let t = 0; t < 5; t += dt) frame(crowd, {}, dt);
    const before = crowd.map(at);
    frame(crowd, {}, dt);
    crowd.forEach((w, i) => {
      expect(Math.hypot(w.s.ox, w.s.oz)).toBeLessThanOrEqual(MAX_STEER_OFFSET_M + 1e-9);
      expect(gap(at(w), before[i])).toBeLessThan(0.001);
      for (const other of crowd.slice(i + 1)) expect(gap(at(w), at(other))).toBeGreaterThan(0.6);
    });
  });

  it('head-on, a walker turns to its right', () => {
    const w = walker('customer_0', 0, 0.5, { target: { x: 0, z: 5 } });
    // At the leg start there is no lane: the sideways move is the separation alone.
    stepSteer(w.s, w.in, context([body('customer_1', 0, 1)]), DT);
    expect(w.s.ox).toBeLessThan(0);
    expect(w.s.oz).toBeCloseTo(0, 9);
  });

  it('idle bodies make room for the player, unless ghosted', () => {
    const w = walker('customer_0', 0, 0);
    for (let i = 0; i < 40; i++) frame([w], { player: { x: 0.4, z: 0 }, ghosts: new Set(['customer_0']) });
    expect(w.s.ox).toBe(0);
    for (let i = 0; i < 40; i++) frame([w], { player: { x: 0.4, z: 0 } });
    expect(w.s.ox).toBeCloseTo(-0.3, 3);
    for (let i = 0; i < 40; i++) frame([w]);
    expect(w.s.ox).toBe(0);
  });

  it('a pursuer ignores customers but not guards', () => {
    const push = (kind: CrowdBody['kind']): number => {
      const w = walker('guard_0', 0, 0, { kind: 'guard', pursuing: true });
      for (let i = 0; i < 40; i++) stepSteer(w.s, w.in, context([body('x', 0.4, 0, { kind })]), DT);
      return w.s.ox;
    };
    expect(push('customer')).toBe(0);
    expect(push('guard')).toBeLessThan(-0.2);
  });

  it('a fixed body keeps a zero offset and is not pushed', () => {
    const seated = walker('customer_0', 0, 0, { fixed: true });
    const idle = walker('customer_1', 0.2, 0);
    for (let t = 0; t < 2; t += DT) {
      frame([seated, idle], { player: { x: -0.3, z: 0 } });
      expect(at(seated)).toEqual({ x: 0, z: 0 });
    }
    expect(gap(at(seated), at(idle))).toBeGreaterThanOrEqual(0.69);
  });

  it('an offset never pushes a body into a wall; the logical position is the fallback', () => {
    // Heading +Z, right is −X: the lane points at a wall face 0.35 m away.
    const floor = new StaticObstacleGrid([{ x: -0.85, y: 1, z: 0, hx: 0.5, hy: 1, hz: 10 }]);
    const w = walker('customer_0', 0, -5, { target: { x: 0, z: 5 } });
    for (let t = 0; t < 5; t += DT) {
      frame([w], { floor });
      const p = at(w);
      expect(floor.blockedDisc(p.x, p.z, CROWD_BODY_RADIUS_M)).toBe(false);
      expect(w.s.ox).toBeCloseTo(0, 9);
    }
    expect(w.in.z).toBeGreaterThan(2);
  });

  it('with half the room the lane settles at half, and an offset already out pulls back from a wall', () => {
    const wall = (faceX: number): StaticObstacleGrid =>
      new StaticObstacleGrid([{ x: faceX - 0.5, y: 1, z: 0, hx: 0.5, hy: 1, hz: 10 }]);
    const w = walker('customer_0', 0, -5, { target: { x: 0, z: 5 } });
    for (let t = 0; t < 3; t += DT) frame([w], { floor: wall(-0.5) });
    expect(w.s.ox).toBeCloseTo(-LANE_OFFSET_M / 2, 6);
    stepSteer(w.s, w.in, context([], { floor: wall(-0.4) }), 0);
    expect(w.s.ox).toBeCloseTo(-LANE_OFFSET_M / 4, 6);
    stepSteer(w.s, w.in, context([], { floor: wall(-0.3) }), 0);
    expect(w.s.ox).toBe(0);
  });

  it('crowdHold: a waiting id, an active step-aside, and the player ahead hold; the player behind does not', () => {
    const s = createSteerState(0, 0);
    const walking = input('customer_0', 0, 0, { target: { x: 0, z: 5 } });
    const ahead = { player: { x: 0, z: 0.6 } };

    expect(crowdHold(s, walking, context(), DT)).toBe(false);
    expect(crowdHold(s, walking, context([], { waiting: new Set(['customer_0']) }), DT)).toBe(true);
    expect(s.playerWait).toBe(0);

    expect(crowdHold(s, walking, context([], ahead), DT)).toBe(true);
    expect(crowdHold(s, walking, context([], ahead), DT)).toBe(true);
    expect(s.playerWait).toBeCloseTo(2 * DT, 9);
    expect(crowdHold(s, walking, context([], { player: { x: 0, z: -0.6 } }), DT)).toBe(false);
    expect(s.playerWait).toBe(0);
    expect(crowdHold(s, walking, context([], { player: { x: 0, z: 0.8 } }), DT)).toBe(false);
    expect(crowdHold(s, walking, context([], { ...ahead, ghosts: new Set(['customer_0']) }), DT)).toBe(false);
    expect(crowdHold(s, { ...walking, pursuing: true }, context([], ahead), DT)).toBe(false);
    expect(crowdHold(s, { ...walking, target: null }, context([], ahead), DT)).toBe(false);

    // The displaced position is what counts.
    s.ox = 0.6;
    expect(crowdHold(s, walking, context([], ahead), DT)).toBe(false);
    s.ox = 0;

    const stepAside = new Map([['customer_0', { x: 1, z: 0 }]]);
    expect(crowdHold(s, walking, context([], { stepAside }), DT)).toBe(true);
    stepSteer(s, walking, context([], { stepAside }), DT);
    expect(crowdHold(s, walking, context(), DT)).toBe(true);
  });

  it('a step-aside moves 0.8 m sideways at 1.6 m/s and holds 2 s', () => {
    const w = walker('customer_0', 0, 0);
    frame([w], { stepAside: new Map([['customer_0', { x: 1, z: 0 }]]) });
    expect(w.s.ox).toBeCloseTo(0.08, 9);
    for (let i = 1; i < 10; i++) frame([w]);
    expect(w.s.ox).toBeCloseTo(STEP_ASIDE_M, 9);
    for (let i = 10; i < 40; i++) {
      expect(crowdHold(w.s, w.in, context(), DT)).toBe(true);
      frame([w]);
      expect(w.s.ox).toBeCloseTo(STEP_ASIDE_M, 9);
    }
    expect(crowdHold(w.s, w.in, context(), DT)).toBe(false);
    frame([w]);
    expect(w.s.ox).toBeCloseTo(STEP_ASIDE_M - STEER_EASE_MPS * DT, 9);
    for (let i = 0; i < 40; i++) frame([w]);
    expect(w.s.ox).toBe(0);
  });

  it.each([1 / 60, 0.1])('a step-aside settles in front of a thin wall, frames of %f s', (dt) => {
    // A stall partition: 0.1 m thick, its face 0.4 m away, clear floor behind it.
    const floor = new StaticObstacleGrid([{ x: 0.45, y: 1, z: 0, hx: 0.05, hy: 1, hz: 3 }]);
    const w = walker('customer_0', 0, 0);
    frame([w], { floor, stepAside: new Map([['customer_0', { x: 1, z: 0 }]]) }, dt);
    let last = w.s.ox;
    for (let t = dt; t < 1.9; t += dt) {
      frame([w], { floor }, dt);
      expect(at(w).x).toBeLessThanOrEqual(0.1 + 1e-5); // never into the wall, nor past it
      if (t > 0.5) expect(w.s.ox).toBeCloseTo(last, 9);
      last = w.s.ox;
    }
  });

  it.each([1 / 60, 0.1])('a step-aside toward a wall with half the room takes the half, frames of %f s', (dt) => {
    const floor = new StaticObstacleGrid([{ x: 0.85, y: 1, z: 0, hx: 0.05, hy: 1, hz: 3 }]);
    const w = walker('customer_0', 0, 0);
    frame([w], { floor, stepAside: new Map([['customer_0', { x: 1, z: 0 }]]) }, dt);
    for (let t = dt; t < 1.5; t += dt) frame([w], { floor }, dt);
    expect(w.s.ox).toBeCloseTo(STEP_ASIDE_M / 2, 9);
  });

  it('a body that becomes fixed drops its step-aside and ignores new ones', () => {
    const w = walker('customer_0', 0, 0);
    const stepAside = new Map([['customer_0', { x: 1, z: 0 }]]);
    frame([w], { stepAside });
    w.in.fixed = true;
    expect(crowdHold(w.s, w.in, context(), DT)).toBe(false);
    expect(crowdHold(w.s, w.in, context([], { stepAside }), DT)).toBe(false);
    for (let i = 0; i < 10; i++) frame([w], { stepAside });
    expect(w.s.asideLeft).toBe(0);
    expect(w.s.ox).toBe(0);
    w.in.fixed = false; // standing up again, nothing is left over
    expect(crowdHold(w.s, w.in, context(), DT)).toBe(false);
    frame([w]);
    expect(w.s.ox).toBe(0);
  });

  it.each([1 / 60, DT, 0.1])('a held walker settles behind a body straight ahead, frames of %f s', (dt) => {
    for (const blocker of ['fixed', 'player'] as const) {
      for (const ahead of [0.2, 0.3, 0.35, 0.4, 0.5, 0.65]) {
        for (const side of [-0.1, 0, 0.1]) {
          const w = walker('customer_0', 0, 0, { target: { x: 0, z: 10 } });
          const settle = (): void => {
            const self = { ...w.in, ...at(w), heading: { x: 0, z: 1 } };
            const spot = { x: side, z: ahead };
            const ctx = blocker === 'fixed'
              ? context([self, body('seated', spot.x, spot.z, { fixed: true })])
              : context([self], { player: spot });
            stepSteer(w.s, w.in, ctx, dt); // the route is held: no advance
          };
          for (let t = 0; t < 8; t += dt) settle();
          let moved = 0;
          for (let i = 0; i < 30; i++) {
            const { ox, oz } = w.s;
            settle();
            moved = Math.max(moved, Math.hypot(w.s.ox - ox, w.s.oz - oz));
          }
          expect(moved, `${blocker} ${ahead} m ahead, ${side} m aside`).toBeLessThan(0.001);
          expect(gap(at(w), { x: side, z: ahead })).toBeGreaterThan(0.95 * Math.hypot(side, ahead));
        }
      }
    }
  });

  it('imports nothing but the floors, so no three and no rapier', () => {
    expect([...crowdSource.matchAll(/\bfrom '([^']+)'/g)].map((m) => m[1])).toEqual(['./floors', './floors']);
    expect(crowdSource).not.toMatch(/^\s*import\s*'|\bimport\(/m);
  });
});
