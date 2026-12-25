import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import {
  canOpenPanel,
  carriedStaffEquipment,
  carriedTools,
  MISSING_EQUIPMENT_FINE_CENTS,
  missingRequirement,
  returnAllTools,
  STAFF_EQUIPMENT,
  TOOL_IDS,
  TOOL_LABELS,
} from '../../src/sim/equipment';
import { panelEntries } from '../../src/sim/jobs';
import type { GameState, JobType, PlayerState, ShiftJob, StaffState, ToolId } from '../../src/sim/types';
import { withTools } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;

const emptyStaff: StaffState = {
  cabinetKey: false, toolkit: false, mop: false, skimmer: false,
  overrideCards: 0, jobCashCents: 0,
};

function job(n: number, type: JobType, target: number): ShiftJob {
  return { id: `job_${n}`, type, target, status: 'open', progress: 0 };
}

const JOBS: ShiftJob[] = [
  job(0, 'repair', 3),
  job(1, 'collect_coins', 7),
  job(2, 'unjam_claw', 1),
  job(3, 'clean_spill', 2),
];

function shift(overrides: Partial<GameState> = {}): GameState {
  const base = createInitialState(() => 0.5);
  return {
    ...base,
    phase: 'shift',
    jobs: { list: JOBS, bonusAwarded: false, previousRepairSlots: [] },
    cabinets: { ...base.cabinets, broken: base.cabinets.broken.map((_, slot) => slot === 3) },
    ...overrides,
  };
}

const me = (state: GameState): PlayerState => state.players[playerId];

function withPlayer(state: GameState, patch: Partial<PlayerState>): GameState {
  return { ...state, players: { [playerId]: { ...me(state), ...patch } } };
}

const take = (s: GameState, tool: ToolId) => dispatch(s, { type: 'TAKE_TOOL', playerId, tool });
const giveBack = (s: GameState, tool: ToolId) => dispatch(s, { type: 'RETURN_TOOL', playerId, tool });
const clockOut = (s: GameState) => dispatch(s, { type: 'CLOCK_OUT', playerId });
const flags = (s: GameState) => TOOL_IDS.map((tool) => me(s).staff[tool]);

describe('equipment constants', () => {
  it('lists the four tools with their labels and the three that are staff equipment', () => {
    expect(TOOL_IDS).toEqual(['cabinetKey', 'toolkit', 'mop', 'skimmer']);
    expect(STAFF_EQUIPMENT).toEqual(['cabinetKey', 'toolkit', 'mop']);
    expect(TOOL_LABELS).toEqual({
      cabinetKey: 'Cabinet Key', toolkit: 'Toolkit', mop: 'Mop', skimmer: 'Skimmer',
    });
    expect(MISSING_EQUIPMENT_FINE_CENTS).toBe(100);
  });

  it('reports what is carried and returns it all, leaving cards and job cash', () => {
    const staff = { ...emptyStaff, toolkit: true, skimmer: true, overrideCards: 2, jobCashCents: 50 };
    expect(carriedTools(staff)).toEqual(['toolkit', 'skimmer']);
    expect(carriedStaffEquipment(staff)).toEqual(['toolkit']);
    expect(returnAllTools(staff)).toEqual({ ...emptyStaff, overrideCards: 2, jobCashCents: 50 });
  });
});

describe('taking and returning tools', () => {
  it('START_RUN grants no tools', () => {
    const state = dispatch(shift(), { type: 'START_RUN' }, () => 0.5);
    expect(me(state).staff).toEqual(emptyStaff);
  });

  it('TAKE_TOOL / RETURN_TOOL flip one flag', () => {
    const taken = take(shift(), 'mop');
    expect(flags(taken)).toEqual([false, false, true, false]);
    expect(flags(giveBack(taken, 'mop'))).toEqual([false, false, false, false]);
  });

  it('are no-ops when already in that state', () => {
    const state = shift();
    expect(giveBack(state, 'mop')).toBe(state);
    const taken = take(state, 'mop');
    expect(take(taken, 'mop')).toBe(taken);
  });

  it('work only during a shift, for a known player who is not being escorted', () => {
    const preShift = createInitialState(() => 0.5);
    expect(take(preShift, 'toolkit')).toBe(preShift);
    const state = shift();
    expect(dispatch(state, { type: 'TAKE_TOOL', playerId: 'nobody', tool: 'mop' })).toBe(state);
    const escorted = withPlayer(state, { crime: { ...me(state).crime, shakedownActive: true } });
    expect(take(escorted, 'toolkit')).toBe(escorted);
  });

  it('START_SHIFT resets every tool to its spot', () => {
    const base = createInitialState(() => 0.5);
    const stale = withPlayer(base, {
      staff: { ...emptyStaff, cabinetKey: true, skimmer: true, overrideCards: 1 },
    });
    const started = dispatch(stale, { type: 'START_SHIFT', playerId });
    expect(me(started).staff).toEqual({ ...emptyStaff, overrideCards: 1 });
  });
});

