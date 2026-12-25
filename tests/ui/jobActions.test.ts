import { describe, expect, it, vi } from 'vitest';
import { JobActions } from '../../src/jobActions';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState, JobType, ShiftJob, ToolId } from '../../src/sim/types';
import type { WiringPuzzle } from '../../src/ui/wiringPuzzle';
import { withTool } from '../sim/testHelpers';

type JobSpec = [JobType, number, Partial<ShiftJob>?];

function setup(specs: JobSpec[], tool: ToolId | null = null) {
  let state: GameState = dispatch(createInitialState(() => 0.5), {
    type: 'START_SHIFT',
    playerId: LOCAL_PLAYER_ID,
  });
  state = withTool(state, LOCAL_PLAYER_ID, tool);
  state = {
    ...state,
    jobs: {
      ...state.jobs,
      list: specs.map(([type, target, extra], i) => ({
        id: `job_${i}`, type, target, status: 'open' as const, progress: 0, ...extra,
      })),
    },
    cabinets: { ...state.cabinets, broken: state.cabinets.broken.map((_, i) => i === 2) },
  };
  const toasts: string[] = [];
  const actions: Action[] = [];
  const sound = { playCoinInsert: vi.fn(), playUiClick: vi.fn(), playLose: vi.fn() };
  const picked = new Set<string>();
  let puzzle: WiringPuzzle | null = null;
  let wiring: { finish: (solved: boolean) => void; forfeit: () => void } | null = null;
  const jobActions = new JobActions({
    getState: () => state,
    applyAction: (action) => {
      actions.push(action);
      state = dispatch(state, action);
      return state;
    },
    toast: (message) => toasts.push(message),
    sound,
    rng: () => 0,
    openWiring: (build, resolve) => {
      puzzle = build(() => {}) as WiringPuzzle;
      wiring = { finish: (solved) => resolve(solved, false), forfeit: () => resolve(false, true) };
    },
    pickGlass: (jobId, index) => {
      const key = `${jobId}:${index}`;
      if (picked.has(key)) return false;
      picked.add(key);
      return true;
    },
  });
  return {
    jobActions, toasts, actions, sound,
    get state() { return state; },
    set state(next) { state = next; },
    get wiring() { return wiring; },
    get puzzle() { return puzzle; },
    /** Swaps what is in hand: back on its spot, then `next` off its own. */
    hold(next: ToolId) {
      const current = state.players[LOCAL_PLAYER_ID].staff.heldTool;
      if (current) state = dispatch(state, { type: 'RETURN_TOOL', playerId: LOCAL_PLAYER_ID, tool: current });
      state = withTool(state, LOCAL_PLAYER_ID, next);
    },
    job: (i: number) => state.jobs.list[i],
  };
}

const ABANDONED = "Repair abandoned — the job's still yours.";

