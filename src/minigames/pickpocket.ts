import type { SoundManager } from '../audio/sfx';
import type { GuardLoot, NpcPocket } from '../sim/types';
import { pickpocketMarkerSpeed, pickpocketZones, type GuardBarZone } from '../sim/crime';
import type { MinigameController } from './types';

/** Zones narrower than this (% of the track) cannot fit a label. */
const MIN_LABEL_WIDTH_PERCENT = 12;
/**
 * A press counts every zone the marker crossed in the last frame, up to this
 * long a frame: the guard's 6 % keycard zone is about 43 ms of travel, less than
 * one slow frame, so sampling only where the frame ended could skip it.
 */
const PRESS_SWEEP_SECONDS = 1 / 20;

/** What a press lands on: the % of a customer's pocket, or a guard bar's zone. */
type LiftResult = number | GuardLoot;
/** One zone of the track: `end` is its right edge in % of the track. */
interface TrackZone { end: number; result: LiftResult; label: string; className: string }

const LOOT_LABELS: Record<GuardLoot, string> = { bust: 'Busted', radio: 'Radio', keycard: 'Keycard', cash: 'Cash' };
/** Which zone a press across several takes; a customer's prizes rank by their size. */
const LOOT_RANK: Record<GuardLoot, number> = { bust: 0, radio: 1, cash: 2, keycard: 3 };
const rankOf = (result: LiftResult): number => (typeof result === 'number' ? result : LOOT_RANK[result]);
const lootClass = (loot: GuardLoot): string => `pocket-zone--${loot}`;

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

/** The best result of any zone the span touches; a zero-width span is the zone it sits in. */
function bestResult(zones: readonly TrackZone[], [lo, hi]: [number, number]): LiftResult {
  // Every track starts with a bust.
  let best = zones[0].result;
  let start = 0;
  for (const { end, result } of zones) {
    if (start <= hi && lo < end && rankOf(result) > rankOf(best)) best = result;
    start = end;
  }
  return best;
}

interface Options {
  /** A customer's pocket, or a guard's or a worker's one bar of loot (V4 E3). */
  target: { kind: 'customer'; pocket: NpcPocket; distracted: boolean } | { kind: 'guard' | 'worker'; zones: GuardBarZone[] };
  stickyFingersLevel: number;
  /** Multiplies the marker's speed (Steady Cola); 1 by default. */
  markerSpeedScale?: number;
  /** Widens a customer's prize zones (an outage); 1 by default. A guard's zones come already widened. */
  zoneScale?: number;
}

function titleOf(target: Options['target']): string {
  if (target.kind !== 'customer') return target.kind === 'guard' ? 'Security Guard' : 'Maintenance Worker';
  const { pocket, distracted } = target;
  const loot = pocket.kind === 'cash' ? '$' + (pocket.amount / 100).toFixed(2) : pocket.amount + ' tickets';
  return loot + (distracted ? ' (Distracted)' : '');
}

function trackZones({ target, stickyFingersLevel, zoneScale }: Options): TrackZone[] {
  if (target.kind !== 'customer') {
    return target.zones.map(({ end, loot }) => (
      { end, result: loot, label: LOOT_LABELS[loot], className: lootClass(loot) }
    ));
  }
  return pickpocketZones(target.distracted, stickyFingersLevel, zoneScale).zones.map(({ end, prize }) => (
    { end, result: prize, label: prize ? prize + '%' : 'Busted', className: '' }
  ));
}

export class PickpocketMinigame implements MinigameController {
  private root?: HTMLElement;
  private marker?: HTMLElement;
  private travel = 0;
  private position = 0;
  /** What the marker covered in the last frame: a press resolves against it. */
  private swept: [number, number] = [0, 0];
  private zone = 0;
  private readonly zones: TrackZone[];
  private readonly markerSpeed: number;

  constructor(
    private readonly sound: SoundManager,
    private readonly options: Options,
    /** The customer's prize %, the guard's loot, or null on Esc. */
    private readonly finish: (result: LiftResult | null) => void,
  ) {
    const { target, stickyFingersLevel, markerSpeedScale = 1 } = options;
    this.zones = trackZones(options);
    const distracted = target.kind === 'customer' && target.distracted;
    this.markerSpeed = pickpocketMarkerSpeed(distracted, stickyFingersLevel) * markerSpeedScale;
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
    for (const { end, label, className } of this.zones) {
      const zone = doc.createElement('span');
      zone.className = className;
      const width = end - start;
      zone.style.width = width + '%';
      if (width >= MIN_LABEL_WIDTH_PERCENT) zone.textContent = label;
      track.append(zone);
      start = end;
    }
    this.marker = doc.createElement('i');
    track.append(this.marker);
    const hint = doc.createElement('span');
    hint.textContent = 'SPACE to grab / ESC to cancel';
    panel.append(title, track);
    const { target } = this.options;
    if (target.kind !== 'customer') panel.append(this.legend(doc, target.zones));
    panel.append(hint);
    root.append(panel);
    container.append(root);
    this.travel = 0;
    this.zone = 0;
    this.update(0);
    doc.defaultView?.addEventListener('keydown', this.down);
  }

  /** Names the loot zones by colour, left to right: most are too narrow to hold a label. */
  private legend(doc: Document, zones: readonly GuardBarZone[]): HTMLElement {
    const legend = doc.createElement('div');
    legend.className = 'pocket-legend';
    zones.map(({ loot }) => loot).filter((loot) => loot !== 'bust').forEach((loot, i) => {
      if (i > 0) {
        const dot = doc.createElement('span');
        dot.textContent = ' · ';
        legend.append(dot);
      }
      const name = doc.createElement('b');
      name.className = lootClass(loot);
      name.textContent = LOOT_LABELS[loot];
      legend.append(name);
    });
    return legend;
  }

  update(dt: number) {
    if (!this.marker) return;
    const step = dt * this.markerSpeed;
    const end = this.travel + step;
    this.swept = sweptSpan(end - Math.min(step, PRESS_SWEEP_SECONDS * this.markerSpeed), end);
    this.travel = end % 200;
    this.position = positionAt(this.travel);
    this.marker.style.left = this.position + '%';
    const zone = this.zones.findIndex(({ end }) => this.position < end);
    if (zone >= 0 && zone !== this.zone) {
      this.zone = zone;
      this.sound.playLiftTick();
    }
  }

  private down = (event: KeyboardEvent) => {
    if (!this.root || event.repeat || event.code !== 'Space') return;
    event.preventDefault();
    // Frame-rate independent: any zone the marker crossed since the last frame counts.
    const result = bestResult(this.zones, this.swept);
    if (rankOf(result) > 0) this.sound.playCoinInsert();
    else this.sound.playFumble();
    this.unmount();
    this.finish(result);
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
