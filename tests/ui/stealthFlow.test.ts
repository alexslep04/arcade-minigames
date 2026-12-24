import { describe, expect, it, vi } from 'vitest';
import {
  HoldToAct,
  clawNoPrizeMessage,
  PocketCache,
  PICKPOCKET_HOLD_SECONDS,
  createStealthSession,
  ESCORT_FLEE_DISTANCE_M,
  ESCORT_FOLLOW_DISTANCE_M,
  ESCORT_TIME_LIMIT_S,
  escortBearingRad,
  escortBlockedToast,
  escortCabinetPrompt,
  escortObjectiveText,
  escortStatus,
  pickEscortCabinet,
  slotNumber,
  pickpocketOutcome,
  pickpocketPrompt,
  shakedownBannerText,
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

  it('forfeits an open inventory session with null on teardown (timer, shift end, restart)', () => {
    const settle = vi.fn();
    const inventory = createStealthSession<string | null>(null, settle);
    expect(inventory.forfeit()).toBe(true);
    expect(inventory.finish('chef_hat')).toBe(false);
    expect(settle).toHaveBeenCalledExactlyOnceWith(null, true);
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
  it.each([
    { guardSees: false, customerWitness: false, markWanted: false, alertGuards: false, seenBy: null },
    { guardSees: true, customerWitness: false, markWanted: true, alertGuards: true, seenBy: 'security' },
    { guardSees: false, customerWitness: true, markWanted: true, alertGuards: true, seenBy: 'customer' },
    { guardSees: true, customerWitness: true, markWanted: true, alertGuards: true, seenBy: 'security' },
  ])('guard $guardSees / customer $customerWitness -> wanted $markWanted, alert $alertGuards, seen by $seenBy',
    ({ guardSees, customerWitness, markWanted, alertGuards, seenBy }) => {
      expect(stallChangeOutcome({ guardSees, customerWitness })).toEqual({ markWanted, alertGuards, seenBy });
    });
});

describe('escort rules', () => {
  it('pins the escort constants', () => {
    expect(ESCORT_FLEE_DISTANCE_M).toBe(6);
    expect(ESCORT_TIME_LIMIT_S).toBe(30);
    expect(ESCORT_FOLLOW_DISTANCE_M).toBe(1.5);
  });

  it('escortStatus: fled beyond 6 m, timeout beyond 30 s, fled first', () => {
    expect(escortStatus({ playerToGuardM: 6.0, elapsedS: 0 })).toBe('walking');
    expect(escortStatus({ playerToGuardM: 6.01, elapsedS: 0 })).toBe('fled');
    expect(escortStatus({ playerToGuardM: 1, elapsedS: 30 })).toBe('walking');
    expect(escortStatus({ playerToGuardM: 1, elapsedS: 30.01 })).toBe('timeout');
    expect(escortStatus({ playerToGuardM: 6.01, elapsedS: 30.01 })).toBe('fled');
    expect(escortStatus({ playerToGuardM: Infinity, elapsedS: 0 })).toBe('fled');
  });

  it('pickEscortCabinet: smallest finite distance, ties to the lower slot index, none finite -> null', () => {
    expect(pickEscortCabinet([
      { slotId: 'cabinet_3', distance: 12 },
      { slotId: 'cabinet_7', distance: 4.5 },
      { slotId: 'cabinet_1', distance: Infinity },
    ])).toBe('cabinet_7');
    expect(pickEscortCabinet([
      { slotId: 'cabinet_12', distance: 4 },
      { slotId: 'cabinet_2', distance: 4 },
      { slotId: 'cabinet_10', distance: 4 },
    ])).toBe('cabinet_2');
    expect(pickEscortCabinet([
      { slotId: 'cabinet_0', distance: Infinity },
      { slotId: 'cabinet_1', distance: NaN },
    ])).toBeNull();
    expect(pickEscortCabinet([])).toBeNull();
  });

  it('slotNumber parses a cabinet_N id', () => {
    expect(slotNumber('cabinet_0')).toBe(0);
    expect(slotNumber('cabinet_41')).toBe(41);
  });

  it('copy helpers', () => {
    expect(escortObjectiveText('Snake')).toBe('Walk to Snake — Security is watching');
    expect(escortCabinetPrompt(74)).toBe("[E] Play for Security — Beat Today's Best 74");
    expect(escortBlockedToast()).toBe('Security is watching — get to the machine.');
  });

  it('escortBearingRad: 0 dead ahead, positive to the right, negative to the left, null on top of the target', () => {
    const forward = { x: 0, z: -1 }; // three.js cameras look down -Z; +X is to the right
    const at = { x: 0, z: 0 };
    expect(escortBearingRad(forward, at, { x: 0, z: -5 })).toBeCloseTo(0);
    expect(escortBearingRad(forward, at, { x: 5, z: 0 })).toBeCloseTo(Math.PI / 2);
    expect(escortBearingRad(forward, at, { x: -5, z: 0 })).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(escortBearingRad(forward, at, { x: 0, z: 5 })!)).toBeCloseTo(Math.PI);
    // Facing +X, a target at -Z is to the left.
    expect(escortBearingRad({ x: 1, z: 0 }, at, { x: 0, z: -5 })).toBeCloseTo(-Math.PI / 2);
    expect(escortBearingRad(forward, at, { x: 0.001, z: 0 })).toBeNull();
    expect(escortBearingRad({ x: 0, z: 0 }, at, { x: 3, z: 0 })).toBeNull();
  });
});

