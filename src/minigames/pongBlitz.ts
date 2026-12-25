import type { SoundManager } from '../audio/sfx';
import { PONG_BLITZ_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

export interface PongBlitzState {
  width: number;
  height: number;
  playerY: number;
  aiY: number;
  paddleHeight: number;
  paddleWidth: number;
  ballX: number;
  ballY: number;
  ballVx: number;
  ballVy: number;
  ballRadius: number;
  ballSpeed: number;
  rallies: number;
  aiMisses: number;
  baseTickets: number;
  gameOver: boolean;
}

export interface PongBlitzStepResult {
  playerReturned: boolean;
  scoredOnAi: boolean;
  wallHit: boolean;
  playerMissed: boolean;
  gameOver: boolean;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const PADDLE_WIDTH = 12;
const PADDLE_HEIGHT = 84;
const PADDLE_MARGIN_X = 24;
const PLAYER_SPEED_PX_S = 380;
const AI_BASE_SPEED_PX_S = 230;
const AI_SPEED_PER_RALLY_PX_S = 4;
const AI_MAX_SPEED_PX_S = 295;

const BALL_RADIUS = 7;
const INITIAL_BALL_SPEED_PX_S = 290;
const BALL_SPEED_INCREMENT_PX_S = 18;
const MAX_BALL_SPEED_PX_S = 580;
const SERVE_ANGLE_RAD = 0.14;
const MAX_PLAYER_BOUNCE_ANGLE_RAD = (58 * Math.PI) / 180;
const MAX_AI_BOUNCE_ANGLE_RAD = (50 * Math.PI) / 180;
const MAX_SUBSTEP_PX = 3;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function intersectsCircleRect(
  cx: number,
  cy: number,
  radius: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): boolean {
  const closestX = clamp(cx, rx, rx + rw);
  const closestY = clamp(cy, ry, ry + rh);
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy <= radius * radius;
}

function serveBallToPlayer(state: PongBlitzState, directionSign: 1 | -1): void {
  state.ballX = state.width / 2;
  state.ballY = state.height / 2;
  state.ballVx = -Math.cos(SERVE_ANGLE_RAD) * state.ballSpeed;
  state.ballVy = directionSign * Math.sin(SERVE_ANGLE_RAD) * state.ballSpeed;
}

/**
 * Creates a fresh 1-life Pong Blitz simulation state on a 480x480 court.
 */
export function createPongBlitzState(): PongBlitzState {
  const state: PongBlitzState = {
    width: BOARD_WIDTH,
    height: BOARD_HEIGHT,
    playerY: BOARD_HEIGHT / 2,
    aiY: BOARD_HEIGHT / 2,
    paddleHeight: PADDLE_HEIGHT,
    paddleWidth: PADDLE_WIDTH,
    ballX: BOARD_WIDTH / 2,
    ballY: BOARD_HEIGHT / 2,
    ballVx: 0,
    ballVy: 0,
    ballRadius: BALL_RADIUS,
    ballSpeed: INITIAL_BALL_SPEED_PX_S,
    rallies: 0,
    aiMisses: 0,
    baseTickets: 0,
    gameOver: false,
  };

  serveBallToPlayer(state, 1);
  return state;
}

/**
 * Advances Pong Blitz paddle control, bounded AI tracking, substepped ball physics,
 * rally ticket awards, AI scoring bonuses, and 1-life miss detection.
 */
export function stepPongBlitz(
  state: PongBlitzState,
  dt: number,
  paddleDir: -1 | 0 | 1,
): PongBlitzStepResult {
  const result: PongBlitzStepResult = {
    playerReturned: false,
    scoredOnAi: false,
    wallHit: false,
    playerMissed: false,
    gameOver: state.gameOver,
  };

  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) {
    return result;
  }

  const halfPaddle = state.paddleHeight / 2;
  const minPaddleY = halfPaddle;
  const maxPaddleY = state.height - halfPaddle;

  // 1. Move player left paddle
  state.playerY = clamp(
    state.playerY + paddleDir * PLAYER_SPEED_PX_S * dt,
    minPaddleY,
    maxPaddleY,
  );

  // 2. Move AI right paddle with bounded max speed so sharp angled shots can score past it
  const aiMaxSpeed = Math.min(
    AI_MAX_SPEED_PX_S,
    AI_BASE_SPEED_PX_S + state.rallies * AI_SPEED_PER_RALLY_PX_S,
  );
  const aiTargetY = state.ballVx > 0 ? state.ballY : state.height / 2;
  const aiDelta = aiTargetY - state.aiY;
  const aiMaxStep = aiMaxSpeed * dt;
  state.aiY = clamp(state.aiY + clamp(aiDelta, -aiMaxStep, aiMaxStep), minPaddleY, maxPaddleY);

  // 3. Substepped ball movement & collisions
  const speed = Math.hypot(state.ballVx, state.ballVy);
  const substeps = Math.max(1, Math.ceil((speed * dt) / MAX_SUBSTEP_PX));
  const subDt = dt / substeps;

  const playerPaddleX = PADDLE_MARGIN_X;
  const aiPaddleX = state.width - PADDLE_MARGIN_X - state.paddleWidth;

  for (let step = 0; step < substeps; step++) {
    state.ballX += state.ballVx * subDt;
    state.ballY += state.ballVy * subDt;

    // Top & bottom wall bounces
    if (state.ballY - state.ballRadius <= 0) {
      state.ballY = state.ballRadius;
      state.ballVy = Math.abs(state.ballVy);
      result.wallHit = true;
    } else if (state.ballY + state.ballRadius >= state.height) {
      state.ballY = state.height - state.ballRadius;
      state.ballVy = -Math.abs(state.ballVy);
      result.wallHit = true;
    }

    // Player (left) paddle collision when moving leftward
    if (
      state.ballVx < 0 &&
      intersectsCircleRect(
        state.ballX,
        state.ballY,
        state.ballRadius,
        playerPaddleX,
        state.playerY - halfPaddle,
        state.paddleWidth,
        state.paddleHeight,
      )
    ) {
      state.rallies += 1;
      state.baseTickets += PONG_BLITZ_CONFIG.ticketsPerReturn;
      state.ballSpeed = Math.min(
        MAX_BALL_SPEED_PX_S,
        state.ballSpeed + BALL_SPEED_INCREMENT_PX_S,
      );

      const hitOffset = clamp((state.ballY - state.playerY) / halfPaddle, -1, 1);
      const bounceAngle = hitOffset * MAX_PLAYER_BOUNCE_ANGLE_RAD;
      state.ballVx = Math.cos(bounceAngle) * state.ballSpeed;
      state.ballVy = Math.sin(bounceAngle) * state.ballSpeed;
      state.ballX = playerPaddleX + state.paddleWidth + state.ballRadius;
      result.playerReturned = true;
    }

    // AI (right) paddle collision when moving rightward
    if (
      state.ballVx > 0 &&
      intersectsCircleRect(
        state.ballX,
        state.ballY,
        state.ballRadius,
        aiPaddleX,
        state.aiY - halfPaddle,
        state.paddleWidth,
        state.paddleHeight,
      )
    ) {
      const hitOffset = clamp((state.ballY - state.aiY) / halfPaddle, -1, 1);
      const bounceAngle = hitOffset * MAX_AI_BOUNCE_ANGLE_RAD;
      state.ballVx = -Math.cos(bounceAngle) * state.ballSpeed;
      state.ballVy = Math.sin(bounceAngle) * state.ballSpeed;
      state.ballX = aiPaddleX - state.ballRadius;
    }

    // Scored past right AI paddle
    if (state.ballX - state.ballRadius > state.width) {
      state.aiMisses += 1;
      state.baseTickets += PONG_BLITZ_CONFIG.scorePointBonus;
      result.scoredOnAi = true;
      serveBallToPlayer(state, state.aiMisses % 2 === 0 ? 1 : -1);
      break;
    }

    // Missed past left player edge -> immediate 1-life game over
    if (state.ballX + state.ballRadius < 0) {
      state.gameOver = true;
      state.ballVx = 0;
      state.ballVy = 0;
      result.playerMissed = true;
      result.gameOver = true;
      break;
    }
  }

  return result;
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Pong Blitz cabinet.
 */
export class PongBlitzMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: PongBlitzState;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private upPressed = false;
  private downPressed = false;
  private trail: Array<{ x: number; y: number }> = [];
  private scoreFlashTimer = 0;
  private mounted = false;
  private started = false;
  private finished = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    const isSpace = event.key === ' ' || event.code === 'Space';
    const lower = event.key.toLowerCase();

    if (!this.started) {
      if (isSpace && !event.repeat) {
        event.preventDefault();
        this.started = true;
        this.sound.playUiClick();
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

    if (lower === 'w' || lower === 'arrowup') {
      event.preventDefault();
      this.upPressed = true;
    } else if (lower === 's' || lower === 'arrowdown') {
      event.preventDefault();
      this.downPressed = true;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const lower = event.key.toLowerCase();
    if (lower === 'w' || lower === 'arrowup') {
      this.upPressed = false;
    } else if (lower === 's' || lower === 'arrowdown') {
      this.downPressed = false;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.upPressed = false;
    this.downPressed = false;
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    const canvas = this.frame?.canvas;
    if (!this.mounted || this.finished || !this.started || this.state.gameOver || !canvas) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.height <= 0) return;

    const canvasY = ((event.clientY - rect.top) / rect.height) * this.state.height;
    const halfPaddle = this.state.paddleHeight / 2;
    this.state.playerY = clamp(canvasY, halfPaddle, this.state.height - halfPaddle);
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
    this.state = createPongBlitzState();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'PONG BLITZ // TURBO-2600',
      accentColor: '#14b8a6',
      canvasWidth: this.state.width,
      canvasHeight: this.state.height,
      primaryStatLabel: 'RALLY',
      initialPrimaryStatValue: '0',
      footerText: 'SPACE TO START  •  W/S, ARROWS OR MOUSE Y  •  1 MISS = GAME OVER  •  ESC TO FORFEIT',
      onActionClick: () => {
        this.handleEscape();
      },
    });

    if (frame.canvas.style) {
      frame.canvas.style.cursor = 'ns-resize';
    }
    frame.canvas.addEventListener('mousemove', this.handleMouseMove);

    this.frame = frame;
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
    if (!this.mounted || this.finished || !Number.isFinite(dt) || dt <= 0) {
      return;
    }

    const clampedDt = Math.min(dt, 0.25);
    this.scoreFlashTimer = Math.max(0, this.scoreFlashTimer - clampedDt);

    if (!this.started || this.state.gameOver) {
      this.render();
      return;
    }

    const prevVx = this.state.ballVx;
    const paddleDir = ((this.downPressed ? 1 : 0) - (this.upPressed ? 1 : 0)) as -1 | 0 | 1;
    const stepRes = stepPongBlitz(this.state, clampedDt, paddleDir);

    this.trail.push({ x: this.state.ballX, y: this.state.ballY });
    if (this.trail.length > 10) {
      this.trail.shift();
    }

    if (stepRes.scoredOnAi) {
      this.trail = [];
      this.scoreFlashTimer = 0.35;
      this.sound.playWin();
    } else if (stepRes.playerReturned) {
      this.sound.playBrickBreak();
    } else if (stepRes.wallHit || (prevVx > 0 && this.state.ballVx < 0)) {
      this.sound.playBrickHit();
    }

    if (stepRes.playerMissed || stepRes.gameOver) {
      this.sound.playLose();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    }

    if (stepRes.playerReturned || stepRes.scoredOnAi || stepRes.gameOver) {
      this.syncHeader();
    }

    this.render();
  }

  handleEscape(): void {
    if (!this.mounted || this.finished) return;
    this.handleExitAction();
  }

  forceEnd(): MinigameResult {
    this.finished = true;
    return {
      baseTickets: this.state.baseTickets,
      completedNaturally: true,
    };
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.mountedView?.removeEventListener('keydown', this.handleKeyDown);
    this.mountedView?.removeEventListener('keyup', this.handleKeyUp);
    this.mountedView?.removeEventListener('blur', this.handleWindowBlur);
    if (this.frame?.canvas) {
      this.frame.canvas.removeEventListener('mousemove', this.handleMouseMove);
    }
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.upPressed = false;
    this.downPressed = false;
    this.trail = [];
  }

  private handleExitAction(): void {
    this.sound.playUiClick();
    if (this.state.gameOver) {
      this.completeNaturally();
    } else {
      this.finishWithResult({ baseTickets: 0, completedNaturally: false });
    }
  }

  private completeNaturally(): void {
    this.finishWithResult({
      baseTickets: this.state.baseTickets,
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
    this.frame.setPrimaryStat(String(this.state.rallies));
    this.frame.setTickets(this.state.baseTickets);
    this.frame.setHint(
      `1 LIFE  •  RETURN +${PONG_BLITZ_CONFIG.ticketsPerReturn}  •  SCORE +${PONG_BLITZ_CONFIG.scorePointBonus}  •  GOALS: ${this.state.aiMisses}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    const canvas = frame?.canvas;
    if (!frame || !ctx || !canvas) return;

    const { width, height } = this.state;

    // Deep electric teal court backdrop
    ctx.fillStyle = '#031114';
    ctx.fillRect(0, 0, width, height);

    // Subtle court border & center dashed net
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, width - 12, height - 12);

    ctx.save();
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 12]);
    ctx.beginPath();
    ctx.moveTo(width / 2, 12);
    ctx.lineTo(width / 2, height - 12);
    ctx.stroke();
    ctx.restore();

    // Subtle center circle & background rally watermark
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, 54, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.fillStyle = 'rgba(45, 212, 191, 0.16)';
    ctx.font = 'bold 54px "Courier New", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(this.state.rallies), width / 2, height / 2);
    ctx.restore();

    // Goal flash overlay
    if (this.scoreFlashTimer > 0) {
      ctx.fillStyle = `rgba(45, 212, 191, ${(this.scoreFlashTimer * 0.35).toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }

    // Player paddle (left)
    const halfPaddle = this.state.paddleHeight / 2;
    ctx.save();
    ctx.fillStyle = this.state.gameOver ? '#ef4444' : '#2dd4bf';
    ctx.shadowColor = this.state.gameOver ? '#ef4444' : '#14b8a6';
    ctx.shadowBlur = 14;
    ctx.fillRect(
      PADDLE_MARGIN_X,
      this.state.playerY - halfPaddle,
      this.state.paddleWidth,
      this.state.paddleHeight,
    );
    ctx.restore();

    // AI paddle (right)
    const aiPaddleX = width - PADDLE_MARGIN_X - this.state.paddleWidth;
    ctx.save();
    ctx.fillStyle = '#fb7185';
    ctx.shadowColor = '#f43f5e';
    ctx.shadowBlur = 14;
    ctx.fillRect(
      aiPaddleX,
      this.state.aiY - halfPaddle,
      this.state.paddleWidth,
      this.state.paddleHeight,
    );
    ctx.restore();

    // Ball motion trail
    for (let i = 0; i < this.trail.length; i++) {
      const point = this.trail[i];
      const frac = (i + 1) / (this.trail.length + 1);
      ctx.fillStyle = `rgba(45, 212, 191, ${(frac * 0.35).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(point.x, point.y, this.state.ballRadius * (0.45 + 0.45 * frac), 0, Math.PI * 2);
      ctx.fill();
    }

    // Ball
    ctx.save();
    ctx.fillStyle = '#f0fdfa';
    ctx.shadowColor = '#14b8a6';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(this.state.ballX, this.state.ballY, this.state.ballRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // CRT scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < height; y += 4) {
      ctx.fillRect(0, y, width, 1);
    }

    if (!this.started && !this.state.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'W/S, ARROWS OR MOUSE Y TO MOVE PADDLE\nANGLE SHOTS TO SCORE PAST THE AI',
      );
    }

    if (this.state.gameOver) {
      frame.drawGameOverBanner(
        'MISSED RETURN',
        `RALLIES: ${this.state.rallies}  •  GOALS: ${this.state.aiMisses}  •  +${this.state.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
