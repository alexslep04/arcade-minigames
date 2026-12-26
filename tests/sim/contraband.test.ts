import { describe, expect, it } from 'vitest';
import { getShiftSchedule, GUARD_KEY_ZONE_PERCENT, LOCAL_PLAYER_ID } from '../../src/sim/config';
import {
  carriesContraband,
  CONTRABAND_TOOLS,
  hasValidSecurityKey,
  isContrabandTool,
  isKeyValid,
  NO_CONTRABAND,
  penaltyStartingCash,
} from '../../src/sim/contraband';
import { guardKeyZones } from '../../src/sim/crime';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { TOOL_IDS, toolsOut } from '../../src/sim/equipment';
import { advanceShiftLoan } from '../../src/sim/loanShark';
import type { GameState, PlayerState, ToolId } from '../../src/sim/types';
import { withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const me = (s: GameState): PlayerState => s.players[playerId];
const patch = (s: GameState, p: Partial<PlayerState>): GameState =>
  ({ ...s, players: { ...s.players, [playerId]: { ...me(s), ...p } } });
const shift = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });
const hold = (s: GameState, tool: ToolId) => withTool(s, playerId, tool);
const lift = (s: GameState, guardId = 'guard_0', success = true, witnessed?: boolean) =>
  dispatch(s, { type: 'PICKPOCKET_GUARD', playerId, guardId, success, witnessed });
