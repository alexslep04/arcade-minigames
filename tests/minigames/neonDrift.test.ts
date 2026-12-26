import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAR_MAX_SPEED_PX_S,
  CAR_RADIUS_PX,
  CONE_RADIUS_PX,
  createNeonDriftState,
  distanceToTrack,
  NEON_DRIFT_CONES,
  NEON_DRIFT_TRACK,
  NeonDriftMinigame,
  stepNeonDrift,
  TRACK_HALF_WIDTH_PX,
  trackPointAt,
  TRAFFIC_LANE_OFFSET_PX,
  trafficPose,
  type NeonDriftInput,
  type NeonDriftState,
} from '../../src/minigames/neonDrift';
import { ArcadeFrame } from '../../src/minigames/arcadeFrame';
import type { ArcadeMinigame } from '../../src/minigames/types';
import { NEON_DRIFT_CONFIG } from '../../src/sim/config';
import { describeCabinetContract } from './cabinetContract';
import { called, mockSound, mountEnv, type MountEnv } from './sfxHarness';

const STEP = 1 / 120;
const IDLE: NeonDriftInput = { steer: 0, throttle: false, brake: false, drift: false };
const GAS: NeonDriftInput = { ...IDLE, throttle: true };
const DRIFT: NeonDriftInput = { ...GAS, drift: true };

function headingOf(segment: number): number {
  const from = trackPointAt(segment, 0, 0);
  const to = trackPointAt(segment, 1, 0);
  return Math.atan2(to.y - from.y, to.x - from.x);
}

/** Puts the car on the track, driving along the segment at `speed`. */
function place(state: NeonDriftState, segment: number, t: number, speed = 0, offset = 0): void {
  const heading = headingOf(segment);
  state.car = {
    ...trackPointAt(segment, t, offset),
    heading,
    vx: Math.cos(heading) * speed,
    vy: Math.sin(heading) * speed,
  };
}

/** Moves the car from checkpoint to checkpoint, out of reach of any traffic. */
function visit(state: NeonDriftState, waypoints: number[], step: () => void): void {
  for (const waypoint of waypoints) {
    place(state, waypoint, 0);
    state.grace = 1;
    step();
  }
  state.grace = 0;
}

const LAP = [1, 2, 3, 4, 5, 6, 7, 0];

/** Off the outside of the first straight. */
function leaveTrack(state: NeonDriftState): void {
  place(state, 0, 0.5, 0, -(TRACK_HALF_WIDTH_PX - CAR_RADIUS_PX + 1));
}

/** Drifts along segment 0 from `t` for `seconds`, then lets go. From 0.7 it runs into the W1 corner. */
function driftFor(state: NeonDriftState, seconds: number, t = 0.7) {
  place(state, 0, t, CAR_MAX_SPEED_PX_S);
  for (let i = 0; i < Math.round(seconds / STEP); i++) stepNeonDrift(state, STEP, DRIFT);
  return stepNeonDrift(state, STEP, GAS);
}

/** On the last stretch of a lap, at top speed `t` of the way from W7 to the line, without traffic. */
function placeBeforeLine(state: NeonDriftState, t: number): void {
  state.traffic = [];
  state.nextCheckpoint = 0;
  place(state, 7, t, CAR_MAX_SPEED_PX_S);
}

/** Holds a drift until the car crosses the line; returns the step that crossed it. */
function driftOverLine(state: NeonDriftState) {
  for (let i = 0; i < 200; i++) {
    const step = stepNeonDrift(state, STEP, DRIFT);
    if (step.lapCompleted) return step;
    expect(step).toMatchObject({ crashed: false, cleanDrift: false });
  }
  throw new Error('never reached the line');
}

