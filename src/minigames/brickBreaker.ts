import type { SoundManager } from '../audio/sfx';
import { BRICK_BREAKER_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

export interface Brick {
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
  tickets: number;
  alive: boolean;
  color: string;
}

export interface BrickBreakerState {
  width: number;
  height: number;
  paddleX: number;
  paddleWidth: number;
  paddleHeight: number;
  ballX: number;
  ballY: number;
  ballVx: number;
  ballVy: number;
  ballRadius: number;
  ballSpeed: number;
  launched: boolean;
  lives: number;
  boardsCleared: number;
  baseTickets: number;
  bricks: Brick[];
  gameOver: boolean;
}

export interface BrickBreakerStepResult {
  brickBroken: boolean;
  paddleHit: boolean;
  wallHit: boolean;
  boardCleared: boolean;
  lifeLost: boolean;
  gameOver: boolean;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const PADDLE_WIDTH = 84;
const PADDLE_HEIGHT = 12;
const PADDLE_BOTTOM_MARGIN = 20;
const PADDLE_SPEED_PX_S = 400;
const BALL_RADIUS = 6;
const INITIAL_BALL_SPEED_PX_S = 300;
const BALL_SPEED_INCREMENT_PX_S = 35;
const MAX_BALL_SPEED_PX_S = 520;
const LAUNCH_ANGLE_RAD = 0.32;
const MAX_PADDLE_BOUNCE_ANGLE_RAD = (65 * Math.PI) / 180;
const MAX_SUBSTEP_PX = 3;

const GRID_SIDE_MARGIN = 16;
const GRID_TOP_MARGIN = 44;
const BRICK_GAP_X = 4;
const BRICK_GAP_Y = 6;
const BRICK_HEIGHT = 16;

const ROW_COLORS = [
  '#f43f5e',
  '#fb7185',
  '#e879f9',
  '#38bdf8',
  '#22d3ee',
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getPaddleTopY(state: Pick<BrickBreakerState, 'height' | 'paddleHeight'>): number {
  return state.height - PADDLE_BOTTOM_MARGIN - state.paddleHeight;
}

function resetBallToPaddle(state: BrickBreakerState): void {
  state.launched = false;
  state.ballX = state.paddleX;
  state.ballY = getPaddleTopY(state) - state.ballRadius;
  state.ballVx = 0;
  state.ballVy = 0;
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

/**
 * Creates a fresh 5x10 brick grid using row ticket values from BRICK_BREAKER_CONFIG.
 */
export function createBrickGrid(boardWidth = BOARD_WIDTH): Brick[] {
  const { rows, cols, rowTickets } = BRICK_BREAKER_CONFIG;
  const usableWidth = boardWidth - GRID_SIDE_MARGIN * 2 - (cols - 1) * BRICK_GAP_X;
  const brickWidth = usableWidth / cols;
  const bricks: Brick[] = [];

  for (let row = 0; row < rows; row++) {
    const tickets = rowTickets[row] ?? rowTickets[rowTickets.length - 1] ?? 2;
    const color = ROW_COLORS[row % ROW_COLORS.length];

    for (let col = 0; col < cols; col++) {
      bricks.push({
        row,
        col,
        x: GRID_SIDE_MARGIN + col * (brickWidth + BRICK_GAP_X),
        y: GRID_TOP_MARGIN + row * (BRICK_HEIGHT + BRICK_GAP_Y),
        width: brickWidth,
        height: BRICK_HEIGHT,
        tickets,
        alive: true,
        color,
      });
    }
  }

  return bricks;
}

/**
 * Creates a fresh Brick Breaker simulation state.
 */
export function createBrickBreakerState(): BrickBreakerState {
  const width = BOARD_WIDTH;
  const height = BOARD_HEIGHT;
  const paddleX = width / 2;

  const state: BrickBreakerState = {
    width,
    height,
    paddleX,
    paddleWidth: PADDLE_WIDTH,
    paddleHeight: PADDLE_HEIGHT,
    ballX: paddleX,
    ballY: 0,
    ballVx: 0,
    ballVy: 0,
    ballRadius: BALL_RADIUS,
    ballSpeed: INITIAL_BALL_SPEED_PX_S,
    launched: false,
    lives: BRICK_BREAKER_CONFIG.lives,
    boardsCleared: 0,
    baseTickets: 0,
    bricks: createBrickGrid(width),
    gameOver: false,
  };

  resetBallToPaddle(state);
  return state;
}

/**
 * Launches the ball upward from the paddle if not already launched and not game over.
 */
export function launchBall(state: BrickBreakerState): void {
  if (state.launched || state.gameOver) {
    return;
  }

  state.launched = true;
  state.ballVx = Math.sin(LAUNCH_ANGLE_RAD) * state.ballSpeed;
  state.ballVy = -Math.cos(LAUNCH_ANGLE_RAD) * state.ballSpeed;
}

/**
 * Advances Brick Breaker physics, collisions, scoring, board clears, and life tracking.
 */
export function stepBrickBreaker(
  state: BrickBreakerState,
  dt: number,
  paddleDir: -1 | 0 | 1,
): BrickBreakerStepResult {
  const result: BrickBreakerStepResult = {
    brickBroken: false,
    paddleHit: false,
    wallHit: false,
    boardCleared: false,
    lifeLost: false,
    gameOver: state.gameOver,
  };

  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) {
    return result;
  }

  const halfPaddle = state.paddleWidth / 2;
  state.paddleX = clamp(
    state.paddleX + paddleDir * PADDLE_SPEED_PX_S * dt,
    halfPaddle,
    state.width - halfPaddle,
  );

  if (!state.launched) {
    resetBallToPaddle(state);
    return result;
  }

  const speed = Math.hypot(state.ballVx, state.ballVy);
  const substeps = Math.max(1, Math.ceil((speed * dt) / MAX_SUBSTEP_PX));
  const subDt = dt / substeps;
  const paddleTop = getPaddleTopY(state);

  for (let step = 0; step < substeps; step++) {
    state.ballX += state.ballVx * subDt;
    state.ballY += state.ballVy * subDt;

    // Wall bounces (left, right, top)
    if (state.ballX - state.ballRadius <= 0) {
      state.ballX = state.ballRadius;
      state.ballVx = Math.abs(state.ballVx);
      result.wallHit = true;
    } else if (state.ballX + state.ballRadius >= state.width) {
      state.ballX = state.width - state.ballRadius;
      state.ballVx = -Math.abs(state.ballVx);
      result.wallHit = true;
    }

    if (state.ballY - state.ballRadius <= 0) {
      state.ballY = state.ballRadius;
      state.ballVy = Math.abs(state.ballVy);
      result.wallHit = true;
    }

    // Paddle bounce when moving downward
    if (
      state.ballVy > 0 &&
      intersectsCircleRect(
        state.ballX,
        state.ballY,
        state.ballRadius,
        state.paddleX - halfPaddle,
        paddleTop,
        state.paddleWidth,
        state.paddleHeight,
      )
    ) {
      const hitOffset = clamp((state.ballX - state.paddleX) / halfPaddle, -1, 1);
      const bounceAngle = hitOffset * MAX_PADDLE_BOUNCE_ANGLE_RAD;
      state.ballVx = Math.sin(bounceAngle) * state.ballSpeed;
      state.ballVy = -Math.cos(bounceAngle) * state.ballSpeed;
      state.ballY = paddleTop - state.ballRadius;
      result.paddleHit = true;
    }

    // Brick collisions (at most one brick per substep to prevent corner double-inversion)
    for (const brick of state.bricks) {
      if (!brick.alive) continue;
      if (
        !intersectsCircleRect(
          state.ballX,
          state.ballY,
          state.ballRadius,
          brick.x,
          brick.y,
          brick.width,
          brick.height,
        )
      ) {
        continue;
      }

      brick.alive = false;
      state.baseTickets += brick.tickets;
      result.brickBroken = true;

      const overlapLeft = state.ballX + state.ballRadius - brick.x;
      const overlapRight = brick.x + brick.width - (state.ballX - state.ballRadius);
      const overlapTop = state.ballY + state.ballRadius - brick.y;
      const overlapBottom = brick.y + brick.height - (state.ballY - state.ballRadius);
      const minOverlapX = Math.min(overlapLeft, overlapRight);
      const minOverlapY = Math.min(overlapTop, overlapBottom);

      if (minOverlapX < minOverlapY) {
        state.ballVx = -state.ballVx;
      } else {
        state.ballVy = -state.ballVy;
      }
      break;
    }

    // Board clear check
    if (result.brickBroken && state.bricks.every((b) => !b.alive)) {
      result.boardCleared = true;
      state.baseTickets += BRICK_BREAKER_CONFIG.boardClearBonus;
      state.boardsCleared += 1;
      state.ballSpeed = Math.min(
        MAX_BALL_SPEED_PX_S,
        state.ballSpeed + BALL_SPEED_INCREMENT_PX_S,
      );
      state.bricks = createBrickGrid(state.width);
      resetBallToPaddle(state);
      break;
    }

    // Bottom miss check
    if (state.ballY > state.height) {
      result.lifeLost = true;
      state.lives = Math.max(0, state.lives - 1);
      if (state.lives <= 0) {
        state.gameOver = true;
        state.launched = false;
        state.ballVx = 0;
        state.ballVy = 0;
        result.gameOver = true;
      } else {
        resetBallToPaddle(state);
      }
      break;
    }
  }

  return result;
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Brick Breaker cabinet.
 */
export class BrickBreakerMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: BrickBreakerState;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private leftPressed = false;
  private rightPressed = false;
  private mounted = false;
  private finished = false;
  /** Set on the first launch; `state.launched` resets after every board clear. */
  private launchedOnce = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    if (this.state.gameOver && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      this.completeNaturally();
      return;
    }

    const lower = event.key.toLowerCase();
    if (lower === 'a' || lower === 'arrowleft') {
      event.preventDefault();
      this.leftPressed = true;
    } else if (lower === 'd' || lower === 'arrowright') {
      event.preventDefault();
      this.rightPressed = true;
    } else if (
      (event.key === ' ' || event.code === 'Space') &&
      !this.state.launched &&
      !this.state.gameOver
    ) {
      event.preventDefault();
      this.launch();
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const lower = event.key.toLowerCase();
    if (lower === 'a' || lower === 'arrowleft') {
      this.leftPressed = false;
    } else if (lower === 'd' || lower === 'arrowright') {
      this.rightPressed = false;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.leftPressed = false;
    this.rightPressed = false;
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    const canvas = this.frame?.canvas;
    if (!this.mounted || this.finished || this.state.gameOver || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;

    const canvasX = ((event.clientX - rect.left) / rect.width) * this.state.width;
    const halfPaddle = this.state.paddleWidth / 2;
    this.state.paddleX = clamp(canvasX, halfPaddle, this.state.width - halfPaddle);
    if (!this.state.launched) {
      this.state.ballX = this.state.paddleX;
    }
  };

  private readonly handleCanvasClick = (): void => {
    if (!this.mounted || this.finished) return;
    if (this.state.gameOver) {
      this.completeNaturally();
      return;
    }
    if (!this.state.launched) {
      this.launch();
    }
  };

  /** Brick Breaker has no start screen: its first launch starts the game. */
  private launch(): void {
    launchBall(this.state);
    this.launchedOnce = true;
    this.sound.playBrickHit();
  }

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
    this.state = createBrickBreakerState();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'BRICK BREAKER // CRT-50',
      accentColor: '#22d3ee',
      canvasWidth: this.state.width,
      canvasHeight: this.state.height,
      primaryStatLabel: 'BOARD',
      initialPrimaryStatValue: '1',
      footerText:
        'SPACE / CLICK TO LAUNCH  •  A/D, ARROWS OR MOUSE TO MOVE  •  ESC TO FORFEIT',
      onActionClick: () => {
        this.handleEscape();
      },
    });

    if (frame.canvas.style) {
      frame.canvas.style.cursor = 'crosshair';
    }
    frame.canvas.addEventListener('mousemove', this.handleMouseMove);
    frame.canvas.addEventListener('click', this.handleCanvasClick);

    this.frame = frame;
    this.mountedView = container.ownerDocument.defaultView;

    this.mountedView?.addEventListener('keydown', this.handleKeyDown);
    this.mountedView?.addEventListener('keyup', this.handleKeyUp);
    this.mountedView?.addEventListener('blur', this.handleWindowBlur);

    this.syncHeader();
    this.render();
  }

  /** No start screen: true from the first launch (Space or click) onward. */
  hasStarted(): boolean {
    return this.launchedOnce;
  }

  getDisplayCanvas(): HTMLCanvasElement | null {
    return this.frame?.canvas ?? null;
  }

  update(dt: number): void {
    if (!this.mounted || this.finished || !Number.isFinite(dt) || dt <= 0) {
      return;
    }

    const clampedDt = Math.min(dt, 0.25);

    if (this.state.gameOver) {
      this.render();
      return;
    }

    const paddleDir = ((this.rightPressed ? 1 : 0) - (this.leftPressed ? 1 : 0)) as
      | -1
      | 0
      | 1;
    const stepResult = stepBrickBreaker(this.state, clampedDt, paddleDir);

    if (stepResult.brickBroken) {
      this.sound.playBrickBreak();
    } else if (stepResult.paddleHit || stepResult.wallHit) {
      this.sound.playBrickHit();
    }

    if (stepResult.boardCleared) {
      this.sound.playWin();
    }

    if (stepResult.lifeLost || stepResult.gameOver) {
      this.sound.playLose();
    }

    if (
      stepResult.brickBroken ||
      stepResult.boardCleared ||
      stepResult.lifeLost ||
      stepResult.gameOver
    ) {
      this.syncHeader();
    }

    if (stepResult.gameOver) {
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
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
      this.frame.canvas.removeEventListener('click', this.handleCanvasClick);
    }
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.leftPressed = false;
    this.rightPressed = false;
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
    this.frame.setPrimaryStat(String(this.state.boardsCleared + 1));
    this.frame.setTickets(this.state.baseTickets);
    const livesTag = this.state.lives === 1 ? '1 LIFE' : `${this.state.lives} LIVES`;
    this.frame.setHint(
      this.state.boardsCleared > 0
        ? `${livesTag}  •  BOARDS CLEARED: ${this.state.boardsCleared} (+${BRICK_BREAKER_CONFIG.boardClearBonus} EACH)`
        : `${livesTag}  •  CLEAR ALL 50 BRICKS FOR +${BRICK_BREAKER_CONFIG.boardClearBonus} BONUS`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    const canvas = frame?.canvas;
    if (!frame || !ctx || !canvas) return;

    const { width, height } = this.state;

    // Background
    ctx.fillStyle = '#050714';
    ctx.fillRect(0, 0, width, height);

    // Subtle CRT grid
    ctx.strokeStyle = 'rgba(34,211,238,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 24; x < width; x += 24) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 24; y < height; y += 24) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Bricks
    for (const brick of this.state.bricks) {
      if (!brick.alive) continue;
      ctx.fillStyle = brick.color;
      ctx.fillRect(brick.x, brick.y, brick.width, brick.height);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(brick.x, brick.y, brick.width, 3);
    }

    // Paddle
    const paddleLeft = this.state.paddleX - this.state.paddleWidth / 2;
    const paddleTop = getPaddleTopY(this.state);
    ctx.save();
    ctx.fillStyle = '#22d3ee';
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 10;
    ctx.fillRect(paddleLeft, paddleTop, this.state.paddleWidth, this.state.paddleHeight);
    ctx.fillStyle = '#cffafe';
    ctx.fillRect(paddleLeft + 4, paddleTop + 2, this.state.paddleWidth - 8, 3);
    ctx.restore();

    // Ball
    ctx.save();
    ctx.fillStyle = '#f8fafc';
    ctx.shadowColor = '#e879f9';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(this.state.ballX, this.state.ballY, this.state.ballRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < height; y += 4) {
      ctx.fillRect(0, y, width, 1);
    }

    // Launch prompt banner
    if (!this.state.launched && !this.state.gameOver) {
      const headline =
        this.state.boardsCleared > 0
          ? 'BOARD CLEARED!'
          : 'PRESS SPACE TO LAUNCH';
      const subtitle =
        this.state.boardsCleared > 0
          ? 'SPACE OR CLICK FOR NEXT WAVE'
          : 'A/D, ARROWS OR MOUSE TO MOVE';
      frame.drawStartBanner(headline, subtitle);
    }

    // Game over banner
    if (this.state.gameOver) {
      frame.drawGameOverBanner(
        'GAME OVER',
        `BOARDS CLEARED: ${this.state.boardsCleared}  •  +${this.state.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