describe('requirements', () => {
  it('requirement reasons', () => {
    const none = { ...emptyStaff };
    const key = { ...none, cabinetKey: true };
    expect(missingRequirement(none, 'repair')).toBe('Needs the Cabinet Key');
    expect(missingRequirement(key, 'repair')).toBe('Needs the Toolkit');
    expect(missingRequirement(key, 'skim')).toBe('Needs the Skimmer');
    expect(missingRequirement(key, 'pull')).toBeNull();
    expect(missingRequirement(key, 'collect')).toBeNull();
    expect(missingRequirement(key, 'unjam')).toBe('Needs the Toolkit');
    expect(missingRequirement(none, 'mop')).toBe('Needs the Mop');
    expect(missingRequirement(none, 'boost')).toBe('Needs the Toolkit');
    expect(missingRequirement({ ...none, toolkit: true }, 'wipe')).toBe('Needs an Override Card');
    expect(missingRequirement({ ...none, toolkit: true, overrideCards: 1 }, 'boost')).toBeNull();
  });

  it('canOpenPanel with key or at least one card only', () => {
    expect(canOpenPanel(emptyStaff)).toBe(false);
    expect(canOpenPanel({ ...emptyStaff, toolkit: true, mop: true, skimmer: true })).toBe(false);
    expect(canOpenPanel({ ...emptyStaff, cabinetKey: true })).toBe(true);
    expect(canOpenPanel({ ...emptyStaff, overrideCards: 1 })).toBe(true);
  });

  it('skim without Skimmer is refused; with key + skimmer it applies', () => {
    const skim = (s: GameState) =>
      dispatch(s, { type: 'CABINET_TAMPER', playerId, slotIndex: 0, tamper: 'skim' });
    const keyOnly = withTools(shift(), playerId, ['cabinetKey']);
    expect(skim(keyOnly)).toBe(keyOnly);
    const skimmerOnly = withTools(shift(), playerId, ['skimmer']);
    expect(skim(skimmerOnly)).toBe(skimmerOnly);
    const both = withTools(shift(), playerId, ['cabinetKey', 'skimmer']);
    expect(skim(both).cabinets.coinBoxCents[0]).toBe(0);
    expect(me(skim(both)).cashCents).toBe(me(both).cashCents + both.cabinets.coinBoxCents[0]);
  });

  it('panelEntries shows the missing-requirement reason before the existing reasons', () => {
    const state = shift();
    const empty = {
      ...state,
      cabinets: { ...state.cabinets, coinBoxCents: state.cabinets.coinBoxCents.map(() => 0) },
    };
    const reasons = (s: GameState, slot: number) =>
      Object.fromEntries(panelEntries(s, playerId, { kind: 'cabinet', slot })
        .map((e) => [e.kind, [e.enabled, e.reason]]));
    expect(reasons(empty, 3)).toMatchObject({
      repair: [false, 'Needs the Cabinet Key'],
      skim: [false, 'Needs the Cabinet Key'],
      pull: [false, 'Needs the Cabinet Key'],
      boost: [false, 'Needs the Toolkit'],
      wipe: [false, 'Needs the Toolkit'],
    });
    expect(reasons(state, 7).collect).toEqual([false, 'Needs the Cabinet Key']);
    expect(reasons(withTools(empty, playerId, ['cabinetKey']), 3).skim)
      .toEqual([false, 'Needs the Skimmer']);
    expect(reasons(withTools(empty, playerId, ['cabinetKey', 'skimmer']), 3).skim)
      .toEqual([false, 'Coin box is empty']);
    expect(panelEntries(state, playerId, { kind: 'claw', claw: 1 })[0])
      .toMatchObject({ enabled: false, reason: 'Needs the Cabinet Key', legitimate: true });
  });

  it('repair / unjam / clean_spill completion and coin collection are no-ops without their tools', () => {
    const complete = (s: GameState, jobId: string) =>
      dispatch(s, { type: 'JOB_COMPLETE', playerId, jobId });
    const collect = (s: GameState) =>
      dispatch(s, { type: 'JOB_COLLECT_COIN_BOX', playerId, jobId: 'job_1' });
    const state = shift();
    for (const id of ['job_0', 'job_2', 'job_3']) expect(complete(state, id)).toBe(state);
    expect(collect(state)).toBe(state);

    const keyOnly = withTools(state, playerId, ['cabinetKey']);
    expect(complete(keyOnly, 'job_0')).toBe(keyOnly);
    expect(complete(keyOnly, 'job_2')).toBe(keyOnly);
    const toolkitOnly = withTools(state, playerId, ['toolkit']);
    expect(complete(toolkitOnly, 'job_0')).toBe(toolkitOnly);
    expect(complete(toolkitOnly, 'job_2')).toBe(toolkitOnly);

    const equipped = withTools(state, playerId, ['cabinetKey', 'toolkit']);
    expect(complete(equipped, 'job_0').jobs.list[0].status).toBe('done');
    expect(complete(equipped, 'job_2').jobs.list[2].status).toBe('done');
    expect(complete(withTools(state, playerId, ['mop']), 'job_3').jobs.list[3].status).toBe('done');
    expect(collect(keyOnly).jobs.list[1].status).toBe('carrying');
  });
});

