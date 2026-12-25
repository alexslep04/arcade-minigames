import type { SoundManager } from '../audio/sfx';
import { STACK_ATTACK_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import type { ArcadeMinigame, MinigameResult } from './types';

export interface StackBlock {
  x: number;
  width: number;
  floor: number;
  perfect: boolean;
}

export interface StackAttackState {
  width: number;
  height: number;
  placed: StackBlock[];
  activeX: number;
  activeWidth: number;
  activeDir: 1 | -1;
  activeSpeed: number;
  floorsStacked: number;
  baseTickets: number;
  gameOver: boolean;
}

export interface StackAttackDropResult {
  landed: boolean;
  perfect: boolean;
  ticketsAwarded: number;
  gameOver: boolean;
}

interface TrimmedPiece {
  x: number;
  y: number;
  width: number;
  vy: number;
  alpha: number;
  color: string;
}

interface StackPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  ttl: number;
}

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 480;
const FOUNDATION_WIDTH = 180;
const BLOCK_HEIGHT = 28;
const BLOCK_GAP = 2;
const FLOOR_STEP_PX = BLOCK_HEIGHT + BLOCK_GAP;
const BASE_BOTTOM_Y = BOARD_HEIGHT - 32;
const PERFECT_TOLERANCE_PX = 6;

const INITIAL_SPEED_PX_S = 180;
const SPEED_INCREMENT_PX_S = 18;
const MAX_SPEED_PX_S = 540;
const CAMERA_SCROLL_START_FLOORS = 10;
const CAMERA_LERP_RATE = 7.5;

const FLOOR_PALETTE = [
  '#ec4899',
  '#f472b6',
  '#d946ef',
  '#c084fc',
  '#fb7185',
  '#f43f5e',
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getFloorSpeed(floorsStacked: number): number {
  return Math.min(MAX_SPEED_PX_S, INITIAL_SPEED_PX_S + floorsStacked * SPEED_INCREMENT_PX_S);
}

function getFloorColor(floor: number): string {
  if (floor === 0) return '#9d174d';
  return FLOOR_PALETTE[(floor - 1) % FLOOR_PALETTE.length];
}

/**
 * Creates a fresh 1-life Stack Attack simulation state on a 480x480 playfield.
 */
export function createStackAttackState(): StackAttackState {
  const foundationX = (BOARD_WIDTH - FOUNDATION_WIDTH) / 2;

  return {
    width: BOARD_WIDTH,
    height: BOARD_HEIGHT,
    placed: [
      {
        x: foundationX,
        width: FOUNDATION_WIDTH,
        floor: 0,
        perfect: false,
      },
    ],
    activeX: 0,
    activeWidth: FOUNDATION_WIDTH,
    activeDir: 1,
    activeSpeed: getFloorSpeed(0),
    floorsStacked: 0,
    baseTickets: 0,
    gameOver: false,
  };
}

/**
 * Advances the sweeping active block horizontally, bouncing off left and right edges.
 */
export function stepStackAttack(state: StackAttackState, dt: number): void {
  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) {
    return;
  }

  const maxX = Math.max(0, state.width - state.activeWidth);
  if (maxX <= 0) {
    state.activeX = 0;
    return;
  }

  let nextX = state.activeX + state.activeDir * state.activeSpeed * dt;
  let guard = 0;
  while ((nextX < 0 || nextX > maxX) && guard < 8) {
    if (nextX < 0) {
      nextX = -nextX;
      state.activeDir = 1;
    } else if (nextX > maxX) {
      nextX = maxX - (nextX - maxX);
      state.activeDir = -1;
    }
    guard += 1;
  }

  state.activeX = clamp(nextX, 0, maxX);
  if (state.activeX <= 0) {
    state.activeDir = 1;
  } else if (state.activeX >= maxX) {
    state.activeDir = -1;
  }
}

/**
 * Drops the active block onto the top placed block, trimming overhang, snapping perfect drops,
 * or ending immediately on a complete miss (1 life).
 */
