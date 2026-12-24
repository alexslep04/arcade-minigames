import {
  ALL_JOBS_BONUS_OVERRIDE_CARDS,
  ALL_JOBS_BONUS_TICKETS,
  GLASSES_PER_JOB,
  JOB_REWARD_TICKETS,
  MACHINES,
} from '../sim/config';
import type { GameState, JobStatus, ShiftJob } from '../sim/types';

/** Shown once when the last of the four jobs is done. */
export const ALL_JOBS_BONUS_QUIP =
  'Manager: "All four done? Here\'s a little something — don\'t tell corporate."';

export interface JobNames {
  /** "Snake (cabinet 7)" for cabinet slot 7. */
  slot: (i: number) => string;
  /** Where spill spot `i` is, e.g. "near the bar". */
  spillArea?: (i: number) => string;
}

export interface JobBoardView {
  jobs: { label: string; status: JobStatus }[];
  bonusAwarded: boolean;
}

// Placeholder areas until the real spill spots are placed in the world.
const SPILL_AREAS = ['near the bar', 'near the restrooms', 'in the snack alcove'] as const;
const defaultSpillArea = (i: number): string => SPILL_AREAS[i % SPILL_AREAS.length];

export function jobNames(state: GameState): JobNames {
  return {
    slot: (i) => `${MACHINES[state.machineSlotAssignment[i]].name} (cabinet ${i})`,
  };
}

function jobTask(job: ShiftJob, names: JobNames): string {
  switch (job.type) {
    case 'repair':
      return `Repair ${names.slot(job.target)}`;
    case 'collect_coins':
      return `Collect the coin box from ${names.slot(job.target)}`;
    case 'clean_spill':
      return `Clean a spill ${(names.spillArea ?? defaultSpillArea)(job.target)}`;
    case 'unjam_claw':
      return `Unjam Prize Claw ${job.target + 1}`;
    case 'collect_glasses':
      return `Collect ${GLASSES_PER_JOB} glasses at Token Tap (${job.progress}/${GLASSES_PER_JOB})`;
  }
}

export function describeJob(job: ShiftJob, names: JobNames): string {
  return `${jobTask(job, names)} — ${JOB_REWARD_TICKETS[job.type]} Tickets`;
}

export function buildJobBoardView(state: GameState): JobBoardView {
  const names = jobNames(state);
  return {
    jobs: state.jobs.list.map((job) => ({ label: describeJob(job, names), status: job.status })),
    bonusAwarded: state.jobs.bonusAwarded,
  };
}

const STATUS_MARKS: Record<JobStatus, string> = {
  open: '•',
  carrying: '•',
  done: '✓',
  failed: '✗',
};

/** Safe-DOM Job Board overlay: the shift's jobs and the all-jobs bonus. */
export class JobBoardModal {
  private root?: HTMLElement;
  private cancel?: () => void;

  mount(container: HTMLElement, view: JobBoardView, finish: () => void): void {
    this.unmount();
    const doc = container.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const root = this.root = el('div', 'stealth-overlay');
    const panel = el('section', 'stealth-panel job-board-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Job Board');
    panel.append(el('strong', undefined, 'Job Board'));

    for (const { label, status } of view.jobs) {
      const row = el('div', `job-row job-row--${status}`);
      row.append(el('b', undefined, STATUS_MARKS[status]), el('span', undefined, label));
      panel.append(row);
    }
    panel.append(el('p', 'job-bonus',
      `Finish all ${view.jobs.length}: +${ALL_JOBS_BONUS_TICKETS} Tickets & ` +
      `${ALL_JOBS_BONUS_OVERRIDE_CARDS === 1 ? 'an Override Card' : `${ALL_JOBS_BONUS_OVERRIDE_CARDS} Override Cards`}` +
      `${view.bonusAwarded ? ' ✓' : ''}`));

    this.cancel = () => {
      if (this.root !== root) return;
      this.unmount();
      finish();
    };
    const close = el('button', undefined, 'Close (Esc)');
    close.type = 'button';
    close.addEventListener('click', this.cancel);
    panel.append(close);
    root.append(panel);
    container.append(root);
    close.focus?.();
  }

  handleEscape(): void {
    this.cancel?.();
  }

  unmount(): void {
    this.root?.remove();
    this.root = this.cancel = undefined;
  }
}
