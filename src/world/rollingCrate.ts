import { distanceOnFloor, flatDistance, type FloorId, type XZ } from './floors';
import { liftDoor, liftLandings, type GoodsLift, type LiftEvent } from './goodsLift';
import type { HideCrate } from './hideCrates';
import { LIFT, TROLLEY_PLACE } from './storageLayout';
import type { WorkerSite } from './workerBrain';

export const TROLLEY_ID = 'hide_crate_9';
const upstairs = (x: number, z: number) => ({ x, z, floor: 0 as const });
const downstairs = (x: number, z: number) => ({ x, z, floor: -1 as const });
const carZ = LIFT.z + 0.39;
const route = [
  downstairs(TROLLEY_PLACE.x, TROLLEY_PLACE.z),
  downstairs(TROLLEY_PLACE.x, 22.3),
  downstairs(LIFT.x, 22.3),
  downstairs(LIFT.x, carZ),
  upstairs(LIFT.x, carZ),
  upstairs(LIFT.x, 12.5),
  upstairs(-11.8, 12.5),
  upstairs(-11.8, 19.25),
  upstairs(-13.8, 19.25),
];
const last = route.length - 1;
const car = (floor: FloorId) => floor === -1 ? 3 : 4;
const park = (floor: FloorId) => floor === -1 ? 0 : last;
const SPEED = 1.65;
const door = liftDoor(LIFT);

export interface Porter {
  fetchTrolley(at: WorkerSite): string | null;
  trolleyStatus(id: string): 'coming' | 'ready' | 'busy' | null;
  pushTrolley(id: string, at: WorkerSite): void;
  releaseTrolley(id: string): void;
}

/** The box, not merely its centre, must clear the shutter. */
export function trolleyInDoor(p: XZ): boolean {
  return p.x + 0.65 > door.minX && p.x - 0.65 < door.maxX && p.z + 0.5 > door.minZ && p.z - 0.5 < door.maxZ;
}

export function touchesTrolley(box: XZ, p: XZ, r = 0.4): boolean {
  return distanceOnFloor(box, p) < Infinity &&
    Math.hypot(Math.max(0, Math.abs(box.x - p.x) - 0.65), Math.max(0, Math.abs(box.z - p.z) - 0.5)) < r;
}

/** A low platform truck. Its handle stays on the north side even when he pulls it out backwards. */
export class RollingCrate {
  private worker: string | null = null;
  private target = 0;
  private wait = 0;
  private retry = 0;
  private rolling = false;
  private destination: FloorId = 0;
  private position: HideCrate = this.boxAt(route[0]);

  constructor(private readonly lift: GoodsLift, private readonly rng = Math.random) {
    this.reset();
  }

  get crate(): HideCrate { return this.position; }
  get moving(): boolean { return this.rolling; }
  get sealed(): boolean {
    return this.lift.loading && (this.lift.phase === 'moving' || this.lift.phase === 'closing' || this.lift.phase === 'opening');
  }

  reset(): void {
    this.position = this.boxAt(route[0]);
    this.retry = 0;
    this.worker = null;
    this.wait = 100 + 60 * this.rng();
    this.rolling = false;
    this.destination = 0;
    this.lift.loading = false;
  }

  private boxAt({ x, z, floor }: Pick<HideCrate, 'x' | 'z' | 'floor'>): HideCrate {
    const side = (dx: number, dz: number) => ({ x: x + dx, z: z + dz, floor });
    // Near a jamb the front is the safe way out. Inside the car the worker stands by the door.
    const stand = z > 23 && Math.abs(x - LIFT.x) < 1
      ? [side(0.74, -0.96), side(-0.74, -0.96)]
      : [side(1.1, 0), side(-1.1, 0), side(0, -0.95), side(0, 0.95)];
    return { id: TROLLEY_ID, x, z, floor, stand, yaw: Math.PI };
  }

  private handle(): WorkerSite {
    const { x, z, floor } = this.crate;
    return { x, z: z - 0.93, floor, yaw: 0 };
  }

  private stop(porter: Porter): void {
    if (this.worker) porter.releaseTrolley(this.worker);
    this.worker = null;
    this.rolling = this.lift.loading = false;
    this.destination = this.crate.floor === 0 ? -1 : 0;
    this.wait = this.crate.floor === 0 ? 40 : 100 + 60 * this.rng();
  }

  /** After the lift step, before the worker poses. The trip owns the car only around loading and unloading. */
  step(dt: number, event: LiftEvent | null, porter: Porter, outage: boolean, opening: boolean, player: XZ | null): void {
    if (dt <= 0) return;
    const { lift } = this;
    this.wait -= dt;
    if (!this.worker) {
      // Send him ahead to allow for the long walk down from Maintenance.
      const lead = this.crate.floor === -1 ? 50 : 35;
      this.retry -= dt;
      if (this.wait > lead || this.retry > 0 || outage || opening) return;
      this.worker = porter.fetchTrolley(this.handle());
      if (!this.worker) this.retry = 2;
      return;
    }
    const status = porter.trolleyStatus(this.worker);
    if (!this.rolling) {
      if (!status || outage || status === 'busy') return this.stop(porter);
      if (this.wait > 10 || opening || status !== 'ready' || lift.phase !== 'open' || lift.destination !== null) return;
      if (lift.floor !== this.crate.floor) {
        lift.call(this.crate.floor);
        return;
      }
      if (this.wait > 0) return;
      this.rolling = lift.loading = true;
      this.target = park(this.crate.floor) + (this.destination === 0 ? 1 : -1);
    }
    if (status === 'busy' && lift.loading && lift.phase === 'open') lift.callOff();
    if (lift.loading && event === 'halfway') {
      this.target = car(lift.floor);
      this.position = this.boxAt(route[this.target]);
      porter.pushTrolley(this.worker, this.handle());
    }
    if (lift.loading && (lift.phase !== 'open' || lift.destination !== null)) {
      // Only a forced exit (the bell or a restart) can use these while the car is sealed.
      if (event === 'closing' || event === 'halfway') {
        this.position = { ...this.crate, stand: liftLandings(LIFT, lift.floor) };
      }
      return;
    }
    // Interrupted before departure: take it back to its bay. Once underway finish on the arrival side.
    if ((outage || status === 'busy') && this.destination !== this.crate.floor) {
      this.destination = this.crate.floor;
      this.target += this.destination === 0 ? 1 : -1;
    }
    const to = route[this.target];
    const d = flatDistance(this.crate, to);
    const t = d ? Math.min(1, dt * SPEED / d) : 1;
    const { x, z, floor } = this.crate;
    const next = this.boxAt({ x: x + (to.x - x) * t, z: z + (to.z - z) * t, floor });
    if (player && touchesTrolley(next, player) && flatDistance(next, player) < flatDistance(this.crate, player)) return;
    this.position = next;
    porter.pushTrolley(this.worker, this.handle());
    if (floor === this.destination && z < 22.6) lift.loading = false;
    if (t < 1) return;
    if (this.target === park(floor)) return this.stop(porter);
    if (this.target === car(floor) && this.destination !== floor) {
      lift.freight();
      return;
    }
    this.target += this.destination === 0 ? 1 : -1;
  }
}
