import type { SoundManager } from '../audio/sfx';
import { WHACK_A_MOLE_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

export type HoleOccupant = 'empty' | 'mole' | 'bomb';

export interface MoleHole {
  index: number;
  occupant: HoleOccupant;
  timer: number;
}

export interface WhackAMoleState {
  timeRemaining: number;
  holes: MoleHole[];
  spawnTimer: number;
  molesWhacked: number;
  streak: number;
  baseTickets: number;
  hitBomb: boolean;
  gameOver: boolean;
}

export interface WhackAMoleStepResult {
  expired: boolean;
  spawned: boolean;
}

export interface WhackResult {
  outcome: 'hit' | 'bomb' | 'miss';
  ticketsAwarded: number;
}

interface WhackPopup {
  holeIndex: number;
  text: string;
  color: string;
  ttl: number;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const HOLE_COUNT = 9;
const GRID_COLS = 3;
const GRID_ROWS = 3;
const GRID_LEFT = 36;
const GRID_TOP = 62;
const CELL_WIDTH = 136;
const CELL_HEIGHT = 132;

const INITIAL_SPAWN_DELAY_S = 0.35;
const BOMB_CHANCE = 0.18;

const HOLE_KEYS = ['Q', 'W', 'E', 'A', 'S', 'D', 'Z', 'X', 'C'] as const;

const KEY_TO_HOLE: Record<string, number> = {
  q: 0,
  w: 1,
  e: 2,
  a: 3,
  s: 4,
  d: 5,
  z: 6,
  x: 7,
  c: 8,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getHoleCenter(index: number): { cx: number; cy: number } {
  const row = Math.floor(index / GRID_COLS);
  const col = index % GRID_COLS;
  return {
    cx: GRID_LEFT + (col + 0.5) * CELL_WIDTH,
    cy: GRID_TOP + (row + 0.5) * CELL_HEIGHT,
  };
}

function getHoleIndexAtCanvasPoint(x: number, y: number): number {
  if (
    x < GRID_LEFT ||
    x >= GRID_LEFT + GRID_COLS * CELL_WIDTH ||
    y < GRID_TOP ||
    y >= GRID_TOP + GRID_ROWS * CELL_HEIGHT
  ) {
    return -1;
  }
  const col = Math.floor((x - GRID_LEFT) / CELL_WIDTH);
  const row = Math.floor((y - GRID_TOP) / CELL_HEIGHT);
  const index = row * GRID_COLS + col;
  return index >= 0 && index < HOLE_COUNT ? index : -1;
}

/**
 * Creates a fresh 45-second Whack-a-Mole simulation state with 9 empty holes.
 */
export function createWhackAMoleState(): WhackAMoleState {
  const holes: MoleHole[] = Array.from({ length: HOLE_COUNT }, (_, index) => ({
    index,
    occupant: 'empty',
    timer: 0,
  }));

  return {
    timeRemaining: WHACK_A_MOLE_CONFIG.durationSeconds,
    holes,
    spawnTimer: INITIAL_SPAWN_DELAY_S,
    molesWhacked: 0,
    streak: 0,
    baseTickets: 0,
    hitBomb: false,
    gameOver: false,
  };
}

/**
 * Advances the Whack-a-Mole countdown timer, active target lifetimes, and spawns.
 */
export function stepWhackAMole(
  state: WhackAMoleState,
  dt: number,
  rng: () => number = Math.random,
): WhackAMoleStepResult {
  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) {
    return { expired: false, spawned: false };
  }

  state.timeRemaining = Math.max(0, state.timeRemaining - dt);
  if (state.timeRemaining <= 0) {
    state.timeRemaining = 0;
    state.gameOver = true;
    return { expired: true, spawned: false };
  }

  // Advance active hole lifetimes
  for (const hole of state.holes) {
    if (hole.occupant === 'empty') continue;
    hole.timer -= dt;
    if (hole.timer <= 0) {
      hole.occupant = 'empty';
      hole.timer = 0;
    }
  }

  // Escalate pace as remaining time drops
  const progress = clamp(
    1 - state.timeRemaining / Math.max(1, WHACK_A_MOLE_CONFIG.durationSeconds),
    0,
    1,
  );
  let spawned = false;

  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    const emptyHoles = state.holes.filter((h) => h.occupant === 'empty');
    const activeCount = state.holes.length - emptyHoles.length;
    const maxActive = progress > 0.55 ? 4 : 3;

    if (emptyHoles.length > 0 && activeCount < maxActive) {
      const pickIdx = Math.min(
        emptyHoles.length - 1,
        Math.max(0, Math.floor(rng() * emptyHoles.length)),
      );
      const chosen = emptyHoles[pickIdx];
      const isBomb = rng() < BOMB_CHANCE;
      // Pop-up duration scales from ~1.35s early down to ~0.95s late
      const duration = clamp(1.35 - progress * 0.35 - rng() * 0.05, 0.95, 1.35);

      chosen.occupant = isBomb ? 'bomb' : 'mole';
      chosen.timer = duration;
      spawned = true;
    }

    const baseInterval = 0.72 - progress * 0.28;
    state.spawnTimer = Math.max(0.32, baseInterval + rng() * 0.12);
  }

  return { expired: false, spawned };
}

/**
 * Tickets the next mole strike pays at the given streak: base plus streak bonus,
 * never more than `maxTicketsPerStrike`.
 */
function strikeTickets(streak: number): number {
  const streakBonus = streak * WHACK_A_MOLE_CONFIG.streakBonusStep;
  return Math.min(
    WHACK_A_MOLE_CONFIG.maxTicketsPerStrike,
    WHACK_A_MOLE_CONFIG.ticketsPerMole + streakBonus,
  );
}

/**
 * Resolves whacking a hole by index (0-8): scores moles with streak bonus, resets streak on miss, or triggers 1-life bomb game over.
 */
export function whackHole(state: WhackAMoleState, holeIndex: number): WhackResult {
  if (
    state.gameOver ||
    !Number.isInteger(holeIndex) ||
    holeIndex < 0 ||
    holeIndex >= state.holes.length
  ) {
    return { outcome: 'miss', ticketsAwarded: 0 };
  }

  const hole = state.holes[holeIndex];
  if (hole.occupant === 'mole') {
    const ticketsAwarded = strikeTickets(state.streak);
    state.baseTickets += ticketsAwarded;
    state.molesWhacked += 1;
    state.streak += 1;
    hole.occupant = 'empty';
    hole.timer = 0;
    return { outcome: 'hit', ticketsAwarded };
  }

  if (hole.occupant === 'bomb') {
    hole.timer = 0;
    state.hitBomb = true;
    state.gameOver = true;
    return { outcome: 'bomb', ticketsAwarded: 0 };
  }

  state.streak = 0;
  return { outcome: 'miss', ticketsAwarded: 0 };
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Whack-a-Mole cabinet.
 */
export class WhackAMoleMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: WhackAMoleState;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private readonly popups: WhackPopup[] = [];
  private elapsed = 0;
  private lastDisplayedSeconds: number = WHACK_A_MOLE_CONFIG.durationSeconds;
  private mounted = false;
  private started = false;
  private finished = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    const isSpace = event.key === ' ' || event.code === 'Space';

    if (!this.started) {
      if (isSpace) {
        event.preventDefault();
        this.started = true;
        this.sound.playUiClick();
        this.render();
      }
      return;
    }

    if (this.state.gameOver) {
      if (!event.repeat && (isSpace || event.key === 'Enter')) {
        event.preventDefault();
        this.completeNaturally();
      }
      return;
    }

    const holeIndex = KEY_TO_HOLE[event.key.toLowerCase()];
    if (holeIndex !== undefined && !event.repeat) {
      event.preventDefault();
      this.performWhack(holeIndex);
    }
  };

  private readonly handleCanvasClick = (event: MouseEvent): void => {
    const canvas = this.frame?.canvas;
    if (!this.mounted || this.finished || !canvas) return;

    if (this.state.gameOver) {
      this.completeNaturally();
      return;
    }

    if (!this.started) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const canvasX = ((event.clientX - rect.left) / rect.width) * BOARD_WIDTH;
    const canvasY = ((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT;
    const holeIndex = getHoleIndexAtCanvasPoint(canvasX, canvasY);
    if (holeIndex >= 0) {
      this.performWhack(holeIndex);
    }
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
    this.state = createWhackAMoleState();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'WHACK-A-MOLE // REFLEX-9',
      accentColor: '#f59e0b',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'TIME',
      initialPrimaryStatValue: `${WHACK_A_MOLE_CONFIG.durationSeconds}s`,
      footerText:
        'SPACE TO START  •  QWE / ASD / ZXC OR CLICK HOLES  •  ESC TO FORFEIT',
      onActionClick: () => {
        this.handleEscape();
      },
    });

    if (frame.canvas.style) {
      frame.canvas.style.cursor = 'pointer';
    }
    frame.canvas.addEventListener('click', this.handleCanvasClick);

    this.frame = frame;
    this.mountedView = container.ownerDocument.defaultView;
    this.mountedView?.addEventListener('keydown', this.handleKeyDown);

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

    // Fade feedback popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].ttl -= clampedDt;
      if (this.popups[i].ttl <= 0) {
        this.popups.splice(i, 1);
      }
    }

    if (!this.started || this.state.gameOver) {
      this.render();
      return;
    }

    const stepResult = stepWhackAMole(this.state, clampedDt);
    const displaySeconds = Math.ceil(this.state.timeRemaining);
    if (displaySeconds !== this.lastDisplayedSeconds) {
      this.lastDisplayedSeconds = displaySeconds;
      this.syncHeader();
    }

    if (stepResult.expired) {
      this.sound.playWin();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      this.syncHeader();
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
      baseTickets: this.state.baseTickets,
      completedNaturally: true,
    };
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.mountedView?.removeEventListener('keydown', this.handleKeyDown);
    if (this.frame?.canvas) {
      this.frame.canvas.removeEventListener('click', this.handleCanvasClick);
    }
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.popups.length = 0;
  }

  private performWhack(holeIndex: number): void {
    const res = whackHole(this.state, holeIndex);
    if (res.outcome === 'hit') {
      this.sound.playSnakeEat();
      this.popups.push({
        holeIndex,
        text: `+${res.ticketsAwarded}`,
        color: '#fde047',
        ttl: 0.45,
      });
    } else if (res.outcome === 'bomb') {
      this.sound.playLose();
      this.popups.push({
        holeIndex,
        text: 'BOOM!',
        color: '#f87171',
        ttl: 0.7,
      });
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    } else {
      this.sound.playBrickHit();
      this.popups.push({
        holeIndex,
        text: 'MISS',
        color: '#94a3b8',
        ttl: 0.3,
      });
    }

    this.syncHeader();
    this.render();
  }

  private handleExitAction(): void {
    this.sound.playUiClick();
    if (this.state.gameOver) {
      this.completeNaturally();
    } else {
      this.finishWithResult({ baseTickets: 0, completedNaturally: false });
    }
  }

  private completeNaturally(): void {
    this.finishWithResult({
      baseTickets: this.state.baseTickets,
      completedNaturally: true,
    });
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onComplete(result);
  }

  private syncHeader(): void {
    if (!this.frame) return;
    const secs = Math.ceil(this.state.timeRemaining);
    this.frame.setPrimaryStat(`${secs}s`);
    this.frame.setTickets(this.state.baseTickets);
    const nextBonus = strikeTickets(this.state.streak) - WHACK_A_MOLE_CONFIG.ticketsPerMole;
    this.frame.setHint(
      `STREAK: ${this.state.streak} (+${nextBonus} NEXT)  •  AVOID RED BOMBS`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    const canvas = frame?.canvas;
    if (!frame || !ctx || !canvas) return;

    const width = BOARD_WIDTH;
    const height = BOARD_HEIGHT;

    // Warm dark arcade cabinet background
    ctx.fillStyle = '#120a04';
    ctx.fillRect(0, 0, width, height);

    // Subtle amber grid
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 24; x < width; x += 24) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 24; y < height; y += 24) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Top countdown bar
    const barX = 36;
    const barY = 20;
    const barW = width - 72;
    const barH = 14;
    const timeRatio = clamp(
      this.state.timeRemaining / Math.max(1, WHACK_A_MOLE_CONFIG.durationSeconds),
      0,
      1,
    );

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = this.state.timeRemaining <= 10 ? '#ef4444' : '#f59e0b';
    ctx.fillRect(barX, barY, barW * timeRatio, barH);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
    ctx.strokeRect(barX, barY, barW, barH);

    // 3x3 Hole Grid
    for (const hole of this.state.holes) {
      const { cx, cy } = getHoleCenter(hole.index);

      // Hole socket base
      ctx.save();
      ctx.fillStyle = '#050301';
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 16, 46, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Occupant rendering
      if (hole.occupant === 'mole') {
        const popOffset = Math.sin(this.elapsed * 10 + hole.index) * 2;
        ctx.fillStyle = '#f59e0b';
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = 12;

        // Mole dome
        ctx.beginPath();
        ctx.arc(cx, cy - 6 + popOffset, 28, Math.PI, 0);
        ctx.lineTo(cx + 28, cy + 18);
        ctx.lineTo(cx - 28, cy + 18);
        ctx.closePath();
        ctx.fill();

        // Eyes and snout
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#1c0f02';
        ctx.beginPath();
        ctx.arc(cx - 10, cy - 10 + popOffset, 4, 0, Math.PI * 2);
        ctx.arc(cx + 10, cy - 10 + popOffset, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 1 + popOffset, 10, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#b45309';
        ctx.beginPath();
        ctx.arc(cx, cy - 1 + popOffset, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (hole.occupant === 'bomb') {
        const pulse = 1 + 0.08 * Math.sin(this.elapsed * 18);
        ctx.fillStyle = '#dc2626';
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(cx, cy - 4, 25 * pulse, 0, Math.PI * 2);
        ctx.fill();

        // Sparking fuse
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 28);
        ctx.lineTo(cx + 10, cy - 38);
        ctx.stroke();

        // Skull emblem (eyes + cross)
        ctx.fillStyle = '#fef2f2';
        ctx.beginPath();
        ctx.arc(cx - 8, cy - 8, 4.5, 0, Math.PI * 2);
        ctx.arc(cx + 8, cy - 8, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(cx - 8, cy + 4, 16, 4);
      }

      // Keycap hint beneath hole
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.78)';
      ctx.font = 'bold 13px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`[${HOLE_KEYS[hole.index]}]`, cx, cy + 50);
      ctx.restore();
    }

    // Floating hit/miss popups
    for (const popup of this.popups) {
      const { cx, cy } = getHoleCenter(popup.holeIndex);
      const lift = (0.45 - Math.min(0.45, popup.ttl)) * 42;
      ctx.save();
      ctx.fillStyle = popup.color;
      ctx.font = 'bold 18px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(popup.text, cx, cy - 24 - lift);
      ctx.restore();
    }

    // CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    for (let y = 0; y < height; y += 4) {
      ctx.fillRect(0, y, width, 1);
    }

    // Start banner
    if (!this.started && !this.state.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'QWE / ASD / ZXC OR CLICK HOLES\nAVOID RED SKULL BOMBS!',
      );
    }

    // Game over banner
    if (this.state.gameOver) {
      const headline = this.state.hitBomb ? 'BOMB DETONATED!' : 'TIME UP!';
      frame.drawGameOverBanner(
        headline,
        `MOLES: ${this.state.molesWhacked}  •  +${this.state.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
