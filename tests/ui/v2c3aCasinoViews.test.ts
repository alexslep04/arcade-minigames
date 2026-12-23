import { expect, it, vi } from 'vitest';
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

const common = { onExit: vi.fn(), onReset: vi.fn() };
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
