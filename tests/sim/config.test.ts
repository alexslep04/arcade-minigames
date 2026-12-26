import { describe, it, expect } from 'vitest';
import {
  SHIFT_DURATION_SECONDS,
  getShiftSchedule,
  UPGRADES,
  EVENTS,
  EVENT_CONFLICTS,
  MACHINES,
  ALL_MACHINE_IDS,
  CABINETS_PER_MACHINE,
  EXTRA_CABINET_SLOTS,
  TOTAL_ARCADE_CABINET_SLOTS,
  MACHINE_SCORE_PROFILES,
  NEON_DRIFT_CONFIG,
  SKEE_ROLL_CONFIG,
  WIRE_RUNNER_CONFIG,
  BRICK_BREAKER_CONFIG,
  SPACE_SHOOTER_CONFIG,
  WHACK_A_MOLE_CONFIG,
  STACK_ATTACK_CONFIG,
  LASER_DODGE_CONFIG,
  PONG_BLITZ_CONFIG,
  ROULETTE_CONFIG,
  SLOTS_CONFIG,
  BACCARAT_CONFIG,
  HIGH_LOW_DICE_CONFIG,
  MANAGER_QUIPS,
  HR_MERIT_RAISE_REMARKS,
  DRINKS,
  LIQUID_LUCK_TICKET_MULTIPLIER,
  LIQUID_LUCK_PLAYS,
  LOAN_SHARK_CONFIG,
} from '../../src/sim/config';
import { NEON_DRIFT_TRACK } from '../../src/minigames/neonDrift';

