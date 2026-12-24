import { describe, expect, it, vi } from 'vitest';
import { ALL_MACHINE_IDS } from '../../src/sim/config';
import {
  HoldToAct,
  PICKPOCKET_HOLD_SECONDS,
  createStealthSession,
  pickShakedownMachine,
  pickpocketOutcome,
  pickpocketPrompt,
  stallChangeOutcome,
} from '../../src/stealthFlow';

describe('createStealthSession', () => {
  it('resolves a finished play exactly once and ignores later forfeits and callbacks', () => {
    const settle = vi.fn();
    const session = createStealthSession<boolean>(false, settle);
    expect(session.open).toBe(true);
    expect(session.finish(true)).toBe(true);
    expect(session.finish(false)).toBe(false);
    expect(session.forfeit()).toBe(false);
    expect(session.open).toBe(false);
    expect(settle).toHaveBeenCalledExactlyOnceWith(true, false);
  });

  it('forfeits on teardown with the forfeit value and drops a late callback from the disposed game', () => {
    const settle = vi.fn();
    const forfeit = { baseTickets: 0, completedNaturally: false };
    const session = createStealthSession(forfeit, settle);
    expect(session.forfeit()).toBe(true);
    expect(session.finish({ baseTickets: 99, completedNaturally: true })).toBe(false);
    expect(settle).toHaveBeenCalledExactlyOnceWith(forfeit, true);
  });

  it('keeps sessions independent so an old play never resolves a newer one', () => {
    const first = vi.fn();
    const second = vi.fn();
    const old = createStealthSession<boolean>(false, first);
    old.forfeit();
    const fresh = createStealthSession<boolean>(false, second);
    old.finish(true);
    fresh.finish(true);
    expect(first).toHaveBeenCalledExactlyOnceWith(false, true);
    expect(second).toHaveBeenCalledExactlyOnceWith(true, false);
  });
});

describe('HoldToAct', () => {
  it('fires after holding E for 0.4s on the same target, once per press', () => {
    expect(PICKPOCKET_HOLD_SECONDS).toBe(0.4);
    const hold = new HoldToAct();
    expect(hold.update(0.2, true, 'npc_1')).toBeNull();
    expect(hold.progress).toBeCloseTo(0.5);
    expect(hold.update(0.15, true, 'npc_1')).toBeNull();
    expect(hold.update(0.05, true, 'npc_1')).toBe('npc_1');
    expect(hold.progress).toBe(0);
    expect(hold.update(1, true, 'npc_1')).toBeNull();
    expect(hold.update(0.01, false, 'npc_1')).toBeNull();
    expect(hold.update(0.39, true, 'npc_1')).toBeNull();
    expect(hold.update(0.01, true, 'npc_1')).toBe('npc_1');
  });

  it('restarts when the target changes or E is released, and shows no progress without a target', () => {
    const hold = new HoldToAct();
    hold.update(0.3, true, 'npc_1');
    expect(hold.update(0.3, true, 'npc_2')).toBeNull();
    expect(hold.progress).toBeCloseTo(0.75);
    hold.update(0.05, false, 'npc_2');
    expect(hold.progress).toBe(0);
    expect(hold.update(0.5, true, null)).toBeNull();
    expect(hold.progress).toBe(0);
    expect(hold.update(0.39, true, 'npc_2')).toBeNull();
  });

  it('cancel() blocks the current press until E is released', () => {
    const hold = new HoldToAct();
    hold.update(0.3, true, 'npc_1');
    hold.cancel();
    expect(hold.update(0.5, true, 'npc_1')).toBeNull();
    hold.update(0, false, null);
    expect(hold.update(0.4, true, 'npc_1')).toBe('npc_1');
  });
});

describe('pickpocket wiring decisions', () => {
  it('prompts distracted targets as easier', () => {
    expect(pickpocketPrompt(false)).toBe('[Hold E] Pickpocket');
    expect(pickpocketPrompt(true)).toBe('[Hold E] Pickpocket (Distracted — Easier)');
  });

  it.each([
    [0, false, true],
    [0, true, true],
    [5, true, true],
    [10, false, false],
  ])('percent %i witnessed %s -> wanted and alert %s', (percent, witnessed, exposed) => {
    expect(pickpocketOutcome(percent, witnessed)).toEqual({
      busted: percent === 0,
      markWanted: exposed,
      alertGuards: exposed,
    });
  });
});

describe('stallChangeOutcome', () => {
  it('marks the new outfit wanted when a guard sees the change, keeping pursuit', () => {
    expect(stallChangeOutcome({ guardSees: true, customerWitness: false })).toEqual({
      markWanted: true, alertGuards: false,
    });
  });

  it('a restroom customer witness reports the new outfit to security', () => {
    expect(stallChangeOutcome({ guardSees: false, customerWitness: true })).toEqual({
      markWanted: true, alertGuards: true,
    });
  });

  it('a private unseen change keeps the new outfit unflagged so pursuit can clear', () => {
    expect(stallChangeOutcome({ guardSees: false, customerWitness: false })).toEqual({
      markWanted: false, alertGuards: false,
    });
  });
});

describe('pickShakedownMachine', () => {
  it('picks a random arcade minigame from every machine', () => {
    expect(pickShakedownMachine(() => 0)).toBe(ALL_MACHINE_IDS[0]);
    expect(pickShakedownMachine(() => 0.999999)).toBe(ALL_MACHINE_IDS[ALL_MACHINE_IDS.length - 1]);
    expect(pickShakedownMachine(() => 1)).toBe(ALL_MACHINE_IDS[ALL_MACHINE_IDS.length - 1]);
  });
});