describe('Neon Drift rules', () => {
  it('NEON_DRIFT_CONFIG is { 3, 15, 100, 2, 60, 1.5 }', () => {
    expect(NEON_DRIFT_CONFIG).toEqual({
      laps: 3,
      ticketsPerRing: 15,
      ticketsPerLap: 100,
      ticketsPerCleanDrift: 2,
      timeLimitSeconds: 60,
      crashStallSeconds: 1.5,
    });
  });

  it('opens at a tenth of the first straight, standing still with 60 s', () => {
    const state = createNeonDriftState();
    expect(state.car).toEqual({ x: 128, y: 80, heading: 0, vx: 0, vy: 0 });
    expect(state).toMatchObject({
      nextCheckpoint: 1, laps: 0, timeRemaining: 60, stall: 0, grace: 0, drift: null,
      paidCorners: [], cleanDrifts: 0, baseTickets: 0, gameOver: false, result: null,
    });
  });

  it('the track is a closed loop and every cone and traffic lane lies on it', () => {
    expect(NEON_DRIFT_TRACK).toHaveLength(8);
    expect(trackPointAt(7, 1, 0)).toEqual(NEON_DRIFT_TRACK[0]);
    // The offset is to the right of travel: down the screen on the first straight.
    expect(trackPointAt(0, 0.5, 16)).toEqual({ x: 240, y: 96 });

    expect(NEON_DRIFT_CONES).toHaveLength(6);
    for (const cone of NEON_DRIFT_CONES) {
      const fromCentre = distanceToTrack(cone);
      expect(fromCentre).toBeLessThanOrEqual(TRACK_HALF_WIDTH_PX - CONE_RADIUS_PX);
      expect(fromCentre).toBeGreaterThan(CAR_RADIUS_PX + CONE_RADIUS_PX);
      const freeOnLeft = TRACK_HALF_WIDTH_PX + fromCentre - CONE_RADIUS_PX;
      expect(freeOnLeft).toBeGreaterThanOrEqual(2 * 2 * CAR_RADIUS_PX);
    }
    for (let segment = 0; segment < 8; segment++) {
      for (let t = 0; t <= 1; t += 0.05) {
        const lane = trackPointAt(segment, t, TRAFFIC_LANE_OFFSET_PX);
        expect(distanceToTrack(lane)).toBeLessThanOrEqual(TRACK_HALF_WIDTH_PX - CAR_RADIUS_PX);
      }
    }
  });

  it('traffic starts on segments 2 and 6 and laps the track at 70 px/s without a jump', () => {
    const state = createNeonDriftState();
    const starts = state.traffic.map((car) => trafficPose(car.distance));
    [2, 6].forEach((segment, i) => {
      const lane = trackPointAt(segment, 0, TRAFFIC_LANE_OFFSET_PX);
      expect(starts[i].x).toBeCloseTo(lane.x, 6);
      expect(starts[i].y).toBeCloseTo(lane.y, 6);
    });

    const [before] = state.traffic.map((car) => car.distance);
    stepNeonDrift(state, 0.25, IDLE);
    expect(state.traffic[0].distance - before).toBeCloseTo(17.5, 6);

    let last = trafficPose(0);
    let onTrack = 0;
    for (let distance = 1; distance < 1400; distance++) {
      const next = trafficPose(distance);
      expect(Math.hypot(next.x - last.x, next.y - last.y)).toBeLessThan(3);
      if (distanceToTrack(next) <= TRACK_HALF_WIDTH_PX - CAR_RADIUS_PX) onTrack += 1;
      last = next;
    }
    expect(onTrack).toBe(1399);
  });

  it('drives with the given acceleration, top speed, coasting and brake', () => {
    const speedAfter = (from: number, seconds: number, input: NeonDriftInput) => {
      const state = createNeonDriftState();
      place(state, 0, 0.1, from);
      stepNeonDrift(state, seconds, input);
      return Math.hypot(state.car.vx, state.car.vy);
    };
    expect(speedAfter(0, 0.25, GAS)).toBeCloseTo(40, 6);
    expect(speedAfter(130, 0.25, GAS)).toBeCloseTo(140, 6);
    expect(speedAfter(100, 0.25, IDLE)).toBeCloseTo(85, 6);
    expect(speedAfter(100, 0.25, { ...IDLE, brake: true })).toBeCloseTo(35, 6);
    expect(speedAfter(20, 0.25, { ...IDLE, brake: true })).toBe(0);
  });

  it('a drift turns 1.5 times as fast and slides', () => {
    const turn = (input: NeonDriftInput) => {
      const state = createNeonDriftState();
      place(state, 0, 0.1, 140);
      stepNeonDrift(state, 0.2, { ...input, steer: 1 });
      const { heading, vx, vy } = state.car;
      return { heading, slip: heading - Math.atan2(vy, vx) };
    };
    expect(turn(GAS).heading).toBeCloseTo(0.52, 6);
    expect(turn(DRIFT).heading).toBeCloseTo(0.78, 6);
    expect(turn(DRIFT).slip).toBeGreaterThan(2 * turn(GAS).slip);
  });

  it('each of the 8 rings pays 15, and the finish line adds 100', () => {
    const state = createNeonDriftState();
    const paid: number[] = [];
    const rings: boolean[] = [];
    visit(state, LAP, () => {
      const before = state.baseTickets;
      rings.push(stepNeonDrift(state, STEP, IDLE).ringPassed);
      paid.push(state.baseTickets - before);
      // Staying in the ring pays nothing more.
      expect(stepNeonDrift(state, STEP, IDLE).ringPassed).toBe(false);
    });
    expect(rings).toEqual(Array(8).fill(true));
    expect(paid).toEqual([...Array(7).fill(15), 115]);
    expect(state.baseTickets).toBe(8 * 15 + 100);

    // Every lap pays its rings again.
    visit(state, LAP, () => stepNeonDrift(state, STEP, IDLE));
    expect(state.baseTickets).toBe(2 * (8 * 15 + 100));
  });

  it('a ring out of order pays nothing', () => {
    const state = createNeonDriftState();
    visit(state, [2, 3, 0], () => {
      expect(stepNeonDrift(state, STEP, IDLE).ringPassed).toBe(false);
    });
    expect(state).toMatchObject({ baseTickets: 0, nextCheckpoint: 1 });
  });

  it('passing every checkpoint in order counts a lap', () => {
    const state = createNeonDriftState();
    state.paidCorners = [2, 5];
    const laps: boolean[] = [];
    visit(state, LAP, () => laps.push(stepNeonDrift(state, STEP, IDLE).lapCompleted));
    expect(laps).toEqual([...Array(7).fill(false), true]);
    expect(state).toMatchObject({ laps: 1, baseTickets: 220, nextCheckpoint: 1, paidCorners: [] });
  });

  it('driving backward over the line counts no lap', () => {
    const state = createNeonDriftState();
    visit(state, [7, 0, 7, 6, 7, 0], () => stepNeonDrift(state, STEP, IDLE));
    expect(state).toMatchObject({ laps: 0, baseTickets: 0, nextCheckpoint: 1 });
  });

  it('leaving the track crashes, stalls 1.5 s with the clock running, and respawns at the last checkpoint', () => {
    const state = createNeonDriftState();
    visit(state, [1, 2], () => stepNeonDrift(state, STEP, IDLE));
    leaveTrack(state);
    const clock = state.timeRemaining;
    expect(stepNeonDrift(state, STEP, GAS).crashed).toBe(true);
    const wreck = { ...state.car };

    for (let i = 0; i < 5; i++) expect(stepNeonDrift(state, 0.25, GAS).crashed).toBe(false);
    stepNeonDrift(state, 0.24, GAS);
    expect(state.car).toEqual(wreck);
    expect(clock - state.timeRemaining).toBeCloseTo(1.49 + STEP, 6);

    stepNeonDrift(state, 0.01, GAS);
    expect(state.car).toEqual({ ...NEON_DRIFT_TRACK[2], heading: headingOf(2), vx: 0, vy: 0 });
    expect(state.stall).toBe(0);
  });

  it('a car just inside the edge does not crash', () => {
    const state = createNeonDriftState();
    place(state, 0, 0.5, 0, -(TRACK_HALF_WIDTH_PX - CAR_RADIUS_PX - 1));
    expect(stepNeonDrift(state, STEP, IDLE).crashed).toBe(false);
  });

  it('a respawn keeps the checkpoint and gives 1 s without collisions', () => {
    const state = createNeonDriftState();
    visit(state, [1, 2, 3], () => stepNeonDrift(state, STEP, IDLE));
    leaveTrack(state);
    stepNeonDrift(state, STEP, IDLE);
    for (let i = 0; i < 6; i++) stepNeonDrift(state, 0.25, IDLE);
    expect(state).toMatchObject({ nextCheckpoint: 4, laps: 0, grace: 1 });

    leaveTrack(state);
    for (let i = 0; i < 119; i++) {
      expect(stepNeonDrift(state, STEP, IDLE).crashed).toBe(false);
    }
    stepNeonDrift(state, STEP, IDLE);
    expect(stepNeonDrift(state, STEP, IDLE).crashed).toBe(true);
    expect(state.nextCheckpoint).toBe(4);
  });

  it('a crash before the first checkpoint respawns on the line', () => {
    const state = createNeonDriftState();
    leaveTrack(state);
    stepNeonDrift(state, STEP, IDLE);
    for (let i = 0; i < 6; i++) stepNeonDrift(state, 0.25, IDLE);
    expect(state.car).toMatchObject({ ...NEON_DRIFT_TRACK[0], heading: 0 });
    expect(state.nextCheckpoint).toBe(1);
  });

  it('touching a cone or a traffic car crashes', () => {
    for (const cone of NEON_DRIFT_CONES) {
      const state = createNeonDriftState();
      Object.assign(state.car, { x: cone.x, y: cone.y + 12 });
      expect(stepNeonDrift(state, STEP, IDLE).crashed).toBe(true);
    }
    for (const index of [0, 1]) {
      const state = createNeonDriftState();
      stepNeonDrift(state, 0.25, IDLE);
      const { x, y } = trafficPose(state.traffic[index].distance);
      Object.assign(state.car, { x, y: y + 13 });
      expect(stepNeonDrift(state, STEP, IDLE).crashed).toBe(true);
    }
  });

  it('a 0.25 s frame cannot pass through a cone', () => {
    const state = createNeonDriftState();
    const [cone] = NEON_DRIFT_CONES;
    state.car = { x: cone.x - 20, y: cone.y, heading: 0, vx: CAR_MAX_SPEED_PX_S, vy: 0 };
    expect(stepNeonDrift(state, 0.25, GAS).crashed).toBe(true);
  });

  it('a clean drift through a corner pays 2, once per corner per lap', () => {
    const state = createNeonDriftState();
    expect(driftFor(state, 0.45).cleanDrift).toBe(true);
    // The drift also passes the ring at W1.
    expect(state).toMatchObject({ baseTickets: 17, cleanDrifts: 1, paidCorners: [1], drift: null });
    expect(driftFor(state, 0.45).cleanDrift).toBe(false);
    expect(state.baseTickets).toBe(17);

    // The next lap pays the corner again.
    visit(state, LAP, () => stepNeonDrift(state, STEP, IDLE));
    expect(state).toMatchObject({ laps: 1, baseTickets: 222 });
    expect(driftFor(state, 0.45).cleanDrift).toBe(true);
    expect(state).toMatchObject({ baseTickets: 239, cleanDrifts: 2 });
  });

  it('a drift held over the line is paid in the lap it ends, then counts again', () => {
    const state = createNeonDriftState();
    placeBeforeLine(state, 0);
    expect(driftOverLine(state).cleanDrift).toBe(true);
    expect(state).toMatchObject({ laps: 1, baseTickets: 117, cleanDrifts: 1, paidCorners: [] });

    // Still held: a new drift, near the line and no longer at W7.
    stepNeonDrift(state, STEP, DRIFT);
    expect(state.drift).toEqual({ held: STEP, corners: [0] });
    expect(stepNeonDrift(state, STEP, GAS).cleanDrift).toBe(false);
    expect(state).toMatchObject({ baseTickets: 117, paidCorners: [] });

    // So lap 2 can pay W7 again.
    placeBeforeLine(state, 0);
    expect(driftOverLine(state).cleanDrift).toBe(true);
    expect(state).toMatchObject({ laps: 2, baseTickets: 234, cleanDrifts: 2, paidCorners: [] });
  });

  it('a corner paid before the line is not paid again at the line', () => {
    const state = createNeonDriftState();
    placeBeforeLine(state, 0);
    state.paidCorners = [7, 0];
    expect(driftOverLine(state).cleanDrift).toBe(false);
    expect(state).toMatchObject({ laps: 1, baseTickets: 115, cleanDrifts: 0 });
  });

  it('a drift under 0.4 s at the line is dropped, and its time does not carry over', () => {
    const state = createNeonDriftState();
    // About 0.3 s before the line.
    placeBeforeLine(state, 0.435);
    expect(driftOverLine(state).cleanDrift).toBe(false);
    for (let i = 0; i < 24; i++) stepNeonDrift(state, STEP, DRIFT);
    expect(state.drift!.held).toBeCloseTo(0.2, 6);
    expect(stepNeonDrift(state, STEP, GAS).cleanDrift).toBe(false);
    expect(state).toMatchObject({ laps: 1, baseTickets: 115, cleanDrifts: 0 });
  });

  it('a drift that touches no corner, or is too slow, pays nothing', () => {
    const straight = createNeonDriftState();
    expect(driftFor(straight, 0.45, 0.3).cleanDrift).toBe(false);

    const slow = createNeonDriftState();
    place(slow, 0, 0.8, 65);
    for (let i = 0; i < 60; i++) stepNeonDrift(slow, STEP, { ...IDLE, drift: true });
    expect(slow.drift).toBeNull();
    expect(stepNeonDrift(slow, STEP, IDLE).cleanDrift).toBe(false);
    expect([straight.cleanDrifts, slow.cleanDrifts]).toEqual([0, 0]);
    // The slow car only earned the W1 ring it rolled into.
    expect([straight.baseTickets, slow.baseTickets]).toEqual([0, 15]);
  });

  it('a drift shorter than 0.4 s, or one ending in a crash, pays nothing', () => {
    const short = createNeonDriftState();
    expect(driftFor(short, 0.375).cleanDrift).toBe(false);

    const crashed = createNeonDriftState();
    place(crashed, 0, 0.8, CAR_MAX_SPEED_PX_S);
    let crashes = 0;
    for (let i = 0; i < 120; i++) {
      const step = stepNeonDrift(crashed, STEP, DRIFT);
      expect(step.cleanDrift).toBe(false);
      if (step.crashed) {
        crashes += 1;
        // Long enough and through W1, so only the crash spoils it.
        expect(i * STEP).toBeGreaterThan(0.4);
      }
    }
    expect(crashes).toBe(1);
    expect([short.cleanDrifts, crashed.cleanDrifts]).toEqual([0, 0]);
    // Both reached the W1 ring, and that is all they earned.
    expect([short.baseTickets, crashed.baseTickets]).toEqual([15, 15]);
  });

  it('three laps win; the clock running out ends the race keeping what was earned', () => {
    const won = createNeonDriftState();
    driftFor(won, 0.45);
    const results: unknown[] = [];
    for (let lap = 0; lap < 3; lap++) {
      visit(won, LAP, () => results.push(stepNeonDrift(won, STEP, IDLE).finished));
    }
    expect(results).toEqual([...Array(23).fill(null), 'won']);
    expect(won).toMatchObject({ laps: 3, cleanDrifts: 1, baseTickets: 662, gameOver: true, result: 'won' });
    const ended = structuredClone(won);
    expect(stepNeonDrift(won, 1, GAS)).toEqual({
      crashed: false, ringPassed: false, lapCompleted: false, cleanDrift: false, finished: null,
    });
    expect(won).toEqual(ended);

    const late = createNeonDriftState();
    visit(late, LAP, () => stepNeonDrift(late, STEP, IDLE));
    late.traffic = [];
    place(late, 0, 0.1);
    let elapsed = 8 * STEP;
    while (!late.gameOver) {
      const { finished } = stepNeonDrift(late, STEP, IDLE);
      elapsed += STEP;
      expect(finished).toBe(late.gameOver ? 'timeout' : null);
    }
    expect(elapsed).toBeCloseTo(60, 6);
    expect(late).toMatchObject({ laps: 1, baseTickets: 220, timeRemaining: 0, result: 'timeout' });
  });

  it('a drift still held when the race ends is paid', () => {
    const state = createNeonDriftState();
    state.timeRemaining = 0.45;
    place(state, 0, 0.7, CAR_MAX_SPEED_PX_S);
    stepNeonDrift(state, 0.25, DRIFT);
    expect(stepNeonDrift(state, 0.25, DRIFT)).toMatchObject({ cleanDrift: true, finished: 'timeout' });
    // The W1 ring, then the drift.
    expect(state.baseTickets).toBe(15 + 2);
  });
});

