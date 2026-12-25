import { PLINKO_BETS, PLINKO_COLUMNS } from '../sim/plinko';
import type { PlinkoState } from '../sim/types';
import { CasinoDock, type DockCallbacks } from './casinoDock';

export interface PlinkoViewCallbacks extends DockCallbacks {
  onDrop(column: number, cents: number): void;
}

const columns = Array.from({ length: PLINKO_COLUMNS }, (_, i) => i);

export class PlinkoView extends CasinoDock<PlinkoState, PlinkoViewCallbacks> {
  protected readonly title = 'Neon Plinko';
  private column = Math.floor(PLINKO_COLUMNS / 2);

  protected animation() { return 'Chip falling…'; }

  protected cue(_prev: PlinkoState, next: PlinkoState, wasBusy: boolean, busy: boolean) {
    this.cueReveal(next, wasBusy, busy, () => this.sound.playChip());
  }

  protected render(state: PlinkoState) {
    if (state.phase === 'resolved') {
      this.result(`Bucket ${state.multiplier}×`, state.payoutCents);
      return;
    }
    this.options('Column', columns, this.column, c => String(c + 1), c => this.column = c);
    this.wager(PLINKO_BETS, 'Drop', cents => this.callbacks.onDrop(this.column, cents));
  }
}
