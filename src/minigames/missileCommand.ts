import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

interface ArcadeBase {
  x: number;
  alive: boolean;
}

interface Warhead {
  startX: number;
  startY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  alive: boolean;
}

interface Interceptor {
  startX: number;
  startY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
}

interface Blast {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  age: number;
  duration: number;
  color: string;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const GROUND_Y = 448;
const LAUNCHER_X = BOARD_WIDTH / 2;
const LAUNCHER_Y = GROUND_Y - 10;

const CROSSHAIR_SPEED = 310;
const FIRE_COOLDOWN_S = 0.2;
const INTERCEPTOR_SPEED = 520;
const BLAST_MAX_RADIUS = 44;
const BLAST_DURATION_S = 0.65;

const TICKETS_PER_WARHEAD = 8;
const WAVE_CLEAR_BONUS = 20;

const BASE_X_POSITIONS = [96, 240, 384] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 1-life (3-base defense) Missile Command arcade minigame mounted inside ArcadeFrame.
 */
export class MissileCommandMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private bases: ArcadeBase[] = BASE_X_POSITIONS.map((x) => ({ x, alive: true }));
  private warheads: Warhead[] = [];
  private interceptors: Interceptor[] = [];
  private blasts: Blast[] = [];

  private aimX = BOARD_WIDTH / 2;
  private aimY = BOARD_HEIGHT * 0.45;
  private leftPressed = false;
  private rightPressed = false;
  private upPressed = false;
  private downPressed = false;

