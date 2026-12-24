import { describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import type { GameState, ShiftJob } from '../../src/sim/types';
import { buildJobBoardView, describeJob, JobBoardModal, jobNames } from '../../src/ui/jobBoardModal';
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

  it('words every job type with its reward', () => {
    expect(describeJob(job('repair', 7), names)).toBe('Repair Snake (cabinet 7) — 60 Tickets');
    expect(describeJob(job('collect_coins', 12), names))
      .toBe('Collect the coin box from Pong Blitz (cabinet 12) — 40 Tickets');
    expect(describeJob(job('unjam_claw', 1), names)).toBe('Unjam Prize Claw 2 — 40 Tickets');
    expect(describeJob(job('collect_glasses', 0, { progress: 2 }), names))
      .toBe('Collect 3 glasses at Token Tap (2/3) — 35 Tickets');
  });

  it('names a spill by the injected area, with three placeholder areas by default', () => {
    expect(describeJob(job('clean_spill', 0), names)).toBe('Clean a spill near the bar — 30 Tickets');
    expect(describeJob(job('clean_spill', 1), names)).toBe('Clean a spill near the restrooms — 30 Tickets');
    expect(describeJob(job('clean_spill', 2), names)).toBe('Clean a spill in the snack alcove — 30 Tickets');
    expect(describeJob(job('clean_spill', 5), { ...names, spillArea: (i) => `at spot ${i}` }))
      .toBe('Clean a spill at spot 5 — 30 Tickets');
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
      '✓Repair Snake (cabinet 7) — 60 Tickets',
      '✗Collect the coin box from Pong Blitz (cabinet 12) — 40 Tickets',
      '•Unjam Prize Claw 2 — 40 Tickets',
      '•Collect 3 glasses at Token Tap (2/3) — 35 Tickets',
    ]);
    expect(container.textContent).toContain('Finish all 4: +150 Tickets & an Override Card');
  });

  it('calls finish once on Escape and from the Close button', () => {
    const { container, modal, finish } = mountBoard();
    const close = container.findOne((el) => el.tagName === 'BUTTON')!;
    modal.handleEscape();
    modal.handleEscape();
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
