import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HistoryProblem, ListResult, SavedDay } from '../../src/runSaves';
import { ConfirmDialog } from '../../src/ui/confirmDialog';
import { HomeScreen } from '../../src/ui/homeScreen';
import {
  dayNames, loadFailureText, loadingUnavailable, lossQuestionText, saveFailureText, saveQuestionText,
} from '../../src/ui/saveTexts';
import { createContainer } from './mockDom';

type El = ReturnType<typeof createContainer>['container'];
const TIME = new Date(2027, 0, 1, 14, 5).getTime();
const day = (n: number, cashCents = 1250): SavedDay => ({ readable: true, day: n, phase: 'report', cashCents, savedAt: TIME + n });
const listed = (...days: SavedDay[]): ListResult => ({ status: 'listed', days });

afterEach(() => { vi.restoreAllMocks(); });

function open(first: ListResult = listed(), ready = true) {
  const { doc, container } = createContainer();
  let result = first;
  const home = new HomeScreen({ list: () => result });
  const onNewGame = vi.fn();
  const onLoadDay = vi.fn();
  home.mount(container as unknown as HTMLElement, 'WASD Move', { onNewGame, onLoadDay });
  if (ready) home.ready();
  const buttons = () => container.findAll((el) => el.tagName === 'BUTTON');
  const button = (text: string) => buttons().find((el) => el.textContent.startsWith(text))!;
  return {
    doc, container, home, onNewGame, onLoadDay, buttons, button,
    labels: () => buttons().map((el) => el.textContent),
    store: (next: ListResult) => { result = next; },
  };
}

describe('Home', () => {
  it('shows at boot, with nothing to press until the arcade has loaded', () => {
    const h = open(listed(day(1)), false);
    expect(h.home.isOpen()).toBe(true);
    expect(h.labels()).toEqual(['Loading Arcade...', 'Load Saved Game']);
    expect(h.buttons().every((el) => el.disabled)).toBe(true);
    h.home.ready();
    expect(h.labels()).toEqual(['New Game', 'Load Saved Game']);
    expect(h.buttons().every((el) => !el.disabled)).toBe(true);
    expect(h.doc.activeElement).toBe(h.button('New Game'));
  });

  it('offers exactly the two actions, with the title and the controls, and starts nothing by itself', () => {
    const h = open(listed(day(1)));
    expect(h.labels()).toEqual(['New Game', 'Load Saved Game']);
    expect(h.container.textContent).toContain('PAY TO WORK');
    expect(h.container.textContent).toContain('WASD Move');
    h.home.setControls('IJKL Move');
    expect(h.container.textContent).toContain('IJKL Move');
    // A click beside the buttons used to clock in.
    expect(h.container.findAll((el) => el.tagName !== 'BUTTON' && !!el.listeners.click)).toEqual([]);
    h.home.handleEscape();
    expect([h.home.isOpen(), h.onNewGame.mock.calls.length]).toEqual([true, 0]);
    h.button('New Game').click();
    expect(h.onNewGame).toHaveBeenCalledTimes(1);
  });

  it.each<[string, ListResult, RegExp]>([
    ['nothing saved', listed(), /No saved days/],
    ['storage blocked', { status: 'failed', reason: 'storage_disabled' }, /does not let the game keep saves/],
    ['another version', { status: 'failed', reason: 'unknown_version' }, /another version/],
    ['a damaged history', { status: 'failed', reason: 'unreadable_history' }, /damaged/],
    ['only damaged days', listed({ readable: false, day: 2 }, { readable: false, day: 1 }), /^Days 1 and 2 are saved here but damaged/],
  ])('says why nothing can be loaded: %s', (_name, result, why) => {
    const h = open(result);
    expect([h.button('New Game').disabled, h.button('Load').disabled]).toEqual([false, true]);
    expect(h.container.findOne((el) => el.classList.contains('title-note'))!.textContent).toMatch(why);
  });

  it('looks at the saves anew each time it opens', () => {
    const h = open();
    h.home.close();
    expect(h.home.isOpen()).toBe(false);
    h.store(listed(day(1)));
    h.home.open();
    expect(h.button('Load').disabled).toBe(false);
  });
});

