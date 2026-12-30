/**
 * V5D D5: stealing the arcade's deed: the vault's code, its three dials, the deed
 * in hand and what a catch undoes. Pure; plugs into `dispatch` like crime.ts.
 * The escape ends a shift, so engine.ts settles it.
 */
import { ALREADY_YOURS_REFUSAL, isHeistOpen } from './arcadeDeed';
import { handsFullReason } from './equipment';
import { between } from './scavenge';
import type { Action, GameState, HeistState, PlayerId, PlayerState, Rng } from './types';
import { markWanted } from './wardrobe';

export type { HeistState } from './types';

/** A shift's untouched vault; rolls nothing. */
export function createHeistState(): HeistState {
  return { code: null, dialsOpen: 0, deed: 'vault', sealed: false };
}

/** Four digits, one draw. */
export function rollVaultCode(rng: Rng): string {
  return String(between(rng, [0, 9999])).padStart(4, '0');
}

export type VaultKeypadRefusal = string | null;

/** Why the vault's keypad takes no code, or null when it does. */
export function vaultKeypadRefusal(state: GameState, playerId: PlayerId): VaultKeypadRefusal {
  if (state.deed.owner !== null) return ALREADY_YOURS_REFUSAL;
  if (state.phase !== 'shift' || !state.players[playerId] || !isHeistOpen(state)) return 'Locked';
  return state.heist.sealed ? 'Sealed until next shift' : null;
}

/** Whether `digits` open the vault now. Until the code is found, nothing does. */
export function isVaultCode(state: GameState, digits: string): boolean {
  const { code, sealed } = state.heist;
  return isHeistOpen(state) && !sealed && code !== null && digits === code;
}

/** Whether the deed is in the player's hands. */
export function carriesDeed(state: GameState): boolean {
  return state.heist.deed === 'hands';
}

/** The alarm and the wanted flag for the outfit worn: with the deed in hand, whichever that is. */
export function huntOutfitWorn(player: PlayerState): PlayerState {
  return {
    ...player,
    crime: { ...player.crime, alarmOutfit: player.wardrobe.equipped },
    wardrobe: markWanted(player.wardrobe),
  };
}

/** Why the deed's safe takes no try at its next dial, or null when it does. A code isn't asked for: he is in there. */
export function vaultDialsRefusal(state: GameState, playerId: PlayerId): string | null {
  const refusal = vaultKeypadRefusal(state, playerId);
  if (refusal !== null) return refusal;
  const { dialsOpen } = state.heist;
  if (dialsOpen === 3) return 'Already open';
  // Behind the third is the deed, which takes both hands.
  return dialsOpen === 2 ? handsFullReason(state, playerId) : null;
}

/** `HEIST_DIAL_OPEN`: the dials open in order. Returns `state` itself when this one can't. */
export function openVaultDial(
  state: GameState,
  { playerId, dial }: Extract<Action, { type: 'HEIST_DIAL_OPEN' }>,
): GameState {
  const { heist } = state;
  const player = state.players[playerId];
  if (vaultDialsRefusal(state, playerId) !== null || player.crime.shakedownActive || dial !== heist.dialsOpen) {
    return state;
  }
  if (dial === 0) return { ...state, heist: { ...heist, dialsOpen: 1 } };
  if (dial === 1) return { ...state, heist: { ...heist, dialsOpen: 2 } };
  if (player.activeMachine || player.wardrobe.clawPaid) return state;
  return {
    ...state,
    heist: { ...heist, dialsOpen: 3, deed: 'hands' },
    players: { ...state.players, [playerId]: huntOutfitWorn(player) },
  };
}

/** The shift ended with the deed still in hand: it goes back, and the dials lock behind it. */
export function returnDeed(heist: HeistState): HeistState {
  return heist.deed === 'hands' ? { ...heist, deed: 'vault', dialsOpen: 0 } : heist;
}

/**
 * Whether a catch is one of the heist's: with the deed, or anywhere on the vault's side of the basement (`inVault`)
 * while the heist is open. Before that and after it, they are locked rooms like any other (R11).
 */
export function isHeistCatch(state: GameState, inVault = false): boolean {
  return (inVault && isHeistOpen(state)) || carriesDeed(state);
}

/** After such a catch the deed is back and the vault stays shut for the rest of the shift. */
export function sealVault(heist: HeistState): HeistState {
  return { ...heist, deed: 'vault', dialsOpen: 0, sealed: true };
}
