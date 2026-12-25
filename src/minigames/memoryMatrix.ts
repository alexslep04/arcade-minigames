import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

type MatrixPhase = 'showing' | 'input' | 'roundClear';

interface FloatingNote {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const GRID_ORIGIN_X = 80;
const GRID_ORIGIN_Y = 98;
const GRID_SIZE_PX = 320;
const TILE_GAP = 10;

const TICKETS_PER_ROUND = 12;

/**
 * 1-life Memory Matrix neon tile-sequence arcade minigame mounted inside ArcadeFrame.
 */
export class MemoryMatrixMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private round = 1;
  private roundsCleared = 0;
  private gridSize = 3;
  private baseTickets = 0;

  private sequence: number[] = [];
  private phase: MatrixPhase = 'showing';
  private showIndex = 0;
  private showTimer = 0;
  private showLit = false;

  private inputIndex = 0;
  private feedbackTile: number | null = null;
  private feedbackColor = '#22d3ee';
  private feedbackTimer = 0;
  private expectedTileOnFail: number | null = null;
  private roundClearTimer = 0;

  private popups: FloatingNote[] = [];
  private elapsed = 0;

  private mounted = false;
  private started = false;
  private gameOver = false;
  private finished = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    const isSpace = event.key === ' ' || event.code === 'Space';

    if (!this.started) {
      if (isSpace) {
        event.preventDefault();
        this.started = true;
        this.startRound(1);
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

    // Number keys 1-9 map to 3x3 grid tiles
    if (
      !event.repeat &&
      !this.gameOver &&
      this.phase === 'input' &&
      this.gridSize === 3 &&
      event.key >= '1' &&
      event.key <= '9'
    ) {
      event.preventDefault();
      const tileIndex = Number(event.key) - 1;
      this.handleTileInput(tileIndex);
    }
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
    if (this.phase !== 'input') return;

    const tileIndex = this.hitTestTile(event);
    if (tileIndex !== null) {
      this.handleTileInput(tileIndex);
    }
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'MEMORY MATRIX // SYNAPSE-9',
      accentColor: '#a855f7',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'ROUND',
      initialPrimaryStatValue: '1',
      footerText:
        'SPACE TO START  •  CLICK TILES OR PRESS 1-9 (3x3)  •  4x4 AT ROUND 5  •  ESC FORFEIT',
      onActionClick: () => {
        this.handleEscape();
      },
    });

    this.frame = frame;
    this.mountedView = container.ownerDocument.defaultView;

    this.mountedView?.addEventListener('keydown', this.handleKeyDown);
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