describe('the picker of saved days', () => {
  it('lists them as given, newest first, with day, phase, cash and time, and loads the one pressed', () => {
    const before: SavedDay = { readable: true, day: 1, phase: 'pre_shift', cashCents: -300, savedAt: null };
    const h = open(listed(day(3, 123456), day(2), before));
    h.button('Load').click();
    expect(h.labels()).toEqual([
      expect.stringMatching(/^Day 3Shift report · \$1,234\.56 · .*2027/), expect.stringMatching(/^Day 2/),
      'Day 1Before the shift · -$3.00 · Save time unknown', 'Back',
    ]);
    expect(h.doc.activeElement).toBe(h.button('Day 3'));
    h.button('Day 2').click();
    expect(h.onLoadDay.mock.calls).toEqual([[2]]);
  });

  it('shows a damaged day, which cannot be pressed', () => {
    const h = open(listed({ readable: false, day: 3 }, day(2)));
    h.button('Load').click();
    expect(h.button('Day 3').textContent).toBe('Day 3Damaged, cannot be opened');
    h.button('Day 3').click();
    expect([h.button('Day 3').disabled, h.onLoadDay.mock.calls.length]).toEqual([true, 0]);
    expect(h.doc.activeElement).toBe(h.button('Day 2'));
  });

  it('goes back by its button and by Escape, and loads nothing', () => {
    for (const back of [(h: ReturnType<typeof open>) => h.button('Back').click(), (h: ReturnType<typeof open>) => h.home.handleEscape()]) {
      const h = open(listed(day(1)));
      h.button('Load').click();
      back(h);
      expect(h.labels()).toEqual(['New Game', 'Load Saved Game']);
      expect(h.doc.activeElement).toBe(h.button('Load'));
      expect([h.home.isOpen(), h.onLoadDay.mock.calls.length, h.onNewGame.mock.calls.length]).toEqual([true, 0, 0]);
    }
  });

  it('stays open when a load fails, with the reason and the days that are left', () => {
    const h = open(listed(day(2), day(1)));
    h.button('Load').click();
    h.store(listed(day(1)));
    h.home.showLoadProblem(loadFailureText('no_such_day', 2));
    expect(h.labels()).toEqual([expect.stringMatching(/^Day 1/), 'Back']);
    expect(h.container.findOne((el) => el.attributes.role === 'alert')!.textContent).toBe('Day 2 is not saved here any more.');
    h.button('Back').click();
    expect(h.container.textContent).not.toContain('any more');
  });

  it('ignores the later clicks of a double click and a held Enter', () => {
    const h = open(listed(day(1)));
    h.button('Load').click();
    const button = h.button('Day 1');
    for (const cb of button.listeners.click) cb({ target: button, detail: 2 });
    expect(h.onLoadDay).not.toHaveBeenCalled();
    const card = h.container.findOne((el) => el.classList.contains('title-card'))!;
    const preventDefault = vi.fn();
    for (const cb of card.listeners.keydown) {
      cb({ key: 'Enter', repeat: true, preventDefault });
      cb({ key: 'Enter', repeat: false, preventDefault });
    }
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('writes what was stored as text only', () => {
    const proto = Object.getPrototypeOf(createContainer().container) as object;
    Object.defineProperty(proto, 'innerHTML', { configurable: true, set() { throw new Error('innerHTML write'); } });
    try {
      const h = open(listed(day(1)));
      h.button('Load').click();
      expect(h.button('Day 1')).toBeDefined();
    } finally {
      delete (proto as { innerHTML?: unknown }).innerHTML;
    }
  });
});

describe('a question', () => {
  function ask() {
    const { doc, container } = createContainer();
    const opener = doc.createElement('button');
    opener.focus();
    const dialog = new ConfirmDialog(container as unknown as HTMLElement);
    const onYes = vi.fn(() => expect(dialog.isOpen()).toBe(false));
    const onNo = vi.fn();
    dialog.ask({ title: 'Sure?', lines: ['One.', 'Two.'], yes: 'Do it', no: 'Cancel', onYes, onNo });
    const button = (text: string): El => container.findOne((el) => el.tagName === 'BUTTON' && el.textContent === text)!;
    return { doc, container, opener, dialog, onYes, onNo, button };
  }

  it('starts on No, and each answer closes it once and gives the focus back', () => {
    for (const how of ['Do it', 'Cancel', 'Escape']) {
      const q = ask();
      expect(q.doc.activeElement).toBe(q.button('Cancel'));
      expect(q.container.textContent).toContain('Sure?One.Two.');
      const [yes, no] = [q.button('Do it'), q.button('Cancel')];
      if (how === 'Escape') q.dialog.handleEscape();
      else q.button(how).click();
      yes.click();
      no.click();
      q.dialog.handleEscape();
      expect([q.onYes.mock.calls.length, q.onNo.mock.calls.length], how).toEqual(how === 'Do it' ? [1, 0] : [0, 1]);
      expect([q.dialog.isOpen(), q.doc.activeElement]).toEqual([false, q.opener]);
    }
  });

  it('keeps Tab to its two buttons', () => {
    const q = ask();
    // All of the screen is the question's: a click on its text or beside it puts the focus here, not behind it.
    const root = q.container.children[0];
    expect((root as unknown as HTMLElement).tabIndex).toBe(-1);
    const tab = () => {
      const preventDefault = vi.fn();
      for (const cb of root.listeners.keydown ?? []) cb({ key: 'Tab', repeat: false, preventDefault });
      expect(preventDefault).toHaveBeenCalledTimes(1);
    };
    tab();
    expect(q.doc.activeElement).toBe(q.button('Do it'));
    tab();
    expect(q.doc.activeElement).toBe(q.button('Cancel'));
    root.focus();
    tab();
    expect(q.doc.activeElement).toBe(q.button('Cancel'));
  });
});

describe('the texts about saving', () => {
  it('name days in short', () => {
    expect(dayNames([4])).toBe('Day 4');
    expect(dayNames([3, 2])).toBe('Days 2 and 3');
    expect(dayNames([9, 1, 2, 3, 7])).toBe('Days 1 to 3, 7 and 9');
    expect(dayNames([1, 2, 3, 4])).toBe('Days 1 to 4');
  });

  it('tell how many days a save deletes, and which', () => {
    const lines = (...args: Parameters<typeof saveQuestionText>) => saveQuestionText(...args).lines.join(' ');
    expect(lines({ kind: 'other_run', count: 3 }, 1, [3, 1, 2])).toContain('Saving Day 1 deletes its 3 saved days: Days 1 to 3.');
    expect(lines({ kind: 'other_run', count: 1 }, 1, [4])).toContain('its 1 saved day: Day 4.');
    expect(lines({ kind: 'other_run', count: 3 }, 1, [4, 5])).toContain('its 3 saved days: Days 4 and 5, and 1 that cannot be read.');
    expect(lines({ kind: 'later_days', days: [3, 5] }, 2, [5, 3, 2])).toBe('Saving Day 2 now deletes 2 later saved days: Days 3 and 5.');
    expect(lines({ kind: 'later_days', days: [3], damagedDay: 2 }, 2, [3, 2]))
      .toBe('Saving Day 2 now deletes 1 later saved day: Day 3. The Day 2 already saved is damaged. This save replaces it.');
    expect(lines({ kind: 'damaged_day', day: 2 }, 2, [2])).toMatch(/Day 2.*damaged.*replaces/);
    for (const kind of ['unknown_version', 'unreadable_history'] as const) expect(lines({ kind }, 2, [])).toMatch(/Saving Day 2 deletes all/);
  });

  it('promise nothing about older saves when a save could not be confirmed', () => {
    expect(saveFailureText('write_failed', 3)).toMatch(/could not be confirmed.*may not be saved.*older saves may be affected/);
    for (const reason of ['not_a_checkpoint', 'storage_disabled', 'storage_full'] as const) {
      expect(saveFailureText(reason, 3)).toMatch(/^Day 3 was not saved\./);
    }
  });

  it('have one for every reason a load fails', () => {
    const problems: HistoryProblem[] = ['storage_disabled', 'unknown_version', 'unreadable_history'];
    const texts = [...problems, 'no_such_day' as const, 'damaged_day' as const].map((reason) => loadFailureText(reason, 3));
    expect(new Set(texts).size).toBe(5);
    expect(loadingUnavailable(listed(day(1), { readable: false, day: 2 }))).toBeNull();
  });

  it('say what a restart or going Home loses', () => {
    const lines = (...args: Parameters<typeof lossQuestionText>) => lossQuestionText(...args).lines;
    expect(lines('home', { inShift: true, savedOnce: false, daysKept: false }))
      .toEqual(['This run was never saved. All of it will be lost.', 'You cannot save during a shift.']);
    expect(lines('restart', { inShift: false, savedOnce: true, daysKept: true }))
      .toEqual(['Everything since you last saved or loaded will be lost.', 'Your saved days stay.']);
  });
});
