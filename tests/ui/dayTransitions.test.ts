import { describe, expect, it, vi } from 'vitest';
import { RUN_SAVES_STORAGE_KEY as KEY, RunSaves, type SaveStorage } from '../../src/runSaves';
import { RunSession, type SessionScreen } from '../../src/runSession';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState } from '../../src/sim/types';
import { ConfirmDialog } from '../../src/ui/confirmDialog';
import { HomeScreen } from '../../src/ui/homeScreen';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { PauseMenuModal } from '../../src/ui/pauseMenu';
import { SAVE_CANCELLED_TEXT, savedText } from '../../src/ui/saveTexts';
import { ShiftReportModal } from '../../src/ui/shiftReport';
import { seeded } from '../sim/playRuns';
import { createContainer } from './mockDom';

type El = ReturnType<typeof createContainer>['container'];

class FakeStorage implements SaveStorage {
  text: string | null = null;
  fail: 'full' | 'forgets' | 'blocked' | null = null;

  getItem(key: string): string | null {
    if (this.fail === 'blocked') throw new Error('blocked');
    return key === KEY ? this.text : null;
  }

  setItem(_key: string, value: string): void {
    if (this.fail === 'full') throw new DOMException('full', 'QuotaExceededError');
    if (this.fail !== 'forgets') this.text = value;
  }
}

/** The game as main.ts puts it together: the real windows, saves and rules, and a log instead of the building. */
function game(storage = new FakeStorage()) {
  const { doc, container } = createContainer();
  Object.assign(doc, { defaultView: new EventTarget() });
  const host = container as unknown as HTMLElement;
  const rng = seeded(7);
  let state: GameState = createInitialState(rng);
  let screen: SessionScreen = 'home';
  let ids = 0;
  const calls: string[] = [];
  const act = (action: Action) => { state = dispatch(state, action, rng); };
  const saves = new RunSaves(storage, () => 1_800_000_000_000, () => `run-${(ids += 1)}`);
  const home = new HomeScreen(saves);
  const question = new ConfirmDialog(host);
  const pauseMenu = new PauseMenuModal();
  const report = new ShiftReportModal();
  const session = new RunSession({
    saves, home, question,
    getState: () => state,
    screen: () => screen,
    dispatch: (action) => { calls.push(action.type); act(action); },
    replaceState: (next) => { calls.push('replace'); state = next; },
    closeRun: () => { calls.push('closeRun'); pauseMenu.close(); report.hide(); },
    showRun: () => { calls.push('showRun'); },
    showNextDay: () => { calls.push('showNextDay'); report.hide(); },
    play: () => { calls.push('play'); screen = 'play'; },
    openReport: () => { calls.push('openReport'); openReport(); },
    openHome: () => { calls.push('openHome'); screen = 'home'; home.open(); },
    openPause: () => { calls.push('openPause'); report.setCovered(true); screen = 'pause'; pauseMenu.open(1, 0.5, DEFAULT_KEY_BINDINGS); },
    closePause: (over) => { calls.push(`closePause:${over}`); pauseMenu.close(); report.setCovered(false); screen = over; },
    isRebinding: () => pauseMenu.isCapturingKey(),
    showSave: (view) => { pauseMenu.showSave(view); report.showSave(view); },
  });
  const openReport = () => {
    screen = 'report';
    if (state.lastReport && state.phase === 'report') report.showReport(state.lastReport);
    else report.showFired(state, P);
  };
  home.mount(host, 'controls', { onNewGame: () => session.newGame(), onLoadDay: (day) => session.loadDay(day) });
  const pauseActions = {
    onSaveRun: () => session.save(), onReturnHome: () => session.returnHome(),
  };
  report.mount(host, () => session.continueDay(), () => session.restart(), pauseActions);
  pauseMenu.mount(host, {
    ...pauseActions, onResume: () => session.resume(), onRestart: () => session.restart(),
    onSensitivityChange: vi.fn(), onVolumeChange: vi.fn(), onRebind: vi.fn(), onResetKeybinds: vi.fn(),
  });
  home.ready();

  /** Of the window on top. */
  const top = (): El => {
    const shown = container.children.filter((el) => !el.classList.contains('is-hidden'));
    return question.isOpen() ? shown[shown.length - 1]
      : shown.find((el) => el.classList.contains({ home: 'title-overlay', pause: 'ptw-modal-overlay--pause' }[screen as 'home'] ?? 'ptw-modal-overlay'))!;
  };
  const button = (text: string) => top().findOne((el) => el.tagName === 'BUTTON' && el.textContent.startsWith(text))!;
  const press = (text: string) => {
    const found = button(text);
    if (!found) throw new Error(`no button ${text} in ${top().textContent}`);
    found.click();
  };
  return {
    storage, session, question, calls, press, button, act, doc, pauseMenu,
    text: () => top().textContent,
    note: () => top().findOne((el) => el.classList.contains('save-note'))!.textContent,
    days: () => { const list = saves.list(); return list.status === 'listed' ? list.days.map(({ day }) => day) : list.reason; },
    /** What was called since the last look. */
    since: () => calls.splice(0),
    get state() { return state; },
    set state(next: GameState) { state = next; },
    get screen() { return screen; },
    set screen(next: SessionScreen) { screen = next; },
    /** Plays the prepared day to its report. */
    playDay(tickets = 50) {
      act({ type: 'START_SHIFT', playerId: P });
      state = { ...state, tickets: state.quota + tickets };
      act({ type: 'CLOCK_OUT', playerId: P });
      session.refreshSave();
      openReport();
    },
  };
}
type Game = ReturnType<typeof game>;

