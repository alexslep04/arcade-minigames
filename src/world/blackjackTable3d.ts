import * as THREE from 'three';
import type {
  BlackjackPhase,
  Card,
  GameState,
  PlayerId,
  Suit,
} from '../sim/types';
import type { SeatAnchor } from './seatedTable';

const FELT_TOP_Y = 0.925;
const CARD_WIDTH = 0.11;
const CARD_THICKNESS = 0.004;
const CARD_DEPTH = 0.16;

const CHIP_RADIUS = 0.032;
const CHIP_HEIGHT = 0.008;
const CHIP_SEGMENTS = 16;
const MAX_CHIPS_PER_STACK = 8;
const MAX_TOTAL_CHIPS = 24;

const DEFAULT_SEAT_LOCAL_XS = [-0.78, 0, 0.78] as const;
const DEFAULT_SEAT_LOCAL_Z = 0.94;

const DEALER_CARD_LOCAL_Z = -0.24;
const PLAYER_CARD_LOCAL_Z = 0.28;
const BET_CHIP_LOCAL_Z = 0.06;

const CAMERA_LOCAL_Y = 1.56;
const CAMERA_LOCAL_Z = 0.96;
const LOOK_AT_LOCAL_Y = 0.93;
const LOOK_AT_LOCAL_Z = 0.08;
// Table collider half-Z is 0.68 and player capsule radius is 0.35 (+0.05 offset = 1.08 min).
// Placing standUpPos at local z=1.48 keeps the player cleanly behind the stool (z=0.94)
// and 0.40m outside the Rapier collider margin.
const STAND_UP_LOCAL_Z = 1.48;

const SHOE_LOCAL_POS = new THREE.Vector3(0.95, 0.98, -0.36);

const CARD_SLIDE_DURATION = 0.26;
const CARD_RESLIDE_DURATION = 0.16;
const CARD_DEAL_STAGGER = 0.07;
const CARD_FLIP_DURATION = 0.32;

const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

const RED_SUITS = new Set<Suit>(['hearts', 'diamonds']);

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

interface CachedCardFace {
  texture: THREE.CanvasTexture | null;
  material: THREE.MeshStandardMaterial;
}

interface CachedChipMaterials {
  texture: THREE.CanvasTexture | null;
  sideMaterial: THREE.MeshStandardMaterial;
  capMaterial: THREE.MeshStandardMaterial;
}

interface AnimatedCard {
  key: string;
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  slideDelay: number;
  slideElapsed: number;
  slideDuration: number;
  sliding: boolean;
  startRotZ: number;
  currentRotZ: number;
  targetRotZ: number;
  flipElapsed: number;
  flipping: boolean;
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

function createCardFrontTexture(card: Card): THREE.CanvasTexture | null {
  const surface = createCanvas2D(192, 280);
  if (!surface) {
    return null;
  }
  const { canvas, ctx } = surface;
  const isRed = RED_SUITS.has(card.suit);
  const ink = isRed ? '#c81e1e' : '#111318';
  const suitChar = SUIT_SYMBOLS[card.suit];

  // Crisp ivory card stock
  ctx.fillStyle = '#fbfaf5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle dark outer trim & inner hairline border
  ctx.strokeStyle = '#27272a';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

  ctx.strokeStyle = 'rgba(24, 24, 27, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

  // Top-left corner index
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = 'bold 42px Georgia, "Times New Roman", serif';
  ctx.fillText(card.rank, 18, 16);
  ctx.font = 'bold 34px Georgia, "Times New Roman", serif';
  ctx.fillText(suitChar, 20, 58);

  // Center large emblem for quick readability at table distance
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 92px Georgia, "Times New Roman", serif';
  ctx.fillText(suitChar, canvas.width / 2, canvas.height / 2 + 4);

  // Bottom-right inverted corner index
  ctx.save();
  ctx.translate(canvas.width, canvas.height);
  ctx.rotate(Math.PI);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = 'bold 42px Georgia, "Times New Roman", serif';
  ctx.fillText(card.rank, 18, 16);
  ctx.font = 'bold 34px Georgia, "Times New Roman", serif';
  ctx.fillText(suitChar, 20, 58);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createCardBackTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(192, 280);
  if (!surface) {
    return null;
  }
  const { canvas, ctx } = surface;

  // White margin framing a classic red-gold casino back
  ctx.fillStyle = '#f8f5ec';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#7f121d';
  ctx.fillRect(10, 10, canvas.width - 20, canvas.height - 20);

  // Double gold borders
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);