    if (!this.started) {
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
    this.frame?.canvas.removeEventListener('mousedown', this.handleCanvasMouseDown);
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private getFlashOnDuration(): number {
    return Math.max(0.32, 0.5 - (this.round - 1) * 0.02);
  }

  private getFlashGapDuration(): number {
    return Math.max(0.12, 0.2 - (this.round - 1) * 0.01);
  }

  private startRound(roundNumber: number): void {
    this.round = roundNumber;
    this.sound.playRoundStart();
    this.gridSize = roundNumber >= 5 ? 4 : 3;
    const totalTiles = this.gridSize * this.gridSize;
    const seqLen = roundNumber < 5 ? 2 + roundNumber : 1 + roundNumber;

    this.sequence = [];
    for (let i = 0; i < seqLen; i++) {
      let nextTile = Math.floor(Math.random() * totalTiles);
      // Avoid repeating the exact same tile twice in a row so flashes are clearly readable
      if (i > 0 && nextTile === this.sequence[i - 1]) {
        nextTile = (nextTile + 1 + Math.floor(Math.random() * (totalTiles - 1))) % totalTiles;
      }
      this.sequence.push(nextTile);
    }

    this.phase = 'showing';
    this.showIndex = 0;
    this.showLit = false;
    this.showTimer = 0.45; // brief lead-in before first flash
    this.inputIndex = 0;
    this.feedbackTile = null;
    this.feedbackTimer = 0;
    this.expectedTileOnFail = null;

    this.syncHeader();
  }

  private hitTestTile(event: MouseEvent): number | null {
    const canvas = this.frame?.canvas;
    if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;

    const x = ((event.clientX - rect.left) / rect.width) * BOARD_WIDTH;
    const y = ((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT;

    if (
      x < GRID_ORIGIN_X ||
      x > GRID_ORIGIN_X + GRID_SIZE_PX ||
      y < GRID_ORIGIN_Y ||
      y > GRID_ORIGIN_Y + GRID_SIZE_PX
    ) {
      return null;
    }

    const tileSize = (GRID_SIZE_PX - TILE_GAP * (this.gridSize - 1)) / this.gridSize;
    const step = tileSize + TILE_GAP;
    const col = Math.floor((x - GRID_ORIGIN_X) / step);
    const row = Math.floor((y - GRID_ORIGIN_Y) / step);

    if (col < 0 || col >= this.gridSize || row < 0 || row >= this.gridSize) {
      return null;
    }

    const localX = x - (GRID_ORIGIN_X + col * step);
    const localY = y - (GRID_ORIGIN_Y + row * step);
    if (localX > tileSize || localY > tileSize) {
      return null;
    }

    return row * this.gridSize + col;
  }

  private handleTileInput(tileIndex: number): void {
    if (this.gameOver || this.phase !== 'input') return;

    const expected = this.sequence[this.inputIndex];
    if (tileIndex === expected) {
      this.sound.playCorrect();
      this.feedbackTile = tileIndex;
      this.feedbackColor = '#4ade80';
      this.feedbackTimer = 0.22;
      this.inputIndex += 1;

      if (this.inputIndex >= this.sequence.length) {
        this.roundsCleared += 1;
        this.baseTickets += TICKETS_PER_ROUND;
        this.phase = 'roundClear';
        this.roundClearTimer = 0.85;
        this.popups.push({
          x: BOARD_WIDTH / 2,
          y: 82,
          text:
            this.round === 4
              ? `ROUND CLEAR! +${TICKETS_PER_ROUND} (4x4 NEXT!)`
              : `ROUND CLEAR! +${TICKETS_PER_ROUND}`,
          color: '#fde047',
          life: 1.0,
        });
        this.syncHeader();
      }
      this.render();
    } else {
      this.feedbackTile = tileIndex;
      this.feedbackColor = '#ef4444';
      this.feedbackTimer = 99;
      this.expectedTileOnFail = expected;
      this.sound.playWrong();
      this.gameOver = true;
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      this.syncHeader();
      this.render();
    }
  }

  private stepSimulation(dt: number): void {
    if (this.feedbackTimer > 0 && !this.gameOver) {
      this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
      if (this.feedbackTimer === 0) {
        this.feedbackTile = null;
      }
    }

    this.popups = this.popups
      .map((p) => ({ ...p, y: p.y - 30 * dt, life: p.life - dt }))
      .filter((p) => p.life > 0);

    if (this.gameOver) return;

    if (this.phase === 'showing') {
      this.showTimer -= dt;
      if (this.showTimer <= 0) {
        if (!this.showLit) {
          if (this.showIndex >= this.sequence.length) {
            this.phase = 'input';
            this.inputIndex = 0;
          } else {
            this.showLit = true;
            this.showTimer = this.getFlashOnDuration();
          }
        } else {
          this.showLit = false;
          this.showIndex += 1;
          if (this.showIndex >= this.sequence.length) {
            this.phase = 'input';
            this.inputIndex = 0;
          } else {
            this.showTimer = this.getFlashGapDuration();
          }
        }
      }
    } else if (this.phase === 'roundClear') {
      this.roundClearTimer -= dt;
      if (this.roundClearTimer <= 0) {
        this.startRound(this.round + 1);
      }
    }
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(String(this.round));
    this.frame.setTickets(this.baseTickets);
    const gridLabel = `${this.gridSize}x${this.gridSize}`;
    this.frame.setHint(
      `1 LIFE  •  ${gridLabel} GRID  •  +${TICKETS_PER_ROUND}/ROUND`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Deep synth backdrop
    ctx.fillStyle = '#0a0518';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Subtle background grid
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 32; x < BOARD_WIDTH; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, BOARD_HEIGHT);
      ctx.stroke();
    }
    for (let y = 32; y < BOARD_HEIGHT; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(BOARD_WIDTH, y);
      ctx.stroke();
    }

    // Status header above matrix
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 16px "Courier New", Consolas, monospace';
    if (!this.started) {
      ctx.fillStyle = '#c084fc';
      ctx.fillText('3x3 NEON MEMORY MATRIX', BOARD_WIDTH / 2, 52);
    } else if (this.gameOver) {
      ctx.fillStyle = '#f87171';
      ctx.fillText('SEQUENCE MISMATCH', BOARD_WIDTH / 2, 52);
    } else if (this.phase === 'showing') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(
        `WATCH PATTERN (${Math.min(this.showIndex + 1, this.sequence.length)}/${this.sequence.length})`,
        BOARD_WIDTH / 2,
        52,
      );
    } else if (this.phase === 'input') {
      ctx.fillStyle = '#4ade80';
      ctx.fillText(
        `REPEAT PATTERN (${this.inputIndex}/${this.sequence.length})`,
        BOARD_WIDTH / 2,
        52,
      );
    } else {
      ctx.fillStyle = '#fde047';
      ctx.fillText(`ROUND ${this.round} CLEARED!`, BOARD_WIDTH / 2, 52);
    }
    ctx.restore();

    // Tile matrix
    const tileSize = (GRID_SIZE_PX - TILE_GAP * (this.gridSize - 1)) / this.gridSize;
    const activeShowTile =
      this.started && this.phase === 'showing' && this.showLit
        ? this.sequence[this.showIndex]
        : null;

    for (let row = 0; row < this.gridSize; row++) {
      for (let col = 0; col < this.gridSize; col++) {
        const idx = row * this.gridSize + col;
        const tx = GRID_ORIGIN_X + col * (tileSize + TILE_GAP);
        const ty = GRID_ORIGIN_Y + row * (tileSize + TILE_GAP);

        let fill = '#15102b';
        let stroke = '#581c87';
        let glow = '';

        if (activeShowTile === idx) {
          fill = '#38bdf8';
          stroke = '#e0f2fe';
          glow = '#38bdf8';
        } else if (this.feedbackTile === idx && this.feedbackTimer > 0) {
          fill = this.feedbackColor;
          stroke = '#ffffff';
          glow = this.feedbackColor;
        } else if (this.gameOver && this.expectedTileOnFail === idx) {
          fill = 'rgba(250, 204, 21, 0.45)';
          stroke = '#fde047';
          glow = '#fde047';
        } else if (this.phase === 'roundClear') {
          fill = 'rgba(74, 222, 128, 0.2)';
          stroke = '#4ade80';
        }

        ctx.save();
        if (glow) {
          ctx.shadowColor = glow;
          ctx.shadowBlur = 16;
        }
        ctx.fillStyle = fill;
        ctx.fillRect(tx, ty, tileSize, tileSize);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(tx, ty, tileSize, tileSize);

        // Inner accent bevel
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.strokeRect(tx + 6, ty + 6, tileSize - 12, tileSize - 12);

        // Show 1-9 key hints on 3x3 grid
        if (this.gridSize === 3) {
          ctx.fillStyle =
            activeShowTile === idx || (this.feedbackTile === idx && this.feedbackTimer > 0)
              ? '#0f172a'
              : 'rgba(192, 132, 252, 0.65)';
          ctx.font = 'bold 14px "Courier New", Consolas, monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(String(idx + 1), tx + 10, ty + 8);
        }
        ctx.restore();
      }
    }

    // Sequence progress dots beneath grid
    if (this.started && this.sequence.length > 0) {
      const dotSpacing = Math.min(20, 320 / this.sequence.length);
      const startX = BOARD_WIDTH / 2 - ((this.sequence.length - 1) * dotSpacing) / 2;
      for (let i = 0; i < this.sequence.length; i++) {
        const dx = startX + i * dotSpacing;
        const dy = 446;
        const done =
          this.phase === 'roundClear' ||
          (this.phase === 'input' && i < this.inputIndex);
        const showingNow = this.phase === 'showing' && i === this.showIndex && this.showLit;

        ctx.fillStyle = done ? '#4ade80' : showingNow ? '#38bdf8' : '#312e81';
        ctx.beginPath();
        ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Floating popups
    for (const note of this.popups) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, note.life * 1.4);
      ctx.fillStyle = note.color;
      ctx.font = 'bold 15px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(note.text, note.x, note.y);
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
        'WATCH THE FLASHING TILES & REPEAT\nCLICK OR 1-9 (3x3)  •  +12/ROUND  •  1 MISTAKE = OUT',
      );
    }

    if (this.gameOver) {
      frame.drawGameOverBanner(
        'MEMORY FAULT',
        `CLEARED: ${this.roundsCleared} ROUNDS  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
