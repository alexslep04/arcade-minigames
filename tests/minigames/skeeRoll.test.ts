import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSkeeRollState,
  releaseSkeeBall,
  scoreSkeeRoll,
  skeeLanding,
  skeePower,
  SkeeRollMinigame,
  stepSkeeRoll,
  type SkeePoints,
  type SkeeRollState,
} from '../../src/minigames/skeeRoll';
import { ArcadeFrame } from '../../src/minigames/arcadeFrame';
import type { ArcadeMinigame } from '../../src/minigames/types';
import { SKEE_ROLL_CONFIG } from '../../src/sim/config';
import { describeCabinetContract } from './cabinetContract';
import { called, mockSound, mountEnv, type MountEnv } from './sfxHarness';

/** Meter time whose power (0.56) reaches the centre of the target. */
const CENTRE_METER_SECONDS = 0.336;
/** Meter time whose power (0.904) reaches the pockets. */
const POCKET_METER_SECONDS = 0.5425;

describe('Skee-Roll rules', () => {
  it.each([
    [240, 150, 50],
    [270, 150, 30],
    [240, 205, 20],
    [320, 150, 10],
    [170, 64, 100],
    [310, 64, 100],
    [240, 40, 0],
    [240, 260, 0],
  ])('a ball at (%i, %i) scores %i', (x, y, points) => {
    expect(scoreSkeeRoll(x, y)).toBe(points);
  });

  it('each ring and pocket includes its edge', () => {
    for (const [radius, inside, outside] of [
      [20, 50, 30],
      [40, 30, 20],
      [62, 20, 10],
      [86, 10, 0],
    ]) {
      expect(scoreSkeeRoll(240 + radius, 150)).toBe(inside);
      expect(scoreSkeeRoll(240 + radius + 0.5, 150)).toBe(outside);
    }
    expect(scoreSkeeRoll(158, 64)).toBe(100);
    expect(scoreSkeeRoll(157.5, 64)).toBe(0);
  });

  it('power is a 1.2 s triangle wave', () => {
    for (const [time, power] of [[0, 0], [0.3, 0.5], [0.6, 1], [0.9, 0.5], [1.2, 0], [1.5, 0.5]]) {
      expect(skeePower(time)).toBeCloseTo(power, 6);
    }
  });

  it('power maps to distance up the lane', () => {
    expect(skeeLanding(240, 0.56).y).toBeCloseTo(150, 6);
    expect(skeeLanding(200, 1)).toEqual({ x: 200, y: 40 });
    expect(skeeLanding(240, 0).y).toBe(290);
  });

  it('the aim moves at 160 px/s and stays within [130, 350]', () => {
    const state = createSkeeRollState();
    stepSkeeRoll(state, 0.25, 1);
    expect(state.aimX).toBeCloseTo(280, 6);
    for (let i = 0; i < 50; i++) stepSkeeRoll(state, 0.1, -1);
    expect(state.aimX).toBe(130);
    for (let i = 0; i < 50; i++) stepSkeeRoll(state, 0.1, 1);
    expect(state.aimX).toBe(350);
  });

  it('a release while a ball is rolling is ignored, and the aim and meter hold still', () => {
    const state = createSkeeRollState();
    stepSkeeRoll(state, CENTRE_METER_SECONDS, 0);
    expect(releaseSkeeBall(state)).toBe(true);
    stepSkeeRoll(state, 0.4, 1);
    const rolling = { ...state.rolling };
    expect(releaseSkeeBall(state)).toBe(false);
    expect(state.rolling).toEqual(rolling);
    expect(state.aimX).toBe(240);
    expect(state.meterTime).toBeCloseTo(CENTRE_METER_SECONDS, 6);
    expect(state.ballsLeft).toBe(9);
  });

  it('a ball lands after 0.8 s, scores once and resets the meter', () => {
    const state = createSkeeRollState();
    stepSkeeRoll(state, CENTRE_METER_SECONDS, 0);
    releaseSkeeBall(state);
    expect(stepSkeeRoll(state, 0.79, 0)).toEqual({ landed: null, finished: false });
    expect(state.score).toBe(0);
    expect(stepSkeeRoll(state, 0.02, 0)).toEqual({ landed: 50, finished: false });
    expect(state).toMatchObject({
      ballsLeft: 8, score: 50, meterTime: 0, rolling: null, lastPoints: 50, gameOver: false,
    });
    expect(stepSkeeRoll(state, 0.02, 0).landed).toBeNull();
    expect(state.score).toBe(50);
  });

  it('nine balls, then the game ends', () => {
    const state = createSkeeRollState();
    const finished: boolean[] = [];
    for (let ball = 0; ball < 9; ball++) {
      stepSkeeRoll(state, CENTRE_METER_SECONDS, 0);
      expect(releaseSkeeBall(state)).toBe(true);
      finished.push(stepSkeeRoll(state, 0.8, 0).finished);
    }
    expect(finished).toEqual([...Array(8).fill(false), true]);
    expect(state).toMatchObject({ score: 450, ballsLeft: 0, gameOver: true });

    expect(releaseSkeeBall(state)).toBe(false);
    expect(stepSkeeRoll(state, 1, 1)).toEqual({ landed: null, finished: false });
    expect(state.score).toBe(450);
  });

  it('SKEE_ROLL_CONFIG is { balls: 9, pocketScore: 100 }', () => {
    expect(SKEE_ROLL_CONFIG).toEqual({ balls: 9, pocketScore: 100 });
  });
});