describe('shift end and catches', () => {
  const ALL: ToolId[] = ['cabinetKey', 'toolkit', 'mop', 'skimmer'];
  const passing = (cashCents: number, tools: ToolId[] = ALL) => {
    const state = withTools(shift(), playerId, tools);
    return withPlayer({ ...state, tickets: state.quota }, { cashCents });
  };

  it('passed shift: $1.00 fine per carried staff item (not skimmer), tools reset, report shows fine', () => {
    const ended = clockOut(passing(1000));
    expect(ended.phase).toBe('report');
    expect(ended.lastReport?.equipmentFineCents).toBe(300);
    // (1000 - 300) * 50% carryover, floored to a half dollar.
    expect(me(ended).cashCents).toBe(350);
    expect(ended.lastReport?.cashCarriedOverCents).toBe(350);
    expect(flags(ended)).toEqual([false, false, false, false]);
  });

  it('charges nothing when only the skimmer is out', () => {
    const ended = clockOut(passing(1000, ['skimmer']));
    expect(ended.lastReport?.equipmentFineCents).toBe(0);
    expect(me(ended).cashCents).toBe(500);
    expect(flags(ended)).toEqual([false, false, false, false]);
  });

  it('applies the fine when the timer expires too', () => {
    const ended = dispatch(passing(1000, ['mop']), { type: 'TICK_TIMER', deltaSeconds: 9999 });
    expect(ended.lastReport?.equipmentFineCents).toBe(100);
    expect(flags(ended)).toEqual([false, false, false, false]);
  });

  it('fine floors at zero before carryover', () => {
    const ended = clockOut(passing(150));
    expect(me(ended).cashCents).toBe(0);
    expect(ended.lastReport?.cashCarriedOverCents).toBe(0);
  });

  it('failed (run-ending) shift: no fine, tools reset', () => {
    const state = withPlayer(withTools(shift(), playerId, ALL), { cashCents: 1000 });
    // CLOCK_OUT is refused under quota, so only the clock can end a run.
    const ended = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 9999 });
    expect(ended.phase).toBe('fired');
    expect(ended.lastReport?.equipmentFineCents).toBe(0);
    expect(me(ended).cashCents).toBe(1000);
    expect(flags(ended)).toEqual([false, false, false, false]);
  });

  it('shakedown begin returns every carried tool', () => {
    const state = withTools(shift(), playerId, ALL);
    const wanted = dispatch(state, { type: 'MARK_OUTFIT_WANTED', playerId });
    const caught = dispatch(wanted, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(caught).crime.shakedownActive).toBe(true);
    expect(flags(caught)).toEqual([false, false, false, false]);
  });
});