export function dropStackBlock(state: StackAttackState): StackAttackDropResult {
  if (state.gameOver || state.placed.length === 0) {
    return {
      landed: false,
      perfect: false,
      ticketsAwarded: 0,
      gameOver: true,
    };
  }

  const prev = state.placed[state.placed.length - 1];
  const overlapLeft = Math.max(state.activeX, prev.x);
  const overlapRight = Math.min(state.activeX + state.activeWidth, prev.x + prev.width);
  const overlapWidth = overlapRight - overlapLeft;

  if (overlapWidth <= 0) {
    state.gameOver = true;
    return {
      landed: false,
      perfect: false,
      ticketsAwarded: 0,
      gameOver: true,
    };
  }

  const perfect = Math.abs(state.activeX - prev.x) <= PERFECT_TOLERANCE_PX;
  const placedX = perfect ? prev.x : overlapLeft;
  const placedWidth = perfect ? prev.width : overlapWidth;

  const ticketsAwarded =
    STACK_ATTACK_CONFIG.baseTicketsPerFloor +
    state.floorsStacked * STACK_ATTACK_CONFIG.floorIncrement +
    (perfect ? STACK_ATTACK_CONFIG.perfectBonus : 0);

  state.floorsStacked += 1;
  state.baseTickets += ticketsAwarded;

  state.placed.push({
    x: placedX,
    width: placedWidth,
    floor: state.floorsStacked,
    perfect,
  });

  state.activeWidth = placedWidth;
  state.activeSpeed = getFloorSpeed(state.floorsStacked);

  // Alternate spawn side for the next sweeping floor
  if (state.floorsStacked % 2 === 1) {
    state.activeX = Math.max(0, state.width - state.activeWidth);
    state.activeDir = -1;
  } else {
    state.activeX = 0;
    state.activeDir = 1;
  }

  return {
    landed: true,
    perfect,
    ticketsAwarded,
    gameOver: false,
  };
}

/**
 * Self-contained 2D Canvas CRT overlay controller for the Stack Attack cabinet.
 */
