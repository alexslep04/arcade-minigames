import { describe, expect, it, vi } from 'vitest';
import { guardSightRange, pickpocketWitnessed, pocketZoneScale, witnessRanges } from '../../src/outageRules';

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
});
