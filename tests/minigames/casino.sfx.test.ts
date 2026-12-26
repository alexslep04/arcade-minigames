import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLounge } from '../../src/main';
import { BaccaratView } from '../../src/minigames/baccaratView';
import { BlackjackView } from '../../src/minigames/blackjackView';
import { CasinoWarView } from '../../src/minigames/casinoWarView';
import { DiceView } from '../../src/minigames/diceView';
import { MoneyWheelView } from '../../src/minigames/moneyWheelView';
import { MonteView } from '../../src/minigames/monteView';
import { PlinkoView } from '../../src/minigames/plinkoView';
import { ScratchOffView } from '../../src/minigames/scratchOffView';
import { createInitialBaccaratState } from '../../src/sim/baccarat';
import { createInitialCasinoWarState } from '../../src/sim/casinoWar';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { createInitialHighLowDiceState } from '../../src/sim/highLowDice';
import { createInitialMoneyWheelState } from '../../src/sim/moneyWheel';
import { createInitialPlinkoState } from '../../src/sim/plinko';
import { createInitialScratchOffState } from '../../src/sim/scratchOff';
import { createInitialThreeCardMonteState } from '../../src/sim/threeCardMonte';
import type { BaccaratState, CasinoWarState, HighLowDiceState, ScratchOffState } from '../../src/sim/types';
import { CasinoWarTable3D } from '../../src/world/casinoWarTable3d';
import { MoneyWheel3D } from '../../src/world/moneyWheel3d';
import { MonteTable3D } from '../../src/world/monteTable3d';
import { PlinkoMachine3D } from '../../src/world/plinkoMachine3d';
import { createContainer } from '../ui/mockDom';
import { mockSound, type MockSound } from './sfxHarness';

const container = () => createContainer().container as unknown as HTMLElement;
const callbacks = { onExit() {}, onReset() {} };

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  vi.restoreAllMocks();
});

function called(sound: MockSound): string[] {
  return Object.keys(sound).filter((name) => sound[name].mock.calls.length > 0);
}

function clear(sound: MockSound) {
  for (const fn of Object.values(sound)) fn.mockClear();
}

/** [payout on a 100c stake, settlement sound] */
const SETTLEMENTS = [
  [200, 'playWin'],
  [100, 'playChip'],
  [0, 'playLose'],
] as const;

describe('baccarat sounds', () => {
  const resolved = (payoutCents: number): BaccaratState => ({
    ...createInitialBaccaratState(() => 0.5), phase: 'resolved', betTarget: 'player',
    betCents: 100, outcome: 'tie', payoutCents,
  });

  it.each(SETTLEMENTS)('deals, then settles a %i payout with %s', (payout, method) => {
    const sound = mockSound();
    const view = new BaccaratView({ ...callbacks, sound, onBet() {} });
    view.mount(container());
    view.update(createInitialBaccaratState(() => 0.5), 1000);
    expect(called(sound)).toEqual([]);
    view.update(resolved(payout), 1000);
    view.update(resolved(payout), 1000);
    expect(called(sound).sort()).toEqual(['playCardDeal', method].sort());
    expect(sound.playCardDeal).toHaveBeenCalledTimes(1);
    expect(sound[method]).toHaveBeenCalledTimes(1);
  });

  it('is silent when mounted on an already settled hand', () => {
    const sound = mockSound();
    const view = new BaccaratView({ ...callbacks, sound, onBet() {} });
    view.mount(container());
    view.update(resolved(200), 1000);
    expect(called(sound)).toEqual([]);
  });
});

