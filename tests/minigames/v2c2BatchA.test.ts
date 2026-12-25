import { describe, expect, it, vi } from 'vitest';
import { AsteroidsMinigame } from '../../src/minigames/asteroids';
import { CrossyLaneMinigame } from '../../src/minigames/crossyLane';
import { FlappyNeonMinigame } from '../../src/minigames/flappyNeon';
import { MissileCommandMinigame } from '../../src/minigames/missileCommand';
import { PacMazeMinigame } from '../../src/minigames/pacMaze';
import type { MinigameController, MinigameResult } from '../../src/minigames/types';
import { mockSound } from './sfxHarness';

interface MockElement {
  tagName: string;
  className: string;
  textContent: string | null;
  type: string;
  width: number;
  height: number;
  style: {
    cssText: string;
    color: string;
    borderColor: string;
    aspectRatio: string;
    setProperty: (name: string, value: string) => void;
  };
  children: unknown[];
  listeners: Record<string, Array<(event?: unknown) => void>>;
  append: (...nodes: unknown[]) => void;
  appendChild: (node: unknown) => unknown;
  addEventListener: (type: string, cb: (event?: unknown) => void) => void;
  removeEventListener: (type: string, cb: (event?: unknown) => void) => void;
  getContext: (id: string) => unknown;
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
  remove: () => void;
}

function createMockCanvasContext() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    shadowColor: '',
    shadowBlur: 0,
    globalAlpha: 1,
    textAlign: '',
    textBaseline: '',
    font: '',
  };
}

function createMockMountEnvironment() {
  const mockCtx = createMockCanvasContext();
  const windowListeners: Record<string, Array<(event: KeyboardEvent) => void>> = {};
  const createdElements: MockElement[] = [];

  const createEl = (tag: string): MockElement => {
    const el: MockElement = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      type: '',
      width: 0,
      height: 0,
      style: {
        cssText: '',
        color: '',
        borderColor: '',
        aspectRatio: '',
        setProperty() {},
      },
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
      getContext(id: string) {
        return id === '2d' ? mockCtx : null;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: this.width || 480, height: this.height || 480 };
      },
      remove() {},
    };
    createdElements.push(el);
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

  const totalWindowListeners = () =>
    Object.values(windowListeners).reduce((sum, list) => sum + list.length, 0);

  return {
    container,
    mockCtx,
    windowListeners,
    createdElements,
    dispatchKey,
    totalWindowListeners,
  };
}

interface BatchAGameEntry {
  name: string;
  create: (onFinish: (result: MinigameResult) => void) => MinigameController;
}

const BATCH_A_GAMES: readonly BatchAGameEntry[] = [
  { name: 'AsteroidsMinigame', create: (onFinish) => new AsteroidsMinigame(mockSound(), onFinish) },
  { name: 'FlappyNeonMinigame', create: (onFinish) => new FlappyNeonMinigame(mockSound(), onFinish) },
  { name: 'PacMazeMinigame', create: (onFinish) => new PacMazeMinigame(mockSound(), onFinish) },
  { name: 'CrossyLaneMinigame', create: (onFinish) => new CrossyLaneMinigame(mockSound(), onFinish) },
  { name: 'MissileCommandMinigame', create: (onFinish) => new MissileCommandMinigame(mockSound(), onFinish) },
];

