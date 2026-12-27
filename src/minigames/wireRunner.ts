import type { SoundManager } from '../audio/sfx';
import { WIRE_RUNNER_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

export interface WireRunnerState {
  /** Circuit heights every `WIRE_POINT_SPACING_PX`; `points[0]` is point number `firstPoint`. */
  points: number[];
  firstPoint: number;
  /** How far along the circuit the spark is. */
  distance: number;
  sparkY: number;
  /** Seconds until the spark moves; only at the start of the run. */
  intro: number;
  /** Seconds played since the intro. */
  survived: number;
  baseTickets: number;
  gameOver: boolean;
}

/** The circuit's speed and width are set by how many of these the spark has passed. */
export const WIRE_SECTION_PX = 1800;
export const WIRE_POINT_SPACING_PX = 120;
export const WIRE_Y_RANGE = [90, 390] as const;
export const WIRE_MAX_STEP_PX = 90;
export const SPARK_SCREEN_X = 120;
export const SPARK_RADIUS_PX = 5;
export const WIRE_INTRO_SECONDS = 1;
const STEPS_PER_SECOND = 120;
export const WIRE_PHYSICS_STEP_SECONDS = 1 / STEPS_PER_SECOND;
/** The height of the flat lead-in, where the spark starts. */
const LEAD_IN_Y = 240;
/** Far more than the rounding error of a whole run, and far less than any frame. */
const STEP_ROUNDING = 1e-6;
/** How often a surviving player hears a chime. */
const CHIME_SECONDS = 10;

const BOARD_SIZE = 480;
const ACCENT = '#22d3ee';
/** How far past the board the walls are drawn, so that only their inner edges show. */
const OFFSCREEN_PX = 20;
/** The circuit kept on each side of the spark: the drawn board and one point to spare. */
const KEPT_BEHIND_PX = SPARK_SCREEN_X + OFFSCREEN_PX + WIRE_POINT_SPACING_PX;
const KEPT_AHEAD_PX = BOARD_SIZE - SPARK_SCREEN_X + OFFSCREEN_PX + WIRE_POINT_SPACING_PX;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function wireSpeedAt(distance: number): number {
  return Math.min(330, 150 + 20 * (distance / WIRE_SECTION_PX));
}

/** Half the gap between the walls. Past section 9 it narrows slowly, so that no run lasts forever. */
export function wireHalfWidthAt(distance: number): number {
  const n = distance / WIRE_SECTION_PX;
  return n <= 9 ? Math.max(22, 46 - 3 * n) : Math.max(8, 22 - 0.5 * (n - 9));
}

/** Always faster than the steepest stretch of the circuit climbs or falls. */
export function sparkSteerSpeed(distance: number): number {
  return 0.9 * wireSpeedAt(distance) + 60;
}

/** The height of the circuit's centre at distance `s`; flat beyond either end. */
export function circuitYAt(
  { points, firstPoint }: Pick<WireRunnerState, 'points' | 'firstPoint'>,
  s: number,
): number {
  const along = clamp(s / WIRE_POINT_SPACING_PX - firstPoint, 0, points.length - 1);
  const index = Math.min(Math.floor(along), points.length - 2);
  return points[index] + (points[index + 1] - points[index]) * (along - index);
}

export function createWireRunnerState(rng: () => number = Math.random): WireRunnerState {
  const state: WireRunnerState = {
    points: [LEAD_IN_Y, LEAD_IN_Y],
    firstPoint: 0,
    distance: 0,
    sparkY: LEAD_IN_Y,
    intro: WIRE_INTRO_SECONDS,
    survived: 0,
    baseTickets: 0,
    gameOver: false,
  };
  layCircuit(state, rng);
  return state;
}

/** Drops the points well behind the board and adds random ones ahead, with one draw per point. */
function layCircuit(state: WireRunnerState, rng: () => number): void {
  const { points, distance } = state;
  while ((state.firstPoint + 1) * WIRE_POINT_SPACING_PX < distance - KEPT_BEHIND_PX) {
    points.shift();
    state.firstPoint += 1;
  }
  const [minY, maxY] = WIRE_Y_RANGE;
  while ((state.firstPoint + points.length - 1) * WIRE_POINT_SPACING_PX < distance + KEPT_AHEAD_PX) {
    const step = (rng() * 2 - 1) * WIRE_MAX_STEP_PX;
    points.push(clamp(points[points.length - 1] + step, minY, maxY));
  }
}

/** The number of whole physics steps in `seconds`, forgiving a rounding error just short of one. */
function wholeSteps(seconds: number): number {
  return Math.floor(seconds * STEPS_PER_SECOND + STEP_ROUNDING);
}

/** `seconds`, or the exact time of the physics step it is a rounding error away from. */
function snapToStep(seconds: number): number {
  const steps = seconds * STEPS_PER_SECOND;
  const nearest = Math.round(steps);
  return Math.abs(steps - nearest) < STEP_ROUNDING ? nearest / STEPS_PER_SECOND : seconds;
}

/**
 * Advances the intro, then the spark along the circuit. The spark moves only when `survived` passes
 * a whole physics step, so the frame length never changes a run, and a long frame cannot carry the
 * spark through a wall. `steer` -1 is up and 1 is down.
 */
export function stepWireRunner(
  state: WireRunnerState,
  dt: number,
  steer: -1 | 0 | 1,
  rng: () => number = Math.random,
): { touched: boolean } {
  if (!Number.isFinite(dt) || dt <= 0 || state.gameOver) return { touched: false };

  const waited = Math.min(dt, state.intro);
  state.intro -= waited;

  const survived = snapToStep(state.survived + dt - waited);
  const lastStep = wholeSteps(survived);
  for (let step = wholeSteps(state.survived) + 1; step <= lastStep && !state.gameOver; step++) {
    moveSpark(state, steer, rng);
    if (state.gameOver) state.survived = step / STEPS_PER_SECOND;
  }
  if (!state.gameOver) state.survived = survived;
  state.baseTickets = Math.floor(WIRE_RUNNER_CONFIG.ticketsPerSecond * state.survived);
  return { touched: state.gameOver };
}

/** Moves the spark one physics step; touching a wall ends the run. */
function moveSpark(state: WireRunnerState, steer: -1 | 0 | 1, rng: () => number): void {
  const { distance } = state;
  state.distance += wireSpeedAt(distance) * WIRE_PHYSICS_STEP_SECONDS;
  state.sparkY += steer * sparkSteerSpeed(distance) * WIRE_PHYSICS_STEP_SECONDS;
  layCircuit(state, rng);

  const offCentre = Math.abs(state.sparkY - circuitYAt(state, state.distance));
  state.gameOver = offCentre + SPARK_RADIUS_PX > wireHalfWidthAt(state.distance);
}

function isSteerKey(key: string): boolean {
  return key === 'w' || key === 'arrowup' || key === 's' || key === 'arrowdown';
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Wire Runner cabinet.
 */
export class WireRunnerMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: WireRunnerState = createWireRunnerState();

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private readonly heldKeys = new Set<string>();
  private mounted = false;
  private started = false;
  private finished = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    const isSpace = event.key === ' ' || event.code === 'Space';

    if (!this.started) {
      if (isSpace && !event.repeat) {
        event.preventDefault();
        this.started = true;
        this.sound.playRoundStart();
        this.render();
      } else {
        // Held from before the start, it steers as soon as the spark moves.
        this.holdSteerKey(event);
      }
      return;
    }

    if (this.state.gameOver) {
      if (!event.repeat && (isSpace || event.key === 'Enter')) {
        event.preventDefault();
        this.completeNaturally();
      }
      return;
    }

    if (!this.holdSteerKey(event) && isSpace) event.preventDefault();
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.heldKeys.delete(event.key.toLowerCase());
  };

  private readonly handleWindowBlur = (): void => {
    this.heldKeys.clear();
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    this.frame = new ArcadeFrame(container, {
      title: 'WIRE RUNNER // SPARK-10',
      accentColor: ACCENT,
      canvasWidth: BOARD_SIZE,
      canvasHeight: BOARD_SIZE,
      primaryStatLabel: 'TIME',
      initialPrimaryStatValue: '0s',
      footerText: `SPACE TO START  •  W/S OR ARROWS TO STEER  •  +${WIRE_RUNNER_CONFIG.ticketsPerSecond} PER SECOND  •  ONE TOUCH ENDS IT  •  ESC TO FORFEIT`,
      onActionClick: () => {
        this.handleEscape();
      },
    });

    this.mountedView = container.ownerDocument.defaultView;
    this.mountedView?.addEventListener('keydown', this.handleKeyDown);
    this.mountedView?.addEventListener('keyup', this.handleKeyUp);
    this.mountedView?.addEventListener('blur', this.handleWindowBlur);

    this.syncHeader();
    this.render();
  }

  /** True once the player has left the start screen and play began. */
  hasStarted(): boolean {
    return this.started;
  }

  getDisplayCanvas(): HTMLCanvasElement | null {
    return this.frame?.canvas ?? null;
  }

  update(dt: number): void {
    if (!this.mounted || this.finished || !Number.isFinite(dt) || dt <= 0) return;

    const clampedDt = Math.min(dt, 0.25);
    if (this.started && !this.state.gameOver) this.stepPlay(clampedDt);
    this.render();
  }

  handleEscape(): void {
    if (!this.mounted || this.finished) return;
    this.sound.playUiClick();
    if (this.state.gameOver) {
      this.completeNaturally();
    } else {
      this.finishWithResult({ baseTickets: 0, completedNaturally: false });
    }
  }

  forceEnd(): MinigameResult {
    this.finished = true;
    return { baseTickets: this.state.baseTickets, completedNaturally: true };
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.mountedView?.removeEventListener('keydown', this.handleKeyDown);
    this.mountedView?.removeEventListener('keyup', this.handleKeyUp);
    this.mountedView?.removeEventListener('blur', this.handleWindowBlur);
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.heldKeys.clear();
  }

  /** Records a pressed steering key; false for any other key. */
  private holdSteerKey(event: KeyboardEvent): boolean {
    const lower = event.key.toLowerCase();
    if (!isSteerKey(lower)) return false;
    event.preventDefault();
    this.heldKeys.add(lower);
    return true;
  }

  private readSteer(): -1 | 0 | 1 {
    const up = this.heldKeys.has('w') || this.heldKeys.has('arrowup');
    const down = this.heldKeys.has('s') || this.heldKeys.has('arrowdown');
    if (up === down) return 0;
    return up ? -1 : 1;
  }

  private stepPlay(dt: number): void {
    const chimes = Math.floor(this.state.survived / CHIME_SECONDS);
    const { touched } = stepWireRunner(this.state, dt, this.readSteer(), Math.random);

    if (touched) {
      this.sound.playLose();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    } else if (Math.floor(this.state.survived / CHIME_SECONDS) > chimes) {
      this.sound.playCorrect();
    }
    this.syncHeader();
  }

  private completeNaturally(): void {
    this.finishWithResult({ baseTickets: this.state.baseTickets, completedNaturally: true });
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onComplete(result);
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(this.timeText());
    this.frame.setTickets(this.state.baseTickets);
  }

  private timeText(): string {
    return `${Math.floor(this.state.survived)}s`;
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    ctx.fillStyle = '#030d12';
    ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
    this.drawPlay(ctx);

    // CRT scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < BOARD_SIZE; y += 4) {
      ctx.fillRect(0, y, BOARD_SIZE, 1);
    }

    if (!this.started) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        `KEEP THE SPARK OFF THE WALLS\nIT GETS FASTER AND TIGHTER  •  +${WIRE_RUNNER_CONFIG.ticketsPerSecond} PER SECOND`,
      );
    } else if (this.state.gameOver) {
      frame.drawGameOverBanner(
        'SHORT CIRCUIT',
        `SURVIVED: ${this.timeText()}  •  +${this.state.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }

  /**
   * The circuit, scrolled to the spark. Both are drawn as far past the last physics step as the
   * clock is, so that the picture moves evenly whatever the frame rate.
   */
  private drawPlay(ctx: CanvasRenderingContext2D): void {
    const { distance, sparkY, survived } = this.state;
    const sinceStep = Math.max(0, survived - wholeSteps(survived) * WIRE_PHYSICS_STEP_SECONDS);
    const shownDistance = distance + wireSpeedAt(distance) * sinceStep;
    ctx.lineJoin = 'round';
    this.drawWall(ctx, -1, shownDistance);
    this.drawWall(ctx, 1, shownDistance);
    this.drawSpark(ctx, sparkY + this.readSteer() * sparkSteerSpeed(distance) * sinceStep);
  }

  /**
   * Fills from one wall (`side` -1 is the top, 1 the bottom) out past the board's edge. The half
   * width only changes its slope at circuit points, so straight lines between them are exact.
   */
  private drawWall(ctx: CanvasRenderingContext2D, side: -1 | 1, distance: number): void {
    const { points, firstPoint } = this.state;
    const scroll = distance - SPARK_SCREEN_X;
    const right = BOARD_SIZE + OFFSCREEN_PX;
    const edgeY = side < 0 ? -OFFSCREEN_PX : right;
    const wallY = (s: number): number =>
      circuitYAt(this.state, s) + side * wireHalfWidthAt(Math.max(0, s));

    ctx.beginPath();
    ctx.moveTo(-OFFSCREEN_PX, edgeY);
    ctx.lineTo(-OFFSCREEN_PX, wallY(scroll - OFFSCREEN_PX));
    for (let i = 0; i < points.length; i++) {
      const s = (firstPoint + i) * WIRE_POINT_SPACING_PX;
      const x = s - scroll;
      if (x > -OFFSCREEN_PX && x < right) ctx.lineTo(x, wallY(s));
    }
    ctx.lineTo(right, wallY(scroll + right));
    ctx.lineTo(right, edgeY);
    ctx.closePath();

    ctx.fillStyle = '#0a2a35';
    ctx.fill();
    // A wide faint stroke under a thin bright one glows
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ACCENT;
    ctx.stroke();
  }

  private drawSpark(ctx: CanvasRenderingContext2D, y: number): void {
    const isTouched = this.state.gameOver;
    ctx.beginPath();
    ctx.arc(SPARK_SCREEN_X, y, SPARK_RADIUS_PX * (isTouched ? 4 : 2), 0, Math.PI * 2);
    ctx.fillStyle = isTouched ? 'rgba(248, 113, 113, 0.5)' : 'rgba(250, 204, 21, 0.3)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(SPARK_SCREEN_X, y, SPARK_RADIUS_PX, 0, Math.PI * 2);
    ctx.fillStyle = isTouched ? '#f87171' : '#facc15';
    ctx.fill();
  }
}
