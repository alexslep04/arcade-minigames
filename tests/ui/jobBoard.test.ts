import { describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, ShiftJob } from '../../src/sim/types';
import { JobBoardModal } from '../../src/ui/jobBoardModal';
import { buildJobBoardView, deliveryToast, describeJob, jobNames } from '../../src/ui/jobBoardModel';
import { createContainer } from './mockDom';

const job = (type: ShiftJob['type'], target: number, extra: Partial<ShiftJob> = {}): ShiftJob =>
  ({ id: 'job_0', type, target, status: 'open', progress: 0, ...extra });

function boardState(): GameState {
  const state = createInitialState(() => 0.5);
  state.machineSlotAssignment[7] = 'snake';
  state.machineSlotAssignment[12] = 'pong_blitz';
  state.jobs.list = [
    job('repair', 7, { id: 'job_0', status: 'done' }),
    job('collect_coins', 12, { id: 'job_1', status: 'failed' }),
    job('unjam_claw', 1, { id: 'job_2' }),
    job('collect_glasses', 0, { id: 'job_3', progress: 2 }),
  ];
  return state;
}

describe('describeJob', () => {
  const names = jobNames(boardState());

  it('job wording uses dollars: every job type with its pay', () => {
    expect(describeJob(job('repair', 7), names)).toBe('Repair Snake (cabinet 8) — $0.75');
    expect(describeJob(job('collect_coins', 12), names))
      .toBe('Collect the coin box from Pong Blitz (cabinet 13) — $0.50');
    expect(describeJob(job('unjam_claw', 1), names)).toBe('Unjam Prize Claw 2 — $0.50');
    expect(describeJob(job('collect_glasses', 0, { progress: 2 }), names))
      .toBe('Collect 3 glasses at Token Tap (2/3) — $0.50');
  });

  it('names a spill by the injected area, with the real spot areas by default', () => {
    expect(describeJob(job('clean_spill', 0), names)).toBe('Clean a spill near the bar — $0.50');
    expect(describeJob(job('clean_spill', 3), names)).toBe('Clean a spill near the restrooms — $0.50');
    expect(describeJob(job('clean_spill', 6), names)).toBe('Clean a spill in the snack alcove — $0.50');
    expect(describeJob(job('clean_spill', 5), { ...names, spillArea: (i) => `at spot ${i}` }))
      .toBe('Clean a spill at spot 5 — $0.50');
  });
});

describe('JobBoardModal', () => {
  function mountBoard() {
    const { container } = createContainer();
    const finish = vi.fn();
    const modal = new JobBoardModal();
    modal.mount(container as unknown as HTMLElement, buildJobBoardView(boardState()), finish);
    return { container, modal, finish };
  }

  it('lists the 4 jobs with done and failed marks and the bonus line', () => {
    const { container } = mountBoard();
    expect(container.findAll((el) => el.classList.contains('job-row')).map((el) => el.textContent)).toEqual([
      '✓Repair Snake (cabinet 8) — $0.75',
      '✗Collect the coin box from Pong Blitz (cabinet 13) — $0.50',
      '•Unjam Prize Claw 2 — $0.50',
      '•Collect 3 glasses at Token Tap (2/3) — $0.50',
    ]);
    expect(container.textContent).toContain('Finish all 4: +$1.00 & an Override Card');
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

  it('marks a carried coin box apart from an open job', () => {
    const state = boardState();
    state.jobs.list[1].status = 'carrying';
    const { container } = createContainer();
    new JobBoardModal().mount(container as unknown as HTMLElement, buildJobBoardView(state), vi.fn());
    const lines = container.findAll((el) => el.classList.contains('job-row')).map((el) => el.textContent);
    expect(lines[1]).toBe('⧗Collect the coin box from Pong Blitz (cabinet 13) — $0.50 — carrying, hand to the manager');
    expect(lines[2].startsWith('•')).toBe(true);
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

describe('deliveryToast', () => {
  const deliver = (state: GameState) => deliveryToast(
    state, dispatch(state, { type: 'JOB_DELIVER_COIN_BOX', playerId: LOCAL_PLAYER_ID }));

  function carrying(): GameState {
    const state = boardState();
    state.phase = 'shift';
    state.jobs.list[1].status = 'carrying';
    state.players[LOCAL_PLAYER_ID].staff.jobCashCents = 350;
    return state;
  }

  it('job wording uses dollars: the manager pays 50¢ per coin box', () => {
    expect(deliver(carrying())).toBe('Manager: "All accounted for." +$0.50.');
    const two = carrying();
    two.jobs.list[0].type = 'collect_coins';
    two.jobs.list[0].status = 'carrying';
    expect(deliver(two)).toBe('Manager: "All accounted for." +$1.00.');
  });

  it('leaves the all-jobs bonus to its own quip', () => {
    const state = carrying();
    for (const j of state.jobs.list) if (j.status !== 'carrying') j.status = 'done';
    expect(deliver(state)).toBe('Manager: "All accounted for." +$0.50.');
  });

  it('is null when nothing was delivered', () => {
    const state = boardState();
    state.phase = 'shift';
    expect(deliver(state)).toBeNull();
  });
});
