import type { SoundManager } from '../audio/sfx';
import { NEON_DRIFT_CONFIG } from '../sim/config';
import { ArcadeFrame } from './arcadeFrame';
import { drawScorePopup, stepScorePopup, type ScorePopup } from './scorePopup';
import type { ArcadeMinigame, MinigameResult } from './types';

interface Point {
  x: number;
  y: number;
}

export interface NeonDriftInput {
  steer: -1 | 0 | 1;
  throttle: boolean;
  brake: boolean;
  drift: boolean;
}

export interface NeonDriftState {
  car: { x: number; y: number; heading: number; vx: number; vy: number };
  /** The rival cars, by the distance each has travelled along the track from W0. */
  traffic: { distance: number }[];
  /** The waypoint the car must reach next. */
  nextCheckpoint: number;
  laps: number;
  timeRemaining: number;
  /** Seconds until a crashed car respawns; 0 while it drives. */
  stall: number;
  /** Seconds left without collisions after a respawn. */
  grace: number;
  /** The drift under way: how long it has lasted and the corners it went through. */
  drift: { held: number; corners: number[] } | null;
  /** The corners that already paid a clean drift this lap. */
  paidCorners: number[];
  cleanDrifts: number;
  baseTickets: number;
  gameOver: boolean;
  result: 'won' | 'timeout' | null;
}

export interface NeonDriftStepResult {
  crashed: boolean;
  /** The next checkpoint was reached, the finish line included. */
  ringPassed: boolean;
  lapCompleted: boolean;
  cleanDrift: boolean;
  finished: 'won' | 'timeout' | null;
}

/** The centreline, clockwise. Every waypoint is a checkpoint and a corner; W0 is the line. */
export const NEON_DRIFT_TRACK: readonly Point[] = [
  { x: 100, y: 80 },
  { x: 380, y: 80 },
  { x: 410, y: 180 },
  { x: 300, y: 240 },
  { x: 410, y: 310 },
  { x: 380, y: 400 },
  { x: 100, y: 400 },
  { x: 70, y: 240 },
];

export const TRACK_HALF_WIDTH_PX = 34;
export const CAR_RADIUS_PX = 7;
export const CAR_MAX_SPEED_PX_S = 140;
export const CONE_RADIUS_PX = 6;
export const CHECKPOINT_RADIUS_PX = 50;
export const CORNER_ZONE_RADIUS_PX = 70;
export const CLEAN_DRIFT_MIN_SECONDS = 0.4;
export const DRIFT_MIN_SPEED_RATIO = 0.5;
export const RESPAWN_GRACE_SECONDS = 1;
export const PHYSICS_STEP_SECONDS = 1 / 120;
export const TRAFFIC_LANE_OFFSET_PX = -12;
export const TRAFFIC_SPEED_PX_S = 70;

const THROTTLE_PX_S2 = 160;
const COAST_PX_S2 = 60;
const BRAKE_PX_S2 = 260;
const TURN_RAD_S = 2.6;
const DRIFT_TURN_FACTOR = 1.5;
const GRIP_PER_S = 8;
const DRIFT_GRIP_PER_S = 2.5;
/** Traffic crosses to the next segment's lane over this distance, so it never jumps at a corner. */
const LANE_CHANGE_PX = 20;
/** Keeps rounding in the summed steps from adding one more of them. */
const EPSILON = 1e-9;

const BOARD_SIZE = 480;
const ACCENT = '#e879f9';
const CYAN = '#22d3ee';
const WHITE = '#f8fafc';
const RING_COLOR = '#fde047';
/** How big the next ring is drawn: about twice the car. `CHECKPOINT_RADIUS_PX` is what counts. */
const RING_DRAW_RADIUS_PX = 18;
const BACKGROUND = '#0d0514';

interface Segment {
  from: Point;
  length: number;
  dirX: number;
  dirY: number;
  heading: number;
}

const SEGMENTS: readonly Segment[] = NEON_DRIFT_TRACK.map((from, i) => {
  const to = NEON_DRIFT_TRACK[(i + 1) % NEON_DRIFT_TRACK.length];
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return { from, length, dirX: dx / length, dirY: dy / length, heading: Math.atan2(dy, dx) };
});