/** A plain driver: it follows the road through the player's inputs only, and slows for corners. */
function steer(state: NeonDriftState): NeonDriftInput {
  const { car } = state;
  const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

  // Where the car is along the track
  let segment = 0;
  let t = 0;
  let nearest = Infinity;
  for (let s = 0; s < 8; s++) {
    for (let u = 0; u < 1; u += 0.02) {
      const p = trackPointAt(s, u, 0);
      const d = Math.hypot(p.x - car.x, p.y - car.y);
      if (d < nearest) [nearest, segment, t] = [d, s, u];
    }
  }
  const lengthOf = (s: number) => {
    const a = trackPointAt(s, 0, 0);
    const b = trackPointAt(s, 1, 0);
    return Math.hypot(b.x - a.x, b.y - a.y);
  };
  const ahead = (distance: number, offset: number) => {
    let s = segment;
    let along = t * lengthOf(s) + distance;
    while (along > lengthOf(s)) {
      along -= lengthOf(s);
      s = (s + 1) % 8;
    }
    return trackPointAt(s, along / lengthOf(s), offset);
  };

  const target = ahead(34, 0);
  const error = wrap(Math.atan2(target.y - car.y, target.x - car.x) - car.heading);
  const speed = Math.hypot(car.vx, car.vy);

  // Brake in time for the next corner.
  const toCorner = (1 - t) * lengthOf(segment);
  const turn = Math.abs(wrap(headingOf((segment + 1) % 8) - headingOf(segment)));
  const cornerSpeed = turn > 1.5 ? 60 : 95;
  let limit = Math.min(140, Math.sqrt(cornerSpeed ** 2 + 2 * 200 * Math.max(0, toCorner - 25)));
  if (Math.abs(error) > 0.6) limit = Math.min(limit, 60);
  // Follow a traffic car instead of passing it.
  for (const { distance } of state.traffic) {
    const other = trafficPose(distance);
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const gap = Math.hypot(dx, dy);
    const isAhead = dx * Math.cos(car.heading) + dy * Math.sin(car.heading) > -20;
    if (isAhead && gap < 90) limit = Math.min(limit, gap < 50 ? 40 : 70);
  }
  return {
    steer: error > 0.04 ? 1 : error < -0.04 ? -1 : 0,
    throttle: speed < limit,
    brake: speed > limit + 8,
    drift: false,
  };
}

