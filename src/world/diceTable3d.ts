import * as THREE from 'three';
import type { DiceBetTarget, GameState, PlayerId } from '../sim/types';
import { ChipStackRenderer } from './casinoChips';
import type {
  DiceBetInteractableId,
  DiceSeatId,
  InteractableId,
  InteractableManager,
} from './interactables';
import type { SeatAnchor } from './seatedTable';

const TABLE_TOP_Y = 0.92;
export const DICE_TABLE_FELT_Y = TABLE_TOP_Y + 0.005;
const PIT_FELT_Y = 0.935;
export const DIE_SIZE = 0.088;
const DIE_HALF = DIE_SIZE / 2;
const ROLL_DURATION_SEC = 1.1;

const FELT_WIDTH = 2.34;
const FELT_DEPTH = 1.14;
const FELT_CENTER_Z = 0;

export const DICE_PIT_CENTER_Z = -0.22;
export const DICE_PIT_DEPTH = 0.4;
export const DICE_PIT_RIM_HEIGHT = 0.06;
export const DICE_ZONES_CENTER_Z = 0.28;
const DICE_ZONES_DEPTH = 0.32;
export const DICE_ZONES_MIN_Z = DICE_ZONES_CENTER_Z - DICE_ZONES_DEPTH / 2;
export const DICE_ZONES_MAX_Z = DICE_ZONES_CENTER_Z + DICE_ZONES_DEPTH / 2;

// Walk-up felt hit zones match the painted zones (canvas 1024 wide -> x = (cx/1024 - 0.5) * FELT_WIDTH).
const BET_ZONE_WIDTH = 0.6;
const BET_ZONE_DEPTH = 0.3;
const BET_ZONE_HEIGHT = 0.018;
const BET_ZONES: readonly {
  id: DiceBetInteractableId;
  target: DiceBetTarget;
  x: number;
}[] = [
  { id: 'dice_bet_under_7', target: 'under_7', x: -0.683 },
  { id: 'dice_bet_exact_7', target: 'exact_7', x: 0 },
  { id: 'dice_bet_over_7', target: 'over_7', x: 0.683 },
];
const CHIP_RADIUS = 0.03;
const CHIP_HEIGHT = 0.0085;

const SEAT_LOCAL_XS = [-0.78, 0, 0.78] as const;
const SEAT_LOCAL_Z = 0.94;
const CAMERA_LOCAL_Y = 1.94;
const CAMERA_LOCAL_Z = 1.25;
const LOOK_AT_LOCAL_Y = DICE_TABLE_FELT_Y;
const LOOK_AT_LOCAL_Z = 0.16;
const STAND_UP_LOCAL_Z = 1.48;

const SEAT_IDS: readonly DiceSeatId[] = [
  'dice_seat_0',
  'dice_seat_1',
  'dice_seat_2',
];

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Standard opposite-faces-sum-to-7 BoxGeometry face normal mapping:
 *   +X (mat 0) = 2, -X (mat 1) = 5
 *   +Y (mat 2) = 1, -Y (mat 3) = 6
 *   +Z (mat 4) = 3, -Z (mat 5) = 4
 */
export const DIE_FACE_NORMALS: Readonly<Record<number, THREE.Vector3>> = {
  1: new THREE.Vector3(0, 1, 0),
  2: new THREE.Vector3(1, 0, 0),
  3: new THREE.Vector3(0, 0, 1),
  4: new THREE.Vector3(0, 0, -1),
  5: new THREE.Vector3(-1, 0, 0),
  6: new THREE.Vector3(0, -1, 0),
};

const BOX_FACE_VALUES: readonly [number, number, number, number, number, number] =
  [2, 5, 1, 6, 3, 4];

const RESTING_POSITIONS: readonly [THREE.Vector3, THREE.Vector3] = [
  new THREE.Vector3(-0.14, PIT_FELT_Y + DIE_HALF, DICE_PIT_CENTER_Z + 0.03),
  new THREE.Vector3(0.14, PIT_FELT_Y + DIE_HALF, DICE_PIT_CENTER_Z - 0.03),
];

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

