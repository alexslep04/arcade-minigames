import type { SoundManager } from '../audio/sfx';

/** Gap between the deal (or scratch) sound and the result that follows it. */
export const SETTLE_DELAY_S = 0.15;

/** The sound of a settled bet: more back than staked, the stake back, or less. */
export function playSettlement(sound: SoundManager, payoutCents: number, stakeCents: number, delay = 0) {
  if (payoutCents > stakeCents) sound.playWin(delay);
  else if (payoutCents === stakeCents) sound.playChip(delay);
  else sound.playLose(delay);
}

export interface DockCallbacks {
  sound: SoundManager;
  onReset(): void;
  onExit(): void;
}

export function cash(cents: number): string {
  return '$' + (cents / 100).toFixed(cents % 100 ? 2 : 0);
}

/** Reuse the dock between frames. Simulation updates replace immutable game states. */
export abstract class CasinoDock<S, C extends DockCallbacks> {
  private root?: HTMLElement;
  private bar?: HTMLElement;
  private latest?: S;
  private busy = false;
  protected balance = 0;
  protected stake = 0;

  constructor(protected readonly callbacks: C) {}

  protected abstract readonly title: string;
  protected abstract render(state: S): void;
  protected animation(_state: S): string { return 'Dealing…'; }
  /** Sounds for the change from the last shown state. Never called for the first one. */
  protected abstract cue(prev: S, next: S, wasBusy: boolean, busy: boolean): void;

  protected get sound() { return this.callbacks.sound; }

  /**
   * For games whose outcome stays hidden behind a table animation: a sound when
   * it starts, the settlement when it lands.
   */
  protected cueReveal(
    next: { phase: string; betCents: number; payoutCents: number },
    wasBusy: boolean,
    busy: boolean,
    start: () => void,
  ) {
    if (busy && !wasBusy) start();
    else if (wasBusy && !busy && next.phase === 'resolved') {
      playSettlement(this.sound, next.payoutCents, next.betCents);
    }
  }

  mount(container: HTMLElement): void {
    this.unmount();
    const doc = container.ownerDocument;
    this.root = doc.createElement('div');
    this.root.className = 'casino-dock-overlay';
    this.bar = doc.createElement('div');
    this.bar.className = 'casino-dock-bar lounge-dock';
    this.root.append(this.bar);
    container.append(this.root);
  }

  unmount(): void {
    this.root?.remove();
    this.root = this.bar = this.latest = undefined;
    this.stake = 0;
    this.busy = false;
  }

  update(state: S, cashCents: number, animating = false): void {
    if (!this.bar || (this.latest === state && this.balance === cashCents && this.busy === animating)) return;
    if (this.latest !== undefined) this.cue(this.latest, state, this.busy, animating);
    this.latest = state;
    this.balance = cashCents;
    this.busy = animating;
    this.bar.replaceChildren();
    const header = this.element('div', 'lounge-header');
    header.append(this.element('strong', '', this.title));
    if (!animating) header.append(this.element('span', '', 'Cash ' + cash(cashCents)));
    this.button(header, 'Exit', () => this.callbacks.onExit());
    this.bar.append(header);
    if (animating) this.message(this.animation(state));
    else this.render(state);
  }

  private element(tag: string, className: string, text = '') {
    const el = this.bar!.ownerDocument.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
  }

  protected message(text: string) {
    const el = this.element('div', 'lounge-note', text);
    el.setAttribute('role', 'status');
    this.bar!.append(el);
  }

  protected row(label = '') {
    const row = this.element('div', 'lounge-row');
    if (label) row.append(this.element('span', '', label));
    this.bar!.append(row);
    return row;
  }

  protected button(row: HTMLElement, label: string, action: () => void, disabled = false) {
    const button = row.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = 'casino-btn casino-btn--emerald';
    button.textContent = label;
    button.disabled = disabled;
    button.onclick = () => { if (!button.disabled) action(); };
    row.append(button);
    return button;
  }

  protected options<T>(label: string, values: readonly T[], selected: T, format: (v: T) => string,
    select: (v: T) => void, disabled = (_v: T) => false) {
    const row = this.row(label);
    const buttons = values.map(value => {
      const button = this.button(row, format(value), () => {
        select(value);
        buttons.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
      }, disabled(value));
      button.setAttribute('aria-pressed', String(selected === value));
      return button;
    });
    return row;
  }

  protected wager(bets: readonly number[], action: string, play: (stake: number) => void) {
    if (!this.stake || this.stake > this.balance) this.stake = bets[0];
    const row = this.options('Bet', bets, this.stake, cash, value => this.stake = value,
      value => value > this.balance);
    this.button(row, action, () => play(this.stake), this.balance < bets[0]).className = 'casino-btn casino-btn--gold';
  }

  protected result(summary: string, payout: number) {
    this.message(summary + ' · Returned $' + (payout / 100).toFixed(2));
    this.button(this.row(), 'Play Again', () => this.callbacks.onReset());
  }
}
