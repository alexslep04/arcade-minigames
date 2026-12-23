import * as THREE from 'three';
import type { BaccaratState, Card, Suit } from '../sim/types';
import type { BaccaratSeatId } from './interactables';
import type { SeatAnchor } from './seatedTable';

const FELT_TOP_Y = 0.925;
const CARD_WIDTH = 0.11;
const CARD_THICKNESS = 0.004;
const CARD_DEPTH = 0.16;

const SEAT_LOCAL_XS = [-0.78, 0, 0.78] as const;
const SEAT_LOCAL_Z = 0.94;
const CAMERA_LOCAL_Y = 1.56;
const CAMERA_LOCAL_Z = 0.96;
const LOOK_AT_LOCAL_Y = 0.93;
const LOOK_AT_LOCAL_Z = 0.04;
const STAND_UP_LOCAL_Z = 1.48;

const PLAYER_ZONE_CENTER_X = -0.46;
const BANKER_ZONE_CENTER_X = 0.46;
const CARD_ROW_LOCAL_Z = -0.08;

const SEAT_IDS: readonly BaccaratSeatId[] = [
  'baccarat_seat_0',
  'baccarat_seat_1',
  'baccarat_seat_2',
];

const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

const RED_SUITS = new Set<Suit>(['hearts', 'diamonds']);

interface CachedCardFace {
  texture: THREE.CanvasTexture | null;
  material: THREE.MeshStandardMaterial;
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

function createBaccaratFeltTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(1024, 512);
  if (!surface) {
    return null;
  }
  const { canvas, ctx } = surface;

  // Deep casino emerald felt
  ctx.fillStyle = '#0c4d2d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle gold outer border
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(32, 32, canvas.width - 64, canvas.height - 64);

  // Header
  ctx.fillStyle = '#f5d77f';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PUNTO BANCO • BACCARAT', canvas.width / 2, 74);

  // Card placement zones: PLAYER (left) & BANKER (right)
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 4;
  ctx.strokeRect(110, 122, 340, 162);
  ctx.strokeRect(574, 122, 340, 162);

  ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
  ctx.fillRect(110, 122, 340, 162);
  ctx.fillRect(574, 122, 340, 162);

  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText('PLAYER', 280, 152);
  ctx.fillText('BANKER', 744, 152);

  // Betting bands along front of felt: PLAYER | TIE | BANKER
  const zones = [
    { x: 96, w: 260, label: 'PLAYER', sub: 'PAYS 1 TO 1', tint: 'rgba(37, 99, 235, 0.22)' },
    { x: 382, w: 260, label: 'TIE', sub: 'PAYS 8 TO 1', tint: 'rgba(212, 175, 55, 0.22)' },
    { x: 668, w: 260, label: 'BANKER', sub: 'PAYS 0.95 TO 1', tint: 'rgba(185, 28, 28, 0.22)' },
  ];

  for (const zone of zones) {
    ctx.fillStyle = zone.tint;
    ctx.fillRect(zone.x, 316, zone.w, 136);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 4;
    ctx.strokeRect(zone.x, 316, zone.w, 136);

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.fillText(zone.label, zone.x + zone.w / 2, 368);

    ctx.fillStyle = '#f5d77f';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(zone.sub, zone.x + zone.w / 2, 416);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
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

  ctx.fillStyle = '#fbfaf5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#27272a';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

  ctx.strokeStyle = 'rgba(24, 24, 27, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = 'bold 42px Georgia, "Times New Roman", serif';
  ctx.fillText(card.rank, 18, 16);
  ctx.font = 'bold 34px Georgia, "Times New Roman", serif';
  ctx.fillText(suitChar, 20, 58);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 92px Georgia, "Times New Roman", serif';
  ctx.fillText(suitChar, canvas.width / 2, canvas.height / 2 + 4);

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

  ctx.fillStyle = '#f8f5ec';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#12355b';
  ctx.fillRect(10, 10, canvas.width - 20, canvas.height - 20);

  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 44px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♦', canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function cardKey(card: Card): string {
  return `${card.rank}_${card.suit}`;
}

/**
 * Physical 3D Baccarat table with green/gold felt (`PLAYER`, `BANKER`, `TIE` zones),
 * 3 seated anchors (`baccarat_seat_0..2`), and 3D face-up Player & Banker card rendering.
 */
export class BaccaratTable3D {
  readonly group: THREE.Group;
  readonly seats: SeatAnchor[] = [];