const caught = (s: GameState) =>
  dispatch(dispatch(s, { type: 'MARK_OUTFIT_WANTED', playerId }), { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
const settle = (s: GameState) =>
  dispatch(s, { type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex: 0, baseTickets: 0, forfeited: true });
const clockOut = (s: GameState) => dispatch({ ...s, tickets: s.quota }, { type: 'CLOCK_OUT', playerId });
/** Below quota the clock is the only way out, and it ends the run. */
const fired = (s: GameState) => dispatch({ ...s, tickets: 0 }, { type: 'TICK_TIMER', deltaSeconds: 100000 });
const nextShift = (s: GameState) => dispatch(s, { type: 'NEXT_SHIFT' }, () => 0.5);
const startShift = (s: GameState) => dispatch(s, { type: 'START_SHIFT', playerId });
const keys = (...shifts: number[]) => shifts.map((n) => ({ shift: n }));
const withKeys = (s: GameState, pocket: number[], locker: number[] = []): GameState => patch(s, {
  pockets: { ...me(s).pockets, securityKeys: keys(...pocket) },
  locker: { ...me(s).locker, securityKeys: keys(...locker) },
});
const storeTool = (s: GameState) => dispatch(s, { type: 'LOCKER_STORE', playerId, item: { kind: 'tool' } });
const pending = (s: GameState) => me(s).penalty.pendingNextShift;

describe('security room keys', () => {
  it('a key is valid only in the shift it was lifted', () => {
    const start = createInitialState(() => 0.5);
    expect(start.security).toEqual({ keysLifted: [] });
    expect(me(start).pockets.securityKeys).toEqual([]);
    expect(me(start).locker.securityKeys).toEqual([]);
    expect(me(start).penalty).toEqual({ pendingNextShift: false, activeThisShift: false });

    expect(isKeyValid({ shift: 1 }, 1)).toBe(true);
    expect(isKeyValid({ shift: 1 }, 2)).toBe(false);
    expect(isKeyValid({ shift: 2 }, 1)).toBe(false);

    const lifted = lift(shift());
    expect(me(lifted).pockets.securityKeys).toEqual([{ shift: 1 }]);
    expect(hasValidSecurityKey(lifted, playerId)).toBe(true);
    expect(hasValidSecurityKey(lifted, 'nobody')).toBe(false);
    expect(hasValidSecurityKey(shift(), playerId)).toBe(false);

    // Kept in the locker overnight, it comes back out expired.
    const stored = dispatch(lifted, { type: 'LOCKER_STORE', playerId, item: { kind: 'key', shift: 1 } });
    expect(hasValidSecurityKey(stored, playerId)).toBe(false);
    const later = startShift(nextShift(clockOut(stored)));
    expect(later.shift).toBe(2);
    const back = dispatch(later, { type: 'LOCKER_TAKE', playerId, item: { kind: 'key', shift: 1 } });
    expect(me(back).pockets.securityKeys).toEqual([{ shift: 1 }]);
    expect(hasValidSecurityKey(back, playerId)).toBe(false);
  });

  it('each guard gives one key per shift, and again next shift', () => {
    const one = lift(shift(), 'guard_0');
    expect(one.security.keysLifted).toEqual(['guard_0']);
    expect(lift(one, 'guard_0')).toBe(one);
    expect(lift(one, 'guard_0', false)).toBe(one);
    const two = lift(one, 'guard_1');
    expect(two.security.keysLifted).toEqual(['guard_0', 'guard_1']);
    expect(me(two).pockets.securityKeys).toEqual([{ shift: 1 }, { shift: 1 }]);

    const next = nextShift(clockOut(two));
    expect(next.security).toEqual({ keysLifted: [] });
    const again = lift(startShift(next), 'guard_0');
    expect(again.security.keysLifted).toEqual(['guard_0']);
    expect(me(again).pockets.securityKeys).toEqual([{ shift: 2 }]);
    expect(dispatch(again, { type: 'START_RUN' }, () => 0.5).security).toEqual({ keysLifted: [] });
  });

  it('a failed lift marks the outfit wanted and gives no key', () => {
    const state = shift();
    const failed = lift(state, 'guard_0', false);
    expect(me(failed).wardrobe.wantedOutfitsThisShift).toEqual(['default']);
    expect(me(failed).pockets.securityKeys).toEqual([]);
    expect(failed.security.keysLifted).toEqual([]);

    expect(me(lift(state)).wardrobe.wantedOutfitsThisShift).toEqual([]);
    const seen = lift(state, 'guard_0', true, true);
    expect(me(seen).wardrobe.wantedOutfitsThisShift).toEqual(['default']);
    expect(me(seen).pockets.securityKeys).toEqual([{ shift: 1 }]);

    const refused: GameState[] = [
      { ...state, phase: 'pre_shift' },
      { ...state, phase: 'report' },
      { ...state, phase: 'fired' },
      patch(state, { crime: { ...me(state).crime, shakedownActive: true } }),
      patch(state, { wardrobe: { ...me(state).wardrobe, clawPaid: true } }),
      patch(state, { activeMachine: { machineId: 'snake', paidCents: 0, wasFree: false, isDoubleTrouble: false } }),
    ];
    for (const s of refused) {
      expect(lift(s)).toBe(s);
      expect(lift(s, 'guard_0', false)).toBe(s);
    }
    expect(dispatch(state, { type: 'PICKPOCKET_GUARD', playerId: 'nobody', guardId: 'guard_0', success: true }))
      .toBe(state);
  });

  it('guardKeyZones: one zone 3 % wide, no partial zone, wider with Sticky Fingers', () => {
    expect(GUARD_KEY_ZONE_PERCENT).toBe(3);
    for (const [level, width, speed] of [[0, 3, 140], [1, 3.75, 119], [2, 4.5, 98]]) {
      const { zones, markerSpeed } = guardKeyZones(level);
      expect(zones.map((z) => z.prize)).toEqual([0, 100, 0]);
      expect(zones[0].end).toBeCloseTo(50 - width / 2);
      expect(zones[1].end).toBeCloseTo(50 + width / 2);
      expect(zones[2].end).toBe(100);
      expect(markerSpeed).toBeCloseTo(speed);
    }
  });
});

describe('contraband', () => {
  it('is the Skimmer in hand or any pocket key, never the locker', () => {
    const state = shift();
    expect(carriesContraband(me(state))).toBe(false);
    expect(carriesContraband(me(hold(state, 'mop')))).toBe(false);
    expect(carriesContraband(me(hold(state, 'skimmer')))).toBe(true);
    expect(carriesContraband(me(withKeys(state, [0])))).toBe(true);
    expect(carriesContraband(me(withKeys(storeTool(hold(state, 'skimmer')), [], [1])))).toBe(false);
  });

  it('a shakedown takes the Skimmer and every pocket key, and sets the penalty', () => {
    const loaded = withKeys(hold(shift(), 'skimmer'), [1, 0], [1]);
    const taken = caught(loaded);
    expect(me(taken).crime.shakedownActive).toBe(true);
    expect(me(taken).staff.heldTool).toBeNull();
    expect(me(taken).pockets.securityKeys).toEqual([]);
    expect(me(taken).locker.securityKeys).toEqual([{ shift: 1 }]);
    expect(pending(taken)).toBe(true);
    expect(me(taken).penalty.activeThisShift).toBe(false);
    // Either item alone is enough.
    expect(pending(caught(hold(shift(), 'skimmer')))).toBe(true);
    expect(pending(caught(withKeys(shift(), [0])))).toBe(true);
  });

  it('a shakedown with nothing on you sets no penalty', () => {
    expect(pending(caught(shift()))).toBe(false);
    expect(pending(caught(hold(shift(), 'mop')))).toBe(false);
    // The locker is never contraband, and the shakedown leaves it alone.
    const stored = withKeys(storeTool(hold(shift(), 'skimmer')), [], [1]);
    const taken = caught(stored);
    expect(me(taken).crime.shakedownActive).toBe(true);
    expect(pending(taken)).toBe(false);
    expect(me(taken).locker).toEqual(me(stored).locker);
  });

  it('the Skimmer at shift end', () => {
    // In hand: confiscated, no fine, penalty.
    for (const end of [clockOut, (s: GameState) => dispatch({ ...s, tickets: s.quota }, { type: 'TICK_TIMER', deltaSeconds: 100000 })]) {
      const ended = end(hold(shift(), 'skimmer'));
      expect(ended.phase).toBe('report');
      expect(me(ended).staff.heldTool).toBeNull();
      expect(ended.lastReport?.unreturnedTools).toEqual([]);
      expect(ended.lastReport?.equipmentFineCents).toBe(0);
      expect(me(ended).nextShiftDeductionCents).toBe(0);
      expect(ended.lastReport?.contraband).toEqual({ skimmerTaken: true, clippersTaken: false, keysTaken: 0, penaltyNextShift: true });
      expect(pending(ended)).toBe(true);
    }
    const lost = fired(hold(shift(), 'skimmer'));
    expect(lost.phase).toBe('fired');
    expect(me(lost).staff.heldTool).toBeNull();
    expect(lost.lastReport?.contraband.skimmerTaken).toBe(true);

    // In the locker: kept across NEXT_SHIFT, no fine, no penalty.
    const stored = storeTool(hold(shift(), 'skimmer'));
    expect(toolsOut(me(stored))).toEqual([]);
    const ended = clockOut(stored);
    expect(me(ended).locker.tool).toBe('skimmer');
    expect(ended.lastReport?.unreturnedTools).toEqual([]);
    expect(me(ended).nextShiftDeductionCents).toBe(0);
    expect(ended.lastReport?.contraband).toEqual(NO_CONTRABAND);
    expect(pending(ended)).toBe(false);
    const next = startShift(nextShift(ended));
    expect(me(next).locker.tool).toBe('skimmer');
    expect(dispatch(next, { type: 'TAKE_TOOL', playerId, tool: 'skimmer' })).toBe(next);
    const out = dispatch(next, { type: 'LOCKER_TAKE', playerId, item: { kind: 'tool' } });
    expect(me(out).staff.heldTool).toBe('skimmer');
    const keptOnFire = fired(stored);
    expect(keptOnFire.lastReport?.contraband).toEqual(NO_CONTRABAND);
    expect(pending(keptOnFire)).toBe(false);

    // On the shelf: nothing happens.
    const clean = clockOut(shift());
    expect(clean.lastReport?.contraband).toEqual(NO_CONTRABAND);
    expect(pending(clean)).toBe(false);
    expect(me(clean).nextShiftDeductionCents).toBe(0);
  });

  it('wire clippers are contraband like the Skimmer', () => {
    expect(CONTRABAND_TOOLS).toEqual(['skimmer', 'wireClippers']);
    expect(TOOL_IDS.filter(isContrabandTool)).toEqual(['skimmer', 'wireClippers']);
    expect(isContrabandTool(null)).toBe(false);

    // In hand, at a passed and at a fired shift end: confiscated, no fine, penalty.
    const holding = hold(shift(), 'wireClippers');
    expect(carriesContraband(me(holding))).toBe(true);
    for (const [end, phase] of [[clockOut, 'report'], [fired, 'fired']] as const) {
      const ended = end(holding);
      expect(ended.phase).toBe(phase);
      expect(me(ended).staff.heldTool).toBeNull();
      expect(ended.lastReport?.contraband)
        .toEqual({ skimmerTaken: false, clippersTaken: true, keysTaken: 0, penaltyNextShift: true });
      expect(ended.lastReport?.unreturnedTools).toEqual([]);
      expect(ended.lastReport?.equipmentFineCents).toBe(0);
      expect(me(ended).nextShiftDeductionCents).toBe(0);
      expect(pending(ended)).toBe(true);
    }

    // In the locker: kept, no fine, no penalty.
    const stored = storeTool(holding);
    expect(carriesContraband(me(stored))).toBe(false);
    for (const end of [clockOut, fired]) {
      const ended = end(stored);
      expect(me(ended).locker.tool).toBe('wireClippers');
      expect(ended.lastReport?.contraband).toEqual(NO_CONTRABAND);
      expect(me(ended).nextShiftDeductionCents).toBe(0);
      expect(pending(ended)).toBe(false);
    }
    const next = nextShift(clockOut(stored));
    expect(me(next).locker.tool).toBe('wireClippers');
    expect(me(startShift(next)).locker.tool).toBe('wireClippers');

    // On the rack: nothing.
    const clean = clockOut(shift());
    expect(clean.lastReport?.contraband).toEqual(NO_CONTRABAND);
    expect(pending(clean)).toBe(false);

    // A shakedown sends them back to the rack, free to take again, and sets the penalty.
    const taken = caught(holding);
    expect(me(taken).crime.shakedownActive).toBe(true);
    expect(me(taken).staff.heldTool).toBeNull();
    expect(pending(taken)).toBe(true);
    expect(me(hold(settle(taken), 'wireClippers')).staff.heldTool).toBe('wireClippers');
    // Stored ones are left alone.
    const spared = caught(stored);
    expect(me(spared).locker.tool).toBe('wireClippers');
    expect(pending(spared)).toBe(false);
  });

  it('pocket keys are confiscated at shift end with no penalty; locker keys stay', () => {
    const ended = clockOut(withKeys(shift(), [1, 1], [1, 0]));
    expect(me(ended).pockets.securityKeys).toEqual([]);
    expect(me(ended).locker.securityKeys).toEqual([{ shift: 1 }, { shift: 0 }]);
    expect(ended.lastReport?.contraband).toEqual({ skimmerTaken: false, clippersTaken: false, keysTaken: 2, penaltyNextShift: false });
    expect(pending(ended)).toBe(false);
    expect(me(nextShift(ended)).locker.securityKeys).toEqual([{ shift: 1 }, { shift: 0 }]);

    const lost = fired(withKeys(shift(), [1]));
    expect(me(lost).pockets.securityKeys).toEqual([]);
    expect(lost.lastReport?.contraband).toEqual({ skimmerTaken: false, clippersTaken: false, keysTaken: 1, penaltyNextShift: false });
  });
});

describe('the next-shift penalty', () => {
  /** A finished passed shift with `cashCents` carried, a pending penalty or not. */
  const ended = (cashCents: number, penalised: boolean, deduction = 0): GameState => {
    const done = clockOut(shift());
    return patch(done, {
      cashCents,
      nextShiftDeductionCents: deduction,
      penalty: { pendingNextShift: penalised, activeThisShift: false },
    });
  };

  it('the penalty halves starting cash after the garnish, then deducts, never below $0', () => {
    expect(penaltyStartingCash(1500, 2000, 0)).toBe(1750);
    expect(penaltyStartingCash(1500, 2000, 100)).toBe(1650);
    expect(penaltyStartingCash(1, 2, 0)).toBe(1);
    expect(penaltyStartingCash(100, 0, 500)).toBe(0);

    // The engine: what a clean NEXT_SHIFT adds is the budget.
    const budget = me(nextShift(ended(1500, false))).cashCents - 1500;
    expect(me(nextShift(ended(1500, true))).cashCents).toBe(Math.floor((1500 + budget) / 2));
    expect(me(nextShift(ended(1500, true, 100))).cashCents).toBe(Math.floor((1500 + budget) / 2) - 100);
    expect(me(nextShift(ended(0, true, 1_000_000))).cashCents).toBe(0);

    // The garnish comes off the budget before the halving.
    const loan = { ...me(ended(0, true)).loan, debtCents: 1_000_000, overdueShifts: 9 };
    const { remainingBudgetCents } = advanceShiftLoan(loan, budget);
    expect(remainingBudgetCents).toBeLessThan(budget);
    const garnished = patch(ended(1500, true, 100), { loan });
    expect(me(nextShift(garnished)).cashCents).toBe(Math.floor((1500 + remainingBudgetCents) / 2) - 100);
  });

  it('penalties do not stack and last one shift', () => {
    // Caught with a key, then the Skimmer in hand at clock-out: two reasons, one penalty.
    let s = caught(withKeys(shift(), [1]));
    expect(pending(s)).toBe(true);
    s = hold(settle(s), 'skimmer');
    const done = clockOut(patch(s, { cashCents: 3000 }));
    expect(done.lastReport?.contraband).toEqual({ skimmerTaken: true, clippersTaken: false, keysTaken: 0, penaltyNextShift: true });
    const carried = me(done).cashCents;
    const clean = patch(done, { penalty: { pendingNextShift: false, activeThisShift: false } });
    const budget = me(nextShift(clean)).cashCents - carried;

    const penalised = nextShift(done);
    expect(me(penalised).cashCents).toBe(Math.floor((carried + budget) / 2));
    expect(me(penalised).penalty).toEqual({ pendingNextShift: false, activeThisShift: true });

    // Caught again during the penalty shift: one more penalty shift, still halved once.
    const again = clockOut(patch(caught(hold(startShift(penalised), 'skimmer')), { cashCents: 0 }));
    expect(me(again).penalty).toEqual({ pendingNextShift: true, activeThisShift: true });
    const third = nextShift(again);
    expect(me(third).penalty).toEqual({ pendingNextShift: false, activeThisShift: true });

    // A clean shift after it: no penalty, full cash.
    const free = clockOut(patch(startShift(third), { cashCents: 0 }));
    expect(free.lastReport?.contraband.penaltyNextShift).toBe(false);
    const fourth = nextShift(free);
    expect(me(fourth).penalty).toEqual({ pendingNextShift: false, activeThisShift: false });
    expect(me(fourth).cashCents).toBe(me(free).cashCents + getShiftSchedule(4).baseBudgetCents);
  });
});
