import * as T from 'three';
import type { CasinoWarState, Card } from '../sim/types';
import { CasinoTable, box, label, disposeParts } from './casinoFixture';

const suits = { clubs: '♣', diamonds: '♦', hearts: '♥', spades: '♠' };

export class CasinoWarTable3D extends CasinoTable {
  private readonly cards = new T.Group();
  constructor() {
    super(0x095347);
    this.cards.name = 'cards';
    this.group.add(this.cards);
    for (const [i, name] of ['PLAYER', 'WAR', 'DEALER'].entries()) {
      const x = (i - 1) * 0.72;
      box(this.group, 0.65, 0.005, 0.88, 0x126959, x, 1, 0);
      label(this.group, name, 0.48, 0.09, x, 1.006, -0.52).rotation.x =
        -Math.PI / 2;
    }
  }
  syncState(state: CasinoWarState | null) {
    disposeParts(this.cards);
    if (!state) return;
    this.addCard(state.playerCard, -0.72, 0);
    this.addCard(state.dealerCard, 0.72, 0);
    this.addCard(state.warPlayerCard, -0.15, 0.1);
    this.addCard(state.warDealerCard, 0.15, -0.1);
  }
  private addCard(card: Card | null, x: number, z: number) {
    if (!card) return;
    const body = box(this.cards, 0.244, 0.018, 0.354, 0xfffaf0, x, 1.018, z);
    const red = card.suit === 'hearts' || card.suit === 'diamonds';
    label(
      body,
      card.rank + suits[card.suit],
      0.22,
      0.13,
      0,
      0.01,
      0,
      red ? '#b40939' : '#141930',
    ).rotation.x = -Math.PI / 2;
  }
}
