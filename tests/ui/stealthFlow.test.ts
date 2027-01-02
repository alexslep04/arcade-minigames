import { describe, expect, it, vi } from 'vitest';
import {
  HoldToAct,
  clawNoPrizeMessage,
  clawPrizeToast,
  PICKPOCKET_HOLD_SECONDS,
  createStealthSession,
  ESCORT_FLEE_DISTANCE_M,
  ESCORT_FOLLOW_DISTANCE_M,
  ESCORT_TIME_LIMIT_S,
  escortBearingRad,
  escortBlockedToast,
  escortCabinetPrompt,
  escortObjectiveText,
  escortCabinetFor,
  escortStatus,
  pickEscortCabinet,
  startEscortWalk,
  stepEscortWalk,
  slotNumber,
  pickpocketOutcome,
  pickpocketPrompt,
  shakedownBannerText,
  stallChangeOutcome,
  PANEL_OPEN_HOLD_SECONDS,
  liveArmedEntry,
  TapOrHold,
  CLOCK_OUT_CONFIRM_MIN_MS,
  CLOCK_OUT_CONFIRM_MS,
  clockOutConfirm,
  type ClockOutWarnedAt,
  CLIPPERS_CLOCK_OUT_WARNING,
  contrabandClockOutWarning,
  SKIMMER_CLOCK_OUT_WARNING,
  finedEquipment,
  confiscationToast,
  jammedClawPrompt,
  panelTargetFor,
  tamperOutcome,
  tamperSuccessToast,
  jobCompletionToast,
  GUARD_LIFT_BUSTED_TOAST,
  hudObjective,
  shakedownToast,
  TAIL_OBJECTIVE_TEXT,
  DOOR_ALARM_TOAST,
  alarmNotice,
  INTRUDER_ALERT_TOAST,
  lockedDoorAlarm,
  lockedRoomTrespass,
  shakedownResultLine,
  shakedownLeavesFollower,
  shakedownSettledToast,
} from '../../src/stealthFlow';
import { LOCAL_PLAYER_ID, MACHINE_SCORE_PROFILES } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, JobType, ShiftJob, TamperAction, ToolId } from '../../src/sim/types';
import { LOCKED_ROOMS, isAlarmActive, type LockedRoomId } from '../../src/sim/staffWing';
import { DEFAULT_KEY_BINDINGS, formatPrompt } from '../../src/ui/keybinds';
import { lockedRoomAt } from '../../src/world/lockedRooms';
import { withCash, withTool } from '../sim/testHelpers';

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

  it('an emptied customer stays aimed but only says so', () => {
    expect(pickpocketPrompt(false, true)).toBe('Their pockets are empty');
    expect(pickpocketPrompt(true, true)).toBe('Their pockets are empty');
    expect(pickpocketPrompt(true, false)).toBe('[Hold E] Pickpocket (Distracted — Easier)');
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

  it('escortCabinetFor: the nearest to the player; from the guard only when the player reaches none', () => {
    const anchors = [
      { slotId: 'cabinet_0' as const, position: { x: 0, z: 0 } },
      { slotId: 'cabinet_1' as const, position: { x: 10, z: 0 } },
    ];
    const player = { x: 1, z: 0 };
    const guard = { x: 9, z: 0 };
    const walk = (a: { x: number }, b: { x: number }) => Math.abs(a.x - b.x);
    const notFromPlayer = (a: { x: number }, b: { x: number }) => a === player ? Infinity : walk(a, b);
    expect(escortCabinetFor(walk, player, guard, anchors)).toBe('cabinet_0');
    expect(escortCabinetFor(notFromPlayer, player, guard, anchors)).toBe('cabinet_1');
    expect(escortCabinetFor(notFromPlayer, player, guard, anchors, new Set(['cabinet_1']))).toBe('cabinet_0');
    expect(escortCabinetFor(notFromPlayer, player, null, anchors)).toBeNull();
    expect(escortCabinetFor(() => Infinity, player, guard, anchors)).toBeNull();
  });

  it('stepEscortWalk: a flight only counts once the guard has been with the player, the clock always runs', () => {
    // Caught from across the furniture: he goes round it, 7 m off and more.
    const walk = startEscortWalk(6.4, false);
    expect(stepEscortWalk(walk, 1, 9, true)).toBe('walking');
    // Near, but with the furniture still between them.
    expect(stepEscortWalk(walk, 1, 1.2, false)).toBe('walking');
    expect(stepEscortWalk(walk, 1, 7, false)).toBe('walking');
    expect(walk).toEqual({ elapsedS: 3, met: false });
    expect(stepEscortWalk(walk, 1, 1.6, true)).toBe('walking');
    expect(stepEscortWalk(walk, 1, 6, false)).toBe('walking');
    expect(stepEscortWalk(walk, 1, 6.01, false)).toBe('fled');
    // Never near him: only the time limit.
    const apart = startEscortWalk(6.4, false);
    expect(stepEscortWalk(apart, 30, 8, false)).toBe('walking');
    expect(stepEscortWalk(apart, 0.01, 8, false)).toBe('timeout');
    // An ordinary catch, and a bust on a guard, start with him there.
    for (const meters of [1.3, 2]) expect(stepEscortWalk(startEscortWalk(meters, true), 0.1, 6.01, true)).toBe('fled');
  });

  it('slotNumber parses a cabinet_N id', () => {
    expect(slotNumber('cabinet_0')).toBe(0);
    expect(slotNumber('cabinet_41')).toBe(41);
  });

  it('copy helpers', () => {
    expect(escortObjectiveText('Snake')).toBe('Walk to Snake — Security is watching');
    expect(escortCabinetPrompt(74)).toBe("[E] Play for Security — Beat Today's Best 74");
    expect(escortCabinetPrompt(89, 90)).toBe("[E] Play for Security — Beat Today's Best 89");
    expect(escortCabinetPrompt(90, 90)).toBe("[E] Play for Security — Match Today's Best 90");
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

describe('shakedownBannerText', () => {
  it('states the record to beat, the game and the stake', () => {
    expect(shakedownBannerText('Snake', 74)).toBe(
      "SECURITY SHAKEDOWN: Beat today's best of 74 on Snake — or lose half your wallet.",
    );
  });

  it('asks for a match once the record is the most the game can pay', () => {
    expect(shakedownBannerText('Skee-Roll', 90, 90)).toBe(
      "SECURITY SHAKEDOWN: Match today's best of 90 on Skee-Roll — or lose half your wallet.",
    );
    expect(shakedownBannerText('Skee-Roll', 89, 90)).toBe(
      "SECURITY SHAKEDOWN: Beat today's best of 89 on Skee-Roll — or lose half your wallet.",
    );
  });

  it('under an active alarm the stake is all the cash', () => {
    expect(shakedownBannerText('Snake', 74, undefined, false)).toMatch(/ — or lose half your wallet\.$/);
    expect(shakedownBannerText('Snake', 74, undefined, true)).toBe(
      "SECURITY SHAKEDOWN: Beat today's best of 74 on Snake — or lose all your cash.",
    );
    expect(shakedownBannerText('Skee-Roll', 90, 90, true)).toBe(
      "SECURITY SHAKEDOWN: Match today's best of 90 on Skee-Roll — or lose all your cash.",
    );
  });
});

describe('clawNoPrizeMessage', () => {
  it('says Forfeited for a back-out and slipped for a real miss', () => {
    expect(clawNoPrizeMessage(true)).toBe('Prize Claw forfeited. The machine keeps your 150 Tickets.');
    expect(clawNoPrizeMessage(false)).toBe('The claw slipped... no prize this time.');
  });
});

describe('clawPrizeToast', () => {
  it('says where the prize went', () => {
    expect(clawPrizeToast('trench_coat', false))
      .toBe('PRIZE CLAW: Unlocked 🧥 Suspicious Trench Coat & Fedora! Change into it inside any restroom.');
    expect(clawPrizeToast('trench_coat', true))
      .toBe('PRIZE CLAW: Unlocked 🧥 Suspicious Trench Coat & Fedora! It went to your locker.');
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

describe('TapOrHold (cabinet tap to play, hold for the panel)', () => {
  it('a release at 0.3 s on the same target is a tap', () => {
    expect(PANEL_OPEN_HOLD_SECONDS).toBe(0.6);
    const press = new TapOrHold();
    press.press('cabinet_3');
    expect(press.update(0.3, true, 'cabinet_3')).toBeNull();
    expect(press.progress).toBeCloseTo(0.5);
    expect(press.release('cabinet_3')).toBe('tap');
    // One press, one tap.
    expect(press.release('cabinet_3')).toBeNull();
    expect(press.progress).toBe(0);
  });

  it('reaching 0.6 s is a hold, once, and the later release does nothing', () => {
    const press = new TapOrHold();
    press.press('cabinet_3');
    expect(press.update(0.35, true, 'cabinet_3')).toBeNull();
    expect(press.update(0.25, true, 'cabinet_3')).toBe('hold');
    expect(press.update(0.5, true, 'cabinet_3')).toBeNull();
    expect(press.release('cabinet_3')).toBeNull();
  });

  it('a target change mid-press is neither a tap nor a hold', () => {
    const press = new TapOrHold();
    press.press('cabinet_3');
    expect(press.update(0.2, true, 'cabinet_4')).toBeNull();
    expect(press.update(0.6, true, 'cabinet_3')).toBeNull();
    expect(press.release('cabinet_3')).toBeNull();

    press.press('cabinet_3');
    expect(press.release('cabinet_4')).toBeNull();
    expect(press.release('cabinet_3')).toBeNull();
  });

  it('cancel() and a lost key (held false) end the press', () => {
    const press = new TapOrHold();
    press.press('cabinet_3');
    press.cancel();
    expect(press.update(0.7, true, 'cabinet_3')).toBeNull();
    expect(press.release('cabinet_3')).toBeNull();

    press.press('cabinet_3');
    expect(press.update(0.1, false, 'cabinet_3')).toBeNull();
    expect(press.release('cabinet_3')).toBeNull();
  });

  it('does nothing without a press', () => {
    const press = new TapOrHold();
    expect(press.update(1, true, 'cabinet_3')).toBeNull();
    expect(press.release('cabinet_3')).toBeNull();
  });
});

describe('tamperOutcome (one suspicion rule)', () => {
  it('a legitimate job action is never judged, witnessed or not', () => {
    expect(tamperOutcome(true, true)).toEqual({ markWanted: false, alertGuards: false, toast: null });
    expect(tamperOutcome(true, false)).toEqual({ markWanted: false, alertGuards: false, toast: null });
  });

  it('unseen tampering gets away clean', () => {
    expect(tamperOutcome(false, false)).toEqual({ markWanted: false, alertGuards: false, toast: null });
  });

  it('seen tampering burns the outfit and alerts Security', () => {
    expect(tamperOutcome(false, true)).toEqual({
      markWanted: true,
      alertGuards: true,
      toast: 'Someone saw you messing with that machine!',
    });
  });
});

describe('tamperSuccessToast', () => {
  const slot = 4;
  const base = (tool: 'skimmer' | 'cabinetKey' | 'toolkit' = 'skimmer') => {
    const state = createInitialState(() => 0.5);
    state.phase = 'shift';
    state.machineSlotAssignment[slot] = 'snake';
    return withTool(state, LOCAL_PLAYER_ID, tool);
  };
  const tamper = (s: GameState, kind: TamperAction) =>
    dispatch(s, { type: 'CABINET_TAMPER', playerId: LOCAL_PLAYER_ID, slotIndex: slot, tamper: kind });

  it('words a skim from the coin box delta', () => {
    const before = base();
    const after = tamper(before, 'skim');
    expect(tamperSuccessToast('skim', before, after, slot))
      .toBe(`Skimmed $${(before.cabinets.coinBoxCents[slot] / 100).toFixed(2)} from the coin box.`);
  });

  it('words a pull from the hopper delta', () => {
    const before = base('cabinetKey');
    const after = tamper(before, 'pull');
    expect(tamperSuccessToast('pull', before, after, slot)).toBe('Pulled 48 Tickets from the hopper.');
  });

  it('words a boost and a wipe', () => {
    const before = base('toolkit');
    before.players[LOCAL_PLAYER_ID].staff.overrideCards = 2;
    before.cabinetRecords[slot] = 999_999;
    const boosted = tamper(before, 'boost');
    expect(tamperSuccessToast('boost', before, boosted, slot)).toBe('Boosted: next 3 paid runs pay +50%.');
    const wiped = tamper(before, 'wipe');
    expect(tamperSuccessToast('wipe', before, wiped, slot))
      .toBe(`Record wiped back to the house score (${MACHINE_SCORE_PROFILES.snake.houseRecord}).`);
  });

  it('is null when the sim refused (no change)', () => {
    const before = base();
    before.cabinets.coinBoxCents[slot] = 0;
    const after = tamper(before, 'skim');
    expect(after).toBe(before);
    expect(tamperSuccessToast('skim', before, after, slot)).toBeNull();
  });
});

describe('panelTargetFor', () => {
  it('maps cabinets and claws, and nothing else', () => {
    expect(panelTargetFor('cabinet_0')).toEqual({ kind: 'cabinet', slot: 0 });
    expect(panelTargetFor('cabinet_41')).toEqual({ kind: 'cabinet', slot: 41 });
    expect(panelTargetFor('claw_machine_2')).toEqual({ kind: 'claw', claw: 2 });
    expect(panelTargetFor('snake')).toBeNull();
    expect(panelTargetFor('job_board')).toBeNull();
  });
});

describe('jammedClawPrompt', () => {
  it('a jammed claw prompts the unjam job on the work key, with any missing tool', () => {
    expect(jammedClawPrompt(null)).toBe('JAMMED · [Hold F] Unjam (Job)');
    expect(jammedClawPrompt('Needs the Toolkit')).toBe('JAMMED · [Hold F] Unjam (Job) — Needs the Toolkit');
  });
});

describe('liveArmedEntry (an armed panel action stays armed only while valid)', () => {
  const entries = [
    { kind: 'skim', enabled: true },
    { kind: 'boost', enabled: false },
  ];
  const ok = { onTarget: true, busy: false, escorted: false, inShift: true };

  it('keeps an enabled entry on its target', () => {
    expect(liveArmedEntry(entries, 'skim', ok)).toBe(entries[0]);
  });

  it('disarms when a customer starts playing the cabinet (machine players never witness)', () => {
    expect(liveArmedEntry(entries, 'skim', { ...ok, busy: true })).toBeUndefined();
  });

  it('disarms when the player looks away, is escorted or the shift ends', () => {
    expect(liveArmedEntry(entries, 'skim', { ...ok, onTarget: false })).toBeUndefined();
    expect(liveArmedEntry(entries, 'skim', { ...ok, escorted: true })).toBeUndefined();
    expect(liveArmedEntry(entries, 'skim', { ...ok, inShift: false })).toBeUndefined();
  });

  it('disarms a disabled or vanished entry', () => {
    expect(liveArmedEntry(entries, 'boost', ok)).toBeUndefined();
    expect(liveArmedEntry(entries, 'repair', ok)).toBeUndefined();
  });
});

describe('jobCompletionToast', () => {
  const job = (type: JobType): ShiftJob => ({ id: 'job_0', type, target: 0, status: 'open', progress: 0 });

  it('words each job completion with its pay', () => {
    expect(jobCompletionToast(job('repair'), 75)).toBe('Repaired! +$0.75.');
    expect(jobCompletionToast(job('unjam_claw'), 50)).toBe('Unjammed! +$0.50.');
    expect(jobCompletionToast(job('clean_spill'), 50)).toBe('Spill cleaned! +$0.50.');
    expect(jobCompletionToast(job('collect_glasses'), 50)).toBe('Glasses returned! +$0.50.');
    expect(jobCompletionToast(job('take_trash'), 50)).toBe('Trash taken out! +$0.50.');
    expect(jobCompletionToast(job('repair_jukebox'), 75)).toBe('Jukebox fixed! +$0.75.');
    expect(jobCompletionToast(job('restock_vending'), 50)).toBe('Fizz-O-Matic restocked! +$0.50.');
    expect(jobCompletionToast(job('refill_soap'), 50)).toBe('Soap refilled! +$0.50.');
    expect(jobCompletionToast(job('unclog_toilet'), 50)).toBe('Toilet unclogged! +$0.50.');
    expect(jobCompletionToast(job('restore_power'), 50)).toBe('Power restored! +$0.50.');
  });
});

describe('clockOutConfirm (carrying staff equipment)', () => {
  it('clockOutConfirm names carried equipment', () => {
    expect(clockOutConfirm(['cabinetKey', 'toolkit'], false, null, 0).warning)
      .toBe("Return the Cabinet Key and Toolkit first, or lose $1.00 each from your cash next shift. Press [E] on the manager again to clock out anyway.");
    expect(clockOutConfirm(['mop'], false, null, 0).warning)
      .toBe("Return the Mop first, or lose $1.00 from your cash next shift. Press [E] on the manager again to clock out anyway.");
    expect(clockOutConfirm(['cabinetKey', 'toolkit', 'mop'], false, null, 0).warning)
      .toBe("Return the Cabinet Key, Toolkit and Mop first, or lose $1.00 each from your cash next shift. Press [E] on the manager again to clock out anyway.");
  });

  it('warns on the first press and arms the confirmation', () => {
    expect(clockOutConfirm(['toolkit'], false, null, 1000).warnedAt).toEqual({ reason: 'equipment', ms: 1000 });
  });

  it('a second press within 5 s clocks out anyway and disarms', () => {
    expect(clockOutConfirm(['toolkit'], false, { reason: 'equipment', ms: 1000 }, 1000 + CLOCK_OUT_CONFIRM_MS))
      .toEqual({ warning: null, warnedAt: null });
  });

  it('warns again, re-armed, on a press after 5 s', () => {
    const late = clockOutConfirm(['toolkit'], false, { reason: 'equipment', ms: 1000 }, 1001 + CLOCK_OUT_CONFIRM_MS);
    expect(late.warning).not.toBeNull();
    expect(late.warnedAt).toEqual({ reason: 'equipment', ms: 1001 + CLOCK_OUT_CONFIRM_MS });
  });

  it('never warns with no equipment', () => {
    expect(clockOutConfirm([], false, null, 1000)).toEqual({ warning: null, warnedAt: null });
  });
});

describe('clockOutConfirm (below quota, where clocking out ends the run)', () => {
  const ENDS_RUN = 'Clocking out below quota ends your run. Jobs and hidden finds still pay cash. ' +
    'Press [E] again to clock out.';

  it('the first press only warns, with the live interact key', () => {
    const first = clockOutConfirm([], true, null, 1000);
    expect(first).toEqual({ warning: ENDS_RUN, warnedAt: { reason: 'endsRun', ms: 1000 } });
    expect(formatPrompt(first.warning!, { ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ' }))
      .toContain('Press [Q] again to clock out.');
  });

  it('a second press within 5 s ends the run; a later one warns again', () => {
    const { warnedAt } = clockOutConfirm([], true, null, 1000);
    expect(clockOutConfirm([], true, warnedAt, 1000 + CLOCK_OUT_CONFIRM_MS))
      .toEqual({ warning: null, warnedAt: null });
    expect(clockOutConfirm([], true, warnedAt, 1001 + CLOCK_OUT_CONFIRM_MS).warning).toBe(ENDS_RUN);
  });

  it('a press under 0.75 s after the warning confirms nothing and does not extend its window', () => {
    expect(CLOCK_OUT_CONFIRM_MIN_MS).toBe(750);
    const { warnedAt } = clockOutConfirm([], true, null, 1000);
    const early = clockOutConfirm([], true, warnedAt, 1749);
    expect(early.warning).toBe(ENDS_RUN);
    // The very same warning, so the caller knows not to show it again.
    expect(early.warnedAt).toBe(warnedAt);
    for (const ms of [1750, 1751, 1000 + CLOCK_OUT_CONFIRM_MS]) {
      expect(clockOutConfirm([], true, early.warnedAt, ms), String(ms)).toEqual({ warning: null, warnedAt: null });
    }
    expect(clockOutConfirm([], true, early.warnedAt, 1001 + CLOCK_OUT_CONFIRM_MS).warning).toBe(ENDS_RUN);
  });

  it('a too-quick press does not skip on to the next reason either', () => {
    const mop = clockOutConfirm(['mop'], false, null, 1000, inHand('skimmer'));
    expect(clockOutConfirm(['mop'], false, mop.warnedAt, 1749, inHand('skimmer'))).toEqual(mop);
    expect(clockOutConfirm(['mop'], false, mop.warnedAt, 1750, inHand('skimmer')).warnedAt?.reason).toBe('contraband');
  });

  it('a warning armed for one reason does not confirm the other', () => {
    // Quota is met between the presses with a tool still out.
    const ending = clockOutConfirm([], true, null, 1000);
    const fined = clockOutConfirm(['mop'], false, ending.warnedAt, 2000);
    expect(fined.warning).toContain('Return the Mop first, or lose $1.00');
    expect(fined.warnedAt).toEqual({ reason: 'equipment', ms: 2000 });
    expect(clockOutConfirm(['mop'], false, fined.warnedAt, 3000).warning).toBeNull();
    // And the other way round.
    expect(clockOutConfirm([], true, fined.warnedAt, 3000).warning).toBe(ENDS_RUN);
  });

  it('says when the locker holds the missing tickets, and confirms the same way', () => {
    const hint = '200 more are in your locker. Carry them to make quota.';
    const first = clockOutConfirm([], true, null, 1000, [], hint);
    expect(first).toEqual({
      warning: `Clocking out below quota ends your run. ${hint} Jobs and hidden finds still pay cash. ` +
        'Press [E] again to clock out.',
      warnedAt: { reason: 'endsRun', ms: 1000 },
    });
    expect(clockOutConfirm([], true, first.warnedAt, 2000, [], hint)).toEqual({ warning: null, warnedAt: null });
  });

  it('quota met between the presses with nothing out clocks out as usual', () => {
    const { warnedAt } = clockOutConfirm([], true, null, 1000);
    expect(clockOutConfirm([], false, warnedAt, 2000)).toEqual({ warning: null, warnedAt: null });
  });
});

/** The tool as the clock-out finds it in his hand. */
const inHand = (tool: ToolId) => [{ tool, onShelf: false }];
const onShelf = (tool: ToolId) => ({ tool, onShelf: true });

describe('clockOutConfirm (with the deed in hand)', () => {
  const GIVES_BACK = 'Clocking out gives the deed back. Carry it out of the front entrance instead. ' +
    'Press [E] on the manager again to clock out anyway.';
  /** One press on the manager. */
  const press = (o: { deed: boolean; endsRun?: boolean; tools?: ToolId[]; warnedAt?: ClockOutWarnedAt | null; ms: number }) =>
    clockOutConfirm(o.tools ?? [], o.endsRun ?? false, o.warnedAt ?? null, o.ms, [], null, o.deed);

  it('above quota: warns first, and a second press clocks out', () => {
    const first = press({ deed: true, ms: 1000 });
    expect([first.warning, first.warnedAt?.reason]).toEqual([GIVES_BACK, 'deed']);
    expect(formatPrompt(first.warning!, { ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ' })).toContain('Press [Q] on the manager again');
    // Too quick confirms nothing, too late warns again.
    expect(press({ deed: true, warnedAt: first.warnedAt, ms: 1749 }).warnedAt).toBe(first.warnedAt);
    expect(press({ deed: true, warnedAt: first.warnedAt, ms: 1001 + CLOCK_OUT_CONFIRM_MS }).warning).toBe(GIVES_BACK);
    expect(press({ deed: true, warnedAt: first.warnedAt, ms: 2000 })).toEqual({ warning: null, warnedAt: null });
  });

  it('below quota, or with a tool still out: that warning follows, and only then does a press clock out', () => {
    for (const [rest, text] of [[{ endsRun: true }, 'ends your run'], [{ tools: ['mop'] as ToolId[] }, 'Return the Mop']] as const) {
      const first = press({ deed: true, ...rest, ms: 1000 });
      expect(first.warning).toBe(GIVES_BACK);
      const second = press({ deed: true, ...rest, warnedAt: first.warnedAt, ms: 2000 });
      expect(second.warning).toContain(text);
      expect(press({ deed: true, ...rest, warnedAt: second.warnedAt, ms: 2100 }).warnedAt).toBe(second.warnedAt);
      expect(press({ deed: true, ...rest, warnedAt: second.warnedAt, ms: 3000 })).toEqual({ warning: null, warnedAt: null });
    }
  });

  it('the deed taken or lost between two presses: no old warning confirms a new reason', () => {
    for (const rest of [{ endsRun: true }, { tools: ['mop'] as ToolId[] }]) {
      // Taken after the other warning: the deed's comes now, and the other again after it.
      const other = press({ deed: false, ...rest, ms: 1000 });
      const deed = press({ deed: true, ...rest, warnedAt: other.warnedAt, ms: 2000 });
      expect(deed.warning).toBe(GIVES_BACK);
      expect(press({ deed: true, ...rest, warnedAt: deed.warnedAt, ms: 3000 }).warning).toBe(other.warning);
      // Lost after its own warning: the other has yet to be given.
      const lost = press({ deed: false, ...rest, warnedAt: deed.warnedAt, ms: 3000 });
      expect(lost.warning).toBe(other.warning);
    }
  });
});

describe('finedEquipment (no warning when the clock-out ends the run)', () => {
  const onShift = createInitialState(() => 0.5);
  onShift.phase = 'shift';
  const player = withTool(onShift, LOCAL_PLAYER_ID, 'mop').players[LOCAL_PLAYER_ID];

  it('lists the carried equipment only when the quota is met', () => {
    expect(finedEquipment(100, 100, player, onShift.shelves)).toEqual(['mop']);
    expect(finedEquipment(99, 100, player, onShift.shelves)).toEqual([]);
    expect(finedEquipment(100, 100, undefined, onShift.shelves)).toEqual([]);
    // What he left on a storage shelf is out as well.
    const shelves = { seed: 0, stored: { shelf_0_0_0_0: { item: { kind: 'tool' as const, tool: 'toolkit' as const }, playerId: player.id } } };
    expect(finedEquipment(100, 100, player, shelves)).toEqual(['mop', 'toolkit']);
    expect(finedEquipment(99, 100, player, shelves)).toEqual([]);
  });

  it('below quota: the warning is about the run, never the equipment', () => {
    const { warning } = clockOutConfirm(finedEquipment(0, 100, player, onShift.shelves), true, null, 1000);
    expect(warning).toContain('ends your run');
    expect(warning).not.toContain('Mop');
  });
});

describe('confiscationToast', () => {
  it('names the loot, and stays quiet with nothing taken', () => {
    const loot = 'Security confiscated your stolen loot: $2.00 and 48 Tickets returned.';
    expect(confiscationToast(200, 48, [])).toBe(loot);
    expect(confiscationToast(0, 0, [])).toBeNull();
  });

  it('names lost wallets, alone or alongside everything else', () => {
    expect(confiscationToast(0, 0, [], 1)).toBe('Security took 1 lost wallet.');
    expect(confiscationToast(0, 0, [], 2)).toBe('Security took 2 lost wallets.');
    expect(confiscationToast(200, 48, ['mop'], 2)).toBe(
      'Security confiscated your stolen loot: $2.00 and 48 Tickets returned. Security took 2 lost wallets. ' +
      'Security took back your Mop.',
    );
    expect(confiscationToast(0, 0, [], 0)).toBeNull();
  });

  it('names counterfeits, even when nothing else was taken', () => {
    const fakes = (count: number) => confiscationToast(0, 0, [], 0, { keys: 0, penalty: false }, count);
    expect(fakes(0)).toBeNull();
    expect(fakes(1)).toBe('Security took 1 counterfeit ticket.');
    expect(fakes(1500)).toBe(`Security took ${(1500).toLocaleString()} counterfeit tickets.`);
    // The penalty still comes last.
    expect(confiscationToast(0, 0, [], 0, { keys: 1, penalty: true }, 500)).toBe(
      'Security took 1 security keycard. Security took 500 counterfeit tickets. Next shift: a guard on your tail.',
    );
  });

  it('confiscationToast names returned tools', () => {
    const tools = 'Security took back your Cabinet Key and Skimmer.';
    expect(confiscationToast(0, 0, ['cabinetKey', 'skimmer'])).toBe(tools);
  });
});

describe('V3C2 contraband copy', () => {
  it('the shakedown toast names keys and the penalty', () => {
    const keys = (keys: number, penalty: boolean) => confiscationToast(0, 0, [], 0, { keys, penalty });
    expect(keys(1, true)).toBe(
      'Security took 1 security keycard. Next shift: a guard on your tail.',
    );
    expect(keys(2, true)).toBe(
      'Security took 2 security keycards. Next shift: a guard on your tail.',
    );
    expect(keys(0, false)).toBeNull();
    // The Skimmer alone: named with the tools, then the penalty.
    expect(confiscationToast(200, 48, ['skimmer'], 1, { keys: 1, penalty: true })).toBe(
      'Security confiscated your stolen loot: $2.00 and 48 Tickets returned. Security took 1 lost wallet. ' +
      'Security took back your Skimmer. Security took 1 security keycard. ' +
      'Next shift: a guard on your tail.',
    );
    // The default keeps the V3C toast as it was.
    expect(confiscationToast(0, 0, ['mop'])).toBe('Security took back your Mop.');
  });

  it("a failed guard lift leads the shakedown toast with why", () => {
    expect(GUARD_LIFT_BUSTED_TOAST).toBe('Busted lifting from a guard!');
    expect(shakedownToast(true, 'Security took back your Mop.'))
      .toBe('Busted lifting from a guard! Security took back your Mop.');
    expect(shakedownToast(true, null)).toBe(GUARD_LIFT_BUSTED_TOAST);
    expect(shakedownToast(false, 'Security took back your Mop.')).toBe('Security took back your Mop.');
    expect(shakedownToast(false, null)).toBeNull();
  });

  it('the HUD objective reads the tail line while a guard follows, and the escort line wins', () => {
    expect(TAIL_OBJECTIVE_TEXT).toBe('A guard is tailing you this shift');
    expect(hudObjective(null, { phase: 'shift' }, false)).toBeNull();
    expect(hudObjective(null, { phase: 'shift' }, true)).toEqual({ text: TAIL_OBJECTIVE_TEXT, bearingRad: null });
    const escort = { text: 'Walk to Snake — Security is watching', bearingRad: 0.5 };
    expect(hudObjective(escort, { phase: 'shift' }, true)).toBe(escort);
    // Only during the shift: a guard who still has the role then shows nothing.
    for (const phase of ['pre_shift', 'report', 'fired'] as const) {
      expect(hudObjective(null, { phase }, true), phase).toBeNull();
    }
  });

  it('with the deed in hand the objective is the way out, tail or not, and only during the shift', () => {
    const wayOut = { text: 'Carry the deed out of the front entrance', bearingRad: null };
    expect(hudObjective(null, { phase: 'shift' }, false, true)).toEqual(wayOut);
    expect(hudObjective(null, { phase: 'shift' }, true, true)).toEqual(wayOut);
    expect(hudObjective(null, { phase: 'report' }, true, true)).toBeNull();
  });

  it('the clock-out warns once about the Skimmer, and a second press goes through', () => {
    const SKIMMER = 'Clocking out with the Skimmer gets it confiscated: next shift a guard tails you. ' +
      'Press [E] on the manager again to clock out anyway.';
    const first = clockOutConfirm([], false, null, 1000, inHand('skimmer'));
    expect(first).toEqual({ warning: SKIMMER, warnedAt: { reason: 'contraband', ms: 1000 } });
    expect(formatPrompt(first.warning!, { ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ' }))
      .toContain('Press [Q] on the manager again');
    expect(clockOutConfirm([], false, first.warnedAt, 1000 + CLOCK_OUT_CONFIRM_MS, inHand('skimmer')))
      .toEqual({ warning: null, warnedAt: null });
    // Too late: it warns again.
    expect(clockOutConfirm([], false, first.warnedAt, 1001 + CLOCK_OUT_CONFIRM_MS, inHand('skimmer')).warning).toBe(SKIMMER);
    // Not holding it: no warning.
    expect(clockOutConfirm([], false, null, 1000)).toEqual({ warning: null, warnedAt: null });
    // Below quota the run ends anyway: only that warning.
    expect(clockOutConfirm([], true, null, 1000, inHand('skimmer')).warnedAt?.reason).toBe('endsRun');
  });

  it('the clock-out warns once about held clippers, then goes through', () => {
    expect(CLIPPERS_CLOCK_OUT_WARNING).toBe(
      'Clocking out with the Wire Clippers gets them confiscated: next shift a guard tails you. ' +
      'Press [E] on the manager again to clock out anyway.');
    expect(contrabandClockOutWarning(inHand('wireClippers'))).toBe(CLIPPERS_CLOCK_OUT_WARNING);
    expect(contrabandClockOutWarning(inHand('skimmer'))).toBe(SKIMMER_CLOCK_OUT_WARNING);
    const first = clockOutConfirm([], false, null, 0, inHand('wireClippers'));
    expect(first).toEqual({ warning: CLIPPERS_CLOCK_OUT_WARNING, warnedAt: { reason: 'contraband', ms: 0 } });
    expect(clockOutConfirm([], false, first.warnedAt, CLOCK_OUT_CONFIRM_MS, inHand('wireClippers')).warning).toBeNull();
    // A tool that is not contraband never brings this warning.
    expect(clockOutConfirm([], false, null, 0, inHand('plunger')).warning).toBeNull();
  });

  it('says which contraband is on a storage shelf, and names both when two are out (V9)', () => {
    const TAIL = 'confiscated: next shift a guard tails you. Press [E] on the manager again to clock out anyway.';
    const first = clockOutConfirm([], false, null, 1000, [onShelf('skimmer')]);
    expect(first).toEqual({
      warning: `The Skimmer is on a storage shelf. Clocking out gets it ${TAIL}`, warnedAt: { reason: 'contraband', ms: 1000 },
    });
    expect(clockOutConfirm([], false, first.warnedAt, 2000, [onShelf('skimmer')]).warning).toBeNull();
    expect(contrabandClockOutWarning([onShelf('wireClippers')]))
      .toBe(`The Wire Clippers are on a storage shelf. Clocking out gets them ${TAIL}`);
    expect(contrabandClockOutWarning([...inHand('wireClippers'), onShelf('skimmer')]))
      .toBe(`The Wire Clippers are in your hands and the Skimmer is on a storage shelf. Clocking out gets them ${TAIL}`);
    expect(contrabandClockOutWarning([onShelf('skimmer'), onShelf('wireClippers')]))
      .toBe(`The Skimmer and Wire Clippers are on storage shelves. Clocking out gets them ${TAIL}`);
  });

  it('with the Skimmer in hand and a tool in the locker, each warning is given once, in turn', () => {
    const mop = clockOutConfirm(['mop'], false, null, 1000, inHand('skimmer'));
    expect(mop.warning).toContain('Return the Mop first');
    expect(mop.warnedAt).toEqual({ reason: 'equipment', ms: 1000 });
    const skimmer = clockOutConfirm(['mop'], false, mop.warnedAt, 2000, inHand('skimmer'));
    expect(skimmer.warning).toContain('Clocking out with the Skimmer');
    expect(skimmer.warnedAt).toEqual({ reason: 'contraband', ms: 2000 });
    expect(clockOutConfirm(['mop'], false, skimmer.warnedAt, 3000, inHand('skimmer'))).toEqual({ warning: null, warnedAt: null });
    // Too late for the second: back to the first.
    expect(clockOutConfirm(['mop'], false, mop.warnedAt, 1001 + CLOCK_OUT_CONFIRM_MS, inHand('skimmer')).warnedAt?.reason)
      .toBe('equipment');
    // A Skimmer picked up after the equipment warning is still warned about.
    const tools = clockOutConfirm(['mop'], false, null, 1000);
    expect(clockOutConfirm(['mop'], false, tools.warnedAt, 2000, inHand('skimmer')).warnedAt?.reason).toBe('contraband');
  });
});

describe('shakedownResultLine', () => {
  it('a fail takes half, or everything under an alarm; a pass is the same fee either way', () => {
    expect(shakedownResultLine(false, false)).toBe('Guard: "Weak. Half your wallet, thanks."');
    expect(shakedownResultLine(false, true)).toBe('Guard: "Weak. All your cash, thanks."');
    for (const alarm of [false, true]) {
      expect(shakedownResultLine(true, alarm)).toBe('Guard: "Nice score, kid. Processing fee."');
    }
  });

  it('V5A: a shakedown settled during the shift leaves a follower, but not one the bell or a restart ends', () => {
    const settled = (phase: GameState['phase']): GameState => ({ ...createInitialState(() => 0.5), phase });
    expect(shakedownLeavesFollower(settled('shift'), LOCAL_PLAYER_ID, false)).toBe(true);
    // The clock runs out with the phase still on the shift.
    expect(shakedownLeavesFollower(settled('shift'), LOCAL_PLAYER_ID, true)).toBe(false);
    for (const phase of ['pre_shift', 'report', 'fired'] as const) {
      expect(shakedownLeavesFollower(settled(phase), LOCAL_PLAYER_ID, false), phase).toBe(false);
    }
  });

  it('V5A: the result toast goes on to say that the guard follows, and only then', () => {
    const result = 'Guard: "Weak. Half your wallet, thanks." (−$1.00)';
    expect(shakedownSettledToast(result, true))
      .toBe('Guard: "Weak. Half your wallet, thanks." (−$1.00) A guard is sticking with you until the shift ends.');
    expect(shakedownSettledToast(result, false)).toBe(result);
  });

  it('says what the sim takes, with the alarm read before the resolve ends it', () => {
    for (const alarm of [false, true]) {
      let state = dispatch(withCash(createInitialState(() => 0.5), 1000), { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
      state = dispatch(state, alarm
        ? { type: 'TRESPASS_ALARM', playerId: LOCAL_PLAYER_ID } : { type: 'MARK_OUTFIT_WANTED', playerId: LOCAL_PLAYER_ID });
      state = dispatch(state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: LOCAL_PLAYER_ID });
      const before = state.players[LOCAL_PLAYER_ID];
      expect(isAlarmActive(before)).toBe(alarm);
      const { cashCents, ...after } = dispatch(state, {
        type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId: LOCAL_PLAYER_ID, slotIndex: 0, baseTickets: 0, forfeited: true,
      }).players[LOCAL_PLAYER_ID];
      expect(isAlarmActive(after)).toBe(false);
      expect(cashCents === 0).toBe(alarm);
      expect(shakedownResultLine(false, isAlarmActive(before)).includes('All')).toBe(cashCents === 0);
    }
  });
});

describe('V4E locked room crimes', () => {
  it('trespass: only in a locked room, without a pass, unescorted, once per alarm', () => {
    expect(INTRUDER_ALERT_TOAST).toBe('INTRUDER ALERT! Every guard is on the way.');
    const sees = vi.fn(() => true);
    // A keycard gets him in, but it is no pass: seen in there, he is an intruder. Wanted or not.
    const base = { room: 'manager_office' as LockedRoomId | null, hasPass: false, alarmActive: false, escorted: false, securitySees: sees };
    for (const no of [{ room: null }, { hasPass: true }, { alarmActive: true }, { escorted: true }]) {
      expect(lockedRoomTrespass({ ...base, ...no }), JSON.stringify(no)).toBe(false);
    }
    // The sight check costs the most and comes last.
    expect(sees).not.toHaveBeenCalled();
    for (const room of LOCKED_ROOMS) expect(lockedRoomTrespass({ ...base, room }), room).toBe(true);
    expect(sees).toHaveBeenCalledTimes(LOCKED_ROOMS.length);
    expect(lockedRoomTrespass({ ...base, securitySees: () => false })).toBe(false);
    // The corridor and the stockroom are staff rooms, not locked ones.
    for (const p of [{ x: -22, z: -25 }, { x: -19.5, z: -28.5 }]) expect(lockedRoomAt(p)).toBeNull();
  });

  it('a new alarm is announced; one already on only calls the guards again', () => {
    for (const toast of [DOOR_ALARM_TOAST, INTRUDER_ALERT_TOAST]) {
      expect(alarmNotice(false, toast)).toBe(toast);
      expect(alarmNotice(true, toast)).toBeNull();
    }
  });

  it('the door alarm trips on a keyless step into any locked room', () => {
    expect(DOOR_ALARM_TOAST).toBe("Door alarm! You don't have a keycard.");
    for (const room of LOCKED_ROOMS) {
      const base = { wasRoom: null, room, canEnter: false, escorted: false };
      expect(lockedDoorAlarm(base), room).toBe(true);
      // A keycard, a job pass or an escort lets him in.
      expect(lockedDoorAlarm({ ...base, canEnter: true })).toBe(false);
      expect(lockedDoorAlarm({ ...base, escorted: true })).toBe(false);
      // Once per entry, however long he stays, and even if he loses the card in there.
      expect(lockedDoorAlarm({ ...base, wasRoom: room })).toBe(false);
      expect(lockedDoorAlarm({ ...base, wasRoom: room, room: null })).toBe(false);
      expect(lockedDoorAlarm({ ...base, room: null })).toBe(false);
    }
  });
});