describe('JobActions', () => {
  it('a solved puzzle repairs the cabinet and pays 75¢', () => {
    const t = setup([['repair', 2], ['clean_spill', 0]]);
    const tickets = t.state.tickets;
    const cash = t.state.players[LOCAL_PLAYER_ID].cashCents;
    t.hold('toolkit');
    t.jobActions.openRepair(2);
    t.wiring!.finish(true);
    expect(t.job(0).status).toBe('done');
    expect(t.state.cabinets.broken[2]).toBe(false);
    expect(t.state.players[LOCAL_PLAYER_ID].cashCents).toBe(cash + 75);
    expect(t.state.tickets).toBe(tickets);
    expect(t.toasts).toEqual(['Repaired! +$0.75.']);
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(1);
  });

  it('shuffles the repair puzzle with the injected rng', () => {
    const t = setup([['repair', 2]]);
    t.jobActions.openRepair(2);
    expect(t.puzzle!.terminals).toEqual(['yellow', 'blue', 'red']);
  });

  it('a failed puzzle keeps the job open and says so; a forced close is silent', () => {
    const t = setup([['repair', 2]]);
    t.jobActions.openRepair(2);
    t.wiring!.finish(false);
    expect(t.toasts).toEqual([ABANDONED]);
    t.jobActions.openRepair(2);
    t.wiring!.forfeit();
    expect(t.toasts).toEqual([ABANDONED]);
    expect(t.job(0).status).toBe('open');
    expect(t.actions).toEqual([]);
  });

  it('collects the coin box into job cash and unjams the claw', () => {
    const t = setup([['collect_coins', 4], ['unjam_claw', 1]], 'toolkit');
    t.jobActions.complete('unjam', { kind: 'claw', claw: 1 });
    expect(t.job(1).status).toBe('done');
    expect(t.toasts).toEqual(['Unjammed! +$0.50.']);
    t.hold('cabinetKey');
    t.jobActions.complete('collect', { kind: 'cabinet', slot: 4 });
    expect(t.job(0).status).toBe('carrying');
    expect(t.toasts[1]).toBe('Collected $2.00 for the arcade — hand it to the manager.');
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(2);
  });

  it('hands carried coins to the manager once, then leaves E to the manager', () => {
    const t = setup([['collect_coins', 4], ['repair', 2]], 'cabinetKey');
    expect(t.jobActions.handInCoins()).toBe(false);
    t.jobActions.complete('collect', { kind: 'cabinet', slot: 4 });
    const cash = t.state.players[LOCAL_PLAYER_ID].cashCents;
    expect(t.jobActions.handInCoins()).toBe(true);
    expect(t.job(0).status).toBe('done');
    expect(t.state.players[LOCAL_PLAYER_ID].cashCents).toBe(cash + 50);
    expect(t.toasts[1]).toBe('Manager: "All accounted for." +$0.50.');
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(2);
    expect(t.jobActions.handInCoins()).toBe(false);
    expect(t.toasts).toHaveLength(2);
  });

  it('a job that is no longer legitimate is dropped silently', () => {
    const t = setup([['unjam_claw', 1, { status: 'failed' }], ['repair', 2, { status: 'done' }]]);
    t.jobActions.complete('unjam', { kind: 'claw', claw: 1 });
    t.jobActions.complete('repair', { kind: 'cabinet', slot: 2 });
    t.jobActions.complete('collect', { kind: 'cabinet', slot: 7 });
    expect(t.actions).toEqual([]);
    expect(t.toasts).toEqual([]);
  });

  it('cleans a spill after a 3 s hold on it, filling the ring', () => {
    const t = setup([['clean_spill', 4]], 'mop');
    t.jobActions.updateSpillHold(1.5, true, 'spill_4');
    expect(t.jobActions.holdProgress).toBeCloseTo(0.5);
    expect(t.job(0).status).toBe('open');
    t.jobActions.updateSpillHold(1.5, true, 'spill_4');
    expect(t.job(0).status).toBe('done');
    expect(t.toasts).toEqual(['Spill cleaned! +$0.50.']);
    expect(t.jobActions.holdProgress).toBe(0);
  });

  it('releasing, looking away or cancelling restarts the spill hold', () => {
    const t = setup([['clean_spill', 4]]);
    t.jobActions.updateSpillHold(2, true, 'spill_4');
    t.jobActions.updateSpillHold(0.1, false, 'spill_4');
    expect(t.jobActions.holdProgress).toBe(0);
    t.jobActions.updateSpillHold(2, true, 'spill_4');
    t.jobActions.updateSpillHold(0.1, true, null);
    t.jobActions.updateSpillHold(2, true, 'spill_4');
    t.jobActions.cancel();
    t.jobActions.updateSpillHold(2, true, 'spill_4');
    expect(t.job(0).status).toBe('open');
    expect(t.jobActions.holdProgress).toBe(0);
  });

  it('a spill hold without the Mop never fills', () => {
    const t = setup([['clean_spill', 4]], 'toolkit');
    t.jobActions.updateSpillHold(5, true, 'spill_4');
    expect(t.jobActions.holdProgress).toBe(0);
    expect(t.job(0).status).toBe('open');
    expect(t.actions).toEqual([]);
  });

  describe('work (the F key)', () => {
    it('repair opens the wiring puzzle; collect takes the box at once', () => {
      const t = setup([['repair', 2], ['collect_coins', 4]], 'toolkit');
      expect(t.jobActions.work({ kind: 'repair', slot: 2, jobId: 'job_0' })).toBe(false);
      expect(t.wiring).not.toBeNull();
      t.hold('cabinetKey');
      expect(t.jobActions.work({ kind: 'collect', slot: 4, jobId: 'job_1' })).toBe(false);
      expect(t.job(1).status).toBe('carrying');
      expect(t.toasts).toEqual(['Collected $2.00 for the arcade — hand it to the manager.']);
    });

    it('unjam and mop are holds the caller fills', () => {
      const t = setup([['unjam_claw', 1], ['clean_spill', 4]]);
      t.hold('toolkit');
      expect(t.jobActions.work({ kind: 'unjam', claw: 1, jobId: 'job_0' })).toBe(true);
      t.hold('mop');
      expect(t.jobActions.work({ kind: 'mop', spill: 4, jobId: 'job_1' })).toBe(true);
      expect(t.actions).toEqual([]);
      expect(t.toasts).toEqual([]);
    });

    it('a missing requirement toasts the reason and does nothing', () => {
      const t = setup([['repair', 2], ['clean_spill', 4], ['collect_coins', 4]], 'skimmer');
      expect(t.jobActions.work({ kind: 'mop', spill: 4, jobId: 'job_1' })).toBe(false);
      expect(t.jobActions.work({ kind: 'repair', slot: 2, jobId: 'job_0' })).toBe(false);
      expect(t.jobActions.work({ kind: 'collect', slot: 4, jobId: 'job_2' })).toBe(false);
      expect(t.toasts).toEqual(['Needs the Mop', 'Needs the Toolkit', 'Needs the Cabinet Key']);
      expect(t.sound.playLose).toHaveBeenCalledTimes(3);
      expect(t.wiring).toBeNull();
      expect(t.actions).toEqual([]);
    });

    it('does nothing outside a shift', () => {
      const t = setup([['repair', 2]]);
      t.state = { ...t.state, phase: 'pre_shift' };
      expect(t.jobActions.work({ kind: 'repair', slot: 2, jobId: 'job_0' })).toBe(false);
      expect(t.wiring).toBeNull();
    });
  });

  it('picks each glass once and returns three at the tray', () => {
    const t = setup([['collect_glasses', 2]]);
    expect(t.jobActions.interact('glass_2_1')).toBe(true);
    t.jobActions.interact('glass_2_1');
    expect(t.job(0).progress).toBe(1);
    t.jobActions.interact('glasses_return');
    expect(t.job(0).status).toBe('open');
    t.jobActions.interact('glass_2_0');
    t.jobActions.interact('glass_2_2');
    expect(t.job(0).progress).toBe(3);
    expect(t.sound.playUiClick).toHaveBeenCalledTimes(3);
    t.jobActions.interact('glasses_return');
    expect(t.job(0).status).toBe('done');
    expect(t.toasts).toEqual(['Glasses returned! +$0.50.']);
  });

  it('leaves a glass on its table while the hands are full', () => {
    const t = setup([['collect_glasses', 2]], 'mop');
    expect(t.jobActions.interact('glass_2_1')).toBe(true);
    expect(t.job(0).progress).toBe(0);
    expect(t.actions).toEqual([]);
    expect(t.sound.playUiClick).not.toHaveBeenCalled();
    // The prop was never taken, so it can be picked up once the Mop is back.
    t.hold('toolkit');
    t.state = dispatch(t.state, { type: 'RETURN_TOOL', playerId: LOCAL_PLAYER_ID, tool: 'toolkit' });
    t.jobActions.interact('glass_2_1');
    expect(t.job(0).progress).toBe(1);
  });

  it('does nothing for job props outside a shift', () => {
    const t = setup([['collect_glasses', 2, { progress: 3 }], ['clean_spill', 4], ['collect_glasses', 0]]);
    t.state = { ...t.state, phase: 'pre_shift' };
    expect(t.jobActions.interact('glass_0_0')).toBe(true);
    expect(t.jobActions.interact('glasses_return')).toBe(true);
    expect(t.jobActions.interact('spill_4')).toBe(true);
    t.jobActions.updateSpillHold(5, true, 'spill_4');
    expect(t.actions).toEqual([]);
  });

  it('leaves other interactables to the caller', () => {
    const t = setup([]);
    expect(t.jobActions.interact('cabinet_1')).toBe(false);
    expect(t.jobActions.interact('job_board')).toBe(false);
  });
});
