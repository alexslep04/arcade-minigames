import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArcadeFrame } from '../../src/minigames/arcadeFrame';
import type { ArcadeMinigame } from '../../src/minigames/types';
import {
  circuitYAt,
  createWireRunnerState,
  SPARK_RADIUS_PX,
  SPARK_SCREEN_X,
  sparkSteerSpeed,
  stepWireRunner,
  WIRE_INTRO_SECONDS,
  WIRE_MAX_STEP_PX,
  WIRE_PHYSICS_STEP_SECONDS,
  WIRE_POINT_SPACING_PX,
  WIRE_SECTION_PX,
  WIRE_Y_RANGE,
  wireHalfWidthAt,
  WireRunnerMinigame,
  wireSpeedAt,
  type WireRunnerState,
} from '../../src/minigames/wireRunner';
import { WIRE_RUNNER_CONFIG } from '../../src/sim/config';
import { describeCabinetContract } from './cabinetContract';
import { called, mockSound, mountEnv, type MountEnv } from './sfxHarness';

const STEP = WIRE_PHYSICS_STEP_SECONDS;
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

/** Every circuit drawn with it is flat. */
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

/** Past the intro, on a flat circuit. */
function running(): WireRunnerState {
  const state = createWireRunnerState(flat);
  state.intro = 0;
  return state;
}

/** Moves a flat run to the start of section `n`, counted from 0. */
function moveToSection(state: WireRunnerState, n: number): void {
  state.firstPoint = (n * WIRE_SECTION_PX) / WIRE_POINT_SPACING_PX;
  state.distance = n * WIRE_SECTION_PX;
}

/** One fixed step with the spark put on the circuit's centre first. */
function stepOnCentre(state: WireRunnerState, rng: () => number): void {
  state.sparkY = circuitYAt(state, state.distance);
  stepWireRunner(state, STEP, 0, rng);
}

describe('Wire Runner circuit', () => {
  it('pays 5 tickets a second', () => {
    expect(WIRE_RUNNER_CONFIG).toEqual({ ticketsPerSecond: 5 });
  });

  it('speeds up and narrows without a jump', () => {
    expect([0, 1, 9, 20].map((n) => wireSpeedAt(n * 1800))).toEqual([150, 170, 330, 330]);
    expect([0, 1, 8, 9, 11, 60].map((n) => wireHalfWidthAt(n * 1800))).toEqual([46, 43, 22, 22, 21, 8]);
    for (let s = 1; s < 60 * WIRE_SECTION_PX; s += 7) {
      const faster = wireSpeedAt(s) - wireSpeedAt(s - 1);
      const narrower = wireHalfWidthAt(s - 1) - wireHalfWidthAt(s);
      expect(faster).toBeGreaterThanOrEqual(0);
      expect(faster).toBeLessThan(0.02);
      expect(narrower).toBeGreaterThanOrEqual(0);
      expect(narrower).toBeLessThan(0.002);
    }
  });

  it('steering outruns the steepest stretch at every speed', () => {
    expect(sparkSteerSpeed(0)).toBeCloseTo(195, 9);
    expect(sparkSteerSpeed(9 * WIRE_SECTION_PX)).toBeCloseTo(357, 9);
    for (let s = 0; s < 60 * WIRE_SECTION_PX; s += 90) {
      const steepest = (wireSpeedAt(s) * WIRE_MAX_STEP_PX) / WIRE_POINT_SPACING_PX;
      expect(sparkSteerSpeed(s)).toBeGreaterThan(steepest);
    }
  });

  it('each new point draws one value and moves at most 90 px, inside 90 to 390', () => {
    const [minY, maxY] = WIRE_Y_RANGE;
    for (const seed of SEEDS.slice(0, 5)) {
      const rng = vi.fn(seeded(seed));
      const state = createWireRunnerState(rng);
      expect(state.points.slice(0, 2)).toEqual([240, 240]);
      state.intro = 0;
      while (state.distance < 3 * WIRE_SECTION_PX) {
        stepOnCentre(state, rng);
        // All but the two points of the flat lead-in were drawn.
        expect(rng).toHaveBeenCalledTimes(state.firstPoint + state.points.length - 2);
        for (let i = 0; i < state.points.length; i++) {
          expect(state.points[i]).toBeGreaterThanOrEqual(minY);
          expect(state.points[i]).toBeLessThanOrEqual(maxY);
          if (i > 0) expect(Math.abs(state.points[i] - state.points[i - 1])).toBeLessThanOrEqual(90);
        }
      }
    }
  });

  it('the circuit is held at the edges of its range', () => {
    expect(createWireRunnerState(() => 0).points.slice(0, 5)).toEqual([240, 240, 150, 90, 90]);
    expect(createWireRunnerState(() => 1).points.slice(0, 5)).toEqual([240, 240, 330, 390, 390]);
  });

  it('circuitYAt is linear between points, from whichever point is first, and flat past the ends', () => {
    const points = [240, 240, 330, 300];
    const at = [-50, 0, 120, 180, 240, 300, 360, 999];
    expect(at.map((s) => circuitYAt({ points, firstPoint: 0 }, s)))
      .toEqual([240, 240, 240, 285, 330, 315, 300, 300]);
    expect(at.map((s) => circuitYAt({ points, firstPoint: 10 }, s + 1200)))
      .toEqual([240, 240, 240, 285, 330, 315, 300, 300]);
  });

  it('never runs out: a perfectly steered run passes 20 sections with no pause', () => {
    const rng = seeded(1);
    const state = createWireRunnerState(rng);
    state.intro = 0;
    while (state.distance < 20 * WIRE_SECTION_PX) {
      const before = state.distance;
      stepOnCentre(state, rng);
      expect(state.gameOver).toBe(false);
      expect(state.intro).toBe(0);
      expect(state.distance - before).toBeGreaterThan(1.2);
      // Points behind the board are dropped, and the whole board stays covered.
      expect(state.points.length).toBeLessThan(20);
      expect(state.firstPoint * WIRE_POINT_SPACING_PX)
        .toBeLessThanOrEqual(Math.max(0, state.distance - SPARK_SCREEN_X));
      expect((state.firstPoint + state.points.length - 1) * WIRE_POINT_SPACING_PX)
        .toBeGreaterThan(state.distance - SPARK_SCREEN_X + 480);
    }
  });
});

