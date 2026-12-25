import { MONTE_BETS, MONTE_PAYOUT_MULTIPLIER } from '../sim/threeCardMonte';
import type { MonteCup, ThreeCardMonteState } from '../sim/types';
import { CasinoDock, type DockCallbacks } from './casinoDock';

export interface MonteViewCallbacks extends DockCallbacks {
  onStart(cents: number): void;
  onPick(cup: MonteCup): void;
}

const cups = ['Left', 'Center', 'Right'] as const;

export class MonteView extends CasinoDock<ThreeCardMonteState, MonteViewCallbacks> {
  protected readonly title = 'Three-Card Monte';

  protected animation(state: ThreeCardMonteState) {
    return state.phase === 'resolved' ? 'Revealing…' : 'Follow the token…';
  }

  protected cue(prev: ThreeCardMonteState, next: ThreeCardMonteState, wasBusy: boolean, busy: boolean) {
    // Revealing a picked cup animates too, but only the shuffle deals.
    this.cueReveal(next, wasBusy, busy, () => {
      if (prev.phase === 'betting') this.sound.playCardDeal();
    });
  }

  protected render(state: ThreeCardMonteState) {
    if (state.phase === 'resolved') {
      this.result(`Token · ${cups[state.winningCup!]} · ${state.won ? 'You win' : 'Miss'}`, state.payoutCents);
    } else if (state.phase === 'picking') {
      const row = this.row('Pick a cup');
      cups.forEach((label, i) => this.button(row, label, () => this.callbacks.onPick(i as MonteCup)));
    } else {
      this.message(`Find the token for a ${MONTE_PAYOUT_MULTIPLIER}× return`);
      this.wager(MONTE_BETS, 'Shuffle', cents => this.callbacks.onStart(cents));
    }
  }
}
