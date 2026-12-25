import type { SoundManager } from '../audio/sfx';
import { HOOP_SHOT_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import { drawPowerMeter, triangleWave } from './powerMeter';
import type { ArcadeMinigame, MinigameResult } from './types';

export interface HoopShotState {
  timeRemaining: number;
  meterTime: number;
  /** Where the ball in the air comes down at rim height, and how long it has flown. */
  ball: { landingX: number; elapsed: number } | null;
  baskets: number;
  streak: number;
  /** Seconds since the hoop began to slide; null while it stands still. */
  slideTime: number | null;
  baseTickets: number;
  gameOver: boolean;
}

export interface HoopShotStepResult {
  result: 'basket' | 'miss' | null;
  bonus: number;
  slideStarted: boolean;
  finished: boolean;
}

interface ShotPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  ttl: number;
}

export const HOOP_POWER_PERIOD_SECONDS = 1.4;
export const HOOP_FLIGHT_SECONDS = 0.9;
export const RIM_TOLERANCE_PX = 16;
const LANDING_BASE_X = 220;
const LANDING_RANGE_PX = 200;
const HOOP_HOME_X = 360;
const SLIDE_RANGE_PX = 60;
const SLIDE_PERIOD_SECONDS = 3;

const BOARD_SIZE = 480;
const FLOOR_Y = 420;
const SHOOTER_X = 60;
const HAND_X = 76;
const HAND_Y = 326;
const RIM_Y = 200;
const RIM_HALF_WIDTH = 22;
const ARC_HEIGHT_PX = 150;
const BALL_RADIUS = 11;
const ACCENT = '#fb923c';
const WHITE = '#f8fafc';

export function createHoopShotState(): HoopShotState {
  return {
    timeRemaining: HOOP_SHOT_CONFIG.durationSeconds,
    meterTime: 0,
    ball: null,
    baskets: 0,
    streak: 0,
    slideTime: null,
    baseTickets: 0,
    gameOver: false,
  };
}

export function hoopPower(meterTime: number): number {
  return triangleWave(meterTime, HOOP_POWER_PERIOD_SECONDS);
}

/** The centre of the hoop, which slides from side to side once `slideTime` runs. */
export function hoopX(slideTime: number | null): number {
  if (slideTime === null) return HOOP_HOME_X;
  return HOOP_HOME_X + SLIDE_RANGE_PX * Math.sin((2 * Math.PI * slideTime) / SLIDE_PERIOD_SECONDS);
}

/** Shoots at the current power. False with a ball in the air, no time left or the game over. */
export function shootHoop(state: HoopShotState): boolean {
  if (state.ball || state.timeRemaining <= 0 || state.gameOver) return false;
  state.ball = {
    landingX: LANDING_BASE_X + LANDING_RANGE_PX * hoopPower(state.meterTime),
    elapsed: 0,
  };
  return true;
}

/**
 * Advances the clock, the sliding hoop, and the ball in the air or else the power meter.
 * A ball in the air at the buzzer lands, and counts, before the game finishes.
 */
export function stepHoopShot(state: HoopShotState, dt: number): HoopShotStepResult {
  const step: HoopShotStepResult = { result: null, bonus: 0, slideStarted: false, finished: false };
  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) return step;

  state.timeRemaining = Math.max(0, state.timeRemaining - dt);
  if (state.slideTime !== null) state.slideTime += dt;

  const ball = state.ball;
  if (!ball) {
    state.meterTime += dt;
  } else {
    ball.elapsed += dt;
    if (ball.elapsed >= HOOP_FLIGHT_SECONDS) {
      // The hoop is judged where it was when the ball arrived, not at the end of the frame.
      const sinceArrival = ball.elapsed - HOOP_FLIGHT_SECONDS;
      const rimX = hoopX(state.slideTime === null ? null : state.slideTime - sinceArrival);
      state.ball = null;
      state.meterTime = 0;
      if (Math.abs(ball.landingX - rimX) <= RIM_TOLERANCE_PX) scoreBasket(state, step);
      else {
        step.result = 'miss';
        state.streak = 0;
      }
    }
  }

  step.finished = state.timeRemaining <= 0 && !state.ball;
  state.gameOver = step.finished;
  return step;
}

