import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { BarBuffState, GameState, SodaId } from '../../src/sim/types';
import { buffChips } from '../../src/ui/buffChips';

/** A shift at 300 s with these buffs. */
function shiftWith(buffs: Partial<BarBuffState>): GameState {
  const state = createInitialState(() => 0.5);
  const player = state.players[LOCAL_PLAYER_ID];
  return {
    ...state,
    phase: 'shift',
    timeRemainingSeconds: 300,
    players: { [LOCAL_PLAYER_ID]: { ...player, barBuffs: { ...player.barBuffs, ...buffs } } },
  };
}

const texts = (state: GameState) => buffChips(state, LOCAL_PLAYER_ID).map((chip) => chip.text);
const soda = (id: SodaId, secondsLeft: number) => ({ soda: id, endsAtSeconds: 300 - secondsLeft });

describe('buffChips', () => {
  it('buffChips lists each active buff with its time', () => {
    const all = shiftWith({
      espressoActive: true,
      liquidLuckPlaysRemaining: 2,
      doubleShotActive: true,
      coldBrewActive: true,
      loungeLizardEndsAtSeconds: 300 - 161,
      highRollerBetsLeft: 3,
      vending: soda('glow_grape', 42.3),
    });
    expect(buffChips(all, LOCAL_PLAYER_ID)).toEqual([
      { id: 'espresso', text: '☕ ESPRESSO (+20% Sprint)' },
      { id: 'luck', text: '🍺 LIQUID LUCK (2 plays +25%)' },
      { id: 'double-shot', text: '☕ DOUBLE SHOT (2× stamina recovery)' },
      { id: 'cold-brew', text: '🧊 COLD BREW (holds 15% faster)' },
      { id: 'lounge-lizard', text: '🦎 LOUNGE LIZARD · 2:41' },
      { id: 'high-roller', text: '🎲 HIGH ROLLER (3 bets +10%)' },
      { id: 'soda', text: '🥤 GLOW GRAPE · 43s' },
    ]);
    expect(texts({ ...all, phase: 'report' })).toEqual([]);
  });

  it('Lucky Lime has no countdown, and pads the Lounge Lizard seconds', () => {
    expect(texts(shiftWith({ vending: soda('lucky_lime', -100), loungeLizardEndsAtSeconds: 235 })))
      .toEqual(['🦎 LOUNGE LIZARD · 1:05', '🍋 LUCKY LIME · next play +10%']);
  });

  it('shows nothing without a drink, or once they have run out', () => {
    expect(texts(shiftWith({}))).toEqual([]);
    expect(texts(shiftWith({ vending: soda('fizz_rush', 0), loungeLizardEndsAtSeconds: 300 }))).toEqual([]);
  });
});
