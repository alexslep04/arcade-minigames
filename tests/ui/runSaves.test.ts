import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  browserStorage, createBrowserRunSaves, RUN_SAVES_STORAGE_KEY as KEY, RunSaves, type SaveConsent, type SaveResult, type SaveStorage,
} from '../../src/runSaves';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { makeCheckpoint, restoreRun, type RunCheckpoint } from '../../src/sim/runCheckpoint';
import type { GameState } from '../../src/sim/types';
import { KEYBINDS_STORAGE_KEY } from '../../src/ui/keybinds';
import { seeded } from '../sim/playRuns';

/** What a browser keeps: it stays when the game closes, and can be full, blocked or forgetful. */
class FakeStorage implements SaveStorage {
  readonly items = new Map<string, string>();
  writes = 0;
  limit = Infinity;
  failGet: unknown = null;
  failSet: unknown = null;
  forgets = false;

  getItem(key: string): string | null {
    if (this.failGet) throw this.failGet;
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failSet) throw this.failSet;
    if (value.length > this.limit) throw new DOMException('full', 'QuotaExceededError');
    this.writes++;
    if (!this.forgets) this.items.set(key, value);
  }

  get text(): string | undefined { return this.items.get(KEY); }
  set text(value: string) { this.items.set(KEY, value); }
}

/** A prepared day and its report for days 1 to 5 of one run. */
const DAYS: { pre_shift: GameState; report: GameState }[] = [];
for (let s = createInitialState(seeded(1)); DAYS.length < 5;) {
  const shift = dispatch(s, { type: 'START_SHIFT', playerId: P }, seeded(2));
  const report = dispatch({ ...shift, tickets: shift.quota + 50 }, { type: 'CLOCK_OUT', playerId: P }, seeded(3));
  DAYS.push({ pre_shift: s, report });
  s = dispatch(report, { type: 'NEXT_SHIFT' }, seeded(4));
}
const at = (day: number, phase: 'pre_shift' | 'report' = 'report'): RunCheckpoint => makeCheckpoint(DAYS[day - 1][phase])!;

const RUN = 'run-a';
const OTHER = 'run-b';
let clock = 1000;
/** The game opened anew on the same storage. */
const open = (storage: SaveStorage | null) => new RunSaves(storage, () => clock, () => 'made-id');

function storageWith(...days: number[]): FakeStorage {
  const storage = new FakeStorage();
  for (const day of days) {
    clock = day * 1000;
    expect(open(storage).save(at(day), { runId: RUN }).status).toBe('saved');
  }
  storage.writes = 0;
  return storage;
}

const daysIn = (storage: SaveStorage): number[] => {
  const result = open(storage).list();
  return result.status === 'listed' ? result.days.map(({ day }) => day) : [];
};

const consentOf = (result: SaveResult): SaveConsent => {
  if (result.status !== 'confirm') throw new Error(`no question: ${JSON.stringify(result)}`);
  return result.consent;
};

