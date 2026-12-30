import { type FloorId, type XZ } from './floors';
import { sawHimGo, type Errand, type LiftGuard, type Walk } from './goodsLift';

/**
 * V7 A3: the vent between the West restroom and storage, for the player only (pure: no three, no
 * rapier). While he crawls he counts as at the end he went in by till halfway, and then at the other.
 */

export const VENT_HOLD_SECONDS = 2;
export const VENT_CRAWL_SECONDS = 4;
/** The screen goes dark in so long, and light again at the end of the crawl. */
export const VENT_FADE_SECONDS = 0.3;
/** When his elbows and knees knock on the tin. */
const VENT_KNOCK_AT_S = [0, 0.45, 0.95, 1.4, 1.9, 2.4, 2.85, 3.3] as const;

const EPS = 1e-9;

export type VentId = 'vent_restroom' | 'vent_storage';

export interface VentEnd {
  readonly id: VentId;
  /** The middle of its grille, on the wall. */
  readonly x: number;
  readonly z: number;
  readonly floor: FloorId;
  /** The way the grille faces, out of the wall: 0 is +Z, a quarter turn is +X. */
  readonly yaw: number;
  /** Places before it to come out at, on its floor, the first of them where a guard waits. */
  readonly stand: readonly XZ[];
}

export type VentEnds = readonly [VentEnd, VentEnd];

export function ventEnd(ends: VentEnds, id: string | null): VentEnd | null {
  return ends.find((end) => end.id === id) ?? null;
}

export function otherVentEnd([a, b]: VentEnds, end: VentEnd): VentEnd {
  return end.id === a.id ? b : a;
}

/** Its places, with their floor. */
export function ventStand({ stand, floor }: VentEnd): readonly (XZ & { floor: FloorId })[] {
  return stand.map(({ x, z }) => ({ x, z, floor }));
}

/** One way through it. */
export class VentCrawl {
  private seconds = 0;
  /** When the screen began to light up again. */
  private lightFrom: number | null = null;
  private end: VentEnd;

  constructor(from: VentEnd, private readonly to: VentEnd) {
    this.end = from;
  }

  /** The end he counts as at. */
  get at(): VentEnd {
    return this.end;
  }

  /** The knocks heard so far. */
  get knocks(): number {
    return this.seconds > 0 ? VENT_KNOCK_AT_S.filter((at) => at <= this.seconds).length : 0;
  }

  /** How dark the screen is, 0 to 1. */
  get darkness(): number {
    if (this.lightFrom === null) return Math.min(1, this.seconds / VENT_FADE_SECONDS);
    // Dark still at the event itself, whatever the frames.
    const left = VENT_CRAWL_SECONDS - this.lightFrom;
    return left > 0 ? Math.max(0, (VENT_CRAWL_SECONDS - this.seconds) / left) : 1;
  }

  /**
   * `halfway`: he is at the other end from now on. `light`: the last instant of the dark. `out`: he
   * is through. Each comes once, in a step of its own.
   */
  step(dt: number): 'halfway' | 'light' | 'out' | null {
    if (dt <= 0) return null;
    this.seconds += dt;
    if (this.end !== this.to) {
      if (this.seconds + EPS < VENT_CRAWL_SECONDS / 2) return null;
      this.end = this.to;
      return 'halfway';
    }
    if (this.lightFrom === null) {
      if (this.seconds + EPS < VENT_CRAWL_SECONDS - VENT_FADE_SECONDS) return null;
      this.lightFrom = this.seconds;
      return 'light';
    }
    return this.seconds + EPS < VENT_CRAWL_SECONDS ? null : 'out';
  }
}

/** Who runs for the other end as he goes in by `from`: whoever is after him and saw it, if there is a way. It makes no noise. */
export function guardsForVent(guards: readonly LiftGuard[], from: VentEnd, ends: VentEnds, walk: Walk): Errand[] {
  const other = otherVentEnd(ends, from);
  return guards
    .filter((guard) => guard.after && sawHimGo(guard) && walk(ventStand(other)[0], guard) < Infinity)
    .map(({ id }) => ({ id, to: other.floor }));
}