function scoreBasket(state: HoopShotState, step: HoopShotStepResult): void {
  const { ticketsPerBasket, streakLength, streakBonus, slideAfterBaskets } = HOOP_SHOT_CONFIG;
  step.result = 'basket';
  state.baskets += 1;
  state.streak += 1;
  if (state.streak % streakLength === 0) step.bonus = streakBonus;
  state.baseTickets += ticketsPerBasket + step.bonus;
  if (state.baskets === slideAfterBaskets) {
    state.slideTime = 0;
    step.slideStarted = true;
  }
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Hoop Shot cabinet.
 */
export class HoopShotMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: HoopShotState = createHoopShotState();

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private popup: ShotPopup | null = null;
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

    if (isSpace) {
      event.preventDefault();
      if (!event.repeat && shootHoop(this.state)) this.render();
    }
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const { durationSeconds, ticketsPerBasket, streakBonus, streakLength } = HOOP_SHOT_CONFIG;
    this.frame = new ArcadeFrame(container, {
      title: 'HOOP SHOT // COURT-45',
      accentColor: ACCENT,
      canvasWidth: BOARD_SIZE,
      canvasHeight: BOARD_SIZE,
      primaryStatLabel: 'TIME',
      initialPrimaryStatValue: String(durationSeconds),
      footerText: `SPACE TO START & SHOOT  •  +${ticketsPerBasket} PER BASKET  •  +${streakBonus} EVERY ${streakLength} IN A ROW  •  ESC TO FORFEIT`,
      onActionClick: () => {
        this.handleEscape();
      },
    });

    this.mountedView = container.ownerDocument.defaultView;
    this.mountedView?.addEventListener('keydown', this.handleKeyDown);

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
    if (this.popup) {
      this.popup.y -= 30 * clampedDt;
      this.popup.ttl -= clampedDt;
      if (this.popup.ttl <= 0) this.popup = null;
    }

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
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.popup = null;
  }

  private stepPlay(dt: number): void {
    const ball = this.state.ball;
    const step = stepHoopShot(this.state, dt);

    if (ball && step.result) {
      const tickets = HOOP_SHOT_CONFIG.ticketsPerBasket + step.bonus;
      this.popup = {
        x: ball.landingX,
        y: RIM_Y - 34,
        text: step.result === 'basket' ? `+${tickets}` : 'MISS',
        color: step.result === 'miss' ? '#f87171' : step.bonus > 0 ? '#fde047' : '#fed7aa',
        ttl: 0.9,
      };
    }

    if (step.result === 'basket') {
      if (step.bonus > 0) this.sound.playBullseye();
      else this.sound.playPoint();
      if (step.slideStarted) this.sound.playPowerUp();
    } else if (step.result === 'miss' && !step.finished) {
      // The end sound replaces the last ball's miss.
      this.sound.playMiss();
    }

    if (step.finished) {
      this.sound.playWin();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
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
    const { timeRemaining, baseTickets, streak, baskets, slideTime } = this.state;
    this.frame.setPrimaryStat(String(Math.ceil(timeRemaining)));
    this.frame.setTickets(baseTickets);
    this.frame.setHint(
      `STREAK ${streak}  •  BASKETS ${baskets}${slideTime === null ? '' : '  •  HOOP MOVING'}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    ctx.fillStyle = '#140a05';
    ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
    ctx.fillStyle = '#5b3013';
    ctx.fillRect(0, FLOOR_Y, BOARD_SIZE, BOARD_SIZE - FLOOR_Y);
    ctx.fillStyle = ACCENT;
    ctx.fillRect(0, FLOOR_Y, BOARD_SIZE, 3);

    drawPowerMeter(ctx, hoopPower(this.state.meterTime), {
      x: 16,
      y: 60,
      width: 18,
      height: 200,
      backColor: '#2a1306',
      fillColor: ACCENT,
      frameColor: WHITE,
      labelColor: '#fed7aa',
    });
    this.drawShooter(ctx);
    const rimX = hoopX(this.state.slideTime);
    this.drawBackboard(ctx, rimX);
    this.drawBall(ctx);
    this.drawRim(ctx, rimX);

    if (this.popup) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.popup.ttl * 1.5);
      ctx.fillStyle = this.popup.color;
      ctx.font = 'bold 20px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.popup.text, this.popup.x, this.popup.y);
      ctx.restore();
    }

    // CRT scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < BOARD_SIZE; y += 4) {
      ctx.fillRect(0, y, BOARD_SIZE, 1);
    }

    if (!this.started) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        `SPACE STOPS THE POWER METER\n${HOOP_SHOT_CONFIG.durationSeconds} SECONDS  •  THE HOOP MOVES AFTER ${HOOP_SHOT_CONFIG.slideAfterBaskets} BASKETS`,
      );
    } else if (this.state.gameOver) {
      const { baskets, baseTickets } = this.state;
      frame.drawGameOverBanner(
        'TIME!',
        `BASKETS: ${baskets}  •  +${baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }

  private drawShooter(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 6;
    ctx.beginPath();
    // Legs, body, then the arm up to the ball
    ctx.moveTo(SHOOTER_X - 12, FLOOR_Y);
    ctx.lineTo(SHOOTER_X, 384);
    ctx.lineTo(SHOOTER_X + 12, FLOOR_Y);
    ctx.moveTo(SHOOTER_X, 384);
    ctx.lineTo(SHOOTER_X, 346);
    ctx.lineTo(HAND_X, HAND_Y + BALL_RADIUS);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(SHOOTER_X - 2, 328, 10, 0, Math.PI * 2);
    ctx.fillStyle = WHITE;
    ctx.fill();
  }

  private drawBackboard(ctx: CanvasRenderingContext2D, rimX: number): void {
    const boardX = rimX + RIM_HALF_WIDTH + 8;
    // Arm from the wall, so the hoop can slide along it
    ctx.fillStyle = '#64748b';
    ctx.fillRect(boardX, RIM_Y - 24, BOARD_SIZE - boardX, 6);
    ctx.fillStyle = WHITE;
    ctx.fillRect(boardX, RIM_Y - 66, 7, 78);
  }

  /** The rim and net, drawn over the ball so that a basket drops behind them. */
  private drawRim(ctx: CanvasRenderingContext2D, rimX: number): void {
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 4; i++) {
      const across = i / 2 - 1;
      ctx.moveTo(rimX + across * RIM_HALF_WIDTH, RIM_Y);
      ctx.lineTo(rimX + across * RIM_HALF_WIDTH * 0.55, RIM_Y + 32);
    }
    ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.fillRect(rimX - RIM_HALF_WIDTH, RIM_Y - 2, RIM_HALF_WIDTH * 2 + 8, 5);
  }

  /** The ball waits in the shooter's hand, or flies a parabola down to the rim's height. */
  private drawBall(ctx: CanvasRenderingContext2D): void {
    if (this.state.gameOver) return;

    const ball = this.state.ball;
    const progress = ball ? Math.min(1, ball.elapsed / HOOP_FLIGHT_SECONDS) : 0;
    const x = ball ? HAND_X + (ball.landingX - HAND_X) * progress : HAND_X;
    const y =
      HAND_Y + (RIM_Y - HAND_Y) * progress - 4 * ARC_HEIGHT_PX * progress * (1 - progress);

    ctx.beginPath();
    ctx.arc(x, y, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT;
    ctx.fill();
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
