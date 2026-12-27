import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createHoopShotState,
  hoopPower,
  HoopShotMinigame,
  hoopX,
  shootHoop,
  stepHoopShot,
  type HoopShotState,
} from '../../src/minigames/hoopShot';
import type { ArcadeMinigame } from '../../src/minigames/types';
import { HOOP_SHOT_CONFIG } from '../../src/sim/config';
import { describeCabinetContract } from './cabinetContract';
import { called, mockSound, mountEnv, type MountEnv } from './sfxHarness';

/** Meter time whose power (0.7) lands on the hoop's home, x 360. */
const HOME_METER_SECONDS = 0.49;

/** Shoots a ball that lands at `landingX`, and leaves it in the air. */
function release(state: HoopShotState, landingX: number): void {
  state.meterTime = ((landingX - 220) / 200) * 0.7;
  expect(shootHoop(state)).toBe(true);
  expect(state.ball!.landingX).toBeCloseTo(landingX, 6);
}

/** Lands a ball in the middle of the hoop, wherever the hoop will be. */
function scoreBasket(state: HoopShotState) {
  release(state, hoopX(state.slideTime === null ? null : state.slideTime + 0.9));
  const step = stepHoopShot(state, 0.9);
  expect(step.result).toBe('basket');
  return step;
}

function missBasket(state: HoopShotState) {
  release(state, 220);
  const step = stepHoopShot(state, 0.9);
  expect(step.result).toBe('miss');
  return step;
}

