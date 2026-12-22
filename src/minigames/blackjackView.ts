import type { SoundManager } from '../audio/sfx';
import { evaluateHand, getAllInBetCents } from '../sim/blackjack';
import {
  BLACKJACK_BET_PRESETS_CENTS,
  MIN_BLACKJACK_BET_CENTS,
} from '../sim/config';
import type {
  Action,
  BlackjackOutcome,
  Card,
  GameState,
  PlayerId,
  Suit,
} from '../sim/types';

const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

const RED_SUITS = new Set<Suit>(['hearts', 'diamonds']);

function formatCash(cents: number): string {
  const absFormatted = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${absFormatted}` : `$${absFormatted}`;
}

function formatHandTotal(cards: Card[]): string {
  if (cards.length === 0) {
    return '—';
  }
  const evaluation = evaluateHand(cards);
  if (evaluation.isBlackjack) {
    return `${evaluation.total} (Blackjack!)`;
  }
  if (evaluation.isBust) {
    return `${evaluation.total} (Bust)`;
  }
  if (evaluation.soft) {
    return `${evaluation.total} (Soft)`;
  }
  return `${evaluation.total}`;
}

function formatOutcomeBanner(
  outcome: BlackjackOutcome,
  betCents: number,
  payoutCents: number,
): string {
  if (outcome === 'blackjack') {
    const profit = Math.max(0, payoutCents - betCents);
    return `BLACKJACK! +${formatCash(profit)}`;
  }
  if (outcome === 'win') {
    const profit = Math.max(0, payoutCents - betCents);
    return `YOU WIN! +${formatCash(profit)}`;
  }
  if (outcome === 'push') {
    return 'PUSH — Bet Returned';
  }
  if (outcome === 'lose') {
    return `DEALER WINS -${formatCash(betCents)}`;
  }
  return '';
}

function buildHandSignature(cards: Card[], hideHoleCards: boolean): string {
  if (cards.length === 0) {
    return 'empty';
  }
  return cards
    .map((card, index) =>
      hideHoleCards && index > 0 ? 'HIDDEN' : `${card.rank}:${card.suit}`,
    )
    .join('|');
}

function createFaceUpCardElement(doc: Document, card: Card): HTMLElement {
  const isRed = RED_SUITS.has(card.suit);
  const symbol = SUIT_SYMBOLS[card.suit];
  const inkColor = isRed ? '#dc2626' : '#18181b';

  const cardEl = doc.createElement('div');
  cardEl.style.cssText = [
    'width:76px',
    'height:108px',
    'border-radius:8px',
    'background:#fafaf9',
    'border:1px solid #d6d3d1',
    'box-shadow:0 4px 12px rgba(0,0,0,0.45)',
    'display:flex',
    'flex-direction:column',
    'justify-content:space-between',
    'padding:6px 7px',
    `color:${inkColor}`,
    'font-family:Georgia,"Times New Roman",serif',
    'font-weight:700',
    'flex-shrink:0',
  ].join(';');

  const topCorner = doc.createElement('div');
  topCorner.style.cssText =
    'display:flex;flex-direction:column;align-items:flex-start;line-height:1;font-size:14px;';
  const topRank = doc.createElement('span');
  topRank.textContent = card.rank;
  const topSuit = doc.createElement('span');
  topSuit.textContent = symbol;
  topSuit.style.fontSize = '12px';
  topCorner.append(topRank, topSuit);

  const centerPip = doc.createElement('div');
  centerPip.textContent = symbol;
  centerPip.style.cssText =
    'text-align:center;font-size:28px;line-height:1;margin:auto 0;';

  const bottomCorner = doc.createElement('div');
  bottomCorner.style.cssText =
    'display:flex;flex-direction:column;align-items:flex-start;line-height:1;font-size:14px;transform:rotate(180deg);';
  const bottomRank = doc.createElement('span');
  bottomRank.textContent = card.rank;
  const bottomSuit = doc.createElement('span');
  bottomSuit.textContent = symbol;
  bottomSuit.style.fontSize = '12px';
  bottomCorner.append(bottomRank, bottomSuit);

  cardEl.append(topCorner, centerPip, bottomCorner);
  return cardEl;
}

function createFaceDownCardElement(doc: Document): HTMLElement {
  const cardEl = doc.createElement('div');
  cardEl.style.cssText = [
    'width:76px',
    'height:108px',
    'border-radius:8px',
    'background:linear-gradient(135deg,#7f1d1d 0%,#991b1b 50%,#450a0a 100%)',
    'border:2px solid #d4af37',
    'box-shadow:0 4px 12px rgba(0,0,0,0.45),inset 0 0 0 4px rgba(254,243,199,0.16)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'color:#fcd34d',
    'font-size:22px',
    'flex-shrink:0',
  ].join(';');

  const emblem = doc.createElement('div');
  emblem.textContent = '✦';
  emblem.style.cssText =
    'width:48px;height:78px;border:1px solid rgba(252,211,77,0.5);border-radius:4px;display:flex;align-items:center;justify-content:center;';
  cardEl.appendChild(emblem);
  return cardEl;
}

function styleButton(
  button: HTMLButtonElement,
  enabled: boolean,
  variant: 'gold' | 'red' | 'emerald' | 'crimson',
): void {
  const palettes: Record<
    typeof variant,
    { bg: string; color: string; border: string }
  > = {
    gold: { bg: '#78350f', color: '#fef3c7', border: '#d97706' },
    red: { bg: '#7f1d1d', color: '#fee2e2', border: '#dc2626' },
    emerald: { bg: '#14532d', color: '#dcfce7', border: '#22c55e' },
    crimson: { bg: '#450a0a', color: '#fecaca', border: '#b91c1c' },
  };
  const palette = palettes[variant];

  button.disabled = !enabled;
  button.style.background = palette.bg;
  button.style.color = palette.color;
  button.style.borderColor = palette.border;
  button.style.opacity = enabled ? '1' : '0.42';
  button.style.cursor = enabled ? 'pointer' : 'not-allowed';
}

interface PresetButtonEntry {
  amountCents: number;
  button: HTMLButtonElement;
}

/**
 * Lucky Lounge Blackjack overlay view wired to the pure GameState simulation.
 * Uses Cash only (integer cents displayed as $X.XX) and blocks leaving mid-hand.
 */
export class BlackjackView {
  private readonly sound: SoundManager;

  private mounted = false;
  private onDispatch: ((action: Action) => void) | null = null;
  private onClose: (() => void) | null = null;
  private currentPlayerId: PlayerId | null = null;
  private currentAllInCents = 0;

  private lastObservedHandsPlayed: number | null = null;
  private lastDealerSig = '';
  private lastPlayerSig = '';

  private root: HTMLElement | null = null;
  private cashValueEl: HTMLElement | null = null;
  private leaveButtonEl: HTMLButtonElement | null = null;

  private dealerTotalEl: HTMLElement | null = null;
  private dealerCardsEl: HTMLElement | null = null;
  private playerTotalEl: HTMLElement | null = null;
  private playerCardsEl: HTMLElement | null = null;

  private bannerEl: HTMLElement | null = null;
  private wagerRowEl: HTMLElement | null = null;
  private presetButtons: PresetButtonEntry[] = [];
  private allInButtonEl: HTMLButtonElement | null = null;
  private lowCashNoteEl: HTMLElement | null = null;

  private actionRowEl: HTMLElement | null = null;
  private betLabelEl: HTMLElement | null = null;
  private hitButtonEl: HTMLButtonElement | null = null;
  private standButtonEl: HTMLButtonElement | null = null;
  private doubleButtonEl: HTMLButtonElement | null = null;

  constructor(sound: SoundManager) {
    this.sound = sound;
  }

  mount(
    container: HTMLElement,
    onDispatch: (action: Action) => void,
    onClose: () => void,
  ): void {
    if (this.mounted) {
      this.unmount();
    }

    this.mounted = true;
    this.onDispatch = onDispatch;
    this.onClose = onClose;
    this.currentPlayerId = null;
    this.currentAllInCents = 0;
    this.lastObservedHandsPlayed = null;
    this.lastDealerSig = '';
    this.lastPlayerSig = '';

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:200',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:20px',
      'background:rgba(6,10,8,0.84)',
      'backdrop-filter:blur(5px)',
      'font-family:"Trebuchet MS","Segoe UI",system-ui,sans-serif',
      'color:#fefce8',
    ].join(';');

    const table = doc.createElement('div');
    table.style.cssText = [
      'width:min(720px,100%)',
      'display:flex',
      'flex-direction:column',
      'gap:14px',
      'padding:20px 22px',
      'background:radial-gradient(ellipse at top,#134e32 0%,#0b3521 58%,#072215 100%)',
      'border:3px solid #d4af37',
      'border-radius:18px',
      'box-shadow:0 24px 60px rgba(0,0,0,0.78),0 0 32px rgba(212,175,55,0.22),inset 0 0 48px rgba(0,0,0,0.45)',
    ].join(';');

    const header = this.buildHeader(doc);
    const dealerZone = this.buildHandZone(doc, 'DEALER', (totalEl, cardsEl) => {
      this.dealerTotalEl = totalEl;
      this.dealerCardsEl = cardsEl;
    });
    const bannerEl = doc.createElement('div');
    bannerEl.style.cssText = [
      'min-height:38px',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:6px 14px',
      'border-radius:8px',
      'font-size:15px',
      'font-weight:700',
      'letter-spacing:0.8px',
      'text-align:center',
      'background:rgba(0,0,0,0.28)',
      'border:1px solid rgba(212,175,55,0.28)',
      'color:#fde68a',
    ].join(';');
    this.bannerEl = bannerEl;

    const playerZone = this.buildHandZone(doc, 'PLAYER', (totalEl, cardsEl) => {
      this.playerTotalEl = totalEl;
      this.playerCardsEl = cardsEl;
    });

    const controls = this.buildControls(doc);

    const footer = doc.createElement('div');
    footer.textContent =
      'Dealer stands on all 17s  •  Blackjack pays 3:2  •  Cash only';
    footer.style.cssText =
      'text-align:center;font-size:11px;letter-spacing:0.8px;color:#d1fae5;opacity:0.75;';

    table.append(header, dealerZone, bannerEl, playerZone, controls, footer);
    overlay.appendChild(table);
    container.appendChild(overlay);
    this.root = overlay;
  }

  render(state: GameState, playerId: PlayerId): void {
    if (!this.mounted) return;
    const player = state.players[playerId];
    if (!player) return;

    this.currentPlayerId = playerId;
    const doc = this.root?.ownerDocument ?? document;
    const { blackjack, cashCents, shiftStats } = player;
    const { phase, dealerHand, playerHand, betCents, outcome, payoutCents } =
      blackjack;

    this.handleOutcomeAudio(phase, outcome, shiftStats.blackjackHandsPlayed);

    if (this.cashValueEl) {
      this.cashValueEl.textContent = formatCash(cashCents);
    }

    if (this.leaveButtonEl) {
      styleButton(this.leaveButtonEl, phase !== 'player_turn', 'crimson');
    }

    const hideDealerHole = phase === 'player_turn';
    this.renderCards(
      doc,
      this.dealerCardsEl,
      dealerHand,
      hideDealerHole,
      'dealer',
    );
    this.renderCards(doc, this.playerCardsEl, playerHand, false, 'player');

    if (this.dealerTotalEl) {
      if (dealerHand.length === 0) {
        this.dealerTotalEl.textContent = 'Waiting for deal';
      } else if (hideDealerHole) {
        const upcardEval = evaluateHand([dealerHand[0]]);
        this.dealerTotalEl.textContent = `Upcard: ${upcardEval.total}`;
      } else {
        this.dealerTotalEl.textContent = `Total: ${formatHandTotal(dealerHand)}`;
      }
    }

    if (this.playerTotalEl) {
      if (playerHand.length === 0) {
        this.playerTotalEl.textContent = 'Place a wager';
      } else {
        this.playerTotalEl.textContent = `Total: ${formatHandTotal(playerHand)}`;
      }
    }

    this.renderBanner(phase, outcome, betCents, payoutCents, cashCents);

    const betweenHands = phase === 'betting' || phase === 'resolved';
    if (this.wagerRowEl) {
      this.wagerRowEl.style.display = betweenHands ? 'flex' : 'none';
    }
    if (this.actionRowEl) {
      this.actionRowEl.style.display =
        phase === 'player_turn' ? 'flex' : 'none';
    }

    if (betweenHands) {
      for (const entry of this.presetButtons) {
        const canAfford =
          cashCents >= entry.amountCents &&
          entry.amountCents >= MIN_BLACKJACK_BET_CENTS;
        styleButton(entry.button, canAfford, 'gold');
      }

      const allInCents = getAllInBetCents(cashCents);
      this.currentAllInCents = allInCents;
      if (this.allInButtonEl) {
        const canAllIn = allInCents >= MIN_BLACKJACK_BET_CENTS;
        this.allInButtonEl.textContent = canAllIn
          ? `All-In (${formatCash(allInCents)})`
          : 'All-In';
        styleButton(this.allInButtonEl, canAllIn, 'red');
      }

      if (this.lowCashNoteEl) {
        const insufficient = cashCents < MIN_BLACKJACK_BET_CENTS;
        this.lowCashNoteEl.style.display = insufficient ? 'block' : 'none';
        this.lowCashNoteEl.textContent = `Not enough cash to wager (min ${formatCash(MIN_BLACKJACK_BET_CENTS)})`;
      }
    } else {
      if (this.lowCashNoteEl) {
        this.lowCashNoteEl.style.display = 'none';
      }
      if (this.betLabelEl) {
        this.betLabelEl.textContent = `Bet: ${formatCash(betCents)}`;
      }
      if (this.hitButtonEl) {
        styleButton(this.hitButtonEl, true, 'emerald');
      }
      if (this.standButtonEl) {
        styleButton(this.standButtonEl, true, 'gold');
      }
      if (this.doubleButtonEl) {
        const canDouble = playerHand.length === 2 && cashCents >= betCents;
        styleButton(this.doubleButtonEl, canDouble, 'red');
      }
    }
  }

  canClose(state: GameState, playerId: PlayerId): boolean {
    const player = state.players[playerId];
    return player?.blackjack.phase !== 'player_turn';
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.root?.remove();
    this.root = null;
    this.cashValueEl = null;
    this.leaveButtonEl = null;
    this.dealerTotalEl = null;
    this.dealerCardsEl = null;
    this.playerTotalEl = null;
    this.playerCardsEl = null;
    this.bannerEl = null;
    this.wagerRowEl = null;
    this.presetButtons = [];
    this.allInButtonEl = null;
    this.lowCashNoteEl = null;
    this.actionRowEl = null;
    this.betLabelEl = null;
    this.hitButtonEl = null;
    this.standButtonEl = null;
    this.doubleButtonEl = null;

    this.onDispatch = null;
    this.onClose = null;
    this.currentPlayerId = null;
    this.currentAllInCents = 0;
    this.lastObservedHandsPlayed = null;
    this.lastDealerSig = '';
    this.lastPlayerSig = '';
  }

  private buildHeader(doc: Document): HTMLElement {
    const header = doc.createElement('div');
    header.style.cssText = [
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'gap:12px',
      'flex-wrap:wrap',
      'padding-bottom:12px',
      'border-bottom:1px solid rgba(212,175,55,0.35)',
    ].join(';');

    const title = doc.createElement('div');
    title.textContent = 'LUCKY LOUNGE — BLACKJACK';
    title.style.cssText = [
      'font-size:20px',
      'font-weight:800',
      'letter-spacing:1.6px',
      'color:#fcd34d',
      'text-shadow:0 2px 10px rgba(212,175,55,0.35)',
    ].join(';');

    const rightWrap = doc.createElement('div');
    rightWrap.style.cssText = 'display:flex;align-items:center;gap:12px;';

    const cashPill = doc.createElement('div');
    cashPill.style.cssText = [
      'display:flex',
      'align-items:center',
      'gap:6px',
      'padding:6px 12px',
      'border-radius:999px',
      'background:rgba(0,0,0,0.35)',
      'border:1px solid rgba(212,175,55,0.45)',
      'font-size:14px',
      'color:#fde68a',
    ].join(';');
    cashPill.append('Cash: ');

    const cashStrong = doc.createElement('strong');
    cashStrong.textContent = '$0.00';
    cashStrong.style.cssText =
      'color:#fef08a;font-family:"Courier New",Consolas,monospace;font-size:15px;';
    cashPill.appendChild(cashStrong);
    this.cashValueEl = cashStrong;

    const leaveBtn = this.createButton(doc, 'Leave Table (Esc)');
    styleButton(leaveBtn, true, 'crimson');
    leaveBtn.addEventListener('click', () => {
      if (!this.mounted || leaveBtn.disabled) return;
      this.sound.playUiClick();
      this.onClose?.();
    });
    this.leaveButtonEl = leaveBtn;

    rightWrap.append(cashPill, leaveBtn);
    header.append(title, rightWrap);
    return header;
  }

  private buildHandZone(
    doc: Document,
    labelText: string,
    assignRefs: (totalEl: HTMLElement, cardsEl: HTMLElement) => void,
  ): HTMLElement {
    const zone = doc.createElement('div');
    zone.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'gap:10px',
      'padding:14px 16px',
      'border-radius:12px',
      'background:rgba(4,20,12,0.44)',
      'border:1px solid rgba(212,175,55,0.26)',
    ].join(';');

    const zoneHeader = doc.createElement('div');
    zoneHeader.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;gap:12px;';

    const label = doc.createElement('div');
    label.textContent = labelText;
    label.style.cssText =
      'font-size:12px;font-weight:700;letter-spacing:1.8px;color:#facc15;';

    const totalEl = doc.createElement('div');
    totalEl.textContent = '—';
    totalEl.style.cssText =
      'font-size:14px;font-weight:700;color:#fef3c7;font-family:"Courier New",Consolas,monospace;';

    const cardsEl = doc.createElement('div');
    cardsEl.style.cssText = [
      'display:flex',
      'flex-wrap:wrap',
      'align-items:center',
      'justify-content:center',
      'gap:10px',
      'min-height:112px',
    ].join(';');

    zoneHeader.append(label, totalEl);
    zone.append(zoneHeader, cardsEl);
    assignRefs(totalEl, cardsEl);
    return zone;
  }

  private buildControls(doc: Document): HTMLElement {
    const container = doc.createElement('div');
    container.style.cssText =
      'display:flex;flex-direction:column;align-items:center;gap:10px;';

    const wagerRow = doc.createElement('div');
    wagerRow.style.cssText =
      'display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;';

    this.presetButtons = [];
    for (const amountCents of BLACKJACK_BET_PRESETS_CENTS) {
      const btn = this.createButton(doc, formatCash(amountCents));
      styleButton(btn, true, 'gold');
      btn.addEventListener('click', () => {
        if (!this.mounted || btn.disabled || !this.currentPlayerId) return;
        this.sound.playCardDeal();
        this.onDispatch?.({
          type: 'BJ_PLACE_BET',
          playerId: this.currentPlayerId,
          amountCents,
        });
      });
      this.presetButtons.push({ amountCents, button: btn });
      wagerRow.appendChild(btn);
    }

    const allInBtn = this.createButton(doc, 'All-In');
    styleButton(allInBtn, true, 'red');
    allInBtn.addEventListener('click', () => {
      if (
        !this.mounted ||
        allInBtn.disabled ||
        !this.currentPlayerId ||
        this.currentAllInCents < MIN_BLACKJACK_BET_CENTS
      ) {
        return;
      }
      this.sound.playCardDeal();
      this.onDispatch?.({
        type: 'BJ_PLACE_BET',
        playerId: this.currentPlayerId,
        amountCents: this.currentAllInCents,
      });
    });
    this.allInButtonEl = allInBtn;
    wagerRow.appendChild(allInBtn);
    this.wagerRowEl = wagerRow;

    const lowCashNote = doc.createElement('div');
    lowCashNote.style.cssText =
      'display:none;font-size:13px;font-weight:700;color:#fca5a5;text-align:center;';
    this.lowCashNoteEl = lowCashNote;

    const actionRow = doc.createElement('div');
    actionRow.style.cssText =
      'display:none;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;';

    const betLabel = doc.createElement('div');
    betLabel.style.cssText = [
      'padding:8px 14px',
      'border-radius:8px',
      'background:rgba(0,0,0,0.34)',
      'border:1px solid rgba(212,175,55,0.45)',
      'font-size:14px',
      'font-weight:700',
      'color:#fde047',
      'font-family:"Courier New",Consolas,monospace',
    ].join(';');
    this.betLabelEl = betLabel;

    const hitBtn = this.createButton(doc, 'Hit');
    styleButton(hitBtn, true, 'emerald');
    hitBtn.addEventListener('click', () => {
      if (!this.mounted || hitBtn.disabled || !this.currentPlayerId) return;
      this.sound.playCardDeal();
      this.onDispatch?.({ type: 'BJ_HIT', playerId: this.currentPlayerId });
    });
    this.hitButtonEl = hitBtn;

    const standBtn = this.createButton(doc, 'Stand');
    styleButton(standBtn, true, 'gold');
    standBtn.addEventListener('click', () => {
      if (!this.mounted || standBtn.disabled || !this.currentPlayerId) return;
      this.sound.playUiClick();
      this.onDispatch?.({ type: 'BJ_STAND', playerId: this.currentPlayerId });
    });
    this.standButtonEl = standBtn;

    const doubleBtn = this.createButton(doc, 'Double Down');
    styleButton(doubleBtn, true, 'red');
    doubleBtn.addEventListener('click', () => {
      if (!this.mounted || doubleBtn.disabled || !this.currentPlayerId) return;
      this.sound.playCoinInsert();
      this.onDispatch?.({
        type: 'BJ_DOUBLE_DOWN',
        playerId: this.currentPlayerId,
      });
    });
    this.doubleButtonEl = doubleBtn;

    actionRow.append(betLabel, hitBtn, standBtn, doubleBtn);
    this.actionRowEl = actionRow;

    container.append(wagerRow, lowCashNote, actionRow);
    return container;
  }

  private createButton(doc: Document, label: string): HTMLButtonElement {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = [
      'padding:9px 16px',
      'border-radius:8px',
      'border:1px solid #d97706',
      'font-family:inherit',
      'font-size:14px',
      'font-weight:700',
      'letter-spacing:0.4px',
      'transition:transform 0.08s ease,opacity 0.12s ease',
    ].join(';');
    return btn;
  }

  private renderCards(
    doc: Document,
    container: HTMLElement | null,
    cards: Card[],
    hideHoleCards: boolean,
    slot: 'dealer' | 'player',
  ): void {
    if (!container) return;
    const signature = buildHandSignature(cards, hideHoleCards);
    if (slot === 'dealer' && signature === this.lastDealerSig) return;
    if (slot === 'player' && signature === this.lastPlayerSig) return;

    if (slot === 'dealer') {
      this.lastDealerSig = signature;
    } else {
      this.lastPlayerSig = signature;
    }

    if (cards.length === 0) {
      const placeholder = doc.createElement('div');
      placeholder.textContent = 'No cards dealt';
      placeholder.style.cssText =
        'font-size:13px;color:rgba(209,250,229,0.5);font-style:italic;';
      container.replaceChildren(placeholder);
      return;
    }

    const cardNodes = cards.map((card, index) =>
      hideHoleCards && index > 0
        ? createFaceDownCardElement(doc)
        : createFaceUpCardElement(doc, card),
    );
    container.replaceChildren(...cardNodes);
  }

  private renderBanner(
    phase: GameState['players'][string]['blackjack']['phase'],
    outcome: BlackjackOutcome,
    betCents: number,
    payoutCents: number,
    cashCents: number,
  ): void {
    if (!this.bannerEl) return;

    if (phase === 'resolved') {
      this.bannerEl.textContent = formatOutcomeBanner(
        outcome,
        betCents,
        payoutCents,
      );
      if (outcome === 'blackjack' || outcome === 'win') {
        this.bannerEl.style.background = 'rgba(20,83,45,0.65)';
        this.bannerEl.style.borderColor = '#4ade80';
        this.bannerEl.style.color = '#fef08a';
      } else if (outcome === 'push') {
        this.bannerEl.style.background = 'rgba(120,53,15,0.55)';
        this.bannerEl.style.borderColor = '#f59e0b';
        this.bannerEl.style.color = '#fde68a';
      } else {
        this.bannerEl.style.background = 'rgba(127,29,29,0.65)';
        this.bannerEl.style.borderColor = '#f87171';
        this.bannerEl.style.color = '#fecaca';
      }
      return;
    }

    this.bannerEl.style.background = 'rgba(0,0,0,0.28)';
    this.bannerEl.style.borderColor = 'rgba(212,175,55,0.28)';
    this.bannerEl.style.color = '#fde68a';

    if (phase === 'player_turn') {
      this.bannerEl.textContent = 'Your turn — Hit, Stand, or Double Down';
    } else if (cashCents < MIN_BLACKJACK_BET_CENTS) {
      this.bannerEl.textContent = 'Table open — insufficient cash';
    } else {
      this.bannerEl.textContent = 'Choose a wager below to deal';
    }
  }

  private handleOutcomeAudio(
    phase: GameState['players'][string]['blackjack']['phase'],
    outcome: BlackjackOutcome,
    handsPlayed: number,
  ): void {
    if (this.lastObservedHandsPlayed === null) {
      this.lastObservedHandsPlayed = handsPlayed;
      return;
    }

    if (handsPlayed < this.lastObservedHandsPlayed) {
      this.lastObservedHandsPlayed = handsPlayed;
      return;
    }

    if (handsPlayed > this.lastObservedHandsPlayed) {
      this.lastObservedHandsPlayed = handsPlayed;
      if (phase === 'resolved') {
        if (outcome === 'blackjack' || outcome === 'win') {
          this.sound.playWin();
        } else if (outcome === 'lose') {
          this.sound.playLose();
        }
      }
    }
  }
}
