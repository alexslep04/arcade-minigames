import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

type LaneType = 'safe' | 'road' | 'water';

interface LaneEntity {
  x: number;
  width: number;
  color: string;
}

interface Lane {
  row: number;
  type: LaneType;
  speed: number; // px/s (signed)
  entities: LaneEntity[];
}

const COLS = 12;
const VISIBLE_ROWS = 12;
const TILE = 40;
const BOARD_WIDTH = COLS * TILE; // 480
const BOARD_HEIGHT = VISIBLE_ROWS * TILE; // 480

const TICKETS_PER_ROW = 6;
const CAR_COLORS = ['#f43f5e', '#fb923c', '#a855f7', '#38bdf8'] as const;

/**
 * 1-life Crossy Lane arcade minigame across neon highway and river-log lanes.
 */
export class CrossyLaneMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private lanes = new Map<number, Lane>();
  private playerX = (COLS / 2) * TILE; // pixel center X
  private playerRow = 0;
  private highestRow = 0;
  private cameraRow = 0;

  private baseTickets = 0;
  private hopPulse = 0;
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

    if (event.repeat) return;

    if (lower === 'w' || lower === 'arrowup') {
      event.preventDefault();
      this.hop(0, 1);
    } else if (lower === 's' || lower === 'arrowdown') {
      event.preventDefault();
      this.hop(0, -1);
    } else if (lower === 'a' || lower === 'arrowleft') {
      event.preventDefault();
      this.hop(-1, 0);
    } else if (lower === 'd' || lower === 'arrowright') {
      event.preventDefault();
      this.hop(1, 0);
    }
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
    this.ensureLanesUpTo(VISIBLE_ROWS + 6);
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'CROSSY LANE // NEON-81',
      accentColor: '#4ade80',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'ROWS',
      initialPrimaryStatValue: '0',
      footerText:
        'SPACE TO START  •  WASD / ARROWS TO HOP  •  RIDE LOGS, DODGE CARS  •  ESC FORFEIT',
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

  private createLane(row: number): Lane {
    if (row <= 1 || row % 6 === 0) {
      return { row, type: 'safe', speed: 0, entities: [] };
    }

    const difficulty = Math.min(1, row / 40);
    const isWater = row % 6 === 4 || row % 6 === 5;
    const dir = row % 2 === 0 ? 1 : -1;

    if (isWater) {
      const speed = dir * (58 + difficulty * 45 + (row % 3) * 14);
      const logWidth = 104 - Math.round(difficulty * 18);
      const count = 2;
      const gap = BOARD_WIDTH / count;
      const entities: LaneEntity[] = [];
      for (let i = 0; i < count; i++) {
        entities.push({
          x: i * gap + ((row * 53) % 70),
          width: logWidth,
          color: '#f59e0b',
        });
      }
      return { row, type: 'water', speed, entities };
    }

    const speed = dir * (78 + difficulty * 85 + (row % 4) * 18);
    const carWidth = row % 3 === 0 ? 74 : 52;
    const count = row > 12 ? 3 : 2;
    const spacing = (BOARD_WIDTH + 120) / count;
    const color = CAR_COLORS[row % CAR_COLORS.length];
    const entities: LaneEntity[] = [];
    for (let i = 0; i < count; i++) {
      entities.push({
        x: i * spacing + ((row * 37) % 60),
        width: carWidth,
        color,
      });
    }
    return { row, type: 'road', speed, entities };
  }

  private ensureLanesUpTo(maxRow: number): void {
    for (let r = 0; r <= maxRow; r++) {
      if (!this.lanes.has(r)) {
        this.lanes.set(r, this.createLane(r));
      }
    }
  }

  private hop(dCol: number, dRow: number): void {
    if (this.gameOver) return;

    const minRow = Math.floor(this.cameraRow);
    const nextRow = Math.max(minRow, this.playerRow + dRow);
    const nextX = Math.max(
      TILE / 2,
      Math.min(BOARD_WIDTH - TILE / 2, this.playerX + dCol * TILE),
    );

    this.playerRow = nextRow;
    this.playerX = nextX;
    this.hopPulse = 0.12;
    this.sound.playStep();

    if (this.playerRow > this.highestRow) {
      const delta = this.playerRow - this.highestRow;
      this.highestRow = this.playerRow;
      this.baseTickets += delta * TICKETS_PER_ROW;
      this.sound.playPoint();
      this.ensureLanesUpTo(this.highestRow + VISIBLE_ROWS + 4);
      this.syncHeader();
    }

    this.checkHazardCollision();
  }

  private stepSimulation(dt: number): void {
    this.hopPulse = Math.max(0, this.hopPulse - dt);

    // Smooth camera follows player upward
    const targetCam = Math.max(0, this.highestRow - 3);
    if (this.cameraRow < targetCam) {
      this.cameraRow = Math.min(targetCam, this.cameraRow + 6 * dt);
    }

    // Move lane entities within visible range
    const minRow = Math.max(0, Math.floor(this.cameraRow) - 1);
    const maxRow = Math.ceil(this.cameraRow) + VISIBLE_ROWS + 2;
    this.ensureLanesUpTo(maxRow);

    for (let r = minRow; r <= maxRow; r++) {
      const lane = this.lanes.get(r);
      if (!lane || lane.speed === 0) continue;
      for (const entity of lane.entities) {
        entity.x += lane.speed * dt;
        if (lane.speed > 0 && entity.x > BOARD_WIDTH + 40) {
          entity.x = -entity.width - 40;
        } else if (lane.speed < 0 && entity.x + entity.width < -40) {
          entity.x = BOARD_WIDTH + 40;
        }
      }
    }

    // Carry player if standing on a river log
    const currentLane = this.lanes.get(this.playerRow);
    if (currentLane && currentLane.type === 'water') {
      const onLog = this.isPlayerOnLog(currentLane);
      if (onLog) {
        this.playerX += currentLane.speed * dt;
      }
    }

    this.checkHazardCollision();
  }

  private isPlayerOnLog(lane: Lane): boolean {
    for (const log of lane.entities) {
      if (this.playerX >= log.x - 4 && this.playerX <= log.x + log.width + 4) {
        return true;
      }
    }
    return false;
  }

  private checkHazardCollision(): void {
    if (this.gameOver) return;

    if (this.playerX < 8 || this.playerX > BOARD_WIDTH - 8) {
      this.triggerGameOver();
      return;
    }

    const lane = this.lanes.get(this.playerRow);
    if (!lane) return;

    if (lane.type === 'road') {
      const halfPlayer = 12;
      for (const car of lane.entities) {
        if (
          this.playerX + halfPlayer > car.x + 2 &&
          this.playerX - halfPlayer < car.x + car.width - 2
        ) {
          this.triggerGameOver();
          return;
        }
      }
    } else if (lane.type === 'water') {
      if (!this.isPlayerOnLog(lane)) {
        this.triggerGameOver();
      }
    }
  }

  private triggerGameOver(): void {
    if (this.gameOver) return;
    this.gameOver = true;
    this.sound.playCrash();
    this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    this.syncHeader();
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(String(this.highestRow));
    this.frame.setTickets(this.baseTickets);
    this.frame.setHint(`1 LIFE  •  +${TICKETS_PER_ROW} TICKETS PER NEW ROW`);
  }

  private rowToScreenY(row: number): number {
    return BOARD_HEIGHT - (row - this.cameraRow + 1) * TILE;
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    ctx.fillStyle = '#05120d';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    const minRow = Math.max(0, Math.floor(this.cameraRow) - 1);
    const maxRow = Math.ceil(this.cameraRow) + VISIBLE_ROWS + 1;

    // Draw lanes
    for (let r = minRow; r <= maxRow; r++) {
      const lane = this.lanes.get(r);
      if (!lane) continue;
      const y = this.rowToScreenY(r);

      if (lane.type === 'safe') {
        ctx.fillStyle = '#0a2419';
        ctx.fillRect(0, y, BOARD_WIDTH, TILE);
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(0, y, BOARD_WIDTH, TILE);
      } else if (lane.type === 'road') {
        ctx.fillStyle = '#111827';
        ctx.fillRect(0, y, BOARD_WIDTH, TILE);
        // Dashed lane line
        ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
        for (let x = 10; x < BOARD_WIDTH; x += 36) {
          ctx.fillRect(x, y + TILE / 2 - 1, 16, 2);
        }
        // Neon cars
        for (const car of lane.entities) {
          ctx.save();
          ctx.fillStyle = car.color;
          ctx.shadowColor = car.color;
          ctx.shadowBlur = 10;
          ctx.fillRect(car.x, y + 7, car.width, TILE - 14);
          // Windshield
          ctx.shadowBlur = 0;
          ctx.fillStyle = '#0f172a';
          const cabX = lane.speed > 0 ? car.x + car.width - 18 : car.x + 6;
          ctx.fillRect(cabX, y + 10, 12, TILE - 20);
          // Headlights
          ctx.fillStyle = '#fef08a';
          const lightX = lane.speed > 0 ? car.x + car.width - 3 : car.x;
          ctx.fillRect(lightX, y + 9, 3, 5);
          ctx.fillRect(lightX, y + TILE - 14, 3, 5);
          ctx.restore();
        }
      } else {
        // Neon river
        ctx.fillStyle = '#082f49';
        ctx.fillRect(0, y, BOARD_WIDTH, TILE);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.beginPath();
        ctx.moveTo(0, y + TILE / 2);
        ctx.lineTo(BOARD_WIDTH, y + TILE / 2);
        ctx.stroke();

        // Floating logs
        for (const log of lane.entities) {
          ctx.save();
          ctx.fillStyle = '#b45309';
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 2;
          ctx.shadowColor = '#f59e0b';
          ctx.shadowBlur = 8;
          ctx.fillRect(log.x, y + 6, log.width, TILE - 12);
          ctx.strokeRect(log.x, y + 6, log.width, TILE - 12);
          ctx.restore();
        }
      }
    }

    // Draw player cyber-frog
    const py = this.rowToScreenY(this.playerRow) + TILE / 2;
    const scale = 1 + this.hopPulse * 2.2;
    ctx.save();
    ctx.translate(this.playerX, py);
    ctx.scale(scale, scale);
    ctx.fillStyle = this.gameOver ? '#ef4444' : '#4ade80';
    ctx.shadowColor = this.gameOver ? '#ef4444' : '#22c55e';
    ctx.shadowBlur = 12;
    ctx.fillRect(-12, -12, 24, 24);
    // Eyes
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#052e16';
    ctx.fillRect(-7, -8, 4, 4);
    ctx.fillRect(3, -8, 4, 4);
    ctx.restore();

    // CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    for (let y = 0; y < BOARD_HEIGHT; y += 4) {
      ctx.fillRect(0, y, BOARD_WIDTH, 1);
    }

    if (!this.started && !this.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'WASD / ARROWS TO HOP\n+6 PER NEW ROW  •  1 LIFE',
      );
    }

    if (this.gameOver) {
      frame.drawGameOverBanner(
        'WIPEOUT',
        `HIGHEST ROW: ${this.highestRow}  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
