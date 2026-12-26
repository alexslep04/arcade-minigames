import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArcadeMinigame } from '../../src/minigames/types';
import {
  circuitYAt,
  createWireLevel,
  createWireRunnerState,
  SPARK_RADIUS_PX,
  sparkSteerSpeed,
  stepWireRunner,
  WIRE_INTRO_SECONDS,
  WIRE_LEVEL_LENGTH_PX,
  WIRE_MAX_STEP_PX,
  WIRE_PHYSICS_STEP_SECONDS,
  WIRE_POINT_SPACING_PX,
  WIRE_Y_RANGE,
  wireHalfWidth,
  WireRunnerMinigame,
  wireSpeed,
  type WireRunnerState,
} from '../../src/minigames/wireRunner';
import { WIRE_RUNNER_CONFIG } from '../../src/sim/config';
import { describeCabinetContract } from './cabinetContract';
import { called, mockSound, mountEnv, type MountEnv } from './sfxHarness';

const STEP = WIRE_PHYSICS_STEP_SECONDS;
const LEVELS = Array.from({ length: WIRE_RUNNER_CONFIG.maxLevels }, (_, i) => i + 1);
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

/** Every level drawn with it is flat. */
const flat = () => 0.5;

/** A mulberry32 generator. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Past the intro of level 1, on a flat circuit. */
function running(): WireRunnerState {
  const state = createWireRunnerState(flat);
  state.intro = 0;
  return state;
}

/** Moves the spark to just before the end of its level, on the circuit's centre. */
function nearLevelEnd(state: WireRunnerState): void {
  state.intro = 0;
  state.distance = WIRE_LEVEL_LENGTH_PX - 0.5;
  state.sparkY = circuitYAt(state.level, state.distance);
}

describe('Wire Runner levels', () => {
  it('WIRE_RUNNER_CONFIG is { 15, 10 }', () => {
    expect(WIRE_RUNNER_CONFIG).toEqual({ ticketsPerLevel: 15, maxLevels: 10 });
  });

  it('each level is faster and narrower', () => {
    expect(LEVELS.map(wireSpeed)).toEqual([150, 170, 190, 210, 230, 250, 270, 290, 310, 330]);
    expect(LEVELS.map(wireHalfWidth)).toEqual([46, 43, 40, 37, 34, 31, 28, 25, 22, 22]);
    expect(wireSpeed(11)).toBe(330);
    expect(sparkSteerSpeed(1)).toBeCloseTo(195, 9);
    expect(sparkSteerSpeed(10)).toBeCloseTo(357, 9);
  });

  it('a level is 16 points with a flat lead-in, inside [90, 390], steps ≤ 90', () => {
    const [minY, maxY] = WIRE_Y_RANGE;
    for (const seed of SEEDS) {
      const { points } = createWireLevel(1, seeded(seed));
      expect(points).toHaveLength(16);
      expect((points.length - 1) * WIRE_POINT_SPACING_PX).toBe(WIRE_LEVEL_LENGTH_PX);
      expect(points.slice(0, 2)).toEqual([240, 240]);
      for (let i = 1; i < points.length; i++) {
        expect(points[i]).toBeGreaterThanOrEqual(minY);
        expect(points[i]).toBeLessThanOrEqual(maxY);
        expect(Math.abs(points[i] - points[i - 1])).toBeLessThanOrEqual(WIRE_MAX_STEP_PX);
      }
    }
  });

  it('the circuit is held at the edges of its range', () => {
    expect(createWireLevel(1, () => 0).points.slice(1, 5)).toEqual([240, 150, 90, 90]);
    expect(createWireLevel(1, () => 1).points.slice(1, 5)).toEqual([240, 330, 390, 390]);
  });

  it('createWireLevel draws one value per point after the lead-in', () => {
    const rng = vi.fn(flat);
    expect(createWireLevel(4, rng)).toMatchObject({ level: 4, speed: 210, halfWidth: 37 });
    expect(rng).toHaveBeenCalledTimes(14);
  });

  it('circuitYAt is linear between points and clamped to the ends', () => {
    const level = { ...createWireLevel(1, flat), points: [240, 240, 330, 300] };
    const ys = [-50, 0, 120, 180, 240, 300, 360, 999].map((s) => circuitYAt(level, s));
    expect(ys).toEqual([240, 240, 240, 285, 330, 315, 300, 300]);
  });
});

