import type { Rng } from '../sim/types';
import { formatPrompt, matchesAction, type KeyBindings } from './keybinds';
import {
  SAFE_TIME_LIMIT_SECONDS,
  SAFE_WINDOW_NUMBERS,
  createSafeDial,
  isSafeDialLocked,
  pressSafeDial,
  safeDialResult,
  stepSafeDial,
  type SafeDialState,
} from './safeDialModel';

export type SafeDialEnd = 'open' | 'timeout' | 'cancel';

const TICKS = 100;
const TICKS_PER_LABEL = 10;
const turnTo = (n: number): string => `rotate(${(n * 360) / TICKS}deg)`;

interface OpenDial {
  state: SafeDialState;
  /** Where the pointer was a frame ago: a press counts the way since. */
  prevPointer: number;
  onDone: (result: SafeDialEnd) => void;
  root: HTMLElement;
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
 * opening, after the dial is down, and never from `close`.
 */
export class SafeDial {
  private opened: OpenDial | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly sound: { playCorrect(): void; playWrong(): void },
    private readonly keyBindings: () => KeyBindings,
  ) {}

  open(rng: Rng, onDone: (result: SafeDialEnd) => void): void {
    this.close();
    const state = createSafeDial(rng);
    this.opened = { ...this.build(), state, prevPointer: state.pointer, onDone };
    this.showTarget(this.opened);
    this.showFrame(this.opened);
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
    if (safeDialResult(open.state) === 'timeout') this.finish('timeout');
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
      return true;
    }
    // The next press starts from here: the way to this number is spent.
    open.prevPointer = state.pointer;
    this.sound.playCorrect();
    if (safeDialResult(state) === 'open') this.finish('open');
    else this.showTarget(open);
    return true;
  }

  handleEscape(): void {
    if (this.opened) this.finish('cancel');
  }

  private finish(result: SafeDialEnd): void {
    const onDone = this.opened?.onDone;
    this.close();
    onDone?.(result);
  }

  private showFrame({ state, dial, pointer, time }: OpenDial): void {
    pointer.style.transform = turnTo(state.pointer);
    time.style.transform = `scaleX(${Math.max(0, 1 - state.elapsed / SAFE_TIME_LIMIT_SECONDS)})`;
    dial.classList.toggle('is-locked', isSafeDialLocked(state));
  }

  private showTarget({ state, window, target, lamps }: OpenDial): void {
    lamps.forEach((lamp, i) => lamp.classList.toggle('is-lit', i < state.index));
    if (state.index === 3) return;
    const number = state.targets[state.index];
    window.style.transform = turnTo(number);
    target.textContent = String(number);
  }

  private build(): Omit<OpenDial, 'state' | 'prevPointer' | 'onDone'> {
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
    panel.setAttribute('aria-label', 'Crack the safe');
    const title = doc.createElement('strong');
    title.textContent = 'Crack the safe';
    panel.append(title);
    const time = el('safe-time-left', el('safe-timer', panel));

    const dial = el('safe-dial', panel);
    const window = el('safe-window', dial);
    window.style.setProperty('--window', `${(SAFE_WINDOW_NUMBERS * 360) / TICKS}deg`);
    for (let n = 0; n < TICKS; n++) {
      const labelled = n % TICKS_PER_LABEL === 0;
      const tick = el(labelled ? 'safe-tick safe-tick--ten' : 'safe-tick', dial, labelled ? String(n) : undefined);
      tick.style.transform = turnTo(n);
    }
    const pointer = el('safe-pointer', dial);
    const target = el('safe-target', dial);

    const row = el('safe-lamps', panel);
    const lamps = [0, 1, 2].map(() => el('safe-lamp', row));
    el('safe-hint', panel, formatPrompt('[E] when the pointer is on the number / ESC to cancel', this.keyBindings()));
    this.container.append(root);
    return { root, dial, pointer, window, target, lamps, time };
  }
}
