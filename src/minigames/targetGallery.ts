import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

type TargetKind = 'normal' | 'golden' | 'bomb';

interface GalleryTarget {
  kind: TargetKind;
  x: number;
  baseY: number;
  y: number;
  vx: number;
  radius: number;
  bobAmp: number;
  bobFreq: number;
  phase: number;
}

interface ShotSpark {
  x: number;
  y: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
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
const GAME_DURATION_S = 35;

const CROSSHAIR_SPEED = 320;
const FIRE_COOLDOWN_S = 0.14;
const LANE_YS = [110, 195, 280, 365] as const;

const NORMAL_TICKETS = 8;
const GOLDEN_TICKETS = 18;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 35-second 1-life Target Gallery shooting arcade minigame mounted inside ArcadeFrame.
 */
export class TargetGalleryMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private targets: GalleryTarget[] = [];
  private sparks: ShotSpark[] = [];
  private popups: FloatingNote[] = [];

  private aimX = BOARD_WIDTH / 2;
  private aimY = BOARD_HEIGHT / 2;
  private leftPressed = false;
  private rightPressed = false;
  private upPressed = false;
  private downPressed = false;

  private timeRemaining = GAME_DURATION_S;
  private spawnTimer = 0.3;
  private fireCooldown = 0;
  private hits = 0;
  private goldenHits = 0;
  private baseTickets = 0;
  private bombedOut = false;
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
        this.seedInitialTargets();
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
    } else if (isSpace && !event.repeat) {
      event.preventDefault();
      this.fireAt(this.aimX, this.aimY);
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const lower = event.key.toLowerCase();
    if (lower === 'a' || lower === 'arrowleft') this.leftPressed = false;
    else if (lower === 'd' || lower === 'arrowright') this.rightPressed = false;
    else if (lower === 'w' || lower === 'arrowup') this.upPressed = false;
    else if (lower === 's' || lower === 'arrowdown') this.downPressed = false;
  };

  private readonly handleWindowBlur = (): void => {
    this.leftPressed = false;
    this.rightPressed = false;
    this.upPressed = false;
    this.downPressed = false;
  };

  private readonly handleCanvasMouseMove = (event: MouseEvent): void => {
    if (!this.mounted || this.finished) return;
    const pos = this.mapClientToCanvas(event);
    if (pos) {
      this.aimX = pos.x;
      this.aimY = pos.y;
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
    const pos = this.mapClientToCanvas(event);
    if (pos) {
      this.aimX = pos.x;
      this.aimY = pos.y;
    }
    this.fireAt(this.aimX, this.aimY);
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'TARGET GALLERY // DEADEYE-86',
      accentColor: '#f43f5e',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'TIME',
      initialPrimaryStatValue: `${GAME_DURATION_S.toFixed(1)}s`,
      footerText:
        'SPACE TO START  •  MOUSE OR WASD/ARROWS AIM  •  CLICK / SPACE FIRE  •  AVOID RED BOMBS',
      onActionClick: () => {
        this.handleEscape();
      },
    });

    this.frame = frame;
    this.mountedView = container.ownerDocument.defaultView;

    this.mountedView?.addEventListener('keydown', this.handleKeyDown);
    this.mountedView?.addEventListener('keyup', this.handleKeyUp);
    this.mountedView?.addEventListener('blur', this.handleWindowBlur);
    frame.canvas.addEventListener('mousemove', this.handleCanvasMouseMove);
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
      this.stepSimulation(clampedDt);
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
    this.mountedView?.removeEventListener('keyup', this.handleKeyUp);
    this.mountedView?.removeEventListener('blur', this.handleWindowBlur);
    this.frame?.canvas.removeEventListener('mousemove', this.handleCanvasMouseMove);
    this.frame?.canvas.removeEventListener('mousedown', this.handleCanvasMouseDown);
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.leftPressed = false;
    this.rightPressed = false;
    this.upPressed = false;
    this.downPressed = false;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private mapClientToCanvas(event: MouseEvent): { x: number; y: number } | null {
    const canvas = this.frame?.canvas;
    if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const x = ((event.clientX - rect.left) / rect.width) * BOARD_WIDTH;
    const y = ((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT;
    return {
      x: clamp(x, 12, BOARD_WIDTH - 12),
      y: clamp(y, 56, BOARD_HEIGHT - 24),
    };
  }

  private seedInitialTargets(): void {
    this.targets = [];
    this.spawnTarget('normal', 0);
    this.spawnTarget('normal', 2);
    this.spawnTarget('golden', 1);
  }

  private spawnTarget(forcedKind?: TargetKind, forcedLane?: number): void {
    const roll = Math.random();
    const kind: TargetKind =
      forcedKind ?? (roll < 0.2 ? 'golden' : roll < 0.42 ? 'bomb' : 'normal');

    const laneIdx = forcedLane ?? Math.floor(Math.random() * LANE_YS.length);
    const baseY = LANE_YS[laneIdx];
    const fromLeft = laneIdx % 2 === 0;
    const dir = fromLeft ? 1 : -1;

    const progress = 1 - this.timeRemaining / GAME_DURATION_S;
    const baseSpeed =
      kind === 'golden'
        ? 145 + progress * 55
        : kind === 'bomb'
          ? 92 + progress * 35
          : 100 + progress * 45;

    const radius = kind === 'golden' ? 16 : kind === 'bomb' ? 20 : 22;
    const startX = fromLeft ? -radius - 10 : BOARD_WIDTH + radius + 10;

    this.targets.push({
      kind,
      x: startX,
      baseY,
      y: baseY,
      vx: dir * (baseSpeed + Math.random() * 25),
      radius,
      bobAmp: kind === 'golden' ? 18 : 8,
      bobFreq: kind === 'golden' ? 4.2 : 2.2,
      phase: Math.random() * Math.PI * 2,
    });
  }

  private fireAt(x: number, y: number): void {
    if (this.gameOver || this.fireCooldown > 0) return;
    this.fireCooldown = FIRE_COOLDOWN_S;
    this.sound.playShot();

    // Find closest target hit
    let hitIndex = -1;
    let bestDist = Infinity;

    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      const d = Math.hypot(x - t.x, y - t.y);
      if (d <= t.radius + 5 && d < bestDist) {
        bestDist = d;
        hitIndex = i;
      }
    }

    if (hitIndex === -1) {
      this.sound.playMiss();
      this.sparks.push({
        x,
        y,
        radius: 10,
        color: '#94a3b8',
        life: 0.2,
        maxLife: 0.2,
      });
      return;
    }

    const hitTarget = this.targets[hitIndex];
    this.targets.splice(hitIndex, 1);

    if (hitTarget.kind === 'bomb') {
      this.sparks.push({
        x: hitTarget.x,
        y: hitTarget.y,
        radius: 56,
        color: '#ef4444',
        life: 0.55,
        maxLife: 0.55,
      });
      this.sound.playBomb();
      this.bombedOut = true;
      this.gameOver = true;
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      this.syncHeader();
      this.render();
      return;
    }

    const earned = hitTarget.kind === 'golden' ? GOLDEN_TICKETS : NORMAL_TICKETS;
    this.hits += 1;
    if (hitTarget.kind === 'golden') this.goldenHits += 1;
    this.baseTickets += earned;
    if (hitTarget.kind === 'golden') this.sound.playBullseye();
    else this.sound.playTargetHit();

    this.sparks.push({
      x: hitTarget.x,
      y: hitTarget.y,
      radius: hitTarget.kind === 'golden' ? 32 : 24,
      color: hitTarget.kind === 'golden' ? '#fde047' : '#38bdf8',
      life: 0.3,
      maxLife: 0.3,
    });

    this.popups.push({
      x: hitTarget.x,
      y: hitTarget.y - 10,
      text: hitTarget.kind === 'golden' ? `BULLSEYE! +${earned}` : `+${earned}`,
      color: hitTarget.kind === 'golden' ? '#fde047' : '#38bdf8',
      life: 0.8,
    });

    this.syncHeader();
    this.render();
  }

  private stepEffects(dt: number): void {
    this.sparks = this.sparks
      .map((s) => ({ ...s, life: s.life - dt }))
      .filter((s) => s.life > 0);

    this.popups = this.popups
      .map((p) => ({ ...p, y: p.y - 36 * dt, life: p.life - dt }))
      .filter((p) => p.life > 0);
  }

  private stepSimulation(dt: number): void {
    // 1. Timer countdown
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    if (this.timeRemaining <= 0) {
      this.gameOver = true;
      this.sound.playWin();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      this.syncHeader();
      return;
    }

    // 2. Keyboard crosshair movement
    const moveX = (this.rightPressed ? 1 : 0) - (this.leftPressed ? 1 : 0);
    const moveY = (this.downPressed ? 1 : 0) - (this.upPressed ? 1 : 0);
    if (moveX !== 0 || moveY !== 0) {
      this.aimX = clamp(this.aimX + moveX * CROSSHAIR_SPEED * dt, 12, BOARD_WIDTH - 12);
      this.aimY = clamp(this.aimY + moveY * CROSSHAIR_SPEED * dt, 56, BOARD_HEIGHT - 24);
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    // 3. Spawn targets
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.targets.length < 7) {
      this.spawnTarget();
      this.spawnTimer = 0.55 + Math.random() * 0.45;
    }

    // 4. Advance targets
    for (const t of this.targets) {
      t.x += t.vx * dt;
      t.y = t.baseY + Math.sin(this.elapsed * t.bobFreq + t.phase) * t.bobAmp;
    }
    this.targets = this.targets.filter(
      (t) => t.x > -60 && t.x < BOARD_WIDTH + 60,
    );

    this.syncHeader();
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(`${this.timeRemaining.toFixed(1)}s`);
    this.frame.setTickets(this.baseTickets);
    this.frame.setHint(
      `1 LIFE  •  HITS: ${this.hits}  •  NORMAL +${NORMAL_TICKETS}  •  GOLD +${GOLDEN_TICKETS}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Dark neon range background
    ctx.fillStyle = '#0c0512';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Top timer bar
    const ratio = clamp(this.timeRemaining / GAME_DURATION_S, 0, 1);
    ctx.fillStyle = '#1e1b4b';
    ctx.fillRect(24, 18, BOARD_WIDTH - 48, 12);
    ctx.fillStyle = ratio > 0.25 ? '#f43f5e' : '#facc15';
    ctx.fillRect(24, 18, (BOARD_WIDTH - 48) * ratio, 12);
    ctx.strokeStyle = '#fda4af';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 18, BOARD_WIDTH - 48, 12);

    // Gallery rail lanes
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.2)';
    ctx.lineWidth = 2;
    for (const laneY of LANE_YS) {
      ctx.beginPath();
      ctx.moveTo(0, laneY);
      ctx.lineTo(BOARD_WIDTH, laneY);
      ctx.stroke();
    }

    // Targets
    for (const t of this.targets) {
      ctx.save();
      if (t.kind === 'normal') {
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#0ea5e9';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius * 0.62, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius * 0.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (t.kind === 'golden') {
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#eab308';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius * 0.56, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ca8a04';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius * 0.25, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Red bomb decoy
        const pulse = 0.85 + Math.sin(this.elapsed * 12) * 0.15;
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 14 * pulse;
        ctx.fillStyle = '#991b1b';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Hazard X
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#fecaca';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(t.x - 7, t.y - 7);
        ctx.lineTo(t.x + 7, t.y + 7);
        ctx.moveTo(t.x + 7, t.y - 7);
        ctx.lineTo(t.x - 7, t.y + 7);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Shot sparks
    for (const s of this.sparks) {
      const alpha = Math.max(0, s.life / s.maxLife);
      const r = s.radius * (1.2 - alpha * 0.5);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(2, r), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Crosshair
    if (this.started && !this.gameOver) {
      ctx.save();
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(this.aimX, this.aimY, 12, 0, Math.PI * 2);
      ctx.moveTo(this.aimX - 18, this.aimY);
      ctx.lineTo(this.aimX + 18, this.aimY);
      ctx.moveTo(this.aimX, this.aimY - 18);
      ctx.lineTo(this.aimX, this.aimY + 18);
      ctx.stroke();
      ctx.restore();
    }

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

    // Bottom legend
    ctx.save();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px "Courier New", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      'BLUE TARGET +8  •  GOLD BULLSEYE +18  •  RED BOMB = INSTANT OUT',
      BOARD_WIDTH / 2,
      456,
    );
    ctx.restore();

    // CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    for (let y = 0; y < BOARD_HEIGHT; y += 4) {
      ctx.fillRect(0, y, BOARD_WIDTH, 1);
    }

    if (!this.started && !this.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'AIM WITH MOUSE OR WASD/ARROWS  •  CLICK / SPACE TO FIRE\n35s RUN  •  DO NOT SHOOT RED BOMBS',
      );
    }

    if (this.gameOver) {
      const headline = this.bombedOut ? 'BOMB DETONATED' : 'GALLERY COMPLETE';
      frame.drawGameOverBanner(
        headline,
        `HITS: ${this.hits}  •  GOLD: ${this.goldenHits}  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