describe('sim config', () => {
  it('sets shift duration to 12 minutes (720s)', () => {
    expect(SHIFT_DURATION_SECONDS).toBe(720);
  });

  it('matches V2C steeper quota and budget table for shifts 1-10', () => {
    expect(getShiftSchedule(1)).toEqual({ baseBudgetCents: 1000, quota: 500 });
    expect(getShiftSchedule(2)).toEqual({ baseBudgetCents: 1000, quota: 750 });
    expect(getShiftSchedule(3)).toEqual({ baseBudgetCents: 1100, quota: 1150 });
    expect(getShiftSchedule(4)).toEqual({ baseBudgetCents: 1100, quota: 1700 });
    expect(getShiftSchedule(5)).toEqual({ baseBudgetCents: 1200, quota: 2450 });
    expect(getShiftSchedule(6)).toEqual({ baseBudgetCents: 1200, quota: 3500 });
    expect(getShiftSchedule(7)).toEqual({ baseBudgetCents: 1300, quota: 5000 });
    expect(getShiftSchedule(8)).toEqual({ baseBudgetCents: 1300, quota: 7000 });
    expect(getShiftSchedule(9)).toEqual({ baseBudgetCents: 1400, quota: 9800 });
    expect(getShiftSchedule(10)).toEqual({ baseBudgetCents: 1500, quota: 13500 });
  });

  it('scales shifts 11+ by +$1.00 every even shift and 1.38x quota rounded to nearest 50', () => {
    expect(getShiftSchedule(11)).toEqual({ baseBudgetCents: 1500, quota: 18650 });
    expect(getShiftSchedule(12)).toEqual({ baseBudgetCents: 1600, quota: 25750 });
  });

  it('restores pre-halving budgets', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => getShiftSchedule(s).baseBudgetCents))
      .toEqual([1000, 1000, 1100, 1100, 1200, 1200, 1300, 1300, 1400, 1500]);
    expect(getShiftSchedule(11).baseBudgetCents).toBe(1500);
    expect(getShiftSchedule(12).baseBudgetCents).toBe(1600);
  });

  it('defines V2C steeper upgrade cost curves verbatim', () => {
    expect(Object.keys(UPGRADES)).toHaveLength(7);
    expect(UPGRADES.sticky_fingers.costs).toEqual([600, 1600]);
    expect(UPGRADES.ticket_printer.costs).toEqual([500, 1200, 2600, 5500, 11000]);
    expect(UPGRADES.deep_pockets.costs).toEqual([450, 1100, 2400, 5000, 10000]);
    expect(UPGRADES.loyalty_card.costs).toEqual([600, 1600, 4000]);
    expect(UPGRADES.piggy_bank.costs).toEqual([700, 1800]);
    expect(UPGRADES.spare_change.costs).toEqual([450, 1200, 3000]);
    expect(UPGRADES.double_trouble.costs).toEqual([800, 2200]);
  });

  it('defines Cash-only Bar drinks and Loan Shark configs', () => {
    expect(Object.keys(DRINKS)).toEqual([
      'espresso',
      'liquid_luck',
      'double_shot',
      'cold_brew',
      'lounge_lizard',
      'high_roller',
      'tap_water',
    ]);
    expect(
      ([DRINKS.double_shot, DRINKS.cold_brew, DRINKS.lounge_lizard, DRINKS.high_roller]).map(
        (drink) => [drink.name, drink.costCents, drink.limitPerShift],
      ),
    ).toEqual([
      ['Double Shot', 250, 1],
      ['Cold Brew', 150, 1],
      ['Lounge Lizard', 200, 1],
      ['High Roller', 400, 1],
    ]);
    expect(DRINKS.espresso.costCents).toBe(200);
    expect(DRINKS.espresso.limitPerShift).toBe(1);
    expect(DRINKS.liquid_luck.costCents).toBe(300);
    expect(DRINKS.liquid_luck.limitPerShift).toBe(1);
    expect(DRINKS.tap_water.costCents).toBe(0);
    expect(DRINKS.tap_water.limitPerShift).toBeNull();
    expect(LIQUID_LUCK_TICKET_MULTIPLIER).toBe(1.25);
    expect(LIQUID_LUCK_PLAYS).toBe(3);

    expect(LOAN_SHARK_CONFIG).toEqual({
      loanPresetsCents: [500, 1000, 1500],
      initialDebtMultiplier: 2,
      overdueInterestRate: 0.5,
      garnishAfterOverdueShifts: 2,
      garnishBudgetRate: 0.5,
    });
  });

  it('defines all 24 skill-based arcade machines at $1.00, 2 cabinets each and no extras (48 slots)', () => {
    expect(ALL_MACHINE_IDS).toHaveLength(24);
    expect(CABINETS_PER_MACHINE).toBe(2);
    expect(EXTRA_CABINET_SLOTS).toBe(0);
    expect(TOTAL_ARCADE_CABINET_SLOTS).toBe(48);
    expect(ALL_MACHINE_IDS).toEqual([
      'snake',
      'brick_breaker',
      'space_shooter',
      'whack_a_mole',
      'stack_attack',
      'laser_dodge',
      'pong_blitz',
      'asteroids',
      'flappy_neon',
      'pac_maze',
      'crossy_lane',
      'missile_command',
      'reaction_rush',
      'dino_runner',
      'memory_matrix',
      'target_gallery',
      'rhythm_beat',
      'pinball_blitz',
      'air_hockey',
      'centipede_zap',
      'skee_roll',
      'hoop_shot',
      'neon_drift',
      'wire_runner',
    ]);
    expect(MACHINES.pinball_blitz.name).toBe('Neon Pinball');
    expect(MACHINES.air_hockey.name).toBe('Neon Air Hockey');
    expect(MACHINES.centipede_zap.name).toBe('Centipede Zap');
    expect(MACHINES.skee_roll.name).toBe('Skee-Roll');
    expect(MACHINES.hoop_shot.name).toBe('Hoop Shot');
    expect(MACHINES.neon_drift.name).toBe('Neon Drift');
    expect(MACHINES.wire_runner.name).toBe('Wire Runner');
    expect(Object.keys(MACHINES)).toEqual([...ALL_MACHINE_IDS]);
    for (const id of ALL_MACHINE_IDS) {
      expect(MACHINES[id].id).toBe(id);
      expect(MACHINES[id].baseCostCents).toBe(100);
      expect(MACHINES[id].name.length).toBeGreaterThan(0);
      expect(MACHINES[id].description.length).toBeGreaterThan(0);
    }
    expect(BRICK_BREAKER_CONFIG.lives).toBe(1);
  });

  it('the score profiles that differ from the usual one', () => {
    expect(MACHINE_SCORE_PROFILES.skee_roll).toEqual({ houseRecord: 400, skilledRun: 700, maxRun: 900 });
    expect(MACHINE_SCORE_PROFILES.neon_drift).toEqual({ houseRecord: 330, skilledRun: 590, maxRun: 708 });
    expect(MACHINE_SCORE_PROFILES.hoop_shot).toEqual({ houseRecord: 600, skilledRun: 1200 });
    expect(MACHINE_SCORE_PROFILES.brick_breaker).toEqual({ houseRecord: 180, skilledRun: 360 });
    expect(MACHINE_SCORE_PROFILES.wire_runner).toEqual({ houseRecord: 60, skilledRun: 120, maxRun: 150 });
    expect(MACHINE_SCORE_PROFILES.rhythm_beat).toEqual({ houseRecord: 60, skilledRun: 120, maxRun: 132 });
    const ownProfile = ['skee_roll', 'neon_drift', 'hoop_shot', 'brick_breaker', 'wire_runner', 'rhythm_beat'];
    for (const id of ALL_MACHINE_IDS) {
      if (ownProfile.includes(id)) continue;
      expect(MACHINE_SCORE_PROFILES[id], id).toEqual({ houseRecord: 60, skilledRun: 120 });
    }
  });

  it('a perfect run is the most each capped game can pay', () => {
    expect(MACHINE_SCORE_PROFILES.skee_roll.maxRun).toBe(9 * 100);
    expect(MACHINE_SCORE_PROFILES.neon_drift.maxRun).toBe(3 * (8 * 15 + 100 + 8 * 2));
    const { balls, pocketScore } = SKEE_ROLL_CONFIG;
    expect(MACHINE_SCORE_PROFILES.skee_roll.maxRun).toBe(balls * pocketScore);
    const { laps, ticketsPerRing, ticketsPerLap, ticketsPerCleanDrift } = NEON_DRIFT_CONFIG;
    expect(MACHINE_SCORE_PROFILES.neon_drift.maxRun)
      .toBe(laps * (ticketsPerLap + NEON_DRIFT_TRACK.length * (ticketsPerRing + ticketsPerCleanDrift)));
    const { ticketsPerLevel, maxLevels } = WIRE_RUNNER_CONFIG;
    expect(MACHINE_SCORE_PROFILES.wire_runner.maxRun).toBe(ticketsPerLevel * maxLevels);
  });

  it('defines Baccarat and High-Low Dice betting configs', () => {
    expect(BACCARAT_CONFIG).toEqual({
      minBetCents: 100,
      betPresetsCents: [100, 200, 500],
    });
    expect(HIGH_LOW_DICE_CONFIG).toEqual({
      minBetCents: 50,
      betPresetsCents: [50, 100, 200, 500],
    });
  });

  it('defines configs for the 5 new arcade machines and Roulette/Slots', () => {
    expect(SPACE_SHOOTER_CONFIG).toEqual({
      ticketsPerAlien: 8,
      waveClearBonus: 45,
    });
    expect(WHACK_A_MOLE_CONFIG).toEqual({
      durationSeconds: 30,
      ticketsPerMole: 8,
      streakBonusStep: 1,
      maxTicketsPerStrike: 15,
    });
    expect(STACK_ATTACK_CONFIG).toEqual({
      baseTicketsPerFloor: 4,
      floorIncrement: 2,
      perfectBonus: 6,
    });
    expect(LASER_DODGE_CONFIG).toEqual({
      ticketsPerOrb: 20,
      ticketsPerSecond: 3,
    });
    expect(PONG_BLITZ_CONFIG).toEqual({
      ticketsPerReturn: 18,
      scorePointBonus: 60,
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
