import { describe, expect, it, vi } from 'vitest';
import { clawGrip, ClawMachineMinigame } from '../../src/minigames/clawMachine';
import { BoxGeometry, Mesh, PerspectiveCamera } from 'three';
import { createInitialState } from '../../src/sim/engine';
import { getStallMirrorHit, InteractableManager, type InteractableHit } from '../../src/world/interactables';

vi.mock('../../src/minigames/arcadeFrame', () => ({
  ArcadeFrame: class {
    setHint() {}
    setPrimaryStat() {}
    unmount() {}
  },
}));

function play() {
  const view = new EventTarget();
  const done = vi.fn();
  const roll = vi.fn(() => 0.9);
  const game = new ClawMachineMinigame(done, roll);
  game.mount({ ownerDocument: { defaultView: view } } as unknown as HTMLElement);
  const press = (code: string, repeat = false) =>
    view.dispatchEvent(Object.assign(new Event('keydown'), { code, repeat }));
  return { done, roll, game, press };
}

describe('Prize Claw', () => {
  it('requires 150 shared tickets during a shift', () => {
    const manager = new InteractableManager();
    const camera = new PerspectiveCamera();
    camera.position.z = 2;
    camera.updateMatrixWorld();
    manager.register('claw_machine_0', new Mesh(new BoxGeometry()));
    const state = createInitialState();
    state.phase = 'shift';
    state.tickets = 149;
    expect(manager.update(camera, state)?.actionable).toBe(false);
    state.tickets++;
    expect(manager.update(camera, state)?.prompt).toBe('[E] Play Prize Claw (150 Tickets)');
  });

  it('rewards precision and rejects drops in the gaps', () => {
    expect(clawGrip(60)).toEqual({ index: 0, chance: 1 });
    expect(clawGrip(76).chance).toBe(.75);
    expect(clawGrip(120).chance).toBe(0);
  });

  it.each(['KeyA', 'KeyD'])('times a single grab with %s', key => {
    const { done, roll, game, press } = play();
    game.update(3);
    press('Space');
    press('Space', true);
    expect(roll).not.toHaveBeenCalled();
    press(key);
    game.update(1);
    press('Space');
    press('Space');
    game.update(2);
    game.handleEscape();
    expect(roll).toHaveBeenCalledTimes(1);
    expect(done.mock.calls).toEqual([[true]]);
    game.unmount();
  });

  it('misses between capsules', () => {
    const { game, done, press } = play();
    press('Space');
    press('Space');
    game.update(2);
    expect(done.mock.calls).toEqual([[false]]);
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

it('offers disguises inside stalls with the door open or closed while keeping the door usable', () => {
  const door: InteractableHit = { id: 'stall_door_1', actionable: true, prompt: 'Open' };
  const other: InteractableHit = { id: 'cabinet_0', actionable: true, prompt: '[E] Play' };
  expect(getStallMirrorHit('stall_door_1', null)).toEqual({
    id: 'stall_mirror_1', prompt: '[E] Change Disguise', actionable: true,
  });
  expect(getStallMirrorHit('stall_door_1', door)).toBe(door);
  expect(getStallMirrorHit(null, other)).toBe(other);
  expect(getStallMirrorHit(null, null)).toBeNull();
  expect(getStallMirrorHit('south_stall_door_4', null)?.id).toBe('south_stall_mirror_4');
});
