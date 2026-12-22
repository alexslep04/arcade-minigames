import type { SoundManager } from '../audio/sfx';
import { SNAKE_CONFIG } from '../sim/config';
import type { MinigameController, MinigameResult } from './types';

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface GridPoint {
  x: number;
  y: number;
}

export interface SnakeState {
  gridSize: number;
  segments: GridPoint[];
  direction: Direction;
  directionQueue: Direction[];
  food: GridPoint | null;
  foodEaten: number;
  crashed: boolean;
}

const DIRECTION_DELTAS: Record<Direction, GridPoint> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

const KEY_TO_DIRECTION: Record<string, Direction> = {
  arrowup: 'up',
  w: 'up',
  arrowdown: 'down',
  s: 'down',
  arrowleft: 'left',
  a: 'left',
  arrowright: 'right',
  d: 'right',
};

const MAX_DIRECTION_QUEUE = 2;
const INITIAL_STEP_INTERVAL_S = 0.14;
const MIN_STEP_INTERVAL_S = 0.07;
const STEP_SPEEDUP_PER_FOOD_S = 0.0035;
const CRASH_BANNER_DURATION_S = 0.9;
const CANVAS_SIZE_PX = 440;

function spawnFood(
  gridSize: number,
  segments: readonly GridPoint[],
  rng: () => number,
): GridPoint | null {
  const occupied = new Set<number>();
  for (const seg of segments) {
    occupied.add(seg.y * gridSize + seg.x);
  }

  const unoccupied: GridPoint[] = [];
  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      if (!occupied.has(y * gridSize + x)) {
        unoccupied.push({ x, y });
      }
    }
  }

  if (unoccupied.length === 0) {
    return null;
  }

  const index = Math.min(
    unoccupied.length - 1,
    Math.max(0, Math.floor(rng() * unoccupied.length)),
  );
  return unoccupied[index];
}

/**
 * Creates a fresh Snake simulation state on the configured 20x20 grid.
 */
export function createSnakeState(rng: () => number = Math.random): SnakeState {
  const gridSize = SNAKE_CONFIG.gridSize;
  const centerY = Math.floor(gridSize / 2);
  const headX = Math.floor(gridSize / 2);
  const segments: GridPoint[] = [
    { x: headX, y: centerY },
    { x: headX - 1, y: centerY },
    { x: headX - 2, y: centerY },
  ];

  return {
    gridSize,
    segments,
    direction: 'right',
    directionQueue: [],
    food: spawnFood(gridSize, segments, rng),
    foodEaten: 0,
    crashed: false,
  };
}

/**
 * Queues a turn into the 2-slot buffer, blocking duplicates and 180-degree reversals.
 */
export function queueDirection(state: SnakeState, next: Direction): void {
  if (state.crashed || state.directionQueue.length >= MAX_DIRECTION_QUEUE) {
    return;
  }

  const reference =
    state.directionQueue.length > 0
      ? state.directionQueue[state.directionQueue.length - 1]
      : state.direction;

  if (next === reference || OPPOSITE_DIRECTION[next] === reference) {
    return;
  }

  state.directionQueue.push(next);
}

/**
 * Advances the Snake grid state by one tick.
 */
export function stepSnake(
  state: SnakeState,
  rng: () => number = Math.random,
): { ateFood: boolean; crashed: boolean } {
  if (state.crashed) {
    return { ateFood: false, crashed: true };
  }

  if (state.directionQueue.length > 0) {
    state.direction = state.directionQueue.shift()!;
  }

  const delta = DIRECTION_DELTAS[state.direction];
  const head = state.segments[0];
  const nextHead: GridPoint = { x: head.x + delta.x, y: head.y + delta.y };

  if (
    nextHead.x < 0 ||
    nextHead.x >= state.gridSize ||
    nextHead.y < 0 ||
    nextHead.y >= state.gridSize
  ) {
    state.crashed = true;
    return { ateFood: false, crashed: true };
  }

  const ateFood =
    state.food !== null && nextHead.x === state.food.x && nextHead.y === state.food.y;

  // Tail vacates its cell on a non-eating step, so stepping into it is safe.
  const collisionEnd = ateFood ? state.segments.length : state.segments.length - 1;
  for (let i = 0; i < collisionEnd; i++) {
    const seg = state.segments[i];
    if (seg.x === nextHead.x && seg.y === nextHead.y) {
      state.crashed = true;
      return { ateFood: false, crashed: true };
    }
  }

  state.segments.unshift(nextHead);
  if (ateFood) {
    state.foodEaten += 1;
    state.food = spawnFood(state.gridSize, state.segments, rng);
  } else {
    state.segments.pop();
  }

  return { ateFood, crashed: false };
}

