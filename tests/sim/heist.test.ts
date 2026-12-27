import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID, SAFE_PAYOUT_DOLLARS } from '../../src/sim/config';
import { deedPaymentRefusal, hasPerk, isHeistOpen } from '../../src/sim/arcadeDeed';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { getCombinedEventModifiers } from '../../src/sim/events';
import { handsFullReason, heldItem, TOOL_IDS } from '../../src/sim/equipment';
import { carriesDeed, createHeistState, isVaultCode, vaultDialsRefusal, vaultKeypadRefusal } from '../../src/sim/heist';
import { canEnterLockedRoom, hasJobPass, isAlarmActive } from '../../src/sim/staffWing';
import type {
  Action, DeedState, DisguiseId, GameState, HeistState, JobType, PlayerState, ShiftJob, ToolId,
} from '../../src/sim/types';
import { catchBringsPenalty } from '../../src/sim/crime';
import { DISGUISES, wearableDisguises } from '../../src/sim/wardrobe';
import { withCash, withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const me = (s: GameState): PlayerState => s.players[playerId];
const patch = (s: GameState, p: Partial<PlayerState>): GameState =>
  ({ ...s, players: { ...s.players, [playerId]: { ...me(s), ...p } } });
const act = (s: GameState, action: Action, rng = () => 0.5) => dispatch(s, action, rng);
const withDeed = (s: GameState, deed: Partial<DeedState>): GameState => ({ ...s, deed: { ...s.deed, ...deed } });
const withHeist = (s: GameState, heist: Partial<HeistState>): GameState => ({ ...s, heist: { ...s.heist, ...heist } });
const withKey = (s: GameState, keyShift = s.shift) =>
  patch(s, { pockets: { ...me(s).pockets, securityKeys: [{ shift: keyShift }] } });
const withTickets = (s: GameState, tickets: number): GameState => ({ ...s, tickets });
const withJob = (s: GameState, type: JobType, progress: number): GameState => {
  const list: ShiftJob[] = [{ id: 'job_0', type, target: 0, status: 'open', progress }];
  return { ...s, jobs: { ...s.jobs, list } };
};

const shift = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });
/** Shift 5 with three payments made. */
const open = (): GameState => withDeed({ ...shift(), shift: 5 }, { payments: 3, quotaStep: 4 });
const crack = (s: GameState, rng?: () => number) => act(s, { type: 'SAFE_CRACK', playerId }, rng);
const dial = (s: GameState, n: 0 | 1 | 2) => act(s, { type: 'HEIST_DIAL_OPEN', playerId, dial: n });
const twoDials = (s = open()) => dial(dial(s, 0), 1);
const carrying = (s = open()) => dial(twoDials(s), 2);
const equip = (s: GameState, disguiseId: DisguiseId) => act(s, { type: 'EQUIP_DISGUISE', playerId, disguiseId });
const mark = (s: GameState) => act(s, { type: 'MARK_OUTFIT_WANTED', playerId });
const begin = (s: GameState, inVault?: boolean) => act(s, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId, inVault });
const resolve = (s: GameState, passed: boolean) => act(s, {
  type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex: 0, baseTickets: passed ? 1_000_000 : 0,
});
const escape = (s: GameState) => act(s, { type: 'HEIST_ESCAPE', playerId });
const clockOut = (s: GameState) => act(s, { type: 'CLOCK_OUT', playerId });
const timeUp = (s: GameState) => act(s, { type: 'TICK_TIMER', deltaSeconds: 100_000 });
const nextShift = (s: GameState, rng?: () => number) => act(s, { type: 'NEXT_SHIFT' }, rng);

/** Counts the draws `run` makes. */
function drawsOf(run: (rng: () => number) => unknown): number {
  let draws = 0;
  run(() => { draws += 1; return 0.5; });
  return draws;
}

