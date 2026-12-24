import { PANEL_HOLD_SECONDS } from '../sim/config';
import type { Rng } from '../sim/types';

export const WIRE_COLORS = ['red', 'yellow', 'blue'] as const;
export type WireColor = (typeof WIRE_COLORS)[number];

/** Canvas layout: wire ends on the left, terminals on the right. */
export const WIRE_X = 80;
export const TERMINAL_X = 340;
export const wireRowY = (row: number): number => 70 + row * 70;

const WIDTH = 420;
const HEIGHT = 260;
const HIT_RADIUS = 28;
const FLASH_SECONDS = 0.3;
const HEX: Record<WireColor, string> = { red: '#ff5470', yellow: '#ffdd63', blue: '#4aa8ff' };

/**
 * The repair mini-puzzle: click a wire end, then the terminal of the same
 * colour. All three connected reports true; the time limit or Esc reports
 * false. It reports at most once, and never from `unmount`.
 */
export class WiringPuzzle {
  /** Terminal colours from the top row down, shuffled once with the injected rng. */
  readonly terminals: readonly WireColor[];
  readonly connected: WireColor[] = [];
  private selected: WireColor | null = null;
  private wrong: number | null = null;
  private flashSeconds = 0;
  private remaining: number = PANEL_HOLD_SECONDS.repair;
  private root?: HTMLElement;
  private canvas?: HTMLCanvasElement;
  private drawn = '';
  private done = false;

  constructor(rng: Rng, private readonly onDone: (solved: boolean) => void) {
    const terminals: WireColor[] = [...WIRE_COLORS];
    for (let i = terminals.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [terminals[i], terminals[j]] = [terminals[j], terminals[i]];
    }
    this.terminals = terminals;
  }

  mount(container: HTMLElement): void {
    this.unmount();
    const doc = container.ownerDocument;
    const root = doc.createElement('div');
    root.className = 'stealth-overlay';
    const panel = doc.createElement('section');
    panel.className = 'stealth-panel wiring-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Repair wiring');
    const title = doc.createElement('strong');
    title.textContent = 'Repair wiring';
    const canvas = doc.createElement('canvas');
    canvas.className = 'wiring-canvas';
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    canvas.addEventListener('click', this.click);
    const hint = doc.createElement('span');
    hint.textContent = 'Click a wire, then its matching terminal / ESC to cancel';
    panel.append(title, canvas, hint);
    root.append(panel);
    container.append(root);
    this.root = root;
    this.canvas = canvas;
    this.drawn = '';
    this.draw();
  }

  update(dt: number): void {
    if (!this.root || this.done) return;
    this.remaining = Math.max(0, this.remaining - dt);
    if (this.flashSeconds > 0) {
      this.flashSeconds -= dt;
      if (this.flashSeconds <= 0) this.wrong = null;
    }
    this.draw();
    if (this.remaining <= 1e-6) this.report(false);
  }

  handleEscape(): void {
    if (this.root) this.report(false);
  }

  unmount(): void {
    this.root?.remove();
    this.root = this.canvas = undefined;
  }

  private report(solved: boolean): void {
    if (this.done) return;
    this.done = true;
    this.onDone(solved);
  }

  private readonly click = (event: MouseEvent): void => {
    const canvas = this.canvas;
    if (!canvas || this.done) return;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * (WIDTH / rect.width);
    const y = (event.clientY - rect.top) * (HEIGHT / rect.height);
    const row = WIRE_COLORS.findIndex((_, i) => Math.abs(y - wireRowY(i)) <= HIT_RADIUS);
    if (row < 0) return;
    if (Math.abs(x - WIRE_X) <= HIT_RADIUS) {
      if (!this.connected.includes(WIRE_COLORS[row])) this.selected = WIRE_COLORS[row];
    } else if (Math.abs(x - TERMINAL_X) <= HIT_RADIUS && this.selected) {
      if (this.terminals[row] === this.selected) {
        this.connected.push(this.selected);
        this.selected = null;
        this.wrong = null;
        this.flashSeconds = 0;
      } else if (!this.connected.includes(this.terminals[row])) {
        this.wrong = row;
        this.flashSeconds = FLASH_SECONDS;
      }
    }
    this.draw();
    if (this.connected.length === WIRE_COLORS.length) this.report(true);
  };

  /** Redraws only when the picked wire, links, flash or 0.1 s time bucket change. */
  private draw(): void {
    const ctx = this.canvas?.getContext('2d');
    if (!ctx) return;
    const tenths = Math.ceil(this.remaining * 10 - 1e-6);
    const key = `${this.selected}|${this.connected.join()}|${this.wrong}|${tenths}`;
    if (key === this.drawn) return;
    this.drawn = key;

    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#0b1026';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    // Time bar.
    ctx.fillStyle = '#ffffff22';
    ctx.fillRect(20, 14, WIDTH - 40, 10);
    ctx.fillStyle = tenths <= 30 ? '#ff5470' : '#56f4df';
    ctx.fillRect(20, 14, (WIDTH - 40) * (tenths / (PANEL_HOLD_SECONDS.repair * 10)), 10);

    ctx.lineWidth = 8;
    for (const color of this.connected) {
      ctx.strokeStyle = HEX[color];
      ctx.beginPath();
      ctx.moveTo(WIRE_X, wireRowY(WIRE_COLORS.indexOf(color)));
      ctx.lineTo(TERMINAL_X, wireRowY(this.terminals.indexOf(color)));
      ctx.stroke();
    }

    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    WIRE_COLORS.forEach((color, row) => {
      const y = wireRowY(row);
      ctx.fillStyle = HEX[color];
      ctx.beginPath();
      ctx.arc(WIRE_X, y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(color.toUpperCase(), WIRE_X - 48, y);
      if (this.selected === color) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    });
    this.terminals.forEach((color, row) => {
      const y = wireRowY(row);
      ctx.fillStyle = this.wrong === row ? '#ffffff' : HEX[color];
      ctx.fillRect(TERMINAL_X - 16, y - 16, 32, 32);
      ctx.fillStyle = HEX[color];
      ctx.fillText(color.toUpperCase(), TERMINAL_X + 48, y);
    });
  }
}