/** A run with days 1 to `days` saved on their reports, and the game at Home. */
function savedRun(days: number): Game {
  const g = game();
  g.press('New Game');
  for (let day = 1; day <= days; day++) {
    g.playDay();
    g.press('Save Run');
    if (day < days) g.press('Proceed');
  }
  g.press('Return to Home');
  g.since();
  return g;
}
const load = (g: Game, day: number) => {
  g.press('Load Saved Game');
  g.press(`Day ${day}`);
};

describe('starting', () => {
  it('waits at Home; New Game plays the day prepared behind it, and takes the pointer within the click', () => {
    const g = game();
    const prepared = g.state;
    expect([g.screen, g.since()]).toEqual(['home', []]);
    g.press('New Game');
    expect([g.since(), g.screen, g.state]).toEqual([['play'], 'play', prepared]);
  });

  it('a run nobody has played yet has nothing to lose', () => {
    const g = game();
    g.press('New Game');
    g.session.pause();
    g.press('Return to Home');
    expect([g.screen, g.question.isOpen()]).toEqual(['home', false]);
  });
});

describe('loading a day', () => {
  it('reopens a report, without START_RUN or NEXT_SHIFT, and with no pointer taken', () => {
    const g = savedRun(2);
    load(g, 1);
    expect(g.since()).toEqual(['replace', 'showRun', 'openReport']);
    expect([g.state.phase, g.state.shift, g.screen]).toEqual(['report', 1, 'report']);
    expect(g.text()).toContain('SHIFT #1');
  });

  it('reopens a prepared day on the floor, as it was saved', () => {
    const g = savedRun(1);
    load(g, 1);
    g.press('Proceed');
    g.act({ type: 'BUY_UPGRADE', playerId: P, upgradeId: 'deep_pockets' });
    const prepared = g.state;
    g.session.pause();
    g.press('Save Run');
    g.press('Return to Home');
    g.since();
    load(g, 2);
    expect([g.since(), g.screen]).toEqual([['replace', 'showRun', 'play'], 'play']);
    expect(g.state).toEqual(prepared);
    expect(g.state).not.toBe(prepared);
  });

  it('pays once, however often the report is reopened and whatever is pressed twice', () => {
    const g = savedRun(1);
    load(g, 1);
    const first = g.state;
    const next = dispatch(first, { type: 'NEXT_SHIFT' }, seeded(1));
    for (let i = 0; i < 3; i++) {
      g.session.pause();
      g.press('Return to Home');
      load(g, 1);
      expect(g.state).toEqual(first);
    }
    g.since();
    const proceed = g.button('Proceed');
    proceed.click();
    proceed.click();
    expect(g.since()).toEqual(['NEXT_SHIFT', 'showNextDay', 'play']);
    expect([g.state.shift, g.state.tickets, g.state.players[P].cashCents]).toEqual([2, next.tickets, next.players[P].cashCents]);
    expect(g.state.totalTicketsEarned).toBe(first.totalTicketsEarned);
  });

  it('that fails stays in the picker with the reason, and changes nothing', () => {
    const g = savedRun(2);
    g.press('Load Saved Game');
    const state = g.state;
    const text = g.storage.text!;
    const history = JSON.parse(text);
    history.days[1].checkpoint.state.tickets = 'many';
    g.storage.text = JSON.stringify(history);
    g.press('Day 2');
    expect(g.text()).toContain('Day 2 is damaged and cannot be opened.');
    g.storage.fail = 'blocked';
    g.press('Day 1');
    expect(g.text()).toContain('does not let the game keep saves');
    expect([g.screen, g.state === state, g.since()]).toEqual(['home', true, []]);
  });
});