describe('the code', () => {
  it('comes with the safe, drawn after the cash, only while the heist is open', () => {
    const [min, max] = SAFE_PAYOUT_DOLLARS;
    const rolls = (...values: number[]) => () => values.shift()!;
    const cracked = crack(open(), rolls(0.999, 0.4821));
    expect(me(cracked).cashCents).toBe(100 * max);
    expect(cracked.heist.code).toBe('4821');
    expect(crack(open(), rolls(0, 0.0007)).heist.code).toBe('0007');
    expect(crack(open(), rolls(0, 0.99999)).heist.code).toBe('9999');
    expect(drawsOf((rng) => crack(open(), rng))).toBe(2);
    expect(crack(cracked)).toBe(cracked);

    for (const deed of [{ payments: 2 }, { payments: 4, owner: 'bought' }, { payments: 3, owner: 'stolen' }] as const) {
      const closed = withDeed(open(), deed);
      expect(isHeistOpen(closed)).toBe(false);
      expect(drawsOf((rng) => crack(closed, rng))).toBe(1);
      const safe = crack(closed, () => 0);
      expect(me(safe).cashCents).toBe(100 * min);
      expect(safe.heist).toEqual(createHeistState());
    }
  });

  it('is new every shift and gone the next, with no draw for a fresh heist', () => {
    const cracked = withTickets(crack(carrying()), 10_000);
    const next = nextShift(clockOut(cracked));
    expect(next.heist).toEqual({ code: null, dialsOpen: 0, deed: 'vault', sealed: false });
    expect(next.security.safeCracked).toBe(false);
    const again = crack({ ...next, phase: 'shift' }, () => 0.1);
    expect(again.heist.code).toBe('1000');
    expect(again.heist.code).not.toBe(cracked.heist.code);

    const ended = clockOut(withTickets(open(), 10_000));
    const closed = withDeed(ended, { payments: 0 });
    expect(drawsOf((rng) => act(ended, { type: 'NEXT_SHIFT' }, rng)))
      .toBe(drawsOf((rng) => act(closed, { type: 'NEXT_SHIFT' }, rng)));
    expect(act(cracked, { type: 'START_RUN' }).heist).toEqual(createHeistState());
  });

  it('only the whole code is right, and nothing is before it is found', () => {
    const found = withHeist(open(), { code: '0482' });
    expect(isVaultCode(found, '0482')).toBe(true);
    for (const wrong of ['', '0', '048', '482', '04820', ' 0482', '0481', 'null']) {
      expect(isVaultCode(found, wrong), wrong).toBe(false);
    }
    for (const digits of ['', '0000', '0482', 'null']) expect(isVaultCode(open(), digits), digits).toBe(false);
    // Sealed, or once the arcade is won, even the right one opens nothing.
    expect(isVaultCode(withHeist(found, { sealed: true }), '0482')).toBe(false);
    expect(isVaultCode(withDeed(found, { owner: 'stolen' }), '0482')).toBe(false);
    expect(isVaultCode(withDeed(found, { payments: 4, owner: 'bought' }), '0482')).toBe(false);
  });
});

describe('the ways in', () => {
  it('the keypad says why it refuses, in order', () => {
    const refusal = (s: GameState) => vaultKeypadRefusal(s, playerId);
    expect(refusal(open())).toBeNull();
    expect(refusal(shift())).toBe('Locked');
    expect(refusal(withHeist(shift(), { sealed: true }))).toBe('Locked');
    expect(refusal(withHeist(open(), { sealed: true }))).toBe('Sealed until next shift');
    for (const deed of [{ payments: 4, owner: 'bought' }, { payments: 3, owner: 'stolen' }] as const) {
      expect(refusal(withHeist(withDeed(open(), deed), { sealed: true }))).toBe('The arcade is already yours');
    }
    expect(refusal({ ...open(), phase: 'pre_shift' })).toBe('Locked');
    expect(vaultKeypadRefusal(open(), 'nobody')).toBe('Locked');
  });

  it("a keycard valid this shift opens the lobby, the code the vault, and no job either", () => {
    const may = (s: GameState, room: 'vault_lobby' | 'vault') => canEnterLockedRoom(s, playerId, room);
    expect(may(open(), 'vault_lobby')).toBe(false);
    expect(may(withKey(open()), 'vault_lobby')).toBe(true);
    expect(may(withKey(open(), 4), 'vault_lobby')).toBe(false);
    // The lobby is a locked room whether or not the heist is open.
    expect(may(withKey(shift()), 'vault_lobby')).toBe(true);

    expect(may(withKey(open()), 'vault')).toBe(false);
    const found = withHeist(open(), { code: '4821' });
    expect(may(found, 'vault')).toBe(true);
    expect(may(found, 'vault_lobby')).toBe(false);
    expect(may(withHeist(found, { sealed: true }), 'vault')).toBe(false);
    expect(canEnterLockedRoom(found, 'nobody', 'vault')).toBe(false);

    for (const type of ['restore_power', 'restock_stockroom', 'repair'] as const) {
      const job = withJob(open(), type, 0);
      expect(hasJobPass(job, playerId, 'vault_lobby'), type).toBe(false);
      expect(hasJobPass(job, playerId, 'vault'), type).toBe(false);
    }
  });
});

