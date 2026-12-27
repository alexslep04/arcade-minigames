import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, LockerItem } from '../../src/sim/types';
import { createStealthSession } from '../../src/stealthFlow';
import { LockerModal } from '../../src/ui/lockerModal';
import { buildLockerView } from '../../src/ui/lockerModel';
import { lockerBlockedReason } from '../../src/sim/locker';
import { DISGUISE_CARRY_REFUSAL, DISGUISES, UNIFORM_FIRST_REASON } from '../../src/sim/wardrobe';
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
        pockets: { wallets: [{ id: 'wallet_1_0', cashCents: 500 }], plushies: 2, securityKeys: [], radios: 0, counterfeits: 0 },
        locker: { tool: null, wallets: [{ id: 'wallet_1_1', cashCents: 700 }], plushies: 0, disguises: [], securityKeys: [], cashCents: 0, tickets: 0, counterfeits: 0 },
      },
    },
  }, playerId, 'mop');
}

const empty = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });

describe('buildLockerView', () => {
  it('shows the deed in hand, which cannot be stored', () => {
    const state = empty();
    const view = buildLockerView({ ...state, heist: { ...state.heist, deed: 'hands' } }, playerId);
    expect(view.carrying[0]).toEqual({ item: null, label: 'The Deed', blocked: 'Carry the deed out first' });
  });

  it('lists what is carried beside what is stored', () => {
    const view = buildLockerView(stocked(), playerId);
    expect(view.carrying.map((r) => r.label)).toEqual(
      ['Mop', 'Lost Wallet — $5.00 inside', 'Claw Plushie ×2'],
    );
    expect(view.stored.map((r) => r.label)).toEqual(['Lost Wallet — $7.00 inside']);
    expect(view.carrying.every((r) => r.blocked === null)).toBe(true);
    expect(view.empty).toBe(false);
  });

  it('shows the Cabinet Key by name, free to store', () => {
    const s = withTool(empty(), playerId, 'cabinetKey');
    const [row] = buildLockerView(s, playerId).carrying;
    expect(row.label).toBe('Cabinet Key');
    expect(row.blocked).toBeNull();
  });

  it('shows held glasses with no move, only the reason', () => {
    const s = empty();
    s.jobs.list = [{ id: 'job_0', type: 'collect_glasses', target: 0, status: 'open', progress: 1 }];
    expect(buildLockerView(s, playerId).carrying).toEqual([
      { item: null, label: '1 glass', blocked: 'Finish collecting the glasses first' },
    ]);
  });

  it('shows a held job item by name with no move, only the reason', () => {
    const s = empty();
    s.jobs.list = [{ id: 'job_0', type: 'restock_vending', target: 0, status: 'open', progress: 1 }];
    expect(buildLockerView(s, playerId).carrying).toEqual([
      { item: null, label: 'Drinks Crate', blocked: 'Deliver the drinks crate first' },
    ]);
  });

  it('is empty with nothing carried and nothing stored', () => {
    expect(buildLockerView(empty(), playerId)).toMatchObject({ carrying: [], stored: [], storedToolNote: null, empty: true });
  });

  it('says that a stored tool still counts as not returned', () => {
    const s = stocked();
    expect(buildLockerView(s, playerId).storedToolNote).toBeNull();
    const stored = dispatch(s, { type: 'LOCKER_STORE', playerId, item: { kind: 'tool' } });
    expect(buildLockerView(stored, playerId).storedToolNote)
      .toBe('A stored tool still counts as not returned: $1.00 from your cash next shift.');
  });
});

