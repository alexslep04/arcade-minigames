/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GUARD_LIVE_MODES, announceShiftStart, isTimeStopped, jukeboxTuneVolume, workersLive,
} from '../../src/main';
import mainSource from '../../src/main.ts?raw';
import * as config from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { CONTRABAND_TOOLS } from '../../src/sim/contraband';
import { MISSING_EQUIPMENT_FINE_CENTS, TOOL_IDS, TOOL_LABELS } from '../../src/sim/equipment';
import { canSaveRun } from '../../src/sim/runCheckpoint';
import { SHELF_JOB_ITEMS } from '../../src/sim/shelves';
import { EXTRA_JOB_TYPES, JOB_TYPES, jobTool } from '../../src/sim/jobs';
import { TIPS, type TipId } from '../../src/sim/tips';
import type { GameState } from '../../src/sim/types';
import { createStealthSession, escortAllows } from '../../src/stealthFlow';
import stealthFlowSource from '../../src/stealthFlow.ts?raw';
import { GuidebookModal } from '../../src/ui/guidebookModal';
import { buildGuidebook, GUIDEBOOK_TOAST, guidebookToast } from '../../src/ui/guidebookModel';
import { DEFAULT_KEY_BINDINGS, matchesAction, rebind, type KeyBindings } from '../../src/ui/keybinds';
import { JUKEBOX_SPOT } from '../../src/world/jobSpots';
import { createContainer } from './mockDom';

const P = config.LOCAL_PLAYER_ID;
const TITLES = [
  'Your First Shift', 'Controls', 'Jobs and Tools', 'Games and Tickets', 'The Casino',
  'Your Locker and Upgrades', 'Guards and Disguises', 'Buying the Arcade', 'Saving and Shelves',
];
const FIRST_SHIFT = 0;
const CONTROLS = 1;
const JOBS = 2;
const GAMES = 3;
const CASINO = 4;
const LOCKER = 5;
const GUARDS = 6;
const BUYING = 7;
const SAVING = 8;

const fresh = (): GameState => createInitialState(() => 0.5);
const onShift = (): GameState => dispatch(fresh(), { type: 'START_SHIFT', playerId: P });
const withTips = (state: GameState, tips: readonly TipId[]): GameState =>
  ({ ...state, players: { ...state.players, [P]: { ...state.players[P], tips: [...tips] } } });
const book = (state = fresh(), bindings: KeyBindings = DEFAULT_KEY_BINDINGS) => buildGuidebook(state, P, bindings);
const text = (page: number, state?: GameState, bindings?: KeyBindings) => book(state, bindings)[page].lines.join('\n');
const words = (lines: readonly string[]) => lines.join(' ').trim().split(/\s+/).length;
const owner = (state: GameState): GameState => ({ ...state, deed: { ...state.deed, payments: 4, owner: 'bought' } });

/** Every state a page reads differently in. */
const STATES: Record<string, GameState> = {
  'before the first shift': fresh(),
  'on shift': onShift(),
  'a long run': { ...onShift(), shift: 25, quota: 1_350_000 },
  'the full Piggy Bank': { ...fresh(), upgrades: { ...fresh().upgrades, piggy_bank: 2, deep_pockets: 5 } },
  'the arcade owned': owner(fresh()),
};

