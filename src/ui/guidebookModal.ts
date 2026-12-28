import type { GuidebookPage } from './guidebookModel';

/** Safe-DOM guidebook window. It remembers its page from one opening to the next, until `startOver`. */
export class GuidebookModal {
  private root?: HTMLElement;
  private cancel?: () => void;
  private turn?: (by: number) => void;
  private page = 0;

  constructor(private readonly isInteract: (code: string) => boolean) {}

  /** A new run reads from page 1. */
  startOver() { this.page = 0; }

  /** `interactKey` is what to call the interact key, which closes the book too. */
  mount(container: HTMLElement, pages: readonly GuidebookPage[], interactKey: string, close: () => void) {
    this.unmount();
    const doc = container.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const button = (text: string, press: () => void) => {
      const node = el('button', undefined, text);
      node.type = 'button';
      node.addEventListener('click', press);
      return node;
    };
    const root = this.root = el('div', 'stealth-overlay');
    const panel = el('section', 'stealth-panel guidebook-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Guidebook');
    // A held key presses once: its repeats would run through the pages.
    panel.addEventListener('keydown', (event) => {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
    });
    this.cancel = () => {
      if (this.root !== root) return;
      this.unmount();
      close();
    };
    const arrowInteract = this.isInteract('ArrowLeft') || this.isInteract('ArrowRight');
    const closeButton = button(arrowInteract ? 'Close (Esc)' : `Close (Esc / ${interactKey})`, this.cancel);

    const title = el('strong');
    const lines = el('div', 'guidebook-lines');
    const number = el('span', 'guidebook-number');
    // Read out whole as a page turns, while the focus stays on the buttons.
    const sheet = el('div', 'guidebook-sheet');
    sheet.setAttribute('aria-live', 'polite');
    sheet.setAttribute('aria-atomic', 'true');
    sheet.append(title, number, lines);
    const previous = button('Previous', () => this.turn?.(-1));
    const next = button('Next', () => this.turn?.(1));
    const nav = el('div', 'guidebook-nav');
    nav.append(previous, next);

    const show = () => {
      const { title: heading, lines: texts } = pages[this.page];
      const focused = doc.activeElement;
      title.textContent = heading;
      lines.replaceChildren(...texts.map((text) => el('p', undefined, text)));
      lines.scrollTop = 0;
      number.textContent = `Page ${this.page + 1} of ${pages.length}`;
      previous.disabled = this.page === 0;
      next.disabled = this.page === pages.length - 1;
      // A disabled button would drop the focus out of the window.
      if ((focused === previous && previous.disabled) || (focused === next && next.disabled)) {
        closeButton.focus?.({ preventScroll: true });
      }
    };
    const clamp = (page: number) => Math.max(0, Math.min(pages.length - 1, page));
    this.turn = (by) => {
      const page = clamp(this.page + by);
      if (this.root !== root || page === this.page) return;
      this.page = page;
      show();
    };

    this.page = clamp(this.page);
    show();
    panel.append(sheet, nav, closeButton);
    root.append(panel);
    container.append(root);
    closeButton.focus?.({ preventScroll: true });
  }

  /** Whether the open book took this key. The arrows turn pages even when one of them is the interact key. */
  handleKey(code: string): boolean {
    if (!this.root) return false;
    if (code === 'ArrowLeft') this.turn?.(-1);
    else if (code === 'ArrowRight') this.turn?.(1);
    else if (this.isInteract(code)) this.cancel?.();
    else return false;
    return true;
  }

  handleEscape() { this.cancel?.(); }

  unmount() {
    this.root?.remove();
    this.root = this.cancel = this.turn = undefined;
  }
}
