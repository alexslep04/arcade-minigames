import { describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';
import { BRICK_BREAKER_CONFIG } from '../../src/sim/config';
import {
  BrickBreakerMinigame,
  createBrickBreakerState,
  createBrickGrid,
  launchBall,
  stepBrickBreaker,
} from '../../src/minigames/brickBreaker';

describe('createBrickGrid', () => {
  it('creates 50 bricks (5 rows x 10 cols) with configured row ticket values', () => {
    const bricks = createBrickGrid();

    expect(bricks).toHaveLength(BRICK_BREAKER_CONFIG.rows * BRICK_BREAKER_CONFIG.cols);

    for (const brick of bricks) {
      expect(brick.alive).toBe(true);
      expect(brick.width).toBeGreaterThan(0);
      expect(brick.height).toBeGreaterThan(0);
      expect(brick.color.length).toBeGreaterThan(0);
      expect(brick.tickets).toBe(BRICK_BREAKER_CONFIG.rowTickets[brick.row]);
    }

    const row0 = bricks.filter((b) => b.row === 0);
    const row1 = bricks.filter((b) => b.row === 1);
    const row2 = bricks.filter((b) => b.row === 2);
    const row3 = bricks.filter((b) => b.row === 3);
    const row4 = bricks.filter((b) => b.row === 4);

    expect(row0).toHaveLength(10);
    expect(row1).toHaveLength(10);
    expect(row2).toHaveLength(10);
    expect(row3).toHaveLength(10);
    expect(row4).toHaveLength(10);

    expect(row0.every((b) => b.tickets === 4)).toBe(true);
    expect(row1.every((b) => b.tickets === 4)).toBe(true);
    expect(row2.every((b) => b.tickets === 3)).toBe(true);
    expect(row3.every((b) => b.tickets === 3)).toBe(true);
    expect(row4.every((b) => b.tickets === 2)).toBe(true);
  });
});

describe('createBrickBreakerState', () => {
  it('starts with 3 lives, unlaunched ball, 0 tickets, 0 boardsCleared, and gameOver false', () => {
    const state = createBrickBreakerState();

    expect(state.lives).toBe(3);
    expect(state.launched).toBe(false);
    expect(state.baseTickets).toBe(0);
    expect(state.boardsCleared).toBe(0);
    expect(state.gameOver).toBe(false);
    expect(state.bricks).toHaveLength(50);
    expect(state.ballVx).toBe(0);
    expect(state.ballVy).toBe(0);
    expect(state.ballX).toBe(state.paddleX);
  });
});

describe('launchBall', () => {
  it('launches the ball upward with speed matching state.ballSpeed', () => {
    const state = createBrickBreakerState();
    launchBall(state);

    expect(state.launched).toBe(true);
    expect(state.ballVy).toBeLessThan(0);
    const speed = Math.hypot(state.ballVx, state.ballVy);
    expect(speed).toBeCloseTo(state.ballSpeed, 5);
  });

  it('does nothing when gameOver is true', () => {
    const state = createBrickBreakerState();
    state.gameOver = true;
    launchBall(state);

    expect(state.launched).toBe(false);
    expect(state.ballVx).toBe(0);
    expect(state.ballVy).toBe(0);
  });
});

describe('stepBrickBreaker', () => {
  it('adds brick tickets to baseTickets and marks brick dead on collision', () => {
    const state = createBrickBreakerState();
    const target = state.bricks[state.bricks.length - 1];
    state.launched = true;
    state.ballX = target.x + target.width / 2;
    state.ballY = target.y + target.height + state.ballRadius + 1;
    state.ballVx = 0;
    state.ballVy = -state.ballSpeed;

    const result = stepBrickBreaker(state, 0.016, 0);

    expect(result.brickBroken).toBe(true);
    expect(result.boardCleared).toBe(false);
    expect(target.alive).toBe(false);
    expect(state.baseTickets).toBe(target.tickets);
    expect(state.ballVy).toBeGreaterThan(0);
  });

  it('awards +50 bonus, increments boardsCleared, spawns fresh 50-brick grid, increases ballSpeed, and resets ball on final brick', () => {
    const state = createBrickBreakerState();
    const initialSpeed = state.ballSpeed;
    for (let i = 0; i < state.bricks.length - 1; i++) {
      state.bricks[i].alive = false;
    }
    const lastBrick = state.bricks[state.bricks.length - 1];

    state.launched = true;
    state.ballX = lastBrick.x + lastBrick.width / 2;
    state.ballY = lastBrick.y + lastBrick.height + state.ballRadius + 1;
    state.ballVx = 0;
    state.ballVy = -state.ballSpeed;

    const result = stepBrickBreaker(state, 0.016, 0);

    expect(result.brickBroken).toBe(true);
    expect(result.boardCleared).toBe(true);
    expect(state.baseTickets).toBe(lastBrick.tickets + BRICK_BREAKER_CONFIG.boardClearBonus);
    expect(state.boardsCleared).toBe(1);
    expect(state.bricks).toHaveLength(50);
    expect(state.bricks.every((b) => b.alive)).toBe(true);
    expect(state.ballSpeed).toBeGreaterThan(initialSpeed);
    expect(state.launched).toBe(false);
    expect(state.ballX).toBe(state.paddleX);
  });

  it('decrements lives from 3 -> 2 -> 1 -> 0 when ball falls below height and sets gameOver at 0', () => {
    const state = createBrickBreakerState();
    expect(state.lives).toBe(3);

    // Life 3 -> 2
    state.launched = true;
    state.ballY = state.height + state.ballRadius + 2;
    state.ballVx = 0;
    state.ballVy = state.ballSpeed;
    const miss1 = stepBrickBreaker(state, 0.016, 0);
    expect(miss1.lifeLost).toBe(true);
    expect(miss1.gameOver).toBe(false);
    expect(state.lives).toBe(2);
    expect(state.launched).toBe(false);
    expect(state.gameOver).toBe(false);

    // Life 2 -> 1
    state.launched = true;
    state.ballY = state.height + state.ballRadius + 2;
    state.ballVx = 0;
    state.ballVy = state.ballSpeed;
    const miss2 = stepBrickBreaker(state, 0.016, 0);
    expect(miss2.lifeLost).toBe(true);
    expect(miss2.gameOver).toBe(false);
    expect(state.lives).toBe(1);
    expect(state.launched).toBe(false);
    expect(state.gameOver).toBe(false);

    // Life 1 -> 0 (Game Over)
    state.launched = true;
    state.ballY = state.height + state.ballRadius + 2;
    state.ballVx = 0;
    state.ballVy = state.ballSpeed;
    const miss3 = stepBrickBreaker(state, 0.016, 0);
    expect(miss3.lifeLost).toBe(true);
    expect(miss3.gameOver).toBe(true);
    expect(state.lives).toBe(0);
    expect(state.gameOver).toBe(true);
  });

  it('reflects ball upward off paddle with angle based on horizontal hit offset', () => {
    const makeBounceAtOffset = (offsetPx: number) => {
      const state = createBrickBreakerState();
      state.launched = true;
      state.ballX = state.paddleX + offsetPx;
      // Place just above paddle top moving downward so it contacts the paddle in one step
      state.ballY = state.height - 20 - state.paddleHeight - state.ballRadius + 1;
      state.ballVx = 0;
      state.ballVy = state.ballSpeed;
      const res = stepBrickBreaker(state, 0.016, 0);
      return { state, res };
    };

    const center = makeBounceAtOffset(0);
    expect(center.res.paddleHit).toBe(true);
    expect(center.state.ballVy).toBeLessThan(0);
    expect(Math.abs(center.state.ballVx)).toBeLessThan(1);

    const leftEdge = makeBounceAtOffset(-30);
    expect(leftEdge.res.paddleHit).toBe(true);
    expect(leftEdge.state.ballVy).toBeLessThan(0);
    expect(leftEdge.state.ballVx).toBeLessThan(-50);

    const rightEdge = makeBounceAtOffset(30);
    expect(rightEdge.res.paddleHit).toBe(true);
    expect(rightEdge.state.ballVy).toBeLessThan(0);
    expect(rightEdge.state.ballVx).toBeGreaterThan(50);

    const slightRight = makeBounceAtOffset(10);
    expect(slightRight.res.paddleHit).toBe(true);
    expect(rightEdge.state.ballVx).toBeGreaterThan(slightRight.state.ballVx);
  });

  it('clamps paddle movement within board bounds and carries unlaunched ball', () => {
    const state = createBrickBreakerState();

    for (let i = 0; i < 60; i++) {
      stepBrickBreaker(state, 0.05, -1);
    }
    expect(state.paddleX).toBe(state.paddleWidth / 2);
    expect(state.ballX).toBe(state.paddleX);

    for (let i = 0; i < 120; i++) {
      stepBrickBreaker(state, 0.05, 1);
    }
    expect(state.paddleX).toBe(state.width - state.paddleWidth / 2);
    expect(state.ballX).toBe(state.paddleX);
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
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
  getContext: (id: string) => null;
  remove: () => void;
}

function createMockMountContainer() {
  const windowListeners: Record<string, Array<(event: KeyboardEvent) => void>> = {
    keydown: [],
    keyup: [],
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
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 480, height: 480 };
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

  const dispatchKey = (key: string, type: 'keydown' | 'keyup' = 'keydown') => {
    const event = { key, preventDefault: vi.fn() } as unknown as KeyboardEvent;
    for (const listener of [...(windowListeners[type] ?? [])]) {
      listener(event);
    }
  };

  return { container, dispatchKey, windowListeners };
}

describe('BrickBreakerMinigame controller', () => {
  it('forfeits with 0 baseTickets on Escape while playing and never fires onComplete twice', () => {
    const sound = new SoundManager();
    const onComplete = vi.fn();
    const game = new BrickBreakerMinigame(sound, onComplete);
    const { container, dispatchKey, windowListeners } = createMockMountContainer();

    game.mount(container);
    expect(windowListeners.keydown).toHaveLength(1);

    dispatchKey('Escape');
    dispatchKey('Escape');

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith({
      baseTickets: 0,
      completedNaturally: false,
    });

    game.unmount();
    expect(windowListeners.keydown).toHaveLength(0);
    expect(windowListeners.keyup).toHaveLength(0);
  });

  it('plays sfx during play and collects earned tickets via Enter/Space/Escape after game over', () => {
    const sound = new SoundManager();
    const breakSpy = vi.spyOn(sound, 'playBrickBreak');
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new BrickBreakerMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);

    // Move paddle to the far left so launched ball misses on return
    dispatchKey('ArrowLeft', 'keydown');
    for (let i = 0; i < 40; i++) {
      game.update(0.02);
    }
    dispatchKey('ArrowLeft', 'keyup');

    // Launch each of the 3 lives until gameOver
    for (let life = 0; life < 3; life++) {
      dispatchKey(' ', 'keydown');
      for (let i = 0; i < 1000 && loseSpy.mock.calls.length <= life; i++) {
        game.update(0.02);
      }
    }

    expect(breakSpy).toHaveBeenCalled();
    expect(loseSpy).toHaveBeenCalledTimes(3);
    expect(onComplete).not.toHaveBeenCalled();

    // Additional updates while on Game Over screen must not replay lose SFX
    for (let i = 0; i < 10; i++) {
      game.update(0.02);
    }
    expect(loseSpy).toHaveBeenCalledTimes(3);

    // Post-game-over Space collects earned tickets cleanly
    dispatchKey(' ', 'keydown');
    dispatchKey('Escape', 'keydown');

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0][0].completedNaturally).toBe(true);
    expect(onComplete.mock.calls[0][0].baseTickets).toBeGreaterThan(0);

    game.unmount();
  });

  it('forceEnd returns current baseTickets with completedNaturally true and prevents further completion', () => {
    const sound = new SoundManager();
    const onComplete = vi.fn();
    const game = new BrickBreakerMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);
    dispatchKey(' ', 'keydown');
    for (let i = 0; i < 100; i++) {
      game.update(0.02);
    }

    const result = game.forceEnd();
    expect(result.completedNaturally).toBe(true);
    expect(result.baseTickets).toBeGreaterThanOrEqual(0);

    dispatchKey('Escape', 'keydown');
    expect(onComplete).not.toHaveBeenCalled();

    game.unmount();
  });
});
