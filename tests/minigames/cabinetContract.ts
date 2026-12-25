import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundManager } from '../../src/audio/sfx';
import type { ArcadeMinigame, MinigameResult } from '../../src/minigames/types';
import { called, mockSound, mountEnv, type MountEnv } from './sfxHarness';

export type CabinetCtor = new (
  sound: SoundManager,
  onComplete: (r: MinigameResult) => void,
) => ArcadeMinigame;

/** How to play one game, so the suite can check the contract without knowing its rules. */
export interface ContractHooks {
  /** Drives a started game until it has earned tickets and is still running; returns them. */
  earn(game: ArcadeMinigame, env: MountEnv): number;
  /** Drives a started game to its natural end; returns the tickets earned in all. */
  finish(game: ArcadeMinigame, env: MountEnv): number;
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
      game.update(1 / 60);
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
      // The result waits for the player.
      game.update(0.1);
      expect(onComplete).not.toHaveBeenCalled();

      collect(game, env);
      collect(game, env);
      expect(onComplete.mock.calls).toEqual([[{ baseTickets: total, completedNaturally: true }]]);
    });

    it('ignores a bad dt and does nothing after unmount', () => {
      const { env, sound, onComplete, game } = start();
      for (const fn of Object.values(sound)) fn.mockClear();
      for (const dt of [NaN, Infinity, -1, 0]) game.update(dt);
      expect(called(sound)).toEqual([]);
      expect(onComplete).not.toHaveBeenCalled();
      // A dt that leaked into the simulation would spoil the play that follows.
      const earned = hooks.earn(game, env);
      expect(earned).toBeGreaterThan(0);
      expect(game.forceEnd().baseTickets).toBe(earned);

      // Unmounted in the middle of play.
      const left = start();
      hooks.earn(left.game, left.env);
      left.game.unmount();
      for (const fn of Object.values(left.sound)) fn.mockClear();
      left.env.press(' ');
      left.game.update(1);
      expect(called(left.sound)).toEqual([]);
      expect(left.onComplete).not.toHaveBeenCalled();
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