describe('dice sounds', () => {
  const resolved = (won: boolean): HighLowDiceState => ({
    ...createInitialHighLowDiceState(), phase: 'resolved', dice: [3, 4], total: 7,
    betCents: 100, won, payoutCents: won ? 200 : 0,
  });
  const mount = () => {
    const sound = mockSound();
    const view = new DiceView({ ...callbacks, sound, onRoll() {} });
    view.mount(container());
    view.update(createInitialHighLowDiceState(), 1000, false);
    return { sound, view };
  };

  it.each([[true, 'playWin'], [false, 'playLose']] as const)(
    'rolls, and plays the result only once the dice land (won %s)',
    (won, method) => {
      const { sound, view } = mount();
      view.update(resolved(won), 1000, true);
      view.update(resolved(won), 1000, true);
      expect(called(sound)).toEqual(['playDiceRoll']);
      view.update(resolved(won), 1000, false);
      view.update(resolved(won), 1000, false);
      expect(sound.playDiceRoll).toHaveBeenCalledTimes(1);
      expect(sound[method]).toHaveBeenCalledTimes(1);
      expect(called(sound)).toHaveLength(2);
    },
  );

  it('without a 3D table rolls and settles together', () => {
    const { sound, view } = mount();
    view.update(resolved(true), 1000, false);
    expect(called(sound).sort()).toEqual(['playDiceRoll', 'playWin']);
  });
});

describe('casino war sounds', () => {
  const base = createInitialCasinoWarState();
  const state = (patch: Partial<CasinoWarState>): CasinoWarState => ({ ...base, betCents: 100, ...patch });
  const mount = (first: CasinoWarState) => {
    const sound = mockSound();
    const view = new CasinoWarView({ ...callbacks, sound, onDeal() {}, onWar() {}, onSurrender() {} });
    view.mount(container());
    view.update(first, 1000);
    return { sound, view };
  };
  const card = { rank: 'A', suit: 'spades' } as const;

  it.each(SETTLEMENTS)('deals, then settles a %i payout with %s', (payoutCents, method) => {
    const { sound, view } = mount(base);
    view.update(state({ phase: 'resolved', outcome: 'win', payoutCents }), 1000);
    expect(called(sound).sort()).toEqual(['playCardDeal', method].sort());
  });

  it('a tie only deals; going to war deals again and settles', () => {
    const { sound, view } = mount(base);
    view.update(state({ phase: 'tie' }), 900);
    expect(called(sound)).toEqual(['playCardDeal']);
    clear(sound);
    view.update(state({ phase: 'resolved', warPlayerCard: card, warBetCents: 100, outcome: 'war_win', payoutCents: 300 }), 900);
    expect(called(sound).sort()).toEqual(['playCardDeal', 'playWin']);
  });

  it('surrender deals nothing', () => {
    const { sound, view } = mount(state({ phase: 'tie' }));
    view.update(state({ phase: 'resolved', outcome: 'surrender', payoutCents: 50 }), 1000);
    expect(called(sound)).toEqual(['playLose']);
  });
});

describe('money wheel, plinko and monte sounds', () => {
  const games = [
    ['money wheel', (sound: MockSound) => new MoneyWheelView({ ...callbacks, sound, onSpin() {} }),
      createInitialMoneyWheelState(), 'playChip'],
    ['plinko', (sound: MockSound) => new PlinkoView({ ...callbacks, sound, onDrop() {} }),
      createInitialPlinkoState(), 'playChip'],
    ['monte', (sound: MockSound) => new MonteView({ ...callbacks, sound, onStart() {}, onPick() {} }),
      createInitialThreeCardMonteState(), 'playCardDeal'],
  ] as const;

  describe.each(games)('%s', (_name, create, idle, startSound) => {
    it.each(SETTLEMENTS)('starts, then hides a %i payout until it lands (%s)', (payoutCents, method) => {
      const sound = mockSound();
      const view = create(sound) as MoneyWheelView;
      view.mount(container());
      view.update(idle as never, 1000);
      const running = { ...idle, phase: 'resolved', betCents: 100, payoutCents } as never;
      view.update(running, 1000, true);
      expect(called(sound)).toEqual([startSound]);
      clear(sound);
      view.update(running, 1000, false);
      expect(called(sound)).toEqual([method]);
    });
  });
});

describe('scratch-off sounds', () => {
  const ticket = (patch: Partial<ScratchOffState>): ScratchOffState => ({
    ...createInitialScratchOffState(), phase: 'scratching', ticketCostCents: 100,
    panels: [2, 2, 2], ...patch,
  });

  it.each(SETTLEMENTS)('buys, scratches and settles a %i payout with %s', (payoutCents, method) => {
    const sound = mockSound();
    const view = new ScratchOffView({ ...callbacks, sound, onBuy() {}, onReveal() {} });
    view.mount(container());
    view.update(createInitialScratchOffState(), 1000);
    view.update(ticket({}), 900);
    expect(called(sound)).toEqual(['playChip']);
    clear(sound);
    view.update(ticket({ revealed: [true, false, false] }), 900);
    expect(called(sound)).toEqual(['playScratch']);
    clear(sound);
    view.update(ticket({ revealed: [true, true, true], phase: 'resolved', payoutCents }), 900);
    expect(called(sound).sort()).toEqual(['playScratch', method].sort());
  });
});

