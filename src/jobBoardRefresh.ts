import { JOB_BOARD_REFRESH_SECONDS } from './sim/config';

/** Shift time a finished job board has been up, which says when to ask for the next one. */
export class JobBoardRefreshClock {
  private elapsed = 0;

  /**
   * Call every frame the shift clock runs. True on every frame a new board is due; the refresh itself,
   * which leaves the board unfinished, starts the clock over. `held` (an escort or a shakedown) puts it off.
   */
  step(dt: number, { finished, held }: { finished: boolean; held: boolean }): boolean {
    if (!finished) {
      this.reset();
      return false;
    }
    this.elapsed += dt;
    return !held && this.elapsed >= JOB_BOARD_REFRESH_SECONDS;
  }

  reset(): void {
    this.elapsed = 0;
  }
}
