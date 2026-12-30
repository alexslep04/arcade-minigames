/** Spill decals, Token Tap glasses, and the marks on bins, soap dispensers, toilets and cabinets. All collider-free. */
import * as THREE from 'three';
import { countedJobs } from '../sim/jobs';
import type { JobType, ShiftJob, ShiftJobsState } from '../sim/types';
import type { InteractableId, InteractableManager } from './interactables';
import {
  GLASSES_SETS,
  SOAP_DISPENSERS,
  SPILL_SPOTS,
  TOILET_SPOTS,
  TRASH_BINS,
  type SpillArea,
} from './jobSpots';
import { bobMarker, CABINET_STATUS_LAYOUT } from './cabinetStatus';
import { STALL_LOCAL } from './stallLayout';
import { keepLit } from './lighting';

/** Height of the floor overlay drawn in each spill area (bar boards, restroom tiles). */
const FLOOR_OVERLAY_Y: Record<SpillArea, number> = { bar: 0.007, restrooms: 0.008, snack: 0 };
const DECAL_LIFT_M = 0.002;
const SPILL_RADIUS_M = 0.42;
const GLASS_HEIGHT_M = 0.12;

/** The gold sparkle over a marked bin, scattered within 0.2 m of its middle. */
const SPARKLE_Y = 1.05;
const SPARKLE_SIZE_M = 0.12;
const SPARKLE_POINTS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0.02, 0], [0.13, 0.06, 0.05], [-0.12, 0.09, 0.07], [0.05, 0.16, -0.08], [-0.06, -0.15, 0.09],
  [0.15, -0.08, -0.07], [-0.16, -0.05, -0.06], [-0.03, 0.12, 0.13], [0.07, -0.12, 0.12], [-0.05, 0.03, -0.17],
];
/** Encloses the bin, lid included. */
const BIN_HIT = { w: 0.56, h: 0.9, d: 0.56 } as const;

const BOTTLE = { r: 0.04, h: 0.16 } as const;
/** Top of the vanity counters the bottles stand on. */
const COUNTER_TOP_Y = 0.86;
const DISPENSER_HIT_RADIUS_M = 0.14;
const EMPTY_TAG = { w: 0.24, h: 0.08, lift: 0.2 } as const;

/** Local z runs along the stall, toward its door. */
const TOILET_HIT = { across: 0.6, h: 0.9, along: 0.7 } as const;
const OUT_OF_ORDER_PLATE = { w: 0.5, h: 0.16, y: 2.25, along: STALL_LOCAL.frontZ + 0.02 } as const;

/** Where the repair wrench floats on a cabinet, which no roll job shares. */
const TICKET_ROLL_MARK = { y: CABINET_STATUS_LAYOUT.wrenchY, z: CABINET_STATUS_LAYOUT.wrenchZ } as const;

const CARD_PX_PER_M = 1000;

function canvasTexture(
  width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** White capitals on a red card of `w` x `h` metres. */
function cardTexture(text: string, { w, h }: { w: number; h: number }): THREE.CanvasTexture {
  const width = Math.round(w * CARD_PX_PER_M);
  const height = Math.round(h * CARD_PX_PER_M);
  return canvasTexture(width, height, (ctx) => {
    ctx.fillStyle = '#c1121f';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.strokeRect(5, 5, width - 10, height - 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(height * 0.6)}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, width / 2, height / 2, width - 28);
  });
}

/** A white four-pointed star on nothing, tinted by its material. */
function starTexture(): THREE.CanvasTexture {
  const size = 64;
  return canvasTexture(size, size, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = (i % 2 === 0 ? 0.48 : 0.12) * size;
      const angle = (i * Math.PI) / 4;
      const x = size / 2 + r * Math.cos(angle);
      const y = size / 2 + r * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  });
}

/** A flat roll of tickets, its hole in the middle and its loose end hanging from the right. */
function createTicketRollGeometry(): THREE.ExtrudeGeometry {
  const roll = new THREE.Shape();
  roll.moveTo(0.14, 0);
  roll.absarc(0, 0, 0.14, 0, Math.PI * 1.75, false);
  roll.lineTo(0.099, -0.2);
  roll.lineTo(0.14, -0.2);
  roll.closePath();
  roll.holes.push(new THREE.Path().absarc(0, 0, 0.05, 0, Math.PI * 2, true));
  const geometry = new THREE.ExtrudeGeometry(roll, { depth: 0.04, bevelEnabled: false });
  geometry.translate(0, 0, -0.02);
  return geometry;
}

