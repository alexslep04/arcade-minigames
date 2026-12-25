import { describe, expect, it } from 'vitest';
import {
  cabinetPromptLines,
  PANEL_NO_ACCESS_TOAST,
  panelHoldOutcome,
  workTargetFor,
} from '../../src/cabinetActions';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, JobType, ToolId } from '../../src/sim/types';
import { TapOrHold } from '../../src/stealthFlow';
import { withTool } from '../sim/testHelpers';

type JobSpec = [JobType, number];

/** A shift with only these jobs, every coin box empty and cabinet 2 broken. */
function shift(specs: JobSpec[] = [], tool: ToolId | null = null): GameState {
  let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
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

  it('repair job + key, no toolkit', () => {
    const s = shift([['repair', 2]], 'cabinetKey');
    expect(cabinetPromptLines(s, P, 2)).toContainEqual(
      { text: '[F] Repair (Job) — Needs the Toolkit', enabled: false },
    );
  });

  it('collect job → F collect line', () => {
    const s = shift([['collect_coins', 5]]);
    expect(cabinetPromptLines(s, P, 5)[1]).toEqual(
      { text: '[F] Collect coin box (Job) — Needs the Cabinet Key', enabled: false },
    );
    expect(cabinetPromptLines(withTool(s, P, 'cabinetKey'), P, 5)[1]).toEqual(
      { text: '[F] Collect coin box (Job)', enabled: true },
    );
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
    const s = withCoinBox(shift([['collect_coins', 5]], 'skimmer'), 5, 200);
    expect(cabinetPromptLines(s, P, 5).map((l) => l.text)).toEqual([
      '[Hold E] Open Panel',
      '[F] Collect coin box (Job) — Needs the Cabinet Key',
      '[Hold G] Skim',
    ]);
  });

  it('override card only → panel line enabled', () => {
    const s = withOverrideCards(shift(), 1);
    expect(cabinetPromptLines(s, P, 3)).toEqual([{ text: '[Hold E] Open Panel', enabled: true }]);
  });

  it('is empty for an unknown player', () => {
    expect(cabinetPromptLines(shift(), 'nobody', 3)).toEqual([]);
  });
});

describe('workTargetFor', () => {
  it('workTargetFor: spill → mop, claw jammed → unjam, broken cabinet with job → repair, nothing → null', () => {
    const s = shift([['clean_spill', 4], ['unjam_claw', 1], ['repair', 2], ['collect_coins', 5]]);
    expect(workTargetFor(s, 'spill_4')).toEqual({ kind: 'mop', spill: 4, jobId: 'job_0' });
    expect(workTargetFor(s, 'claw_machine_1')).toEqual({ kind: 'unjam', claw: 1, jobId: 'job_1' });
    expect(workTargetFor(s, 'cabinet_2')).toEqual({ kind: 'repair', slot: 2, jobId: 'job_2' });
    expect(workTargetFor(s, 'cabinet_5')).toEqual({ kind: 'collect', slot: 5, jobId: 'job_3' });
    expect(workTargetFor(s, 'cabinet_3')).toBeNull();
    expect(workTargetFor(s, 'spill_0')).toBeNull();
    expect(workTargetFor(s, 'claw_machine_0')).toBeNull();
    expect(workTargetFor(s, 'manager')).toBeNull();
    expect(workTargetFor(s, null)).toBeNull();
  });

  it('ignores closed jobs', () => {
    const s = shift([['clean_spill', 4]]);
    const done = { ...s, jobs: { ...s.jobs, list: s.jobs.list.map((j) => ({ ...j, status: 'done' as const })) } };
    expect(workTargetFor(done, 'spill_4')).toBeNull();
  });
});

describe('panelHoldOutcome', () => {
  it('opens with the Cabinet Key, Toolkit, Skimmer or an Override Card', () => {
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
      'You need the Cabinet Key, Toolkit, Skimmer or an Override Card.',
    );
  });
});
