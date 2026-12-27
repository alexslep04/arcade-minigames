import { describe, expect, it, vi } from 'vitest';
import { JOB_REWARD_CENTS, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { restorePowerJob } from '../../src/sim/jobs';
import type { GameState, ShiftJob } from '../../src/sim/types';
import { jobBoardFaceLines } from '../../src/ui/jobBoardFaceModel';
import { JobBoardModal } from '../../src/ui/jobBoardModal';
import { buildJobBoardView, describeJob as describeJobPaying, jobBoardChanged, jobNames, type JobNames } from '../../src/ui/jobBoardModel';
import { createContainer } from './mockDom';

const job = (type: ShiftJob['type'], target: number, extra: Partial<ShiftJob> = {}): ShiftJob =>
  ({ id: 'job_0', type, target, status: 'open', progress: 0, ...extra });

/** A job's line at its base pay. */
const describeJob = (j: ShiftJob, names: JobNames) => describeJobPaying(j, names, JOB_REWARD_CENTS[j.type]);

function boardState(): GameState {
  const state = createInitialState(() => 0.5);
  state.machineSlotAssignment[7] = 'snake';
  state.machineSlotAssignment[12] = 'pong_blitz';
  state.jobs.list = [
    job('repair', 7, { id: 'job_0', status: 'done' }),
    job('clean_spill', 3, { id: 'job_1', status: 'done' }),
    job('unjam_claw', 1, { id: 'job_2' }),
    job('collect_glasses', 0, { id: 'job_3', progress: 2 }),
  ];
  return state;
}

/** The same board during an outage, or after the player's own restore. */
function outageBoard(status: ShiftJob['status'] = 'open'): GameState {
  const state = boardState();
  state.jobs.list.push({ ...restorePowerJob(), status });
  return state;
}

const RESTORE_LINE =
  'Restore Power: use the main power panel in the electrical room (pass included) — $0.50 · Needs: Electrical Kit';

describe('buildJobBoardView', () => {
  it('the board lists it apart, as EXTRA, after the four', () => {
    expect(buildJobBoardView(boardState()).extra).toBeNull();
    const view = buildJobBoardView(outageBoard());
    expect(view.jobs).toEqual(buildJobBoardView(boardState()).jobs);
    expect(view.jobs).toHaveLength(4);
    expect(view.extra).toEqual({ label: RESTORE_LINE, status: 'open' });
    const lines = jobBoardFaceLines(view);
    expect(lines).toHaveLength(5);
    expect(lines[4]).toEqual({ text: RESTORE_LINE, tag: 'EXTRA' });
    expect(jobBoardFaceLines(buildJobBoardView(outageBoard('done')))[4]).toEqual({ text: RESTORE_LINE, tag: 'DONE' });
  });
});

describe('jobBoardChanged', () => {
  it('buying Overtime Pay redraws the board with the new pay', () => {
    const shown: GameState = { ...boardState(), tickets: 1000 };
    const bought = dispatch(shown, { type: 'BUY_UPGRADE', playerId: LOCAL_PLAYER_ID, upgradeId: 'deep_pockets' });
    expect(bought.upgrades.deep_pockets).toBe(1);
    expect(jobBoardChanged(shown, bought)).toBe(true);
    expect(buildJobBoardView(bought).jobs[0].label).toContain('$0.90');
  });

  it('is true for a first draw, new jobs or a new cabinet layout, and false for anything else', () => {
    const state = boardState();
    expect(jobBoardChanged(null, state)).toBe(true);
    expect(jobBoardChanged(state, { ...state, jobs: { ...state.jobs } })).toBe(true);
    expect(jobBoardChanged(state, { ...state, machineSlotAssignment: [...state.machineSlotAssignment] })).toBe(true);
    const later: GameState = { ...state, tickets: 5, timeRemainingSeconds: 1 };
    expect(jobBoardChanged(state, later)).toBe(false);
  });
});

describe('describeJob', () => {
  const names = jobNames(boardState());

  it('job wording uses dollars: every job type with its pay', () => {
    expect(describeJob(job('repair', 7), names)).toBe('Repair Snake (cabinet 8) — $0.75 · Needs: Toolkit');
    expect(describeJob(job('unjam_claw', 1), names)).toBe('Unjam Prize Claw 2 — $0.50 · Needs: Toolkit');
    expect(describeJob(job('collect_glasses', 0, { progress: 2 }), names))
      .toBe('Collect 3 glasses in the Token Tap and hand them to the bartender (2/3) — $0.50');
  });

  it('the job board names the bartender', () => {
    expect(describeJob(job('collect_glasses', 0, { progress: 1 }), names))
      .toBe('Collect 3 glasses in the Token Tap and hand them to the bartender (1/3) — $0.50');
  });

  it('the job board names both steps', () => {
    const lines: [ShiftJob['type'], number, string][] = [
      ['take_trash', 0, 'Take the trash from the marked bin (lobby) to the garbage disposal — $0.50'],
      ['take_trash', 1, 'Take the trash from the marked bin (West Wing) to the garbage disposal — $0.50'],
      ['repair_jukebox', 0, 'Repair the Token Tap jukebox — $0.75 · Needs: Jukebox Key'],
      ['restock_vending', 0, 'Bring a crate from the maintenance fridge to the SOLD OUT Fizz-O-Matic (West Wing) — $0.50'],
      ['restock_vending', 4, 'Bring a crate from the maintenance fridge to the SOLD OUT Fizz-O-Matic (snack lounge) — $0.50'],
      ['refill_soap', 2, 'Bring a soap refill from the maintenance shelf to the empty dispenser (West restroom) — $0.50'],
      ['refill_soap', 3, 'Bring a soap refill from the maintenance shelf to the empty dispenser (South restroom) — $0.50'],
      ['unclog_toilet', 0, 'Unclog the OUT OF ORDER toilet (West restroom, stall 1) — $0.50 · Needs: Plunger'],
      ['unclog_toilet', 7, 'Unclog the OUT OF ORDER toilet (South restroom, stall 3) — $0.50 · Needs: Plunger'],
    ];
    for (const [type, target, line] of lines) expect(describeJob(job(type, target), names)).toBe(line);
  });

  it('the restock line counts boxes delivered, not boxes taken', () => {
    const counts = [0, 1, 2, 3, 4].map((progress) => describeJob(job('restock_stockroom', 0, { progress }), names));
    expect(counts).toEqual(['0/2', '0/2', '1/2', '1/2', '2/2'].map((n) =>
      `Restock the Prize Counter: carry 2 boxes from the prize stockroom (${n}) — $0.50`));
  });

  it('names a spill by the injected area, with the real spot areas by default', () => {
    expect(describeJob(job('clean_spill', 0), names)).toBe('Clean a spill near the bar — $0.50 · Needs: Mop');
    expect(describeJob(job('clean_spill', 3), names)).toBe('Clean a spill near the restrooms — $0.50 · Needs: Mop');
    expect(describeJob(job('clean_spill', 6), names)).toBe('Clean a spill in the snack alcove — $0.50 · Needs: Mop');
    // Of the three restrooms' spills only the casino's is told apart: it is across the building.
    for (const spot of [4, 5]) expect(describeJob(job('clean_spill', spot), names)).toContain('near the restrooms');
    expect(describeJob(job('clean_spill', 8), names)).toBe('Clean a spill by the casino restroom — $0.50 · Needs: Mop');
    expect(describeJob(job('clean_spill', 5), { ...names, spillArea: (i) => `at spot ${i}` }))
      .toBe('Clean a spill at spot 5 — $0.50 · Needs: Mop');
  });
});

describe('JobBoardModal', () => {
  function mountBoard(state = boardState()) {
    const { container } = createContainer();
    const finish = vi.fn();
    const modal = new JobBoardModal();
    modal.mount(container as unknown as HTMLElement, buildJobBoardView(state), finish);
    return { container, modal, finish };
  }

  it('lists the 4 jobs with done and open marks and the bonus line', () => {
    const { container } = mountBoard();
    expect(container.findAll((el) => el.classList.contains('job-row')).map((el) => el.textContent)).toEqual([
      '✓Repair Snake (cabinet 8) — $0.75 · Needs: Toolkit',
      '✓Clean a spill near the restrooms — $0.50 · Needs: Mop',
      '•Unjam Prize Claw 2 — $0.50 · Needs: Toolkit',
      '•Collect 3 glasses in the Token Tap and hand them to the bartender (2/3) — $0.50',
    ]);
    expect(container.textContent).toContain('Finish all 4: +$1.00 & a Technician Override Card');
  });

  it('lists the extra job under the four, which stay four', () => {
    for (const [status, mark] of [['open', '•'], ['done', '✓']] as const) {
      const { container } = mountBoard(outageBoard(status));
      const rows = container.findAll((el) => el.classList.contains('job-row'));
      expect(rows).toHaveLength(5);
      expect(rows[4].textContent).toBe(`${mark}${RESTORE_LINE}`);
      expect(rows[4].classList.contains(`job-row--${status}`)).toBe(true);
      expect(container.textContent).toContain('Finish all 4:');
    }
  });

  it('calls finish once on Escape', () => {
    const { container, modal, finish } = mountBoard();
    modal.handleEscape();
    modal.handleEscape();
    expect(finish).toHaveBeenCalledOnce();
    expect(container.children).toHaveLength(0);
  });

  it('calls finish once from the Close button', () => {
    const { container, finish } = mountBoard();
    const close = container.findOne((el) => el.tagName === 'BUTTON')!;
    close.click();
    close.click();
    expect(finish).toHaveBeenCalledOnce();
    expect(container.children).toHaveLength(0);
  });

  it('removes its root on unmount without finishing', () => {
    const { container, modal, finish } = mountBoard();
    modal.unmount();
    expect(container.children).toHaveLength(0);
    expect(finish).not.toHaveBeenCalled();
  });

  it('builds, closes and unmounts without any innerHTML access', () => {
    const { container: probe } = createContainer();
    const proto = Object.getPrototypeOf(probe) as object;
    Object.defineProperty(proto, 'innerHTML', {
      configurable: true,
      get() { throw new Error('innerHTML read'); },
      set() { throw new Error('innerHTML write'); },
    });
    try {
      const { modal } = mountBoard();
      expect(() => { modal.handleEscape(); modal.unmount(); }).not.toThrow();
    } finally {
      delete (proto as { innerHTML?: unknown }).innerHTML;
    }
  });
});
