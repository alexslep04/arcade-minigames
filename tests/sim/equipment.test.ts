import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { advanceShiftLoan } from '../../src/sim/loanShark';
import {
  canOpenPanel,
  glassBlockedReason,
  handsFullReason,
  heldItem,
  JOB_ITEM_LABELS,
  MISSING_EQUIPMENT_FINE_CENTS,
  PANEL_TOOLS,
  missingRequirement,
  REQUIRED_TOOL,
  returnAllTools,
  TOOL_IDS,
  TOOL_LABELS,
  TOOL_PURPOSE,
  toolsOut,
} from '../../src/sim/equipment';
import { panelEntries } from '../../src/sim/jobs';
import type { GameState, JobType, PlayerState, ShiftJob, StaffState, ToolId } from '../../src/sim/types';
import { withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;

const emptyStaff: StaffState = { heldTool: null, overrideCards: 0 };

function job(n: number, type: JobType, target: number): ShiftJob {
  return { id: `job_${n}`, type, target, status: 'open', progress: 0 };
}

const JOBS: ShiftJob[] = [
  job(0, 'repair', 3),
  job(1, 'clean_spill', 5),
  job(2, 'unjam_claw', 1),
  job(3, 'clean_spill', 2),
  job(4, 'collect_glasses', 0),
  job(5, 'collect_glasses', 1),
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
const held = (s: GameState) => me(s).staff.heldTool;
const hold = (s: GameState, tool: ToolId | null) => withTool(s, playerId, tool);
const pick = (s: GameState) => dispatch(s, { type: 'JOB_PICK_GLASS', playerId });
const complete = (s: GameState, jobId: string) => dispatch(s, { type: 'JOB_COMPLETE', playerId, jobId });
const tamper = (s: GameState, kind: 'skim' | 'pull' | 'boost' | 'wipe') =>
  dispatch(s, { type: 'CABINET_TAMPER', playerId, slotIndex: 0, tamper: kind });
const withCards = (s: GameState, overrideCards: number) =>
  withPlayer(s, { staff: { ...me(s).staff, overrideCards } });

describe('equipment constants', () => {
  it('lists the eight tools with their labels and the fine', () => {
    expect(TOOL_IDS).toEqual([
      'cabinetKey', 'toolkit', 'mop', 'skimmer', 'jukeboxKey', 'plunger', 'wireClippers', 'repairKit',
    ]);
    expect(TOOL_LABELS).toEqual({
      cabinetKey: 'Cabinet Key', toolkit: 'Toolkit', mop: 'Mop', skimmer: 'Skimmer',
      jukeboxKey: 'Jukebox Key', plunger: 'Plunger', wireClippers: 'Wire Clippers', repairKit: 'Electrical Kit',
    });
    expect(MISSING_EQUIPMENT_FINE_CENTS).toBe(100);
  });

  it('says what each tool is for', () => {
    expect(TOOL_PURPOSE).toEqual({
      cabinetKey: 'opens panels and pulls hoppers',
      toolkit: 'repairs cabinets, unjams claws, boosts and wipes',
      mop: 'cleans spills',
      skimmer: 'empties coin boxes into your pocket',
      jukeboxKey: 'opens the jukebox for repairs',
      plunger: 'unclogs toilets',
      wireClippers: 'cuts wires',
      repairKit: 'restores the power after a cut',
    });
  });

  it('needs exactly one tool per action', () => {
    expect(REQUIRED_TOOL).toEqual({
      repair: 'toolkit', unjam: 'toolkit', boost: 'toolkit', wipe: 'toolkit',
      pull: 'cabinetKey', skim: 'skimmer', mop: 'mop', jukebox: 'jukeboxKey', plunge: 'plunger',
      restore: 'repairKit',
    });
  });

  it('reports the held tool and returns it, leaving cards', () => {
    const state = shift();
    expect(toolsOut(me(state), state.shelves)).toEqual([]);
    expect(toolsOut(me(hold(state, 'mop')), state.shelves)).toEqual(['mop']);
    // The Skimmer is contraband, not equipment: it is never fined.
    expect(toolsOut(me(hold(state, 'skimmer')), state.shelves)).toEqual([]);
    // V9: nor is it on a storage shelf, where anything else counts for whoever left it there.
    const left = (tool: ToolId, by: string) => ({ item: { kind: 'tool' as const, tool }, playerId: by });
    const shelves = { seed: 0, stored: { shelf_0_0_0_0: left('plunger', playerId), shelf_0_0_0_1: left('toolkit', 'two'), shelf_0_0_0_2: left('wireClippers', playerId) } };
    expect(toolsOut(me(hold(state, 'mop')), shelves)).toEqual(['mop', 'plunger']);
    const staff = { heldTool: 'toolkit' as const, overrideCards: 2 };
    expect(returnAllTools(staff)).toEqual({ ...emptyStaff, overrideCards: 2 });
  });
});

describe('taking and returning tools', () => {
  it('START_RUN grants no tools and no deduction', () => {
    const state = dispatch(shift(), { type: 'START_RUN' }, () => 0.5);
    expect(me(state).staff).toEqual(emptyStaff);
    expect(me(state).nextShiftDeductionCents).toBe(0);
  });

  it('takes a tool only with empty hands', () => {
    const taken = take(shift(), 'mop');
    expect(held(taken)).toBe('mop');
    expect(take(taken, 'toolkit')).toBe(taken);
    expect(take(taken, 'mop')).toBe(taken);
    expect(held(giveBack(taken, 'mop'))).toBeNull();
  });

  it('the four new tools are taken and returned like any tool, one at a time', () => {
    const plunger = take(shift(), 'plunger');
    expect(held(plunger)).toBe('plunger');
    expect(handsFullReason(plunger, playerId)).toBe('Put back the Plunger first');
    expect(take(plunger, 'jukeboxKey')).toBe(plunger);
    for (const tool of ['jukeboxKey', 'plunger', 'wireClippers', 'repairKit'] as const) {
      const taken = take(giveBack(plunger, 'plunger'), tool);
      expect(heldItem(taken, playerId)).toEqual({ kind: 'tool', tool });
      expect(held(giveBack(taken, tool)), tool).toBeNull();
    }
  });

  it('returns only the held tool', () => {
    const state = shift();
    expect(giveBack(state, 'mop')).toBe(state);
    const taken = take(state, 'mop');
    expect(giveBack(taken, 'toolkit')).toBe(taken);
  });

  it('work only during a shift, for a known player who is not being escorted', () => {
    const preShift = createInitialState(() => 0.5);
    expect(take(preShift, 'toolkit')).toBe(preShift);
    const state = shift();
    expect(dispatch(state, { type: 'TAKE_TOOL', playerId: 'nobody', tool: 'mop' })).toBe(state);
    const escorted = withPlayer(state, { crime: { ...me(state).crime, shakedownActive: true } });
    expect(take(escorted, 'toolkit')).toBe(escorted);
  });

  it('START_SHIFT puts the held tool back', () => {
    const base = createInitialState(() => 0.5);
    const stale = withPlayer(base, { staff: { ...emptyStaff, heldTool: 'cabinetKey', overrideCards: 1 } });
    const started = dispatch(stale, { type: 'START_SHIFT', playerId });
    expect(me(started).staff).toEqual({ ...emptyStaff, overrideCards: 1 });
  });
});

describe('held item', () => {
  it('is nothing, a tool, or a set of glasses', () => {
    expect(heldItem(shift(), playerId)).toBeNull();
    expect(handsFullReason(shift(), playerId)).toBeNull();
    expect(heldItem(shift(), 'nobody')).toBeNull();
    const mop = hold(shift(), 'mop');
    expect(heldItem(mop, playerId)).toEqual({ kind: 'tool', tool: 'mop' });
    expect(handsFullReason(mop, playerId)).toBe('Put back the Mop first');
    const glass = pick(shift());
    expect(heldItem(glass, playerId)).toEqual({ kind: 'glasses', jobId: 'job_4', count: 1 });
    // The bartender takes only a full set, so only that is sent to him.
    expect(handsFullReason(glass, playerId)).toBe('Finish collecting the glasses first');
    const two = pick(glass);
    expect(handsFullReason(two, playerId)).toBe('Finish collecting the glasses first');
  });

  it('a full set of glasses blocks tools with the bartender text', () => {
    const full = pick(pick(pick(shift())));
    expect(handsFullReason(full, playerId)).toBe('Hand the glasses to the bartender first');
    for (const tool of TOOL_IDS) expect(take(full, tool), tool).toBe(full);
  });

  it('job items block tools and tools block job items, with the next step named', () => {
    expect(JOB_ITEM_LABELS).toEqual({
      trash: 'Trash Bag', crate: 'Drinks Crate', soap: 'Soap Refill', prize_box: 'Prize Box',
      bottle_crate: 'Bottle Crate', ticket_roll: 'Ticket Roll',
    });
    const base = shift();
    const state = { ...base, jobs: { ...base.jobs, list: [job(0, 'restock_vending', 1), job(1, 'collect_glasses', 0)] } };
    const takeItem = (s: GameState) => dispatch(s, { type: 'JOB_TAKE_ITEM', playerId, jobId: 'job_0' });
    const crate = takeItem(state);
    expect(handsFullReason(crate, playerId)).toBe('Deliver the drinks crate first');
    for (const tool of TOOL_IDS) expect(take(crate, tool), tool).toBe(crate);
    expect(pick(crate)).toBe(crate);
    const mop = hold(state, 'mop');
    expect(takeItem(mop)).toBe(mop);
    const glass = pick(state);
    expect(takeItem(glass)).toBe(glass);
  });

  it('glasses need empty hands and block tools and a second set', () => {
    const mop = hold(shift(), 'mop');
    expect(pick(mop)).toBe(mop);
    const one = pick(shift());
    for (const tool of TOOL_IDS) expect(take(one, tool), tool).toBe(one);
    const three = pick(pick(one));
    expect(pick(three)).toBe(three);
    expect(heldItem(three, playerId)).toEqual({ kind: 'glasses', jobId: 'job_4', count: 3 });
    const returned = complete(three, 'job_4');
    expect(heldItem(returned, playerId)).toBeNull();
    expect(pick(returned)).not.toBe(returned);
  });

  it('only a full set or something else in hand blocks another glass', () => {
    const blocked = (s: GameState) => glassBlockedReason(s, playerId);
    let state = shift();
    for (let count = 0; count < 3; count++) {
      expect(blocked(state), `${count}`).toBeNull();
      state = pick(state);
    }
    expect(blocked(state)).toBe('Hand the glasses to the bartender first');
    expect(blocked(complete(state, 'job_4'))).toBeNull();
    expect(blocked(hold(shift(), 'mop'))).toBe('Put back the Mop first');
  });

  it('every held item can be put down', () => {
    const empty = (s: GameState) => expect(heldItem(s, playerId)).toBeNull();
    for (const tool of TOOL_IDS) empty(giveBack(hold(shift(), tool), tool));
    for (const count of [1, 2, 3]) {
      let state = shift();
      for (let i = 0; i < count; i++) state = pick(state);
      // Whatever is left can still be picked up, then the set goes to the bartender.
      for (let i = count; i < 3; i++) state = pick(state);
      empty(complete(state, 'job_4'));
    }
  });
});

describe('requirements', () => {
  it('requirement reasons', () => {
    const holding = (heldTool: ToolId | null, overrideCards = 0) => ({ ...emptyStaff, heldTool, overrideCards });
    expect(missingRequirement(holding(null), 'repair')).toBe('Needs the Toolkit');
    expect(missingRequirement(holding('cabinetKey'), 'unjam')).toBe('Needs the Toolkit');
    expect(missingRequirement(holding('cabinetKey'), 'skim')).toBe('Needs the Skimmer');
    expect(missingRequirement(holding(null), 'pull')).toBe('Needs the Cabinet Key');
    expect(missingRequirement(holding(null), 'mop')).toBe('Needs the Mop');
    expect(missingRequirement(holding(null), 'boost')).toBe('Needs the Toolkit');
    expect(missingRequirement(holding('toolkit'), 'wipe')).toBe('Needs a Technician Override Card');
    expect(missingRequirement(holding('toolkit', 1), 'boost')).toBeNull();
  });

  it('needs one item per action', () => {
    const toolkit = hold(shift(), 'toolkit');
    expect(complete(toolkit, 'job_0').jobs.list[0].status).toBe('done');
    expect(complete(toolkit, 'job_2').jobs.list[2].status).toBe('done');
    const skimmer = hold(shift(), 'skimmer');
    const skimmed = tamper(skimmer, 'skim');
    expect(skimmed.cabinets.coinBoxCents[0]).toBe(0);
    expect(me(skimmed).cashCents).toBe(me(skimmer).cashCents + skimmer.cabinets.coinBoxCents[0]);
    const key = hold(shift(), 'cabinetKey');
    expect(tamper(key, 'pull')).not.toBe(key);
    expect(tamper(key, 'skim')).toBe(key);
    expect(complete(key, 'job_0')).toBe(key);
    expect(complete(hold(shift(), 'mop'), 'job_3').jobs.list[3].status).toBe('done');

    const bare = shift();
    for (const id of ['job_0', 'job_1', 'job_2', 'job_3']) expect(complete(bare, id)).toBe(bare);
  });

  it('boost and wipe need the Toolkit and an Override Card', () => {
    const record = shift();
    record.cabinetRecords[0] = 999_999;
    for (const kind of ['boost', 'wipe'] as const) {
      const noCard = hold(record, 'toolkit');
      expect(tamper(noCard, kind)).toBe(noCard);
      const noKit = withCards(hold(record, 'cabinetKey'), 1);
      expect(tamper(noKit, kind)).toBe(noKit);
      expect(me(tamper(withCards(hold(record, 'toolkit'), 1), kind)).staff.overrideCards).toBe(0);
    }
  });

  it('only the Cabinet Key, Toolkit, Skimmer or a card opens a panel', () => {
    expect(PANEL_TOOLS).toEqual(['cabinetKey', 'toolkit', 'skimmer']);
    expect(canOpenPanel(emptyStaff)).toBe(false);
    for (const heldTool of ['cabinetKey', 'toolkit', 'skimmer'] as const) {
      expect(canOpenPanel({ ...emptyStaff, heldTool }), heldTool).toBe(true);
    }
    for (const heldTool of ['mop', 'jukeboxKey', 'plunger', 'wireClippers', 'repairKit'] as const) {
      expect(canOpenPanel({ ...emptyStaff, heldTool }), heldTool).toBe(false);
    }
    for (const heldTool of [null, ...TOOL_IDS]) {
      expect(canOpenPanel({ heldTool, overrideCards: 1 }), String(heldTool)).toBe(true);
    }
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
      repair: [false, 'Needs the Toolkit'],
      skim: [false, 'Needs the Skimmer'],
      pull: [false, 'Needs the Cabinet Key'],
      boost: [false, 'Needs the Toolkit'],
      wipe: [false, 'Needs the Toolkit'],
    });
    expect(reasons(hold(empty, 'skimmer'), 3).skim).toEqual([false, 'Coin box is empty']);
    expect(panelEntries(state, playerId, { kind: 'claw', claw: 1 })[0])
      .toMatchObject({ enabled: false, reason: 'Needs the Toolkit', legitimate: true });
  });
});

