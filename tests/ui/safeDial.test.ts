import { describe, expect, it, vi } from 'vitest';
import { GUARD_LIVE_MODES, settleSafe } from '../../src/main';
import { LOCAL_PLAYER_ID as P, SAFE_PAYOUT_DOLLARS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState } from '../../src/sim/types';
import { createStealthSession } from '../../src/stealthFlow';
import { DEFAULT_KEY_BINDINGS, rebind, type KeyBindings } from '../../src/ui/keybinds';
import { SafeDial, type SafeDialEnd } from '../../src/ui/safeDial';
import {
  SAFE_DIAL_TURN_SECONDS,
  SAFE_MISS_LOCK_SECONDS,
  SAFE_TIME_LIMIT_SECONDS,
  SAFE_WINDOW_NUMBERS,
  VAULT_DIALS,
  createSafeDial,
  pressSafeDial,
  restartSafeDial,
  safeDialResult,
  stepSafeDial,
  type SafeDialState,
} from '../../src/ui/safeDialModel';
import { withCash } from '../sim/testHelpers';
import { createContainer } from './mockDom';

const SPEED = 100 / SAFE_DIAL_TURN_SECONDS;
const FRAME_RATES = [20, 60, 240];

/** An rng that gives these draws, then fails the test. */
const draws = (...values: number[]) => vi.fn(() => {
  if (values.length === 0) throw new Error('one draw too many');
  return values.shift()!;
});

const dialAt = (change: Partial<SafeDialState> = {}): SafeDialState => ({
  targets: [50, 80, 20], index: 0, pointer: 0, direction: 1, lockUntil: 0, elapsed: 0, ...change,
});

/** How far apart two dial numbers are, the short way round. */
const apart = (a: number, b: number) => {
  const d = Math.abs(a - b) % 100;
  return Math.min(d, 100 - d);
};

/** The real dial in a mock DOM, its targets 10, 40 and 70. */
function mountDial(bindings: KeyBindings = DEFAULT_KEY_BINDINGS) {
  const { container } = createContainer();
  const sound = { playCorrect: vi.fn(), playWrong: vi.fn() };
  const dial = new SafeDial(container as unknown as HTMLElement, sound, () => bindings);
  const done = vi.fn<(r: SafeDialEnd) => void>();
  const open = () => dial.open(draws(0.1, 10 / 60, 10 / 60), done);
  const find = (name: string) => container.findOne((el) => el.classList.contains(name))!;
  const lit = () => container.findAll((el) => el.classList.contains('safe-lamp') && el.classList.contains('is-lit')).length;
  /** Turns the dial `numbers` on, in 60 Hz frames. */
  const turn = (numbers: number) => {
    const frames = Math.round((numbers / SPEED) * 60);
    for (let i = 0; i < frames; i++) dial.update(numbers / SPEED / frames);
  };
  /** The way from 0 to 10, back to 40 (70 numbers) and on to 70. */
  const crack = () => {
    for (const numbers of [10, 70, 30]) {
      turn(numbers);
      dial.handleKey('KeyE');
    }
  };
  return { container, sound, dial, done, open, find, lit, turn, crack };
}

/** A shift, and the dial opened over it the way main.ts's openStealth does. */
function playSafe(witnessed = false, prepare: (s: GameState) => GameState = (s) => s) {
  const t = mountDial();
  let state: GameState = prepare(dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P }));
  const actions: Action[] = [];
  const toast = vi.fn();
  const sound = { playWin: vi.fn(), playLose: vi.fn() };
  const alertGuards = vi.fn();
  let mode = 'safe';
  const open = () => {
    mode = 'safe';
    const session = createStealthSession<SafeDialEnd>('cancel', (result, forced) => {
      t.dial.close();
      if (forced) return;
      settleSafe(result, {
        getState: () => state,
        applyAction: (action) => {
          actions.push(action);
          return (state = dispatch(state, action, () => 0));
        },
        toast,
        sound,
        witnessed: () => witnessed,
        alertGuards,
      });
      mode = 'walking';
    });
    t.dial.open(draws(0.1, 10 / 60, 10 / 60), session.finish);
    return session;
  };
  return { ...t, open, actions, toast, sound, alertGuards, get state() { return state; }, get mode() { return mode; } };
}

