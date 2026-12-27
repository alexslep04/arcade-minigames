import {
  ALL_MACHINE_IDS,
  getShiftSchedule,
  HR_PRODUCTIVITY_REMARKS,
  SHIFT_DURATION_SECONDS,
  TICKET_CARRYOVER_RATE,
} from './config';
import { type Contraband, NO_CONTRABAND } from './contraband';
import { jobsDoneThisShift } from './jobs';
import type {
  GameState,
  MachineId,
  PlayerId,
  PlayerShiftStats,
  ShiftReport,
  ToolId,
} from './types';

function createEmptyMachineCounts(): Record<MachineId, number> {
  return {
    snake: 0,
    brick_breaker: 0,
    space_shooter: 0,
    whack_a_mole: 0,
    stack_attack: 0,
    laser_dodge: 0,
    pong_blitz: 0,
    asteroids: 0,
    flappy_neon: 0,
    pac_maze: 0,
    crossy_lane: 0,
    missile_command: 0,
    reaction_rush: 0,
    dino_runner: 0,
    memory_matrix: 0,
    target_gallery: 0,
    rhythm_beat: 0,
    pinball_blitz: 0,
    air_hockey: 0,
    centipede_zap: 0,
    skee_roll: 0,
    hoop_shot: 0,
    neon_drift: 0,
    wire_runner: 0,
  };
}

function createEmptyShiftStats(): PlayerShiftStats {
  return {
    ticketsEarned: 0,
    machinePlays: createEmptyMachineCounts(),
    machineTickets: createEmptyMachineCounts(),
    blackjackHandsPlayed: 0,
    blackjackNetCents: 0,
    rouletteSpins: 0,
    rouletteNetCents: 0,
    slotsSpins: 0,
    slotsNetCents: 0,
    casinoNetCents: 0,
    freePlaysTriggered: 0,
    refundsTriggered: 0,
    cashSpentCents: 0,
  };
}

const MACHINE_SPECIALIST_TITLES: Record<MachineId, string> = {
  snake: 'Snake Charmer',
  brick_breaker: 'Wall Breaker',
  space_shooter: 'Star Pilot',
  whack_a_mole: 'Mole Menace',
  stack_attack: 'Tower Architect',
  laser_dodge: 'Laser Ghost',
  pong_blitz: 'Paddle Prodigy',
  asteroids: 'Asteroid Ace',
  flappy_neon: 'Neon Flier',
  pac_maze: 'Maze Muncher',
  crossy_lane: 'Lane Hopper',
  missile_command: 'Sky Defender',
  reaction_rush: 'Quickdraw',
  dino_runner: 'Fossil Sprinter',
  memory_matrix: 'Mind Palace',
  target_gallery: 'Sharpshooter',
  rhythm_beat: 'Beat Master',
  pinball_blitz: 'Pinball Wizard',
  air_hockey: 'Rink Shark',
  centipede_zap: 'Bug Zapper',
  skee_roll: 'Lane Legend',
  hoop_shot: 'Free Throw Ace',
  neon_drift: 'Drift King',
  wire_runner: 'Steady Hand',
};

