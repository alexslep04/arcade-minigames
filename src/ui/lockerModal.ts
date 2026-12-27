import type { LockerDirection } from '../sim/locker';
import type { LockerItem } from '../sim/types';
import type { LockerRow, LockerSavingsRow, LockerStep, LockerView } from './lockerModel';

/** A button on screen: `key` names it across redraws, `group` is the part of the window it sits in. */
interface KeyedButton {
  key: string;
  group: 'savings' | LockerDirection | 'close';
  button: HTMLButtonElement;
}

/**
 * The button to focus after a redraw: the pressed one if it still works. Otherwise a savings button gives
 * way to Close, so a second press never moves money the first one left; an item gives way to the nearest
 * item that works, in its own column first, counting from the place it had.
 */
function nextFocus(before: KeyedButton[], after: KeyedButton[], focused: KeyedButton): HTMLButtonElement | undefined {
  const same = after.findIndex(({ key }) => key === focused.key);
  if (same >= 0 && !after[same].button.disabled) return after[same].button;
  if (focused.group === 'savings') return after.find(({ group }) => group === 'close')?.button;
  const place = same >= 0 ? same : before.indexOf(focused);
  const working = after.filter(({ button, group }) => !button.disabled && group !== 'savings');
  const nearby = working.filter(({ group }) => group === focused.group);
  const distance = (entry: KeyedButton) => Math.abs(after.indexOf(entry) - place);
  return (nearby.length > 0 ? nearby : working).sort((a, b) => distance(a) - distance(b))[0]?.button;
}

/** Safe-DOM locker overlay: cash and tickets, then what you carry beside what is stored. */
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
    // A held key presses once: its repeats would press whatever the redraw has focused, Close included.
    panel.addEventListener('keydown', (event) => {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
    });
    this.cancel = () => {
      if (this.root !== root) return;
      this.unmount();
      close();
    };
    const closeButton = el('button', undefined, 'Close (Esc)');
    closeButton.type = 'button';
    closeButton.addEventListener('click', this.cancel);

    /** Every button on screen, top to bottom, disabled ones too. */
    let buttons: KeyedButton[] = [];
    const render = (next: LockerView) => {
      const before = buttons;
      const focused = before.find(({ button }) => button === doc.activeElement);
      const drawn: KeyedButton[] = [];
      /** A button that makes one move; null leaves it disabled. */
      const moveButton = (
        text: string, name: string, className: string, key: string, group: KeyedButton['group'],
        direction: LockerDirection, item: LockerItem | null,
      ) => {
        const button = el('button', className, text);
        button.type = 'button';
        button.disabled = item === null;
        button.setAttribute('aria-label', name);
        if (item) {
          button.addEventListener('click', () => {
            if (this.root === root && buttons.some((b) => b.button === button)) render(move(direction, item));
          });
        }
        drawn.push({ key, group, button });
        return button;
      };
      const savingsSide = (row: LockerSavingsRow, direction: LockerDirection, held: string, list: LockerStep[]) => {
        const side = el('div', 'locker-side');
        side.append(el('span', undefined, held));
        const verb = direction === 'store' ? 'Store' : 'Take';
        const strip = el('div', 'locker-steps');
        strip.append(el('small', undefined, verb));
        for (const { label, item } of list) {
          const name = label.startsWith(verb) ? label : `${verb} ${label} — ${row.label}`;
          strip.append(moveButton(
            label, name, 'inventory-equip locker-step', `${direction} ${row.kind} ${label}`, 'savings', direction, item,
          ));
        }
        side.append(strip);
        return side;
      };
      const savingsBox = el('div', 'inventory-section locker-savings');
      savingsBox.append(el('h3', undefined, 'Cash and Tickets'));
      for (const row of next.savings) {
        const line = el('div', 'locker-savings-row');
        const storeSide = savingsSide(row, 'store', `On you: ${row.carried}`, row.store);
        if (row.note) storeSide.append(el('small', 'inventory-hint', row.note));
        line.append(el('b', undefined, row.label), storeSide,
          savingsSide(row, 'take', `In your locker: ${row.stored}`, row.take));
        savingsBox.append(line);
      }
      const column = (heading: string, direction: LockerDirection, rows: LockerRow[]) => {
        const box = el('div', 'inventory-section');
        box.append(el('h3', undefined, heading));
        if (rows.length === 0) {
          const savings = next.savings.some((row) => row[direction].some(({ item }) => item));
          box.append(el('small', 'inventory-hint', savings ? 'Nothing else' : 'Nothing'));
        }
        for (const { item, label, blocked } of rows) {
          const row = el('div', 'inventory-row');
          row.append(el('span', undefined, label));
          if (item) {
            const verb = direction === 'store' ? 'Store' : 'Take';
            row.append(moveButton(
              verb, `${verb} ${label}`, 'inventory-equip', `${direction} ${JSON.stringify(item)}`, direction,
              direction, blocked === null ? item : null,
            ));
          }
          if (blocked) row.append(el('small', 'inventory-hint', blocked));
          box.append(row);
        }
        return box;
      };

      const columns = el('div', 'locker-columns');
      // Carrying first: the columns fill `drawn` in the order they are built.
      const carrying = column('Carrying', 'store', next.carrying);
      const stored = column('In Your Locker', 'take', next.stored);
      if (next.storedToolNote) stored.append(el('small', 'inventory-hint', next.storedToolNote));
      columns.append(carrying, stored);
      const title = el('strong', undefined, 'Your Locker');
      const note = next.empty
        ? [el('p', 'inventory-hint', 'You are carrying nothing and your locker is empty.')]
        : [];
      panel.replaceChildren(title, ...note, savingsBox, columns, closeButton);
      buttons = [...drawn, { key: 'close', group: 'close', button: closeButton }];
      if (focused) nextFocus(before, buttons, focused)?.focus?.();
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
