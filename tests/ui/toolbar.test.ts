import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { buildToolbarView, describeHeld, heldItemHint, hudHint } from '../../src/ui/toolbarModel';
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

    state.jobs.list = [{ id: 'job_0', type: 'collect_glasses', target: 0, status: 'open', progress: 2 }];
    expect(view(state).held).toBe('Glasses 2/3');
  });

  it('the toolbar shows a held tool by name only', () => {
    const key = withTool(shiftState(), LOCAL_PLAYER_ID, 'cabinetKey');
    expect(view(key).held).toBe('Cabinet Key');
    const pulled = dispatch(key, { type: 'CABINET_TAMPER', playerId: LOCAL_PLAYER_ID, slotIndex: 5, tamper: 'pull' });
    expect(view(pulled).held).toBe('Cabinet Key');
    expect(describeHeld({ kind: 'tool', tool: 'skimmer' })).toBe('Skimmer');
  });

  it('honours the cash override during casino reveals', () => {
    expect(view(shiftState(), 900).cash).toBe('$9.00');
    expect(view(shiftState(), 0).cash).toBe('$0.00');
  });

  it('shows fakes apart from the tickets, only when some are carried', () => {
    const state = shiftState();
    const { pockets, locker } = state.players[LOCAL_PLAYER_ID];
    locker.counterfeits = 400;
    expect(view(state).fakes).toBeUndefined();
    pockets.counterfeits = 500;
    expect(view(state)).toMatchObject({ tickets: '340 / 500', quotaMet: false, fakes: '500' });
    pockets.counterfeits = 1500;
    expect(view(state).fakes).toBe((1500).toLocaleString());
  });

  it('marks the quota as met', () => {
    const state = shiftState();
    state.tickets = 1500;
    state.quota = 1500;
    expect(view(state)).toMatchObject({ tickets: '1,500 / 1,500', quotaMet: true });
  });
});

describe('heldItemHint', () => {
  it('heldItemHint reads the glasses count and nothing for tools', () => {
    const glasses = (count: number) => heldItemHint({ kind: 'glasses', jobId: 'job_0', count });
    expect(glasses(1)).toBe('Bring all 3 glasses to the bartender (1/3)');
    expect(glasses(3)).toBe('Bring all 3 glasses to the bartender (3/3)');
    expect(heldItemHint({ kind: 'tool', tool: 'mop' })).toBeNull();
    expect(heldItemHint(null)).toBeNull();
  });

  it('names the deed and where to take it', () => {
    const base = shiftState();
    const state: GameState = { ...base, heist: { ...base.heist, deed: 'hands' } };
    expect(view(state).held).toBe('The Deed');
    expect(heldItemHint({ kind: 'deed' })).toBe('Carry the deed out of the front entrance');
  });

  it('the HUD leaves the deed to its objective, and the restroom hint does not take the place', () => {
    const change = 'Press [C] to change disguise';
    expect(hudHint({ kind: 'deed' }, null)).toBeNull();
    expect(hudHint({ kind: 'deed' }, change)).toBeNull();
    // Everything else is as before: a job item's hint first, then the restroom's.
    expect(hudHint({ kind: 'soap', jobId: 'job_0' }, change)).toBe('Bring the refill to the empty soap dispenser');
    expect(hudHint({ kind: 'tool', tool: 'mop' }, change)).toBe(change);
    expect(hudHint(null, change)).toBe(change);
    expect(hudHint(null, null)).toBeNull();
  });

  it('names each job item and where it goes', () => {
    const items = [
      ['trash', 'Trash Bag', 'Take the trash bag to the garbage disposal in the maintenance room'],
      ['crate', 'Drinks Crate', 'Bring the crate to the SOLD OUT Fizz-O-Matic'],
      ['soap', 'Soap Refill', 'Bring the refill to the empty soap dispenser'],
      ['bottle_crate', 'Bottle Crate', 'Bring the bottle crate to the bartender in the Token Tap'],
      ['ticket_roll', 'Ticket Roll', 'Load the ticket roll at the marked cabinet'],
    ] as const;
    for (const [kind, name, hint] of items) {
      expect(describeHeld({ kind, jobId: 'job_0' })).toBe(name);
      expect(heldItemHint({ kind, jobId: 'job_0' })).toBe(hint);
    }
    for (const delivered of [0, 1]) {
      const box = { kind: 'prize_box', jobId: 'job_0', delivered } as const;
      expect(describeHeld(box)).toBe('Prize Box');
      expect(heldItemHint(box)).toBe(`Take the prize box to the Prize Counter (${delivered}/2)`);
    }
  });
});