describe('the dials', () => {
  it('open in order, and the third puts the deed in your hands', () => {
    const start = open();
    expect(dial(start, 1)).toBe(start);
    expect(dial(start, 2)).toBe(start);
    const one = dial(start, 0);
    expect(one.heist).toEqual({ ...start.heist, dialsOpen: 1 });
    expect(dial(one, 0)).toBe(one);
    expect(dial(one, 2)).toBe(one);
    const two = dial(one, 1);
    expect(two.heist).toMatchObject({ dialsOpen: 2, deed: 'vault' });
    expect(carriesDeed(two)).toBe(false);
    const three = dial(two, 2);
    expect(three.heist).toMatchObject({ dialsOpen: 3, deed: 'hands' });
    expect(carriesDeed(three)).toBe(true);
    expect(heldItem(three, playerId)).toEqual({ kind: 'deed' });
    for (const n of [0, 1, 2] as const) expect(dial(three, n)).toBe(three);
  });

  it('the third needs empty hands; the first two do not', () => {
    const mop = twoDials(withTool(open(), playerId, 'mop'));
    expect(mop.heist.dialsOpen).toBe(2);
    expect(dial(mop, 2)).toBe(mop);
    expect(carriesDeed(dial(act(mop, { type: 'RETURN_TOOL', playerId, tool: 'mop' }), 2))).toBe(true);
    for (const type of ['collect_glasses', 'take_trash'] as const) {
      const busy = withJob(twoDials(), type, 1);
      expect(dial(busy, 2), type).toBe(busy);
    }
  });

  it('say why they refuse', () => {
    const refusal = (s: GameState) => vaultDialsRefusal(s, playerId);
    // Whoever slipped in behind a guard needs no code.
    expect(open().heist.code).toBeNull();
    expect([refusal(open()), refusal(dial(open(), 0)), refusal(twoDials())]).toEqual([null, null, null]);
    expect(refusal(shift())).toBe('Locked');
    expect(refusal(withHeist(open(), { sealed: true }))).toBe('Sealed until next shift');
    expect(refusal(withDeed(open(), { owner: 'stolen' }))).toBe('The arcade is already yours');
    expect(refusal(carrying())).toBe('Already open');
    // Full hands matter at the third only.
    const mop = withTool(open(), playerId, 'mop');
    expect([refusal(mop), refusal(dial(mop, 0))]).toEqual([null, null]);
    expect(refusal(twoDials(mop))).toBe('Put back the Mop first');
    expect(vaultDialsRefusal(open(), 'nobody')).toBe('Locked');
  });

  it('do nothing outside a shift, in a shakedown, or with the vault shut', () => {
    const { machineSlotAssignment: [machineId] } = open();
    const cases: Record<string, GameState> = {
      closed: shift(),
      stolen: withDeed(open(), { owner: 'stolen' }),
      bought: withDeed(open(), { payments: 4, owner: 'bought' }),
      sealed: withHeist(open(), { sealed: true }),
      'before the shift': { ...open(), phase: 'pre_shift' },
      report: { ...open(), phase: 'report' },
      shakedown: begin(mark(open())),
    };
    for (const [name, state] of Object.entries(cases)) expect(dial(state, 0), name).toBe(state);
    const start = open();
    expect(act(start, { type: 'HEIST_DIAL_OPEN', playerId: 'nobody', dial: 0 })).toBe(start);
    // A game under way cannot meet the deed.
    const playing = act(withCash(twoDials(), 1000), { type: 'PAY_MACHINE_ENTRY', playerId, machineId });
    expect(dial(playing, 2)).toBe(playing);
    const claw = act(withTickets(twoDials(), 1000), { type: 'CLAW_PAY_TICKETS', playerId });
    expect(dial(claw, 2)).toBe(claw);
  });
});