describe('the safe dial model', () => {
  it('exactly three draws make three targets, each 20–79 steps on from the last', () => {
    const rng = draws(0.5, 0, 0.999);
    expect(createSafeDial(rng)).toEqual(dialAt({ targets: [50, 70, 49] }));
    expect(rng).toHaveBeenCalledTimes(3);
    for (let i = 0; i < 100; i++) {
      const draw = i / 100;
      const [a, b, c] = createSafeDial(draws(draw, draw, 0.99 - draw)).targets;
      for (const target of [a, b, c]) expect(Number.isInteger(target) && target >= 0 && target < 100).toBe(true);
      for (const step of [(b - a + 100) % 100, (c - b + 100) % 100]) {
        expect(step).toBeGreaterThanOrEqual(20);
        expect(step).toBeLessThanOrEqual(79);
      }
    }
  });

  it('turns once in 3 s, wrapping at 99/0 both ways', () => {
    for (const direction of [1, -1] as const) {
      let s = dialAt({ direction, pointer: 30 });
      for (let i = 0; i < 180; i++) {
        s = stepSafeDial(s, 1 / 60);
        expect(s.pointer).toBeGreaterThanOrEqual(0);
        expect(s.pointer).toBeLessThan(100);
      }
      expect(apart(s.pointer, 30)).toBeCloseTo(0, 6);
      expect(s.elapsed).toBeCloseTo(3, 6);
    }
    expect(stepSafeDial(dialAt({ pointer: 99 }), 0.06).pointer).toBeCloseTo(1, 9);
    expect(stepSafeDial(dialAt({ pointer: 1, direction: -1 }), 0.06).pointer).toBeCloseTo(99, 9);
  });

  it('a press inside the window lights a lamp and flips the direction; a miss locks for 0.5 s', () => {
    const half = SAFE_WINDOW_NUMBERS / 2;
    for (const pointer of [50 - half, 50, 50 + half]) {
      const { state, hit } = pressSafeDial(dialAt({ pointer }), pointer);
      expect(hit).toBe(true);
      expect(state).toEqual(dialAt({ pointer, index: 1, direction: -1 }));
    }
    for (const pointer of [50 - half - 0.1, 50 + half + 0.1]) {
      const { state, hit } = pressSafeDial(dialAt({ pointer, elapsed: 2 }), pointer);
      expect(hit).toBe(false);
      expect(state).toEqual(dialAt({ pointer, elapsed: 2, lockUntil: 2 + SAFE_MISS_LOCK_SECONDS }));
    }
    // Locked: a press on the target does nothing, not even a longer lock.
    const locked = dialAt({ pointer: 50, elapsed: 2.4, lockUntil: 2.5 });
    expect(pressSafeDial(locked, 50)).toEqual({ state: locked, hit: false });
    // The dial turns on while locked, and the lock ends on time.
    let s = dialAt({ pointer: 30, elapsed: 2, lockUntil: 2.5 });
    for (let i = 0; i < 30; i++) s = stepSafeDial(s, 1 / 60);
    expect(s.pointer).toBeCloseTo(30 + SPEED / 2, 6);
    expect(pressSafeDial(s, s.pointer).hit).toBe(true);
  });

  it('a press swept across the window counts', () => {
    for (const { direction, target, prev, pointer, hit } of [
      { direction: 1, target: 50, prev: 40, pointer: 60, hit: true },
      { direction: -1, target: 50, prev: 60, pointer: 40, hit: true },
      { direction: 1, target: 50, prev: 55, pointer: 60, hit: false },
      { direction: -1, target: 50, prev: 45, pointer: 40, hit: false },
      // Across the 99/0 wrap: the window itself, and the sweep.
      { direction: 1, target: 0, prev: 92, pointer: 8, hit: true },
      { direction: -1, target: 0, prev: 8, pointer: 92, hit: true },
      { direction: 1, target: 98, prev: 1.5, pointer: 3, hit: true },
      { direction: -1, target: 1, prev: 98, pointer: 95, hit: true },
      { direction: 1, target: 98, prev: 3, pointer: 5, hit: false },
      { direction: -1, target: 1, prev: 96, pointer: 94, hit: false },
      { direction: 1, target: 50, prev: 98, pointer: 2, hit: false },
      { direction: -1, target: 50, prev: 2, pointer: 98, hit: false },
    ] as const) {
      const s = dialAt({ targets: [target, 30, 70], direction, pointer });
      expect(pressSafeDial(s, prev).hit, `${direction} ${target} ${prev}->${pointer}`).toBe(hit);
    }
  });

  it('counts the same at 20, 60 and 240 fps, both ways and over the wrap', () => {
    for (const fps of FRAME_RATES) {
      const step = SPEED / fps;
      for (const direction of [1, -1] as const) {
        for (const target of [0, 2, 50, 97, 99]) {
          let s = dialAt({ targets: [target, 30, 70], direction, pointer: (target + 50) % 100 });
          let hits = 0;
          for (let i = 0; i < SAFE_DIAL_TURN_SECONDS * fps; i++) {
            const prev = s.pointer;
            s = stepSafeDial(s, 1 / fps);
            const { hit } = pressSafeDial(s, prev);
            if (hit) hits++;
            // Every press on the window counts, and none more than one frame past it.
            const off = apart(s.pointer, target);
            const label = `${fps} fps, ${direction}, target ${target}, at ${s.pointer}`;
            if (off < SAFE_WINDOW_NUMBERS / 2) expect(hit, label).toBe(true);
            if (off > SAFE_WINDOW_NUMBERS / 2 + step + 1e-6) expect(hit, label).toBe(false);
          }
          const seconds = hits / fps;
          expect(seconds).toBeGreaterThanOrEqual(SAFE_WINDOW_NUMBERS / SPEED - 1e-6);
          expect(seconds).toBeLessThanOrEqual(SAFE_WINDOW_NUMBERS / SPEED + 2 / fps + 1e-6);
        }
      }
    }
  });

  it('a press right after a flip does not count the old sweep', () => {
    // From 45 to 48 the dial hit 50; a second press before the next frame still knows 45.
    const { state } = pressSafeDial(dialAt({ targets: [50, 20, 60], pointer: 48 }), 45);
    expect(state.direction).toBe(-1);
    expect(pressSafeDial(state, 45).hit).toBe(false);
    // The same across the wrap, the other way.
    const wrapped = pressSafeDial(dialAt({ targets: [0, 50, 10], pointer: 99, direction: -1 }), 2).state;
    expect(wrapped.direction).toBe(1);
    expect(pressSafeDial(wrapped, 2).hit).toBe(false);
  });

  it('three hits open; 15 s without them times out', () => {
    let s = dialAt();
    for (const target of s.targets) {
      expect(safeDialResult(s)).toBeNull();
      s = pressSafeDial({ ...s, pointer: target }, target).state;
    }
    expect(s.index).toBe(3);
    expect(safeDialResult(s)).toBe('open');
    // Finished: neither time nor a press changes it.
    expect(stepSafeDial(s, 20)).toBe(s);
    expect(pressSafeDial(s, s.pointer)).toEqual({ state: s, hit: false });

    for (const fps of FRAME_RATES) {
      let late = dialAt({ index: 2 });
      for (let i = 0; i < SAFE_TIME_LIMIT_SECONDS * fps - 1; i++) late = stepSafeDial(late, 1 / fps);
      expect(safeDialResult(late)).toBeNull();
      late = stepSafeDial(late, 1 / fps);
      expect(safeDialResult(late)).toBe('timeout');
      const onTarget = { ...late, pointer: late.targets[2] };
      expect(pressSafeDial(onTarget, onTarget.pointer).hit).toBe(false);
    }
  });
});

