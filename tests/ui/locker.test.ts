import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, LockerItem } from '../../src/sim/types';
import { createStealthSession } from '../../src/stealthFlow';
import { LockerModal } from '../../src/ui/lockerModal';
import { buildLockerView } from '../../src/ui/lockerModel';
import { withTool } from '../sim/testHelpers';
import { createContainer } from './mockDom';

const playerId = LOCAL_PLAYER_ID;
type Side = 'store' | 'take';

function stocked(): GameState {
  const base = createInitialState(() => 0.5);
  const player = base.players[playerId];
  return withTool({
    ...base,
    phase: 'shift',
    players: {
      [playerId]: {
        ...player,
        pockets: { wallets: [{ id: 'wallet_1_0', cashCents: 500 }], plushies: 2 },
        locker: { tool: null, wallets: [{ id: 'wallet_1_1', cashCents: 700 }], plushies: 0 },
      },
    },
  }, playerId, 'mop');
}

const empty = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });

describe('buildLockerView', () => {
  it('lists what is carried beside what is stored', () => {
    const view = buildLockerView(stocked(), playerId);
    expect(view.carrying.map((r) => r.label)).toEqual(
      ['Mop', 'Lost Wallet — $5.00 inside', 'Claw Plushie ×2'],
    );
    expect(view.stored.map((r) => r.label)).toEqual(['Lost Wallet — $7.00 inside']);
    expect(view.carrying.every((r) => r.blocked === null)).toBe(true);
    expect(view.empty).toBe(false);
  });

  it('shows the coins with the key, and why the bag cannot be stored', () => {
    const s = withTool(empty(), playerId, 'cabinetKey');
    s.players[playerId].staff.jobCashCents = 200;
    const [row] = buildLockerView(s, playerId).carrying;
    expect(row.label).toBe('Cabinet Key + $2.00 coins');
    expect(row.blocked).toBe('Hand the coins to the manager first');
  });

  it('shows held glasses with no move, only the reason', () => {
    const s = empty();
    s.jobs.list = [{ id: 'job_0', type: 'collect_glasses', target: 0, status: 'open', progress: 1 }];
    expect(buildLockerView(s, playerId).carrying).toEqual([
      { item: null, label: '1 glass', blocked: 'Finish collecting the glasses first' },
    ]);
  });

  it('is empty with nothing carried and nothing stored', () => {
    expect(buildLockerView(empty(), playerId)).toEqual({ carrying: [], stored: [], storedToolNote: null, empty: true });
  });

  it('says that a stored tool still counts as not returned', () => {
    const s = stocked();
    expect(buildLockerView(s, playerId).storedToolNote).toBeNull();
    const stored = dispatch(s, { type: 'LOCKER_STORE', playerId, item: { kind: 'tool' } });
    expect(buildLockerView(stored, playerId).storedToolNote)
      .toBe("A stored tool still counts as not returned: $1.00 from your next shift's starting cash.");
  });
});