describe('the pages of the guidebook (V6)', () => {
  it('are the nine of the plans, in order, with no tip bought', () => {
    expect(book().map(({ title }) => title)).toEqual(TITLES);
    expect(book(onShift()).map(({ title }) => title)).toEqual(TITLES);
  });

  it.each(Object.entries(STATES))('hold at most 90 words each, in short lines: %s', (_name, state) => {
    for (const { title, lines } of book(state)) {
      expect(words(lines), title).toBeLessThanOrEqual(90);
      expect(words(lines), title).toBeGreaterThan(30);
      for (const line of lines) expect(words([line]), line).toBeLessThanOrEqual(30);
    }
  });

  it("list Dez's tips after them, two a page, once one is bought", () => {
    const one = book(withTips(fresh(), ['pockets']));
    const picking = TIPS.find(({ id }) => id === 'pockets')!;
    expect(one.map(({ title }) => title)).toEqual([...TITLES, "Dez's Tips"]);
    expect(one[TITLES.length].lines).toEqual([`${picking.title} — ${picking.text}`]);

    const all = book(withTips(fresh(), TIPS.map(({ id }) => id))).slice(TITLES.length);
    expect(all.map(({ title }) => title)).toEqual(Array.from({ length: 6 }, () => "Dez's Tips"));
    for (const { lines } of all) expect(lines).toHaveLength(2);
    expect(all.flatMap(({ lines }) => lines)).toEqual(TIPS.map((tip) => `${tip.title} — ${tip.text}`));
  });

  it("say the quota of the state and the config's length of a shift on page 1", () => {
    expect(text(FIRST_SHIFT)).toContain(`${fresh().quota} tickets`);
    expect(text(FIRST_SHIFT, { ...fresh(), quota: 13500 })).toContain('13,500 tickets');
    expect(text(FIRST_SHIFT)).toContain(`${config.SHIFT_DURATION_SECONDS / 60} minutes`);
    expect(text(FIRST_SHIFT)).toContain('Below quota');
  });

  it('never send somebody already on shift to the Manager to clock in: that press would warn of the end of the run', () => {
    expect(text(FIRST_SHIFT)).toMatch(/Manager.*clock in/);
    expect(text(FIRST_SHIFT, onShift())).not.toContain('to clock in');
    expect(text(FIRST_SHIFT, onShift())).toContain('You are clocked in');
    expect(text(FIRST_SHIFT, onShift())).toMatch(/clock out/);
  });

  it('name every key on page 2, as the player has bound them', () => {
    const lines = text(CONTROLS);
    for (const key of ['[W]', '[A]', '[S]', '[D]', '[Shift]', '[Space]', '[E]', '[F]', '[I]', '[C]', '[G]', '[Esc]']) {
      expect(lines, key).toContain(key);
    }
    let bindings = DEFAULT_KEY_BINDINGS;
    const moved = [
      ['moveForward', 'ArrowUp', '[↑]'], ['moveLeft', 'ArrowLeft', '[←]'], ['moveBack', 'ArrowDown', '[↓]'],
      ['moveRight', 'ArrowRight', '[→]'], ['sprint', 'KeyQ', '[Q]'], ['jump', 'KeyJ', '[J]'], ['interact', 'KeyU', '[U]'],
      ['inventory', 'KeyB', '[B]'], ['work', 'KeyK', '[K]'], ['skim', 'KeyL', '[L]'], ['changeDisguise', 'KeyO', '[O]'],
    ] as const;
    for (const [action, code] of moved) bindings = rebind(bindings, action, code);
    const rebound = text(CONTROLS, fresh(), bindings);
    for (const [action, , label] of moved) expect(rebound, action).toContain(label);
    for (const gone of ['[W]', '[A]', '[S]', '[D]', '[Shift]', '[Space]', '[E]', '[F]', '[I]', '[C]', '[G]']) {
      expect(book(fresh(), bindings).flatMap((page) => page.lines).join('\n'), gone).not.toContain(gone);
    }
    expect(rebound).toContain('[Esc]');
  });

  it('keep swapped keys apart: a key is named once, by what it does', () => {
    const line = (bindings: KeyBindings, what: string) => book(fresh(), bindings)[CONTROLS].lines.find((l) => l.includes(what));
    const swapped = rebind(rebind(DEFAULT_KEY_BINDINGS, 'jump', 'KeyE'), 'inventory', 'KeyF');
    expect(line(swapped, 'Jump')).toContain('[E]');
    expect(line(swapped, 'Use')).toContain('[Space]');
    expect(line(swapped, 'Inventory')).toContain('[F]');
    expect(line(swapped, 'Work')).toContain('[I]');
  });

  it('follow the rules of the state: what a job pays, and what is kept at shift end', () => {
    expect(text(JOBS)).toContain('$3 or more');
    const rich: GameState = { ...fresh(), upgrades: { ...fresh().upgrades, deep_pockets: 5, piggy_bank: 1 } };
    expect(text(JOBS, rich)).toContain('$6 or more');
    expect(text(LOCKER)).toMatch(/50% of the cash and 50% of the extra tickets/);
    expect(text(LOCKER, rich)).toMatch(/75% of the cash and 50% of the extra tickets/);
  });

  it('take their numbers from the config', () => {
    const dollars = (cents: number) => `$${cents / 100}`;
    expect(text(JOBS)).toContain(`${config.JOBS_PER_SHIFT} jobs`);
    expect(text(JOBS)).toContain(dollars(config.ALL_JOBS_BONUS_CENTS));
    expect(text(GAMES)).toContain(dollars(config.MACHINES.snake.baseCostCents));
    expect(text(GAMES)).toContain(dollars(config.VENDING_PRICE_CENTS));
    expect(text(GAMES)).toContain(dollars(config.DELUXE_PRICE_CENTS));
    expect(text(CASINO)).toMatch(/upstairs above the food court/);
    expect(text(GAMES)).toContain(`${config.DAILY_CHALLENGE_REWARD_TICKETS} extra tickets`);
    expect(text(GAMES)).toContain(`${config.WALLET_RETURN_TICKETS} tickets`);
    for (const cents of config.LOAN_SHARK_CONFIG.loanPresetsCents) expect(text(CASINO)).toContain(dollars(cents));
    expect(text(CASINO)).toContain(`${config.LOAN_SHARK_CONFIG.initialDebtMultiplier} times`);
    expect(text(CASINO)).toContain(`${config.LOAN_SHARK_CONFIG.overdueInterestRate * 100}%`);
    expect(text(GUARDS)).toContain(`${config.SHAKEDOWN_PASS_FEE_RATE * 100}% of your cash`);
    expect(text(GUARDS)).toContain(`${config.SHAKEDOWN_FAIL_CUT_RATE * 100}%`);
    expect(text(GUARDS)).toContain(`${config.CLAW_MACHINE_TICKET_COST} tickets`);
    expect(text(BUYING)).toContain(`${config.DEED_PAYMENTS} payments of ${dollars(config.DEED_PAYMENT_CENTS)}`);
  });

  it('tell the danger next to the step it comes from', () => {
    expect(text(FIRST_SHIFT)).toContain('page 6');
    expect(text(JOBS)).toMatch(/South or West stairs.*basement/);
    expect(text(GUARDS)).toMatch(/crates.*ajar.*Guards/);
    expect(text(CONTROLS)).toMatch(/\[Esc\].*no tickets/);
    expect(text(CONTROLS)).toMatch(/\[C\].*nobody/);
    expect(text(JOBS)).toMatch(/Wire Clippers.*guard/);
    expect(text(GAMES)).toMatch(/leave.*no tickets/);
    expect(text(CASINO)).toMatch(/locker/);
    expect(text(LOCKER)).toMatch(/do not count/);
    expect(text(GUARDS)).toMatch(/wanted too/);
    expect(text(BUYING)).toMatch(/quota back/);
  });

  it('page 3 names every tool that no job needs, and says what they are for', () => {
    const needed = new Set([...JOB_TYPES, ...EXTRA_JOB_TYPES].map(jobTool));
    const unneeded = TOOL_IDS.filter((tool) => !needed.has(tool));
    expect(unneeded).toContain('cabinetKey');
    const warning = book()[JOBS].lines.find((line) => line.startsWith('No job needs'))!;
    for (const tool of TOOL_IDS) expect(warning.includes(TOOL_LABELS[tool]), tool).toBe(unneeded.includes(tool));
    expect(warning).toContain('for stealing');
    // The guard follows only for contraband; the others left out are fined.
    const guard = book()[JOBS].lines.find((line) => line.includes('guard'))!;
    for (const tool of TOOL_IDS) expect(guard.includes(TOOL_LABELS[tool]), tool).toBe(CONTRABAND_TOOLS.includes(tool));
    expect(text(JOBS)).toContain(`$${MISSING_EQUIPMENT_FINE_CENTS / 100} each`);
  });

  it("send nobody to a game's panel without saying that all but a repair there is stealing", () => {
    for (const state of Object.values(STATES)) {
      for (const { title, lines } of book(state)) {
        const page = lines.join(' ');
        if (/panel|1 to 6/i.test(page)) expect(page, title).toMatch(/all but a repair is stealing/i);
      }
    }
    expect(text(CONTROLS)).not.toMatch(/panel|1 to 6/i);
  });

  it('page 1 points to the pages that tell how to do a job, before a shift and on it', () => {
    expect([TITLES[CONTROLS], TITLES[JOBS]]).toEqual([book()[1].title, book()[2].title]);
    for (const state of [fresh(), onShift()]) expect(text(FIRST_SHIFT, state)).toMatch(/jobs.*pages 2 and 3/);
  });

  it('page 2 shuts the stall door before the change, page 6 says what the locker keeps and what still leaves it', () => {
    expect(text(CONTROLS)).toMatch(/\[C\].*shut the door first.*nobody sees/);
    expect(text(LOCKER)).toMatch(/keeps your cash, tickets and outfits/);
    expect(text(LOCKER)).toMatch(/[Ff]ines.*cash/);
    expect(text(LOCKER)).not.toContain('all you store');
  });

  it('page 3 says that Dez sells tips, page 8 names the four payments and only hints at the other way', () => {
    expect(text(JOBS)).toMatch(/Dez.*Token Tap.*tips/);
    for (const n of [1, 2, 3, 4]) expect(text(BUYING)).toContain(`Payment ${n}:`);
    expect(text(BUYING)).toContain('another way');
    expect(text(BUYING)).not.toMatch(/heist|vault|steal|safe|casino/i);
  });

  it('page 9 says how saving works: by hand, between shifts, a day at a time, and only in this browser', () => {
    const page = text(SAVING);
    expect(page).toMatch(/Nothing saves by itself.*\[Esc\].*Save Run/);
    expect(page).toMatch(/report.*before you clock in.*never during a shift/i);
    expect([canSaveRun(fresh()), canSaveRun(onShift())]).toEqual([true, false]);
    expect(page).toMatch(/Each day has one save.*replaces/);
    expect(page).toMatch(/only in this browser, at this web address/);
  });

  it('page 9 says what fits on a storage shelf, for how long, and that contraband is taken from it', () => {
    const shelf = book()[SAVING].lines.slice(-2).join(' ');
    expect(SHELF_JOB_ITEMS).toHaveLength(2);
    for (const part of ['basement storage', '[E]', 'tool', 'soap refill', 'ticket roll', 'only this shift', 'fine']) expect(shelf, part).toContain(part);
    for (const tool of TOOL_IDS) expect(shelf.includes(TOOL_LABELS[tool]), tool).toBe(CONTRABAND_TOOLS.includes(tool));
    expect(shelf).toMatch(/Security takes the Skimmer or Wire Clippers, and a guard follows/);
  });

  it('page 8 offers no payment to the owner', () => {
    const owned = text(BUYING, owner(fresh()));
    expect(owned).toContain('This arcade is yours');
    expect(owned).not.toMatch(/Payment|another way/);
  });
});

