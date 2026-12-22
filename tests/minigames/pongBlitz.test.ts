import { describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';
import { PONG_BLITZ_CONFIG } from '../../src/sim/config';
import {
  PongBlitzMinigame,
  createPongBlitzState,
  stepPongBlitz,
} from '../../src/minigames/pongBlitz';

describe('createPongBlitzState', () => {
  it('initializes a 480x480 court with centered paddles, ball serving toward player, and zero score', () => {
    const state = createPongBlitzState();

    expect(state.width).toBe(480);
    expect(state.height).toBe(480);
    expect(state.playerY).toBe(240);
    expect(state.aiY).toBe(240);
    expect(state.paddleHeight).toBeGreaterThan(0);
    expect(state.paddleWidth).toBeGreaterThan(0);
    expect(state.ballX).toBe(240);
    expect(state.ballY).toBe(240);
    expect(state.ballVx).toBeLessThan(0);
    expect(state.ballSpeed).toBeGreaterThan(0);
    expect(state.rallies).toBe(0);
    expect(state.aiMisses).toBe(0);
    expect(state.baseTickets).toBe(0);
    expect(state.gameOver).toBe(false);
  });
});

describe('stepPongBlitz', () => {
  it('moves player paddle within vertical bounds and tracks ball with bounded AI speed', () => {
    const state = createPongBlitzState();
    state.ballX = 320;
    state.ballY = 60;
    state.ballVx = 120;
    state.ballVy = 0;

    stepPongBlitz(state, 0.1, -1);
    expect(state.playerY).toBeLessThan(240);
    // AI should move upward toward ballY=60, but not teleport there instantly
    expect(state.aiY).toBeLessThan(240);
    expect(state.aiY).toBeGreaterThan(60);

    for (let i = 0; i < 40; i++) {
      state.ballX = 240;
      state.ballVx = 0;
      state.ballVy = 0;
      stepPongBlitz(state, 0.1, -1);
    }
    expect(state.playerY).toBeGreaterThanOrEqual(state.paddleHeight / 2);

    for (let i = 0; i < 80; i++) {
      stepPongBlitz(state, 0.1, 1);
    }
    expect(state.playerY).toBeLessThanOrEqual(state.height - state.paddleHeight / 2);
  });

  it('bounces ball off top and bottom walls with wallHit flag', () => {
    const state = createPongBlitzState();
    state.ballX = 240;
    state.ballY = state.ballRadius + 2;
    state.ballVx = 120;
    state.ballVy = -260;

    const topRes = stepPongBlitz(state, 0.05, 0);
    expect(topRes.wallHit).toBe(true);
    expect(state.ballVy).toBeGreaterThan(0);

    state.ballY = state.height - state.ballRadius - 2;
    state.ballVy = 260;
    const bottomRes = stepPongBlitz(state, 0.05, 0);
    expect(bottomRes.wallHit).toBe(true);
    expect(state.ballVy).toBeLessThan(0);
  });

  it('increments rallies, speeds up ball, and awards ticketsPerReturn when player paddle returns the ball', () => {
    const state = createPongBlitzState();
    const initialSpeed = state.ballSpeed;
    state.playerY = 240;
    state.ballX = 48;
    state.ballY = 240;
    state.ballVx = -initialSpeed;
    state.ballVy = 0;

    const res = stepPongBlitz(state, 0.06, 0);

    expect(res.playerReturned).toBe(true);
    expect(res.gameOver).toBe(false);
    expect(state.ballVx).toBeGreaterThan(0);
    expect(state.rallies).toBe(1);
    expect(state.ballSpeed).toBeGreaterThan(initialSpeed);
    expect(state.baseTickets).toBe(PONG_BLITZ_CONFIG.ticketsPerReturn);
  });

  it('awards scorePointBonus, increments aiMisses, and resets ball toward player when scoring past AI', () => {
    const state = createPongBlitzState();
    state.aiY = 60; // AI out of position at top
    state.ballX = state.width - 10;
    state.ballY = 420; // Bottom corner far from AI
    state.ballVx = 320;
    state.ballVy = 0;

    const res = stepPongBlitz(state, 0.1, 0);

    expect(res.scoredOnAi).toBe(true);
    expect(res.gameOver).toBe(false);
    expect(state.aiMisses).toBe(1);
    expect(state.baseTickets).toBe(PONG_BLITZ_CONFIG.scorePointBonus);
    expect(state.ballX).toBe(state.width / 2);
    expect(state.ballY).toBe(state.height / 2);
    expect(state.ballVx).toBeLessThan(0);
  });

  it('ends immediately (1 life) when player misses 1 ball past the left edge and preserves earned tickets', () => {
    const state = createPongBlitzState();
    state.baseTickets = 30;
    state.playerY = 60; // Paddle out of position
    state.ballX = 12;
    state.ballY = 400;
    state.ballVx = -320;
    state.ballVy = 0;

    const res = stepPongBlitz(state, 0.1, 0);

    expect(res.playerMissed).toBe(true);
    expect(res.gameOver).toBe(true);
    expect(state.gameOver).toBe(true);
    expect(state.baseTickets).toBe(30);
  });
});

interface MockElement {
  style: { cssText: string; color: string; borderColor: string; cursor?: string };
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
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
  getContext: (id: string) => null;
  remove: () => void;
}

function createMockMountContainer() {
  const windowListeners: Record<string, Array<(event: KeyboardEvent) => void>> = {
    keydown: [],
    keyup: [],
    blur: [],
  };
  let canvasEl: MockElement | null = null;

  const createEl = (tag?: string): MockElement => {
    const el: MockElement = {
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
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 480, height: 480 };
      },
      getContext() {
        return null;
      },
      remove() {},
    };
    if (tag === 'canvas') {
      canvasEl = el;
    }
    return el;
  };

  const ownerDocument = {
    createElement: (tag: string) => createEl(tag),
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
    ...createEl('div'),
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

  const dispatchCanvasMouseMove = (clientY: number) => {
    if (!canvasEl) return;
    const event = { clientX: 240, clientY } as unknown as MouseEvent;
    for (const listener of [...(canvasEl.listeners.mousemove ?? [])]) {
      listener(event);
    }
  };

  return {
    container,
    dispatchKey,
    dispatchCanvasMouseMove,
    windowListeners,
    getCanvasEl: () => canvasEl,
  };
}

