/**
 * V5D D6: the whole run's totals, for the ending screens. Pure; draws no rng.
 * Cash earned is what jobs, finds, sales and thefts pay, plus each shift's casino net above zero.
 * Loans, refunds, returned stakes and cash moved to or from the locker are no earnings, and nothing
 * lost, spent or confiscated comes off.
 */
import type { GameState } from './types';

export function createRunTotals(): GameState['runTotals'] {
  return { cashEarnedCents: 0, jobsDone: 0, timesCaught: 0 };
}

/** Call wherever new cash is paid to the player, with the state it was paid in. */
export function countCashEarned(state: GameState, cents: number): GameState {
  const { runTotals } = state;
  return { ...state, runTotals: { ...runTotals, cashEarnedCents: runTotals.cashEarnedCents + cents } };
}

/** Once as a shift ends, after its open bets are settled. A losing shift takes nothing off. */
export function countCasinoWinnings(state: GameState): GameState {
  const wonCents = Object.values(state.players)
    .reduce((sum, { shiftStats }) => sum + Math.max(0, shiftStats.casinoNetCents), 0);
  return countCashEarned(state, wonCents);
}

/** Shifts started this run: the one under way or just ended counts, the one about to start does not. */
export function shiftsWorked({ phase, shift }: Pick<GameState, 'phase' | 'shift'>): number {
  return phase === 'pre_shift' ? shift - 1 : shift;
}
