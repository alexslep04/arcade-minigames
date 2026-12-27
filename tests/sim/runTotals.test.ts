import { describe, expect, it } from 'vitest';
import {
  ALL_JOBS_BONUS_CENTS, DEED_PAYMENT_CENTS, JOB_REWARD_CENTS, KEY_PRICE_VALID_CENTS, LOAN_SHARK_CONFIG,
  LOCAL_PLAYER_ID, PLUSHIE_PRICE_CENTS, RADIO_PRICE_CENTS,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { RESTORE_POWER_JOB_ID, restorePowerJob } from '../../src/sim/jobs';
import { shiftsWorked } from '../../src/sim/runTotals';
import type { Action, GameState, JobType, PlayerState } from '../../src/sim/types';
import { withCash, withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const act = (s: GameState, action: Action, rng: () => number = () => 0.5) => dispatch(s, action, rng);
const me = (s: GameState) => s.players[playerId];
const edit = (s: GameState, change: Partial<PlayerState>): GameState =>
  ({ ...s, players: { ...s.players, [playerId]: { ...me(s), ...change } } });
const fresh = () => createInitialState(() => 0.5);
const start = (s: GameState) => act(s, { type: 'START_SHIFT', playerId });
const shift = (cashCents = 0) => withCash(start(fresh()), cashCents);
const earned = (s: GameState) => s.runTotals.cashEarnedCents;
const withNet = (s: GameState, casinoNetCents: number) => edit(s, { shiftStats: { ...me(s).shiftStats, casinoNetCents } });
const passing = (s: GameState): GameState => ({ ...s, tickets: s.quota });
const clockOut = (s: GameState) => act(s, { type: 'CLOCK_OUT', playerId });
const runOut = (s: GameState) => act(s, { type: 'TICK_TIMER', deltaSeconds: s.timeRemainingSeconds });
const wanted = (s: GameState) => act(s, { type: 'MARK_OUTFIT_WANTED', playerId });
const caught = (s: GameState) => act(wanted(s), { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
const released = (s: GameState) =>
  act(s, { type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex: 0, baseTickets: 0, forfeited: true });

/** The board with `type` first and nothing else left but `others`. */
const withBoard = (s: GameState, type: JobType, others: 'open' | 'done'): GameState => ({
  ...s,
  jobs: {
    ...s.jobs,
    list: [type, 'clean_spill', 'clean_spill', 'clean_spill'].map((t, i) => ({
      id: `job_${i}`, type: t as JobType, target: i, status: i === 0 ? 'open' : others, progress: 0,
    })),
  },
});

/** What an action brought in, in the pocket and in the run's total. */
function gain(before: GameState, action: Action, rng?: () => number) {
  const after = act(before, action, rng);
  expect(after).not.toBe(before);
  return { after, pocket: me(after).cashCents - me(before).cashCents, counted: earned(after) - earned(before) };
}

describe('cash earned', () => {
  it('starts at nothing, as do jobs done and times caught', () => {
    expect(fresh().runTotals).toEqual({ cashEarnedCents: 0, jobsDone: 0, timesCaught: 0 });
  });

  it('counts a job, and the board bonus with the last one', () => {
    const complete: Action = { type: 'JOB_COMPLETE', playerId, jobId: 'job_0' };
    const mop = withTool(shift(), playerId, 'mop');
    const job = gain(withBoard(mop, 'clean_spill', 'open'), complete);
    expect([job.pocket, job.counted]).toEqual([JOB_REWARD_CENTS.clean_spill, JOB_REWARD_CENTS.clean_spill]);
    const last = gain(withBoard(mop, 'clean_spill', 'done'), complete);
    const both = JOB_REWARD_CENTS.clean_spill + ALL_JOBS_BONUS_CENTS;
    expect([last.pocket, last.counted]).toEqual([both, both]);
  });

  it('counts a cash find', () => {
    const s: GameState = {
      ...shift(), scavenge: { spots: [{ spot: 0, find: { kind: 'cash', cents: 175 }, found: false }] },
    };
    const found = gain(s, { type: 'SEARCH_SPOT', playerId, spot: 0 });
    expect([found.pocket, found.counted]).toEqual([175, 175]);
  });

  it('counts what Dez pays, each thing once', () => {
    const base = shift();
    const s = edit(base, {
      pockets: {
        ...me(base).pockets, plushies: 1, radios: 1,
        securityKeys: [{ shift: base.shift }], wallets: [{ id: 'w', cashCents: 5000 }],
      },
    });
    const sales = [
      [{ kind: 'plushie' }, PLUSHIE_PRICE_CENTS],
      [{ kind: 'radio' }, RADIO_PRICE_CENTS],
      [{ kind: 'key', shift: base.shift }, KEY_PRICE_VALID_CENTS],
      // His price, not what is inside.
      [{ kind: 'wallet', walletId: 'w' }, base.fence.walletPriceCents],
    ] as const;
    for (const [item, price] of sales) {
      const sold = gain(s, { type: 'FENCE_SELL', playerId, item, guardSees: false });
      expect([item.kind, sold.pocket, sold.counted]).toEqual([item.kind, price, price]);
    }
  });

  it('counts a wallet when it is emptied, not when it is found, and not when it is returned', () => {
    const s: GameState = {
      ...shift(),
      scavenge: { spots: [{ spot: 0, find: { kind: 'wallet', walletId: 'w', cashCents: 900 }, found: false }] },
    };
    const found = act(s, { type: 'SEARCH_SPOT', playerId, spot: 0 });
    expect(earned(found)).toBe(0);
    const emptied = gain(found, { type: 'EMPTY_WALLET', playerId, walletId: 'w' });
    expect([emptied.pocket, emptied.counted]).toEqual([900, 900]);
    expect(earned(act(found, { type: 'RETURN_WALLET', playerId, walletId: 'w' }))).toBe(0);
  });

  it('counts every theft as it is made', () => {
    const base = shift();
    const skimming: GameState = {
      ...withTool(base, playerId, 'skimmer'),
      cabinets: { ...base.cabinets, coinBoxCents: base.cabinets.coinBoxCents.map(() => 325) },
    };
    const thefts: [GameState, Action][] = [
      [base, { type: 'PICKPOCKET_RESOLVE', playerId, npcId: 'customer_0', area: 'casino', percent: 50 }],
      [base, { type: 'PICKPOCKET_GUARD', playerId, guardId: 'guard_0', loot: 'cash' }],
      [base, { type: 'SAFE_CRACK', playerId }],
      [skimming, { type: 'CABINET_TAMPER', playerId, slotIndex: 0, tamper: 'skim' }],
    ];
    for (const [before, action] of thefts) {
      const theft = gain(before, action);
      expect(theft.pocket, action.type).toBeGreaterThan(0);
      expect(theft.counted, action.type).toBe(theft.pocket);
    }
  });

  it('counts no theft of tickets or things', () => {
    const s = shift();
    for (const action of [
      { type: 'PICKPOCKET_RESOLVE', playerId, npcId: 'customer_0', area: 'arcade', percent: 50 },
      { type: 'PICKPOCKET_GUARD', playerId, guardId: 'guard_0', loot: 'radio' },
      { type: 'STOCKROOM_TAKE', playerId, choice: 'tickets' },
      { type: 'DESK_DRAWER_TAKE', playerId },
    ] satisfies Action[]) {
      expect(gain(s, action).counted, action.type).toBe(0);
    }
  });

  it('counts stolen cash once: a catch takes none of it off, and taking it back out of evidence adds none', () => {
    const robbed = act(shift(), { type: 'SAFE_CRACK', playerId });
    const total = earned(robbed);
    const free = released(caught(robbed));
    expect(me(free).cashCents).toBe(0);
    expect(earned(free)).toBe(total);
    const back = gain(free, { type: 'EVIDENCE_TAKE', playerId });
    expect([back.pocket, back.counted]).toEqual([total, 0]);
  });

  it('never counts a loan, or cash moved to and from the locker', () => {
    let s = act(shift(1000), { type: 'LOAN_BORROW', playerId, principalCents: LOAN_SHARK_CONFIG.loanPresetsCents[0] });
    expect(me(s).cashCents).toBeGreaterThan(1000);
    s = act(s, { type: 'LOCKER_STORE', playerId, item: { kind: 'cash', cents: 1000 } });
    expect(me(s).locker.cashCents).toBe(1000);
    s = act(s, { type: 'LOCKER_TAKE', playerId, item: { kind: 'cash', cents: 1000 } });
    expect(me(s).locker.cashCents).toBe(0);
    expect(earned(s)).toBe(0);
  });

  it('never counts a refund: a game left at its start, Spare Change, or chips taken back', () => {
    const paid = act(shift(5000), { type: 'PAY_MACHINE_ENTRY', playerId, machineId: 'snake' });
    expect(gain(paid, { type: 'CANCEL_MACHINE_ENTRY', playerId }).counted).toBe(0);
    const lucky: GameState = { ...paid, upgrades: { ...paid.upgrades, spare_change: 1 } };
    const refund = gain(lucky, { type: 'RECORD_ARCADE_RESULT', playerId, machineId: 'snake', baseTickets: 10 }, () => 0);
    expect(refund.pocket).toBeGreaterThan(0);
    expect(refund.counted).toBe(0);
    const chips = act(shift(5000), { type: 'ROULETTE_PLACE_BET', playerId, betType: 'red', amountCents: 500 });
    const back = gain(chips, { type: 'ROULETTE_CLEAR_BETS', playerId });
    expect([back.pocket, back.counted]).toEqual([500, 0]);
    // Left on the felt when the shift ends, they go back uncounted too.
    expect([earned(clockOut(chips)), earned(runOut(chips))]).toEqual([0, 0]);
  });
});

describe("the casino's part of cash earned", () => {
  it('is the shift net above zero, once, whichever way the shift ends', () => {
    for (const end of [clockOut, runOut]) {
      const won = withNet(shift(), 1250);
      expect(earned(won)).toBe(0);
      const [pass, fired] = [end(passing(won)), end(won)];
      expect([pass.phase, earned(pass)]).toEqual(['report', 1250]);
      expect([fired.phase, earned(fired)]).toEqual(['fired', 1250]);
      const next = act(pass, { type: 'NEXT_SHIFT' });
      expect(earned(next)).toBe(1250);
      // The next shift counts only its own.
      expect(earned(end(passing(start(next))))).toBe(1250);
      expect(earned(end(passing(withNet(start(next), 300))))).toBe(1550);
    }
  });

  it('takes nothing off after a losing shift', () => {
    const s: GameState = { ...shift(), runTotals: { cashEarnedCents: 800, jobsDone: 0, timesCaught: 0 } };
    for (const end of [clockOut, runOut]) expect(earned(end(withNet(s, -5000)))).toBe(800);
  });

  it('includes a bet settled by the shift ending: a bought scratch ticket pays its prize', () => {
    const bought = act(shift(5000), { type: 'SCRATCH_BUY', playerId, tierId: 'tax_refund' });
    const { ticketCostCents } = me(bought).scratchOff;
    expect(ticketCostCents).toBeGreaterThan(0);
    const winning = edit(bought, { scratchOff: { ...me(bought).scratchOff, payoutCents: ticketCostCents + 800 } });
    for (const end of [clockOut, runOut]) expect(earned(end(winning))).toBe(800);
  });
});

describe('jobs done', () => {
  const complete: Action = { type: 'JOB_COMPLETE', playerId, jobId: 'job_0' };

  it('adds up over boards and shifts', () => {
    const mop = withTool(shift(), playerId, 'mop');
    let s = act(withBoard(mop, 'clean_spill', 'done'), complete);
    expect(s.runTotals.jobsDone).toBe(1);
    expect(act(s, complete)).toBe(s);
    s = act(s, { type: 'JOBS_REFRESH', playerId, busyTargets: [] });
    s = act(withBoard(s, 'clean_spill', 'open'), complete);
    expect(s.runTotals.jobsDone).toBe(2);
    s = start(act(clockOut(passing(s)), { type: 'NEXT_SHIFT' }));
    s = act(withBoard(withTool(s, playerId, 'mop'), 'clean_spill', 'open'), complete);
    expect(s.runTotals.jobsDone).toBe(3);
  });

  it('leaves out restoring the power, as the shift report does, but counts its pay', () => {
    const base = withTool(shift(), playerId, 'repairKit');
    const s: GameState = {
      ...base,
      power: { ...base.power, outage: true },
      jobs: { ...base.jobs, list: [...base.jobs.list, restorePowerJob()] },
    };
    const restored = gain(s, { type: 'JOB_COMPLETE', playerId, jobId: RESTORE_POWER_JOB_ID });
    expect(restored.after.runTotals.jobsDone).toBe(0);
    expect(restored.counted).toBe(JOB_REWARD_CENTS.restore_power);
  });
});

describe('times caught', () => {
  it('counts each catch, over shifts, and not one that never began', () => {
    const s = shift();
    expect(act(s, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId })).toBe(s);
    const once = caught(s);
    expect(once.runTotals.timesCaught).toBe(1);
    expect(caught(once).runTotals.timesCaught).toBe(1);
    const twice = caught(released(once));
    expect(twice.runTotals.timesCaught).toBe(2);
    const next = start(act(clockOut(passing(released(twice))), { type: 'NEXT_SHIFT' }));
    expect(caught(next).runTotals.timesCaught).toBe(3);
  });
});

describe('shifts worked', () => {
  it('is the shifts started, before, during and after each', () => {
    let s = fresh();
    expect(shiftsWorked(s)).toBe(0);
    for (const n of [1, 2, 3]) {
      s = start(s);
      expect(shiftsWorked(s)).toBe(n);
      expect(shiftsWorked(clockOut(s))).toBe(n);
      s = clockOut(passing(s));
      expect(shiftsWorked(s)).toBe(n);
      s = act(s, { type: 'NEXT_SHIFT' });
      expect(shiftsWorked(s)).toBe(n);
    }
  });

  it('is four right after paying four times, once in each break', () => {
    let s = fresh();
    for (let i = 0; i < 4; i++) {
      s = act(clockOut(passing(start(s))), { type: 'NEXT_SHIFT' });
      s = act(withCash(s, DEED_PAYMENT_CENTS), { type: 'DEED_PAY', playerId });
    }
    expect([s.deed.owner, s.phase, shiftsWorked(s)]).toEqual(['bought', 'pre_shift', 4]);
    // Paying is no earning.
    expect(earned(s)).toBe(0);
  });
});

it('a new run starts every total again', () => {
  const s = caught(act(shift(), { type: 'SAFE_CRACK', playerId }));
  expect(earned(s)).toBeGreaterThan(0);
  const again = act(s, { type: 'START_RUN' });
  expect([again.runTotals, shiftsWorked(again)]).toEqual([fresh().runTotals, 0]);
});
