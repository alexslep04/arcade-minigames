/**
 * Crowd steering (pure: no three, no rapier). Managers keep their own routes; the
 * crowd only adds an offset to each logical position, and a hold that pauses the route.
 */

/** 0 is the middle floor, -1 the basement. */
export type FloorId = -1 | 0;
/** What `floor` may be on a position: a `THREE.Vector3` passes for one too, and has a method by that name. */
export type FloorMark = FloorId | (() => unknown);
/** Seen from above. Without a floor it is on the middle one. */
export type XZ = { x: number; z: number; floor?: FloorMark };
/** A position made here: its floor is always plain. */
export interface Place { x: number; z: number; floor?: FloorId }

/**
 * Positions and their floors. Every rule about two people, or a person and a thing, asks here
 * before it compares x and z. `floors.ts` has the rest and hands these on; they live here because
 * this file imports nothing.
 */

interface OnFloor { readonly floor?: FloorMark }

/** The height of each floor's ground. */
export const FLOOR_Y: Readonly<Record<FloorId, number>> = { [-1]: -4, 0: 0 };
/** Above this somebody's feet are on the middle floor: halfway down the stairs. */
const HALFWAY_Y = (FLOOR_Y[0] + FLOOR_Y[-1]) / 2;

/** The floor of somebody whose feet are at this height. */
export function floorAtY(y: number): FloorId {
  return y < HALFWAY_Y ? -1 : 0;
}

/** Its floor. A bare vector's is the one its height is on, be it somebody's feet or eye; `placeOfEye` is exact on a stair. */
export function floorOf(p: OnFloor): FloorId {
  const { floor = 0 } = p;
  return typeof floor === 'function' ? floorAtY((p as { y?: number }).y ?? 0) : floor;
}

export function sameFloor(a: OnFloor, b: OnFloor): boolean {
  return floorOf(a) === floorOf(b);
}

/**
 * Whether two people, or a person and a thing, can see, reach or get in the way of each other at
 * all. Every such rule comes through here, `distanceOnFloor` included, so this is the one place for
 * the stairs, where the two floors meet.
 */
export function floorsMeet(a: XZ, b: XZ): boolean {
  return sameFloor(a, b);
}

/** Metres seen from above, whatever the floors: the length of a leg, or the least any walk can be. */
export function flatDistance(a: XZ, b: XZ): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Metres in a straight line seen from above; Infinity between floors that don't meet there. */
export function distanceOnFloor(a: XZ, b: XZ): number {
  return floorsMeet(a, b) ? flatDistance(a, b) : Infinity;
}

const place = (x: number, z: number, floor: FloorId): Place => (floor === 0 ? { x, z } : { x, z, floor });

/** A copy of a position, its floor included; the middle one goes without saying. */
export function placeOf(p: XZ): Place {
  return place(p.x, p.z, floorOf(p));
}

/** The point that far from `p`, on its floor. */
export function shifted(p: XZ, dx: number, dz: number): Place {
  return place(p.x + dx, p.z + dz, floorOf(p));
}

export type CrowdKind = 'customer' | 'guard' | 'worker';

export const CROWD_BODY_RADIUS_M = 0.3;
export const CROWD_BODY_HALF_HEIGHT_M = 0.6;

export const CROWD_CELL_M = 1.0;
export const STATIC_CELL_M = 0.1;
/** Everywhere people walk: a point outside counts as blocked. */
export const STATIC_GRID_BOUNDS = { minX: -42, maxX: 38, minZ: -34, maxZ: 34 };
/** A static box is an obstacle when it reaches into this height band over its floor's ground. */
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
export const CHOKE_APPROACH_M = 1.6;
export const TURN_MAX_WAIT_S = 3;

export const GAP_SAMPLE_M = 0.25;
export const ONE_PERSON_GAP_M = 1.3;
export const GAP_DOOR_SKIP_M = 1.0;
export const GAP_MERGE_M = 1.5;

export const BLOCK_MOVED_RATIO = 0.3;
export const BLOCK_CONTACT_M = 0.8;
export const BLOCK_CLEAR_GRACE_S = 0.3;

export const STEP_ASIDE_AFTER_S = 1.5;
export const STEP_ASIDE_M = 0.8;
export const STEP_ASIDE_SPEED_MPS = 1.6;
export const STEP_ASIDE_HOLD_S = 2;

export const GHOST_AFTER_S = 3;
export const GHOST_MIN_SECONDS = 2;
export const GHOST_RELEASE_M = 0.8;

