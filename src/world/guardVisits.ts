/**
 * When a guard goes to sit at the security room desk (V3C2 §3.1): a gap, then
 * a guard is sent and the schedule waits for him to sit, then the visit, then
 * he is released and a new gap starts. One guard at a time. Pure: no three.js;
 * the rng is injected and only drawn when a gap or a visit starts.
 */

/** How long a guard stays seated, in seconds. */
export const SECURITY_VISIT_SECONDS = [30, 60] as const;
/** How long the desk stands empty between visits, in seconds. */
export const SECURITY_VISIT_GAP_SECONDS = [20, 45] as const;

type Phase = 'gap' | 'sending' | 'visit';

export class GuardVisitSchedule {
  private phase: Phase = 'gap';
  /** Seconds left in a gap or visit; null until the first step rolls it. */
  private remaining: number | null = null;

  constructor(private readonly rng: () => number) {}

  /** A new shift: an empty desk and a fresh gap. */
  reset(): void {
    this.phase = 'gap';
    this.remaining = null;
  }

  /**
   * Advances the clock. `seated`: the sent guard sits at the desk now.
   * Returns 'send' when a guard should set off, 'release' when he may leave.
   */
  step(dt: number, seated: boolean): 'send' | 'release' | null {
    if (this.phase === 'sending') {
      if (!seated) return null;
      // The visit clock starts once he sits.
      this.phase = 'visit';
      this.remaining = this.roll(SECURITY_VISIT_SECONDS);
      return null;
    }
    this.remaining ??= this.roll(SECURITY_VISIT_GAP_SECONDS);
    this.remaining -= dt;
    if (this.remaining > 1e-9) return null;
    this.remaining = null;
    if (this.phase === 'gap') {
      this.phase = 'sending';
      return 'send';
    }
    this.phase = 'gap';
    return 'release';
  }

  /** The visit was cut short (pursuit, an escort, nobody free): a fresh gap. */
  abort(): void {
    this.reset();
  }

  private roll([min, max]: readonly [number, number]): number {
    return min + this.rng() * (max - min);
  }
}