describe('the deed in your hands', () => {
  it('leaves no hand for a tool, a job item, a glass, the claw or a cabinet', () => {
    const start = withTickets(withCash(carrying(), 10_000), 5_000);
    const refused = (s: GameState, action: Action) => expect(act(s, action), action.type).toBe(s);
    expect(handsFullReason(start, playerId)).toBe('Carry the deed out first');
    for (const tool of TOOL_IDS) {
      refused(start, { type: 'TAKE_TOOL', playerId, tool });
      refused(start, { type: 'RETURN_TOOL', playerId, tool });
    }
    refused(patch(start, { locker: { ...me(start).locker, tool: 'mop' } }), { type: 'LOCKER_TAKE', playerId, item: { kind: 'tool' } });
    refused(start, { type: 'LOCKER_STORE', playerId, item: { kind: 'tool' } });
    refused(withJob(start, 'collect_glasses', 0), { type: 'JOB_PICK_GLASS', playerId });
    for (const type of ['take_trash', 'restock_vending', 'refill_soap', 'restock_stockroom'] as const) {
      refused(withJob(start, type, 0), { type: 'JOB_TAKE_ITEM', playerId, jobId: 'job_0' });
    }
    refused(start, { type: 'CLAW_PAY_TICKETS', playerId });
    refused(start, { type: 'PAY_MACHINE_ENTRY', playerId, machineId: start.machineSlotAssignment[0], slotIndex: 0 });
    // Pockets still work.
    const spot = start.scavenge.spots[0].spot;
    expect(act(start, { type: 'SEARCH_SPOT', playerId, spot })).not.toBe(start);
  });

  it('makes every outfit wanted, with the alarm on whatever is worn', () => {
    const ids = Object.keys(DISGUISES) as DisguiseId[];
    const start = open();
    const dressed = patch(start, { wardrobe: { ...me(start).wardrobe, unlocked: ids, equipped: 'chef_hat' } });
    let s = carrying(dressed);
    expect(me(s).wardrobe.wantedOutfitsThisShift).toEqual(['chef_hat']);
    expect(isAlarmActive(me(s))).toBe(true);
    for (const id of wearableDisguises(me(s))) {
      s = equip(s, id);
      expect(me(s).wardrobe.equipped).toBe(id);
      expect(me(s).wardrobe.wantedOutfitsThisShift).toContain(id);
      expect(isAlarmActive(me(s)), id).toBe(true);
    }
    // Time passing ends nothing, and an alarm that was for another outfit moves to this one.
    expect(isAlarmActive(me(act(s, { type: 'TICK_TIMER', deltaSeconds: 100 })))).toBe(true);
    const elsewhere = equip(act(dressed, { type: 'TRESPASS_ALARM', playerId }), 'default');
    expect(isAlarmActive(me(elsewhere))).toBe(false);
    expect(isAlarmActive(me(carrying(elsewhere)))).toBe(true);
  });
});

