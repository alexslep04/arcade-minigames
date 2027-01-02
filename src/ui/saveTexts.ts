/** Every text about saving and loading, apart from the guidebook's. Pure. */
import type { HistoryProblem, ListResult, LoadResult, ReadableDay, SaveFailure, SaveQuestion } from '../runSaves';
import { canSaveRun } from '../sim/runCheckpoint';
import type { GameState } from '../sim/types';

const PHASE_TEXT: Record<ReadableDay['phase'], string> = {
  pre_shift: 'Before the shift',
  report: 'Shift report',
};

/** "$12.50", or "-$3.00". */
const cash = (cents: number) =>
  `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const savedAtText = (time: number | null) =>
  time === null ? 'Save time unknown' : new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The line under a day's name in the picker. */
export const savedDayDetails = ({ phase, cashCents, savedAt }: ReadableDay): string =>
  `${PHASE_TEXT[phase]} · ${cash(cashCents)} · ${savedAtText(savedAt)}`;

export const DAMAGED_DAY_DETAILS = 'Damaged, cannot be opened';

const countDays = (n: number, what: string) => `${n} ${what} day${n === 1 ? '' : 's'}`;

/** "Day 4", "Days 2 and 3" or "Days 1 to 5, 7 and 9". */
export function dayNames(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const day of sorted) {
    const run = runs[runs.length - 1];
    if (run && day === run[run.length - 1] + 1) run.push(day);
    else runs.push([day]);
  }
  const parts = runs.flatMap((run) => (run.length > 2 ? [`${run[0]} to ${run[run.length - 1]}`] : run.map(String)));
  const last = parts.pop();
  return `Day${sorted.length === 1 ? '' : 's'} ${parts.length > 0 ? `${parts.join(', ')} and ` : ''}${last}`;
}

const HISTORY_PROBLEMS: Record<HistoryProblem, string> = {
  storage_disabled: 'This browser does not let the game keep saves, so there is nothing to load. Allow site data for this page, then reload it.',
  unknown_version: 'The saved run was made by another version of the game. This one cannot open it.',
  unreadable_history: 'The saved run is damaged and cannot be opened.',
};

/** Why Home cannot load anything; null when it can. */
export function loadingUnavailable(result: ListResult): string | null {
  if (result.status === 'failed') return HISTORY_PROBLEMS[result.reason];
  if (result.days.length === 0) return 'No saved days in this browser yet.';
  return result.days.some(({ readable }) => readable) ? null
    : `${dayNames(result.days.map(({ day }) => day))} ${result.days.length === 1 ? 'is' : 'are'} saved here but damaged, and cannot be opened.`;
}

export function loadFailureText(reason: Extract<LoadResult, { status: 'failed' }>['reason'], day: number): string {
  if (reason === 'no_such_day') return `Day ${day} is not saved here any more.`;
  if (reason === 'damaged_day') return `Day ${day} is damaged and cannot be opened.`;
  return HISTORY_PROBLEMS[reason];
}

/** Why the run cannot be saved as it is now; null when it can. */
export function saveBlocked(state: GameState): string | null {
  if (state.phase === 'fired') return 'This run is over, so there is nothing left to save.';
  if (state.phase === 'shift') return 'You cannot save during a shift. Saving opens on the shift report and before you clock in.';
  return canSaveRun(state) ? null : 'The game cannot save this day as it is now. Try again after the next shift.';
}

export const savedText = (day: number) => `Saved. Day ${day} is in this browser.`;
export const SAVE_CANCELLED_TEXT = 'Not saved. Your saved days are as they were.';

export function saveFailureText(reason: SaveFailure, day: number): string {
  switch (reason) {
    case 'not_a_checkpoint': return `Day ${day} was not saved. The game cannot save it as it is now.`;
    case 'storage_disabled': return `Day ${day} was not saved. This browser does not let the game keep saves.`;
    case 'storage_full': return `Day ${day} was not saved. This browser has no room left for the game.`;
    // What was there before may be gone too: the browser did not say.
    case 'write_failed': return `The save could not be confirmed. Day ${day} may not be saved, and older saves may be affected. Try again.`;
  }
}

export interface QuestionText {
  readonly title: string;
  readonly lines: readonly string[];
  readonly yes: string;
  readonly no: string;
}

/** What a save of `day` would cost. `listed`: the saved days that say which they are. */
export function saveQuestionText(question: SaveQuestion, day: number, listed: readonly number[]): QuestionText {
  const no = 'Cancel';
  switch (question.kind) {
    case 'other_run': {
      const nameless = question.count - listed.length;
      const names = [
        ...(listed.length > 0 ? [dayNames(listed)] : []),
        ...(nameless > 0 ? [`${nameless} that cannot be read`] : []),
      ].join(', and ');
      return {
        title: 'Replace the saved run?',
        lines: [
          'This browser holds one saved run at a time, and it is not this one.',
          `Saving Day ${day} deletes its ${countDays(question.count, 'saved')}: ${names}.`,
        ],
        yes: 'Delete Them and Save', no,
      };
    }
    case 'later_days':
      return {
        title: 'Delete the later days?',
        lines: [
          `Saving Day ${day} now deletes ${countDays(question.days.length, 'later saved')}: ${dayNames(question.days)}.`,
          ...(question.damagedDay === undefined ? [] : [`The Day ${question.damagedDay} already saved is damaged. This save replaces it.`]),
        ],
        yes: 'Delete Them and Save', no,
      };
    case 'damaged_day':
      return {
        title: `Replace the damaged Day ${question.day}?`,
        lines: [`The Day ${question.day} already saved is damaged and cannot be opened. This save replaces it.`],
        yes: 'Replace and Save', no,
      };
    case 'unknown_version':
      return {
        title: 'Replace the saved run?',
        lines: ['The saved run was made by another version of the game.', `Saving Day ${day} deletes all of its saved days.`],
        yes: 'Delete It and Save', no,
      };
    case 'unreadable_history':
      return {
        title: 'Replace the damaged save?',
        lines: ['The saved run is damaged and cannot be opened.', `Saving Day ${day} deletes all that is left of it.`],
        yes: 'Delete It and Save', no,
      };
  }
}

/** Before play that no save holds is thrown away. `savedOnce`: this run was saved or loaded before; `daysKept`: something is saved. */
export function lossQuestionText(
  leaving: 'restart' | 'home', { inShift, savedOnce, daysKept }: { inShift: boolean; savedOnce: boolean; daysKept: boolean },
): QuestionText {
  const action = leaving === 'restart' ? 'Restart Run' : 'Return to Home';
  return {
    title: leaving === 'restart' ? 'Restart the run?' : 'Return to Home?',
    lines: [
      savedOnce ? 'Everything since you last saved or loaded will be lost.' : 'This run was never saved. All of it will be lost.',
      ...(inShift ? ['You cannot save during a shift.'] : []),
      ...(daysKept ? ['Your saved days stay.'] : []),
    ],
    yes: action,
    no: 'Cancel',
  };
}
