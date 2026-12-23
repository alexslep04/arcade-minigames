import * as THREE from 'three';
import {
  EUROPEAN_WHEEL_ORDER,
  getRouletteColor,
} from '../sim/roulette';
import type { GameState, PlayerId, RouletteBet } from '../sim/types';
import type {
  InteractableId,
  InteractableManager,
  RouletteBetInteractableId,
} from './interactables';
import type { SeatAnchor } from './seatedTable';

const FELT_TOP_Y = 0.925;
const FELT_CENTER_X = 0.62;
const FELT_WIDTH = 2.12;
const FELT_DEPTH = 1.24;

const WHEEL_FALLBACK_POS = new THREE.Vector3(-1.08, 0.945, 0);
const WHEEL_SEGMENTS = 37;
const WHEEL_SLICE_RAD = (Math.PI * 2) / WHEEL_SEGMENTS;
const BALL_RADIUS = 0.025;
const BALL_OUTER_TRACK_RADIUS = 0.51;
// Pockets sit between inner cone (r≈0.22m) and printed numbers ring (r≈0.35m..0.46m),
// so r=0.305 lands the pearl ball cleanly inside the colored pocket below the printed number.
const BALL_POCKET_RADIUS = 0.305;
const BALL_REST_Y = 0.0125 + BALL_RADIUS;

const SPIN_DURATION_SEC = 5.5;
const WHEEL_SPIN_TURNS = 2.6;
const BALL_COUNTER_TURNS = 4.2;

const CHIP_RADIUS = 0.026;
const CHIP_HEIGHT = 0.0075;
const CHIP_SEGMENTS = 14;
const MAX_CHIPS_PER_STACK = 10;

const DEFAULT_SEAT_LOCAL_XS = [-1.05, 0.12, 1.18] as const;
const DEFAULT_SEAT_LOCAL_Z = 1.12;

const CAMERA_LOCAL_Y = 1.72;
const CAMERA_LOCAL_Z = 1.24;
const LOOK_AT_LOCAL_Y = 0.93;
const LOOK_AT_LOCAL_Z = 0.0;

// Scene.ts extended Roulette collider has half-Z = 0.84.
// Player capsule radius (0.35) + controller offset (0.05) = 0.40, plus +0.44m extra
// clearance => standUpLocalZ = 1.72m on both +Z and -Z sides.
const STAND_UP_LOCAL_Z = 1.72;

interface ChipDenomSpec {
  cents: number;
  label: string;
  bodyHex: string;
  bodyColor: number;
  accentHex: string;
}

const CHIP_DENOMS: readonly ChipDenomSpec[] = [
  {
    cents: 2500,
    label: '$25',
    bodyHex: '#6b21a8',
    bodyColor: 0x6b21a8,
    accentHex: '#facc15',
  },
  {
    cents: 500,
    label: '$5',
    bodyHex: '#b91c1c',
    bodyColor: 0xb91c1c,
    accentHex: '#fef3c7',
  },
  {
    cents: 100,
    label: '$1',
    bodyHex: '#1d4ed8',
    bodyColor: 0x1d4ed8,
    accentHex: '#fde047',
  },
  {
    cents: 50,
    label: '50¢',
    bodyHex: '#d97706',
    bodyColor: 0xd97706,
    accentHex: '#fefce8',
  },
];

interface CachedChipMaterials {
  texture: THREE.CanvasTexture | null;
  sideMaterial: THREE.MeshStandardMaterial;
  capMaterial: THREE.MeshStandardMaterial;
}

/**
 * Maps a European roulette number (0..36) to its exact pocket slot index in
 * `EUROPEAN_WHEEL_ORDER`, matching `createRouletteWheelTexture()` verbatim.
 */
function numberToWheelSlot(winningNumber: number): number {
  const clamped = Math.max(0, Math.min(36, Math.floor(winningNumber)));
  const idx = EUROPEAN_WHEEL_ORDER.indexOf(clamped);
  return idx >= 0 ? idx : 0;
}

