import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

interface Bumper {
  x: number;
  y: number;
  radius: number;
  color: string;
  flash: number;
  cooldown: number;
}

interface RolloverLane {
  x: number;
  y: number;
  width: number;
  height: number;
  lit: number;
  cooldown: number;
}

interface DropTarget {
  x: number;
  y: number;
  width: number;
  height: number;
  dropped: boolean;
  flash: number;
}

interface Flipper {
  side: 'left' | 'right';
  pivotX: number;
  pivotY: number;
  length: number;
  radius: number;
  restAngle: number;
  activeAngle: number;
  angle: number;
  angularVelocity: number;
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

interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const BOARD_WIDTH = 420;
const BOARD_HEIGHT = 560;

const PLAYFIELD_LEFT = 20;
/** Slower contacts than this make no wall sound. */
const WALL_SOUND_MIN_SPEED = 60;
const PLUNGER_WALL_X = 368;
const PLAYFIELD_RIGHT = 400;
const TOP_ARCH_Y = 34;
const PLUNGER_EXIT_Y = 122;

const BALL_RADIUS = 8;
const GRAVITY = 490;
const MAX_BALL_SPEED = 780;
const FLIPPER_SPEED = 17.5;

const BUMPER_TICKETS = 4;
const ROLLOVER_TICKETS = 6;
const DROP_BANK_BONUS = 12;
const SPINNER_TICKETS = 5;

const SPINNER = {
  x: 332,
  y: 230,
  width: 28,
  height: 14,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { x: number; y: number; t: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-6) {
    return { x: ax, y: ay, t: 0 };
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return { x: ax + abx * t, y: ay + aby * t, t };
}

/**
 * 1-ball (1-life) Neon Pinball arcade minigame mounted inside ArcadeFrame.
 */
export class PinballBlitzMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private ballX = 384;
  private ballY = 486;
  private ballVx = 0;
  private ballVy = 0;
  private inPlunger = true;
  private gateClosed = false;
  private plungerKickFlash = 0;

  private bumpers: Bumper[] = [];
  private rollovers: RolloverLane[] = [];
  private dropTargets: DropTarget[] = [];
  private targetResetTimer = 0;
  private spinnerSpin = 0;
  private spinnerCooldown = 0;

  private leftFlipper: Flipper;
  private rightFlipper: Flipper;

  private sparks: Spark[] = [];
  private popups: Popup[] = [];

  private leftPressed = false;
  private rightPressed = false;

  private hits = 0;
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
      if (!this.leftPressed && !event.repeat && !this.gameOver) this.sound.playFlipper();
      this.leftPressed = true;
    } else if (lower === 'd' || lower === 'arrowright') {
      event.preventDefault();
      if (!this.rightPressed && !event.repeat && !this.gameOver) this.sound.playFlipper();
      this.rightPressed = true;
    } else if (isSpace && !event.repeat) {
      event.preventDefault();
      this.launchPlunger();
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const lower = event.key.toLowerCase();
    if (lower === 'a' || lower === 'arrowleft') {
      this.leftPressed = false;
    } else if (lower === 'd' || lower === 'arrowright') {
      this.rightPressed = false;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.leftPressed = false;
    this.rightPressed = false;
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
    this.leftFlipper = {
      side: 'left',
      pivotX: 112,
      pivotY: 486,
      length: 66,
      radius: 8,
      restAngle: 0.44,
      activeAngle: -0.52,
      angle: 0.44,
      angularVelocity: 0,
    };
    this.rightFlipper = {
      side: 'right',
      pivotX: 276,
      pivotY: 486,
      length: 66,
      radius: 8,
      restAngle: Math.PI - 0.44,
      activeAngle: Math.PI + 0.52,
      angle: Math.PI - 0.44,
      angularVelocity: 0,
    };
    this.resetTableObjects();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'NEON PINBALL // FLIP-89',
      accentColor: '#ff2d95',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'HITS',
      initialPrimaryStatValue: '0',
      footerText:
        'SPACE START / LAUNCH  •  A/LEFT & D/RIGHT FLIPPERS  •  1 BALL  •  ESC FORFEIT',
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
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.leftPressed = false;
    this.rightPressed = false;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private resetTableObjects(): void {
    this.bumpers = [
      { x: 144, y: 186, radius: 22, color: '#ff2d95', flash: 0, cooldown: 0 },
      { x: 244, y: 186, radius: 22, color: '#00f5d4', flash: 0, cooldown: 0 },
      { x: 194, y: 262, radius: 24, color: '#facc15', flash: 0, cooldown: 0 },
    ];

    this.rollovers = [
      { x: 112, y: 84, width: 32, height: 34, lit: 0, cooldown: 0 },
      { x: 178, y: 74, width: 32, height: 34, lit: 0, cooldown: 0 },
      { x: 244, y: 84, width: 32, height: 34, lit: 0, cooldown: 0 },
    ];

    this.dropTargets = [
      { x: 30, y: 238, width: 12, height: 28, dropped: false, flash: 0 },
      { x: 30, y: 274, width: 12, height: 28, dropped: false, flash: 0 },
      { x: 30, y: 310, width: 12, height: 28, dropped: false, flash: 0 },
    ];
  }

  private launchPlunger(): void {
    if (!this.inPlunger) return;
    this.inPlunger = false;
    this.gateClosed = false;
    this.plungerKickFlash = 0.25;
    this.sound.playShot();
    this.ballVx = -18 + (Math.random() - 0.5) * 16;
    this.ballVy = -685 - Math.random() * 45;
    this.spawnSparks(this.ballX, this.ballY + 8, '#00f5d4', 8);
  }

  private awardTickets(amount: number, x: number, y: number, label: string, color: string): void {
    this.baseTickets += amount;
    this.hits += 1;
    this.popups.push({
      x,
      y,
      text: label,
      color,
      life: 0.75,
    });
  }

  private spawnSparks(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 55 + Math.random() * 120;
      const maxLife = 0.22 + Math.random() * 0.22;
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

  private stepFlipper(flipper: Flipper, pressed: boolean, dt: number): void {
    const target = pressed ? flipper.activeAngle : flipper.restAngle;
    const prevAngle = flipper.angle;
    const diff = target - flipper.angle;
    const maxStep = FLIPPER_SPEED * dt;
    if (Math.abs(diff) <= maxStep) {
      flipper.angle = target;
    } else {
      flipper.angle += Math.sign(diff) * maxStep;
    }
    flipper.angularVelocity = dt > 0 ? (flipper.angle - prevAngle) / dt : 0;
  }

  private collideSegment(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    restitution: number,
    extraRadius = 0,
    bounce: 'wall' | 'slingshot' = 'wall',
  ): boolean {
    const pt = closestPointOnSegment(this.ballX, this.ballY, ax, ay, bx, by);
    const dx = this.ballX - pt.x;
    const dy = this.ballY - pt.y;
    const dist = Math.hypot(dx, dy);
    const minDist = BALL_RADIUS + extraRadius;

    if (dist < minDist && dist > 1e-6) {
      const nx = dx / dist;
      const ny = dy / dist;
      this.ballX = pt.x + nx * minDist;
      this.ballY = pt.y + ny * minDist;

      const vn = this.ballVx * nx + this.ballVy * ny;
      // A ball resting or rolling on a rail is silent; only real impacts sound.
      if (vn < -WALL_SOUND_MIN_SPEED) {
        if (bounce === 'slingshot') this.sound.playBumper();
        else this.sound.playPuckWall();
      }
      if (vn < 0) {
        this.ballVx -= (1 + restitution) * vn * nx;
        this.ballVy -= (1 + restitution) * vn * ny;
      }
      return true;
    }
    return false;
  }

  private collideFlipper(flipper: Flipper): void {
    const tipX = flipper.pivotX + Math.cos(flipper.angle) * flipper.length;
    const tipY = flipper.pivotY + Math.sin(flipper.angle) * flipper.length;
    const pt = closestPointOnSegment(
      this.ballX,
      this.ballY,
      flipper.pivotX,
      flipper.pivotY,
      tipX,
      tipY,
    );
    const dx = this.ballX - pt.x;
    const dy = this.ballY - pt.y;
    const dist = Math.hypot(dx, dy);
    const minDist = BALL_RADIUS + flipper.radius;

    if (dist < minDist && dist > 1e-6) {
      const nx = dx / dist;
      const ny = dy / dist;
      this.ballX = pt.x + nx * minDist;
      this.ballY = pt.y + ny * minDist;

      // Tangential velocity of flipper at contact point
      const rx = pt.x - flipper.pivotX;
      const ry = pt.y - flipper.pivotY;
      const surfVx = -flipper.angularVelocity * ry;
      const surfVy = flipper.angularVelocity * rx;

      const relVx = this.ballVx - surfVx;
      const relVy = this.ballVy - surfVy;
      const relVn = relVx * nx + relVy * ny;

      if (relVn < 0) {
        const restitution = 0.72;
        this.ballVx -= (1 + restitution) * relVn * nx;
        this.ballVy -= (1 + restitution) * relVn * ny;

        // Extra upward kick when flipper is actively snapping upward
        const snappingUp =
          (flipper.side === 'left' && flipper.angularVelocity < -1) ||
          (flipper.side === 'right' && flipper.angularVelocity > 1);
        if (snappingUp) {
          const boost = 190 + pt.t * 170;
          this.ballVx += nx * boost * 0.45;
          this.ballVy = Math.min(this.ballVy - boost * 0.65, -360);
          this.spawnSparks(pt.x, pt.y, '#ff2d95', 5);
        }
      }
    }
  }

  private stepSimulation(dt: number): void {
    this.plungerKickFlash = Math.max(0, this.plungerKickFlash - dt);
    this.spinnerCooldown = Math.max(0, this.spinnerCooldown - dt);
    this.spinnerSpin = Math.max(0, this.spinnerSpin - dt * 6);

    for (const bumper of this.bumpers) {
      bumper.flash = Math.max(0, bumper.flash - dt);
      bumper.cooldown = Math.max(0, bumper.cooldown - dt);
    }
    for (const lane of this.rollovers) {
      lane.lit = Math.max(0, lane.lit - dt);
      lane.cooldown = Math.max(0, lane.cooldown - dt);
    }
    for (const target of this.dropTargets) {
      target.flash = Math.max(0, target.flash - dt);
    }
    if (this.targetResetTimer > 0) {
      this.targetResetTimer -= dt;
      if (this.targetResetTimer <= 0) {
        for (const target of this.dropTargets) {
          target.dropped = false;
          target.flash = 0.25;
        }
      }
    }

    this.stepFlipper(this.leftFlipper, this.leftPressed, dt);
    this.stepFlipper(this.rightFlipper, this.rightPressed, dt);

    // Update particles
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0) this.sparks.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.y -= 28 * dt;
      p.life -= dt;
      if (p.life <= 0) this.popups.splice(i, 1);
    }

    if (this.inPlunger) {
      this.ballX = 384;
      this.ballY = 486;
      this.ballVx = 0;
      this.ballVy = 0;
      return;
    }

    // Integrate ball
    this.ballVy += GRAVITY * dt;
    this.ballX += this.ballVx * dt;
    this.ballY += this.ballVy * dt;

    // Close one-way gate once ball enters main playfield
    if (!this.gateClosed && this.ballX < PLUNGER_WALL_X - BALL_RADIUS - 4) {
      this.gateClosed = true;
    }

    // Outer boundary walls
    if (this.ballX - BALL_RADIUS < PLAYFIELD_LEFT) {
      this.ballX = PLAYFIELD_LEFT + BALL_RADIUS;
      if (this.ballVx < -WALL_SOUND_MIN_SPEED) this.sound.playPuckWall();
      this.ballVx = Math.abs(this.ballVx) * 0.78;
    }
    if (this.ballX + BALL_RADIUS > PLAYFIELD_RIGHT) {
      this.ballX = PLAYFIELD_RIGHT - BALL_RADIUS;
      if (this.ballVx > WALL_SOUND_MIN_SPEED) this.sound.playPuckWall();
      this.ballVx = -Math.abs(this.ballVx) * 0.78;
    }
    if (this.ballY - BALL_RADIUS < TOP_ARCH_Y) {
      this.ballY = TOP_ARCH_Y + BALL_RADIUS;
      if (this.ballVy < -WALL_SOUND_MIN_SPEED) this.sound.playPuckWall();
      this.ballVy = Math.abs(this.ballVy) * 0.78;
    }

    // Top-right curve guiding plunger shot cleanly left into rollovers
    this.collideSegment(PLUNGER_WALL_X - 4, TOP_ARCH_Y, PLAYFIELD_RIGHT, TOP_ARCH_Y + 46, 0.85);
    this.collideSegment(PLAYFIELD_LEFT, TOP_ARCH_Y + 46, PLAYFIELD_LEFT + 44, TOP_ARCH_Y, 0.82);

    // Inner plunger divider wall
    const dividerTop = this.gateClosed ? TOP_ARCH_Y : PLUNGER_EXIT_Y;
    this.collideSegment(PLUNGER_WALL_X, dividerTop, PLUNGER_WALL_X, BOARD_HEIGHT - 16, 0.78, 3);

    // Lower angled guide rails feeding into flippers
    this.collideSegment(PLAYFIELD_LEFT, 412, this.leftFlipper.pivotX, this.leftFlipper.pivotY, 0.72, 3);
    this.collideSegment(PLUNGER_WALL_X, 412, this.rightFlipper.pivotX, this.rightFlipper.pivotY, 0.72, 3);

    // Slingshot triangles above flippers
    if (this.collideSegment(58, 360, 102, 424, 1.15, 2, 'slingshot')) {
      this.spawnSparks(this.ballX, this.ballY, '#38bdf8', 5);
    }
    if (this.collideSegment(330, 360, 286, 424, 1.15, 2, 'slingshot')) {
      this.spawnSparks(this.ballX, this.ballY, '#38bdf8', 5);
    }

    // Flippers
    this.collideFlipper(this.leftFlipper);
    this.collideFlipper(this.rightFlipper);

    // Neon Bumpers (+4)
    for (const bumper of this.bumpers) {
      const dx = this.ballX - bumper.x;
      const dy = this.ballY - bumper.y;
      const dist = Math.hypot(dx, dy);
      const minDist = BALL_RADIUS + bumper.radius;
      if (dist < minDist && dist > 1e-6) {
        const nx = dx / dist;
        const ny = dy / dist;
        this.ballX = bumper.x + nx * minDist;
        this.ballY = bumper.y + ny * minDist;
        const kickSpeed = Math.max(360, Math.hypot(this.ballVx, this.ballVy) * 1.08);
        this.ballVx = nx * kickSpeed;
        this.ballVy = ny * kickSpeed;
        if (bumper.cooldown <= 0) {
          bumper.flash = 0.25;
          bumper.cooldown = 0.14;
          this.sound.playBumper();
          this.awardTickets(BUMPER_TICKETS, bumper.x, bumper.y - 16, `+${BUMPER_TICKETS}`, bumper.color);
          this.spawnSparks(bumper.x + nx * bumper.radius, bumper.y + ny * bumper.radius, bumper.color, 7);
        }
      }
    }

    // Upper Roll-Over Lanes (+6)
    for (const lane of this.rollovers) {
      if (
        lane.cooldown <= 0 &&
        this.ballX >= lane.x &&
        this.ballX <= lane.x + lane.width &&
        this.ballY >= lane.y &&
        this.ballY <= lane.y + lane.height
      ) {
        lane.lit = 0.65;
        lane.cooldown = 0.45;
        this.sound.playPoint();
        this.awardTickets(
          ROLLOVER_TICKETS,
          lane.x + lane.width / 2,
          lane.y,
          `+${ROLLOVER_TICKETS} LANE`,
          '#38bdf8',
        );
        this.spawnSparks(lane.x + lane.width / 2, lane.y + lane.height / 2, '#38bdf8', 6);
      }
    }

    // 3 Drop Targets (+12 bonus when all 3 cleared, then reset)
    for (const target of this.dropTargets) {
      if (target.dropped) continue;
      const closestX = clamp(this.ballX, target.x, target.x + target.width);
      const closestY = clamp(this.ballY, target.y, target.y + target.height);
      const dx = this.ballX - closestX;
      const dy = this.ballY - closestY;
      const dist = Math.hypot(dx, dy);
      if (dist < BALL_RADIUS) {
        target.dropped = true;
        target.flash = 0.35;
        this.sound.playTargetHit();
        this.ballVx = Math.max(190, Math.abs(this.ballVx) * 0.9);
        this.spawnSparks(target.x + target.width, target.y + target.height / 2, '#facc15', 8);

        if (this.dropTargets.every((t) => t.dropped)) {
          this.awardTickets(
            DROP_BANK_BONUS,
            target.x + 68,
            target.y,
            `+${DROP_BANK_BONUS} BANK!`,
            '#fde047',
          );
          this.targetResetTimer = 0.65;
        }
      }
    }

    // Spinner Ramp (+5)
    if (
      this.spinnerCooldown <= 0 &&
      this.ballX >= SPINNER.x - BALL_RADIUS &&
      this.ballX <= SPINNER.x + SPINNER.width + BALL_RADIUS &&
      this.ballY >= SPINNER.y - BALL_RADIUS &&
      this.ballY <= SPINNER.y + SPINNER.height + BALL_RADIUS
    ) {
      this.spinnerCooldown = 0.4;
      this.spinnerSpin = 1.0;
      this.sound.playPegTick();
      this.awardTickets(SPINNER_TICKETS, SPINNER.x, SPINNER.y - 12, `+${SPINNER_TICKETS} SPIN`, '#c084fc');
      this.spawnSparks(SPINNER.x + SPINNER.width / 2, SPINNER.y + SPINNER.height / 2, '#c084fc', 6);
    }

    // Clamp max ball speed
    const speed = Math.hypot(this.ballVx, this.ballVy);
    if (speed > MAX_BALL_SPEED) {
      const scale = MAX_BALL_SPEED / speed;
      this.ballVx *= scale;
      this.ballVy *= scale;
    }

    // Drain check (1 ball = 1 life)
    if (this.ballY - BALL_RADIUS > BOARD_HEIGHT) {
      this.sound.playDrain();
      this.triggerGameOver();
    }
  }

  private triggerGameOver(): void {
    this.gameOver = true;
    this.frame?.setActionButton('[SPACE/ESC] CONTINUE', 'continue');
    this.frame?.setHint('BALL DRAINED — PRESS SPACE OR ESC TO COLLECT');
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(String(this.hits));
    this.frame.setTickets(this.baseTickets);
    if (!this.started) {
      this.frame.setHint('PRESS SPACE TO START');
    } else if (!this.gameOver) {
      this.frame.setHint(this.inPlunger ? 'PRESS SPACE TO LAUNCH BALL' : 'KEEP THE BALL ALIVE!');
    }
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Background
    ctx.fillStyle = '#090616';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Subtle neon grid lines
    ctx.strokeStyle = 'rgba(255, 45, 149, 0.08)';
    ctx.lineWidth = 1;
    for (let x = PLAYFIELD_LEFT; x <= PLAYFIELD_RIGHT; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, TOP_ARCH_Y);
      ctx.lineTo(x, BOARD_HEIGHT);
      ctx.stroke();
    }
    for (let y = TOP_ARCH_Y; y <= BOARD_HEIGHT; y += 28) {
      ctx.beginPath();
      ctx.moveTo(PLAYFIELD_LEFT, y);
      ctx.lineTo(PLAYFIELD_RIGHT, y);
      ctx.stroke();
    }

    // Outer table frame + plunger divider
    ctx.strokeStyle = '#ff2d95';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(PLAYFIELD_LEFT, BOARD_HEIGHT);
    ctx.lineTo(PLAYFIELD_LEFT, TOP_ARCH_Y + 46);
    ctx.lineTo(PLAYFIELD_LEFT + 44, TOP_ARCH_Y);
    ctx.lineTo(PLUNGER_WALL_X - 4, TOP_ARCH_Y);
    ctx.lineTo(PLAYFIELD_RIGHT, TOP_ARCH_Y + 46);
    ctx.lineTo(PLAYFIELD_RIGHT, BOARD_HEIGHT);
    ctx.stroke();

    // Inner plunger wall
    ctx.strokeStyle = this.gateClosed ? '#00f5d4' : '#64748b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(PLUNGER_WALL_X, this.gateClosed ? TOP_ARCH_Y : PLUNGER_EXIT_Y);
    ctx.lineTo(PLUNGER_WALL_X, BOARD_HEIGHT - 16);
    ctx.stroke();

    // Lower flipper guide rails
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(PLAYFIELD_LEFT, 412);
    ctx.lineTo(this.leftFlipper.pivotX, this.leftFlipper.pivotY);
    ctx.moveTo(PLUNGER_WALL_X, 412);
    ctx.lineTo(this.rightFlipper.pivotX, this.rightFlipper.pivotY);
    ctx.stroke();

    // Slingshots
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(58, 360);
    ctx.lineTo(102, 424);
    ctx.moveTo(330, 360);
    ctx.lineTo(286, 424);
    ctx.stroke();

    // Upper roll-over lanes
    for (const lane of this.rollovers) {
      ctx.fillStyle = lane.lit > 0 ? 'rgba(56, 189, 248, 0.45)' : 'rgba(56, 189, 248, 0.12)';
      ctx.fillRect(lane.x, lane.y, lane.width, lane.height);
      ctx.strokeStyle = lane.lit > 0 ? '#e0f2fe' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(lane.x, lane.y, lane.width, lane.height);
    }

    // 3 Drop targets
    for (const target of this.dropTargets) {
      if (target.dropped) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.25)';
        ctx.lineWidth = 1;
        ctx.strokeRect(target.x, target.y, target.width, target.height);
      } else {
        ctx.fillStyle = target.flash > 0 ? '#ffffff' : '#facc15';
        ctx.fillRect(target.x, target.y, target.width, target.height);
      }
    }

    // Spinner ramp
    const spinScale = Math.max(0.2, Math.abs(Math.cos(this.elapsed * (4 + this.spinnerSpin * 26))));
    ctx.fillStyle = this.spinnerSpin > 0 ? '#e879f9' : '#c084fc';
    const spinnerH = SPINNER.height * spinScale;
    ctx.fillRect(
      SPINNER.x,
      SPINNER.y + (SPINNER.height - spinnerH) / 2,
      SPINNER.width,
      spinnerH,
    );
    ctx.strokeStyle = '#f5d0fe';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(SPINNER.x, SPINNER.y, SPINNER.width, SPINNER.height);

    // Glowing neon bumpers
    for (const bumper of this.bumpers) {
      ctx.beginPath();
      ctx.arc(bumper.x, bumper.y, bumper.radius + (bumper.flash > 0 ? 4 : 0), 0, Math.PI * 2);
      ctx.fillStyle = bumper.flash > 0 ? '#ffffff' : bumper.color;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(bumper.x, bumper.y, bumper.radius * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = '#090616';
      ctx.fill();
    }

    // Plunger spring visual
    ctx.fillStyle = this.plungerKickFlash > 0 ? '#00f5d4' : '#f43f5e';
    const plungerTop = this.inPlunger ? 498 : 490;
    ctx.fillRect(374, plungerTop, 20, BOARD_HEIGHT - plungerTop - 8);

    // Flippers
    this.drawFlipper(ctx, this.leftFlipper);
    this.drawFlipper(ctx, this.rightFlipper);

    // Ball
    ctx.beginPath();
    ctx.arc(this.ballX, this.ballY, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Sparks
    for (const s of this.sparks) {
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    }

    // Popups
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 13px "Courier New", Consolas, monospace';
    for (const p of this.popups) {
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }

    if (!this.started) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'A/D FLIPPERS  •  SPACE LAUNCHES BALL\n1 BALL — SCORE BUMPERS, LANES & TARGETS',
      );
    } else if (this.gameOver) {
      frame.drawGameOverBanner(
        'BALL DRAINED',
        `TICKETS EARNED: ${this.baseTickets}\nPRESS SPACE OR ESC TO CONTINUE`,
      );
    }
  }

  private drawFlipper(ctx: CanvasRenderingContext2D, flipper: Flipper): void {
    const tipX = flipper.pivotX + Math.cos(flipper.angle) * flipper.length;
    const tipY = flipper.pivotY + Math.sin(flipper.angle) * flipper.length;

    ctx.strokeStyle = '#ff2d95';
    ctx.lineWidth = flipper.radius * 2;
    ctx.beginPath();
    ctx.moveTo(flipper.pivotX, flipper.pivotY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(flipper.pivotX, flipper.pivotY, flipper.radius * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
  }
}
