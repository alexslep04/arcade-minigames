/**
 * Which run is being played, and how the player gets from one to another: Home, Pause, the report,
 * saving and loading. main.ts hands it the game's parts; it decides when they are used, and asks
 * before play or saved days are lost. Loading puts a saved state back as it was: it dispatches nothing.
 */
import type { RunSaves, SaveConsent, SaveQuestion } from './runSaves';
import { makeCheckpoint, restoreRun } from './sim/runCheckpoint';
import type { GameState } from './sim/types';
import type { ConfirmDialog, Question } from './ui/confirmDialog';
import type { HomeScreen } from './ui/homeScreen';
import type { SaveView } from './ui/saveControl';
import {
  loadFailureText, lossQuestionText, saveBlocked, SAVE_CANCELLED_TEXT, savedText, saveFailureText, saveQuestionText,
} from './ui/saveTexts';

/** `play`: the floor and every window on it. */
export type SessionScreen = 'home' | 'play' | 'report' | 'pause' | 'ending';
/** What Pause was opened over. */
export type PausedScreen = 'play' | 'report';

export interface RunSessionParts {
  saves: Pick<RunSaves, 'newRunId' | 'list' | 'load' | 'save'>;
  home: Pick<HomeScreen, 'close' | 'handleEscape' | 'showLoadProblem'>;
  question: Pick<ConfirmDialog, 'ask' | 'isOpen' | 'handleEscape'>;
  getState(): GameState;
  screen(): SessionScreen;
  dispatch(action: { type: 'START_RUN' } | { type: 'NEXT_SHIFT' }): void;
  /** The state of another run, as it was saved. */
  replaceState(state: GameState): void;
  /** Stops and closes all that the run being played has going, its windows, sounds and messages included. */
  closeRun(): void;
  /** The state is another run's: the building and everybody in it follow. */
  showRun(): void;
  /** The same for the next shift of the same run. */
  showNextDay(): void;
  /** Puts the player on the floor, at the start, and takes the pointer. Only ever called inside a press. */
  play(): void;
  /** The report or the notice of a run read back. Takes no pointer. */
  openReport(): void;
  openHome(): void;
  openPause(): void;
  closePause(over: PausedScreen): void;
  /** Pause is waiting for a key to bind. */
  isRebinding(): boolean;
  showSave(view: SaveView): void;
}

export class RunSession {
  /** Empty until the first run begins. */
  private runId = '';
  /** The state as last saved or loaded, or as the run began: while it is still that, leaving loses nothing. */
  private safeState: GameState | null = null;
  private savedOnce = false;
  private pausedOver: PausedScreen = 'play';
  /** Counts the runs, Home's included: what an old one still has coming is dropped. */
  private run = 0;

  constructor(private readonly parts: RunSessionParts) {}

  /** `act` for as long as the run of this moment is played. For timers, and for games that end by themselves. */
  whileThisRun<A extends unknown[]>(act: (...args: A) => void): (...args: A) => void {
    const { run } = this;
    return (...args) => {
      if (this.run === run) act(...args);
    };
  }

  /** From Home: the fresh run that is already behind it. */
  newGame(): void {
    const { parts } = this;
    if (parts.screen() !== 'home') return;
    this.begin(parts.saves.newRunId(), false);
    parts.home.close();
    parts.play();
  }

  /** From Home's picker. A failure stays there. */
  loadDay(day: number): void {
    const { parts } = this;
    if (parts.screen() !== 'home') return;
    const result = parts.saves.load(day);
    if (result.status === 'failed') {
      parts.home.showLoadProblem(loadFailureText(result.reason, day));
      return;
    }
    parts.replaceState(restoreRun(result.checkpoint));
    parts.showRun();
    this.begin(result.runId, true);
    parts.home.close();
    if (result.checkpoint.phase === 'report') {
      this.refreshSave();
      parts.openReport();
    } else {
      parts.play();
    }
  }

  /** The report's own way on; the only thing that advances the day. */
  continueDay(): void {
    const { parts } = this;
    if (parts.screen() !== 'report' || parts.getState().phase !== 'report') return;
    parts.dispatch({ type: 'NEXT_SHIFT' });
    parts.showNextDay();
    parts.play();
  }