function segmentStart(segment: number): number {
  return SEGMENTS.slice(0, segment).reduce((sum, { length }) => sum + length, 0);
}

const TRACK_LENGTH_PX = segmentStart(SEGMENTS.length);

/** The point a fraction `t` along a segment, moved `offset` px to the right of travel. */
export function trackPointAt(segment: number, t: number, offset: number): Point {
  const { from, length, dirX, dirY } = SEGMENTS[segment];
  return {
    x: from.x + dirX * length * t - dirY * offset,
    y: from.y + dirY * length * t + dirX * offset,
  };
}

/** The shortest distance from a point to the centreline. */
export function distanceToTrack(p: Point): number {
  let nearest = Infinity;
  for (const { from, length, dirX, dirY } of SEGMENTS) {
    const along = (p.x - from.x) * dirX + (p.y - from.y) * dirY;
    const clamped = Math.min(length, Math.max(0, along));
    nearest = Math.min(
      nearest,
      Math.hypot(p.x - from.x - dirX * clamped, p.y - from.y - dirY * clamped),
    );
  }
  return nearest;
}

const CONE_OFFSET_PX = 16;
export const NEON_DRIFT_CONES: readonly Point[] = (
  [[0, 0.35], [0, 0.7], [2, 0.5], [5, 0.3], [5, 0.7], [6, 0.5]] as const
).map(([segment, t]) => trackPointAt(segment, t, CONE_OFFSET_PX));

