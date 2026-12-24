import type { NpcPocket } from '../sim/types';
import { stealCapPercent } from '../sim/crime';
import type { MinigameController } from './types';

interface Options {
  pocket: NpcPocket;
  distracted: boolean;
  stickyFingersLevel: number;
}

export class PickpocketMinigame implements MinigameController {
  private root?: HTMLElement;
  private marker?: HTMLElement;
  private travel = 0;
  private position = 0;
  private readonly zones;

  constructor(private readonly options: Options, private readonly finish: (percent: number | null) => void) {
    const cap = stealCapPercent(options.stickyFingersLevel);
    const edge = options.distracted ? 18 : 28;
    const half = Math.floor(cap / 2);
    this.zones = [
      { end: edge, prize: 0 },
      { end: edge + 16, prize: half },
      { end: 84 - edge, prize: cap },
      { end: 100 - edge, prize: half },
      { end: 100, prize: 0 },
    ];
  }

  mount(container: HTMLElement) {
    this.unmount();
    const doc = container.ownerDocument;
    const root = this.root = doc.createElement('div');
    root.className = 'stealth-overlay';
    const panel = doc.createElement('section');
    panel.className = 'stealth-panel';
    const title = doc.createElement('strong');
    const { pocket, distracted } = this.options;
    const loot = pocket.kind === 'cash' ? '$' + (pocket.amount / 100).toFixed(2) : pocket.amount + ' tickets';
    title.textContent = 'Pickpocket / ' + loot + (distracted ? ' (Distracted)' : '');
    const track = doc.createElement('div');
    track.className = 'pocket-track';
    let start = 0;
    for (const { end, prize } of this.zones) {
      const zone = doc.createElement('span');
      zone.style.width = end - start + '%';
      zone.textContent = prize ? prize + '%' : 'Busted';
      track.append(zone);
      start = end;
    }
    this.marker = doc.createElement('i');
    track.append(this.marker);
    const hint = doc.createElement('span');
    hint.textContent = 'SPACE to grab / ESC to cancel';
    panel.append(title, track, hint);
    root.append(panel);
    container.append(root);
    this.travel = 0;
    this.update(0);
    doc.defaultView?.addEventListener('keydown', this.down);
  }

  update(dt: number) {
    if (!this.marker) return;
    this.travel = (this.travel + dt * (this.options.distracted ? 90 : 140)) % 200;
    this.position = Math.min(this.travel, 200 - this.travel);
    this.marker.style.left = this.position + '%';
  }

  private down = (event: KeyboardEvent) => {
    if (!this.root || event.repeat || event.code !== 'Space') return;
    event.preventDefault();
    const prize = this.zones.find(zone => this.position < zone.end)?.prize ?? 0;
    this.unmount();
    this.finish(prize);
  };

  handleEscape() {
    if (!this.root) return;
    this.unmount();
    this.finish(null);
  }

  forceEnd() {
    this.unmount();
    return { baseTickets: 0, completedNaturally: false };
  }

  unmount() {
    this.root?.ownerDocument.defaultView?.removeEventListener('keydown', this.down);
    this.root?.remove();
    this.root = this.marker = undefined;
  }

  getDisplayCanvas() { return null; }
}