describe('shift end and catches', () => {
  const passing = (cashCents: number, tool: ToolId = 'mop') => {
    const state = hold(shift(), tool);
    return withPlayer({ ...state, tickets: state.quota }, { cashCents });
  };
  const nextShift = (s: GameState) => dispatch(s, { type: 'NEXT_SHIFT' }, () => 0.5);
  it("deducts from the carried cash next shift", () => {
    const ended = clockOut(passing(1000));
    expect(ended.phase).toBe('report');
    expect(ended.lastReport?.equipmentFineCents).toBe(100);
    expect(ended.lastReport?.unreturnedTools).toEqual(['mop']);
    // The carryover is untouched: 50% of 1000.
    expect(me(ended).cashCents).toBe(500);
    expect(ended.lastReport?.cashCarriedOverCents).toBe(500);
    expect(me(ended).nextShiftDeductionCents).toBe(100);
    expect(held(ended)).toBeNull();

    const next = nextShift(ended);
    expect(me(next).cashCents).toBe(500 - 100);
    expect(me(next).nextShiftDeductionCents).toBe(0);

    const started = dispatch(next, { type: 'START_SHIFT', playerId });
    const again = clockOut({ ...started, tickets: started.quota });
    expect(again.lastReport?.equipmentFineCents).toBe(0);
    expect(me(again).nextShiftDeductionCents).toBe(0);
  });

  it('storing the cash does not dodge the fine', () => {
    const state = passing(1000);
    const stored = dispatch(state, { type: 'LOCKER_STORE', playerId, item: { kind: 'cash', cents: 1000 } });
    const next = nextShift(clockOut(stored));
    expect([me(next).cashCents, me(next).locker.cashCents]).toEqual([0, 900]);
  });

  it('every tool except the Skimmer and the clippers is fined $1.00 at shift end', () => {
    for (const tool of TOOL_IDS) {
      const contraband = tool === 'skimmer' || tool === 'wireClippers';
      const state = passing(1000, tool);
      const out = contraband ? [] : [tool];
      expect(toolsOut(me(state), state.shelves), tool).toEqual(out);
      const ended = clockOut(state);
      expect(ended.lastReport?.unreturnedTools, tool).toEqual(out);
      expect(me(ended).nextShiftDeductionCents, tool).toBe(contraband ? 0 : 100);
    }
  });

  it('never charges the Skimmer: it is confiscated instead', () => {
    const ended = clockOut(passing(1000, 'skimmer'));
    expect(ended.lastReport?.unreturnedTools).toEqual([]);
    expect(ended.lastReport?.equipmentFineCents).toBe(0);
    expect(me(ended).nextShiftDeductionCents).toBe(0);
    expect(ended.lastReport?.contraband.skimmerTaken).toBe(true);
  });

  it('charges when the timer expires too', () => {
    const ended = dispatch(passing(1000), { type: 'TICK_TIMER', deltaSeconds: 9999 });
    expect(ended.lastReport?.equipmentFineCents).toBe(100);
    expect(held(ended)).toBeNull();
  });

  it("never takes cash below zero, even after Frank's collections", () => {
    const ended = clockOut(passing(1000));
    const inDebt = withPlayer(ended, {
      loan: { ...me(ended).loan, debtCents: 1_000_000, overdueShifts: 9 },
    });
    const { garnishedCents } = advanceShiftLoan(me(inDebt).loan, me(inDebt).cashCents);
    const remainingCashCents = me(inDebt).cashCents - garnishedCents;
    expect(remainingCashCents).toBe(250);
    const next = nextShift(withPlayer(inDebt, { nextShiftDeductionCents: remainingCashCents + 100 }));
    expect(me(next).cashCents).toBe(0);
    expect(me(next).nextShiftDeductionCents).toBe(0);
  });

  it('a run-ending shift charges nothing', () => {
    const state = withPlayer(hold(shift(), 'mop'), { cashCents: 1000 });
    const ended = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: 9999 });
    expect(ended.phase).toBe('fired');
    expect(ended.lastReport?.equipmentFineCents).toBe(0);
    expect(ended.lastReport?.unreturnedTools).toEqual([]);
    expect(me(ended).cashCents).toBe(1000);
    expect(me(ended).nextShiftDeductionCents).toBe(0);
    expect(held(ended)).toBeNull();
  });

  it('the deed fills the hands, and nothing puts it down', () => {
    const base = shift();
    const state: GameState = { ...base, heist: { ...base.heist, deed: 'hands' } };
    expect(heldItem(state, playerId)).toEqual({ kind: 'deed' });
    expect(heldItem(state, 'nobody')).toBeNull();
    expect(handsFullReason(state, playerId)).toBe('Carry the deed out first');
    expect(glassBlockedReason(state, playerId)).toBe('Carry the deed out first');
    for (const tool of TOOL_IDS) {
      expect(take(state, tool), tool).toBe(state);
      expect(giveBack(state, tool), tool).toBe(state);
    }
  });

  it('shakedown begin takes back the held tool', () => {
    const wanted = dispatch(hold(shift(), 'skimmer'), { type: 'MARK_OUTFIT_WANTED', playerId });
    const caught = dispatch(wanted, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(caught).crime.shakedownActive).toBe(true);
    expect(held(caught)).toBeNull();
  });
});
