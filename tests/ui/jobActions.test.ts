import { describe, expect, it, vi } from 'vitest';
import { JobActions } from '../../src/jobActions';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState, JobType, ShiftJob, ToolId } from '../../src/sim/types';
import type { WiringPuzzle } from '../../src/ui/wiringPuzzle';
import { withTools } from '../sim/testHelpers';

type JobSpec = [JobType, number, Partial<ShiftJob>?];

function setup(specs: JobSpec[], tools: ToolId[] = ['cabinetKey', 'toolkit', 'mop']) {
  let state: GameState = dispatch(createInitialState(() => 0.5), {
    type: 'START_SHIFT',
    playerId: LOCAL_PLAYER_ID,
  });
  state = withTools(state, LOCAL_PLAYER_ID, tools);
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
  const sound = { playTicketPayout: vi.fn(), playUiClick: vi.fn(), playLose: vi.fn() };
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
    job: (i: number) => state.jobs.list[i],
  };
}

const ABANDONED = "Repair abandoned — the job's still yours.";

describe('JobActions', () => {
  it('a solved puzzle repairs the cabinet and pays 60', () => {
    const t = setup([['repair', 2], ['clean_spill', 0]]);
    const tickets = t.state.tickets;
    t.jobActions.openRepair(2);
    t.wiring!.finish(true);
    expect(t.job(0).status).toBe('done');
    expect(t.state.cabinets.broken[2]).toBe(false);
    expect(t.state.tickets).toBe(tickets + 60);
    expect(t.toasts).toEqual(['Repaired! +60 Tickets.']);
    expect(t.sound.playTicketPayout).toHaveBeenCalledTimes(1);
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
    const t = setup([['collect_coins', 4], ['unjam_claw', 1]]);
    t.jobActions.complete('collect', { kind: 'cabinet', slot: 4 });
    expect(t.job(0).status).toBe('carrying');
    expect(t.toasts).toEqual(['Collected $2.00 — deliver it at the Job Board.']);
    t.jobActions.complete('unjam', { kind: 'claw', claw: 1 });
    expect(t.job(1).status).toBe('done');
    expect(t.toasts[1]).toBe('Unjammed! +40 Tickets.');
    expect(t.sound.playTicketPayout).toHaveBeenCalledTimes(2);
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
    const t = setup([['clean_spill', 4]]);
    t.jobActions.updateSpillHold(1.5, true, 'spill_4');
    expect(t.jobActions.holdProgress).toBeCloseTo(0.5);
    expect(t.job(0).status).toBe('open');
    t.jobActions.updateSpillHold(1.5, true, 'spill_4');
    expect(t.job(0).status).toBe('done');
    expect(t.toasts).toEqual(['Spill cleaned! +30 Tickets.']);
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
    const t = setup([['clean_spill', 4]], ['cabinetKey', 'toolkit']);
    t.jobActions.updateSpillHold(5, true, 'spill_4');
    expect(t.jobActions.holdProgress).toBe(0);
    expect(t.job(0).status).toBe('open');
    expect(t.actions).toEqual([]);
  });

  describe('work (the F key)', () => {
    it('repair opens the wiring puzzle; collect takes the box at once', () => {
      const t = setup([['repair', 2], ['collect_coins', 4]]);
      expect(t.jobActions.work({ kind: 'repair', slot: 2, jobId: 'job_0' })).toBe(false);
      expect(t.wiring).not.toBeNull();
      expect(t.jobActions.work({ kind: 'collect', slot: 4, jobId: 'job_1' })).toBe(false);
      expect(t.job(1).status).toBe('carrying');
      expect(t.toasts).toEqual(['Collected $2.00 — deliver it at the Job Board.']);
    });

    it('unjam and mop are holds the caller fills', () => {
      const t = setup([['unjam_claw', 1], ['clean_spill', 4]]);
      expect(t.jobActions.work({ kind: 'unjam', claw: 1, jobId: 'job_0' })).toBe(true);
      expect(t.jobActions.work({ kind: 'mop', spill: 4, jobId: 'job_1' })).toBe(true);
      expect(t.actions).toEqual([]);
      expect(t.toasts).toEqual([]);
    });

    it('a missing requirement toasts the reason and does nothing', () => {
      const t = setup([['repair', 2], ['clean_spill', 4], ['collect_coins', 4]], ['toolkit']);
      expect(t.jobActions.work({ kind: 'mop', spill: 4, jobId: 'job_1' })).toBe(false);
      expect(t.jobActions.work({ kind: 'repair', slot: 2, jobId: 'job_0' })).toBe(false);
      expect(t.jobActions.work({ kind: 'collect', slot: 4, jobId: 'job_2' })).toBe(false);
      expect(t.toasts).toEqual(['Needs the Mop', 'Needs the Cabinet Key', 'Needs the Cabinet Key']);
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
    expect(t.toasts).toEqual(['Glasses returned! +35 Tickets.']);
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
