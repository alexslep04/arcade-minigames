import type { GameState, PlayerId, PlayerShiftStats, ShiftReport } from './types';

const EMPTY_SHIFT_STATS: PlayerShiftStats = {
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
};

const TITLE_REMARKS: Record<string, string> = {
  'High Roller':
    'HR notes your suspiciously profitable lunch breaks at the Lucky Lounge.',
  'Problem Gambler':
    'Please review Section 4B of the handbook regarding company operating funds.',
  'Snake Charmer':
    'Your dedication to pixelated reptiles has been noted in your permanent file.',
  'Wall Breaker':
    'Management appreciates your enthusiasm for smashing corporate barriers.',
  Overachiever:
    'Exceeding quota sets an unrealistic standard for your coworkers. Keep it up.',
  'Bare Minimum':
    'Technically compliant. Management has no further compliments at this time.',
  'Clock Watcher':
    'You clocked out early. Corporate admires efficiency, begrudgingly.',
  'Adequate Cog':
    'You met expectations without making eye contact. Exemplary.',
};

const FIRED_REMARK =
  'Quota missed. Please leave your visor and remaining dignity at the front counter.';

export function selectEmployeeTitle(
  stats: PlayerShiftStats,
  quota: number,
  ticketsEarned: number,
  timeRemainingSeconds: number,
): string {
  if (stats.blackjackNetCents >= 1000) {
    return 'High Roller';
  }
  if (stats.blackjackNetCents <= -500) {
    return 'Problem Gambler';
  }
  if (ticketsEarned > 0 && stats.snakeTickets / ticketsEarned >= 0.75) {
    return 'Snake Charmer';
  }
  if (ticketsEarned > 0 && stats.brickBreakerTickets / ticketsEarned >= 0.75) {
    return 'Wall Breaker';
  }
  if (ticketsEarned >= quota * 1.5) {
    return 'Overachiever';
  }
  if (ticketsEarned >= quota && ticketsEarned <= quota * 1.05) {
    return 'Bare Minimum';
  }
  if (timeRemainingSeconds > 360) {
    return 'Clock Watcher';
  }
  return 'Adequate Cog';
}

export function buildShiftReport(
  state: GameState,
  playerId: PlayerId,
  passed: boolean,
  cashCarriedOverCents: number,
  excessTickets: number,
): ShiftReport {
  const stats = state.players[playerId]?.shiftStats ?? EMPTY_SHIFT_STATS;
  const title = selectEmployeeTitle(
    stats,
    state.quota,
    stats.ticketsEarned,
    state.timeRemainingSeconds,
  );
  const remark = passed ? (TITLE_REMARKS[title] ?? TITLE_REMARKS['Adequate Cog']) : FIRED_REMARK;

  return {
    shift: state.shift,
    quota: state.quota,
    quotaMet: passed,
    ticketsBeforeDeduction: state.tickets,
    excessTicketsBanked: excessTickets,
    cashCarriedOverCents,
    timeRemainingSeconds: state.timeRemainingSeconds,
    ticketsEarned: stats.ticketsEarned,
    snakePlays: stats.snakePlays,
    brickBreakerPlays: stats.brickBreakerPlays,
    snakeTickets: stats.snakeTickets,
    brickBreakerTickets: stats.brickBreakerTickets,
    blackjackNetCents: stats.blackjackNetCents,
    freePlaysTriggered: stats.freePlaysTriggered,
    refundsTriggered: stats.refundsTriggered,
    title,
    remark,
  };
}
