import type { SoundManager } from '../audio/sfx';
import { WIRE_RUNNER_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import { drawScorePopup, stepScorePopup, type ScorePopup } from './scorePopup';
import type { ArcadeMinigame, MinigameResult } from './types';

export interface WireLevel {
  level: number;
  /** The height of the circuit's centre every `WIRE_POINT_SPACING_PX` along the level. */
  points: number[];
  speed: number;
  halfWidth: number;
}

export interface WireRunnerState {
  level: WireLevel;
  /** How far along the level the spark is. */
  distance: number;
  sparkY: number;
  /** Seconds until the level starts to move; 0 while it does. */
  intro: number;
  levelsCleared: number;
  baseTickets: number;
  gameOver: boolean;
  result: 'touched' | 'all_clear' | null;
}

export interface WireRunnerStepResult {
  touched: boolean;
  cleared: boolean;
  finished: 'touched' | 'all_clear' | null;
}

export const WIRE_LEVEL_LENGTH_PX = 1800;
export const WIRE_POINT_SPACING_PX = 120;
export const WIRE_Y_RANGE = [90, 390] as const;
export const WIRE_MAX_STEP_PX = 90;
export const SPARK_SCREEN_X = 120;
export const SPARK_RADIUS_PX = 5;
export const WIRE_INTRO_SECONDS = 1;
export const WIRE_PHYSICS_STEP_SECONDS = 1 / 120;
/** The height of the flat lead-in, where the spark starts each level. */
const LEAD_IN_Y = 240;

const BOARD_SIZE = 480;
const ACCENT = '#22d3ee';
/** How far past the board the walls are drawn, so that only their inner edges show. */
const OFFSCREEN_PX = 20;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function wireSpeed(level: number): number {
  return Math.min(330, 150 + 20 * (level - 1));
}

export function wireHalfWidth(level: number): number {
  return Math.max(22, 46 - 3 * (level - 1));
}

/** Always faster than the steepest stretch of the level's circuit climbs or falls. */
export function sparkSteerSpeed(level: number): number {
  return 0.9 * wireSpeed(level) + 60;
}

/** A random circuit after a flat lead-in, with one draw per point. */
export function createWireLevel(level: number, rng: () => number): WireLevel {
  const points = [LEAD_IN_Y, LEAD_IN_Y];
  const [minY, maxY] = WIRE_Y_RANGE;
  while (points.length <= WIRE_LEVEL_LENGTH_PX / WIRE_POINT_SPACING_PX) {
    const step = (rng() * 2 - 1) * WIRE_MAX_STEP_PX;
    points.push(clamp(points[points.length - 1] + step, minY, maxY));
  }
  return { level, points, speed: wireSpeed(level), halfWidth: wireHalfWidth(level) };
}

/** The height of the circuit's centre at distance `s`; flat beyond either end. */
export function circuitYAt({ points }: WireLevel, s: number): number {
  const along = clamp(s / WIRE_POINT_SPACING_PX, 0, points.length - 1);
  const index = Math.min(Math.floor(along), points.length - 2);
  return points[index] + (points[index + 1] - points[index]) * (along - index);
}

export function createWireRunnerState(rng: () => number = Math.random): WireRunnerState {
  return {
    level: createWireLevel(1, rng),
    distance: 0,
    sparkY: LEAD_IN_Y,
    intro: WIRE_INTRO_SECONDS,
    levelsCleared: 0,
    baseTickets: 0,
    gameOver: false,
    result: null,
  };
}

/**
 * Advances the level's intro, then the spark along the circuit, in steps short enough that a long
 * frame cannot carry the spark through a wall. `steer` -1 is up and 1 is down.
 */
export function stepWireRunner(
  state: WireRunnerState,
  dt: number,
  steer: -1 | 0 | 1,
  rng: () => number = Math.random,
): WireRunnerStepResult {
  const step: WireRunnerStepResult = { touched: false, cleared: false, finished: null };
  if (!Number.isFinite(dt) || dt <= 0) return step;

  let remaining = dt;
  while (remaining > 0 && !state.gameOver) {
    if (state.intro > 0) {
      const waited = Math.min(remaining, state.intro);
      state.intro -= waited;
      remaining -= waited;
    } else {
      remaining -= moveSpark(
        state,
        Math.min(remaining, WIRE_PHYSICS_STEP_SECONDS),
        steer,
        rng,
        step,
      );
    }
  }
  return step;
}

/** Moves the spark for `maxSeconds`, or only to the end of the level; returns the seconds used. */
function moveSpark(
  state: WireRunnerState,
  maxSeconds: number,
  steer: -1 | 0 | 1,
  rng: () => number,
  step: WireRunnerStepResult,
): number {
  const { level } = state;
  const toEnd = (WIRE_LEVEL_LENGTH_PX - state.distance) / level.speed;
  const dt = Math.min(maxSeconds, toEnd);
  // A slice that reaches the end lands exactly on it, so rounding never leaves a sliver to repeat.
  state.distance =
    dt === toEnd
      ? WIRE_LEVEL_LENGTH_PX
      : Math.min(WIRE_LEVEL_LENGTH_PX, state.distance + level.speed * dt);
  state.sparkY = clamp(
    state.sparkY + steer * sparkSteerSpeed(level.level) * dt,
    SPARK_RADIUS_PX,
    BOARD_SIZE - SPARK_RADIUS_PX,
  );

  const offCentre = Math.abs(state.sparkY - circuitYAt(level, state.distance));
  if (offCentre + SPARK_RADIUS_PX > level.halfWidth) {
    step.touched = true;
    finish(state, 'touched', step);
  } else if (state.distance >= WIRE_LEVEL_LENGTH_PX) {
    clearLevel(state, rng, step);
  }
  return dt;
}

function clearLevel(
  state: WireRunnerState,
  rng: () => number,
  step: WireRunnerStepResult,
): void {
  step.cleared = true;
  state.levelsCleared += 1;
  state.baseTickets += WIRE_RUNNER_CONFIG.ticketsPerLevel;
  if (state.levelsCleared >= WIRE_RUNNER_CONFIG.maxLevels) {
    finish(state, 'all_clear', step);
    return;
  }
  state.level = createWireLevel(state.level.level + 1, rng);
  state.distance = 0;
  state.sparkY = LEAD_IN_Y;
  state.intro = WIRE_INTRO_SECONDS;
}

function finish(
  state: WireRunnerState,
  result: 'touched' | 'all_clear',
  step: WireRunnerStepResult,
): void {
  state.gameOver = true;
  state.result = result;
  step.finished = result;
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

  private popup: ScorePopup | null = null;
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

    const { ticketsPerLevel, maxLevels } = WIRE_RUNNER_CONFIG;
    this.frame = new ArcadeFrame(container, {
      title: 'WIRE RUNNER // SPARK-10',
      accentColor: ACCENT,
      canvasWidth: BOARD_SIZE,
      canvasHeight: BOARD_SIZE,
      primaryStatLabel: 'LEVEL',
      initialPrimaryStatValue: `1/${maxLevels}`,
      footerText: `SPACE TO START  •  W/S OR ARROWS TO STEER  •  +${ticketsPerLevel} PER LEVEL  •  ONE TOUCH ENDS IT  •  ESC TO FORFEIT`,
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
    this.popup = stepScorePopup(this.popup, clampedDt);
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
    this.popup = null;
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
    const step = stepWireRunner(this.state, dt, this.readSteer(), Math.random);

    if (step.cleared) {
      this.popup = {
        x: SPARK_SCREEN_X,
        y: this.state.sparkY - 18,
        text: `+${WIRE_RUNNER_CONFIG.ticketsPerLevel}`,
        color: '#fde047',
        ttl: 0.9,
      };
    }

    if (step.finished) {
      // The end sound replaces the last level's clear.
      if (step.finished === 'all_clear') this.sound.playWin();
      else this.sound.playLose();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    } else if (step.cleared) {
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
    const { level, distance, baseTickets } = this.state;
    this.frame.setPrimaryStat(`${level.level}/${WIRE_RUNNER_CONFIG.maxLevels}`);
    this.frame.setTickets(baseTickets);
    this.frame.setHint(`CIRCUIT ${Math.floor((100 * distance) / WIRE_LEVEL_LENGTH_PX)}%`);
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    ctx.fillStyle = '#030d12';
    ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
    this.drawCircuit(ctx);
    this.drawSpark(ctx);
    if (this.started && !this.state.gameOver && this.state.intro > 0) this.drawLevelCard(ctx);
    drawScorePopup(ctx, this.popup);

    // CRT scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < BOARD_SIZE; y += 4) {
      ctx.fillRect(0, y, BOARD_SIZE, 1);
    }

    if (!this.started) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        `KEEP THE SPARK OFF THE WALLS\nEACH LEVEL IS FASTER  •  +${WIRE_RUNNER_CONFIG.ticketsPerLevel} PER LEVEL`,
      );
    } else if (this.state.gameOver) {
      const { result, levelsCleared, baseTickets } = this.state;
      frame.drawGameOverBanner(
        result === 'all_clear' ? 'ALL CIRCUITS CLEAR' : 'SHORT CIRCUIT',
        `LEVELS: ${levelsCleared}  •  +${baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }

  /** The two walls, scrolled so that the level's `distance` is at the spark. */
  private drawCircuit(ctx: CanvasRenderingContext2D): void {
    const { halfWidth } = this.state.level;
    ctx.lineJoin = 'round';
    this.drawWall(ctx, -halfWidth, -OFFSCREEN_PX);
    this.drawWall(ctx, halfWidth, BOARD_SIZE + OFFSCREEN_PX);
  }

  /** Fills from the wall `offset` px off the circuit's centre out to `edgeY`, past the board. */
  private drawWall(ctx: CanvasRenderingContext2D, offset: number, edgeY: number): void {
    const { level, distance } = this.state;
    const scroll = distance - SPARK_SCREEN_X;
    const right = BOARD_SIZE + OFFSCREEN_PX;

    ctx.beginPath();
    ctx.moveTo(-OFFSCREEN_PX, edgeY);
    ctx.lineTo(-OFFSCREEN_PX, circuitYAt(level, scroll - OFFSCREEN_PX) + offset);
    for (let i = 0; i < level.points.length; i++) {
      const x = i * WIRE_POINT_SPACING_PX - scroll;
      if (x > -OFFSCREEN_PX && x < right) ctx.lineTo(x, level.points[i] + offset);
    }
    ctx.lineTo(right, circuitYAt(level, scroll + right) + offset);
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

  private drawSpark(ctx: CanvasRenderingContext2D): void {
    const { sparkY, result } = this.state;
    const isTouched = result === 'touched';
    ctx.beginPath();
    ctx.arc(SPARK_SCREEN_X, sparkY, SPARK_RADIUS_PX * (isTouched ? 4 : 2), 0, Math.PI * 2);
    ctx.fillStyle = isTouched ? 'rgba(248, 113, 113, 0.5)' : 'rgba(250, 204, 21, 0.3)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(SPARK_SCREEN_X, sparkY, SPARK_RADIUS_PX, 0, Math.PI * 2);
    ctx.fillStyle = isTouched ? '#f87171' : '#facc15';
    ctx.fill();
  }

  /** At the top of the board, clear of the lead-in, so the circuit ahead can be read. */
  private drawLevelCard(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.fillStyle = 'rgba(3, 8, 16, 0.8)';
    ctx.fillRect(BOARD_SIZE / 2 - 80, 12, 160, 40);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2;
    ctx.strokeRect(BOARD_SIZE / 2 - 80, 12, 160, 40);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 22px "Courier New", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`LEVEL ${this.state.level.level}`, BOARD_SIZE / 2, 32);
    ctx.restore();
  }
}
