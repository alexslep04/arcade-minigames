import { ArcadeFrame } from './arcadeFrame';
import type { MinigameController, MinigameResult } from './types';

const capsules = ['#ff6998', '#56f4df', '#ffce48', '#af91ff'];
const center = (index: number) => 60 + index * 120;

export function clawGrip(x: number) {
  const index = Math.max(0, Math.min(3, Math.round((x - 60) / 120)));
  const offset = Math.abs(center(index) - x);
  return { index, chance: Math.max(0, 1 - (offset / 32) ** 2) };
}

export class ClawMachineMinigame implements MinigameController {
  private frame?: ArcadeFrame;
  private view?: Window;
  private phase: 'ready' | 'aim' | 'drop' | 'done' = 'ready';
  private keys = new Set<string>();
  private rail = 240;
  private elapsed = 0;
  private x = 240;
  private caught = -1;

  constructor(
    private readonly onComplete: (grabbed: boolean) => void,
    private readonly rng = Math.random,
  ) {}

  mount(container: HTMLElement): void {
    this.frame = new ArcadeFrame(container, {
      title: 'Prize Claw', accentColor: '#56f4df',
      canvasWidth: 480, canvasHeight: 400,
      primaryStatLabel: 'GRIP', initialPrimaryStatValue: '—',
      footerText: 'A / D   Move     •     SPACE   Drop     •     ESC   Forfeit',
      onActionClick: () => this.handleEscape(),
    });
    this.frame.setHint('One drop • Aim for the center of a capsule');
    this.view = container.ownerDocument.defaultView ?? window;
    this.view.addEventListener('keydown', this.down);
    this.view.addEventListener('keyup', this.up);
    this.view.addEventListener('blur', this.clear);
    this.draw();
  }

  private clear = () => this.keys.clear();
  private up = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  private down = (e: KeyboardEvent) => {
    if (e.repeat || this.phase === 'done') return;
    if (e.code === 'KeyA' || e.code === 'KeyD') this.keys.add(e.code);
    if (e.code !== 'Space') return;
    e.preventDefault();
    if (this.phase === 'ready') {
      this.phase = 'aim';
    } else if (this.phase === 'aim') {
      this.phase = 'drop';
      this.elapsed = 0;
      const { index, chance } = clawGrip(this.x);
      if (this.rng() < chance) this.caught = index;
    }
  };

  update(dt: number): void {
    if (this.phase === 'done' || this.phase === 'ready') return;
    this.elapsed += dt;
    if (this.phase === 'aim') {
      const dir = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
      this.rail = Math.max(55, Math.min(425, this.rail + dir * dt * 180));
      this.x = this.rail + 18 * Math.sin(this.elapsed * Math.PI * 2);
      this.frame?.setPrimaryStat(Math.round(100 * clawGrip(this.x).chance) + '%');
    } else if (this.elapsed >= 1.6) {
      this.phase = 'done';
      this.onComplete(this.caught >= 0);
      return;
    }
    this.draw();
  }

  handleEscape(): void {
    if (this.phase === 'done') return;
    this.forceEnd();
    this.onComplete(false);
  }

  forceEnd(): MinigameResult {
    this.phase = 'done';
    return { baseTickets: 0, completedNaturally: false };
  }

  unmount(): void {
    this.forceEnd();
    this.view?.removeEventListener('keydown', this.down);
    this.view?.removeEventListener('keyup', this.up);
    this.view?.removeEventListener('blur', this.clear);
    this.frame?.unmount();
    this.frame = undefined;
    this.view = undefined;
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
    const lifting = dropping && this.elapsed >= 0.6;
    const depth = dropping ? Math.min(1, this.elapsed / 0.6, Math.max(0, (1.3 - this.elapsed) / 0.6)) : 0;
    const y = 70 + depth * 218;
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
    if (!dropping) {
      ctx.fillStyle = '#ffffff55';
      for (let i = 120; i < 324; i += 14) ctx.fillRect(this.x - 1, i, 2, 7);
    }
    capsules.forEach((color, index) => {
      const held = lifting && index === this.caught;
      const cx = held ? this.x : center(index);
      const cy = held ? y + 40 : 328;
      disk(cx, cy, 32, color);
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
      ctx.lineTo(this.x + side * (lifting ? 24 : 34), y + 54);
    }
    ctx.stroke();
    disk(this.x, y, 14, '#ff6998');
    disk(this.x, y, 7, '#fff');
    if (this.phase === 'ready') this.frame?.drawStartBanner('PRIZE CLAW', 'SPACE to start');
  }
}