  // Diagonal gold diamond lattice inside inner frame
  ctx.save();
  ctx.beginPath();
  ctx.rect(26, 26, canvas.width - 52, canvas.height - 52);
  ctx.clip();

  ctx.strokeStyle = 'rgba(212, 175, 55, 0.34)';
  ctx.lineWidth = 2;
  for (let i = -canvas.height; i < canvas.width + canvas.height; i += 20) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + canvas.height, canvas.height);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, canvas.height);
    ctx.lineTo(i + canvas.height, 0);
    ctx.stroke();
  }
  ctx.restore();

  // Center gold casino crest
  ctx.fillStyle = '#4a070f';
  ctx.beginPath();
  ctx.ellipse(canvas.width / 2, canvas.height / 2, 34, 46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('✦', canvas.width / 2, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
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

  // Casino rim stripes around outer edge
  ctx.fillStyle = spec.accentHex;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillRect(-6, -62, 12, 14);
    ctx.restore();
  }

  // Inner cream inlay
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

function cardKey(card: Card): string {
  return `${card.rank}_${card.suit}`;
}

function buildChipBreakdown(betCents: number): ChipDenomSpec[] {
  if (betCents <= 0) {
    return [];
  }

  const chips: ChipDenomSpec[] = [];
  let remaining = betCents;

  for (const denom of CHIP_DENOMS) {
    while (remaining >= denom.cents && chips.length < MAX_TOTAL_CHIPS) {
      chips.push(denom);
      remaining -= denom.cents;
    }
  }

  if (chips.length === 0) {
    chips.push(CHIP_DENOMS[CHIP_DENOMS.length - 1]);
  }

  return chips;
}

/**
 * Physical 3D Blackjack table renderer attached to the Lucky Lounge table mesh.
 * Computes 3 world-space multi-seat anchors, renders physical 3D cards on the felt
 * with smooth shoe slide-in and 180-degree dealer hole-card flip, and stacks 3D chips.
 */
export class BlackjackTable3D {
  private readonly tableObject: THREE.Object3D;
  private readonly overlayGroup: THREE.Group;
  private readonly dealerGroup: THREE.Group;
  private readonly seatCardGroups = new Map<number, THREE.Group>();
  private readonly seatChipGroups = new Map<number, THREE.Group>();

  private readonly seats: SeatAnchor[] = [];
  private readonly seatCardLocalXs: number[] = [];

  private readonly cardGeometry: THREE.BoxGeometry;
  private readonly chipGeometry: THREE.CylinderGeometry;
  private readonly cardEdgeMaterial: THREE.MeshStandardMaterial;
  private readonly cardBackTexture: THREE.CanvasTexture | null;
  private readonly cardBackMaterial: THREE.MeshStandardMaterial;
  private readonly cardFrontCache = new Map<string, CachedCardFace>();
  private readonly chipMaterialCache = new Map<number, CachedChipMaterials>();

  private dealerCards: AnimatedCard[] = [];
  private readonly seatCards = new Map<number, AnimatedCard[]>();
  private readonly seatBetCents = new Map<number, number>();

  private lastActiveSeatIndex: number | null = null;
  private lastPhase: BlackjackPhase | null = null;
  private lastHandsPlayed: number | null = null;
  private disposed = false;

  constructor(tableObject: THREE.Object3D) {
    this.tableObject = tableObject;
    this.tableObject.updateMatrixWorld(true);

    this.overlayGroup = new THREE.Group();
    this.overlayGroup.name = 'blackjack_table_3d_overlay';
    this.dealerGroup = new THREE.Group();
    this.dealerGroup.name = 'blackjack_dealer_cards';
    this.overlayGroup.add(this.dealerGroup);
    this.tableObject.add(this.overlayGroup);

    this.cardGeometry = new THREE.BoxGeometry(
      CARD_WIDTH,
      CARD_THICKNESS,
      CARD_DEPTH,
    );
    this.chipGeometry = new THREE.CylinderGeometry(
      CHIP_RADIUS,
      CHIP_RADIUS,
      CHIP_HEIGHT,
      CHIP_SEGMENTS,
    );
    this.cardEdgeMaterial = new THREE.MeshStandardMaterial({
      color: 0xede8dc,
      roughness: 0.6,
      metalness: 0.0,
    });

    this.cardBackTexture = createCardBackTexture();
    this.cardBackMaterial = new THREE.MeshStandardMaterial({
      map: this.cardBackTexture ?? undefined,
      color: this.cardBackTexture ? 0xffffff : 0x7f121d,
      roughness: 0.45,
      metalness: 0.08,
    });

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
   * Synchronizes physical 3D dealer cards, active-seat player cards, and wager chip
   * stacks with the pure GameState simulation.
   */
  syncState(
    state: GameState,
    activeSeatIndex: number,
    playerId: PlayerId,
  ): void {
    if (this.disposed) return;

    const clampedSeat = Math.max(
      0,
      Math.min(this.seats.length - 1, Math.floor(activeSeatIndex)),
    );

    // Clear previous seat visuals if the local player switched stools
    if (
      this.lastActiveSeatIndex !== null &&
      this.lastActiveSeatIndex !== clampedSeat
    ) {
      this.clearSeat(this.lastActiveSeatIndex);
    }

    const player = state.players[playerId];
    if (!player) {
      this.clearDealerCards();
      this.clearSeat(clampedSeat);
      this.lastActiveSeatIndex = clampedSeat;
      this.lastPhase = null;
      this.lastHandsPlayed = null;
      return;
    }

    const { phase, dealerHand, playerHand, betCents } = player.blackjack;
    const handsPlayed = player.shiftStats.blackjackHandsPlayed;

    const isFreshDeal =
      phase === 'betting' ||
      this.lastActiveSeatIndex !== clampedSeat ||
      (this.lastPhase === 'resolved' && phase === 'player_turn') ||
      (this.lastPhase === 'resolved' &&
        phase === 'resolved' &&
        this.lastHandsPlayed !== null &&
        handsPlayed !== this.lastHandsPlayed) ||
      dealerHand.length < this.dealerCards.length ||
      playerHand.length < (this.seatCards.get(clampedSeat)?.length ?? 0);

    if (isFreshDeal) {
      this.clearDealerCards();
      this.clearSeatCards(clampedSeat);
    }

    this.syncDealerHand(dealerHand, phase);
    this.syncSeatHand(clampedSeat, playerHand);
    this.syncSeatChips(clampedSeat, phase === 'betting' ? 0 : betCents);

    this.lastActiveSeatIndex = clampedSeat;
    this.lastPhase = phase;
    this.lastHandsPlayed = handsPlayed;
  }

  /**
   * Advances smooth card slide-in from the shoe and 180-degree dealer hole-card flip.
   */
  update(dt: number): void {
    if (this.disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    if (safeDt <= 0) return;

    for (const card of this.dealerCards) {
      this.updateAnimatedCard(card, safeDt);
    }
    for (const cards of this.seatCards.values()) {
      for (const card of cards) {
        this.updateAnimatedCard(card, safeDt);
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.clearDealerCards();
    for (const seatIndex of this.seatCardGroups.keys()) {
      this.clearSeat(seatIndex);
    }

    this.tableObject.remove(this.overlayGroup);

    this.cardGeometry.dispose();
    this.chipGeometry.dispose();
    this.cardEdgeMaterial.dispose();
    this.cardBackMaterial.dispose();
    this.cardBackTexture?.dispose();

    for (const cached of this.cardFrontCache.values()) {
      cached.material.dispose();
      cached.texture?.dispose();
    }
    this.cardFrontCache.clear();

    for (const cached of this.chipMaterialCache.values()) {
      cached.sideMaterial.dispose();
      cached.capMaterial.dispose();
      cached.texture?.dispose();
    }
    this.chipMaterialCache.clear();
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

    for (let idx = 0; idx < DEFAULT_SEAT_LOCAL_XS.length; idx++) {
      const seatId = `blackjack_seat_${idx}`;
      const seatMarker = this.tableObject.getObjectByName(seatId);

      const seatLocalX = seatMarker
        ? seatMarker.position.x
        : DEFAULT_SEAT_LOCAL_XS[idx];
      const seatLocalZ = seatMarker
        ? seatMarker.position.z
        : DEFAULT_SEAT_LOCAL_Z;
      const cardLocalX = seatLocalX * 0.9;

      const cameraPos = this.tableObject.localToWorld(
        new THREE.Vector3(
          seatLocalX,
          CAMERA_LOCAL_Y,
          Math.max(seatLocalZ + 0.02, CAMERA_LOCAL_Z),
        ),
      );
      const lookAt = this.tableObject.localToWorld(
        new THREE.Vector3(
          seatLocalX * 0.45,
          LOOK_AT_LOCAL_Y,
          LOOK_AT_LOCAL_Z,
        ),
      );
      const standUpPos = this.tableObject.localToWorld(
        new THREE.Vector3(
          seatLocalX,
          0,
          Math.max(seatLocalZ + 0.54, STAND_UP_LOCAL_Z),
        ),
      );
      const tableAimWorld = this.tableObject.localToWorld(
        new THREE.Vector3(seatLocalX, 0, 0),
      );
      const standUpYaw = Math.atan2(
        -(tableAimWorld.x - standUpPos.x),
        -(tableAimWorld.z - standUpPos.z),
      );
      const cardOrigin = this.tableObject.localToWorld(
        new THREE.Vector3(cardLocalX, FELT_TOP_Y, PLAYER_CARD_LOCAL_Z),
      );

      this.seats.push({
        id: seatId,
        seatIndex: idx,
        cameraPos,
        lookAt,
        standUpPos,
        standUpYaw,
        cardOrigin,
        cardForward: cardForward.clone(),
        cardRight: cardRight.clone(),
      });
      this.seatCardLocalXs.push(cardLocalX);

      const cardGroup = new THREE.Group();
      cardGroup.name = `blackjack_seat_${idx}_cards`;
      this.overlayGroup.add(cardGroup);
      this.seatCardGroups.set(idx, cardGroup);
      this.seatCards.set(idx, []);

      const chipGroup = new THREE.Group();
      chipGroup.name = `blackjack_seat_${idx}_chips`;
      this.overlayGroup.add(chipGroup);
      this.seatChipGroups.set(idx, chipGroup);
      this.seatBetCents.set(idx, 0);
    }
  }

  private syncDealerHand(cards: Card[], phase: BlackjackPhase): void {
    if (cards.length === 0) {
      this.clearDealerCards();
      return;
    }

    const spacing =
      cards.length <= 5
        ? 0.125
        : Math.max(0.082, 0.72 / Math.max(1, cards.length - 1));
    const startX = -((cards.length - 1) * spacing) / 2;
    const overlapStepY = spacing < CARD_WIDTH + 0.002 ? 0.0045 : 0.002;

    this.reconcileHandMeshes(
      this.dealerGroup,
      this.dealerCards,
      cards,
      (index) => {
        const x = startX + index * spacing;
        const y = FELT_TOP_Y + 0.005 + index * overlapStepY;
        const targetPos = new THREE.Vector3(x, y, DEALER_CARD_LOCAL_Z);
        const faceDown = phase === 'player_turn' && index >= 1;
        return {
          targetPos,
          targetRotZ: faceDown ? Math.PI : 0,
        };
      },
      1,
    );
  }

  private syncSeatHand(seatIndex: number, cards: Card[]): void {
    const group = this.seatCardGroups.get(seatIndex);
    const list = this.seatCards.get(seatIndex);
    if (!group || !list) return;

    if (cards.length === 0) {
      this.clearSeatCards(seatIndex);
      return;
    }

    const centerX = this.seatCardLocalXs[seatIndex] ?? 0;
    const spacing =
      cards.length <= 5
        ? 0.118
        : Math.max(0.078, 0.56 / Math.max(1, cards.length - 1));
    const startX = centerX - ((cards.length - 1) * spacing) / 2;
    const overlapStepY = spacing < CARD_WIDTH + 0.002 ? 0.0045 : 0.002;

    this.reconcileHandMeshes(
      group,
      list,
      cards,
      (index) => {
        const x = startX + index * spacing;
        const y = FELT_TOP_Y + 0.005 + index * overlapStepY;
        return {
          targetPos: new THREE.Vector3(x, y, PLAYER_CARD_LOCAL_Z),
          targetRotZ: 0,
        };
      },
      0,
    );
  }

  private reconcileHandMeshes(
    parentGroup: THREE.Group,
    existing: AnimatedCard[],
    cards: Card[],
    computeSlot: (index: number) => {
      targetPos: THREE.Vector3;
      targetRotZ: number;
    },
    dealStaggerOffset: number,
  ): void {
    // If existing prefix no longer matches the card keys, reset cleanly
    for (let i = 0; i < Math.min(existing.length, cards.length); i++) {
      if (existing[i].key !== cardKey(cards[i])) {
        this.clearCardList(parentGroup, existing);
        break;
      }
    }

    // Trim any excess meshes
    while (existing.length > cards.length) {
      const removed = existing.pop();
      if (removed) {
        parentGroup.remove(removed.mesh);
      }
    }

    const wasEmpty = existing.length === 0;
    let newlySpawnedCount = 0;

    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const slot = computeSlot(i);
      const current = existing[i];

      if (current) {
        // Smoothly glide existing cards if layout width shifted
        if (current.targetPos.distanceToSquared(slot.targetPos) > 1e-6) {
          current.startPos.copy(current.mesh.position);
          current.targetPos.copy(slot.targetPos);
          current.slideDelay = 0;
          current.slideElapsed = 0;
          current.slideDuration = CARD_RESLIDE_DURATION;
          current.sliding = true;
        }

        // Trigger smooth 180-degree flip when face-down state changes
        if (Math.abs(current.targetRotZ - slot.targetRotZ) > 1e-4) {
          current.startRotZ = current.currentRotZ;
          current.targetRotZ = slot.targetRotZ;
          current.flipElapsed = 0;
          current.flipping = true;
        }
      } else {
        const mesh = this.createCardMesh(card);
        mesh.position.copy(SHOE_LOCAL_POS);
        mesh.rotation.set(0, 0, slot.targetRotZ);
        parentGroup.add(mesh);

        const staggerOrder = wasEmpty
          ? i * 2 + dealStaggerOffset
          : newlySpawnedCount;
        newlySpawnedCount += 1;

        existing.push({
          key: cardKey(card),
          mesh,
          startPos: SHOE_LOCAL_POS.clone(),
          targetPos: slot.targetPos.clone(),
          slideDelay: staggerOrder * CARD_DEAL_STAGGER,
          slideElapsed: 0,
          slideDuration: CARD_SLIDE_DURATION,
          sliding: true,
          startRotZ: slot.targetRotZ,
          currentRotZ: slot.targetRotZ,
          targetRotZ: slot.targetRotZ,
          flipElapsed: 0,
          flipping: false,
        });
      }
    }
  }

  private syncSeatChips(seatIndex: number, betCents: number): void {
    const normalizedBet = Math.max(0, Math.floor(betCents));
    if (this.seatBetCents.get(seatIndex) === normalizedBet) {
      return;
    }
    this.seatBetCents.set(seatIndex, normalizedBet);

    const chipGroup = this.seatChipGroups.get(seatIndex);
    if (!chipGroup) return;

    while (chipGroup.children.length > 0) {
      chipGroup.remove(chipGroup.children[chipGroup.children.length - 1]);
    }

    if (normalizedBet <= 0) {
      return;
    }

    const chips = buildChipBreakdown(normalizedBet);
    const centerX = this.seatCardLocalXs[seatIndex] ?? 0;
    const stackCount = Math.ceil(chips.length / MAX_CHIPS_PER_STACK);
    const stackSpacing = CHIP_RADIUS * 2.25;
    const firstStackX = centerX - ((stackCount - 1) * stackSpacing) / 2;

    for (let i = 0; i < chips.length; i++) {
      const stackIdx = Math.floor(i / MAX_CHIPS_PER_STACK);
      const heightIdx = i % MAX_CHIPS_PER_STACK;
      const mats = this.getChipMaterials(chips[i]);

      const chipMesh = new THREE.Mesh(this.chipGeometry, [
        mats.sideMaterial,
        mats.capMaterial,
        mats.capMaterial,
      ]);
      chipMesh.position.set(
        firstStackX + stackIdx * stackSpacing,
        FELT_TOP_Y + CHIP_HEIGHT / 2 + heightIdx * (CHIP_HEIGHT + 0.0005),
        BET_CHIP_LOCAL_Z,
      );
      chipMesh.rotation.y = (i * 0.45) % (Math.PI * 2);
      chipGroup.add(chipMesh);
    }
  }

  private createCardMesh(card: Card): THREE.Mesh {
    const frontMaterial = this.getCardFrontMaterial(card);
    // BoxGeometry material order: [+X, -X, +Y (front face), -Y (back face), +Z, -Z]
    const materials: THREE.Material[] = [
      this.cardEdgeMaterial,
      this.cardEdgeMaterial,
      frontMaterial,
      this.cardBackMaterial,
      this.cardEdgeMaterial,
      this.cardEdgeMaterial,
    ];
    const mesh = new THREE.Mesh(this.cardGeometry, materials);
    mesh.name = `bj_card_${cardKey(card)}`;
    return mesh;
  }

  private getCardFrontMaterial(card: Card): THREE.MeshStandardMaterial {
    const key = cardKey(card);
    const cached = this.cardFrontCache.get(key);
    if (cached) {
      return cached.material;
    }

    const texture = createCardFrontTexture(card);
    const material = new THREE.MeshStandardMaterial({
      map: texture ?? undefined,
      color: texture ? 0xffffff : 0xfbfaf5,
      roughness: 0.42,
      metalness: 0.04,
    });
    this.cardFrontCache.set(key, { texture, material });
    return material;
  }

  private getChipMaterials(spec: ChipDenomSpec): CachedChipMaterials {
    const cached = this.chipMaterialCache.get(spec.cents);
    if (cached) {
      return cached;
    }

    const texture = createChipTopTexture(spec);
    const sideMaterial = new THREE.MeshStandardMaterial({
      color: spec.bodyColor,
      roughness: 0.38,
      metalness: 0.12,
    });
    const capMaterial = new THREE.MeshStandardMaterial({
      map: texture ?? undefined,
      color: texture ? 0xffffff : spec.bodyColor,
      roughness: 0.35,
      metalness: 0.1,
    });

    const entry: CachedChipMaterials = { texture, sideMaterial, capMaterial };
    this.chipMaterialCache.set(spec.cents, entry);
    return entry;
  }

  private updateAnimatedCard(card: AnimatedCard, dt: number): void {
    let slideLift = 0;

    if (card.sliding) {
      if (card.slideDelay > 0) {
        card.slideDelay = Math.max(0, card.slideDelay - dt);
        card.mesh.position.copy(card.startPos);
      } else {
        card.slideElapsed += dt;
        const rawT =
          card.slideDuration > 0
            ? Math.min(1, card.slideElapsed / card.slideDuration)
            : 1;
        const eased = 1 - Math.pow(1 - rawT, 3);

        card.mesh.position.lerpVectors(card.startPos, card.targetPos, eased);
        slideLift = Math.sin(rawT * Math.PI) * 0.032;

        if (rawT >= 1) {
          card.mesh.position.copy(card.targetPos);
          card.sliding = false;
          slideLift = 0;
        }
      }
    } else {
      card.mesh.position.copy(card.targetPos);
    }

    let flipLift = 0;
    if (card.flipping) {
      card.flipElapsed += dt;
      const rawT = Math.min(1, card.flipElapsed / CARD_FLIP_DURATION);
      const eased =
        rawT < 0.5
          ? 4 * rawT * rawT * rawT
          : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

      card.currentRotZ =
        card.startRotZ + (card.targetRotZ - card.startRotZ) * eased;
      card.mesh.rotation.z = card.currentRotZ;

      // Lift smoothly during the 180-degree roll so corners never clip the felt
      flipLift = Math.abs(Math.sin(card.currentRotZ)) * 0.068;

      if (rawT >= 1) {
        card.currentRotZ = card.targetRotZ;
        card.mesh.rotation.z = card.targetRotZ;
        card.flipping = false;
        flipLift = 0;
      }
    }

    if (slideLift > 0 || flipLift > 0) {
      card.mesh.position.y += slideLift + flipLift;
    }
  }

  private clearDealerCards(): void {
    this.clearCardList(this.dealerGroup, this.dealerCards);
  }

  private clearSeatCards(seatIndex: number): void {
    const group = this.seatCardGroups.get(seatIndex);
    const list = this.seatCards.get(seatIndex);
    if (group && list) {
      this.clearCardList(group, list);
    }
  }

  private clearSeat(seatIndex: number): void {
    this.clearSeatCards(seatIndex);
    this.syncSeatChips(seatIndex, 0);
  }

  private clearCardList(
    parentGroup: THREE.Group,
    list: AnimatedCard[],
  ): void {
    for (const item of list) {
      parentGroup.remove(item.mesh);
    }
    list.length = 0;
  }
}
