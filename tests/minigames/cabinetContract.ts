import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundManager } from '../../src/audio/sfx';
import type { ArcadeMinigame, MinigameResult } from '../../src/minigames/types';
import { called, mockSound, mountEnv, type MockSound, type MountEnv } from './sfxHarness';

export type CabinetCtor = new (
  sound: SoundManager,
  onComplete: (r: MinigameResult) => void,
) => ArcadeMinigame;

/** How to play one game, so the suite can check the contract without knowing its rules. */
export interface ContractHooks {
  /** Drives a started game until it has earned tickets and is still running; returns them. */
  earn(game: ArcadeMinigame, env: MountEnv): number;
  /**
   * Drives a started game to its natural end; returns the tickets earned in all.
   * It must earn some tickets before the end, so a collection that pays nothing fails.
   */
  finish(game: ArcadeMinigame, env: MountEnv): number;
}

/** Longer than any game's own clock (the longest is a 60 s race), in frames of the longest dt. */
const IDLE_FRAMES = 280;
const IDLE_DT = 0.25;

/** Lets about 70 s pass with no input. */
function idle(game: ArcadeMinigame): void {
  for (let i = 0; i < IDLE_FRAMES; i++) game.update(IDLE_DT);
}

/** Lets about 70 s pass with no input; returns the sounds of each frame. */
function idleSounds(game: ArcadeMinigame, sound: MockSound): string[][] {
  return Array.from({ length: IDLE_FRAMES }, () => {
    clearSounds(sound);
    game.update(IDLE_DT);
    return called(sound);
  });
}

function clearSounds(sound: MockSound): void {
  for (const fn of Object.values(sound)) fn.mockClear();
}