function slotToLocalAngle(slotIndex: number): number {
  // CylinderGeometry's top cap maps (x, z) = (R*sin(theta), R*cos(theta)) to
  // (u, v) = (0.5 + 0.5*cos(theta), 0.5 + 0.5*sin(theta)); with CanvasTexture flipY=true,
  // canvas arc angle `a` lands at local polar angle atan2(z, x) = Math.PI / 2 + a.
  return Math.PI / 2 + (slotIndex + 0.5) * WHEEL_SLICE_RAD;
}

function pocketColorHex(color: 'green' | 'red' | 'black'): number {
  if (color === 'green') return 0x128a46;
  if (color === 'red') return 0xc81e2b;
  return 0x15161c;
}

function createCanvas2D(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined' || !document.createElement) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  return { canvas, ctx };
}

function createChipTopTexture(spec: ChipDenomSpec): THREE.CanvasTexture | null {
  const surface = createCanvas2D(128, 128);
  if (!surface) {
    return null;
  }
  const { canvas, ctx } = surface;
  const cx = 64;
  const cy = 64;

  ctx.fillStyle = spec.bodyHex;
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = spec.accentHex;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillRect(-6, -62, 12, 14);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 40, 0, Math.PI * 2);
  ctx.fillStyle = '#faf7ed';
  ctx.fill();
  ctx.strokeStyle = spec.accentHex;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = spec.bodyHex;
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.label, cx, cy + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function buildChipBreakdown(betCents: number): ChipDenomSpec[] {
  if (betCents <= 0) {
    return [];
  }
  const chips: ChipDenomSpec[] = [];
  let remaining = betCents;

  for (const denom of CHIP_DENOMS) {
    while (remaining >= denom.cents && chips.length < MAX_CHIPS_PER_STACK) {
      chips.push(denom);
      remaining -= denom.cents;
    }
  }
  if (chips.length === 0) {
    chips.push(CHIP_DENOMS[CHIP_DENOMS.length - 1]);
  }
  return chips;
}

function feltCanvasToLocalXZ(cx: number, cy: number): { x: number; z: number } {
  const x = FELT_CENTER_X + (cx / 512 - 0.5) * FELT_WIDTH;
  const z = (cy / 256 - 0.5) * FELT_DEPTH;
  return { x, z };
}

function getBetZoneKey(bet: RouletteBet): string {
  if (bet.betType === 'straight') {
    return `straight_${bet.straightNumber ?? 0}`;
  }
  return bet.betType;
}

/**
 * Maps any Roulette bet to the exact printed cell center on `createRouletteFeltTexture()`
 * (512x256 texture mapped across the 1.74m x 1.08m felt centered at local x=0.45, z=0).
 */
function getBetLocalPosition(bet: RouletteBet): { x: number; z: number } {
  if (bet.betType === 'straight') {
    const n = Math.max(0, Math.min(36, Math.floor(bet.straightNumber ?? 0)));
    if (n === 0) {
      return feltCanvasToLocalXZ(39, 87);
    }
    const col = Math.floor((n - 1) / 3);
    const row = 2 - ((n - 1) % 3);
    const cx = 58 + (col + 0.5) * 35;
    const cy = 24 + (row + 0.5) * 42;
    return feltCanvasToLocalXZ(cx, cy);
  }

  switch (bet.betType) {
    case 'dozen_1':
      return feltCanvasToLocalXZ(58 + 70, 171);
    case 'dozen_2':
      return feltCanvasToLocalXZ(58 + 210, 171);
    case 'dozen_3':
      return feltCanvasToLocalXZ(58 + 350, 171);
    case 'low':
      return feltCanvasToLocalXZ(58 + 35, 212);
    case 'even':
      return feltCanvasToLocalXZ(58 + 105, 212);
    case 'red':
      return feltCanvasToLocalXZ(58 + 175, 212);
    case 'black':
      return feltCanvasToLocalXZ(58 + 245, 212);
    case 'odd':
      return feltCanvasToLocalXZ(58 + 315, 212);
    case 'high':
      return feltCanvasToLocalXZ(58 + 385, 212);
  }
}

