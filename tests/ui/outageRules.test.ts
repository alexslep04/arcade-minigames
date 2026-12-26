import { describe, expect, it, vi } from 'vitest';
import {
  HELD_IN_THE_DARK_OBJECTIVE,
  HELD_IN_THE_DARK_TOAST,
  JobPassGrace,
  escortStartPhase,
  guardSightRange,
  pickpocketWitnessed,
  pocketZoneScale,
  witnessRanges,
} from '../../src/outageRules';

describe('outage rules (V4F)', () => {
  it('witnessRanges: 8 and 16 with the power on, 3 and 6 in an outage', () => {
    expect(witnessRanges(false)).toEqual({ bystanderM: 8, guardM: 16 });
    expect(witnessRanges(true)).toEqual({ bystanderM: 3, guardM: 6 });
  });

  it('guardSightRange keeps a smaller asked range and caps at 6 in an outage', () => {
    expect(guardSightRange(false, 8)).toBe(8);
    expect(guardSightRange(true, 8)).toBe(6);
    expect(guardSightRange(true, 4)).toBe(4);
    expect(guardSightRange(true)).toBe(6);
    expect(guardSightRange(false)).toBe(16);
  });

  it('a pickpocket in the dark asks no bystander; security still counts', () => {
    const bystanders = vi.fn(() => true);
    for (const seen of [true, false]) {
      expect(pickpocketWitnessed({ outage: true, bystanders, security: () => seen })).toBe(seen);
    }
    expect(bystanders).not.toHaveBeenCalled();
    for (const [customer, guard] of [[true, false], [false, true], [true, true], [false, false]]) {
      expect(pickpocketWitnessed({ outage: false, bystanders: () => customer, security: () => guard }))
        .toBe(customer || guard);
    }
  });

  it('pocketZoneScale: 2 in an outage, else 1', () => {
    expect([pocketZoneScale(false), pocketZoneScale(true)]).toEqual([1, 2]);
  });

  it('escortStartPhase: held in an outage, walking otherwise', () => {
    expect([escortStartPhase(true), escortStartPhase(false)]).toEqual(['held', 'walking']);
  });

  it('the held objective reads "Held by Security until the power comes back"', () => {
    expect(HELD_IN_THE_DARK_OBJECTIVE).toBe('Held by Security until the power comes back');
    expect(HELD_IN_THE_DARK_TOAST).toBe('Guard: "Nobody moves till the lights come back on."');
  });

  it('a pass lost inside its room lasts until the player leaves it; it never starts outside', () => {
    const room = 'electrical_room';
    const grace = new JobPassGrace();
    expect(grace.step(room, false)).toBe(false);
    expect(grace.step(room, true)).toBe(true);
    for (let i = 0; i < 3; i++) expect(grace.step(room, false)).toBe(true);
    expect(grace.step(null, false)).toBe(false);
    expect(grace.step(room, false)).toBe(false);
    // Held in the corridor only: nothing to stay in there on.
    grace.step(null, false);
    expect(grace.step(room, false)).toBe(false);
    // It is that room's pass.
    grace.step(room, true);
    expect(grace.step('manager_office', false)).toBe(false);
    expect(grace.step(room, false)).toBe(false);
    // A new run.
    grace.step(room, true);
    grace.reset();
    expect(grace.step(room, false)).toBe(false);
  });
});
