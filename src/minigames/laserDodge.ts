import type { SoundManager } from '../audio/sfx';
import { LASER_DODGE_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

export type LaserPhase = 'warning' | 'active' | 'done';

export interface LaserBeam {
  axis: 'horizontal' | 'vertical';
  position: number;
  halfWidth: number;
  phase: LaserPhase;
  timer: number;
}

export interface LaserDodgeState {
  width: number;
  height: number;
  playerX: number;
  playerY: number;
  playerRadius: number;
  orbX: number;
  orbY: number;
  orbRadius: number;
  lasers: LaserBeam[];
  spawnTimer: number;
  survivalSeconds: number;
  orbsCollected: number;
  baseTickets: number;
  gameOver: boolean;
}

export interface LaserDodgeStepResult {
  orbCollected: boolean;
  hitLaser: boolean;
  gameOver: boolean;
}

interface OrbPopup {
  x: number;
  y: number;
  text: string;
  ttl: number;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const ARENA_MARGIN = 10;
const PLAYER_RADIUS = 12;
const PLAYER_SPEED_PX_S = 235;
const ORB_RADIUS = 11;
const ORB_MARGIN = 40;
const MIN_ORB_PLAYER_DISTANCE = 110;

const LASER_HALF_WIDTH = 10;
const LASER_WARNING_DURATION_S = 0.85;
const LASER_ACTIVE_DURATION_S = 0.45;
const INITIAL_SPAWN_TIMER_S = 0.65;
const LASER_EDGE_MARGIN = 34;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pickOrbPosition(
  width: number,
  height: number,
  playerX: number,
  playerY: number,
  rng: () => number,
): { x: number; y: number } {
  const spanX = Math.max(1, width - ORB_MARGIN * 2);
  const spanY = Math.max(1, height - ORB_MARGIN * 2);

  for (let attempt = 0; attempt < 16; attempt++) {
    const x = ORB_MARGIN + rng() * spanX;
    const y = ORB_MARGIN + rng() * spanY;
    if (Math.hypot(x - playerX, y - playerY) >= MIN_ORB_PLAYER_DISTANCE) {
      return { x, y };
    }
  }

  // Deterministic fallback opposite the player's quadrant
  return {
    x: playerX < width / 2 ? width - 76 : 76,
    y: playerY < height / 2 ? height - 76 : 76,
  };
}

function createLaserBeam(
  state: LaserDodgeState,
  aimAtPlayer: boolean,
  rng: () => number,
): LaserBeam {
  const axis: 'horizontal' | 'vertical' = rng() < 0.5 ? 'horizontal' : 'vertical';
  const limit = axis === 'horizontal' ? state.height : state.width;
  const playerCoord = axis === 'horizontal' ? state.playerY : state.playerX;

  let position: number;
  if (aimAtPlayer) {
    const jitter = (rng() - 0.5) * 16;
    position = clamp(playerCoord + jitter, LASER_EDGE_MARGIN, limit - LASER_EDGE_MARGIN);
  } else {
    position = LASER_EDGE_MARGIN + rng() * (limit - LASER_EDGE_MARGIN * 2);
  }

  return {
    axis,
    position,
    halfWidth: LASER_HALF_WIDTH,
    phase: 'warning',
    timer: LASER_WARNING_DURATION_S,
  };
}

function playerTouchesLaser(state: LaserDodgeState, laser: LaserBeam): boolean {
  if (laser.phase !== 'active') return false;
  const threshold = state.playerRadius + laser.halfWidth;
  if (laser.axis === 'horizontal') {
    return Math.abs(state.playerY - laser.position) <= threshold;
  }
  return Math.abs(state.playerX - laser.position) <= threshold;
}

/**
 * Creates a fresh 1-life Laser Dodge simulation state on a 480x480 arena.
 */
export function createLaserDodgeState(rng: () => number = Math.random): LaserDodgeState {
  const playerX = BOARD_WIDTH / 2;
  const playerY = BOARD_HEIGHT / 2;
  const orb = pickOrbPosition(BOARD_WIDTH, BOARD_HEIGHT, playerX, playerY, rng);

  return {
    width: BOARD_WIDTH,
    height: BOARD_HEIGHT,
    playerX,
    playerY,
    playerRadius: PLAYER_RADIUS,
    orbX: orb.x,
    orbY: orb.y,
    orbRadius: ORB_RADIUS,
    lasers: [],
    spawnTimer: INITIAL_SPAWN_TIMER_S,
    survivalSeconds: 0,
    orbsCollected: 0,
    baseTickets: 0,
    gameOver: false,
  };
}

/**
 * Advances Laser Dodge 2D player movement, telegraphed laser phases, active laser collision,
 * golden orb collection, and survival ticket accumulation.
 */
export function stepLaserDodge(
  state: LaserDodgeState,
  dt: number,
  moveX: -1 | 0 | 1,
  moveY: -1 | 0 | 1,
  rng: () => number = Math.random,
): LaserDodgeStepResult {
  const result: LaserDodgeStepResult = {
    orbCollected: false,
    hitLaser: false,
    gameOver: state.gameOver,
  };

  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) {
    return result;
  }

  // 1. Move player in 2D (normalized diagonals) and clamp to arena
  let vx = moveX as number;
  let vy = moveY as number;
  if (vx !== 0 && vy !== 0) {
    vx *= Math.SQRT1_2;
    vy *= Math.SQRT1_2;
  }

  const minX = state.playerRadius + ARENA_MARGIN;
  const maxX = state.width - state.playerRadius - ARENA_MARGIN;
  const minY = state.playerRadius + ARENA_MARGIN;
  const maxY = state.height - state.playerRadius - ARENA_MARGIN;

  state.playerX = clamp(state.playerX + vx * PLAYER_SPEED_PX_S * dt, minX, maxX);
  state.playerY = clamp(state.playerY + vy * PLAYER_SPEED_PX_S * dt, minY, maxY);

  // 2. Advance existing laser phases: warning (0.85s) -> active (0.45s) -> done (removed)
  const remainingLasers: LaserBeam[] = [];
  for (const laser of state.lasers) {
    laser.timer -= dt;

    if (laser.phase === 'warning' && laser.timer <= 0) {
      const overflow = -laser.timer;
      laser.phase = 'active';
      laser.timer = LASER_ACTIVE_DURATION_S - overflow;
    }

    if (laser.phase === 'active' && laser.timer <= 0) {
      laser.phase = 'done';
      laser.timer = 0;
    }

    if (laser.phase !== 'done') {
      remainingLasers.push(laser);
    }
  }
  state.lasers = remainingLasers;

  // 3. Check lethal active laser overlap (warning phase is safe)
  for (const laser of state.lasers) {
    if (playerTouchesLaser(state, laser)) {
      state.gameOver = true;
      result.hitLaser = true;
      result.gameOver = true;
      return result;
    }
  }

  // 4. Accumulate survival seconds and award whole-second survival tickets
  const prevWholeSeconds = Math.floor(state.survivalSeconds);
  state.survivalSeconds += dt;
  const nextWholeSeconds = Math.floor(state.survivalSeconds);
  if (nextWholeSeconds > prevWholeSeconds) {
    state.baseTickets +=
      (nextWholeSeconds - prevWholeSeconds) * LASER_DODGE_CONFIG.ticketsPerSecond;
  }

  // 5. Golden ticket orb pickup and respawn away from player
  const orbDist = Math.hypot(state.playerX - state.orbX, state.playerY - state.orbY);
  if (orbDist <= state.playerRadius + state.orbRadius) {
    state.orbsCollected += 1;
    state.baseTickets += LASER_DODGE_CONFIG.ticketsPerOrb;
    result.orbCollected = true;
    const nextOrb = pickOrbPosition(
      state.width,
      state.height,
      state.playerX,
      state.playerY,
      rng,
    );
    state.orbX = nextOrb.x;
    state.orbY = nextOrb.y;
  }

  // 6. Spawn new telegraphed lasers on escalating cadence
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    // First laser and half of subsequent lasers target near the player to prevent camping
    const aimAtPlayer = state.survivalSeconds < 2 || rng() < 0.55;
    state.lasers.push(createLaserBeam(state, aimAtPlayer, rng));

    // Add an extra cross-beam at higher survival times
    if (state.survivalSeconds >= 10 && rng() < 0.45) {
      state.lasers.push(createLaserBeam(state, false, rng));
    }

    const difficulty = clamp(state.survivalSeconds / 35, 0, 1);
    const interval = 1.15 - difficulty * 0.55;
    state.spawnTimer = Math.max(0.48, interval + (rng() - 0.5) * 0.14);
  }

  return result;
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Laser Dodge cabinet.
 */
export class LaserDodgeMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: LaserDodgeState;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private leftPressed = false;
  private rightPressed = false;
  private upPressed = false;
  private downPressed = false;
  private elapsed = 0;
  private popups: OrbPopup[] = [];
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

    if (lower === 'a' || lower === 'arrowleft') {
      event.preventDefault();
      this.leftPressed = true;
    } else if (lower === 'd' || lower === 'arrowright') {
      event.preventDefault();
      this.rightPressed = true;
    } else if (lower === 'w' || lower === 'arrowup') {
      event.preventDefault();
      this.upPressed = true;
    } else if (lower === 's' || lower === 'arrowdown') {
      event.preventDefault();
      this.downPressed = true;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const lower = event.key.toLowerCase();
    if (lower === 'a' || lower === 'arrowleft') {
      this.leftPressed = false;
    } else if (lower === 'd' || lower === 'arrowright') {
      this.rightPressed = false;
    } else if (lower === 'w' || lower === 'arrowup') {
      this.upPressed = false;
    } else if (lower === 's' || lower === 'arrowdown') {
      this.downPressed = false;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.leftPressed = false;
    this.rightPressed = false;
    this.upPressed = false;
    this.downPressed = false;
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
    this.state = createLaserDodgeState();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'LASER DODGE // GRID-99',
      accentColor: '#ef4444',
      canvasWidth: this.state.width,
      canvasHeight: this.state.height,
      primaryStatLabel: 'TIME',
      initialPrimaryStatValue: '0.0s',
      footerText: 'SPACE TO START  •  WASD / ARROWS TO DODGE  •  GRAB GOLD ORBS  •  ESC TO FORFEIT',
      onActionClick: () => {
        this.handleEscape();
      },
    });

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
    this.elapsed += clampedDt;

    this.popups = this.popups
      .map((popup) => ({
        ...popup,
        y: popup.y - 36 * clampedDt,
        ttl: popup.ttl - clampedDt,
      }))
      .filter((popup) => popup.ttl > 0);

    if (!this.started || this.state.gameOver) {
      this.render();
      return;
    }

    const prevOrbX = this.state.orbX;
    const prevOrbY = this.state.orbY;
    const moveX = ((this.rightPressed ? 1 : 0) - (this.leftPressed ? 1 : 0)) as -1 | 0 | 1;
    const moveY = ((this.downPressed ? 1 : 0) - (this.upPressed ? 1 : 0)) as -1 | 0 | 1;

    const stepRes = stepLaserDodge(this.state, clampedDt, moveX, moveY);

    if (stepRes.orbCollected) {
      this.sound.playSnakeEat();
      this.popups.push({
        x: prevOrbX,
        y: prevOrbY - 10,
        text: `+${LASER_DODGE_CONFIG.ticketsPerOrb}`,
        ttl: 0.75,
      });
    }

    if (stepRes.hitLaser || stepRes.gameOver) {
      this.sound.playLose();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    }

    this.syncHeader();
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
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.leftPressed = false;
    this.rightPressed = false;
    this.upPressed = false;
    this.downPressed = false;
    this.popups = [];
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
    this.frame.setPrimaryStat(`${this.state.survivalSeconds.toFixed(1)}s`);
    this.frame.setTickets(this.state.baseTickets);
    this.frame.setHint(
      `1 LIFE  •  ORBS: ${this.state.orbsCollected} (+${LASER_DODGE_CONFIG.ticketsPerOrb})  •  +${LASER_DODGE_CONFIG.ticketsPerSecond}/SEC`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    const canvas = frame?.canvas;
    if (!frame || !ctx || !canvas) return;

    const { width, height } = this.state;

    // Dark crimson arena backdrop
    ctx.fillStyle = '#0d0408';
    ctx.fillRect(0, 0, width, height);

    // Subtle tactical grid
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 32; x < width; x += 32) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 32; y < height; y += 32) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Arena inner border
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(
      ARENA_MARGIN,
      ARENA_MARGIN,
      width - ARENA_MARGIN * 2,
      height - ARENA_MARGIN * 2,
    );

    // Telegraphed warning beams first, then lethal active beams
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 22);
    for (const laser of this.state.lasers) {
      if (laser.phase === 'warning') {
        ctx.save();
        ctx.strokeStyle = pulse > 0.5 ? 'rgba(250, 204, 21, 0.85)' : 'rgba(239, 68, 68, 0.78)';
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        if (laser.axis === 'horizontal') {
          ctx.moveTo(ARENA_MARGIN, laser.position);
          ctx.lineTo(width - ARENA_MARGIN, laser.position);
        } else {
          ctx.moveTo(laser.position, ARENA_MARGIN);
          ctx.lineTo(laser.position, height - ARENA_MARGIN);
        }
        ctx.stroke();

        // Emitter warning indicators on arena walls
        ctx.setLineDash([]);
        ctx.fillStyle = '#facc15';
        if (laser.axis === 'horizontal') {
          ctx.fillRect(2, laser.position - 5, 10, 10);
          ctx.fillRect(width - 12, laser.position - 5, 10, 10);
        } else {
          ctx.fillRect(laser.position - 5, 2, 10, 10);
          ctx.fillRect(laser.position - 5, height - 12, 10, 10);
        }
        ctx.restore();
      } else if (laser.phase === 'active') {
        ctx.save();
        // Outer crimson lethal beam
        ctx.fillStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 18;
        if (laser.axis === 'horizontal') {
          ctx.fillRect(
            ARENA_MARGIN,
            laser.position - laser.halfWidth,
            width - ARENA_MARGIN * 2,
            laser.halfWidth * 2,
          );
        } else {
          ctx.fillRect(
            laser.position - laser.halfWidth,
            ARENA_MARGIN,
            laser.halfWidth * 2,
            height - ARENA_MARGIN * 2,
          );
        }

        // Bright white-hot core
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fef2f2';
        const coreHalf = Math.max(3, laser.halfWidth * 0.42);
        if (laser.axis === 'horizontal') {
          ctx.fillRect(
            ARENA_MARGIN,
            laser.position - coreHalf,
            width - ARENA_MARGIN * 2,
            coreHalf * 2,
          );
        } else {
          ctx.fillRect(
            laser.position - coreHalf,
            ARENA_MARGIN,
            coreHalf * 2,
            height - ARENA_MARGIN * 2,
          );
        }
        ctx.restore();
      }
    }

    // Golden ticket orb
    const orbPulse = 1 + 0.14 * Math.sin(this.elapsed * 6);
    ctx.save();
    ctx.fillStyle = '#facc15';
    ctx.shadowColor = '#f59e0b';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(this.state.orbX, this.state.orbY, this.state.orbRadius * orbPulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.arc(this.state.orbX - 3, this.state.orbY - 3, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Player runner
    ctx.save();
    ctx.fillStyle = this.state.gameOver ? '#ef4444' : '#38bdf8';
    ctx.shadowColor = this.state.gameOver ? '#ef4444' : '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(this.state.playerX, this.state.playerY, this.state.playerRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.state.playerX, this.state.playerY, this.state.playerRadius - 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Floating orb popups
    for (const popup of this.popups) {
      ctx.save();
      ctx.globalAlpha = clamp(popup.ttl * 1.4, 0, 1);
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 14px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(popup.text, popup.x, popup.y);
      ctx.restore();
    }

    // CRT scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < height; y += 4) {
      ctx.fillRect(0, y, width, 1);
    }

    if (!this.started && !this.state.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'WASD / ARROWS TO DODGE ACTIVE LASERS\nDASHED LINES ARE WARNINGS  •  GRAB GOLD ORBS',
      );
    }

    if (this.state.gameOver) {
      frame.drawGameOverBanner(
        'VAPORIZED',
        `TIME: ${this.state.survivalSeconds.toFixed(1)}s  •  ORBS: ${this.state.orbsCollected}  •  +${this.state.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
