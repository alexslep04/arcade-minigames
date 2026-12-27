import type { Rng } from '../sim/types';
import { formatPrompt, matchesAction, type KeyBindings } from './keybinds';
import {
  createSafeDial,
  isSafeDialLocked,
  pressSafeDial,
  restartSafeDial,
  safeDialDifficulty,
  safeDialResult,
  stepSafeDial,
  type SafeDialDifficulty,
  type SafeDialState,
} from './safeDialModel';

export type SafeDialEnd = 'open' | 'timeout' | 'cancel';

/** V5D: dials opened one after another in one window. A mistake at one, a miss or its time running out, starts it again. */
export interface SafeDialSeries {
  dials: readonly SafeDialDifficulty[];
  /** The first one still shut. */
  from: number;
  /** One has opened. False: the next can't be tried now, which closes the window. */
  onOpened(): boolean;
  onMistake(): void;
}

export const DIAL_MISTAKE_TEXT = 'It starts again with new numbers. Someone may have heard that.';

const TICKS = 100;
const TICKS_PER_LABEL = 10;
const turnTo = (n: number): string => `rotate(${(n * 360) / TICKS}deg)`;

interface OpenDial {
  state: SafeDialState;
  /** Where the pointer was a frame ago: a press counts the way since. */
  prevPointer: number;
  onDone: (result: SafeDialEnd) => void;
  rng: Rng;
  /** With the one of its dials that is being tried. */
  series: (SafeDialSeries & { at: number }) | null;
  root: HTMLElement;
  panel: HTMLElement;
  title: HTMLElement;
  /** A series' own line. */
  status: HTMLElement | null;
  dial: HTMLElement;
  pointer: HTMLElement;
  window: HTMLElement;
  target: HTMLElement;
  lamps: HTMLElement[];
  time: HTMLElement;
}

/**
 * The safe-cracking dial: press the interact key while the pointer crosses each of three
 * numbers. It has no listener or frame of its own: the game loop calls `update` and the key
 * handler `handleKey`, so nothing of it outlives `close`. `onDone` runs at most once per
 * opening, after the dial is down, and never from `close`. A series ends in 'open' once all of
 * its dials are, and never in 'timeout'.
 */
