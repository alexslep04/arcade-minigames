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
import { withTools } from '../sim/testHelpers';

type JobSpec = [JobType, number];

/** A shift with only these jobs, every coin box empty and cabinet 2 broken. */
function shift(specs: JobSpec[] = [], tools: ToolId[] = []): GameState {
  let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  state = withTools(state, P, tools);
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
  it('cabinet lines with nothing carried', () => {
    const s = shift();
    expect(cabinetPromptLines(s, P, 3)).toEqual([
      { text: '[Hold E] Open Panel — Needs the Cabinet Key', enabled: false },
    ]);
  });

  it('repair job + key + toolkit', () => {
    const s = shift([['repair', 2]], ['cabinetKey', 'toolkit']);
    expect(cabinetPromptLines(s, P, 2)).toEqual([
      // A broken cabinet opens its panel on a tap.
      { text: '[E] Open Panel', enabled: true },
      { text: '[F] Repair (Job)', enabled: true },
    ]);
  });

  it('repair job + key, no toolkit', () => {
    const s = shift([['repair', 2]], ['cabinetKey']);
    expect(cabinetPromptLines(s, P, 2)).toContainEqual(
      { text: '[F] Repair (Job) — Needs the Toolkit', enabled: false },
    );
  });

  it('collect job → F collect line', () => {
    const s = shift([['collect_coins', 5]]);
    expect(cabinetPromptLines(s, P, 5)[1]).toEqual(
      { text: '[F] Collect coin box (Job) — Needs the Cabinet Key', enabled: false },
    );
    expect(cabinetPromptLines(withTools(s, P, ['cabinetKey']), P, 5)[1]).toEqual(
      { text: '[F] Collect coin box (Job)', enabled: true },
    );
  });

  it('coin box > 0 → skim line', () => {
    const s = withCoinBox(shift([], ['cabinetKey']), 3, 200);
    expect(cabinetPromptLines(s, P, 3)).toEqual([
      { text: '[Hold E] Open Panel', enabled: true },
      { text: '[Hold G] Skim — Needs the Skimmer', enabled: false },
    ]);
    expect(cabinetPromptLines(withTools(s, P, ['skimmer']), P, 3)[1]).toEqual(
      { text: '[Hold G] Skim', enabled: true },
    );
  });

  it('omits the skim line without the Cabinet Key or the Skimmer (ruling R7)', () => {
    const s = withCoinBox(shift([], ['toolkit', 'mop']), 3, 200);
    expect(cabinetPromptLines(s, P, 3)).toEqual([
      { text: '[Hold E] Open Panel — Needs the Cabinet Key', enabled: false },
    ]);
    expect(cabinetPromptLines(withOverrideCards(s, 1), P, 3).map((l) => l.text)).toEqual(['[Hold E] Open Panel']);
  });

  it('the Skimmer alone shows the skim line, disabled for the key', () => {
    const s = withCoinBox(shift([], ['skimmer']), 3, 200);
    expect(cabinetPromptLines(s, P, 3)[1]).toEqual(
      { text: '[Hold G] Skim — Needs the Cabinet Key', enabled: false },
    );
  });

  it('no skim line on an empty coin box', () => {
    const s = shift([], ['cabinetKey', 'skimmer']);
    expect(cabinetPromptLines(s, P, 3)).toEqual([{ text: '[Hold E] Open Panel', enabled: true }]);
  });

  it('orders the lines panel, job, skim', () => {
    const s = withCoinBox(shift([['collect_coins', 5]], ['cabinetKey', 'skimmer']), 5, 200);
    expect(cabinetPromptLines(s, P, 5).map((l) => l.text)).toEqual([
      '[Hold E] Open Panel',
      '[F] Collect coin box (Job)',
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
  it('opens with the Cabinet Key or an Override Card', () => {
    expect(panelHoldOutcome(shift([], ['cabinetKey']).players[P].staff)).toBe('open');
    expect(panelHoldOutcome(withOverrideCards(shift(), 1).players[P].staff)).toBe('open');
    expect(panelHoldOutcome(shift([], ['toolkit', 'skimmer', 'mop']).players[P].staff)).toBe('no-access');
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
      'You need the Cabinet Key (hook at the manager booth) or an Override Card.',
    );
  });
});
