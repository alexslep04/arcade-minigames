/**
 * The saved days of one run, in the browser's storage: one entry per day, all written at once under
 * one key. Nothing here throws. A save that would cost the player something asks first: it returns
 * the question and a consent, and saves when it gets that consent back while the same text is still
 * stored. What cannot be read is never dropped without such a question. Storage, clock and ids are
 * passed in; no DOM.
 *
 * Stored: `{ version, runId, days: [{ savedAt, checkpoint }] }`.
 */
import { LOCAL_PLAYER_ID } from './sim/config';
import { readCheckpoint, type BoundaryPhase, type RunCheckpoint } from './sim/runCheckpoint';

export const RUN_SAVES_STORAGE_KEY = 'payToWork.savedRun';
/**
 * Of the history around the checkpoints; each of those has its own. Raise it together with theirs:
 * else an older game takes the newer days for damaged ones, and offers to replace them one by one.
 */
export const RUN_SAVES_VERSION = 1;

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Why nothing stored can be used: no storage at all, a version this game does not know, or no history in it. */
export type HistoryProblem = 'storage_disabled' | 'unknown_version' | 'unreadable_history';

export interface ReadableDay {
  readonly readable: true;
  readonly day: number;
  readonly phase: BoundaryPhase;
  readonly cashCents: number;
  /** Milliseconds since 1970, or null if that part was damaged. */
  readonly savedAt: number | null;
}
/** Stored, but damaged: it cannot be loaded. */
export interface UnreadableDay {
  readonly readable: false;
  readonly day: number;
}
export type SavedDay = ReadableDay | UnreadableDay;

export type ListResult =
  /** The latest day first; empty when nothing is saved. */
  | { readonly status: 'listed'; readonly days: readonly SavedDay[] }
  | { readonly status: 'failed'; readonly reason: HistoryProblem };

export type LoadResult =
  /** Play on with `restoreRun(checkpoint)`, and save with this `runId` from then on. */
  | { readonly status: 'loaded'; readonly runId: string; readonly checkpoint: RunCheckpoint }
  | { readonly status: 'failed'; readonly reason: HistoryProblem | 'no_such_day' | 'damaged_day' };

/** What a save would cost. */
export type SaveQuestion =
  /** All `count` saved days of a different run go, damaged ones too. */
  | { readonly kind: 'other_run'; readonly count: number }
  /** These later days of the same run go, the first one first. `damagedDay`: so does the entry of the day itself, which is damaged. */
  | { readonly kind: 'later_days'; readonly days: readonly number[]; readonly damagedDay?: number }
  /** The entry of this very day is there but damaged, and goes. */
  | { readonly kind: 'damaged_day'; readonly day: number }
  /** All that is stored goes: another version of the game wrote it, or it cannot be read. */
  | { readonly kind: 'unknown_version' | 'unreadable_history' };

/** A yes to one question only: to this save, over what was stored when it was asked. Pass it back as it is. */
export interface SaveConsent {
  readonly runId: string;
  readonly day: number;
  readonly stored: string | null;
}

export interface SaveOptions {
  /** From `newRunId` when the run began, or from `load`. */
  readonly runId: string;
  readonly consent?: SaveConsent;
}

export type SaveFailure =
  /** The run cannot be saved as it is now. */
  | 'not_a_checkpoint'
  | 'storage_disabled'
  | 'storage_full'
  /** The browser refused it, or did not keep it. */
  | 'write_failed';

export type SaveResult =
  | { readonly status: 'saved'; readonly saved: ReadableDay }
  /** Nothing has changed. To go on, save again with `consent`; it may ask again. */
  | { readonly status: 'confirm'; readonly question: SaveQuestion; readonly consent: SaveConsent }
  /** What was stored before still is, except perhaps after `write_failed`: there nobody knows. */
  | { readonly status: 'failed'; readonly reason: SaveFailure };

/** An entry may be anything; it is looked at only when its day is asked for. */
interface History {
  readonly runId: string;
  readonly days: readonly unknown[];
}

interface Stored {
  readonly text: string | null;
  readonly history: History | 'unknown_version' | 'unreadable_history';
}

export class RunSaves {
  constructor(
    /** Null when the browser gives none. */
    private readonly storage: SaveStorage | null,
    private readonly now: () => number,
    private readonly createId: () => string,
  ) {}

  /** For a new game and for a restarted run. Changes nothing that is stored. */
  newRunId(): string {
    return this.createId();
  }

  list(): ListResult {
    const stored = this.read();
    if (!stored) return { status: 'failed', reason: 'storage_disabled' };
    if (typeof stored.history === 'string') return { status: 'failed', reason: stored.history };
    const days = [...entriesByDay(stored.history)].map(([day, entries]): SavedDay => {
      const entry = newestReadable(entries);
      return entry ? describeDay(entry) : { readable: false, day };
    });
    return { status: 'listed', days: days.sort((a, b) => b.day - a.day) };
  }

  load(day: number): LoadResult {
    const stored = this.read();
    if (!stored) return { status: 'failed', reason: 'storage_disabled' };
    if (typeof stored.history === 'string') return { status: 'failed', reason: stored.history };
    const entries = entriesByDay(stored.history).get(day);
    if (!entries) return { status: 'failed', reason: 'no_such_day' };
    const entry = newestReadable(entries);
    return entry
      ? { status: 'loaded', runId: stored.history.runId, checkpoint: entry.checkpoint }
      : { status: 'failed', reason: 'damaged_day' };
  }

