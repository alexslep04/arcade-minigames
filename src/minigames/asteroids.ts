import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

type AsteroidSize = 'large' | 'medium' | 'small';

interface Asteroid {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  size: AsteroidSize;
  angle: number;
  spin: number;
  offsets: number[];
}

interface LaserBolt {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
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

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;

const SHIP_RADIUS = 11;
const SHIP_TURN_SPEED = 4.2;
const SHIP_THRUST = 260;
const SHIP_MAX_SPEED = 270;
const SHIP_DAMPING = 0.992;

const FIRE_COOLDOWN_S = 0.2;
const BOLT_SPEED = 440;
const BOLT_LIFE_S = 1.05;
const MAX_BOLTS = 8;

const ROCK_RADIUS: Record<AsteroidSize, number> = {
  large: 30,
  medium: 18,
  small: 10,
};

const ROCK_TICKETS: Record<AsteroidSize, number> = {
  large: 4,
  medium: 6,
  small: 8,
};

const ROCK_COLOR: Record<AsteroidSize, string> = {
  large: '#22d3ee',
  medium: '#38bdf8',
  small: '#c084fc',
};

const WAVE_CLEAR_BONUS = 20;

const STARFIELD = Array.from({ length: 44 }, (_, i) => ({
  x: ((i * 103 + 19) % (BOARD_WIDTH - 12)) + 6,
  y: ((i * 149 + 37) % (BOARD_HEIGHT - 12)) + 6,
  size: i % 5 === 0 ? 2 : 1.2,
  phase: i * 0.65,
}));

function wrapCoord(value: number, max: number): number {
  if (value < 0) return value + max;
  if (value >= max) return value - max;
  return value;
}

function makeRockOffsets(seed: number): number[] {
  const count = 9;
  const offsets: number[] = [];
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(seed * 3.1 + i * 2.17) * 0.16 + Math.cos(seed * 1.7 + i * 3.4) * 0.1;
    offsets.push(0.88 + wave);
  }
  return offsets;
}

/**
 * 1-life vector-neon Asteroids arcade minigame mounted inside ArcadeFrame.
 */
