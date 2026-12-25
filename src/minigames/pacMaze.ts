import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

type Direction = 'up' | 'down' | 'left' | 'right' | 'none';

interface Ghost {
  x: number;
  y: number;
  dir: Direction;
  homeCol: number;
  homeRow: number;
  lastTurnCol: number;
  lastTurnRow: number;
  color: string;
  frightened: boolean;
}

const COLS = 15;
const ROWS = 13;
const TILE = 32;
const BOARD_WIDTH = COLS * TILE; // 480
const BOARD_HEIGHT = ROWS * TILE; // 416

const PLAYER_SPEED = 4.9; // tiles/s
const BASE_GHOST_SPEED = 3.2; // tiles/s
const FRIGHTENED_GHOST_SPEED = 2.1; // tiles/s
const FRIGHTENED_DURATION_S = 6.5;

const TICKETS_PER_DOT = 2;
const TICKETS_PER_GHOST = 15;
const MAZE_CLEAR_BONUS = 30;

// 15x13 compact symmetrical retro maze with zero dead ends, 4 power pellets, 3 ghost spawns, 1 player spawn
const MAZE_TEMPLATE: readonly string[] = [
  '###############',
  '#o.....#.....o#',
  '#.###..#..###.#',
  '#.............#',
  '#.##.##.##.##.#',
  '#....#...#....#',
  '###..#GGG#..###',
  '#.............#',
  '#.##.#####.##.#',
  '#..#.......#..#',
  '#..#.#####.#..#',
  '#o.....P.....o#',
  '###############',
];

const GHOST_COLORS = ['#f43f5e', '#22d3ee', '#f472b6'] as const;

const ALL_DIRS: readonly Direction[] = ['up', 'down', 'left', 'right'];

function dirVector(dir: Direction): { dx: number; dy: number } {
  switch (dir) {
    case 'up':
      return { dx: 0, dy: -1 };
    case 'down':
      return { dx: 0, dy: 1 };
    case 'left':
      return { dx: -1, dy: 0 };
    case 'right':
      return { dx: 1, dy: 0 };
    default:
      return { dx: 0, dy: 0 };
  }
}

function oppositeDir(dir: Direction): Direction {
  switch (dir) {
    case 'up':
      return 'down';
    case 'down':
      return 'up';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
    default:
      return 'none';
  }
}

/**
 * 1-life Pac-Maze arcade minigame on a 15x13 retro neon maze mounted inside ArcadeFrame.
 */
