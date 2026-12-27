import { savingsReminder } from './sim/savings';
import type { GameState, PlayerId } from './sim/types';

/** Shift time left when the player is told what the end of the shift would cut. */
export const SAVINGS_NOTICE_SECONDS = 90;

/**
 * Call after every tick of the shift clock, with the time left before it. The text to show on the one
 * tick that reaches 90 seconds, however long it is, if the run or anything carried would be lost then;
 * otherwise null. The clock only runs down within a shift, so there is no second time and nothing to reset.
 */
export function savingsNotice(secondsBefore: number, state: GameState, playerId: PlayerId): string | null {
  const reached = secondsBefore > SAVINGS_NOTICE_SECONDS && state.timeRemainingSeconds <= SAVINGS_NOTICE_SECONDS;
  return reached && state.phase === 'shift' ? savingsReminder(state, playerId) : null;
}
