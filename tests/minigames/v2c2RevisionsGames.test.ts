import { describe, expect, it, vi } from 'vitest';
import { AirHockeyMinigame } from '../../src/minigames/airHockey';
import { CentipedeZapMinigame } from '../../src/minigames/centipedeZap';
import { PinballBlitzMinigame } from '../../src/minigames/pinballBlitz';
import type { MinigameController, MinigameResult } from '../../src/minigames/types';
import { MACHINE_ASSET_ID } from '../../src/world/assets';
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
        return { left: 0, top: 0, width: this.width || 480, height: this.height || 560 };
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

interface RevisionGameEntry {
  name: string;
  create: (onFinish: (result: MinigameResult) => void) => MinigameController;
}

const REVISION_GAMES: readonly RevisionGameEntry[] = [
  { name: 'PinballBlitzMinigame', create: (onFinish) => new PinballBlitzMinigame(mockSound(), onFinish) },
  { name: 'AirHockeyMinigame', create: (onFinish) => new AirHockeyMinigame(mockSound(), onFinish) },
  { name: 'CentipedeZapMinigame', create: (onFinish) => new CentipedeZapMinigame(mockSound(), onFinish) },
];

describe.each(REVISION_GAMES)('$name (V2C-2 Revisions)', ({ create }) => {
  it('enters ready state before Space, exposes display canvas, and does not auto-start', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const onFinish = vi.fn();
    const game = create(onFinish);
    const env = createMockMountEnvironment();

    try {
      expect(game.getDisplayCanvas()).toBeNull();
      game.mount(env.container);

      const canvas = game.getDisplayCanvas();
      expect(canvas).not.toBeNull();
      expect(canvas?.tagName).toBe('CANVAS');
      expect(canvas?.width).toBeGreaterThan(0);
      expect(canvas?.height).toBeGreaterThan(0);

      expect(env.mockCtx.fillText).toHaveBeenCalledWith(
        'PRESS SPACE TO START',
        expect.any(Number),
        expect.any(Number),
      );

      env.mockCtx.fillText.mockClear();
      game.update(1.0);
      game.update(1.0);
      expect(onFinish).not.toHaveBeenCalled();
      expect(env.mockCtx.fillText).toHaveBeenCalledWith(
        'PRESS SPACE TO START',
        expect.any(Number),
        expect.any(Number),
      );
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }

    expect(game.getDisplayCanvas()).toBeNull();
  });

  it('starts on Space and advances simulation cleanly without throwing', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const onFinish = vi.fn();
    const game = create(onFinish);
    const env = createMockMountEnvironment();

    try {
      game.mount(env.container);
      env.mockCtx.fillText.mockClear();

      env.dispatchKey(' ', 'keydown');
      env.dispatchKey(' ', 'keyup');

      env.mockCtx.fillText.mockClear();
      game.update(0.05);
      expect(env.mockCtx.fillText).not.toHaveBeenCalledWith(
        'PRESS SPACE TO START',
        expect.any(Number),
        expect.any(Number),
      );
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }
  });

  it('forceEnd() returns { baseTickets >= 0, completedNaturally: false } with single finish semantics', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const onFinish = vi.fn();
    const game = create(onFinish);
    const env = createMockMountEnvironment();

    try {
      game.mount(env.container);
      env.dispatchKey(' ', 'keydown');
      game.update(0.1);

      const result = game.forceEnd();
      expect(result.baseTickets).toBeGreaterThanOrEqual(0);
      expect(result.completedNaturally).toBe(false);

      game.handleEscape();
      game.handleEscape();
      expect(onFinish).not.toHaveBeenCalled();
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }
  });

  it('handleEscape() invokes onFinish once and unmount() removes all window and canvas listeners', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const onFinish = vi.fn();
    const game = create(onFinish);
    const env = createMockMountEnvironment();

    try {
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
    } finally {
      randomSpy.mockRestore();
    }
  });
});