export const PURSUIT_CLEAR_AHEAD_M = 2.0;
export const PURSUIT_CLEAR_SIDE_M = 0.7;

/** How squarely the player must be ahead for a walker to wait. */
const PLAYER_AHEAD_DOT = 0.3;
/**
 * A walker held at the edge of the approach zone can be pushed out of it by a neighbour. Up to
 * this far out, while still heading in, it keeps its place and the time it has waited. The
 * margin is the widest swing of an offset.
 */
const TURN_KEEP_M = CHOKE_APPROACH_M + MAX_STEER_OFFSET_M + STEP_ASIDE_M;
/** Farther out, turned away or standing, it keeps them this long. */
const TURN_FORGET_S = 0.5;
/**
 * How squarely ahead of the player's push a body must be to block it. Kept low: two bodies
 * just too close to pass between stop the player while standing almost beside it.
 */
const BLOCK_AHEAD_DOT = 0.05;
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
  floor?: FloorMark;
  heading: XZ | null;
  fixed: boolean;
  pursuing: boolean;
  /** Walking a caught player: takes every turn first, as a pursuer does. */
  escorting?: boolean;
}

export interface Chokepoint {
  id: string;
  x: number;
  z: number;
  floor?: FloorId;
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
  /** Scratch: the point asked about. */
  private readonly here: XZ = { x: 0, z: 0 };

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

  /** The bodies within `radius` (inclusive) on that floor, in insertion order. Overwrites and returns `out`. */
  near(x: number, z: number, radius: number, out: CrowdBody[] = [], floor?: FloorMark): CrowdBody[] {
    const { bodies, heads, next, found, cellM, here } = this;
    here.x = x;
    here.z = z;
    here.floor = floor;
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
          if (dx * dx + dz * dz > radius * radius || !floorsMeet(b, here)) continue;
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

/** The static colliders at body height over one floor's ground, as a bitmap of that floor. */
export class StaticObstacleGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: Uint8Array;

  constructor(
    boxes: readonly StaticBoxLike[],
    floor: FloorId = 0,
    private readonly bounds: typeof STATIC_GRID_BOUNDS = STATIC_GRID_BOUNDS,
    private readonly cellM: number = STATIC_CELL_M,
  ) {
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cellM - EPS);
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cellM - EPS);
    this.cells = new Uint8Array(this.cols * this.rows);
    const ground = FLOOR_Y[floor];
    for (const b of boxes) {
      if (b.y + b.hy <= ground + BODY_MIN_Y || b.y - b.hy >= ground + BODY_MAX_Y) continue;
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
  /** The middle floor's obstacles. */
  floor: StaticObstacleGrid;
  /** The basement's; without it `floor` stands for both. */
  basement?: StaticObstacleGrid;
  player: XZ | null;
  chokepoints: readonly Chokepoint[];
  /** Ids told to wait their turn at a chokepoint. */
  waiting: ReadonlySet<string>;
  /** Unit directions for the ids told to step aside. */
  stepAside: ReadonlyMap<string, XZ>;
  /** Ids that don't collide with the player. */
  ghosts: ReadonlySet<string>;
}

/** The obstacles of the floor `p` is on. */
export function obstaclesAt({ floor, basement = floor }: Pick<CrowdContext, 'floor' | 'basement'>, p: Pick<XZ, 'floor'>): StaticObstacleGrid {
  return floorOf(p) === -1 ? basement : floor;
}

/** `x`, `z` are the logical position; `target` is the current route point, or null when standing. */
export interface SteerInput {
  id: string;
  kind: CrowdKind;
  x: number;
  z: number;
  floor?: FloorMark;
  target: XZ | null;
  fixed: boolean;
  pursuing: boolean;
}

/** Whether walking straight from `a` to `b` brings a body into the player. Away from them is fine, however close they are. */
export function walksIntoPlayer(player: XZ, a: XZ, b: XZ): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  if (length === 0 || !(floorsMeet(player, a) || floorsMeet(player, b))) return false;
  const t = Math.min(1, ((player.x - a.x) * dx + (player.z - a.z) * dz) / (length * length));
  return t > 0 && Math.hypot(a.x + dx * t - player.x, a.z + dz * t - player.z) <= PLAYER_CLEARANCE_M;
}

export function displaced(s: SteerState, x: number, z: number): { x: number; z: number } {
  return { x: x + s.ox, z: z + s.oz };
}