/**
 * Computes base ticket payout for Snake including milestone bonuses.
 */
export function calculateSnakeBaseTickets(foodEaten: number): number {
  if (!Number.isFinite(foodEaten) || foodEaten <= 0) {
    return 0;
  }
  const count = Math.floor(foodEaten);
  let total = count * SNAKE_CONFIG.ticketsPerFood;

  for (const milestone of SNAKE_CONFIG.milestones) {
    if (count >= milestone.food) {
      total += milestone.bonus;
    }
  }

  return total;
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Snake arcade cabinet.
 */
export class SnakeMinigame implements MinigameController {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: SnakeState;

  private root: HTMLElement | null = null;
  private mountedView: Window | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private foodValueEl: HTMLElement | null = null;
  private ticketsValueEl: HTMLElement | null = null;
  private milestoneHintEl: HTMLElement | null = null;
  private actionButtonEl: HTMLButtonElement | null = null;

  private stepAccumulator = 0;
  private crashTimer = 0;
  private elapsed = 0;
  private mounted = false;
  private started = false;
  private finished = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    if (!this.started) {
      if (event.key === ' ' || event.code === 'Space') {
        event.preventDefault();
        this.started = true;
        this.sound.playUiClick();
        this.render();
      }
      return;
    }

    if (this.state.crashed && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.completeNaturally();
      return;
    }

    const mapped = KEY_TO_DIRECTION[event.key.toLowerCase()];
    if (mapped) {
      event.preventDefault();
      queueDirection(this.state, mapped);
    }
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
    this.state = createSnakeState();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:200',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'background:rgba(4,8,6,0.82)',
      'backdrop-filter:blur(4px)',
      'font-family:"Courier New",Consolas,monospace',
      'color:#6ee787',
    ].join(';');

    const cabinet = doc.createElement('div');
    cabinet.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'gap:12px',
      'padding:18px 20px',
      'background:#07120b',
      'border:3px solid #22c55e',
      'border-radius:10px',
      'box-shadow:0 0 36px rgba(34,197,94,0.28),inset 0 0 24px rgba(16,185,129,0.12)',
    ].join(';');

    const header = doc.createElement('div');
    header.style.cssText = [
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'gap:16px',
      'border-bottom:1px solid #166534',
      'padding-bottom:10px',
    ].join(';');

    const titleWrap = doc.createElement('div');
    titleWrap.style.cssText = 'display:flex;flex-direction:column;gap:2px;';

    const title = doc.createElement('div');
    title.textContent = 'SNAKE // CRT-20';
    title.style.cssText =
      'font-size:18px;font-weight:700;letter-spacing:2px;color:#4ade80;text-shadow:0 0 8px rgba(74,222,128,0.5);';

    const milestoneHint = doc.createElement('div');
    milestoneHint.style.cssText = 'font-size:11px;color:#86efac;opacity:0.85;';
    this.milestoneHintEl = milestoneHint;

    titleWrap.append(title, milestoneHint);

    const statsWrap = doc.createElement('div');
    statsWrap.style.cssText = 'display:flex;align-items:center;gap:16px;font-size:14px;';

    const foodStat = doc.createElement('div');
    foodStat.append('FOOD: ');
    const foodStrong = doc.createElement('strong');
    foodStrong.style.color = '#bbf7d0';
    foodStrong.textContent = '0';
    foodStat.appendChild(foodStrong);
    this.foodValueEl = foodStrong;

    const ticketStat = doc.createElement('div');
    ticketStat.append('TICKETS: ');
    const ticketStrong = doc.createElement('strong');
    ticketStrong.style.color = '#fde047';
    ticketStrong.textContent = '0';
    ticketStat.appendChild(ticketStrong);
    this.ticketsValueEl = ticketStrong;

    const forfeitBtn = doc.createElement('button');
    forfeitBtn.type = 'button';
    forfeitBtn.textContent = '[ESC] FORFEIT';
    forfeitBtn.style.cssText = [
      'background:#14281b',
      'color:#fca5a5',
      'border:1px solid #dc2626',
      'border-radius:4px',
      'padding:5px 10px',
      'font-family:inherit',
      'font-size:12px',
      'font-weight:700',
      'cursor:pointer',
    ].join(';');
    forfeitBtn.addEventListener('click', () => {
      this.handleEscape();
    });
    this.actionButtonEl = forfeitBtn;

    statsWrap.append(foodStat, ticketStat, forfeitBtn);
    header.append(titleWrap, statsWrap);

    const canvas = doc.createElement('canvas');
    canvas.width = CANVAS_SIZE_PX;
    canvas.height = CANVAS_SIZE_PX;
    canvas.style.cssText = [
      'display:block',
      'background:#030a05',
      'border:2px solid #15803d',
      'border-radius:4px',
      'box-shadow:inset 0 0 18px rgba(0,0,0,0.9)',
    ].join(';');

    const footer = doc.createElement('div');
    footer.textContent =
      'SPACE TO START  •  WASD / ARROWS TO STEER  •  ESC TO FORFEIT (0 TICKETS)';
    footer.style.cssText =
      'text-align:center;font-size:11px;letter-spacing:1px;color:#86efac;opacity:0.8;';

    cabinet.append(header, canvas, footer);
    overlay.appendChild(cabinet);
    container.appendChild(overlay);

    this.root = overlay;
    this.mountedView = doc.defaultView;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    this.mountedView?.addEventListener('keydown', this.handleKeyDown);
    this.syncHeader();
    this.render();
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

    if (this.state.crashed) {
      this.crashTimer += clampedDt;
      this.render();
      if (this.crashTimer >= CRASH_BANNER_DURATION_S) {
        this.completeNaturally();
      }
      return;
    }

    this.stepAccumulator += clampedDt;
    const stepInterval = this.getStepInterval();

    while (this.stepAccumulator >= stepInterval && !this.state.crashed) {
      this.stepAccumulator -= stepInterval;
      const stepResult = stepSnake(this.state);

      if (stepResult.ateFood) {
        this.sound.playSnakeEat();
        this.syncHeader();
      }

      if (stepResult.crashed) {
        this.sound.playSnakeCrash();
        this.crashTimer = 0;
        if (this.actionButtonEl) {
          this.actionButtonEl.textContent = '[ESC] CONTINUE';
          this.actionButtonEl.style.color = '#86efac';
          this.actionButtonEl.style.borderColor = '#22c55e';
        }
        break;
      }
    }

    this.render();
  }

  handleEscape(): void {
    if (!this.mounted || this.finished) return;
    this.handleExitAction();
  }

  forceEnd(): MinigameResult {
    this.finished = true;
    return {
      baseTickets: calculateSnakeBaseTickets(this.state.foodEaten),
      completedNaturally: true,
    };
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.mountedView?.removeEventListener('keydown', this.handleKeyDown);
    this.root?.remove();

    this.root = null;
    this.mountedView = null;
    this.canvas = null;
    this.ctx = null;
    this.foodValueEl = null;
    this.ticketsValueEl = null;
    this.milestoneHintEl = null;
    this.actionButtonEl = null;
  }

  private getStepInterval(): number {
    return Math.max(
      MIN_STEP_INTERVAL_S,
      INITIAL_STEP_INTERVAL_S - this.state.foodEaten * STEP_SPEEDUP_PER_FOOD_S,
    );
  }

  private handleExitAction(): void {
    this.sound.playUiClick();
    if (this.state.crashed) {
      this.completeNaturally();
    } else {
      this.finishWithResult({ baseTickets: 0, completedNaturally: false });
    }
  }

  private completeNaturally(): void {
    this.finishWithResult({
      baseTickets: calculateSnakeBaseTickets(this.state.foodEaten),
      completedNaturally: true,
    });
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onComplete(result);
  }

  private syncHeader(): void {
    const food = this.state.foodEaten;
    if (this.foodValueEl) {
      this.foodValueEl.textContent = String(food);
    }
    if (this.ticketsValueEl) {
      this.ticketsValueEl.textContent = String(calculateSnakeBaseTickets(food));
    }
    if (this.milestoneHintEl) {
      const nextMilestone = SNAKE_CONFIG.milestones.find((m) => food < m.food);
      this.milestoneHintEl.textContent = nextMilestone
        ? `NEXT BONUS: ${nextMilestone.food} FOOD (+${nextMilestone.bonus})`
        : 'ALL MILESTONES CLEARED!';
    }
  }

  private render(): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;

    const size = canvas.width;
    const cellSize = size / this.state.gridSize;

    // Background
    ctx.fillStyle = '#030a05';
    ctx.fillRect(0, 0, size, size);

    // Grid lines
    ctx.strokeStyle = '#0b2212';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < this.state.gridSize; i++) {
      const pos = i * cellSize;
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, size);
      ctx.moveTo(0, pos);
      ctx.lineTo(size, pos);
    }
    ctx.stroke();

    // Food
    if (this.state.food) {
      const pulse = 0.78 + 0.22 * Math.sin(this.elapsed * 7);
      const cx = (this.state.food.x + 0.5) * cellSize;
      const cy = (this.state.food.y + 0.5) * cellSize;
      const radius = cellSize * 0.34 * pulse;

      ctx.save();
      ctx.fillStyle = '#facc15';
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Snake segments (draw tail to head)
    const totalSegments = this.state.segments.length;
    for (let i = totalSegments - 1; i >= 0; i--) {
      const seg = this.state.segments[i];
      const pad = i === 0 ? 1.5 : 2.5;
      const x = seg.x * cellSize + pad;
      const y = seg.y * cellSize + pad;
      const w = cellSize - pad * 2;

      if (i === 0) {
        ctx.fillStyle = this.state.crashed ? '#f87171' : '#4ade80';
      } else {
        const shade = Math.max(0.45, 1 - (i / Math.max(totalSegments, 1)) * 0.5);
        ctx.fillStyle = this.state.crashed
          ? `rgba(220,38,38,${shade.toFixed(2)})`
          : `rgba(34,197,94,${shade.toFixed(2)})`;
      }

      ctx.fillRect(x, y, w, w);
    }

    // Subtle CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < size; y += 4) {
      ctx.fillRect(0, y, size, 1);
    }

    // Start banner (wait for Space before moving)
    if (!this.started && !this.state.crashed) {
      ctx.fillStyle = 'rgba(3,10,5,0.72)';
      ctx.fillRect(0, size * 0.36, size, size * 0.28);

      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      ctx.strokeRect(18, size * 0.36, size - 36, size * 0.28);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 24px "Courier New", Consolas, monospace';
      ctx.fillText('PRESS SPACE TO START', size / 2, size * 0.48);

      ctx.fillStyle = '#86efac';
      ctx.font = '13px "Courier New", Consolas, monospace';
      ctx.fillText('WASD / ARROWS TO STEER', size / 2, size * 0.57);
    }

    // Crash banner
    if (this.state.crashed) {
      ctx.fillStyle = 'rgba(3,10,5,0.78)';
      ctx.fillRect(0, size * 0.34, size, size * 0.32);

      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.strokeRect(12, size * 0.34, size - 24, size * 0.32);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 28px "Courier New", Consolas, monospace';
      ctx.fillText('SYSTEM CRASH!', size / 2, size * 0.47);

      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 16px "Courier New", Consolas, monospace';
      const tickets = calculateSnakeBaseTickets(this.state.foodEaten);
      ctx.fillText(
        `FOOD: ${this.state.foodEaten}  •  +${tickets} BASE TICKETS`,
        size / 2,
        size * 0.57,
      );
    }
  }
}
