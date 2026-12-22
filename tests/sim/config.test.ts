import { describe, it, expect } from 'vitest';
import {
  SHIFT_DURATION_SECONDS,
  getShiftSchedule,
  UPGRADES,
  EVENTS,
  EVENT_CONFLICTS,
  MACHINES,
  ALL_MACHINE_IDS,
  BRICK_BREAKER_CONFIG,
  SPACE_SHOOTER_CONFIG,
  WHACK_A_MOLE_CONFIG,
  STACK_ATTACK_CONFIG,
  LASER_DODGE_CONFIG,
  PONG_BLITZ_CONFIG,
  ROULETTE_CONFIG,
  SLOTS_CONFIG,
  MANAGER_QUIPS,
  HR_MERIT_RAISE_REMARKS,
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

  it('defines revised aggressive V2A upgrade cost curves verbatim', () => {
    expect(Object.keys(UPGRADES)).toHaveLength(6);
    expect(UPGRADES.ticket_printer.costs).toEqual([350, 700, 1300, 2400, 4200]);
    expect(UPGRADES.deep_pockets.costs).toEqual([300, 650, 1200, 2200, 3800]);
    expect(UPGRADES.loyalty_card.costs).toEqual([350, 850, 1800]);
    expect(UPGRADES.piggy_bank.costs).toEqual([400, 1000]);
    expect(UPGRADES.spare_change.costs).toEqual([250, 650, 1400]);
    expect(UPGRADES.double_trouble.costs).toEqual([500, 1200]);
  });

  it('defines all 7 skill-based arcade machines at $1.00 base cost and leaves Brick Breaker at 3 lives in Task 1', () => {
    expect(ALL_MACHINE_IDS).toEqual([
      'snake',
      'brick_breaker',
      'space_shooter',
      'whack_a_mole',
      'stack_attack',
      'laser_dodge',
      'pong_blitz',
    ]);
    expect(Object.keys(MACHINES)).toEqual([...ALL_MACHINE_IDS]);
    for (const id of ALL_MACHINE_IDS) {
      expect(MACHINES[id].id).toBe(id);
      expect(MACHINES[id].baseCostCents).toBe(100);
      expect(MACHINES[id].name.length).toBeGreaterThan(0);
      expect(MACHINES[id].description.length).toBeGreaterThan(0);
    }
    expect(BRICK_BREAKER_CONFIG.lives).toBe(3);
  });

  it('defines configs for the 5 new arcade machines and Roulette/Slots', () => {
    expect(SPACE_SHOOTER_CONFIG).toEqual({
      ticketsPerAlien: 8,
      waveClearBonus: 45,
    });
    expect(WHACK_A_MOLE_CONFIG).toEqual({
      durationSeconds: 45,
      ticketsPerMole: 10,
      streakBonusStep: 2,
    });
    expect(STACK_ATTACK_CONFIG).toEqual({
      baseTicketsPerFloor: 8,
      floorIncrement: 4,
      perfectBonus: 12,
    });
    expect(LASER_DODGE_CONFIG).toEqual({
      ticketsPerOrb: 20,
      ticketsPerSecond: 3,
    });
    expect(PONG_BLITZ_CONFIG).toEqual({
      ticketsPerReturn: 10,
      scorePointBonus: 35,
    });
    expect(ROULETTE_CONFIG).toEqual({
      minBetCents: 50,
      chipPresetsCents: [50, 100, 200, 500],
    });
    expect(SLOTS_CONFIG).toEqual({
      betPresetsCents: [50, 100, 200],
    });
  });

  it('defines all 8 events with conflict pairs and storyline corporate satire copy', () => {
    expect(Object.keys(EVENTS)).toEqual([
      'happy_hour',
      'inflation',
      'high_stakes',
      'jackpot_night',
      'free_samples',
      'corporate_greed',
      'one_hit_wonder',
      'ticket_flood',
    ]);
    expect(EVENTS.happy_hour.costMultiplier).toBe(0.5);
    expect(EVENTS.inflation.costMultiplier).toBe(1.5);
    expect(EVENTS.high_stakes.costMultiplier).toBe(2);
    expect(EVENTS.high_stakes.ticketMultiplier).toBe(2.5);
    expect(EVENTS.jackpot_night.ticketMultiplier).toBe(2.5);
    expect(EVENTS.corporate_greed.quotaMultiplier).toBe(1.2);
    expect(EVENTS.ticket_flood.ticketMultiplier).toBe(1.5);

    expect(EVENT_CONFLICTS).toEqual([
      ['happy_hour', 'inflation'],
      ['happy_hour', 'high_stakes'],
      ['inflation', 'high_stakes'],
      ['free_samples', 'happy_hour'],
      ['ticket_flood', 'high_stakes'],
    ]);

    expect(MANAGER_QUIPS.clockIn.length).toBeGreaterThan(0);
    expect(MANAGER_QUIPS.quotaNotMet.length).toBeGreaterThan(0);
    expect(MANAGER_QUIPS.clockOutPass.length).toBeGreaterThan(0);
    expect(HR_MERIT_RAISE_REMARKS.length).toBeGreaterThan(0);
  });
});