/** Where the agent's body stands, on its route's floor. */
export function bodyAt(s: SteerState, route: XZ): Place {
  return shifted(route, s.ox, s.oz);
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
  if (!player || !target || input.pursuing || ctx.ghosts.has(input.id) || !floorsMeet(player, input)) return false;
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
  const floor = obstaclesAt(ctx, input);
  const room = reachableShare(floor, x, z, want.x, want.z);
  const dx = want.x * room - s.ox;
  const dz = want.z * room - s.oz;
  const d = Math.hypot(dx, dz);
  const k = Math.min(gain, d > speed * dt ? (speed * dt) / d : 1);
  s.ox += dx * k;
  s.oz += dz * k;
  // The eased offset can still cut a corner. Adding 0 turns -0 into 0.
  const keep = roomFor(floor, x, z, s.ox, s.oz);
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
      if (!floorsMeet(c, input)) continue;
      taper = Math.min(taper, (Math.hypot(x - c.x, z - c.z) - CHOKE_RADIUS_M) / LANE_TAPER_M);
    }
    const lane = LANE_OFFSET_M * Math.max(0, taper);
    want.x = -heading.z * lane;
    want.z = heading.x * lane;
  }

  const reach = SEPARATION_RADIUS_M + SETTLE_MARGIN_M;
  ctx.grid.near(x + s.ox, z + s.oz, reach, neighbours, input.floor);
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
  if (player && !ctx.ghosts.has(input.id) && floorsMeet(player, input) &&
    Math.hypot(bx + s.ox - player.x, bz + s.oz - player.z) <= reach) {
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

/** A body that is inside a chokepoint or approaching it, or was a moment ago. */
interface TurnEntry {
  readonly id: string;
  /** The frame it first came here. */
  readonly since: number;
  /** The last frame the body existed. */
  seen: number;
  /** Inside or approaching this frame. Only then can it hold the turn or wait. */
  here: boolean;
  inside: boolean;
  /** Seconds on the way out. At TURN_FORGET_S the entry goes. */
  leaving: number;
  /** A pursuer or an escort: never waits, and goes before the rest. */
  urgent: boolean;
  /** Seconds told to wait here. At TURN_MAX_WAIT_S it may pass until it is forgotten. */
  waited: number;
}

interface Turn {
  readonly point: Chokepoint;
  holder: string | null;
  readonly entries: Map<string, TurnEntry>;
}

/** Lets one body at a time through each chokepoint, and nobody wait there for longer than TURN_MAX_WAIT_S. */
export class TurnTaking {
  private readonly turns: Turn[];
  private readonly waiting = new Set<string>();
  /** Bodies inside any point. Made to wait, they would block that point for everyone else. */
  private readonly inside = new Set<string>();
  private frame = 0;

  constructor(points: readonly Chokepoint[]) {
    this.turns = points.map((point) => ({ point, holder: null, entries: new Map() }));
  }

  /**
   * The ids that must wait this frame. The set is reused: read it before the next step.
   * A body missing from `movers` is forgotten at once, so pass standing bodies too.
   */
  step(dt: number, movers: readonly CrowdBody[]): ReadonlySet<string> {
    this.frame++;
    this.waiting.clear();
    this.inside.clear();
    for (const turn of this.turns) {
      for (let i = 0; i < movers.length; i++) this.track(turn, movers[i], dt);
    }
    for (const turn of this.turns) {
      let holder: TurnEntry | null = null;
      for (const e of turn.entries.values()) {
        if (e.seen !== this.frame || e.leaving >= TURN_FORGET_S - EPS) turn.entries.delete(e.id);
        else if (e.here && (!holder || goesBefore(e, holder, turn.holder))) holder = e;
      }
      turn.holder = holder ? holder.id : null;
      for (const e of turn.entries.values()) {
        if (e === holder || !e.here || e.urgent || this.inside.has(e.id)) continue;
        if (e.waited >= TURN_MAX_WAIT_S - EPS) continue;
        this.waiting.add(e.id);
        e.waited += dt;
      }
    }
    return this.waiting;
  }

  holderOf(pointId: string): string | null {
    return this.turns.find((t) => t.point.id === pointId)?.holder ?? null;
  }

  reset(): void {
    this.waiting.clear();
    this.inside.clear();
    for (const turn of this.turns) {
      turn.holder = null;
      turn.entries.clear();
    }
  }

  private track(turn: Turn, b: CrowdBody, dt: number): void {
    const dx = turn.point.x - b.x;
    const dz = turn.point.z - b.z;
    const d2 = floorsMeet(turn.point, b) ? dx * dx + dz * dz : Infinity;
    const moving = !b.fixed && b.heading !== null;
    const headingIn = moving && b.heading!.x * dx + b.heading!.z * dz > 0;
    const inside = moving && d2 <= CHOKE_RADIUS_M * CHOKE_RADIUS_M;
    const here = inside || (headingIn && d2 <= CHOKE_APPROACH_M * CHOKE_APPROACH_M);
    if (inside) this.inside.add(b.id);
    if (!here && turn.entries.size === 0) return;
    const urgent = b.pursuing || b.escorting === true;
    let e = turn.entries.get(b.id);
    if (!e) {
      if (!here) return;
      e = { id: b.id, since: this.frame, seen: 0, here, inside, leaving: 0, urgent, waited: 0 };
      turn.entries.set(b.id, e);
    }
    e.seen = this.frame;
    e.here = here;
    e.inside = inside;
    e.leaving = here || (headingIn && d2 <= TURN_KEEP_M * TURN_KEEP_M) ? 0 : e.leaving + dt;
    e.urgent = urgent;
  }
}

/** Who gets the turn: a pursuer or an escort, then the present holder, then the first inside by id, then the earliest approacher. */
function goesBefore(a: TurnEntry, b: TurnEntry, holder: string | null): boolean {
  if (a.urgent !== b.urgent) return a.urgent;
  if (a.id === holder || b.id === holder) return a.id === holder;
  if (a.inside !== b.inside) return a.inside;
  if (!a.inside && a.since !== b.since) return a.since < b.since;
  return a.id < b.id;
}

/** Horizontal deltas of the last player step. */
export interface PlayerMoveSample {
  desired: XZ;
  moved: XZ;
}

/**
 * Frees a player held in by bodies: the movable blockers step aside at STEP_ASIDE_AFTER_S,
 * and at GHOST_AFTER_S every blocker stops colliding with the player.
 */
export class PlayerBlockTracker {
  private blockedFor = 0;
  private freeFor = 0;
  private readonly stepAside = new Map<string, XZ>();
  private readonly ghosts = new Set<string>();
  /** Seconds each ghost has been one. */
  private readonly ghostAge = new Map<string, number>();
  private readonly blockers: CrowdBody[] = [];
  private readonly result: { stepAside: ReadonlyMap<string, XZ>; ghosts: ReadonlySet<string> } = {
    stepAside: this.stepAside, ghosts: this.ghosts,
  };

  /**
   * `move` is null without movement input. `stepAside` has entries only on the frame the
   * 1.5 s mark passes. The result is reused: read it before the next step.
   */
  step(
    dt: number, player: XZ, move: PlayerMoveSample | null, bodies: readonly CrowdBody[],
  ): { stepAside: ReadonlyMap<string, XZ>; ghosts: ReadonlySet<string> } {
    this.stepAside.clear();
    if (dt <= 0) return this.result; // paused
    this.releaseGhosts(dt, player, bodies);
    this.findBlockers(player, move, bodies);
    if (!move || this.blockers.length === 0) {
      this.freeFor += dt;
      if (this.freeFor >= BLOCK_CLEAR_GRACE_S - EPS) this.blockedFor = 0;
      return this.result;
    }

    this.freeFor = 0;
    const before = this.blockedFor;
    this.blockedFor += dt;
    if (before < STEP_ASIDE_AFTER_S - EPS && this.blockedFor >= STEP_ASIDE_AFTER_S - EPS) {
      for (const b of this.blockers) {
        if (!b.fixed) this.stepAside.set(b.id, sideOf(player, move.desired, b));
      }
    }
    // The clock keeps running, so a second row of blockers turns into ghosts at once.
    if (this.blockedFor >= GHOST_AFTER_S - EPS) {
      for (const b of this.blockers) {
        this.ghosts.add(b.id);
        this.ghostAge.set(b.id, 0);
      }
    }
    return this.result;
  }

  reset(): void {
    this.blockedFor = 0;
    this.freeFor = 0;
    this.stepAside.clear();
    this.ghosts.clear();
    this.ghostAge.clear();
    this.blockers.length = 0;
  }

  private releaseGhosts(dt: number, player: XZ, bodies: readonly CrowdBody[]): void {
    for (const id of this.ghosts) {
      const age = this.ghostAge.get(id)! + dt;
      this.ghostAge.set(id, age);
      let b: CrowdBody | null = null;
      for (let i = 0; i < bodies.length && !b; i++) if (bodies[i].id === id) b = bodies[i];
      const clear = b && distanceOnFloor(b, player) >= GHOST_RELEASE_M - EPS;
      if (b && !(clear && age >= GHOST_MIN_SECONDS - EPS)) continue;
      this.ghosts.delete(id);
      this.ghostAge.delete(id);
    }
  }

  /** Fills `blockers` with the solid bodies the player pushes against without getting on. */
  private findBlockers(player: XZ, move: PlayerMoveSample | null, bodies: readonly CrowdBody[]): void {
    this.blockers.length = 0;
    if (!move) return;
    const { desired, moved } = move;
    const wanted = Math.hypot(desired.x, desired.z);
    if (wanted < EPS || Math.hypot(moved.x, moved.z) >= BLOCK_MOVED_RATIO * wanted) return;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const dx = b.x - player.x;
      const dz = b.z - player.z;
      const d = distanceOnFloor(b, player);
      if (d > BLOCK_CONTACT_M || this.ghosts.has(b.id)) continue;
      if (dx * desired.x + dz * desired.z >= BLOCK_AHEAD_DOT * d * wanted) this.blockers.push(b);
    }
  }
}

