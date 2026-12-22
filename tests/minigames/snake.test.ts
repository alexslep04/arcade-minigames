import { describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';
import {
  SnakeMinigame,
  calculateSnakeBaseTickets,
  createSnakeState,
  queueDirection,
  stepSnake,
  type SnakeState,
} from '../../src/minigames/snake';

describe('calculateSnakeBaseTickets', () => {
  it('computes base tickets with 10 and 20 food milestone bonuses', () => {
    expect(calculateSnakeBaseTickets(0)).toBe(0);
    expect(calculateSnakeBaseTickets(1)).toBe(15);
    expect(calculateSnakeBaseTickets(9)).toBe(135);
    expect(calculateSnakeBaseTickets(10)).toBe(200);
    expect(calculateSnakeBaseTickets(20)).toBe(450);
  });

  it('clamps negative values to zero', () => {
    expect(calculateSnakeBaseTickets(-5)).toBe(0);
  });
});

describe('createSnakeState', () => {
  it('creates a 3-segment snake on a 20x20 grid moving right with food on an unoccupied cell', () => {
    const state = createSnakeState(() => 0.25);

    expect(state.gridSize).toBe(20);
    expect(state.segments).toHaveLength(3);
    expect(state.direction).toBe('right');
    expect(state.directionQueue).toEqual([]);
    expect(state.foodEaten).toBe(0);
    expect(state.crashed).toBe(false);

    // Segments should be aligned horizontally heading right
    expect(state.segments[0].y).toBe(state.segments[1].y);
    expect(state.segments[1].y).toBe(state.segments[2].y);
    expect(state.segments[0].x).toBe(state.segments[1].x + 1);
    expect(state.segments[1].x).toBe(state.segments[2].x + 1);

    expect(state.food).not.toBeNull();
    if (state.food) {
      expect(state.food.x).toBeGreaterThanOrEqual(0);
      expect(state.food.x).toBeLessThan(20);
      expect(state.food.y).toBeGreaterThanOrEqual(0);
      expect(state.food.y).toBeLessThan(20);
      const overlapsSnake = state.segments.some(
        (seg) => seg.x === state.food!.x && seg.y === state.food!.y,
      );
      expect(overlapsSnake).toBe(false);
    }
  });
});

describe('stepSnake', () => {
  it('grows snake, increments foodEaten, and spawns new food on an unoccupied cell when eating', () => {
    const state = createSnakeState(() => 0);
    const head = state.segments[0];
    state.food = { x: head.x + 1, y: head.y };

    const result = stepSnake(state, () => 0.5);

    expect(result).toEqual({ ateFood: true, crashed: false });
    expect(state.segments).toHaveLength(4);
    expect(state.segments[0]).toEqual({ x: head.x + 1, y: head.y });
    expect(state.foodEaten).toBe(1);
    expect(state.crashed).toBe(false);
    expect(state.food).not.toBeNull();
    if (state.food) {
      const overlapsSnake = state.segments.some(
        (seg) => seg.x === state.food!.x && seg.y === state.food!.y,
      );
      expect(overlapsSnake).toBe(false);
    }
  });

  it('detects wall collisions on all edges', () => {
    const rightWallState: SnakeState = {
      gridSize: 20,
      segments: [
        { x: 19, y: 10 },
        { x: 18, y: 10 },
        { x: 17, y: 10 },
      ],
      direction: 'right',
      directionQueue: [],
      food: { x: 0, y: 0 },
      foodEaten: 0,
      crashed: false,
    };
    expect(stepSnake(rightWallState)).toEqual({ ateFood: false, crashed: true });
    expect(rightWallState.crashed).toBe(true);

    const topWallState: SnakeState = {
      gridSize: 20,
      segments: [
        { x: 5, y: 0 },
        { x: 5, y: 1 },
        { x: 5, y: 2 },
      ],
      direction: 'up',
      directionQueue: [],
      food: { x: 0, y: 0 },
      foodEaten: 0,
      crashed: false,
    };
    expect(stepSnake(topWallState)).toEqual({ ateFood: false, crashed: true });
    expect(topWallState.crashed).toBe(true);
  });

  it('detects self collision when head moves into body segment', () => {
    const state: SnakeState = {
      gridSize: 20,
      segments: [
        { x: 5, y: 5 },
        { x: 6, y: 5 },
        { x: 6, y: 6 },
        { x: 5, y: 6 },
        { x: 4, y: 6 },
        { x: 4, y: 5 },
      ],
      direction: 'down',
      directionQueue: [],
      food: { x: 0, y: 0 },
      foodEaten: 3,
      crashed: false,
    };

    const result = stepSnake(state);

    expect(result).toEqual({ ateFood: false, crashed: true });
    expect(state.crashed).toBe(true);
  });

  it('allows moving into the vacating tail cell when not eating food', () => {
    const state: SnakeState = {
      gridSize: 20,
      segments: [
        { x: 5, y: 5 },
        { x: 6, y: 5 },
        { x: 6, y: 6 },
        { x: 5, y: 6 },
      ],
      direction: 'down',
      directionQueue: [],
      food: { x: 0, y: 0 },
      foodEaten: 1,
      crashed: false,
    };

    const result = stepSnake(state);

    expect(result).toEqual({ ateFood: false, crashed: false });
    expect(state.crashed).toBe(false);
    expect(state.segments[0]).toEqual({ x: 5, y: 6 });
  });
});

describe('queueDirection (rapid-key reversal protection)', () => {
  it('ignores direct 180-degree opposite direction', () => {
    const state = createSnakeState(() => 0);
    expect(state.direction).toBe('right');

    queueDirection(state, 'left');
    expect(state.directionQueue).toEqual([]);

    const headBefore = { ...state.segments[0] };
    const result = stepSnake(state);
    expect(result.crashed).toBe(false);
    expect(state.direction).toBe('right');
    expect(state.segments[0]).toEqual({ x: headBefore.x + 1, y: headBefore.y });
  });

  it('executes queued up -> left across two ticks without reversing directly into body', () => {
    const state = createSnakeState(() => 0);
    state.food = { x: 0, y: 0 };
    const startHead = { ...state.segments[0] };

    queueDirection(state, 'up');
    queueDirection(state, 'left');

    expect(state.directionQueue).toEqual(['up', 'left']);

    const tick1 = stepSnake(state);
    expect(tick1.crashed).toBe(false);
    expect(state.direction).toBe('up');
    expect(state.segments[0]).toEqual({ x: startHead.x, y: startHead.y - 1 });

    const tick2 = stepSnake(state);
    expect(tick2.crashed).toBe(false);
    expect(state.direction).toBe('left');
    expect(state.segments[0]).toEqual({ x: startHead.x - 1, y: startHead.y - 1 });
  });

  it('ignores duplicate directions and caps the queue at 2 entries', () => {
    const state = createSnakeState(() => 0);

    queueDirection(state, 'right'); // same as current
    expect(state.directionQueue).toEqual([]);

    queueDirection(state, 'up');
    queueDirection(state, 'up'); // duplicate of last queued
    queueDirection(state, 'left');
    queueDirection(state, 'down'); // 3rd entry ignored by 2-slot queue

    expect(state.directionQueue).toEqual(['up', 'left']);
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
  getContext: (id: string) => null;
  remove: () => void;
}

function createMockMountContainer() {
  const keyListeners: Array<(event: KeyboardEvent) => void> = [];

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
    getContext() {
      return null;
    },
    remove() {},
  });

  const ownerDocument = {
    createElement: () => createEl(),
    defaultView: {
      addEventListener: (type: string, cb: (event: KeyboardEvent) => void) => {
        if (type === 'keydown') keyListeners.push(cb);
      },
      removeEventListener: (type: string, cb: (event: KeyboardEvent) => void) => {
        if (type === 'keydown') {
          const idx = keyListeners.indexOf(cb);
          if (idx >= 0) keyListeners.splice(idx, 1);
        }
      },
    },
  };

  const container = {
    ...createEl(),
    ownerDocument,
  } as unknown as HTMLElement;

  const dispatchKey = (key: string) => {
    const event = { key, preventDefault: vi.fn() } as unknown as KeyboardEvent;
    for (const listener of [...keyListeners]) {
      listener(event);
    }
  };

  return { container, dispatchKey, keyListeners };
}

describe('SnakeMinigame controller', () => {
  it('forfeits with 0 baseTickets on handleEscape and never fires onComplete twice', () => {
    const sound = new SoundManager();
    const onComplete = vi.fn();
    const game = new SnakeMinigame(sound, onComplete);
    const { container, keyListeners } = createMockMountContainer();

    expect(game.getDisplayCanvas()).toBeNull();
    game.mount(container);
    expect(keyListeners).toHaveLength(1);
    const canvas = game.getDisplayCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas?.width).toBeGreaterThan(0);
    expect(canvas?.height).toBeGreaterThan(0);

    game.handleEscape();
    game.handleEscape();

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith({
      baseTickets: 0,
      completedNaturally: false,
    });

    game.unmount();
    expect(game.getDisplayCanvas()).toBeNull();
    expect(keyListeners).toHaveLength(0);
  });

  it('waits for Space to start before moving, then plays crash sound and fires onComplete once after wall crash', () => {
    const sound = new SoundManager();
    const crashSpy = vi.spyOn(sound, 'playSnakeCrash');
    const onComplete = vi.fn();
    const game = new SnakeMinigame(sound, onComplete);
    const { container, keyListeners } = createMockMountContainer();

    game.mount(container);

    // Before pressing Space, advancing time must not move or crash the snake
    for (let i = 0; i < 25; i++) {
      game.update(0.14);
    }
    expect(crashSpy).not.toHaveBeenCalled();

    // Press Space to start
    keyListeners[0]({
      key: ' ',
      code: 'Space',
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent);

    // Advance enough steps heading right from center (x=10) to hit right wall (x=20)
    for (let i = 0; i < 20; i++) {
      game.update(0.14);
    }

    expect(crashSpy).toHaveBeenCalledTimes(1);

    // Advance past crash banner duration
    for (let i = 0; i < 10; i++) {
      game.update(0.15);
    }

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0][0].completedNaturally).toBe(true);

    game.unmount();
  });

  it('forceEnd returns current earned baseTickets with completedNaturally true and stops updates', () => {
    const sound = new SoundManager();
    const onComplete = vi.fn();
    const game = new SnakeMinigame(sound, onComplete);
    const { container } = createMockMountContainer();

    game.mount(container);
    const result = game.forceEnd();
    expect(result).toEqual({ baseTickets: 0, completedNaturally: true });

    // Further updates must not trigger onComplete or crash
    for (let i = 0; i < 30; i++) {
      game.update(0.2);
    }
    expect(onComplete).not.toHaveBeenCalled();

    game.unmount();
  });
});
