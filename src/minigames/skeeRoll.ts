import type { SoundManager } from '../audio/sfx';
import { SKEE_ROLL_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

export type SkeePoints = 0 | 10 | 20 | 30 | 50 | 100;

export interface SkeeRollState {
  ballsLeft: number;
  score: number;
  aimX: number;
  meterTime: number;
  /** The landing point of the ball on the lane and how long it has rolled. */
  rolling: { x: number; y: number; elapsed: number } | null;
  lastPoints: SkeePoints | null;
  gameOver: boolean;
}

export interface SkeeRollStepResult {
  landed: SkeePoints | null;
  finished: boolean;
}

interface LandingPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  ttl: number;
}

const BOARD_SIZE = 480;
const TARGET_X = 240;
const TARGET_Y = 150;
const RINGS = [
  { radius: 20, points: 50, color: '#fde047' },
  { radius: 40, points: 30, color: '#f59e0b' },
  { radius: 62, points: 20, color: '#c2410c' },
  { radius: 86, points: 10, color: '#7c2d12' },
] as const;
const POCKETS = [
  { x: 170, y: 64 },
  { x: 310, y: 64 },
] as const;
const POCKET_RADIUS = 12;

const AIM_MIN_X = 130;
const AIM_MAX_X = 350;
const AIM_SPEED_PX_S = 160;
export const SKEE_POWER_PERIOD_SECONDS = 1.2;
export const SKEE_ROLL_SECONDS = 0.8;
const LANDING_BASE_Y = 290;
const LANDING_RANGE_PX = 250;

const LANE_FOOT_Y = 440;
const METER_X = 424;
const METER_WIDTH = 18;
const ACCENT = '#f59e0b';
const CYAN = '#22d3ee';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createSkeeRollState(): SkeeRollState {
  return {
    ballsLeft: SKEE_ROLL_CONFIG.balls,
    score: 0,
    aimX: TARGET_X,
    meterTime: 0,
    rolling: null,
    lastPoints: null,
    gameOver: false,
  };
}

/** The power meter: a triangle wave, 0 → 1 → 0 each period. */
export function skeePower(meterTime: number): number {
  const phase = (meterTime % SKEE_POWER_PERIOD_SECONDS) / SKEE_POWER_PERIOD_SECONDS;
  return phase <= 0.5 ? phase * 2 : (1 - phase) * 2;
}

/** Where a ball comes to rest: more power carries it further up the lane. */
export function skeeLanding(aimX: number, power: number): { x: number; y: number } {
  return { x: aimX, y: LANDING_BASE_Y - LANDING_RANGE_PX * power };
}

export function scoreSkeeRoll(x: number, y: number): SkeePoints {
  for (const pocket of POCKETS) {
    if (Math.hypot(x - pocket.x, y - pocket.y) <= POCKET_RADIUS) return SKEE_ROLL_CONFIG.pocketScore;
  }
  const distance = Math.hypot(x - TARGET_X, y - TARGET_Y);
  return RINGS.find((ring) => distance <= ring.radius)?.points ?? 0;
}

/** Rolls a ball at the current aim and power. False while a ball rolls or the game is over. */
export function releaseSkeeBall(state: SkeeRollState): boolean {
  if (state.rolling || state.gameOver) return false;
  state.rolling = { ...skeeLanding(state.aimX, skeePower(state.meterTime)), elapsed: 0 };
  return true;
}

/** Advances the rolling ball, or the aim and power meter while no ball rolls. */
export function stepSkeeRoll(
  state: SkeeRollState,
  dt: number,
  aimDir: -1 | 0 | 1,
): SkeeRollStepResult {
  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) return { landed: null, finished: false };

  const ball = state.rolling;
  if (!ball) {
    state.aimX = clamp(state.aimX + aimDir * AIM_SPEED_PX_S * dt, AIM_MIN_X, AIM_MAX_X);
    state.meterTime += dt;
    return { landed: null, finished: false };
  }

  ball.elapsed += dt;
  if (ball.elapsed < SKEE_ROLL_SECONDS) return { landed: null, finished: false };

  const landed = scoreSkeeRoll(ball.x, ball.y);
  state.rolling = null;
  state.meterTime = 0;
  state.score += landed;
  state.lastPoints = landed;
  state.ballsLeft -= 1;
  state.gameOver = state.ballsLeft <= 0;
  return { landed, finished: state.gameOver };
}