describe('Hoop Shot rules', () => {
  it('HOOP_SHOT_CONFIG is { 45, 30, 5, 50, 10 }', () => {
    expect(HOOP_SHOT_CONFIG).toEqual({
      durationSeconds: 45,
      ticketsPerBasket: 30,
      streakLength: 5,
      streakBonus: 50,
      slideAfterBaskets: 10,
    });
  });

  it('opens with 45 s, no ball and a still hoop', () => {
    expect(createHoopShotState()).toEqual({
      timeRemaining: 45,
      meterTime: 0,
      ball: null,
      baskets: 0,
      streak: 0,
      slideTime: null,
      baseTickets: 0,
      gameOver: false,
    });
  });

  it('power is a 1.4 s triangle wave', () => {
    for (const [time, power] of [[0, 0], [0.35, 0.5], [0.7, 1], [1.05, 0.5], [1.4, 0], [1.75, 0.5]]) {
      expect(hoopPower(time)).toBeCloseTo(power, 6);
    }
  });

  it('a basket pays 30 and the fifth in a row 80', () => {
    const state = createHoopShotState();
    const paid = Array.from({ length: 5 }, () => {
      const before = state.baseTickets;
      const { bonus } = scoreBasket(state);
      return [state.baseTickets - before, bonus];
    });
    expect(paid).toEqual([[30, 0], [30, 0], [30, 0], [30, 0], [80, 50]]);
    expect(state.baseTickets).toBe(200);
    for (let i = 0; i < 5; i++) scoreBasket(state);
    expect(state.baseTickets).toBe(400);

    const broken = createHoopShotState();
    for (let i = 0; i < 4; i++) scoreBasket(broken);
    missBasket(broken);
    expect(broken.baseTickets).toBe(120);
    for (let i = 0; i < 5; i++) scoreBasket(broken);
    expect(broken.baseTickets).toBe(320);
  });

  it('a miss resets the streak', () => {
    const state = createHoopShotState();
    scoreBasket(state);
    scoreBasket(state);
    expect(state.streak).toBe(2);
    expect(missBasket(state).bonus).toBe(0);
    expect(state).toMatchObject({ streak: 0, baskets: 2, baseTickets: 60 });
  });

  it.each([
    [345, 'basket'],
    [375, 'basket'],
    [343, 'miss'],
    [377, 'miss'],
  ])('a ball landing at %i on the still hoop is a %s', (landingX, result) => {
    const state = createHoopShotState();
    release(state, landingX);
    expect(stepHoopShot(state, 0.9).result).toBe(result);
  });

  it('a basket is judged against the hoop where it is when the ball arrives', () => {
    const arrivalX = 360 + 60 * Math.sin((2 * Math.PI * 0.9) / 3);
    for (const [landingX, result] of [
      [arrivalX - 10, 'basket'],
      [arrivalX + 2, 'basket'],
      [360, 'miss'],
    ] as const) {
      const state = createHoopShotState();
      state.slideTime = 0;
      release(state, landingX);
      expect(stepHoopShot(state, 0.9).result).toBe(result);
    }
  });

  it('a frame that runs past the arrival still judges the hoop at the arrival', () => {
    // At 1.5 s the hoop is home; 0.24 s later, at the frame's end, it is 29 px to the left.
    const state = createHoopShotState();
    state.slideTime = 0.6;
    release(state, 360);
    expect(stepHoopShot(state, 0.89).result).toBeNull();
    expect(stepHoopShot(state, 0.25).result).toBe('basket');
    expect(state.slideTime).toBeCloseTo(1.74, 6);
  });

  it('the hoop stands still until the 10th basket, then slides ±60 px every 3 s', () => {
    const state = createHoopShotState();
    missBasket(state);
    const started = Array.from({ length: 12 }, () => {
      const wasStill = state.slideTime === null;
      const { slideStarted } = scoreBasket(state);
      if (slideStarted) {
        expect(wasStill).toBe(true);
        expect(state.slideTime).toBe(0);
      }
      return slideStarted;
    });
    expect(started).toEqual([...Array(9).fill(false), true, false, false]);
    expect(state.slideTime).toBeCloseTo(1.8, 6);

    expect(hoopX(null)).toBe(360);
    for (const [time, x] of [[0, 360], [0.75, 420], [1.5, 360], [2.25, 300], [3.75, 420]]) {
      expect(hoopX(time)).toBeCloseTo(x, 6);
    }
  });

  it('Space during a flight is ignored, and the meter restarts at each new ball', () => {
    const state = createHoopShotState();
    stepHoopShot(state, 0.35);
    expect(shootHoop(state)).toBe(true);
    expect(state.ball!.landingX).toBeCloseTo(320, 6);

    stepHoopShot(state, 0.4);
    const inFlight = { ...state.ball };
    expect(state.meterTime).toBeCloseTo(0.35, 6);
    expect(shootHoop(state)).toBe(false);
    expect(state.ball).toEqual(inFlight);

    expect(stepHoopShot(state, 0.51).result).toBe('miss');
    expect(state).toMatchObject({ ball: null, meterTime: 0 });
    stepHoopShot(state, 0.1);
    expect(state.meterTime).toBeCloseTo(0.1, 6);
  });

  it('the clock runs 45 s; a ball in the air at the buzzer still counts', () => {
    const state = createHoopShotState();
    stepHoopShot(state, 44.5);
    expect(state.timeRemaining).toBeCloseTo(0.5, 6);
    release(state, 360);

    expect(stepHoopShot(state, 0.6)).toMatchObject({ result: null, finished: false });
    expect(state).toMatchObject({ timeRemaining: 0, gameOver: false, baseTickets: 0 });
    expect(shootHoop(state)).toBe(false);

    expect(stepHoopShot(state, 0.31)).toMatchObject({ result: 'basket', finished: true });
    expect(state).toMatchObject({ gameOver: true, baseTickets: 30, ball: null });

    expect(shootHoop(state)).toBe(false);
    const ended = structuredClone(state);
    expect(stepHoopShot(state, 1)).toEqual({
      result: null, bonus: 0, slideStarted: false, finished: false,
    });
    expect(state).toEqual(ended);
  });

  it('the hoop keeps sliding after the buzzer while the last ball is in the air', () => {
    // The hoop is home at the buzzer and 57 px to the right when the ball lands.
    for (const [landingX, result] of [[hoopX(0.6), 'basket'], [hoopX(0), 'miss']] as const) {
      const state = createHoopShotState();
      state.timeRemaining = 0.3;
      state.slideTime = -0.3;
      release(state, landingX);
      stepHoopShot(state, 0.3);
      expect(state).toMatchObject({ timeRemaining: 0, gameOver: false });
      expect(hoopX(state.slideTime)).toBeCloseTo(360, 6);

      stepHoopShot(state, 0.25);
      expect(state.slideTime).toBeCloseTo(0.25, 6);
      expect(hoopX(state.slideTime)).toBeCloseTo(390, 6);
      expect(stepHoopShot(state, 0.351)).toMatchObject({ result, finished: true });
    }
  });

  it('with no ball in the air the game ends at the buzzer', () => {
    const state = createHoopShotState();
    expect(stepHoopShot(state, 44.9).finished).toBe(false);
    expect(stepHoopShot(state, 0.2)).toMatchObject({ result: null, finished: true });
    expect(state).toMatchObject({ timeRemaining: 0, gameOver: true });
  });
});

/** Lets `seconds` pass in frames the game does not clamp. */
function wait(game: ArcadeMinigame, seconds: number): void {
  for (let left = seconds; left > 1e-9; left -= 0.25) game.update(Math.min(0.25, left));
}

function tap(env: MountEnv): void {
  env.press(' ');
  env.press(' ', 'keyup');
}

/** Shoots with the keyboard after `meterSeconds` on the fresh power meter, and lands the ball. */
function shoot(game: ArcadeMinigame, env: MountEnv, meterSeconds: number): void {
  wait(game, meterSeconds);
  tap(env);
  // Exactly the 0.9 s flight, so the next ball's meter starts from 0.
  for (const dt of [0.25, 0.25, 0.25, 0.15]) game.update(dt);
}