describe('SafeDial', () => {
  it('builds with no innerHTML', () => {
    const { container, open, find } = mountDial();
    const names: string[] = [];
    const watch = (el: object) => {
      for (const name of ['innerHTML', 'outerHTML']) {
        Object.defineProperty(el, name, { set: () => names.push(name) });
      }
    };
    const { ownerDocument: doc } = container;
    const create = doc.createElement.bind(doc);
    doc.createElement = (tag) => {
      const el = create(tag);
      watch(el);
      return el;
    };
    watch(container);
    open();
    expect(names).toEqual([]);
    expect(container.findAll((el) => el.classList.contains('safe-tick'))).toHaveLength(100);
    expect(container.findAll((el) => el.classList.contains('safe-lamp'))).toHaveLength(3);
    expect(find('safe-timer')).toBeDefined();
    expect(find('safe-dial-panel').attributes.role).toBe('dialog');
  });

  it('the interact key presses it: three hits light the lamps, open it once and take it down', () => {
    const { container, dial, done, open, sound, lit, turn } = mountDial();
    open();
    expect(lit()).toBe(0);
    turn(10);
    expect(dial.handleKey('KeyE')).toBe(true);
    expect(lit()).toBe(1);
    turn(70);
    dial.handleKey('KeyE');
    expect(lit()).toBe(2);
    expect(done).not.toHaveBeenCalled();
    turn(30);
    dial.handleKey('KeyE');
    expect(done).toHaveBeenCalledExactlyOnceWith('open');
    expect(container.children).toHaveLength(0);
    expect(sound.playWrong).not.toHaveBeenCalled();
    // Closed: a late frame or key does nothing.
    dial.update(20);
    dial.handleEscape();
    expect(dial.handleKey('KeyE')).toBe(false);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('a miss buzzes and shows the lock until it ends; a press while locked is silent', () => {
    const { dial, open, sound, find, lit, turn } = mountDial();
    open();
    turn(30);
    dial.handleKey('KeyE');
    expect(sound.playWrong).toHaveBeenCalledTimes(1);
    expect(find('safe-dial').classList.contains('is-locked')).toBe(true);
    dial.handleKey('KeyE');
    expect(sound.playWrong).toHaveBeenCalledTimes(1);
    dial.update(0.49);
    expect(find('safe-dial').classList.contains('is-locked')).toBe(true);
    dial.update(0.02);
    expect(find('safe-dial').classList.contains('is-locked')).toBe(false);
    expect(lit()).toBe(0);
  });

  it('two presses in one frame are one hit', () => {
    const { dial, open, lit, turn } = mountDial();
    open();
    turn(10);
    dial.handleKey('KeyE');
    dial.handleKey('KeyE');
    expect(lit()).toBe(1);
  });

  it('only the bound interact key presses, and the hint names it', () => {
    const { container, dial, open, sound, lit, turn } = mountDial(rebind(DEFAULT_KEY_BINDINGS, 'interact', 'KeyQ'));
    open();
    expect(container.textContent).toContain('[Q]');
    expect(container.textContent).not.toContain('[E]');
    turn(10);
    expect(dial.handleKey('KeyE')).toBe(false);
    expect(lit()).toBe(0);
    expect(dial.handleKey('KeyQ')).toBe(true);
    expect(lit()).toBe(1);
    expect(sound.playWrong).not.toHaveBeenCalled();
  });

  it('times out after 15 s, once', () => {
    const { container, dial, done, open } = mountDial();
    open();
    for (let i = 0; i < 149; i++) dial.update(0.1);
    expect(done).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i++) dial.update(0.1);
    expect(done).toHaveBeenCalledExactlyOnceWith('timeout');
    expect(container.children).toHaveLength(0);
  });

  it('starts afresh each time it opens, and opening it again leaves one dial', () => {
    const { container, dial, done, open, lit, turn, crack } = mountDial();
    open();
    turn(10);
    dial.handleKey('KeyE');
    open();
    expect(container.children).toHaveLength(1);
    expect(lit()).toBe(0);
    crack();
    expect(done).toHaveBeenCalledExactlyOnceWith('open');
  });
});

describe('the safe in play', () => {
  it('a cracked safe pays stolen cash, once', () => {
    const t = playSafe();
    const cash = t.state.players[P].cashCents;
    t.open();
    t.crack();
    const paid = SAFE_PAYOUT_DOLLARS[0] * 100;
    expect(t.actions).toEqual([{ type: 'SAFE_CRACK', playerId: P, witnessed: false }]);
    expect(t.state.players[P].cashCents).toBe(cash + paid);
    expect(t.state.players[P].crime.stolenCashCents).toBe(paid);
    expect(t.toast.mock.calls[0][0]).toBe('Safe cracked! +$15.00 (stolen).');
    expect(t.sound.playWin).toHaveBeenCalledTimes(1);
    expect(t.sound.playLose).not.toHaveBeenCalled();
    expect(t.alertGuards).not.toHaveBeenCalled();
    expect(t.mode).toBe('walking');
    // Already empty: the sim refuses, and nothing claims a payout.
    t.open();
    t.crack();
    expect(t.toast).toHaveBeenCalledTimes(1);
    expect(t.state.players[P].cashCents).toBe(cash + paid);
  });

  it('seen at it, the outfit is wanted, the guards come and the toast says so', () => {
    const t = playSafe(true);
    t.open();
    t.crack();
    const { wardrobe } = t.state.players[P];
    expect(wardrobe.wantedOutfitsThisShift).toContain(wardrobe.equipped);
    expect(t.toast.mock.calls[0][0])
      .toBe('Safe cracked! +$15.00 (stolen)... but someone saw you! Security has your description.');
    expect(t.alertGuards).toHaveBeenCalledTimes(1);
  });

  it('while the heist is open it also gives the vault code, and says what will help', () => {
    const heist = (s: GameState): GameState => ({ ...s, deed: { ...s.deed, payments: 3 } });
    for (const witnessed of [false, true]) {
      const t = playSafe(witnessed, heist);
      t.open();
      t.crack();
      const { code } = t.state.heist;
      expect(code).toMatch(/^\d{4}$/);
      expect(t.toast).toHaveBeenCalledTimes(2);
      expect(t.toast.mock.calls[0][0]).toMatch(/^Safe cracked!/);
      const [text, ms] = t.toast.mock.calls[1];
      expect(text).toBe(`You found the vault code: ${code}. It's a long run to the front doors. An espresso helps.`);
      // Sixteen words or so, and a code to remember.
      expect(ms).toBeGreaterThanOrEqual(8000);
    }
    // One bought at the bar this shift lasts to its end: no hint then, but still the code.
    const t = playSafe(false, (s) => dispatch(withCash(heist(s), 200), { type: 'BAR_BUY_DRINK', playerId: P, drinkId: 'espresso' }));
    expect(t.state.players[P].barBuffs.espressoActive).toBe(true);
    t.open();
    t.crack();
    expect(t.toast.mock.calls[1][0]).toBe(`You found the vault code: ${t.state.heist.code}.`);
    // Of no use once a catch has sealed the vault, so nothing is said.
    const sealed = playSafe(false, (s) => ({ ...heist(s), heist: { ...s.heist, sealed: true } }));
    sealed.open();
    sealed.crack();
    expect(sealed.toast).toHaveBeenCalledTimes(1);
  });

  it('Esc cancels without Pause and pays nothing; the safe stays crackable', () => {
    const t = playSafe(true);
    t.open();
    const before = t.state;
    t.dial.handleEscape();
    // Back to walking, so main.ts's Esc never reaches its Pause branch.
    expect(t.mode).toBe('walking');
    expect(t.container.children).toHaveLength(0);
    expect(t.state).toBe(before);
    expect(t.toast).not.toHaveBeenCalled();
    expect(t.sound.playLose).not.toHaveBeenCalled();
    // A timeout pays nothing either, but says so.
    t.open();
    for (let i = 0; i < 151; i++) t.dial.update(0.1);
    expect(t.state).toBe(before);
    expect(t.toast.mock.calls.map(([text]) => text)).toEqual(['The safe stayed shut.']);
    expect(t.sound.playLose).toHaveBeenCalledTimes(1);
    expect(t.state.security.safeCracked).toBe(false);
    t.open();
    t.crack();
    expect(t.state.security.safeCracked).toBe(true);
  });

  it('the dial closes at the shift end, on restart and when a shakedown starts', () => {
    // Guards run on while it is open: a catch then closes it, as at Dez's window.
    expect(GUARD_LIVE_MODES.has('safe')).toBe(true);
    // All three end the overlay session by force, two hits in as well as at the start.
    for (const hits of [0, 2]) {
      const t = playSafe(true);
      const session = t.open();
      for (const numbers of [10, 70].slice(0, hits)) {
        t.turn(numbers);
        t.dial.handleKey('KeyE');
      }
      expect(t.lit()).toBe(hits);
      const before = t.state;
      expect(session.forfeit()).toBe(true);
      expect(t.container.children).toHaveLength(0);
      // Frames and keys that come late change nothing, and nothing is settled.
      t.turn(30);
      t.dial.handleKey('KeyE');
      t.dial.update(20);
      t.dial.handleEscape();
      session.finish('open');
      expect(session.open).toBe(false);
      expect(t.actions).toEqual([]);
      expect(t.state).toBe(before);
      expect(t.toast).not.toHaveBeenCalled();
      expect(t.alertGuards).not.toHaveBeenCalled();
    }
  });
});

describe("the vault's three dials, as numbers", () => {
  it('each is harder than the last, in the time the manager\'s gives', () => {
    expect(VAULT_DIALS).toEqual([
      { turnSeconds: 3, windowNumbers: 8, timeLimitSeconds: 15 },
      { turnSeconds: 2.5, windowNumbers: 7, timeLimitSeconds: 15 },
      { turnSeconds: 2.1, windowNumbers: 6, timeLimitSeconds: 15 },
    ]);
  });

  it.each(VAULT_DIALS)('turns, hits and times out by its own numbers: $turnSeconds s, $windowNumbers wide', (difficulty) => {
    const at = (change: Partial<SafeDialState>) => dialAt({ difficulty, ...change });
    expect(stepSafeDial(at({}), difficulty.turnSeconds / 4).pointer).toBeCloseTo(25, 6);
    const half = difficulty.windowNumbers / 2;
    for (const [off, hit] of [[-half - 0.1, false], [-half, true], [half, true], [half + 0.1, false]] as const) {
      const pointer = 50 + off;
      expect(pressSafeDial(at({ pointer }), pointer).hit, `${off}`).toBe(hit);
    }
    expect(safeDialResult(at({ elapsed: difficulty.timeLimitSeconds - 0.01 }))).toBeNull();
    expect(safeDialResult(at({ elapsed: difficulty.timeLimitSeconds }))).toBe('timeout');
    // It keeps its difficulty from hit to hit.
    expect(pressSafeDial(at({ pointer: 50 }), 50).state.difficulty).toBe(difficulty);
  });

  it("the same draws as the manager's, whose dial knows nothing of difficulties", () => {
    const [, hard] = VAULT_DIALS;
    const plain = createSafeDial(draws(0.1, 0.5, 0.9));
    expect(createSafeDial(draws(0.1, 0.5, 0.9), hard)).toEqual({ ...plain, difficulty: hard });
    expect(Object.keys(plain)).toEqual(['targets', 'index', 'pointer', 'direction', 'lockUntil', 'elapsed']);
  });

  it('started again it is at its first number, with new ones and all its time', () => {
    const [, , last] = VAULT_DIALS;
    const late = dialAt({ index: 2, pointer: 77, direction: -1, elapsed: 14, difficulty: last });
    expect(restartSafeDial(draws(0.1, 10 / 60, 10 / 60), late)).toEqual({
      targets: [10, 40, 70], index: 0, pointer: 0, direction: 1, lockUntil: SAFE_MISS_LOCK_SECONDS, elapsed: 0, difficulty: last,
    });
  });

  it("the manager's window is as it was: its title, and no line for a series", () => {
    const { container, open, find } = mountDial();
    open();
    expect(container.findOne((el) => el.tagName === 'STRONG')!.textContent).toBe('Crack the safe');
    expect(find('safe-dial-panel').attributes['aria-label']).toBe('Crack the safe');
    expect(find('safe-status')).toBeUndefined();
  });
});
