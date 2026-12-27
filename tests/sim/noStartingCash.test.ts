import { describe, expect, it, vi } from 'vitest';
import { JobActions } from '../../src/jobActions';
import {
  ALL_JOBS_BONUS_CENTS,
  EVENTS,
  HR_PRODUCTIVITY_REMARKS,
  JOB_REWARD_CENTS,
  LOCAL_PLAYER_ID,
  MANAGER_QUIPS,
  UPGRADES,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { jobRewardCents } from '../../src/sim/jobs';
import type { GameState, JobType, PlayerState } from '../../src/sim/types';
import { collectionsToast, jobCompletionToast } from '../../src/stealthFlow';
import { buildInventoryView } from '../../src/ui/inventoryModel';
import { buildJobBoardView } from '../../src/ui/jobBoardModel';
import { ARCADE_HEADLINES } from '../../src/world/tvContent';
import { withCash, withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const me = (s: GameState): PlayerState => s.players[playerId];
const nextShift = (s: GameState) => dispatch(s, { type: 'NEXT_SHIFT' }, () => 0.5);

/** A new run on its first shift, with only these jobs posted. */
function shift(types: JobType[] = ['clean_spill', 'repair'], overtime = 0): GameState {
  const state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId });
  return {
    ...state,
    upgrades: { ...state.upgrades, deep_pockets: overtime },
    jobs: {
      ...state.jobs,
      list: types.map((type, i) => ({ id: `job_${i}`, type, target: 0, status: 'open' as const, progress: 0 })),
    },
  };
}

/** A passed shift's report with `cashCents` carried and `loan` owed. */
function reportWith(cashCents: number, loan: Partial<PlayerState['loan']> = {}): GameState {
  const state = createInitialState(() => 0.5);
  const player = { ...me(state), cashCents, loan: { ...me(state).loan, ...loan } };
  return { ...state, phase: 'report', players: { ...state.players, [playerId]: player } };
}

describe('a run starts with no cash', () => {
  it('a new run has $0, and so does a restart after a rich one', () => {
    expect(me(createInitialState()).cashCents).toBe(0);
    const rich = withCash(createInitialState(() => 0.5), 500_000);
    expect(me(dispatch(rich, { type: 'START_RUN' }, () => 0.5)).cashCents).toBe(0);
  });

  it('no shift adds cash, at any Overtime Pay level', () => {
    for (const cashCents of [0, 250, 4000]) {
      for (const deep_pockets of [0, 5]) {
        const report = reportWith(cashCents);
        const next = nextShift({ ...report, upgrades: { ...report.upgrades, deep_pockets } });
        expect(me(next).cashCents, `${cashCents} at level ${deep_pockets}`).toBe(cashCents);
      }
    }
  });

  it('at $0 the paid games refuse, and one finished job pays for a spin', () => {
    const broke = shift();
    const play = (s: GameState) => dispatch(s, { type: 'PAY_MACHINE_ENTRY', playerId, machineId: 'snake' });
    const spin = (s: GameState) => dispatch(s, { type: 'SLOTS_SPIN', playerId, amountCents: 50 }, () => 0.5);
    expect(play(broke)).toBe(broke);
    expect(spin(broke)).toBe(broke);

    const paid = dispatch(withTool(broke, playerId, 'mop'), { type: 'JOB_COMPLETE', playerId, jobId: 'job_0' });
    expect(me(paid).cashCents).toBe(300);
    expect(me(spin(paid)).shiftStats.slotsSpins).toBe(1);
  });
});