/** Where a traffic car is after travelling `distance` px along the track from W0. */
export function trafficPose(distance: number): Point & { heading: number } {
  let along = distance % TRACK_LENGTH_PX;
  let index = 0;
  while (index < SEGMENTS.length - 1 && along >= SEGMENTS[index].length) {
    along -= SEGMENTS[index].length;
    index += 1;
  }
  const { length, heading } = SEGMENTS[index];
  const lane = trackPointAt(index, along / length, TRAFFIC_LANE_OFFSET_PX);
  const change = 1 - (length - along) / LANE_CHANGE_PX;
  if (change <= 0) return { ...lane, heading };

  const next = (index + 1) % SEGMENTS.length;
  const nextLane = trackPointAt(next, 0, TRAFFIC_LANE_OFFSET_PX);
  const laneEnd = trackPointAt(index, 1, TRAFFIC_LANE_OFFSET_PX);
  return {
    x: lane.x + (nextLane.x - laneEnd.x) * change,
    y: lane.y + (nextLane.y - laneEnd.y) * change,
    heading: heading + wrapAngle(SEGMENTS[next].heading - heading) * change,
  };
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function createNeonDriftState(): NeonDriftState {
  return {
    car: { ...trackPointAt(0, 0.1, 0), heading: SEGMENTS[0].heading, vx: 0, vy: 0 },
    traffic: [{ distance: segmentStart(2) }, { distance: segmentStart(6) }],
    nextCheckpoint: 1,
    laps: 0,
    timeRemaining: NEON_DRIFT_CONFIG.timeLimitSeconds,
    stall: 0,
    grace: 0,
    drift: null,
    paidCorners: [],
    cleanDrifts: 0,
    baseTickets: 0,
    gameOver: false,
    result: null,
  };
}

/** Advances the race in short sub-steps, so that a long frame cannot jump over an obstacle. */
export function stepNeonDrift(
  state: NeonDriftState,
  dt: number,
  input: NeonDriftInput,
): NeonDriftStepResult {
  const step: NeonDriftStepResult = {
    crashed: false,
    ringPassed: false,
    lapCompleted: false,
    cleanDrift: false,
    finished: null,
  };
  if (state.gameOver || !Number.isFinite(dt) || dt <= 0) return step;

  const count = Math.ceil(dt / PHYSICS_STEP_SECONDS - EPSILON);
  for (let i = 0; i < count && !state.gameOver; i++) subStep(state, dt / count, input, step);
  return step;
}

/** Counts down to exactly 0. */
function countDown(seconds: number, dt: number): number {
  const left = seconds - dt;
  return left > EPSILON ? left : 0;
}

function subStep(
  state: NeonDriftState,
  dt: number,
  input: NeonDriftInput,
  step: NeonDriftStepResult,
): void {
  state.timeRemaining = countDown(state.timeRemaining, dt);
  for (const car of state.traffic) {
    car.distance = (car.distance + TRAFFIC_SPEED_PX_S * dt) % TRACK_LENGTH_PX;
  }

  if (state.stall > 0) {
    state.stall = countDown(state.stall, dt);
    if (state.stall === 0) respawn(state);
  } else {
    drive(state, dt, input, step);
  }

  if (!state.gameOver && state.timeRemaining === 0) finish(state, 'timeout', step);
}

function drive(
  state: NeonDriftState,
  dt: number,
  input: NeonDriftInput,
  step: NeonDriftStepResult,
): void {
  const { car } = state;
  const drifting =
    input.drift && Math.hypot(car.vx, car.vy) >= DRIFT_MIN_SPEED_RATIO * CAR_MAX_SPEED_PX_S;
  moveCar(car, dt, input, drifting);

  if (state.grace > 0) {
    state.grace = countDown(state.grace, dt);
  } else if (hitsSomething(state)) {
    car.vx = 0;
    car.vy = 0;
    state.stall = NEON_DRIFT_CONFIG.crashStallSeconds;
    state.drift = null;
    step.crashed = true;
    return;
  }

  if (drifting) {
    state.drift ??= { held: 0, corners: [] };
    const { drift } = state;
    drift.held += dt;
    NEON_DRIFT_TRACK.forEach((corner, i) => {
      if (distanceBetween(car, corner) <= CORNER_ZONE_RADIUS_PX && !drift.corners.includes(i)) {
        drift.corners.push(i);
      }
    });
  } else {
    endDrift(state, step);
  }
  passCheckpoint(state, step);
}

function moveCar(
  car: NeonDriftState['car'],
  dt: number,
  input: NeonDriftInput,
  drifting: boolean,
): void {
  const turnRate = TURN_RAD_S * (drifting ? DRIFT_TURN_FACTOR : 1);
  car.heading = wrapAngle(car.heading + input.steer * turnRate * dt);

  const speed = Math.hypot(car.vx, car.vy);
  const acceleration = input.brake
    ? -BRAKE_PX_S2
    : input.throttle
      ? THROTTLE_PX_S2
      : -COAST_PX_S2;
  const newSpeed = Math.min(CAR_MAX_SPEED_PX_S, Math.max(0, speed + acceleration * dt));

  // Keep the direction of travel at the new speed, then ease it toward the heading.
  const headingX = Math.cos(car.heading);
  const headingY = Math.sin(car.heading);
  const travelX = speed > 0 ? car.vx / speed : headingX;
  const travelY = speed > 0 ? car.vy / speed : headingY;
  const ease = 1 - Math.exp(-(drifting ? DRIFT_GRIP_PER_S : GRIP_PER_S) * dt);
  car.vx = newSpeed * (travelX + (headingX - travelX) * ease);
  car.vy = newSpeed * (travelY + (headingY - travelY) * ease);
  car.x += car.vx * dt;
  car.y += car.vy * dt;
}

function hitsSomething({ car, traffic }: NeonDriftState): boolean {
  return (
    distanceToTrack(car) + CAR_RADIUS_PX > TRACK_HALF_WIDTH_PX ||
    NEON_DRIFT_CONES.some((cone) => distanceBetween(car, cone) < CAR_RADIUS_PX + CONE_RADIUS_PX) ||
    traffic.some(({ distance }) => distanceBetween(car, trafficPose(distance)) < 2 * CAR_RADIUS_PX)
  );
}

function respawn(state: NeonDriftState): void {
  const last = (state.nextCheckpoint + NEON_DRIFT_TRACK.length - 1) % NEON_DRIFT_TRACK.length;
  state.car = { ...NEON_DRIFT_TRACK[last], heading: SEGMENTS[last].heading, vx: 0, vy: 0 };
  state.grace = RESPAWN_GRACE_SECONDS;
}

/** Ends the drift under way, paying for one corner that has not paid yet this lap. */
function endDrift(state: NeonDriftState, step: NeonDriftStepResult): void {
  const { drift } = state;
  state.drift = null;
  if (!drift || drift.held < CLEAN_DRIFT_MIN_SECONDS - EPSILON) return;

  const corner = drift.corners.find((i) => !state.paidCorners.includes(i));
  if (corner === undefined) return;
  state.paidCorners.push(corner);
  state.cleanDrifts += 1;
  state.baseTickets += NEON_DRIFT_CONFIG.ticketsPerCleanDrift;
  step.cleanDrift = true;
}

function passCheckpoint(state: NeonDriftState, step: NeonDriftStepResult): void {
  const reached = state.nextCheckpoint;
  if (distanceBetween(state.car, NEON_DRIFT_TRACK[reached]) > CHECKPOINT_RADIUS_PX) return;
  state.nextCheckpoint = (reached + 1) % NEON_DRIFT_TRACK.length;
  state.baseTickets += NEON_DRIFT_CONFIG.ticketsPerRing;
  step.ringPassed = true;
  if (reached !== 0) return;

  state.laps += 1;
  state.baseTickets += NEON_DRIFT_CONFIG.ticketsPerLap;
  step.lapCompleted = true;
  // A drift held over the line belongs to the lap it ends, so it settles before the reset.
  endDrift(state, step);
  state.paidCorners = [];
  if (state.laps >= NEON_DRIFT_CONFIG.laps) finish(state, 'won', step);
}

function finish(
  state: NeonDriftState,
  result: 'won' | 'timeout',
  step: NeonDriftStepResult,
): void {
  endDrift(state, step);
  state.gameOver = true;
  state.result = result;
  step.finished = result;
}

const KEY_ACTIONS: Readonly<Record<string, 'gas' | 'brake' | 'left' | 'right'>> = {
  w: 'gas',
  arrowup: 'gas',
  s: 'brake',
  arrowdown: 'brake',
  a: 'left',
  arrowleft: 'left',
  d: 'right',
  arrowright: 'right',
};

/**
 * Self-contained 2D Canvas CRT overlay controller for the Neon Drift cabinet.
 */
export class NeonDriftMinigame implements ArcadeMinigame {
  private readonly sound: SoundManager;
  private readonly onComplete: (result: MinigameResult) => void;
  private readonly state: NeonDriftState = createNeonDriftState();

  private frame: ArcadeFrame | null = null;
  private mountedView: Window | null = null;
  /** The track and cones, drawn once at mount. */
  private trackCanvas: HTMLCanvasElement | null = null;

  private popup: ScorePopup | null = null;
  private readonly heldKeys = new Set<string>();
  private driftHeld = false;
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
        this.sound.playRoundStart();
        this.render();
      } else {
        // Held from before the start, it drives as soon as the race begins.
        this.holdDrivingKey(event);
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

    if (this.holdDrivingKey(event)) return;
    if (isSpace) {
      event.preventDefault();
      // Only a fresh press drifts: the Space that started the game just repeats while held.
      if (!event.repeat) this.driftHeld = true;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (event.key === ' ' || event.code === 'Space') this.driftHeld = false;
    else this.heldKeys.delete(event.key.toLowerCase());
  };

  private readonly handleWindowBlur = (): void => {
    this.heldKeys.clear();
    this.driftHeld = false;
  };

  constructor(sound: SoundManager, onComplete: (result: MinigameResult) => void) {
    this.sound = sound;
    this.onComplete = onComplete;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) return;
    this.mounted = true;

    this.frame = new ArcadeFrame(container, {
      title: 'NEON DRIFT // TURBO-84',
      accentColor: ACCENT,
      canvasWidth: BOARD_SIZE,
      canvasHeight: BOARD_SIZE,
      primaryStatLabel: 'LAP',
      initialPrimaryStatValue: `1/${NEON_DRIFT_CONFIG.laps}`,
      footerText:
        'SPACE TO START  •  W/S GAS & BRAKE  •  A/D STEER  •  HOLD SPACE TO DRIFT  •  ESC TO FORFEIT',
      onActionClick: () => {
        this.handleEscape();
      },
    });

    this.trackCanvas = container.ownerDocument.createElement('canvas');
    this.trackCanvas.width = BOARD_SIZE;
    this.trackCanvas.height = BOARD_SIZE;
    const trackCtx = this.trackCanvas.getContext('2d');
    if (trackCtx) drawTrack(trackCtx);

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
    if (!this.mounted || this.finished || !Number.isFinite(dt) || dt <= 0) return;

    const clampedDt = Math.min(dt, 0.25);
    this.popup = stepScorePopup(this.popup, clampedDt);
    if (this.started && !this.state.gameOver) this.stepPlay(clampedDt);
    this.render();
  }

  handleEscape(): void {
    if (!this.mounted || this.finished) return;
    this.sound.playUiClick();
    if (this.state.gameOver) {
      this.completeNaturally();
    } else {
      this.finishWithResult({ baseTickets: 0, completedNaturally: false });
    }
  }

  forceEnd(): MinigameResult {
    this.finished = true;
    return { baseTickets: this.state.baseTickets, completedNaturally: true };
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
    this.trackCanvas = null;
    this.popup = null;
    this.handleWindowBlur();
  }

  /** Records a pressed gas, brake or steering key; false for any other key. */
  private holdDrivingKey(event: KeyboardEvent): boolean {
    const lower = event.key.toLowerCase();
    if (!(lower in KEY_ACTIONS)) return false;
    event.preventDefault();
    this.heldKeys.add(lower);
    return true;
  }

  private readInput(): NeonDriftInput {
    const actions = new Set([...this.heldKeys].map((key) => KEY_ACTIONS[key]));
    const left = actions.has('left');
    return {
      steer: left === actions.has('right') ? 0 : left ? -1 : 1,
      throttle: actions.has('gas'),
      brake: actions.has('brake'),
      drift: this.driftHeld,
    };
  }

  private stepPlay(dt: number): void {
    const ticketsBefore = this.state.baseTickets;
    const step = stepNeonDrift(this.state, dt, this.readInput());

    // One popup for the whole frame: ring, lap and clean drift together.
    const earned = this.state.baseTickets - ticketsBefore;
    if (step.crashed) this.showPopup('CRASH!', '#f87171');
    else if (earned > 0) this.showPopup(`+${earned}`, step.ringPassed ? RING_COLOR : '#a5f3fc');

    if (step.finished) {
      // The end sound replaces every other sound of the frame.
      if (step.finished === 'won') this.sound.playWin();
      else this.sound.playLose();
      this.frame?.setActionButton('[ESC] COLLECT', 'continue');
    } else {
      if (step.lapCompleted) this.sound.playCorrect();
      if (step.cleanDrift) this.sound.playPoint();
      if (step.crashed) this.sound.playCrash();
    }
    this.syncHeader();
  }

  private showPopup(text: string, color: string): void {
    const { x, y } = this.state.car;
    this.popup = { x, y: y - 18, text, color, ttl: 0.9 };
  }

  private completeNaturally(): void {
    this.finishWithResult({ baseTickets: this.state.baseTickets, completedNaturally: true });
  }

  private finishWithResult(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.onComplete(result);
  }

  private syncHeader(): void {
    if (!this.frame) return;
    const { laps, timeRemaining, cleanDrifts, baseTickets } = this.state;
    this.frame.setPrimaryStat(
      `${Math.min(NEON_DRIFT_CONFIG.laps, laps + 1)}/${NEON_DRIFT_CONFIG.laps}`,
    );
    this.frame.setTickets(baseTickets);
    this.frame.setHint(`TIME ${Math.ceil(timeRemaining)}s  •  CLEAN DRIFTS ${cleanDrifts}`);
  }

  private render(): void {
    const frame = this.frame;
    const ctx = frame?.ctx;
    if (!frame || !ctx || !this.trackCanvas) return;

    ctx.drawImage(this.trackCanvas, 0, 0);
    this.drawNextCheckpoint(ctx);
    for (const { distance } of this.state.traffic) {
      drawCar(ctx, trafficPose(distance), '#f59e0b');
    }
    this.drawPlayer(ctx);
    drawScorePopup(ctx, this.popup);

    // CRT scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < BOARD_SIZE; y += 4) {
      ctx.fillRect(0, y, BOARD_SIZE, 1);
    }

    const { laps, timeLimitSeconds, ticketsPerRing, ticketsPerLap, ticketsPerCleanDrift } =
      NEON_DRIFT_CONFIG;
    if (!this.started) {
      frame.drawStartBanner(
        'PRESS SPACE TO START',
        `${laps} LAPS IN ${timeLimitSeconds} SECONDS  •  CRASHES COST TIME\n+${ticketsPerRing} A RING  •  +${ticketsPerLap} A LAP  •  +${ticketsPerCleanDrift} A CLEAN DRIFT`,
      );
    } else if (this.state.gameOver) {
      frame.drawGameOverBanner(
        this.state.result === 'won' ? 'FINISH!' : 'TIME UP',
        `LAPS: ${this.state.laps}/${laps}  •  +${this.state.baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`,
      );
    }
  }

  private drawNextCheckpoint(ctx: CanvasRenderingContext2D): void {
    const { x, y } = NEON_DRIFT_TRACK[this.state.nextCheckpoint];
    ctx.beginPath();
    ctx.arc(x, y, RING_DRAW_RADIUS_PX, 0, Math.PI * 2);
    ctx.strokeStyle = RING_COLOR;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D): void {
    const { car, stall, grace, drift } = this.state;
    // Blinks while nothing can hit it.
    if (grace > 0 && Math.floor(grace * 10) % 2 === 0) return;
    if (drift) {
      // Tyre smoke, trailing the way the car slides
      ctx.fillStyle = 'rgba(248, 250, 252, 0.35)';
      for (const [back, radius] of [[0.08, 5], [0.14, 7]]) {
        ctx.beginPath();
        ctx.arc(car.x - car.vx * back, car.y - car.vy * back, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    drawCar(ctx, car, stall > 0 ? '#ef4444' : ACCENT);
  }
}

function drawCar(
  ctx: CanvasRenderingContext2D,
  { x, y, heading }: Point & { heading: number },
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.fillStyle = color;
  ctx.fillRect(-9, -5, 18, 10);
  ctx.fillStyle = WHITE;
  ctx.fillRect(1, -4, 4, 8);
  ctx.restore();
}

function drawTrack(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

  // Glowing kerb, the road over it, then the centre line
  ctx.lineJoin = 'round';
  const strokeCentreline = (width: number, color: string): void => {
    ctx.beginPath();
    NEON_DRIFT_TRACK.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  strokeCentreline(2 * TRACK_HALF_WIDTH_PX + 6, CYAN);
  strokeCentreline(2 * TRACK_HALF_WIDTH_PX, '#2a1238');
  ctx.setLineDash([10, 14]);
  strokeCentreline(1.5, 'rgba(248, 250, 252, 0.35)');
  ctx.setLineDash([]);

  // Start and finish line
  const [line] = NEON_DRIFT_TRACK;
  ctx.fillStyle = WHITE;
  ctx.fillRect(line.x - 2, line.y - TRACK_HALF_WIDTH_PX, 4, 2 * TRACK_HALF_WIDTH_PX);

  for (const cone of NEON_DRIFT_CONES) {
    ctx.beginPath();
    ctx.arc(cone.x, cone.y, CONE_RADIUS_PX, 0, Math.PI * 2);
    ctx.fillStyle = '#fb923c';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cone.x, cone.y, 2, 0, Math.PI * 2);
    ctx.fillStyle = WHITE;
    ctx.fill();
  }
}
