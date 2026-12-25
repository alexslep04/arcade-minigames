import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

type ObstacleKind = 'spike' | 'drone';

interface Obstacle {
  kind: ObstacleKind;
  x: number;
  y: number;
  width: number;
  height: number;
  cleared: boolean;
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
const GROUND_Y = 372;

const PLAYER_X = 92;
const STAND_WIDTH = 28;
const STAND_HEIGHT = 44;
const DUCK_WIDTH = 38;
const DUCK_HEIGHT = 24;

const GRAVITY = 1580;
const FAST_FALL_GRAVITY = 2700;
const JUMP_VELOCITY = -540;

const BASE_SCROLL_SPEED = 225;
const MAX_SCROLL_SPEED = 420;
const TICKETS_PER_OBSTACLE = 6;

const SURVIVAL_MILESTONES: ReadonlyArray<{ seconds: number; bonus: number }> = [
  { seconds: 15, bonus: 10 },
  { seconds: 30, bonus: 20 },
  { seconds: 45, bonus: 30 },
];

/**
 * 1-life Dino Runner side-scrolling arcade minigame mounted inside ArcadeFrame.
 */
export class DinoRunnerMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private playerBottomY = GROUND_Y;
  private playerVy = 0;
  private duckPressed = false;
  private jumpQueued = false;

  private obstacles: Obstacle[] = [];
  private popups: FloatingNote[] = [];
  private spawnTimer = 0.7;
  private obstaclesSpawned = 0;

  private obstaclesCleared = 0;
  private nextMilestoneIndex = 0;
  private baseTickets = 0;
  private runTime = 0;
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

