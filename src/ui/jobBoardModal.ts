import { ALL_JOBS_BONUS_CENTS, ALL_JOBS_BONUS_OVERRIDE_CARDS } from '../sim/config';
import { OVERRIDE_CARD_LABEL } from '../sim/equipment';
import type { JobStatus } from '../sim/types';
import type { JobBoardView } from './jobBoardModel';

const STATUS_MARKS: Record<JobStatus, string> = {
  open: '•',
  done: '✓',
};

/** Safe-DOM Job Board overlay: the shift's jobs, any extra one and the all-jobs bonus. */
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

    for (const { label, status } of view.extra ? [...view.jobs, view.extra] : view.jobs) {
      const row = el('div', `job-row job-row--${status}`);
      row.append(el('b', undefined, STATUS_MARKS[status]), el('span', undefined, label));
      panel.append(row);
    }
    panel.append(el('p', 'job-bonus',
      `Finish all ${view.jobs.length}: +$${(ALL_JOBS_BONUS_CENTS / 100).toFixed(2)} & ` +
      `${ALL_JOBS_BONUS_OVERRIDE_CARDS === 1 ? `a ${OVERRIDE_CARD_LABEL}` : `${ALL_JOBS_BONUS_OVERRIDE_CARDS} ${OVERRIDE_CARD_LABEL}s`}` +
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