/** Changes what is stored by hand. */
function edit(storage: FakeStorage, change: (history: { version: unknown; runId: unknown; days: any[] }) => void): void {
  const history = JSON.parse(storage.text!);
  change(history);
  storage.text = JSON.stringify(history);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('saved days', () => {
  it('with nothing stored there is nothing to list or load, and nothing is written', () => {
    const storage = new FakeStorage();
    expect(open(storage).list()).toEqual({ status: 'listed', days: [] });
    expect(open(storage).load(1)).toEqual({ status: 'failed', reason: 'no_such_day' });
    expect(storage.writes).toBe(0);
  });

  it('a day is back after the game was closed, with its run id', () => {
    const storage = new FakeStorage();
    clock = 77;
    const saved = { readable: true, day: 1, phase: 'pre_shift', cashCents: DAYS[0].pre_shift.players[P].cashCents, savedAt: 77 };
    expect(open(storage).save(at(1, 'pre_shift'), { runId: RUN })).toEqual({ status: 'saved', saved });
    expect(open(storage).list()).toEqual({ status: 'listed', days: [saved] });
    const loaded = open(storage).load(1);
    expect(loaded).toEqual({ status: 'loaded', runId: RUN, checkpoint: at(1, 'pre_shift') });
    if (loaded.status === 'loaded') expect(restoreRun(loaded.checkpoint)).toStrictEqual(DAYS[0].pre_shift);
  });

  it('is stored as one versioned text under a key of its own', () => {
    const storage = new FakeStorage();
    storage.items.set(KEYBINDS_STORAGE_KEY, 'keys');
    clock = 5;
    open(storage).save(at(1), { runId: RUN });
    expect([...storage.items.keys()]).toEqual([KEYBINDS_STORAGE_KEY, KEY]);
    expect(storage.items.get(KEYBINDS_STORAGE_KEY)).toBe('keys');
    expect([storage.writes, JSON.parse(storage.text!)]).toEqual([1, { version: 1, runId: RUN, days: [{ savedAt: 5, checkpoint: at(1) }] }]);
  });

  it('the latest day is first, whatever the save times and the order stored', () => {
    const storage = storageWith(1, 2, 3);
    edit(storage, ({ days }) => { days.reverse(); days[0].savedAt = 1; });
    expect(daysIn(storage)).toEqual([3, 2, 1]);
  });

  it('a report replaces its own prepared day without a question, and the other days stay as they were', () => {
    const storage = storageWith(1);
    open(storage).save(at(2, 'pre_shift'), { runId: RUN });
    const before = JSON.parse(storage.text!).days[0];
    clock = 9000;
    expect(open(storage).save(at(2), { runId: RUN })).toMatchObject({ status: 'saved', saved: { day: 2, phase: 'report', savedAt: 9000 } });
    expect(open(storage).load(2)).toMatchObject({ checkpoint: { phase: 'report' } });
    expect(JSON.parse(storage.text!).days).toEqual([before, { savedAt: 9000, checkpoint: at(2) }]);
  });

  it('a new run id comes from the source passed in, and stores nothing', () => {
    const storage = storageWith(1);
    expect(open(storage).newRunId()).toBe('made-id');
    expect(storage.writes).toBe(0);
  });
});

describe('a save that costs something asks first', () => {
  it('another run: nothing changes until yes, then the old days are gone', () => {
    const storage = storageWith(1, 2, 3);
    const before = storage.text;
    const asked = open(storage).save(at(1, 'pre_shift'), { runId: OTHER });
    expect(asked).toMatchObject({ status: 'confirm', question: { kind: 'other_run', count: 3 } });
    expect([storage.text, storage.writes]).toEqual([before, 0]);
    // Cancelled, and played on in the old run.
    expect(daysIn(storage)).toEqual([3, 2, 1]);

    expect(open(storage).save(at(1, 'pre_shift'), { runId: OTHER, consent: consentOf(asked) }).status).toBe('saved');
    expect(daysIn(storage)).toEqual([1]);
    expect(open(storage).load(1)).toMatchObject({ status: 'loaded', runId: OTHER });
    // Asked only once.
    expect(open(storage).save(at(2), { runId: OTHER }).status).toBe('saved');
  });

  it('another run on a later day asks too, and keeps no day of the old run', () => {
    const storage = storageWith(1, 2);
    const asked = open(storage).save(at(4), { runId: OTHER });
    expect(asked).toMatchObject({ question: { kind: 'other_run', count: 2 } });
    open(storage).save(at(4), { runId: OTHER, consent: consentOf(asked) });
    expect(daysIn(storage)).toEqual([4]);
  });

  it('an earlier day of the loaded run: the later days go after yes, the earlier ones stay', () => {
    const storage = storageWith(1, 2, 3, 5);
    const before = storage.text;
    const loaded = open(storage).load(2);
    const runId = loaded.status === 'loaded' ? loaded.runId : '';
    const asked = open(storage).save(at(2), { runId });
    expect(asked).toMatchObject({ status: 'confirm', question: { kind: 'later_days', days: [3, 5] } });
    expect([storage.text, storage.writes]).toEqual([before, 0]);
    expect(open(storage).save(at(2), { runId, consent: consentOf(asked) }).status).toBe('saved');
    expect(daysIn(storage)).toEqual([2, 1]);
  });

  it('a yes is not taken when the stored days changed since the question', () => {
    const storage = storageWith(1, 2);
    const first = consentOf(open(storage).save(at(1), { runId: RUN }));
    // Another tab.
    open(storage).save(at(3), { runId: RUN });
    const before = storage.text;
    const again = open(storage).save(at(1), { runId: RUN, consent: first });
    expect(again).toMatchObject({ status: 'confirm', question: { kind: 'later_days', days: [2, 3] } });
    expect(storage.text).toBe(before);
    expect(open(storage).save(at(1), { runId: RUN, consent: consentOf(again) }).status).toBe('saved');
  });

  it('a yes counts for the same save only', () => {
    const storage = storageWith(1, 2, 3);
    const consent = consentOf(open(storage).save(at(2), { runId: RUN }));
    expect(open(storage).save(at(1), { runId: RUN, consent })).toMatchObject({ question: { days: [2, 3] } });
    expect(open(storage).save(at(2), { runId: OTHER, consent })).toMatchObject({ question: { kind: 'other_run' } });
    expect(storage.writes).toBe(0);
  });

  it('a yes to a question that is gone just saves', () => {
    const storage = storageWith(1, 2);
    const consent = consentOf(open(storage).save(at(1), { runId: RUN }));
    storage.items.clear();
    expect(open(storage).save(at(1), { runId: RUN, consent }).status).toBe('saved');
  });
});

describe('a damaged day', () => {
  const damaged = () => {
    const storage = storageWith(1, 2, 3);
    edit(storage, ({ days }) => { days[1].checkpoint.state.tickets = 'many'; days[1].note = 'kept'; });
    return storage;
  };

  it('is listed as unreadable, and the others load', () => {
    const storage = damaged();
    expect(open(storage).list()).toMatchObject({ days: [{ day: 3, readable: true }, { day: 2, readable: false }, { day: 1, readable: true }] });
    expect(open(storage).load(2)).toEqual({ status: 'failed', reason: 'damaged_day' });
    expect([open(storage).load(1).status, open(storage).load(3).status]).toEqual(['loaded', 'loaded']);
  });

  it('stays as it is when another day is saved', () => {
    const storage = damaged();
    const raw = JSON.parse(storage.text!).days[1];
    expect(open(storage).save(at(4), { runId: RUN }).status).toBe('saved');
    expect(JSON.parse(storage.text!).days[1]).toEqual(raw);
    expect(daysIn(storage)).toEqual([4, 3, 2, 1]);
  });

  it('goes only after a yes: as its own day, a later day, or with the other run', () => {
    const storage = damaged();
    expect(open(storage).save(at(1), { runId: RUN })).toMatchObject({ question: { kind: 'later_days', days: [2, 3] } });
    expect(open(storage).save(at(5), { runId: OTHER })).toMatchObject({ question: { kind: 'other_run', count: 3 } });
    edit(storage, ({ days }) => { days.pop(); });
    const asked = open(storage).save(at(2), { runId: RUN });
    expect(asked).toMatchObject({ status: 'confirm', question: { kind: 'damaged_day', day: 2 } });
    expect(open(storage).save(at(2), { runId: RUN, consent: consentOf(asked) }).status).toBe('saved');
    expect(open(storage).load(2).status).toBe('loaded');
  });

  it('the question about the later days also says that the day itself is damaged', () => {
    const question = { kind: 'later_days', days: [3], damagedDay: 2 };
    expect(open(damaged()).save(at(2), { runId: RUN })).toMatchObject({ question });
    const whole = open(storageWith(1, 2, 3)).save(at(2), { runId: RUN });
    expect(whole.status === 'confirm' && whole.question).toEqual({ kind: 'later_days', days: [3] });
  });

  it('one that does not say its day is not listed, but kept', () => {
    for (const lost of [null, 7, 'x', [], {}, { savedAt: 1 }, { checkpoint: { ...at(2), day: -1 } }, { checkpoint: { ...at(2), day: '2' } }, { checkpoint: { ...at(2), day: 1.5 } }]) {
      const storage = storageWith(1);
      edit(storage, ({ days }) => { days.unshift(lost); });
      expect(daysIn(storage)).toEqual([1]);
      expect(open(storage).save(at(1), { runId: RUN }).status).toBe('saved');
      expect(JSON.parse(storage.text!).days[0]).toEqual(lost);
      expect(open(storage).save(at(1), { runId: OTHER })).toMatchObject({ question: { count: 2 } });
    }
  });

  it('a day loads without its save time', () => {
    for (const savedAt of ['soon', null, 1e300]) {
      const storage = storageWith(1);
      edit(storage, ({ days }) => { days[0].savedAt = savedAt; });
      expect(open(storage).list()).toMatchObject({ days: [{ readable: true, savedAt: null }] });
      expect(open(storage).load(1).status).toBe('loaded');
    }
  });

  it('a day stored twice is listed once: the readable one saved last', () => {
    const storage = storageWith(1);
    const [{ checkpoint }] = JSON.parse(storage.text!).days;
    edit(storage, (history) => {
      history.days = [
        { savedAt: 20, checkpoint }, { savedAt: 30, checkpoint: at(1, 'pre_shift') }, { savedAt: 10, checkpoint }, { savedAt: 40, checkpoint: { day: 1 } },
      ];
    });
    expect(open(storage).list()).toMatchObject({ days: [{ day: 1, phase: 'pre_shift', savedAt: 30 }] });
    expect(open(storage).load(1)).toMatchObject({ checkpoint: { phase: 'pre_shift' } });
    expect(open(storage).save(at(1), { runId: RUN }).status).toBe('saved');
    expect(JSON.parse(storage.text!).days).toHaveLength(1);
  });
});

describe('a stored text that is no history of ours', () => {
  const version = (value: unknown) => JSON.stringify({ version: value, runId: RUN, days: [{ savedAt: 1, checkpoint: at(1) }] });

  it.each([
    ['a later version', version(2), 'unknown_version'],
    ['no version', version(undefined), 'unreadable_history'],
    ['a version in words', version('1'), 'unreadable_history'],
    ['nothing at all', '', 'unreadable_history'],
    ['not JSON', '{"version":1,"runId":"run-a","da', 'unreadable_history'],
    ['null', 'null', 'unreadable_history'],
    ['a number', '12', 'unreadable_history'],
    ['a list', '[1]', 'unreadable_history'],
    ['no run id', '{"version":1,"days":[]}', 'unreadable_history'],
    ['a run id of the wrong kind', '{"version":1,"runId":{},"days":[]}', 'unreadable_history'],
    ['days of the wrong kind', '{"version":1,"runId":"run-a","days":{"length":3}}', 'unreadable_history'],
    ['all of it behind __proto__', `{"__proto__":${version(1)}}`, 'unreadable_history'],
    ['a million brackets', '['.repeat(1e6), 'unreadable_history'],
  ] as const)('%s: it says so, and is replaced only after a yes', (_, text, problem) => {
    const storage = new FakeStorage();
    storage.text = text;
    expect(open(storage).list()).toEqual({ status: 'failed', reason: problem });
    expect(open(storage).load(1)).toEqual({ status: 'failed', reason: problem });
    const asked = open(storage).save(at(1), { runId: RUN });
    expect(asked).toMatchObject({ status: 'confirm', question: { kind: problem } });
    expect([storage.text, storage.writes]).toEqual([text, 0]);
    expect(open(storage).save(at(1), { runId: RUN, consent: consentOf(asked) }).status).toBe('saved');
    expect(daysIn(storage)).toEqual([1]);
  });

  it('a __proto__ in an entry changes nothing and is kept', () => {
    const storage = new FakeStorage();
    const entry = '{"__proto__":{"checkpoint":{"day":9}},"savedAt":1}';
    storage.text = `{"version":1,"runId":"${RUN}","days":[${entry}]}`;
    expect(open(storage).list()).toEqual({ status: 'listed', days: [] });
    open(storage).save(at(1), { runId: RUN });
    expect(storage.text).toContain(entry);
    expect(({} as { checkpoint?: unknown }).checkpoint).toBeUndefined();
  });

  it('an entry nested too deep to write again fails the save and loses nothing', () => {
    const storage = new FakeStorage();
    const deep = '['.repeat(2e5) + ']'.repeat(2e5);
    storage.text = `{"version":1,"runId":"${RUN}","days":[{"savedAt":1,"checkpoint":{"day":1,"state":${deep}}}]}`;
    const before = storage.text;
    expect(open(storage).list()).toEqual({ status: 'listed', days: [{ readable: false, day: 1 }] });
    expect(open(storage).save(at(2), { runId: RUN })).toEqual({ status: 'failed', reason: 'write_failed' });
    expect(storage.text).toBe(before);
  });

  it('a stored text cut short or changed anywhere never throws and is never lost unasked', () => {
    const whole = storageWith(1, 2).text!;
    const random = seeded(5);
    for (let i = 0; i < 150; i++) {
      const place = Math.floor(random() * whole.length);
      const storage = new FakeStorage();
      storage.text = i % 2 ? whole.slice(0, place) : `${whole.slice(0, place)}${'0{]",:x'[i % 7]}${whole.slice(place + 1)}`;
      const before = storage.text;
      const listed = open(storage).list();
      for (const day of [1, 2]) {
        const shown = listed.status === 'listed' && listed.days.some((saved) => saved.day === day && saved.readable);
        expect(open(storage).load(day).status === 'loaded').toBe(shown);
      }
      const result = open(storage).save(at(1), { runId: RUN });
      if (result.status === 'saved') expect(listed).toMatchObject({ days: [{ day: 1 }] });
      else expect(storage.text).toBe(before);
    }
  });
});

describe('a save that fails says so and changes nothing', () => {
  it('no storage, or storage that throws at a look', () => {
    const blocked = new FakeStorage();
    blocked.failGet = new DOMException('no', 'SecurityError');
    const failed = { status: 'failed', reason: 'storage_disabled' };
    for (const storage of [null, blocked]) {
      expect(open(storage).list()).toEqual(failed);
      expect(open(storage).load(1)).toEqual(failed);
      expect(open(storage).save(at(1), { runId: RUN })).toEqual(failed);
    }
    expect(blocked.writes).toBe(0);
  });

  it('full storage: no day is dropped to make room', () => {
    const storage = storageWith(1, 2);
    const before = storage.text!;
    storage.limit = before.length + 100;
    expect(open(storage).save(at(3), { runId: RUN })).toEqual({ status: 'failed', reason: 'storage_full' });
    storage.failSet = Object.assign(new Error('old Firefox'), { name: 'NS_ERROR_DOM_QUOTA_REACHED' });
    expect(open(storage).save(at(3), { runId: RUN })).toEqual({ status: 'failed', reason: 'storage_full' });
    expect(storage.text).toBe(before);
    expect(daysIn(storage)).toEqual([2, 1]);
  });

  it('a confirmed replacement that fails keeps the old run', () => {
    const storage = storageWith(1, 2);
    const consent = consentOf(open(storage).save(at(1), { runId: OTHER }));
    storage.limit = 10;
    expect(open(storage).save(at(1), { runId: OTHER, consent })).toEqual({ status: 'failed', reason: 'storage_full' });
    expect(daysIn(storage)).toEqual([2, 1]);
    // With room again the same yes still counts.
    storage.limit = Infinity;
    expect(open(storage).save(at(1), { runId: OTHER, consent }).status).toBe('saved');
  });

  it('a write refused for any other reason, or not kept', () => {
    for (const fault of [{ failSet: new Error('no') }, { failSet: 'no' }, { forgets: true }]) {
      const storage = Object.assign(storageWith(1), fault);
      const before = storage.text;
      expect(open(storage).save(at(2), { runId: RUN })).toEqual({ status: 'failed', reason: 'write_failed' });
      expect(storage.text).toBe(before);
    }
  });

  it('only a checkpoint is saved', () => {
    const storage = storageWith(1);
    const shift = dispatch(DAYS[1].pre_shift, { type: 'START_SHIFT', playerId: P });
    const wrong = [makeCheckpoint({ ...shift, timeRemainingSeconds: 5 }), {}, { ...at(2), day: 3 }, { ...at(2), version: 2 }];
    for (const candidate of wrong as (RunCheckpoint | null)[]) {
      expect(open(storage).save(candidate, { runId: RUN })).toEqual({ status: 'failed', reason: 'not_a_checkpoint' });
    }
    expect(storage.writes).toBe(0);
  });
});

describe('the storage of the browser', () => {
  it('is null where there is none or the look at it throws', () => {
    vi.stubGlobal('window', undefined);
    expect(browserStorage()).toBeNull();
    for (const none of [{}, { localStorage: null }]) {
      vi.stubGlobal('window', none);
      expect(browserStorage()).toBeNull();
    }
    vi.stubGlobal('window', { get localStorage() { throw new DOMException('no', 'SecurityError'); } });
    expect(browserStorage()).toBeNull();
    expect(createBrowserRunSaves().list()).toEqual({ status: 'failed', reason: 'storage_disabled' });
  });

  it('is used by the real game, with a new id for every run', () => {
    const localStorage = new FakeStorage();
    vi.stubGlobal('window', { localStorage });
    const saves = createBrowserRunSaves();
    const [runId, other] = [saves.newRunId(), saves.newRunId()];
    expect(runId).not.toBe(other);
    expect(saves.save(at(1), { runId }).status).toBe('saved');
    expect(createBrowserRunSaves().load(1)).toMatchObject({ status: 'loaded', runId });
    expect(localStorage.text).toBeDefined();
  });
});