describe('Wire Runner rules', () => {
  it('starts at level 1 with the spark on the lead-in', () => {
    const rng = vi.fn(flat);
    expect(createWireRunnerState(rng)).toMatchObject({
      level: { level: 1 },
      distance: 0,
      sparkY: 240,
      intro: WIRE_INTRO_SECONDS,
      levelsCleared: 0,
      baseTickets: 0,
      gameOver: false,
      result: null,
    });
    expect(rng).toHaveBeenCalledTimes(14);
  });

  it('the intro holds everything still for 1 s', () => {
    const state = createWireRunnerState(flat);
    for (let i = 0; i < 3; i++) stepWireRunner(state, 0.25, 1, flat);
    stepWireRunner(state, 0.24, 1, flat);
    expect(state).toMatchObject({ distance: 0, sparkY: 240 });
    expect(state.intro).toBeCloseTo(0.01, 9);

    // Only the time left after the intro is played.
    stepWireRunner(state, 0.11, 1, flat);
    expect(state.intro).toBe(0);
    expect(state.distance).toBeCloseTo(15, 9);
    expect(state.sparkY).toBeCloseTo(259.5, 9);
  });

  it('-1 steers up, 1 down, and 0 holds the spark still', () => {
    const state = running();
    stepWireRunner(state, 0.1, -1, flat);
    expect(state.sparkY).toBeCloseTo(220.5, 9);
    stepWireRunner(state, 0.1, 0, flat);
    expect(state.sparkY).toBeCloseTo(220.5, 9);
    stepWireRunner(state, 0.1, 1, flat);
    expect(state.sparkY).toBeCloseTo(240, 9);
    expect(state.distance).toBeCloseTo(45, 9);
  });

  it('the spark touches a wall once its edge passes it', () => {
    const reach = wireHalfWidth(1) - SPARK_RADIUS_PX;
    for (const side of [-1, 1]) {
      const inside = running();
      inside.sparkY = 240 + side * reach;
      expect(stepWireRunner(inside, STEP, 0, flat).touched).toBe(false);

      const outside = running();
      outside.sparkY = 240 + side * (reach + 0.5);
      expect(stepWireRunner(outside, STEP, 0, flat)).toEqual({
        touched: true,
        cleared: false,
        finished: 'touched',
      });
    }
  });

  it('touching a wall ends the run with no further tickets', () => {
    const state = running();
    nearLevelEnd(state);
    // The next level climbs a full step at every point.
    const climb = () => 0;
    expect(stepWireRunner(state, 0.1, 0, climb).cleared).toBe(true);
    let step = stepWireRunner(state, 0.1, 0, climb);
    for (let i = 0; i < 40 && !step.finished; i++) step = stepWireRunner(state, 0.1, 0, climb);

    expect(step).toEqual({ touched: true, cleared: false, finished: 'touched' });
    expect(state).toMatchObject({
      gameOver: true,
      result: 'touched',
      levelsCleared: 1,
      baseTickets: 15,
    });

    const ended = structuredClone(state);
    expect(stepWireRunner(state, 0.25, 1, climb)).toEqual({
      touched: false,
      cleared: false,
      finished: null,
    });
    expect(state).toEqual(ended);
  });

  it('a 0.25 s step still detects a touch inside it', () => {
    const state = running();
    state.level = createWireLevel(10, flat);
    state.level.points[2] = 330;
    state.distance = 199;
    state.sparkY = 299.25;
    // The circuit is back under the spark at the end of the step.
    const endY = circuitYAt(state.level, state.distance + wireSpeed(10) * 0.25);
    expect(Math.abs(endY - state.sparkY)).toBeLessThan(1);

    expect(stepWireRunner(state, 0.25, 0, flat).finished).toBe('touched');
    expect(state.distance).toBeLessThan(240);
  });

  it('clearing a level pays 15 and starts the next on the circuit centre', () => {
    const state = running();
    nearLevelEnd(state);
    state.sparkY = 260;
    const rng = vi.fn(() => 0.75);
    expect(stepWireRunner(state, STEP, 0, rng)).toEqual({
      touched: false,
      cleared: true,
      finished: null,
    });
    expect(rng).toHaveBeenCalledTimes(14);
    expect(state).toMatchObject({
      level: { level: 2, speed: 170, halfWidth: 43 },
      distance: 0,
      sparkY: 240,
      levelsCleared: 1,
      baseTickets: 15,
      gameOver: false,
      result: null,
    });
    expect(state.level.points[2]).toBe(285);
    expect(state.intro).toBeGreaterThan(0.99);
  });

  it('a level ends the moment the spark reaches its end; the rest of the step runs the next intro', () => {
    // A tenth of a pixel to go, and half a pixel from touching the wall.
    for (const dt of [STEP, 0.25]) {
      const state = running();
      state.distance = WIRE_LEVEL_LENGTH_PX - 0.1;
      state.sparkY = 240 + wireHalfWidth(1) - SPARK_RADIUS_PX - 0.5;
      // A whole sub-step would steer 1.6 px, into the wall.
      expect(stepWireRunner(state, dt, 1, flat)).toEqual({
        touched: false,
        cleared: true,
        finished: null,
      });
      expect(state).toMatchObject({ level: { level: 2 }, distance: 0, sparkY: 240 });
      expect(state.intro).toBeCloseTo(WIRE_INTRO_SECONDS - (dt - 0.1 / wireSpeed(1)), 9);
    }
  });

  it('a wall reached before the end of the level still ends the run', () => {
    const state = running();
    state.distance = WIRE_LEVEL_LENGTH_PX - 1;
    state.sparkY = 240 + wireHalfWidth(1) - SPARK_RADIUS_PX - 0.5;
    expect(stepWireRunner(state, STEP, 1, flat).finished).toBe('touched');
  });

  it('a spark a rounding error from the end, or already there, clears the level', () => {
    for (const distance of [1800 - 2 ** -42, 1800 - 1e-9, 1800]) {
      for (const level of LEVELS.slice(0, 9)) {
        const state = running();
        state.level = createWireLevel(level, flat);
        state.distance = distance;
        expect(stepWireRunner(state, 0.25, 0, flat).cleared).toBe(true);
        expect(state).toMatchObject({ level: { level: level + 1 }, distance: 0, levelsCleared: 1 });
        expect(state.intro).toBeCloseTo(WIRE_INTRO_SECONDS - 0.25, 9);
      }
    }
  });

  it('a steering bot clears all ten levels on twenty seeds', () => {
    for (const seed of SEEDS) {
      const rng = seeded(seed);
      const state = createWireRunnerState(rng);
      while (!state.gameOver) {
        const error = circuitYAt(state.level, state.distance + 10) - state.sparkY;
        stepWireRunner(state, 1 / 60, error > 3 ? 1 : error < -3 ? -1 : 0, rng);
      }
      expect(state, `seed ${seed}`).toMatchObject({
        result: 'all_clear',
        levelsCleared: 10,
        baseTickets: 150,
      });
    }
  });
});