describe('saving', () => {
  it('works on the report and in the prepared day, by the same handler', () => {
    const g = game();
    g.press('New Game');
    g.playDay();
    g.press('Save Run');
    expect([g.note(), g.days()]).toEqual([savedText(1), [1]]);
    g.press('Proceed');
    g.session.pause();
    expect(g.note()).toBe('');
    g.press('Save Run');
    expect([g.note(), g.days()]).toEqual([savedText(2), [2, 1]]);
    g.press('Resume');
    g.act({ type: 'START_SHIFT', playerId: P });
    g.session.pause();
    g.press('Return to Home');
    expect(g.text()).toContain('Everything since you last saved or loaded will be lost.You cannot save during a shift.');
    g.press('Cancel');
    g.press('Resume');
  });

  it('leaves nothing to ask about', () => {
    const g = game();
    g.press('New Game');
    g.playDay();
    g.press('Save Run');
    g.press('Return to Home');
    expect([g.screen, g.question.isOpen()]).toEqual(['home', false]);
  });

  it('is off during a shift, with the reason, even if asked for', () => {
    const g = game();
    g.press('New Game');
    g.act({ type: 'START_SHIFT', playerId: P });
    g.session.pause();
    expect([g.button('Save Run').disabled, g.note()]).toEqual([true, expect.stringMatching(/cannot save during a shift/)]);
    g.session.save();
    expect([g.storage.text, g.note()]).toEqual([null, expect.stringMatching(/cannot save during a shift/)]);
    // It opens again with a day that can be saved.
    g.session.returnHome();
    g.press('Return to Home');
    g.storage.text = savedRun(1).storage.text;
    g.session.loadDay(1);
    expect([g.button('Save Run').disabled, g.note()]).toEqual([false, '']);
  });

  it('is off for a day the checkpoint refuses, with a reason', () => {
    const g = game();
    g.press('New Game');
    g.state = { ...g.state, tickets: 7.5 };
    g.session.pause();
    expect([g.button('Save Run').disabled, g.note()]).toEqual([true, expect.stringMatching(/cannot save this day/)]);
  });

  it('says so when it fails, never that it is saved, and still asks before the run is left', () => {
    for (const [fail, text] of [['full', /no room left/], ['forgets', /could not be confirmed/], ['blocked', /does not let/]] as const) {
      const g = game();
      g.press('New Game');
      g.playDay();
      g.storage.fail = fail;
      g.press('Save Run');
      expect(g.note()).toMatch(text);
      expect(g.text()).not.toContain('Saved.');
      g.press('Return to Home');
      expect([g.question.isOpen(), g.screen]).toEqual([true, 'report']);
      expect(g.text()).toContain('This run was never saved.');
    }
  });

  it('of a new run asks before the other run goes; Cancel keeps both, yes replaces it', () => {
    const g = savedRun(3);
    g.press('New Game');
    g.playDay();
    const before = g.storage.text;
    expect(g.days()).toEqual([3, 2, 1]);
    g.press('Save Run');
    expect(g.text()).toContain('Saving Day 1 deletes its 3 saved days: Days 1 to 3.');
    g.press('Cancel');
    expect([g.storage.text, g.note(), g.screen]).toEqual([before, SAVE_CANCELLED_TEXT, 'report']);
    g.press('Save Run');
    g.press('Delete Them and Save');
    expect([g.days(), g.note()]).toEqual([[1], savedText(1)]);
    // It is this run's own now.
    g.press('Save Run');
    expect([g.question.isOpen(), g.note()]).toEqual([false, savedText(1)]);
  });

  it('of an earlier day asks before the later ones go, and asks again if the saves changed meanwhile', () => {
    const g = savedRun(3);
    load(g, 1);
    g.press('Save Run');
    expect(g.text()).toContain('deletes 2 later saved days: Days 2 and 3.');
    // Another tab drops day 3.
    const history = JSON.parse(g.storage.text!);
    history.days.pop();
    g.storage.text = JSON.stringify(history);
    g.press('Delete Them and Save');
    expect(g.text()).toContain('deletes 1 later saved day: Day 2.');
    expect(g.days()).toEqual([2, 1]);
    g.press('Delete Them and Save');
    expect([g.days(), g.note()]).toEqual([[1], savedText(1)]);
  });

  it('a loaded day keeps its run, so its next day is added with no question', () => {
    const g = savedRun(1);
    load(g, 1);
    g.press('Proceed');
    g.playDay();
    g.press('Save Run');
    expect([g.question.isOpen(), g.days()]).toEqual([false, [2, 1]]);
  });
});

