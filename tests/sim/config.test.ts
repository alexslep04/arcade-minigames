import { describe, it, expect } from 'vitest';
import {
  SHIFT_DURATION_SECONDS,
  getShiftSchedule,
  UPGRADES,
  EVENTS,
  MACHINES,
} from '../../src/sim/config';

describe('sim config', () => {
  it('sets shift duration to 12 minutes (720s)', () => {
    expect(SHIFT_DURATION_SECONDS).toBe(720);
  });

  it('matches spec quota and budget table for shifts 1-10', () => {
    expect(getShiftSchedule(1)).toEqual({ baseBudgetCents: 1000, quota: 500 });
    expect(getShiftSchedule(2)).toEqual({ baseBudgetCents: 1000, quota: 650 });
    expect(getShiftSchedule(5)).toEqual({ baseBudgetCents: 1200, quota: 1500 });
    expect(getShiftSchedule(10)).toEqual({ baseBudgetCents: 1500, quota: 5000 });
  });

  it('scales shifts 11+ by +$1 every 2 shifts and 1.28x quota rounded to nearest 50', () => {
    expect(getShiftSchedule(11)).toEqual({ baseBudgetCents: 1500, quota: 6400 });
    expect(getShiftSchedule(12)).toEqual({ baseBudgetCents: 1600, quota: 8200 });
  });

  it('defines 2 arcade machines, 6 team-wide upgrades with caps, and 3 events', () => {
    expect(Object.keys(MACHINES)).toEqual(['snake', 'brick_breaker']);
    expect(Object.keys(UPGRADES)).toHaveLength(6);
    expect(UPGRADES.ticket_printer.costs).toEqual([250, 400, 600, 850, 1200]);
    expect(UPGRADES.deep_pockets.costs).toEqual([200, 350, 550, 800, 1100]);
    expect(UPGRADES.loyalty_card.costs).toEqual([200, 450, 800]);
    expect(UPGRADES.piggy_bank.costs).toEqual([250, 500]);
    expect(UPGRADES.spare_change.costs).toEqual([150, 350, 650]);
    expect(UPGRADES.double_trouble.costs).toEqual([350, 700]);
    expect(Object.keys(EVENTS)).toEqual(['happy_hour', 'inflation', 'high_stakes']);
  });
});
