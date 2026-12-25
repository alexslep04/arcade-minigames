import { describe, expect, it, vi } from 'vitest';
import {
  CLAW_HUM_IDLE_FADE_AFTER_S,
  CLAW_HUM_IDLE_FADE_OUT_S,
  clawCatch,
  createGripSignal,
  ClawMachineMinigame,
} from '../../src/minigames/clawMachine';
import { BoxGeometry, Mesh, PerspectiveCamera } from 'three';
import { createInitialState } from '../../src/sim/engine';
import { InteractableManager } from '../../src/world/interactables';
import { mockSound, mountEnv } from './sfxHarness';

const hud = vi.hoisted(() => ({ stat: vi.fn(), ctx: undefined as unknown }));

vi.mock('../../src/minigames/arcadeFrame', () => ({
  ArcadeFrame: class {
    get ctx() { return hud.ctx; }
    setHint() {}
    setPrimaryStat(value: string) { hud.stat(value); }
    drawStartBanner() {}
    unmount() {}
  },
}));

// Records fillRect and arc calls; every other canvas method is a no-op.
function recordingCtx() {
  const fillRect = vi.fn();
  const arc = vi.fn();
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({ fillRect, arc, createLinearGradient: () => gradient } as Record<string | symbol, unknown>, {
    get: (target, key) => key in target ? target[key] : () => {},
  });
  return { ctx, fillRect, arc };
}