describe('leaving a run', () => {
  it('asks when play would be lost; Cancel stays where it was', () => {
    const g = savedRun(1);
    load(g, 1);
    g.press('Proceed');
    g.session.pause();
    g.since();
    const state = g.state;
    for (const action of ['Return to Home', 'Restart Run']) {
      g.press(action);
      expect(g.text()).toContain('Everything since you last saved or loaded will be lost.Your saved days stay.');
      g.press('Cancel');
      expect([g.screen, g.state === state, g.question.isOpen(), g.since()]).toEqual(['pause', true, false, []]);
    }
    g.press('Return to Home');
    g.press('Return to Home');
    expect(g.since()).toEqual(['closeRun', 'START_RUN', 'showRun', 'openHome']);
    expect([g.screen, g.days()]).toEqual(['home', [1]]);
    expect(g.state.shift).toBe(1);
  });

  it('a restart is a run of its own, and leaves the saved days', () => {
    const g = savedRun(2);
    load(g, 2);
    g.since();
    // Nothing since the load: no question.
    g.session.pause();
    g.press('Restart Run');
    expect(g.since()).toEqual(['openPause', 'closeRun', 'START_RUN', 'showRun', 'play']);
    expect([g.state.shift, g.days()]).toEqual([1, [2, 1]]);
    g.playDay();
    g.press('Save Run');
    expect(g.text()).toContain('it is not this one');
  });

  it('a fired run cannot be saved, says why, and is left without a question', () => {
    const fired = () => {
      const g = game();
      g.press('New Game');
      g.act({ type: 'START_SHIFT', playerId: P });
      g.act({ type: 'TICK_TIMER', deltaSeconds: 100_000 });
      expect(g.state.phase).toBe('fired');
      g.session.refreshSave();
      g.screen = 'report';
      return g;
    };
    const g = fired();
    g.since();
    g.session.continueDay();
    expect(g.since()).toEqual([]);
    g.session.pause();
    expect([g.button('Save Run').disabled, g.note()]).toEqual([true, expect.stringMatching(/run is over/)]);
    g.press('Restart Run');
    expect([g.screen, g.state.phase, g.question.isOpen()]).toEqual(['play', 'pre_shift', false]);
    const h = fired();
    h.session.returnHome();
    expect([h.screen, h.question.isOpen()]).toEqual(['home', false]);
  });

  it('from an ending asks first, and Cancel brings the ending back', () => {
    const g = game();
    g.press('New Game');
    g.playDay();
    g.screen = 'ending';
    const again = vi.fn();
    g.session.save();
    expect(g.storage.text).toBeNull();
    g.session.restart(again);
    g.press('Cancel');
    expect([again.mock.calls.length, g.screen]).toEqual([1, 'ending']);
    g.session.restart(again);
    g.press('Restart Run');
    expect([again.mock.calls.length, g.screen, g.state.shift]).toEqual([1, 'play', 1]);
  });

  it('drops what an old run still had coming', () => {
    for (const leave of ['restart', 'returnHome'] as const) {
      const g = game();
      g.press('New Game');
      const late = vi.fn();
      const callback = g.session.whileThisRun(late);
      callback('now');
      g.session.pause();
      g.session[leave]();
      callback('late');
      expect(late.mock.calls).toEqual([['now']]);
      if (leave === 'returnHome') {
        const atHome = g.session.whileThisRun(late);
        g.press('New Game');
        atHome('late');
        expect(late).toHaveBeenCalledTimes(1);
      }
    }
  });
});