function cloneAnchor(anchor: SeatAnchor): SeatAnchor {
  return {
    id: anchor.id,
    seatIndex: anchor.seatIndex,
    cameraPos: anchor.cameraPos.clone(),
    lookAt: anchor.lookAt.clone(),
    standUpPos: anchor.standUpPos.clone(),
    standUpYaw: anchor.standUpYaw,
    cardOrigin: anchor.cardOrigin.clone(),
    cardForward: anchor.cardForward.clone(),
    cardRight: anchor.cardRight.clone(),
  };
}

/**
 * Physical 3D Roulette table controller attached to the Lucky Lounge Roulette table mesh.
 * Computes 3 safe multi-seat anchors, animates the spinning inner wheel + counter-orbiting
 * pearl ball settling into the winning pocket over ~2.4s, and renders 3D chip stacks on the felt.
 */
export class RouletteTable3D {
  private readonly tableObject: THREE.Object3D;
  private readonly overlayGroup: THREE.Group;
  private readonly chipsGroup: THREE.Group;
  private readonly wheelGroup: THREE.Object3D;
  private readonly ownsWheelGroup: boolean;

  private readonly ballGeometry: THREE.SphereGeometry;
  private readonly ballMaterial: THREE.MeshStandardMaterial;
  private readonly ballMesh: THREE.Mesh;

  private readonly pocketDiscGeometry: THREE.CylinderGeometry;
  private readonly pocketRingGeometry: THREE.TorusGeometry;
  private readonly pocketMaterial: THREE.MeshStandardMaterial;
  private readonly pocketRimMaterial: THREE.MeshStandardMaterial;
  private readonly pocketIndicatorGroup: THREE.Group;

  private readonly chipGeometry: THREE.CylinderGeometry;
  private readonly chipMaterialCache = new Map<number, CachedChipMaterials>();

  private readonly hitZonesGroup: THREE.Group;
  private readonly hitZoneGeometries: THREE.BufferGeometry[] = [];
  private readonly hitZoneMaterial: THREE.MeshBasicMaterial;
  private readonly betZoneBounds = new Map<
    RouletteBetInteractableId,
    { x: number; z: number; w: number; d: number }
  >();
  private readonly hoverHighlightGeo: THREE.PlaneGeometry;
  private readonly hoverHighlightMat: THREE.MeshBasicMaterial;
  private readonly hoverHighlightMesh: THREE.Mesh;

  private readonly seats: SeatAnchor[] = [];

  private lastBetsSignature = '';
  private spinning = false;
  private spinElapsed = 0;
  private wheelStartAngle = 0;
  private targetPocketLocalAngle = slotToLocalAngle(0);
  private ballStartWorldAngle = 0;
  private ballEndWorldAngle = 0;
  private onSpinComplete: (() => void) | null = null;
  private disposed = false;

