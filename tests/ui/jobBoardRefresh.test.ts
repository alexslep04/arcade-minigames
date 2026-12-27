import { describe, expect, it } from 'vitest';
import { boardRefreshDue, busyJobTargets, JobBoardRefreshClock, type BusySources } from '../../src/jobBoardRefresh';
import { JOB_BOARD_REFRESH_SECONDS, LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { TOILET_SPOTS } from '../../src/world/jobSpots';
import { ALL_STALL_DOOR_IDS } from '../../src/world/restroomTraffic';

describe('busyJobTargets', () => {
  const NONE: BusySources = {
    customerCabinets: new Set(), playedCabinet: null, openPanel: null, heldPanel: null, escortCabinet: null,
    playedClaw: null, playerStall: null,
  };

  it('nothing in use keeps nothing back', () => {
    expect(busyJobTargets(NONE)).toEqual([]);
  });

  it.each<[string, Partial<BusySources>, ReturnType<typeof busyJobTargets>]>([
    ['customers\' cabinets', { customerCabinets: new Set(['cabinet_3', 'cabinet_40'] as const) },
      [{ type: 'repair', target: 3 }, { type: 'repair', target: 40 }]],
    ['the cabinet being played', { playedCabinet: 'cabinet_5' }, [{ type: 'repair', target: 5 }]],
    ['the cabinet whose panel is open', { openPanel: 'cabinet_6' }, [{ type: 'repair', target: 6 }]],
    ['the cabinet a panel action is held on', { heldPanel: 'cabinet_7' }, [{ type: 'repair', target: 7 }]],
    ['the escort cabinet', { escortCabinet: 'cabinet_8' }, [{ type: 'repair', target: 8 }]],
    ['the claw being played', { playedClaw: 'claw_machine_2' }, [{ type: 'unjam_claw', target: 2 }]],
    ['a West stall', { playerStall: 'stall_door_1' }, [{ type: 'unclog_toilet', target: 1 }]],
    ['a South stall', { playerStall: 'south_stall_door_2' }, [{ type: 'unclog_toilet', target: 7 }]],
  ])('keeps back %s', (_name, sources, targets) => {
    expect(busyJobTargets({ ...NONE, ...sources })).toEqual(targets);
  });

  it('a stall door and its toilet share an index', () => {
    TOILET_SPOTS.forEach(({ restroom, stall }, i) => {
      expect(ALL_STALL_DOOR_IDS[i]).toBe(`${restroom === 'south' ? 'south_' : ''}stall_door_${stall}`);
    });
  });
});

describe('JobBoardRefreshClock', () => {
  const FINISHED = { finished: true, held: false };
  const OPEN = { finished: false, held: false };

  it('a new board is due 2.5 s of shift time after the last one was finished', () => {
    expect(JOB_BOARD_REFRESH_SECONDS).toBe(2.5);
    const clock = new JobBoardRefreshClock();
    expect(clock.step(10, OPEN)).toBe(false);
    expect(clock.step(2, FINISHED)).toBe(false);
    expect(clock.step(0.25, FINISHED)).toBe(false);
    expect(clock.step(0.25, FINISHED)).toBe(true);
    // The refresh leaves the board open; the next finished one waits the full time.
    expect(clock.step(0.1, OPEN)).toBe(false);
    expect(clock.step(2.4, FINISHED)).toBe(false);
    expect(clock.step(0.1, FINISHED)).toBe(true);
  });

  it('an escort or a shakedown puts it off until it is over', () => {
    const clock = new JobBoardRefreshClock();
    expect(clock.step(60, { finished: true, held: true })).toBe(false);
    expect(clock.step(0.01, FINISHED)).toBe(true);
  });

  it('a reset starts it over', () => {
    const clock = new JobBoardRefreshClock();
    clock.step(2.4, FINISHED);
    clock.reset();
    expect(clock.step(2.4, FINISHED)).toBe(false);
  });
});

describe('boardRefreshDue', () => {
  const board = (finished: boolean, shakedownActive = false): GameState => {
    const base = createInitialState(() => 0.5);
    const me = base.players[P];
    return {
      ...base,
      phase: 'shift',
      jobs: { ...base.jobs, list: base.jobs.list.map((job) => ({ ...job, status: finished ? 'done' as const : 'open' as const })) },
      players: { [P]: { ...me, crime: { ...me.crime, shakedownActive } } },
    };
  };
  const due = (clock: JobBoardRefreshClock, dt: number, state: GameState, escorted = false) =>
    boardRefreshDue(clock, dt, state, P, escorted);

  it('asks for a new board once a finished one has been up long enough', () => {
    const clock = new JobBoardRefreshClock();
    expect(due(clock, 60, board(false))).toBe(false);
    expect(due(clock, JOB_BOARD_REFRESH_SECONDS - 0.1, board(true))).toBe(false);
    expect(due(clock, 0.1, board(true))).toBe(true);
    // The new board starts the wait over.
    expect(due(clock, 0.1, board(false))).toBe(false);
    expect(due(clock, 0.1, board(true))).toBe(false);
  });

  it('an escort or a shakedown holds it until it is over', () => {
    const clock = new JobBoardRefreshClock();
    expect(due(clock, 60, board(true), true)).toBe(false);
    expect(due(clock, 60, board(true, true))).toBe(false);
    expect(due(clock, 0.01, board(true))).toBe(true);
  });
});
