import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { MinigameController, MinigameResult } from './types';

const capsules = ['#ff6998', '#56f4df', '#ffce48', '#af91ff'];
const center = (index: number) => 60 + index * 120;

export const CLAW_CAPSULE_RADIUS_PX = 32;
export const CLAW_SWING_PX = 40;
export const CLAW_SWING_PERIOD_S = 1.4;
/** Seconds of aiming with neither A nor D held before the motor hum fades, and how long the fade takes. */
export const CLAW_HUM_IDLE_FADE_AFTER_S = 3;
export const CLAW_HUM_IDLE_FADE_OUT_S = 0.5;
/** Seconds into the drop when the claw closes, and when it is back up. */
const GRAB_AT_S = 0.6;
const RAISED_AT_S = 1.3;

/** Index of the capsule the claw closes on at `x`, or -1 for an empty grab. */
export function clawCatch(x: number): number {
  const index = Math.max(0, Math.min(capsules.length - 1, Math.round((x - 60) / 120)));
  return Math.abs(x - center(index)) <= CLAW_CAPSULE_RADIUS_PX ? index : -1;
}

/** Grip strength (0..100) over time: slow, non-periodic and mostly low. */
export function createGripSignal(rng: () => number): (t: number) => number {
  const [p1, p2, p3] = [rng(), rng(), rng()].map(roll => roll * 2 * Math.PI);
  const wave = (t: number, period: number, phase: number) => Math.sin(2 * Math.PI * t / period + phase);
  return t => {
    const s = 0.5 + 0.5 * (0.5 * wave(t, 4.6, p1) + 0.3 * wave(t, 2.9, p2) + 0.2 * wave(t, 7.3, p3));
    return 100 * s ** 2.2;
  };
}

export class ClawMachineMinigame implements MinigameController {
  private frame?: ArcadeFrame;
  private view?: Window;
  private doc?: Document;
  private phase: 'ready' | 'aim' | 'drop' | 'done' = 'ready';
  private keys = new Set<string>();
  private rail = 240;
  private elapsed = 0;
  /** Seconds of aiming since A or D was last held. */
  private idle = 0;
  private x = 240;
  private caught = -1;
  private held = false;

  constructor(
    private readonly sound: SoundManager,
    private readonly onComplete: (grabbed: boolean) => void,
    private readonly rng = Math.random,
    private readonly gripSignal = createGripSignal(rng),
  ) {}

  mount(container: HTMLElement): void {
    this.frame = new ArcadeFrame(container, {
      title: 'Prize Claw', accentColor: '#56f4df',
      canvasWidth: 480, canvasHeight: 400,
      primaryStatLabel: 'GRIP', initialPrimaryStatValue: '—',
      footerText: 'A / D   Move     •     SPACE   Drop     •     ESC   Forfeit',
      onActionClick: () => this.handleEscape(),
    });
    this.frame.setHint('One drop • Catch a capsule • GRIP decides if it holds');
    this.view = container.ownerDocument.defaultView ?? window;
    this.view.addEventListener('keydown', this.down);
    this.view.addEventListener('keyup', this.up);
    this.view.addEventListener('blur', this.clear);
    this.doc = container.ownerDocument;
    this.doc.addEventListener('visibilitychange', this.visibility);
    this.draw();
  }

  private clear = () => this.keys.clear();
  /** A hidden page gets no updates, so the hum must not keep running there. */
  private visibility = () => {
    if (this.doc?.visibilityState === 'hidden') this.sound.playClawMotorStop();
    else if ((this.phase === 'aim' && this.idle < CLAW_HUM_IDLE_FADE_AFTER_S) ||
      (this.phase === 'drop' && this.elapsed < RAISED_AT_S)) {
      this.sound.playClawMotorStart();
    }
  };
  private up = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  private down = (e: KeyboardEvent) => {
    if (e.repeat || this.phase === 'done') return;
    if (e.code === 'KeyA' || e.code === 'KeyD') this.keys.add(e.code);
    if (e.code !== 'Space') return;
    e.preventDefault();
    if (this.phase === 'ready') {
      this.phase = 'aim';
      this.sound.playClawMotorStart();
    } else if (this.phase === 'aim') {
      // While aiming, `elapsed` is the grip clock; it restarts to time the drop.
      const locked = this.gripSignal(this.elapsed);
      this.caught = clawCatch(this.x);
      if (this.caught >= 0) this.held = this.rng() * 100 < locked;
      this.phase = 'drop';
      this.sound.playClawMotorStart(); // The hum may have faded while idle.
      this.sound.playClawDrop();
      this.elapsed = 0;
    }
  };