describe('LockerModal', () => {
  const restore: (() => void)[] = [];
  afterEach(() => { restore.splice(0).forEach((fn) => fn()); });

  function mount(start: GameState = stocked()) {
    const { container, doc } = createContainer();
    // Any innerHTML access on the mock DOM fails the test.
    const proto = Object.getPrototypeOf(container) as object;
    Object.defineProperty(proto, 'innerHTML', {
      configurable: true,
      get() { throw new Error('innerHTML is forbidden'); },
      set() { throw new Error('innerHTML is forbidden'); },
    });
    restore.push(() => { delete (proto as Record<string, unknown>).innerHTML; });
    let state = start;
    const move = vi.fn((side: Side, item: LockerItem) => {
      state = dispatch(state, { type: side === 'store' ? 'LOCKER_STORE' : 'LOCKER_TAKE', playerId, item });
      return buildLockerView(state, playerId);
    });
    const close = vi.fn();
    const modal = new LockerModal();
    modal.mount(container as unknown as HTMLElement, buildLockerView(state, playerId), move, close);
    const buttons = () => container.findAll((el) => el.tagName === 'BUTTON');
    const column = (heading: string) => container.findOne((el) =>
      el.classList.contains('inventory-section') && el.children[0].textContent === heading)!;
    return { container, doc, modal, move, close, buttons, column, state: () => state };
  }

  it('lists Carrying and In Your Locker, stays open after a move, and closes once on Esc', () => {
    const { container, modal, move, close, buttons, column } = mount();
    expect(container.findAll((el) => el.tagName === 'H3').map((el) => el.textContent))
      .toEqual(['Carrying', 'In Your Locker']);
    expect(column('In Your Locker').textContent).not.toContain('Mop');
    const panel = container.findOne((el) => el.classList.contains('stealth-panel'));

    buttons().find((b) => b.textContent === 'Store')!.click();
    expect(move).toHaveBeenCalledExactlyOnceWith('store', { kind: 'tool' });
    expect(column('In Your Locker').textContent).toContain('Mop');
    expect(column('Carrying').textContent).not.toContain('Mop');
    expect(container.findOne((el) => el.classList.contains('stealth-panel'))).toBe(panel);
    expect(container.children).toHaveLength(1);
    expect(close).not.toHaveBeenCalled();

    modal.handleEscape();
    modal.handleEscape();
    expect(close).toHaveBeenCalledOnce();
    expect(container.children).toHaveLength(0);
  });

  it('shows the stored-tool note in the locker column only while a tool is stored', () => {
    const { buttons, column } = mount();
    const note = 'A stored tool still counts as not returned';
    expect(column('In Your Locker').textContent).not.toContain(note);
    buttons().find((b) => b.textContent === 'Store')!.click();
    expect(column('In Your Locker').textContent).toContain(note);
    buttons().find((b) => b.textContent === 'Take')!.click();
    expect(column('In Your Locker').textContent).not.toContain(note);
  });

  it('focuses Close without scrolling, so a tall locker opens at the top', () => {
    const { container, buttons } = mount();
    const close = buttons().at(-1)!;
    expect(container.ownerDocument.activeElement).toBe(close);
    expect(close.focusOptions).toEqual({ preventScroll: true });
  });

  it('keeps keyboard focus on a button after each move', () => {
    const { doc, buttons } = mount();
    expect(doc.activeElement).toBe(buttons().at(-1));
    const first = buttons()[0];
    first.focus();
    first.click();
    expect(doc.activeElement).toBe(buttons()[0]);
    expect(doc.activeElement).not.toBe(first);
    while (buttons().length > 1) {
      const button = buttons()[0];
      button.focus();
      button.click();
      expect(buttons()).toContain(doc.activeElement);
      if (buttons()[0].textContent === 'Take') break;
    }
  });

  it('ignores a button that a refresh has replaced', () => {
    const { move, buttons } = mount();
    const stale = buttons()[0];
    stale.click();
    stale.click();
    expect(move).toHaveBeenCalledOnce();
  });

  it('disables a blocked move and gives the reason', () => {
    const base = stocked();
    base.players[playerId].locker.tool = 'toolkit';
    const { column, move } = mount(base);
    const store = column('Carrying').findOne((el) => el.tagName === 'BUTTON')!;
    expect(store.disabled).toBe(true);
    store.click();
    expect(move).not.toHaveBeenCalled();
    expect(column('Carrying').textContent).toContain('Your locker already holds the Toolkit');
    expect(column('In Your Locker').textContent).toContain('Put back the Mop first');
  });

  it('says so when nothing is carried and nothing is stored', () => {
    const { container, buttons } = mount(empty());
    expect(container.textContent).toContain('You are carrying nothing and your locker is empty.');
    expect(buttons().map((b) => b.textContent)).toEqual(['Close (Esc)']);
  });

  it('a forced close moves nothing', () => {
    const { container } = createContainer();
    const modal = new LockerModal();
    const move = vi.fn();
    const session = createStealthSession<null>(null, () => modal.unmount());
    const state = stocked();
    modal.mount(container as unknown as HTMLElement, buildLockerView(state, playerId), move,
      () => session.finish(null));
    const button = container.findAll((el) => el.tagName === 'BUTTON')[0];
    session.forfeit();
    button.click();
    expect(container.children).toHaveLength(0);
    expect(move).not.toHaveBeenCalled();
  });
});
