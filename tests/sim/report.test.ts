import { describe, it, expect } from 'vitest';
import { selectEmployeeTitle, buildShiftReport } from '../../src/sim/report';
import { createInitialState } from '../../src/sim/engine';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import type { PlayerShiftStats } from '../../src/sim/types';

function makeStats(overrides: Partial<PlayerShiftStats> = {}): PlayerShiftStats {
  return {
    ticketsEarned: 0,
    snakePlays: 0,
    brickBreakerPlays: 0,
    snakeTickets: 0,
    brickBreakerTickets: 0,
    blackjackHandsPlayed: 0,
    blackjackNetCents: 0,
    freePlaysTriggered: 0,
    refundsTriggered: 0,
    cashSpentCents: 0,
    ...overrides,
  };
}

describe('selectEmployeeTitle deterministic priority', () => {
  it('1. selects High Roller when blackjackNetCents >= 1000 over all lower rules', () => {
    const stats = makeStats({
      blackjackNetCents: 1000,
      snakeTickets: 1000,
      ticketsEarned: 1000,
    });
    expect(selectEmployeeTitle(stats, 500, 1000, 500)).toBe('High Roller');
  });

  it('2. selects Problem Gambler when blackjackNetCents <= -500', () => {
    const stats = makeStats({
      blackjackNetCents: -500,
      snakeTickets: 800,
      ticketsEarned: 800,
    });
    expect(selectEmployeeTitle(stats, 500, 800, 500)).toBe('Problem Gambler');
  });

  it('3. selects Snake Charmer when snakeTickets / ticketsEarned >= 0.75', () => {
    const stats = makeStats({
      snakeTickets: 375,
      brickBreakerTickets: 125,
      ticketsEarned: 500,
    });
    expect(selectEmployeeTitle(stats, 500, 500, 400)).toBe('Snake Charmer');
  });

  it('4. selects Wall Breaker when brickBreakerTickets / ticketsEarned >= 0.75', () => {
    const stats = makeStats({
      snakeTickets: 100,
      brickBreakerTickets: 400,
      ticketsEarned: 500,
    });
    expect(selectEmployeeTitle(stats, 500, 500, 400)).toBe('Wall Breaker');
  });

  it('5. selects Overachiever when ticketsEarned >= quota * 1.5', () => {
    const stats = makeStats({
      snakeTickets: 400,
      brickBreakerTickets: 350,
      ticketsEarned: 750,
    });
    expect(selectEmployeeTitle(stats, 500, 750, 400)).toBe('Overachiever');
  });

  it('6. selects Bare Minimum when ticketsEarned is within [quota, quota * 1.05]', () => {
    const stats = makeStats({
      snakeTickets: 260,
      brickBreakerTickets: 265,
      ticketsEarned: 525,
    });
    expect(selectEmployeeTitle(stats, 500, 525, 400)).toBe('Bare Minimum');
  });

  it('7. selects Clock Watcher when timeRemainingSeconds > 360', () => {
    const stats = makeStats({
      snakeTickets: 300,
      brickBreakerTickets: 300,
      ticketsEarned: 600,
    });
    expect(selectEmployeeTitle(stats, 500, 600, 361)).toBe('Clock Watcher');
  });

  it('8. falls back to Adequate Cog when no higher rule matches', () => {
    const stats = makeStats({
      snakeTickets: 300,
      brickBreakerTickets: 300,
      ticketsEarned: 600,
    });
    expect(selectEmployeeTitle(stats, 500, 600, 360)).toBe('Adequate Cog');
  });
});

describe('buildShiftReport', () => {
  it('populates all ShiftReport fields from state and player stats', () => {
    const state = createInitialState();
    state.tickets = 620;
    state.timeRemainingSeconds = 400;
    state.players[LOCAL_PLAYER_ID].shiftStats = makeStats({
      ticketsEarned: 620,
      snakePlays: 3,
      brickBreakerPlays: 2,
      snakeTickets: 320,
      brickBreakerTickets: 300,
      blackjackNetCents: 200,
      freePlaysTriggered: 1,
      refundsTriggered: 1,
    });

    const report = buildShiftReport(state, LOCAL_PLAYER_ID, true, 250, 120);
    expect(report.shift).toBe(1);
    expect(report.quota).toBe(500);
    expect(report.quotaMet).toBe(true);
    expect(report.ticketsBeforeDeduction).toBe(620);
    expect(report.excessTicketsBanked).toBe(120);
    expect(report.cashCarriedOverCents).toBe(250);
    expect(report.timeRemainingSeconds).toBe(400);
    expect(report.ticketsEarned).toBe(620);
    expect(report.snakePlays).toBe(3);
    expect(report.brickBreakerPlays).toBe(2);
    expect(report.snakeTickets).toBe(320);
    expect(report.brickBreakerTickets).toBe(300);
    expect(report.blackjackNetCents).toBe(200);
    expect(report.freePlaysTriggered).toBe(1);
    expect(report.refundsTriggered).toBe(1);
    expect(report.title).toBe('Clock Watcher');
    expect(report.remark.length).toBeGreaterThan(0);
  });
});