describe('Escape', () => {
  it('opens Pause over the report, and Resume goes back to it without the pointer', () => {
    const g = savedRun(1);
    load(g, 1);
    g.since();
    expect(g.session.handleEscape()).toBe(true);
    expect(g.screen).toBe('pause');
    // The report behind it takes no press.
    g.session.continueDay();
    expect(g.state.shift).toBe(1);
    g.press('Resume');
    expect([g.since(), g.screen]).toEqual([['openPause', 'closePause:report'], 'report']);
    g.session.handleEscape();
    g.session.handleEscape();
    expect(g.screen).toBe('report');
  });

  it('resumes the floor from a pause there', () => {
    const g = game();
    g.press('New Game');
    g.session.pause();
    g.since();
    g.session.handleEscape();
    expect([g.since(), g.screen]).toEqual([['closePause:play'], 'play']);
    // The windows of the floor have their own.
    expect(g.session.handleEscape()).toBe(false);
  });

  it('closes a question first, as a no', () => {
    const g = game();
    g.press('New Game');
    g.playDay();
    g.session.handleEscape();
    g.press('Return to Home');
    expect(g.session.handleEscape()).toBe(true);
    expect([g.question.isOpen(), g.screen]).toEqual([false, 'pause']);
    g.session.handleEscape();
    expect(g.screen).toBe('report');
  });

  it('or an answer alone closes a question: every button behind it is dead', () => {
    const g = savedRun(1);
    load(g, 1);
    const ask = () => g.question.ask({ title: 'Sure?', lines: [], yes: 'Yes', no: 'No', onYes: vi.fn() });
    for (const screen of ['home', 'play', 'pause', 'report', 'ending'] as const) {
      ask();
      g.screen = screen;
      const [state, stored] = [g.state, g.storage.text];
      g.since();
      const { session } = g;
      session.resume();
      session.save();
      session.restart();
      session.returnHome();
      session.continueDay();
      session.newGame();
      session.loadDay(1);
      session.pause();
      expect([g.since(), g.screen, g.state === state, g.storage.text === stored], screen).toEqual([[], screen, true, true]);
      expect(g.text()).toContain('Sure?');
      g.press('No');
    }
  });

  it('leaves the picker for Home, and does nothing there', () => {
    const g = savedRun(1);
    g.press('Load Saved Game');
    g.session.handleEscape();
    expect(g.button('New Game')).toBeDefined();
    expect(g.session.handleEscape()).toBe(true);
    expect([g.screen, g.since()]).toEqual(['home', []]);
  });

  it('leaves an ending alone, and a key being rebound keeps Pause open', () => {
    const g = game();
    g.press('New Game');
    g.session.pause();
    g.press('E');
    expect(g.session.handleEscape()).toBe(true);
    expect(g.screen).toBe('pause');
    g.pauseMenu.close();
    g.screen = 'ending';
    expect([g.session.handleEscape(), g.screen]).toEqual([false, 'ending']);
  });
});
