import { describe, expect, it, vi } from 'vitest';
import {
  DEED_ALERT_SECONDS,
  DEED_BACK_TOAST,
  DEED_TAKEN_TOAST,
  DeedAlert,
  VAULT_NOISE_RANGE_M,
  deedBackToast,
  heistCatchLine,
  settleVaultDials,
  showEnding,
  vaultDialSeries,
  walkOutWithDeed,
} from '../../src/heistFlow';
import { LOCKED_ROOM_ALARM_TOASTS } from '../../src/lockedRoomWatch';
import { GUARD_LIVE_MODES, jukeboxTuneVolume } from '../../src/main';
import { JUKEBOX_SPOT } from '../../src/world/jobSpots';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { carriesDeed, vaultDialsRefusal } from '../../src/sim/heist';
import { isAlarmActive } from '../../src/sim/staffWing';
import type { Action, GameState } from '../../src/sim/types';
import { createStealthSession } from '../../src/stealthFlow';
import { buildDeedView } from '../../src/ui/deedModel';
import type { EndingKind } from '../../src/ui/endingModel';
import { EndingScreen } from '../../src/ui/endingScreen';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { DIAL_MISTAKE_TEXT, SafeDial, type SafeDialEnd } from '../../src/ui/safeDial';
import { VAULT_DIALS } from '../../src/ui/safeDialModel';
import { ShiftReportModal } from '../../src/ui/shiftReport';
import { withTool } from '../sim/testHelpers';
import { createContainer } from './mockDom';

/** Shift 5 with three payments made: the heist is open. */
const heistShift = (): GameState => {
  const base = createInitialState(() => 0.5);
  return { ...base, phase: 'shift', shift: 5, deed: { ...base.deed, payments: 3, quotaStep: 4 } };
};
const open = (state: GameState, dial: 0 | 1 | 2) => dispatch(state, { type: 'HEIST_DIAL_OPEN', playerId: P, dial });
const withDeed = () => [0, 1, 2].reduce((s, dial) => open(s, dial as 0 | 1 | 2), heistShift());

/** The dials over a shift, opened the way main.ts's openStealth does. Every dial's numbers are 10, 40 and 70. */
function playDials(start = heistShift()) {
  const { container } = createContainer();
  let state = start;
  const actions: Action[] = [];
  const toast = vi.fn();
  const makeNoise = vi.fn();
  const alertGuards = vi.fn();
  const sound = { playCorrect: vi.fn(), playWrong: vi.fn(), playAlarm: vi.fn() };
  const deps = {
    getState: () => state,
    applyAction: (action: Action) => {
      actions.push(action);
      return (state = dispatch(state, action));
    },
    toast,
  };
  const values = [0.1, 10 / 60, 10 / 60];
  let draws = 0;
  const dial = new SafeDial(container as unknown as HTMLElement, sound, () => DEFAULT_KEY_BINDINGS);
  const ends: (SafeDialEnd | 'forced')[] = [];
  const begin = () => {
    const session = createStealthSession<SafeDialEnd>('cancel', (result, forced) => {
      dial.close();
      ends.push(forced ? 'forced' : result);
      if (!forced) settleVaultDials(result, { ...deps, sound, alertGuards });
    });
    dial.open(() => values[draws++ % 3], session.finish, vaultDialSeries({ ...deps, makeNoise }));
    return session;
  };
  /** Turns the open dial `numbers` on, at its own speed, in frames of 1/60 s or so. */
  const turn = (numbers: number) => {
    const seconds = numbers * VAULT_DIALS[state.heist.dialsOpen].turnSeconds / 100;
    const frames = Math.ceil(seconds * 60);
    for (let i = 0; i < frames; i++) dial.update(seconds / frames);
  };
  const hit = (numbers: number) => {
    turn(numbers);
    dial.handleKey('KeyE');
  };
  /** From 0 to 10, back to 40 (70 numbers) and on to 70. */
  const crack = () => { for (const numbers of [10, 70, 30]) hit(numbers); };
  const shown = (name: string) => container.findOne((el) => el.classList.contains(name));
  return {
    container, dial, begin, turn, hit, crack, ends, actions, toast, makeNoise, alertGuards, sound,
    title: () => container.findOne((el) => el.tagName === 'STRONG')?.textContent,
    status: () => shown('safe-status')?.textContent,
    lit: () => container.findAll((el) => el.classList.contains('is-lit')).length,
    get state() { return state; },
    get draws() { return draws; },
  };
}

