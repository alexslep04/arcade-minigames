import { describe, expect, it, vi } from 'vitest';
import { JobActions } from '../../src/jobActions';
import { deedPaymentRefusal, hasPerk, isHeistOpen, type DeedPerk } from '../../src/sim/arcadeDeed';
import {
  ALL_JOBS_BONUS_CENTS, DEED_FREE_GAMES, DEED_JOB_PAY_BONUS, DEED_PAYMENT_CENTS, DEED_PAYMENTS, JOB_REWARD_CENTS,
  LOCAL_PLAYER_ID,
} from '../../src/sim/config';
import {
  createInitialState, dispatch, freePlaySource, getEffectiveMachineCostCents, isNextArcadePlayFree,
} from '../../src/sim/engine';
import { jobRewardCents } from '../../src/sim/jobs';
import type { DeedState, EventId, GameState, PlayerState } from '../../src/sim/types';
import { jobCompletionToast, shakedownLeavesFollower } from '../../src/stealthFlow';
import { buildJobBoardView, jobBoardChanged } from '../../src/ui/jobBoardModel';
import { withCash, withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const PERKS: DeedPerk[] = ['free_games', 'job_pay', 'first_catch', 'owner'];
const me = (s: GameState): PlayerState => s.players[playerId];
const pay = (s: GameState) => dispatch(s, { type: 'DEED_PAY', playerId });
const start = (s: GameState) => dispatch(s, { type: 'START_SHIFT', playerId });
const withDeed = (s: GameState, deed: Partial<DeedState>): GameState => ({ ...s, deed: { ...s.deed, ...deed } });
const perksOf = (s: GameState) => PERKS.filter((perk) => hasPerk(s, perk));

function withLockerCash(s: GameState, cashCents: number): GameState {
  const player = me(s);
  return { ...s, players: { ...s.players, [playerId]: { ...player, locker: { ...player.locker, cashCents } } } };
}

/** Passes the shift that is about to start, and goes on to the break after it. */
function toNextBreak(s: GameState, rng = () => 0.5): GameState {
  const ended = dispatch({ ...start(s), tickets: s.quota }, { type: 'CLOCK_OUT', playerId });
  expect(ended.phase).toBe('report');
  return dispatch(ended, { type: 'NEXT_SHIFT' }, rng);
}

/** The break before shift `shift`, with `cash` carried and no events unless given. */
function breakBefore(shift: number, cash = DEED_PAYMENT_CENTS, activeEvents: EventId[] = []): GameState {
  let state = createInitialState(() => 0.5);
  while (state.shift < shift) state = toNextBreak(state);
  return withCash({ ...state, activeEvents }, cash);
}

/** A running first shift with `deed` and $10. */
const onShift = (deed: Partial<DeedState>, upgrades: Partial<GameState['upgrades']> = {}): GameState => {
  const state = start(withCash(createInitialState(() => 0.5), 1000));
  return withDeed({ ...state, upgrades: { ...state.upgrades, ...upgrades } }, deed);
};

describe('DEED_PAY', () => {
  it('costs $1,000 in four payments', () => {
    expect([DEED_PAYMENT_CENTS, DEED_PAYMENTS, DEED_FREE_GAMES, DEED_JOB_PAY_BONUS]).toEqual([25_000, 4, 3, 0.25]);
  });

  it('takes $250 from pockets first, then the locker', () => {
    const state = withLockerCash(breakBefore(2, 10_000), 20_000);
    const paid = pay(state);
    expect(me(paid).cashCents).toBe(0);
    expect(me(paid).locker.cashCents).toBe(5_000);
    expect(paid.deed).toEqual({ payments: 1, paidThisBreak: true, quotaStep: 1, owner: null });

    const rich = pay(withLockerCash(breakBefore(2, 30_050), 20_000));
    expect(me(rich).cashCents).toBe(5_050);
    expect(me(rich).locker.cashCents).toBe(20_000);
  });

  it('allows one payment a break and none in a shift, short of cash, or once owned', () => {
    const refused = (s: GameState, reason: string) => {
      expect(deedPaymentRefusal(s, playerId)).toBe(reason);
      expect(pay(s)).toBe(s);
    };
    const ready = breakBefore(2, 200_000);
    expect(deedPaymentRefusal(ready, playerId)).toBeNull();

    refused(pay(ready), 'One payment between shifts');
    // The next break takes the next payment.
    const later = withCash(toNextBreak(pay(ready)), 200_000);
    expect(later.deed.paidThisBreak).toBe(false);
    expect(pay(later).deed.payments).toBe(2);

    for (const phase of ['shift', 'report', 'fired'] as const) refused({ ...ready, phase }, 'Only between shifts');
    refused(withLockerCash(withCash(ready, 20_000), 4_999), 'Not enough cash');
    refused(withDeed(ready, { payments: 4, owner: 'bought' }), 'The arcade is already yours');
    refused(withDeed(ready, { payments: 3, owner: 'stolen' }), 'The arcade is already yours');

    expect(deedPaymentRefusal(ready, 'nobody')).not.toBeNull();
    expect(dispatch(ready, { type: 'DEED_PAY', playerId: 'nobody' })).toBe(ready);
  });

  it('sends the coming quota back to 500, event multiplier included, and it climbs again', () => {
    const third = breakBefore(3);
    expect([third.shift, third.quota]).toEqual([3, 1150]);
    let state = pay(third);
    expect([state.quota, state.deed.quotaStep]).toEqual([500, 1]);

    const quotas: number[] = [];
    for (let i = 0; i < 3; i++) {
      state = toNextBreak(state, () => 0); // an event with no quota change
      quotas.push(state.quota);
    }
    expect(quotas).toEqual([750, 1150, 1700]);
    expect(state.shift).toBe(6);

    expect(pay(breakBefore(3, DEED_PAYMENT_CENTS, ['corporate_greed'])).quota).toBe(600);

    // NEXT_SHIFT itself rolls Corporate Greed here: 750 becomes 900, and paying makes it 600.
    const greedy = Array.from({ length: 200 }, (_, i) => toNextBreak(createInitialState(() => 0.5), () => i / 200))
      .find((s) => s.activeEvents.includes('corporate_greed'))!;
    expect(greedy.quota).toBe(900);
    expect(pay(withCash(greedy, DEED_PAYMENT_CENTS)).quota).toBe(600);
  });

  it('gives the same quota and state whether an upgrade is bought before or after paying', () => {
    const state = { ...breakBefore(3, DEED_PAYMENT_CENTS, ['corporate_greed']), tickets: 5_000 };
    const buy = (s: GameState) => dispatch(s, { type: 'BUY_UPGRADE', playerId, upgradeId: 'ticket_printer' });
    expect(buy(pay(state))).toEqual(pay(buy(state)));
    expect(pay(buy(state)).upgrades.ticket_printer).toBe(1);
  });

  it("the report's next quota is the step's, not the shift number's", () => {
    const paid = pay(breakBefore(4));
    const { hrNote, shift } = dispatch({ ...start(paid), tickets: 500 }, { type: 'CLOCK_OUT', playerId }).lastReport!;
    expect(shift).toBe(4);
    expect(hrNote).toContain('Next shift base quota: 750 tickets.');
  });

  it('leaves the shift number, events and prices alone', () => {
    const state = breakBefore(5, DEED_PAYMENT_CENTS, ['inflation', 'corporate_greed']);
    const rng = vi.fn(() => 0.5);
    const paid = dispatch(state, { type: 'DEED_PAY', playerId }, rng);
    expect(rng).not.toHaveBeenCalled();
    expect({ ...paid, players: state.players, deed: state.deed, quota: state.quota }).toEqual(state);
    // Without the perk's free game, which would hide the price.
    expect(getEffectiveMachineCostCents(withDeed(paid, { payments: 0 }), 'snake'))
      .toBe(getEffectiveMachineCostCents(state, 'snake'));
    // The next shift is number 6, with a sixth shift's events.
    const usual = toNextBreak(state);
    const reset = toNextBreak(paid);
    expect([reset.shift, reset.activeEvents]).toEqual([6, usual.activeEvents]);
  });

  it('the fourth payment makes the player the owner with every perk', () => {
    let state = breakBefore(2);
    expect(perksOf(state)).toEqual([]);
    const seen: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      if (i > 0) state = toNextBreak(state);
      state = pay(withCash(state, DEED_PAYMENT_CENTS));
      seen.push([state.deed.payments, state.deed.owner, perksOf(state).length, isHeistOpen(state)]);
    }
    expect(seen).toEqual([[1, null, 1, false], [2, null, 2, false], [3, null, 3, true], [4, 'bought', 4, false]]);
    expect(perksOf(withDeed(createInitialState(), { payments: 2 }))).toEqual(['free_games', 'job_pay']);
    // A thief owns it with three payments, and has every perk too.
    const stolen = withDeed(state, { payments: 3, owner: 'stolen' });
    expect(perksOf(stolen)).toEqual(PERKS);
    expect(isHeistOpen(stolen)).toBe(false);
  });

  it('missing quota after winning still ends the run, and a new run owns nothing', () => {
    const won = pay(withDeed(breakBefore(4), { payments: 3 }));
    expect([won.deed.owner, won.quota]).toEqual(['bought', 500]);
    const next = toNextBreak(won, () => 0);
    expect([next.quota, next.deed.owner]).toEqual([750, 'bought']);
    const lost = dispatch({ ...start(next), tickets: next.quota - 1 }, { type: 'CLOCK_OUT', playerId });
    expect(lost.phase).toBe('fired');
    const fresh = dispatch(lost, { type: 'START_RUN' }, () => 0.5);
    expect(fresh.deed).toEqual({ payments: 0, paidThisBreak: false, quotaStep: 1, owner: null });
    expect([fresh.quota, perksOf(fresh).length]).toEqual([500, 0]);
  });
});

