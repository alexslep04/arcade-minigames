import type { SoundManager } from '../audio/sfx';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

interface ChartNote {
  lane: number;
  hitTime: number;
  hit: boolean;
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

const LANE_COUNT = 4;
const HIGHWAY_LEFT = 80;
const HIGHWAY_WIDTH = 320;
const LANE_WIDTH = HIGHWAY_WIDTH / LANE_COUNT;
const SPAWN_Y = 38;
const HIT_LINE_Y = 398;

const CHART_DURATION_S = 45;
const NOTE_TRAVEL_TIME_S = 1.45;
const PERFECT_WINDOW_S = 0.085;
const GOOD_WINDOW_S = 0.175;
const MISS_THRESHOLD_S = 0.19;

const GOOD_TICKETS = 3;
const PERFECT_TICKETS = 4;
const STREAK_INTERVAL = 10;
const STREAK_BONUS = 4;
const COMPLETION_BONUS = 20;

const LANE_COLORS = ['#f472b6', '#38bdf8', '#4ade80', '#facc15'] as const;
const LANE_LABELS = ['D / ←', 'F / ↓', 'J / ↑', 'K / →'] as const;

function buildChart(): ChartNote[] {
  // Deterministic 45-second musical chart (26 notes, escalating rhythm)
  const rawSteps: ReadonlyArray<readonly [number, number]> = [
    [1.8, 0],
    [3.8, 1],
    [5.8, 2],
    [7.8, 3],
    [9.8, 2],
    [11.6, 1],
    [13.4, 0],
    [15.2, 1],
    [17.0, 2],
    [18.8, 3],
    [20.4, 1],
    [22.0, 0],
    [23.6, 2],
    [25.2, 3],
    [26.8, 1],
    [28.4, 0],
    [29.9, 2],
    [31.4, 3],
    [32.9, 2],
    [34.4, 1],
    [35.8, 0],
    [37.2, 3],
    [38.6, 1],
    [40.0, 2],
    [41.3, 0],
    [42.6, 3],
  ];

  return rawSteps.map(([hitTime, lane]) => ({
    lane,
    hitTime,
    hit: false,
  }));
}

/**
 * 45-second 1-life 4-lane Rhythm Beat arcade minigame mounted inside ArcadeFrame.
 */
export class RhythmBeatMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onFinish: (result: MinigameResult) => void;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private notes: ChartNote[] = buildChart();
  private laneFlashTimers = [0, 0, 0, 0];
  private popups: FloatingNote[] = [];

  private chartTime = 0;
  private hits = 0;
  private perfects = 0;
  private streak = 0;
  private baseTickets = 0;
  private failReason = '';
  private chartCompleted = false;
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

    if (event.repeat || this.gameOver) return;

