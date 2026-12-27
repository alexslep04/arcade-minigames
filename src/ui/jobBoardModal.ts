import type { JobStatus } from '../sim/types';
import { NEW_JOBS_COMING, type JobBoardView } from './jobBoardModel';

const elementsOf = (doc: Document) =>
  <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

const STATUS_MARKS: Record<JobStatus, string> = {
  open: '•',
  done: '✓',
};

/** Safe-DOM Job Board overlay: the board's jobs, any extra one and the all-jobs bonus. */
export class JobBoardModal {
  private root?: HTMLElement;
  private cancel?: () => void;
  /** Everything `update` redraws; the Close button stays put, focus and all. */
  private list?: HTMLElement;

  mount(container: HTMLElement, view: JobBoardView, finish: () => void): void {
    this.unmount();
    const el = elementsOf(container.ownerDocument);
    const root = this.root = el('div', 'stealth-overlay');
    const panel = el('section', 'stealth-panel job-board-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Job Board');
    panel.append(el('strong', undefined, 'Job Board'));

    this.list = el('div', 'job-board-list');
    panel.append(this.list);
    this.update(view);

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

  /** Shows `view` in an open window; does nothing while it is closed. */
  update(view: JobBoardView): void {
    if (!this.list) return;
    const el = elementsOf(this.list.ownerDocument);
    const rows = (view.extra ? [...view.jobs, view.extra] : view.jobs).map(({ label, status }) => {
      const row = el('div', `job-row job-row--${status}`);
      row.append(el('b', undefined, STATUS_MARKS[status]), el('span', undefined, label));
      return row;
    });
    this.list.replaceChildren(...rows, el('p', 'job-bonus',
      `Finish all ${view.jobs.length}: ${view.bonusLabel}${view.bonusAwarded ? ' ✓' : ''}`));
    if (view.newJobsComing) this.list.append(el('p', 'job-bonus', NEW_JOBS_COMING));
  }

  handleEscape(): void {
    this.cancel?.();
  }

  unmount(): void {
    this.root?.remove();
    this.root = this.cancel = this.list = undefined;
  }
}