describe('the free games perk', () => {
  const play = (s: GameState) => dispatch(s, { type: 'PAY_MACHINE_ENTRY', playerId, machineId: 'snake' });
  const cancel = (s: GameState) => dispatch(s, { type: 'CANCEL_MACHINE_ENTRY', playerId });
  const finish = (s: GameState) =>
    dispatch(s, { type: 'RECORD_ARCADE_RESULT', playerId, machineId: 'snake', baseTickets: 1 }, () => 0.99);

  it('first three games free: the fourth costs, a cancelled one is given back', () => {
    let state = onShift({ payments: 1 });
    for (let i = 0; i < DEED_FREE_GAMES; i++) {
      expect(freePlaySource(state, 'snake')).toBe('deed');
      expect(getEffectiveMachineCostCents(state, 'snake')).toBe(0);
      const backedOut = cancel(play(state));
      expect(backedOut).toEqual(state);
      state = finish(play(backedOut));
    }
    expect(me(state).cashCents).toBe(1000);
    expect(me(state).shiftStats.freePlaysTriggered).toBe(3);
    expect(isNextArcadePlayFree(state, 'snake')).toBe(false);
    const cost = getEffectiveMachineCostCents(state, 'snake');
    expect(cost).toBe(100);
    const fourth = play(state);
    expect(me(fourth).cashCents).toBe(1000 - cost);
    // Backing out of the paid fourth game gives the money back, not a free game.
    expect(getEffectiveMachineCostCents(cancel(fourth), 'snake')).toBe(cost);
  });

  it('works with no cash at all, comes back each shift, and needs the first payment', () => {
    const broke = withCash(onShift({ payments: 1 }), 0);
    expect(me(play(broke)).activeMachine?.wasFree).toBe(true);
    const unpaid = withCash(onShift({}), 0);
    expect(play(unpaid)).toBe(unpaid);

    const used = { ...onShift({ payments: 1 }), teamArcadePlaysThisShift: 9, tickets: 500 };
    const next = dispatch(dispatch(used, { type: 'CLOCK_OUT', playerId }), { type: 'NEXT_SHIFT' }, () => 0.5);
    expect(freePlaySource({ ...next, activeEvents: [] }, 'snake')).toBe('deed');
  });

  it('leaves the Loyalty Card and Free Samples as they are, after the three too', () => {
    const loyal = { ...onShift({ payments: 1 }, { loyalty_card: 1 }), teamArcadePlaysThisRun: 4 };
    expect(freePlaySource(loyal, 'snake')).toBe('loyalty_card');
    expect(freePlaySource({ ...loyal, teamArcadePlaysThisShift: 3 }, 'snake')).toBe('loyalty_card');
    expect(freePlaySource({ ...loyal, teamArcadePlaysThisRun: 5, teamArcadePlaysThisShift: 3 }, 'snake')).toBeNull();
    const samples: GameState = { ...onShift({ payments: 1 }), activeEvents: ['free_samples'], teamArcadePlaysThisShift: 3 };
    expect(freePlaySource(samples, 'snake')).toBe('free_samples');
    // A cabinet already played this shift is no free sample, but may still be one of the three.
    const again = { ...samples, teamMachinePlaysThisShift: { ...samples.teamMachinePlaysThisShift, snake: 1 } };
    expect(freePlaySource(again, 'snake')).toBeNull();
    expect(freePlaySource({ ...again, teamArcadePlaysThisShift: 2 }, 'snake')).toBe('deed');
  });
});