describe("the vault's dials", () => {
  it('open one after another in one window; the third takes the deed and raises the alarm', () => {
    const t = playDials();
    t.begin();
    for (const n of [1, 2, 3]) {
      expect(t.title()).toBe(`Dial ${n} of 3`);
      expect([t.lit(), t.container.children.length, t.state.heist.dialsOpen]).toEqual([0, 1, n - 1]);
      expect(t.alertGuards).not.toHaveBeenCalled();
      t.crack();
    }
    expect(t.actions).toEqual([0, 1, 2].map((dial) => ({ type: 'HEIST_DIAL_OPEN', playerId: P, dial })));
    expect(t.ends).toEqual(['open']);
    expect(t.container.children).toHaveLength(0);
    expect(carriesDeed(t.state)).toBe(true);
    expect(isAlarmActive(t.state.players[P])).toBe(true);
    expect([t.alertGuards.mock.calls.length, t.sound.playAlarm.mock.calls.length, t.makeNoise.mock.calls.length]).toEqual([1, 1, 0]);
    expect(t.toast.mock.calls.map(([text]) => text)).toEqual([DEED_TAKEN_TOAST]);
    expect(t.sound.playWrong).not.toHaveBeenCalled();
  });

  it('a miss starts that dial again from its first number, with new numbers, and makes a noise; the window stays', () => {
    const t = playDials();
    t.begin();
    t.crack();
    t.hit(10);
    expect([t.lit(), t.draws, t.status()]).toEqual([1, 6, '']);
    t.hit(20);
    expect([t.title(), t.lit(), t.draws, t.status()]).toEqual(['Dial 2 of 3', 0, 9, DIAL_MISTAKE_TEXT]);
    expect([t.makeNoise.mock.calls.length, t.sound.playWrong.mock.calls.length]).toEqual([1, 1]);
    // A press right after it is no second mistake.
    t.dial.handleKey('KeyE');
    expect(t.makeNoise).toHaveBeenCalledTimes(1);
    expect(t.ends).toEqual([]);
    expect(t.state.heist.dialsOpen).toBe(1);
    // It can still be opened: the pointer comes round to its first number again.
    t.turn(100);
    t.crack();
    expect([t.title(), t.status()]).toEqual(['Dial 3 of 3', '']);
    expect(isAlarmActive(t.state.players[P])).toBe(false);
    expect(t.state.players[P].wardrobe.wantedOutfitsThisShift).toEqual([]);
  });

  it('running out of time is the same mistake, each time', () => {
    const t = playDials();
    t.begin();
    t.hit(10);
    for (let i = 0; i < 146; i++) t.dial.update(0.1);
    expect([t.lit(), t.makeNoise.mock.calls.length]).toEqual([1, 0]);
    for (let i = 0; i < 2; i++) t.dial.update(0.1);
    expect([t.lit(), t.makeNoise.mock.calls.length, t.sound.playWrong.mock.calls.length, t.title()]).toEqual([0, 1, 1, 'Dial 1 of 3']);
    for (let i = 0; i < 151; i++) t.dial.update(0.1);
    expect([t.makeNoise.mock.calls.length, t.ends]).toEqual([2, []]);
  });

  it('leaving keeps the dials already open and starts the current one afresh next time', () => {
    const t = playDials();
    t.begin();
    t.crack();
    t.hit(10);
    t.dial.handleEscape();
    expect([t.ends, t.container.children.length, t.state.heist.dialsOpen]).toEqual([['cancel'], 0, 1]);
    expect([t.toast.mock.calls.length, t.makeNoise.mock.calls.length, t.alertGuards.mock.calls.length]).toEqual([0, 0, 0]);
    t.begin();
    expect([t.title(), t.lit(), t.draws]).toEqual(['Dial 2 of 3', 0, 9]);
    t.crack();
    t.crack();
    expect(carriesDeed(t.state)).toBe(true);
  });

  it('full hands stop the player before the third dial, with the reason, and with them empty it goes on', () => {
    const t = playDials(withTool(heistShift(), P, 'mop'));
    t.begin();
    t.crack();
    t.crack();
    expect([t.ends, t.container.children.length, t.state.heist.dialsOpen]).toEqual([['cancel'], 0, 2]);
    const reason = vaultDialsRefusal(t.state, P)!;
    expect(reason).toMatch(/Mop/);
    expect(t.toast.mock.calls.map(([text]) => text)).toEqual([`Dial 2 of 3 is open. ${reason}.`]);
    const freed = playDials(dispatch(t.state, { type: 'RETURN_TOOL', playerId: P, tool: 'mop' }));
    freed.begin();
    expect(freed.title()).toBe('Dial 3 of 3');
    freed.crack();
    expect(freed.ends).toEqual(['open']);
  });

  it('a catch, the bell or a restart closes them at any dial and settles nothing', () => {
    // The guards run on while they are open.
    expect(GUARD_LIVE_MODES.has('safe')).toBe(true);
    for (const opened of [0, 1, 2]) {
      const t = playDials();
      const session = t.begin();
      for (let i = 0; i < opened; i++) t.crack();
      t.hit(10);
      const before = t.state;
      session.forfeit();
      t.dial.update(20);
      t.dial.handleKey('KeyE');
      session.finish('open');
      expect([t.ends, t.container.children.length, t.state === before]).toEqual([['forced'], 0, true]);
      expect([t.toast.mock.calls.length, t.makeNoise.mock.calls.length, t.alertGuards.mock.calls.length]).toEqual([0, 0, 0]);
    }
  });
});

