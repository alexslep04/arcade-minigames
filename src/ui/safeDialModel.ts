/** V4 E5: the manager's safe, and V5D's vault dials, as numbers. Pure; safeDial.ts draws them. */
import type { Rng } from '../sim/types';

/** One turn of the pointer over the dial's 100 numbers. */
export const SAFE_DIAL_TURN_SECONDS = 3;
/** How wide the window round each target is, in dial numbers. */
export const SAFE_WINDOW_NUMBERS = 8;
/** A miss ignores presses for this long. */
export const SAFE_MISS_LOCK_SECONDS = 0.5;
export const SAFE_TIME_LIMIT_SECONDS = 15;

export interface SafeDialDifficulty {
  turnSeconds: number;
  /** How wide the window round each target is, in dial numbers. */
  windowNumbers: number;
  timeLimitSeconds: number;
}

export const MANAGER_SAFE: SafeDialDifficulty = {
  turnSeconds: SAFE_DIAL_TURN_SECONDS, windowNumbers: SAFE_WINDOW_NUMBERS, timeLimitSeconds: SAFE_TIME_LIMIT_SECONDS,
};

/** V5D D5: the three dials on the deed's safe, in the order they open. */
export const VAULT_DIALS: readonly SafeDialDifficulty[] = [
  { turnSeconds: 3, windowNumbers: 8, timeLimitSeconds: 15 },
  { turnSeconds: 2.5, windowNumbers: 7, timeLimitSeconds: 15 },
  { turnSeconds: 2.1, windowNumbers: 6, timeLimitSeconds: 15 },
];

const DIAL_NUMBERS = 100;
/** Frame times add up to a hair over or under a round number. */
const EPSILON = 1e-6;

export interface SafeDialState {
  targets: [number, number, number];
  /** The target to hit next; 3 once all are. */
  index: 0 | 1 | 2 | 3;
  /** Where the pointer is, in dial numbers: 0 up to 100. */
  pointer: number;
  direction: 1 | -1;
  /** Presses count again from this moment of `elapsed`. */
  lockUntil: number;
  elapsed: number;
  /** The manager's safe if absent. */
  difficulty?: SafeDialDifficulty;
}

export const safeDialDifficulty = (s: SafeDialState): SafeDialDifficulty => s.difficulty ?? MANAGER_SAFE;

const onDial = (n: number): number => ((n % DIAL_NUMBERS) + DIAL_NUMBERS) % DIAL_NUMBERS;

/** Three draws; each number after the first is 20 to 79 steps on from the last. */
export function createSafeDial(rng: Rng, difficulty?: SafeDialDifficulty): SafeDialState {
  const next = (last: number) => onDial(last + 20 + Math.floor(rng() * 60));
  const first = Math.floor(rng() * DIAL_NUMBERS);
  const second = next(first);
  return {
    targets: [first, second, next(second)], index: 0, pointer: 0, direction: 1, lockUntil: 0, elapsed: 0,
    ...(difficulty && { difficulty }),
  };
}

/** The same dial from its first number, with new numbers and all its time. Presses wait a moment, as after a miss. */
export function restartSafeDial(rng: Rng, { difficulty }: SafeDialState): SafeDialState {
  return { ...createSafeDial(rng, difficulty), lockUntil: SAFE_MISS_LOCK_SECONDS };
}

export function safeDialResult(s: SafeDialState): 'open' | 'timeout' | null {
  if (s.index === 3) return 'open';
  return s.elapsed + EPSILON >= safeDialDifficulty(s).timeLimitSeconds ? 'timeout' : null;
}

export function isSafeDialLocked(s: SafeDialState): boolean {
  return s.elapsed + EPSILON < s.lockUntil;
}

/** The pointer turns on, locked or not. */
export function stepSafeDial(s: SafeDialState, dt: number): SafeDialState {
  if (safeDialResult(s) !== null) return s;
  const turned = s.direction * dt * (DIAL_NUMBERS / safeDialDifficulty(s).turnSeconds);
  return { ...s, pointer: onDial(s.pointer + turned), elapsed: s.elapsed + dt };
}

/**
 * A press, with where the pointer was a frame ago: it hits if any part of the way since then
 * was in the window, so a slow frame costs no hit. A press while locked or done does nothing.
 */
export function pressSafeDial(s: SafeDialState, prevPointer: number): { state: SafeDialState; hit: boolean } {
  if (s.index === 3 || safeDialResult(s) !== null || isSafeDialLocked(s)) return { state: s, hit: false };
  // Both measured the way the dial turns, which also takes care of the 99/0 wrap.
  const swept = onDial(s.direction * (s.pointer - prevPointer));
  // Over half a turn is no frame's sweep: the dial flipped since, and that way is not this one's.
  const span = swept > DIAL_NUMBERS / 2 ? 0 : swept;
  const reach = safeDialDifficulty(s).windowNumbers / 2 + EPSILON;
  // From the start of the span to the window's middle.
  const ahead = onDial(s.direction * (s.targets[s.index] - s.pointer) + span);
  if (ahead > span + reach && ahead < DIAL_NUMBERS - reach) {
    return { state: { ...s, lockUntil: s.elapsed + SAFE_MISS_LOCK_SECONDS }, hit: false };
  }
  return {
    state: { ...s, index: (s.index + 1) as 1 | 2 | 3, direction: s.direction === 1 ? -1 : 1 },
    hit: true,
  };
}