const shootBasket = (game: ArcadeMinigame, env: MountEnv) => shoot(game, env, HOME_METER_SECONDS);
const shootMiss = (game: ArcadeMinigame, env: MountEnv) => shoot(game, env, 0);

const mounted: ArcadeMinigame[] = [];
afterEach(() => {
  for (const game of mounted.splice(0)) game.unmount();
});

function start() {
  const env = mountEnv();
  const sound = mockSound();
  const game = new HoopShotMinigame(sound, vi.fn());
  game.mount(env.container);
  mounted.push(game);
  tap(env);
  const clearSounds = () => {
    for (const fn of Object.values(sound)) fn.mockClear();
  };
  clearSounds();
  return { env, sound, game, clearSounds };
}

describe('Hoop Shot cabinet', () => {
  it('the starting press releases no ball', () => {
    const { sound, game } = start();
    // A ball shot at zero power would miss, and sound, after 0.9 s.
    wait(game, 2);
    expect(called(sound)).toEqual([]);
    expect(game.forceEnd().baseTickets).toBe(0);
  });

  it.each([
    ['basket', 'playPoint', 0, HOME_METER_SECONDS, 30],
    ['fifth in a row', 'playBullseye', 4, HOME_METER_SECONDS, 200],
    ['miss', 'playMiss', 0, 0, 0],
  ])('a %s plays %s', (_shot, method, basketsBefore, meterSeconds, tickets) => {
    const { env, sound, game, clearSounds } = start();
    for (let i = 0; i < basketsBefore; i++) shootBasket(game, env);
    clearSounds();
    shoot(game, env, meterSeconds);
    expect(called(sound)).toEqual([method]);
    expect(sound[method]).toHaveBeenCalledTimes(1);
    expect(game.forceEnd().baseTickets).toBe(tickets);
  });

  it('a release plays nothing, and Space during a flight is ignored', () => {
    const { env, sound, game } = start();
    wait(game, HOME_METER_SECONDS);
    tap(env);
    wait(game, 0.5);
    tap(env);
    expect(called(sound)).toEqual([]);
    wait(game, 1.5);
    expect(called(sound)).toEqual(['playPoint']);
    expect(sound.playPoint).toHaveBeenCalledTimes(1);
  });

  it('the tenth basket also plays playPowerUp', () => {
    const { env, sound, game, clearSounds } = start();
    for (let i = 0; i < 9; i++) shootBasket(game, env);
    expect(sound.playPowerUp).not.toHaveBeenCalled();
    clearSounds();
    shootBasket(game, env);
    expect(called(sound).sort()).toEqual(['playBullseye', 'playPowerUp']);
    expect(sound.playPowerUp).toHaveBeenCalledTimes(1);
  });

  it('a tenth basket that earns no bonus plays playPoint and playPowerUp', () => {
    const { env, sound, game, clearSounds } = start();
    shootBasket(game, env);
    shootMiss(game, env);
    for (let i = 0; i < 8; i++) shootBasket(game, env);
    clearSounds();
    shootBasket(game, env);
    expect(called(sound).sort()).toEqual(['playPoint', 'playPowerUp']);
  });

  it('the buzzer plays playWin once, alone when the last ball missed', () => {
    const idle = start();
    wait(idle.game, 44.75);
    expect(called(idle.sound)).toEqual([]);
    wait(idle.game, 5);
    expect(called(idle.sound)).toEqual(['playWin']);
    expect(idle.sound.playWin).toHaveBeenCalledTimes(1);

    // At 44.5 s the meter sends the ball to x 306, short of the hoop.
    const missed = start();
    wait(missed.game, 44.5);
    tap(missed.env);
    wait(missed.game, 0.75);
    expect(called(missed.sound)).toEqual([]);
    wait(missed.game, 5);
    expect(called(missed.sound)).toEqual(['playWin']);
    expect(missed.sound.playWin).toHaveBeenCalledTimes(1);
  });

  it('a buzzer beater pays, and sounds with playWin', () => {
    const { env, sound, game } = start();
    // 31 whole meter periods, then the falling side of the wave at power 0.7.
    wait(game, 31 * 1.4 + 0.91);
    tap(env);
    wait(game, 1);
    expect(called(sound).sort()).toEqual(['playPoint', 'playWin']);
    expect(game.forceEnd()).toEqual({ baseTickets: 30, completedNaturally: true });
  });
});

describeCabinetContract('Hoop Shot', HoopShotMinigame, {
  earn(game, env) {
    shootBasket(game, env);
    return 30;
  },
  finish(game, env) {
    shootBasket(game, env);
    wait(game, 45);
    return 30;
  },
});
