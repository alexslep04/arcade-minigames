import { shiftsWorked } from '../sim/runTotals';
import type { DeedState, GameState } from '../sim/types';

/** How the arcade was won. */
export type EndingKind = NonNullable<DeedState['owner']>;

export interface EndingView {
  how: EndingKind;
  title: string;
  lines: readonly string[];
  /** The run's totals, in the order shown. */
  totals: readonly { label: string; value: string }[];
}

const KEEP_PLAYING_LINE = 'Keep playing and every perk stays on, but a missed quota still ends the run.';

const ENDINGS: Record<EndingKind, Pick<EndingView, 'title' | 'lines'>> = {
  bought: {
    title: 'THE ARCADE IS YOURS',
    lines: ['The boss signs it over to you.', KEEP_PLAYING_LINE],
  },
  stolen: {
    title: 'YOU WALKED OUT WITH THE DEED',
    lines: ['The boss has nothing left to sell.', KEEP_PLAYING_LINE],
  },
};

const dollarsAndCents = (cents: number): string =>
  `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** `state` is the one after the win. */
export function buildEndingView(state: GameState, how: EndingKind): EndingView {
  const { cashEarnedCents, jobsDone, timesCaught } = state.runTotals;
  return {
    how,
    ...ENDINGS[how],
    totals: [
      { label: 'Shifts worked', value: shiftsWorked(state).toLocaleString() },
      { label: 'Cash earned', value: dollarsAndCents(cashEarnedCents) },
      { label: 'Tickets won', value: state.totalTicketsEarned.toLocaleString() },
      { label: 'Jobs done', value: jobsDone.toLocaleString() },
      { label: 'Times caught', value: timesCaught.toLocaleString() },
    ],
  };
}