describe.each(BATCH_A_GAMES)('$name (V2C-2 Batch A)', ({ create }) => {
  it('enters ready state on mount, does not auto-start or finish before Space, and exposes a display canvas', () => {
    const onFinish = vi.fn();
    const game = create(onFinish);
    const env = createMockMountEnvironment();

    expect(game.getDisplayCanvas()).toBeNull();
    game.mount(env.container);

    const canvas = game.getDisplayCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas?.tagName).toBe('CANVAS');
    expect(canvas?.width).toBeGreaterThan(0);
    expect(canvas?.height).toBeGreaterThan(0);

    // Ready state must draw PRESS SPACE TO START banner
    expect(env.mockCtx.fillText).toHaveBeenCalledWith(
      'PRESS SPACE TO START',
      expect.any(Number),
      expect.any(Number),
    );

    // Updating for 1.0s (and repeated ticks) before Space must NOT start or finish the game
    env.mockCtx.fillText.mockClear();
    game.update(1.0);
    game.update(1.0);
    expect(onFinish).not.toHaveBeenCalled();
    expect(env.mockCtx.fillText).toHaveBeenCalledWith(
      'PRESS SPACE TO START',
      expect.any(Number),
      expect.any(Number),
    );

    game.unmount();
    expect(game.getDisplayCanvas()).toBeNull();
  });

  it('starts gameplay on Space keydown and advances cleanly without throwing', () => {
    const onFinish = vi.fn();
    const game = create(onFinish);
    const env = createMockMountEnvironment();

    game.mount(env.container);
    env.mockCtx.fillText.mockClear();

    // Dispatch Space to start
    env.dispatchKey(' ', 'keydown');
    env.dispatchKey(' ', 'keyup');

    // After Space, PRESS SPACE TO START banner must no longer be drawn
    env.mockCtx.fillText.mockClear();
    game.update(0.05);
    expect(env.mockCtx.fillText).not.toHaveBeenCalledWith(
      'PRESS SPACE TO START',
      expect.any(Number),
      expect.any(Number),
    );

    game.unmount();
  });

  it('forceEnd() returns { baseTickets >= 0, completedNaturally: false } and prevents double-invocation of onFinish', () => {
    const onFinish = vi.fn();
    const game = create(onFinish);
    const env = createMockMountEnvironment();

    game.mount(env.container);
    env.dispatchKey(' ', 'keydown');
    game.update(0.1);

    const result = game.forceEnd();
    expect(result.baseTickets).toBeGreaterThanOrEqual(0);
    expect(result.completedNaturally).toBe(false);

    // Subsequent escape or forceEnd must not invoke onFinish
    game.handleEscape();
    game.handleEscape();
    expect(onFinish).not.toHaveBeenCalled();

    game.unmount();
  });

  it('handleEscape() invokes onFinish at most once and unmount() removes all listeners without throwing', () => {
    const onFinish = vi.fn();
    const game = create(onFinish);
    const env = createMockMountEnvironment();

    game.mount(env.container);
    expect(env.totalWindowListeners()).toBeGreaterThan(0);

    game.handleEscape();
    game.handleEscape();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledWith({
      baseTickets: 0,
      completedNaturally: false,
    });

    const canvasEl = game.getDisplayCanvas() as unknown as MockElement | null;
    expect(() => game.unmount()).not.toThrow();
    expect(() => game.unmount()).not.toThrow();
    expect(env.totalWindowListeners()).toBe(0);
    if (canvasEl) {
      const remainingCanvasListeners = Object.values(canvasEl.listeners).reduce(
        (sum, list) => sum + list.length,
        0,
      );
      expect(remainingCanvasListeners).toBe(0);
    }
  });
});

describe('CrossyLaneMinigame scoring behavior', () => {
  it('awards +6 base tickets per new highest row reached', () => {
    const onFinish = vi.fn();
    const game = new CrossyLaneMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();

    game.mount(env.container);
    env.dispatchKey(' ', 'keydown');

    // Row 0 -> Row 1 is always safe
    env.dispatchKey('w', 'keydown');
    game.update(0.05);

    const result = game.forceEnd();
    expect(result.baseTickets).toBe(6);
    expect(result.completedNaturally).toBe(false);

    game.unmount();
  });
});

describe('PacMazeMinigame ghost patrolling', () => {
  it('moves all 3 ghosts out of their spawn tiles after 1 second of 60fps updates', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const onFinish = vi.fn();
    const game = new PacMazeMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();

    try {
      const extractGhostDomeCenters = () =>
        env.mockCtx.arc.mock.calls
          .filter((call) => call[3] === Math.PI && call[4] === 0)
          .map((call) => ({ x: call[0] as number, y: call[1] as number }));

      game.mount(env.container);
      const initialGhosts = extractGhostDomeCenters();
      expect(initialGhosts).toHaveLength(3);

      env.dispatchKey(' ', 'keydown');
      for (let i = 0; i < 60; i++) {
        env.mockCtx.arc.mockClear();
        game.update(1 / 60);
      }

      const afterGhosts = extractGhostDomeCenters();
      expect(afterGhosts).toHaveLength(3);

      // Every ghost should have moved at least 1.5 tiles (48px) from its spawn tile
      for (let i = 0; i < 3; i++) {
        const distPx = Math.hypot(
          afterGhosts[i].x - initialGhosts[i].x,
          afterGhosts[i].y - initialGhosts[i].y,
        );
        expect(distPx).toBeGreaterThanOrEqual(48);
      }
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }
  });
});