export class PacMazeMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private walls: boolean[][] = [];
  private dots: boolean[][] = [];
  private pellets: boolean[][] = [];
  private remainingDots = 0;

  private playerX = 7;
  private playerY = 11;
  private playerDir: Direction = 'none';
  private queuedDir: Direction = 'left';

  private ghosts: Ghost[] = [];
  private frightenedTimer = 0;

  private level = 1;
  private dotsEaten = 0;
  private ghostsChomped = 0;
  private baseTickets = 0;
  private elapsed = 0;

  private mounted = false;
  private started = false;
  private gameOver = false;
  private finished = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    const isSpace = event.key === ' ' || event.code === 'Space';
    const lower = event.key.toLowerCase();

    if (!this.started) {
      if (isSpace) {
        event.preventDefault();
        this.started = true;
        this.sound.playRoundStart();
        this.render();
      }
      return;
    }

    if (this.gameOver && !event.repeat && (isSpace || event.key === 'Enter')) {
      event.preventDefault();
      this.finishWithResult({
        baseTickets: this.baseTickets,
        completedNaturally: true,
      });
      return;
    }

    if (lower === 'w' || lower === 'arrowup') {
      event.preventDefault();
      this.queuedDir = 'up';
    } else if (lower === 's' || lower === 'arrowdown') {
      event.preventDefault();
      this.queuedDir = 'down';
    } else if (lower === 'a' || lower === 'arrowleft') {
      event.preventDefault();
      this.queuedDir = 'left';
    } else if (lower === 'd' || lower === 'arrowright') {
      event.preventDefault();
      this.queuedDir = 'right';
    }
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
    this.resetMaze();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'PAC-MAZE // CHOMP-80',
      accentColor: '#facc15',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'LEVEL',
      initialPrimaryStatValue: '1',
      footerText:
        'SPACE TO START  •  WASD / ARROWS TO NAVIGATE  •  POWER PELLETS CHOMP GHOSTS  •  ESC FORFEIT',
      onActionClick: () => {
        this.handleEscape();
      },
    });

    this.frame = frame;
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
    if (!this.mounted || this.finished || !Number.isFinite(dt) || dt <= 0) {
      return;
    }

    const clampedDt = Math.min(dt, 0.25);
    this.elapsed += clampedDt;

    if (!this.started || this.gameOver) {
      this.render();
      return;
    }

    this.stepSimulation(clampedDt);
    this.render();
  }

  handleEscape(): void {
    if (!this.mounted || this.finished) return;
    if (this.gameOver) {
      this.finishWithResult({
        baseTickets: this.baseTickets,
        completedNaturally: true,
      });
    } else {
      this.finishWithResult({
        baseTickets: 0,
        completedNaturally: false,
      });
    }
  }

  forceEnd(): MinigameResult {
    this.finished = true;
    return {
      baseTickets: this.baseTickets,
      completedNaturally: false,
    };
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.mountedView?.removeEventListener('keydown', this.handleKeyDown);
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private isWall(col: number, row: number): boolean {
    if (row < 0 || row >= ROWS || col < 0 || col >= COLS) return true;
    return this.walls[row][col];
  }

  private resetMaze(): void {
    this.walls = [];
    this.dots = [];
    this.pellets = [];
    this.ghosts = [];
    this.remainingDots = 0;
    this.frightenedTimer = 0;

    let ghostIdx = 0;
    for (let r = 0; r < ROWS; r++) {
      const wallRow: boolean[] = [];
      const dotRow: boolean[] = [];
      const pelletRow: boolean[] = [];
      const line = MAZE_TEMPLATE[r];

      for (let c = 0; c < COLS; c++) {
        const ch = line[c];
        wallRow.push(ch === '#');
        const hasDot = ch === '.';
        const hasPellet = ch === 'o';
        dotRow.push(hasDot);
        pelletRow.push(hasPellet);
        if (hasDot || hasPellet) {
          this.remainingDots += 1;
        }
        if (ch === 'P') {
          this.playerX = c;
          this.playerY = r;
        } else if (ch === 'G') {
          this.ghosts.push({
            x: c,
            y: r,
            dir: ghostIdx === 0 ? 'left' : ghostIdx === 1 ? 'up' : 'right',
            homeCol: c,
            homeRow: r,
            lastTurnCol: -1,
            lastTurnRow: -1,
            color: GHOST_COLORS[ghostIdx % GHOST_COLORS.length],
            frightened: false,
          });
          ghostIdx += 1;
        }
      }

      this.walls.push(wallRow);
      this.dots.push(dotRow);
      this.pellets.push(pelletRow);
    }

    this.playerDir = 'none';
    this.queuedDir = 'left';
  }

  private stepSimulation(dt: number): void {
    let scoreChanged = false;

    // 1. Frightened timer
    if (this.frightenedTimer > 0) {
      this.frightenedTimer = Math.max(0, this.frightenedTimer - dt);
      if (this.frightenedTimer === 0) {
        for (const ghost of this.ghosts) {
          ghost.frightened = false;
        }
      }
    }

    // 2. Move player
    this.movePlayer(dt);

    // 3. Eat dots / power pellets
    const pCol = Math.round(this.playerX);
    const pRow = Math.round(this.playerY);
    if (
      pRow >= 0 &&
      pRow < ROWS &&
      pCol >= 0 &&
      pCol < COLS &&
      Math.hypot(this.playerX - pCol, this.playerY - pRow) < 0.35
    ) {
      if (this.dots[pRow][pCol]) {
        this.sound.playPellet();
        this.dots[pRow][pCol] = false;
        this.remainingDots -= 1;
        this.dotsEaten += 1;
        this.baseTickets += TICKETS_PER_DOT;
        scoreChanged = true;
      } else if (this.pellets[pRow][pCol]) {
        this.sound.playPowerUp();
        this.pellets[pRow][pCol] = false;
        this.remainingDots -= 1;
        this.dotsEaten += 1;
        this.baseTickets += TICKETS_PER_DOT;
        this.frightenedTimer = FRIGHTENED_DURATION_S;
        for (const ghost of this.ghosts) {
          ghost.frightened = true;
          ghost.dir = oppositeDir(ghost.dir);
          ghost.lastTurnCol = -1;
          ghost.lastTurnRow = -1;
        }
        scoreChanged = true;
      }
    }

    // 4. Move ghosts & check collisions
    const normalSpeed = Math.min(4.6, BASE_GHOST_SPEED + (this.level - 1) * 0.35);
    for (const ghost of this.ghosts) {
      const speed = ghost.frightened ? FRIGHTENED_GHOST_SPEED : normalSpeed;
      this.moveGhost(ghost, speed * dt);

      const dist = Math.hypot(ghost.x - this.playerX, ghost.y - this.playerY);
      if (dist < 0.62) {
        if (ghost.frightened) {
          this.ghostsChomped += 1;
          this.sound.playTargetHit();
          this.baseTickets += TICKETS_PER_GHOST;
          ghost.x = ghost.homeCol;
          ghost.y = ghost.homeRow;
          ghost.lastTurnCol = -1;
          ghost.lastTurnRow = -1;
          ghost.frightened = false;
          ghost.dir = 'up';
          scoreChanged = true;
        } else {
          this.gameOver = true;
          this.sound.playLifeLost();
          this.frame?.setActionButton('[ESC] COLLECT', 'continue');
          scoreChanged = true;
          break;
        }
      }
    }

    // 5. Maze clear progression
    if (!this.gameOver && this.remainingDots <= 0) {
      this.baseTickets += MAZE_CLEAR_BONUS;
      this.sound.playWin();
      this.level += 1;
      this.resetMaze();
      scoreChanged = true;
    }

    if (scoreChanged) {
      this.syncHeader();
    }
  }

  private movePlayer(dt: number): void {
    const step = PLAYER_SPEED * dt;
    const nearestCol = Math.round(this.playerX);
    const nearestRow = Math.round(this.playerY);
    const distToCenter = Math.hypot(this.playerX - nearestCol, this.playerY - nearestRow);

    // Allow instant 180 reversal
    if (this.queuedDir !== 'none' && this.queuedDir === oppositeDir(this.playerDir)) {
      this.playerDir = this.queuedDir;
    }

    // Snap & turn at tile centers
    if (this.queuedDir !== 'none' && distToCenter <= Math.max(0.14, step * 1.1)) {
      const qv = dirVector(this.queuedDir);
      if (!this.isWall(nearestCol + qv.dx, nearestRow + qv.dy)) {
        if (this.queuedDir !== this.playerDir) {
          this.playerX = nearestCol;
          this.playerY = nearestRow;
          this.playerDir = this.queuedDir;
        }
      }
    }

    if (this.playerDir === 'none') return;
    const v = dirVector(this.playerDir);
    const nextX = this.playerX + v.dx * step;
    const nextY = this.playerY + v.dy * step;

    // Check wall ahead of tile center
    const aheadCol = Math.round(this.playerX) + v.dx;
    const aheadRow = Math.round(this.playerY) + v.dy;
    if (this.isWall(aheadCol, aheadRow)) {
      const clampedX = v.dx > 0 ? Math.min(nearestCol, nextX) : v.dx < 0 ? Math.max(nearestCol, nextX) : nearestCol;
      const clampedY = v.dy > 0 ? Math.min(nearestRow, nextY) : v.dy < 0 ? Math.max(nearestRow, nextY) : nearestRow;
      this.playerX = clampedX;
      this.playerY = clampedY;
    } else {
      this.playerX = nextX;
      this.playerY = nextY;
    }
  }

  private moveGhost(ghost: Ghost, step: number): void {
    const nearestCol = Math.round(ghost.x);
    const nearestRow = Math.round(ghost.y);
    const distToCenter = Math.hypot(ghost.x - nearestCol, ghost.y - nearestRow);
    const atNewTile = nearestCol !== ghost.lastTurnCol || nearestRow !== ghost.lastTurnRow;

    if ((atNewTile || ghost.dir === 'none') && distToCenter <= Math.max(0.08, step * 1.05)) {
      const valid = ALL_DIRS.filter((d) => {
        const v = dirVector(d);
        return !this.isWall(nearestCol + v.dx, nearestRow + v.dy);
      });

      const nonReverse = valid.filter((d) => d !== oppositeDir(ghost.dir));
      const choices = nonReverse.length > 0 ? nonReverse : valid;

      if (choices.length > 0) {
        const shouldChoose =
          choices.length > 1 || !valid.includes(ghost.dir) || ghost.dir === 'none';
        if (shouldChoose) {
          ghost.x = nearestCol;
          ghost.y = nearestRow;
          ghost.lastTurnCol = nearestCol;
          ghost.lastTurnRow = nearestRow;

          if (Math.random() < 0.25) {
            ghost.dir = choices[Math.floor(Math.random() * choices.length)];
          } else {
            let bestDir = choices[0];
            let bestScore = ghost.frightened ? -Infinity : Infinity;
            for (const dir of choices) {
              const v = dirVector(dir);
              const nx = nearestCol + v.dx;
              const ny = nearestRow + v.dy;
              const dist = Math.hypot(nx - this.playerX, ny - this.playerY);
              if (ghost.frightened ? dist > bestScore : dist < bestScore) {
                bestScore = dist;
                bestDir = dir;
              }
            }
            ghost.dir = bestDir;
          }
        }
      }
    }

    const v = dirVector(ghost.dir);
    const nextX = ghost.x + v.dx * step;
    const nextY = ghost.y + v.dy * step;
    const aheadCol = nearestCol + v.dx;
    const aheadRow = nearestRow + v.dy;
    if (this.isWall(aheadCol, aheadRow)) {
      ghost.x =
        v.dx > 0 ? Math.min(nearestCol, nextX) : v.dx < 0 ? Math.max(nearestCol, nextX) : nearestCol;
      ghost.y =
        v.dy > 0 ? Math.min(nearestRow, nextY) : v.dy < 0 ? Math.max(nearestRow, nextY) : nearestRow;
      if (Math.hypot(ghost.x - nearestCol, ghost.y - nearestRow) < 0.01) {
        ghost.dir = 'none';
      }
    } else {
      ghost.x = nextX;
      ghost.y = nextY;
    }
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(String(this.level));
    this.frame.setTickets(this.baseTickets);
    this.frame.setHint(
      `1 LIFE  •  DOTS: ${this.dotsEaten}  •  GHOSTS: ${this.ghostsChomped}  •  CLEAR +${MAZE_CLEAR_BONUS}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Dark arcade cabinet floor
    ctx.fillStyle = '#050816';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Draw maze walls, dots, power pellets
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const px = c * TILE;
        const py = r * TILE;

        if (this.walls[r][c]) {
          ctx.fillStyle = '#172554';
          ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
          ctx.strokeStyle = '#3b82f6';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(px + 3, py + 3, TILE - 6, TILE - 6);
        } else if (this.dots[r][c]) {
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(px + TILE / 2, py + TILE / 2, 3, 0, Math.PI * 2);
          ctx.fill();
        } else if (this.pellets[r][c]) {
          const pulse = 6 + Math.sin(this.elapsed * 8) * 1.6;
          ctx.save();
          ctx.fillStyle = '#fde047';
          ctx.shadowColor = '#facc15';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(px + TILE / 2, py + TILE / 2, pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // Draw player (chomping neon Pac)
    const cx = this.playerX * TILE + TILE / 2;
    const cy = this.playerY * TILE + TILE / 2;
    const mouth = 0.14 + Math.abs(Math.sin(this.elapsed * 14)) * 0.48;
    let facing = 0;
    if (this.playerDir === 'left') facing = Math.PI;
    else if (this.playerDir === 'up') facing = -Math.PI / 2;
    else if (this.playerDir === 'down') facing = Math.PI / 2;

    ctx.save();
    ctx.fillStyle = this.gameOver ? '#ef4444' : '#facc15';
    ctx.shadowColor = this.gameOver ? '#ef4444' : '#fde047';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, TILE * 0.4, facing + mouth, facing + Math.PI * 2 - mouth);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Draw ghosts
    for (const ghost of this.ghosts) {
      const gx = ghost.x * TILE + TILE / 2;
      const gy = ghost.y * TILE + TILE / 2;
      const r = TILE * 0.39;
      const flashWhite =
        ghost.frightened && this.frightenedTimer < 2 && Math.floor(this.elapsed * 10) % 2 === 0;
      const bodyColor = ghost.frightened ? (flashWhite ? '#e2e8f0' : '#2563eb') : ghost.color;

      ctx.save();
      ctx.fillStyle = bodyColor;
      ctx.shadowColor = bodyColor;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(gx, gy - 2, r, Math.PI, 0);
      ctx.lineTo(gx + r, gy + r - 1);
      ctx.lineTo(gx + r * 0.4, gy + r - 5);
      ctx.lineTo(gx, gy + r - 1);
      ctx.lineTo(gx - r * 0.4, gy + r - 5);
      ctx.lineTo(gx - r, gy + r - 1);
      ctx.closePath();
      ctx.fill();

      // Eyes
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(gx - 4, gy - 3, 2.8, 0, Math.PI * 2);
      ctx.arc(gx + 4, gy - 3, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ghost.frightened ? '#facc15' : '#0f172a';
      ctx.beginPath();
      ctx.arc(gx - 4, gy - 3, 1.3, 0, Math.PI * 2);
      ctx.arc(gx + 4, gy - 3, 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    for (let y = 0; y < BOARD_HEIGHT; y += 4) {
      ctx.fillRect(0, y, BOARD_WIDTH, 1);
    }

    if (!this.started && !this.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'WASD / ARROWS TO NAVIGATE\nDOTS +2  •  GHOSTS +15  •  CLEAR +30',
      );
    }

    if (this.gameOver) {
      frame.drawGameOverBanner(
        'CAUGHT BY GHOST',
        `LEVEL ${this.level}  •  DOTS: ${this.dotsEaten}  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