describe('the guidebook window (V6)', () => {
  const PAGES = Array.from({ length: 4 }, (_, i) => ({ title: `Title ${i + 1}`, lines: [`Line ${i + 1}`] }));
  const interact = (code: string) => matchesAction(DEFAULT_KEY_BINDINGS, 'interact', code);

  function open(modal = new GuidebookModal(interact), pages = PAGES) {
    const { doc, container } = createContainer();
    const close = vi.fn();
    modal.mount(container as unknown as HTMLElement, pages, 'E', close);
    const button = (label: string) => container.findOne((e) => e.tagName === 'BUTTON' && e.textContent.startsWith(label))!;
    return { modal, doc, container, close, button, shown: () => container.textContent, open: () => container.children.length > 0 };
  }

  it('opens on page 1 and turns by key and by button', () => {
    const w = open();
    expect(w.shown()).toContain('Title 1');
    expect(w.shown()).toContain('Page 1 of 4');
    expect(w.modal.handleKey('ArrowRight')).toBe(true);
    expect(w.shown()).toContain('Line 2');
    expect(w.shown()).not.toContain('Line 1');
    w.button('Next').click();
    expect(w.shown()).toContain('Page 3 of 4');
    w.button('Previous').click();
    w.modal.handleKey('ArrowLeft');
    expect(w.shown()).toContain('Page 1 of 4');
    expect(w.close).not.toHaveBeenCalled();
  });

  it('stops at both ends, with the button there disabled', () => {
    const w = open();
    expect([w.button('Previous').disabled, w.button('Next').disabled]).toEqual([true, false]);
    expect(w.modal.handleKey('ArrowLeft')).toBe(true);
    expect(w.shown()).toContain('Page 1 of 4');
    for (let i = 0; i < 9; i++) w.modal.handleKey('ArrowRight');
    expect(w.shown()).toContain('Page 4 of 4');
    expect([w.button('Previous').disabled, w.button('Next').disabled]).toEqual([false, true]);
  });

  it('opens again on the last page read, and on page 1 in a new run', () => {
    const w = open();
    w.modal.handleKey('ArrowRight');
    w.modal.handleKey('ArrowRight');
    w.modal.handleEscape();
    const again = open(w.modal);
    expect(again.shown()).toContain('Page 3 of 4');
    again.modal.unmount();
    // A tip bought since adds pages after it.
    const longer = open(w.modal, [...PAGES, { title: 'Title 5', lines: ['Line 5'] }]);
    expect(longer.shown()).toContain('Page 3 of 5');
    longer.modal.unmount();
    w.modal.startOver();
    expect(open(w.modal).shown()).toContain('Page 1 of 4');
  });

  it('Escape, Close and the interact key close it once', () => {
    for (const how of [
      (w: ReturnType<typeof open>) => w.modal.handleEscape(),
      (w: ReturnType<typeof open>) => w.button('Close').click(),
      (w: ReturnType<typeof open>) => expect(w.modal.handleKey('KeyE')).toBe(true),
    ]) {
      const w = open();
      how(w);
      w.modal.handleEscape();
      expect(w.open()).toBe(false);
      expect(w.close).toHaveBeenCalledTimes(1);
      expect(w.modal.handleKey('KeyE')).toBe(false);
    }
  });

  it('leaves every other key alone', () => {
    const w = open();
    for (const code of ['KeyI', 'KeyF', 'Enter', 'Space', 'Tab']) expect(w.modal.handleKey(code), code).toBe(false);
    expect(w.open()).toBe(true);
  });

  it('an arrow bound to interact turns the page, and Close names only Esc', () => {
    const { container } = createContainer();
    const modal = new GuidebookModal((code) => code === 'ArrowRight');
    modal.mount(container as unknown as HTMLElement, PAGES, '→', vi.fn());
    modal.handleKey('ArrowRight');
    expect(container.textContent).toContain('Page 2 of 4');
    expect(container.textContent).toContain('Close (Esc)');
    expect(open().button('Close').textContent).toBe('Close (Esc / E)');
  });

  it('focuses Close without scrolling, keeps the focus on a page button, and gives it back to Close at the end', () => {
    const w = open();
    expect(w.doc.activeElement).toBe(w.button('Close'));
    expect(w.button('Close').focusOptions).toEqual({ preventScroll: true });
    w.button('Next').focus();
    w.button('Next').click();
    expect(w.doc.activeElement).toBe(w.button('Next'));
    w.button('Next').click();
    w.button('Next').click();
    expect(w.doc.activeElement).toBe(w.button('Close'));
  });

  it('announces the title and the number with the lines of a turned page, and leaves the focus alone', () => {
    const w = open();
    const live = () => w.container.findAll((e) => e.attributes['aria-live'] === 'polite');
    const [region] = live();
    expect(live()).toHaveLength(1);
    // Atomic: the whole page is read, not only the parts that changed.
    expect(region.attributes['aria-atomic']).toBe('true');
    expect(region.findAll((e) => e.tagName === 'BUTTON')).toEqual([]);
    w.button('Next').focus();
    w.modal.handleKey('ArrowRight');
    expect(live()).toEqual([region]);
    for (const part of ['Title 2', 'Page 2 of 4', 'Line 2']) expect(region.textContent, part).toContain(part);
    expect(w.doc.activeElement).toBe(w.button('Next'));
  });

  it('a held Enter or Space presses a button once', () => {
    const w = open();
    const panel = w.container.findOne((e) => e.attributes.role === 'dialog')!;
    expect(panel.attributes['aria-label']).toBe('Guidebook');
    const press = (key: string, repeat: boolean) => {
      const preventDefault = vi.fn();
      for (const listener of panel.listeners.keydown) listener({ key, repeat, preventDefault });
      return preventDefault.mock.calls.length;
    };
    for (const key of ['Enter', ' ']) expect([press(key, false), press(key, true)]).toEqual([0, 1]);
  });

  it('the bell, a catch or a restart closes it and settles nothing', () => {
    const w = open();
    const settled = vi.fn();
    const session = createStealthSession<null>(null, (_value, forced) => {
      w.modal.unmount();
      settled(forced);
    });
    session.forfeit();
    w.modal.handleEscape();
    expect(w.open()).toBe(false);
    expect(settled.mock.calls).toEqual([[true]]);
    expect(w.close).not.toHaveBeenCalled();
  });
});

