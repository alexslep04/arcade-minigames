import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

interface FloatingNote {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;

const TRACK_X = 48;
const TRACK_WIDTH = 384;
const TRACK_Y = 236;
const TRACK_HEIGHT = 46;

const BASE_CURSOR_SPEED = 0.78;
const SPEED_STEP_PER_ROUND = 0.13;
const MAX_CURSOR_SPEED = 2.4;

const BASE_ZONE_WIDTH = 0.26;
const ZONE_SHRINK_PER_ROUND = 0.018;
const MIN_ZONE_WIDTH = 0.068;
const PERFECT_RATIO = 0.32;

const HIT_TICKETS = 30;
const PERFECT_BONUS_TICKETS = 15;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 1-life Reaction Rush timing-bar arcade minigame mounted inside ArcadeFrame.
 */
export class ReactionRushMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private round = 1;
  private hits = 0;
  private perfects = 0;
  private baseTickets = 0;

  private cursorPos = 0.12;
  private cursorDir = 1;
  private zoneCenter = 0.5;
  private zoneWidth = BASE_ZONE_WIDTH;

  private cursorTrail: number[] = [];
  private particles: BurstParticle[] = [];
  private popups: FloatingNote[] = [];
  private flashTimer = 0;
  private flashColor = '#facc15';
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

