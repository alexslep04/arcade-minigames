/** In pixels. Smaller events always count: a hand makes them too easily. */
const JUMP_PX = 250;
/** So many times faster than the event before it, a big event the same way is held back. Against it, any big one is. */
const SUDDEN = 5;
/** The event after a real one goes on at this part of its speed or more. */
const GOES_ON = 0.25;
/** The time an event stands for, in milliseconds: never less, as some browsers send several at once, and never more, as the mouse may have rested. */
const EVENT_MS = { min: 4, max: 50 } as const;
/** After a longer pause the mouse counts as having been at rest. */
const REST_MS = 150;

interface Motion { x: number; y: number; speed: number }

/**
 * Under pointer lock browsers now and then report one huge false mouse movement, which throws the
 * view somewhere else. A big event that comes out of nowhere is held back until the next one: it counts
 * if that one goes on the same way at a like speed, and is dropped if not. A flick that speeds up over
 * some events, as a hand does, is never held.
 */
export class MouseJumpFilter {
  private last: (Motion & { ms: number }) | null = null;
  private held: Motion | null = null;

  constructor(private readonly onDrop?: (x: number, y: number) => void) {}

  /** What to turn the view by for a mouse event of that movement and time. */
  pass(x: number, y: number, ms: number): { x: number; y: number } {
    const since = this.last ? ms - this.last.ms : Infinity;
    const size = Math.hypot(x, y);
    const speed = size / Math.min(EVENT_MS.max, Math.max(EVENT_MS.min, since));
    const { held } = this;
    this.held = null;
    if (held) {
      if (x * held.x + y * held.y > 0 && speed >= held.speed * GOES_ON) {
        this.last = { x, y, ms, speed };
        return { x: x + held.x, y: y + held.y };
      }
      this.onDrop?.(held.x, held.y);
    }
    // A jump's own speed says nothing about the hand's, so `last` keeps the movement before it.
    const before = this.last && since < REST_MS ? this.last : { x: 0, y: 0, speed: 0 };
    const turnsBack = x * before.x + y * before.y < 0;
    if (size >= JUMP_PX && (turnsBack || speed > before.speed * SUDDEN)) {
      this.held = { x, y, speed };
      this.last = { ...before, ms };
      return { x: 0, y: 0 };
    }
    this.last = { x, y, ms, speed };
    return { x, y };
  }

  reset(): void {
    this.last = null;
    this.held = null;
  }
}
