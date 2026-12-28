import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FenceOverlay } from '../../src/fenceActions';
import { FENCE_REFUSAL, LOCAL_PLAYER_ID, PLUSHIE_PRICE_CENTS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { TOOL_IDS } from '../../src/sim/equipment';
import { TIPS, type TipId } from '../../src/sim/tips';
import { DISGUISE_CARRY_REFUSAL, DISGUISES } from '../../src/sim/wardrobe';
import type { DisguiseId, GameState, PlayerState } from '../../src/sim/types';
import { createStealthSession } from '../../src/stealthFlow';
import { buildFenceView } from '../../src/ui/fenceModel';
import { plushieRow } from '../../src/ui/inventoryModel';
import { InteractableManager } from '../../src/world/interactables';
import { SECURITY_CAMERAS, SecurityCameras, cameraForward } from '../../src/world/securityCameras';
import { withTool } from '../sim/testHelpers';
import { createContainer } from './mockDom';

const playerId = LOCAL_PLAYER_ID;

function withMe(state: GameState, patch: Partial<PlayerState>): GameState {
  return { ...state, players: { ...state.players, [playerId]: { ...state.players[playerId], ...patch } } };
}

const owning = (state: GameState, unlocked: DisguiseId[]) =>
  withMe(state, { wardrobe: { ...state.players[playerId].wardrobe, unlocked } });

/** A running shift with $12, two wallets, two plushies and a known stock. */
function shift(patch: Partial<PlayerState> = {}): GameState {
  return withMe({
    ...createInitialState(() => 0.5),
    phase: 'shift',
    fence: {
      walletPriceCents: 750,
      stock: [
        { disguiseId: 'chef_hat', priceCents: 850 },
        { disguiseId: 'mascot_head', priceCents: 1950 },
      ],
      cardSold: false, counterfeitsSold: 0,
    },
  }, {
    cashCents: 1200,
    pockets: {
      wallets: [{ id: 'wallet_1_0', cashCents: 450 }, { id: 'wallet_1_1', cashCents: 900 }],
      plushies: 2,
      securityKeys: [],
      radios: 0,
      counterfeits: 0,
    },
    ...patch,
  });
}

const knowing = (state: GameState, tips: TipId[]) => withMe(state, { tips });
const tip = (id: TipId) => TIPS.find((t) => t.id === id)!;

const view = (state: GameState, guardSees = false) => buildFenceView(state, playerId, guardSees);

describe('buildFenceView', () => {
  it('Sell lists each wallet and one plushie row; Buy lists stock, the card and two batches of fakes', () => {
    const { cashCents, refusal, sell, buy, sellNote, buyNote } = view(shift());
    expect(cashCents).toBe(1200);
    expect(refusal).toBeNull();
    expect(sell.map((d) => [d.key, d.label, d.priceCents, d.enabled])).toEqual([
      ['wallet_1_0', 'Lost Wallet — $4.50 inside', 750, true],
      ['wallet_1_1', 'Lost Wallet — $9.00 inside', 750, true],
      ['plushie', plushieRow(2).label, PLUSHIE_PRICE_CENTS, true],
    ]);
    expect(sell[1].action).toEqual({ type: 'FENCE_SELL', item: { kind: 'wallet', walletId: 'wallet_1_1' } });
    expect(buy.map((d) => [d.key, d.priceCents])).toEqual([
      ['chef_hat', 850], ['mascot_head', 1950], ['card', 1000], ['fakes_500_after_0', 500], ['fakes_1000_after_0', 1000],
    ]);
    expect(buy[0].label).toContain(DISGUISES.chef_hat.name);
    expect(buy[2].label).toBe('Technician Override Card');
    expect(buy.slice(3).map((d) => d.label))
      .toEqual(['500 Counterfeit Tickets', `${(1000).toLocaleString()} Counterfeit Tickets`]);
    expect(buy[3].action).toEqual({ type: 'FENCE_BUY', item: { kind: 'counterfeits', count: 500 } });
    expect([sellNote, buyNote]).toEqual([null, null]);
  });

  it('leaves out a disguise won from the claw this shift', () => {
    expect(view(owning(shift(), ['default', 'chef_hat'])).buy.map((d) => d.key))
      .toEqual(['mascot_head', 'card', 'fakes_500_after_0', 'fakes_1000_after_0']);
  });

  it('Dez lists no tool to sell, the clippers included', () => {
    const start = shift();
    for (const tool of TOOL_IDS) {
      const holding = withTool(start, playerId, tool);
      expect(holding.players[playerId].staff.heldTool).toBe(tool);
      expect(view(holding).sell, tool).toEqual(view(start).sell);
    }
  });

  it('gives a reason on disabled deals', () => {
    const start = shift();
    const { buy } = view({ ...start, fence: { ...start.fence, cardSold: true } });
    expect(buy.map((d) => [d.enabled, d.reason])).toEqual([
      [true, null], [false, 'Not enough cash'], [false, 'Sold out'], [true, null], [true, null],
    ]);
  });

  it('says how many fakes are left today, before any word about cash', () => {
    const reasons = (counterfeitsSold: number, cashCents = 5000) => {
      const start = shift({ cashCents });
      return view({ ...start, fence: { ...start.fence, counterfeitsSold } }).buy.slice(3).map((d) => d.reason);
    };
    expect(reasons(0)).toEqual([null, null]);
    expect(reasons(1000)).toEqual([null, null]);
    expect(reasons(1500)).toEqual([null, 'Only 500 left today']);
    expect(reasons(2000)).toEqual(['Sold out', 'Sold out']);
    expect(reasons(0, 999)).toEqual([null, 'Not enough cash']);
    expect(reasons(2000, 0)).toEqual(['Sold out', 'Sold out']);
  });

  it('agrees with the sim: enabled deals go through and disabled ones do not', () => {
    for (const guardSees of [false, true]) {
      const start = shift();
      const { sell, buy } = view(start, guardSees);
      for (const deal of [...sell, ...buy]) {
        const after = dispatch(start, { ...deal.action, playerId, guardSees });
        expect(after !== start, deal.key).toBe(deal.enabled);
        const paid = after.players[playerId].cashCents - start.players[playerId].cashCents;
        if (deal.enabled) expect(Math.abs(paid)).toBe(deal.priceCents);
      }
    }
  });

  it('a refusal disables every deal and shows the reason', () => {
    const wanted = shift();
    wanted.players[playerId].wardrobe.wantedOutfitsThisShift = ['default'];
    for (const hot of [view(shift(), true), view(wanted)]) {
      expect(hot.refusal).toBe(FENCE_REFUSAL);
      for (const deal of [...hot.sell, ...hot.buy]) {
        expect([deal.enabled, deal.reason]).toEqual([false, FENCE_REFUSAL]);
      }
    }
  });

  it('notes an empty tab, and only claims every outfit is owned when it is', () => {
    const bare = shift({ pockets: { wallets: [], plushies: 0, securityKeys: [], radios: 0, counterfeits: 0 } });
    expect(view(bare).sellNote).toBe('Nothing I want. Come back with something.');
    expect(view(owning(bare, Object.keys(DISGUISES) as DisguiseId[])).buyNote)
      .toBe('You own every outfit I can get.');
    const cleanedOut = view(owning(bare, ['default', 'chef_hat', 'mascot_head']));
    expect(cleanedOut.buy.map((d) => d.key)).toEqual(['card', 'fakes_500_after_0', 'fakes_1000_after_0']);
    expect(cleanedOut.buyNote).toBe("That's every outfit I've got today.");
  });

  it('Dez disables disguise rows with the carry reason, and FENCE_BUY refuses', () => {
    // One carried leaves room for a second.
    expect(view(owning(shift(), ['default', 'trench_coat'])).buy[0]).toMatchObject({ enabled: true, reason: null });
    const carrying = owning(shift(), ['default', 'trench_coat', 'neon_shades']);
    const { buy } = view(carrying);
    expect(buy.map((d) => [d.key, d.enabled, d.reason])).toEqual([
      ['chef_hat', false, DISGUISE_CARRY_REFUSAL],
      ['mascot_head', false, DISGUISE_CARRY_REFUSAL],
      ['card', true, null],
      ['fakes_500_after_0', true, null],
      ['fakes_1000_after_0', true, null],
    ]);
    for (const deal of buy) {
      const after = dispatch(carrying, { ...deal.action, playerId, guardSees: false });
      expect(after !== carrying, deal.key).toBe(deal.enabled);
    }
    // A guard's refusal still comes first.
    expect(view(carrying, true).buy[0].reason).toBe(FENCE_REFUSAL);
    // Stored in the locker, one no longer counts.
    const stored = withMe(carrying, { locker: { ...carrying.players[playerId].locker, disguises: ['trench_coat'] } });
    expect(view(stored).buy.map((d) => d.enabled)).toEqual([true, false, true, true, true]);
  });

  it('Dez lists each carried key at its price; locker keys are not offered', () => {
    const base = shift({ pockets: { wallets: [], plushies: 0, securityKeys: [{ shift: 3 }, { shift: 2 }, { shift: 3 }], radios: 0, counterfeits: 0 } });
    const keyed = withMe({ ...base, shift: 3 }, {
      locker: { ...base.players[playerId].locker, securityKeys: [{ shift: 1 }] },
    });
    const { sell, sellNote } = view(keyed);
    expect(sell.map((d) => [d.label, d.priceCents, d.enabled])).toEqual([
      ['Security Keycard (valid)', 200, true],
      ['Security Keycard (expired)', 100, true],
      ['Security Keycard (valid)', 200, true],
    ]);
    expect(sell.map((d) => d.action)).toEqual([
      { type: 'FENCE_SELL', item: { kind: 'key', shift: 3 } },
      { type: 'FENCE_SELL', item: { kind: 'key', shift: 2 } },
      { type: 'FENCE_SELL', item: { kind: 'key', shift: 3 } },
    ]);
    expect(new Set(sell.map((d) => d.key)).size).toBe(3);
    expect(sellNote).toBeNull();
    // Each row agrees with the sim, price included; the locker key stays put.
    for (const deal of sell) {
      const after = dispatch(keyed, { ...deal.action, playerId, guardSees: false });
      expect(after.players[playerId].cashCents - keyed.players[playerId].cashCents).toBe(deal.priceCents);
      expect(after.players[playerId].pockets.securityKeys).toHaveLength(2);
      expect(after.players[playerId].locker.securityKeys).toEqual([{ shift: 1 }]);
    }
    // Only in the locker: nothing to sell.
    const stored = withMe(keyed, { pockets: { wallets: [], plushies: 0, securityKeys: [], radios: 0, counterfeits: 0 } });
    expect(view(stored).sell).toEqual([]);
    // A guard watching refuses the keys too.
    expect(view(keyed, true).sell.every((d) => !d.enabled && d.reason === FENCE_REFUSAL)).toBe(true);
  });

  it('Tips lists the offers by title and price, then what was bought with its text, the latest first', () => {
    const start = shift();
    const fresh = view(start);
    expect(fresh.tips.map((d) => [d.key, d.label, d.priceCents, d.enabled])).toEqual([
      ['tip_skimmer', tip('skimmer').title, 200, true], ['tip_wire_clippers', tip('wire_clippers').title, 300, true],
    ]);
    expect(fresh.tips[0].action).toEqual({ type: 'FENCE_BUY', item: { kind: 'tip', tipId: 'skimmer' } });
    expect([fresh.boughtTips, fresh.tipsNote]).toEqual([[], null]);
    // No text to read before it is paid for.
    expect(JSON.stringify(fresh)).not.toContain(tip('skimmer').text);

    const { tips, boughtTips } = view(knowing(start, ['cabinet_key', 'skimmer']));
    expect(tips.map((d) => d.key)).toEqual(['tip_wire_clippers', 'tip_toolkit']);
    expect(boughtTips).toEqual([tip('skimmer'), tip('cabinet_key')].map(({ id, title, text }) => ({ id, title, text })));
  });

  it('says when no more tips are for sale today, and when none are left', () => {
    const start = shift();
    const sold = (state: GameState, tipsSold: number) => ({ ...state, fence: { ...state.fence, tipsSold } });
    const all = TIPS.map(({ id }) => id);
    expect(view(sold(knowing(start, ['skimmer']), 1)).tipsNote).toBeNull();
    const two = view(sold(knowing(start, ['skimmer', 'wire_clippers']), 2));
    expect([two.tips, two.tipsNote]).toEqual([[], "That's enough talk for today."]);
    for (const tipsSold of [0, 2]) {
      expect(view(sold(knowing(start, all), tipsSold)).tipsNote).toBe('You know everything I know.');
    }
    // Nobody who owns the arcade is missing the heist's.
    const owner = knowing({ ...start, deed: { ...start.deed, owner: 'bought' } }, all.slice(0, 9));
    expect([view(owner).tips, view(owner).tipsNote]).toEqual([[], 'You know everything I know.']);
  });

  it('gives a reason on a tip that is off, and agrees with the sim', () => {
    for (const [state, guardSees, reasons] of [
      [shift({ cashCents: 200 }), false, [null, 'Not enough cash']],
      [shift(), true, [FENCE_REFUSAL, FENCE_REFUSAL]],
      [shift(), false, [null, null]],
    ] as const) {
      const { tips } = view(state, guardSees);
      expect(tips.map((d) => d.reason)).toEqual(reasons);
      for (const deal of tips) {
        expect(dispatch(state, { ...deal.action, playerId, guardSees }) !== state, deal.key).toBe(deal.enabled);
      }
    }
  });

  it('greets with one of four lines by shift number', () => {
    const lines = [1, 2, 3, 4, 5].map((n) => view({ ...shift(), shift: n }).line);
    expect(new Set(lines.slice(0, 4)).size).toBe(4);
    expect(lines[4]).toBe(lines[0]);
  });
});

describe('the fence window', () => {
  const restore: (() => void)[] = [];
  afterEach(() => { restore.splice(0).forEach((fn) => fn()); });

  /** `sees` stands in for main.ts's securitySees; by default the test's own guard flag. */
  function open(start: GameState = shift(), sees?: () => boolean) {
    const { container, doc } = createContainer();
    // Any innerHTML access on the mock DOM fails the test.
    const proto = Object.getPrototypeOf(container) as object;
    Object.defineProperty(proto, 'innerHTML', {
      configurable: true,
      get() { throw new Error('innerHTML is forbidden'); },
      set() { throw new Error('innerHTML is forbidden'); },
    });
    restore.push(() => { delete (proto as Record<string, unknown>).innerHTML; });
    const world = { state: start, guardSees: false };
    const sound = { playCoinInsert: vi.fn(), playCorrect: vi.fn(), playWrong: vi.fn() };
    const toast = vi.fn();
    const settled = vi.fn();
    let overlay: FenceOverlay | null = null;
    const session = createStealthSession<null>(null, (_, forced) => {
      overlay?.unmount();
      settled(forced);
    });
    overlay = new FenceOverlay({
      getState: () => world.state,
      applyAction: (action) => (world.state = dispatch(world.state, action)),
      guardSees: () => (sees ? sees() : world.guardSees),
      toast,
      sound,
    }, () => session.finish(null));
    overlay.mount(container as unknown as HTMLElement);
    const buttons = () => container.findAll((el) => el.tagName === 'BUTTON');
    const button = (text: string) => buttons().find((b) => b.textContent.startsWith(text))!;
    const deals = () => buttons().filter((b) => b.classList.contains('inventory-equip'));
    return {
      container, doc, world, sound, toast, settled, session, overlay, buttons, button, deals,
      me: () => world.state.players[playerId],
      /** A mouse press on a deal as a browser sends it: a disabled button gives no click, only the pointerdown. */
      press: (index: number, detail: number) => {
        const target = deals()[index];
        for (const el of container.findAll((node) => 'pointerdown' in node.listeners)) {
          el.listeners.pointerdown.forEach((cb) => cb({ target }));
        }
        if (!target.disabled) target.listeners.click.forEach((cb) => cb({ target, detail }));
      },
      guard: (sees: boolean) => {
        world.guardSees = sees;
        overlay!.update();
      },
      /** One quiet frame of the game: the timer makes a new state, but nothing on show changes. */
      frame: () => {
        world.state = dispatch(world.state, { type: 'TICK_TIMER', deltaSeconds: 1 / 60 });
        overlay!.update();
      },
    };
  }

  it('switches tabs, stays open after a deal and keeps the chosen tab on refresh', () => {
    const t = open();
    const panel = t.container.findOne((el) => el.classList.contains('stealth-panel'));
    expect(t.deals().map((b) => b.textContent)).toEqual(['Sell $7.50', 'Sell $7.50', 'Sell $2.00']);
    t.deals()[0].click();
    expect(t.me().cashCents).toBe(1950);
    expect(t.container.textContent).toContain('$19.50');
    expect(t.sound.playCoinInsert).toHaveBeenCalledOnce();
    expect(t.deals()).toHaveLength(2);

    t.button('Buy').click();
    expect(t.button('Buy').attributes['aria-selected']).toBe('true');
    expect(t.button('Sell').attributes['aria-selected']).toBe('false');
    expect(t.deals().map((b) => b.textContent)).toEqual(['Buy $8.50', 'Buy $19.50', 'Buy $10.00', 'Buy $5.00', 'Buy $10.00']);
    t.deals()[0].click();
    expect(t.me().wardrobe.unlocked).toContain('chef_hat');
    expect(t.sound.playCorrect).toHaveBeenCalledOnce();
    expect(t.toast.mock.calls.map(([text]) => text))
      .toEqual(['Dez: "Looks good on you." Change into it in any restroom.']);
    expect(t.deals().map((b) => b.textContent)).toEqual(['Buy $19.50', 'Buy $10.00', 'Buy $5.00', 'Buy $10.00']);
    expect(t.container.findOne((el) => el.classList.contains('stealth-panel'))).toBe(panel);
    expect(t.settled).not.toHaveBeenCalled();
    expect(t.sound.playWrong).not.toHaveBeenCalled();
  });

  it('buying a card toasts its name', () => {
    const t = open();
    t.button('Buy').click();
    t.deals()[2].click();
    expect(t.me().staff.overrideCards).toBe(1);
    expect(t.toast.mock.calls.map(([text]) => text))
      .toEqual(["Technician Override Card bought. It's in your Pockets."]);
  });

  it('buying fakes toasts how many, and not a card', () => {
    const t = open(shift({ cashCents: 5000 }));
    t.button('Buy').click();
    t.deals()[3].click();
    t.deals()[4].click();
    expect(t.me().pockets.counterfeits).toBe(1500);
    expect(t.me().staff.overrideCards).toBe(0);
    expect(t.toast.mock.calls.map(([text]) => text)).toEqual([
      "500 Counterfeit Tickets bought. They're in your Pockets.",
      `${(1000).toLocaleString()} Counterfeit Tickets bought. They're in your Pockets.`,
    ]);
    expect(t.sound.playCorrect).toHaveBeenCalledTimes(2);
    expect(t.container.textContent).toContain('Only 500 left today');
  });

  it('a double click buys one batch of fakes; a third click, or a new one, buys another', () => {
    const t = open(shift({ cashCents: 5000 }));
    t.button('Buy').click();
    t.press(3, 1);
    t.press(3, 2);
    expect([t.me().pockets.counterfeits, t.me().cashCents]).toEqual([500, 4500]);
    t.press(3, 3);
    expect(t.me().pockets.counterfeits).toBe(1000);
    t.press(3, 1);
    expect(t.me().pockets.counterfeits).toBe(1500);
  });

  it('a second Enter after buying fakes lands on the tab, not on another batch', () => {
    const t = open(shift({ cashCents: 5000 }));
    t.button('Buy').click();
    t.deals()[3].focus();
    t.deals()[3].click();
    expect(t.doc.activeElement).toBe(t.button('Buy'));
  });

  it('keeps room for the most rows shown, so Close never moves up under a double click', () => {
    const t = open(shift({ cashCents: 5000 }));
    const room = () => (t.container.findOne((el) => el.attributes.role === 'tabpanel')!
      .style as unknown as Record<string, string>)['--fence-rows'];
    expect([t.deals().length, room()]).toEqual([3, '3']);
    t.deals()[0].click();
    expect([t.deals().length, room()]).toEqual([2, '3']);
    // The most on either tab counts, and a smaller tab gives none of it back.
    const wallet = { id: 'wallet_1_9', cashCents: 500 };
    t.world.state = withMe(t.world.state, { pockets: { wallets: [1, 2, 3, 4].map((n) => ({ ...wallet, id: `w${n}` })), plushies: 1, securityKeys: [], radios: 0, counterfeits: 0 } });
    t.overlay.update();
    expect([t.deals().length, room()]).toEqual([5, '5']);
    t.button('Buy').click();
    expect([t.deals().length, room()]).toEqual([5, '5']);
    t.deals()[0].click();
    expect([t.deals().length, room()]).toEqual([4, '5']);
    // Close itself is never held back.
    t.button('Close').click();
    expect(t.settled.mock.calls).toEqual([[false]]);
  });

  it('starts with only the room it needs each time it opens', () => {
    const t = open(shift({ pockets: { wallets: [], plushies: 1, securityKeys: [], radios: 0, counterfeits: 0 } }));
    const rows = t.container.findOne((el) => el.attributes.role === 'tabpanel')!;
    expect((rows.style as unknown as Record<string, string>)['--fence-rows']).toBe('1');
  });

  it('shows an empty line per tab', () => {
    const t = open(owning(shift({ pockets: { wallets: [], plushies: 0, securityKeys: [], radios: 0, counterfeits: 0 } }), Object.keys(DISGUISES) as DisguiseId[]));
    expect(t.container.textContent).toContain('Nothing I want. Come back with something.');
    t.button('Buy').click();
    expect(t.container.textContent).toContain('You own every outfit I can get.');
    expect(t.container.textContent).not.toContain('Nothing I want');
    // The card and the two batches of fakes.
    expect(t.deals()).toHaveLength(3);
  });

  it('Esc closes once', () => {
    const t = open();
    t.overlay.handleEscape();
    t.overlay.handleEscape();
    expect(t.settled.mock.calls).toEqual([[false]]);
    expect(t.container.children).toHaveLength(0);
  });

  it('re-checks the refusal while open', () => {
    const t = open();
    const stale = t.deals()[0];
    t.world.guardSees = true;
    t.overlay.update();
    expect(t.container.textContent).toContain(FENCE_REFUSAL);
    expect(t.deals().every((b) => b.disabled)).toBe(true);
    expect(t.settled).not.toHaveBeenCalled();
    stale.click();
    t.deals()[0].click();
    expect(t.me().pockets.wallets).toHaveLength(2);

    t.world.guardSees = false;
    t.overlay.update();
    expect(t.container.textContent).not.toContain(FENCE_REFUSAL);
    expect(t.deals().every((b) => !b.disabled)).toBe(true);
  });

  it('a click in the same frame a guard appears is refused', () => {
    const t = open();
    t.world.guardSees = true;
    t.deals()[0].click();
    expect(t.me().cashCents).toBe(1200);
    expect(t.me().pockets.wallets).toHaveLength(2);
    expect(t.sound.playWrong).toHaveBeenCalledOnce();
    expect(t.sound.playCoinInsert).not.toHaveBeenCalled();
    expect(t.container.textContent).toContain(FENCE_REFUSAL);
  });

  it('a double click takes one deal, not the one that moves into its place', () => {
    const t = open(shift({ cashCents: 5000 }));
    t.button('Buy').click();
    const click = (index: number, detail: number) => t.deals()[index].listeners.click[0]({ detail });
    click(0, 1);
    click(0, 2);
    expect(t.me().wardrobe.unlocked).toEqual(['default', 'chef_hat']);
    // Quick clicks on the same row are meant: plushies sell one each.
    t.button('Sell').click();
    click(2, 1);
    click(2, 2);
    expect(t.me().pockets.plushies).toBe(0);
  });

  it('swallows only the click straight after a deal that took its row away', () => {
    const t = open();
    const held = () => [t.me().pockets.wallets.length, t.me().pockets.plushies];
    t.press(0, 1);
    expect(held()).toEqual([1, 2]);
    t.press(0, 2);
    expect(held()).toEqual([1, 2]);
    t.press(0, 3);
    expect(held()).toEqual([0, 2]);
    // The plushies have slid up: one click is swallowed, then each one sells.
    t.press(0, 4);
    expect(held()).toEqual([0, 2]);
    t.press(0, 5);
    t.press(0, 6);
    expect(held()).toEqual([0, 0]);
  });

  it('a double click on a key row sells one key, not the row that moves into its place', () => {
    const t = open(shift({ pockets: { wallets: [], plushies: 1, securityKeys: [{ shift: 1 }, { shift: 1 }], radios: 0, counterfeits: 0 } }));
    expect(t.deals().map((b) => b.textContent)).toEqual(['Sell $2.00', 'Sell $2.00', 'Sell $2.00']);
    // The second identical key row: whichever key goes, the plushie must not.
    t.press(1, 1);
    t.press(1, 2);
    expect(t.me().pockets.securityKeys).toHaveLength(1);
    expect(t.me().pockets.plushies).toBe(1);
  });

  it('a third quick click after a purchase buys the next item', () => {
    // One disguise in stock: the card moves up into its place once it is bought.
    const start = shift({ cashCents: 5000 });
    const t = open({ ...start, fence: { ...start.fence, stock: [start.fence.stock[0]] } });
    t.button('Buy').click();
    t.press(0, 1);
    t.press(0, 2);
    expect(t.me().wardrobe.unlocked).toEqual(['default', 'chef_hat']);
    expect(t.me().staff.overrideCards).toBe(0);
    t.press(0, 3);
    expect(t.me().staff.overrideCards).toBe(1);
  });

  it('a second disguise disables the other disguise rows at once, and storing it enables them live', () => {
    const t = open(owning(shift({ cashCents: 5000 }), ['default', 'trench_coat']));
    t.button('Buy').click();
    t.deals()[0].click();
    expect(t.me().wardrobe.unlocked).toEqual(['default', 'trench_coat', 'chef_hat']);
    expect(t.deals().map((b) => b.disabled)).toEqual([true, false, false, false]);
    expect(t.container.textContent).toContain(DISGUISE_CARRY_REFUSAL);
    t.deals()[0].click();
    expect(t.me().wardrobe.unlocked).toEqual(['default', 'trench_coat', 'chef_hat']);
    // Put away elsewhere (the window is world-live): the row enables without reopening.
    t.world.state = dispatch(t.world.state, {
      type: 'LOCKER_STORE', playerId, item: { kind: 'disguise', disguiseId: 'chef_hat' },
    });
    t.overlay.update();
    expect(t.deals().map((b) => b.disabled)).toEqual([false, false, false, false]);
    expect(t.container.textContent).not.toContain(DISGUISE_CARRY_REFUSAL);
    t.deals()[0].click();
    expect(t.me().wardrobe.unlocked).toEqual(['default', 'trench_coat', 'chef_hat', 'mascot_head']);
  });

  it('a first click counts straight after a deal that took its row away', () => {
    const t = open();
    t.press(0, 1);
    t.press(0, 1);
    expect(t.me().pockets.wallets).toHaveLength(0);
  });

  it('clicking through a refusal loses no click once it lifts', () => {
    const t = open();
    t.guard(true);
    t.press(0, 1);
    t.press(0, 2);
    expect(t.me().pockets.wallets).toHaveLength(2);
    t.guard(false);
    t.press(0, 3);
    expect(t.me().pockets.wallets).toHaveLength(1);
  });

  it('a click that fell on a disabled button after a deal was the one to lose', () => {
    // The same run of clicks, then a new run whose first click met the refusal.
    for (const [refused, next] of [[2, 3], [1, 2]]) {
      const t = open();
      t.press(0, 1);
      t.guard(true);
      t.press(0, refused);
      t.guard(false);
      t.press(0, next);
      expect(t.me().pockets.wallets).toHaveLength(0);
    }
  });

  it('a guard who shows for a moment does not let a double click take two deals', () => {
    const t = open(shift({ cashCents: 5000 }));
    t.button('Buy').click();
    t.press(0, 1);
    t.guard(true);
    t.guard(false);
    t.press(0, 2);
    expect(t.me().wardrobe.unlocked).toEqual(['default', 'chef_hat']);
  });

  it('switching tabs forgets the click to swallow', () => {
    const t = open(shift({ cashCents: 5000 }));
    t.button('Buy').click();
    t.press(0, 1);
    t.button('Sell').click();
    t.press(0, 2);
    expect(t.me().pockets.wallets).toHaveLength(1);
  });

  it('rebuilds nothing while the view is unchanged', () => {
    const t = open();
    const before = t.buttons();
    for (let i = 0; i < 5; i++) t.frame();
    // A new player object with the same money and pockets is still the same view.
    t.world.state = withMe(t.world.state, {});
    t.frame();
    expect(t.buttons()).toEqual(before);
    t.buttons().forEach((b, i) => expect(b).toBe(before[i]));
  });

  it('opens on Close without scrolling, and keeps focus through a refresh', () => {
    const t = open();
    const close = t.button('Close');
    expect(t.doc.activeElement).toBe(close);
    expect(close.focusOptions).toEqual({ preventScroll: true });
    t.world.guardSees = true;
    t.overlay.update();
    expect(t.doc.activeElement).toBe(close);
    t.world.guardSees = false;
    t.overlay.update();

    // Selling one plushie of two leaves its row focused.
    t.deals()[2].focus();
    t.deals()[2].click();
    expect(t.doc.activeElement).toBe(t.deals()[2]);
    // A sold wallet's focus goes to the tab, so a second Enter cannot sell or close anything.
    t.deals()[0].focus();
    t.deals()[0].click();
    expect(t.doc.activeElement).toBe(t.button('Sell'));
    // So does a deal that a refusal has just disabled.
    t.deals()[0].focus();
    t.world.guardSees = true;
    t.overlay.update();
    expect(t.doc.activeElement).toBe(t.button('Sell'));
  });

  it('buying a tip shows its text at once, above those bought before, and takes no more after two', () => {
    const t = open();
    t.button('Tips').click();
    expect(t.button('Tips').attributes['aria-selected']).toBe('true');
    expect(t.deals().map((b) => b.textContent)).toEqual(['Buy $2.00', 'Buy $3.00']);
    expect(t.deals()[0].attributes['aria-label']).toBe(`Buy ${tip('skimmer').title} for $2.00`);
    expect(t.container.textContent).not.toContain(tip('skimmer').text);
    t.deals()[0].click();
    expect(t.me().cashCents).toBe(1000);
    expect(t.container.textContent).toContain(tip('skimmer').text);
    expect(t.toast.mock.calls.map(([text]) => text)).toEqual([`${tip('skimmer').title}: read it again in Dez's Tips.`]);
    expect(t.sound.playCorrect).toHaveBeenCalledOnce();
    expect(t.deals().map((b) => b.textContent)).toEqual(['Buy $3.00']);
    t.deals()[0].click();
    expect(t.deals()).toHaveLength(0);
    const text = t.container.textContent;
    expect(text).toContain("That's enough talk for today.");
    expect(text.indexOf(tip('wire_clippers').text)).toBeLessThan(text.indexOf(tip('skimmer').text));
    // The other tabs say none of it.
    t.button('Buy').click();
    expect(t.container.textContent).not.toContain(tip('skimmer').text);
    expect(t.container.textContent).not.toContain('enough talk');
  });

  it('a double click on a tip buys one; a third click, or a new one, buys the next', () => {
    for (const next of [3, 1]) {
      const t = open();
      t.button('Tips').click();
      t.press(0, 1);
      t.press(0, 2);
      expect([t.me().tips, t.me().cashCents]).toEqual([['skimmer'], 1000]);
      t.press(0, next);
      expect(t.me().tips).toEqual(['skimmer', 'wire_clippers']);
    }
  });

  it('a double click under a guard who shows for a moment still buys one tip', () => {
    const t = open();
    t.button('Tips').click();
    t.press(0, 1);
    t.guard(true);
    t.guard(false);
    t.press(0, 2);
    expect(t.me().tips).toEqual(['skimmer']);
  });

  it('a second Enter after buying a tip lands on the tab, not on the next tip', () => {
    const t = open();
    t.button('Tips').click();
    t.deals()[0].focus();
    t.deals()[0].click();
    expect(t.doc.activeElement).toBe(t.button('Tips'));
  });

  it('the list takes the keyboard on the Tips tab only, where it may have no button to take it', () => {
    const t = open(knowing(shift(), TIPS.map(({ id }) => id)));
    const rows = t.container.findOne((el) => el.attributes.role === 'tabpanel')! as unknown as { tabIndex: number };
    expect(rows.tabIndex).toBe(-1);
    t.button('Tips').click();
    expect(t.deals()).toHaveLength(0);
    expect(rows.tabIndex).toBe(0);
    t.button('Buy').click();
    expect(rows.tabIndex).toBe(-1);
  });

  it('reads a tip out once it is bought, and nothing on opening, a refusal or another tab', () => {
    const t = open(knowing(shift(), ['skimmer']));
    const heard = () => t.container.findOne((el) => el.classList.contains('fence-heard'))!;
    const region = heard();
    expect(region.attributes.role).toBe('status');
    t.button('Tips').click();
    t.guard(true);
    t.guard(false);
    expect(region.textContent).toBe('');
    t.deals()[0].click();
    const { title, text } = tip('wire_clippers');
    expect(region.textContent).toBe(`${title}. ${text}`);
    // The same element, or a screen reader hears nothing.
    expect(heard()).toBe(region);
    // The focus is on the open tab now: a second Enter must not cut the reading off.
    t.button('Tips').click();
    expect(region.textContent).toBe(`${title}. ${text}`);
    t.button('Buy').click();
    expect(region.textContent).toBe('');
  });

  it('a refusal turns the offers off and leaves what was bought to read', () => {
    const t = open(knowing(shift(), ['skimmer']));
    t.button('Tips').click();
    t.guard(true);
    expect(t.container.textContent).toContain(FENCE_REFUSAL);
    expect(t.deals().map((b) => b.disabled)).toEqual([true, true]);
    expect(t.container.textContent).toContain(tip('skimmer').text);
  });

  it('a click in the same frame a guard appears buys no tip', () => {
    const t = open();
    t.button('Tips').click();
    t.world.guardSees = true;
    t.deals()[0].click();
    expect([t.me().tips, t.me().cashCents]).toEqual([undefined, 1200]);
    expect(t.sound.playWrong).toHaveBeenCalledOnce();
  });

  it('a forced close settles no deal', () => {
    const t = open();
    const before = t.world.state;
    const deal = t.deals()[0];
    t.session.forfeit();
    deal.click();
    t.overlay.update();
    t.overlay.handleEscape();
    expect(t.settled.mock.calls).toEqual([[true]]);
    expect(t.container.children).toHaveLength(0);
    expect(t.world.state).toBe(before);
  });

  /**
   * Review focus 5: the cameras go live while the window is open. main.ts's
   * securitySees is guards || the live cameras; here no guard sees the player
   * and camera 0 has him in view, so only its live flag decides.
   */
  function underCamera() {
    const cameras = new SecurityCameras(new THREE.Scene(), new InteractableManager());
    const spec = SECURITY_CAMERAS[0];
    const eye = cameraForward(spec).multiplyScalar(6).add(new THREE.Vector3(spec.x, spec.y, spec.z));
    const guardsSee = false;
    const t = open(shift(), () => guardsSee || cameras.sees(eye));
    return { t, cameras };
  }

  it('Dez refuses while a live camera sees the player', () => {
    const { t, cameras } = underCamera();
    const panel = t.container.findOne((el) => el.classList.contains('stealth-panel'));
    expect(t.deals().every((b) => !b.disabled)).toBe(true);
    // A guard sits down at the monitors: the next frame's refresh disables every deal in place.
    cameras.setLive(true);
    t.overlay.update();
    expect(t.container.textContent).toContain(FENCE_REFUSAL);
    expect(t.deals().every((b) => b.disabled)).toBe(true);
    expect(t.container.findOne((el) => el.classList.contains('stealth-panel'))).toBe(panel);
    expect(t.settled).not.toHaveBeenCalled();
    t.deals()[0].click();
    expect(t.me().pockets.wallets).toHaveLength(2);
    // He gets up: the deals come back, still without reopening.
    cameras.setLive(false);
    t.overlay.update();
    expect(t.container.textContent).not.toContain(FENCE_REFUSAL);
    expect(t.deals().every((b) => !b.disabled)).toBe(true);
    expect(t.container.findOne((el) => el.classList.contains('stealth-panel'))).toBe(panel);
    cameras.dispose();
  });

  it('a click in the same frame the cameras go live is refused', () => {
    const { t, cameras } = underCamera();
    cameras.setLive(true);
    t.deals()[0].click();
    expect(t.me().cashCents).toBe(1200);
    expect(t.me().pockets.wallets).toHaveLength(2);
    expect(t.sound.playWrong).toHaveBeenCalledOnce();
    expect(t.sound.playCoinInsert).not.toHaveBeenCalled();
    expect(t.container.textContent).toContain(FENCE_REFUSAL);
    cameras.dispose();
  });
});