export class AsteroidsMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private shipX = BOARD_WIDTH / 2;
  private shipY = BOARD_HEIGHT / 2;
  private shipVx = 0;
  private shipVy = 0;
  private shipAngle = -Math.PI / 2;

  private asteroids: Asteroid[] = [];
  private bolts: LaserBolt[] = [];
  private sparks: Spark[] = [];

  private wave = 1;
  private rocksDestroyed = 0;
  private baseTickets = 0;
  private fireCooldown = 0;
  private rockSeed = 1;
  private elapsed = 0;

  private leftPressed = false;
  private rightPressed = false;
  private thrustPressed = false;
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
      this.thrustPressed = true;
    } else if (isSpace) {
      event.preventDefault();
      this.firePressed = true;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const isSpace = event.key === ' ' || event.code === 'Space';
    const lower = event.key.toLowerCase();

    if (lower === 'a' || lower === 'arrowleft') {
      this.leftPressed = false;
    } else if (lower === 'd' || lower === 'arrowright') {
      this.rightPressed = false;
    } else if (lower === 'w' || lower === 'arrowup') {
      this.thrustPressed = false;
    } else if (isSpace) {
      this.firePressed = false;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.leftPressed = false;
    this.rightPressed = false;
    this.thrustPressed = false;
    this.firePressed = false;
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
    this.spawnWave(1);
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'ASTEROIDS // VECTOR-79',
      accentColor: '#22d3ee',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'WAVE',
      initialPrimaryStatValue: '1',
      footerText:
        'SPACE TO START  •  A/D OR ARROWS ROTATE  •  W/UP THRUST  •  SPACE FIRE  •  ESC FORFEIT',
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
    this.leftPressed = false;
    this.rightPressed = false;
    this.thrustPressed = false;
    this.firePressed = false;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private spawnWave(waveNumber: number): void {
    this.asteroids = [];
    const count = Math.min(8, 3 + waveNumber);
    const speedBase = 48 + (waveNumber - 1) * 10;

    for (let i = 0; i < count; i++) {
      let x = 0;
      let y = 0;
      for (let attempt = 0; attempt < 20; attempt++) {
        const edge = (i + attempt) % 4;
        if (edge === 0) {
          x = Math.random() * BOARD_WIDTH;
          y = 24;
        } else if (edge === 1) {
          x = BOARD_WIDTH - 24;
          y = Math.random() * BOARD_HEIGHT;
        } else if (edge === 2) {
          x = Math.random() * BOARD_WIDTH;
          y = BOARD_HEIGHT - 24;
        } else {
          x = 24;
          y = Math.random() * BOARD_HEIGHT;
        }
        const dist = Math.hypot(x - this.shipX, y - this.shipY);
        if (dist >= 130) break;
      }

      const dir = Math.random() * Math.PI * 2;
      const speed = speedBase + Math.random() * 28;
      this.asteroids.push({
        x,
        y,
        vx: Math.cos(dir) * speed,
        vy: Math.sin(dir) * speed,
        radius: ROCK_RADIUS.large,
        size: 'large',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 1.1),
        offsets: makeRockOffsets(this.rockSeed++),
      });
    }
  }

  private spawnExplosion(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 50 + Math.random() * 110;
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

  private stepSimulation(dt: number): void {
    // 1. Rotate and thrust ship
    const turnDir = (this.rightPressed ? 1 : 0) - (this.leftPressed ? 1 : 0);
    this.shipAngle += turnDir * SHIP_TURN_SPEED * dt;

    if (this.thrustPressed) {
      this.shipVx += Math.cos(this.shipAngle) * SHIP_THRUST * dt;
      this.shipVy += Math.sin(this.shipAngle) * SHIP_THRUST * dt;
    }

    const damping = Math.pow(SHIP_DAMPING, dt * 60);
    this.shipVx *= damping;
    this.shipVy *= damping;

    const speed = Math.hypot(this.shipVx, this.shipVy);
    if (speed > SHIP_MAX_SPEED) {
      const scale = SHIP_MAX_SPEED / speed;
      this.shipVx *= scale;
      this.shipVy *= scale;
    }

    this.shipX = wrapCoord(this.shipX + this.shipVx * dt, BOARD_WIDTH);
    this.shipY = wrapCoord(this.shipY + this.shipVy * dt, BOARD_HEIGHT);

    // 2. Fire laser bolts
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.firePressed && this.fireCooldown <= 0 && this.bolts.length < MAX_BOLTS) {
      const noseX = this.shipX + Math.cos(this.shipAngle) * (SHIP_RADIUS + 4);
      const noseY = this.shipY + Math.sin(this.shipAngle) * (SHIP_RADIUS + 4);
      this.bolts.push({
        x: wrapCoord(noseX, BOARD_WIDTH),
        y: wrapCoord(noseY, BOARD_HEIGHT),
        vx: Math.cos(this.shipAngle) * BOLT_SPEED + this.shipVx * 0.25,
        vy: Math.sin(this.shipAngle) * BOLT_SPEED + this.shipVy * 0.25,
        life: BOLT_LIFE_S,
      });
      this.fireCooldown = FIRE_COOLDOWN_S;
      this.sound.playShot();
    }

    // 3. Move bolts
    const liveBolts: LaserBolt[] = [];
    for (const bolt of this.bolts) {
      bolt.life -= dt;
      if (bolt.life <= 0) continue;
      bolt.x = wrapCoord(bolt.x + bolt.vx * dt, BOARD_WIDTH);
      bolt.y = wrapCoord(bolt.y + bolt.vy * dt, BOARD_HEIGHT);
      liveBolts.push(bolt);
    }
    this.bolts = liveBolts;

    // 4. Move asteroids
    for (const rock of this.asteroids) {
      rock.x = wrapCoord(rock.x + rock.vx * dt, BOARD_WIDTH);
      rock.y = wrapCoord(rock.y + rock.vy * dt, BOARD_HEIGHT);
      rock.angle += rock.spin * dt;
    }

    // 5. Update sparks
    const liveSparks: Spark[] = [];
    for (const spark of this.sparks) {
      spark.life -= dt;
      if (spark.life <= 0) continue;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      liveSparks.push(spark);
    }
    this.sparks = liveSparks;

    // 6. Bolt vs Asteroid collisions
    let scoreChanged = false;
    const spawnedChildren: Asteroid[] = [];
    const survivingRocks: Asteroid[] = [];
    const consumedBolts = new Set<LaserBolt>();

    for (const rock of this.asteroids) {
      let hit = false;
      for (const bolt of this.bolts) {
        if (consumedBolts.has(bolt)) continue;
        const dist = Math.hypot(bolt.x - rock.x, bolt.y - rock.y);
        if (dist <= rock.radius + 3) {
          consumedBolts.add(bolt);
          hit = true;
          break;
        }
      }

      if (hit) {
        this.rocksDestroyed += 1;
        this.sound.playExplosion();
        this.baseTickets += ROCK_TICKETS[rock.size];
        scoreChanged = true;
        this.spawnExplosion(rock.x, rock.y, ROCK_COLOR[rock.size], 8);

        const nextSize: AsteroidSize | null =
          rock.size === 'large' ? 'medium' : rock.size === 'medium' ? 'small' : null;
        if (nextSize) {
          const baseSpeed = Math.hypot(rock.vx, rock.vy) * 1.25 + 18;
          for (let i = 0; i < 2; i++) {
            const splitAngle = Math.atan2(rock.vy, rock.vx) + (i === 0 ? 0.65 : -0.65);
            spawnedChildren.push({
              x: rock.x,
              y: rock.y,
              vx: Math.cos(splitAngle) * baseSpeed,
              vy: Math.sin(splitAngle) * baseSpeed,
              radius: ROCK_RADIUS[nextSize],
              size: nextSize,
              angle: Math.random() * Math.PI * 2,
              spin: (i === 0 ? 1 : -1) * (1.2 + Math.random() * 1.4),
              offsets: makeRockOffsets(this.rockSeed++),
            });
          }
        }
      } else {
        survivingRocks.push(rock);
      }
    }

    if (consumedBolts.size > 0) {
      this.bolts = this.bolts.filter((b) => !consumedBolts.has(b));
    }
    this.asteroids = [...survivingRocks, ...spawnedChildren];

    // 7. Ship vs Asteroid collision (1-life)
    for (const rock of this.asteroids) {
      const dist = Math.hypot(this.shipX - rock.x, this.shipY - rock.y);
      if (dist <= rock.radius + SHIP_RADIUS - 3) {
        this.gameOver = true;
        this.sound.playLifeLost();
        this.spawnExplosion(this.shipX, this.shipY, '#f87171', 16);
        this.frame?.setActionButton('[ESC] COLLECT', 'continue');
        scoreChanged = true;
        break;
      }
    }

    // 8. Wave clear
    if (!this.gameOver && this.asteroids.length === 0) {
      this.baseTickets += WAVE_CLEAR_BONUS;
      this.sound.playWin();
      this.wave += 1;
      this.spawnWave(this.wave);
      scoreChanged = true;
    }

    if (scoreChanged) {
      this.syncHeader();
    }
  }

  private syncHeader(): void {
    if (!this.frame) return;
    this.frame.setPrimaryStat(String(this.wave));
    this.frame.setTickets(this.baseTickets);
    this.frame.setHint(
      `1 LIFE  •  ROCKS: ${this.rocksDestroyed}  •  WAVE CLEAR +${WAVE_CLEAR_BONUS}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Deep space background
    ctx.fillStyle = '#040814';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Twinkling stars
    for (const star of STARFIELD) {
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(this.elapsed * 2.2 + star.phase));
      ctx.fillStyle = `rgba(165, 243, 252, ${alpha.toFixed(2)})`;
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    // Asteroids
    for (const rock of this.asteroids) {
      const color = ROCK_COLOR[rock.size];
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      ctx.strokeStyle = color;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 2;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;

      ctx.beginPath();
      const count = rock.offsets.length;
      for (let i = 0; i < count; i++) {
        const theta = (Math.PI * 2 * i) / count;
        const r = rock.radius * rock.offsets[i];
        const px = Math.cos(theta) * r;
        const py = Math.sin(theta) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Laser bolts
    for (const bolt of this.bolts) {
      ctx.save();
      ctx.fillStyle = '#fef08a';
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(bolt.x, bolt.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Explosion sparks
    for (const spark of this.sparks) {
      const alpha = Math.max(0, spark.life / spark.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = spark.color;
      ctx.fillRect(spark.x - 1.5, spark.y - 1.5, 3, 3);
      ctx.restore();
    }

    // Player ship
    ctx.save();
    ctx.translate(this.shipX, this.shipY);
    ctx.rotate(this.shipAngle);

    if (this.thrustPressed && this.started && !this.gameOver) {
      const flicker = 6 + Math.sin(this.elapsed * 45) * 4;
      ctx.fillStyle = '#fb923c';
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(-10, -4);
      ctx.lineTo(-14 - flicker, 0);
      ctx.lineTo(-10, 4);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = this.gameOver ? '#f87171' : '#e0f2fe';
    ctx.fillStyle = this.gameOver ? 'rgba(239, 68, 68, 0.35)' : 'rgba(34, 211, 238, 0.24)';
    ctx.lineWidth = 2.2;
    ctx.shadowColor = this.gameOver ? '#ef4444' : '#22d3ee';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-10, -9);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    for (let y = 0; y < BOARD_HEIGHT; y += 4) {
      ctx.fillRect(0, y, BOARD_WIDTH, 1);
    }

    if (!this.started && !this.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'A/D ROTATE  •  W THRUST\nSPACE TO FIRE  •  1 LIFE',
      );
    }

    if (this.gameOver) {
      frame.drawGameOverBanner(
        'HULL BREACHED',
        `WAVE ${this.wave}  •  ROCKS: ${this.rocksDestroyed}  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