describe('PocketCache', () => {
  it('rolls one pocket per NPC per shift so Esc never re-rolls', () => {
    const cache = new PocketCache();
    const roll = vi.fn()
      .mockReturnValueOnce({ kind: 'cash', amount: 400 })
      .mockReturnValueOnce({ kind: 'tickets', amount: 40 })
      .mockReturnValueOnce({ kind: 'cash', amount: 100 });
    const first = cache.pocketFor('customer_0', roll);
    expect(first).toEqual({ kind: 'cash', amount: 400 });
    // Backing out with Esc and holding E again shows the same pocket.
    expect(cache.pocketFor('customer_0', roll)).toBe(first);
    expect(cache.pocketFor('customer_1', roll)).toEqual({ kind: 'tickets', amount: 40 });
    expect(roll).toHaveBeenCalledTimes(2);
    // A new shift (or run) rolls fresh pockets.
    cache.clear();
    expect(cache.pocketFor('customer_0', roll)).toEqual({ kind: 'cash', amount: 100 });
    expect(roll).toHaveBeenCalledTimes(3);
  });
});

it('locks the first area roll even when the NPC moves to another area', () => {
  const cache = new PocketCache();
  const rollA = vi.fn(() => ({ kind: 'tickets' as const, amount: 80 }));
  const rollB = vi.fn(() => ({ kind: 'cash' as const, amount: 800 }));
  const first = cache.pocketFor('npc_1', rollA);
  expect(cache.pocketFor('npc_1', rollB)).toBe(first);
  expect(rollB).not.toHaveBeenCalled();
});

describe('shakedownBannerText', () => {
  it('states the record to beat, the game and the stake', () => {
    expect(shakedownBannerText('Snake', 74)).toBe(
      "SECURITY SHAKEDOWN: Beat today's best of 74 on Snake — or lose half your wallet.",
    );
  });
});

describe('clawNoPrizeMessage', () => {
  it('says Forfeited for a back-out and slipped for a real miss', () => {
    expect(clawNoPrizeMessage(true)).toBe('Prize Claw forfeited. The machine keeps your 150 Tickets.');
    expect(clawNoPrizeMessage(false)).toBe('The claw slipped... no prize this time.');
  });
});

describe('pickEscortCabinet with blocked slots', () => {
  const candidates = [
    { slotId: 'cabinet_3', distance: 2 },
    { slotId: 'cabinet_7', distance: 4.5 },
  ] as const;

  it('skips a blocked slot even when it is nearest', () => {
    expect(pickEscortCabinet(candidates, new Set(['cabinet_3'] as const))).toBe('cabinet_7');
  });

  it('returns null when every candidate is blocked', () => {
    expect(pickEscortCabinet(candidates, new Set(['cabinet_3', 'cabinet_7'] as const))).toBeNull();
  });
});