/** The unit perpendicular to `along` on the side of the line from `from` where `p` stands: right when level. */
function sideOf(from: XZ, along: XZ, p: XZ): XZ {
  const len = Math.hypot(along.x, along.z);
  const rx = -along.z / len;
  const rz = along.x / len;
  const sign = (p.x - from.x) * rx + (p.z - from.z) * rz < -EPS ? -1 : 1;
  return { x: rx * sign + 0, z: rz * sign + 0 }; // adding 0 turns -0 into 0
}

/** Directions for the customers in a pursuing guard's way. With several guards, the first one's line counts. */
export function pursuitStepAsides(bodies: readonly CrowdBody[]): Map<string, XZ> {
  const asides = new Map<string, XZ>();
  for (const guard of bodies) {
    if (guard.kind !== 'guard' || !guard.pursuing || !guard.heading) continue;
    const { x: hx, z: hz } = guard.heading;
    for (const b of bodies) {
      if (b.kind !== 'customer' || b.fixed || asides.has(b.id) || !floorsMeet(b, guard)) continue;
      const dx = b.x - guard.x;
      const dz = b.z - guard.z;
      const ahead = dx * hx + dz * hz;
      if (ahead <= 0 || ahead > PURSUIT_CLEAR_AHEAD_M) continue;
      if (Math.abs(dz * hx - dx * hz) > PURSUIT_CLEAR_SIDE_M) continue;
      asides.set(b.id, sideOf(guard, guard.heading, b));
    }
  }
  return asides;
}