  constructor(tableObject: THREE.Object3D) {
    this.tableObject = tableObject;
    this.tableObject.updateMatrixWorld(true);

    this.overlayGroup = new THREE.Group();
    this.overlayGroup.name = 'roulette_table_3d_overlay';

    this.chipsGroup = new THREE.Group();
    this.chipsGroup.name = 'roulette_felt_chips';
    this.overlayGroup.add(this.chipsGroup);

    this.hitZonesGroup = new THREE.Group();
    this.hitZonesGroup.name = 'roulette_direct_hit_zones';
    this.hitZoneMaterial = new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.DoubleSide,
    });
    this.overlayGroup.add(this.hitZonesGroup);

    this.hoverHighlightGeo = new THREE.PlaneGeometry(1, 1);
    this.hoverHighlightMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.hoverHighlightMesh = new THREE.Mesh(
      this.hoverHighlightGeo,
      this.hoverHighlightMat,
    );
    this.hoverHighlightMesh.rotation.x = -Math.PI / 2;
    this.hoverHighlightMesh.position.y = FELT_TOP_Y + 0.004;
    this.hoverHighlightMesh.visible = false;
    this.overlayGroup.add(this.hoverHighlightMesh);

    this.tableObject.add(this.overlayGroup);

    const existingWheel = this.findWheelGroup();
    if (existingWheel) {
      this.wheelGroup = existingWheel;
      this.ownsWheelGroup = false;
    } else {
      const fallbackWheel = new THREE.Group();
      fallbackWheel.name = 'roulette_wheel_fallback';
      fallbackWheel.userData.rouletteWheel = true;
      fallbackWheel.position.copy(WHEEL_FALLBACK_POS);
      this.overlayGroup.add(fallbackWheel);
      this.wheelGroup = fallbackWheel;
      this.ownsWheelGroup = true;
    }

    // White pearl 3D roulette ball attached inside the wheel group
    this.ballGeometry = new THREE.SphereGeometry(BALL_RADIUS, 12, 12);
    this.ballMaterial = new THREE.MeshStandardMaterial({
      color: 0xfefefe,
      emissive: 0x222222,
      emissiveIntensity: 0.25,
      roughness: 0.14,
      metalness: 0.12,
    });
    this.ballMesh = new THREE.Mesh(this.ballGeometry, this.ballMaterial);
    this.ballMesh.name = 'roulette_ball';
    this.wheelGroup.add(this.ballMesh);

    // Winning pocket colored indicator (green / red / black) with gold rim
    this.pocketIndicatorGroup = new THREE.Group();
    this.pocketIndicatorGroup.name = 'roulette_pocket_indicator';
    this.pocketDiscGeometry = new THREE.CylinderGeometry(0.032, 0.032, 0.006, 16);
    this.pocketMaterial = new THREE.MeshStandardMaterial({
      color: pocketColorHex('green'),
      emissive: pocketColorHex('green'),
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.15,
    });
    const pocketDisc = new THREE.Mesh(
      this.pocketDiscGeometry,
      this.pocketMaterial,
    );
    pocketDisc.position.y = 0.015;

    this.pocketRingGeometry = new THREE.TorusGeometry(0.034, 0.0045, 8, 18);
    this.pocketRimMaterial = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd4af37,
      emissiveIntensity: 0.3,
      roughness: 0.25,
      metalness: 0.85,
    });
    const pocketRim = new THREE.Mesh(
      this.pocketRingGeometry,
      this.pocketRimMaterial,
    );
    pocketRim.rotation.x = Math.PI / 2;
    pocketRim.position.y = 0.018;

    this.pocketIndicatorGroup.add(pocketDisc, pocketRim);
    this.pocketIndicatorGroup.visible = false;
    this.wheelGroup.add(this.pocketIndicatorGroup);

    // Position ball resting cleanly in pocket 0 before first spin
    this.positionBallInWheel(this.targetPocketLocalAngle, BALL_POCKET_RADIUS, BALL_REST_Y);

    this.chipGeometry = new THREE.CylinderGeometry(
      CHIP_RADIUS,
      CHIP_RADIUS,
      CHIP_HEIGHT,
      CHIP_SEGMENTS,
    );

    this.buildSeats();
  }

  getSeats(): SeatAnchor[] {
    return this.seats.map(cloneAnchor);
  }

  getSeatByIndex(index: number): SeatAnchor | undefined {
    const found = this.seats.find((seat) => seat.seatIndex === index);
    return found ? cloneAnchor(found) : undefined;
  }

  /**
   * Registers invisible physical raycast tiles over every betting zone on the 3D felt
   * (0..36 straight, 1st/2nd/3rd 12, 1-18, EVEN, RED, BLK, ODD, 19-36), plus the
   * Roulette wheel spin hitbox and Clear Bets plaque so players can aim & press E
   * directly on the table.
   */
  registerDirectInteractables(interactables: InteractableManager): void {
    if (this.disposed) return;

    const addFeltZone = (
      id: RouletteBetInteractableId,
      cx: number,
      cy: number,
      cw: number,
      ch: number,
    ): void => {
      const center = feltCanvasToLocalXZ(cx, cy);
      const worldW = (cw / 512) * FELT_WIDTH;
      const worldD = (ch / 256) * FELT_DEPTH;
      const geo = new THREE.BoxGeometry(worldW * 0.96, 0.018, worldD * 0.96);
      this.hitZoneGeometries.push(geo);
      const mesh = new THREE.Mesh(geo, this.hitZoneMaterial);
      mesh.position.set(center.x, FELT_TOP_Y + 0.009, center.z);
      mesh.name = id;
      this.hitZonesGroup.add(mesh);
      this.betZoneBounds.set(id, {
        x: center.x,
        z: center.z,
        w: worldW * 0.94,
        d: worldD * 0.94,
      });
      interactables.register(id, mesh);
    };

    // Straight 0
    addFeltZone('roulette_bet_straight_0', 39, 87, 34, 126);

    // 12x3 straight numbers 1..36
    const cellW = 35;
    const cellH = 42;
    for (let col = 0; col < 12; col++) {
      for (let row = 0; row < 3; row++) {
        const num = col * 3 + (3 - row);
        const cx = 58 + (col + 0.5) * cellW;
        const cy = 24 + (row + 0.5) * cellH;
        addFeltZone(
          `roulette_bet_straight_${num}` as RouletteBetInteractableId,
          cx,
          cy,
          cellW,
          cellH,
        );
      }
    }

    // Dozens
    const dozenW = (12 * cellW) / 3;
    addFeltZone('roulette_bet_dozen_1', 58 + dozenW * 0.5, 171, dozenW, 38);
    addFeltZone('roulette_bet_dozen_2', 58 + dozenW * 1.5, 171, dozenW, 38);
    addFeltZone('roulette_bet_dozen_3', 58 + dozenW * 2.5, 171, dozenW, 38);

    // Even-money outside bets
    const outsideW = (12 * cellW) / 6;
    const outsideIds: readonly RouletteBetInteractableId[] = [
      'roulette_bet_low',
      'roulette_bet_even',
      'roulette_bet_red',
      'roulette_bet_black',
      'roulette_bet_odd',
      'roulette_bet_high',
    ];
    outsideIds.forEach((id, idx) => {
      addFeltZone(id, 58 + (idx + 0.5) * outsideW, 212, outsideW, 40);
    });

    // Wheel spin hitbox covering the 3D wheel basin
    const wheelHitGeo = new THREE.CylinderGeometry(0.6, 0.6, 0.24, 24);
    this.hitZoneGeometries.push(wheelHitGeo);
    const wheelHitMesh = new THREE.Mesh(wheelHitGeo, this.hitZoneMaterial);
    wheelHitMesh.position.set(
      this.wheelGroup.position.x,
      FELT_TOP_Y + 0.12,
      this.wheelGroup.position.z,
    );
    wheelHitMesh.name = 'roulette_wheel_spin';
    this.hitZonesGroup.add(wheelHitMesh);
    interactables.register('roulette_wheel_spin', wheelHitMesh);

    // Clear Bets plaque on right rail
    const existingClear = this.tableObject.getObjectByName(
      'roulette_clear_bets',
    );
    if (existingClear) {
      interactables.register('roulette_clear_bets', existingClear);
    } else {
      const clearGeo = new THREE.BoxGeometry(0.18, 0.08, 0.4);
      this.hitZoneGeometries.push(clearGeo);
      const clearHit = new THREE.Mesh(clearGeo, this.hitZoneMaterial);
      clearHit.position.set(1.74, FELT_TOP_Y + 0.04, 0);
      this.hitZonesGroup.add(clearHit);
      interactables.register('roulette_clear_bets', clearHit);
    }
  }

  /**
   * Highlights the targeted 3D felt betting cell with a warm gold glow when the player
   * aims at it (or hides the highlight when aiming elsewhere or while spinning).
   */
  setHighlightedBetId(id: InteractableId | null): void {
    if (this.disposed || this.spinning || !id) {
      this.hoverHighlightMesh.visible = false;
      return;
    }
    const bounds = this.betZoneBounds.get(id as RouletteBetInteractableId);
    if (!bounds) {
      this.hoverHighlightMesh.visible = false;
      return;
    }
    this.hoverHighlightMesh.position.set(bounds.x, FELT_TOP_Y + 0.005, bounds.z);
    this.hoverHighlightMesh.scale.set(bounds.w, bounds.d, 1);
    this.hoverHighlightMesh.visible = true;
  }

  /**
   * Renders 3D chip stacks on the betting felt corresponding to `player.roulette.pendingBets`.
   */
  syncBets(state: GameState, playerId: PlayerId): void {
    if (this.disposed) return;

    const player = state.players[playerId];
    const pendingBets = player?.roulette.pendingBets ?? [];

    const aggregated = new Map<
      string,
      { bet: RouletteBet; totalCents: number }
    >();
    for (const bet of pendingBets) {
      if (bet.amountCents <= 0) continue;
      const key = getBetZoneKey(bet);
      const existing = aggregated.get(key);
      if (existing) {
        existing.totalCents += bet.amountCents;
      } else {
        aggregated.set(key, { bet, totalCents: bet.amountCents });
      }
    }

    const signature = Array.from(aggregated.entries())
      .map(([key, entry]) => `${key}:${entry.totalCents}`)
      .join('|');
    if (signature === this.lastBetsSignature) {
      return;
    }
    this.lastBetsSignature = signature;

    this.clearChips();

    for (const { bet, totalCents } of aggregated.values()) {
      const pos = getBetLocalPosition(bet);
      const chips = buildChipBreakdown(totalCents);

      for (let i = 0; i < chips.length; i++) {
        const mats = this.getChipMaterials(chips[i]);
        const chipMesh = new THREE.Mesh(this.chipGeometry, [
          mats.sideMaterial,
          mats.capMaterial,
          mats.capMaterial,
        ]);
        chipMesh.position.set(
          pos.x,
          FELT_TOP_Y + CHIP_HEIGHT / 2 + i * (CHIP_HEIGHT + 0.0005),
          pos.z,
        );
        chipMesh.rotation.y = (i * 0.45) % (Math.PI * 2);
        this.chipsGroup.add(chipMesh);
      }
    }
  }

  /**
   * Begins the ~2.4s wheel spin and counter-orbiting ball settle animation toward `winningNumber`.
   */
  startSpinAnimation(winningNumber: number, onSpinComplete: () => void): void {
    if (this.disposed) return;

    const normalizedNum = Math.max(0, Math.min(36, Math.floor(winningNumber)));
    const slotIndex = numberToWheelSlot(normalizedNum);
    const pocketColor = getRouletteColor(normalizedNum);
    const colorHex = pocketColorHex(pocketColor);

    this.pocketMaterial.color.setHex(colorHex);
    this.pocketMaterial.emissive.setHex(
      pocketColor === 'black' ? 0x111118 : colorHex,
    );

    this.targetPocketLocalAngle = slotToLocalAngle(slotIndex);
    this.pocketIndicatorGroup.position.set(
      Math.cos(this.targetPocketLocalAngle) * BALL_POCKET_RADIUS,
      0,
      Math.sin(this.targetPocketLocalAngle) * BALL_POCKET_RADIUS,
    );
    // Never spoil the winning pocket before the ball finishes spinning and lands!
    this.pocketIndicatorGroup.visible = false;
    this.hoverHighlightMesh.visible = false;

    this.wheelStartAngle = this.wheelGroup.rotation.y;
    const wheelEndAngle =
      this.wheelStartAngle + Math.PI * 2 * WHEEL_SPIN_TURNS;

    // In world space, a point at local angle `a` inside wheelGroup rotated by `theta`
    // has polar angle `a - theta`. Wheel moves in -angle; ball counter-orbits in +angle.
    this.ballEndWorldAngle = this.targetPocketLocalAngle - wheelEndAngle;
    this.ballStartWorldAngle =
      this.ballEndWorldAngle - Math.PI * 2 * BALL_COUNTER_TURNS;

    this.spinElapsed = 0;
    this.spinning = true;
    this.onSpinComplete = onSpinComplete;

    // Set initial ball position at outer rim immediately
    const initialLocalAngle = this.ballStartWorldAngle + this.wheelStartAngle;
    this.positionBallInWheel(
      initialLocalAngle,
      BALL_OUTER_TRACK_RADIUS,
      BALL_REST_Y + 0.022,
    );
  }

  isSpinning(): boolean {
    return this.spinning;
  }

  /**
   * Cleanly aborts an in-progress spin without invoking `onSpinComplete`
   * (used on shift timer expiry or forced teardown).
   */
  cancelSpinAnimation(): void {
    this.spinning = false;
    this.onSpinComplete = null;
  }

  /**
   * Advances the spinning wheel and counter-orbiting pearl ball settling into the winning pocket.
   */
  update(dt: number): void {
    if (this.disposed || !this.spinning) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt <= 0) return;

    this.spinElapsed += safeDt;
    const rawT = Math.min(1, this.spinElapsed / SPIN_DURATION_SEC);

    // Wheel rotates smoothly around +Y (counterclockwise from top view)
    const wheelEase = 1 - Math.pow(1 - rawT, 2.8);
    const wheelAngle =
      this.wheelStartAngle + Math.PI * 2 * WHEEL_SPIN_TURNS * wheelEase;
    this.wheelGroup.rotation.y = wheelAngle;

    // Ball counter-orbits in the opposite direction and slowly decelerates into the pocket
    const ballAngleEase = 1 - Math.pow(1 - rawT, 3.0);
    const ballWorldAngle =
      this.ballStartWorldAngle +
      (this.ballEndWorldAngle - this.ballStartWorldAngle) * ballAngleEase;
    const ballLocalAngle = ballWorldAngle + wheelAngle;

    let ballRadius = BALL_OUTER_TRACK_RADIUS;
    let ballY = BALL_REST_Y + 0.026;

    if (rawT > 0.62) {
      const dropT = Math.min(1, (rawT - 0.62) / 0.34);
      const dropEase = 1 - Math.pow(1 - dropT, 2.2);
      ballRadius =
        BALL_OUTER_TRACK_RADIUS +
        (BALL_POCKET_RADIUS - BALL_OUTER_TRACK_RADIUS) * dropEase;
      const bounce =
        dropT < 1
          ? Math.abs(Math.sin(dropT * Math.PI * 4)) * 0.016 * (1 - dropT)
          : 0;
      ballY = BALL_REST_Y + 0.026 * (1 - dropEase) + bounce;
    }

    if (rawT >= 1) {
      this.positionBallInWheel(
        this.targetPocketLocalAngle,
        BALL_POCKET_RADIUS,
        BALL_REST_Y,
      );
      // Reveal winning pocket highlight only once the ball has physically landed
      this.pocketIndicatorGroup.visible = true;
      this.spinning = false;
      const cb = this.onSpinComplete;
      this.onSpinComplete = null;
      cb?.();
      return;
    }

    this.positionBallInWheel(ballLocalAngle, ballRadius, ballY);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelSpinAnimation();

    this.clearChips();

    this.wheelGroup.remove(this.ballMesh);
    this.wheelGroup.remove(this.pocketIndicatorGroup);
    if (this.ownsWheelGroup) {
      this.overlayGroup.remove(this.wheelGroup);
    }
    this.tableObject.remove(this.overlayGroup);

    this.ballGeometry.dispose();
    this.ballMaterial.dispose();
    this.pocketDiscGeometry.dispose();
    this.pocketRingGeometry.dispose();
    this.pocketMaterial.dispose();
    this.pocketRimMaterial.dispose();
    this.chipGeometry.dispose();
    this.hitZoneMaterial.dispose();
    for (const geo of this.hitZoneGeometries) {
      geo.dispose();
    }
    this.hitZoneGeometries.length = 0;
    this.hoverHighlightGeo.dispose();
    this.hoverHighlightMat.dispose();

    for (const cached of this.chipMaterialCache.values()) {
      cached.sideMaterial.dispose();
      cached.capMaterial.dispose();
      cached.texture?.dispose();
    }
    this.chipMaterialCache.clear();
  }

  private findWheelGroup(): THREE.Object3D | null {
    let found: THREE.Object3D | null = null;
    this.tableObject.traverse((obj) => {
      if (!found && obj.userData?.rouletteWheel === true) {
        found = obj;
      }
    });
    if (!found) {
      found = this.tableObject.getObjectByName('roulette_wheel') ?? null;
    }
    return found;
  }

  private positionBallInWheel(
    localAngle: number,
    radius: number,
    localY: number,
  ): void {
    this.ballMesh.position.set(
      Math.cos(localAngle) * radius,
      localY,
      Math.sin(localAngle) * radius,
    );
  }

  private buildSeats(): void {
    const worldQuat = new THREE.Quaternion();
    this.tableObject.getWorldQuaternion(worldQuat);

    const cardForward = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(worldQuat)
      .normalize();
    const cardRight = new THREE.Vector3(1, 0, 0)
      .applyQuaternion(worldQuat)
      .normalize();

    const lookTargetXs = [-0.45, 0.08, 0.45] as const;

    // 6 seats: 0..2 along +Z side, 3..5 along -Z side
    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const zSign = sideIdx === 0 ? 1 : -1;
      for (let col = 0; col < DEFAULT_SEAT_LOCAL_XS.length; col++) {
        const idx = sideIdx * 3 + col;
        const seatId = `roulette_seat_${idx}`;
        const seatMarker = this.tableObject.getObjectByName(seatId);

        const seatLocalX = seatMarker
          ? seatMarker.position.x
          : DEFAULT_SEAT_LOCAL_XS[col];
        const seatLocalZ = seatMarker
          ? seatMarker.position.z
          : zSign * DEFAULT_SEAT_LOCAL_Z;

        const camZ =
          zSign > 0
            ? Math.max(seatLocalZ + 0.14, CAMERA_LOCAL_Z)
            : Math.min(seatLocalZ - 0.14, -CAMERA_LOCAL_Z);
        const standZ =
          zSign > 0
            ? Math.max(seatLocalZ + 0.6, STAND_UP_LOCAL_Z)
            : Math.min(seatLocalZ - 0.6, -STAND_UP_LOCAL_Z);

        const cameraPos = this.tableObject.localToWorld(
          new THREE.Vector3(seatLocalX, CAMERA_LOCAL_Y, camZ),
        );
        const lookAt = this.tableObject.localToWorld(
          new THREE.Vector3(
            lookTargetXs[col] ?? seatLocalX * 0.3,
            LOOK_AT_LOCAL_Y,
            LOOK_AT_LOCAL_Z,
          ),
        );
        const standUpPos = this.tableObject.localToWorld(
          new THREE.Vector3(seatLocalX, 0, standZ),
        );
        const tableAimWorld = this.tableObject.localToWorld(
          new THREE.Vector3(seatLocalX, 0, 0),
        );
        const standUpYaw = Math.atan2(
          -(tableAimWorld.x - standUpPos.x),
          -(tableAimWorld.z - standUpPos.z),
        );
        const cardOrigin = this.tableObject.localToWorld(
          new THREE.Vector3(FELT_CENTER_X, FELT_TOP_Y, 0),
        );

        this.seats.push({
          id: seatId,
          seatIndex: idx,
          cameraPos,
          lookAt,
          standUpPos,
          standUpYaw,
          cardOrigin,
          cardForward: cardForward.clone().multiplyScalar(zSign),
          cardRight: cardRight.clone().multiplyScalar(zSign),
        });
      }
    }
  }

  private getChipMaterials(spec: ChipDenomSpec): CachedChipMaterials {
    const cached = this.chipMaterialCache.get(spec.cents);
    if (cached) {
      return cached;
    }

    const texture = createChipTopTexture(spec);
    const sideMaterial = new THREE.MeshStandardMaterial({
      color: spec.bodyColor,
      roughness: 0.42,
      metalness: 0.1,
    });
    const capMaterial = new THREE.MeshStandardMaterial({
      map: texture ?? undefined,
      color: texture ? 0xffffff : spec.bodyColor,
      roughness: 0.4,
      metalness: 0.1,
    });

    const entry: CachedChipMaterials = { texture, sideMaterial, capMaterial };
    this.chipMaterialCache.set(spec.cents, entry);
    return entry;
  }

  private clearChips(): void {
    while (this.chipsGroup.children.length > 0) {
      this.chipsGroup.remove(
        this.chipsGroup.children[this.chipsGroup.children.length - 1],
      );
    }
  }
}
