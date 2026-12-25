/**
 * Crowd steering (pure: no three, no rapier). Managers keep their own routes; the
 * crowd only adds an offset to each logical position, and a hold that pauses the route.
 */

export type XZ = { x: number; z: number };
export type CrowdKind = 'customer' | 'guard' | 'worker';

export const CROWD_BODY_RADIUS_M = 0.3;
export const CROWD_BODY_HALF_HEIGHT_M = 0.6;

export const CROWD_CELL_M = 1.0;
export const STATIC_CELL_M = 0.1;
export const STATIC_GRID_BOUNDS = { minX: -42, maxX: 32, minZ: -34, maxZ: 34 };
/** A static box is an obstacle when it reaches into this height band. */
export const BODY_MIN_Y = 0.1;
export const BODY_MAX_Y = 1.9;

export const SEPARATION_RADIUS_M = 0.7;
export const LANE_OFFSET_M = 0.35;
export const LANE_TAPER_M = 1.0;
export const MAX_STEER_OFFSET_M = 0.6;
export const STEER_EASE_MPS = 0.8;

export const PLAYER_CLEARANCE_M = 0.7;
export const PLAYER_WAIT_GIVE_UP_S = 3;

export const CHOKE_RADIUS_M = 0.7;

export const STEP_ASIDE_M = 0.8;
export const STEP_ASIDE_SPEED_MPS = 1.6;
export const STEP_ASIDE_HOLD_S = 2;

/** How squarely the player must be ahead for a walker to wait. */
const PLAYER_AHEAD_DOT = 0.3;
/**
 * A neighbour this squarely ahead turns the push to the walker's right. One behind pushes
 * straight on, so walkers in file draw apart instead of drifting right together.
 */
const HEAD_ON_DOT = 0.9;
/**
 * From here to HEAD_ON_DOT the two pushes blend. With a hard switch, a walker held in
 * front of a body flips between them for good.
 */
const HEAD_ON_BLEND_DOT = 0.5;
/** Share of the way eased per frame inside the blend, where the wanted offset swings steeply. */
const HEAD_ON_BLEND_GAIN = 0.25;
/**
 * Neighbours this far past the radius never push, but slow a body easing back toward
 * them. Without it a packed idle group trembles for good.
 */
const SETTLE_MARGIN_M = 0.3;
/** Spacing of the discs that test the way to an offset, and their radius: together they cover the body's whole sweep. */
const SWEEP_STEP_M = 0.1;
const SWEEP_RADIUS_M = Math.hypot(CROWD_BODY_RADIUS_M, SWEEP_STEP_M / 2);
const EPS = 1e-6;

/** Positions are displaced positions. `heading` is a unit vector while walking, else null. */
export interface CrowdBody {
  id: string;
  kind: CrowdKind;
  x: number;
  z: number;
  heading: XZ | null;
  fixed: boolean;
  pursuing: boolean;
}

export interface Chokepoint {
  id: string;
  x: number;
  z: number;
}

const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);

/** Spatial hash of the crowd, rebuilt once a frame. */
export class CrowdGrid {
  private readonly bodies: CrowdBody[] = [];
  /** Per cell, the first body's index; `next` chains the rest. */
  private readonly heads = new Map<number, number>();
  private readonly next: number[] = [];
  /** Indices matching `out` during a query, to keep insertion order. */
  private readonly found: number[] = [];

  constructor(private readonly cellM: number = CROWD_CELL_M) {}

  rebuild(bodies: readonly CrowdBody[]): void {
    this.heads.clear();
    this.bodies.length = bodies.length;
    this.next.length = bodies.length;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const key = cellKey(Math.floor(b.x / this.cellM), Math.floor(b.z / this.cellM));
      this.bodies[i] = b;
      this.next[i] = this.heads.get(key) ?? -1;
      this.heads.set(key, i);
    }
  }

  /** The bodies within `radius` (inclusive), in insertion order. Overwrites and returns `out`. */
  near(x: number, z: number, radius: number, out: CrowdBody[] = []): CrowdBody[] {
    const { bodies, heads, next, found, cellM } = this;
    out.length = 0;
    found.length = 0;
    const x1 = Math.floor((x + radius) / cellM);
    const z1 = Math.floor((z + radius) / cellM);
    for (let cx = Math.floor((x - radius) / cellM); cx <= x1; cx++) {
      for (let cz = Math.floor((z - radius) / cellM); cz <= z1; cz++) {
        for (let i = heads.get(cellKey(cx, cz)) ?? -1; i >= 0; i = next[i]) {
          const b = bodies[i];
          const dx = b.x - x;
          const dz = b.z - z;
          if (dx * dx + dz * dz > radius * radius) continue;
          let at = found.length;
          for (; at > 0 && found[at - 1] > i; at--) {
            found[at] = found[at - 1];
            out[at] = out[at - 1];
          }
          found[at] = i;
          out[at] = b;
        }
      }
    }
    return out;
  }
}