describe('Overtime Pay', () => {
  it.each([
    [0, 300, 400],
    [1, 360, 480],
    [5, 600, 800],
  ])('at level %i jobs pay %i¢ and %i¢, and the board, inventory, toast and cash agree', (level, spill, repair) => {
    const base = shift(['clean_spill', 'repair', 'unjam_claw'], level);
    for (const [index, type, tool, cents] of [[0, 'clean_spill', 'mop', spill], [1, 'repair', 'toolkit', repair]] as const) {
      expect(jobRewardCents(base, type)).toBe(cents);
      const price = `$${(cents / 100).toFixed(2)}`;
      expect(buildJobBoardView(base).jobs[index].label).toContain(`— ${price}`);
      const inventory = buildInventoryView(base, playerId, { insideRestroom: false, pursued: false });
      expect(JSON.stringify(inventory)).toContain(buildJobBoardView(base).jobs[index].label);
      const done = dispatch(withTool(base, playerId, tool), { type: 'JOB_COMPLETE', playerId, jobId: `job_${index}` });
      expect(me(done).cashCents).toBe(cents);
    }

    // The toast the player sees, from the job flow itself.
    let state = withTool(base, playerId, 'toolkit');
    const toast = vi.fn();
    let finish: (solved: boolean) => void = () => {};
    const actions = new JobActions({
      getState: () => state,
      applyAction: (action) => (state = dispatch(state, action)),
      toast,
      sound: { playCoinInsert: vi.fn(), playUiClick: vi.fn(), playLose: vi.fn() },
      rng: () => 0,
      playerPosition: () => ({ x: 0, z: 0 }),
      openWiring: (_build, resolve) => { finish = (solved) => resolve(solved, false); },
      pickGlass: () => false,
    });
    actions.openRepair(0);
    finish(true);
    expect(me(state).cashCents).toBe(repair);
    expect(toast).toHaveBeenCalledWith(jobCompletionToast(base.jobs.list[1], repair), expect.anything());
  });

  it('leaves the bonus for finishing the board unchanged', () => {
    const last = withTool(shift(['clean_spill'], 5), playerId, 'mop');
    const done = dispatch(last, { type: 'JOB_COMPLETE', playerId, jobId: 'job_0' });
    expect(me(done).cashCents).toBe(2 * JOB_REWARD_CENTS.clean_spill + ALL_JOBS_BONUS_CENTS);
  });

  it('keeps its id, levels and costs', () => {
    expect(UPGRADES.deep_pockets).toEqual({
      id: 'deep_pockets',
      name: 'Overtime Pay',
      maxLevel: 5,
      costs: [450, 1100, 2400, 5000, 10000],
      jobPayBonusPerLevel: 0.2,
      description: '+20% job pay per level.',
    });
  });
});

describe("Frank's collections", () => {
  const overdue = { debtCents: 1000, overdueShifts: 1 };

  it('takes half the carried cash, floored to $0.50, and says so', () => {
    const next = nextShift(reportWith(1250, overdue));
    expect(me(next).cashCents).toBe(650);
    expect(me(next).loan).toMatchObject({ debtCents: 900, overdueShifts: 2, lastGarnishedCents: 600 });
    expect(collectionsToast(me(next).loan))
      .toBe("Frank's Collections: -$6.00 garnished from your cash, locker included! (Remaining debt: $9.00)");
  });

  it('comes before the missing-tool deduction, and never takes more than the debt', () => {
    const report = reportWith(1000, overdue);
    const fined = { ...report, players: { [playerId]: { ...me(report), nextShiftDeductionCents: 100 } } };
    expect(me(nextShift(fined)).cashCents).toBe(400);
    expect(me(nextShift(reportWith(10_000, overdue))).cashCents).toBe(8500);
  });

  it('with $0 carried: nothing taken, no toast, interest still added', () => {
    const next = nextShift(reportWith(0, overdue));
    expect(me(next).cashCents).toBe(0);
    expect(me(next).loan).toMatchObject({ debtCents: 1500, overdueShifts: 2, lastGarnishedCents: 0 });
    expect(collectionsToast(me(next).loan)).toBeNull();
  });
});

it('no quip, remark, upgrade, event or TV headline promises daily cash', () => {
  const texts = [
    ...Object.values(MANAGER_QUIPS).flat(),
    ...HR_PRODUCTIVITY_REMARKS,
    ...Object.values(UPGRADES).map((u) => `${u.name} ${u.description}`),
    ...Object.values(EVENTS).map((e) => e.paAnnouncement),
    ...ARCADE_HEADLINES,
  ];
  for (const text of texts) expect(text).not.toMatch(/starting cash|budget|merit raise|operating (money|funds)/i);
});