describe('a catch', () => {
  it('with the deed sends it back and seals the vault, and the alarm ends the usual way', () => {
    for (const passed of [true, false]) {
      const caught = begin(patch(crack(carrying()), { cashCents: 10_000 }));
      expect(caught.heist).toMatchObject({ deed: 'vault', dialsOpen: 0, sealed: true });
      expect(heldItem(caught, playerId)).toBeNull();
      expect(isAlarmActive(me(caught))).toBe(true);
      const before = me(caught).cashCents;
      const settled = resolve(caught, passed);
      expect(isAlarmActive(me(settled))).toBe(false);
      expect(me(settled).wardrobe.wantedOutfitsThisShift).toEqual([]);
      // The alarm's cut: everything on a fail, the usual fee on a pass.
      expect(me(settled).cashCents).toBe(passed ? before * 0.9 : 0);
      expect(vaultKeypadRefusal(settled, playerId)).toBe('Sealed until next shift');
      expect(dial(settled, 0)).toBe(settled);
      // Hands are free again and a clean outfit is clean.
      expect(me(withTool(settled, playerId, 'mop')).staff.heldTool).toBe('mop');
      const next = nextShift(clockOut(withTickets(settled, settled.quota)));
      expect(next.heist).toEqual(createHeistState());
      expect(isHeistOpen(next)).toBe(true);
    }
  });

  it('there forgives a keycard, which is still taken, but not a contraband tool', () => {
    const pending = (s: GameState) => me(s).penalty.pendingNextShift;
    const keyed = mark(withKey(open()));
    const inVault = begin(keyed, true);
    expect(inVault.heist.sealed).toBe(true);
    expect(pending(inVault)).toBe(false);
    expect(me(inVault).pockets.securityKeys).toEqual([]);
    for (const passed of [true, false]) expect(pending(resolve(inVault, passed))).toBe(false);
    // With the deed, wherever it happens.
    expect(pending(begin(carrying(withKey(open()))))).toBe(false);

    for (const tool of ['skimmer', 'wireClippers'] as ToolId[]) {
      const armed = begin(mark(withTool(withKey(open()), playerId, tool)), true);
      expect(pending(armed), tool).toBe(true);
      expect(me(armed).staff.heldTool).toBeNull();
    }
    // One already due stays due.
    const due = patch(keyed, { penalty: { pendingNextShift: true, activeThisShift: false } });
    expect(pending(begin(due, true))).toBe(true);
  });

  it('there is an ordinary one while the heist is not open (R11)', () => {
    for (const start of [shift(), withDeed(open(), { payments: 2 }), withDeed(open(), { owner: 'stolen' }),
      withDeed(open(), { payments: 4, owner: 'bought' })]) {
      const keyed = mark(withKey(start));
      const caught = begin(keyed, true);
      expect(caught.heist).toBe(keyed.heist);
      expect(me(caught).penalty.pendingNextShift).toBe(true);
      expect(catchBringsPenalty(keyed, me(keyed), true)).toBe(true);
    }
    const keyed = withKey(open());
    expect([catchBringsPenalty(keyed, me(keyed), true), catchBringsPenalty(keyed, me(keyed))]).toEqual([false, true]);
  });

  it('anywhere else without the deed is an ordinary one', () => {
    const two = mark(withKey(twoDials()));
    for (const inVault of [undefined, false]) {
      const caught = begin(two, inVault);
      expect(caught.heist).toBe(two.heist);
      expect(me(caught).penalty.pendingNextShift).toBe(true);
    }
    // Nobody is after a clean outfit, so nothing is sealed.
    const clean = open();
    expect(begin(clean, true)).toBe(clean);
  });
});

describe('the shift ending with the deed in hand', () => {
  it('sends it back and judges the quota as usual', () => {
    for (const end of [clockOut, timeUp]) {
      const short = end(withTickets(carrying(), 10));
      expect(short.phase).toBe('fired');
      const passed = end(withTickets(carrying(), 700));
      expect(passed.phase).toBe('report');
      expect(passed.tickets).toBe(Math.floor((700 - passed.quota) / 2));
      expect(passed.lastReport?.quotaWaived).toBeUndefined();
      for (const s of [short, passed]) {
        expect(s.heist.deed).toBe('vault');
        expect(s.deed.owner).toBeNull();
        expect(isAlarmActive(me(s))).toBe(false);
        expect(escape(s)).toBe(s);
      }
      expect(isHeistOpen(nextShift(passed))).toBe(true);
    }
  });
});

