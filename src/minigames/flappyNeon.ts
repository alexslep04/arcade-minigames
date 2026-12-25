import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

interface LaserGate {
  x: number;
  gapY: number;
  gapHeight: number;
  passed: boolean;
}

interface TrailDot {
  x: number;
  y: number;
  life: number;
}

interface FloatingNote {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const FLOOR_HEIGHT = 28;
const CEILING_Y = 8;

const BIRD_X = 128;
const BIRD_RADIUS = 12;
const GRAVITY = 780;
const FLAP_VELOCITY = -275;
const MAX_FALL_SPEED = 420;

const GATE_WIDTH = 54;
const GATE_SPACING = 215;
const BASE_SCROLL_SPEED = 158;
const MAX_SCROLL_SPEED = 220;
const BASE_GAP_HEIGHT = 136;
const MIN_GAP_HEIGHT = 108;

const TICKETS_PER_GATE = 8;
const MILESTONE_5_BONUS = 15;
const MILESTONE_10_BONUS = 25;

/**
 * 1-life Flappy Neon laser-gate arcade minigame mounted inside ArcadeFrame.
 */
export class FlappyNeonMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private birdY = BOARD_HEIGHT * 0.46;
  private birdVy = 0;
  private gates: LaserGate[] = [];
  private trail: TrailDot[] = [];
  private popups: FloatingNote[] = [];

  private gatesCleared = 0;
  private baseTickets = 0;
  private scrollOffset = 0;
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
        this.flap();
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

    if (!event.repeat && (isSpace || lower === 'w' || lower === 'arrowup')) {
      event.preventDefault();
      this.flap();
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
    this.flap();
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
    this.seedInitialGates();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'FLAPPY NEON // PULSE-88',
      accentColor: '#f472b6',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'GATES',
      initialPrimaryStatValue: '0',
      footerText:
        'SPACE TO START  •  SPACE / W / UP / CLICK TO FLAP  •  ESC TO FORFEIT',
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

  private flap(): void {
    if (this.gameOver) return;
    this.birdVy = FLAP_VELOCITY;
    this.sound.playStep();
  }

  private createGate(x: number, difficultyIndex: number): LaserGate {
    const gapHeight = Math.max(MIN_GAP_HEIGHT, BASE_GAP_HEIGHT - difficultyIndex * 2);
    const minCenter = CEILING_Y + gapHeight / 2 + 34;
    const maxCenter = BOARD_HEIGHT - FLOOR_HEIGHT - gapHeight / 2 - 34;
    const gapY = minCenter + Math.random() * Math.max(20, maxCenter - minCenter);
    return {
      x,
      gapY,
      gapHeight,
      passed: false,
    };
  }

  private seedInitialGates(): void {
    this.gates = [];
    for (let i = 0; i < 3; i++) {
      this.gates.push(this.createGate(BOARD_WIDTH + 80 + i * GATE_SPACING, i));
    }
  }

  private stepSimulation(dt: number): void {
    const scrollSpeed = Math.min(
      MAX_SCROLL_SPEED,
      BASE_SCROLL_SPEED + this.gatesCleared * 3.5,
    );
    this.scrollOffset = (this.scrollOffset + scrollSpeed * dt) % 40;

    // 1. Bird physics
    this.birdVy = Math.min(MAX_FALL_SPEED, this.birdVy + GRAVITY * dt);
    this.birdY += this.birdVy * dt;

    // Trail
    this.trail.push({ x: BIRD_X - 8, y: this.birdY, life: 0.3 });
    this.trail = this.trail
      .map((t) => ({ x: t.x - scrollSpeed * dt, y: t.y, life: t.life - dt }))
      .filter((t) => t.life > 0);

    // Popups
    this.popups = this.popups
      .map((p) => ({ ...p, y: p.y - 36 * dt, life: p.life - dt }))
      .filter((p) => p.life > 0);

    // 2. Move gates & check scoring
    let scoreChanged = false;
    for (const gate of this.gates) {
      gate.x -= scrollSpeed * dt;
      if (!gate.passed && gate.x + GATE_WIDTH / 2 < BIRD_X) {
        gate.passed = true;
        this.gatesCleared += 1;
        this.sound.playPoint();
        this.baseTickets += TICKETS_PER_GATE;
        scoreChanged = true;

        this.popups.push({
          x: BIRD_X + 18,
          y: this.birdY - 18,
          text: `+${TICKETS_PER_GATE}`,
          color: '#f9a8d4',
          life: 0.75,
        });

        if (this.gatesCleared === 5) {
          this.baseTickets += MILESTONE_5_BONUS;
          this.popups.push({
            x: BOARD_WIDTH / 2,
            y: 110,
            text: `5 GATES! +${MILESTONE_5_BONUS}`,
            color: '#fde047',
            life: 1.1,
          });
        } else if (this.gatesCleared === 10) {
          this.baseTickets += MILESTONE_10_BONUS;
          this.popups.push({
            x: BOARD_WIDTH / 2,
            y: 110,
            text: `10 GATES! +${MILESTONE_10_BONUS}`,
            color: '#fde047',
            life: 1.1,
          });
        }
      }
    }

    // Recycle off-screen gates
    if (this.gates.length > 0 && this.gates[0].x + GATE_WIDTH < -10) {
      this.gates.shift();
      const rightmostX = this.gates.reduce((max, g) => Math.max(max, g.x), BOARD_WIDTH);
      this.gates.push(
        this.createGate(rightmostX + GATE_SPACING, this.gatesCleared + this.gates.length),
      );
    }

    // 3. Collision checks (ceiling, floor, laser pillars)
    const floorY = BOARD_HEIGHT - FLOOR_HEIGHT;
    if (this.birdY - BIRD_RADIUS <= CEILING_Y || this.birdY + BIRD_RADIUS >= floorY) {
      this.birdY = Math.min(floorY - BIRD_RADIUS, Math.max(CEILING_Y + BIRD_RADIUS, this.birdY));
      this.triggerGameOver();
      scoreChanged = true;
    } else {
      for (const gate of this.gates) {
        const withinX =
          BIRD_X + BIRD_RADIUS - 2 > gate.x && BIRD_X - BIRD_RADIUS + 2 < gate.x + GATE_WIDTH;
        if (!withinX) continue;
        const gapTop = gate.gapY - gate.gapHeight / 2;
        const gapBottom = gate.gapY + gate.gapHeight / 2;
        if (this.birdY - BIRD_RADIUS + 2 < gapTop || this.birdY + BIRD_RADIUS - 2 > gapBottom) {
          this.triggerGameOver();
          scoreChanged = true;
          break;
        }
      }
    }

    if (scoreChanged) {
      this.syncHeader();
    }
  }

  private triggerGameOver(): void {
    if (this.gameOver) return;
    this.gameOver = true;
    this.sound.playCrash();
    this.frame?.setActionButton('[ESC] COLLECT', 'continue');
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(String(this.gatesCleared));
    this.frame.setTickets(this.baseTickets);
    const nextMilestone =
      this.gatesCleared < 5
        ? `5-GATE BONUS +${MILESTONE_5_BONUS}`
        : this.gatesCleared < 10
          ? `10-GATE BONUS +${MILESTONE_10_BONUS}`
          : 'ALL MILESTONES CLEARED';
    this.frame.setHint(`1 LIFE  •  +${TICKETS_PER_GATE}/GATE  •  ${nextMilestone}`);
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    const floorY = BOARD_HEIGHT - FLOOR_HEIGHT;

    // Synthwave background
    ctx.fillStyle = '#0c041a';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Subtle background grid
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.1)';
    ctx.lineWidth = 1;
    for (let x = -this.scrollOffset; x < BOARD_WIDTH; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, CEILING_Y);
      ctx.lineTo(x, floorY);
      ctx.stroke();
    }
    for (let y = 48; y < floorY; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(BOARD_WIDTH, y);
      ctx.stroke();
    }

