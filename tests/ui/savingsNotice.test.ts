import { describe, expect, it } from 'vitest';
import { savingsNotice } from '../../src/savingsNotice';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { savingsReminder } from '../../src/sim/savings';
import type { GameState } from '../../src/sim/types';
import { withCash } from '../sim/testHelpers';

function shift(cashCents: number, timeRemainingSeconds: number): GameState {
  return { ...withCash(createInitialState(() => 0.5), cashCents), phase: 'shift', timeRemainingSeconds };
}

/** Runs the shift clock in frames of `dt`, as the game loop does, and collects every notice. */
function run(state: GameState, dt: number, frames: number) {
  const notices: string[] = [];
  for (let i = 0; i < frames; i++) {
    const before = state.timeRemainingSeconds;
    state = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: dt });
    const notice = savingsNotice(before, state, P);
    if (notice) notices.push(notice);
  }
  return { state, notices };
}

describe('savingsNotice', () => {
  const start = shift(850, 91);
  const text = savingsReminder(start, P)!;

  it('comes once, as the clock reaches 90 seconds', () => {
    expect(run(start, 0.25, 3).notices).toEqual([]);
    // The fourth frame lands on 90 exactly.
    expect(run(start, 0.25, 4).notices).toEqual([text]);
    expect(run(start, 0.25, 200).notices).toEqual([text]);
  });

  it('survives a long frame that jumps past 90', () => {
    expect(run(shift(850, 120), 45, 2).notices).toEqual([text]);
  });

  it('stays quiet if nothing would be cut then, and does not come back later in the shift', () => {
    const richer = (s: GameState) => withCash(s, 5000);
    const { state, notices } = run(shift(0, 90.1), 0.25, 1);
    expect(notices).toEqual([]);
    expect(run(richer(state), 0.25, 100).notices).toEqual([]);
  });

  it('says nothing when the same frame ends the shift', () => {
    const { state, notices } = run(shift(850, 95), 100, 1);
    expect(state.phase).not.toBe('shift');
    expect(notices).toEqual([]);
  });

  it('comes again in a new shift', () => {
    const { state } = run(start, 1, 10);
    const restarted = dispatch(state, { type: 'START_RUN' });
    const again = { ...withCash(restarted, 850), phase: 'shift' as const };
    expect(run(again, 1, again.timeRemainingSeconds - 60).notices).toEqual([text]);
  });
});
