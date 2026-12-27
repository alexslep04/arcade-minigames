import { LOCAL_PLAYER_ID } from './sim/config';
import { carriesDeed, isHeistCatch, vaultDialsRefusal } from './sim/heist';
import type { Action, GameState } from './sim/types';
import { buildEndingView, type EndingKind } from './ui/endingModel';
import type { EndingScreen } from './ui/endingScreen';
import type { SafeDialEnd, SafeDialSeries } from './ui/safeDial';
import { VAULT_DIALS } from './ui/safeDialModel';

/** V5D: the heist outside the sim: the vault's dials, the getaway, and the endings. main.ts wires it. */

/** A mistake at a dial is heard this far off, by walking distance. */
export const VAULT_NOISE_RANGE_M = 20;
/** While the deed is carried, every guard learns this often where the player is. */
export const DEED_ALERT_SECONDS = 10;

export const DEED_TAKEN_TOAST = 'You have the deed! Every guard is on the way.';
export const DEED_BACK_TOAST = "You didn't make it out. The deed goes back.";

interface HeistDeps {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
}

/** What one opening of the dials' window does, from the first dial still shut on. */
export function vaultDialSeries(deps: HeistDeps & {
  /** The nearest guard in earshot of the safe comes to look. */
  makeNoise(): void;
}): SafeDialSeries {
  return {
    dials: VAULT_DIALS,
    from: deps.getState().heist.dialsOpen,
    onOpened: () => {
      const before = deps.getState();
      const dial = before.heist.dialsOpen;
      if (dial === 3) return false;
      const after = deps.applyAction({ type: 'HEIST_DIAL_OPEN', playerId: LOCAL_PLAYER_ID, dial });
      if (after === before) return false;
      // Full hands stop the player before the third dial, not after it.
      const refusal = carriesDeed(after) ? null : vaultDialsRefusal(after, LOCAL_PLAYER_ID);
      if (refusal !== null) deps.toast(`Dial ${dial + 1} of ${VAULT_DIALS.length} is open. ${refusal}.`, 4000);
      return refusal === null;
    },
    onMistake: () => deps.makeNoise(),
  };
}

/** The dials' window has closed: with the deed in hand the alarm goes off. */
export function settleVaultDials(result: SafeDialEnd, deps: Pick<HeistDeps, 'getState' | 'toast'> & {
  sound: { playAlarm(): void };
  alertGuards(): void;
}): void {
  if (result !== 'open' || !carriesDeed(deps.getState())) return;
  deps.sound.playAlarm();
  deps.alertGuards();
  deps.toast(DEED_TAKEN_TOAST, 4500);
}

/** Times the calls that tell every guard where the player is, from the moment the deed is taken. */
export class DeedAlert {
  private seconds = 0;

  /** Every frame. `dt`: 0 while the guards stand still. True when a call is due. */
  step(dt: number, carried: boolean): boolean {
    if (!carried) {
      this.seconds = 0;
      return false;
    }
    this.seconds += dt;
    if (this.seconds + 1e-9 < DEED_ALERT_SECONDS) return false;
    this.seconds -= DEED_ALERT_SECONDS;
    return true;
  }
}

/** What a catch undoes of the heist, for its toast; null when nothing. `before`: the state it found. */
export function heistCatchLine(before: GameState, inVault: boolean): string | null {
  if (carriesDeed(before)) return 'The deed goes back. The vault is sealed until next shift.';
  return isHeistCatch(before, inVault) && !before.heist.sealed ? 'The vault is sealed until next shift.' : null;
}

/** For a shift that has ended other than by walking out: the deed that was in hand is back. `before`: the state it ended in. */
export function deedBackToast(before: GameState): string | null {
  return carriesDeed(before) ? DEED_BACK_TOAST : null;
}

/** E at the front entrance: the shift is over and the run is won. False, doing nothing, without the deed. */
export function walkOutWithDeed(deps: Pick<HeistDeps, 'getState' | 'applyAction'> & {
  /** Stops all that belongs to the shift: the siren, the pursuit, open bets. */
  closeShift(): void;
  openEnding(how: EndingKind, onKeepPlaying: () => void): void;
  showReport(): void;
}): boolean {
  const before = deps.getState();
  if (deps.applyAction({ type: 'HEIST_ESCAPE', playerId: LOCAL_PLAYER_ID }) === before) return false;
  deps.closeShift();
  deps.openEnding('stolen', deps.showReport);
  return true;
}

/** Puts up an ending. The caller has closed what was open, and `onKeepPlaying` picks the next mode. */
export function showEnding(how: EndingKind, state: GameState, onKeepPlaying: () => void, deps: {
  screen: Pick<EndingScreen, 'show'>;
  /** Before the pointer is let go, so that Pause does not open. */
  enterEndingMode(): void;
  releasePointer(): void;
  sound: { playWin(): void; playUiClick(): void };
  onNewRun(): void;
}): void {
  deps.enterEndingMode();
  deps.releasePointer();
  deps.sound.playWin();
  deps.screen.show(buildEndingView(state, how), {
    onKeepPlaying: () => {
      deps.sound.playUiClick();
      onKeepPlaying();
    },
    onNewRun: deps.onNewRun,
  });
}