    // Ceiling & floor neon barriers
    ctx.fillStyle = '#1e1b4b';
    ctx.fillRect(0, 0, BOARD_WIDTH, CEILING_Y);
    ctx.fillRect(0, floorY, BOARD_WIDTH, FLOOR_HEIGHT);

    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, CEILING_Y);
    ctx.lineTo(BOARD_WIDTH, CEILING_Y);
    ctx.moveTo(0, floorY);
    ctx.lineTo(BOARD_WIDTH, floorY);
    ctx.stroke();

    // Laser gates
    for (const gate of this.gates) {
      const gapTop = gate.gapY - gate.gapHeight / 2;
      const gapBottom = gate.gapY + gate.gapHeight / 2;
      const color = gate.passed ? '#38bdf8' : '#f472b6';

      ctx.save();
      ctx.fillStyle = gate.passed ? 'rgba(56, 189, 248, 0.2)' : 'rgba(244, 114, 182, 0.22)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;

      // Top pillar
      const topH = Math.max(0, gapTop - CEILING_Y);
      ctx.fillRect(gate.x, CEILING_Y, GATE_WIDTH, topH);
      ctx.strokeRect(gate.x, CEILING_Y, GATE_WIDTH, topH);
      ctx.fillStyle = color;
      ctx.fillRect(gate.x - 4, gapTop - 8, GATE_WIDTH + 8, 8);

      // Bottom pillar
      ctx.fillStyle = gate.passed ? 'rgba(56, 189, 248, 0.2)' : 'rgba(244, 114, 182, 0.22)';
      const botH = Math.max(0, floorY - gapBottom);
      ctx.fillRect(gate.x, gapBottom, GATE_WIDTH, botH);
      ctx.strokeRect(gate.x, gapBottom, GATE_WIDTH, botH);
      ctx.fillStyle = color;
      ctx.fillRect(gate.x - 4, gapBottom, GATE_WIDTH + 8, 8);
      ctx.restore();
    }

    // Bird trail
    for (const dot of this.trail) {
      const alpha = Math.max(0, dot.life / 0.3) * 0.65;
      ctx.fillStyle = `rgba(34, 211, 238, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, 4 * (dot.life / 0.3), 0, Math.PI * 2);
      ctx.fill();
    }

    // Neon bird/drone
    const tilt = Math.max(-0.55, Math.min(0.85, this.birdVy / 380));
    const idleBob = !this.started && !this.gameOver ? Math.sin(this.elapsed * 5) * 6 : 0;
    ctx.save();
    ctx.translate(BIRD_X, this.birdY + idleBob);
    ctx.rotate(tilt);

    ctx.fillStyle = this.gameOver ? '#ef4444' : '#22d3ee';
    ctx.shadowColor = this.gameOver ? '#ef4444' : '#22d3ee';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(0, 0, BIRD_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // Wing
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.ellipse(-3, 2, 7, 4, -0.25, 0, Math.PI * 2);
    ctx.fill();

    // Eye & beak
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(5, -3, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(6.2, -3, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(10, -2);
    ctx.lineTo(17, 1);
    ctx.lineTo(10, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Floating score popups
    for (const note of this.popups) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, note.life * 1.4);
      ctx.fillStyle = note.color;
      ctx.font = 'bold 14px "Courier New", Consolas, monospace';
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
        'SPACE / W / UP / CLICK TO FLAP\n+8/GATE  •  BONUSES AT 5 & 10',
      );
    }

    if (this.gameOver) {
      frame.drawGameOverBanner(
        'SIGNAL LOST',
        `GATES: ${this.gatesCleared}  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