export class SafeDial {
  private opened: OpenDial | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly sound: { playCorrect(): void; playWrong(): void },
    private readonly keyBindings: () => KeyBindings,
  ) {}

  open(rng: Rng, onDone: (result: SafeDialEnd) => void, series?: SafeDialSeries): void {
    this.close();
    const state = createSafeDial(rng, series?.dials[series.from]);
    this.opened = {
      ...this.build(series !== undefined), state, prevPointer: state.pointer, onDone, rng, series: series ? { ...series, at: series.from } : null,
    };
    this.showDial(this.opened, state);
  }

  close(): void {
    this.opened?.root.remove();
    this.opened = null;
  }

  /** One animation frame. */
  update(dt: number): void {
    const open = this.opened;
    if (!open) return;
    open.prevPointer = open.state.pointer;
    open.state = stepSafeDial(open.state, dt);
    this.showFrame(open);
    if (safeDialResult(open.state) !== 'timeout') return;
    if (open.series) {
      this.sound.playWrong();
      this.startAgain(open, open.series);
    } else {
      this.finish('timeout');
    }
  }

  /** True when the key belongs to the dial (a press while it is locked too). */
  handleKey(code: string): boolean {
    const open = this.opened;
    if (!open || !matchesAction(this.keyBindings(), 'interact', code)) return false;
    if (isSafeDialLocked(open.state)) return true;
    const { state, hit } = pressSafeDial(open.state, open.prevPointer);
    open.state = state;
    if (!hit) {
      this.sound.playWrong();
      open.dial.classList.add('is-locked');
      if (open.series) this.startAgain(open, open.series);
      return true;
    }
    // The next press starts from here: the way to this number is spent.
    open.prevPointer = state.pointer;
    this.sound.playCorrect();
    if (safeDialResult(state) !== 'open') this.showTarget(open);
    else if (open.series) this.nextDial(open, open.series);
    else this.finish('open');
    return true;
  }

  handleEscape(): void {
    if (this.opened) this.finish('cancel');
  }

  private startAgain(open: OpenDial, series: SafeDialSeries): void {
    this.showDial(open, restartSafeDial(open.rng, open.state));
    if (open.status) open.status.textContent = DIAL_MISTAKE_TEXT;
    series.onMistake();
  }

  private nextDial(open: OpenDial, series: NonNullable<OpenDial['series']>): void {
    const goesOn = series.onOpened();
    series.at++;
    if (series.at >= series.dials.length) this.finish('open');
    else if (!goesOn) this.finish('cancel');
    else this.showDial(open, createSafeDial(open.rng, series.dials[series.at]));
  }

  private finish(result: SafeDialEnd): void {
    const onDone = this.opened?.onDone;
    this.close();
    onDone?.(result);
  }

  /** Puts up a dial at its start. */
  private showDial(open: OpenDial, state: SafeDialState): void {
    const { series, panel, title, status, window } = open;
    open.state = state;
    open.prevPointer = state.pointer;
    title.textContent = series ? `Dial ${series.at + 1} of ${series.dials.length}` : 'Crack the safe';
    panel.setAttribute('aria-label', title.textContent);
    if (status) status.textContent = '';
    window.style.setProperty('--window', `${(safeDialDifficulty(state).windowNumbers * 360) / TICKS}deg`);
    this.showTarget(open);
    this.showFrame(open);
  }

  private showFrame({ state, dial, pointer, time }: OpenDial): void {
    pointer.style.transform = turnTo(state.pointer);
    time.style.transform = `scaleX(${Math.max(0, 1 - state.elapsed / safeDialDifficulty(state).timeLimitSeconds)})`;
    dial.classList.toggle('is-locked', isSafeDialLocked(state));
  }

  private showTarget({ state, window, target, lamps }: OpenDial): void {
    lamps.forEach((lamp, i) => lamp.classList.toggle('is-lit', i < state.index));
    if (state.index === 3) return;
    const number = state.targets[state.index];
    window.style.transform = turnTo(number);
    target.textContent = String(number);
  }

  private build(inSeries: boolean): Omit<OpenDial, 'state' | 'prevPointer' | 'onDone' | 'rng' | 'series'> {
    const doc = this.container.ownerDocument;
    const el = (className: string, parent?: HTMLElement, text?: string): HTMLElement => {
      const node = doc.createElement('div');
      node.className = className;
      if (text !== undefined) node.textContent = text;
      parent?.append(node);
      return node;
    };
    const root = el('stealth-overlay safe-dial-overlay');
    const panel = el('stealth-panel safe-dial-panel', root);
    panel.setAttribute('role', 'dialog');
    const title = doc.createElement('strong');
    panel.append(title);
    const time = el('safe-time-left', el('safe-timer', panel));

    const dial = el('safe-dial', panel);
    const window = el('safe-window', dial);
    for (let n = 0; n < TICKS; n++) {
      const labelled = n % TICKS_PER_LABEL === 0;
      const tick = el(labelled ? 'safe-tick safe-tick--ten' : 'safe-tick', dial, labelled ? String(n) : undefined);
      tick.style.transform = turnTo(n);
    }
    const pointer = el('safe-pointer', dial);
    const target = el('safe-target', dial);

    const row = el('safe-lamps', panel);
    const lamps = [0, 1, 2].map(() => el('safe-lamp', row));
    const status = inSeries ? el('safe-status', panel) : null;
    status?.setAttribute('aria-live', 'polite');
    el('safe-hint', panel, formatPrompt('[E] when the pointer is on the number / ESC to cancel', this.keyBindings()));
    this.container.append(root);
    return { root, panel, title, status, dial, pointer, window, target, lamps, time };
  }
}
