import { describe, expect, it, vi } from 'vitest';
import { DinoRunnerMinigame } from '../../src/minigames/dinoRunner';
import { MemoryMatrixMinigame } from '../../src/minigames/memoryMatrix';
import { ReactionRushMinigame } from '../../src/minigames/reactionRush';
import { RhythmBeatMinigame } from '../../src/minigames/rhythmBeat';
import { MACHINE_SCORE_PROFILES } from '../../src/sim/config';
import { TargetGalleryMinigame } from '../../src/minigames/targetGallery';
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

interface BatchBGameEntry {
  name: string;
  create: (onFinish: (result: MinigameResult) => void) => MinigameController;
}

const BATCH_B_GAMES: readonly BatchBGameEntry[] = [
  { name: 'ReactionRushMinigame', create: (onFinish) => new ReactionRushMinigame(mockSound(), onFinish) },
  { name: 'DinoRunnerMinigame', create: (onFinish) => new DinoRunnerMinigame(mockSound(), onFinish) },
  { name: 'MemoryMatrixMinigame', create: (onFinish) => new MemoryMatrixMinigame(mockSound(), onFinish) },
  { name: 'TargetGalleryMinigame', create: (onFinish) => new TargetGalleryMinigame(mockSound(), onFinish) },
  { name: 'RhythmBeatMinigame', create: (onFinish) => new RhythmBeatMinigame(mockSound(), onFinish) },
];

describe.each(BATCH_B_GAMES)('$name (V2C-2 Batch B)', ({ create }) => {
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

describe('ReactionRushMinigame gameplay behavior', () => {
  it('Reaction Rush pays 30 a hit and 45 a perfect hit', () => {
    const game = new ReactionRushMinigame(mockSound(), vi.fn());
    const env = createMockMountEnvironment();

    game.mount(env.container);
    env.dispatchKey(' ', 'keydown');

    // Cursor starts at 0.12 moving right at 0.78/s -> ~0.41 after 0.372s:
    // 0.09 from the 0.50 centre, inside the 0.13 half zone but outside the 0.042 perfect core
    game.update(0.2);
    game.update(0.172);
    env.dispatchKey(' ', 'keydown');

    expect(game.forceEnd().baseTickets).toBe(30);
    game.unmount();
  });

  it('Reaction Rush texts quote the new numbers', () => {
    const game = new ReactionRushMinigame(mockSound(), vi.fn());
    const env = createMockMountEnvironment();

    game.mount(env.container);

    const texts = env.createdElements.map((el) => el.textContent ?? '');
    expect(texts.some((t) => t.includes('PERFECT CENTER +15'))).toBe(true);
    expect(env.mockCtx.fillText).toHaveBeenCalledWith(
      'CYAN ZONE: +30 TICKETS   •   GOLD CORE: +45 TICKETS',
      expect.any(Number),
      expect.any(Number),
    );
    expect(env.mockCtx.fillText).toHaveBeenCalledWith(
      '+30 HIT  •  +15 PERFECT CENTER  •  1 MISS = OUT',
      expect.any(Number),
      expect.any(Number),
    );

    game.unmount();
  });

  it('awards +45 base tickets on a perfect center hit and ends on a miss outside the zone', () => {
    const onFinish = vi.fn();
    const game = new ReactionRushMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();

    game.mount(env.container);
    env.dispatchKey(' ', 'keydown');

    // Cursor starts at 0.12 moving right at 0.78/s -> reaches center 0.50 in ~0.487s
    game.update(0.24);
    game.update(0.247);
    env.dispatchKey(' ', 'keydown');

    const result = game.forceEnd();
    expect(result.baseTickets).toBe(45);
    expect(result.completedNaturally).toBe(false);

    game.unmount();
  });
});

describe('RhythmBeatMinigame gameplay behavior', () => {
  it('a perfect run pays its maxRun', () => {
    const onFinish = vi.fn();
    const game = new RhythmBeatMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();
    game.mount(env.container);
    env.dispatchKey(' ', 'keydown');

    // Every note dead on its beat, then the rest of the 45 s chart.
    const { notes } = game as unknown as { notes: { lane: number; hitTime: number }[] };
    let time = 0;
    const advanceTo = (target: number): void => {
      for (; target - time > 1e-6; time += Math.min(0.1, target - time)) {
        game.update(Math.min(0.1, target - time));
      }
    };
    for (const { lane, hitTime } of notes) {
      advanceTo(hitTime);
      env.dispatchKey('dfjk'[lane], 'keydown');
    }
    advanceTo(45.1);
    env.dispatchKey('Enter', 'keydown');

    expect(onFinish).toHaveBeenCalledWith({
      baseTickets: MACHINE_SCORE_PROFILES.rhythm_beat.maxRun,
      completedNaturally: true,
    });
    game.unmount();
  });

  it('awards +4 tickets for hitting the first lane-0 note on beat and ends on an empty lane tap', () => {
    const onFinish = vi.fn();
    const game = new RhythmBeatMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();

    game.mount(env.container);
    env.dispatchKey(' ', 'keydown');

    // Advance in 0.15s steps to t = 1.8s (first note is lane 0 at 1.8s)
    for (let i = 0; i < 12; i++) {
      game.update(0.15);
    }

    env.dispatchKey('d', 'keydown');
    expect(game.forceEnd().baseTickets).toBe(4);
    game.unmount();

    // Empty lane tap immediately triggers 1-life game over
    const onFinishMiss = vi.fn();
    const game2 = new RhythmBeatMinigame(mockSound(), onFinishMiss);
    const env2 = createMockMountEnvironment();
    game2.mount(env2.container);
    env2.dispatchKey(' ', 'keydown');
    game2.update(0.1);
    env2.dispatchKey('k', 'keydown'); // No note at t=0.1s in lane 3
    expect(env2.mockCtx.fillText).toHaveBeenCalledWith(
      'EMPTY LANE TAP',
      expect.any(Number),
      expect.any(Number),
    );
    game2.unmount();
  });
});