/** Rolls one ball with the keyboard after `meterSeconds` on the power meter, and lands it. */
function roll(game: ArcadeMinigame, env: MountEnv, meterSeconds: number): void {
  for (let left = meterSeconds; left > 1e-9; left -= 0.05) game.update(Math.min(0.05, left));
  env.press(' ');
  env.press(' ', 'keyup');
  // Exactly the 0.8 s roll, so the next ball's meter starts from 0.
  for (const dt of [0.25, 0.25, 0.25, 0.05]) game.update(dt);
}

const rollCentre = (game: ArcadeMinigame, env: MountEnv) => roll(game, env, CENTRE_METER_SECONDS);

const mounted: ArcadeMinigame[] = [];
afterEach(() => {
  for (const game of mounted.splice(0)) game.unmount();
  vi.restoreAllMocks();
});

function start() {
  const env = mountEnv();
  const sound = mockSound();
  const onComplete = vi.fn();
  const game = new SkeeRollMinigame(sound, onComplete);
  game.mount(env.container);
  mounted.push(game);
  env.press(' ');
  env.press(' ', 'keyup');
  for (const fn of Object.values(sound)) fn.mockClear();
  return { env, sound, onComplete, game };
}

describe('Skee-Roll cabinet', () => {
  /** On the start screen, with the run inside the game. */
  function open() {
    const env = mountEnv();
    const sound = mockSound();
    const game = new SkeeRollMinigame(sound, vi.fn());
    game.mount(env.container);
    mounted.push(game);
    return { env, sound, game, state: (game as unknown as { state: SkeeRollState }).state };
  }

  it.each([
    ['a', 200],
    ['ArrowRight', 280],
  ])('%s held before the starting Space aims at once, without starting the game', (key, aimX) => {
    const { env, sound, game, state } = open();
    env.press(key);
    game.update(0.25);
    expect(game.hasStarted()).toBe(false);
    expect(called(sound)).toEqual([]);
    expect(state).toEqual(createSkeeRollState());

    env.press(' ');
    game.update(0.25);
    expect(state.aimX).toBeCloseTo(aimX, 6);
    expect(state.rolling).toBeNull();
  });

  it('a key let go, or a window left, before the start does not aim', () => {
    const { env, game, state } = open();
    env.press('a');
    env.press('a', 'keyup');
    env.press('d');
    env.container.ownerDocument.defaultView!.dispatchEvent(new Event('blur'));
    env.press(' ');
    game.update(0.25);
    expect(state.aimX).toBe(240);
  });

  it('the starting press rolls no ball', () => {
    const { sound, game } = start();
    for (let i = 0; i < 8; i++) game.update(0.25);
    expect(called(sound)).toEqual([]);
    expect(game.forceEnd().baseTickets).toBe(0);
  });

  it.each<[SkeePoints, string, { aimSeconds: number; meterSeconds: number }]>([
    // Aiming left for 0.4375 s moves 240 → 170, under the left pocket.
    [100, 'playBullseye', { aimSeconds: 0.4375, meterSeconds: 0.105 }],
    [50, 'playPoint', { aimSeconds: 0, meterSeconds: CENTRE_METER_SECONDS }],
    [10, 'playPoint', { aimSeconds: 0, meterSeconds: 0.156 }],
    [0, 'playMiss', { aimSeconds: 0, meterSeconds: 0 }],
  ])('a landing of %i plays %s', (points, method, { aimSeconds, meterSeconds }) => {
    const { env, sound, game } = start();
    if (aimSeconds > 0) {
      env.press('a');
      game.update(aimSeconds / 2);
      game.update(aimSeconds / 2);
      env.press('a', 'keyup');
    }
    roll(game, env, meterSeconds);
    expect(called(sound)).toEqual([method]);
    expect(sound[method]).toHaveBeenCalledTimes(1);
    expect(game.forceEnd().baseTickets).toBe(points);
  });

  it('a release plays nothing, and Space during a roll is ignored', () => {
    const { env, sound, game } = start();
    game.update(0.168);
    game.update(0.168);
    env.press(' ');
    game.update(0.25);
    env.press(' ');
    expect(called(sound)).toEqual([]);
    for (const dt of [0.25, 0.25, 0.05]) game.update(dt);
    expect(called(sound)).toEqual(['playPoint']);
    // No second ball is on its way.
    for (let i = 0; i < 4; i++) game.update(0.25);
    expect(sound.playPoint).toHaveBeenCalledTimes(1);
    expect(sound.playMiss).not.toHaveBeenCalled();
  });

  it('the ninth landing plays playWin only, even in the gutter', () => {
    const { env, sound, game } = start();
    for (let ball = 0; ball < 8; ball++) roll(game, env, 0);
    expect(called(sound)).toEqual(['playMiss']);
    for (const fn of Object.values(sound)) fn.mockClear();
    roll(game, env, 0);
    expect(called(sound)).toEqual(['playWin']);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
  });

  it('Skee-Roll pays its score', () => {
    const { env, onComplete, game } = start();
    const setTickets = vi.spyOn(ArcadeFrame.prototype, 'setTickets');
    const aimFor = (key: string) => {
      env.press(key);
      for (let i = 0; i < 2; i++) game.update(0.4375 / 2);
      env.press(key, 'keyup');
    };
    // Three balls in the left pocket, five in the middle, one in the 20 ring.
    aimFor('a');
    roll(game, env, POCKET_METER_SECONDS - 0.4375);
    for (let ball = 0; ball < 2; ball++) roll(game, env, POCKET_METER_SECONDS);
    aimFor('d');
    // The meter ran while aiming, so this ball takes the falling side of the wave.
    roll(game, env, 1.2 - CENTRE_METER_SECONDS - 0.4375);
    for (let ball = 0; ball < 4; ball++) rollCentre(game, env);
    roll(game, env, 0.216);
    expect(setTickets).toHaveBeenLastCalledWith(570);
    env.press('Enter');
    expect(onComplete).toHaveBeenCalledWith({ baseTickets: 570, completedNaturally: true });
  });

  it('a long frame counts as 0.25 s', () => {
    const { env, sound, game } = start();
    env.press(' ');
    for (let i = 0; i < 3; i++) game.update(10);
    expect(called(sound)).toEqual([]);
    game.update(10);
    expect(called(sound)).toEqual(['playMiss']);
  });

  it('aiming stops when the window loses focus', () => {
    const { env, sound, game } = start();
    env.press('d');
    env.container.ownerDocument.defaultView!.dispatchEvent(new Event('blur'));
    rollCentre(game, env);
    // Straight up the middle: the held key no longer steers.
    expect(called(sound)).toEqual(['playPoint']);
    expect(game.forceEnd().baseTickets).toBe(50);
  });
});

describeCabinetContract('Skee-Roll', SkeeRollMinigame, {
  earn(game, env) {
    rollCentre(game, env);
    return 50;
  },
  finish(game, env) {
    for (let ball = 0; ball < 9; ball++) rollCentre(game, env);
    return 450;
  },
});