describe('the job pay perk', () => {
  it.each([
    [0, 1, 300, 400],
    [0, 2, 375, 500],
    [1, 2, 435, 580],
    [5, 2, 675, 900],
  ] as const)('job pay adds up with Overtime Pay on the board, the payment and the toast (level %i, %i paid)', (level, payments, spill, repair) => {
    const base = onShift({ payments }, { deep_pockets: level });
    const board: GameState = {
      ...withCash(base, 0),
      jobs: {
        ...base.jobs,
        list: (['clean_spill', 'repair', 'unjam_claw'] as const)
          .map((type, i) => ({ id: `job_${i}`, type, target: 0, status: 'open' as const, progress: 0 })),
      },
    };
    expect([jobRewardCents(board, 'clean_spill'), jobRewardCents(board, 'repair')]).toEqual([spill, repair]);
    const { jobs } = buildJobBoardView(board);
    expect(jobs[0].label).toContain(`— $${(spill / 100).toFixed(2)}`);
    expect(jobs[1].label).toContain(`— $${(repair / 100).toFixed(2)}`);
    const cleaned = dispatch(withTool(board, playerId, 'mop'), { type: 'JOB_COMPLETE', playerId, jobId: 'job_0' });
    expect(me(cleaned).cashCents).toBe(spill);

    let state = withTool(board, playerId, 'toolkit');
    const toast = vi.fn();
    let solve: (solved: boolean) => void = () => {};
    const actions = new JobActions({
      getState: () => state,
      applyAction: (action) => (state = dispatch(state, action)),
      toast,
      sound: { playCoinInsert: vi.fn(), playUiClick: vi.fn(), playLose: vi.fn() },
      rng: () => 0,
      playerPosition: () => ({ x: 0, z: 0 }),
      openWiring: (_build, resolve) => { solve = (solved) => resolve(solved, false); },
      pickGlass: () => false,
    });
    actions.openRepair(0);
    solve(true);
    expect(me(state).cashCents).toBe(repair);
    expect(toast).toHaveBeenCalledWith(jobCompletionToast(board.jobs.list[1], repair), expect.anything());
  });

  it('leaves the board bonus unchanged', () => {
    const base = onShift({ payments: 2 });
    const last: GameState = {
      ...withCash(base, 0),
      jobs: { ...base.jobs, list: [{ id: 'job_0', type: 'clean_spill', target: 0, status: 'open', progress: 0 }] },
    };
    const done = dispatch(withTool(last, playerId, 'mop'), { type: 'JOB_COMPLETE', playerId, jobId: 'job_0' });
    expect(me(done).cashCents).toBe(JOB_REWARD_CENTS.clean_spill * 1.25 + ALL_JOBS_BONUS_CENTS);
  });

  it('redraws the wall board when the second payment raises the pay', () => {
    const shown = withDeed(breakBefore(2), { payments: 1 });
    const paid = pay(shown);
    expect(buildJobBoardView(paid)).not.toEqual(buildJobBoardView(shown));
    expect(jobBoardChanged(shown, paid)).toBe(true);
  });
});