describe('time while the guidebook is open (V6)', () => {
  it('stands still as in Pause, for the clock and everybody', () => {
    for (const mode of ['pause', 'title', 'guidebook'] as const) {
      expect(isTimeStopped(mode), mode).toBe(true);
      expect(workersLive('shift', mode), mode).toBe(false);
      expect(GUARD_LIVE_MODES.has(mode), mode).toBe(false);
    }
    for (const mode of ['walking', 'sitting', 'locker', 'job_board', 'inventory', 'minigame', 'bar'] as const) {
      expect(isTimeStopped(mode), mode).toBe(false);
      expect(workersLive('shift', mode), mode).toBe(true);
    }
  });

  it('is asked of the one helper everywhere: no check of Pause and the title is left beside it', () => {
    const pairs = mainSource.match(/mode [!=]== '(pause|title)' (&&|\|\|) mode [!=]== '(pause|title)'/g) ?? [];
    // The one that is left is the helper's own.
    expect(pairs).toHaveLength(1);
    // The shift clock with the board and the notices, the crowd's clocks, the world, the reports, the TVs and the workers.
    expect(mainSource.match(/isTimeStopped\(mode\)/g)!.length).toBeGreaterThanOrEqual(6);
  });

  it('but the music plays on, where Pause silences it', () => {
    const near = { x: JUKEBOX_SPOT.x, z: JUKEBOX_SPOT.z + 1 };
    expect(jukeboxTuneVolume('guidebook', near, new Set())).toBe(1);
    expect(jukeboxTuneVolume('guidebook', near, new Set(), true)).toBe(0);
    for (const mode of ['pause', 'title', 'report', 'ending'] as const) expect(jukeboxTuneVolume(mode, near, new Set()), mode).toBe(0);
  });

  it('it stays shut during an escort, held or walking', () => {
    expect(escortAllows({ phase: 'held' }, 'guidebook')).toBe(false);
    expect(escortAllows({ phase: 'walking', slotId: 'cabinet_3' }, 'guidebook')).toBe(false);
    expect(escortAllows({ phase: 'playing', slotId: 'cabinet_3' }, 'guidebook')).toBe(false);
  });
});

