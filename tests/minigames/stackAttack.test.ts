import { describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';
import { STACK_ATTACK_CONFIG } from '../../src/sim/config';
import {
  StackAttackMinigame,
  createStackAttackState,
  dropStackBlock,
  stepStackAttack,
} from '../../src/minigames/stackAttack';

describe('createStackAttackState', () => {
  it('initializes a 480x480 playfield with a centered 180px foundation block, active block, and zero score', () => {
    const state = createStackAttackState();

    expect(state.width).toBe(480);
    expect(state.height).toBe(480);
    expect(state.placed).toHaveLength(1);
    expect(state.placed[0]).toEqual({
      x: 150,
      width: 180,
      floor: 0,
      perfect: false,
    });
    expect(state.activeWidth).toBe(180);
    expect(state.activeDir).toBe(1);
    expect(state.activeSpeed).toBeGreaterThan(0);
    expect(state.floorsStacked).toBe(0);
    expect(state.baseTickets).toBe(0);
    expect(state.gameOver).toBe(false);
  });
});

describe('stepStackAttack', () => {
  it('sweeps the active block horizontally and bounces off both playfield edges', () => {
    const state = createStackAttackState();
    const startX = state.activeX;

    stepStackAttack(state, 0.1);
    expect(state.activeX).toBeGreaterThan(startX);
    expect(state.activeDir).toBe(1);

    // Sweep until bouncing off the right edge
    let bouncedRight = false;
    for (let i = 0; i < 120; i++) {
      stepStackAttack(state, 0.05);
      expect(state.activeX).toBeGreaterThanOrEqual(0);
      expect(state.activeX + state.activeWidth).toBeLessThanOrEqual(state.width);
      if (state.activeDir === -1) {
        bouncedRight = true;
        break;
      }
    }
    expect(bouncedRight).toBe(true);

    // Sweep until bouncing off the left edge
    let bouncedLeft = false;
    for (let i = 0; i < 120; i++) {
      stepStackAttack(state, 0.05);
      expect(state.activeX).toBeGreaterThanOrEqual(0);
      expect(state.activeX + state.activeWidth).toBeLessThanOrEqual(state.width);
      if (state.activeDir === 1) {
        bouncedLeft = true;
        break;
      }
    }
    expect(bouncedLeft).toBe(true);
  });

  it('does not move when gameOver is true or dt <= 0', () => {
    const state = createStackAttackState();
    const initialX = state.activeX;

    stepStackAttack(state, 0);
    stepStackAttack(state, -0.1);
    expect(state.activeX).toBe(initialX);

    state.gameOver = true;
    stepStackAttack(state, 0.5);
    expect(state.activeX).toBe(initialX);
  });
});

describe('dropStackBlock', () => {
  it('snaps to previous block and awards perfect bonus when |activeX - prev.x| <= 6', () => {
    const state = createStackAttackState();
    const initialSpeed = state.activeSpeed;
    const prev = state.placed[0];

    // Within 6px tolerance -> perfect snap
    state.activeX = prev.x + 6;
    const res = dropStackBlock(state);

    const expectedTickets =
      STACK_ATTACK_CONFIG.baseTicketsPerFloor +
      0 * STACK_ATTACK_CONFIG.floorIncrement +
      STACK_ATTACK_CONFIG.perfectBonus;

    expect(res).toEqual({
      landed: true,
      perfect: true,
      ticketsAwarded: expectedTickets,
      gameOver: false,
    });
    expect(state.floorsStacked).toBe(1);
    expect(state.baseTickets).toBe(expectedTickets);
    expect(state.placed).toHaveLength(2);
    expect(state.placed[1]).toEqual({
      x: prev.x,
      width: prev.width,
      floor: 1,
      perfect: true,
    });
    expect(state.activeWidth).toBe(prev.width);
    expect(state.activeSpeed).toBeGreaterThan(initialSpeed);
  });

  it('Stack Attack pays half', () => {
    const drop = (floorsStacked: number, perfect: boolean): number => {
      const state = createStackAttackState();
      state.floorsStacked = floorsStacked;
      state.activeX = state.placed[0].x + (perfect ? 0 : 40);
      const res = dropStackBlock(state);
      expect(res.perfect).toBe(perfect);
      return res.ticketsAwarded;
    };
    expect(drop(0, false)).toBe(4);
    expect(drop(3, false)).toBe(10);
    expect(drop(3, true)).toBe(16);
  });

  it('trims activeWidth on partial overlap and escalates ticket payouts per floor', () => {
    const state = createStackAttackState();
    const prev = state.placed[0]; // x: 150, width: 180 -> [150, 330]

    // Shift right by 40px -> overlap is [190, 330], width = 140
    state.activeX = prev.x + 40;
    const drop1 = dropStackBlock(state);
    const expectedFloor1 =
      STACK_ATTACK_CONFIG.baseTicketsPerFloor + 0 * STACK_ATTACK_CONFIG.floorIncrement;

    expect(drop1).toEqual({
      landed: true,
      perfect: false,
      ticketsAwarded: expectedFloor1,
      gameOver: false,
    });
    expect(state.placed[1]).toEqual({
      x: 190,
      width: 140,
      floor: 1,
      perfect: false,
    });
    expect(state.activeWidth).toBe(140);

    // Second partial drop: shift left by 30px -> overlap is [190, 300], width = 110
    state.activeX = 160;
    const drop2 = dropStackBlock(state);
    const expectedFloor2 =
      STACK_ATTACK_CONFIG.baseTicketsPerFloor + 1 * STACK_ATTACK_CONFIG.floorIncrement;

    expect(drop2).toEqual({
      landed: true,
      perfect: false,
      ticketsAwarded: expectedFloor2,
      gameOver: false,
    });
    expect(state.floorsStacked).toBe(2);
    expect(state.placed[2]).toEqual({
      x: 190,
      width: 110,
      floor: 2,
      perfect: false,
    });
    expect(state.activeWidth).toBe(110);
    expect(state.baseTickets).toBe(expectedFloor1 + expectedFloor2);
  });

  it('triggers immediate 1-life gameOver when overlap <= 0 and preserves earned tickets', () => {
    const state = createStackAttackState();
    state.activeX = state.placed[0].x;
    const first = dropStackBlock(state);
    const earnedBeforeMiss = first.ticketsAwarded;

    // Place completely off the right side of the top block (zero overlap)
    const top = state.placed[state.placed.length - 1];
    state.activeX = top.x + top.width;
    const miss = dropStackBlock(state);

    expect(miss).toEqual({
      landed: false,
      perfect: false,
      ticketsAwarded: 0,
      gameOver: true,
    });
    expect(state.gameOver).toBe(true);
    expect(state.baseTickets).toBe(earnedBeforeMiss);
    expect(state.floorsStacked).toBe(1);
  });
});

interface MockElement {
  style: { cssText: string; color: string; borderColor: string };
  textContent: string | null;
  type: string;
  width: number;
  height: number;
  children: unknown[];
  listeners: Record<string, Array<(event?: unknown) => void>>;
  append: (...nodes: unknown[]) => void;
  appendChild: (node: unknown) => unknown;
  addEventListener: (type: string, cb: (event?: unknown) => void) => void;
  removeEventListener: (type: string, cb: (event?: unknown) => void) => void;
  getContext: (id: string) => null;
  remove: () => void;
}

function createMockMountContainer() {
  const windowListeners: Record<string, Array<(event: KeyboardEvent) => void>> = {
    keydown: [],
    keyup: [],
    blur: [],
  };

  const createEl = (): MockElement => ({
    style: { cssText: '', color: '', borderColor: '' },
    textContent: '',
    type: '',
    width: 0,
    height: 0,
    children: [],
    listeners: {},
    append(...nodes: unknown[]) {
      this.children.push(...nodes);
    },
    appendChild(node: unknown) {
      this.children.push(node);
      return node;
    },
    addEventListener(type: string, cb: (event?: unknown) => void) {
      this.listeners[type] = this.listeners[type] ?? [];
      this.listeners[type].push(cb);
    },
    removeEventListener(type: string, cb: (event?: unknown) => void) {
      const list = this.listeners[type];
      if (!list) return;
      const idx = list.indexOf(cb);
      if (idx >= 0) list.splice(idx, 1);
    },
    getContext() {
      return null;
    },
    remove() {},
  });

  const ownerDocument = {
    createElement: () => createEl(),
    defaultView: {
      addEventListener: (type: string, cb: (event: KeyboardEvent) => void) => {
        windowListeners[type] = windowListeners[type] ?? [];
        windowListeners[type].push(cb);
      },
      removeEventListener: (type: string, cb: (event: KeyboardEvent) => void) => {
        const list = windowListeners[type];
        if (!list) return;
        const idx = list.indexOf(cb);
        if (idx >= 0) list.splice(idx, 1);
      },
    },
  };

  const container = {
    ...createEl(),
    ownerDocument,
  } as unknown as HTMLElement;

  const dispatchKey = (
    key: string,
    type: 'keydown' | 'keyup' = 'keydown',
    extra: Partial<KeyboardEvent> = {},
  ) => {
    const event = {
      key,
      code: key === ' ' ? 'Space' : key,
      repeat: false,
      preventDefault: vi.fn(),
      ...extra,
    } as unknown as KeyboardEvent;
    for (const listener of [...(windowListeners[type] ?? [])]) {
      listener(event);
    }
  };

  return { container, dispatchKey, windowListeners };
}

describe('StackAttackMinigame controller', () => {
  it('waits for Space to start, exposes 480x480 canvas, forfeits on Escape while playing, and never fires onComplete twice', () => {
    const sound = new SoundManager();
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new StackAttackMinigame(sound, onComplete);
    const { container, windowListeners } = createMockMountContainer();

    expect(game.getDisplayCanvas()).toBeNull();
    game.mount(container);

    const canvas = game.getDisplayCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas?.width).toBe(480);
    expect(canvas?.height).toBe(480);

    // Before pressing Space, updates must not trigger loss or completion
    for (let i = 0; i < 60; i++) {
      game.update(0.1);
    }
    expect(loseSpy).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();

    // Escape while playing forfeits with 0 tickets and never fires twice
    game.handleEscape();
    game.handleEscape();

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith({
      baseTickets: 0,
      completedNaturally: false,
    });

    game.unmount();
    expect(game.getDisplayCanvas()).toBeNull();
    expect(windowListeners.keydown).toHaveLength(0);
  });

  it('starts on Space (ignoring repeat), drops blocks on Space, ends on 1 miss, and collects on Escape after gameOver', () => {
    const sound = new SoundManager();
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new StackAttackMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);

    // Repeat Space before start should not start
    dispatchKey(' ', 'keydown', { repeat: true });
    // First non-repeat Space starts the game without dropping
    dispatchKey(' ', 'keydown');
    expect(loseSpy).not.toHaveBeenCalled();

    // Advance until active block reaches near center (over foundation [150, 330]) and drop
    game.update(0.8);
    dispatchKey(' ', 'keydown');
    expect(loseSpy).not.toHaveBeenCalled();

    // Repeat Space must be ignored (no accidental miss drop)
    dispatchKey(' ', 'keydown', { repeat: true });
    expect(loseSpy).not.toHaveBeenCalled();

    // Drop immediately from far edge where it misses the foundation/tower (or advance to miss)
    // After landing floor 1, floor 2 spawns at edge (x=300 or x=0), let's verify miss ends the run
    // If needed, drop repeatedly until gameOver
    for (let attempt = 0; attempt < 5 && loseSpy.mock.calls.length === 0; attempt++) {
      dispatchKey(' ', 'keydown');
    }

    expect(loseSpy).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    // Escape after gameOver collects earned tickets once
    game.handleEscape();
    game.handleEscape();

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0][0].completedNaturally).toBe(true);
    expect(onComplete.mock.calls[0][0].baseTickets).toBeGreaterThan(0);

    game.unmount();
  });

  it('forceEnd returns earned tickets with completedNaturally true and blocks further onComplete calls', () => {
    const sound = new SoundManager();
    const onComplete = vi.fn();
    const game = new StackAttackMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);
    dispatchKey(' ', 'keydown');
    game.update(0.8);
    dispatchKey(' ', 'keydown');

    const result = game.forceEnd();
    expect(result.completedNaturally).toBe(true);
    expect(result.baseTickets).toBeGreaterThan(0);

    game.handleEscape();
    expect(onComplete).not.toHaveBeenCalled();

    game.unmount();
  });
});
