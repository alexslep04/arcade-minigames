import type { SoundManager } from '../audio/sfx';
import type { NpcPocket } from '../sim/types';
import { guardKeyZones, pickpocketZones, type PickpocketZone } from '../sim/crime';
import type { MinigameController } from './types';

/** Zones narrower than this (% of the track) cannot fit a label. */
const MIN_LABEL_WIDTH_PERCENT = 12;
/**
 * A press counts every zone the marker crossed in the last frame, up to this
 * long a frame: the guard's 3 % key zone is about 21 ms of travel, less than a
 * 30 fps frame, so sampling only where the frame ended would skip it.
 */
const PRESS_SWEEP_SECONDS = 1 / 20;

/** Where the marker is (0–100 %) at a point of its 200 % out-and-back travel. */
function positionAt(travel: number): number {
  const t = ((travel % 200) + 200) % 200;
  return Math.min(t, 200 - t);
}

/** The track span (lo–hi %) the marker covered going from `from` to `to` in travel (to - from < 100). */
function sweptSpan(from: number, to: number): [number, number] {
  const a = positionAt(from);
  const b = positionAt(to);
  let lo = Math.min(a, b);
  let hi = Math.max(a, b);
  // It turned at an end of the track on the way.
  for (const turn of [0, 100, 200]) {
    if (from < turn && turn < to) {
      if (turn === 100) hi = 100;
      else lo = 0;
    }
  }
  return [lo, hi];
}

/** The best prize of any zone the span touches; a zero-width span is the zone it sits in. */
function bestPrize(zones: readonly PickpocketZone[], [lo, hi]: [number, number]): number {
  let best = 0;
  let start = 0;
  for (const { end, prize } of zones) {
    if (start <= hi && lo < end) best = Math.max(best, prize);
    start = end;
  }
  return best;
}

interface Options {
  /** A customer's pocket, or a guard's security room key (V3C2 §3.3). */
  target: { kind: 'customer'; pocket: NpcPocket; distracted: boolean } | { kind: 'guard' };
  stickyFingersLevel: number;
  /** Multiplies the marker's speed (Steady Cola); 1 by default. */
  markerSpeedScale?: number;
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
  /** What the marker covered in the last frame: a press resolves against it. */
  private swept: [number, number] = [0, 0];
  private zone = 0;
  private readonly layout;

  constructor(
    private readonly sound: SoundManager,
    private readonly options: Options,
    private readonly finish: (percent: number | null) => void,
  ) {
    const { target, stickyFingersLevel, markerSpeedScale = 1 } = options;
    const layout = target.kind === 'guard'
      ? guardKeyZones(stickyFingersLevel)
      : pickpocketZones(target.distracted, stickyFingersLevel);
    this.layout = { ...layout, markerSpeed: layout.markerSpeed * markerSpeedScale };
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
    const step = dt * this.layout.markerSpeed;
    const end = this.travel + step;
    this.swept = sweptSpan(end - Math.min(step, PRESS_SWEEP_SECONDS * this.layout.markerSpeed), end);
    this.travel = end % 200;
    this.position = positionAt(this.travel);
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
    // Frame-rate independent: any zone the marker crossed since the last frame counts.
    const prize = bestPrize(this.layout.zones, this.swept);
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
