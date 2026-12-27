/**
 * Dealing with Dez: the open window, each deal struck in it, and the refusal
 * that follows the guards while it is open.
 */
import { COUNTERFEIT_LABEL, LOCAL_PLAYER_ID } from './sim/config';
import { OVERRIDE_CARD_LABEL } from './sim/equipment';
import { TIPS } from './sim/tips';
import type { Action, GameState } from './sim/types';
import type { StealthOverlay } from './stealthFlow';
import { FenceModal } from './ui/fenceModal';
import { buildFenceView, type FenceDealAction, type FenceView } from './ui/fenceModel';

export interface FenceDeps {
  getState(): GameState;
  applyAction(action: Action): GameState;
  /** Whether any guard has line of sight to the player right now. */
  guardSees(): boolean;
  toast(message: string, durationMs?: number): void;
  sound: { playCoinInsert(): void; playCorrect(): void; playWrong(): void };
}

function boughtToast(item: Extract<FenceDealAction, { type: 'FENCE_BUY' }>['item']): string {
  switch (item.kind) {
    case 'disguise': return 'Dez: "Looks good on you." Change into it in any restroom.';
    case 'card': return `${OVERRIDE_CARD_LABEL} bought. It's in your Pockets.`;
    case 'counterfeits':
      return `${item.count.toLocaleString()} ${COUNTERFEIT_LABEL} bought. They're in your Pockets.`;
    case 'tip':
      return `${TIPS.find(({ id }) => id === item.tipId)?.title}: read it again in Dez's Tips.`;
  }
}

export class FenceOverlay implements StealthOverlay {
  private readonly modal = new FenceModal();
  /** What the view on screen was built from, and that view as text. */
  private seen: { player: unknown; fence: unknown; guardSees: boolean } | null = null;
  private shown = '';

  constructor(private readonly deps: FenceDeps, private readonly onClose: () => void) {}

  mount(container: HTMLElement): void {
    const view = this.nextView();
    if (view) this.modal.mount(container, view, (action) => this.deal(action), this.onClose);
  }

  /** Call every frame: redraws only when the view changed, so no press is lost to a redraw. */
  update(): void {
    const view = this.nextView();
    if (view) this.modal.refresh(view);
  }

  handleEscape(): void { this.modal.handleEscape(); }

  unmount(): void { this.modal.unmount(); }

  /** The view to show, or null while the one on screen still holds. */
  private nextView(): FenceView | null {
    const state = this.deps.getState();
    const player = state.players[LOCAL_PLAYER_ID];
    const guardSees = this.deps.guardSees();
    const { seen } = this;
    if (seen && seen.player === player && seen.fence === state.fence && seen.guardSees === guardSees) return null;
    this.seen = { player, fence: state.fence, guardSees };
    const view = buildFenceView(state, LOCAL_PLAYER_ID, guardSees);
    const text = JSON.stringify(view);
    if (text === this.shown) return null;
    this.shown = text;
    return view;
  }

  private deal(action: FenceDealAction): void {
    const { deps } = this;
    const before = deps.getState();
    // Asked again at the click: a guard may have appeared since the last frame.
    const after = deps.applyAction({ ...action, playerId: LOCAL_PLAYER_ID, guardSees: deps.guardSees() });
    if (after === before) {
      deps.sound.playWrong();
    } else if (action.type === 'FENCE_SELL') {
      deps.sound.playCoinInsert();
    } else {
      deps.sound.playCorrect();
      deps.toast(boughtToast(action.item), 4500);
    }
    this.update();
  }
}
