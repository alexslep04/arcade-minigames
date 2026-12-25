/** The player's active drinks, worded for the HUD chips and the Inventory. Pure: no DOM. */
import { activeSoda, loungeLizardSecondsLeft, sodaSecondsLeft } from '../sim/buffs';
import { SODAS } from '../sim/config';
import type { GameState, PlayerId } from '../sim/types';

export interface BuffChip {
  id: 'espresso' | 'luck' | 'double-shot' | 'cold-brew' | 'lounge-lizard' | 'high-roller' | 'soda';
  text: string;
}

export interface ActiveBuff {
  id: BuffChip['id'];
  /** The HUD pill. */
  chip: string;
  /** The Inventory row. It is drawn once, when the window opens, so it never shows a countdown. */
  name: string;
  status: string;
}

const ALL_SHIFT = 'active this shift';

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Every drink still working, in display order; none outside a shift. */
export function activeBuffs(state: GameState, playerId: PlayerId): ActiveBuff[] {
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player) return [];
  const { barBuffs } = player;
  const buffs: ActiveBuff[] = [];
  if (barBuffs.espressoActive) {
    buffs.push({
      id: 'espresso', chip: '☕ ESPRESSO (+20% Sprint)', name: 'Corporate Espresso', status: ALL_SHIFT,
    });
  }
  const plays = barBuffs.liquidLuckPlaysRemaining;
  if (plays > 0) {
    buffs.push({
      id: 'luck', chip: `🍺 LIQUID LUCK (${plays} plays +25%)`, name: 'Liquid Luck', status: `${plays} plays`,
    });
  }
  if (barBuffs.doubleShotActive) {
    buffs.push({
      id: 'double-shot', chip: '☕ DOUBLE SHOT (2× stamina recovery)', name: 'Double Shot', status: ALL_SHIFT,
    });
  }
  if (barBuffs.coldBrewActive) {
    buffs.push({ id: 'cold-brew', chip: '🧊 COLD BREW (holds 15% faster)', name: 'Cold Brew', status: ALL_SHIFT });
  }
  const lizard = loungeLizardSecondsLeft(player, state.timeRemainingSeconds);
  if (lizard !== null) {
    buffs.push({
      id: 'lounge-lizard',
      chip: `🦎 LOUNGE LIZARD · ${clock(lizard)}`,
      name: 'Lounge Lizard',
      status: 'Lounging customers are distracted',
    });
  }
  const bets = barBuffs.highRollerBetsLeft;
  if (bets > 0) {
    buffs.push({
      id: 'high-roller', chip: `🎲 HIGH ROLLER (${bets} bets +10%)`, name: 'High Roller', status: `${bets} bets`,
    });
  }
  const soda = activeSoda(player, state.timeRemainingSeconds);
  if (soda) {
    const { name, effect } = SODAS[soda];
    buffs.push({
      id: 'soda',
      chip: soda === 'lucky_lime'
        ? '🍋 LUCKY LIME · next play +10%'
        : `🥤 ${name.toUpperCase()} · ${sodaSecondsLeft(player, state.timeRemainingSeconds)}s`,
      name,
      status: effect,
    });
  }
  return buffs;
}

export function buffChips(state: GameState, playerId: PlayerId): BuffChip[] {
  return activeBuffs(state, playerId).map(({ id, chip }) => ({ id, text: chip }));
}
