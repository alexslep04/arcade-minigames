import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LOCAL_PLAYER_ID,
  SAFE_PAYOUT_DOLLARS,
  SHAKEDOWN_ALARM_CUT_RATE,
  STOCKROOM_TICKETS,
  WING_HOLD_RANGE_M,
  WING_HOLD_SECONDS,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import {
  applyStaffWing,
  canEnterLockedRoom,
  createSecurityState,
  hasJobPass,
  isAlarmActive,
  JOB_PASSES,
  LOCKED_ROOMS,
  stockroomRefusal,
} from '../../src/sim/staffWing';
import type { Action, DisguiseId, GameState, JobType, PlayerState, ShiftJob } from '../../src/sim/types';
import { carriedDisguises, DISGUISE_CARRY_REFUSAL, DISGUISES } from '../../src/sim/wardrobe';

const playerId = LOCAL_PLAYER_ID;
const ALL_IDS = Object.keys(DISGUISES) as DisguiseId[];
const WALLETS = [{ id: 'wallet_1_0', cashCents: 500 }, { id: 'wallet_1_1', cashCents: 700 }];
const RAIDED = 'Prize cage already raided this shift';
const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

type WingAction = Parameters<typeof applyStaffWing>[1];

const me = (s: GameState): PlayerState => s.players[playerId];
const patch = (s: GameState, p: Partial<PlayerState>): GameState =>
  ({ ...s, players: { ...s.players, [playerId]: { ...me(s), ...p } } });
const shift = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });
const act = (s: GameState, action: Action, rng = () => 0.5) => dispatch(s, action, rng);
const wanted = (s: GameState) => me(s).wardrobe.wantedOutfitsThisShift;
const own = (s: GameState, ...ids: DisguiseId[]) =>
  patch(s, { wardrobe: { ...me(s).wardrobe, unlocked: ['default', ...ids] } });
const withKey = (s: GameState, keyShift: number) =>
  patch(s, { pockets: { ...me(s).pockets, securityKeys: [{ shift: keyShift }] } });
const withJobs = (s: GameState, ...list: [JobType, ShiftJob['status']][]): GameState => ({
  ...s,
  jobs: {
    ...s.jobs,
    list: list.map(([type, status], i) => ({ id: `job_${i}`, type, target: i, status, progress: 0 })),
  },
});

const crack = (s: GameState, witnessed?: boolean, rng?: () => number) =>
  act(s, { type: 'SAFE_CRACK', playerId, witnessed }, rng);
const drawer = (s: GameState, witnessed?: boolean) => act(s, { type: 'DESK_DRAWER_TAKE', playerId, witnessed });
const raid = (s: GameState, choice: 'tickets' | 'disguise', witnessed?: boolean, rng?: () => number) =>
  act(s, { type: 'STOCKROOM_TAKE', playerId, choice, witnessed }, rng);