  private readonly seatMeshes = new Map<BaccaratSeatId, THREE.Object3D>();
  private readonly playerCardGroup: THREE.Group;
  private readonly bankerCardGroup: THREE.Group;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly cardGeometry: THREE.BoxGeometry;
  private readonly cardEdgeMaterial: THREE.MeshStandardMaterial;
  private readonly cardBackMaterial: THREE.MeshStandardMaterial;
  private readonly cardFrontCache = new Map<string, CachedCardFace>();

  private disposed = false;

  constructor(
    position?: THREE.Vector3 | [number, number, number],
    rotationY = 0,
  ) {
    this.group = new THREE.Group();
    this.group.name = 'baccarat_table_3d';
    if (position instanceof THREE.Vector3) {
      this.group.position.copy(position);
    } else if (Array.isArray(position)) {
      this.group.position.set(position[0], position[1], position[2]);
    }
    this.group.rotation.y = rotationY;

    this.cardGeometry = this.trackGeometry(
      new THREE.BoxGeometry(CARD_WIDTH, CARD_THICKNESS, CARD_DEPTH),
    );
    this.cardEdgeMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xede8dc,
        roughness: 0.6,
        metalness: 0.0,
      }),
    );

    const backTex = createCardBackTexture();
    if (backTex) {
      this.ownedTextures.push(backTex);
    }
    this.cardBackMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: backTex ?? undefined,
        color: backTex ? 0xffffff : 0x12355b,
        roughness: 0.45,
        metalness: 0.08,
      }),
    );

    this.playerCardGroup = new THREE.Group();
    this.playerCardGroup.name = 'baccarat_player_cards';
    this.bankerCardGroup = new THREE.Group();
    this.bankerCardGroup.name = 'baccarat_banker_cards';

    this.buildTableGeometry();
    this.group.add(this.playerCardGroup, this.bankerCardGroup);
    this.updateSeatAnchors();
  }

  getSeatMesh(seatId: BaccaratSeatId): THREE.Object3D | null {
    return this.seatMeshes.get(seatId) ?? null;
  }

  /**
   * Recomputes world-space seat anchors from the table group's current transform.
   */
  updateSeatAnchors(): void {
    this.group.updateMatrixWorld(true);
    this.seats.length = 0;

    const worldQuat = new THREE.Quaternion();
    this.group.getWorldQuaternion(worldQuat);

    const cardForward = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(worldQuat)
      .normalize();
    const cardRight = new THREE.Vector3(1, 0, 0)
      .applyQuaternion(worldQuat)
      .normalize();

    SEAT_IDS.forEach((seatId, idx) => {
      const seatLocalX = SEAT_LOCAL_XS[idx];
      const cameraPos = this.group.localToWorld(
        new THREE.Vector3(seatLocalX, CAMERA_LOCAL_Y, CAMERA_LOCAL_Z),
      );
      const lookAt = this.group.localToWorld(
        new THREE.Vector3(seatLocalX * 0.4, LOOK_AT_LOCAL_Y, LOOK_AT_LOCAL_Z),
      );
      const standUpPos = this.group.localToWorld(
        new THREE.Vector3(seatLocalX, 0, STAND_UP_LOCAL_Z),
      );
      const tableAimWorld = this.group.localToWorld(
        new THREE.Vector3(seatLocalX, 0, 0),
      );
      const standUpYaw = Math.atan2(
        -(tableAimWorld.x - standUpPos.x),
        -(tableAimWorld.z - standUpPos.z),
      );
      const cardOrigin = this.group.localToWorld(
        new THREE.Vector3(seatLocalX * 0.75, FELT_TOP_Y, CARD_ROW_LOCAL_Z),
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
    });
  }

  /**
   * Renders Player and Banker 3D cards face-up on the Baccarat felt, or clears
   * the table when in betting/empty state.
   */
  syncHand(state: BaccaratState): void {
    if (this.disposed) return;

    this.clearCardGroup(this.playerCardGroup);
    this.clearCardGroup(this.bankerCardGroup);

    if (
      state.phase === 'betting' ||
      (state.playerHand.length === 0 && state.bankerHand.length === 0)
    ) {
      return;
    }

    this.mountHand(this.playerCardGroup, state.playerHand, PLAYER_ZONE_CENTER_X);
    this.mountHand(this.bankerCardGroup, state.bankerHand, BANKER_ZONE_CENTER_X);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.clearCardGroup(this.playerCardGroup);
    this.clearCardGroup(this.bankerCardGroup);

    for (const cached of this.cardFrontCache.values()) {
      cached.material.dispose();
      cached.texture?.dispose();
    }
    this.cardFrontCache.clear();

    for (const geom of this.ownedGeometries) {
      geom.dispose();
    }
    this.ownedGeometries.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;

    this.seatMeshes.clear();
    this.group.clear();
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geom: T): T {
    this.ownedGeometries.push(geom);
    return geom;
  }

  private trackMaterial<T extends THREE.Material>(mat: T): T {
    this.ownedMaterials.push(mat);
    return mat;
  }

  private buildTableGeometry(): void {
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x3b1f14,
        roughness: 0.45,
        metalness: 0.15,
      }),
    );
    const goldMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.28,
        metalness: 0.78,
      }),
    );
    const railPadMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x1c1214,
        roughness: 0.55,
        metalness: 0.1,
      }),
    );

    const legGeo = this.trackGeometry(
      new THREE.CylinderGeometry(0.14, 0.22, 0.78, 12),
    );
    const ringGeo = this.trackGeometry(
      new THREE.CylinderGeometry(0.24, 0.24, 0.05, 12),
    );
    for (const x of [-0.82, 0.82]) {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(x, 0.39, 0);
      this.group.add(leg);

      const ring = new THREE.Mesh(ringGeo, goldMat);
      ring.position.set(x, 0.03, 0);
      this.group.add(ring);
    }

    // Table body
    const frame = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(2.56, 0.16, 1.32)),
      woodMat,
    );
    frame.position.set(0, 0.84, 0);
    this.group.add(frame);

    // Padded armrest along front (+Z)
    const armrest = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(2.58, 0.08, 0.14)),
      railPadMat,
    );
    armrest.position.set(0, 0.93, 0.62);
    this.group.add(armrest);

    // Gold rails
    const backRail = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(2.6, 0.04, 0.04)),
      goldMat,
    );
    backRail.position.set(0, 0.92, -0.66);
    this.group.add(backRail);

    const sideRailGeo = this.trackGeometry(
      new THREE.BoxGeometry(0.04, 0.04, 1.34),
    );
    for (const sx of [-1.28, 1.28]) {
      const sideRail = new THREE.Mesh(sideRailGeo, goldMat);
      sideRail.position.set(sx, 0.92, 0);
      this.group.add(sideRail);
    }

    // Green & gold Baccarat felt
    const feltTex = createBaccaratFeltTexture();
    if (feltTex) {
      this.ownedTextures.push(feltTex);
    }
    const feltMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: feltTex ?? undefined,
        color: feltTex ? 0xffffff : 0x0c4d2d,
        roughness: 0.9,
        metalness: 0.0,
      }),
    );
    const felt = new THREE.Mesh(
      this.trackGeometry(new THREE.PlaneGeometry(2.34, 1.1)),
      feltMat,
    );
    felt.rotation.x = -Math.PI / 2;
    felt.position.set(0, FELT_TOP_Y, -0.02);
    this.group.add(felt);

    // Card shoe on dealer right
    const shoeMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x16161c, roughness: 0.35 }),
    );
    const shoe = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(0.16, 0.12, 0.34)),
      shoeMat,
    );
    shoe.position.set(0.98, 0.98, -0.36);
    shoe.rotation.y = -0.22;
    this.group.add(shoe);

    // 3 velvet/brass seat stools
    const seatBaseGeo = this.trackGeometry(
      new THREE.CylinderGeometry(0.22, 0.24, 0.04, 14),
    );
    const seatPostGeo = this.trackGeometry(
      new THREE.CylinderGeometry(0.045, 0.055, 0.6, 10),
    );
    const seatCushionGeo = this.trackGeometry(
      new THREE.CylinderGeometry(0.21, 0.2, 0.1, 16),
    );
    const seatHitboxGeo = this.trackGeometry(
      new THREE.BoxGeometry(0.72, 1.15, 0.92),
    );
    const velvetMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x164e3b,
        roughness: 0.82,
        metalness: 0.05,
      }),
    );
    const hitboxMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      }),
    );

    SEAT_IDS.forEach((seatId, idx) => {
      const seatGroup = new THREE.Group();
      seatGroup.name = seatId;
      seatGroup.userData.seatIndex = idx;
      seatGroup.position.set(SEAT_LOCAL_XS[idx], 0, SEAT_LOCAL_Z);

      const base = new THREE.Mesh(seatBaseGeo, goldMat);
      base.position.y = 0.02;
      seatGroup.add(base);

      const post = new THREE.Mesh(seatPostGeo, goldMat);
      post.position.y = 0.32;
      seatGroup.add(post);

      const cushion = new THREE.Mesh(seatCushionGeo, velvetMat);
      cushion.position.y = 0.65;
      seatGroup.add(cushion);

      const hitbox = new THREE.Mesh(seatHitboxGeo, hitboxMat);
      hitbox.position.set(0, 0.62, -0.22);
      seatGroup.add(hitbox);

      this.group.add(seatGroup);
      this.seatMeshes.set(seatId, seatGroup);
    });
  }

  private mountHand(
    parent: THREE.Group,
    hand: readonly Card[],
    zoneCenterX: number,
  ): void {
    if (hand.length === 0) return;
    const spacing = 0.135;
    const startX = zoneCenterX - ((hand.length - 1) * spacing) / 2;

    hand.forEach((card, idx) => {
      const mesh = this.createCardMesh(card);
      mesh.position.set(
        startX + idx * spacing,
        FELT_TOP_Y + 0.005 + idx * 0.002,
        CARD_ROW_LOCAL_Z,
      );
      mesh.rotation.set(0, 0, 0);
      parent.add(mesh);
    });
  }

  private createCardMesh(card: Card): THREE.Mesh {
    const frontMat = this.getCardFrontMaterial(card);
    // BoxGeometry material order: +X, -X, +Y (front face-up), -Y (back), +Z, -Z
    const mesh = new THREE.Mesh(this.cardGeometry, [
      this.cardEdgeMaterial,
      this.cardEdgeMaterial,
      frontMat,
      this.cardBackMaterial,
      this.cardEdgeMaterial,
      this.cardEdgeMaterial,
    ]);
    mesh.name = `baccarat_card_${cardKey(card)}`;
    return mesh;
  }

  private getCardFrontMaterial(card: Card): THREE.MeshStandardMaterial {
    const key = cardKey(card);
    const existing = this.cardFrontCache.get(key);
    if (existing) {
      return existing.material;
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

  private clearCardGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      group.remove(group.children[group.children.length - 1]);
    }
  }
}