export class StackAttackMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: StackAttackState;

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;

  private cameraOffsetY = 0;
  private elapsed = 0;
  private perfectFlashTimer = 0;
  private trimmedPieces: TrimmedPiece[] = [];
  private popups: StackPopup[] = [];
  private mounted = false;
  private started = false;
  private finished = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.mounted || this.finished) return;

    const isSpace = event.key === ' ' || event.code === 'Space';

    if (!this.started) {
      if (isSpace && !event.repeat) {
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

    if (isSpace && !event.repeat) {
      event.preventDefault();
      this.performDrop();
    }
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
    this.state = createStackAttackState();
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    const frame = new ArcadeFrame(container, {
      title: 'STACK ATTACK // TOWER-X',
      accentColor: '#ec4899',
      canvasWidth: this.state.width,
      canvasHeight: this.state.height,
      primaryStatLabel: 'FLOOR',
      initialPrimaryStatValue: '0',
      footerText: `SPACE TO START & DROP  •  PERFECT ALIGN +${STACK_ATTACK_CONFIG.perfectBonus} BONUS  •  ESC TO FORFEIT`,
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

    // Smooth camera scroll upward once tower exceeds ~10 floors
    const excessFloors = Math.max(0, this.state.floorsStacked - CAMERA_SCROLL_START_FLOORS);
    const targetCameraOffset = excessFloors * FLOOR_STEP_PX;
    this.cameraOffsetY +=
      (targetCameraOffset - this.cameraOffsetY) * Math.min(1, CAMERA_LERP_RATE * clampedDt);

    // Visual effects decay
    this.perfectFlashTimer = Math.max(0, this.perfectFlashTimer - clampedDt);
    this.trimmedPieces = this.trimmedPieces
      .map((piece) => ({
        ...piece,
        y: piece.y + piece.vy * clampedDt,
        vy: piece.vy + 520 * clampedDt,
        alpha: piece.alpha - clampedDt * 1.6,
      }))
      .filter((piece) => piece.alpha > 0);

    this.popups = this.popups
      .map((popup) => ({
        ...popup,
        y: popup.y - 38 * clampedDt,
        ttl: popup.ttl - clampedDt,
      }))
      .filter((popup) => popup.ttl > 0);

    if (!this.started || this.state.gameOver) {
      this.render();
      return;
    }

    stepStackAttack(this.state, clampedDt);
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
    this.frame?.unmount();

    this.frame = null;
    this.mountedView = null;
    this.trimmedPieces = [];
    this.popups = [];
  }

  private performDrop(): void {
    const prevTop = this.state.placed[this.state.placed.length - 1];
    const droppedX = this.state.activeX;
    const droppedWidth = this.state.activeWidth;
    const nextFloor = this.state.floorsStacked + 1;
    const blockScreenY = this.getFloorScreenY(nextFloor);

    const dropRes = dropStackBlock(this.state);

    if (dropRes.gameOver || !dropRes.landed) {
      this.trimmedPieces.push({
        x: droppedX,
        y: blockScreenY,
        width: droppedWidth,
        vy: 60,
        alpha: 0.9,
        color: '#ef4444',
      });
      this.sound.playLose();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
      this.syncHeader();
      this.render();
      return;
    }

    const landedBlock = this.state.placed[this.state.placed.length - 1];

    if (dropRes.perfect) {
      this.perfectFlashTimer = 0.35;
      this.sound.playWin();
      this.popups.push({
        x: landedBlock.x + landedBlock.width / 2,
        y: blockScreenY - 8,
        text: `PERFECT +${dropRes.ticketsAwarded}`,
        color: '#fde047',
        ttl: 0.9,
      });
    } else {
      this.sound.playBrickBreak();
      // Spawn trimmed overhang debris
      const color = getFloorColor(landedBlock.floor);
      if (droppedX < prevTop.x) {
        const cutWidth = prevTop.x - droppedX;
        if (cutWidth > 1) {
          this.trimmedPieces.push({
            x: droppedX,
            y: blockScreenY,
            width: cutWidth,
            vy: 40,
            alpha: 0.85,
            color,
          });
        }
      } else {
        const cutStart = prevTop.x + prevTop.width;
        const cutWidth = droppedX + droppedWidth - cutStart;
        if (cutWidth > 1) {
          this.trimmedPieces.push({
            x: cutStart,
            y: blockScreenY,
            width: cutWidth,
            vy: 40,
            alpha: 0.85,
            color,
          });
        }
      }

      this.popups.push({
        x: landedBlock.x + landedBlock.width / 2,
        y: blockScreenY - 8,
        text: `+${dropRes.ticketsAwarded}`,
        color: '#f9a8d4',
        ttl: 0.75,
      });
    }

    this.syncHeader();
    this.render();
  }

  private getFloorScreenY(floor: number): number {
    return BASE_BOTTOM_Y - (floor + 1) * FLOOR_STEP_PX + this.cameraOffsetY;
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
    this.frame.setPrimaryStat(String(this.state.floorsStacked));
    this.frame.setTickets(this.state.baseTickets);
    const nextValue =
      STACK_ATTACK_CONFIG.baseTicketsPerFloor +
      this.state.floorsStacked * STACK_ATTACK_CONFIG.floorIncrement;
    this.frame.setHint(
      `1 LIFE  •  NEXT FLOOR: +${nextValue} (+${STACK_ATTACK_CONFIG.perfectBonus} PERFECT)`,
    );
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    const canvas = frame?.canvas;
    if (!frame || !ctx || !canvas) return;

    const { width, height } = this.state;

    // Deep neon magenta backdrop
    ctx.fillStyle = '#0c0514';
    ctx.fillRect(0, 0, width, height);

    // Subtle scrolling grid lines
    ctx.strokeStyle = 'rgba(236, 72, 153, 0.08)';
    ctx.lineWidth = 1;
    const gridOffset = this.cameraOffsetY % 30;
    ctx.beginPath();
    for (let x = 30; x < width; x += 30) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = gridOffset; y < height; y += 30) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Subtle vertical alignment guides from top placed block
    const topBlock = this.state.placed[this.state.placed.length - 1];
    if (topBlock && !this.state.gameOver) {
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.22)';
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topBlock.x, 0);
      ctx.lineTo(topBlock.x, height);
      ctx.moveTo(topBlock.x + topBlock.width, 0);
      ctx.lineTo(topBlock.x + topBlock.width, height);
      ctx.stroke();
      ctx.restore();
    }

    // Placed tower blocks
    for (const block of this.state.placed) {
      const y = this.getFloorScreenY(block.floor);
      if (y > height + BLOCK_HEIGHT || y + BLOCK_HEIGHT < -BLOCK_HEIGHT) continue;

      const color = getFloorColor(block.floor);
      ctx.save();
      ctx.fillStyle = color;
      if (block.perfect) {
        ctx.shadowColor = '#fde047';
        ctx.shadowBlur = 10;
      } else {
        ctx.shadowColor = color;
        ctx.shadowBlur = 6;
      }
      ctx.fillRect(block.x, y, block.width, BLOCK_HEIGHT);

      // Top highlight strip
      ctx.shadowBlur = 0;
      ctx.fillStyle = block.perfect ? 'rgba(254, 240, 138, 0.5)' : 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(block.x + 2, y + 2, Math.max(0, block.width - 4), 4);

      // Floor label on tower
      if (block.width >= 38) {
        ctx.fillStyle = 'rgba(12, 5, 20, 0.72)';
        ctx.font = 'bold 11px "Courier New", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          block.floor === 0 ? 'BASE' : `F${block.floor}`,
          block.x + block.width / 2,
          y + BLOCK_HEIGHT / 2 + 1,
        );
      }
      ctx.restore();
    }

    // Active sweeping block
    if (!this.state.gameOver) {
      const activeFloor = this.state.floorsStacked + 1;
      const activeY = this.getFloorScreenY(activeFloor);
      const activeColor = getFloorColor(activeFloor);
      ctx.save();
      ctx.fillStyle = activeColor;
      ctx.shadowColor = '#ec4899';
      ctx.shadowBlur = 12 + 4 * Math.sin(this.elapsed * 8);
      ctx.fillRect(this.state.activeX, activeY, this.state.activeWidth, BLOCK_HEIGHT);

      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fdf2f8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        this.state.activeX + 1,
        activeY + 1,
        Math.max(0, this.state.activeWidth - 2),
        BLOCK_HEIGHT - 2,
      );
      ctx.restore();
    }

    // Falling trimmed overhang pieces
    for (const piece of this.trimmedPieces) {
      ctx.save();
      ctx.globalAlpha = clamp(piece.alpha, 0, 1);
      ctx.fillStyle = piece.color;
      ctx.fillRect(piece.x, piece.y, piece.width, BLOCK_HEIGHT);
      ctx.restore();
    }

    // Perfect flash pulse
    if (this.perfectFlashTimer > 0) {
      ctx.fillStyle = `rgba(253, 224, 71, ${(this.perfectFlashTimer * 0.28).toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }

    // Floating score popups
    for (const popup of this.popups) {
      ctx.save();
      ctx.globalAlpha = clamp(popup.ttl * 1.3, 0, 1);
      ctx.fillStyle = popup.color;
      ctx.font = 'bold 14px "Courier New", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(popup.text, popup.x, popup.y);
      ctx.restore();
    }

    // CRT scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < height; y += 4) {
      ctx.fillRect(0, y, width, 1);
    }

    if (!this.started && !this.state.gameOver) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        'PRESS SPACE TO DROP EACH BLOCK\nMISS ONCE AND THE TOWER FALLS',
      );
    }

    if (this.state.gameOver) {
      frame.drawGameOverBanner(
        'TOWER COLLAPSED',
        `FLOORS: ${this.state.floorsStacked}  •  +${this.state.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }
}
