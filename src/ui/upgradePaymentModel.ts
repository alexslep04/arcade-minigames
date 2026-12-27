import { UPGRADES } from '../sim/config';
import { counterfeitRisk, ownedCounterfeits, ownedTickets } from '../sim/savings';
import type { GameState, PlayerId, UpgradeId } from '../sim/types';

/** One way to split the price of an upgrade's next level between counterfeit and real tickets. */
export interface UpgradePayment {
  cost: number;
  fakes: number;
  real: number;
  /** The fewest fakes that still cover the price, and the most that can be offered. */
  minFakes: number;
  maxFakes: number;
  /** A whole percent; 0 only when there is no risk at all. */
  riskPercent: number;
  affordable: boolean;
}

export type UpgradeOutcome = 'bought' | 'caught' | 'refused';

export const COUNTERFEITS_CAUGHT_TEXT =
  'The clerk spotted the fakes and kept them. A guard will follow you all shift.';

/** What the player owns, split once some of it is in the locker. */
export function balanceText(
  name: string, owned: number, carried: number, format: (amount: number) => string = (n) => n.toLocaleString(),
): string {
  const stored = owned - carried;
  const total = `${name}: ${format(owned)}`;
  return stored > 0 ? `${total} (${format(carried)} on you, ${format(stored)} in your locker)` : total;
}

/** `fakes` is moved to the nearest count that can be paid. A maxed upgrade is never affordable. */
export function buildUpgradePayment(
  state: GameState, playerId: PlayerId, upgradeId: UpgradeId, fakes: number,
): UpgradePayment {
  const cost = UPGRADES[upgradeId].costs[state.upgrades[upgradeId]];
  const player = state.players[playerId];
  if (cost === undefined || !player) {
    return { cost: cost ?? 0, fakes: 0, real: 0, minFakes: 0, maxFakes: 0, riskPercent: 0, affordable: false };
  }
  const minFakes = Math.max(0, cost - ownedTickets(state, playerId));
  const maxFakes = Math.min(cost, ownedCounterfeits(player));
  const offered = Math.min(maxFakes, Math.max(minFakes, Math.round(fakes)));
  const risk = counterfeitRisk(cost, offered);
  return {
    cost,
    fakes: offered,
    real: cost - offered,
    minFakes,
    maxFakes,
    riskPercent: risk > 0 ? Math.max(1, Math.round(risk * 100)) : 0,
    affordable: minFakes <= maxFakes,
  };
}

/** Where the payment step starts: the most fakes that carry no risk, or the nearest count that can be paid. */
export function startingUpgradePayment(state: GameState, playerId: PlayerId, upgradeId: UpgradeId): UpgradePayment {
  const { cost } = buildUpgradePayment(state, playerId, upgradeId, 0);
  return buildUpgradePayment(state, playerId, upgradeId, Math.floor(cost / 2));
}

export function upgradeRiskText({ riskPercent }: UpgradePayment): string {
  return riskPercent === 0 ? 'No risk' : `${riskPercent}% chance of being caught`;
}

/** What a BUY_UPGRADE did, from the state before and after it. */
export function upgradeOutcome(before: GameState, after: GameState, upgradeId: UpgradeId): UpgradeOutcome {
  if (after === before) return 'refused';
  return after.upgrades[upgradeId] > before.upgrades[upgradeId] ? 'bought' : 'caught';
}

const OUTCOME_SOUNDS = { bought: 'playTicketPayout', caught: 'playLose', refused: 'playMiss' } as const;

/** The sound to play for it. */
export function upgradeOutcomeSound(outcome: UpgradeOutcome): (typeof OUTCOME_SOUNDS)[UpgradeOutcome] {
  return OUTCOME_SOUNDS[outcome];
}

/** What the shop says about it; `state` is the one after. */
export function upgradeOutcomeText(state: GameState, upgradeId: UpgradeId, outcome: UpgradeOutcome): string {
  switch (outcome) {
    case 'bought':
      return `${UPGRADES[upgradeId].name} is now level ${state.upgrades[upgradeId]}.`;
    case 'caught':
      return COUNTERFEITS_CAUGHT_TEXT;
    case 'refused':
      return "You can't pay for that upgrade. Nothing was spent.";
  }
}