  update(dt: number): void {
    if (this.phase === 'done' || this.phase === 'ready') return;
    const previous = this.elapsed;
    this.elapsed += dt;
    if (this.phase === 'drop') {
      if (previous < GRAB_AT_S && this.elapsed >= GRAB_AT_S) this.sound.playClawGrab();
      if (this.elapsed >= RAISED_AT_S) this.sound.playClawMotorStop();
    }
    if (this.phase === 'aim') {
      this.updateIdleHum(dt);
      const dir = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
      this.rail = Math.max(55, Math.min(425, this.rail + dir * dt * 180));
      this.x = this.rail + CLAW_SWING_PX * Math.sin(2 * Math.PI * this.elapsed / CLAW_SWING_PERIOD_S);
      this.frame?.setPrimaryStat(Math.round(this.gripSignal(this.elapsed)) + '%');
    } else if (this.elapsed >= 1.6) {
      this.phase = 'done';
      this.sound.playClawMotorStop();
      this.onComplete(this.held);
      return;
    }
    this.draw();
  }

  /** Fades the hum once the claw has been left alone, and brings it back on A or D. */
  private updateIdleHum(dt: number): void {
    if (this.keys.size > 0) {
      this.idle = 0;
      this.sound.playClawMotorStart(); // Does nothing while the hum is running.
      return;
    }
    const wasRunning = this.idle < CLAW_HUM_IDLE_FADE_AFTER_S;
    this.idle += dt;
    if (wasRunning && this.idle >= CLAW_HUM_IDLE_FADE_AFTER_S) {
      this.sound.playClawMotorStop(CLAW_HUM_IDLE_FADE_OUT_S);
    }
  }

  handleEscape(): void {
    if (this.phase === 'done') return;
    this.forceEnd();
    this.onComplete(false);
  }

  forceEnd(): MinigameResult {
    this.phase = 'done';
    this.sound.playClawMotorStop();
    return { baseTickets: 0, completedNaturally: false };
  }

  unmount(): void {
    this.forceEnd();
    this.view?.removeEventListener('keydown', this.down);
    this.view?.removeEventListener('keyup', this.up);
    this.view?.removeEventListener('blur', this.clear);
    this.doc?.removeEventListener('visibilitychange', this.visibility);
    this.frame?.unmount();
    this.frame = undefined;
    this.view = undefined;
    this.doc = undefined;
  }

  getDisplayCanvas() { return this.frame?.canvas ?? null; }

  private draw(): void {
    const ctx = this.frame?.ctx;
    if (!ctx) return;
    const disk = (x: number, y: number, r: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    const dropping = this.phase === 'drop';
    const lifting = dropping && this.elapsed >= GRAB_AT_S;
    const depth = dropping ? Math.min(1, this.elapsed / GRAB_AT_S, Math.max(0, (RAISED_AT_S - this.elapsed) / GRAB_AT_S)) : 0;
    const y = 70 + depth * 218;
    // A weak grip loses the capsule 1.0s into the drop; it falls back to rest.
    const slipped = dropping && this.caught >= 0 && !this.held && this.elapsed >= 1;
    const fall = slipped ? Math.min(1, (this.elapsed - 1) / 0.35) ** 2 : 0;
    const sky = ctx.createLinearGradient(0, 0, 0, 400);
    sky.addColorStop(0, '#11112f');
    sky.addColorStop(1, '#662d96');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 480, 400);
    for (let i = 0; i < 75; i++) disk(i * 79 % 480, i * 47 % 350, i % 3 + 1, '#ffffff40');
    ctx.fillStyle = '#211951';
    ctx.fillRect(0, 360, 480, 40);
    ctx.fillStyle = '#56f4df';
    ctx.fillRect(0, 360, 480, 4);
    ctx.fillRect(0, 18, 480, 4);
    ctx.fillRect(this.rail - 26, 10, 52, 20);
    capsules.forEach((color, index) => {
      let cx = center(index);
      let cy = 328;
      if (lifting && index === this.caught) {
        // The claw is halfway up (y = 179) at the moment of the slip.
        const fromY = slipped ? 219 : y + 40;
        cx = this.x + (cx - this.x) * fall;
        cy = fromY + (cy - fromY) * fall;
      }
      disk(cx, cy, CLAW_CAPSULE_RADIUS_PX, color);
      disk(cx, cy, 27, '#ffffff66');
      disk(cx - 12, cy - 15, 6, '#fff');
      ctx.fillStyle = '#211951';
      ctx.fillRect(cx - 32, cy - 2, 64, 5);
      disk(cx, cy, 14, '#211951');
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('?', cx, cy + 7);
    });
    ctx.strokeStyle = '#e0faff';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(this.rail, 24);
    ctx.lineTo(this.x, y);
    for (const side of [-1, 1]) {
      ctx.moveTo(this.x, y);
      ctx.lineTo(this.x + side * 34, y + 20);
      ctx.lineTo(this.x + side * (lifting && !slipped ? 24 : 34), y + 54);
    }
    ctx.stroke();
    disk(this.x, y, 14, '#ff6998');
    disk(this.x, y, 7, '#fff');
    if (this.phase === 'ready') this.frame?.drawStartBanner('PRIZE CLAW', 'SPACE to start');
  }
}
