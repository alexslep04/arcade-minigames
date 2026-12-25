import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

const BOARD_WIDTH = 440;
const BOARD_HEIGHT = 560;
const RINK_MARGIN = 18;
const GOAL_HALF_WIDTH = 72;

const MALLET_RADIUS = 24;
const PUCK_RADIUS = 14;

const PLAYER_SPEED = 390;
const BASE_AI_SPEED = 235;
const AI_SPEED_PER_GOAL = 30;
const MAX_PUCK_SPEED = 640;

const MATCH_DURATION_S = 45;
const GOAL_TICKETS = 100;
const SHUTOUT_BONUS = 15;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 45-second 1-life Neon Air Hockey arcade minigame mounted inside ArcadeFrame.
 * Scoring on the AI awards +100 base tickets; allowing 1 goal ends the run immediately;
 * surviving all 45s awards a +15 shutout bonus.
 */
export class AirHockeyMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private playerX = BOARD_WIDTH / 2;
  private playerY = BOARD_HEIGHT - 96;
  private playerVx = 0;
  private playerVy = 0;

  private aiX = BOARD_WIDTH / 2;
  private aiY = 96;
  private aiVx = 0;
  private aiVy = 0;

  private puckX = BOARD_WIDTH / 2;
  private puckY = BOARD_HEIGHT / 2;
  private puckVx = 0;
  private puckVy = 0;

  private serveTimer = 0;
  private puckStallTimer = 0;
  private goalFlashTimer = 0;
  private timeRemaining = MATCH_DURATION_S;
  private goalsScored = 0;
  private baseTickets = 0;
  private concededGoal = false;
  private shutoutBonusAwarded = false;

  private sparks: Spark[] = [];

  private leftPressed = false;
  private rightPressed = false;
  private upPressed = false;
  private downPressed = false;
  private mouseTargetX: number | null = null;
  private mouseTargetY: number | null = null;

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
        this.servePuck(1);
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
      this.mouseTargetX = null;
      this.mouseTargetY = null;
    } else if (lower === 'd' || lower === 'arrowright') {
      event.preventDefault();
      this.rightPressed = true;
      this.mouseTargetX = null;
      this.mouseTargetY = null;
    } else if (lower === 'w' || lower === 'arrowup') {
      event.preventDefault();
      this.upPressed = true;
      this.mouseTargetX = null;
      this.mouseTargetY = null;
    } else if (lower === 's' || lower === 'arrowdown') {
      event.preventDefault();
      this.downPressed = true;
      this.mouseTargetX = null;
      this.mouseTargetY = null;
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
    if (!this.mounted || this.finished || !this.frame) return;
    const rect = this.frame.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * BOARD_WIDTH;
    const y = ((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT;
    this.mouseTargetX = clamp(
      x,
      RINK_MARGIN + MALLET_RADIUS,
      BOARD_WIDTH - RINK_MARGIN - MALLET_RADIUS,
    );
    this.mouseTargetY = clamp(
      y,
      BOARD_HEIGHT / 2 + MALLET_RADIUS,
      BOARD_HEIGHT - RINK_MARGIN - MALLET_RADIUS,
    );
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'AIR HOCKEY // RINK-90',
      accentColor: '#06b6d4',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'TIME',
      initialPrimaryStatValue: `${MATCH_DURATION_S}s`,
      footerText:
        'SPACE TO START  •  MOUSE OR WASD/ARROWS MOVE MALLET  •  1 GOAL CONCEDED = OUT  •  ESC FORFEIT',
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

    if (!this.started || this.gameOver) {
      this.render();
      return;
    }

    const maxSubStep = 1 / 120;
    const steps = Math.max(1, Math.ceil(clampedDt / maxSubStep));
    const subDt = clampedDt / steps;
    for (let i = 0; i < steps; i++) {
      this.stepSimulation(subDt);
      if (this.gameOver) break;
    }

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
    this.frame?.canvas.removeEventListener('mousemove', this.handleCanvasMouseMove);
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.leftPressed = false;
    this.rightPressed = false;
    this.upPressed = false;
    this.downPressed = false;
    this.mouseTargetX = null;
    this.mouseTargetY = null;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private servePuck(towardPlayer: 1 | -1): void {
    this.puckX = BOARD_WIDTH / 2;
    this.puckY = BOARD_HEIGHT / 2;
    const angle = (Math.random() - 0.5) * 0.9;
    const speed = 260;
    this.puckVx = Math.sin(angle) * speed;
    this.puckVy = Math.cos(angle) * speed * towardPlayer;
    this.serveTimer = 0.45;
    this.puckStallTimer = 0;
  }

  private spawnSparks(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 70 + Math.random() * 140;
      const maxLife = 0.25 + Math.random() * 0.25;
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

  private stepPlayer(dt: number): void {
    const prevX = this.playerX;
    const prevY = this.playerY;

    const minX = RINK_MARGIN + MALLET_RADIUS;
    const maxX = BOARD_WIDTH - RINK_MARGIN - MALLET_RADIUS;
    const minY = BOARD_HEIGHT / 2 + MALLET_RADIUS;
    const maxY = BOARD_HEIGHT - RINK_MARGIN - MALLET_RADIUS;

    if (this.mouseTargetX !== null && this.mouseTargetY !== null) {
      const dx = this.mouseTargetX - this.playerX;
      const dy = this.mouseTargetY - this.playerY;
      const dist = Math.hypot(dx, dy);
      const maxMove = 720 * dt;
      if (dist <= maxMove) {
        this.playerX = this.mouseTargetX;
        this.playerY = this.mouseTargetY;
      } else if (dist > 1e-6) {
        this.playerX += (dx / dist) * maxMove;
        this.playerY += (dy / dist) * maxMove;
      }
    } else {
      let mx = 0;
      let my = 0;
      if (this.leftPressed) mx -= 1;
      if (this.rightPressed) mx += 1;
      if (this.upPressed) my -= 1;
      if (this.downPressed) my += 1;
      const len = Math.hypot(mx, my);
      if (len > 0) {
        this.playerX += (mx / len) * PLAYER_SPEED * dt;
        this.playerY += (my / len) * PLAYER_SPEED * dt;
      }
    }

    this.playerX = clamp(this.playerX, minX, maxX);
    this.playerY = clamp(this.playerY, minY, maxY);
    this.playerVx = dt > 0 ? (this.playerX - prevX) / dt : 0;
    this.playerVy = dt > 0 ? (this.playerY - prevY) / dt : 0;
  }

  private inTopCorner(): boolean {
    const edge = RINK_MARGIN + 70;
    return this.puckY < edge && (this.puckX < edge || this.puckX > BOARD_WIDTH - edge);
  }

  private stepAi(dt: number): void {
    const prevX = this.aiX;
    const prevY = this.aiY;

    const minX = RINK_MARGIN + MALLET_RADIUS;
    const maxX = BOARD_WIDTH - RINK_MARGIN - MALLET_RADIUS;
    const minY = RINK_MARGIN + MALLET_RADIUS;
    const maxY = BOARD_HEIGHT / 2 - MALLET_RADIUS;

    const aiSpeed = BASE_AI_SPEED + this.goalsScored * AI_SPEED_PER_GOAL;
    let targetX = BOARD_WIDTH / 2;
    let targetY = 78;

    if (this.inTopCorner()) {
      // Smoothly retreat toward defensive center-goal home so AI never pins cornered pucks
      targetX = BOARD_WIDTH / 2;
      targetY = 78;
    } else if (this.puckY < BOARD_HEIGHT * 0.52) {
      // Attack puck in AI half
      targetX = this.puckX;
      targetY = clamp(this.puckY - 10, minY + 12, maxY);
    } else {
      // Track puck horizontally near crease
      targetX = clamp(this.puckX, BOARD_WIDTH / 2 - GOAL_HALF_WIDTH - 24, BOARD_WIDTH / 2 + GOAL_HALF_WIDTH + 24);
      targetY = 72;
    }

    const dx = targetX - this.aiX;
    const dy = targetY - this.aiY;
    const dist = Math.hypot(dx, dy);
    const maxMove = aiSpeed * dt;
    if (dist <= maxMove) {
      this.aiX = targetX;
      this.aiY = targetY;
    } else if (dist > 1e-6) {
      this.aiX += (dx / dist) * maxMove;
      this.aiY += (dy / dist) * maxMove;
    }

    this.aiX = clamp(this.aiX, minX, maxX);
    this.aiY = clamp(this.aiY, minY, maxY);
    this.aiVx = dt > 0 ? (this.aiX - prevX) / dt : 0;
    this.aiVy = dt > 0 ? (this.aiY - prevY) / dt : 0;
  }

  private collideMallet(mx: number, my: number, mvx: number, mvy: number, color: string): void {
    const dx = this.puckX - mx;
    const dy = this.puckY - my;
    const dist = Math.hypot(dx, dy);
    const minDist = PUCK_RADIUS + MALLET_RADIUS;
    if (dist < minDist && dist > 1e-6) {
      const nx = dx / dist;
      const ny = dy / dist;
      const relVx = this.puckVx - mvx;
      const relVy = this.puckVy - mvy;
      const relVn = relVx * nx + relVy * ny;

      // Only apply separation/impulse when mallet and puck are closing; retreating mallets must not slam cornered pucks
      if (relVn >= 0) {
        return;
      }

      this.puckX = clamp(
        mx + nx * minDist,
        RINK_MARGIN + PUCK_RADIUS,
        BOARD_WIDTH - RINK_MARGIN - PUCK_RADIUS,
      );
      const inGoalMouth =
        this.puckX > BOARD_WIDTH / 2 - GOAL_HALF_WIDTH + PUCK_RADIUS * 0.4 &&
        this.puckX < BOARD_WIDTH / 2 + GOAL_HALF_WIDTH - PUCK_RADIUS * 0.4;
      this.puckY = inGoalMouth
        ? my + ny * minDist
        : clamp(
            my + ny * minDist,
            RINK_MARGIN + PUCK_RADIUS,
            BOARD_HEIGHT - RINK_MARGIN - PUCK_RADIUS,
          );

      this.sound.playPaddleHit(clamp(-relVn / MAX_PUCK_SPEED, 0, 1));
      this.puckVx -= 1.85 * relVn * nx;
      this.puckVy -= 1.85 * relVn * ny;
      this.puckVx += mvx * 0.35;
      this.puckVy += mvy * 0.35;

      const speed = Math.hypot(this.puckVx, this.puckVy);
      if (speed < 240) {
        this.puckVx = nx * 240;
        this.puckVy = ny * 240;
      } else if (speed > MAX_PUCK_SPEED) {
        const scale = MAX_PUCK_SPEED / speed;
        this.puckVx *= scale;
        this.puckVy *= scale;
      }

      this.spawnSparks(mx + nx * MALLET_RADIUS, my + ny * MALLET_RADIUS, color, 6);
    }
  }

  private stepSimulation(dt: number): void {
    this.goalFlashTimer = Math.max(0, this.goalFlashTimer - dt);

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0) this.sparks.splice(i, 1);
    }

    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    if (this.timeRemaining <= 0) {
      this.baseTickets += SHUTOUT_BONUS;
      this.shutoutBonusAwarded = true;
      this.sound.playWin();
      this.triggerGameOver(false);
      return;
    }

    this.stepPlayer(dt);
    this.stepAi(dt);

    if (this.serveTimer > 0) {
      this.serveTimer = Math.max(0, this.serveTimer - dt);
      return;
    }

    // Integrate puck with light air-table friction
    this.puckX += this.puckVx * dt;
    this.puckY += this.puckVy * dt;
    const drag = Math.pow(0.996, dt * 60);
    this.puckVx *= drag;
    this.puckVy *= drag;

    // Side walls
    if (this.puckX - PUCK_RADIUS < RINK_MARGIN) {
      this.puckX = RINK_MARGIN + PUCK_RADIUS;
      this.puckVx = Math.abs(this.puckVx) * 0.94;
      this.sound.playPuckWall();
    } else if (this.puckX + PUCK_RADIUS > BOARD_WIDTH - RINK_MARGIN) {
      this.puckX = BOARD_WIDTH - RINK_MARGIN - PUCK_RADIUS;
      this.puckVx = -Math.abs(this.puckVx) * 0.94;
      this.sound.playPuckWall();
    }

    const inGoalMouth =
      this.puckX > BOARD_WIDTH / 2 - GOAL_HALF_WIDTH + PUCK_RADIUS * 0.4 &&
      this.puckX < BOARD_WIDTH / 2 + GOAL_HALF_WIDTH - PUCK_RADIUS * 0.4;

    // Top wall / AI Goal
    if (this.puckY - PUCK_RADIUS < RINK_MARGIN) {
      if (inGoalMouth) {
        if (this.puckY < RINK_MARGIN - 4) {
          this.goalsScored += 1;
          this.sound.playGoalFor();
          this.baseTickets += GOAL_TICKETS;
          this.goalFlashTimer = 0.45;
          this.spawnSparks(this.puckX, RINK_MARGIN, '#06b6d4', 14);
          this.servePuck(-1);
          return;
        }
      } else {
        this.puckY = RINK_MARGIN + PUCK_RADIUS;
        this.puckVy = Math.abs(this.puckVy) * 0.94;
        this.sound.playPuckWall();
      }
    }

    // Bottom wall / Player Goal (1-life rule!)
    if (this.puckY + PUCK_RADIUS > BOARD_HEIGHT - RINK_MARGIN) {
      if (inGoalMouth) {
        if (this.puckY > BOARD_HEIGHT - RINK_MARGIN + 4) {
          this.concededGoal = true;
          this.sound.playGoalAgainst();
          this.spawnSparks(this.puckX, BOARD_HEIGHT - RINK_MARGIN, '#ef4444', 16);
          this.triggerGameOver(true);
          return;
        }
      } else {
        this.puckY = BOARD_HEIGHT - RINK_MARGIN - PUCK_RADIUS;
        this.puckVy = -Math.abs(this.puckVy) * 0.94;
        this.sound.playPuckWall();
      }
    }

    this.collideMallet(this.playerX, this.playerY, this.playerVx, this.playerVy, '#06b6d4');
    this.collideMallet(this.aiX, this.aiY, this.aiVx, this.aiVy, '#f59e0b');

    const puckSpeed = Math.hypot(this.puckVx, this.puckVy);
    if (puckSpeed < 35 || this.inTopCorner()) {
      this.puckStallTimer += dt;
      if (this.puckStallTimer >= 1.2) {
        this.puckStallTimer = 0;
        const toCenterX = BOARD_WIDTH / 2 - this.puckX;
        const toCenterY = BOARD_HEIGHT / 2 - this.puckY;
        const baseAngle =
          Math.hypot(toCenterX, toCenterY) > 1e-6
            ? Math.atan2(toCenterY, toCenterX)
            : Math.PI / 2;
        const angle = baseAngle + (Math.random() - 0.5) * 0.35;
        const popSpeed = 260;
        this.puckVx = Math.cos(angle) * popSpeed;
        this.puckVy = Math.sin(angle) * popSpeed;
        this.spawnSparks(this.puckX, this.puckY, '#38bdf8', 10);
      }
    } else {
      this.puckStallTimer = 0;
    }
  }

  private triggerGameOver(conceded: boolean): void {
    this.gameOver = true;
    this.frame?.setActionButton('[SPACE/ESC] CONTINUE', 'continue');
    this.frame?.setHint(
      conceded
        ? 'GOAL CONCEDED — PRESS SPACE OR ESC TO COLLECT'
        : 'SHUTOUT COMPLETE! PRESS SPACE OR ESC TO COLLECT',
    );
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(`${Math.ceil(this.timeRemaining)}s`);
    this.frame.setTickets(this.baseTickets);
    if (!this.started) {
      this.frame.setHint('PRESS SPACE TO START');
    } else if (!this.gameOver) {
      this.frame.setHint(`GOALS: ${this.goalsScored}  •  DEFEND YOUR NET!`);
    }
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Rink surface
    ctx.fillStyle = this.goalFlashTimer > 0 ? '#0c2735' : '#07131c';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Center line and circle
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(RINK_MARGIN, BOARD_HEIGHT / 2);
    ctx.lineTo(BOARD_WIDTH - RINK_MARGIN, BOARD_HEIGHT / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(BOARD_WIDTH / 2, BOARD_HEIGHT / 2, 54, 0, Math.PI * 2);
    ctx.stroke();

    // Goal creases
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.beginPath();
    ctx.arc(BOARD_WIDTH / 2, RINK_MARGIN, GOAL_HALF_WIDTH, 0, Math.PI);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(6, 182, 212, 0.45)';
    ctx.beginPath();
    ctx.arc(BOARD_WIDTH / 2, BOARD_HEIGHT - RINK_MARGIN, GOAL_HALF_WIDTH, Math.PI, Math.PI * 2);
    ctx.stroke();

    // Rink outer walls (leaving goal mouths open)
    const goalLeft = BOARD_WIDTH / 2 - GOAL_HALF_WIDTH;
    const goalRight = BOARD_WIDTH / 2 + GOAL_HALF_WIDTH;
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 4;
    ctx.beginPath();
    // Left wall + top-left + bottom-left
    ctx.moveTo(goalLeft, RINK_MARGIN);
    ctx.lineTo(RINK_MARGIN, RINK_MARGIN);
    ctx.lineTo(RINK_MARGIN, BOARD_HEIGHT - RINK_MARGIN);
    ctx.lineTo(goalLeft, BOARD_HEIGHT - RINK_MARGIN);
    // Right wall + top-right + bottom-right
    ctx.moveTo(goalRight, RINK_MARGIN);
    ctx.lineTo(BOARD_WIDTH - RINK_MARGIN, RINK_MARGIN);
    ctx.lineTo(BOARD_WIDTH - RINK_MARGIN, BOARD_HEIGHT - RINK_MARGIN);
    ctx.lineTo(goalRight, BOARD_HEIGHT - RINK_MARGIN);
    ctx.stroke();

    // Goal mouth bars
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(goalLeft, RINK_MARGIN - 4);
    ctx.lineTo(goalRight, RINK_MARGIN - 4);
    ctx.stroke();

    ctx.strokeStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(goalLeft, BOARD_HEIGHT - RINK_MARGIN + 4);
    ctx.lineTo(goalRight, BOARD_HEIGHT - RINK_MARGIN + 4);
    ctx.stroke();

    // AI mallet (top)
    this.drawMallet(ctx, this.aiX, this.aiY, '#f59e0b', '#fef3c7');
    // Player mallet (bottom)
    this.drawMallet(ctx, this.playerX, this.playerY, '#06b6d4', '#cffafe');

    // Puck
    ctx.beginPath();
    ctx.arc(this.puckX, this.puckY, PUCK_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Sparks
    for (const s of this.sparks) {
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    }

    if (!this.started) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        `MOUSE OR WASD/ARROWS TO MOVE\n+${GOAL_TICKETS} PER GOAL  •  1 GOAL ALLOWED = GAME OVER`,
      );
    } else if (this.gameOver) {
      const headline = this.concededGoal ? 'GOAL CONCEDED!' : '45s SHUTOUT!';
      const detail = this.shutoutBonusAwarded
        ? `GOALS: ${this.goalsScored} (+${SHUTOUT_BONUS} SHUTOUT)  •  TICKETS: ${this.baseTickets}\nPRESS SPACE OR ESC TO CONTINUE`
        : `GOALS: ${this.goalsScored}  •  TICKETS: ${this.baseTickets}\nPRESS SPACE OR ESC TO CONTINUE`;
      frame.drawGameOverBanner(headline, detail);
    }
  }

  private drawMallet(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string,
    innerColor: string,
  ): void {
    ctx.beginPath();
    ctx.arc(x, y, MALLET_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, MALLET_RADIUS * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = innerColor;
    ctx.fill();
  }
}
