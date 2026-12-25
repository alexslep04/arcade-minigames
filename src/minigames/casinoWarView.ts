import { CASINO_WAR_BETS } from '../sim/casinoWar';
import type { Card, CasinoWarState } from '../sim/types';
import { CasinoDock, SETTLE_DELAY_S, cash, playSettlement, type DockCallbacks } from './casinoDock';

export interface CasinoWarViewCallbacks extends DockCallbacks {
  onDeal(cents: number): void;
  onWar(): void;
  onSurrender(): void;
}

function face(card: Card | null) {
  return card ? card.rank + { hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠' }[card.suit] : '–';
}

export class CasinoWarView extends CasinoDock<CasinoWarState, CasinoWarViewCallbacks> {
  protected readonly title = 'Casino War';

  protected cue(prev: CasinoWarState, next: CasinoWarState) {
    const dealt = (prev.phase === 'betting' && next.phase !== 'betting')
      || (!prev.warPlayerCard && !!next.warPlayerCard);
    if (dealt) this.sound.playCardDeal();
    if (next.phase === 'resolved' && prev.phase !== 'resolved') {
      playSettlement(this.sound, next.payoutCents, next.betCents + next.warBetCents,
        dealt ? SETTLE_DELAY_S : 0);
    }
  }

  protected render(state: CasinoWarState) {
    if (state.phase === 'betting') {
      this.message('High card wins 1:1 · Ace high');
      this.wager(CASINO_WAR_BETS, 'Deal', cents => this.callbacks.onDeal(cents));
      return;
    }
    const player = face(state.warPlayerCard ?? state.playerCard);
    const dealer = face(state.warDealerCard ?? state.dealerCard);
    const hand = `You ${player} · Dealer ${dealer}`;
    if (state.phase === 'tie') {
      this.message(hand + ' · Tie! Surrender for half or match your bet');
      const row = this.row();
      this.button(row, 'Surrender', () => this.callbacks.onSurrender());
      this.button(row, 'Go to War · ' + cash(state.betCents), () => this.callbacks.onWar(),
        this.balance < state.betCents);
    } else {
      this.result(hand + ' · ' + state.outcome?.replace('_', ' ').toUpperCase(), state.payoutCents);
    }
  }
}
