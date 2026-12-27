import type { EndingKind, EndingView } from './endingModel';

export interface EndingActions {
  onKeepPlaying: () => void;
  onNewRun: () => void;
}

/** Each drawing's parts, back to front: a class from the styles, and its lettering if it has any. */
const DRAWINGS: Record<EndingKind, { label: string; parts: readonly (readonly [string, string?])[] }> = {
  bought: {
    label: 'The arcade, and its deed signed by the boss',
    parts: [
      ['ending-front'], ['ending-sign', 'ARCADE'], ['ending-door'],
      ['ending-deed', 'DEED'], ['ending-signature', 'The Boss'], ['ending-seal'],
    ],
  },
  stolen: {
    label: 'Someone running from the arcade at night with the deed',
    parts: [
      ['ending-moon'], ['ending-front'], ['ending-sign', 'ARCADE'], ['ending-door ending-door--open'], ['ending-light'],
      ['ending-speed'], ['ending-leg ending-leg--back'], ['ending-leg'], ['ending-body'], ['ending-head'],
      ['ending-paper'], ['ending-arm'],
    ],
  },
};

/**
 * The end of a won run. Only its two buttons leave it, and the first press on either counts: the
 * screen is gone before the button's action runs. It has no listener outside its own elements, so
 * nothing outlives `close`.
 */
export class EndingScreen {
  private root: HTMLElement | null = null;

  constructor(private readonly container: HTMLElement) {}

  /** Does nothing while it is already open. */
  show(view: EndingView, { onKeepPlaying, onNewRun }: EndingActions): void {
    if (this.root) return;
    const doc = this.container.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
      const node = doc.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    };

    const root = el('div', 'ptw-modal-overlay ending-overlay');
    const panel = el('div', `ptw-modal-panel ending-panel ending-panel--${view.how}`);
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', view.title);
    panel.tabIndex = -1;
    // The Enter that paid may still be held: its repeats would press whatever has the focus.
    panel.addEventListener('keydown', (event) => {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
    });

    const { label, parts } = DRAWINGS[view.how];
    const art = el('div', `ending-art ending-art--${view.how}`);
    art.setAttribute('role', 'img');
    art.setAttribute('aria-label', label);
    const scene = el('div', 'ending-scene');
    scene.append(...parts.map(([className, text]) => el('span', className, text)));
    art.append(scene);

    const totals = el('dl', 'ending-totals');
    totals.append(...view.totals.map((total) => {
      const row = el('div', 'ending-total');
      row.append(el('dt', 'ending-total-label', total.label), el('dd', 'ending-total-value', total.value));
      return row;
    }));

    const button = (text: string, className: string, act: () => void) => {
      const node = el('button', `ptw-btn ${className}`, text);
      node.type = 'button';
      node.addEventListener('click', (event) => {
        // The later clicks of a double click began on the screen before this one.
        if (event.detail > 1 || this.root !== root) return;
        this.close();
        act();
      });
      return node;
    };
    const actions = el('div', 'ending-actions');
    actions.append(
      button('Keep playing', 'ptw-btn--primary', onKeepPlaying),
      button('New run', 'ptw-btn--secondary', onNewRun),
    );

    panel.append(
      art,
      el('h2', 'ending-title', view.title),
      ...view.lines.map((line) => el('p', 'ending-line', line)),
      totals,
      actions,
    );
    root.append(panel);
    this.container.append(root);
    this.root = root;
    // On the window, not a button, so no key press chooses unasked.
    panel.focus({ preventScroll: true });
  }

  close(): void {
    this.root?.remove();
    this.root = null;
  }

  isOpen(): boolean {
    return this.root !== null;
  }
}
