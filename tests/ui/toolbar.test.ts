import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { buildToolbarView } from '../../src/ui/toolbarModel';
import { withTool } from '../sim/testHelpers';

function shiftState(): GameState {
  const state = createInitialState(() => 0.5);
  state.phase = 'shift';
  state.players[LOCAL_PLAYER_ID].cashCents = 1250;
  state.tickets = 340;
  state.quota = 500;
  return state;
}

const view = (state: GameState, override?: number) => buildToolbarView(state, LOCAL_PLAYER_ID, override);

describe('buildToolbarView', () => {
  it('shows cash, tickets against quota, and the held item', () => {
    const state = shiftState();
    expect(view(state)).toEqual({ cash: '$12.50', tickets: '340 / 500', quotaMet: false, held: null });

    expect(view(withTool(state, LOCAL_PLAYER_ID, 'mop')).held).toBe('Mop');

    const carrying = withTool(state, LOCAL_PLAYER_ID, 'cabinetKey');
    carrying.players[LOCAL_PLAYER_ID].staff.jobCashCents = 200;
    expect(view(carrying).held).toBe('Cabinet Key + $2.00 coins');

    state.jobs.list = [{ id: 'job_0', type: 'collect_glasses', target: 0, status: 'open', progress: 2 }];
    expect(view(state).held).toBe('Glasses 2/3');
  });

  it('honours the cash override during casino reveals', () => {
    expect(view(shiftState(), 900).cash).toBe('$9.00');
    expect(view(shiftState(), 0).cash).toBe('$0.00');
  });

  it('marks the quota as met', () => {
    const state = shiftState();
    state.tickets = 1500;
    state.quota = 1500;
    expect(view(state)).toMatchObject({ tickets: '1,500 / 1,500', quotaMet: true });
  });
});
