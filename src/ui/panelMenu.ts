import type { PanelActionKind, PanelEntry } from '../sim/jobs';

/**
 * Safe-DOM cabinet panel: a small list of job and tamper actions. Digit1..6
 * pick an enabled entry, the arrows move the highlight over enabled entries
 * and the interact key (or Enter) picks it; buttons are clickable. Buttons
 * never take focus and Space is consumed, so no native Space/Enter activation
 * can pick behind the menu's back. Disabled
 * entries show their reason. `finish` runs once: with the kind, or null on
 * Esc / Close. A forced `unmount` never finishes.
 */
export class PanelMenu {
  private root?: HTMLElement;
  private entries: PanelEntry[] = [];
  private buttons: HTMLButtonElement[] = [];
  private highlight = -1;
  private finish?: (kind: PanelActionKind | null) => void;

  constructor(private readonly isInteractKey: (code: string) => boolean = () => false) {}

  mount(
    container: HTMLElement,
    title: string,
    entries: PanelEntry[],
    finish: (kind: PanelActionKind | null) => void,
  ): void {
    this.unmount();
    const doc = container.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const root = el('div', 'stealth-overlay cabinet-panel-overlay');
    const panel = el('section', 'stealth-panel cabinet-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title);
    panel.append(el('strong', undefined, title));

    this.entries = entries;
    this.buttons = entries.map((entry, i) => {
      const button = el('button', 'panel-entry');
      button.type = 'button';
      button.tabIndex = -1;
      button.disabled = !entry.enabled;
      const label = el('span', 'panel-label', entry.label);
      button.append(el('b', undefined, String(i + 1)), label);
      if (!entry.enabled && entry.reason) label.append(el('small', 'panel-reason', entry.reason));
      button.addEventListener('click', () => this.pick(i));
      panel.append(button);
      return button;
    });

    const close = el('button', undefined, 'Close (Esc)');
    close.type = 'button';
    close.tabIndex = -1;
    close.addEventListener('click', () => this.handleEscape());
    panel.append(close);
    root.append(panel);
    container.append(root);
    this.root = root;
    this.finish = finish;
    this.setHighlight(entries.findIndex((e) => e.enabled));
  }

  /** True when the key belongs to the menu (consumed, even if it picked nothing). */
  handleKey(code: string): boolean {
    if (!this.root) return false;
    const digit = /^(?:Digit|Numpad)([1-6])$/.exec(code);
    if (digit) {
      this.pick(Number(digit[1]) - 1);
      return true;
    }
    if (code === 'Space') return true;
    if (code === 'ArrowDown' || code === 'ArrowUp') {
      this.move(code === 'ArrowDown' ? 1 : -1);
      return true;
    }
    if (code === 'Enter' || code === 'NumpadEnter' || this.isInteractKey(code)) {
      if (this.highlight >= 0) this.pick(this.highlight);
      return true;
    }
    return false;
  }

  handleEscape(): void {
    this.close(null);
  }

  unmount(): void {
    this.root?.remove();
    this.root = this.finish = undefined;
    this.entries = [];
    this.buttons = [];
    this.highlight = -1;
  }

  private pick(index: number): void {
    const entry = this.entries[index];
    if (entry?.enabled) this.close(entry.kind);
  }

  private close(kind: PanelActionKind | null): void {
    const finish = this.finish;
    if (!this.root || !finish) return;
    this.unmount();
    finish(kind);
  }

  private move(step: 1 | -1): void {
    const n = this.entries.length;
    if (this.highlight < 0 || n === 0) return;
    for (let i = 1; i <= n; i++) {
      const next = (this.highlight + step * i + n * n) % n;
      if (this.entries[next].enabled) {
        this.setHighlight(next);
        return;
      }
    }
  }

  private setHighlight(index: number): void {
    this.highlight = index;
    this.buttons.forEach((button, i) => button.classList.toggle('is-highlighted', i === index));
  }
}
