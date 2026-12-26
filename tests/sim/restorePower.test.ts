import { describe, expect, it } from 'vitest';
import {
  ALL_JOBS_BONUS_CENTS,
  JOB_REWARD_CENTS,
  LOCAL_PLAYER_ID,
  TOTAL_ARCADE_CABINET_SLOTS as SLOTS,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { missingRequirement, TOOL_IDS } from '../../src/sim/equipment';
import {
  countedJobs,
  EXTRA_JOB_TYPES,
  generateShiftJobs,
  isExtraJob,
  JOB_TYPES,
  jobsDoneCount,
  jobTargetCount,
  openJobCount,
  RESTORE_POWER_JOB_ID,
  restorePowerJob,
} from '../../src/sim/jobs';
import { canEnterLockedRoom, hasJobPass, LOCKED_ROOMS } from '../../src/sim/staffWing';
import type { Action, GameState, JobType, PlayerState, ToolId } from '../../src/sim/types';
import { withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const RESTORE = { playerId, jobId: 'restore_power' };
const FOUR: [JobType, number][] = [
  ['clean_spill', 0], ['clean_spill', 1], ['clean_spill', 2], ['clean_spill', 3],
];

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const noDraw = () => { throw new Error('rng called'); };
const act = (s: GameState, action: Action) => dispatch(s, action, noDraw);
const me = (s: GameState): PlayerState => s.players[playerId];
const cash = (s: GameState) => me(s).cashCents;
const holding = (s: GameState, heldTool: ToolId | null): GameState =>
  ({ ...s, players: { ...s.players, [playerId]: { ...me(s), staff: { ...me(s).staff, heldTool } } } });

/** Mid-shift with four spills to mop and the power cut by the player, clippers in hand. */
function dark(): GameState {
  const base = createInitialState(() => 0.5);
  const list = FOUR.map(([type, target], i) =>
    ({ id: `job_${i}`, type, target, status: 'open' as const, progress: 0 }));
  const lit: GameState = { ...base, phase: 'shift', jobs: { ...base.jobs, list } };
  return act(withTool(lit, playerId, 'wireClippers'), { type: 'POWER_CUT', playerId });
}

const restoreJob = (s: GameState) => s.jobs.list.find((j) => j.type === 'restore_power');
const restore = (s: GameState) => act(holding(s, 'repairKit'), { type: 'JOB_COMPLETE', ...RESTORE });
const mop = (s: GameState, count: number): GameState => FOUR.slice(0, count).reduce(
  (state, _, i) => act(state, { type: 'JOB_COMPLETE', playerId, jobId: `job_${i}` }), holding(s, 'mop'));

describe('the Restore Power job', () => {
  it('the power cut posts the job with no draw, and the pool never draws it', () => {
    const cut = dark();
    expect(cut.jobs.list.slice(0, 4).map((j) => j.id)).toEqual(['job_0', 'job_1', 'job_2', 'job_3']);
    expect(cut.jobs.list.slice(4)).toEqual([
      { id: 'restore_power', type: 'restore_power', target: 0, status: 'open', progress: 0 },
    ]);
    expect(restoreJob(cut)).toEqual(restorePowerJob());
    // A refused second cut posts nothing.
    expect(act(cut, { type: 'POWER_CUT', playerId })).toBe(cut);

    expect(RESTORE_POWER_JOB_ID).toBe('restore_power');
    expect(EXTRA_JOB_TYPES).toEqual(['restore_power']);
    expect(jobTargetCount('restore_power', SLOTS)).toBe(1);
    expect(JOB_TYPES).toHaveLength(10);
    expect(JOB_TYPES).not.toContain('restore_power');
    for (let seed = 1; seed <= 2000; seed++) {
      const jobs = generateShiftJobs(seeded(seed * 7919), SLOTS, []);
      expect(jobs.some(isExtraJob), `seed ${seed}`).toBe(false);
    }
  });

  it('a camera cut posts no job', () => {
    const base: GameState = { ...createInitialState(() => 0.5), phase: 'shift' };
    const cut = act(withTool(base, playerId, 'wireClippers'), { type: 'CAMERA_CUT', playerId });
    expect(cut.power.camerasDown).toBe(true);
    expect(cut.jobs).toBe(base.jobs);
  });

  it('restoring needs the Electrical Kit and turns the power on at once, paying 50¢', () => {
    const cut = dark();
    for (const tool of [null, ...TOOL_IDS.filter((id) => id !== 'repairKit')]) {
      const state = holding(cut, tool);
      expect(missingRequirement(me(state).staff, 'restore')).toBe('Needs the Electrical Kit');
      expect(act(state, { type: 'JOB_COMPLETE', ...RESTORE }), `${tool}`).toBe(state);
    }
    const ready = holding(cut, 'repairKit');
    expect(missingRequirement(me(ready).staff, 'restore')).toBeNull();
    const done = act(ready, { type: 'JOB_COMPLETE', ...RESTORE });
    expect(restoreJob(done)?.status).toBe('done');
    expect(done.power).toEqual({ ...cut.power, outage: false });
    expect(JOB_REWARD_CENTS.restore_power).toBe(50);
    expect(cash(done)).toBe(cash(cut) + 50);
    // Once only, and the worker who comes after changes nothing.
    expect(act(done, { type: 'JOB_COMPLETE', ...RESTORE })).toBe(done);
    expect(act(done, { type: 'POWER_RESTORED' })).toBe(done);
  });

  it('no other job action finishes or moves it', () => {
    const cut = dark();
    for (const state of [cut, holding(cut, null), holding(cut, 'repairKit')]) {
      for (const type of ['JOB_PICK_GLASS', 'JOB_TAKE_ITEM', 'JOB_DELIVER_ITEM'] as const) {
        expect(act(state, { type, ...RESTORE }), type).toBe(state);
      }
    }
    const ready = holding(cut, 'repairKit');
    const shaken: GameState = {
      ...ready, players: { [playerId]: { ...me(ready), crime: { ...me(ready).crime, shakedownActive: true } } },
    };
    for (const refused of [shaken, { ...ready, phase: 'report' as const }]) {
      expect(act(refused, { type: 'JOB_COMPLETE', ...RESTORE })).toBe(refused);
    }
  });

  it('the saboteur may take it', () => {
    // Caught on camera cutting, and wanted for it: the job is still theirs to take.
    const seen = act(dark(), { type: 'CAMERA_CUT', playerId, witnessed: true });
    expect(me(seen).wardrobe.wantedOutfitsThisShift).toEqual(['default']);
    const done = restore(seen);
    expect(done.power.outage).toBe(false);
    expect(cash(done)).toBe(cash(seen) + 50);
  });

  it('the Restore Power job never counts toward the four or the bonus', () => {
    const cut = dark();
    expect(countedJobs(cut.jobs).map((j) => j.id)).toEqual(['job_0', 'job_1', 'job_2', 'job_3']);
    expect([openJobCount(cut), jobsDoneCount(cut)]).toEqual([4, 0]);

    // Four done with the restore still open: the bonus pays then, and only then.
    const four = mop(cut, 4);
    expect(four.jobs.bonusAwarded).toBe(true);
    expect(cash(four)).toBe(cash(cut) + 200 + ALL_JOBS_BONUS_CENTS);
    expect([openJobCount(four), jobsDoneCount(four)]).toEqual([0, 4]);
    const all = restore(four);
    expect(cash(all)).toBe(cash(four) + 50);
    expect(me(all).staff.overrideCards).toBe(me(four).staff.overrideCards);
    expect(jobsDoneCount(all)).toBe(4);

    // Three done and the restore: no bonus until the fourth.
    const three = restore(mop(cut, 3));
    expect(three.jobs.bonusAwarded).toBe(false);
    expect(cash(three)).toBe(cash(cut) + 200);
    expect([openJobCount(three), jobsDoneCount(three)]).toEqual([1, 3]);
    const last = act(holding(three, 'mop'), { type: 'JOB_COMPLETE', playerId, jobId: 'job_3' });
    expect(last.jobs.bonusAwarded).toBe(true);
    expect(cash(last)).toBe(cash(three) + 50 + ALL_JOBS_BONUS_CENTS);
  });

  it("a worker's repair, before or after the fourth job, neither pays nor holds back the bonus", () => {
    const cut = dark();
    const fourth = (s: GameState) => act(holding(s, 'mop'), { type: 'JOB_COMPLETE', playerId, jobId: 'job_3' });
    const cards = me(cut).staff.overrideCards;
    const before = act(mop(cut, 3), { type: 'POWER_RESTORED' });
    expect([before.jobs.bonusAwarded, cash(before)]).toEqual([false, cash(cut) + 150]);
    const four = mop(cut, 4);
    for (const [name, all] of [['before', fourth(before)], ['after', act(four, { type: 'POWER_RESTORED' })]] as const) {
      expect(all.jobs.bonusAwarded, name).toBe(true);
      expect(cash(all), name).toBe(cash(cut) + 200 + ALL_JOBS_BONUS_CENTS);
      expect(me(all).staff.overrideCards, name).toBe(cards + 1);
      expect(all.jobs.list, name).toHaveLength(4);
    }
  });

  it('the job is an electrical room pass while open, and only for that room', () => {
    const passes = (s: GameState) => LOCKED_ROOMS.filter((room) => hasJobPass(s, playerId, room));
    const open = (s: GameState) => LOCKED_ROOMS.filter((room) => canEnterLockedRoom(s, playerId, room));
    const cut = dark();
    expect(passes(cut)).toEqual(['electrical_room']);
    expect(open(cut)).toEqual(['electrical_room']);
    for (const over of [restore(cut), act(cut, { type: 'POWER_RESTORED' })]) {
      expect(passes(over)).toEqual([]);
      expect(open(over)).toEqual([]);
    }
  });

  it('a worker\'s repair removes the job and pays nothing', () => {
    const cut = dark();
    const fixed = act(cut, { type: 'POWER_RESTORED' });
    expect(restoreJob(fixed)).toBeUndefined();
    expect(fixed.jobs.list).toEqual(cut.jobs.list.slice(0, 4));
    expect(cash(fixed)).toBe(cash(cut));
    const late = holding(fixed, 'repairKit');
    expect(act(late, { type: 'JOB_COMPLETE', ...RESTORE })).toBe(late);
    // Repairing the cameras leaves it posted.
    const both = act(cut, { type: 'CAMERA_CUT', playerId });
    expect(act(both, { type: 'CAMERAS_RESTORED' }).jobs).toBe(both.jobs);
  });

  it('a Restore Power job open at the bell costs nothing and is gone next shift', () => {
    const bell = (s: GameState) => dispatch(
      { ...s, tickets: s.quota }, { type: 'TICK_TIMER', deltaSeconds: s.timeRemainingSeconds }, () => 0.5);
    const cut = dark();
    const ended = bell(cut);
    expect(ended.phase).toBe('report');
    expect(cash(ended)).toBe(cash(bell(act(cut, { type: 'POWER_RESTORED' }))));
    const next = dispatch(ended, { type: 'NEXT_SHIFT' }, () => 0.5);
    expect(next.jobs.list).toHaveLength(4);
    expect(restoreJob(next)).toBeUndefined();
  });
});