describe('Neon Drift is drivable', () => {
  it('a simple driver finishes three laps inside 60 s without a crash', () => {
    const state = createNeonDriftState();
    let crashes = 0;
    while (!state.gameOver) {
      if (stepNeonDrift(state, 1 / 60, steer(state)).crashed) crashes += 1;
    }
    expect(state).toMatchObject({ result: 'won', laps: 3 });
    expect(crashes).toBe(0);
  });
});

const mounted: ArcadeMinigame[] = [];
afterEach(() => {
  for (const game of mounted.splice(0)) game.unmount();
  vi.restoreAllMocks();
});

/** The running race inside a game, for staging a situation that would take long to drive to. */
const raceOf = (game: ArcadeMinigame) => (game as unknown as { state: NeonDriftState }).state;

function stageLap(game: ArcadeMinigame): void {
  visit(raceOf(game), LAP, () => game.update(STEP));
}

function open() {
  const env = mountEnv();
  const sound = mockSound();
  const game = new NeonDriftMinigame(sound, vi.fn());
  game.mount(env.container);
  mounted.push(game);
  return { env, sound, game, state: raceOf(game) };
}

function start() {
  const session = open();
  session.env.press(' ');
  session.env.press(' ', 'keyup');
  session.sound.playRoundStart.mockClear();
  return session;
}