/** A box by centre and half extents. */
export interface StaticBoxLike {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

/** The static colliders at body height, as a bitmap of the floor. */
export class StaticObstacleGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: Uint8Array;

  constructor(
    boxes: readonly StaticBoxLike[],
    private readonly bounds: typeof STATIC_GRID_BOUNDS = STATIC_GRID_BOUNDS,
    private readonly cellM: number = STATIC_CELL_M,
  ) {
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cellM - EPS);
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cellM - EPS);
    this.cells = new Uint8Array(this.cols * this.rows);
    for (const b of boxes) {
      if (b.y + b.hy <= BODY_MIN_Y || b.y - b.hy >= BODY_MAX_Y) continue;
      // Every cell the box touches, so a thin wall never slips between cells.
      const c0 = Math.max(0, this.firstCell(b.x - b.hx - bounds.minX));
      const c1 = Math.min(this.cols - 1, this.lastCell(b.x + b.hx - bounds.minX));
      const r0 = Math.max(0, this.firstCell(b.z - b.hz - bounds.minZ));
      const r1 = Math.min(this.rows - 1, this.lastCell(b.z + b.hz - bounds.minZ));
      if (c1 < c0) continue;
      for (let r = r0; r <= r1; r++) this.cells.fill(1, r * this.cols + c0, r * this.cols + c1 + 1);
    }
  }

  /** Whether a disc overlaps an obstacle or leaves the bounds. Touching is clear. */
  blockedDisc(x: number, z: number, radius: number): boolean {
    const { cells, cols, cellM } = this;
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const inside = x - radius >= minX - EPS && x + radius <= maxX + EPS && z - radius >= minZ - EPS && z + radius <= maxZ + EPS;
    if (!inside) return true; // written so that NaN counts as outside
    const lx = x - minX;
    const lz = z - minZ;
    const reach = Math.max(0, radius - EPS);
    const c0 = Math.max(0, Math.floor((lx - reach) / cellM));
    const c1 = Math.min(cols - 1, Math.floor((lx + reach) / cellM));
    const r0 = Math.max(0, Math.floor((lz - reach) / cellM));
    const r1 = Math.min(this.rows - 1, Math.floor((lz + reach) / cellM));
    for (let r = r0; r <= r1; r++) {
      const dz = Math.max(r * cellM - lz, 0, lz - (r + 1) * cellM);
      for (let c = c0; c <= c1; c++) {
        if (cells[r * cols + c] === 0) continue;
        const dx = Math.max(c * cellM - lx, 0, lx - (c + 1) * cellM);
        if (dx * dx + dz * dz <= reach * reach) return true;
      }
    }
    return false;
  }

  /** Clear floor through a point along the unit vector (nx, nz), looking up to `maxM` each way. */
  clearWidth(x: number, z: number, nx: number, nz: number, maxM: number): number {
    return this.clearRun(x, z, nx, nz, maxM) + this.clearRun(x, z, -nx, -nz, maxM);
  }

  private clearRun(x: number, z: number, nx: number, nz: number, maxM: number): number {
    const step = this.cellM / 4;
    let clear = 0;
    for (let i = 0; ; i++) {
      const t = Math.min(i * step, maxM);
      if (this.blockedPoint(x + nx * t, z + nz * t)) return clear;
      clear = t;
      if (t >= maxM) return clear;
    }
  }

  private blockedPoint(x: number, z: number): boolean {
    const c = Math.floor((x - this.bounds.minX) / this.cellM);
    const r = Math.floor((z - this.bounds.minZ) / this.cellM);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows || this.cells[r * this.cols + c] === 1;
  }

  private firstCell(d: number): number {
    return Math.floor(d / this.cellM + EPS);
  }

  private lastCell(d: number): number {
    return Math.ceil(d / this.cellM - EPS) - 1;
  }
}

/** One agent's steering: its offset, the leg it walks, and its step-aside. */
export interface SteerState {
  ox: number;
  oz: number;
  legFrom: XZ;
  legTo: XZ | null;
  aside: XZ | null;
  asideLeft: number;
  /** Seconds held by the player without a break. */
  playerWait: number;
}

export function createSteerState(x: number, z: number): SteerState {
  return { ox: 0, oz: 0, legFrom: { x, z }, legTo: null, aside: null, asideLeft: 0, playerWait: 0 };
}

/** What every agent shares in one frame. */
export interface CrowdContext {
  grid: CrowdGrid;
  floor: StaticObstacleGrid;
  player: XZ | null;
  chokepoints: readonly Chokepoint[];
  /** Ids told to wait their turn at a chokepoint. */
  waiting: ReadonlySet<string>;
  /** Unit directions for the ids told to step aside. */
  stepAside: ReadonlyMap<string, XZ>;
  /** Ids that don't collide with the player. */
  ghosts: ReadonlySet<string>;
}

