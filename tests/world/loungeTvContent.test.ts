import { describe, expect, it } from 'vitest';
import { MACHINES } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import {
  LOUNGE_SLIDE_SECONDS,
  buildLoungeSlides,
  loungeSlideKey,
} from '../../src/world/loungeTvContent';

/** A seeded day whose records are all 10 except the slots set in `records`. */
function stateWithRecords(records: Record<number, number>): GameState {
  const state = createInitialState(() => 0.5);
  state.cabinetRecords = state.cabinetRecords.map((_, slot) => records[slot] ?? 10);
  return state;
}

describe('lounge TV slides (V3B2 Task 9)', () => {
  it('scores slide picks top 3 records', () => {
    expect(LOUNGE_SLIDE_SECONDS).toBe(8);
    const base = createInitialState(() => 0.5);
    const assign = base.machineSlotAssignment;
    // Three slots holding three different games, plus a lower copy of the leader's game.
    const distinct: number[] = [];
    for (let slot = 0; slot < assign.length && distinct.length < 4; slot++) {
      if (!distinct.some(s => assign[s] === assign[slot])) distinct.push(slot);
    }
    const copy = assign.findIndex((id, slot) => slot !== distinct[0] && id === assign[distinct[0]]);
    expect(copy).toBeGreaterThanOrEqual(0);
    const state = stateWithRecords({
      [distinct[0]]: 9000,
      [copy]: 8500, // same game as the leader: one row per game
      [distinct[1]]: 7000,
      [distinct[2]]: 5000,
      [distinct[3]]: 400,
    });

    const slides = buildLoungeSlides(state);
    expect(slides.map(s => s.kind)).toEqual(['scores', 'league', 'specials', 'ad']);
    expect(slides[0]).toEqual({
      kind: 'scores',
      rows: [
        { name: MACHINES[assign[distinct[0]]].name, record: 9000 },
        { name: MACHINES[assign[distinct[1]]].name, record: 7000 },
        { name: MACHINES[assign[distinct[2]]].name, record: 5000 },
      ],
    });
  });

  it('is pure: the same state gives equal slides and keys, and a new record changes only the scores key', () => {
    const state = stateWithRecords({ 0: 900 });
    const a = buildLoungeSlides(state);
    const b = buildLoungeSlides(state);
    expect(a).toEqual(b);
    expect(a.map(loungeSlideKey)).toEqual(b.map(loungeSlideKey));
    // Every slide kind has its own key.
    expect(new Set(a.map(loungeSlideKey)).size).toBe(4);

    const beaten = stateWithRecords({ 0: 950 });
    const c = buildLoungeSlides(beaten);
    expect(loungeSlideKey(c[0])).not.toBe(loungeSlideKey(a[0]));
    expect(c.slice(1).map(loungeSlideKey)).toEqual(a.slice(1).map(loungeSlideKey));
  });
});