  /** Takes what `makeCheckpoint` gives, null included. */
  save(candidate: RunCheckpoint | null, { runId, consent }: SaveOptions): SaveResult {
    const checkpoint = readCheckpoint(candidate);
    if (!checkpoint) return { status: 'failed', reason: 'not_a_checkpoint' };
    const stored = this.read();
    if (!this.storage || !stored) return { status: 'failed', reason: 'storage_disabled' };

    const { day } = checkpoint;
    const question = questionFor(stored.history, runId, day);
    if (question && !(consent?.runId === runId && consent.day === day && consent.stored === stored.text)) {
      return { status: 'confirm', question, consent: { runId, day, stored: stored.text } };
    }

    const entry: ReadEntry = { savedAt: this.now(), checkpoint };
    const problem = write(this.storage, { runId, days: [...daysToKeep(stored.history, runId, day), entry] });
    return problem ? { status: 'failed', reason: problem } : { status: 'saved', saved: describeDay(entry) };
  }

  /** What is stored now, or null when the browser does not let us look. */
  private read(): Stored | null {
    if (!this.storage) return null;
    try {
      const text = this.storage.getItem(RUN_SAVES_STORAGE_KEY);
      return { text, history: text === null ? { runId: '', days: [] } : parseHistory(text) };
    } catch {
      return null;
    }
  }
}

/** The browser's own storage, or null: where it is blocked, even the look at it throws. */
export function browserStorage(): SaveStorage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The one for the real game. */
export function createBrowserRunSaves(): RunSaves {
  // Not crypto.randomUUID: a browser has that only on https and localhost.
  const createId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return new RunSaves(browserStorage(), () => Date.now(), createId);
}

/** A field of anything at all; undefined when there is none. */
function fieldOf(value: unknown, key: string): unknown {
  return (value as Record<string, unknown> | null | undefined)?.[key];
}

function parseHistory(text: string): Stored['history'] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return 'unreadable_history';
  }
  const version = fieldOf(value, 'version');
  if (typeof version === 'number' && version !== RUN_SAVES_VERSION) return 'unknown_version';
  const runId = fieldOf(value, 'runId');
  const days = fieldOf(value, 'days');
  return version === RUN_SAVES_VERSION && typeof runId === 'string' && Array.isArray(days)
    ? { runId, days }
    : 'unreadable_history';
}

/** The day an entry says it is of, damaged or not; null when it does not say. */
function dayOf(entry: unknown): number | null {
  const day = fieldOf(fieldOf(entry, 'checkpoint'), 'day');
  return typeof day === 'number' && Number.isSafeInteger(day) && day >= 1 ? day : null;
}

/** All entries that say their day. One each, unless somebody else wrote the text. */
function entriesByDay({ days }: History): Map<number, unknown[]> {
  const byDay = new Map<number, unknown[]>();
  for (const entry of days) {
    const day = dayOf(entry);
    if (day === null) continue;
    const entries = byDay.get(day);
    if (entries) entries.push(entry);
    else byDay.set(day, [entry]);
  }
  return byDay;
}

interface ReadEntry {
  readonly savedAt: number | null;
  readonly checkpoint: RunCheckpoint;
}

/** The latest moment a Date can show. */
const MAX_TIME = 8.64e15;

function newestReadable(entries: readonly unknown[]): ReadEntry | null {
  let newest: ReadEntry | null = null;
  for (const entry of entries) {
    const checkpoint = readCheckpoint(fieldOf(entry, 'checkpoint'));
    if (!checkpoint) continue;
    const time = fieldOf(entry, 'savedAt');
    const savedAt = typeof time === 'number' && Math.abs(time) <= MAX_TIME ? time : null;
    if (!newest || (savedAt ?? -Infinity) >= (newest.savedAt ?? -Infinity)) newest = { savedAt, checkpoint };
  }
  return newest;
}

function describeDay({ savedAt, checkpoint }: ReadEntry): ReadableDay {
  const { day, phase, state } = checkpoint;
  return { readable: true, day, phase, cashCents: state.players[LOCAL_PLAYER_ID].cashCents, savedAt };
}

/** What a save of this day would cost; null when nothing but the day's own earlier save. */
function questionFor(history: Stored['history'], runId: string, day: number): SaveQuestion | null {
  if (typeof history === 'string') return { kind: history };
  if (history.days.length === 0) return null;
  if (history.runId !== runId) return { kind: 'other_run', count: history.days.length };
  const byDay = entriesByDay(history);
  const later = [...byDay.keys()].filter((other) => other > day).sort((a, b) => a - b);
  const own = byDay.get(day);
  const damaged = own !== undefined && !newestReadable(own);
  if (later.length > 0) return { kind: 'later_days', days: later, ...(damaged ? { damagedDay: day } : {}) };
  return damaged ? { kind: 'damaged_day', day } : null;
}

/** The earlier days of the same run, and the entries that do not say their day: as they are, damaged or not. */
function daysToKeep(history: Stored['history'], runId: string, day: number): readonly unknown[] {
  if (typeof history === 'string' || history.runId !== runId) return [];
  return history.days.filter((entry) => (dayOf(entry) ?? 0) < day);
}

const FULL_STORAGE_ERRORS: readonly unknown[] = ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'];

/** All in one `setItem`, which changes nothing if it throws. Returns what went wrong. */
function write(storage: SaveStorage, { runId, days }: History): 'storage_full' | 'write_failed' | null {
  try {
    const text = JSON.stringify({ version: RUN_SAVES_VERSION, runId, days });
    storage.setItem(RUN_SAVES_STORAGE_KEY, text);
    return storage.getItem(RUN_SAVES_STORAGE_KEY) === text ? null : 'write_failed';
  } catch (error) {
    return FULL_STORAGE_ERRORS.includes((error as { name?: unknown } | null)?.name) ? 'storage_full' : 'write_failed';
  }
}
