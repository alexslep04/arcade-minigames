import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

interface CentipedeSegment {
  x: number;
  y: number;
  dir: 1 | -1;
  row: number;
  isHead: boolean;
}

interface LaserBolt {
  x: number;
  y: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

const COLS = 20;
const ROWS = 21;
const CELL = 24;
const BOARD_WIDTH = COLS * CELL; // 480
const BOARD_HEIGHT = ROWS * CELL; // 504

const PLAYER_MIN_Y = (ROWS - 4) * CELL + 12;
const PLAYER_MAX_Y = BOARD_HEIGHT - 14;
const PLAYER_RADIUS = 10;
const PLAYER_SPEED = 270;

const BOLT_SPEED = 560;
const FIRE_COOLDOWN_S = 0.16;
const MAX_BOLTS = 4;

const SEGMENT_RADIUS = 10;
const SEGMENT_TICKETS = 3;
const WAVE_CLEAR_BONUS = 20;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

/**
 * 1-life Neon Centipede Zap arcade minigame mounted inside ArcadeFrame.
 */
export class CentipedeZapMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private playerX = BOARD_WIDTH / 2;
  private playerY = BOARD_HEIGHT - 24;

  // Map from "col,row" -> remaining HP (1..3)
  private mushrooms = new Map<string, number>();
  private chains: CentipedeSegment[][] = [];
  private bolts: LaserBolt[] = [];
  private sparks: Spark[] = [];

  private wave = 1;
  private baseTickets = 0;
  private fireCooldown = 0;
  private elapsed = 0;

