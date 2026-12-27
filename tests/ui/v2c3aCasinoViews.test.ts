import { createLounge, loungeEntryWarning, walkUpDiceToast } from '../../src/main';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { MoneyWheel3D } from '../../src/world/moneyWheel3d';
import { MonteTable3D } from '../../src/world/monteTable3d';
import { PlinkoMachine3D } from '../../src/world/plinkoMachine3d';
import { CasinoWarTable3D } from '../../src/world/casinoWarTable3d';

import { expect, it, vi } from 'vitest';
import { mockSound } from '../minigames/sfxHarness';
import { MoneyWheelView } from '../../src/minigames/moneyWheelView';
import { CasinoWarView } from '../../src/minigames/casinoWarView';
import { MonteView } from '../../src/minigames/monteView';
import { PlinkoView } from '../../src/minigames/plinkoView';
import { ScratchOffView } from '../../src/minigames/scratchOffView';
import { createInitialMoneyWheelState } from '../../src/sim/moneyWheel';
import { createInitialCasinoWarState } from '../../src/sim/casinoWar';
import { createInitialThreeCardMonteState } from '../../src/sim/threeCardMonte';
import { createInitialPlinkoState } from '../../src/sim/plinko';
import { createInitialScratchOffState } from '../../src/sim/scratchOff';