describe('Wire Runner rules', () => {
  it('starts on the flat lead-in with nothing survived', () => {
    expect(createWireRunnerState(flat)).toMatchObject({
      firstPoint: 0,
      distance: 0,
      sparkY: 240,
      intro: WIRE_INTRO_SECONDS,
      survived: 0,
      baseTickets: 0,
      gameOver: false,
    });
  });

  it('the intro holds everything still for 1 s', () => {
    const state = createWireRunnerState(flat);
    for (let i = 0; i < 3; i++) stepWireRunner(state, 0.25, 1, flat);
    stepWireRunner(state, 0.24, 1, flat);
    expect(state).toMatchObject({ distance: 0, sparkY: 240, survived: 0 });
    expect(state.intro).toBeCloseTo(0.01, 9);

    // Only the time left after the intro is played.
    stepWireRunner(state, 0.11, 1, flat);
    expect(state.intro).toBe(0);
    expect(state.survived).toBeCloseTo(0.1, 9);
    expect(state.distance).toBeCloseTo(15, 1);
    expect(state.sparkY).toBeCloseTo(259.5, 1);
  });

  it('pays 5 tickets a second, and nothing for the intro', () => {
    const state = createWireRunnerState(flat);
    for (let i = 0; i < 60; i++) stepWireRunner(state, 1 / 60, 0, flat);
    expect(state.baseTickets).toBe(0);
    for (let i = 0; i < 101; i++) stepWireRunner(state, 0.1, 0, flat);
    expect(state.survived).toBeCloseTo(10.1, 9);
    expect(state.baseTickets).toBe(50);
  });

  it.each([30, 50, 59.94, 60, 75, 90, 100, 120, 144, 165, 240, 1000])(
    '10 s survived pays exactly 50 in frames of 1/%d s, and a step less pays 49',
    (fps) => {
      for (const [seconds, tickets] of [[10, 50], [10 - STEP, 49]]) {
        const state = createWireRunnerState(flat);
        const frames = Math.floor((WIRE_INTRO_SECONDS + seconds) * fps);
        let played = 0;
        for (let i = 0; i < frames; i++) {
          stepWireRunner(state, 1 / fps, 0, flat);
          played += 1 / fps;
        }
        const rest = WIRE_INTRO_SECONDS + seconds - played;
        if (rest > 0) stepWireRunner(state, rest, 0, flat);
        expect(state.baseTickets).toBe(tickets);
      }
    },
  );

  it('-1 steers up, 1 down, and 0 holds the spark still', () => {
    const state = running();
    stepWireRunner(state, 0.1, -1, flat);
    expect(state.sparkY).toBeCloseTo(220.5, 1);
    const { sparkY } = state;
    stepWireRunner(state, 0.1, 0, flat);
    expect(state.sparkY).toBe(sparkY);
    stepWireRunner(state, 0.1, 1, flat);
    expect(state.sparkY).toBeGreaterThan(239.9);
  });

  it('the spark touches a wall once its edge passes the half width at that point', () => {
    for (const n of [0, 5, 20]) {
      for (const side of [-1, 1]) {
        const inside = running();
        moveToSection(inside, n);
        const reach = wireHalfWidthAt(inside.distance) - SPARK_RADIUS_PX;
        inside.sparkY = 240 + side * (reach - 0.1);
        expect(stepWireRunner(inside, STEP, 0, flat).touched).toBe(false);

        const outside = running();
        moveToSection(outside, n);
        outside.sparkY = 240 + side * (reach + 0.1);
        expect(stepWireRunner(outside, STEP, 0, flat)).toEqual({ touched: true });
      }
    }
  });

  it('a touch ends the run and keeps the tickets', () => {
    const state = running();
    for (let i = 0; i < 25; i++) stepWireRunner(state, 0.1, 0, flat);
    expect(state.baseTickets).toBe(12);
    let touched = false;
    for (let i = 0; i < 10 && !touched; i++) ({ touched } = stepWireRunner(state, 0.1, 1, flat));
    expect(touched).toBe(true);
    expect(state.gameOver).toBe(true);
    expect(state.baseTickets).toBe(Math.floor(5 * state.survived));
    expect(state.baseTickets).toBeGreaterThanOrEqual(12);

    const ended = structuredClone(state);
    expect(stepWireRunner(state, 0.25, 1, flat)).toEqual({ touched: false });
    expect(state).toEqual(ended);
  });

  it('a 0.25 s step still detects a touch inside it, and pays only up to the touch', () => {
    const state = running();
    // At full speed, where the circuit rises to one point and falls straight back.
    moveToSection(state, 9);
    state.points[2] = 330;
    state.distance += 199;
    state.sparkY = 299.25;
    const start = state.distance;
    // The circuit is back under the spark at the end of the step.
    const endY = circuitYAt(state, start + wireSpeedAt(start) * 0.25);
    expect(Math.abs(endY - state.sparkY)).toBeLessThan(1);

    expect(stepWireRunner(state, 0.25, 0, flat).touched).toBe(true);
    expect(state.distance - start).toBeLessThan(41);
    expect(state.survived).toBeLessThan(0.125);
  });

  it('one long frame equals many short ones', () => {
    const climb = () => 0;
    for (const steer of [-1, 0, 1] as const) {
      const long = { ...createWireRunnerState(climb), intro: 0 };
      const short = structuredClone(long);
      for (let frame = 0; frame < 16; frame++) {
        const { touched } = stepWireRunner(long, 0.25, steer, climb);
        let shortTouched = false;
        for (let i = 0; i < 30; i++) {
          shortTouched = stepWireRunner(short, 0.25 / 30, steer, climb).touched || shortTouched;
        }
        expect(shortTouched).toBe(touched);
        expect(short).toEqual(long);
      }
      expect(long.gameOver).toBe(true);
    }
  });

  it('frame lengths that fit no step give the same run, to the last digit', () => {
    for (const seed of SEEDS) {
      const outcomes = [() => 0.25, () => 1 / 60, () => 1 / 144, seeded(seed + 100)].map((nextDt) => {
        const rng = seeded(seed);
        const state = createWireRunnerState(rng);
        // Unsteered, it ends at the first real bend.
        for (let i = 0; i < 50_000 && !state.gameOver; i++) {
          stepWireRunner(state, Math.min(0.25, nextDt() + 1e-4), 0, rng);
        }
        expect(state.gameOver).toBe(true);
        const { distance, survived, baseTickets, sparkY, points } = state;
        return { distance, survived, baseTickets, sparkY, points };
      });
      for (const outcome of outcomes) expect(outcome).toEqual(outcomes[0]);
    }
  });

  it('a steering bot beats a skilled run on twenty seeds', () => {
    for (const seed of SEEDS) {
      const rng = seeded(seed);
      const state = createWireRunnerState(rng);
      while (!state.gameOver && state.baseTickets <= 340) {
        const error = circuitYAt(state, state.distance + 10) - state.sparkY;
        stepWireRunner(state, 1 / 60, error > 3 ? 1 : error < -3 ? -1 : 0, rng);
      }
      expect(state.gameOver, `seed ${seed}`).toBe(false);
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

/** The circuit is flat here, so the spark has to be steered into the wall. */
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
    expect(state.sparkY).toBeCloseTo(220.5, 1);
    env.press(down);
    game.update(0.1);
    expect(state.sparkY).toBeCloseTo(220.5, 1);
    env.press(up, 'keyup');
    game.update(0.1);
    expect(state.sparkY).toBeCloseTo(240, 1);
    env.press(down, 'keyup');
    game.update(0.1);
    expect(state.sparkY).toBeCloseTo(240, 1);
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
    expect(state.sparkY).toBeCloseTo(y, 1);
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

  it('playCorrect marks every 10 s survived; the touch plays playLose only', () => {
    const { env, sound, game, state } = start();
    // To just short of 10 s after the intro.
    for (let i = 0; i < 43; i++) game.update(0.25);
    expect(called(sound)).toEqual([]);
    game.update(0.25);
    expect(state.survived).toBe(10);
    expect(called(sound)).toEqual(['playCorrect']);
    for (let i = 0; i < 39; i++) game.update(0.25);
    expect(sound.playCorrect).toHaveBeenCalledTimes(1);
    game.update(0.25);
    expect(sound.playCorrect).toHaveBeenCalledTimes(2);

    sound.playCorrect.mockClear();
    steerIntoWall(game, env);
    expect(state.gameOver).toBe(true);
    expect(called(sound)).toEqual(['playLose']);
    expect(sound.playLose).toHaveBeenCalledTimes(1);
  });

  it('the header counts whole seconds, and the end banner gives the time and the tickets', () => {
    const stat = vi.spyOn(ArcadeFrame.prototype, 'setPrimaryStat');
    const tickets = vi.spyOn(ArcadeFrame.prototype, 'setTickets');
    const banner = vi.spyOn(ArcadeFrame.prototype, 'drawGameOverBanner');
    const { game, state } = start();
    expect(stat).toHaveBeenLastCalledWith('0s');
    for (let i = 0; i < 4 + 4 * 47; i++) game.update(0.25);
    expect(stat).toHaveBeenLastCalledWith('47s');
    expect(tickets).toHaveBeenLastCalledWith(235);
    expect(banner).not.toHaveBeenCalled();

    // Over the wall: the next step touches.
    state.sparkY = 90;
    game.update(STEP);
    expect(banner).toHaveBeenLastCalledWith(
      'SHORT CIRCUIT',
      'SURVIVED: 47s  •  +235 BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT',
    );
  });

  it('each wall is drawn at the half width of its own point, and scrolls between steps', () => {
    const { game, state } = start();
    state.intro = 0;
    moveToSection(state, 5);
    const ctx = game.getDisplayCanvas()!.getContext('2d')!;
    const lineTo = vi.fn();
    ctx.lineTo = lineTo;
    const drawnAt = (point: number) => {
      const y = 240 - wireHalfWidthAt(point * WIRE_POINT_SPACING_PX);
      return lineTo.mock.calls.filter((call) => Math.abs(call[1] - y) < 1e-6).map((call) => call[0]);
    };

    game.update(STEP);
    const { distance } = state;
    for (const point of [75, 76, 77]) {
      const x = point * WIRE_POINT_SPACING_PX - distance + SPARK_SCREEN_X;
      expect(drawnAt(point)).toEqual([expect.closeTo(x, 6)]);
    }
    const [before] = drawnAt(76);
    lineTo.mockClear();
    // Half a step: nothing is played yet, but the picture keeps moving.
    game.update(STEP / 2);
    expect(state.distance).toBe(distance);
    expect(before - drawnAt(76)[0]).toBeCloseTo((wireSpeedAt(distance) * STEP) / 2, 6);
  });
});

/** On the flat circuit: the 1 s intro, then 12 s at 5 tickets a second. */
function surviveTwelveSeconds(game: ArcadeMinigame): number {
  for (let i = 0; i < 4 + 48; i++) game.update(0.25);
  return 60;
}

describeCabinetContract('Wire Runner', WireRunnerMinigame, {
  earn: surviveTwelveSeconds,
  finish(game, env) {
    const earned = surviveTwelveSeconds(game);
    // The wall is less than 0.2 s away, too soon for another ticket.
    steerIntoWall(game, env);
    return earned;
  },
});