  private wave = 1;
  private warheadsRemainingToSpawn = 0;
  private spawnTimer = 0;
  private fireCooldown = 0;
  private warheadsDestroyed = 0;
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
      this.fireInterceptor(this.aimX, this.aimY);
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
    this.fireInterceptor(this.aimX, this.aimY);
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
    this.prepareWave(1);
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'MISSILE CMD // AEGIS-80',
      accentColor: '#fb923c',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'WAVE',
      initialPrimaryStatValue: '1',
      footerText:
        'SPACE TO START  •  MOUSE OR WASD/ARROWS AIM  •  CLICK / SPACE FIRE  •  ESC FORFEIT',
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
      y: clamp(y, 16, GROUND_Y - 24),
    };
  }

  private prepareWave(waveNumber: number): void {
    this.wave = waveNumber;
    this.warheadsRemainingToSpawn = 7 + waveNumber * 3;
    this.spawnTimer = 0.4;
  }

  private spawnWarhead(): void {
    const startX = 24 + Math.random() * (BOARD_WIDTH - 48);
    const aliveBases = this.bases.filter((b) => b.alive);
    const targetBase =
      aliveBases.length > 0
        ? aliveBases[Math.floor(Math.random() * aliveBases.length)]
        : null;
    const targetX = targetBase
      ? targetBase.x + (Math.random() - 0.5) * 20
      : 40 + Math.random() * (BOARD_WIDTH - 80);
    const targetY = GROUND_Y;

    const dx = targetX - startX;
    const dy = targetY;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = Math.min(145, 58 + (this.wave - 1) * 14 + Math.random() * 18);

    this.warheads.push({
      startX,
      startY: 0,
      x: startX,
      y: 0,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      targetX,
      targetY,
      alive: true,
    });
  }

  private fireInterceptor(targetX: number, targetY: number): void {
    if (this.gameOver || this.fireCooldown > 0) return;
    const tx = clamp(targetX, 12, BOARD_WIDTH - 12);
    const ty = clamp(targetY, 16, GROUND_Y - 20);
    const dx = tx - LAUNCHER_X;
    const dy = ty - LAUNCHER_Y;
    const dist = Math.hypot(dx, dy) || 1;

    this.interceptors.push({
      startX: LAUNCHER_X,
      startY: LAUNCHER_Y,
      x: LAUNCHER_X,
      y: LAUNCHER_Y,
      vx: (dx / dist) * INTERCEPTOR_SPEED,
      vy: (dy / dist) * INTERCEPTOR_SPEED,
      targetX: tx,
      targetY: ty,
    });
    this.fireCooldown = FIRE_COOLDOWN_S;
    this.sound.playShot();
  }

  private stepSimulation(dt: number): void {
    let scoreChanged = false;

    // 1. Move crosshair with keyboard
    const moveX = (this.rightPressed ? 1 : 0) - (this.leftPressed ? 1 : 0);
    const moveY = (this.downPressed ? 1 : 0) - (this.upPressed ? 1 : 0);
    if (moveX !== 0 || moveY !== 0) {
      this.aimX = clamp(this.aimX + moveX * CROSSHAIR_SPEED * dt, 12, BOARD_WIDTH - 12);
      this.aimY = clamp(this.aimY + moveY * CROSSHAIR_SPEED * dt, 16, GROUND_Y - 24);
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    // 2. Spawn incoming warheads
    if (this.warheadsRemainingToSpawn > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnWarhead();
        this.warheadsRemainingToSpawn -= 1;
        const baseInterval = Math.max(0.45, 1.35 - (this.wave - 1) * 0.12);
        this.spawnTimer = baseInterval * (0.7 + Math.random() * 0.6);
      }
    }

    // 3. Advance interceptors & detonate at target
    const activeInterceptors: Interceptor[] = [];
    for (const shot of this.interceptors) {
      const remBefore = Math.hypot(shot.targetX - shot.x, shot.targetY - shot.y);
      const stepDist = INTERCEPTOR_SPEED * dt;
      if (remBefore <= stepDist + 4) {
        this.sound.playExplosion();
        this.blasts.push({
          x: shot.targetX,
          y: shot.targetY,
          radius: 4,
          maxRadius: BLAST_MAX_RADIUS,
          age: 0,
          duration: BLAST_DURATION_S,
          color: '#38bdf8',
        });
      } else {
        shot.x += shot.vx * dt;
        shot.y += shot.vy * dt;
        activeInterceptors.push(shot);
      }
    }
    this.interceptors = activeInterceptors;

    // 4. Advance blasts
    const activeBlasts: Blast[] = [];
    for (const blast of this.blasts) {
      blast.age += dt;
      if (blast.age >= blast.duration) continue;
      const t = blast.age / blast.duration;
      blast.radius =
        t < 0.55
          ? blast.maxRadius * (t / 0.55)
          : blast.maxRadius * (1 - (t - 0.55) / 0.45);
      activeBlasts.push(blast);
    }
    this.blasts = activeBlasts;

    // 5. Advance warheads, check blast intercepts & base impacts
    const activeWarheads: Warhead[] = [];
    let basesLost = 0;
    for (const warhead of this.warheads) {
      if (!warhead.alive) continue;
      warhead.x += warhead.vx * dt;
      warhead.y += warhead.vy * dt;

      let intercepted = false;
      for (const blast of this.blasts) {
        if (Math.hypot(warhead.x - blast.x, warhead.y - blast.y) <= blast.radius + 4) {
          intercepted = true;
          break;
        }
      }

      if (intercepted) {
        warhead.alive = false;
        this.warheadsDestroyed += 1;
        this.sound.playTargetHit();
        this.baseTickets += TICKETS_PER_WARHEAD;
        scoreChanged = true;
        this.blasts.push({
          x: warhead.x,
          y: warhead.y,
          radius: 4,
          maxRadius: 28,
          age: 0,
          duration: 0.45,
          color: '#fde047',
        });
        continue;
      }

      if (warhead.y >= GROUND_Y) {
        warhead.alive = false;
        this.sound.playExplosion();
        this.blasts.push({
          x: warhead.x,
          y: GROUND_Y,
          radius: 6,
          maxRadius: 34,
          age: 0,
          duration: 0.5,
          color: '#ef4444',
        });
        for (const base of this.bases) {
          if (base.alive && Math.abs(warhead.x - base.x) <= 32) {
            base.alive = false;
            basesLost += 1;
            scoreChanged = true;
          }
        }
        continue;
      }

      activeWarheads.push(warhead);
    }
    this.warheads = activeWarheads;

    // 6. Check game over (all 3 bases destroyed). The game-over sound
    // replaces the base-lost sound for the frame the last base falls.
    const aliveCount = this.bases.filter((b) => b.alive).length;
    if (aliveCount === 0) {
      this.gameOver = true;
      this.sound.playLose();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      scoreChanged = true;
    } else if (basesLost > 0) {
      this.sound.playLifeLost();
    }

    // 7. Wave clear
    if (!this.gameOver && this.warheadsRemainingToSpawn === 0 && this.warheads.length === 0) {
      this.baseTickets += WAVE_CLEAR_BONUS;
      this.sound.playWin();
      this.prepareWave(this.wave + 1);
      scoreChanged = true;
    }

    if (scoreChanged) {
      this.syncHeader();
    }
  }

  private syncHeader(): void {
    if (!this.frame) return;
    const aliveBases = this.bases.filter((b) => b.alive).length;
    this.frame.setPrimaryStat(String(this.wave));
    this.frame.setTickets(this.baseTickets);
    this.frame.setHint(
      `BASES: ${aliveBases}/3  •  INTERCEPTS: ${this.warheadsDestroyed}  •  WAVE +${WAVE_CLEAR_BONUS}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Night sky
    ctx.fillStyle = '#070614';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Subtle radar horizon grid
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.08)';
    ctx.lineWidth = 1;
    for (let y = 80; y < GROUND_Y; y += 80) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(BOARD_WIDTH, y);
      ctx.stroke();
    }

    // Enemy warheads & trails
    for (const w of this.warheads) {
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w.startX, w.startY);
      ctx.lineTo(w.x, w.y);
      ctx.stroke();

      ctx.fillStyle = '#fda4af';
      ctx.shadowColor = '#f43f5e';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(w.x, w.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Interceptors & trails
    for (const shot of this.interceptors) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(shot.startX, shot.startY);
      ctx.lineTo(shot.x, shot.y);
      ctx.stroke();

      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(shot.x, shot.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Blasts
    for (const blast of this.blasts) {
      const alpha = Math.max(0, 1 - blast.age / blast.duration);
      ctx.save();
      ctx.globalAlpha = alpha * 0.55;
      ctx.fillStyle = blast.color;
      ctx.beginPath();
      ctx.arc(blast.x, blast.y, Math.max(1, blast.radius), 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(blast.x, blast.y, Math.max(1, blast.radius), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Ground ridge
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, GROUND_Y, BOARD_WIDTH, BOARD_HEIGHT - GROUND_Y);
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(BOARD_WIDTH, GROUND_Y);
    ctx.stroke();

    // 3 Arcade bases
    for (const base of this.bases) {
      ctx.save();
      if (base.alive) {
        ctx.fillStyle = '#38bdf8';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 10;
        ctx.fillRect(base.x - 18, GROUND_Y - 14, 36, 14);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(base.x - 10, GROUND_Y - 22, 20, 8);
      } else {
        ctx.fillStyle = '#44403c';
        ctx.fillRect(base.x - 18, GROUND_Y - 5, 36, 5);
      }
      ctx.restore();
    }

    // Central launcher turret
    ctx.save();
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(LAUNCHER_X, GROUND_Y, 10, Math.PI, 0);
    ctx.fill();
    ctx.restore();

    // Crosshair reticle
    if (this.started && !this.gameOver) {
      ctx.save();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(this.aimX, this.aimY, 10, 0, Math.PI * 2);
      ctx.moveTo(this.aimX - 15, this.aimY);
      ctx.lineTo(this.aimX + 15, this.aimY);
      ctx.moveTo(this.aimX, this.aimY - 15);
      ctx.lineTo(this.aimX, this.aimY + 15);
      ctx.stroke();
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
        'MOUSE OR WASD/ARROWS TO AIM\nCLICK / SPACE TO FIRE  •  DEFEND 3 BASES',
      );
    }

    if (this.gameOver) {
      frame.drawGameOverBanner(
        'ALL BASES LOST',
        `WAVE ${this.wave}  •  INTERCEPTS: ${this.warheadsDestroyed}  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
