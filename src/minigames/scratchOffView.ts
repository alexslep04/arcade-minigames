import { SCRATCH_TIERS } from '../sim/scratchOff';
import type { ScratchOffState, ScratchPanelIndex, ScratchTierId } from '../sim/types';
import { CasinoDock, cash, type DockCallbacks } from './casinoDock';

export interface ScratchOffViewCallbacks extends DockCallbacks {
  onBuy(tier: ScratchTierId): void;
  onReveal(panel: ScratchPanelIndex): void;
}

export class ScratchOffView extends CasinoDock<ScratchOffState, ScratchOffViewCallbacks> {
  protected readonly title = 'Lucky Scratch-Off Kiosk';

  protected render(state: ScratchOffState) {
    if (state.phase === 'idle') {
      this.message('Match three symbols to win cash');
      const row = this.row();
      for (const tier of SCRATCH_TIERS) {
        this.button(row, tier.name + ' · ' + cash(tier.costCents), () => this.callbacks.onBuy(tier.id),
          tier.costCents > this.balance);
      }
      return;
    }
    const row = this.row();
    row.className += ' lounge-panels';
    state.revealed.forEach((visible, i) => {
      const label = visible ? state.panels![i] + '×' : 'Scratch ' + (i + 1);
      this.button(row, label, () => this.callbacks.onReveal(i as ScratchPanelIndex),
        visible || state.phase === 'resolved');
    });
    if (state.phase === 'resolved') this.result(state.multiplier ? 'Match!' : 'No match', state.payoutCents);
  }
}