export function skeeTickets(score: number): number {
  return Math.floor(score / SKEE_ROLL_CONFIG.ticketDivisor);
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Skee-Roll cabinet.
 */
export class SkeeRollMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: SkeeRollState = createSkeeRollState();

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private popup: LandingPopup | null = null;
  private leftPressed = false;
  private rightPressed = false;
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

    const lower = event.key.toLowerCase();
    if (lower === 'a' || lower === 'arrowleft') {
      event.preventDefault();
      this.leftPressed = true;
    } else if (lower === 'd' || lower === 'arrowright') {
      event.preventDefault();
      this.rightPressed = true;
    } else if (isSpace) {
      event.preventDefault();
      if (!event.repeat && releaseSkeeBall(this.state)) this.render();
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const lower = event.key.toLowerCase();
    if (lower === 'a' || lower === 'arrowleft') this.leftPressed = false;
    else if (lower === 'd' || lower === 'arrowright') this.rightPressed = false;
  };

  private readonly handleWindowBlur = (): void => {
    this.leftPressed = false;
    this.rightPressed = false;
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    this.frame = new ArcadeFrame(container, {
      title: 'SKEE-ROLL // LANE-77',
      accentColor: ACCENT,
      canvasWidth: BOARD_SIZE,
      canvasHeight: BOARD_SIZE,
      primaryStatLabel: 'BALL',
      initialPrimaryStatValue: `1/${SKEE_ROLL_CONFIG.balls}`,
      footerText: `SPACE TO START & ROLL  •  A/D OR ARROWS TO AIM  •  SCORE ÷ ${SKEE_ROLL_CONFIG.ticketDivisor} = TICKETS  •  ESC TO FORFEIT`,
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
    return { baseTickets: skeeTickets(this.state.score), completedNaturally: true };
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
    this.handleWindowBlur();
  }

  private stepPlay(dt: number): void {
    const aimDir = this.leftPressed === this.rightPressed ? 0 : this.leftPressed ? -1 : 1;
    const ball = this.state.rolling;
    const { landed, finished } = stepSkeeRoll(this.state, dt, aimDir);
    if (landed === null || !ball) return;

    this.popup = {
      x: ball.x,
      y: ball.y - 14,
      text: landed > 0 ? `+${landed}` : 'MISS',
      color: landed >= 50 ? '#fde047' : landed > 0 ? '#fed7aa' : '#f87171',
      ttl: 0.9,
    };

    if (finished) {
      // The end sound replaces the landing sound.
      this.sound.playWin();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    } else if (landed === SKEE_ROLL_CONFIG.pocketScore) {
      this.sound.playBullseye();
    } else if (landed > 0) {
      this.sound.playPoint();
    } else {
      this.sound.playMiss();
    }
    this.syncHeader();
  }

  private completeNaturally(): void {
    this.finishWithResult({
      baseTickets: skeeTickets(this.state.score),
      completedNaturally: true,
    });
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onComplete(result);
  }

  private syncHeader(): void {
    if (!this.frame) return;
    const { balls } = SKEE_ROLL_CONFIG;
    const { ballsLeft, score, lastPoints } = this.state;
    this.frame.setPrimaryStat(`${Math.min(balls, balls - ballsLeft + 1)}/${balls}`);
    this.frame.setTickets(skeeTickets(score));
    this.frame.setHint(`SCORE: ${score}${lastPoints === null ? '' : `  •  LAST BALL: ${lastPoints}`}`);
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    ctx.fillStyle = '#120a04';
    ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

    this.drawLane(ctx);
    this.drawPowerMeter(ctx);
    this.drawBall(ctx);

    if (this.popup) {
      ctx.save();
      ctx.globalAlpha = clamp(this.popup.ttl * 1.5, 0, 1);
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
        `AIM WITH A/D, SPACE STOPS THE POWER METER\n${SKEE_ROLL_CONFIG.balls} BALLS  •  RINGS 10–100  •  SCORE ÷ ${SKEE_ROLL_CONFIG.ticketDivisor} = TICKETS`,
      );
    } else if (this.state.gameOver) {
      const { score } = this.state;
      frame.drawGameOverBanner(
        'ALL BALLS ROLLED',
        `SCORE: ${score}  •  +${skeeTickets(score)} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }

  private drawLane(ctx: CanvasRenderingContext2D): void {
    // Target board, then the lane running up to it
    ctx.fillStyle = '#2a1608';
    ctx.fillRect(100, 24, 280, LANDING_BASE_Y - 14);
    ctx.fillStyle = '#4a2a10';
    ctx.fillRect(100, LANDING_BASE_Y + 10, 280, BOARD_SIZE - LANDING_BASE_Y - 10);
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 2;
    ctx.strokeRect(100, 24, 280, BOARD_SIZE);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = RINGS.length - 1; i >= 0; i--) {
      const ring = RINGS[i];
      ctx.beginPath();
      ctx.arc(TARGET_X, TARGET_Y, ring.radius, 0, Math.PI * 2);
      ctx.fillStyle = ring.color;
      ctx.fill();
      ctx.strokeStyle = '#fff7ed';
      ctx.stroke();
    }
    ctx.font = 'bold 13px "Courier New", Consolas, monospace';
    RINGS.forEach((ring, i) => {
      const innerRadius = i === 0 ? 0 : RINGS[i - 1].radius;
      ctx.fillStyle = i < 2 ? '#1f1408' : '#fff7ed';
      ctx.fillText(
        String(ring.points),
        TARGET_X,
        i === 0 ? TARGET_Y : TARGET_Y + (innerRadius + ring.radius) / 2,
      );
    });

    for (const pocket of POCKETS) {
      ctx.beginPath();
      ctx.arc(pocket.x, pocket.y, POCKET_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = '#083344';
      ctx.fill();
      ctx.strokeStyle = CYAN;
      ctx.stroke();
      ctx.fillStyle = '#cffafe';
      ctx.font = 'bold 10px "Courier New", Consolas, monospace';
      ctx.fillText(String(SKEE_ROLL_CONFIG.pocketScore), pocket.x, pocket.y);
    }
  }

  /** The meter's top edge sits level with the point the ball would reach. */
  private drawPowerMeter(ctx: CanvasRenderingContext2D): void {
    const aimed = skeeLanding(this.state.aimX, skeePower(this.state.meterTime));
    ctx.fillStyle = '#1f1408';
    ctx.fillRect(METER_X, LANDING_BASE_Y - LANDING_RANGE_PX, METER_WIDTH, LANDING_RANGE_PX);
    ctx.fillStyle = ACCENT;
    ctx.fillRect(METER_X, aimed.y, METER_WIDTH, LANDING_BASE_Y - aimed.y);
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 2;
    ctx.strokeRect(METER_X, LANDING_BASE_Y - LANDING_RANGE_PX, METER_WIDTH, LANDING_RANGE_PX);
    ctx.fillStyle = '#fed7aa';
    ctx.font = 'bold 12px "Courier New", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('POWER', METER_X + METER_WIDTH / 2, LANDING_BASE_Y + 16);
  }

  private drawBall(ctx: CanvasRenderingContext2D): void {
    if (this.state.gameOver) return;

    const ball = this.state.rolling;
    // Slows down as it climbs to its landing point.
    const progress = ball ? 1 - (1 - Math.min(1, ball.elapsed / SKEE_ROLL_SECONDS)) ** 2 : 0;
    const x = ball ? ball.x : this.state.aimX;
    const y = ball ? LANE_FOOT_Y + (ball.y - LANE_FOOT_Y) * progress : LANE_FOOT_Y;

    if (!ball) {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.45)';
      for (let dotY = LANE_FOOT_Y - 28; dotY > LANDING_BASE_Y + 14; dotY -= 18) {
        ctx.fillRect(x - 1.5, dotY, 3, 8);
      }
    }

    ctx.beginPath();
    ctx.arc(x, y, 13 - 4 * progress, 0, Math.PI * 2);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
