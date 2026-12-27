import { describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { buildEndingView, type EndingKind } from '../../src/ui/endingModel';
import { EndingScreen } from '../../src/ui/endingScreen';
import { UpgradeShopModal } from '../../src/ui/upgradeShop';
import { withCash } from '../sim/testHelpers';
import { createContainer } from './mockDom';

const playerId = LOCAL_PLAYER_ID;
type El = ReturnType<typeof createContainer>['container'];

/** The break before shift 5, with three payments made, the money for the fourth and some totals. */
function lastPaymentDue(): GameState {
  const base = withCash(createInitialState(() => 0.5), 30_000);
  return {
    ...base,
    shift: 5,
    totalTicketsEarned: 12_345,
    runTotals: { cashEarnedCents: 123_450, jobsDone: 17, timesCaught: 2 },
    deed: { payments: 3, paidThisBreak: false, quotaStep: 2, owner: null },
  };
}

const press = (el: El, detail = 1) => {
  for (const cb of el.listeners.click) cb({ target: el, detail });
};
const byClass = (root: El, name: string) => root.findOne((el) => el.classList.contains(name));
const buttons = (root: El) => root.findAll((el) => el.tagName === 'BUTTON');

function openScreen(how: EndingKind = 'bought') {
  const { doc, container } = createContainer();
  const screen = new EndingScreen(container as unknown as HTMLElement);
  const onKeepPlaying = vi.fn();
  const onNewRun = vi.fn();
  const view = buildEndingView(lastPaymentDue(), how);
  screen.show(view, { onKeepPlaying, onNewRun });
  const [keep, restart] = buttons(container);
  return { doc, container, screen, view, onKeepPlaying, onNewRun, keep, restart, panel: byClass(container, 'ending-panel')! };
}

describe('buildEndingView', () => {
  it('says how it was won, in a few lines', () => {
    const bought = buildEndingView(lastPaymentDue(), 'bought');
    expect(bought.title).toBe('THE ARCADE IS YOURS');
    expect(bought.lines[0]).toBe('The boss signs it over to you.');
    const stolen = buildEndingView(lastPaymentDue(), 'stolen');
    expect(stolen.title).toBe('YOU WALKED OUT WITH THE DEED');
    expect(stolen.lines[0]).toBe('The boss has nothing left to sell.');
    for (const { lines } of [bought, stolen]) {
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.length).toBeLessThanOrEqual(3);
    }
  });

  it("gives the run's five totals", () => {
    const totals = [
      { label: 'Shifts worked', value: '4' },
      { label: 'Cash earned', value: '$1,234.50' },
      { label: 'Tickets won', value: '12,345' },
      { label: 'Jobs done', value: '17' },
      { label: 'Times caught', value: '2' },
    ];
    expect(buildEndingView(lastPaymentDue(), 'bought').totals).toEqual(totals);
    // The shift the deed was carried out of counts.
    expect(buildEndingView({ ...lastPaymentDue(), phase: 'report' }, 'stolen').totals)
      .toEqual([{ label: 'Shifts worked', value: '5' }, ...totals.slice(1)]);
  });
});

describe('EndingScreen', () => {
  it.each(['bought', 'stolen'] as const)('shows the %s ending: its drawing, text, totals and two buttons', (how) => {
    const { container, panel, view, keep, restart, screen } = openScreen(how);
    expect(screen.isOpen()).toBe(true);
    expect([panel.attributes.role, panel.attributes['aria-modal'], panel.attributes['aria-label']])
      .toEqual(['dialog', 'true', view.title]);
    expect(byClass(panel, 'ending-title')!.textContent).toBe(view.title);
    expect(panel.findAll((el) => el.classList.contains('ending-line')).map((el) => el.textContent)).toEqual(view.lines);
    expect(panel.findAll((el) => el.classList.contains('ending-total')).map((row) => row.children.map((el) => el.textContent)))
      .toEqual(view.totals.map(({ label, value }) => [label, value]));
    expect(byClass(panel, `ending-art--${how}`)).toBeDefined();
    expect(container.findAll((el) => ['IMG', 'CANVAS'].includes(el.tagName))).toEqual([]);
    expect([keep.textContent, restart.textContent, buttons(container).length]).toEqual(['Keep playing', 'New run', 2]);
  });

  it('either button closes it, then does its one thing, once', () => {
    for (const which of ['keep', 'restart'] as const) {
      const s = openScreen();
      const [mine, other] = which === 'keep' ? [s.onKeepPlaying, s.onNewRun] : [s.onNewRun, s.onKeepPlaying];
      mine.mockImplementation(() => expect(s.screen.isOpen()).toBe(false));
      press(s[which]);
      expect(s.container.children).toEqual([]);
      for (const detail of [1, 2, 0]) press(s[which], detail);
      press(which === 'keep' ? s.restart : s.keep);
      expect([mine.mock.calls.length, other.mock.calls.length]).toEqual([1, 0]);
    }
  });

  it('takes a press from the keyboard, but not the later clicks of a double click from the screen before', () => {
    const s = openScreen();
    for (const detail of [2, 3]) {
      press(s.keep, detail);
      press(s.restart, detail);
    }
    expect([s.onKeepPlaying.mock.calls.length, s.onNewRun.mock.calls.length, s.screen.isOpen()]).toEqual([0, 0, true]);
    press(s.keep, 0);
    expect(s.onKeepPlaying).toHaveBeenCalledTimes(1);
  });

  it('opens with the focus on no button, and a held Enter or Space presses none', () => {
    const { doc, panel } = openScreen();
    expect(doc.activeElement).toBe(panel);
    expect((panel as unknown as HTMLElement).tabIndex).toBe(-1);
    const key = (name: string, repeat: boolean) => {
      const preventDefault = vi.fn();
      for (const cb of panel.listeners.keydown) cb({ key: name, repeat, preventDefault });
      return preventDefault.mock.calls.length;
    };
    expect([key('Enter', true), key(' ', true), key('Enter', false), key('Tab', true)]).toEqual([1, 1, 0, 0]);
  });

  it('nothing but its two buttons closes it: not Escape, not a click beside the window', () => {
    const { container, panel, screen } = openScreen();
    for (const el of container.findAll((node) => node.tagName !== 'BUTTON')) {
      for (const cb of el.listeners.keydown ?? []) cb({ key: 'Escape', repeat: false, preventDefault: vi.fn(), target: panel });
      expect([el.className, el.listeners.click]).toEqual([el.className, undefined]);
    }
    expect(screen.isOpen()).toBe(true);
  });

  it('is one window however often it is shown, and can open again in a later run', () => {
    const s = openScreen();
    const again = vi.fn();
    s.screen.show(buildEndingView(lastPaymentDue(), 'stolen'), { onKeepPlaying: again, onNewRun: again });
    expect(s.container.children.length).toBe(1);
    expect(byClass(s.container, 'ending-title')!.textContent).toBe('THE ARCADE IS YOURS');
    press(s.restart);
    expect([again.mock.calls.length, s.onNewRun.mock.calls.length]).toEqual([0, 1]);
    s.screen.show(s.view, { onKeepPlaying: again, onNewRun: again });
    expect([s.screen.isOpen(), s.container.children.length]).toEqual([true, 1]);
    s.screen.close();
    s.screen.close();
    expect([s.screen.isOpen(), s.container.children.length, again.mock.calls.length]).toEqual([false, 0, 0]);
  });
});

