import { describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';
import { SPACE_SHOOTER_CONFIG } from '../../src/sim/config';
import {
  SpaceShooterMinigame,
  createSpaceShooterState,
  stepSpaceShooter,
} from '../../src/minigames/spaceShooter';

describe('createSpaceShooterState', () => {
  it('initializes a 480x480 playfield with 3x6=18 live aliens, centered player, wave 1, and zero tickets', () => {
    const state = createSpaceShooterState();

    expect(state.width).toBe(480);
    expect(state.height).toBe(480);
    expect(state.playerX).toBe(240);
    expect(state.playerY).toBeGreaterThan(400);
    expect(state.playerWidth).toBeGreaterThan(0);
    expect(state.wave).toBe(1);
    expect(state.alienDir).toBe(1);
    expect(state.alienSpeed).toBeGreaterThan(0);
    expect(state.aliens).toHaveLength(18);
    expect(state.aliens.every((a) => a.alive)).toBe(true);
    expect(new Set(state.aliens.map((a) => a.row))).toEqual(new Set([0, 1, 2]));
    expect(state.bullets).toEqual([]);
    expect(state.aliensDestroyed).toBe(0);
    expect(state.baseTickets).toBe(0);
    expect(state.gameOver).toBe(false);
  });
});

describe('stepSpaceShooter', () => {
  it('moves player horizontally within bounds and fires player bullets with cooldown', () => {
    const state = createSpaceShooterState();
    const startX = state.playerX;

    const shot1 = stepSpaceShooter(state, 0.05, 1, true, () => 0.5);
    expect(shot1.shotFired).toBe(true);
    expect(state.playerX).toBeGreaterThan(startX);
    expect(state.bullets.some((b) => b.fromPlayer && b.vy < 0)).toBe(true);

    // Immediate next frame should be blocked by fireCooldown
    const shot2 = stepSpaceShooter(state, 0.01, 0, true, () => 0.5);
    expect(shot2.shotFired).toBe(false);

    // Clamps to left edge
    for (let i = 0; i < 60; i++) {
      stepSpaceShooter(state, 0.05, -1, false, () => 0.5);
    }
    expect(state.playerX).toBeGreaterThanOrEqual(state.playerWidth / 2);

    // Clamps to right edge
    for (let i = 0; i < 120; i++) {
      stepSpaceShooter(state, 0.05, 1, false, () => 0.5);
    }
    expect(state.playerX).toBeLessThanOrEqual(state.width - state.playerWidth / 2);
  });

  it('awards ticketsPerAlien when a player bullet destroys an alien', () => {
    const state = createSpaceShooterState();
    const target = state.aliens[0];
    state.bullets.push({
      x: target.x + target.width / 2,
      y: target.y + target.height + 2,
      vy: -400,
      fromPlayer: true,
    });

    const res = stepSpaceShooter(state, 0.016, 0, false, () => 0.5);

    expect(res.alienHit).toBe(true);
    expect(res.waveCleared).toBe(false);
    expect(target.alive).toBe(false);
    expect(state.aliensDestroyed).toBe(1);
    expect(state.baseTickets).toBe(SPACE_SHOOTER_CONFIG.ticketsPerAlien);
  });

  it('awards waveClearBonus, increments wave, increases alienSpeed, and spawns 18 new aliens when clearing a wave', () => {
    const state = createSpaceShooterState();
    const initialSpeed = state.alienSpeed;
    for (let i = 0; i < state.aliens.length - 1; i++) {
      state.aliens[i].alive = false;
    }
    const lastAlien = state.aliens[state.aliens.length - 1];
    state.bullets.push({
      x: lastAlien.x + lastAlien.width / 2,
      y: lastAlien.y + lastAlien.height + 2,
      vy: -400,
      fromPlayer: true,
    });

    const res = stepSpaceShooter(state, 0.016, 0, false, () => 0.5);

    expect(res.alienHit).toBe(true);
    expect(res.waveCleared).toBe(true);
    expect(res.gameOver).toBe(false);
    expect(state.wave).toBe(2);
    expect(state.alienSpeed).toBeGreaterThan(initialSpeed);
    expect(state.aliens).toHaveLength(18);
    expect(state.aliens.every((a) => a.alive)).toBe(true);
    expect(state.baseTickets).toBe(
      SPACE_SHOOTER_CONFIG.ticketsPerAlien + SPACE_SHOOTER_CONFIG.waveClearBonus,
    );
  });

  it('ends immediately (1 life) when an enemy bullet hits the player', () => {
    const state = createSpaceShooterState();
    state.baseTickets = 24;
    state.bullets.push({
      x: state.playerX,
      y: state.playerY - 6,
      vy: 220,
      fromPlayer: false,
    });

    const res = stepSpaceShooter(state, 0.03, 0, false, () => 0.5);

    expect(res.playerHit).toBe(true);
    expect(res.gameOver).toBe(true);
    expect(state.gameOver).toBe(true);
    expect(state.baseTickets).toBe(24);
  });

  it('ends immediately (1 life) when any live alien descends to playerY - 12', () => {
    const state = createSpaceShooterState();
    state.aliens[0].y = state.playerY - 12;

    const res = stepSpaceShooter(state, 0.016, 0, false, () => 0.5);

    expect(res.playerHit).toBe(true);
    expect(res.gameOver).toBe(true);
    expect(state.gameOver).toBe(true);
  });

  it('reverses alien formation and drops them down when reaching a screen edge', () => {
    const state = createSpaceShooterState();
    const initialY = state.aliens[0].y;
    state.enemyFireTimer = 999;

    // March right until bounce
    let bounced = false;
    for (let i = 0; i < 200; i++) {
      stepSpaceShooter(state, 0.05, 0, false, () => 0.5);
      if (state.alienDir === -1) {
        bounced = true;
        break;
      }
    }

    expect(bounced).toBe(true);
    expect(state.aliens[0].y).toBeGreaterThan(initialY);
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

describe('SpaceShooterMinigame controller', () => {
  it('waits for Space to start, exposes 480x480 display canvas, forfeits on Escape while playing, and never fires onComplete twice', () => {
    const sound = new SoundManager();
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new SpaceShooterMinigame(sound, onComplete);
    const { container, windowListeners } = createMockMountContainer();

    expect(game.getDisplayCanvas()).toBeNull();
    game.mount(container);

    const canvas = game.getDisplayCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas?.width).toBe(480);
    expect(canvas?.height).toBe(480);

    // Before pressing Space, updates must not step the simulation or trigger game over
    for (let i = 0; i < 400; i++) {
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

  it('starts on Space, fires and earns tickets, ends on 1 fatal hit, and collects earned tickets on Escape after gameOver', () => {
    const sound = new SoundManager();
    const breakSpy = vi.spyOn(sound, 'playBrickBreak');
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    const game = new SpaceShooterMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);

    // Start with Space and fire a few shots to destroy at least one alien
    dispatchKey(' ', 'keydown');
    for (let i = 0; i < 40; i++) {
      game.update(0.05);
    }
    dispatchKey(' ', 'keyup');

    expect(breakSpy).toHaveBeenCalled();

    // Wait passively until enemy fire or alien invasion triggers 1-life gameOver
    for (let i = 0; i < 1500 && loseSpy.mock.calls.length === 0; i++) {
      game.update(0.05);
    }

    expect(loseSpy).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    // Additional updates on game over screen must not replay lose sfx
    for (let i = 0; i < 10; i++) {
      game.update(0.05);
    }
    expect(loseSpy).toHaveBeenCalledTimes(1);

    // Escape after gameOver collects earned tickets cleanly (only once)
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
    const game = new SpaceShooterMinigame(sound, onComplete);
    const { container, dispatchKey } = createMockMountContainer();

    game.mount(container);
    dispatchKey(' ', 'keydown');
    for (let i = 0; i < 30; i++) {
      game.update(0.05);
    }
    dispatchKey(' ', 'keyup');

    const result = game.forceEnd();
    expect(result.completedNaturally).toBe(true);
    expect(result.baseTickets).toBeGreaterThan(0);

    game.handleEscape();
    expect(onComplete).not.toHaveBeenCalled();

    game.unmount();
  });
});