/** Chokepoints where a nav edge runs through a gap for one person, away from the doorways. */
export function findOnePersonGaps(
  edges: readonly (readonly [XZ, XZ])[], floor: StaticObstacleGrid, doorways: readonly XZ[], basement = floor,
): Chokepoint[] {
  const gaps: Chokepoint[] = [];
  const add = (p: Place): void => {
    if (gaps.some((g) => distanceOnFloor(g, p) <= GAP_MERGE_M)) return;
    gaps.push({ id: `gap_${gaps.length}`, ...p });
  };
  for (const [a, b] of edges) {
    const len = flatDistance(a, b);
    if (len < EPS || !sameFloor(a, b)) continue; // a stair is made wide enough
    const hx = (b.x - a.x) / len;
    const hz = (b.z - a.z) / len;
    const steps = Math.ceil(len / GAP_SAMPLE_M);
    const narrowAt = (t: number): boolean => {
      const at = shifted(a, hx * t, hz * t);
      if (doorways.some((d) => distanceOnFloor(d, at) <= GAP_DOOR_SKIP_M)) return false;
      return obstaclesAt({ floor, basement }, at).clearWidth(at.x, at.z, -hz, hx, ONE_PERSON_GAP_M) < ONE_PERSON_GAP_M;
    };
    let first = -1;
    for (let i = 0; i <= steps + 1; i++) {
      if (i <= steps && narrowAt((i / steps) * len)) {
        if (first < 0) first = i;
        continue;
      }
      if (first < 0) continue;
      // A narrow stretch ends here: mark its middle, or several points along a long one.
      const from = (first / steps) * len;
      const length = ((i - 1) / steps) * len - from;
      const count = Math.max(1, Math.floor(length / GAP_MERGE_M));
      for (let k = 0; k < count; k++) {
        const t = from + ((k + 0.5) / count) * length;
        add(shifted(a, hx * t, hz * t));
      }
      first = -1;
    }
  }
  return gaps;
}
