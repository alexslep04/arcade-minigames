import { describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';
import { WHACK_A_MOLE_CONFIG } from '../../src/sim/config';
import {
  WhackAMoleMinigame,
  createWhackAMoleState,
  stepWhackAMole,
  whackHole,
} from '../../src/minigames/whackAMole';

describe('createWhackAMoleState', () => {
  it('initializes 9 empty holes, configured duration, zero tickets/streak, and gameOver false', () => {
    const state = createWhackAMoleState();

    expect(state.timeRemaining).toBe(WHACK_A_MOLE_CONFIG.durationSeconds);
    expect(state.holes).toHaveLength(9);
    expect(state.holes.map((h) => h.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(state.holes.every((h) => h.occupant === 'empty' && h.timer === 0)).toBe(true);
    expect(state.molesWhacked).toBe(0);
    expect(state.streak).toBe(0);
    expect(state.baseTickets).toBe(0);
    expect(state.hitBomb).toBe(false);
    expect(state.gameOver).toBe(false);
  });
});

describe('stepWhackAMole', () => {
  it('spawns moles or bombs into empty holes and expires them after their timer elapses', () => {
    const state = createWhackAMoleState();
    state.spawnTimer = 0.05;

    // rng = 0.5 -> picks middle empty hole and spawns mole (0.5 >= 0.18 bomb threshold)
    const step1 = stepWhackAMole(state, 0.1, () => 0.5);
    expect(step1.expired).toBe(false);
    expect(step1.spawned).toBe(true);

    const activeMole = state.holes.find((h) => h.occupant === 'mole');
    expect(activeMole).toBeDefined();
    expect(activeMole!.timer).toBeGreaterThanOrEqual(0.95);
    expect(activeMole!.timer).toBeLessThanOrEqual(1.36);

    // Advance past that mole's timer while suppressing new spawns
    state.spawnTimer = 999;
    stepWhackAMole(state, activeMole!.timer + 0.05, () => 0.5);
    expect(activeMole!.occupant).toBe('empty');
    expect(activeMole!.timer).toBe(0);
  });

  it('spawns a bomb when rng falls below the bomb chance threshold', () => {
    const state = createWhackAMoleState();
    state.spawnTimer = 0.01;

    // rng = 0.05 -> index 0, bomb roll 0.05 < 0.18 -> bomb
    const step = stepWhackAMole(state, 0.05, () => 0.05);
    expect(step.spawned).toBe(true);
    expect(state.holes[0].occupant).toBe('bomb');
  });

  it('sets gameOver and returns expired=true when countdown reaches 0', () => {
    const state = createWhackAMoleState();
    state.timeRemaining = 0.25;

    const step = stepWhackAMole(state, 0.5, () => 0.5);
    expect(step.expired).toBe(true);
    expect(state.timeRemaining).toBe(0);
    expect(state.gameOver).toBe(true);
    expect(state.hitBomb).toBe(false);
  });
});

describe('whackHole', () => {
  it('awards ticketsPerMole + capped streak bonus on mole hit and resets streak on miss', () => {
    const state = createWhackAMoleState();

    // First hit: streak 0 -> 10 + 0 = 10, streak becomes 1
    state.holes[0].occupant = 'mole';
    state.holes[0].timer = 1;
    const hit1 = whackHole(state, 0);
    expect(hit1).toEqual({
      outcome: 'hit',
      ticketsAwarded: WHACK_A_MOLE_CONFIG.ticketsPerMole,
    });
    expect(state.holes[0].occupant).toBe('empty');
    expect(state.molesWhacked).toBe(1);
    expect(state.streak).toBe(1);

    // Second hit: streak 1 -> 10 + 2 = 12, streak becomes 2
    state.holes[1].occupant = 'mole';
    state.holes[1].timer = 1;
    const hit2 = whackHole(state, 1);
    expect(hit2).toEqual({
      outcome: 'hit',
      ticketsAwarded:
        WHACK_A_MOLE_CONFIG.ticketsPerMole + WHACK_A_MOLE_CONFIG.streakBonusStep,
    });
    expect(state.streak).toBe(2);
    expect(state.baseTickets).toBe(hit1.ticketsAwarded + hit2.ticketsAwarded);

    // A high streak never pays more than the per-strike cap
    state.streak = 20;
    state.holes[2].occupant = 'mole';
    state.holes[2].timer = 1;
    const cappedHit = whackHole(state, 2);
    expect(cappedHit.outcome).toBe('hit');
    expect(cappedHit.ticketsAwarded).toBe(15);

    // Missing an empty hole resets streak to 0 and awards 0 tickets
    const miss = whackHole(state, 4);
    expect(miss).toEqual({ outcome: 'miss', ticketsAwarded: 0 });
    expect(state.streak).toBe(0);
  });

  it('Whack-a-Mole never pays more than 15 for one strike', () => {
    const state = createWhackAMoleState();
    const paid: number[] = [];
    for (let i = 0; i < 17; i++) {
      state.holes[0].occupant = 'mole';
      state.holes[0].timer = 1;
      paid.push(whackHole(state, 0).ticketsAwarded);
    }
    expect(paid[0]).toBe(8);
    expect(paid[7]).toBe(15);
    expect(paid[16]).toBe(15);
    expect(Math.max(...paid)).toBe(15);
    expect(state.baseTickets).toBe(paid.reduce((sum, n) => sum + n, 0));
  });

  it('sets hitBomb and gameOver immediately on bomb whack while preserving earned tickets', () => {
    const state = createWhackAMoleState();
    state.baseTickets = 32;
    state.holes[3].occupant = 'bomb';
    state.holes[3].timer = 1;

    const result = whackHole(state, 3);

    expect(result).toEqual({ outcome: 'bomb', ticketsAwarded: 0 });
    expect(state.hitBomb).toBe(true);
    expect(state.gameOver).toBe(true);
    expect(state.baseTickets).toBe(32);

    // Further whacks after gameOver do nothing
    state.holes[0].occupant = 'mole';
    const after = whackHole(state, 0);
    expect(after).toEqual({ outcome: 'miss', ticketsAwarded: 0 });
    expect(state.baseTickets).toBe(32);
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

  const dispatchKey = (key: string) => {
    const event = {
      key,
      code: key === ' ' ? 'Space' : key,
      repeat: false,
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;
    for (const listener of [...(windowListeners.keydown ?? [])]) {
      listener(event);
    }
  };

  return { container, dispatchKey, windowListeners };
}

describe('WhackAMoleMinigame controller', () => {
  it('waits for Space before starting timer/spawns, forfeits on Escape while playing, and never fires onComplete twice', () => {
    const sound = new SoundManager();
    const winSpy = vi.spyOn(sound, 'playWin');
    const onComplete = vi.fn();
    const game = new WhackAMoleMinigame(sound, onComplete);
    const { container, windowListeners } = createMockMountContainer();

    expect(game.getDisplayCanvas()).toBeNull();
    game.mount(container);

    const canvas = game.getDisplayCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas?.width).toBe(480);
    expect(canvas?.height).toBe(480);

    // Before Space, advancing time well past 45s must not expire the timer
    for (let i = 0; i < 300; i++) {
      game.update(0.2);
    }
    expect(winSpy).not.toHaveBeenCalled();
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

  it('supports QWE/ASD/ZXC keys, canvas clicks, natural timer expiry, and Escape collection after gameOver', () => {
    const sound = new SoundManager();
    const winSpy = vi.spyOn(sound, 'playWin');
    const eatSpy = vi.spyOn(sound, 'playSnakeEat');
    const onComplete = vi.fn();
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    try {
      const game = new WhackAMoleMinigame(sound, onComplete);
      const { container, dispatchKey } = createMockMountContainer();

      game.mount(container);
      dispatchKey(' ');

      // Advance briefly so a mole spawns in the middle hole (index 4 -> key 's')
      for (let i = 0; i < 6; i++) {
        game.update(0.1);
      }

      // Whack with keyboard key 's' (and sweep canvas click on center hole as well)
      dispatchKey('s');
      expect(eatSpy).toHaveBeenCalled();

      // Spawn another mole and whack via canvas click at center (240, 260)
      for (let i = 0; i < 10; i++) {
        game.update(0.1);
      }
      const canvas = game.getDisplayCanvas() as unknown as MockElement;
      for (const listener of canvas.listeners.click ?? []) {
        listener({ clientX: 240, clientY: 260 });
      }

      // Run out the remaining 45s clock
      for (let i = 0; i < 260; i++) {
        game.update(0.2);
      }

      expect(winSpy).toHaveBeenCalledTimes(1);
      expect(onComplete).not.toHaveBeenCalled();

      // Escape after gameOver collects earned tickets once
      game.handleEscape();
      game.handleEscape();

      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete.mock.calls[0][0].completedNaturally).toBe(true);
      expect(onComplete.mock.calls[0][0].baseTickets).toBeGreaterThanOrEqual(
        WHACK_A_MOLE_CONFIG.ticketsPerMole,
      );

      game.unmount();
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('ends immediately on bomb whack and collects earned tickets via Space/Escape', () => {
    const sound = new SoundManager();
    const loseSpy = vi.spyOn(sound, 'playLose');
    const onComplete = vi.fn();
    // 0.05 -> hole 0 (key 'q') and bomb roll < 0.18 -> spawns bomb
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.05);

    try {
      const game = new WhackAMoleMinigame(sound, onComplete);
      const { container, dispatchKey } = createMockMountContainer();

      game.mount(container);
      dispatchKey(' ');

      for (let i = 0; i < 6; i++) {
        game.update(0.1);
      }

      dispatchKey('q');

      expect(loseSpy).toHaveBeenCalledTimes(1);
      expect(onComplete).not.toHaveBeenCalled();

      // Grid keys after gameOver must be ignored (no miss sound/popup)
      const missSpy = vi.spyOn(sound, 'playBrickHit');
      dispatchKey('w');
      dispatchKey('s');
      expect(missSpy).not.toHaveBeenCalled();

      dispatchKey(' ');
      game.handleEscape();

      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith({
        baseTickets: 0,
        completedNaturally: true,
      });

      game.unmount();
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('forceEnd returns earned tickets with completedNaturally true and suppresses later onComplete', () => {
    const sound = new SoundManager();
    const onComplete = vi.fn();
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    try {
      const game = new WhackAMoleMinigame(sound, onComplete);
      const { container, dispatchKey } = createMockMountContainer();

      game.mount(container);
      dispatchKey(' ');
      for (let i = 0; i < 6; i++) {
        game.update(0.1);
      }
      dispatchKey('s');

      const result = game.forceEnd();
      expect(result.completedNaturally).toBe(true);
      expect(result.baseTickets).toBeGreaterThanOrEqual(WHACK_A_MOLE_CONFIG.ticketsPerMole);

      game.handleEscape();
      expect(onComplete).not.toHaveBeenCalled();

      game.unmount();
    } finally {
      randomSpy.mockRestore();
    }
  });
});

describe('WhackAMoleMinigame streak hint', () => {
  function findHint(node: unknown): string | null {
    const el = node as { textContent?: string | null; children?: unknown[] };
    if (typeof el.textContent === 'string' && el.textContent.startsWith('STREAK:')) {
      return el.textContent;
    }
    for (const child of el.children ?? []) {
      const found = findHint(child);
      if (found) return found;
    }
    return null;
  }

  it.each([
    [0, '+0 NEXT'],
    [3, '+3 NEXT'],
    [7, '+7 NEXT'],
    [20, '+7 NEXT'],
  ])('at streak %i the hint shows what the next strike really adds (%s)', (streak, expected) => {
    const game = new WhackAMoleMinigame(new SoundManager(), vi.fn());
    const { container } = createMockMountContainer();
    game.mount(container);
    try {
      const internals = game as unknown as {
        state: { streak: number };
        syncHeader(): void;
      };
      internals.state.streak = streak;
      internals.syncHeader();
      expect(findHint(container)).toContain(`STREAK: ${streak} (${expected})`);
    } finally {
      game.unmount();
    }
  });
});