interface Prop {
  id: InteractableId;
  /** Shown only while marked. */
  object: THREE.Object3D;
  /** What the crosshair aims at. */
  target: THREE.Object3D;
}

/**
 * Every candidate prop is built once from shared geometries and materials;
 * `sync` only shows and registers the ones the open jobs call for. Hidden props
 * are unregistered, because the interaction raycast ignores visibility.
 */
export class JobProps {
  private readonly spillGeometry = new THREE.CircleGeometry(SPILL_RADIUS_M, 24);
  private readonly spillMaterial = new THREE.MeshBasicMaterial({
    color: 0xd9963f,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  private readonly glassGeometry = new THREE.CylinderGeometry(0.045, 0.034, GLASS_HEIGHT_M, 12);
  private readonly glassMaterial = new THREE.MeshStandardMaterial({
    color: 0xbdf3ff,
    emissive: 0x36d6ff,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.85,
  });
  /** Never drawn: makes the small props easy to aim at. */
  private readonly glassHitGeometry = new THREE.CylinderGeometry(0.1, 0.1, 0.2, 8);
  private readonly hitMaterial = new THREE.MeshBasicMaterial({ visible: false });

  private readonly sparkleGeometry = new THREE.BufferGeometry().setAttribute(
    'position', new THREE.Float32BufferAttribute(SPARKLE_POINTS.flat(), 3));
  private readonly sparkleTexture = starTexture();
  private readonly sparkleMaterial = new THREE.PointsMaterial({
    color: 0xffd700,
    map: this.sparkleTexture,
    size: SPARKLE_SIZE_M,
    transparent: true,
    depthWrite: false,
  });
  private readonly binHitGeometry = new THREE.BoxGeometry(BIN_HIT.w, BIN_HIT.h, BIN_HIT.d);

  private readonly bottleGeometry = new THREE.CylinderGeometry(BOTTLE.r, BOTTLE.r, BOTTLE.h, 14);
  private readonly pumpGeometry = new THREE.BoxGeometry(0.018, 0.03, 0.05);
  private readonly bottleMaterial = new THREE.MeshStandardMaterial({ color: 0x7fd8e8, roughness: 0.3 });
  private readonly emptyBottleMaterial = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.3 });
  private readonly pumpMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.4 });
  private readonly tagGeometry = new THREE.PlaneGeometry(EMPTY_TAG.w, EMPTY_TAG.h);
  private readonly tagTexture = cardTexture('EMPTY', EMPTY_TAG);
  private readonly tagMaterial = new THREE.MeshBasicMaterial({ map: this.tagTexture });
  private readonly dispenserHitGeometry = new THREE.SphereGeometry(DISPENSER_HIT_RADIUS_M, 10, 8);

  private readonly plateGeometry = new THREE.PlaneGeometry(OUT_OF_ORDER_PLATE.w, OUT_OF_ORDER_PLATE.h);
  private readonly plateTexture = cardTexture('OUT OF ORDER', OUT_OF_ORDER_PLATE);
  private readonly plateMaterial = new THREE.MeshBasicMaterial({ map: this.plateTexture });
  private readonly toiletHitGeometry = new THREE.BoxGeometry(TOILET_HIT.across, TOILET_HIT.h, TOILET_HIT.along);

  private readonly ticketRollGeometry = createTicketRollGeometry();
  /** The repair wrench's yellow. */
  private readonly ticketRollMaterial = new THREE.MeshBasicMaterial({ color: 0xffd60a });

  private readonly spills: Prop[];
  private readonly glasses: Prop[][];
  private readonly bins: Prop[];
  private readonly dispensers: { stand: THREE.Group; bottle: THREE.Mesh; tag: Prop }[];
  private readonly toilets: Prop[];
  /** By cabinet slot. Only marks: the cabinet itself is what the crosshair aims at. */
  private readonly ticketRolls: THREE.Mesh[];
  private seen: string | null = null;
  /** The sim only counts glasses, so which ones are gone is remembered here. */
  private readonly picked = new Set<Prop>();
  private listKey = '';

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly interactables: InteractableManager,
    /** Where each cabinet slot stands, facing local +Z. */
    cabinetSlots: readonly { x: number; z: number; rotY: number }[] = [],
  ) {
    for (const sign of [this.tagMaterial, this.plateMaterial, this.ticketRollMaterial]) keepLit(sign);
    this.spills = SPILL_SPOTS.map(({ x, z, area }, n) => {
      const decal = new THREE.Mesh(this.spillGeometry, this.spillMaterial);
      decal.rotation.x = -Math.PI / 2;
      decal.scale.set(1.15, 0.8, 1);
      decal.position.set(x, FLOOR_OVERLAY_Y[area] + DECAL_LIFT_M, z);
      return this.addHidden(`spill_${n}`, decal);
    });
    this.glasses = GLASSES_SETS.map((set, s) => set.map(({ x, y, z }, k) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      const glass = new THREE.Mesh(this.glassGeometry, this.glassMaterial);
      const hit = new THREE.Mesh(this.glassHitGeometry, this.hitMaterial);
      glass.position.y = GLASS_HEIGHT_M / 2;
      hit.position.y = 0.1;
      group.add(glass, hit);
      return this.addHidden(`glass_${s}_${k}`, group);
    }));
    this.bins = TRASH_BINS.map(({ x, z }, n) => {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const sparkle = new THREE.Points(this.sparkleGeometry, this.sparkleMaterial);
      sparkle.name = 'trash_sparkle';
      sparkle.position.y = SPARKLE_Y;
      const hit = this.hitVolume(this.binHitGeometry, BIN_HIT.h / 2);
      group.add(sparkle, hit);
      return this.addHidden(`trash_bin_${n}`, group, hit);
    });
    this.dispensers = SOAP_DISPENSERS.map((spot, n) => this.buildDispenser(spot, n));
    this.toilets = TOILET_SPOTS.map(({ x, z, restroom }, n) => {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      // Local +Z toward the stall door: +X in the West restroom, -Z in the South one.
      group.rotation.y = restroom === 'south' ? Math.PI : Math.PI / 2;
      const plate = new THREE.Mesh(this.plateGeometry, this.plateMaterial);
      plate.name = 'toilet_out_of_order';
      plate.position.set(0, OUT_OF_ORDER_PLATE.y, OUT_OF_ORDER_PLATE.along - STALL_LOCAL.toiletZ);
      const hit = this.hitVolume(this.toiletHitGeometry, TOILET_HIT.h / 2);
      group.add(plate, hit);
      return this.addHidden(`toilet_${n}`, group, hit);
    });
    this.ticketRolls = cabinetSlots.map(({ x, z, rotY }, slot) => {
      const mark = new THREE.Mesh(this.ticketRollGeometry, this.ticketRollMaterial);
      mark.name = `ticket_roll_mark_${slot}`;
      mark.position.set(
        x + Math.sin(rotY) * TICKET_ROLL_MARK.z, TICKET_ROLL_MARK.y, z + Math.cos(rotY) * TICKET_ROLL_MARK.z);
      mark.rotation.y = rotY;
      mark.visible = false;
      mark.raycast = () => {};
      bobMarker(mark, TICKET_ROLL_MARK.y, slot);
      this.scene.add(mark);
      return mark;
    });
  }

  /** A pump bottle that always stands on its counter; only the EMPTY tag comes and goes. */
  private buildDispenser(
    { x, y, z, restroom }: (typeof SOAP_DISPENSERS)[number], n: number,
  ): { stand: THREE.Group; bottle: THREE.Mesh; tag: Prop } {
    const id = `soap_dispenser_${n}` as const;
    const stand = new THREE.Group();
    stand.name = id;
    stand.position.set(x, y, z);
    // Local +Z toward whoever stands at the sink.
    stand.rotation.y = restroom === 'south' ? 0 : -Math.PI / 2;
    const bottle = new THREE.Mesh(this.bottleGeometry, this.bottleMaterial);
    bottle.name = 'soap_bottle';
    bottle.position.y = COUNTER_TOP_Y + BOTTLE.h / 2 - y;
    const pump = new THREE.Mesh(this.pumpGeometry, this.pumpMaterial);
    pump.position.set(0, bottle.position.y + BOTTLE.h / 2 + 0.015, 0.012);
    const tag = new THREE.Mesh(this.tagGeometry, this.tagMaterial);
    tag.name = 'soap_empty_tag';
    tag.position.y = EMPTY_TAG.lift;
    tag.visible = false;
    const hit = this.hitVolume(this.dispenserHitGeometry, 0);
    stand.add(bottle, pump, tag, hit);
    this.scene.add(stand);
    return { stand, bottle, tag: { id, object: tag, target: hit } };
  }

  private hitVolume(geometry: THREE.BufferGeometry, y: number): THREE.Mesh {
    const hit = new THREE.Mesh(geometry, this.hitMaterial);
    hit.name = 'job_hit';
    hit.position.y = y;
    return hit;
  }

  /** Takes glass `index` of a set off its table; false if it is not there. */
  pickGlass(set: number, index: number): boolean {
    const glass = this.glasses[set]?.[index];
    if (!glass?.object.visible || this.picked.has(glass)) return false;
    this.picked.add(glass);
    this.seen = null;
    return true;
  }

  /** Shows the props of the open jobs; cheap to call every frame. */
  sync(jobs: ShiftJobsState): void {
    const glassesJobs = jobs.list.filter((j) => j.type === 'collect_glasses');
    const collected = glassesJobs.reduce((sum, j) => sum + j.progress, 0);
    this.forgetStalePicks(jobs, collected);
    const open = jobs.list.filter((j) => j.status === 'open');
    const signature = open.map((j) => `${j.type}:${j.target}:${j.progress}`).join();
    if (signature === this.seen) return;
    this.seen = signature;
    const isOpen = (type: JobType, target: number) => open.some((j) => j.type === type && j.target === target);
    this.spills.forEach((prop, n) => this.setShown(prop, isOpen('clean_spill', n)));
    // Once its bag is out, a bin has nothing left to pull.
    this.bins.forEach((prop, n) => this.setShown(prop,
      open.some((j) => j.type === 'take_trash' && j.target === n && j.progress === 0)));
    this.dispensers.forEach(({ bottle, tag }, n) => {
      const empty = isOpen('refill_soap', n);
      bottle.material = empty ? this.emptyBottleMaterial : this.bottleMaterial;
      this.setShown(tag, empty);
    });
    this.toilets.forEach((prop, n) => this.setShown(prop, isOpen('unclog_toilet', n)));
    this.ticketRolls.forEach((mark, slot) => { mark.visible = isOpen('load_ticket_rolls', slot); });
    this.syncGlasses(glassesJobs, collected);
  }

  /** Any glass counts toward any glasses job, so every job's set stays out until the last one is done. */
  private syncGlasses(jobs: readonly ShiftJob[], collected: number): void {
    const wanted = jobs.some((j) => j.status === 'open');
    const left = wanted
      ? jobs.flatMap((j) => this.glasses[j.target] ?? []).filter((prop) => !this.picked.has(prop))
      : [];
    // Progress with no pick behind it hides the rest in list order.
    const out = new Set(left.slice(collected - this.picked.size));
    for (const prop of this.glasses.flat()) this.setShown(prop, out.has(prop));
  }

  /**
   * A new job list, or a count below the picks (a new shift), starts over. The
   * extra job comes and goes mid-shift, so it is no sign of a new list.
   */
  private forgetStalePicks(jobs: ShiftJobsState, collected: number): void {
    const listKey = countedJobs(jobs).map((j) => `${j.id}:${j.type}:${j.target}`).join();
    if (listKey !== this.listKey) {
      this.listKey = listKey;
      this.picked.clear();
      this.seen = null;
      return;
    }
    if (this.picked.size <= collected) return;
    this.picked.clear();
    this.seen = null;
  }

  dispose(): void {
    for (const prop of [...this.spills, ...this.glasses.flat(), ...this.bins, ...this.toilets]) {
      this.setShown(prop, false);
      prop.object.removeFromParent();
    }
    for (const { stand, tag } of this.dispensers) {
      this.setShown(tag, false);
      stand.removeFromParent();
    }
    for (const mark of this.ticketRolls) mark.removeFromParent();
    this.seen = null;
    for (const resource of [
      this.spillGeometry, this.spillMaterial, this.glassGeometry, this.glassMaterial,
      this.glassHitGeometry, this.hitMaterial,
      this.sparkleGeometry, this.sparkleMaterial, this.sparkleTexture, this.binHitGeometry,
      this.bottleGeometry, this.pumpGeometry, this.bottleMaterial, this.emptyBottleMaterial, this.pumpMaterial,
      this.tagGeometry, this.tagMaterial, this.tagTexture, this.dispenserHitGeometry,
      this.plateGeometry, this.plateMaterial, this.plateTexture, this.toiletHitGeometry,
      this.ticketRollGeometry, this.ticketRollMaterial,
    ]) resource.dispose();
  }

  private addHidden(id: InteractableId, object: THREE.Object3D, target = object): Prop {
    object.name = id;
    object.visible = false;
    this.scene.add(object);
    return { id, object, target };
  }

  private setShown({ id, object, target }: Prop, shown: boolean): void {
    if (object.visible === shown) return;
    object.visible = shown;
    if (shown) this.interactables.register(id, target);
    else this.interactables.unregister(id);
  }
}