class NodeStub {
  ownerDocument = { createElement: () => new NodeStub() };
  children: NodeStub[] = [];
  textContent = '';
  disabled = false;
  onclick = () => {};
  set innerHTML(_: string) { throw Error('unsafe DOM'); }
  setAttribute() {}
  append(...nodes: NodeStub[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: NodeStub[]) { this.children = nodes; }
  remove() {}
  all(): NodeStub[] { return [this, ...this.children.flatMap(c => c.all())]; }
  get labels() { return this.all().map(c => c.textContent).join(' '); }
  button(label: string) { return this.all().find(c => c.textContent === label)!; }
}

const common = { sound: mockSound(), onExit: vi.fn(), onReset: vi.fn() };
const resolved = { phase: 'resolved', payoutCents: 1234 } as const;

it('masks settled cash and results through spin, drop, shuffle and reveal', () => {
  const root = new NodeStub();
  const wheel = new MoneyWheelView({ ...common, onSpin: vi.fn() });
  const plinko = new PlinkoView({ ...common, onDrop: vi.fn() });
  const monte = new MonteView({ ...common, onStart: vi.fn(), onPick: vi.fn() });
  for (const view of [wheel, plinko, monte]) view.mount(root as unknown as HTMLElement);
  const render = (busy: boolean) => {
    wheel.update({ ...createInitialMoneyWheelState(), ...resolved, landedTier: 40 }, 9876, busy);
    plinko.update({ ...createInitialPlinkoState(), ...resolved, multiplier: 10 }, 9876, busy);
    monte.update({ ...createInitialThreeCardMonteState(), ...resolved, winningCup: 2 }, 9876, busy);
  };
  monte.update({ ...createInitialThreeCardMonteState(), phase: 'picking', winningCup: 2 }, 9876, true);
  expect(root.labels).not.toMatch(/Right|98.76/);
  render(true);
  expect(root.labels).not.toMatch(/40×|10×|Right|12.34|98.76|Again/);
  render(false);
  expect(root.labels).toMatch(/40×.*10×.*Right/);
  for (const price of ['$12.34', '$98.76']) expect(root.labels.split(price)).toHaveLength(4);
});

it('uses selected tier and stake and blocks unaffordable play', () => {
  const root = new NodeStub();
  const onSpin = vi.fn();
  const view = new MoneyWheelView({ ...common, onSpin });
  view.mount(root as unknown as HTMLElement);
  view.update(createInitialMoneyWheelState(), 200);
  expect(root.button('$5').disabled).toBe(true);
  root.button('$2').onclick();
  root.button('20×').onclick();
  root.button('Spin').onclick();
  expect(onSpin).toHaveBeenCalledWith(20, 200);
});

it('offers surrender even if matching the stake is impossible', () => {
  const root = new NodeStub();
  const onSurrender = vi.fn();
  const view = new CasinoWarView({ ...common, onDeal: vi.fn(), onWar: vi.fn(), onSurrender });
  view.mount(root as unknown as HTMLElement);
  view.update({ ...createInitialCasinoWarState(), phase: 'tie', betCents: 200 }, 150);
  expect(root.button('Go to War · $2').disabled).toBe(true);
  root.button('Surrender').onclick();
  expect(onSurrender).toHaveBeenCalledOnce();
});

it('reveals only scratched symbols', () => {
  const root = new NodeStub();
  const onReveal = vi.fn();
  const view = new ScratchOffView({ ...common, onBuy: vi.fn(), onReveal });
  view.mount(root as unknown as HTMLElement);
  view.update({ ...createInitialScratchOffState(), phase: 'scratching', panels: [2, 15, 15],
    revealed: [true, false, false], payoutCents: 1234 }, 100);
  expect(root.labels).toContain('2×');
  expect(root.labels).not.toMatch(/15×|12.34/);
  root.button('Scratch 2').onclick();
  expect(onReveal).toHaveBeenCalledWith(1);
});

it('resumes a paid pick and conceals the result until the physical reveal', () => {
  const root = new NodeStub();
  const id = LOCAL_PLAYER_ID;
  let state = createInitialState();
  state.phase = 'shift';
  state.players[id].cashCents = 100;
  const monte = new MonteTable3D();
  const moneyWheel = new MoneyWheel3D();
  const casinoWar = new CasinoWarTable3D();
  const plinko: [PlinkoMachine3D, PlinkoMachine3D] = [new PlinkoMachine3D(), new PlinkoMachine3D()];
  const lounge = createLounge({ monte, moneyWheel, casinoWar, plinko },
    root as unknown as HTMLElement, () => state,
    action => state = dispatch(state, action, () => 0.1), () => lounge.unmount(), mockSound());
  lounge.open('three_card_monte', 0);
  root.button('Shuffle').onclick();
  expect(monte.isAnimating()).toBe(true);
  expect(lounge.hudState().players[id].cashCents).toBe(100);
  root.button('Exit').onclick();
  expect(monte.isAnimating()).toBe(false);
  expect(state.players[id].cashCents).toBe(0);
  root.replaceChildren();
  const paid = state;
  const cups = paid.players[id].threeCardMonte;
  const replay = vi.spyOn(monte, 'startShuffle');
  lounge.open('three_card_monte', 0);
  expect(replay).toHaveBeenCalledWith(cups.initialCup, cups.swaps, cups.winningCup);
  expect(monte.isAnimating()).toBe(true);
  lounge.update(10);
  expect(monte.isAnimating()).toBe(false);
  expect(state).toBe(paid);
  expect(state.players[id].cashCents).toBe(0);
  const win = state.players[id].threeCardMonte.winningCup;
  root.button(win === 0 ? 'Right' : 'Left').onclick();
  expect(state.players[id].threeCardMonte.phase).toBe('resolved');
  expect(lounge.hudState().players[id].threeCardMonte.phase).toBe('picking');
  lounge.update(1);
  expect(lounge.hudState()).toBe(state);
  expect(root.labels).toContain('Miss');
  lounge.unmount();
  root.replaceChildren();
  state.players[id].cashCents = 500;
  lounge.open('plinko', 1);
  root.button('Drop').onclick();
  expect(plinko[1].isAnimating()).toBe(true);
  expect(plinko[0].isAnimating()).toBe(false);
  expect(lounge.hudState().players[id].cashCents).toBe(500);
  lounge.unmount();
  expect(plinko[1].isAnimating()).toBe(false);
  expect(plinko[1].getLandedBucketIndex()).toBe(state.players[id].plinko.bucketIndex);
  root.replaceChildren();
  lounge.open('money_wheel', 0);
  root.button('Spin').onclick();
  expect(moneyWheel.isAnimating()).toBe(true);
  lounge.update(4);
  expect(moneyWheel.getCurrentSegmentIndex()).toBe(state.players[id].moneyWheel.landedSegmentIndex);
  expect(lounge.hudState()).toBe(state);
  lounge.unmount();
  for (const fixture of [monte, moneyWheel, casinoWar, ...plinko]) fixture.dispose();
});

it('explains pending roulette bets and spins before lounge entry', () => {
  expect(loungeEntryWarning(1, false)).toBe('Spin or clear your table bets first.');
  expect(loungeEntryWarning(0, true)).toMatch(/finish/);
  expect(loungeEntryWarning(0, false)).toBeNull();
});

it('refreshes the same result on animation changes and remount', () => {
  const wheel = new MoneyWheelView({ ...common, onSpin: vi.fn() });
  const result = { ...createInitialMoneyWheelState(), ...resolved };
  for (let pass = 0; pass < 2; pass++) {
    const root = new NodeStub();
    wheel.mount(root as unknown as HTMLElement);
    wheel.update(result, 9876);
    expect(root.labels).toContain('$98.76');
    wheel.update(result, 9876, true);
    expect(root.labels).not.toMatch(/98.76|12.34/);
    wheel.update(result, 9876);
    expect(root.labels).toContain('$12.34');
    wheel.unmount();
  }
});

it('walk-up dice toast reports the net result, not the gross payout', () => {
  // Hedged UNDER + OVER $0.50 each, total 9: $1.00 paid on $1.00 staked -> net $0.
  expect(walkUpDiceToast(4, 5, 9, 100, 100)).toEqual({
    outcome: 'push',
    text: 'DICE: 4 + 5 = 9 — Paid $1.00 (net $0.00) — broke even.',
  });
  // UNDER $1.00 + EXACT $0.50, total 4: $2.00 paid on $1.50 staked -> net +$0.50 win.
  expect(walkUpDiceToast(1, 3, 4, 150, 200)).toEqual({
    outcome: 'win',
    text: 'DICE: 1 + 3 = 4 — YOU WIN +$0.50!',
  });
  // Paid back less than staked: neutral, not a win.
  expect(walkUpDiceToast(3, 4, 7, 300, 250)).toEqual({
    outcome: 'push',
    text: 'DICE: 3 + 4 = 7 — Paid $2.50 (net -$0.50).',
  });
  expect(walkUpDiceToast(6, 6, 12, 50, 0)).toEqual({
    outcome: 'lose',
    text: 'DICE: 6 + 6 = 12 — No Win.',
  });
});