const TITLE_REMARKS: Record<string, string> = {
  'High Roller':
    'HR notes your suspiciously profitable lunch breaks at the Lucky Lounge.',
  'Problem Gambler':
    'Please review Section 4B of the handbook regarding paychecks and felt tables.',
  'Snake Charmer':
    'Your dedication to pixelated reptiles has been noted in your permanent file.',
  'Wall Breaker':
    'Management appreciates your enthusiasm for smashing corporate barriers.',
  'Star Pilot':
    'Marketing used your Space Shooter high score on three flyers without asking.',
  'Mole Menace':
    'Your aggressive mallet form has been flagged as both alarming and productive.',
  'Tower Architect':
    'You stacked blocks with the cold precision of an unpaid intern chasing a dream.',
  'Laser Ghost':
    'HR is investigating how you dodged both neon lasers and unpaid overtime.',
  'Paddle Prodigy':
    'Endless high-speed rallies are the exact hustle this sinking arcade needs.',
  'Asteroid Ace':
    'You pulverized more space rocks than our facilities team can legally insure.',
  'Neon Flier':
    'Your relentless flapping inspired management to cut elevator maintenance.',
  'Maze Muncher':
    'HR is impressed by your appetite for dots and your avoidance of spectral supervisors.',
  'Lane Hopper':
    'Dodging oncoming traffic on company time shows real entrepreneurial spirit.',
  'Sky Defender':
    'Three miniature bases saved; zero dental coverage added. Outstanding work.',
  Quickdraw:
    'Your reflexes are fast enough to clock in before the breakroom coffee goes cold.',
  'Fossil Sprinter':
    'Running endlessly from extinction is practically our quarterly business model.',
  'Mind Palace':
    'Your flawless recall of blinking squares has earned you a spot on the audit committee.',
  Sharpshooter:
    'Bullseye accuracy. Marketing wants you to aim the next investor presentation.',
  'Beat Master':
    'You hit every synthwave beat while staying strictly within unpaid overtime limits.',
  'Pinball Wizard':
    'Management loves how you keep the silver ball alive without tilting the quarterly numbers.',
  'Rink Shark':
    'Your ruthless air hockey defense has been forwarded to corporate legal for inspiration.',
  'Bug Zapper':
    'Facilities appreciates your dedication to pest control on the neon floor.',
  'Lane Legend':
    'Facilities found nine balls in the 100 pocket and one in the ceiling tiles.',
  'Free Throw Ace':
    "Your free-throw form is now the break room's only motivational poster.",
  'Drift King':
    'Legal asks that you stop calling the mop cart "your ride".',
  'Steady Hand':
    'Maintenance would like those hands on the wiring closet. Unpaid, naturally.',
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
  if (stats.casinoNetCents >= 1000) {
    return 'High Roller';
  }
  if (stats.casinoNetCents <= -500) {
    return 'Problem Gambler';
  }
  if (ticketsEarned > 0) {
    for (const machineId of ALL_MACHINE_IDS) {
      if ((stats.machineTickets[machineId] ?? 0) / ticketsEarned >= 0.75) {
        return MACHINE_SPECIALIST_TITLES[machineId];
      }
    }
  }
  if (ticketsEarned >= quota * 1.5) {
    return 'Overachiever';
  }
  if (ticketsEarned >= quota && ticketsEarned <= quota * 1.05) {
    return 'Bare Minimum';
  }
  if (timeRemainingSeconds > SHIFT_DURATION_SECONDS / 2) {
    return 'Clock Watcher';
  }
  return 'Adequate Cog';
}

function buildHrNote({ shift, deed }: GameState, passed: boolean): string {
  if (!passed) {
    return 'Productivity review cancelled due to immediate termination. Please vacate the lobby.';
  }
  const remark =
    HR_PRODUCTIVITY_REMARKS[
      Math.max(0, shift - 1) % HR_PRODUCTIVITY_REMARKS.length
    ];
  const { quota } = getShiftSchedule(deed.quotaStep + 1);
  return `${remark} Next shift base quota: ${quota.toLocaleString()} tickets.`;
}

export function carriedOverTickets(excessTickets: number): number {
  return Math.floor(Math.max(0, excessTickets) * TICKET_CARRYOVER_RATE);
}

/** Fakes are kept at the same rate as real tickets. */
export function carriedOverCounterfeits(carried: number): number {
  return Math.floor(carried * TICKET_CARRYOVER_RATE);
}

export function buildShiftReport(
  state: GameState,
  playerId: PlayerId,
  passed: boolean,
  cashCarriedOverCents: number,
  excessTickets: number,
  equipmentFineCents = 0,
  unreturnedTools: ToolId[] = [],
  contraband: Readonly<Contraband> = NO_CONTRABAND,
): ShiftReport {
  const player = state.players[playerId];
  const stats = player?.shiftStats ?? createEmptyShiftStats();
  // A run that ends keeps nothing, locker included.
  const kept = passed ? player : undefined;
  const title = selectEmployeeTitle(
    stats,
    state.quota,
    stats.ticketsEarned,
    state.timeRemainingSeconds,
  );
  const remark = passed
    ? (TITLE_REMARKS[title] ?? TITLE_REMARKS['Adequate Cog'])
    : FIRED_REMARK;

  return {
    shift: state.shift,
    quota: state.quota,
    quotaMet: passed,
    ticketsBeforeDeduction: state.tickets,
    excessTickets,
    ticketsCarriedOver: carriedOverTickets(excessTickets),
    cashCarriedOverCents,
    counterfeitsCarriedOver: carriedOverCounterfeits(kept?.pockets.counterfeits ?? 0),
    lockerCashCents: kept?.locker.cashCents ?? 0,
    lockerTickets: kept?.locker.tickets ?? 0,
    lockerCounterfeits: kept?.locker.counterfeits ?? 0,
    timeRemainingSeconds: state.timeRemainingSeconds,
    ticketsEarned: stats.ticketsEarned,
    machinePlays: { ...stats.machinePlays },
    machineTickets: { ...stats.machineTickets },
    casinoNetCents: stats.casinoNetCents,
    blackjackNetCents: stats.blackjackNetCents,
    rouletteNetCents: stats.rouletteNetCents,
    slotsNetCents: stats.slotsNetCents,
    freePlaysTriggered: stats.freePlaysTriggered,
    refundsTriggered: stats.refundsTriggered,
    title,
    remark,
    hrNote: buildHrNote(state, passed),
    jobsCompleted: jobsDoneThisShift(state),
    equipmentFineCents,
    unreturnedTools,
    contraband: { ...contraband },
  };
}