const mounted: ArcadeMinigame[] = [];
afterEach(() => {
  for (const game of mounted.splice(0)) game.unmount();
  vi.restoreAllMocks();
});

/** The run inside a game, for staging a situation that would take long to play to. */
const runOf = (game: ArcadeMinigame) => (game as unknown as { state: WireRunnerState }).state;

function open() {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const env = mountEnv();
  const sound = mockSound();
  const game = new WireRunnerMinigame(sound, vi.fn());
  game.mount(env.container);
  mounted.push(game);
  return { env, sound, game, state: runOf(game) };
}

function start() {
  const session = open();
  session.env.press(' ');
  session.env.press(' ', 'keyup');
  session.sound.playRoundStart.mockClear();
  return session;
}

function stageClear(game: ArcadeMinigame): void {
  nearLevelEnd(runOf(game));
  game.update(STEP);
}

/** Every level is flat here, so the spark has to be steered into the wall. */
function steerIntoWall(game: ArcadeMinigame, env: MountEnv): void {
  env.press('w');
  for (let i = 0; i < 8; i++) game.update(0.25);
  env.press('w', 'keyup');
}

describe('Wire Runner cabinet', () => {
  it.each([
    ['w', 's'],
    ['ArrowUp', 'ArrowDown'],
  ])('%s held steers up and %s down; both together hold still', (up, down) => {
    const { env, game, state } = start();
    state.intro = 0;
    env.press(up);
    game.update(0.1);
    expect(state.sparkY).toBeCloseTo(220.5, 9);
    env.press(down);
    game.update(0.1);
    expect(state.sparkY).toBeCloseTo(220.5, 9);
    env.press(up, 'keyup');
    game.update(0.1);
    expect(state.sparkY).toBeCloseTo(240, 9);
    env.press(down, 'keyup');
    game.update(0.1);
    expect(state.sparkY).toBeCloseTo(240, 9);
  });

  it.each([
    ['w', 220.5],
    ['ArrowDown', 259.5],
  ])('%s held before the starting Space steers after the intro, without starting the game', (key, y) => {
    const { env, sound, game, state } = open();
    env.press(key);
    game.update(0.25);
    expect(game.hasStarted()).toBe(false);
    expect(called(sound)).toEqual([]);
    expect(state).toMatchObject({ intro: WIRE_INTRO_SECONDS, distance: 0, sparkY: 240 });

    env.press(' ');
    for (let i = 0; i < 4; i++) game.update(0.25);
    expect(state).toMatchObject({ intro: 0, sparkY: 240 });
    game.update(0.1);
    expect(state.sparkY).toBeCloseTo(y, 9);
  });

  it('a key let go, or a window left, before the start does not steer', () => {
    const { env, game, state } = open();
    env.press('w');
    env.press('w', 'keyup');
    env.press('s');
    env.container.ownerDocument.defaultView!.dispatchEvent(new Event('blur'));
    env.press(' ');
    for (let i = 0; i < 5; i++) game.update(0.25);
    expect(state.distance).toBeGreaterThan(0);
    expect(state.sparkY).toBe(240);
  });

  it('losing the window lets go of the keys', () => {
    const { env, game, state } = start();
    state.intro = 0;
    env.press('w');
    env.container.ownerDocument.defaultView!.dispatchEvent(new Event('blur'));
    game.update(0.1);
    expect(state.sparkY).toBe(240);
  });

  it('a level clear plays playCorrect; the touch plays playLose only; the tenth clear plays playWin only', () => {
    const touched = start();
    stageClear(touched.game);
    // On through the next level's intro and into its play.
    for (let i = 0; i < 6; i++) touched.game.update(0.25);
    expect(touched.state.distance).toBeGreaterThan(0);
    expect(called(touched.sound)).toEqual(['playCorrect']);
    expect(touched.sound.playCorrect).toHaveBeenCalledTimes(1);

    touched.sound.playCorrect.mockClear();
    steerIntoWall(touched.game, touched.env);
    expect(touched.state.result).toBe('touched');
    expect(called(touched.sound)).toEqual(['playLose']);
    expect(touched.sound.playLose).toHaveBeenCalledTimes(1);

    const won = start();
    for (let i = 0; i < 9; i++) stageClear(won.game);
    expect(won.sound.playCorrect).toHaveBeenCalledTimes(9);
    won.sound.playCorrect.mockClear();
    stageClear(won.game);
    for (let i = 0; i < 10; i++) won.game.update(0.1);
    expect(won.state).toMatchObject({ result: 'all_clear', baseTickets: 150 });
    expect(called(won.sound)).toEqual(['playWin']);
    expect(won.sound.playWin).toHaveBeenCalledTimes(1);
  });
});

/** A flat level 1 takes a 1 s intro and 12 s of play; this stops inside level 2's intro. */
function clearLevelOne(game: ArcadeMinigame): number {
  for (let i = 0; i < 54; i++) game.update(0.25);
  return 15;
}

describeCabinetContract('Wire Runner', WireRunnerMinigame, {
  earn: clearLevelOne,
  finish(game, env) {
    const earned = clearLevelOne(game);
    steerIntoWall(game, env);
    return earned;
  },
});