    if (isSpace || lower === 'w' || lower === 'arrowup') {
      event.preventDefault();
      if (!event.repeat) {
        this.tryJump();
      }
    } else if (lower === 's' || lower === 'arrowdown') {
      event.preventDefault();
      this.duckPressed = true;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const lower = event.key.toLowerCase();
    if (lower === 's' || lower === 'arrowdown') {
      this.duckPressed = false;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.duckPressed = false;
    this.jumpQueued = false;
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'DINO RUNNER // CYBER-REX',
      accentColor: '#4ade80',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'CLEARED',
      initialPrimaryStatValue: '0',
      footerText:
        'SPACE TO START  •  SPACE / W / UP JUMP  •  S / DOWN DUCK  •  ESC FORFEIT',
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
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.duckPressed = false;
    this.jumpQueued = false;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private isGrounded(): boolean {
    return this.playerBottomY >= GROUND_Y - 0.5;
  }

  private tryJump(): void {
    if (this.gameOver) return;
    if (this.isGrounded()) {
      this.playerVy = JUMP_VELOCITY;
      this.sound.playStep();
      this.playerBottomY = GROUND_Y - 1;
      this.jumpQueued = false;
    } else {
      this.jumpQueued = true;
    }
  }

  private getScrollSpeed(): number {
    return Math.min(
      MAX_SCROLL_SPEED,
      BASE_SCROLL_SPEED + this.runTime * 4.5 + this.obstaclesCleared * 3,
    );
  }

  private getPlayerHitbox(): { x: number; y: number; width: number; height: number } {
    const isDucking = this.duckPressed && this.isGrounded();
    const width = isDucking ? DUCK_WIDTH : STAND_WIDTH;
    const height = isDucking ? DUCK_HEIGHT : STAND_HEIGHT;
    return {
      x: PLAYER_X,
      y: this.playerBottomY - height,
      width,
      height,
    };
  }

  private spawnObstacle(): void {
    this.obstaclesSpawned += 1;
    // First obstacle is always a ground spike so player learns jump first
    const allowDrone = this.obstaclesSpawned >= 2;
    const isDrone = allowDrone && Math.random() < 0.42;

    if (isDrone) {
      // Low drone forces ducking (bottom at GROUND_Y - 29), mid drone can be ducked under safely
      const lowHover = Math.random() < 0.72;
      const droneHeight = 20;
      const droneY = lowHover ? GROUND_Y - 29 - droneHeight : GROUND_Y - 54 - droneHeight;
      this.obstacles.push({
        kind: 'drone',
        x: BOARD_WIDTH + 24,
        y: droneY,
        width: 38,
        height: droneHeight,
        cleared: false,
      });
    } else {
      const doubleSpike = this.obstaclesSpawned >= 3 && Math.random() < 0.45;
      const width = doubleSpike ? 38 : 22;
      const height = doubleSpike ? 36 : 32 + Math.floor(Math.random() * 10);
      this.obstacles.push({
        kind: 'spike',
        x: BOARD_WIDTH + 24,
        y: GROUND_Y - height,
        width,
        height,
        cleared: false,
      });
    }
  }

  private stepSimulation(dt: number): void {
    let scoreChanged = false;
    this.runTime += dt;

    const speed = this.getScrollSpeed();
    this.scrollOffset = (this.scrollOffset + speed * dt) % 48;

    // 1. Survival milestone bonuses
    while (
      this.nextMilestoneIndex < SURVIVAL_MILESTONES.length &&
      this.runTime >= SURVIVAL_MILESTONES[this.nextMilestoneIndex].seconds
    ) {
      const milestone = SURVIVAL_MILESTONES[this.nextMilestoneIndex];
      this.baseTickets += milestone.bonus;
      this.sound.playPoint();
      this.nextMilestoneIndex += 1;
      scoreChanged = true;
      this.popups.push({
        x: BOARD_WIDTH / 2,
        y: 120,
        text: `${milestone.seconds}s SURVIVAL! +${milestone.bonus}`,
        color: '#fde047',
        life: 1.2,
      });
    }

    // 2. Player physics
    if (!this.isGrounded() || this.playerVy < 0) {
      const grav = this.duckPressed ? FAST_FALL_GRAVITY : GRAVITY;
      this.playerVy += grav * dt;
      this.playerBottomY += this.playerVy * dt;
      if (this.playerBottomY >= GROUND_Y) {
        this.playerBottomY = GROUND_Y;
        this.playerVy = 0;
        if (this.jumpQueued && !this.duckPressed) {
          this.tryJump();
        }
      }
    }

    // 3. Spawn obstacles
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnObstacle();
      const speedFactor = (speed - BASE_SCROLL_SPEED) / (MAX_SCROLL_SPEED - BASE_SCROLL_SPEED);
      const minGap = 0.85 - speedFactor * 0.25;
      const maxGap = 1.45 - speedFactor * 0.35;
      this.spawnTimer = minGap + Math.random() * Math.max(0.2, maxGap - minGap);
    }

    // 4. Move obstacles & score cleared ones
    for (const obs of this.obstacles) {
      obs.x -= speed * dt;
      if (!obs.cleared && obs.x + obs.width < PLAYER_X) {
        obs.cleared = true;
        this.obstaclesCleared += 1;
        this.sound.playPoint();
        this.baseTickets += TICKETS_PER_OBSTACLE;
        scoreChanged = true;
        this.popups.push({
          x: PLAYER_X + 20,
          y: this.playerBottomY - 52,
          text: `+${TICKETS_PER_OBSTACLE}`,
          color: '#86efac',
          life: 0.7,
        });
      }
    }
    this.obstacles = this.obstacles.filter((o) => o.x + o.width > -30);

    // 5. Popups
    this.popups = this.popups
      .map((p) => ({ ...p, y: p.y - 36 * dt, life: p.life - dt }))
      .filter((p) => p.life > 0);

    // 6. Collision detection (with slight 4px forgiveness)
    const p = this.getPlayerHitbox();
    const px1 = p.x + 4;
    const py1 = p.y + 4;
    const px2 = p.x + p.width - 4;
    const py2 = p.y + p.height - 2;

    for (const obs of this.obstacles) {
      const ox1 = obs.x + 3;
      const oy1 = obs.y + 3;
      const ox2 = obs.x + obs.width - 3;
      const oy2 = obs.y + obs.height - 3;

      if (px1 < ox2 && px2 > ox1 && py1 < oy2 && py2 > oy1) {
        this.gameOver = true;
        this.sound.playCrash();
        this.frame?.setActionButton('[ESC] COLLECT', 'continue');
        scoreChanged = true;
        break;
      }
    }

    if (scoreChanged) {
      this.syncHeader();
    }
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(String(this.obstaclesCleared));
    this.frame.setTickets(this.baseTickets);
    const nextMs = SURVIVAL_MILESTONES[this.nextMilestoneIndex];
    const milestoneText = nextMs
      ? `${nextMs.seconds}s BONUS +${nextMs.bonus}`
      : 'ALL MILESTONES CLEARED';
    this.frame.setHint(
      `1 LIFE  •  +${TICKETS_PER_OBSTACLE}/OBSTACLE  •  ${milestoneText}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Night cyber-desert sky
    ctx.fillStyle = '#050d14';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Subtle parallax stars & skyline grid
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.08)';
    ctx.lineWidth = 1;
    for (let x = -this.scrollOffset; x < BOARD_WIDTH; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, GROUND_Y);
      ctx.stroke();
    }
    for (let y = 64; y < GROUND_Y; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(BOARD_WIDTH, y);
      ctx.stroke();
    }

    // Distant synthwave mountains
    ctx.fillStyle = '#0f242b';
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    for (let i = 0; i <= 8; i++) {
      const mx = i * 64 - (this.scrollOffset * 0.5);
      const my = i % 2 === 0 ? GROUND_Y - 58 : GROUND_Y - 22;
      ctx.lineTo(mx, my);
    }
    ctx.lineTo(BOARD_WIDTH, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Ground slab & neon horizon line
    ctx.fillStyle = '#0a191f';
    ctx.fillRect(0, GROUND_Y, BOARD_WIDTH, BOARD_HEIGHT - GROUND_Y);

    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#4ade80';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(BOARD_WIDTH, GROUND_Y);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Scrolling ground dashes
    ctx.fillStyle = 'rgba(74, 222, 128, 0.32)';
    for (let x = -this.scrollOffset; x < BOARD_WIDTH; x += 48) {
      ctx.fillRect(x, GROUND_Y + 14, 18, 3);
      ctx.fillRect(x + 24, GROUND_Y + 30, 12, 2);
    }

    // Obstacles
    for (const obs of this.obstacles) {
      ctx.save();
      if (obs.kind === 'spike') {
        ctx.fillStyle = '#f43f5e';
        ctx.strokeStyle = '#fda4af';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = 10;

        const spikeCount = obs.width > 30 ? 2 : 1;
        const singleW = obs.width / spikeCount;
        for (let i = 0; i < spikeCount; i++) {
          const sx = obs.x + i * singleW;
          ctx.beginPath();
          ctx.moveTo(sx, obs.y + obs.height);
          ctx.lineTo(sx + singleW / 2, obs.y);
          ctx.lineTo(sx + singleW, obs.y + obs.height);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      } else {
        // Aerial neon drone
        const bob = Math.sin(this.elapsed * 14 + obs.x * 0.05) * 2;
        const dy = obs.y + bob;
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1.8;
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 10;

        // Body
        ctx.fillRect(obs.x + 4, dy + 4, obs.width - 8, obs.height - 8);
        ctx.strokeRect(obs.x + 4, dy + 4, obs.width - 8, obs.height - 8);

        // Glowing red eye
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(obs.x + 10, dy + obs.height / 2, 3.5, 0, Math.PI * 2);
        ctx.fill();

        // Rotor wing bar
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(obs.x, dy + 2);
        ctx.lineTo(obs.x + obs.width, dy + 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Cyber-Dino player
    const box = this.getPlayerHitbox();
    const isDucking = this.duckPressed && this.isGrounded();
    const legToggle = this.started && !this.gameOver && this.isGrounded()
      ? Math.floor(this.elapsed * 14) % 2
      : 0;

    ctx.save();
    ctx.fillStyle = this.gameOver ? '#ef4444' : '#4ade80';
    ctx.shadowColor = this.gameOver ? '#ef4444' : '#4ade80';
    ctx.shadowBlur = 12;

    if (isDucking) {
      // Crouched runner silhouette
      ctx.fillRect(box.x, box.y + 4, box.width - 6, box.height - 10);
      ctx.fillRect(box.x + box.width - 14, box.y, 14, 12);
      // Visor
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(box.x + box.width - 9, box.y + 3, 7, 4);
      // Animated legs
      ctx.fillStyle = this.gameOver ? '#ef4444' : '#22c55e';
      ctx.fillRect(box.x + 6, box.y + box.height - 6, 6, legToggle === 0 ? 6 : 3);
      ctx.fillRect(box.x + 18, box.y + box.height - 6, 6, legToggle === 1 ? 6 : 3);
    } else {
      // Standing / jumping cyber-dino
      // Tail
      ctx.fillRect(box.x - 6, box.y + 20, 8, 8);
      // Torso
      ctx.fillRect(box.x, box.y + 14, box.width - 6, box.height - 22);
      // Head
      ctx.fillRect(box.x + 6, box.y, box.width - 4, 16);
      // Neon visor
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(box.x + 16, box.y + 4, 10, 5);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(box.x + 21, box.y + 5, 4, 3);
      // Legs
      ctx.fillStyle = this.gameOver ? '#ef4444' : '#22c55e';
      ctx.fillRect(box.x + 4, box.y + box.height - 10, 6, legToggle === 0 ? 10 : 6);
      ctx.fillRect(box.x + 14, box.y + box.height - 10, 6, legToggle === 1 ? 10 : 6);
    }
    ctx.restore();

    // Time & speed HUD strip inside canvas
    ctx.save();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px "Courier New", Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`TIME: ${this.runTime.toFixed(1)}s`, 16, 24);
    ctx.textAlign = 'right';
    ctx.fillText(`SPEED: ${Math.round(this.getScrollSpeed())} PX/S`, BOARD_WIDTH - 16, 24);
    ctx.restore();

    // Popups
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
        'SPACE / W / UP TO JUMP  •  S / DOWN TO DUCK\n+6/OBSTACLE  •  SURVIVAL BONUSES AT 15s / 30s / 45s',
      );
    }

    if (this.gameOver) {
      frame.drawGameOverBanner(
        'RUNNER DOWN',
        `CLEARED: ${this.obstaclesCleared}  •  TIME: ${this.runTime.toFixed(1)}s  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