describe('buying the arcade', () => {
  /** The shop and the ending, wired to the rules as main.ts wires them. */
  function openShop() {
    const { doc, container } = createContainer();
    const shop = new UpgradeShopModal();
    const screen = new EndingScreen(container as unknown as HTMLElement);
    const shows = vi.spyOn(screen, 'show');
    let state = lastPaymentDue();
    const onBuy = vi.fn();
    const onClose = vi.fn();
    const onNewRun = vi.fn();
    shop.mount(container as unknown as HTMLElement, onBuy, onClose, vi.fn(), () => {
      const before = state;
      state = dispatch(state, { type: 'DEED_PAY', playerId });
      if (state === before) return;
      const { owner } = state.deed;
      if (owner === null) {
        shop.showDeedPaid(state, playerId);
        return;
      }
      shop.close();
      screen.show(buildEndingView(state, owner), {
        onKeepPlaying: () => {
          shop.open(state, playerId);
          shop.showDeedPaid(state, playerId);
        },
        onNewRun,
      });
    });
    shop.open(state, playerId);
    const pay = byClass(container, 'shop-deed-pay')!;
    pay.focus();
    return { doc, container, shop, screen, shows, onBuy, onClose, onNewRun, pay, state: () => state };
  }

  it('the fourth payment opens the ending once, with the shop shut behind it', () => {
    const s = openShop();
    for (const detail of [1, 2, 3, 1, 0]) press(s.pay, detail);
    expect(s.shows).toHaveBeenCalledTimes(1);
    expect([s.screen.isOpen(), s.shop.isOpen()]).toEqual([true, false]);
    expect(byClass(s.container, 'ending-title')!.textContent).toBe('THE ARCADE IS YOURS');
    expect(byClass(s.container, 'ending-total')!.textContent).toBe('Shifts worked4');
    expect(s.doc.activeElement).toBe(byClass(s.container, 'ending-panel'));
    // The second click of the one that paid lands on whatever is there now.
    const ending = byClass(s.container, 'ending-overlay')!;
    for (const button of buttons(ending)) press(button, 2);
    expect([s.screen.isOpen(), s.onNewRun.mock.calls.length]).toEqual([true, 0]);
  });

  it('Keep playing goes back to the shop as won, focus and all, and its second click does nothing there', () => {
    const s = openShop();
    press(s.pay);
    press(buttons(byClass(s.container, 'ending-overlay')!)[0]);
    expect([s.screen.isOpen(), s.shop.isOpen()]).toEqual([false, true]);
    expect(byClass(s.container, 'shop-deed-won')!.textContent).toBe('You bought the arcade. Every perk is on.');
    expect(byClass(s.container, 'shop-notice')!.textContent).toBe('Payment 4 of 4 made. The arcade is yours.');
    expect(s.doc.activeElement).toBe(byClass(s.container, 'shop-panel'));
    const overlay = s.container.children[0];
    for (const button of buttons(overlay)) press(button, 2);
    press(overlay, 2);
    expect([s.onBuy.mock.calls.length, s.onClose.mock.calls.length, s.shop.isOpen()]).toEqual([0, 0, true]);
    // Nothing left to buy, so no second ending.
    const won = s.state();
    press(s.pay);
    expect([s.state() === won, s.shows.mock.calls.length]).toEqual([true, 1]);
  });

  it('New run asks for the restart and leaves the shop shut', () => {
    const s = openShop();
    press(s.pay);
    press(buttons(byClass(s.container, 'ending-overlay')!)[1]);
    expect([s.onNewRun.mock.calls.length, s.screen.isOpen(), s.shop.isOpen()]).toEqual([1, false, false]);
  });
});
