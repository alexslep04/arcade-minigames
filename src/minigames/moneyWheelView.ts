import { MONEY_WHEEL_BETS, MONEY_WHEEL_TIERS } from '../sim/moneyWheel';
import type { MoneyWheelState, MoneyWheelTier } from '../sim/types';
import { CasinoDock, type DockCallbacks } from './casinoDock';

export interface MoneyWheelViewCallbacks extends DockCallbacks {
  onSpin(tier: MoneyWheelTier, cents: number): void;
}

export class MoneyWheelView extends CasinoDock<MoneyWheelState, MoneyWheelViewCallbacks> {
  protected readonly title = 'Big Money Wheel';
  private tier = MONEY_WHEEL_TIERS[0];

  protected animation() { return 'Spinning…'; }

  protected cue(_prev: MoneyWheelState, next: MoneyWheelState, wasBusy: boolean, busy: boolean) {
    this.cueReveal(next, wasBusy, busy, () => this.sound.playChip());
  }

  protected render(state: MoneyWheelState) {
    if (state.phase === 'resolved') {
      this.result(`Landed on ${state.landedTier}× · ${state.won ? 'You win' : 'Miss'}`, state.payoutCents);
      return;
    }
    this.options('Tier', MONEY_WHEEL_TIERS, this.tier, t => t + '×', t => this.tier = t);
    this.wager(MONEY_WHEEL_BETS, 'Spin', cents => this.callbacks.onSpin(this.tier, cents));
  }
}