it('the stealth flow takes only types from the interactables, which import it', () => {
  const imports = stealthFlowSource.match(/^import .*world\/interactables';$/gm)!;
  expect(imports).toHaveLength(1);
  expect(imports[0]).toMatch(/^import type /);
});

describe('the message about the guidebook (V6)', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('comes at the start of the first shift of each run, and at no other time', () => {
    expect(GUIDEBOOK_TOAST).toBe("New here? There's a guidebook on the Break Room table.");
    let state = fresh();
    expect(guidebookToast(state)).toBeNull();
    state = dispatch(state, { type: 'START_SHIFT', playerId: P });
    expect(guidebookToast(state)).toBe(GUIDEBOOK_TOAST);
    state = dispatch({ ...state, tickets: state.quota }, { type: 'CLOCK_OUT', playerId: P });
    expect(guidebookToast(state)).toBeNull();
    state = dispatch(state, { type: 'NEXT_SHIFT' }, () => 0.5);
    state = dispatch(state, { type: 'START_SHIFT', playerId: P });
    expect([state.phase, state.shift]).toEqual(['shift', 2]);
    expect(guidebookToast(state)).toBeNull();
    state = dispatch(state, { type: 'START_RUN' }, () => 0.5);
    state = dispatch(state, { type: 'START_SHIFT', playerId: P });
    expect(guidebookToast(state)).toBe(GUIDEBOOK_TOAST);
  });

  it("follows the Manager's own toast for 10 s, in a toast of its own", () => {
    const toast = vi.fn();
    const state = onShift();
    announceShiftStart(state, 'Manager: "Go."', toast);
    expect(toast.mock.calls).toEqual([
      [expect.stringMatching(/^Manager: "Go\." Daily Challenge: /), 5500],
      [GUIDEBOOK_TOAST, 10000],
    ]);
    toast.mockClear();
    announceShiftStart({ ...state, shift: 2 }, 'Manager: "Go."', toast);
    expect(toast).toHaveBeenCalledTimes(1);
  });
});