describe('lounge table ticks', () => {
  function open() {
    const sound = mockSound();
    const moneyWheel = new MoneyWheel3D();
    const plinko: [PlinkoMachine3D, PlinkoMachine3D] = [new PlinkoMachine3D(), new PlinkoMachine3D()];
    const monte = new MonteTable3D();
    const casinoWar = new CasinoWarTable3D();
    let state = createInitialState(() => 0.5);
    state.phase = 'shift';
    state.players[LOCAL_PLAYER_ID].cashCents = 5000;
    const root = container();
    const lounge = createLounge({ monte, moneyWheel, casinoWar, plinko }, root, () => state,
      (action) => (state = dispatch(state, action)), () => {}, sound);
    const press = (label: string) => {
      const find = (el: any): any =>
        el.tagName === 'BUTTON' && el.textContent === label ? el : el.children.map(find).find(Boolean);
      find(root).onclick();
    };
    const run = () => {
      for (let i = 0; i < 400; i++) lounge.update(1 / 60);
    };
    return { sound, lounge, press, run, player: () => state.players[LOCAL_PLAYER_ID] };
  }

  it('the money wheel ticks as segments pass, then settles', () => {
    const { sound, lounge, press, run } = open();
    lounge.open('money_wheel', 0);
    press('Spin');
    run();
    expect(sound.playWheelTick.mock.calls.length).toBeGreaterThan(20);
    expect(sound.playWin.mock.calls.length + sound.playLose.mock.calls.length).toBe(1);
  });

  it('the plinko chip ticks on each peg', () => {
    const { sound, lounge, press, run } = open();
    lounge.open('plinko', 0);
    press('Drop');
    run();
    expect(sound.playPegTick.mock.calls.length).toBeGreaterThan(3);
  });

  it('a power cut mid-spin or with a ticket half scratched settles the money once (V4F)', () => {
    const { sound, lounge, press, player } = open();
    const shown = () => lounge.hudState().players[LOCAL_PLAYER_ID].cashCents;
    lounge.open('money_wheel', 0);
    press('Spin');
    const paid = player().cashCents;
    expect(paid).not.toBe(5000);
    expect(shown()).toBe(5000); // the wheel still hides it
    clear(sound);
    lounge.unmount();
    expect([player().cashCents, shown(), called(sound).length]).toEqual([paid, paid, 0]);
    for (let i = 0; i < 400; i++) lounge.update(1 / 60);
    expect([player().cashCents, shown(), called(sound).length]).toEqual([paid, paid, 0]);
    lounge.open('money_wheel', 0);
    expect([player().cashCents, shown()]).toEqual([paid, paid]);
    lounge.unmount();
  });

  it('leaving mid-drop is silent', () => {
    const { sound, lounge, press } = open();
    lounge.open('plinko', 0);
    press('Drop');
    clear(sound);
    lounge.unmount();
    expect(called(sound)).toEqual([]);
  });
});

describe('blackjack sounds', () => {
  it('a push returns the chips audibly', () => {
    const sound = mockSound();
    const view = new BlackjackView(sound);
    view.mount(container(), () => {}, () => {});
    const state = createInitialState(() => 0.5);
    view.render(state, LOCAL_PLAYER_ID);
    const player = state.players[LOCAL_PLAYER_ID];
    const next = {
      ...state,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...player,
          blackjack: { ...player.blackjack, phase: 'resolved' as const, outcome: 'push' as const },
          shiftStats: { ...player.shiftStats, blackjackHandsPlayed: 1 },
        },
      },
    };
    view.render(next, LOCAL_PLAYER_ID);
    view.render(next, LOCAL_PLAYER_ID);
    expect(sound.playChip).toHaveBeenCalledTimes(1);
  });
});