    if (isSpace && !event.repeat) {
      event.preventDefault();
      this.evaluateStrike();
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
    this.evaluateStrike();
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'REACTION RUSH // REFLEX-90',
      accentColor: '#facc15',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'ROUND',
      initialPrimaryStatValue: '1',
      footerText: `SPACE TO START  •  SPACE / CLICK INSIDE ZONE  •  PERFECT CENTER +${PERFECT_BONUS_TICKETS}  •  ESC FORFEIT`,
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

    this.stepEffects(clampedDt);

    if (!this.gameOver) {
      this.stepCursor(clampedDt);
    }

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

  private getCursorSpeed(): number {
    return Math.min(
      MAX_CURSOR_SPEED,
      BASE_CURSOR_SPEED + (this.round - 1) * SPEED_STEP_PER_ROUND,
    );
  }

  private stepCursor(dt: number): void {
    this.cursorPos += this.cursorDir * this.getCursorSpeed() * dt;
    if (this.cursorPos >= 1) {
      this.cursorPos = 1 - (this.cursorPos - 1);
      this.cursorDir = -1;
    } else if (this.cursorPos <= 0) {
      this.cursorPos = -this.cursorPos;
      this.cursorDir = 1;
    }
    this.cursorPos = clamp(this.cursorPos, 0, 1);

    this.cursorTrail.push(this.cursorPos);
    if (this.cursorTrail.length > 10) {
      this.cursorTrail.shift();
    }
  }

  private stepEffects(dt: number): void {
    this.flashTimer = Math.max(0, this.flashTimer - dt);

    this.particles = this.particles
      .map((p) => ({
        ...p,
        x: p.x + p.vx * dt,
        y: p.y + p.vy * dt,
        life: p.life - dt,
      }))
      .filter((p) => p.life > 0);

    this.popups = this.popups
      .map((n) => ({
        ...n,
        y: n.y - 40 * dt,
        life: n.life - dt,
      }))
      .filter((n) => n.life > 0);
  }

  private evaluateStrike(): void {
    if (this.gameOver) return;

    const dist = Math.abs(this.cursorPos - this.zoneCenter);
    const halfZone = this.zoneWidth / 2;
    const cursorX = TRACK_X + this.cursorPos * TRACK_WIDTH;
    const trackMidY = TRACK_Y + TRACK_HEIGHT / 2;

    if (dist <= halfZone) {
      const isPerfect = dist <= halfZone * PERFECT_RATIO;
      const earned = HIT_TICKETS + (isPerfect ? PERFECT_BONUS_TICKETS : 0);

      this.hits += 1;
      this.sound.playCorrect();
      this.sound.playRoundStart();
      if (isPerfect) this.perfects += 1;
      this.baseTickets += earned;
      this.round += 1;

      this.flashTimer = 0.24;
      this.flashColor = isPerfect ? '#fde047' : '#22d3ee';

      this.popups.push({
        x: cursorX,
        y: TRACK_Y - 18,
        text: isPerfect ? `PERFECT! +${earned}` : `HIT +${earned}`,
        color: isPerfect ? '#fde047' : '#38bdf8',
        life: 0.9,
      });

      this.spawnBurst(cursorX, trackMidY, isPerfect ? '#fde047' : '#22d3ee', 14);
      this.prepareNextRound();
      this.syncHeader();
      this.render();
    } else {
      this.sound.playWrong();
      this.flashTimer = 0.35;
      this.flashColor = '#ef4444';
      this.spawnBurst(cursorX, trackMidY, '#ef4444', 18);
      this.gameOver = true;
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      this.syncHeader();
      this.render();
    }
  }

  private prepareNextRound(): void {
    this.zoneWidth = Math.max(
      MIN_ZONE_WIDTH,
      BASE_ZONE_WIDTH - (this.round - 1) * ZONE_SHRINK_PER_ROUND,
    );
    const margin = this.zoneWidth / 2 + 0.08;
    const minCenter = margin;
    const maxCenter = 1 - margin;

    // Pick a new zone center with a fair gap from current cursor position
    let candidate = 0.5;
    for (let attempt = 0; attempt < 8; attempt++) {
      candidate = minCenter + Math.random() * Math.max(0.05, maxCenter - minCenter);
      if (Math.abs(candidate - this.cursorPos) >= 0.22) {
        break;
      }
    }
    this.zoneCenter = clamp(candidate, minCenter, maxCenter);
    this.cursorDir = this.cursorPos < this.zoneCenter ? 1 : -1;
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.3;
      const speed = 70 + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color,
        life: 0.35 + Math.random() * 0.2,
      });
    }
  }

  private syncHeader(): void {
    if (!this.frame) return;
    const speedMult = (this.getCursorSpeed() / BASE_CURSOR_SPEED).toFixed(1);
    this.frame.setPrimaryStat(String(this.round));
    this.frame.setTickets(this.baseTickets);
    this.frame.setHint(
      `1 LIFE  •  SPEED ${speedMult}x  •  PERFECTS: ${this.perfects}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Deep synthwave backdrop
    ctx.fillStyle = '#09071a';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Subtle grid
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.08)';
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

    // Impact screen flash
    if (this.flashTimer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.22, this.flashTimer * 0.7);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);
      ctx.restore();
    }

    // Top telemetry readout
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 20px "Courier New", Consolas, monospace';
    ctx.fillText(`ROUND ${this.round}`, BOARD_WIDTH / 2, 92);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px "Courier New", Consolas, monospace';
    const zonePct = Math.round(this.zoneWidth * 100);
    ctx.fillText(
      `TARGET ZONE: ${zonePct}%  •  HITS: ${this.hits}  •  PERFECTS: ${this.perfects}`,
      BOARD_WIDTH / 2,
      122,
    );
    ctx.restore();

    // Round progress pips (up to 12)
    const pipCount = 12;
    const pipSpacing = 22;
    const pipStartX = BOARD_WIDTH / 2 - ((pipCount - 1) * pipSpacing) / 2;
    for (let i = 0; i < pipCount; i++) {
      const px = pipStartX + i * pipSpacing;
      const py = 154;
      const cleared = i < this.hits;
      ctx.save();
      ctx.fillStyle = cleared ? '#facc15' : '#1e293b';
      ctx.strokeStyle = cleared ? '#fde047' : '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Main track housing
    ctx.save();
    ctx.fillStyle = '#111827';
    ctx.fillRect(TRACK_X, TRACK_Y, TRACK_WIDTH, TRACK_HEIGHT);

    // Tick marks along track
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 16; i++) {
      const tx = TRACK_X + (TRACK_WIDTH * i) / 16;
      ctx.beginPath();
      ctx.moveTo(tx, TRACK_Y + 4);
      ctx.lineTo(tx, TRACK_Y + 12);
      ctx.moveTo(tx, TRACK_Y + TRACK_HEIGHT - 12);
      ctx.lineTo(tx, TRACK_Y + TRACK_HEIGHT - 4);
      ctx.stroke();
    }

    // Target zone
    const zonePxWidth = this.zoneWidth * TRACK_WIDTH;
    const zoneLeft = TRACK_X + this.zoneCenter * TRACK_WIDTH - zonePxWidth / 2;
    const pulse = 0.85 + Math.sin(this.elapsed * 7) * 0.15;

    ctx.fillStyle = `rgba(34, 211, 238, ${(0.28 * pulse).toFixed(2)})`;
    ctx.fillRect(zoneLeft, TRACK_Y + 2, zonePxWidth, TRACK_HEIGHT - 4);

    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 10;
    ctx.strokeRect(zoneLeft, TRACK_Y + 2, zonePxWidth, TRACK_HEIGHT - 4);

    // Perfect center strip
    const perfectPxWidth = zonePxWidth * PERFECT_RATIO;
    const perfectLeft = TRACK_X + this.zoneCenter * TRACK_WIDTH - perfectPxWidth / 2;
    ctx.fillStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.shadowColor = '#facc15';
    ctx.shadowBlur = 12;
    ctx.fillRect(perfectLeft, TRACK_Y + 2, perfectPxWidth, TRACK_HEIGHT - 4);

    // Outer track frame
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(TRACK_X, TRACK_Y, TRACK_WIDTH, TRACK_HEIGHT);
    ctx.restore();

    // Cursor trail
    for (let i = 0; i < this.cursorTrail.length; i++) {
      const alpha = ((i + 1) / this.cursorTrail.length) * 0.35;
      const tx = TRACK_X + this.cursorTrail[i] * TRACK_WIDTH;
      ctx.fillStyle = `rgba(244, 114, 182, ${alpha.toFixed(2)})`;
      ctx.fillRect(tx - 2, TRACK_Y + 4, 4, TRACK_HEIGHT - 8);
    }

    // Oscillating cursor needle
    const cursorX = TRACK_X + this.cursorPos * TRACK_WIDTH;
    ctx.save();
    ctx.fillStyle = this.gameOver ? '#ef4444' : '#ffffff';
    ctx.shadowColor = this.gameOver ? '#ef4444' : '#f472b6';
    ctx.shadowBlur = 14;
    ctx.fillRect(cursorX - 3, TRACK_Y - 12, 6, TRACK_HEIGHT + 24);

    // Top & bottom indicator triangles
    ctx.fillStyle = this.gameOver ? '#ef4444' : '#f472b6';
    ctx.beginPath();
    ctx.moveTo(cursorX, TRACK_Y - 10);
    ctx.lineTo(cursorX - 8, TRACK_Y - 22);
    ctx.lineTo(cursorX + 8, TRACK_Y - 22);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cursorX, TRACK_Y + TRACK_HEIGHT + 10);
    ctx.lineTo(cursorX - 8, TRACK_Y + TRACK_HEIGHT + 22);
    ctx.lineTo(cursorX + 8, TRACK_Y + TRACK_HEIGHT + 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Legend below track
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '12px "Courier New", Consolas, monospace';
    ctx.fillText(
      `CYAN ZONE: +${HIT_TICKETS} TICKETS   •   GOLD CORE: +${HIT_TICKETS + PERFECT_BONUS_TICKETS} TICKETS`,
      BOARD_WIDTH / 2,
      344,
    );
    ctx.fillStyle = '#f87171';
    ctx.fillText('1 MISS OUTSIDE ZONE = GAME OVER', BOARD_WIDTH / 2, 368);
    ctx.restore();

    // Burst particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life * 2);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating score popups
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
        `HIT SPACE / CLICK INSIDE THE NEON ZONE\n+${HIT_TICKETS} HIT  •  +${PERFECT_BONUS_TICKETS} PERFECT CENTER  •  1 MISS = OUT`,
      );
    }

    if (this.gameOver) {
      frame.drawGameOverBanner(
        'OUT OF ZONE',
        `ROUNDS: ${this.hits}  •  PERFECTS: ${this.perfects}  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