describe('HEIST_ESCAPE', () => {
  it('needs the deed in hand, a shift and no shakedown', () => {
    const cases: Record<string, GameState> = {
      'no deed': open(),
      'two dials': twoDials(),
      caught: begin(carrying()),
      'before the shift': { ...carrying(), phase: 'pre_shift' },
    };
    for (const [name, state] of Object.entries(cases)) expect(escape(state), name).toBe(state);
    const ready = carrying();
    expect(act(ready, { type: 'HEIST_ESCAPE', playerId: 'nobody' })).toBe(ready);
  });

  it('ends the shift as a pass with no quota taken, whatever the tickets', () => {
    for (const tickets of [0, 101, 5_000]) {
      const start = withTickets(patch(carrying(), {
        cashCents: 1_000,
        pockets: { ...me(open()).pockets, counterfeits: 301 },
        locker: { ...me(open()).locker, tickets: 900, cashCents: 4_000, counterfeits: 50 },
      }), tickets);
      const out = escape(start);
      expect(out.phase).toBe('report');
      expect(out.tickets).toBe(Math.floor(tickets / 2));
      expect(out.deed).toMatchObject({ payments: 3, owner: 'stolen' });
      expect(out.heist.deed).toBe('gone');
      expect(carriesDeed(out)).toBe(false);
      expect(me(out).pockets.counterfeits).toBe(150);
      expect(me(out).locker).toMatchObject({ tickets: 900, cashCents: 4_000, counterfeits: 50 });
      // Cash as at any shift end.
      expect(me(out).cashCents).toBe(me(clockOut(withTickets(start, 9_000))).cashCents);
      expect(out.lastReport).toMatchObject({
        quotaMet: true, quotaWaived: true, excessTickets: tickets, ticketsCarriedOver: Math.floor(tickets / 2),
        ticketsBeforeDeduction: tickets,
      });
      expect(out.lastReport?.hrNote).toContain(`Next shift base quota: ${(500).toLocaleString()} tickets.`);
      expect(escape(out)).toBe(out);
    }
  });

  it('takes the rest of a shift end with it: alarm, keycards and tools stored in the locker', () => {
    const start = withKey(carrying());
    const out = escape(patch(start, { locker: { ...me(start).locker, tool: 'mop' } }));
    expect(isAlarmActive(me(out))).toBe(false);
    expect(out.lastReport?.contraband).toEqual({ skimmerTaken: false, clippersTaken: false, keysTaken: 1, penaltyNextShift: false });
    expect(out.lastReport?.unreturnedTools).toEqual(['mop']);
    expect(me(out).nextShiftDeductionCents).toBe(100);
    expect(me(out).locker.tool).toBeNull();
    // A penalty from an earlier catch still comes.
    const due = patch(start, { penalty: { pendingNextShift: true, activeThisShift: false } });
    expect(me(nextShift(escape(due))).penalty.activeThisShift).toBe(true);
  });

  it('settles live bets as clocking out does, and counts the casino net once', () => {
    let s = withCash(open(), 10_000);
    s = act(s, { type: 'ROULETTE_PLACE_BET', playerId, betType: 'red', amountCents: 200 });
    s = act(s, { type: 'DICE_PLACE_BET', playerId, target: 'over_7', amountCents: 100 });
    s = act(s, { type: 'SCRATCH_BUY', playerId, tierId: 'employee_appreciation' });
    s = act(s, { type: 'MONTE_START', playerId, betCents: 100 });
    s = carrying(s);
    s = patch(s, { shiftStats: { ...me(s).shiftStats, casinoNetCents: 750 } });
    const out = escape(s);
    const usual = clockOut(withTickets(s, 9_000));
    expect(out.runTotals).toEqual(usual.runTotals);
    expect(out.runTotals.cashEarnedCents).toBeGreaterThan(s.runTotals.cashEarnedCents);
    const { cashCents, roulette, highLowDice, threeCardMonte, scratchOff, barBuffs } = me(usual);
    expect(me(out)).toMatchObject({ cashCents, roulette, highLowDice, threeCardMonte, scratchOff, barBuffs });
    expect(me(out).roulette.pendingBets).toEqual([]);
  });

  it('leads to the first quota, with every perk and a closed heist', () => {
    // A roll that brings no event that changes the quota.
    const next = nextShift(escape(crack(carrying())), () => 0.1);
    expect(next.shift).toBe(6);
    expect(next.deed).toEqual({ payments: 3, paidThisBreak: false, quotaStep: 1, owner: 'stolen' });
    expect(getCombinedEventModifiers(next.activeEvents).quotaMultiplier).toBe(1);
    expect(next.quota).toBe(500);
    for (const perk of ['free_games', 'job_pay', 'first_catch', 'owner'] as const) expect(hasPerk(next, perk)).toBe(true);
    expect(isHeistOpen(next)).toBe(false);
    expect(deedPaymentRefusal(withCash(next, 100_000), playerId)).toBe('The arcade is already yours');
    expect(vaultKeypadRefusal({ ...next, phase: 'shift' }, playerId)).toBe('The arcade is already yours');
    // It climbs again from there.
    const later = nextShift(clockOut(withTickets({ ...next, phase: 'shift' }, 9_000)));
    expect(later.deed.quotaStep).toBe(2);
  });
});