describe('the hunt for the deed', () => {
  it('has the numbers of the plan', () => expect([VAULT_NOISE_RANGE_M, DEED_ALERT_SECONDS]).toEqual([45, 10]));

  it("the vault's alarm says nothing about a code", () => {
    expect(LOCKED_ROOM_ALARM_TOASTS.vault).toBe("Vault alarm! You're not allowed in there.");
  });

  it('calls every 10 s from the moment the deed is taken, at any frame rate', () => {
    for (const fps of [20, 60, 144]) {
      const alert = new DeedAlert();
      // Time without the deed doesn't count.
      for (let i = 0; i < 7 * fps; i++) expect(alert.step(1 / fps, false)).toBe(false);
      const at: number[] = [];
      for (let i = 1; i <= 31 * fps; i++) if (alert.step(1 / fps, true)) at.push(i / fps);
      expect(at.map((s) => Math.round(s * 10) / 10)).toEqual([10, 20, 30]);
    }
  });

  it('stands still while the guards do, and starts over once the deed has left the hands', () => {
    const alert = new DeedAlert();
    expect(alert.step(9, true)).toBe(false);
    // Pause, or a window that stops the game.
    for (let i = 0; i < 100; i++) expect(alert.step(0, true)).toBe(false);
    expect(alert.step(1, true)).toBe(true);
    alert.step(9, true);
    alert.step(0, false);
    expect(alert.step(9, true)).toBe(false);
    expect(alert.step(1, true)).toBe(true);
  });

  it('a catch says what it undoes, and only that', () => {
    const back = 'The deed goes back. The vault is sealed until next shift.';
    const sealed = 'The vault is sealed until next shift.';
    const caught = (s: GameState, inVault: boolean) =>
      dispatch(dispatch(s, { type: 'MARK_OUTFIT_WANTED', playerId: P }), { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: P, inVault });
    for (const [state, inVault, line] of [
      [withDeed(), false, back], [withDeed(), true, back],
      [heistShift(), true, sealed], [heistShift(), false, null],
    ] as const) {
      expect(heistCatchLine(state, inVault)).toBe(line);
      const after = caught(state, inVault);
      expect([after.heist.sealed, after.heist.deed]).toEqual([line !== null, 'vault']);
      // Said once a shift; and nothing before the heist is open or after the run is won.
      if (line) expect(heistCatchLine(after, true)).toBeNull();
    }
    const base = heistShift();
    expect(heistCatchLine({ ...base, deed: { ...base.deed, payments: 2 } }, true)).toBeNull();
    expect(heistCatchLine({ ...base, deed: { ...base.deed, owner: 'stolen' } }, true)).toBeNull();
  });

  it('the shift ending with the deed in hand says that it goes back', () => {
    expect(DEED_BACK_TOAST).toBe("You didn't make it out. The deed goes back.");
    expect(deedBackToast(withDeed())).toBe(DEED_BACK_TOAST);
    expect(deedBackToast(heistShift())).toBeNull();
    const over = dispatch(withDeed(), { type: 'TICK_TIMER', deltaSeconds: 100_000 });
    expect([over.phase, over.heist.deed, over.deed.owner]).toEqual(['fired', 'vault', null]);
  });
});

