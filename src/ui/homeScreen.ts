import type { ListResult, SavedDay } from '../runSaves';
import { dialogButton, ignoreHeldKeys } from './dialogButtons';
import { DAMAGED_DAY_DETAILS, loadingUnavailable, savedDayDetails } from './saveTexts';

export interface HomeScreenCallbacks {
  onNewGame(): void;
  /** When the day cannot be loaded, call `showLoadProblem`: the picker stays. */
  onLoadDay(day: number): void;
}

/** The title: New Game, or Load Saved Game with its picker of saved days. Nothing of a run is behind it. */
export class HomeScreen {
  private overlay: HTMLElement | null = null;
  private body: HTMLElement | null = null;
  private controls: HTMLElement | null = null;
  private callbacks: HomeScreenCallbacks | null = null;
  private view: 'menu' | 'picker' = 'menu';
  private isReady = false;

  constructor(private readonly saves: { list(): ListResult }) {}

  /** Open at once, with both buttons off until `ready`. */
  mount(container: HTMLElement, controlsText: string, callbacks: HomeScreenCallbacks): void {
    this.callbacks = callbacks;
    const doc = container.ownerDocument;
    const text = (tag: 'div' | 'h1' | 'p', className: string, content: string) => {
      const node = doc.createElement(tag);
      node.className = className;
      node.textContent = content;
      return node;
    };
    const overlay = doc.createElement('div');
    overlay.className = 'title-overlay';
    const card = doc.createElement('div');
    card.className = 'title-card';
    ignoreHeldKeys(card);
    const body = doc.createElement('div');
    body.className = 'title-body';
    const controls = text('p', 'title-controls', controlsText);
    card.append(
      text('div', 'title-kicker', 'PAY TO WORK CORP. · EMPLOYEE TERMINAL'),
      text('h1', 'title-heading', 'PAY TO WORK'),
      text('p', 'title-subtitle', "World's Most Underpaid Arcade Employee"),
      body,
      controls,
    );
    overlay.append(card);
    container.append(overlay);
    this.overlay = overlay;
    this.body = body;
    this.controls = controls;
    this.showMenu('new');
  }

  /** The arcade has loaded. */
  ready(): void {
    this.isReady = true;
    if (this.isOpen() && this.view === 'menu') this.showMenu('new');
  }

  open(): void {
    this.overlay?.classList.remove('is-hidden');
    this.showMenu('new');
  }

  close(): void {
    this.overlay?.classList.add('is-hidden');
  }

  isOpen(): boolean {
    return this.overlay !== null && !this.overlay.classList.contains('is-hidden');
  }

  setControls(text: string): void {
    if (this.controls) this.controls.textContent = text;
  }

  /** Back from the picker; on the first page Escape does nothing. */
  handleEscape(): void {
    if (this.isOpen() && this.view === 'picker') this.showMenu('load');
  }

  /** The day picked could not be loaded: the list as it is now, and why. */
  showLoadProblem(text: string): void {
    this.showPicker(text);
  }

  private showMenu(focus: 'new' | 'load'): void {
    if (!this.body) return;
    this.view = 'menu';
    const doc = this.body.ownerDocument;
    const problem = this.isReady ? loadingUnavailable(this.saves.list()) : null;
    const newGame = dialogButton(doc, this.isReady ? 'New Game' : 'Loading Arcade...', 'ptw-btn--primary title-start-btn',
      () => this.callbacks?.onNewGame());
    newGame.disabled = !this.isReady;
    const load = dialogButton(doc, 'Load Saved Game', 'ptw-btn--secondary title-load-btn', () => this.showPicker());
    load.disabled = !this.isReady || problem !== null;
    const note = doc.createElement('p');
    note.className = 'save-note title-note';
    note.textContent = problem ?? '';
    this.body.replaceChildren(newGame, load, note);
    if (this.isReady) (focus === 'load' && !load.disabled ? load : newGame).focus({ preventScroll: true });
  }

  private showPicker(problem = ''): void {
    if (!this.body) return;
    this.view = 'picker';
    const doc = this.body.ownerDocument;
    const result = this.saves.list();
    const heading = doc.createElement('h2');
    heading.className = 'title-picker-heading';
    heading.textContent = 'Load Saved Game';

    const list = doc.createElement('ul');
    list.className = 'title-days';
    const buttons: HTMLButtonElement[] = [];
    for (const saved of result.status === 'listed' ? result.days : []) {
      const row = doc.createElement('li');
      const button = this.dayButton(doc, saved);
      if (saved.readable) buttons.push(button);
      row.append(button);
      list.append(row);
    }

    const note = doc.createElement('p');
    note.className = 'save-note save-note--failed';
    note.setAttribute('role', 'alert');
    note.textContent = problem || (loadingUnavailable(result) ?? '');
    const back = dialogButton(doc, 'Back', 'ptw-btn--secondary', () => this.showMenu('load'));
    this.body.replaceChildren(heading, list, note, back);
    (problem ? back : buttons[0] ?? back).focus({ preventScroll: true });
  }

  private dayButton(doc: Document, saved: SavedDay): HTMLButtonElement {
    const button = dialogButton(doc, '', 'ptw-btn--secondary title-day', () => this.callbacks?.onLoadDay(saved.day));
    button.disabled = !saved.readable;
    const line = (className: string, text: string) => {
      const span = doc.createElement('span');
      span.className = className;
      span.textContent = text;
      return span;
    };
    button.append(
      line('title-day-name', `Day ${saved.day}`),
      line('title-day-details', saved.readable ? savedDayDetails(saved) : DAMAGED_DAY_DETAILS),
    );
    return button;
  }
}