describe('the locker in V3C2: keys, disguises and the Skimmer', () => {
  /** Shift 2: a valid and an expired key on you, an expired one stored; trench coat and neon tracksuit carried, chef hat stored. */
  function contraband(equipped: 'default' | 'trench_coat' = 'trench_coat'): GameState {
    const base = empty();
    const me = base.players[playerId];
    return {
      ...base,
      shift: 2,
      players: {
        [playerId]: {
          ...me,
          wardrobe: { ...me.wardrobe, unlocked: ['default', 'trench_coat', 'chef_hat', 'neon_shades'], equipped },
          pockets: { ...me.pockets, securityKeys: [{ shift: 2 }, { shift: 1 }] },
          locker: { ...me.locker, disguises: ['chef_hat'], securityKeys: [{ shift: 1 }] },
        },
      },
    };
  }
  const coat = `${DISGUISES.trench_coat.icon} ${DISGUISES.trench_coat.name}`;
  const chef = `${DISGUISES.chef_hat.icon} ${DISGUISES.chef_hat.name}`;
  const neon = `${DISGUISES.neon_shades.icon} ${DISGUISES.neon_shades.name}`;

  it('the locker lists keys and disguises with their reasons', () => {
    const worn = buildLockerView(contraband(), playerId);
    expect(worn.carrying).toEqual([
      { item: { kind: 'disguise', disguiseId: 'trench_coat' }, label: coat, blocked: UNIFORM_FIRST_REASON },
      { item: { kind: 'disguise', disguiseId: 'neon_shades' }, label: neon, blocked: null },
      { item: { kind: 'key', shift: 2 }, label: 'Security Keycard (valid)', blocked: null },
      { item: { kind: 'key', shift: 1 }, label: 'Security Keycard (expired)', blocked: null },
    ]);
    expect(worn.stored).toEqual([
      { item: { kind: 'disguise', disguiseId: 'chef_hat' }, label: chef, blocked: DISGUISE_CARRY_REFUSAL },
      { item: { kind: 'key', shift: 1 }, label: 'Security Keycard (expired)', blocked: null },
    ]);

    // In uniform the coat goes in; then the chef hat can come out.
    const uniform = contraband('default');
    expect(buildLockerView(uniform, playerId).carrying[0].blocked).toBeNull();
    const stored = dispatch(uniform, { type: 'LOCKER_STORE', playerId, item: { kind: 'disguise', disguiseId: 'trench_coat' } });
    const after = buildLockerView(stored, playerId);
    expect(after.carrying.map((r) => r.label)).toEqual([neon, 'Security Keycard (valid)', 'Security Keycard (expired)']);
    expect(after.stored.map((r) => [r.label, r.blocked])).toEqual([
      [chef, null], [coat, null], ['Security Keycard (expired)', null],
    ]);

    // A key row moves that key.
    const keyed = dispatch(uniform, { type: 'LOCKER_STORE', playerId, item: { kind: 'key', shift: 2 } });
    expect(buildLockerView(keyed, playerId).stored.map((r) => r.label))
      .toEqual([chef, 'Security Keycard (expired)', 'Security Keycard (valid)']);
  });

  it('the locker lists one carrying row per carried disguise', () => {
    const rows = (state: GameState) => buildLockerView(state, playerId).carrying
      .filter((r) => r.item?.kind === 'disguise').map((r) => r.label);
    const two = contraband('default');
    expect(rows(two)).toEqual([coat, neon]);
    const one = dispatch(two, { type: 'LOCKER_STORE', playerId, item: { kind: 'disguise', disguiseId: 'trench_coat' } });
    expect(rows(one)).toEqual([neon]);
    const none = dispatch(one, { type: 'LOCKER_STORE', playerId, item: { kind: 'disguise', disguiseId: 'neon_shades' } });
    expect(rows(none)).toEqual([]);
  });

  it('refuses, with a reason, to store a disguise that is not carried', () => {
    const s = contraband('default');
    expect(lockerBlockedReason(s, playerId, 'store', { kind: 'disguise', disguiseId: 'chef_hat' }))
      .toBe("You're not carrying that disguise");
    expect(lockerBlockedReason(s, playerId, 'store', { kind: 'disguise', disguiseId: 'mascot_head' }))
      .toBe("You're not carrying that disguise");
    expect(lockerBlockedReason(s, playerId, 'store', { kind: 'disguise', disguiseId: 'trench_coat' })).toBeNull();
  });

  it('notes that a stored Skimmer stays, and keeps the fine note for any other tool', () => {
    const skimming = withTool(empty(), playerId, 'skimmer');
    expect(buildLockerView(skimming, playerId).carrying.map((r) => r.label)).toEqual(['Skimmer']);
    const stored = dispatch(skimming, { type: 'LOCKER_STORE', playerId, item: { kind: 'tool' } });
    expect(buildLockerView(stored, playerId).storedToolNote).toBe('A stored Skimmer stays here across shifts.');
    const mop = dispatch(withTool(empty(), playerId, 'mop'), { type: 'LOCKER_STORE', playerId, item: { kind: 'tool' } });
    expect(buildLockerView(mop, playerId).storedToolNote)
      .toBe('A stored tool still counts as not returned: $1.00 from your cash next shift.');
  });

  it('the locker notes stored clippers stay across shifts', () => {
    const stored = dispatch(withTool(empty(), playerId, 'wireClippers'),
      { type: 'LOCKER_STORE', playerId, item: { kind: 'tool' } });
    const view = buildLockerView(stored, playerId);
    expect(view.stored.map((r) => r.label)).toEqual(['Wire Clippers']);
    expect(view.storedToolNote).toBe('Stored Wire Clippers stay here across shifts.');
  });

  it('the window shows the rows with Store and Take, blocked ones disabled with their reason', () => {
    const { container } = createContainer();
    let state = contraband();
    const modal = new LockerModal();
    const move = vi.fn((side: Side, item: LockerItem) => {
      state = dispatch(state, { type: side === 'store' ? 'LOCKER_STORE' : 'LOCKER_TAKE', playerId, item });
      return buildLockerView(state, playerId);
    });
    modal.mount(container as unknown as HTMLElement, buildLockerView(state, playerId), move, vi.fn());
    const button = (label: string) => container.findAll((el) => el.tagName === 'BUTTON')
      .find((b) => b.attributes['aria-label'] === label)!;
    expect(button(`Store ${coat}`).disabled).toBe(true);
    expect(button(`Store ${neon}`).disabled).toBe(false);
    expect(button(`Take ${chef}`).disabled).toBe(true);
    expect(container.textContent).toContain(UNIFORM_FIRST_REASON);
    expect(container.textContent).toContain(DISGUISE_CARRY_REFUSAL);
    button('Store Security Keycard (valid)').click();
    expect(move).toHaveBeenCalledExactlyOnceWith('store', { kind: 'key', shift: 2 });
    expect(state.players[playerId].locker.securityKeys).toEqual([{ shift: 1 }, { shift: 2 }]);
  });
});