describe('PongBlitzMinigame controller', () => {
  it('waits for Space to start, exposes 480x480 canvas, forfeits on Escape while playing, and cleans up all listeners', () => {
    const sound = new SoundManager();
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new PongBlitzMinigame(sound, onComplete);
    const { container, windowListeners, getCanvasEl } = createMockMountContainer();

    expect(game.getDisplayCanvas()).toBeNull();
    game.mount(container);

    const canvas = game.getDisplayCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas?.width).toBe(480);
    expect(canvas?.height).toBe(480);

    // Before pressing Space, updates must not step ball or trigger gameOver
    for (let i = 0; i < 200; i++) {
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
    expect(windowListeners.keyup).toHaveLength(0);
    expect(getCanvasEl()?.listeners.mousemove ?? []).toHaveLength(0);
  });

  it('starts on Space, earns tickets on return, ends on 1 miss, and collects on Escape after gameOver', () => {
    const sound = new SoundManager();
    const breakSpy = vi.spyOn(sound, 'playBrickBreak');
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new PongBlitzMinigame(sound, onComplete);
    const { container, dispatchKey, dispatchCanvasMouseMove } = createMockMountContainer();

    game.mount(container);
    dispatchKey(' ', 'keydown', { repeat: true });
    dispatchKey(' ', 'keydown');

    // Keep paddle near center to return the initial serve
    for (let i = 0; i < 60 && breakSpy.mock.calls.length === 0; i++) {
      game.update(0.03);
    }
    expect(breakSpy).toHaveBeenCalled();

    // Move paddle completely away to top via mouse Y so the next incoming ball misses
    dispatchCanvasMouseMove(0);
    for (let i = 0; i < 400 && loseSpy.mock.calls.length === 0; i++) {
      dispatchCanvasMouseMove(0);
      game.update(0.03);
    }

    expect(loseSpy).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    game.handleEscape();
    game.handleEscape();

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0][0].completedNaturally).toBe(true);
    expect(onComplete.mock.calls[0][0].baseTickets).toBeGreaterThanOrEqual(
      PONG_BLITZ_CONFIG.ticketsPerReturn,
    );

    game.unmount();
  });

  it('forceEnd returns earned tickets with completedNaturally true and blocks further onComplete calls', () => {
    const sound = new SoundManager();
    const onComplete = vi.fn();
    const game = new PongBlitzMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);
    dispatchKey(' ', 'keydown');
    // Return initial serve (paddle starts centered, serve arrives near center)
    for (let i = 0; i < 40; i++) {
      game.update(0.03);
    }

    const result = game.forceEnd();
    expect(result.completedNaturally).toBe(true);
    expect(result.baseTickets).toBeGreaterThanOrEqual(PONG_BLITZ_CONFIG.ticketsPerReturn);

    game.handleEscape();
    expect(onComplete).not.toHaveBeenCalled();

    game.unmount();
  });
});