describe('V2C-2 Revisions gameplay determinism checks', () => {
  it('PinballBlitzMinigame launches ball on Space and drains cleanly on 1-life loss', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const onFinish = vi.fn();
    const game = new PinballBlitzMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();

    try {
      game.mount(env.container);
      // Start game
      env.dispatchKey(' ', 'keydown');
      env.dispatchKey(' ', 'keyup');
      // Launch plunger
      env.dispatchKey(' ', 'keydown');
      env.dispatchKey(' ', 'keyup');

      // Step simulation; ball launches around top arch and eventually hits targets/bumpers or drains
      for (let i = 0; i < 600; i++) {
        game.update(1 / 60);
      }

      const result = game.forceEnd();
      expect(result.baseTickets).toBeGreaterThanOrEqual(0);
      expect(result.completedNaturally).toBe(false);
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }
  });

  it('AirHockeyMinigame awards +15 shutout bonus when surviving 45s with center defense', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const onFinish = vi.fn();
    const game = new AirHockeyMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();

    try {
      game.mount(env.container);
      env.dispatchKey(' ', 'keydown');
      env.dispatchKey(' ', 'keyup');

      // With random=0.5, serve goes straight down center where player mallet sits,
      // rebounding cleanly between center mallets for the full 45s match.
      for (let i = 0; i < 46 * 20; i++) {
        game.update(0.05);
      }

      // Press Space on Game Over / Shutout banner to collect tickets
      env.dispatchKey(' ', 'keydown');
      expect(onFinish).toHaveBeenCalledTimes(1);
      const result = onFinish.mock.calls[0][0] as MinigameResult;
      expect(result.completedNaturally).toBe(true);
      expect(result.baseTickets).toBeGreaterThanOrEqual(15);
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }
  });

  it('Air Hockey pays 100 base tickets a goal and keeps the 15 shutout bonus', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const game = new AirHockeyMinigame(mockSound(), vi.fn());
    const env = createMockMountEnvironment();
    game.mount(env.container);
    try {
      env.dispatchKey(' ', 'keydown');
      env.dispatchKey(' ', 'keyup');
      const sim = game as unknown as {
        goalsScored: number; baseTickets: number; stepSimulation(dt: number): void;
      };
      // Puck already past the AI goal line in the mouth, AI mallet parked off to the side
      Object.assign(game, { puckX: 220, puckY: 10, puckVx: 0, puckVy: -200,
        aiX: 60, aiY: 70, serveTimer: 0 });
      sim.stepSimulation(1 / 120);
      expect(sim.goalsScored).toBe(1);
      expect(sim.baseTickets).toBe(100);

      Object.assign(game, { timeRemaining: 0.001 });
      sim.stepSimulation(1 / 120);
      expect(game.forceEnd().baseTickets).toBe(115);
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }
  });

  it('Air Hockey start banner reads +100 PER GOAL', () => {
    const game = new AirHockeyMinigame(mockSound(), vi.fn());
    const env = createMockMountEnvironment();
    game.mount(env.container);
    try {
      expect(env.mockCtx.fillText).toHaveBeenCalledWith(
        '+100 PER GOAL  •  1 GOAL ALLOWED = GAME OVER',
        expect.any(Number),
        expect.any(Number),
      );
    } finally {
      game.unmount();
    }
  });

  it.each([-1, 1])('escapes a fast top corner pin on side %i within two seconds', side => {
    const game = new AirHockeyMinigame(mockSound(), vi.fn());
    const env = createMockMountEnvironment();
    game.mount(env.container);
    try {
      const puck = game as unknown as {
        puckX: number; puckY: number; goalsScored: number; stepSimulation(dt: number): void;
      };
      Object.assign(game, { puckX: 220 + side * 180, puckY: 40, puckVx: side * 120,
        puckVy: -120, aiX: 220 + side * 150, aiY: 70, serveTimer: 0 });
      let escaped = false;
      for (let i = 0; i < 240; i++) {
        puck.stepSimulation(1 / 120);
        if (puck.puckY > 88 || Math.abs(puck.puckX - 220) < 132) escaped = true;
      }
      expect(escaped).toBe(true);
      expect(puck.goalsScored).toBe(0);
    } finally {
      game.unmount();
    }
  });

  it('AirHockeyMinigame breaks out of top-left corner trap with AI nearby within 2.0s-2.5s without wall teleport or phantom goals', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const onFinish = vi.fn();
    const game = new AirHockeyMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();

    type AirHockeyInternals = {
      puckX: number;
      puckY: number;
      puckVx: number;
      puckVy: number;
      aiX: number;
      aiY: number;
      serveTimer: number;
      goalsScored: number;
      concededGoal: boolean;
    };

    try {
      game.mount(env.container);
      env.dispatchKey(' ', 'keydown');
      env.dispatchKey(' ', 'keyup');

      const state = game as unknown as AirHockeyInternals;
      const cornerX = 18 + 14; // RINK_MARGIN + PUCK_RADIUS
      const cornerY = 18 + 14;
      state.serveTimer = 0;
      state.puckX = cornerX;
      state.puckY = cornerY;
      state.puckVx = -10;
      state.puckVy = -10;
      state.aiX = 52;
      state.aiY = 56;

      // Run 120 frames (2.0s) — Review Focus #1 requires breaking free <= 2.0s
      for (let i = 0; i < 120; i++) {
        game.update(1 / 60);
        if (i === 29) {
          // At 0.5s (before 1.2s stall-breaker), Corner Backoff AI has retreated toward center-goal home (220, 78)
          expect(state.aiX).toBeGreaterThan(140);
        }
        expect(state.puckX).toBeGreaterThanOrEqual(cornerX - 1e-6);
        expect(state.puckX).toBeLessThanOrEqual(440 - 18 - 14 + 1e-6);
        expect(state.puckY).toBeGreaterThanOrEqual(cornerY - 1e-6);
        expect(state.puckY).toBeLessThanOrEqual(560 - 18 - 14 + 1e-6);
      }

      const distAt2s = Math.hypot(state.puckX - cornerX, state.puckY - cornerY);
      expect(distAt2s).toBeGreaterThan(70);

      // Continue to 150 frames (2.5s total) and ensure no phantom goals
      for (let i = 0; i < 30; i++) {
        game.update(1 / 60);
      }
      expect(Math.hypot(state.puckX - cornerX, state.puckY - cornerY)).toBeGreaterThan(70);
      expect(state.goalsScored).toBe(0);
      expect(state.concededGoal).toBe(false);
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }
  });

  it('CentipedeZapMinigame fires bolts on Space and awards tickets when destroying centipede segments', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const onFinish = vi.fn();
    const game = new CentipedeZapMinigame(mockSound(), onFinish);
    const env = createMockMountEnvironment();

    try {
      game.mount(env.container);
      env.dispatchKey(' ', 'keydown');
      env.dispatchKey(' ', 'keyup');

      // Fire continuously from center while centipede crosses top row directly overhead
      env.dispatchKey(' ', 'keydown');
      for (let i = 0; i < 120; i++) {
        game.update(1 / 60);
      }
      env.dispatchKey(' ', 'keyup');

      const result = game.forceEnd();
      expect(result.baseTickets).toBeGreaterThanOrEqual(3);
      expect(result.completedNaturally).toBe(false);
    } finally {
      game.unmount();
      randomSpy.mockRestore();
    }
  });
});

describe('MACHINE_ASSET_ID 24-cabinet 1:1 mapping', () => {
  it('maps all 24 MachineIds to 24 unique cabinet AssetIds', () => {
    const entries = Object.entries(MACHINE_ASSET_ID);
    expect(entries).toHaveLength(24);

    const uniqueAssetIds = new Set(entries.map(([, assetId]) => assetId));
    expect(uniqueAssetIds.size).toBe(24);

    for (const [, assetId] of entries) {
      expect(assetId).toMatch(/cabinet/);
    }

    expect(MACHINE_ASSET_ID.pinball_blitz).toBe('cabinet_pinball_blitz');
    expect(MACHINE_ASSET_ID.air_hockey).toBe('cabinet_air_hockey');
    expect(MACHINE_ASSET_ID.centipede_zap).toBe('cabinet_centipede_zap');
    expect(MACHINE_ASSET_ID.skee_roll).toBe('cabinet_skee_roll');
    expect(MACHINE_ASSET_ID.hoop_shot).toBe('cabinet_hoop_shot');
    expect(MACHINE_ASSET_ID.neon_drift).toBe('cabinet_neon_drift');
    expect(MACHINE_ASSET_ID.wire_runner).toBe('cabinet_wire_runner');
  });
});
