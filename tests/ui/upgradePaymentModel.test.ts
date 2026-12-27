import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID, UPGRADES } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, UpgradeId } from '../../src/sim/types';
import {
  buildUpgradePayment, COUNTERFEITS_CAUGHT_TEXT, startingUpgradePayment, upgradeOutcome, upgradeOutcomeSound,
  upgradeOutcomeText, upgradeRiskText,
} from '../../src/ui/upgradePaymentModel';

const playerId = LOCAL_PLAYER_ID;

/** Before a shift, each pile split between pockets and locker. */
function owning(real: number, fakes: number): GameState {
  const base = createInitialState(() => 0.5);
  const me = base.players[playerId];
  const half = (n: number) => Math.floor(n / 2);
  return {
    ...base,
    tickets: half(real),
    players: {
      [playerId]: {
        ...me,
        pockets: { ...me.pockets, counterfeits: half(fakes) },
        locker: { ...me.locker, tickets: real - half(real), counterfeits: fakes - half(fakes) },
      },
    },
  };
}

const pay = (state: GameState, fakes: number, upgradeId: UpgradeId = 'sticky_fingers') =>
  buildUpgradePayment(state, playerId, upgradeId, fakes);

describe('buildUpgradePayment', () => {
  it('the slider keeps to what can be paid', () => {
    expect(UPGRADES.sticky_fingers.costs[0]).toBe(600);
    const s = owning(400, 1000);
    expect(pay(s, 0)).toEqual({
      cost: 600, fakes: 200, real: 400, minFakes: 200, maxFakes: 600, riskPercent: 0, affordable: true,
    });
    expect(pay(s, 450)).toMatchObject({ fakes: 450, real: 150 });
    expect(pay(s, 1000)).toMatchObject({ fakes: 600, real: 0, riskPercent: 75 });
    expect(pay(owning(5000, 100), 600)).toMatchObject({ fakes: 100, real: 500, minFakes: 0, maxFakes: 100 });
  });

  it('is affordable exactly when the sim takes every count between the limits', () => {
    for (const [real, fakes] of [[0, 0], [600, 0], [599, 0], [599, 1], [300, 299], [300, 300], [0, 600], [0, 599]]) {
      const s = owning(real, fakes);
      const { affordable, minFakes, maxFakes } = pay(s, 0);
      expect(affordable, `${real} real, ${fakes} fake`).toBe(real + fakes >= 600);
      const buy = (counterfeits: number) =>
        dispatch(s, { type: 'BUY_UPGRADE', playerId, upgradeId: 'sticky_fingers', counterfeits }, () => 0.99);
      if (affordable) {
        for (const n of [minFakes, maxFakes]) expect(buy(n).upgrades.sticky_fingers).toBe(1);
        expect(buy(minFakes - 1)).toBe(s);
        expect(buy(maxFakes + 1)).toBe(s);
      } else {
        expect(buy(minFakes)).toBe(s);
      }
    }
  });

  it('starts at the most fakes that carry no risk, inside the limits', () => {
    const start = (real: number, fakes: number) => startingUpgradePayment(owning(real, fakes), playerId, 'sticky_fingers');
    expect(start(600, 1000)).toMatchObject({ fakes: 300, riskPercent: 0 });
    expect(start(600, 120)).toMatchObject({ fakes: 120, riskPercent: 0 });
    expect(start(100, 1000)).toMatchObject({ fakes: 500, riskPercent: 50 });
  });

  it('says the risk in words, and never "No risk" for a real one', () => {
    const s = { ...owning(0, 11000), upgrades: { ...createInitialState().upgrades, ticket_printer: 4 } };
    const real = { ...s, tickets: 11000 };
    const text = (fakes: number) => upgradeRiskText(pay(real, fakes, 'ticket_printer'));
    expect(text(5500)).toBe('No risk');
    expect(text(5501)).toBe('1% chance of being caught');
    expect(text(8800)).toBe('45% chance of being caught');
    expect(text(11000)).toBe('75% chance of being caught');
  });

  it('a maxed upgrade is never affordable', () => {
    const s = owning(9000, 9000);
    const maxed = { ...s, upgrades: { ...s.upgrades, sticky_fingers: UPGRADES.sticky_fingers.maxLevel } };
    expect(pay(maxed, 0).affordable).toBe(false);
  });
});

it('tells bought, caught and refused apart, each with its own sound and words', () => {
  const s = owning(0, 600);
  const buy = (counterfeits: number, draw: number) => {
    const after = dispatch(s, { type: 'BUY_UPGRADE', playerId, upgradeId: 'sticky_fingers', counterfeits }, () => draw);
    const outcome = upgradeOutcome(s, after, 'sticky_fingers');
    return [outcome, upgradeOutcomeSound(outcome), upgradeOutcomeText(after, 'sticky_fingers', outcome)];
  };
  expect(buy(600, 0.99)).toEqual(['bought', 'playTicketPayout', 'Sticky Fingers is now level 1.']);
  expect(buy(600, 0)).toEqual(['caught', 'playLose', COUNTERFEITS_CAUGHT_TEXT]);
  expect(buy(0, 0)).toEqual(['refused', 'playMiss', "You can't pay for that upgrade. Nothing was spent."]);
  expect(COUNTERFEITS_CAUGHT_TEXT).toBe('The clerk spotted the fakes and kept them. A guard will follow you all shift.');
});