describe('the first catch perk', () => {
  /** A catch from start to finish. */
  const caught = (s: GameState): GameState => {
    const wanted = dispatch(s, { type: 'MARK_OUTFIT_WANTED', playerId });
    const held = dispatch(wanted, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(held).crime.shakedownActive).toBe(true);
    return dispatch(held, {
      type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex: 0, baseTickets: 0, forfeited: true,
    });
  };

  it('only the first catch of a shift goes without a follower', () => {
    const first = caught(onShift({ payments: 3 }));
    expect(shakedownLeavesFollower(first, playerId, false)).toBe(false);
    const second = caught(first);
    expect(shakedownLeavesFollower(second, playerId, false)).toBe(true);
    expect(shakedownLeavesFollower(second, playerId, true)).toBe(false);

    // The next shift forgives its first catch again.
    const ended = dispatch({ ...second, tickets: second.quota }, { type: 'CLOCK_OUT', playerId });
    const next = start(dispatch(ended, { type: 'NEXT_SHIFT' }, () => 0.5));
    expect(shakedownLeavesFollower(caught(next), playerId, false)).toBe(false);
  });

  it('needs the third payment or an owner', () => {
    expect(shakedownLeavesFollower(caught(onShift({ payments: 2 })), playerId, false)).toBe(true);
    expect(shakedownLeavesFollower(caught(onShift({ payments: 3, owner: 'stolen' })), playerId, false)).toBe(false);
  });

  it('contraband on the first catch still brings the guard for the whole next shift', () => {
    const base = onShift({ payments: 3 });
    const { pockets } = me(base);
    const keyed: GameState = {
      ...base,
      players: { [playerId]: { ...me(base), pockets: { ...pockets, securityKeys: [{ shift: 1 }] } } },
    };
    const after = caught(keyed);
    expect(shakedownLeavesFollower(after, playerId, false)).toBe(false);
    const ended = dispatch({ ...after, tickets: after.quota }, { type: 'CLOCK_OUT', playerId });
    expect(me(dispatch(ended, { type: 'NEXT_SHIFT' }, () => 0.5)).penalty.activeThisShift).toBe(true);
  });
});