function createDieFaceTexture(value: number): THREE.CanvasTexture | null {
  const surface = createCanvas2D(128, 128);
  if (!surface) {
    return null;
  }
  const { canvas, ctx } = surface;

  // Glossy casino ivory/white die face
  ctx.fillStyle = '#faf8f2';
  ctx.fillRect(0, 0, 128, 128);

  // Subtle rounded inner border
  ctx.strokeStyle = '#d4cfc2';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 120, 120);

  const pipPositions: Record<number, Array<[number, number]>> = {
    1: [[64, 64]],
    2: [
      [34, 34],
      [94, 94],
    ],
    3: [
      [34, 34],
      [64, 64],
      [94, 94],
    ],
    4: [
      [34, 34],
      [94, 34],
      [34, 94],
      [94, 94],
    ],
    5: [
      [34, 34],
      [94, 34],
      [64, 64],
      [34, 94],
      [94, 94],
    ],
    6: [
      [34, 30],
      [94, 30],
      [34, 64],
      [94, 64],
      [34, 98],
      [94, 98],
    ],
  };

  const pips = pipPositions[value] ?? pipPositions[1];
  // Classic crimson ace pip, obsidian for 2-6
  ctx.fillStyle = value === 1 ? '#b91c1c' : '#14161c';
  for (const [px, py] of pips) {
    ctx.beginPath();
    ctx.arc(px, py, value === 1 ? 14 : 11, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createDiceFeltTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(1024, 512);
  if (!surface) {
    return null;
  }
  const { canvas, ctx } = surface;

  // Deep crimson-burgundy casino dice felt
  ctx.fillStyle = '#4c101b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  const zToCanvasY = (z: number): number =>
    ((z - (FELT_CENTER_Z - FELT_DEPTH / 2)) / FELT_DEPTH) * canvas.height;

  // Back-half pit outline
  const pitTopY = zToCanvasY(DICE_PIT_CENTER_Z - DICE_PIT_DEPTH / 2);
  const pitBotY = zToCanvasY(DICE_PIT_CENTER_Z + DICE_PIT_DEPTH / 2);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(260, pitTopY, 504, pitBotY - pitTopY);

  // Header between pit and front betting zones
  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 30px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HIGH-LOW DICE', canvas.width / 2, zToCanvasY(0.068));

  // Betting zones cleanly across front half: UNDER 7 (1:1) | EXACT 7 (4:1) | OVER 7 (1:1)
  const zoneTopY = zToCanvasY(DICE_ZONES_MIN_Z);
  const zoneHeight = zToCanvasY(DICE_ZONES_MAX_Z) - zoneTopY;
  const zones = [
    { x: 76, w: 274, title: 'UNDER 7', sub: '(1:1)' },
    { x: 375, w: 274, title: 'EXACT 7', sub: '(4:1)' },
    { x: 674, w: 274, title: 'OVER 7', sub: '(1:1)' },
  ];

  for (const zone of zones) {
    ctx.fillStyle = 'rgba(212, 175, 55, 0.18)';
    ctx.fillRect(zone.x, zoneTopY, zone.w, zoneHeight);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 5;
    ctx.strokeRect(zone.x, zoneTopY, zone.w, zoneHeight);

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.fillText(zone.title, zone.x + zone.w / 2, zoneTopY + zoneHeight * 0.36);

    ctx.fillStyle = '#f5d77f';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(zone.sub, zone.x + zone.w / 2, zoneTopY + zoneHeight * 0.72);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function clampDieValue(value: number): number {
  return Math.max(1, Math.min(6, Math.round(value)));
}

/**
 * Returns a quaternion that rotates the die so that the face `value` (1..6)
 * points strictly along world +Y `(0, 1, 0)`, with an optional Y-axis yaw.
 */
function quaternionForTopFace(value: number, yawRad = 0): THREE.Quaternion {
  const face = clampDieValue(value);
  const base = new THREE.Quaternion();

  switch (face) {
    case 1: // +Y -> +Y
      base.identity();
      break;
    case 2: // +X -> +Y (+90 deg around Z)
      base.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
      break;
    case 3: // +Z -> +Y (-90 deg around X)
      base.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
      break;
    case 4: // -Z -> +Y (+90 deg around X)
      base.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
      break;
    case 5: // -X -> +Y (-90 deg around Z)
      base.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
      break;
    case 6: // -Y -> +Y (180 deg around X)
      base.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      break;
  }

  if (yawRad !== 0) {
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(WORLD_UP, yawRad);
    base.premultiply(yawQuat);
  }

  return base.normalize();
}

interface DieRollTrack {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  spinAxis: THREE.Vector3;
  spinRadians: number;
  targetQuat: THREE.Quaternion;
  bouncePhase: number;
}

/**
 * Physical 3D High-Low Dice table with felt-lined wooden-rimmed dice pit,
 * `UNDER 7 (1:1)`, `EXACT 7 (4:1)`, and `OVER 7 (1:1)` markings, 3 seat anchors,
 * and 2 tumbling 3D pip-textured dice that settle on the exact rolled faces.
 */
export class DiceTable3D {
  readonly group: THREE.Group;
  readonly seats: SeatAnchor[] = [];

  private readonly seatMeshes = new Map<DiceSeatId, THREE.Object3D>();
  private readonly diceMeshes: [THREE.Mesh, THREE.Mesh];

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly chipsGroup: THREE.Group;
  private readonly hitZonesGroup: THREE.Group;
  private readonly hitZoneMaterial: THREE.MeshBasicMaterial;
  private readonly hoverHighlightMesh: THREE.Mesh;
  private readonly chipRenderer = new ChipStackRenderer(CHIP_RADIUS, CHIP_HEIGHT);
  private lastBetsSignature = '';

  private rolling = false;
  private rollElapsed = 0;
  private onRollComplete: (() => void) | null = null;
  private rollTracks: [DieRollTrack, DieRollTrack] | null = null;
  private rollCounter = 0;
  private disposed = false;

  private readonly tempSpinQuat = new THREE.Quaternion();
  private readonly tempTumbleQuat = new THREE.Quaternion();

  constructor(
    position?: THREE.Vector3 | [number, number, number],
    rotationY = 0,
  ) {
    this.group = new THREE.Group();
    this.group.name = 'dice_table_3d';
    if (position instanceof THREE.Vector3) {
      this.group.position.copy(position);
    } else if (Array.isArray(position)) {
      this.group.position.set(position[0], position[1], position[2]);
    }
    this.group.rotation.y = rotationY;

    this.buildTableGeometry();
    this.diceMeshes = this.buildDiceMeshes();

    this.chipsGroup = new THREE.Group();
    this.chipsGroup.name = 'dice_felt_chips';
    this.hitZonesGroup = new THREE.Group();
    this.hitZonesGroup.name = 'dice_direct_hit_zones';
    this.hitZoneMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }),
    );
    this.hoverHighlightMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.PlaneGeometry(BET_ZONE_WIDTH, BET_ZONE_DEPTH)),
      this.trackMaterial(
        new THREE.MeshBasicMaterial({
          color: 0xffd166,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    this.hoverHighlightMesh.name = 'dice_bet_highlight';
    this.hoverHighlightMesh.rotation.x = -Math.PI / 2;
    this.hoverHighlightMesh.position.set(0, DICE_TABLE_FELT_Y + 0.004, DICE_ZONES_CENTER_Z);
    this.hoverHighlightMesh.visible = false;
    this.group.add(this.chipsGroup, this.hitZonesGroup, this.hoverHighlightMesh);

    this.reset();
    this.updateSeatAnchors();
  }

  /**
   * Registers invisible walk-up hit zones in table-local space: the 3 painted
   * betting spots, the dice pit (roll) and a Clear Bets plaque on the right rail.
   */
  registerDirectInteractables(interactables: InteractableManager): void {
    if (this.disposed || this.hitZonesGroup.children.length > 0) return;

    const addZone = (
      id: InteractableId,
      size: [number, number, number],
      pos: [number, number, number],
    ): void => {
      const mesh = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(size[0], size[1], size[2])),
        this.hitZoneMaterial,
      );
      mesh.name = id;
      mesh.position.set(pos[0], pos[1], pos[2]);
      this.hitZonesGroup.add(mesh);
      interactables.register(id, mesh);
    };

    for (const zone of BET_ZONES) {
      addZone(
        zone.id,
        [BET_ZONE_WIDTH, BET_ZONE_HEIGHT, BET_ZONE_DEPTH],
        [zone.x, DICE_TABLE_FELT_Y + BET_ZONE_HEIGHT / 2, DICE_ZONES_CENTER_Z],
      );
    }
    addZone('dice_roll', [1.15, 0.16, 0.4], [0, PIT_FELT_Y + 0.08, DICE_PIT_CENTER_Z]);
    addZone(
      'dice_clear_bets',
      [0.14, 0.06, 0.3],
      [1.08, DICE_TABLE_FELT_Y + 0.03, DICE_ZONES_CENTER_Z],
    );
  }

  /**
   * Gold hover glow over the aimed betting spot; hidden for other ids and while rolling.
   */
  setHighlightedBetId(id: InteractableId | null): void {
    const zone = this.rolling || this.disposed ? undefined : BET_ZONES.find((z) => z.id === id);
    if (!zone) {
      this.hoverHighlightMesh.visible = false;
      return;
    }
    this.hoverHighlightMesh.position.x = zone.x;
    this.hoverHighlightMesh.visible = true;
  }

  /**
   * Renders one chip stack per target with pending walk-up bets (deduped on a signature).
   */
  syncBets(state: GameState, playerId: PlayerId): void {
    if (this.disposed) return;
    const pendingBets = state.players[playerId]?.highLowDice.pendingBets ?? [];
    const stacks = BET_ZONES.map((zone) => ({
      x: zone.x,
      z: DICE_ZONES_CENTER_Z,
      cents: pendingBets
        .filter((bet) => bet.target === zone.target)
        .reduce((sum, bet) => sum + bet.amountCents, 0),
    })).filter((stack) => stack.cents > 0);

    const signature = stacks.map((stack) => `${stack.x}:${stack.cents}`).join('|');
    if (signature === this.lastBetsSignature) return;
    this.lastBetsSignature = signature;
    this.chipRenderer.render(this.chipsGroup, stacks, DICE_TABLE_FELT_Y);
  }

  getSeatMesh(seatId: DiceSeatId): THREE.Object3D | null {
    return this.seatMeshes.get(seatId) ?? null;
  }

  getDiceMeshes(): readonly [THREE.Mesh, THREE.Mesh] {
    return this.diceMeshes;
  }

  isRolling(): boolean {
    return this.rolling;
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
        new THREE.Vector3(seatLocalX * 0.12, LOOK_AT_LOCAL_Y, LOOK_AT_LOCAL_Z),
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
        new THREE.Vector3(0, PIT_FELT_Y, 0),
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
   * Starts a ~1.1s tumbling animation inside the dice pit and settles both dice
   * with their top (+Y) faces matching `targetDice` strictly BEFORE firing `onComplete`.
   */
  startRoll(targetDice: [number, number], onComplete?: () => void): void {
    if (this.disposed) return;

    this.rollCounter += 1;
    const d1 = clampDieValue(targetDice[0]);
    const d2 = clampDieValue(targetDice[1]);

    // Deterministic slight yaw variation so repeated rolls look natural
    // while preserving exact +Y face alignment.
    const yaw1 = ((this.rollCounter * 0.73) % 0.6) - 0.3;
    const yaw2 = (((this.rollCounter + 2) * 0.91) % 0.6) - 0.3;

    const track0: DieRollTrack = {
      startPos: new THREE.Vector3(-0.36, PIT_FELT_Y + DIE_HALF + 0.14, DICE_PIT_CENTER_Z + 0.06),
      endPos: RESTING_POSITIONS[0].clone(),
      startQuat: this.diceMeshes[0].quaternion.clone(),
      spinAxis: new THREE.Vector3(0.62, 0.45, 0.64).normalize(),
      spinRadians: Math.PI * 6.5,
      targetQuat: quaternionForTopFace(d1, yaw1),
      bouncePhase: 0,
    };

    const track1: DieRollTrack = {
      startPos: new THREE.Vector3(0.36, PIT_FELT_Y + DIE_HALF + 0.16, DICE_PIT_CENTER_Z + 0.04),
      endPos: RESTING_POSITIONS[1].clone(),
      startQuat: this.diceMeshes[1].quaternion.clone(),
      spinAxis: new THREE.Vector3(-0.55, 0.38, 0.74).normalize(),
      spinRadians: Math.PI * 7.2,
      targetQuat: quaternionForTopFace(d2, yaw2),
      bouncePhase: 0.35,
    };

    this.rollTracks = [track0, track1];
    this.rollElapsed = 0;
    this.rolling = true;
    this.onRollComplete = onComplete ?? null;

    this.diceMeshes[0].position.copy(track0.startPos);
    this.diceMeshes[1].position.copy(track1.startPos);
  }

  update(dt: number): void {
    if (this.disposed || !this.rolling || !this.rollTracks) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt <= 0) return;

    this.rollElapsed += safeDt;
    const rawT = Math.min(1, this.rollElapsed / ROLL_DURATION_SEC);

    if (rawT < 1) {
      const posEase = 1 - Math.pow(1 - rawT, 3);
      // Smoothly blend from rapid tumble into exact target orientation over final 35%
      const settleBlend =
        rawT <= 0.65 ? 0 : Math.pow((rawT - 0.65) / 0.35, 2);

      for (let i = 0; i < 2; i++) {
        const die = this.diceMeshes[i];
        const track = this.rollTracks[i];

        die.position.lerpVectors(track.startPos, track.endPos, posEase);

        // Decaying multi-bounce arc strictly above PIT_FELT_Y + DIE_HALF
        const envelope = Math.pow(1 - rawT, 1.8);
        const bounce =
          Math.abs(Math.sin(rawT * Math.PI * 3.5 + track.bouncePhase)) *
          0.16 *
          envelope;
        die.position.y = Math.max(
          PIT_FELT_Y + DIE_HALF,
          PIT_FELT_Y + DIE_HALF + bounce,
        );

        const spinAngle = track.spinRadians * (1 - Math.pow(1 - rawT, 2));
        this.tempSpinQuat.setFromAxisAngle(track.spinAxis, spinAngle);
        this.tempTumbleQuat.copy(track.startQuat).premultiply(this.tempSpinQuat);
        die.quaternion
          .copy(this.tempTumbleQuat)
          .slerp(track.targetQuat, settleBlend)
          .normalize();
      }
      return;
    }

    // Settle BOTH dice to exact resting pose & exact target quaternion BEFORE callback
    for (let i = 0; i < 2; i++) {
      const die = this.diceMeshes[i];
      const track = this.rollTracks[i];
      die.position.copy(track.endPos);
      die.quaternion.copy(track.targetQuat);
      die.updateMatrixWorld(true);
    }

    this.rolling = false;
    this.rollTracks = null;
    const callback = this.onRollComplete;
    this.onRollComplete = null;
    callback?.();
  }

  reset(): void {
    if (this.disposed) return;
    this.rolling = false;
    this.rollElapsed = 0;
    this.rollTracks = null;
    this.onRollComplete = null;

    this.diceMeshes[0].position.copy(RESTING_POSITIONS[0]);
    this.diceMeshes[0].quaternion.copy(quaternionForTopFace(1, 0.12));
    this.diceMeshes[1].position.copy(RESTING_POSITIONS[1]);
    this.diceMeshes[1].quaternion.copy(quaternionForTopFace(6, -0.18));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rolling = false;
    this.onRollComplete = null;
    this.rollTracks = null;

    this.chipRenderer.clear(this.chipsGroup);
    this.chipRenderer.dispose();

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

  private buildDiceMeshes(): [THREE.Mesh, THREE.Mesh] {
    const dieGeo = this.trackGeometry(
      new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE),
    );

    const faceMaterials: THREE.MeshStandardMaterial[] = BOX_FACE_VALUES.map(
      (faceVal) => {
        const tex = createDieFaceTexture(faceVal);
        if (tex) {
          this.ownedTextures.push(tex);
        }
        return this.trackMaterial(
          new THREE.MeshStandardMaterial({
            map: tex ?? undefined,
            color: tex ? 0xffffff : 0xfaf8f2,
            roughness: 0.25,
            metalness: 0.05,
          }),
        );
      },
    );

    const die1 = new THREE.Mesh(dieGeo, faceMaterials);
    die1.name = 'high_low_die_0';
    const die2 = new THREE.Mesh(dieGeo, faceMaterials);
    die2.name = 'high_low_die_1';

    this.group.add(die1, die2);
    return [die1, die2];
  }

  private buildTableGeometry(): void {
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x3b1f14,
        roughness: 0.42,
        metalness: 0.16,
      }),
    );
    const darkWoodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x26120b,
        roughness: 0.38,
        metalness: 0.18,
      }),
    );
    const goldMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.28,
        metalness: 0.8,
      }),
    );

    // Pedestal legs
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

    // Main table slab
    const baseSlab = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(2.56, 0.16, 1.32)),
      woodMat,
    );
    baseSlab.position.set(0, 0.84, 0);
    this.group.add(baseSlab);

    // Painted felt surface with UNDER 7 / EXACT 7 / OVER 7 markings
    const feltTex = createDiceFeltTexture();
    if (feltTex) {
      this.ownedTextures.push(feltTex);
    }
    const feltMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: feltTex ?? undefined,
        color: feltTex ? 0xffffff : 0x4c101b,
        roughness: 0.9,
        metalness: 0.0,
      }),
    );
    const felt = new THREE.Mesh(
      this.trackGeometry(new THREE.PlaneGeometry(FELT_WIDTH, FELT_DEPTH)),
      feltMat,
    );
    felt.name = 'dice_table_felt';
    felt.rotation.x = -Math.PI / 2;
    felt.position.set(0, DICE_TABLE_FELT_Y, FELT_CENTER_Z);
    this.group.add(felt);

    // Low-rimmed felt-lined dice pit positioned cleanly on the back half
    const pitFloorMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x0f5132,
        roughness: 0.92,
        metalness: 0.0,
      }),
    );
    const pitThickness = PIT_FELT_Y - DICE_TABLE_FELT_Y;
    const pitFloor = new THREE.Mesh(
      this.trackGeometry(
        new THREE.BoxGeometry(1.06, pitThickness, DICE_PIT_DEPTH),
      ),
      pitFloorMat,
    );
    pitFloor.name = 'dice_pit_floor';
    pitFloor.position.set(
      0,
      DICE_TABLE_FELT_Y + pitThickness / 2,
      DICE_PIT_CENTER_Z,
    );
    this.group.add(pitFloor);

    // Bevelled low wooden & gold pit rim framing the back-half pit (0.06m total height)
    const rimGroup = new THREE.Group();
    rimGroup.name = 'dice_pit_rim';
    const rimThickness = 0.04;
    const baseRimHeight = 0.045;
    const bevelCapHeight = DICE_PIT_RIM_HEIGHT - baseRimHeight;
    const halfPitDepth = DICE_PIT_DEPTH / 2;
    const longSpanX = 1.06 + rimThickness * 2;
    const shortSpanZ = DICE_PIT_DEPTH + rimThickness * 2;

    const longBaseGeo = this.trackGeometry(
      new THREE.BoxGeometry(longSpanX, baseRimHeight, rimThickness),
    );
    const longCapGeo = this.trackGeometry(
      new THREE.BoxGeometry(longSpanX - 0.012, bevelCapHeight, rimThickness * 0.65),
    );
    const shortBaseGeo = this.trackGeometry(
      new THREE.BoxGeometry(rimThickness, baseRimHeight, shortSpanZ),
    );
    const shortCapGeo = this.trackGeometry(
      new THREE.BoxGeometry(rimThickness * 0.65, bevelCapHeight, shortSpanZ - 0.012),
    );

    for (const wz of [
      DICE_PIT_CENTER_Z - halfPitDepth - rimThickness / 2,
      DICE_PIT_CENTER_Z + halfPitDepth + rimThickness / 2,
    ]) {
      const base = new THREE.Mesh(longBaseGeo, darkWoodMat);
      base.position.set(0, DICE_TABLE_FELT_Y + baseRimHeight / 2, wz);
      const cap = new THREE.Mesh(longCapGeo, goldMat);
      cap.position.set(
        0,
        DICE_TABLE_FELT_Y + baseRimHeight + bevelCapHeight / 2,
        wz,
      );
      rimGroup.add(base, cap);
    }
    for (const wx of [-0.55, 0.55]) {
      const base = new THREE.Mesh(shortBaseGeo, darkWoodMat);
      base.position.set(
        wx,
        DICE_TABLE_FELT_Y + baseRimHeight / 2,
        DICE_PIT_CENTER_Z,
      );
      const cap = new THREE.Mesh(shortCapGeo, goldMat);
      cap.position.set(
        wx,
        DICE_TABLE_FELT_Y + baseRimHeight + bevelCapHeight / 2,
        DICE_PIT_CENTER_Z,
      );
      rimGroup.add(base, cap);
    }
    this.group.add(rimGroup);

    // Gold perimeter trim
    const frontRim = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(2.6, 0.05, 0.05)),
      goldMat,
    );
    frontRim.position.set(0, TABLE_TOP_Y + 0.02, 0.65);
    this.group.add(frontRim);

    const backRim = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(2.6, 0.05, 0.05)),
      goldMat,
    );
    backRim.position.set(0, TABLE_TOP_Y + 0.02, -0.65);
    this.group.add(backRim);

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
    // Seat hitbox stays below the felt (top 0.88 < 0.925) so it never blocks
    // aiming at the walk-up betting spots from behind the stools.
    const seatHitboxGeo = this.trackGeometry(
      new THREE.BoxGeometry(0.72, 0.86, 0.92),
    );
    const velvetMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x6b1424,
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
      hitbox.position.set(0, 0.45, -0.22);
      seatGroup.add(hitbox);

      this.group.add(seatGroup);
      this.seatMeshes.set(seatId, seatGroup);
    });
  }
}