/** The front entrance, the ending and the report, wired as main.ts wires them. */
function getaway(start: GameState) {
  const { container } = createContainer();
  const host = container as unknown as HTMLElement;
  let state = start;
  const calls: string[] = [];
  const log = (name: string) => () => { calls.push(name); };
  const screen = new EndingScreen(host);
  const report = new ShiftReportModal();
  report.mount(host, log('nextShift'), log('restart'));
  const openEnding = (how: EndingKind, onKeepPlaying: () => void) => showEnding(how, state, onKeepPlaying, {
    screen, enterEndingMode: log('mode'), releasePointer: log('pointer'),
    sound: { playWin: log('win'), playUiClick: log('click') }, onNewRun: log('newRun'),
  });
  const walkOut = () => walkOutWithDeed({
    getState: () => state,
    applyAction: (action) => (state = dispatch(state, action)),
    closeShift: log('closeShift'),
    openEnding,
    showReport: () => {
      calls.push('report');
      if (state.phase === 'report' && state.lastReport) report.showReport(state.lastReport);
      else report.showFired(state, P);
    },
  });
  const press = (text: string) => {
    const button = container.findOne((el) => el.tagName === 'BUTTON' && el.textContent === text)!;
    for (const cb of button.listeners.click) cb({ target: button, detail: 1 });
  };
  return { container, calls, screen, openEnding, walkOut, press, get state() { return state; } };
}

describe('walking out with the deed', () => {
  it('closes the shift, then shows the stolen ending; Keep playing leads to a passed report, and to the break of a won run', () => {
    const start = { ...withDeed(), tickets: 40 };
    expect(start.tickets).toBeLessThan(start.quota);
    const t = getaway(start);
    expect(t.walkOut()).toBe(true);
    expect(t.calls).toEqual(['closeShift', 'mode', 'pointer', 'win']);
    expect(t.screen.isOpen()).toBe(true);
    expect(t.container.textContent).toContain('YOU WALKED OUT WITH THE DEED');
    expect(t.container.textContent).not.toMatch(/fired/i);
    expect([t.state.phase, t.state.deed.owner, t.state.heist.deed]).toEqual(['report', 'stolen', 'gone']);
    // A second press at the door does nothing.
    expect(t.walkOut()).toBe(false);
    expect(t.calls).toHaveLength(4);

    t.press('Keep playing');
    expect(t.calls.slice(4)).toEqual(['click', 'report']);
    expect(t.screen.isOpen()).toBe(false);
    expect(t.container.textContent).toContain('QUOTA WAIVED');
    expect(t.container.textContent).not.toMatch(/fired/i);
    const next = dispatch(t.state, { type: 'NEXT_SHIFT' }, () => 0.1);
    expect([next.phase, next.deed.quotaStep, next.quota]).toEqual(['pre_shift', 1, 500]);
    expect(buildDeedView(next, P).won).toMatch(/deed/i);
  });

  it('New run restarts and shows no report', () => {
    const t = getaway(withDeed());
    t.walkOut();
    t.press('New run');
    expect(t.calls.slice(4)).toEqual(['newRun']);
    expect(t.screen.isOpen()).toBe(false);
  });

  it('does nothing without the deed, once caught, or after the bell', () => {
    const caught = dispatch(withDeed(), { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: P, inVault: false });
    const over = dispatch(withDeed(), { type: 'TICK_TIMER', deltaSeconds: 100_000 });
    for (const state of [heistShift(), caught, over]) {
      const t = getaway(state);
      expect([t.walkOut(), t.state === state, t.calls, t.screen.isOpen()]).toEqual([false, true, [], false]);
    }
  });

  it('the bought ending goes the same way, back to whatever its caller picks', () => {
    const t = getaway({ ...heistShift(), phase: 'pre_shift' });
    const shop = vi.fn();
    t.openEnding('bought', shop);
    expect(t.calls).toEqual(['mode', 'pointer', 'win']);
    expect(t.container.textContent).toContain('THE ARCADE IS YOURS');
    t.press('Keep playing');
    expect([t.calls.slice(3), shop.mock.calls.length]).toEqual([['click'], 1]);
  });

  it('the jukebox is silent on an ending', () => {
    const near = { x: JUKEBOX_SPOT.x, z: JUKEBOX_SPOT.z + 1 };
    expect(jukeboxTuneVolume('ending', near, new Set())).toBe(0);
    expect(jukeboxTuneVolume('walking', near, new Set())).toBe(1);
  });
});

it('hiding resets the ten seconds between calls about the deed', () => {
  const alert = new DeedAlert();
  expect(alert.step(9, true)).toBe(false);
  expect(alert.step(20, true, true)).toBe(false);
  expect(alert.step(9, true)).toBe(false);
  expect(alert.step(1, true)).toBe(true);
});
