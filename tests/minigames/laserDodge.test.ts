import { describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';
import { LASER_DODGE_CONFIG } from '../../src/sim/config';
import {
  LaserDodgeMinigame,
  createLaserDodgeState,
  stepLaserDodge,
} from '../../src/minigames/laserDodge';

describe('createLaserDodgeState', () => {
  it('initializes a 480x480 arena with centered player, orb away from player, no lasers, and zero score', () => {
    const state = createLaserDodgeState(() => 0.5);

    expect(state.width).toBe(480);
    expect(state.height).toBe(480);
    expect(state.playerX).toBe(240);
    expect(state.playerY).toBe(240);
    expect(state.playerRadius).toBeGreaterThan(0);
    expect(state.orbRadius).toBeGreaterThan(0);
    expect(Math.hypot(state.orbX - state.playerX, state.orbY - state.playerY)).toBeGreaterThan(
      state.playerRadius + state.orbRadius,
    );
    expect(state.lasers).toEqual([]);
    expect(state.spawnTimer).toBeGreaterThan(0);
    expect(state.survivalSeconds).toBe(0);
    expect(state.orbsCollected).toBe(0);
    expect(state.baseTickets).toBe(0);
    expect(state.gameOver).toBe(false);
  });
});

describe('stepLaserDodge', () => {
  it('moves player in 2D and clamps position to arena boundaries', () => {
    const state = createLaserDodgeState(() => 0.1);
    state.spawnTimer = 999;

    stepLaserDodge(state, 0.1, 1, -1, () => 0.5);
    expect(state.playerX).toBeGreaterThan(240);
    expect(state.playerY).toBeLessThan(240);

    for (let i = 0; i < 60; i++) {
      stepLaserDodge(state, 0.1, -1, -1, () => 0.5);
    }
    expect(state.playerX).toBeGreaterThanOrEqual(state.playerRadius);
    expect(state.playerY).toBeGreaterThanOrEqual(state.playerRadius);

    for (let i = 0; i < 60; i++) {
      stepLaserDodge(state, 0.1, 1, 1, () => 0.5);
    }
    expect(state.playerX).toBeLessThanOrEqual(state.width - state.playerRadius);
    expect(state.playerY).toBeLessThanOrEqual(state.height - state.playerRadius);
  });

  it('transitions telegraphed lasers warning (0.85s) -> active (0.45s) -> removed, and keeps warning beams safe', () => {
    const state = createLaserDodgeState(() => 0.1);
    state.spawnTimer = 999;
    state.lasers.push({
      axis: 'horizontal',
      position: state.playerY, // directly over player
      halfWidth: 10,
      phase: 'warning',
      timer: 0.85,
    });

    // Overlapping during warning phase must be SAFE
    const warnStep = stepLaserDodge(state, 0.5, 0, 0, () => 0.5);
    expect(warnStep.hitLaser).toBe(false);
    expect(warnStep.gameOver).toBe(false);
    expect(state.lasers).toHaveLength(1);
    expect(state.lasers[0].phase).toBe('warning');

    // Move player well out of the laser path before it activates
    state.playerY = 60;
    const activateStep = stepLaserDodge(state, 0.4, 0, 0, () => 0.5);
    expect(activateStep.hitLaser).toBe(false);
    expect(state.lasers).toHaveLength(1);
    expect(state.lasers[0].phase).toBe('active');

    // Advance past remaining 0.45s active duration -> removed
    stepLaserDodge(state, 0.5, 0, 0, () => 0.5);
    expect(state.lasers).toHaveLength(0);
  });

  it('ends immediately (1 life) when player touches an active horizontal or vertical laser', () => {
    const stateH = createLaserDodgeState(() => 0.1);
    stateH.spawnTimer = 999;
    stateH.baseTickets = 26;
    stateH.lasers.push({
      axis: 'horizontal',
      position: stateH.playerY + 5,
      halfWidth: 10,
      phase: 'active',
      timer: 0.3,
    });

    const hitH = stepLaserDodge(stateH, 0.016, 0, 0, () => 0.5);
    expect(hitH.hitLaser).toBe(true);
    expect(hitH.gameOver).toBe(true);
    expect(stateH.gameOver).toBe(true);
    expect(stateH.baseTickets).toBe(26);

    const stateV = createLaserDodgeState(() => 0.1);
    stateV.spawnTimer = 999;
    stateV.lasers.push({
      axis: 'vertical',
      position: stateV.playerX - 5,
      halfWidth: 10,
      phase: 'active',
      timer: 0.3,
    });

    const hitV = stepLaserDodge(stateV, 0.016, 0, 0, () => 0.5);
    expect(hitV.hitLaser).toBe(true);
    expect(hitV.gameOver).toBe(true);
    expect(stateV.gameOver).toBe(true);
  });

  it('awards ticketsPerOrb on orb pickup, respawns orb away from player, and accumulates survival tickets per whole second', () => {
    const state = createLaserDodgeState(() => 0.1);
    state.spawnTimer = 999;
    // Place orb right at player
    state.orbX = state.playerX + 4;
    state.orbY = state.playerY;

    const res = stepLaserDodge(state, 0.1, 0, 0, () => 0.5);
    expect(res.orbCollected).toBe(true);
    expect(res.gameOver).toBe(false);
    expect(state.orbsCollected).toBe(1);
    expect(state.baseTickets).toBe(LASER_DODGE_CONFIG.ticketsPerOrb);
    // Orb respawned away from player even with constant rng
    expect(Math.hypot(state.orbX - state.playerX, state.orbY - state.playerY)).toBeGreaterThan(60);

    // Advance 2.4 more seconds (total 2.5s) -> 2 whole seconds of survival tickets
    for (let i = 0; i < 24; i++) {
      stepLaserDodge(state, 0.1, 0, 0, () => 0.5);
    }
    expect(Math.floor(state.survivalSeconds)).toBe(2);
    expect(state.baseTickets).toBe(
      LASER_DODGE_CONFIG.ticketsPerOrb + 2 * LASER_DODGE_CONFIG.ticketsPerSecond,
    );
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

describe('LaserDodgeMinigame controller', () => {
  it('waits for Space to start, exposes 480x480 canvas, forfeits on Escape while playing, and never fires onComplete twice', () => {
    const sound = new SoundManager();
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new LaserDodgeMinigame(sound, onComplete);
    const { container, windowListeners } = createMockMountContainer();

    expect(game.getDisplayCanvas()).toBeNull();
    game.mount(container);

    const canvas = game.getDisplayCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas?.width).toBe(480);
    expect(canvas?.height).toBe(480);

    // Before pressing Space, updates must not spawn lasers or trigger loss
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
  });

  it('starts on Space, accumulates survival tickets, ends on 1 active laser hit, and collects on Escape after gameOver', () => {
    const sound = new SoundManager();
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new LaserDodgeMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);
    dispatchKey(' ', 'keydown', { repeat: true });
    // Repeat space shouldn't start; real space starts
    dispatchKey(' ', 'keydown');

    // Stand still until a laser hits the player (at least 1s survival guaranteed before first active beam)
    for (let i = 0; i < 1200 && loseSpy.mock.calls.length === 0; i++) {
      game.update(0.05);
    }

    expect(loseSpy).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    // Extra updates after game over must not replay lose sound
    for (let i = 0; i < 10; i++) {
      game.update(0.05);
    }
    expect(loseSpy).toHaveBeenCalledTimes(1);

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
    const game = new LaserDodgeMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);
    dispatchKey(' ', 'keydown');
    // Survive 1.2s (before first laser can finish its 0.85s warning + spawnTimer)
    for (let i = 0; i < 12; i++) {
      game.update(0.1);
    }

    const result = game.forceEnd();
    expect(result.completedNaturally).toBe(true);
    expect(result.baseTickets).toBeGreaterThanOrEqual(LASER_DODGE_CONFIG.ticketsPerSecond);

    game.handleEscape();
    expect(onComplete).not.toHaveBeenCalled();

    game.unmount();
  });
});