/** The rules every cabinet game keeps, checked only through its public interface. */
export function describeCabinetContract(
  name: string,
  Game: CabinetCtor,
  hooks: ContractHooks,
): void {
  describe(`${name} cabinet contract`, () => {
    const mounted: ArcadeMinigame[] = [];

    beforeEach(() => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
    });
    afterEach(() => {
      for (const game of mounted.splice(0)) game.unmount();
      vi.restoreAllMocks();
    });

    function create() {
      const env = mountEnv();
      const sound = mockSound();
      const onComplete = vi.fn();
      const game = new Game(sound, onComplete);
      mounted.push(game);
      return { env, sound, onComplete, game };
    }

    /** On the start screen. */
    function open() {
      const session = create();
      session.game.mount(session.env.container);
      return session;
    }

    /** Past the start screen, with Space released. */
    function start() {
      const session = open();
      session.env.press(' ');
      session.env.press(' ', 'keyup');
      expect(session.game.hasStarted()).toBe(true);
      return session;
    }

    it('getDisplayCanvas is null before mount and a 480×480 canvas after', () => {
      const { env, game } = create();
      expect(game.getDisplayCanvas()).toBeNull();
      game.mount(env.container);
      expect(game.getDisplayCanvas()).toMatchObject({ width: 480, height: 480 });
    });

    it('opens on a silent start screen; letters, Enter and arrows do not start it', () => {
      const { env, sound, onComplete, game } = open();
      game.update(1 / 60);
      game.update(1 / 60);
      for (const key of ['a', 'd', 'ArrowLeft', 'ArrowUp', 'Enter']) {
        env.press(key);
        env.press(key, 'keyup');
      }
      // Nothing starts, sounds or ends by itself, however long the screen is left.
      idle(game);
      expect(game.hasStarted()).toBe(false);
      expect(called(sound)).toEqual([]);
      expect(onComplete).not.toHaveBeenCalled();
    });

    it('only a fresh Space starts the game, and that press does nothing else', () => {
      const { env, sound, onComplete, game } = open();
      // Still held from before the game opened.
      env.press(' ', 'keydown', true);
      expect(game.hasStarted()).toBe(false);
      expect(called(sound)).toEqual([]);

      env.press(' ');
      expect(game.hasStarted()).toBe(true);
      expect(called(sound)).toEqual(['playRoundStart']);

      // The key auto-repeats while it stays down.
      env.press(' ', 'keydown', true);
      game.update(1 / 60);
      expect(called(sound)).toEqual(['playRoundStart']);
      expect(sound.playRoundStart).toHaveBeenCalledTimes(1);
      expect(onComplete).not.toHaveBeenCalled();
    });

    it('Esc on the start screen forfeits 0 without starting', () => {
      const { onComplete, game } = open();
      game.handleEscape();
      expect(onComplete.mock.calls).toEqual([[{ baseTickets: 0, completedNaturally: false }]]);
      expect(game.hasStarted()).toBe(false);
    });

    it('Esc after the start forfeits every ticket earned', () => {
      const { env, onComplete, game } = start();
      expect(hooks.earn(game, env)).toBeGreaterThan(0);
      expect(onComplete).not.toHaveBeenCalled();
      game.handleEscape();
      expect(onComplete.mock.calls).toEqual([[{ baseTickets: 0, completedNaturally: false }]]);
    });

    it('forceEnd returns tickets earned so far as a finished play and calls nothing', () => {
      const { env, onComplete, game } = start();
      const earned = hooks.earn(game, env);
      expect(earned).toBeGreaterThan(0);
      expect(game.forceEnd()).toEqual({ baseTickets: earned, completedNaturally: true });
      game.handleEscape();
      expect(onComplete).not.toHaveBeenCalled();
    });

    it.each([
      ['Space', (_game: ArcadeMinigame, env: MountEnv) => env.press(' ')],
      ['Enter', (_game: ArcadeMinigame, env: MountEnv) => env.press('Enter')],
      ['Esc', (game: ArcadeMinigame) => game.handleEscape()],
    ])('after the natural end, %s collects once', (_key, collect) => {
      const { env, onComplete, game } = start();
      const total = hooks.finish(game, env);
      expect(total).toBeGreaterThan(0);
      // The result waits for the player.
      game.update(0.1);
      expect(onComplete).not.toHaveBeenCalled();

      collect(game, env);
      collect(game, env);
      expect(onComplete.mock.calls).toEqual([[{ baseTickets: total, completedNaturally: true }]]);
    });

    /** What a started game does over 70 s without input, after `firstUpdates`. */
    function idlePlay(firstUpdates: number[]) {
      const { sound, onComplete, game } = start();
      clearSounds(sound);
      for (const dt of firstUpdates) game.update(dt);
      const firstSounds = called(sound);
      return {
        firstSounds,
        idleSounds: idleSounds(game, sound),
        completions: onComplete.mock.calls,
        result: game.forceEnd(),
      };
    }

    it('ignores a bad dt', () => {
      const bad = [NaN, Infinity, -1, 0];
      expect(idlePlay(bad)).toEqual(idlePlay([]));

      // Nor does it spoil the play that follows.
      const { env, onComplete, game } = start();
      for (const dt of bad) game.update(dt);
      const earned = hooks.earn(game, env);
      expect(earned).toBeGreaterThan(0);
      expect(onComplete).not.toHaveBeenCalled();
      expect(game.forceEnd().baseTickets).toBe(earned);
    });

    it('a long frame counts as 0.25 s', () => {
      expect(idlePlay([10])).toEqual(idlePlay([0.25]));
    });

    it('does nothing after unmount', () => {
      const { env, sound, onComplete, game } = start();
      // Unmounted in the middle of play.
      hooks.earn(game, env);
      game.unmount();
      clearSounds(sound);
      env.press(' ');
      idle(game);
      expect(called(sound)).toEqual([]);
      expect(onComplete).not.toHaveBeenCalled();
    });

    it('unmount removes every window listener it added', () => {
      const { env, game } = create();
      const view = env.container.ownerDocument.defaultView!;
      const added = vi.spyOn(view, 'addEventListener');
      const removed = vi.spyOn(view, 'removeEventListener');
      game.mount(env.container);
      game.unmount();
      const pairs = (spy: { mock: { calls: unknown[][] } }) =>
        spy.mock.calls.map(([type, listener]) => [type, listener]);
      expect(added).toHaveBeenCalled();
      expect(pairs(removed)).toEqual(expect.arrayContaining(pairs(added)));
    });
  });
}
