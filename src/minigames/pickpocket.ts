import type { SoundManager } from '../audio/sfx';
import type { NpcPocket } from '../sim/types';
import { guardKeyZones, pickpocketZones } from '../sim/crime';
import type { MinigameController } from './types';

/** Zones narrower than this (% of the track) cannot fit a label. */
const MIN_LABEL_WIDTH_PERCENT = 12;

interface Options {
  /** A customer's pocket, or a guard's security room key (V3C2 §3.3). */
  target: { kind: 'customer'; pocket: NpcPocket; distracted: boolean } | { kind: 'guard' };
  stickyFingersLevel: number;
}

function titleOf(target: Options['target']): string {
  if (target.kind === 'guard') return 'Security Room Key';
  const { pocket, distracted } = target;
  const loot = pocket.kind === 'cash' ? '$' + (pocket.amount / 100).toFixed(2) : pocket.amount + ' tickets';
  return loot + (distracted ? ' (Distracted)' : '');
}

export class PickpocketMinigame implements MinigameController {
  private root?: HTMLElement;
  private marker?: HTMLElement;
  private travel = 0;
  private position = 0;
  private zone = 0;
  private readonly layout;

  constructor(
    private readonly sound: SoundManager,
    private readonly options: Options,
    private readonly finish: (percent: number | null) => void,
  ) {
    const { target, stickyFingersLevel } = options;
    this.layout = target.kind === 'guard'
      ? guardKeyZones(stickyFingersLevel)
      : pickpocketZones(target.distracted, stickyFingersLevel);
  }

  mount(container: HTMLElement) {
    this.unmount();
    const doc = container.ownerDocument;
    const root = this.root = doc.createElement('div');
    root.className = 'stealth-overlay';
    const panel = doc.createElement('section');
    panel.className = 'stealth-panel';
    const title = doc.createElement('strong');
    title.textContent = 'Pickpocket / ' + titleOf(this.options.target);
    const track = doc.createElement('div');
    track.className = 'pocket-track';
    let start = 0;
    for (const { end, prize } of this.layout.zones) {
      const zone = doc.createElement('span');
      const width = end - start;
      zone.style.width = width + '%';
      if (width >= MIN_LABEL_WIDTH_PERCENT) zone.textContent = prize ? prize + '%' : 'Busted';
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
    this.zone = 0;
    this.update(0);
    doc.defaultView?.addEventListener('keydown', this.down);
  }

  update(dt: number) {
    if (!this.marker) return;
    this.travel = (this.travel + dt * this.layout.markerSpeed) % 200;
    this.position = Math.min(this.travel, 200 - this.travel);
    this.marker.style.left = this.position + '%';
    const zone = this.layout.zones.findIndex(({ end }) => this.position < end);
    if (zone >= 0 && zone !== this.zone) {
      this.zone = zone;
      this.sound.playLiftTick();
    }
  }

  private down = (event: KeyboardEvent) => {
    if (!this.root || event.repeat || event.code !== 'Space') return;
    event.preventDefault();
    const prize = this.layout.zones.find(zone => this.position < zone.end)?.prize ?? 0;
    if (prize > 0) this.sound.playCoinInsert();
    else this.sound.playFumble();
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