  /** From Pause, the report or an ending, which has closed by then: `onCancel` brings that back. */
  restart(onCancel?: () => void): void {
    const { parts } = this;
    if (!this.canLeave()) return;
    this.askBeforeLoss('restart', () => {
      this.freshRun();
      this.begin(parts.saves.newRunId(), false);
      parts.play();
    }, onCancel);
  }

  returnHome(): void {
    if (!this.canLeave()) return;
    this.askBeforeLoss('home', () => {
      this.freshRun();
      this.parts.openHome();
    });
  }

  /** From the floor, or over the report. */
  pause(): void {
    const { parts } = this;
    const screen = parts.screen();
    if (screen !== 'play' && screen !== 'report') return;
    this.pausedOver = screen;
    this.refreshSave();
    parts.openPause();
  }

  resume(): void {
    if (this.parts.screen() === 'pause') this.parts.closePause(this.pausedOver);
  }

  /** Save Run, in Pause and on the report alike. */
  save(): void {
    const screen = this.parts.screen();
    if (screen !== 'pause' && screen !== 'report') return;
    if (saveBlocked(this.parts.getState()) !== null) this.refreshSave();
    else this.trySave();
  }

  /** What Save Run looks like with the state now, and nothing said of an earlier press. Call as the report opens. */
  refreshSave(): void {
    this.showSave(null);
  }

  /** True if Escape was for a question, Home, Pause or the report. */
  handleEscape(): boolean {
    const { question, home, screen, isRebinding } = this.parts;
    if (question.isOpen()) {
      question.handleEscape();
      return true;
    }
    switch (screen()) {
      case 'home': home.handleEscape(); return true;
      case 'pause':
        if (!isRebinding()) this.resume();
        return true;
      case 'report': this.pause(); return true;
      default: return false;
    }
  }

  private begin(runId: string, saved: boolean): void {
    this.run++;
    this.runId = runId;
    this.savedOnce = saved;
    this.safeState = this.parts.getState();
  }

  /** Ends the run being played, and has a new one ready. */
  private freshRun(): void {
    const { parts } = this;
    this.run++;
    parts.closeRun();
    parts.dispatch({ type: 'START_RUN' });
    parts.showRun();
  }

  private canLeave(): boolean {
    const screen = this.parts.screen();
    return (screen === 'pause' || screen === 'report' || screen === 'ending') && !this.parts.question.isOpen();
  }

  private askBeforeLoss(leaving: 'restart' | 'home', leave: () => void, onCancel?: () => void): void {
    const { question, getState, saves } = this.parts;
    const state = getState();
    // A fired run is over: nobody could play on from it.
    if (state.phase === 'fired' || state === this.safeState) {
      leave();
      return;
    }
    const list = saves.list();
    question.ask({
      ...lossQuestionText(leaving, {
        inShift: state.phase === 'shift',
        savedOnce: this.savedOnce,
        daysKept: list.status === 'listed' && list.days.length > 0,
      }),
      onYes: leave,
      onNo: onCancel,
    });
  }

  private trySave(consent?: SaveConsent): void {
    const { saves, question, getState } = this.parts;
    const state = getState();
    const result = saves.save(makeCheckpoint(state), { runId: this.runId, consent });
    switch (result.status) {
      case 'saved':
        this.safeState = state;
        this.savedOnce = true;
        this.showSave({ text: savedText(result.saved.day), ok: true });
        break;
      case 'confirm':
        this.showSave(null);
        question.ask(this.costQuestion(result.question, state.shift, result.consent));
        break;
      case 'failed':
        this.showSave({ text: saveFailureText(result.reason, state.shift), ok: false });
        break;
    }
  }

  private costQuestion(cost: SaveQuestion, day: number, consent: SaveConsent): Question {
    const list = this.parts.saves.list();
    const listed = list.status === 'listed' ? list.days.map((saved) => saved.day) : [];
    return {
      ...saveQuestionText(cost, day, listed),
      // It may ask again: the saves can have changed meanwhile.
      onYes: () => this.trySave(consent),
      onNo: () => this.showSave({ text: SAVE_CANCELLED_TEXT, ok: false }),
    };
  }

  private showSave(notice: SaveView['notice']): void {
    this.parts.showSave({ blocked: saveBlocked(this.parts.getState()), notice });
  }
}
