import type { SoundManager } from '../audio/sfx';
import { SPACE_SHOOTER_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

export interface SpaceAlien {
  x: number;
  y: number;
  width: number;
  height: number;
  alive: boolean;
  row: number;
}

export interface SpaceBullet {
  x: number;
  y: number;
  vy: number;
  fromPlayer: boolean;
}

export interface SpaceShooterState {
  width: number;
  height: number;
  playerX: number;
  playerY: number;
  playerWidth: number;
  wave: number;
  alienDir: 1 | -1;
  alienSpeed: number;
  aliens: SpaceAlien[];
  bullets: SpaceBullet[];
  fireCooldown: number;
  enemyFireTimer: number;
  aliensDestroyed: number;
  baseTickets: number;
  gameOver: boolean;
}

export interface SpaceShooterStepResult {
  alienHit: boolean;
  waveCleared: boolean;
  playerHit: boolean;
  shotFired: boolean;
  gameOver: boolean;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const PLAYER_WIDTH = 40;
const PLAYER_HALF_HEIGHT = 10;
const PLAYER_Y = BOARD_HEIGHT - 36;
const PLAYER_MARGIN_X = 8;
const PLAYER_SPEED_PX_S = 280;
const PLAYER_FIRE_COOLDOWN_S = 0.24;
const PLAYER_BULLET_SPEED_PX_S = 420;

const ALIEN_ROWS = 3;
const ALIEN_COLS = 6;
const ALIEN_WIDTH = 34;
const ALIEN_HEIGHT = 22;
const ALIEN_GAP_X = 24;
const ALIEN_GAP_Y = 20;
const ALIEN_START_Y = 54;
const ALIEN_EDGE_MARGIN = 16;
const ALIEN_DROP_Y = 18;
const INITIAL_ALIEN_SPEED_PX_S = 48;
const WAVE_ALIEN_SPEED_INCREMENT_PX_S = 14;
const MAX_ALIEN_SPEED_PX_S = 148;

const INITIAL_ENEMY_FIRE_INTERVAL_S = 1.1;
const WAVE_ENEMY_FIRE_SPEEDUP_S = 0.1;
const MIN_ENEMY_FIRE_INTERVAL_S = 0.42;
const INITIAL_ENEMY_BULLET_SPEED_PX_S = 200;
const WAVE_ENEMY_BULLET_INCREMENT_PX_S = 18;
const MAX_ENEMY_BULLET_SPEED_PX_S = 340;

const BULLET_HALF_WIDTH = 3;
const BULLET_HALF_HEIGHT = 6;
const INVASION_CLEARANCE_PX = 12;

const ALIEN_ROW_COLORS = ['#f472b6', '#c084fc', '#38bdf8'] as const;

interface StarPoint {
  x: number;
  y: number;
  size: number;
  phase: number;
}

const STARFIELD: readonly StarPoint[] = Array.from({ length: 42 }, (_, i) => ({
  x: ((i * 97 + 23) % (BOARD_WIDTH - 16)) + 8,
  y: ((i * 151 + 41) % (BOARD_HEIGHT - 40)) + 16,
  size: i % 5 === 0 ? 2 : 1.25,
  phase: i * 0.7,
}));

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getWaveAlienSpeed(wave: number): number {
  return Math.min(
    MAX_ALIEN_SPEED_PX_S,
    INITIAL_ALIEN_SPEED_PX_S + Math.max(0, wave - 1) * WAVE_ALIEN_SPEED_INCREMENT_PX_S,
  );
}

function getEnemyFireInterval(wave: number): number {
  return Math.max(
    MIN_ENEMY_FIRE_INTERVAL_S,
    INITIAL_ENEMY_FIRE_INTERVAL_S - Math.max(0, wave - 1) * WAVE_ENEMY_FIRE_SPEEDUP_S,
  );
}

function getEnemyBulletSpeed(wave: number): number {
  return Math.min(
    MAX_ENEMY_BULLET_SPEED_PX_S,
    INITIAL_ENEMY_BULLET_SPEED_PX_S + Math.max(0, wave - 1) * WAVE_ENEMY_BULLET_INCREMENT_PX_S,
  );
}

function createAlienWave(boardWidth = BOARD_WIDTH): SpaceAlien[] {
  const formationWidth = ALIEN_COLS * ALIEN_WIDTH + (ALIEN_COLS - 1) * ALIEN_GAP_X;
  const startX = (boardWidth - formationWidth) / 2;
  const aliens: SpaceAlien[] = [];

  for (let row = 0; row < ALIEN_ROWS; row++) {
    for (let col = 0; col < ALIEN_COLS; col++) {
      aliens.push({
        x: startX + col * (ALIEN_WIDTH + ALIEN_GAP_X),
        y: ALIEN_START_Y + row * (ALIEN_HEIGHT + ALIEN_GAP_Y),
        width: ALIEN_WIDTH,
        height: ALIEN_HEIGHT,
        alive: true,
        row,
      });
    }
  }

  return aliens;
}

function pickFrontlineShooter(
  aliens: readonly SpaceAlien[],
  rng: () => number,
): SpaceAlien | null {
  const alive = aliens.filter((a) => a.alive);
  if (alive.length === 0) return null;

  // Group by horizontal column bucket (based on rounded x) and pick bottom-most alive alien per column
  const byColumn = new Map<number, SpaceAlien>();
  for (const alien of alive) {
    const colKey = Math.round(alien.x / 20);
    const existing = byColumn.get(colKey);
    if (!existing || alien.y > existing.y) {
      byColumn.set(colKey, alien);
    }
  }

  const shooters = Array.from(byColumn.values());
  const idx = Math.min(shooters.length - 1, Math.max(0, Math.floor(rng() * shooters.length)));
  return shooters[idx] ?? null;
}

/**
 * Creates a fresh 1-life Space Shooter simulation state on a 480x480 playfield.
 */
export function createSpaceShooterState(): SpaceShooterState {
  return {
    width: BOARD_WIDTH,
    height: BOARD_HEIGHT,
    playerX: BOARD_WIDTH / 2,
    playerY: PLAYER_Y,
    playerWidth: PLAYER_WIDTH,
    wave: 1,
    alienDir: 1,
    alienSpeed: getWaveAlienSpeed(1),
    aliens: createAlienWave(BOARD_WIDTH),
    bullets: [],
    fireCooldown: 0,
    enemyFireTimer: getEnemyFireInterval(1),
    aliensDestroyed: 0,
    baseTickets: 0,
    gameOver: false,
  };
}

/**
 * Advances Space Shooter movement, shooting, alien waves, collisions, and 1-life game over checks.
 */
export function stepSpaceShooter(
  state: SpaceShooterState,
  dt: number,
  moveDir: -1 | 0 | 1,
  firing: boolean,
  rng: () => number = Math.random,
): SpaceShooterStepResult {
  const result: SpaceShooterStepResult = {
    alienHit: false,
    waveCleared: false,
    playerHit: false,
    shotFired: false,
    gameOver: state.gameOver,
  };

  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) {
    return result;
  }

  // 1. Move player ship
  const minPlayerX = state.playerWidth / 2 + PLAYER_MARGIN_X;
  const maxPlayerX = state.width - state.playerWidth / 2 - PLAYER_MARGIN_X;
  state.playerX = clamp(state.playerX + moveDir * PLAYER_SPEED_PX_S * dt, minPlayerX, maxPlayerX);

  // 2. Player firing
  state.fireCooldown = Math.max(0, state.fireCooldown - dt);
  if (firing && state.fireCooldown <= 0) {
    state.bullets.push({
      x: state.playerX,
      y: state.playerY - PLAYER_HALF_HEIGHT - 4,
      vy: -PLAYER_BULLET_SPEED_PX_S,
      fromPlayer: true,
    });
    state.fireCooldown = PLAYER_FIRE_COOLDOWN_S;
    result.shotFired = true;
  }

  // 3. Move alive aliens & bounce/drop at edges
  const aliveAliens = state.aliens.filter((a) => a.alive);
  if (aliveAliens.length > 0) {
    const dx = state.alienDir * state.alienSpeed * dt;
    let hitEdge = false;
    for (const alien of aliveAliens) {
      const nextX = alien.x + dx;
      if (
        (state.alienDir > 0 && nextX + alien.width >= state.width - ALIEN_EDGE_MARGIN) ||
        (state.alienDir < 0 && nextX <= ALIEN_EDGE_MARGIN)
      ) {
        hitEdge = true;
        break;
      }
    }

    if (hitEdge) {
      state.alienDir = state.alienDir === 1 ? -1 : 1;
      for (const alien of aliveAliens) {
        alien.y += ALIEN_DROP_Y;
      }
    } else {
      for (const alien of aliveAliens) {
        alien.x += dx;
      }
    }
  }

  // 4. Enemy firing timer
  state.enemyFireTimer -= dt;
  if (state.enemyFireTimer <= 0 && aliveAliens.length > 0) {
    const shooter = pickFrontlineShooter(state.aliens, rng);
    if (shooter) {
      state.bullets.push({
        x: shooter.x + shooter.width / 2,
        y: shooter.y + shooter.height + 2,
        vy: getEnemyBulletSpeed(state.wave),
        fromPlayer: false,
      });
    }
    const baseInterval = getEnemyFireInterval(state.wave);
    state.enemyFireTimer = baseInterval * (0.85 + rng() * 0.3);
  }

  // 5. Advance bullets and resolve collisions
  const remainingBullets: SpaceBullet[] = [];
  const playerLeft = state.playerX - state.playerWidth / 2;
  const playerRight = state.playerX + state.playerWidth / 2;
  const playerTop = state.playerY - PLAYER_HALF_HEIGHT;
  const playerBottom = state.playerY + PLAYER_HALF_HEIGHT;

  for (const bullet of state.bullets) {
    bullet.y += bullet.vy * dt;

    if (bullet.y < -12 || bullet.y > state.height + 12) {
      continue;
    }

    if (bullet.fromPlayer) {
      let consumed = false;
      for (const alien of state.aliens) {
        if (!alien.alive) continue;
        if (
          bullet.x + BULLET_HALF_WIDTH >= alien.x &&
          bullet.x - BULLET_HALF_WIDTH <= alien.x + alien.width &&
          bullet.y + BULLET_HALF_HEIGHT >= alien.y &&
          bullet.y - BULLET_HALF_HEIGHT <= alien.y + alien.height
        ) {
          alien.alive = false;
          state.aliensDestroyed += 1;
          state.baseTickets += SPACE_SHOOTER_CONFIG.ticketsPerAlien;
          result.alienHit = true;
          consumed = true;
          break;
        }
      }
      if (!consumed) {
        remainingBullets.push(bullet);
      }
    } else {
      const hitsPlayer =
        bullet.x + BULLET_HALF_WIDTH >= playerLeft &&
        bullet.x - BULLET_HALF_WIDTH <= playerRight &&
        bullet.y + BULLET_HALF_HEIGHT >= playerTop &&
        bullet.y - BULLET_HALF_HEIGHT <= playerBottom;

      if (hitsPlayer) {
        state.gameOver = true;
        result.playerHit = true;
        result.gameOver = true;
      } else {
        remainingBullets.push(bullet);
      }
    }
  }
  state.bullets = remainingBullets;

  // 6. Check alien invasion line (1-life immediate game over)
  if (!state.gameOver) {
    const invasionY = state.playerY - INVASION_CLEARANCE_PX;
    for (const alien of state.aliens) {
      if (alien.alive && alien.y + alien.height >= invasionY) {
        state.gameOver = true;
        result.playerHit = true;
        result.gameOver = true;
        break;
      }
    }
  }

  // 7. Wave clear progression
  if (!state.gameOver && state.aliens.every((a) => !a.alive)) {
    result.waveCleared = true;
    state.baseTickets += SPACE_SHOOTER_CONFIG.waveClearBonus;
    state.wave += 1;
    state.alienDir = 1;
    state.alienSpeed = getWaveAlienSpeed(state.wave);
    state.aliens = createAlienWave(state.width);
    state.bullets = [];
    state.enemyFireTimer = getEnemyFireInterval(state.wave);
  }

  return result;
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Space Shooter cabinet.
 */
export class SpaceShooterMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: SpaceShooterState;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private leftPressed = false;
  private rightPressed = false;
  private readonly fireKeys = new Set<string>();
  private elapsed = 0;
  private mounted = false;
  private started = false;
  private finished = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    const isSpace = event.key === ' ' || event.code === 'Space';
    const lower = event.key.toLowerCase();

    if (!this.started) {
      if (isSpace) {
        event.preventDefault();
        this.started = true;
        this.fireKeys.add('space');
        this.sound.playUiClick();
        this.render();
      }
      return;
    }

    if (this.state.gameOver && !event.repeat && (isSpace || event.key === 'Enter')) {
      event.preventDefault();
      this.completeNaturally();
      return;
    }

    if (lower === 'a' || lower === 'arrowleft') {
      event.preventDefault();
      this.leftPressed = true;
    } else if (lower === 'd' || lower === 'arrowright') {
      event.preventDefault();
      this.rightPressed = true;
    } else if (isSpace) {
      event.preventDefault();
      this.fireKeys.add('space');
    } else if (lower === 'w' || lower === 'arrowup') {
      event.preventDefault();
      this.fireKeys.add(lower);
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const isSpace = event.key === ' ' || event.code === 'Space';
    const lower = event.key.toLowerCase();

    if (lower === 'a' || lower === 'arrowleft') {
      this.leftPressed = false;
    } else if (lower === 'd' || lower === 'arrowright') {
      this.rightPressed = false;
    } else if (isSpace) {
      this.fireKeys.delete('space');
    } else if (lower === 'w' || lower === 'arrowup') {
      this.fireKeys.delete(lower);
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.leftPressed = false;
    this.rightPressed = false;
    this.fireKeys.clear();
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
    this.state = createSpaceShooterState();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'SPACE SHOOTER // GALACTIC-18',
      accentColor: '#a855f7',
      canvasWidth: this.state.width,
      canvasHeight: this.state.height,
      primaryStatLabel: 'WAVE',
      initialPrimaryStatValue: '1',
      footerText:
        'SPACE TO START  •  A/D OR ARROWS TO MOVE  •  SPACE / W / UP TO FIRE  •  ESC TO FORFEIT',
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

    if (!this.started || this.state.gameOver) {
      this.render();
      return;
    }

    const moveDir = ((this.rightPressed ? 1 : 0) - (this.leftPressed ? 1 : 0)) as -1 | 0 | 1;
    const firing = this.fireKeys.size > 0;
    const stepResult = stepSpaceShooter(this.state, clampedDt, moveDir, firing);

    if (stepResult.shotFired) {
      this.sound.playBrickHit();
    }
    if (stepResult.alienHit) {
      this.sound.playBrickBreak();
    }
    if (stepResult.waveCleared) {
      this.sound.playWin();
    }
    if (stepResult.playerHit || stepResult.gameOver) {
      this.sound.playLose();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    }

    if (stepResult.alienHit || stepResult.waveCleared || stepResult.gameOver) {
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
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.leftPressed = false;
    this.rightPressed = false;
    this.fireKeys.clear();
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
    this.frame.setPrimaryStat(String(this.state.wave));
    this.frame.setTickets(this.state.baseTickets);
    this.frame.setHint(
      `1 LIFE  •  ALIENS: ${this.state.aliensDestroyed}  •  WAVE CLEAR +${SPACE_SHOOTER_CONFIG.waveClearBonus}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    const canvas = frame?.canvas;
    if (!frame || !ctx || !canvas) return;

    const { width, height } = this.state;

    // Deep space background
    ctx.fillStyle = '#060414';
    ctx.fillRect(0, 0, width, height);

    // Subtle twinkling starfield
    for (const star of STARFIELD) {
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(this.elapsed * 2.4 + star.phase));
      ctx.fillStyle = `rgba(216, 180, 254, ${alpha.toFixed(2)})`;
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    // Subtle invasion line near player
    const invasionY = this.state.playerY - INVASION_CLEARANCE_PX;
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(16, invasionY);
    ctx.lineTo(width - 16, invasionY);
    ctx.stroke();

    // Aliens
    const animFrame = Math.floor(this.elapsed * 3) % 2;
    for (const alien of this.state.aliens) {
      if (!alien.alive) continue;
      const color = ALIEN_ROW_COLORS[alien.row % ALIEN_ROW_COLORS.length];
      ctx.save();
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;

      // Retro invader body
      ctx.fillRect(alien.x + 5, alien.y + 3, alien.width - 10, alien.height - 9);
      ctx.fillRect(alien.x + 2, alien.y + 7, alien.width - 4, alien.height - 13);
      // Antennae
      ctx.fillRect(alien.x + 8, alien.y, 4, 4);
      ctx.fillRect(alien.x + alien.width - 12, alien.y, 4, 4);
      // Animated legs
      const legOffset = animFrame === 0 ? 0 : 3;
      ctx.fillRect(alien.x + 4 + legOffset, alien.y + alien.height - 6, 5, 6);
      ctx.fillRect(alien.x + alien.width - 9 - legOffset, alien.y + alien.height - 6, 5, 6);

      // Eyes
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#060414';
      ctx.fillRect(alien.x + 9, alien.y + 8, 4, 4);
      ctx.fillRect(alien.x + alien.width - 13, alien.y + 8, 4, 4);
      ctx.restore();
    }

    // Bullets
    for (const bullet of this.state.bullets) {
      ctx.save();
      if (bullet.fromPlayer) {
        ctx.fillStyle = '#e9d5ff';
        ctx.shadowColor = '#a855f7';
        ctx.shadowBlur = 10;
        ctx.fillRect(bullet.x - 2, bullet.y - 7, 4, 14);
      } else {
        ctx.fillStyle = '#fda4af';
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = 10;
        ctx.fillRect(bullet.x - 2.5, bullet.y - 6, 5, 12);
      }
      ctx.restore();
    }

    // Player starfighter
    const px = this.state.playerX;
    const py = this.state.playerY;
    const halfW = this.state.playerWidth / 2;
    ctx.save();
    ctx.fillStyle = this.state.gameOver ? '#ef4444' : '#a855f7';
    ctx.shadowColor = this.state.gameOver ? '#ef4444' : '#38bdf8';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(px, py - 12);
    ctx.lineTo(px + halfW, py + 8);
    ctx.lineTo(px + 8, py + 5);
    ctx.lineTo(px, py + 10);
    ctx.lineTo(px - 8, py + 5);
    ctx.lineTo(px - halfW, py + 8);
    ctx.closePath();
    ctx.fill();

    // Cockpit highlight
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(px - 3, py - 4, 6, 6);
    ctx.restore();

    // CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < height; y += 4) {
      ctx.fillRect(0, y, width, 1);
    }

    // Start banner
    if (!this.started && !this.state.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'A/D OR ARROWS TO MOVE\nSPACE / W / UP TO FIRE',
      );
    }

    // Game over banner
    if (this.state.gameOver) {
      frame.drawGameOverBanner(
        'SHIP DESTROYED',
        `WAVE ${this.state.wave}  •  ALIENS: ${this.state.aliensDestroyed}  •  +${this.state.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
