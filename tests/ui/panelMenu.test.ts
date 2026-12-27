import { describe, expect, it, vi } from 'vitest';
import type { PanelEntry } from '../../src/sim/jobs';
import { PanelMenu } from '../../src/ui/panelMenu';
import { createContainer } from './mockDom';

const entry = (kind: PanelEntry['kind'], label: string, reason: string | null = null): PanelEntry => ({
  kind, label, enabled: reason === null, reason, legitimate: kind === 'repair', holdSeconds: 3,
});

const ENTRIES: PanelEntry[] = [
  entry('repair', 'Repair (Job)'),
  entry('skim', 'Skim coin box ($2.00)'),
  entry('pull', 'Pull tickets (48)'),
  entry('boost', 'Boost payout (Technician Override Card)', 'Needs a Technician Override Card'),
  entry('wipe', 'Wipe record (Technician Override Card)', 'Needs a Technician Override Card'),
];

function mountMenu(entries = ENTRIES) {
  const { container } = createContainer();
  const finish = vi.fn();
  const menu = new PanelMenu((code) => code === 'KeyE');
  menu.mount(container as unknown as HTMLElement, 'Snake (cabinet 5)', entries, finish);
  const rows = () => container.findAll((el) => el.classList.contains('panel-entry'));
  return { container, menu, finish, rows };
}

describe('PanelMenu', () => {
  it('renders the title and the entries in order with literal number hints', () => {
    const { container, rows } = mountMenu();
    expect(container.findOne((el) => el.tagName === 'STRONG')?.textContent).toBe('Snake (cabinet 5)');
    expect(rows().map((el) => el.textContent)).toEqual([
      '1Repair (Job)',
      '2Skim coin box ($2.00)',
      '3Pull tickets (48)',
      '4Boost payout (Technician Override Card)Needs a Technician Override Card',
      '5Wipe record (Technician Override Card)Needs a Technician Override Card',
    ]);
    expect(rows().map((el) => el.disabled)).toEqual([false, false, false, true, true]);
  });

  it('keeps every button out of the Tab order', () => {
    const { container } = mountMenu();
    const buttons = container.findAll((el) => el.tagName === 'BUTTON');
    expect(buttons).toHaveLength(ENTRIES.length + 1);
    expect(buttons.map((el) => (el as unknown as HTMLButtonElement).tabIndex)).toEqual(buttons.map(() => -1));
  });

  it('Digit2 picks the second entry, once, and closes', () => {
    const { container, menu, finish } = mountMenu();
    expect(menu.handleKey('Digit2')).toBe(true);
    expect(finish).toHaveBeenCalledExactlyOnceWith('skim');
    expect(container.children).toHaveLength(0);
    expect(menu.handleKey('Digit1')).toBe(false);
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('a disabled entry cannot be picked by number or click and shows its reason', () => {
    const { menu, finish, rows } = mountMenu();
    const boost = rows()[3];
    expect(boost.findOne((el) => el.classList.contains('panel-reason'))?.textContent)
      .toBe('Needs a Technician Override Card');
    expect(menu.handleKey('Digit4')).toBe(true);
    boost.click();
    expect(menu.handleKey('Digit6')).toBe(true);
    expect(finish).not.toHaveBeenCalled();
  });

  it('buttons are clickable', () => {
    const { finish, rows } = mountMenu();
    rows()[2].click();
    expect(finish).toHaveBeenCalledExactlyOnceWith('pull');
  });

  it('arrows move the highlight over enabled entries and the interact key picks it', () => {
    const { menu, finish, rows } = mountMenu();
    const highlighted = () => rows().findIndex((el) => el.classList.contains('is-highlighted'));
    expect(highlighted()).toBe(0);
    expect(menu.handleKey('ArrowDown')).toBe(true);
    expect(menu.handleKey('ArrowDown')).toBe(true);
    expect(highlighted()).toBe(2);
    // Disabled boost and wipe are skipped: wraps to the first entry.
    menu.handleKey('ArrowDown');
    expect(highlighted()).toBe(0);
    menu.handleKey('ArrowUp');
    expect(highlighted()).toBe(2);
    menu.handleKey('ArrowUp');
    expect(highlighted()).toBe(1);
    expect(menu.handleKey('KeyE')).toBe(true);
    expect(finish).toHaveBeenCalledExactlyOnceWith('skim');
  });

  it('ignores keys it does not own', () => {
    const { menu, finish } = mountMenu();
    expect(menu.handleKey('KeyW')).toBe(false);
    expect(menu.handleKey('Digit0')).toBe(false);
    expect(finish).not.toHaveBeenCalled();
  });

  it('Esc and the Close button finish null exactly once', () => {
    const { container, menu, finish } = mountMenu();
    menu.handleEscape();
    menu.handleEscape();
    expect(finish).toHaveBeenCalledExactlyOnceWith(null);
    expect(container.children).toHaveLength(0);

    const again = mountMenu();
    again.container.findOne((el) => el.tagName === 'BUTTON' && el.textContent === 'Close (Esc)')?.click();
    again.menu.handleEscape();
    expect(again.finish).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('unmount (forced close) never finishes', () => {
    const { container, menu, finish } = mountMenu();
    menu.unmount();
    menu.handleEscape();
    expect(menu.handleKey('Digit1')).toBe(false);
    expect(finish).not.toHaveBeenCalled();
    expect(container.children).toHaveLength(0);
  });

  it('Space is consumed and picks nothing, and no entry button takes focus (no native activation)', () => {
    const { container } = createContainer();
    const doc = container.ownerDocument;
    const create = doc.createElement.bind(doc);
    const focus = vi.fn();
    doc.createElement = (tag: string) => Object.assign(create(tag), { focus }) as ReturnType<typeof create>;
    const finish = vi.fn();
    const menu = new PanelMenu((code) => code === 'KeyE');
    menu.mount(container as unknown as HTMLElement, 'Snake', ENTRIES, finish);
    menu.handleKey('ArrowDown');
    expect(menu.handleKey('Space')).toBe(true);
    expect(finish).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });

  it('with nothing enabled, the interact key does nothing', () => {
    const { menu, finish } = mountMenu([entry('boost', 'Boost payout (Technician Override Card)', 'Needs a Technician Override Card')]);
    expect(menu.handleKey('KeyE')).toBe(true);
    expect(finish).not.toHaveBeenCalled();
  });

  it('builds with safe DOM: zero innerHTML access', () => {
    const { container } = createContainer();
    const forbid = (el: object) => Object.defineProperty(el, 'innerHTML', {
      get() { throw new Error('innerHTML access is forbidden'); },
      set() { throw new Error('innerHTML mutation is forbidden'); },
    });
    const doc = container.ownerDocument;
    const create = doc.createElement.bind(doc);
    doc.createElement = (tag: string) => forbid(create(tag)) as ReturnType<typeof create>;
    forbid(container);
    const menu = new PanelMenu();
    expect(() => menu.mount(container as unknown as HTMLElement, 'Snake', ENTRIES, () => {})).not.toThrow();
    expect(container.findAll((el) => el.classList.contains('panel-entry'))).toHaveLength(5);
    expect(() => menu.handleEscape()).not.toThrow();
  });
});