function lcg(seed: number) {
  let state = seed >>> 0;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

function play(roll = 0.5, grip = 80) {
  const view = new EventTarget();
  const done = vi.fn();
  const rng = vi.fn(() => roll);
  const game = new ClawMachineMinigame(mockSound(), done, rng, () => grip);
  game.mount({ ownerDocument: Object.assign(new EventTarget(), { defaultView: view }) } as unknown as HTMLElement);
  const press = (code: string, repeat = false) =>
    view.dispatchEvent(Object.assign(new Event('keydown'), { code, repeat }));
  return { done, rng, game, press };
}

// A quarter swing period puts the claw at x = 280, within reach of the capsule at 300.
function dropOnCapsule(roll: number) {
  const session = play(roll);
  session.press('Space');
  session.game.update(0.35);
  session.press('Space');
  return session;
}

describe('Prize Claw', () => {
  it('requires 150 shared tickets during a shift', () => {
    const manager = new InteractableManager();
    const camera = new PerspectiveCamera();
    camera.position.z = 2;
    camera.updateMatrixWorld();
    manager.register('claw_machine_0', new Mesh(new BoxGeometry()));
    // Seeded: a random unjam job could jam claw 0.
    const state = createInitialState(() => 0.5);
    state.phase = 'shift';
    state.tickets = 149;
    expect(manager.update(camera, state)?.actionable).toBe(false);
    state.tickets++;
    expect(manager.update(camera, state)?.prompt).toBe('[E] Play Prize Claw (150 Tickets)');
  });

  it('catches only within a capsule radius of the nearest centre', () => {
    expect([60, 92, 93, 120, 300, 452].map(clawCatch)).toEqual([0, 0, -1, -1, 2, 3]);
  });

  it.each([1, 2, 3, 4, 5])('keeps GRIP mostly low, smooth and non-periodic (seed %i)', seed => {
    const grip = createGripSignal(lcg(seed));
    const samples = Array.from({ length: 12001 }, (_, i) => grip(i * 0.05));
    const fraction = (test: (value: number) => boolean) => samples.filter(test).length / samples.length;
    expect(samples.every(v => v >= 0 && v <= 100)).toBe(true);
    expect(fraction(v => v < 25)).toBeGreaterThanOrEqual(0.40);
    expect(fraction(v => v < 25)).toBeLessThanOrEqual(0.65);
    expect(fraction(v => v > 90)).toBeLessThanOrEqual(0.07);
    expect(fraction(v => v > 50)).toBeGreaterThanOrEqual(0.08);
    expect(Math.max(...samples.slice(1).map((v, i) => Math.abs(v - samples[i])))).toBeLessThanOrEqual(9);
    expect(samples.some((v, i) => Math.abs(v - grip(i * 0.05 + 4.6)) > 10)).toBe(true);
  });

  it('draws exactly three random phases for the GRIP signal', () => {
    const rng = vi.fn(() => 0.25);
    const grip = createGripSignal(rng);
    grip(1);
    grip(2);
    expect(rng).toHaveBeenCalledTimes(3);
  });

  it('shows the GRIP signal while aiming, frozen until the claw is started', () => {
    hud.stat.mockClear();
    const view = new EventTarget();
    const signal = vi.fn(() => 80);
    const game = new ClawMachineMinigame(mockSound(), vi.fn(), () => 0.5, signal);
    game.mount({ ownerDocument: Object.assign(new EventTarget(), { defaultView: view }) } as unknown as HTMLElement);
    game.update(3);
    expect(signal).not.toHaveBeenCalled();
    view.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Space', repeat: false }));
    game.update(0.25);
    game.update(0.25);
    expect(signal.mock.calls).toEqual([[0.25], [0.5]]);
    expect(hud.stat).toHaveBeenLastCalledWith('80%');
    game.unmount();
  });

  it.each([[0.5, true], [0.9, false]])('rolls %f against the locked GRIP once', (roll, held) => {
    const { done, rng, game, press } = dropOnCapsule(roll);
    press('Space', true);
    press('Space');
    game.update(1);
    expect(done).not.toHaveBeenCalled();
    game.update(0.6);
    game.handleEscape();
    expect(rng).toHaveBeenCalledTimes(1);
    expect(done.mock.calls).toEqual([[held]]);
    game.unmount();
  });

  it('misses between capsules without rolling', () => {
    const { done, rng, game, press } = play();
    press('Space');
    press('Space');
    game.update(2);
    expect(rng).not.toHaveBeenCalled();
    expect(done.mock.calls).toEqual([[false]]);
  });

  it.each(['KeyA', 'KeyD'])('steers the rail with %s and the wider swing', key => {
    const recording = recordingCtx();
    hud.ctx = recording.ctx;
    const { game, press } = play();
    press('Space');
    press(key);
    recording.arc.mockClear();
    game.update(0.35);
    const hub = recording.arc.mock.calls.find(call => call[2] === 14 && call[1] === 70)!;
    expect(hub[0]).toBeCloseTo(240 + (key === 'KeyD' ? 1 : -1) * 63 + 40);
    game.unmount();
    hud.ctx = undefined;
  });

  it('draws no aim line', () => {
    const recording = recordingCtx();
    hud.ctx = recording.ctx;
    const { game, press } = play();
    press('Space');
    game.update(0.1);
    expect(recording.fillRect).toHaveBeenCalled();
    expect(recording.fillRect.mock.calls.filter(([, , w, h]) => w === 2 && h === 7)).toEqual([]);
    game.unmount();
    hud.ctx = undefined;
  });

  // Capsule 2 is the third radius-32 disk drawn each frame.
  it.each([[0.5, true], [0.9, false]])('animates the lift for roll %f', (roll, held) => {
    const recording = recordingCtx();
    hud.ctx = recording.ctx;
    const { game } = dropOnCapsule(roll);
    const capsuleAfter = (dt: number) => {
      recording.arc.mockClear();
      game.update(dt);
      const [x, y] = recording.arc.mock.calls.filter(call => call[2] === 32)[2];
      return { x, y };
    };
    const riding = capsuleAfter(0.9);
    expect(riding.x).toBeCloseTo(280);
    expect(riding.y).toBeLessThan(328);
    const late = capsuleAfter(0.6);
    if (held) {
      expect(late.x).toBeCloseTo(280);
      expect(late.y).toBeLessThan(riding.y);
    } else {
      expect(late).toEqual({ x: 300, y: 328 });
    }
    game.unmount();
    hud.ctx = undefined;
  });

  it('forfeits once and ends silently on forced teardown', () => {
    const a = play();
    a.game.handleEscape();
    a.game.handleEscape();
    expect(a.done.mock.calls).toEqual([[false]]);
    const b = play();
    b.press('Space');
    b.press('Space');
    expect(b.game.forceEnd()).toEqual({ baseTickets: 0, completedNaturally: false });
    b.game.unmount();
    b.game.update(2);
    expect(b.done).not.toHaveBeenCalled();
  });
});

describe('Prize Claw motor hum', () => {
  /** A claw being aimed, with its hum running. */
  function aiming() {
    const sound = mockSound();
    const env = mountEnv();
    const game = new ClawMachineMinigame(sound, vi.fn(), () => 0.5, () => 80);
    game.mount(env.container);
    env.press('Space');
    expect(sound.playClawMotorStart).toHaveBeenCalledTimes(1);
    return { sound, env, game };
  }

  it('the hum fades after 3 s idle and comes back on A or D', () => {
    expect([CLAW_HUM_IDLE_FADE_AFTER_S, CLAW_HUM_IDLE_FADE_OUT_S]).toEqual([3, 0.5]);
    const { sound, env, game } = aiming();
    let starts = 1;
    let stops = 0;
    for (const key of ['KeyD', 'KeyA']) {
      game.update(2.9);
      expect(sound.playClawMotorStop).toHaveBeenCalledTimes(stops);
      game.update(0.2);
      expect(sound.playClawMotorStop).toHaveBeenCalledTimes(++stops);
      expect(sound.playClawMotorStop).toHaveBeenLastCalledWith(0.5);
      game.update(1);
      expect(sound.playClawMotorStop).toHaveBeenCalledTimes(stops);
      expect(sound.playClawMotorStart).toHaveBeenCalledTimes(starts);

      env.press(key);
      game.update(0.016);
      expect(sound.playClawMotorStart).toHaveBeenCalledTimes(++starts);
      env.press(key, 'keyup');
    }

    game.update(3.1);
    game.handleEscape();
    game.update(1);
    // Esc ends the fade at the normal, short ramp.
    expect(sound.playClawMotorStop).toHaveBeenLastCalledWith();
    expect(sound.playClawMotorStart).toHaveBeenCalledTimes(starts);
    game.unmount();
  });

  it('holding A or D keeps the hum running', () => {
    const { sound, env, game } = aiming();
    env.press('KeyA');
    game.update(2.9);
    game.update(2.9);
    env.press('KeyA', 'keyup');
    game.update(2.9);
    expect(sound.playClawMotorStop).not.toHaveBeenCalled();
    game.unmount();
  });

  it('a hidden page shown again does not restart a faded hum', () => {
    const { sound, env, game } = aiming();
    game.update(3.1);
    env.setVisibility('hidden');
    env.setVisibility('visible');
    expect(sound.playClawMotorStart).toHaveBeenCalledTimes(1);
    game.unmount();
  });

  it('the drop restarts a faded hum for the descent', () => {
    const { sound, env, game } = aiming();
    game.update(3.1);
    env.press('Space');
    expect(sound.playClawMotorStart).toHaveBeenCalledTimes(2);
    expect(sound.playClawMotorStart.mock.invocationCallOrder[1])
      .toBeLessThan(sound.playClawDrop.mock.invocationCallOrder[0]);
    // Hidden and shown during the descent, the hum resumes even though the aim had gone idle.
    env.setVisibility('hidden');
    env.setVisibility('visible');
    expect(sound.playClawMotorStart).toHaveBeenCalledTimes(3);
    game.unmount();
  });
});