const takeEvidence = (s: GameState, witnessed?: boolean) => act(s, { type: 'EVIDENCE_TAKE', playerId, witnessed });
const alarm = (s: GameState) => act(s, { type: 'TRESPASS_ALARM', playerId });
const equip = (s: GameState, disguiseId: DisguiseId) => act(s, { type: 'EQUIP_DISGUISE', playerId, disguiseId });
const begin = (s: GameState) =>
  act(act(s, { type: 'MARK_OUTFIT_WANTED', playerId }), { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
const resolve = (s: GameState, passed: boolean) => act(s, {
  type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex: 0, baseTickets: passed ? 1_000_000 : 0,
});
const nextShift = (s: GameState) =>
  act(act({ ...s, tickets: Math.max(s.tickets, s.quota) }, { type: 'CLOCK_OUT', playerId }), { type: 'NEXT_SHIFT' });

/** $10.00 with $4.00 of it stolen, 100 tickets with 30 stolen, two wallets, a Skimmer and a keycard. */
const loaded = (): GameState => {
  const s = { ...shift(), tickets: 100 };
  return patch(s, {
    cashCents: 1000,
    crime: { ...me(s).crime, stolenCashCents: 400, stolenTickets: 30 },
    pockets: { ...me(s).pockets, wallets: WALLETS, securityKeys: [{ shift: 1 }] },
    staff: { ...me(s).staff, heldTool: 'skimmer' },
  });
};
const FULL = { cashCents: 400, tickets: 30, wallets: WALLETS };
const EMPTY = { cashCents: 0, tickets: 0, wallets: [] };

/** Every action that gives something, each possible in `ready()`. */
const THEFTS: readonly WingAction[] = [
  { type: 'SAFE_CRACK', playerId },
  { type: 'DESK_DRAWER_TAKE', playerId },
  { type: 'STOCKROOM_TAKE', playerId, choice: 'tickets' },
  { type: 'STOCKROOM_TAKE', playerId, choice: 'disguise' },
  { type: 'EVIDENCE_TAKE', playerId },
];
const ready = (): GameState => {
  const s = shift();
  return { ...s, security: { ...s.security, evidence: FULL } };
};

describe('locked rooms', () => {
  const passes = { ...JOB_PASSES };
  afterEach(() => {
    for (const type of Object.keys(JOB_PASSES) as JobType[]) delete JOB_PASSES[type];
    Object.assign(JOB_PASSES, passes);
  });

  it('a guard\'s keycard valid this shift opens every locked room but the electrical one; an expired one opens none', () => {
    expect(LOCKED_ROOMS).toEqual(['security_room', 'manager_office', 'electrical_room', 'vault_lobby']);
    const start = { ...shift(), shift: 2 };
    for (const room of LOCKED_ROOMS) {
      expect(canEnterLockedRoom(start, playerId, room), room).toBe(false);
      expect(canEnterLockedRoom(withKey(start, 2), playerId, room), room).toBe(room !== 'electrical_room');
      expect(canEnterLockedRoom(withKey(start, 1), playerId, room), room).toBe(false);
      expect(canEnterLockedRoom(withKey(start, 2), 'nobody', room), room).toBe(false);
      // A keycard is no job pass: being seen in there is still trespass.
      expect(hasJobPass(withKey(start, 2), playerId, room), room).toBe(false);
    }
    // One in the locker opens nothing.
    const stored = act(withKey(start, 2), { type: 'LOCKER_STORE', playerId, item: { kind: 'key', shift: 2 } });
    expect(me(stored).locker.securityKeys).toHaveLength(1);
    expect(canEnterLockedRoom(stored, playerId, 'security_room')).toBe(false);
  });

  it('only the Restore Power job comes with a pass', () => {
    expect(JOB_PASSES).toEqual({ restore_power: 'electrical_room' });
  });

  it('a job pass opens only its room', () => {
    // Neither of these jobs has a pass of its own.
    expect([JOB_PASSES.clean_spill, JOB_PASSES.repair]).toEqual([undefined, undefined]);
    const open = withJobs(shift(), ['clean_spill', 'open'], ['repair', 'open']);
    for (const room of LOCKED_ROOMS) expect(hasJobPass(open, playerId, room), room).toBe(false);

    JOB_PASSES.repair = 'manager_office';
    const rooms = (s: GameState) => LOCKED_ROOMS.filter((room) => canEnterLockedRoom(s, playerId, room));
    expect(LOCKED_ROOMS.filter((room) => hasJobPass(open, playerId, room))).toEqual(['manager_office']);
    expect(rooms(open)).toEqual(['manager_office']);
    expect(rooms(withJobs(shift(), ['repair', 'done']))).toEqual([]);
    expect(rooms(withJobs(shift(), ['repair', 'done'], ['repair', 'open']))).toEqual(['manager_office']);
    expect(rooms(withJobs(shift(), ['clean_spill', 'open']))).toEqual([]);
    expect(hasJobPass(open, 'nobody', 'manager_office')).toBe(false);
  });
});

describe('wing payoffs', () => {
  it('config values', () => {
    expect(SAFE_PAYOUT_DOLLARS).toEqual([15, 40]);
    expect(STOCKROOM_TICKETS).toBe(150);
    expect([WING_HOLD_SECONDS, WING_HOLD_RANGE_M, SHAKEDOWN_ALARM_CUT_RATE]).toEqual([2, 1.2, 1]);
  });

  it('the safe pays once a shift with one draw, as stolen cash', () => {
    const start = patch(shift(), { cashCents: 1000, crime: { ...me(shift()).crime, stolenCashCents: 50 } });
    for (const [roll, cents] of [[0, 1500], [0.5, 2800], [0.9999, 4000]] as const) {
      const rng = vi.fn(() => roll);
      const next = crack(start, false, rng);
      expect(rng).toHaveBeenCalledTimes(1);
      expect(me(next).cashCents).toBe(1000 + cents);
      expect(me(next).crime.stolenCashCents).toBe(50 + cents);
      expect(next.security).toEqual({ ...start.security, safeCracked: true });
      expect(wanted(next)).toEqual([]);
      // The second try gives nothing and draws nothing.
      expect(crack(next, true, rng)).toBe(next);
      expect(rng).toHaveBeenCalledTimes(1);
    }
    expect(wanted(crack(start, true))).toEqual(['default']);
    const later = nextShift(crack(start));
    expect(later.security.safeCracked).toBe(false);
    expect(crack({ ...later, phase: 'shift' }).security.safeCracked).toBe(true);
  });

  it('the drawer gives one Override Card a shift; witnessed marks wanted', () => {
    const start = shift();
    const one = drawer(start);
    expect(me(one)).toEqual({ ...me(start), staff: { ...me(start).staff, overrideCards: 1 } });
    expect(one.security).toEqual({ ...start.security, drawerTaken: true });
    expect(drawer(one)).toBe(one);
    const seen = drawer(start, true);
    expect(me(seen).staff.overrideCards).toBe(1);
    expect(wanted(seen)).toEqual(['default']);
    const later: GameState = { ...nextShift(one), phase: 'shift' };
    expect(me(drawer(later)).staff.overrideCards).toBe(2);
  });

  it('the stockroom gives 150 stolen tickets or one locked disguise, once a shift', () => {
    const start = { ...own(shift(), 'trench_coat'), tickets: 20 };
    const rng = vi.fn(() => 0);
    const tickets = raid(start, 'tickets', false, rng);
    expect(rng).not.toHaveBeenCalled();
    expect(tickets.tickets).toBe(170);
    expect(me(tickets).crime.stolenTickets).toBe(150);
    // Loot is not earned.
    expect(tickets.totalTicketsEarned).toBe(start.totalTicketsEarned);
    expect(tickets.security).toEqual({ ...start.security, stockroomTaken: true });

    const locked = ALL_IDS.filter((id) => id !== 'default' && id !== 'trench_coat');
    locked.forEach((id, i) => {
      const pick = vi.fn(() => (i + 0.5) / locked.length);
      const next = raid(start, 'disguise', false, pick);
      expect(pick).toHaveBeenCalledTimes(1);
      expect(me(next).wardrobe.unlocked).toEqual(['default', 'trench_coat', id]);
      expect(carriedDisguises(me(next))).toEqual(['trench_coat', id]);
      expect(me(next).wardrobe.equipped).toBe('default');
      expect(next.tickets).toBe(20);
      expect(next.security.stockroomTaken).toBe(true);
    });

    for (const first of ['tickets', 'disguise'] as const) {
      const taken = raid(start, first, true);
      expect(wanted(taken), first).toEqual(['default']);
      expect(wanted(raid(start, first)), first).toEqual([]);
      for (const second of ['tickets', 'disguise'] as const) {
        expect(stockroomRefusal(taken, playerId, second)).toBe(RAIDED);
        expect(raid(taken, second), `${first} then ${second}`).toBe(taken);
      }
    }
  });

  it('a refused disguise does not spend the stockroom', () => {
    const rng = vi.fn(() => 0.5);
    const full = own(shift(), 'trench_coat', 'chef_hat');
    expect(stockroomRefusal(full, playerId, 'disguise')).toBe(DISGUISE_CARRY_REFUSAL);
    expect(stockroomRefusal(full, playerId, 'tickets')).toBeNull();
    expect(raid(full, 'disguise', true, rng)).toBe(full);
    expect(full.security.stockroomTaken).toBe(false);
    expect(raid(full, 'tickets').tickets).toBe(full.tickets + 150);

    // One in the locker makes room; it is still owned, so it is never the one drawn.
    const stored = act(full, {
      type: 'LOCKER_STORE', playerId, item: { kind: 'disguise', disguiseId: 'chef_hat' },
    });
    expect(stockroomRefusal(stored, playerId, 'disguise')).toBeNull();
    expect(new Set(me(raid(stored, 'disguise')).wardrobe.unlocked).size).toBe(4);

    const all = own(shift(), ...ALL_IDS.filter((id) => id !== 'default'));
    const none = patch(all, { locker: { ...me(all).locker, disguises: ALL_IDS.filter((id) => id !== 'default') } });
    expect(stockroomRefusal(none, playerId, 'disguise')).toBe('No new outfits in stock');
    expect(raid(none, 'disguise', true, rng)).toBe(none);
    expect(rng).not.toHaveBeenCalled();
    expect(raid(none, 'tickets').security.stockroomTaken).toBe(true);
  });

  it('nothing is taken outside the shift, during a shakedown or by an unknown player', () => {
    const start = ready();
    const actions: WingAction[] = [...THEFTS, { type: 'TRESPASS_ALARM', playerId }];
    for (const action of actions) {
      expect(act(start, action), action.type).not.toBe(start);
      for (const phase of ['pre_shift', 'report', 'fired'] as const) {
        const closed = { ...start, phase };
        expect(act(closed, action), `${action.type} in ${phase}`).toBe(closed);
      }
      const escorted = patch(start, { crime: { ...me(start).crime, shakedownActive: true } });
      expect(act(escorted, action), `${action.type} escorted`).toBe(escorted);
      expect(act(start, { ...action, playerId: 'nobody' }), action.type).toBe(start);
    }
  });
});

describe('the evidence locker', () => {
  it('the evidence locker holds loot only', () => {
    const start = loaded();
    expect(start.security.evidence).toEqual(EMPTY);
    const caught = begin(start);
    expect(caught.security.evidence).toEqual(FULL);
    expect(me(caught).cashCents).toBe(600);
    expect(caught.tickets).toBe(70);
    expect(me(caught).pockets).toMatchObject({ wallets: [], securityKeys: [] });
    expect(me(caught).staff.heldTool).toBeNull();

    for (const passed of [true, false]) {
      const settled = resolve(caught, passed);
      expect(me(settled).cashCents).toBe(passed ? 540 : 300);
      // The guard's cut goes in his own pocket.
      expect(settled.security.evidence).toEqual(FULL);
      const back = takeEvidence(settled);
      expect(me(back).cashCents).toBe(me(settled).cashCents + 400);
      expect(back.tickets).toBe(100);
      expect(me(back).crime).toMatchObject({ stolenCashCents: 400, stolenTickets: 30 });
      expect(me(back).pockets.wallets).toEqual(WALLETS);
      expect(me(back).pockets.securityKeys).toEqual([]);
      expect(me(back).staff.heldTool).toBeNull();
      expect(back.security.evidence).toEqual(EMPTY);
      expect(wanted(back)).toEqual([]);
      expect(takeEvidence(back)).toBe(back);
    }
  });

  it('nothing is duplicated or lost over two full round trips', () => {
    /** Everything the player and the locker hold between them. */
    const total = (s: GameState) => ({
      cash: me(s).cashCents + s.security.evidence.cashCents,
      tickets: s.tickets + s.security.evidence.tickets,
      wallets: [...me(s).pockets.wallets, ...s.security.evidence.wallets].map((w) => w.id).sort(),
    });
    let state = loaded();
    for (const passed of [false, true]) {
      const before = total(state);
      const caught = begin(state);
      expect(total(caught)).toEqual(before);
      expect(caught.security.evidence).toEqual(FULL);
      const settled = resolve(caught, passed);
      // Only the cut leaves, and it is a cut of what was left in hand.
      const cut = Math.floor(me(caught).cashCents * (passed ? 0.1 : 0.5));
      const after = { ...before, cash: before.cash - cut };
      expect(total(settled)).toEqual(after);
      state = takeEvidence(settled);
      expect(total(state)).toEqual(after);
      expect(state.security.evidence).toEqual(EMPTY);
      expect(me(state).crime).toMatchObject({ stolenCashCents: 400, stolenTickets: 30 });
    }
    expect(me(state).pockets.wallets).toEqual(WALLETS);
  });

  it('a second catch adds to what is already in there', () => {
    const first = resolve(begin(loaded()), true);
    const again = patch(crack(first, false, () => 0), {
      pockets: { ...me(first).pockets, wallets: [{ id: 'wallet_1_2', cashCents: 400 }] },
    });
    const caught = begin(raid(again, 'tickets'));
    expect(caught.security.evidence).toEqual({
      cashCents: 400 + 1500, tickets: 30 + 150, wallets: [...WALLETS, { id: 'wallet_1_2', cashCents: 400 }],
    });
    // Taking it back keeps the wallets found since.
    const found = { id: 'wallet_1_3', cashCents: 900 };
    const settled = resolve(caught, true);
    const back = takeEvidence(patch(settled, { pockets: { ...me(settled).pockets, wallets: [found] } }));
    expect(me(back).pockets.wallets).toEqual([found, ...caught.security.evidence.wallets]);
  });

  it('only what is still in hand goes in: spent loot is gone', () => {
    const start = loaded();
    const spent = { ...patch(start, { cashCents: 150 }), tickets: 10 };
    const caught = begin(spent);
    expect(caught.security.evidence).toEqual({ cashCents: 150, tickets: 10, wallets: WALLETS });
    expect(me(caught).cashCents).toBe(0);
    expect(caught.tickets).toBe(0);
    // Clean money alone puts nothing in.
    expect(begin(patch(shift(), { cashCents: 1000 })).security.evidence).toEqual(EMPTY);
  });

  it('evidence taken while seen marks wanted; empty evidence is refused; NEXT_SHIFT clears it', () => {
    const settled = resolve(begin(loaded()), true);
    expect(wanted(settled)).toEqual([]);
    expect(wanted(takeEvidence(settled, true))).toEqual(['default']);
    expect(takeEvidence(settled, true).security.evidence).toEqual(EMPTY);
    const start = shift();
    expect(takeEvidence(start, true)).toBe(start);
    // Any one kind of loot is enough.
    for (const part of [{ cashCents: 1 }, { tickets: 1 }, { wallets: [WALLETS[0]] }]) {
      const some = { ...start, security: { ...start.security, evidence: { ...EMPTY, ...part } } };
      expect(takeEvidence(some)).not.toBe(some);
    }
    const next = nextShift(settled);
    expect(next.shift).toBe(2);
    expect(next.security).toEqual(createSecurityState());
    expect(me(next).pockets.wallets).toEqual([]);
  });
});

describe('the trespass alarm', () => {
  it('the alarm follows the outfit and ends with the shakedown and the shift', () => {
    const start = patch(own(shift(), 'chef_hat'), { cashCents: 1000 });
    expect(me(start).crime.alarmOutfit).toBeNull();
    expect(isAlarmActive(me(start))).toBe(false);
    const raised = alarm(start);
    expect(wanted(raised)).toEqual(['default']);
    expect(me(raised).crime.alarmOutfit).toBe('default');
    expect(isAlarmActive(me(raised))).toBe(true);
    expect(alarm(raised)).toBe(raised);

    const clean = equip(raised, 'chef_hat');
    expect(isAlarmActive(me(clean))).toBe(false);
    expect(me(clean).crime.alarmOutfit).toBe('default');
    expect(isAlarmActive(me(equip(clean, 'default')))).toBe(true);
    // Seen again in the new outfit, the alarm is for that one.
    expect(me(alarm(clean)).crime.alarmOutfit).toBe('chef_hat');
    expect(wanted(alarm(clean))).toEqual(['default', 'chef_hat']);

    const passed = resolve(begin(raised), true);
    expect(me(passed).cashCents).toBe(900);
    expect(me(passed).crime.alarmOutfit).toBeNull();
    expect(wanted(passed)).toEqual([]);
    // Any resolve ends it, even one in another outfit.
    expect(me(resolve(begin(clean), false)).crime.alarmOutfit).toBeNull();

    // It ends with the shift, not only when the next one starts.
    const report = act({ ...raised, tickets: raised.quota }, { type: 'CLOCK_OUT', playerId });
    expect(report.phase).toBe('report');
    expect(me(report).cashCents).toBe(500); // an alarm alone costs nothing: half carries over
    expect(isAlarmActive(me(report))).toBe(false);
    expect(me(nextShift(raised)).crime.alarmOutfit).toBeNull();
    const fired = act({ ...raised, tickets: 0 }, { type: 'TICK_TIMER', deltaSeconds: 100_000 });
    expect(fired.phase).toBe('fired');
    expect(isAlarmActive(me(fired))).toBe(false);
    expect(me(act(raised, { type: 'START_RUN' })).crime.alarmOutfit).toBeNull();
  });

  it('a failed shakedown under the alarm takes all cash; without it, 50%', () => {
    const start = patch(own(shift(), 'chef_hat'), { cashCents: 1001 });
    const caught = begin(alarm(start));
    expect(isAlarmActive(me(caught))).toBe(true);
    expect(me(resolve(caught, false)).cashCents).toBe(0);
    expect(me(resolve(caught, true)).cashCents).toBe(901);
    expect(me(resolve(begin(start), false)).cashCents).toBe(501);
    // An alarm for the outfit left behind does not count.
    expect(me(resolve(begin(equip(alarm(start), 'chef_hat')), false)).cashCents).toBe(501);
    // Once settled, the next shakedown is an ordinary one.
    const later = patch(resolve(caught, true), { cashCents: 1000 });
    expect(me(resolve(begin(later), false)).cashCents).toBe(500);

    // The bell mid-shakedown is a fail, under the alarm as well.
    const bell = (s: GameState) => act({ ...s, tickets: s.quota }, { type: 'TICK_TIMER', deltaSeconds: 100_000 });
    expect(me(bell(caught)).cashCents).toBe(0);
    expect(me(bell(begin(start))).cashCents).toBe(250);
  });
});

it('no roll is added to createInitialState or NEXT_SHIFT', () => {
  /** The state `make` returns, and how many values it drew. */
  const counted = (make: (rng: () => number) => GameState) => {
    const source = seeded(1234);
    let draws = 0;
    const state = make(() => { draws += 1; return source(); });
    return { state, draws };
  };
  const first = counted((rng) => createInitialState(rng));
  expect(first.state.security).toEqual(createSecurityState());
  expect(createSecurityState()).toEqual({
    guardsLifted: [], safeCracked: false, drawerTaken: false, stockroomTaken: false, evidence: EMPTY,
  });
  const report: GameState = { ...first.state, phase: 'report' };
  const plain = counted((rng) => act(report, { type: 'NEXT_SHIFT' }, rng));
  // A raided wing changes neither the number of draws nor what they give.
  const raided: GameState = {
    ...report,
    security: {
      guardsLifted: ['guard_0'], safeCracked: true, drawerTaken: true, stockroomTaken: true, evidence: FULL,
    },
  };
  const after = counted((rng) => act(raided, { type: 'NEXT_SHIFT' }, rng));
  expect(after).toEqual(plain);
  // Counted at f4885b3, before this state existed.
  expect([first.draws, plain.draws]).toEqual([498, 188]);
});
