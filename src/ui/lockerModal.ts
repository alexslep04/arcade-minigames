import type { LockerDirection } from '../sim/locker';
import type { LockerItem } from '../sim/types';
import type { LockerRow, LockerView } from './lockerModel';

/** Safe-DOM locker overlay: what you carry beside what is stored. */
export class LockerModal {
  private root?: HTMLElement;
  private cancel?: () => void;

  /** `move` performs one move and returns the view to show next. */
  mount(
    container: HTMLElement,
    view: LockerView,
    move: (direction: LockerDirection, item: LockerItem) => LockerView,
    close: () => void,
  ) {
    this.unmount();
    const doc = container.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const root = this.root = el('div', 'stealth-overlay');
    const panel = el('section', 'stealth-panel inventory-panel locker-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Your Locker');
    this.cancel = () => {
      if (this.root !== root) return;
      this.unmount();
      close();
    };
    const closeButton = el('button', undefined, 'Close (Esc)');
    closeButton.type = 'button';
    closeButton.addEventListener('click', this.cancel);

    /** The focusable buttons on screen, top to bottom. */
    let buttons: HTMLButtonElement[] = [];
    const render = (next: LockerView) => {
      // The pressed button is rebuilt: focus whatever now sits in its place.
      const focused = buttons.indexOf(doc.activeElement as HTMLButtonElement);
      const moves: HTMLButtonElement[] = [];
      const column = (heading: string, direction: LockerDirection, rows: LockerRow[]) => {
        const box = el('div', 'inventory-section');
        box.append(el('h3', undefined, heading));
        if (rows.length === 0) box.append(el('small', 'inventory-hint', 'Nothing'));
        for (const { item, label, blocked } of rows) {
          const row = el('div', 'inventory-row');
          row.append(el('span', undefined, label));
          if (item) {
            const button = el('button', 'inventory-equip', direction === 'store' ? 'Store' : 'Take');
            button.type = 'button';
            button.disabled = blocked !== null;
            button.setAttribute('aria-label', `${button.textContent} ${label}`);
            if (blocked === null) {
              moves.push(button);
              button.addEventListener('click', () => {
                if (this.root === root && buttons.includes(button)) render(move(direction, item));
              });
            }
            row.append(button);
          }
          if (blocked) row.append(el('small', 'inventory-hint', blocked));
          box.append(row);
        }
        return box;
      };

      const columns = el('div', 'locker-columns');
      // Carrying first: the columns fill `moves` in the order they are built.
      const carrying = column('Carrying', 'store', next.carrying);
      const stored = column('In Your Locker', 'take', next.stored);
      if (next.storedToolNote) stored.append(el('small', 'inventory-hint', next.storedToolNote));
      columns.append(carrying, stored);
      const title = el('strong', undefined, 'Your Locker');
      const note = next.empty
        ? [el('p', 'inventory-hint', 'You are carrying nothing and your locker is empty.')]
        : [];
      panel.replaceChildren(title, ...note, columns, closeButton);
      buttons = [...moves, closeButton];
      if (focused >= 0) buttons[Math.min(focused, buttons.length - 1)].focus?.();
    };

    render(view);
    root.append(panel);
    container.append(root);
    closeButton.focus?.({ preventScroll: true });
  }

  handleEscape() { this.cancel?.(); }

  unmount() {
    this.root?.remove();
    this.root = this.cancel = undefined;
  }
}