/** `x`, `z` are the logical position; `target` is the current route point, or null when standing. */
export interface SteerInput {
  id: string;
  kind: CrowdKind;
  x: number;
  z: number;
  target: XZ | null;
  fixed: boolean;
  pursuing: boolean;
}

export function displaced(s: SteerState, x: number, z: number): XZ {
  return { x: x + s.ox, z: z + s.oz };
}

/** Whether the agent pauses its route this frame. */
export function crowdHold(s: SteerState, input: SteerInput, ctx: CrowdContext, dt: number): boolean {
  if (ctx.waiting.has(input.id) || (!input.fixed && (s.asideLeft > 0 || ctx.stepAside.has(input.id)))) {
    s.playerWait = 0;
    return true;
  }
  if (playerAhead(s, input, ctx)) {
    s.playerWait += dt;
    return true;
  }
  s.playerWait = 0;
  return false;
}

function playerAhead(s: SteerState, input: SteerInput, ctx: CrowdContext): boolean {
  const { player } = ctx;
  const { target } = input;
  if (!player || !target || input.pursuing || ctx.ghosts.has(input.id)) return false;
  const px = player.x - input.x - s.ox;
  const pz = player.z - input.z - s.oz;
  const d = Math.hypot(px, pz);
  if (d > PLAYER_CLEARANCE_M) return false;
  const hx = target.x - input.x;
  const hz = target.z - input.z;
  const len = Math.hypot(hx, hz);
  return len > EPS && hx * px + hz * pz >= PLAYER_AHEAD_DOT * d * len;
}

/** Scratch for `stepSteer`, which runs for every agent every frame: the wanted offset, the heading, the neighbours. */
const want: XZ = { x: 0, z: 0 };
const heading: XZ = { x: 0, z: 0 };
const neighbours: CrowdBody[] = [];
/** The most of the way to `want` one frame may go. */
let gain = 1;

/** Eases the agent's offset toward its lane, clear of its neighbours, or toward its step-aside. */
export function stepSteer(s: SteerState, input: SteerInput, ctx: CrowdContext, dt: number): void {
  const { x, z } = input;
  const dir = ctx.stepAside.get(input.id);
  if (input.fixed) {
    s.asideLeft = 0;
  } else if (dir) {
    s.aside ??= { x: 0, z: 0 };
    s.aside.x = dir.x * STEP_ASIDE_M;
    s.aside.z = dir.z * STEP_ASIDE_M;
    s.asideLeft = STEP_ASIDE_HOLD_S;
  }
  trackLeg(s, input);

  let speed = STEER_EASE_MPS;
  gain = 1;
  want.x = 0;
  want.z = 0;
  if (!input.fixed) {
    if (s.aside && s.asideLeft > 0) {
      want.x = s.aside.x;
      want.z = s.aside.z;
      speed = STEP_ASIDE_SPEED_MPS;
      s.asideLeft -= dt;
      if (s.asideLeft < EPS) s.asideLeft = 0;
    } else {
      wantLaneAndSeparation(s, input, ctx);
    }
  }

  // Aim only for an offset the body can reach from its route. Aiming past a wall, or into
  // one, would ease the offset up to it, halve it and start again, frame after frame.
  const room = reachableShare(ctx.floor, x, z, want.x, want.z);
  const dx = want.x * room - s.ox;
  const dz = want.z * room - s.oz;
  const d = Math.hypot(dx, dz);
  const k = Math.min(gain, d > speed * dt ? (speed * dt) / d : 1);
  s.ox += dx * k;
  s.oz += dz * k;
  // The eased offset can still cut a corner. Adding 0 turns -0 into 0.
  const keep = roomFor(ctx.floor, x, z, s.ox, s.oz);
  s.ox = s.ox * keep + 0;
  s.oz = s.oz * keep + 0;
}

/** The share of an offset whose whole way out from the route is clear: all, half or none. */
function reachableShare(floor: StaticObstacleGrid, x: number, z: number, ox: number, oz: number): number {
  const len = Math.hypot(ox, oz);
  if (len === 0) return 1;
  // An even count, so that the half is a sample itself.
  const steps = 2 * Math.ceil(len / (2 * SWEEP_STEP_M));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (floor.blockedDisc(x + ox * t, z + oz * t, SWEEP_RADIUS_M)) return t > 0.5 ? 0.5 : 0;
  }
  return 1;
}

