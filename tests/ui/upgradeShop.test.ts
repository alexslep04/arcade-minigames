import { describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { COUNTERFEITS_CAUGHT_TEXT } from '../../src/ui/upgradePaymentModel';
import { UpgradeShopModal } from '../../src/ui/upgradeShop';
import { createContainer } from './mockDom';

interface Piles { tickets?: number; fakes?: number }

function owning(carried: Piles, stored: Piles = {}): GameState {
  const base = createInitialState(() => 0.5);
  const me = base.players[LOCAL_PLAYER_ID];
  return {
    ...base,
    tickets: carried.tickets ?? 0,
    players: {
      [LOCAL_PLAYER_ID]: {
        ...me,
        pockets: { ...me.pockets, counterfeits: carried.fakes ?? 0 },
        locker: { ...me.locker, tickets: stored.tickets ?? 0, counterfeits: stored.fakes ?? 0 },
      },
    },
  };
}

function openShop(state: GameState) {
  const { doc, container } = createContainer();
  const shop = new UpgradeShopModal();
  const onBuy = vi.fn();
  const onClose = vi.fn();
  shop.mount(container as unknown as HTMLElement, onBuy, onClose);
  shop.open(state, LOCAL_PLAYER_ID);
  const byClass = (name: string) => container.findOne((el) => el.classList.contains(name))!;
  const button = (text: string) => container.findOne((el) => el.tagName === 'BUTTON' && el.textContent === text)!;
  const slider = byClass('shop-payment-slider') as ReturnType<typeof byClass> &
    { value: string; min: string; max: string; step: string; id: string };
  return {
    doc, container, shop, onBuy, onClose, byClass, button, slider,
    /** Ticket Printer, 500 at level 1. */
    buy: byClass('shop-buy-btn'),
    paying: () => !byClass('shop-payment').classList.contains('is-hidden'),
    shopping: () => !byClass('shop-grid').classList.contains('is-hidden'),
    drag: (to: number) => {
      slider.value = String(to);
      for (const cb of slider.listeners.input) cb({ target: slider });
    },
  };
}

describe('UpgradeShopModal, paying with counterfeits', () => {
  it('with none owned, Buy buys at once and nothing about them is shown', () => {
    const s = openShop(owning({ tickets: 500 }));
    s.buy.click();
    expect(s.onBuy.mock.calls).toEqual([['ticket_printer', 0]]);
    expect(s.paying()).toBe(false);
    expect(s.byClass('shop-fakes').classList.contains('is-hidden')).toBe(true);
  });

  it('with some, Buy opens the payment step at the most that is safe, and Pay offers it', () => {
    const s = openShop(owning({ tickets: 500, fakes: 100 }, { fakes: 900 }));
    s.buy.click();
    expect(s.onBuy).not.toHaveBeenCalled();
    expect([s.paying(), s.shopping()]).toEqual([true, false]);
    expect([s.slider.min, s.slider.max, s.slider.step, s.slider.value]).toEqual(['0', '500', '1', '250']);
    expect(s.doc.activeElement).toBe(s.slider);
    expect(s.byClass('shop-payment-risk').textContent).toBe('No risk');
    s.button('Pay').click();
    expect(s.onBuy.mock.calls).toEqual([['ticket_printer', 250]]);
  });

  it('dragging updates the amounts and the risk, and rebuilds nothing', () => {
    const s = openShop(owning({ tickets: 500, fakes: 500 }));
    s.buy.click();
    const before = s.container.findAll(() => true);
    s.drag(400);
    expect(s.byClass('shop-payment-amounts').textContent).toBe('400 counterfeit + 100 real');
    expect(s.byClass('shop-payment-risk').textContent).toBe('45% chance of being caught');
    expect(s.slider.attributes['aria-valuetext']).toBe('400 counterfeit + 100 real. 45% chance of being caught');
    expect(s.slider.value).toBe('400');
    const after = s.container.findAll(() => true);
    expect(after.length).toBe(before.length);
    expect(after.every((el, i) => el === before[i])).toBe(true);
    expect(s.doc.activeElement).toBe(s.slider);
    s.button('Pay').click();
    expect(s.onBuy).toHaveBeenCalledWith('ticket_printer', 400);
  });

  it('labels the slider', () => {
    const s = openShop(owning({ fakes: 500 }));
    const label = s.container.findOne((el) => el.tagName === 'LABEL') as unknown as HTMLLabelElement;
    expect(label.htmlFor).toBe(s.slider.id);
    expect(label.textContent).toBe('Counterfeit tickets to use');
  });

  it('enables Buy for what only fakes can cover, and shows both piles in and out of the step', () => {
    const s = openShop(owning({ tickets: 100, fakes: 50 }, { fakes: 350 }));
    expect(s.buy.disabled).toBe(false);
    const piles = () => [s.byClass('shop-balance').textContent, s.byClass('shop-fakes').textContent];
    const shown = ['🎟️ Tickets: 100', 'Counterfeits: 400 (50 on you, 350 in your locker)'];
    expect(piles()).toEqual(shown);
    s.buy.click();
    expect(piles()).toEqual(shown);
    expect([s.slider.min, s.slider.max]).toEqual(['400', '400']);
    s.shop.update(owning({ tickets: 100, fakes: 399 }), LOCAL_PLAYER_ID);
    expect(s.buy.disabled).toBe(true);
  });

  it('Back and Escape leave the step first; Escape does nothing more in the shop itself', () => {
    const s = openShop(owning({ tickets: 500, fakes: 500 }));
    s.buy.click();
    s.button('Back').click();
    expect([s.paying(), s.shopping(), s.doc.activeElement === s.buy]).toEqual([false, true, true]);
    s.buy.click();
    expect(s.shop.leavePayment()).toBe(true);
    expect([s.paying(), s.shopping(), s.shop.isOpen()]).toEqual([false, true, true]);
    expect(s.shop.leavePayment()).toBe(false);
    expect(s.onBuy).not.toHaveBeenCalled();
  });

  it('closing leaves no step and no message behind', () => {
    const state = owning({ tickets: 500, fakes: 500 });
    const s = openShop(state);
    s.shop.showOutcome(state, LOCAL_PLAYER_ID, 'ticket_printer', 'refused');
    s.buy.click();
    s.shop.close();
    expect(s.shop.leavePayment()).toBe(false);
    s.shop.open(state, LOCAL_PLAYER_ID);
    expect([s.paying(), s.shopping(), s.byClass('shop-notice').textContent]).toEqual([false, true, '']);
  });

  it('shows what happened in the shop, and leaves the focus on no button, so a second press does nothing', () => {
    const s = openShop(owning({ tickets: 500, fakes: 500 }));
    s.buy.click();
    s.button('Pay').click();
    s.shop.showOutcome(owning({ tickets: 500 }), LOCAL_PLAYER_ID, 'ticket_printer', 'caught');
    expect(s.byClass('shop-notice').textContent).toBe(COUNTERFEITS_CAUGHT_TEXT);
    expect(s.byClass('shop-notice').attributes.role).toBe('status');
    expect([s.paying(), s.shopping()]).toEqual([false, true]);
    expect(s.doc.activeElement).toBe(s.byClass('shop-panel'));
  });

  it('the second half of a double click presses nothing new', () => {
    const s = openShop(owning({ tickets: 500, fakes: 500 }));
    s.buy.click();
    const second = (el: typeof s.buy) => { for (const cb of el.listeners.click) cb({ target: el, detail: 2 }); };
    second(s.button('Pay'));
    expect(s.onBuy).not.toHaveBeenCalled();
    s.button('Pay').click();
    s.shop.showOutcome(owning({ tickets: 500 }), LOCAL_PLAYER_ID, 'ticket_printer', 'caught');
    second(s.buy);
    expect(s.onBuy).toHaveBeenCalledTimes(1);
    // Quick presses on the same button still count.
    s.buy.click();
    second(s.buy);
    expect(s.onBuy).toHaveBeenCalledTimes(3);
  });

  describe('the second click of a double click', () => {
    type Shop = ReturnType<typeof openShop>;
    type El = Shop['buy'];
    const fire = (el: El, type: string, detail: number) => {
      const event = { target: el, detail, preventDefault: vi.fn() };
      for (const cb of el.listeners[type] ?? []) cb(event);
      return event.preventDefault;
    };
    const overlay = (s: Shop) => s.byClass('ptw-modal-overlay');
    const afterBuy = () => {
      const s = openShop(owning({ tickets: 5000, fakes: 1000 }));
      s.buy.click();
      return s;
    };
    const afterPay = () => {
      const s = afterBuy();
      s.button('Pay').click();
      s.shop.showOutcome(owning({ tickets: 5000 }), LOCAL_PLAYER_ID, 'ticket_printer', 'caught');
      return s;
    };

    it.each([['Buy', afterBuy], ['Pay', afterPay]])('after %s closes nothing', (_name, press) => {
      const s = press();
      fire(s.button('Close (Esc)'), 'click', 2);
      fire(overlay(s), 'pointerdown', 0);
      fire(overlay(s), 'click', 2);
      expect(s.onClose).not.toHaveBeenCalled();
      // A click of its own still does.
      fire(s.button('Close (Esc)'), 'click', 1);
      fire(overlay(s), 'click', 1);
      expect(s.onClose).toHaveBeenCalledTimes(2);
    });

    it('after Buy presses neither Pay nor Back', () => {
      const s = afterBuy();
      fire(s.button('Pay'), 'click', 2);
      fire(s.button('Back'), 'click', 2);
      expect(s.onBuy).not.toHaveBeenCalled();
      expect(s.paying()).toBe(true);
    });

    it('after Pay buys nothing, on any card', () => {
      const s = afterPay();
      const cards = s.container.findAll((el) => el.classList.contains('shop-buy-btn'));
      for (const buy of cards) fire(buy, 'click', 2);
      expect(s.onBuy).toHaveBeenCalledTimes(1);
      expect(s.paying()).toBe(false);
    });

    it('after Buy leaves the slider where it started', () => {
      const s = afterBuy();
      expect(fire(s.slider, 'mousedown', 2)).toHaveBeenCalled();
      expect(s.slider.value).toBe('250');
      // The slider's own presses, double ones included, work.
      expect(fire(s.slider, 'mousedown', 1)).not.toHaveBeenCalled();
      expect(fire(s.slider, 'mousedown', 2)).not.toHaveBeenCalled();
    });
  });

  it('a drag that ends on the backdrop does not close the shop; a click there does', () => {
    const s = openShop(owning({ tickets: 500, fakes: 500 }));
    s.buy.click();
    const overlay = s.byClass('ptw-modal-overlay');
    for (const cb of overlay.listeners.pointerdown) cb({ target: s.slider });
    overlay.click();
    expect(s.onClose).not.toHaveBeenCalled();
    for (const cb of overlay.listeners.pointerdown) cb({ target: overlay });
    overlay.click();
    expect(s.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('UpgradeShopModal, buying the arcade', () => {
  /** A break with `payments` made, $`dollars` carried, and these tickets and fakes. */
  const withDeed = (payments: 0 | 1 | 2 | 3, dollars: number, piles: Piles = {}): GameState => {
    const base = owning(piles);
    const me = base.players[LOCAL_PLAYER_ID];
    return {
      ...base,
      shift: 3,
      quota: 1150,
      deed: { ...base.deed, payments, quotaStep: 3 },
      players: { [LOCAL_PLAYER_ID]: { ...me, cashCents: dollars * 100 } },
    };
  };

  /** The shop, wired to the rules as main.ts wires it. */
  function openDeed(initial: GameState) {
    const { doc, container } = createContainer();
    const shop = new UpgradeShopModal();
    let state = initial;
    const onBuy = vi.fn();
    const onPayDeed = vi.fn(() => {
      const before = state;
      state = dispatch(state, { type: 'DEED_PAY', playerId: LOCAL_PLAYER_ID });
      if (state !== before) shop.showDeedPaid(state, LOCAL_PLAYER_ID);
    });
    shop.mount(container as unknown as HTMLElement, onBuy, vi.fn(), vi.fn(), onPayDeed);
    shop.open(state, LOCAL_PLAYER_ID);
    const byClass = (name: string) => container.findOne((el) => el.classList.contains(name))!;
    const shown = (name: string) => !byClass(name).classList.contains('is-hidden');
    return {
      doc, container, shop, onBuy, onPayDeed, byClass, shown,
      pay: byClass('shop-deed-pay'),
      text: (name: string) => (shown(name) ? byClass(name).textContent : null),
      state: () => state,
    };
  }
  type Deed = ReturnType<typeof openDeed>;
  const press = (el: Deed['pay'], detail: number) => {
    for (const cb of el.listeners.click) cb({ target: el, detail });
  };
  const off = (s: Deed) => s.pay.attributes['aria-disabled'];

  it('stands above the upgrades with its title, the four payments and what is paid', () => {
    const s = openDeed(withDeed(1, 250));
    const body = s.byClass('shop-body');
    expect(body.children.indexOf(s.byClass('shop-deed'))).toBeLessThan(body.children.indexOf(s.byClass('shop-grid')));
    expect(s.byClass('shop-deed-title').textContent).toBe('Buy the Arcade');
    expect(s.text('shop-deed-paid')).toBe('$250 of $1,000 paid');
    const rows = s.container.findAll((el) => el.classList.contains('shop-deed-row'));
    expect(rows.map((row) => row.children.map((el) => el.textContent))).toEqual([
      ['Payment 1', 'Paid', 'Your first 3 games each shift are free'],
      ['Payment 2', 'Next', '+25% job pay'],
      ['Payment 3', 'Later', 'The first catch each shift brings no following guard, and the heist opens'],
      ['Payment 4', 'Later', 'The arcade is yours'],
    ]);
    expect(s.pay.textContent).toBe('Pay $250');
    expect(s.text('shop-deed-quota')).toBe('Your next quota goes back to 500.');
    expect([off(s), s.text('shop-deed-refusal')]).toEqual(['false', '']);
  });

  it('short of cash it says so and a press does nothing', () => {
    const s = openDeed(withDeed(0, 249));
    expect([off(s), s.text('shop-deed-refusal')]).toEqual(['true', 'Not enough cash']);
    press(s.pay, 1);
    expect(s.onPayDeed).not.toHaveBeenCalled();
  });

  it('pays once a break however often it is pressed, and shows the cash, quota and reason after', () => {
    const s = openDeed(withDeed(0, 1000));
    s.pay.focus();
    const before = s.container.findAll(() => true);
    for (const detail of [1, 2, 3, 1, 0]) press(s.pay, detail);
    expect(s.onPayDeed).toHaveBeenCalledTimes(1);
    expect(s.state().players[LOCAL_PLAYER_ID].cashCents).toBe(75_000);
    expect(s.text('shop-deed-cash')).toBe('Cash: $750.00');
    expect(s.text('shop-deed-paid')).toBe('$250 of $1,000 paid');
    expect(s.text('shop-deed-quota')).toBe('Your next quota is 500.');
    expect([off(s), s.text('shop-deed-refusal')]).toEqual(['true', 'One payment between shifts']);
    expect(s.byClass('shop-notice').textContent).toBe('Payment 1 of 4 made. Your first 3 games each shift are free.');
    // Nothing was rebuilt and the focus stayed, on a button that can still hold it.
    const after = s.container.findAll(() => true);
    expect(after.length).toBe(before.length);
    expect(after.every((el, i) => el === before[i])).toBe(true);
    expect([s.doc.activeElement === s.pay, s.pay.disabled]).toEqual([true, false]);
  });

  it('the second half of a double click on Pay buys no upgrade, nor does one on Buy pay', () => {
    const s = openDeed(withDeed(0, 1000, { tickets: 5000 }));
    press(s.pay, 1);
    press(s.byClass('shop-buy-btn'), 2);
    expect(s.onBuy).not.toHaveBeenCalled();
    const other = openDeed(withDeed(0, 1000, { tickets: 5000 }));
    press(other.byClass('shop-buy-btn'), 1);
    press(other.pay, 2);
    expect(other.onPayDeed).not.toHaveBeenCalled();
  });

  it('leaves the screen while counterfeits are being offered, and comes back after', () => {
    const s = openDeed(withDeed(2, 1000, { tickets: 500, fakes: 500 }));
    s.byClass('shop-buy-btn').click();
    expect([s.shown('shop-payment'), s.shown('shop-deed'), s.shown('shop-grid')]).toEqual([true, false, false]);
    s.shop.update(s.state(), LOCAL_PLAYER_ID);
    expect(s.shown('shop-deed')).toBe(false);
    expect(s.shop.leavePayment()).toBe(true);
    expect([s.shown('shop-payment'), s.shown('shop-deed'), s.shown('shop-grid')]).toEqual([false, true, true]);
    s.byClass('shop-buy-btn').click();
    s.shop.close();
    s.shop.open(s.state(), LOCAL_PLAYER_ID);
    expect(s.shown('shop-deed')).toBe(true);
  });

  it('shows the boss stalling after the third payment', () => {
    const s = openDeed(withDeed(2, 250));
    expect(s.text('shop-deed-boss')).toBeNull();
    press(s.pay, 1);
    expect(s.byClass('shop-deed-boss').children.map((line) => line.textContent)).toEqual([
      'The Boss: "The last papers? My lawyer is on vacation. Ask me again after the next shift."',
      'Two ways to finish: pay the last $250, or steal the deed from the casino vault.',
    ]);
  });

  it('from the next break on shows only the two ways to finish, with no empty line', () => {
    const s = openDeed(withDeed(3, 250));
    expect(off(s)).toBe('false');
    const lines = () => s.byClass('shop-deed-boss').children
      .filter((line) => !line.classList.contains('is-hidden')).map((line) => line.textContent);
    expect(lines()).toEqual(['Two ways to finish: pay the last $250, or steal the deed from the casino vault.']);
    // A new run's third payment brings his quote back.
    const base = withDeed(3, 0);
    s.shop.update({ ...base, deed: { ...base.deed, paidThisBreak: true } }, LOCAL_PLAYER_ID);
    expect(lines()).toHaveLength(2);
  });

  it('the fourth payment says the arcade was bought and takes the button away, focus and all', () => {
    const s = openDeed(withDeed(3, 250));
    s.pay.focus();
    press(s.pay, 1);
    expect(s.text('shop-deed-won')).toBe('You bought the arcade. Every perk is on.');
    expect([s.shown('shop-deed-actions'), s.shown('shop-deed-boss')]).toEqual([false, false]);
    expect(s.doc.activeElement).toBe(s.byClass('shop-panel'));
    expect(s.byClass('shop-panel').focusOptions).toEqual({ preventScroll: true });
    const tags = s.container.findAll((el) => el.classList.contains('shop-deed-status')).map((el) => el.textContent);
    expect(tags).toEqual(['On', 'On', 'On', 'On']);

    // A new run on the same screen sells it again.
    s.shop.update(withDeed(0, 250), LOCAL_PLAYER_ID);
    expect([s.text('shop-deed-won'), s.shown('shop-deed-actions'), off(s)]).toEqual([null, true, 'false']);
  });

  it('says so when it was stolen', () => {
    const base = withDeed(3, 250);
    const s = openDeed({ ...base, deed: { ...base.deed, owner: 'stolen' } });
    expect(s.text('shop-deed-won')).toBe('You stole the deed. Every perk is on.');
    expect(s.text('shop-deed-paid')).toBe('');
    expect(s.shown('shop-deed-actions')).toBe(false);
  });
});