interface Piles { cash?: number; tickets?: number; fakes?: number }

/** A first shift (quota 500) with nothing but these piles carried and stored. */
function holding(carried: Piles, stored: Piles = {}): GameState {
  const base = empty();
  const me = base.players[playerId];
  return {
    ...base,
    quota: 500,
    tickets: carried.tickets ?? 0,
    players: {
      [playerId]: {
        ...me,
        cashCents: carried.cash ?? 0,
        pockets: { ...me.pockets, counterfeits: carried.fakes ?? 0 },
        locker: {
          ...me.locker, cashCents: stored.cash ?? 0, tickets: stored.tickets ?? 0, counterfeits: stored.fakes ?? 0,
        },
      },
    },
  };
}

describe('the savings rows', () => {
  const row = (state: GameState, kind: 'cash' | 'tickets' | 'counterfeits') =>
    buildLockerView(state, playerId).savings.find((r) => r.kind === kind)!;

  it('always lists cash and tickets, and counterfeits when either side has any', () => {
    const kinds = (state: GameState) => buildLockerView(state, playerId).savings.map((r) => r.kind);
    expect(kinds(holding({}))).toEqual(['cash', 'tickets']);
    expect(kinds(holding({ fakes: 1 }))).toEqual(['cash', 'tickets', 'counterfeits']);
    expect(kinds(holding({}, { fakes: 1 }))).toEqual(['cash', 'tickets', 'counterfeits']);
  });

  it('offers $1, $5 and all of the cash each way, disabling more than there is', () => {
    expect(row(holding({ cash: 350 }, { cash: 1050 }), 'cash')).toEqual({
      kind: 'cash',
      label: 'Cash',
      carried: '$3.50',
      stored: '$10.50',
      store: [
        { label: '$1', item: { kind: 'cash', cents: 100 } },
        { label: '$5', item: null },
        { label: 'All', item: { kind: 'cash', cents: 350 } },
      ],
      take: [
        { label: '$1', item: { kind: 'cash', cents: 100 } },
        { label: '$5', item: { kind: 'cash', cents: 500 } },
        { label: 'All', item: { kind: 'cash', cents: 1050 } },
      ],
      note: null,
    });
    expect(row(holding({}), 'cash').store.map((b) => b.item)).toEqual([null, null, null]);
  });

  it('offers 50, 250, all and the extra tickets, naming the real quota', () => {
    const tickets = row(holding({ tickets: 700 }, { tickets: 50 }), 'tickets');
    expect([tickets.carried, tickets.stored]).toEqual(['700', '50']);
    expect(tickets.store).toEqual([
      { label: '50', item: { kind: 'tickets', count: 50 } },
      { label: '250', item: { kind: 'tickets', count: 250 } },
      { label: 'All', item: { kind: 'tickets', count: 700 } },
      { label: 'Store extra tickets', item: { kind: 'tickets', count: 200 } },
    ]);
    expect(tickets.take.map((b) => b.item)).toEqual([
      { kind: 'tickets', count: 50 }, null, { kind: 'tickets', count: 50 },
    ]);
    expect(tickets.note).toBe('Keeps the 500 you need for quota on you.');
    const later = row({ ...holding({ tickets: 700 }), quota: 1250 }, 'tickets');
    expect(later.note).toBe("You're not over quota yet.");
    expect(row({ ...holding({ tickets: 1300 }), quota: 1250 }, 'tickets').note)
      .toBe(`Keeps the ${(1250).toLocaleString()} you need for quota on you.`);
    expect(row(holding({ tickets: 500 }), 'tickets').note).toBe("You're not over quota yet.");
    expect(later.store[3]).toEqual({ label: 'Store extra tickets', item: null });
  });

  it('offers 100, 500 and all of the counterfeits', () => {
    const fakes = row(holding({ fakes: 600 }), 'counterfeits');
    expect(fakes.store.map((b) => b.label)).toEqual(['100', '500', 'All']);
    expect(fakes.store.map((b) => b.item)).toEqual(
      [100, 500, 600].map((count) => ({ kind: 'counterfeits', count })));
    expect(fakes.take.map((b) => b.item)).toEqual([null, null, null]);
  });

  it('is not empty while savings are carried or stored', () => {
    expect(buildLockerView(holding({}), playerId).empty).toBe(true);
    for (const piles of [{ cash: 50 }, { tickets: 1 }, { fakes: 1 }]) {
      expect(buildLockerView(holding({}, piles), playerId).empty).toBe(false);
      expect(buildLockerView(holding(piles), playerId).empty).toBe(false);
    }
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
    // The savings buttons are always there: these are the item columns' and Close.
    const savings = () => container.findAll((el) => el.classList.contains('locker-step'));
    const buttons = () => container.findAll((el) => el.tagName === 'BUTTON' && !el.classList.contains('locker-step'));
    const step = (label: string) => savings().find((b) => b.attributes['aria-label'] === label)!;
    const column = (heading: string) => container.findOne((el) =>
      el.classList.contains('inventory-section') && el.children[0].textContent === heading)!;
    return { container, doc, modal, move, close, buttons, savings, step, column, state: () => state };
  }

  it('lists Carrying and In Your Locker, stays open after a move, and closes once on Esc', () => {
    const { container, modal, move, close, buttons, column } = mount();
    expect(container.findAll((el) => el.tagName === 'H3').map((el) => el.textContent))
      .toEqual(['Cash and Tickets', 'Carrying', 'In Your Locker']);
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

  it('Store extra tickets keeps the quota on you', () => {
    const { container, step, move, state } = mount(holding({ tickets: 700 }));
    expect(container.textContent).toContain('Keeps the 500 you need for quota on you.');
    step('Store extra tickets').click();
    expect(move).toHaveBeenCalledExactlyOnceWith('store', { kind: 'tickets', count: 200 });
    expect([state().tickets, state().players[playerId].locker.tickets]).toEqual([500, 200]);
    expect(step('Store extra tickets').disabled).toBe(true);
    expect(container.textContent).toContain("You're not over quota yet.");
  });

  it('stores and takes cash, tickets and counterfeits, with what is too much disabled', () => {
    const { step, move, state } = mount(holding({ cash: 350, fakes: 600 }, { tickets: 260 }));
    expect(step('Store $5 — Cash').disabled).toBe(true);
    step('Store $5 — Cash').click();
    expect(move).not.toHaveBeenCalled();
    step('Store $1 — Cash').click();
    step('Take 250 — Tickets').click();
    step('Store All — Counterfeit Tickets').click();
    const { cashCents, pockets, locker } = state().players[playerId];
    expect([cashCents, locker.cashCents]).toEqual([250, 100]);
    expect([state().tickets, locker.tickets]).toEqual([250, 10]);
    expect([pockets.counterfeits, locker.counterfeits]).toEqual([0, 600]);
  });

  it('puts the savings above the columns and never calls a locker with savings empty', () => {
    const { container, column } = mount(holding({}, { cash: 400 }));
    expect(container.findAll((el) => el.tagName === 'H3').map((el) => el.textContent))
      .toEqual(['Cash and Tickets', 'Carrying', 'In Your Locker']);
    expect(container.textContent).not.toContain('your locker is empty');
    expect(column('In Your Locker').textContent).toBe('In Your LockerNothing else');
    expect(column('Carrying').textContent).toBe('CarryingNothing');
  });

  /** Enter on the focused button, as a browser does it: keydown bubbles, and clicks unless prevented. */
  function pressEnter(doc: ReturnType<typeof mount>['doc'], repeat = false, key = 'Enter'): void {
    const target = doc.activeElement as unknown as ReturnType<typeof createContainer>['container'];
    let prevented = false;
    const event = { key, repeat, target, preventDefault: () => { prevented = true; } };
    for (let el: typeof target | null = target; el; el = el.parentElement) {
      for (const listener of el.listeners.keydown ?? []) listener(event);
    }
    if (!prevented) target.click();
  }

  it('keeps focus on a pressed step that still works, else moves it to Close', () => {
    const { doc, step, buttons } = mount(holding({ cash: 250 }, { tickets: 60 }));
    const press = (label: string) => { step(label).focus(); step(label).click(); };
    press('Store $1 — Cash');
    expect(doc.activeElement).toBe(step('Store $1 — Cash'));
    press('Store $1 — Cash');
    // 50 cents left: All still stores, but the focus never goes to another savings button.
    expect(step('Store All — Cash').disabled).toBe(false);
    expect(doc.activeElement).toBe(buttons().at(-1));
    press('Take 50 — Tickets');
    expect(doc.activeElement).toBe(buttons().at(-1));
  });

  it('a second Enter after Store extra tickets closes, with the quota still carried', () => {
    const { doc, step, move, close, state } = mount(holding({ tickets: 700 }));
    step('Store extra tickets').focus();
    pressEnter(doc);
    pressEnter(doc);
    expect(move).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect([state().tickets, state().players[playerId].locker.tickets]).toEqual([500, 200]);
  });

  it('a second Enter after storing all the cash takes nothing back', () => {
    const { doc, step, move, close, state } = mount(holding({ cash: 850 }));
    step('Store All — Cash').focus();
    pressEnter(doc);
    pressEnter(doc);
    expect(move).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(state().players[playerId].locker.cashCents).toBe(850);
  });

  it.each(['Enter', ' '])('a held key (%j) moves once and does not close the window', (key) => {
    for (const label of ['Store 50 — Tickets', 'Store extra tickets', 'Store Claw Plushie ×2']) {
      const { container, doc, move, close } = mount({ ...stocked(), quota: 500, tickets: 700 });
      container.findOne((el) => el.attributes['aria-label'] === label)!.focus();
      pressEnter(doc, false, key);
      for (let i = 0; i < 5; i++) pressEnter(doc, true, key);
      expect(move, label).toHaveBeenCalledOnce();
      expect(close, label).not.toHaveBeenCalled();
    }
  });

  it('the last item moved never sends the focus to a savings button', () => {
    const { doc, buttons } = mount({ ...withTool(empty(), playerId, 'mop'), tickets: 700 });
    buttons()[0].focus();
    buttons()[0].click();
    expect(doc.activeElement).toBe(buttons()[0]);
    expect(buttons()[0].textContent).toBe('Take');
  });

  it('keeps focus on an item there is more than one of', () => {
    const start = stocked();
    const { doc, buttons, step } = mount({ ...start, tickets: 60 });
    step('Store 50 — Tickets').click();
    const plushie = () => buttons().find((b) => b.attributes['aria-label']?.startsWith('Store Claw Plushie'))!;
    plushie().focus();
    plushie().click();
    expect(doc.activeElement).toBe(plushie());
  });

  it('a forced close moves nothing', () => {
    const { container } = createContainer();
    const modal = new LockerModal();
    const move = vi.fn();
    const session = createStealthSession<null>(null, () => modal.unmount());
    const state = stocked();
    modal.mount(container as unknown as HTMLElement, buildLockerView(state, playerId), move,
      () => session.finish(null));
    const button = container.findAll((el) => el.tagName === 'BUTTON' && !el.disabled)[0];
    session.forfeit();
    button.click();
    expect(container.children).toHaveLength(0);
    expect(move).not.toHaveBeenCalled();
  });
});