    const lane = this.mapKeyToLane(lower);
    if (lane !== null) {
      event.preventDefault();
      this.triggerLane(lane);
    }
  };

  constructor(sound: SoundManager, onFinish: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onFinish = onFinish;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'RHYTHM BEAT // SYNTH-4K',
      accentColor: '#38bdf8',
      canvasWidth: BOARD_WIDTH,
      canvasHeight: BOARD_HEIGHT,
      primaryStatLabel: 'TIME',
      initialPrimaryStatValue: `${CHART_DURATION_S.toFixed(1)}s`,
      footerText:
        `SPACE TO START  •  D F J K OR ARROWS  •  MISS OR EMPTY TAP = OUT  •  45s CLEAR +${COMPLETION_BONUS}`,
      onActionClick: () => {
        this.handleEscape();
      },
    });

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

    if (!this.started) {
      this.render();
      return;
    }

    this.stepEffects(clampedDt);

    if (!this.gameOver) {
      this.stepSimulation(clampedDt);
    }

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
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onFinish(result);
  }

  private mapKeyToLane(lowerKey: string): number | null {
    if (lowerKey === 'd' || lowerKey === 'arrowleft') return 0;
    if (lowerKey === 'f' || lowerKey === 'arrowdown') return 1;
    if (lowerKey === 'j' || lowerKey === 'arrowup') return 2;
    if (lowerKey === 'k' || lowerKey === 'arrowright') return 3;
    return null;
  }

  private triggerLane(lane: number): void {
    this.laneFlashTimers[lane] = 0.16;

    // Find closest unhit note in this lane within the hit window
    let bestNote: ChartNote | null = null;
    let bestDelta = Infinity;

    for (const note of this.notes) {
      if (note.hit || note.lane !== lane) continue;
      const delta = Math.abs(note.hitTime - this.chartTime);
      if (delta <= GOOD_WINDOW_S && delta < bestDelta) {
        bestDelta = delta;
        bestNote = note;
      }
    }

    if (!bestNote) {
      // Tapping an empty lane = 1-life game over
      this.failReason = 'EMPTY LANE TAP';
      this.sound.playNoteMiss();
      this.gameOver = true;
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      this.syncHeader();
      this.render();
      return;
    }

    bestNote.hit = true;
    this.sound.playNoteHit();
    const isPerfect = bestDelta <= PERFECT_WINDOW_S;
    const earned = isPerfect ? PERFECT_TICKETS : GOOD_TICKETS;

    this.hits += 1;
    if (isPerfect) this.perfects += 1;
    this.streak += 1;
    this.baseTickets += earned;

    const laneCenterX = HIGHWAY_LEFT + lane * LANE_WIDTH + LANE_WIDTH / 2;
    this.popups.push({
      x: laneCenterX,
      y: HIT_LINE_Y - 24,
      text: isPerfect ? `PERFECT +${earned}` : `GOOD +${earned}`,
      color: isPerfect ? '#fde047' : '#38bdf8',
      life: 0.75,
    });

    if (this.streak % STREAK_INTERVAL === 0) {
      this.baseTickets += STREAK_BONUS;
      this.popups.push({
        x: BOARD_WIDTH / 2,
        y: 130,
        text: `${this.streak} STREAK! +${STREAK_BONUS}`,
        color: '#4ade80',
        life: 1.0,
      });
    }

    this.syncHeader();
    this.render();
  }

  private stepEffects(dt: number): void {
    for (let i = 0; i < LANE_COUNT; i++) {
      this.laneFlashTimers[i] = Math.max(0, this.laneFlashTimers[i] - dt);
    }
    this.popups = this.popups
      .map((p) => ({ ...p, y: p.y - 36 * dt, life: p.life - dt }))
      .filter((p) => p.life > 0);
  }

  private stepSimulation(dt: number): void {
    this.chartTime += dt;

    // Check if any unhit note passed the miss line
    for (const note of this.notes) {
      if (!note.hit && this.chartTime - note.hitTime > MISS_THRESHOLD_S) {
        this.failReason = 'MISSED BEAT';
        this.sound.playNoteMiss();
        this.gameOver = true;
        this.frame?.setActionButton('[ESC] COLLECT', 'continue');
        this.syncHeader();
        return;
      }
    }

    // Check 45-second chart completion
    if (this.chartTime >= CHART_DURATION_S) {
      this.chartTime = CHART_DURATION_S;
      this.chartCompleted = true;
      this.baseTickets += COMPLETION_BONUS;
      this.sound.playWin();
      this.gameOver = true;
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      this.syncHeader();
      return;
    }

    this.syncHeader();
  }

  private syncHeader(): void {
    if (!this.frame) return;
    const remaining = Math.max(0, CHART_DURATION_S - this.chartTime);
    this.frame.setPrimaryStat(`${remaining.toFixed(1)}s`);
    this.frame.setTickets(this.baseTickets);
    this.frame.setHint(
      `1 LIFE  •  STREAK: ${this.streak}  •  HITS: ${this.hits}  •  CLEAR +${COMPLETION_BONUS}`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx) return;

    // Synthwave background
    ctx.fillStyle = '#060918';
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Top progress bar
    const progress = Math.min(1, this.chartTime / CHART_DURATION_S);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(HIGHWAY_LEFT, 16, HIGHWAY_WIDTH, 10);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(HIGHWAY_LEFT, 16, HIGHWAY_WIDTH * progress, 10);
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1;
    ctx.strokeRect(HIGHWAY_LEFT, 16, HIGHWAY_WIDTH, 10);

    // 4-lane highway backdrop
    ctx.fillStyle = '#0c1229';
    ctx.fillRect(HIGHWAY_LEFT, SPAWN_Y, HIGHWAY_WIDTH, BOARD_HEIGHT - SPAWN_Y - 12);

    // Lane dividers & press flashes
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const lx = HIGHWAY_LEFT + lane * LANE_WIDTH;
      if (this.laneFlashTimers[lane] > 0) {
        ctx.save();
        ctx.globalAlpha = (this.laneFlashTimers[lane] / 0.16) * 0.28;
        ctx.fillStyle = LANE_COLORS[lane];
        ctx.fillRect(lx, SPAWN_Y, LANE_WIDTH, HIT_LINE_Y - SPAWN_Y + 24);
        ctx.restore();
      }

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lx, SPAWN_Y);
      ctx.lineTo(lx, BOARD_HEIGHT - 12);
      ctx.stroke();
    }

    // Highway outer border
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(HIGHWAY_LEFT, SPAWN_Y, HIGHWAY_WIDTH, BOARD_HEIGHT - SPAWN_Y - 12);

    // Scrolling beat measure lines (every 0.6s)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    const beatStart = Math.floor(this.chartTime / 0.6) * 0.6;
    for (let t = beatStart; t <= this.chartTime + NOTE_TRAVEL_TIME_S; t += 0.6) {
      const timeUntilHit = t - this.chartTime;
      const frac = 1 - timeUntilHit / NOTE_TRAVEL_TIME_S;
      const y = SPAWN_Y + frac * (HIT_LINE_Y - SPAWN_Y);
      if (y >= SPAWN_Y && y <= HIT_LINE_Y + 20) {
        ctx.beginPath();
        ctx.moveTo(HIGHWAY_LEFT, y);
        ctx.lineTo(HIGHWAY_LEFT + HIGHWAY_WIDTH, y);
        ctx.stroke();
      }
    }

    // Hit line & lane receptors
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(HIGHWAY_LEFT, HIT_LINE_Y);
    ctx.lineTo(HIGHWAY_LEFT + HIGHWAY_WIDTH, HIT_LINE_Y);
    ctx.stroke();

    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const lx = HIGHWAY_LEFT + lane * LANE_WIDTH;
      const cx = lx + LANE_WIDTH / 2;
      const color = LANE_COLORS[lane];

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.fillStyle =
        this.laneFlashTimers[lane] > 0
          ? color
          : 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(lx + 10, HIT_LINE_Y - 11, LANE_WIDTH - 20, 22);
      ctx.strokeRect(lx + 10, HIT_LINE_Y - 11, LANE_WIDTH - 20, 22);

      // Keycap label
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 12px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(LANE_LABELS[lane], cx, HIT_LINE_Y + 28);
      ctx.restore();
    }

    // Falling neon notes
    for (const note of this.notes) {
      if (note.hit) continue;
      const timeUntilHit = note.hitTime - this.chartTime;
      if (timeUntilHit > NOTE_TRAVEL_TIME_S || timeUntilHit < -MISS_THRESHOLD_S - 0.1) {
        continue;
      }

      const frac = 1 - timeUntilHit / NOTE_TRAVEL_TIME_S;
      const y = SPAWN_Y + frac * (HIT_LINE_Y - SPAWN_Y);
      const lx = HIGHWAY_LEFT + note.lane * LANE_WIDTH;
      const color = LANE_COLORS[note.lane];

      ctx.save();
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.fillRect(lx + 12, y - 9, LANE_WIDTH - 24, 18);

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(lx + 18, y - 3, LANE_WIDTH - 36, 6);
      ctx.restore();
    }

    // Side streak indicator
    if (this.streak > 0) {
      ctx.save();
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 14px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('STREAK', 40, 200);
      ctx.font = 'bold 22px "Courier New", Consolas, monospace';
      ctx.fillText(String(this.streak), 40, 226);
      ctx.restore();
    }

    // Floating judgment popups
    for (const note of this.popups) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, note.life * 1.4);
      ctx.fillStyle = note.color;
      ctx.font = 'bold 13px "Courier New", Consolas, monospace';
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
        `4-LANE RHYTHM: D F J K OR ARROWS\n+${GOOD_TICKETS} GOOD  •  +${PERFECT_TICKETS} PERFECT  •  45s CLEAR +${COMPLETION_BONUS}`,
      );
    }

    if (this.gameOver) {
      const headline = this.chartCompleted
        ? 'CHART COMPLETE!'
        : this.failReason || 'BEAT LOST';
      frame.drawGameOverBanner(
        headline,
        `HITS: ${this.hits}  •  PERFECTS: ${this.perfects}  •  +${this.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
