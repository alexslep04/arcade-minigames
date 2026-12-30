import { describe, expect, it } from 'vitest';
import {
  arcadeExitAction,
  arcadeTimeUpAction,
  cabinetPromptLines,
  PANEL_NO_ACCESS_TOAST,
  panelHoldOutcome,
  workTargetFor,
} from '../../src/cabinetActions';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, JobType, ToolId } from '../../src/sim/types';
import { TapOrHold } from '../../src/stealthFlow';
import { withCash, withTool } from '../sim/testHelpers';

type JobSpec = [JobType, number];

/** A shift with only these jobs, every coin box empty and cabinet 2 broken. */
function shift(specs: JobSpec[] = [], tool: ToolId | null = null): GameState {
  let state = dispatch(withCash(createInitialState(() => 0.5), 1000), { type: 'START_SHIFT', playerId: P });
  state = withTool(state, P, tool);
  return {
    ...state,
    jobs: {
      ...state.jobs,
      list: specs.map(([type, target], i) => ({
        id: `job_${i}`, type, target, status: 'open' as const, progress: 0,
      })),
    },
    cabinets: {
      ...state.cabinets,
      coinBoxCents: state.cabinets.coinBoxCents.map(() => 0),
      broken: state.cabinets.broken.map((_, i) => i === 2),
    },
  };
}

function withCoinBox(state: GameState, slot: number, cents: number): GameState {
  const coinBoxCents = state.cabinets.coinBoxCents.map((c, i) => (i === slot ? cents : c));
  return { ...state, cabinets: { ...state.cabinets, coinBoxCents } };
}

function withOverrideCards(state: GameState, cards: number): GameState {
  const player = state.players[P];
  return {
    ...state,
    players: { ...state.players, [P]: { ...player, staff: { ...player.staff, overrideCards: cards } } },
  };
}