function driveFrames(game: ArcadeMinigame, frames: number): void {
  for (let i = 0; i < frames; i++) game.update(STEP);
}

/** Holds Space through the W1 corner and lets go. */
function stageCleanDrift(game: ArcadeMinigame, env: MountEnv): void {
  place(raceOf(game), 0, 0.7, CAR_MAX_SPEED_PX_S);
  env.press('w');
  env.press(' ');
  driveFrames(game, 54);
  env.press(' ', 'keyup');
  driveFrames(game, 1);
}

describe('Neon Drift cabinet', () => {
  it('a Space held from the start is not a drift', () => {
    const { env, game, state } = open();
    env.press(' ');
    env.press('w');
    place(state, 0, 0.7, CAR_MAX_SPEED_PX_S);
    for (let i = 0; i < 30; i++) {
      env.press(' ', 'keydown', true);
      driveFrames(game, 1);
      expect(state.drift).toBeNull();
    }
    env.press(' ', 'keyup');
    env.press(' ');
    driveFrames(game, 1);
    expect(state.drift).not.toBeNull();
  });

  it('gas held before the starting Space drives at once, without starting the game itself', () => {
    const { env, sound, game, state } = open();
    env.press('w');
    driveFrames(game, 30);
    expect(game.hasStarted()).toBe(false);
    expect(called(sound)).toEqual([]);
    expect(state).toEqual(createNeonDriftState());

    env.press(' ');
    driveFrames(game, 30);
    expect(Math.hypot(state.car.vx, state.car.vy)).toBeCloseTo(40, 6);
  });

  it('a key let go, or a window left, before the start does not drive', () => {
    const { env, game, state } = open();
    env.press('w');
    env.press('w', 'keyup');
    env.press('ArrowUp');
    env.container.ownerDocument.defaultView!.dispatchEvent(new Event('blur'));
    env.press(' ');
    driveFrames(game, 30);
    expect(state.car).toEqual(createNeonDriftState().car);
  });

  it('a clean drift settled by the line shows with the lap in the same frame', () => {
    const { env, sound, game, state } = start();
    const setTickets = vi.spyOn(ArcadeFrame.prototype, 'setTickets');
    const setHint = vi.spyOn(ArcadeFrame.prototype, 'setHint');
    const setPrimaryStat = vi.spyOn(ArcadeFrame.prototype, 'setPrimaryStat');
    placeBeforeLine(state, 0);
    env.press('w');
    env.press(' ');
    for (let i = 0; i < 200 && state.laps === 0; i++) driveFrames(game, 1);

    expect(called(sound).sort()).toEqual(['playCorrect', 'playPoint']);
    expect((game as unknown as { popup: { text: string } }).popup.text).toBe('+117');
    expect(setTickets).toHaveBeenLastCalledWith(117);
    expect(setPrimaryStat).toHaveBeenLastCalledWith('2/3');
    expect(setHint.mock.lastCall![0]).toMatch(/CLEAN DRIFTS 1$/);
  });

  it('each ring shows +15, and the finish line shows its ring and lap as one number', () => {
    const { game, state } = start();
    const texts: string[] = [];
    visit(state, LAP, () => {
      game.update(STEP);
      texts.push((game as unknown as { popup: { text: string } }).popup.text);
    });
    expect(texts).toEqual([...Array(7).fill('+15'), '+115']);
  });

  it.each([
    ['w', 's', 'a', 'd'],
    ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
  ])('%s is gas, %s brake, %s and %s steer', (gas, brake, left, right) => {
    const { env, game, state } = start();
    const speed = () => Math.hypot(state.car.vx, state.car.vy);
    env.press(gas);
    driveFrames(game, 30);
    expect(speed()).toBeCloseTo(40, 6);
    env.press(gas, 'keyup');
    env.press(brake);
    driveFrames(game, 6);
    expect(speed()).toBeCloseTo(27, 6);
    env.press(brake, 'keyup');

    env.press(left);
    driveFrames(game, 12);
    expect(state.car.heading).toBeCloseTo(-0.26, 6);
    env.press(right);
    driveFrames(game, 12);
    expect(state.car.heading).toBeCloseTo(-0.26, 6);
    env.press(left, 'keyup');
    driveFrames(game, 12);
    expect(state.car.heading).toBeCloseTo(0, 6);
  });

  it.each<[string, string, (game: ArcadeMinigame, env: MountEnv) => void]>([
    ['lap', 'playCorrect', stageLap],
    ['clean drift', 'playPoint', stageCleanDrift],
    ['crash', 'playCrash', (game) => {
      leaveTrack(raceOf(game));
      driveFrames(game, 10);
    }],
  ])('a %s plays %s', (_event, method, stage) => {
    const { env, sound, game } = start();
    stage(game, env);
    expect(called(sound)).toEqual([method]);
    expect(sound[method]).toHaveBeenCalledTimes(1);
  });

  it('a win plays playWin; time up plays playLose alone', () => {
    const won = start();
    stageLap(won.game);
    stageLap(won.game);
    won.sound.playCorrect.mockClear();
    stageLap(won.game);
    driveFrames(won.game, 10);
    expect(called(won.sound)).toEqual(['playWin']);
    expect(won.sound.playWin).toHaveBeenCalledTimes(1);

    const late = start();
    late.state.timeRemaining = 0.1;
    leaveTrack(late.state);
    late.game.update(0.25);
    driveFrames(late.game, 10);
    expect(late.state).toMatchObject({ result: 'timeout' });
    expect(late.state.stall).toBeGreaterThan(0);
    expect(called(late.sound)).toEqual(['playLose']);
    expect(late.sound.playLose).toHaveBeenCalledTimes(1);
  });
});

describeCabinetContract('Neon Drift', NeonDriftMinigame, {
  earn(game) {
    stageLap(game);
    return 220;
  },
  finish(game) {
    for (let lap = 0; lap < 3; lap++) stageLap(game);
    return 660;
  },
});
