import { describe, it, expect } from 'vitest';
import { selectEmployeeTitle, buildShiftReport, carriedOverTickets } from '../../src/sim/report';
import { NO_CONTRABAND } from '../../src/sim/contraband';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { restorePowerJob } from '../../src/sim/jobs';
import { ALL_MACHINE_IDS, LOCAL_PLAYER_ID, SHIFT_DURATION_SECONDS } from '../../src/sim/config';
import type { MachineId, PlayerShiftStats } from '../../src/sim/types';

function emptyMachines(
  overrides: Partial<Record<MachineId, number>> = {},
): Record<MachineId, number> {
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
    ...overrides,
  };
}

function makeStats(overrides: Partial<PlayerShiftStats> = {}): PlayerShiftStats {
  return {
    ticketsEarned: 0,
    machinePlays: emptyMachines(),
    machineTickets: emptyMachines(),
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
    ...overrides,
  };
}

describe('selectEmployeeTitle deterministic priority', () => {
  it('1. selects High Roller when casinoNetCents >= 1000 over all lower rules', () => {
    const stats = makeStats({
      blackjackNetCents: 600,
      rouletteNetCents: 400,
      casinoNetCents: 1000,
      machineTickets: emptyMachines({ snake: 1000 }),
      ticketsEarned: 1000,
    });
    expect(selectEmployeeTitle(stats, 500, 1000, 500)).toBe('High Roller');
  });

  it('2. selects Problem Gambler when casinoNetCents <= -500', () => {
    const stats = makeStats({
      slotsNetCents: -500,
      casinoNetCents: -500,
      machineTickets: emptyMachines({ snake: 800 }),
      ticketsEarned: 800,
    });
    expect(selectEmployeeTitle(stats, 500, 800, 500)).toBe('Problem Gambler');
  });

  it('3. selects Snake Charmer when snake tickets / ticketsEarned >= 0.75', () => {
    const stats = makeStats({
      machineTickets: emptyMachines({ snake: 375, brick_breaker: 125 }),
      ticketsEarned: 500,
    });
    expect(selectEmployeeTitle(stats, 500, 500, 400)).toBe('Snake Charmer');
  });

  it('4. selects Wall Breaker when brick_breaker tickets / ticketsEarned >= 0.75', () => {
    const stats = makeStats({
      machineTickets: emptyMachines({ snake: 100, brick_breaker: 400 }),
      ticketsEarned: 500,
    });
    expect(selectEmployeeTitle(stats, 500, 500, 400)).toBe('Wall Breaker');
  });

  it('5. selects specialist titles for the 5 new V2A machines and 3 V2C-2 revision machines when >= 75% tickets', () => {
    const spaceStats = makeStats({
      machineTickets: emptyMachines({ space_shooter: 450, snake: 50 }),
      ticketsEarned: 500,
    });
    expect(selectEmployeeTitle(spaceStats, 500, 500, 300)).not.toBe('Adequate Cog');
    expect(selectEmployeeTitle(spaceStats, 500, 500, 300)).not.toBe('Bare Minimum');

    const pinballStats = makeStats({
      machineTickets: emptyMachines({ pinball_blitz: 400, snake: 100 }),
      ticketsEarned: 500,
    });
    expect(selectEmployeeTitle(pinballStats, 500, 500, 300)).toBe('Pinball Wizard');

    const airHockeyStats = makeStats({
      machineTickets: emptyMachines({ air_hockey: 400, snake: 100 }),
      ticketsEarned: 500,
    });
    expect(selectEmployeeTitle(airHockeyStats, 500, 500, 300)).toBe('Rink Shark');

    const centipedeStats = makeStats({
      machineTickets: emptyMachines({ centipede_zap: 400, snake: 100 }),
      ticketsEarned: 500,
    });
    expect(selectEmployeeTitle(centipedeStats, 500, 500, 300)).toBe('Bug Zapper');
  });

  it('the new games have specialist titles with remarks', () => {
    for (const [id, title, remark] of [
      ['skee_roll', 'Lane Legend', 'Facilities found nine balls in the 100 pocket and one in the ceiling tiles.'],
      ['hoop_shot', 'Free Throw Ace', "Your free-throw form is now the break room's only motivational poster."],
      ['neon_drift', 'Drift King', 'Legal asks that you stop calling the mop cart "your ride".'],
      ['wire_runner', 'Steady Hand', 'Maintenance would like those hands on the wiring closet. Unpaid, naturally.'],
    ] as const) {
      const state = createInitialState(() => 0.5);
      state.players[LOCAL_PLAYER_ID].shiftStats = makeStats({
        machineTickets: emptyMachines({ [id]: 400, snake: 100 }),
        ticketsEarned: 500,
      });
      const report = buildShiftReport(state, LOCAL_PLAYER_ID, true, 0, 0);
      expect(report.title, id).toBe(title);
      expect(report.remark, id).toContain(remark);
    }
  });

  it('6. selects Overachiever when ticketsEarned >= quota * 1.5', () => {
    const stats = makeStats({
      machineTickets: emptyMachines({ snake: 400, brick_breaker: 350 }),
      ticketsEarned: 750,
    });
    expect(selectEmployeeTitle(stats, 500, 750, 400)).toBe('Overachiever');
  });

  it('7. selects Bare Minimum when ticketsEarned is within [quota, quota * 1.05]', () => {
    const stats = makeStats({
      machineTickets: emptyMachines({ snake: 260, brick_breaker: 265 }),
      ticketsEarned: 525,
    });
    expect(selectEmployeeTitle(stats, 500, 525, 400)).toBe('Bare Minimum');
  });

  it('8. selects Clock Watcher when timeRemainingSeconds > SHIFT_DURATION_SECONDS / 2', () => {
    const stats = makeStats({
      machineTickets: emptyMachines({ snake: 300, brick_breaker: 300 }),
      ticketsEarned: 600,
    });
    expect(selectEmployeeTitle(stats, 500, 600, SHIFT_DURATION_SECONDS / 2 + 1)).toBe('Clock Watcher');
  });

  it('9. falls back to Adequate Cog when no higher rule matches', () => {
    const stats = makeStats({
      machineTickets: emptyMachines({ snake: 300, brick_breaker: 300 }),
      ticketsEarned: 600,
    });
    expect(selectEmployeeTitle(stats, 500, 600, SHIFT_DURATION_SECONDS / 2)).toBe('Adequate Cog');
  });
});

