import { describe, expect, it } from 'vitest';
import { JobBoardRefreshClock } from '../../src/jobBoardRefresh';
import { JOB_BOARD_REFRESH_SECONDS } from '../../src/sim/config';

describe('JobBoardRefreshClock', () => {
  const FINISHED = { finished: true, held: false };
  const OPEN = { finished: false, held: false };

  it('a new board is due 2.5 s of shift time after the last one was finished', () => {
    expect(JOB_BOARD_REFRESH_SECONDS).toBe(2.5);
    const clock = new JobBoardRefreshClock();
    expect(clock.step(10, OPEN)).toBe(false);
    expect(clock.step(2, FINISHED)).toBe(false);
    expect(clock.step(0.25, FINISHED)).toBe(false);
    expect(clock.step(0.25, FINISHED)).toBe(true);
    // The refresh leaves the board open; the next finished one waits the full time.
    expect(clock.step(0.1, OPEN)).toBe(false);
    expect(clock.step(2.4, FINISHED)).toBe(false);
    expect(clock.step(0.1, FINISHED)).toBe(true);
  });

  it('an escort or a shakedown puts it off until it is over', () => {
    const clock = new JobBoardRefreshClock();
    expect(clock.step(60, { finished: true, held: true })).toBe(false);
    expect(clock.step(0.01, FINISHED)).toBe(true);
  });

  it('a reset starts it over', () => {
    const clock = new JobBoardRefreshClock();
    clock.step(2.4, FINISHED);
    clock.reset();
    expect(clock.step(2.4, FINISHED)).toBe(false);
  });
});