/** The share of an offset at which the body stands clear: all, half or none. */
function roomFor(floor: StaticObstacleGrid, x: number, z: number, ox: number, oz: number): number {
  if (ox === 0 && oz === 0) return 1;
  if (!floor.blockedDisc(x + ox, z + oz, CROWD_BODY_RADIUS_M)) return 1;
  return floor.blockedDisc(x + ox / 2, z + oz / 2, CROWD_BODY_RADIUS_M) ? 0 : 0.5;
}

/** Copies the target, since a caller may reuse its object. */
function trackLeg(s: SteerState, input: SteerInput): void {
  const { target } = input;
  if (target ? s.legTo?.x === target.x && s.legTo.z === target.z : !s.legTo) return;
  s.legFrom.x = input.x;
  s.legFrom.z = input.z;
  if (!target) {
    s.legTo = null;
  } else if (s.legTo) {
    s.legTo.x = target.x;
    s.legTo.z = target.z;
  } else {
    s.legTo = { x: target.x, z: target.z };
  }
}

function wantLaneAndSeparation(s: SteerState, input: SteerInput, ctx: CrowdContext): void {
  const { x, z, target } = input;
  const toX = target ? target.x - x : 0;
  const toZ = target ? target.z - z : 0;
  const dTo = Math.hypot(toX, toZ);
  heading.x = dTo > EPS ? toX / dTo : 0;
  heading.z = dTo > EPS ? toZ / dTo : 0;
  if (dTo > EPS) {
    let taper = Math.min(1, dTo / LANE_TAPER_M, Math.hypot(x - s.legFrom.x, z - s.legFrom.z) / LANE_TAPER_M);
    for (let i = 0; i < ctx.chokepoints.length; i++) {
      const c = ctx.chokepoints[i];
      taper = Math.min(taper, (Math.hypot(x - c.x, z - c.z) - CHOKE_RADIUS_M) / LANE_TAPER_M);
    }
    const lane = LANE_OFFSET_M * Math.max(0, taper);
    want.x = -heading.z * lane;
    want.z = heading.x * lane;
  }

  const reach = SEPARATION_RADIUS_M + SETTLE_MARGIN_M;
  ctx.grid.near(x + s.ox, z + s.oz, reach, neighbours);
  // Neighbours stand where they were when the grid was built, before this frame's walk, so
  // measure from where this body was then: otherwise a leader sees its follower a step too far off.
  let bx = x;
  let bz = z;
  for (let i = 0; i < neighbours.length; i++) {
    const n = neighbours[i];
    if (n.id !== input.id) continue;
    bx = n.x - s.ox;
    bz = n.z - s.oz;
    break;
  }
  for (let i = 0; i < neighbours.length; i++) {
    const n = neighbours[i];
    if (n.id === input.id || (input.pursuing && n.kind === 'customer')) continue;
    keepClear(s, bx, bz, n.x, n.z, input.id < n.id, !n.fixed);
  }
  const { player } = ctx;
  if (player && !ctx.ghosts.has(input.id) && Math.hypot(bx + s.ox - player.x, bz + s.oz - player.z) <= reach) {
    keepClear(s, bx, bz, player.x, player.z, true, false);
  }

  const len = Math.hypot(want.x, want.z);
  if (len > MAX_STEER_OFFSET_M) {
    want.x *= MAX_STEER_OFFSET_M / len;
    want.z *= MAX_STEER_OFFSET_M / len;
  }
}

/**
 * Pushes `want` until a body whose route stands at (bx, bz) keeps SEPARATION_RADIUS_M
 * from a neighbour at (nx, nz). The
 * push counts from where the body stands now, offset included: from the logical position
 * a rested pair would sink back together. When the neighbour gives way too, each closes
 * half of the error, so the pair settles instead of swinging about the radius.
 */
function keepClear(
  s: SteerState, bx: number, bz: number, nx: number, nz: number, lowerId: boolean, shared: boolean,
): void {
  let ux = bx + s.ox - nx;
  let uz = bz + s.oz - nz;
  const d = Math.hypot(ux, uz);
  let turn = 0;
  if (d > EPS) {
    ux /= d;
    uz /= d;
    const ahead = -(ux * heading.x + uz * heading.z);
    turn = Math.min(1, Math.max(0, (ahead - HEAD_ON_BLEND_DOT) / (HEAD_ON_DOT - HEAD_ON_BLEND_DOT)));
    if (turn > 0 && turn < 1) gain = HEAD_ON_BLEND_GAIN;
  } else {
    ux = lowerId ? 1 : -1;
    uz = 0;
  }
  const goal = shared ? (SEPARATION_RADIUS_M + d) / 2 : SEPARATION_RADIUS_M;
  const short = Math.max(0, goal - ((bx + want.x - nx) * ux + (bz + want.z - nz) * uz)) * (1 - turn);
  const right = Math.max(0, SEPARATION_RADIUS_M - d) * turn;
  want.x += ux * short - heading.z * right;
  want.z += uz * short + heading.x * right;
}
