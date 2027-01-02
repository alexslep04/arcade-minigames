import { dialogButton, ignoreHeldKeys } from './dialogButtons';
import type { QuestionText } from './saveTexts';

export interface Question extends QuestionText {
  onYes(): void;
  onNo?(): void;
}

/** One yes-or-no question over whatever is open. Escape is a no, and the focus starts there. */
export class ConfirmDialog {
  private root: HTMLElement | null = null;
  private answerNo: (() => void) | null = null;

  constructor(private readonly container: HTMLElement) {}

  /** A question still open is dropped without an answer. */
  ask({ title, lines, yes, no, onYes, onNo }: Question): void {
    this.close();
    const doc = this.container.ownerDocument;
    const before = doc.activeElement as HTMLElement | null;
    const root = doc.createElement('div');
    root.className = 'ptw-modal-overlay ptw-modal-overlay--confirm';
    // A click on the text or beside the window puts the focus here, not behind the question.
    root.tabIndex = -1;
    const panel = doc.createElement('div');
    panel.className = 'ptw-modal-panel confirm-panel';
    panel.setAttribute('role', 'alertdialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', title);
    ignoreHeldKeys(panel);

    const heading = doc.createElement('h2');
    heading.className = 'pause-heading';
    heading.textContent = title;
    const texts = lines.map((line) => {
      const p = doc.createElement('p');
      p.className = 'confirm-line';
      p.textContent = line;
      return p;
    });

    const answer = (act: (() => void) | undefined) => () => {
      if (this.root !== root) return;
      this.close();
      // First, so that whatever the answer opens can take the focus.
      before?.focus?.({ preventScroll: true });
      act?.();
    };
    const noButton = dialogButton(doc, no, 'ptw-btn--secondary', answer(onNo));
    const yesButton = dialogButton(doc, yes, 'ptw-btn--danger', answer(onYes));
    // Nothing behind the question can be reached by Tab.
    root.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      event.preventDefault();
      (doc.activeElement === noButton ? yesButton : noButton).focus({ preventScroll: true });
    });
    const actions = doc.createElement('div');
    actions.className = 'confirm-actions';
    actions.append(noButton, yesButton);

    panel.append(heading, ...texts, actions);
    root.append(panel);
    this.container.append(root);
    this.root = root;
    this.answerNo = answer(onNo);
    noButton.focus({ preventScroll: true });
  }

  handleEscape(): void {
    this.answerNo?.();
  }

  isOpen(): boolean {
    return this.root !== null;
  }

  close(): void {
    this.root?.remove();
    this.root = null;
    this.answerNo = null;
  }
}