  private leftPressed = false;
  private rightPressed = false;
  private upPressed = false;
  private downPressed = false;
  private firePressed = false;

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
        this.syncHeader();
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
    } else if (isSpace) {
      event.preventDefault();
      this.firePressed = true;
      if (!event.repeat) {
        this.tryFire();
      }
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const isSpace = event.key === ' ' || event.code === 'Space';
    const lower = event.key.toLowerCase();

    if (lower === 'a' || lower === 'arrowleft') this.leftPressed = false;
    else if (lower === 'd' || lower === 'arrowright') this.rightPressed = false;
    else if (lower === 'w' || lower === 'arrowup') this.upPressed = false;
    else if (lower === 's' || lower === 'arrowdown') this.downPressed = false;
    else if (isSpace) this.firePressed = false;
  };

  private readonly handleWindowBlur = (): void => {
    this.leftPressed = false;
    this.rightPressed = false;
    this.upPressed = false;
    this.downPressed = false;
    this.firePressed = false;
  };

  private readonly handleCanvasMouseDown = (event: MouseEvent): void => {
    if (!this.mounted || this.finished || !this.started) return;
    if (typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    if (this.gameOver) {
      this.finishWithResult({
        baseTickets: this.baseTickets,
        completedNaturally: true,
      });
      return;
    }
    this.tryFire();
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
    this.seedMushrooms();
    this.spawnWave(1);
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'CENTIPEDE ZAP // BUG-81',
      accentColor: '#84cc16',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'WAVE',
      initialPrimaryStatValue: '1',
      footerText:
        'SPACE TO START  •  WASD/ARROWS MOVE  •  SPACE/CLICK FIRE  •  1 HIT = OUT  •  ESC FORFEIT',
      onActionClick: () => {
        this.handleEscape();
      },
    });

    this.frame = frame;
    this.mountedView = container.ownerDocument.defaultView;

    this.mountedView?.addEventListener('keydown', this.handleKeyDown);
    this.mountedView?.addEventListener('keyup', this.handleKeyUp);
    this.mountedView?.addEventListener('blur', this.handleWindowBlur);
    frame.canvas.addEventListener('mousedown', this.handleCanvasMouseDown);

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
    this.syncHeader();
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
    this.mountedView?.removeEventListener('keyup', this.handleKeyUp);
    this.mountedView?.removeEventListener('blur', this.handleWindowBlur);
    this.frame?.canvas.removeEventListener('mousedown', this.handleCanvasMouseDown);
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.leftPressed = false;
    this.rightPressed = false;
    this.upPressed = false;
    this.downPressed = false;
    this.firePressed = false;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private seedMushrooms(): void {
    this.mushrooms.clear();
    const count = 26;
    for (let i = 0; i < count; i++) {
      const col = Math.floor(Math.random() * COLS);
      const row = 2 + Math.floor(Math.random() * (ROWS - 6));
      this.mushrooms.set(cellKey(col, row), 3);
    }
  }

  private spawnWave(waveNumber: number): void {
    this.wave = waveNumber;
    const length = Math.min(14, 9 + waveNumber);
    const segments: CentipedeSegment[] = [];
    const startCol = Math.floor(COLS / 2);
    for (let i = 0; i < length; i++) {
      segments.push({
        x: (startCol - i) * CELL + CELL / 2,
        y: CELL / 2,
        dir: 1,
        row: 0,
        isHead: i === 0,
      });
    }
    this.chains = [segments];
  }

  private tryFire(): void {
    if (this.fireCooldown > 0 || this.bolts.length >= MAX_BOLTS) return;
    this.fireCooldown = FIRE_COOLDOWN_S;
    this.sound.playShot();
    this.bolts.push({
      x: this.playerX,
      y: this.playerY - PLAYER_RADIUS - 4,
    });
  }

  private spawnSparks(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 50 + Math.random() * 110;
      const maxLife = 0.2 + Math.random() * 0.2;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: maxLife,
        maxLife,
        color,
      });
    }
  }

  private hasMushroomAt(col: number, row: number): boolean {
    return (this.mushrooms.get(cellKey(col, row)) ?? 0) > 0;
  }

  private stepSimulation(dt: number): void {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    // Move player within bottom zone
    let mx = 0;
    let my = 0;
    if (this.leftPressed) mx -= 1;
    if (this.rightPressed) mx += 1;
    if (this.upPressed) my -= 1;
    if (this.downPressed) my += 1;
    const len = Math.hypot(mx, my);
    if (len > 0) {
      this.playerX = clamp(
        this.playerX + (mx / len) * PLAYER_SPEED * dt,
        PLAYER_RADIUS + 4,
        BOARD_WIDTH - PLAYER_RADIUS - 4,
      );
      this.playerY = clamp(
        this.playerY + (my / len) * PLAYER_SPEED * dt,
        PLAYER_MIN_Y,
        PLAYER_MAX_Y,
      );
    }

    if (this.firePressed) {
      this.tryFire();
    }

    // Move sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0) this.sparks.splice(i, 1);
    }

    // Move laser bolts and check collisions
    for (let bIdx = this.bolts.length - 1; bIdx >= 0; bIdx--) {
      const bolt = this.bolts[bIdx];
      bolt.y -= BOLT_SPEED * dt;

      if (bolt.y < -8) {
        this.bolts.splice(bIdx, 1);
        continue;
      }

      // Check mushroom hit
      const col = Math.floor(bolt.x / CELL);
      const row = Math.floor(bolt.y / CELL);
      const key = cellKey(col, row);
      const mushHp = this.mushrooms.get(key);
      if (mushHp !== undefined && mushHp > 0) {
        this.bolts.splice(bIdx, 1);
        if (mushHp <= 1) {
          this.mushrooms.delete(key);
          this.sound.playExplosion();
          this.spawnSparks(col * CELL + CELL / 2, row * CELL + CELL / 2, '#c026d3', 6);
        } else {
          this.mushrooms.set(key, mushHp - 1);
          this.spawnSparks(bolt.x, bolt.y, '#e879f9', 3);
        }
        continue;
      }

      // Check centipede segment hit (splits chain!)
      let hitSegment = false;
      for (let cIdx = 0; cIdx < this.chains.length && !hitSegment; cIdx++) {
        const chain = this.chains[cIdx];
        for (let sIdx = 0; sIdx < chain.length; sIdx++) {
          const seg = chain[sIdx];
          if (Math.hypot(bolt.x - seg.x, bolt.y - seg.y) <= SEGMENT_RADIUS + 4) {
            hitSegment = true;
            this.bolts.splice(bIdx, 1);
            this.baseTickets += SEGMENT_TICKETS;
            this.sound.playTargetHit();
            this.spawnSparks(seg.x, seg.y, '#84cc16', 8);

            // Spawn a mushroom where the segment was destroyed (if inside grid)
            const segCol = clamp(Math.floor(seg.x / CELL), 0, COLS - 1);
            const segRow = clamp(Math.floor(seg.y / CELL), 1, ROWS - 2);
            this.mushrooms.set(cellKey(segCol, segRow), 3);

            // Split the centipede into front and tail
            const front = chain.slice(0, sIdx);
            const tail = chain.slice(sIdx + 1);
            if (tail.length > 0) {
              tail[0].isHead = true;
            }
            this.chains.splice(cIdx, 1);
            if (front.length > 0) this.chains.push(front);
            if (tail.length > 0) this.chains.push(tail);
            break;
          }
        }
      }
    }

    // Wave clear check
    if (this.chains.length === 0) {
      this.baseTickets += WAVE_CLEAR_BONUS;
      this.sound.playWin();
      this.spawnWave(this.wave + 1);
      return;
    }

    // Advance centipede chains
    const segSpeed = 128 + (this.wave - 1) * 18;
    for (const chain of this.chains) {
      for (let i = 0; i < chain.length; i++) {
        const seg = chain[i];
        const nextX = seg.x + seg.dir * segSpeed * dt;
        const hitLeftEdge = seg.dir === -1 && nextX < CELL / 2;
        const hitRightEdge = seg.dir === 1 && nextX > BOARD_WIDTH - CELL / 2;

        const aheadCol = Math.floor((nextX + seg.dir * (SEGMENT_RADIUS - 2)) / CELL);
        const hitMushroom =
          aheadCol >= 0 && aheadCol < COLS && this.hasMushroomAt(aheadCol, seg.row);

        if (hitLeftEdge || hitRightEdge || hitMushroom) {
          seg.dir = seg.dir === 1 ? -1 : 1;
          if (seg.row < ROWS - 1) {
            seg.row += 1;
          } else {
            seg.row = ROWS - 4;
          }
          seg.y = seg.row * CELL + CELL / 2;
        } else {
          seg.x = nextX;
        }

        // Player collision (1 hit = game over)
        if (Math.hypot(seg.x - this.playerX, seg.y - this.playerY) < SEGMENT_RADIUS + PLAYER_RADIUS - 2) {
          this.spawnSparks(this.playerX, this.playerY, '#ef4444', 16);
          this.sound.playExplosion();
          this.sound.playLifeLost();
          this.triggerGameOver();
          return;
        }
      }
    }
  }

  private triggerGameOver(): void {
    this.gameOver = true;
    this.frame?.setActionButton('[SPACE/ESC] CONTINUE', 'continue');
    this.frame?.setHint('BLASTER HIT — PRESS SPACE OR ESC TO COLLECT');
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(String(this.wave));
    this.frame.setTickets(this.baseTickets);
    if (!this.started) {
      this.frame.setHint('PRESS SPACE TO START');
    } else if (!this.gameOver) {
      this.frame.setHint('ZAP THE CENTIPEDE — DON’T GET TOUCHED!');
    }
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Background
    ctx.fillStyle = '#090e09';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Player zone divider line
    ctx.strokeStyle = 'rgba(132, 204, 22, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, PLAYER_MIN_Y - 12);
    ctx.lineTo(BOARD_WIDTH, PLAYER_MIN_Y - 12);
    ctx.stroke();

    // Destructible neon mushrooms
    for (const [key, hp] of this.mushrooms.entries()) {
      const [colStr, rowStr] = key.split(',');
      const cx = Number(colStr) * CELL + CELL / 2;
      const cy = Number(rowStr) * CELL + CELL / 2;
      const capRadius = 5 + hp * 2;
      ctx.fillStyle = hp === 3 ? '#c026d3' : hp === 2 ? '#e879f9' : '#f5d0fe';
      ctx.beginPath();
      ctx.arc(cx, cy - 2, capRadius, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#a3e635';
      ctx.fillRect(cx - 3, cy - 2, 6, 6);
    }

    // Centipede chains
    for (const chain of this.chains) {
      for (const seg of chain) {
        ctx.beginPath();
        ctx.arc(seg.x, seg.y, SEGMENT_RADIUS, 0, Math.PI * 2);
        ctx.fillStyle = seg.isHead ? '#bef264' : '#84cc16';
        ctx.fill();
        ctx.strokeStyle = '#ecfccb';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        if (seg.isHead) {
          ctx.fillStyle = '#090e09';
          ctx.fillRect(seg.x + seg.dir * 3 - 2, seg.y - 4, 3, 3);
          ctx.fillRect(seg.x + seg.dir * 3 - 2, seg.y + 1, 3, 3);
        }
      }
    }

    // Laser bolts
    ctx.fillStyle = '#38bdf8';
    for (const bolt of this.bolts) {
      ctx.fillRect(bolt.x - 2, bolt.y - 8, 4, 14);
    }

    // Player blaster
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(this.playerX, this.playerY - PLAYER_RADIUS - 2);
    ctx.lineTo(this.playerX - PLAYER_RADIUS, this.playerY + PLAYER_RADIUS);
    ctx.lineTo(this.playerX + PLAYER_RADIUS, this.playerY + PLAYER_RADIUS);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Sparks
    for (const s of this.sparks) {
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    }

    if (!this.started) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'WASD/ARROWS MOVE  •  SPACE/CLICK FIRE\n+3 SEGMENT  •  +20 WAVE CLEAR  •  1 HIT = OUT',
      );
    } else if (this.gameOver) {
      frame.drawGameOverBanner(
        'BLASTER DESTROYED',
        `WAVE ${this.wave}  •  TICKETS: ${this.baseTickets}\nPRESS SPACE OR ESC TO CONTINUE`,
      );
    }
  }
}