describe('cabinetPromptLines', () => {
  const NO_PANEL = { text: '[Hold E] Open Panel — Needs the Cabinet Key, Toolkit or Skimmer', enabled: false };

  it('cabinet lines with nothing carried', () => {
    expect(cabinetPromptLines(shift(), P, 3)).toEqual([NO_PANEL]);
    expect(cabinetPromptLines(shift([], 'mop'), P, 3)).toEqual([NO_PANEL]);
  });

  it('repair job + toolkit', () => {
    const s = shift([['repair', 2]], 'toolkit');
    expect(cabinetPromptLines(s, P, 2)).toEqual([
      // A broken cabinet opens its panel on a tap.
      { text: '[E] Open Panel', enabled: true },
      { text: '[F] Repair (Job)', enabled: true },
    ]);
  });

  it('in the dark every cabinet opens its panel on a tap, as a broken one does', () => {
    const s = shift([], 'toolkit');
    const dark: GameState = { ...s, power: { ...s.power, outage: true } };
    expect(cabinetPromptLines(s, P, 3)).toEqual([{ text: '[Hold E] Open Panel', enabled: true }]);
    expect(cabinetPromptLines(dark, P, 3)).toEqual([{ text: '[E] Open Panel', enabled: true }]);
  });

  it('repair job + key, no toolkit', () => {
    const s = shift([['repair', 2]], 'cabinetKey');
    expect(cabinetPromptLines(s, P, 2)).toContainEqual(
      { text: '[F] Repair (Job) — Needs the Toolkit', enabled: false },
    );
  });

  it('no F line on a cabinet without a repair job, whatever else shares its number', () => {
    const s = withTool(shift([['clean_spill', 5], ['collect_glasses', 5], ['unjam_claw', 5]]), P, 'cabinetKey');
    expect(cabinetPromptLines(s, P, 5)).toEqual([{ text: '[Hold E] Open Panel', enabled: true }]);
    expect(workTargetFor(s, 'cabinet_5')).toBeNull();
  });

  it('shows the skim line only while holding the Skimmer', () => {
    const s = withCoinBox(shift(), 3, 200);
    for (const tool of ['cabinetKey', 'toolkit'] as const) {
      expect(cabinetPromptLines(withTool(s, P, tool), P, 3), tool).toEqual([
        { text: '[Hold E] Open Panel', enabled: true },
      ]);
    }
    expect(cabinetPromptLines(withOverrideCards(s, 1), P, 3).map((l) => l.text)).toEqual(['[Hold E] Open Panel']);
    expect(cabinetPromptLines(withTool(s, P, 'skimmer'), P, 3)).toEqual([
      { text: '[Hold E] Open Panel', enabled: true },
      { text: '[Hold G] Skim', enabled: true },
    ]);
  });

  it('no skim line on an empty coin box', () => {
    const s = shift([], 'skimmer');
    expect(cabinetPromptLines(s, P, 3)).toEqual([{ text: '[Hold E] Open Panel', enabled: true }]);
  });

  it('orders the lines panel, job, skim', () => {
    const s = withCoinBox(shift([['repair', 2]], 'skimmer'), 2, 200);
    expect(cabinetPromptLines(s, P, 2).map((l) => l.text)).toEqual([
      '[E] Open Panel',
      '[F] Repair (Job) — Needs the Toolkit',
      '[Hold G] Skim',
    ]);
  });

  it('override card only → panel line enabled', () => {
    const s = withOverrideCards(shift(), 1);
    expect(cabinetPromptLines(s, P, 3)).toEqual([{ text: '[Hold E] Open Panel', enabled: true }]);
  });

  it('a cabinet that waits for a ticket roll says where one is, and clears its lines for the roll (V7)', () => {
    const state = shift([['load_ticket_rolls', 3]]);
    expect(cabinetPromptLines(state, P, 3)).toEqual([
      NO_PANEL, { text: 'Load Ticket Roll (Job) — Get one from the basement storage', enabled: false }]);
    expect(cabinetPromptLines(state, P, 4)).toEqual([NO_PANEL]);
    // `E` loads the roll, so no line may offer it the panel.
    const carrying = dispatch(state, { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' });
    expect(cabinetPromptLines(carrying, P, 3)).toEqual([]);
    expect(cabinetPromptLines(carrying, P, 4)).toEqual([NO_PANEL]);
    expect(workTargetFor(carrying, 'cabinet_3')).toBeNull();
    // A broken one takes no roll yet, but he need not fetch another.
    const broken = carrying.cabinets.broken.map((b, slot) => b || slot === 3);
    expect(cabinetPromptLines({ ...carrying, cabinets: { ...carrying.cabinets, broken } }, P, 3).map((l) => l.text))
      .toEqual(['[E] Open Panel — Needs the Cabinet Key, Toolkit or Skimmer']);
  });

  it('is empty for an unknown player', () => {
    expect(cabinetPromptLines(shift(), 'nobody', 3)).toEqual([]);
  });
});

describe('workTargetFor', () => {
  it('workTargetFor: spill → mop, claw jammed → unjam, broken cabinet with job → repair, nothing → null', () => {
    const s = shift([['clean_spill', 4], ['unjam_claw', 1], ['repair', 2]]);
    expect(workTargetFor(s, 'spill_4')).toEqual({ kind: 'mop', spill: 4, jobId: 'job_0' });
    expect(workTargetFor(s, 'claw_machine_1')).toEqual({ kind: 'unjam', claw: 1, jobId: 'job_1' });
    expect(workTargetFor(s, 'cabinet_2')).toEqual({ kind: 'repair', slot: 2, jobId: 'job_2' });
    expect(workTargetFor(s, 'cabinet_3')).toBeNull();
    expect(workTargetFor(s, 'spill_0')).toBeNull();
    expect(workTargetFor(s, 'claw_machine_0')).toBeNull();
    expect(workTargetFor(s, 'manager')).toBeNull();
    expect(workTargetFor(s, null)).toBeNull();
  });

  it('the jukebox → jukebox, a clogged toilet → plunge, and nothing without their jobs', () => {
    const s = shift([['repair_jukebox', 0], ['unclog_toilet', 7]]);
    expect(workTargetFor(s, 'jukebox')).toEqual({ kind: 'jukebox', jobId: 'job_0' });
    expect(workTargetFor(s, 'toilet_7')).toEqual({ kind: 'plunge', toilet: 7, jobId: 'job_1' });
    expect(workTargetFor(s, 'toilet_0')).toBeNull();
    expect(workTargetFor(shift(), 'jukebox')).toBeNull();
    // The E jobs are not F's.
    const items = shift([['take_trash', 0], ['restock_vending', 0], ['refill_soap', 0]]);
    for (const id of ['trash_bin_0', 'vending_0', 'soap_dispenser_0'] as const) expect(workTargetFor(items, id)).toBeNull();
  });

  it('ignores closed jobs', () => {
    const s = shift([['clean_spill', 4]]);
    const done = { ...s, jobs: { ...s.jobs, list: s.jobs.list.map((j) => ({ ...j, status: 'done' as const })) } };
    expect(workTargetFor(done, 'spill_4')).toBeNull();
  });
});

describe('panelHoldOutcome', () => {
  it('opens with the Cabinet Key, Toolkit, Skimmer or a Technician Override Card', () => {
    for (const tool of ['cabinetKey', 'toolkit', 'skimmer'] as const) {
      expect(panelHoldOutcome(shift([], tool).players[P].staff), tool).toBe('open');
    }
    expect(panelHoldOutcome(withOverrideCards(shift(), 1).players[P].staff)).toBe('open');
    expect(panelHoldOutcome(shift([], 'mop').players[P].staff)).toBe('no-access');
  });

  it('hold E without access does not open or play', () => {
    const staff = shift().players[P].staff;
    const press = new TapOrHold();
    press.press('cabinet_3');
    // The hold completes: it is never a tap, so the release does not play...
    expect(press.update(0.6, true, 'cabinet_3')).toBe('hold');
    expect(press.release('cabinet_3')).toBeNull();
    // ...and without the key or a card the panel stays shut and the player is told where the key is.
    expect(panelHoldOutcome(staff)).toBe('no-access');
    expect(PANEL_NO_ACCESS_TOAST).toBe(
      'You need the Cabinet Key, Toolkit, Skimmer or a Technician Override Card.',
    );
  });
});

describe('arcadeExitAction', () => {
  it('arcadeExitAction cancels before the start and records after it', () => {
    const forfeit = { baseTickets: 0, completedNaturally: false };
    const finished = { baseTickets: 42, completedNaturally: true };

    expect(arcadeExitAction(P, 'snake', forfeit, false)).toEqual({ type: 'CANCEL_MACHINE_ENTRY', playerId: P });
    expect(arcadeExitAction(P, 'snake', finished, false)).toEqual({ type: 'CANCEL_MACHINE_ENTRY', playerId: P });

    expect(arcadeExitAction(P, 'snake', forfeit, true)).toEqual({
      type: 'RECORD_ARCADE_RESULT', playerId: P, machineId: 'snake', baseTickets: 0, forfeited: true,
    });
    expect(arcadeExitAction(P, 'air_hockey', finished, true)).toEqual({
      type: 'RECORD_ARCADE_RESULT', playerId: P, machineId: 'air_hockey', baseTickets: 42, forfeited: false,
    });
  });

  it.each(['skee_roll', 'hoop_shot', 'neon_drift', 'wire_runner'] as const)(
    '%s leaves through arcadeExitAction like every game', (machineId) => {
      const forfeit = { baseTickets: 0, completedNaturally: false };
      const finished = { baseTickets: 42, completedNaturally: true };
      expect(arcadeExitAction(P, machineId, forfeit, false)).toEqual({ type: 'CANCEL_MACHINE_ENTRY', playerId: P });

      const before = shift();
      const paid = dispatch(before, { type: 'PAY_MACHINE_ENTRY', playerId: P, machineId });
      expect(paid.players[P].activeMachine?.machineId).toBe(machineId);
      expect(dispatch(paid, arcadeExitAction(P, machineId, forfeit, false))).toEqual(before);

      expect(arcadeExitAction(P, machineId, forfeit, true)).toEqual({
        type: 'RECORD_ARCADE_RESULT', playerId: P, machineId, baseTickets: 0, forfeited: true,
      });
      const paidOut = arcadeExitAction(P, machineId, finished, true);
      expect(paidOut).toEqual({
        type: 'RECORD_ARCADE_RESULT', playerId: P, machineId, baseTickets: 42, forfeited: false,
      });
      expect(dispatch(paid, paidOut).players[P].shiftStats.machineTickets[machineId]).toBeGreaterThan(0);
    },
  );

  it('a pre-start exit leaves the run as it was before the coin went in', () => {
    const before = shift();
    const paid = dispatch(before, { type: 'PAY_MACHINE_ENTRY', playerId: P, machineId: 'snake' });
    expect(paid.players[P].activeMachine).not.toBeNull();
    const left = dispatch(paid, arcadeExitAction(P, 'snake', { baseTickets: 0, completedNaturally: false }, false));
    expect(left).toEqual(before);
  });
});

describe('arcadeTimeUpAction', () => {
  it('cancels a game still on its start screen when the shift runs out', () => {
    const forced = { baseTickets: 0, completedNaturally: false };
    expect(arcadeTimeUpAction(P, 'snake', forced, false)).toEqual({ type: 'CANCEL_MACHINE_ENTRY', playerId: P });

    const before = shift();
    const paid = dispatch(before, { type: 'PAY_MACHINE_ENTRY', playerId: P, machineId: 'snake' });
    expect(dispatch(paid, arcadeTimeUpAction(P, 'snake', forced, false))).toEqual(before);
  });

  it('records a started game as a finished play, never a forfeit', () => {
    for (const completedNaturally of [true, false]) {
      expect(arcadeTimeUpAction(P, 'pac_maze', { baseTickets: 37, completedNaturally }, true)).toEqual({
        type: 'RECORD_ARCADE_RESULT', playerId: P, machineId: 'pac_maze', baseTickets: 37, forfeited: false,
      });
    }
  });
});