describe('carriedOverTickets', () => {
  it.each([
    [0, 0],
    [1, 0],
    [3, 1],
    [151, 75],
    [1000, 500],
    [-5, 0],
  ])('carriedOverTickets floors half and never goes negative: %i -> %i', (excess, carried) => {
    expect(carriedOverTickets(excess)).toBe(carried);
  });
});

describe('buildShiftReport', () => {
  it('populates all 7-machine ShiftReport fields, casino breakdown, and hrNote', () => {
    const state = createInitialState();
    state.tickets = 620;
    state.timeRemainingSeconds = 400;
    state.players[LOCAL_PLAYER_ID].shiftStats = makeStats({
      ticketsEarned: 620,
      machinePlays: emptyMachines({ snake: 3, brick_breaker: 2, space_shooter: 1 }),
      machineTickets: emptyMachines({ snake: 220, brick_breaker: 200, space_shooter: 200 }),
      blackjackNetCents: 200,
      rouletteNetCents: -50,
      slotsNetCents: 100,
      casinoNetCents: 250,
      freePlaysTriggered: 1,
      refundsTriggered: 1,
    });

    const report = buildShiftReport(state, LOCAL_PLAYER_ID, true, 250, 120);
    expect(report.shift).toBe(1);
    expect(report.quota).toBe(500);
    expect(report.quotaMet).toBe(true);
    expect(report.ticketsBeforeDeduction).toBe(620);
    expect(report.excessTickets).toBe(120);
    expect(report.ticketsCarriedOver).toBe(60);
    expect(report.cashCarriedOverCents).toBe(250);
    expect(report.timeRemainingSeconds).toBe(400);
    expect(report.ticketsEarned).toBe(620);
    expect(Object.keys(report.machinePlays)).toEqual([...ALL_MACHINE_IDS]);
    expect(Object.keys(report.machineTickets)).toEqual([...ALL_MACHINE_IDS]);
    expect(report.machinePlays.snake).toBe(3);
    expect(report.machinePlays.brick_breaker).toBe(2);
    expect(report.machinePlays.space_shooter).toBe(1);
    expect(report.machineTickets.snake).toBe(220);
    expect(report.machineTickets.brick_breaker).toBe(200);
    expect(report.machineTickets.space_shooter).toBe(200);
    expect(report.blackjackNetCents).toBe(200);
    expect(report.rouletteNetCents).toBe(-50);
    expect(report.slotsNetCents).toBe(100);
    expect(report.casinoNetCents).toBe(250);
    expect(report.freePlaysTriggered).toBe(1);
    expect(report.refundsTriggered).toBe(1);
    expect(report.title).toBe('Clock Watcher');
    expect(report.remark.length).toBeGreaterThan(0);
    expect(report.hrNote.length).toBeGreaterThan(0);
  });

  it('the HR note names the next quota and never a raise or a budget', () => {
    for (const [shift, quota] of [[1, 750], [2, 1150], [3, 1700], [4, 2450]]) {
      const base = createInitialState();
      const state = { ...base, shift, deed: { ...base.deed, quotaStep: shift } };
      const { hrNote } = buildShiftReport(state, LOCAL_PLAYER_ID, true, 0, 0);
      expect(hrNote, String(shift)).toMatch(new RegExp(`Next shift base quota: ${quota.toLocaleString()} tickets\\.$`));
      expect(hrNote).not.toMatch(/raise|budget/i);
      const fired = buildShiftReport(state, LOCAL_PLAYER_ID, false, 0, 0).hrNote;
      expect(fired).toContain('immediate termination');
      expect(fired).not.toMatch(/raise|budget|quota/i);
    }
  });

  it('reports job counts and the equipment fine, with no coin field', () => {
    const state = createInitialState(() => 0.5);
    state.jobs.list[0].status = 'done';
    const report = buildShiftReport(state, LOCAL_PLAYER_ID, true, 0, 0, 100, ['mop']);
    expect(report.jobsCompleted).toBe(1);
    expect(report.equipmentFineCents).toBe(100);
    expect(report.unreturnedTools).toEqual(['mop']);
    expect(report).not.toHaveProperty('jobCashForfeitedCents');
    const bare = buildShiftReport(state, LOCAL_PLAYER_ID, true, 0, 0);
    expect([bare.equipmentFineCents, bare.unreturnedTools]).toEqual([0, []]);
  });

  it('reports what the locker holds and the carried counterfeits kept, and nothing on a run that ends', () => {
    const state = createInitialState(() => 0.5);
    const me = state.players[LOCAL_PLAYER_ID];
    state.players[LOCAL_PLAYER_ID] = {
      ...me,
      pockets: { ...me.pockets, counterfeits: 301 },
      locker: { ...me.locker, cashCents: 2000, tickets: 900, counterfeits: 400 },
    };
    expect(buildShiftReport(state, LOCAL_PLAYER_ID, true, 0, 0)).toMatchObject({
      lockerCashCents: 2000, lockerTickets: 900, lockerCounterfeits: 400, counterfeitsCarriedOver: 150,
    });
    expect(buildShiftReport(state, LOCAL_PLAYER_ID, false, 0, 0)).toMatchObject({
      lockerCashCents: 0, lockerTickets: 0, lockerCounterfeits: 0, counterfeitsCarriedOver: 0,
    });
  });

  it('counts only the board jobs, whatever the Restore Power job does', () => {
    const state = createInitialState(() => 0.5);
    state.jobs.list[0].status = 'done';
    for (const status of ['open', 'done'] as const) {
      const extra = { ...state, jobs: { ...state.jobs, list: [...state.jobs.list, { ...restorePowerJob(), status }] } };
      const { jobsCompleted } = buildShiftReport(extra, LOCAL_PLAYER_ID, true, 0, 0);
      expect(jobsCompleted, status).toBe(1);
    }
  });

  it('the report counts jobs from every board', () => {
    const state = createInitialState(() => 0.5);
    state.jobs = { ...state.jobs, board: 2, doneOnEarlierBoards: 8 };
    state.jobs.list[0].status = 'done';
    expect(buildShiftReport(state, LOCAL_PLAYER_ID, true, 0, 0).jobsCompleted).toBe(9);
  });

  it('the report names what was taken and the penalty to come', () => {
    const state = createInitialState(() => 0.5);
    const bare = buildShiftReport(state, LOCAL_PLAYER_ID, true, 0, 0);
    expect(bare.contraband).toEqual({ skimmerTaken: false, clippersTaken: false, keysTaken: 0, penaltyNextShift: false });
    expect(NO_CONTRABAND).toEqual(bare.contraband);
    const taken = { skimmerTaken: true, clippersTaken: false, keysTaken: 2, penaltyNextShift: true };
    const report = buildShiftReport(state, LOCAL_PLAYER_ID, true, 0, 0, 0, [], taken);
    expect(report.contraband).toEqual(taken);
    expect(report.contraband).not.toBe(taken);

    // The engine: the Skimmer and two keys on you at clock-out.
    const shift: typeof state = { ...state, phase: 'shift', tickets: state.quota };
    const me = shift.players[LOCAL_PLAYER_ID];
    const loaded = {
      ...shift,
      players: {
        [LOCAL_PLAYER_ID]: {
          ...me,
          staff: { ...me.staff, heldTool: 'skimmer' as const },
          pockets: { ...me.pockets, securityKeys: [{ shift: 1 }, { shift: 0 }] },
        },
      },
    };
    const ended = dispatch(loaded, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(ended.lastReport?.contraband).toEqual(taken);
  });
});
