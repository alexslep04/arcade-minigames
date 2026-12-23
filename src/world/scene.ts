import * as THREE from 'three';
import { LOCAL_PLAYER_ID } from '../sim/config';
import type { GameState, MachineId } from '../sim/types';
import {
  AssetRegistry,
  type AssetId,
  bindLiveScreenTexture,
  clearCabinetScreenUpdaters,
  clearLiveScreenTextures,
  updateCabinetScreens,
  updateLiveScreenTextures,
} from './assets';
import {
  InteractableManager,
  type BlackjackSeatId,
  type DoorInteractableId,
  type InteractableContext,
  type InteractableHit,
  type OutOfOrderId,
  type RouletteSeatId,
  type SlotInteractableId,
} from './interactables';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { WaypointNode } from './npcs';
import { PhysicsWorld } from './physics';
import { QuotaBoard } from './quotaBoard';
import {
  createStaminaState,
  stepSprintStamina,
  type StaminaState,
} from './stamina';

/**
 * Builds the collision-free navigable waypoint graph covering Front Lobby,
 * Main Hall aisles around both cabinet islands, and the Lucky Lounge archway (4.8, 1.0).
 * No edge crosses the Lucky Lounge partition walls, Bathroom walls, cabinet islands, or tables.
 */
export function createArcadeNavigationGraph(): WaypointNode[] {
  return [
    // Front Lobby
    /* 0  */ { x: 0.0, z: -5.8, neighbors: [1, 2, 7, 11] },
    /* 1  */ { x: -4.5, z: -5.8, neighbors: [0, 3, 7] },
    /* 2  */ { x: 2.6, z: -5.5, neighbors: [0, 11, 12] },
    // Main Arcade Hall — West Aisle (west of Island 1)
    /* 3  */ { x: -10.8, z: -4.5, neighbors: [1, 4] },
    /* 4  */ { x: -10.8, z: -1.3, neighbors: [3, 5] },
    /* 5  */ { x: -10.8, z: 1.4, neighbors: [4, 6] },
    /* 6  */ { x: -10.8, z: 3.6, neighbors: [5, 9] },
    // Main Arcade Hall — Center Aisle (east of Island 1, west of Island 2)
    /* 7  */ { x: -4.4, z: -2.5, neighbors: [0, 1, 8, 11] },
    /* 8  */ { x: -4.4, z: 1.5, neighbors: [7, 9, 11] },
    /* 9  */ { x: -4.4, z: 4.0, neighbors: [6, 8, 10, 11] },
    /* 10 */ { x: -4.4, z: 8.2, neighbors: [9, 14] },
    // Main Arcade Hall — Around Island 2 & Archway West Approach
    /* 11 */ { x: -0.2, z: 2.2, neighbors: [0, 2, 7, 8, 9, 12] },
    /* 12 */ { x: 3.4, z: 1.0, neighbors: [2, 11, 13, 16] },
    /* 13 */ { x: 3.4, z: 5.4, neighbors: [12, 15] },
    /* 14 */ { x: -0.2, z: 8.2, neighbors: [10, 15] },
    /* 15 */ { x: 3.4, z: 8.2, neighbors: [13, 14] },
    // Lucky Lounge Archway (sole crossing of x = 4.8 partition, z ∈ [-1, 3])
    /* 16 */ { x: 4.8, z: 1.0, neighbors: [12, 17] },
    // Lucky Lounge Interior (between Blackjack & Roulette tables, west of Slots)
    /* 17 */ { x: 6.4, z: 1.0, neighbors: [16, 18, 20] },
    /* 18 */ { x: 8.6, z: -1.2, neighbors: [17, 19, 20] },
    /* 19 */ { x: 11.4, z: -2.2, neighbors: [18, 20] },
    /* 20 */ { x: 11.4, z: 1.0, neighbors: [17, 18, 19, 21] },
    /* 21 */ { x: 11.8, z: 3.6, neighbors: [20] },
  ];
}

export interface CabinetAnchor {
  machineId: MachineId;
  /** World standing spot directly in front of the cabinet screen. */
  position: THREE.Vector3;
  /** Three.js Y-rotation for a +Z-facing NPC to look straight at the cabinet. */
  facingYaw: number;
}

const ROOM_WIDTH = 28;
const ROOM_DEPTH = 22;
const ROOM_HEIGHT = 4.5;

const EYE_HEIGHT = 1.65;
const MOVE_SPEED = 4.8;
const SPRINT_SPEED = 7.6;
const JUMP_VELOCITY = 5.8;
const GRAVITY = -16.0;
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(80);
const SPAWN_POS = new THREE.Vector3(0, 0, -3.5);

function createRetroCarpetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#120d26';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  let seed = 42;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const palette = ['#00e5ff', '#ff2a9d', '#ffd166', '#7b2cbf', '#00ff88'];

  for (let i = 0; i < 65; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const color = palette[Math.floor(rand() * palette.length)];
    const shape = i % 3;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);

    if (shape === 0) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(11, 9);
      ctx.lineTo(-11, 9);
      ctx.closePath();
      ctx.stroke();
    } else if (shape === 1) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-14, -4);
      ctx.lineTo(-5, 4);
      ctx.lineTo(5, -4);
      ctx.lineTo(14, 4);
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 11);
  return texture;
}

function createCasinoCarpetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3d0b16';
  ctx.fillRect(0, 0, 256, 256);

  // Gold diamond casino carpet motif
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.22)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 64) {
    for (let x = 0; x <= 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y - 24);
      ctx.lineTo(x + 24, y);
      ctx.lineTo(x, y + 24);
      ctx.lineTo(x - 24, y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 12);
  return texture;
}

function createCheckeredTileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const tile = 64;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#d8e2ec' : '#263445';
      ctx.fillRect(c * tile, r * tile, tile, tile);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 4);
  return texture;
}

function createBathroomWallTileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c5d6e3';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(42, 64, 84, 0.35)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Teal accent stripe
  ctx.fillStyle = '#2d7a8f';
  ctx.fillRect(0, 128, 256, 24);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 2);
  return texture;
}

function createZoneSignTexture(
  title: string,
  bgColor: string,
  borderColor: string,
  textColor: string,
  font = 'bold 46px serif',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.strokeStyle = textColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, 480, 96);

  ctx.fillStyle = textColor;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 66, 460);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface InteractiveDoorEntry {
  id: DoorInteractableId;
  pivot: THREE.Object3D;
  collider: RAPIER.Collider;
  closedAngle: number;
  openAngle: number;
  currentAngle: number;
  isOpen: boolean;
}

interface PopulateResult {
  liveScreenTargets: Map<MachineId | SlotInteractableId, THREE.Object3D>;
  cabinetAnchors: CabinetAnchor[];
  navigationGraph: WaypointNode[];
  roomWaypoints: THREE.Vector3[];
  blackjackTable: THREE.Object3D;
  rouletteTable: THREE.Object3D;
  loanSharkObject: THREE.Object3D;
  doors: Map<DoorInteractableId, InteractiveDoorEntry>;
}

export class ArcadeWorld {
  readonly assetRegistry: AssetRegistry;

  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly physics: PhysicsWorld;
  private readonly interactables: InteractableManager;
  private readonly quotaBoard: QuotaBoard;

  private readonly liveScreenTargets: Map<
    MachineId | SlotInteractableId,
    THREE.Object3D
  >;
  private readonly cabinetAnchors: CabinetAnchor[];
  private readonly navigationGraph: WaypointNode[];
  private readonly roomWaypoints: THREE.Vector3[];
  private readonly blackjackTable: THREE.Object3D;
  private readonly rouletteTable: THREE.Object3D;
  private readonly loanSharkObject: THREE.Object3D;
  private readonly doors: Map<DoorInteractableId, InteractiveDoorEntry>;

  private yaw = 0;
  private pitch = 0;
  private mouseSensitivity = 0.0022;
  private inputEnabled = false;
  private cameraOverride = false;
  private readonly keys = new Set<string>();
  private readonly desiredDelta = new THREE.Vector3();

  private verticalVelocity = 0;
  private grounded = true;
  private readonly stamina: StaminaState = createStaminaState();

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onWindowBlurBound: () => void;
  private readonly onResizeBound: () => void;

  private constructor(
    container: HTMLElement,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    assetRegistry: AssetRegistry,
    interactables: InteractableManager,
    quotaBoard: QuotaBoard,
    populated: PopulateResult,
  ) {
    this.container = container;
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.physics = physics;
    this.assetRegistry = assetRegistry;
    this.interactables = interactables;
    this.quotaBoard = quotaBoard;

    this.liveScreenTargets = populated.liveScreenTargets;
    this.cabinetAnchors = populated.cabinetAnchors;
    this.navigationGraph = populated.navigationGraph;
    this.roomWaypoints = populated.roomWaypoints;
    this.blackjackTable = populated.blackjackTable;
    this.rouletteTable = populated.rouletteTable;
    this.loanSharkObject = populated.loanSharkObject;
    this.doors = populated.doors;

    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (!this.inputEnabled) return;
      if (e.code === 'Space') {
        e.preventDefault();
      }
      this.keys.add(e.code);
    };
    this.onKeyUpBound = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };
    this.onMouseMoveBound = (e: MouseEvent) => {
      if (!this.inputEnabled || this.cameraOverride || !this.isPointerLocked()) {
        return;
      }
      this.yaw -= e.movementX * this.mouseSensitivity;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * this.mouseSensitivity,
        -MAX_PITCH_RAD,
        MAX_PITCH_RAD,
      );
      this.applyCameraOrientation();
    };
    this.onWindowBlurBound = () => {
      this.keys.clear();
    };
    this.onResizeBound = () => {
      const width = this.container.clientWidth || window.innerWidth;
      const height = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    document.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('blur', this.onWindowBlurBound);
    window.addEventListener('resize', this.onResizeBound);

    this.resetPlayerPosition();
  }

  static async create(container: HTMLElement): Promise<ArcadeWorld> {
    const physics = await PhysicsWorld.create();
    const assetRegistry = new AssetRegistry();
    const interactables = new InteractableManager();
    const quotaBoard = new QuotaBoard();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0b18);
    scene.fog = new THREE.FogExp2(0x0b0b18, 0.014);

    const camera = new THREE.PerspectiveCamera(72, width / height, 0.08, 85);
    camera.rotation.order = 'YXZ';

    const doors = new Map<DoorInteractableId, InteractiveDoorEntry>();
    ArcadeWorld.buildRoomShell(scene, physics, interactables);
    ArcadeWorld.buildZonePartitions(scene, physics, interactables, doors);
    ArcadeWorld.buildLighting(scene);
    const populated = await ArcadeWorld.populateArcade(
      scene,
      physics,
      assetRegistry,
      interactables,
      quotaBoard,
      doors,
    );

    return new ArcadeWorld(
      container,
      renderer,
      scene,
      camera,
      physics,
      assetRegistry,
      interactables,
      quotaBoard,
      populated,
    );
  }

  private static buildRoomShell(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interactables: InteractableManager,
  ): void {
    // Main retro arcade carpet floor (28m x 22m)
    const carpetTex = createRetroCarpetTexture();
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_DEPTH),
      new THREE.MeshStandardMaterial({
        map: carpetTex,
        roughness: 0.92,
        metalness: 0.05,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Ceiling
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_DEPTH),
      new THREE.MeshStandardMaterial({
        color: 0x0d0e1c,
        roughness: 0.95,
      }),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = ROOM_HEIGHT;
    scene.add(ceiling);

    // Perimeter walls
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x17192d,
      roughness: 0.85,
      metalness: 0.1,
    });

    const northWall = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_HEIGHT),
      wallMat,
    );
    northWall.position.set(0, ROOM_HEIGHT / 2, -ROOM_DEPTH / 2);
    scene.add(northWall);
    interactables.registerOccluder(northWall);

    const southWall = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_HEIGHT),
      wallMat,
    );
    southWall.rotation.y = Math.PI;
    southWall.position.set(0, ROOM_HEIGHT / 2, ROOM_DEPTH / 2);
    scene.add(southWall);
    interactables.registerOccluder(southWall);

    const westWall = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_DEPTH, ROOM_HEIGHT),
      wallMat,
    );
    westWall.rotation.y = Math.PI / 2;
    westWall.position.set(-ROOM_WIDTH / 2, ROOM_HEIGHT / 2, 0);
    scene.add(westWall);
    interactables.registerOccluder(westWall);

    const eastWall = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_DEPTH, ROOM_HEIGHT),
      new THREE.MeshStandardMaterial({
        color: 0x261017,
        roughness: 0.84,
        metalness: 0.12,
      }),
    );
    eastWall.rotation.y = -Math.PI / 2;
    eastWall.position.set(ROOM_WIDTH / 2, ROOM_HEIGHT / 2, 0);
    scene.add(eastWall);
    interactables.registerOccluder(eastWall);

    // Perimeter wall neon trim strips
    const cyanTrimMat = new THREE.MeshBasicMaterial({ color: 0x00d9ff });
    const magentaTrimMat = new THREE.MeshBasicMaterial({ color: 0xff2a9d });
    const goldTrimMat = new THREE.MeshBasicMaterial({ color: 0xd4af37 });

    const addWallTrim = (
      x: number,
      z: number,
      width: number,
      rotY: number,
      upperMat: THREE.Material,
      lowerMat: THREE.Material,
    ): void => {
      const upper = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.06, 0.04),
        upperMat,
      );
      upper.position.set(x, 4.1, z);
      upper.rotation.y = rotY;
      scene.add(upper);

      const lower = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.05, 0.04),
        lowerMat,
      );
      lower.position.set(x, 1.05, z);
      lower.rotation.y = rotY;
      scene.add(lower);
    };

    addWallTrim(0, -ROOM_DEPTH / 2 + 0.03, ROOM_WIDTH, 0, cyanTrimMat, magentaTrimMat);
    addWallTrim(0, ROOM_DEPTH / 2 - 0.03, ROOM_WIDTH, Math.PI, cyanTrimMat, magentaTrimMat);
    addWallTrim(-ROOM_WIDTH / 2 + 0.03, 0, ROOM_DEPTH, Math.PI / 2, cyanTrimMat, magentaTrimMat);
    addWallTrim(ROOM_WIDTH / 2 - 0.03, 0, ROOM_DEPTH, -Math.PI / 2, goldTrimMat, goldTrimMat);

    // Static perimeter wall colliders enclosing 28m x 22m room
    physics.addStaticBox(0, ROOM_HEIGHT / 2, -11.25, 14.5, ROOM_HEIGHT / 2, 0.25); // North
    physics.addStaticBox(0, ROOM_HEIGHT / 2, 11.25, 14.5, ROOM_HEIGHT / 2, 0.25); // South
    physics.addStaticBox(-14.25, ROOM_HEIGHT / 2, 0, 0.25, ROOM_HEIGHT / 2, 11.5); // West
    physics.addStaticBox(14.25, ROOM_HEIGHT / 2, 0, 0.25, ROOM_HEIGHT / 2, 11.5); // East
  }

  private static buildZonePartitions(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interactables: InteractableManager,
    doors: Map<DoorInteractableId, InteractiveDoorEntry>,
  ): void {
    // ------------------------------------------------------------------------
    // 1. Lucky Lounge East Wing Partition (x = 4.8) with wide archway z ∈ [-1, 3]
    // ------------------------------------------------------------------------
    const loungeWallMat = new THREE.MeshStandardMaterial({
      color: 0x331019,
      roughness: 0.78,
      metalness: 0.14,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.3,
      metalness: 0.8,
    });
    const redGlowMat = new THREE.MeshBasicMaterial({ color: 0xff3b5c });

    // North solid segment: z ∈ [-11, -1] (length 10m)
    const loungeWallNorth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 10.0),
      loungeWallMat,
    );
    loungeWallNorth.position.set(4.8, ROOM_HEIGHT / 2, -6.0);
    scene.add(loungeWallNorth);
    interactables.registerOccluder(loungeWallNorth);
    physics.addStaticBox(4.8, ROOM_HEIGHT / 2, -6.0, 0.18, ROOM_HEIGHT / 2, 5.0);

    // South solid segment: z ∈ [3, 11] (length 8m)
    const loungeWallSouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 8.0),
      loungeWallMat,
    );
    loungeWallSouth.position.set(4.8, ROOM_HEIGHT / 2, 7.0);
    scene.add(loungeWallSouth);
    interactables.registerOccluder(loungeWallSouth);
    physics.addStaticBox(4.8, ROOM_HEIGHT / 2, 7.0, 0.18, ROOM_HEIGHT / 2, 4.0);

    // Overhead archway header lintel: z ∈ [-1, 3], y ∈ [3.15, 4.5]
    const archHeader = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 1.35, 4.0),
      loungeWallMat,
    );
    archHeader.position.set(4.8, 3.825, 1.0);
    scene.add(archHeader);

    // Glowing gold/crimson archway pillars & lintel trim
    for (const pz of [-1.0, 3.0]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 3.2, 0.18),
        goldMat,
      );
      pillar.position.set(4.8, 1.6, pz);
      scene.add(pillar);

      const neonStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 3.1, 0.04),
        redGlowMat,
      );
      neonStrip.position.set(4.8, 1.6, pz + (pz < 0 ? 0.1 : -0.1));
      scene.add(neonStrip);
    }

    const archSignTex = createZoneSignTexture(
      '★ LUCKY LOUNGE ★',
      '#1c080c',
      '#ff4444',
      '#ffd166',
      'bold 46px serif',
    );
    const archSignBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.78, 3.3),
      [
        new THREE.MeshBasicMaterial({ map: archSignTex }), // +X Lounge side
        new THREE.MeshBasicMaterial({ map: archSignTex }), // -X Main Hall side
        goldMat,
        goldMat,
        goldMat,
        goldMat,
      ],
    );
    archSignBox.position.set(4.8, 3.72, 1.0);
    scene.add(archSignBox);

    // Crimson casino carpet across the Lucky Lounge (x ∈ [5.0, 14.0], z ∈ [-10.9, 10.9])
    const loungeCarpetTex = createCasinoCarpetTexture();
    const loungeCarpet = new THREE.Mesh(
      new THREE.PlaneGeometry(8.95, 21.8),
      new THREE.MeshStandardMaterial({
        map: loungeCarpetTex,
        roughness: 0.94,
      }),
    );
    loungeCarpet.rotation.x = -Math.PI / 2;
    loungeCarpet.position.set(9.5, 0.006, 0);
    scene.add(loungeCarpet);

    const loungeBorder = new THREE.Mesh(
      new THREE.PlaneGeometry(9.05, 21.9),
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.4,
        metalness: 0.6,
      }),
    );
    loungeBorder.rotation.x = -Math.PI / 2;
    loungeBorder.position.set(9.5, 0.003, 0);
    scene.add(loungeBorder);

    // ------------------------------------------------------------------------
    // 2. Enclosed Arcade Restroom (South-West Room: x ∈ [-14, -6.8], z ∈ [5.5, 11.0])
    // ------------------------------------------------------------------------
    const tileFloorTex = createCheckeredTileTexture();
    const bathFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(7.15, 5.45),
      new THREE.MeshStandardMaterial({
        map: tileFloorTex,
        roughness: 0.35,
        metalness: 0.08,
      }),
    );
    bathFloor.rotation.x = -Math.PI / 2;
    bathFloor.position.set(-10.4, 0.008, 8.25);
    scene.add(bathFloor);

    const bathWallTex = createBathroomWallTileTexture();
    const bathWallMat = new THREE.MeshStandardMaterial({
      map: bathWallTex,
      roughness: 0.45,
      metalness: 0.08,
    });
    const arcadeExteriorMat = new THREE.MeshStandardMaterial({
      color: 0x1a1d35,
      roughness: 0.8,
      metalness: 0.12,
    });
    const doorFrameMat = new THREE.MeshStandardMaterial({
      color: 0x263242,
      roughness: 0.5,
      metalness: 0.3,
    });

    // North restroom wall left segment: x ∈ [-14.0, -8.7] (width 5.3m)
    const bathNorthLeft = new THREE.Mesh(
      new THREE.BoxGeometry(5.3, ROOM_HEIGHT, 0.34),
      [
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat, // +Z inside restroom
        arcadeExteriorMat, // -Z facing Main Hall
      ],
    );
    bathNorthLeft.position.set(-11.35, ROOM_HEIGHT / 2, 5.5);
    scene.add(bathNorthLeft);
    interactables.registerOccluder(bathNorthLeft);
    physics.addStaticBox(-11.35, ROOM_HEIGHT / 2, 5.5, 2.65, ROOM_HEIGHT / 2, 0.17);

    // North restroom wall right segment: x ∈ [-7.5, -6.8] (width 0.7m)
    const bathNorthRight = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, ROOM_HEIGHT, 0.34),
      [
        arcadeExteriorMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        arcadeExteriorMat,
      ],
    );
    bathNorthRight.position.set(-7.15, ROOM_HEIGHT / 2, 5.5);
    scene.add(bathNorthRight);
    interactables.registerOccluder(bathNorthRight);
    physics.addStaticBox(-7.15, ROOM_HEIGHT / 2, 5.5, 0.35, ROOM_HEIGHT / 2, 0.17);

    // Overhead doorway lintel: x ∈ [-8.7, -7.5], y ∈ [2.35, 4.5]
    const bathHeader = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, ROOM_HEIGHT - 2.35, 0.34),
      [
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        arcadeExteriorMat,
      ],
    );
    bathHeader.position.set(-8.1, 2.35 + (ROOM_HEIGHT - 2.35) / 2, 5.5);
    scene.add(bathHeader);
    interactables.registerOccluder(bathHeader);

    // Door jamb trim posts & top frame around x ∈ [-8.7, -7.5], y ∈ [0, 2.35]
    for (const jx of [-8.68, -7.52]) {
      const jamb = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 2.38, 0.38),
        doorFrameMat,
      );
      jamb.position.set(jx, 1.19, 5.5);
      scene.add(jamb);
    }
    const topJamb = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, 0.08, 0.38),
      doorFrameMat,
    );
    topJamb.position.set(-8.1, 2.36, 5.5);
    scene.add(topJamb);

    // Interactive hinged Restroom Entrance Door (hinged at left jamb x = -8.64, swings inward +Z)
    const restroomDoorPivot = new THREE.Group();
    restroomDoorPivot.name = 'restroom_door_pivot';
    restroomDoorPivot.position.set(-8.64, 0, 5.5);

    const restroomDoorMat = new THREE.MeshStandardMaterial({
      color: 0x2c4a63,
      roughness: 0.45,
      metalness: 0.2,
    });
    const brassHandleMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.25,
      metalness: 0.85,
    });

    const restroomDoorPanel = new THREE.Mesh(
      new THREE.BoxGeometry(1.08, 2.3, 0.06),
      restroomDoorMat,
    );
    restroomDoorPanel.position.set(0.54, 1.15, 0);
    restroomDoorPivot.add(restroomDoorPanel);

    // Door handles on both sides
    for (const hz of [-0.055, 0.055]) {
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.04, 0.05),
        brassHandleMat,
      );
      handle.position.set(0.95, 1.04, hz);
      restroomDoorPivot.add(handle);
    }

    // Small metal plaque on outside of door
    const doorPlaque = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.14, 0.015),
      brassHandleMat,
    );
    doorPlaque.position.set(0.54, 1.56, -0.036);
    restroomDoorPivot.add(doorPlaque);

    scene.add(restroomDoorPivot);
    interactables.register('restroom_door', restroomDoorPivot);

    const restroomDoorCollider = physics.addStaticBox(
      -8.1,
      1.15,
      5.5,
      0.58,
      1.15,
      0.1,
    );
    doors.set('restroom_door', {
      id: 'restroom_door',
      pivot: restroomDoorPivot,
      collider: restroomDoorCollider,
      closedAngle: 0,
      openAngle: -Math.PI * 0.52, // swings inward into restroom (+Z side)
      currentAngle: 0,
      isOpen: false,
    });

    // East restroom partition wall: z ∈ [5.5, 11.0] (5.5m)
    const bathEastWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, ROOM_HEIGHT, 5.5),
      [
        arcadeExteriorMat, // +X facing Main Hall
        bathWallMat, // -X inside restroom
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
      ],
    );
    bathEastWall.position.set(-6.8, ROOM_HEIGHT / 2, 8.25);
    scene.add(bathEastWall);
    interactables.registerOccluder(bathEastWall);
    physics.addStaticBox(-6.8, ROOM_HEIGHT / 2, 8.25, 0.17, ROOM_HEIGHT / 2, 2.75);

    // Glowing "RESTROOMS" sign mounted cleanly above the entrance door (-Z facing Main Hall)
    const restroomSignTex = createZoneSignTexture(
      'RESTROOMS',
      '#0b1d2a',
      '#00e5ff',
      '#e0fbff',
      'bold 52px monospace',
    );
    const restroomSign = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.46, 0.1),
      [
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
        new THREE.MeshBasicMaterial({ map: restroomSignTex }), // -Z facing Main Hall
      ],
    );
    restroomSign.position.set(-8.1, 2.86, 5.29);
    scene.add(restroomSign);

    // Bathroom sink counter & reflective mirror panel along East interior wall (x = -7.35)
    const counterMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d5e,
      roughness: 0.35,
      metalness: 0.15,
    });
    const porcelainMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8fc,
      roughness: 0.2,
      metalness: 0.05,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd8e0ea,
      roughness: 0.18,
      metalness: 0.9,
    });

    const sinkCounter = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.86, 2.6),
      counterMat,
    );
    sinkCounter.position.set(-7.35, 0.43, 8.85);
    scene.add(sinkCounter);
    physics.addStaticBox(-7.35, 0.45, 8.85, 0.36, 0.45, 1.32);

    for (const sz of [8.2, 9.5]) {
      const basin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.16, 0.06, 16),
        porcelainMat,
      );
      basin.position.set(-7.35, 0.87, sz);
      scene.add(basin);

      const faucet = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.04),
        chromeMat,
      );
      faucet.position.set(-7.1, 0.94, sz);
      scene.add(faucet);
    }

    // Reflective mirror panel + vanity light (ready for V3 disguises)
    const mirrorFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 1.08, 2.42),
      chromeMat,
    );
    mirrorFrame.position.set(-6.98, 1.62, 8.85);
    scene.add(mirrorFrame);

    const mirrorGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 0.96),
      new THREE.MeshStandardMaterial({
        color: 0xcfe8f7,
        roughness: 0.06,
        metalness: 0.94,
        emissive: 0x162a38,
        emissiveIntensity: 0.35,
      }),
    );
    mirrorGlass.rotation.y = -Math.PI / 2;
    mirrorGlass.position.set(-7.015, 1.62, 8.85);
    scene.add(mirrorGlass);

    const vanityLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, 2.1),
      new THREE.MeshBasicMaterial({ color: 0xebfcff }),
    );
    vanityLight.position.set(-7.02, 2.28, 8.85);
    scene.add(vanityLight);
  }

  private static buildLighting(scene: THREE.Scene): void {
    // Broad hemisphere ambient fill so all zones read crisply
    const hemi = new THREE.HemisphereLight(0x9cb6ff, 0x251a3a, 0.9);
    scene.add(hemi);

    // Front Lobby & Counter lighting
    const lobbyLight = new THREE.PointLight(0xdceeff, 14, 18, 1.3);
    lobbyLight.position.set(0, 3.8, -6.5);
    scene.add(lobbyLight);

    const prizeLight = new THREE.PointLight(0xffe199, 8, 12, 1.4);
    prizeLight.position.set(3.2, 3.4, -7.2);
    scene.add(prizeLight);

    // Main Retro Arcade Hall colorful neon pools
    const westRowLight = new THREE.PointLight(0x00ffaa, 12, 16, 1.35);
    westRowLight.position.set(-11.0, 3.6, -0.5);
    scene.add(westRowLight);

    const islandOneLight = new THREE.PointLight(0xc77dff, 13, 16, 1.35);
    islandOneLight.position.set(-5.8, 3.7, -0.4);
    scene.add(islandOneLight);

    const islandTwoLight = new THREE.PointLight(0x00e5ff, 12, 16, 1.35);
    islandTwoLight.position.set(-0.5, 3.7, 3.6);
    scene.add(islandTwoLight);

    const southAisleLight = new THREE.PointLight(0xff4da6, 9, 14, 1.4);
    southAisleLight.position.set(-1.0, 3.5, 8.4);
    scene.add(southAisleLight);

    // Lucky Lounge warm red & gold casino atmosphere
    const loungeNorthGold = new THREE.PointLight(0xffb84d, 15, 16, 1.3);
    loungeNorthGold.position.set(9.2, 3.6, -4.0);
    scene.add(loungeNorthGold);

    const loungeSouthGold = new THREE.PointLight(0xffaa44, 15, 16, 1.3);
    loungeSouthGold.position.set(9.2, 3.6, 3.4);
    scene.add(loungeSouthGold);

    const loungeRedAccent = new THREE.PointLight(0xff2244, 10, 14, 1.35);
    loungeRedAccent.position.set(12.2, 3.2, 6.8);
    scene.add(loungeRedAccent);

    const slotsWarmLight = new THREE.PointLight(0xffd166, 9, 11, 1.4);
    slotsWarmLight.position.set(11.6, 3.2, -2.4);
    scene.add(slotsWarmLight);

    // Arcade Bathroom crisp cool fluorescent lighting
    const bathroomLight = new THREE.PointLight(0xe4f7ff, 12, 13, 1.3);
    bathroomLight.position.set(-10.2, 3.9, 8.2);
    scene.add(bathroomLight);
  }

  private static registerTableSeats<T extends BlackjackSeatId | RouletteSeatId>(
    table: THREE.Object3D,
    seatIds: readonly T[],
    fallbackPositions: readonly Array<{ x: number; z: number }>[number][],
    interactables: InteractableManager,
  ): void {
    seatIds.forEach((seatId, idx) => {
      let seatObj: THREE.Object3D | null = table.getObjectByName(seatId) ?? null;
      if (!seatObj) {
        table.traverse((child) => {
          if (!seatObj && child.userData?.seatIndex === idx) {
            seatObj = child;
          }
        });
      }
      if (!seatObj) {
        // Fallback transparent seat hitbox if a custom GLB lacks seat markers
        const fallback = new THREE.Mesh(
          new THREE.BoxGeometry(0.72, 1.15, 0.92),
          new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false,
            colorWrite: false,
          }),
        );
        fallback.name = seatId;
        fallback.userData.seatIndex = idx;
        fallback.position.set(
          fallbackPositions[idx]?.x ?? 0,
          0.62,
          fallbackPositions[idx]?.z ?? 0.96,
        );
        table.add(fallback);
        seatObj = fallback;
      }
      interactables.register(seatId, seatObj);
    });
  }

  private static async populateArcade(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    assets: AssetRegistry,
    interactables: InteractableManager,
    quotaBoard: QuotaBoard,
    doors: Map<DoorInteractableId, InteractiveDoorEntry>,
  ): Promise<PopulateResult> {
    const liveScreenTargets = new Map<
      MachineId | SlotInteractableId,
      THREE.Object3D
    >();
    const cabinetAnchors: CabinetAnchor[] = [];

    // ========================================================================
    // 1. Front Lobby & Counter (North, z ≈ -8.5)
    // ========================================================================
    const frontCounter = await assets.instantiate('front_counter');
    frontCounter.position.set(0, 0, -8.3);
    scene.add(frontCounter);
    interactables.registerOccluder(frontCounter);
    physics.addStaticBox(0, 0.55, -8.3, 2.92, 0.55, 0.54);

    const managerNpc = await assets.instantiate('manager_npc');
    managerNpc.position.set(0, 0, -9.45);
    scene.add(managerNpc);
    interactables.register('manager', managerNpc);

    const prizeTerminal = await assets.instantiate('prize_terminal');
    prizeTerminal.position.set(3.65, 0, -8.3);
    scene.add(prizeTerminal);
    physics.addStaticBox(3.65, 0.8, -8.3, 0.45, 0.8, 0.36);
    interactables.register('prize_counter', prizeTerminal);

    quotaBoard.mesh.position.set(0, 3.15, -10.88);
    scene.add(quotaBoard.mesh);

    // ========================================================================
    // 2. Main Retro Arcade Hall — 7 Playable Cabinets + Decorative Islands
    // ========================================================================
    const playablePlacements: Array<{
      machineId: MachineId;
      assetId: AssetId;
      x: number;
      z: number;
      rotY: number;
    }> = [
      // West Wall Row (facing East, +X)
      {
        machineId: 'snake',
        assetId: 'snake_cabinet',
        x: -13.35,
        z: -2.2,
        rotY: Math.PI / 2,
      },
      {
        machineId: 'brick_breaker',
        assetId: 'brick_breaker_cabinet',
        x: -13.35,
        z: -0.4,
        rotY: Math.PI / 2,
      },
      {
        machineId: 'space_shooter',
        assetId: 'space_shooter_cabinet',
        x: -13.35,
        z: 1.4,
        rotY: Math.PI / 2,
      },
      // Neon Island 1 (x ≈ -7.5): West-facing & East-facing back-to-back
      {
        machineId: 'whack_a_mole',
        assetId: 'whack_a_mole_cabinet',
        x: -8.05,
        z: -1.3,
        rotY: -Math.PI / 2,
      },
      {
        machineId: 'stack_attack',
        assetId: 'stack_attack_cabinet',
        x: -6.95,
        z: -1.3,
        rotY: Math.PI / 2,
      },
      {
        machineId: 'laser_dodge',
        assetId: 'laser_dodge_cabinet',
        x: -6.95,
        z: 0.7,
        rotY: Math.PI / 2,
      },
      // Neon Island 2 (z ≈ 5.4): North-facing front row
      {
        machineId: 'pong_blitz',
        assetId: 'pong_blitz_cabinet',
        x: -2.0,
        z: 4.85,
        rotY: Math.PI,
      },
    ];

    for (const p of playablePlacements) {
      const cab = await assets.instantiate(p.assetId);
      cab.position.set(p.x, 0, p.z);
      cab.rotation.y = p.rotY;
      scene.add(cab);

      const isSideFacing = Math.abs(Math.sin(p.rotY)) > 0.5;
      physics.addStaticBox(
        p.x,
        1.0,
        p.z,
        isSideFacing ? 0.5 : 0.52,
        1.0,
        isSideFacing ? 0.52 : 0.5,
      );

      interactables.register(p.machineId, cab);
      liveScreenTargets.set(p.machineId, cab);

      // Compute anchor directly in front of cabinet screen (+Z rotated by rotY)
      const frontX = Math.sin(p.rotY);
      const frontZ = Math.cos(p.rotY);
      cabinetAnchors.push({
        machineId: p.machineId,
        position: new THREE.Vector3(p.x + frontX * 1.18, 0, p.z + frontZ * 1.18),
        facingYaw: Math.atan2(-frontX, -frontZ),
      });
    }

    // Glowing divider spines inside both cabinet islands
    const spineMat = new THREE.MeshStandardMaterial({
      color: 0x16192c,
      roughness: 0.6,
      metalness: 0.3,
    });
    const spineNeonCyan = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const spineNeonPink = new THREE.MeshBasicMaterial({ color: 0xff2a9d });

    // Island 1 central spine
    const island1Spine = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 2.25, 3.2),
      spineMat,
    );
    island1Spine.position.set(-7.5, 1.125, -0.3);
    scene.add(island1Spine);
    interactables.registerOccluder(island1Spine);
    physics.addStaticBox(-7.5, 1.125, -0.3, 0.08, 1.125, 1.6);

    const island1TopBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.08, 3.24),
      spineNeonCyan,
    );
    island1TopBar.position.set(-7.5, 2.28, -0.3);
    scene.add(island1TopBar);

    // Island 2 central spine
    const island2Spine = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 2.25, 0.14),
      spineMat,
    );
    island2Spine.position.set(-0.2, 1.125, 5.4);
    scene.add(island2Spine);
    interactables.registerOccluder(island2Spine);
    physics.addStaticBox(-0.2, 1.125, 5.4, 2.4, 1.125, 0.08);

    const island2TopBar = new THREE.Mesh(
      new THREE.BoxGeometry(4.84, 0.08, 0.18),
      spineNeonPink,
    );
    island2TopBar.position.set(-0.2, 2.28, 5.4);
    scene.add(island2TopBar);

    // Decorative Out-of-Order cabinets filling out rows and islands
    const oooPlacements: Array<{ x: number; z: number; rotY: number }> = [
      // West wall flanks
      { x: -13.35, z: -4.0, rotY: Math.PI / 2 },
      { x: -13.35, z: 3.2, rotY: Math.PI / 2 },
      // North-West lobby wall
      { x: -10.5, z: -10.35, rotY: 0 },
      { x: -8.9, z: -10.35, rotY: 0 },
      // Island 1 West-facing companion
      { x: -8.05, z: 0.7, rotY: -Math.PI / 2 },
      // Island 2 North-facing companions
      { x: -0.2, z: 4.85, rotY: Math.PI },
      { x: 1.6, z: 4.85, rotY: Math.PI },
      // Island 2 South-facing back row
      { x: -2.0, z: 5.95, rotY: 0 },
      { x: -0.2, z: 5.95, rotY: 0 },
      { x: 1.6, z: 5.95, rotY: 0 },
      // South wall accents
      { x: -3.0, z: 10.35, rotY: Math.PI },
      { x: 1.0, z: 10.35, rotY: Math.PI },
    ];

    for (let oooIdx = 0; oooIdx < oooPlacements.length; oooIdx++) {
      const p = oooPlacements[oooIdx];
      const cab = await assets.instantiate('out_of_order_cabinet');
      cab.position.set(p.x, 0, p.z);
      cab.rotation.y = p.rotY;
      scene.add(cab);

      const isSideFacing = Math.abs(Math.sin(p.rotY)) > 0.5;
      physics.addStaticBox(
        p.x,
        1.0,
        p.z,
        isSideFacing ? 0.5 : 0.52,
        1.0,
        isSideFacing ? 0.52 : 0.5,
      );
      interactables.register(`out_of_order_${oooIdx}` as OutOfOrderId, cab);
    }

    // ========================================================================
    // 3. The Lucky Lounge (East Wing, x ∈ [5.0, 14.0])
    // ========================================================================
    // Blackjack Table (North-Center of Lounge, players sit on South +Z side)
    const blackjackTable = await assets.instantiate('blackjack_table');
    blackjackTable.position.set(8.6, 0, -4.4);
    blackjackTable.rotation.y = 0;
    scene.add(blackjackTable);
    physics.addStaticBox(8.6, 0.5, -4.4, 1.3, 0.5, 0.68);
    ArcadeWorld.registerTableSeats(
      blackjackTable,
      ['blackjack_seat_0', 'blackjack_seat_1', 'blackjack_seat_2'],
      [
        { x: -0.78, z: 0.94 },
        { x: 0, z: 0.94 },
        { x: 0.78, z: 0.94 },
      ],
      interactables,
    );

    // Extended Roulette Table (3.60m x 1.60m) with 6 seats on both sides
    const rouletteTable = await assets.instantiate('roulette_table');
    rouletteTable.position.set(8.9, 0, 4.2);
    rouletteTable.rotation.y = Math.PI;
    scene.add(rouletteTable);
    physics.addStaticBox(8.9, 0.5, 4.2, 1.84, 0.5, 0.84);
    ArcadeWorld.registerTableSeats(
      rouletteTable,
      [
        'roulette_seat_0',
        'roulette_seat_1',
        'roulette_seat_2',
        'roulette_seat_3',
        'roulette_seat_4',
        'roulette_seat_5',
      ],
      [
        { x: -1.05, z: 1.12 },
        { x: 0.12, z: 1.12 },
        { x: 1.18, z: 1.12 },
        { x: -1.05, z: -1.12 },
        { x: 0.12, z: -1.12 },
        { x: 1.18, z: -1.12 },
      ],
      interactables,
    );

    // 3 Slot Machines along East Wall (x = 13.35, facing West)
    const slotPlacements: Array<{ id: SlotInteractableId; z: number }> = [
      { id: 'slots_0', z: -4.4 },
      { id: 'slots_1', z: -2.4 },
      { id: 'slots_2', z: -0.4 },
    ];
    for (const sp of slotPlacements) {
      const slot = await assets.instantiate('slot_machine');
      slot.position.set(13.35, 0, sp.z);
      slot.rotation.y = -Math.PI / 2;
      scene.add(slot);
      physics.addStaticBox(13.35, 1.0, sp.z, 0.44, 1.0, 0.45);
      interactables.register(sp.id, slot);
      liveScreenTargets.set(sp.id, slot);
    }

    // Loan Shark NPC ("Frank") in South-East VIP corner of Lucky Lounge
    const loanSharkNpc = await assets.instantiate('loan_shark_npc');
    loanSharkNpc.position.set(12.2, 0, 7.6);
    loanSharkNpc.rotation.y = -Math.PI * 0.72;
    scene.add(loanSharkNpc);
    physics.addStaticBox(12.2, 0.9, 7.6, 0.35, 0.9, 0.35);
    interactables.register('loan_shark', loanSharkNpc);

    // Decorative VIP cocktail table next to Frank
    const vipTable = new THREE.Group();
    const vipPedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.18, 0.84, 12),
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.28,
        metalness: 0.82,
      }),
    );
    vipPedestal.position.y = 0.42;
    const vipTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.06, 18),
      new THREE.MeshStandardMaterial({ color: 0x261114, roughness: 0.4 }),
    );
    vipTop.position.y = 0.86;
    vipTable.add(vipPedestal, vipTop);
    vipTable.position.set(12.95, 0, 8.45);
    scene.add(vipTable);
    physics.addStaticBox(12.95, 0.45, 8.45, 0.42, 0.45, 0.42);

    // ========================================================================
    // 4. Enclosed Arcade Restroom — 2 Walk-In Bathroom Stalls with Interactive Doors
    // ========================================================================
    const stallXs = [-12.6, -10.9] as const;
    for (let stallIdx = 0; stallIdx < stallXs.length; stallIdx++) {
      const sx = stallXs[stallIdx];
      const stall = await assets.instantiate('bathroom_stall');
      stall.position.set(sx, 0, 10.1);
      stall.rotation.y = Math.PI;
      scene.add(stall);

      // Side partition colliders so the player can walk INSIDE the stall when the door opens
      physics.addStaticBox(sx - 0.65, 1.05, 10.1, 0.05, 1.05, 0.74);
      physics.addStaticBox(sx + 0.65, 1.05, 10.1, 0.05, 1.05, 0.74);
      // Toilet collider near the back wall of the stall
      physics.addStaticBox(sx, 0.45, 10.55, 0.25, 0.45, 0.32);

      // Register stall side walls as raycast occluders
      interactables.registerOccluder(stall);

      const doorId = `stall_door_${stallIdx}` as DoorInteractableId;
      const doorPivot =
        stall.getObjectByName('stall_door_pivot') ??
        (() => {
          let found: THREE.Object3D | null = null;
          stall.traverse((obj) => {
            if (!found && obj.userData?.stallDoorPivot === true) {
              found = obj;
            }
          });
          return found;
        })();

      if (doorPivot) {
        interactables.register(doorId, doorPivot);
        // Stall is rotated Math.PI so local z=+0.72 sits at world z = 10.1 - 0.72 = 9.38
        const doorCollider = physics.addStaticBox(
          sx,
          1.1,
          9.38,
          0.56,
          1.1,
          0.08,
        );
        doors.set(doorId, {
          id: doorId,
          pivot: doorPivot,
          collider: doorCollider,
          closedAngle: 0,
          openAngle: -Math.PI * 0.5, // swings outward into bathroom floor
          currentAngle: 0,
          isOpen: false,
        });
      }
    }

    // ========================================================================
    // 5. Collision-Free Navigation Graph & Room Waypoints for Customer NPCs
    // ========================================================================
    const navigationGraph = createArcadeNavigationGraph();
    const roomWaypoints: THREE.Vector3[] = navigationGraph.map(
      (node) => new THREE.Vector3(node.x, 0, node.z),
    );

    return {
      liveScreenTargets,
      cabinetAnchors,
      navigationGraph,
      roomWaypoints,
      blackjackTable,
      rouletteTable,
      loanSharkObject: loanSharkNpc,
      doors,
    };
  }

  // ==========================================================================
  // V2A World Accessors & Live Cabinet Screen Binding
  // ==========================================================================

  setLiveCabinetScreen(
    targetId: MachineId | SlotInteractableId,
    sourceCanvas: HTMLCanvasElement | null,
  ): void {
    const target = this.liveScreenTargets.get(targetId);
    if (!target) return;
    bindLiveScreenTexture(target, sourceCanvas);
  }

  getScene(): THREE.Scene {
    return this.scene;
  }

  getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  getPlayerPosition(): THREE.Vector3 {
    return this.physics.getPlayerPosition();
  }

  setPlayerPose(position: THREE.Vector3, yaw: number, pitch = 0): void {
    this.physics.setPlayerPosition(position.x, position.y, position.z);
    this.verticalVelocity = 0;
    this.grounded = true;
    this.yaw = yaw;
    this.pitch = THREE.MathUtils.clamp(pitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);

    if (!this.cameraOverride) {
      this.camera.position.set(
        position.x,
        position.y + EYE_HEIGHT,
        position.z,
      );
      this.applyCameraOrientation();
    }
  }

  setCameraOverride(active: boolean): void {
    this.cameraOverride = active;
    if (active) {
      this.keys.clear();
    } else {
      const pos = this.physics.getPlayerPosition();
      this.camera.position.set(pos.x, pos.y + EYE_HEIGHT, pos.z);
      this.applyCameraOrientation();
    }
  }

  getCabinetAnchors(): CabinetAnchor[] {
    return this.cabinetAnchors.map((anchor) => ({
      machineId: anchor.machineId,
      position: anchor.position.clone(),
      facingYaw: anchor.facingYaw,
    }));
  }

  getRoomWaypoints(): THREE.Vector3[] {
    return this.roomWaypoints.map((wp) => wp.clone());
  }

  getNavigationGraph(): WaypointNode[] {
    return this.navigationGraph.map((node) => ({
      x: node.x,
      z: node.z,
      neighbors: [...node.neighbors],
    }));
  }

  getBlackjackTableObject(): THREE.Object3D {
    return this.blackjackTable;
  }

  getRouletteTableObject(): THREE.Object3D {
    return this.rouletteTable;
  }

  getLoanSharkObject(): THREE.Object3D {
    return this.loanSharkObject;
  }

  getInteractableManager(): InteractableManager {
    return this.interactables;
  }

  toggleDoor(id: DoorInteractableId): boolean {
    const entry = this.doors.get(id);
    if (!entry) return false;
    entry.isOpen = !entry.isOpen;
    this.physics.setColliderEnabled(entry.collider, !entry.isOpen);
    return entry.isOpen;
  }

  getDoorOpenStates(): Readonly<Record<DoorInteractableId, boolean>> {
    return {
      restroom_door: this.doors.get('restroom_door')?.isOpen ?? false,
      stall_door_0: this.doors.get('stall_door_0')?.isOpen ?? false,
      stall_door_1: this.doors.get('stall_door_1')?.isOpen ?? false,
    };
  }

  // ==========================================================================
  // Input, Lifecycle & Rendering
  // ==========================================================================

  requestPointerLock(): void {
    const el = this.renderer.domElement;
    if (!el.requestPointerLock) return;
    try {
      const result = el.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Pointer lock rejection is expected if user pressed Escape or not in user gesture.
        });
      }
    } catch {
      // Ignore pointer lock errors outside user gesture.
    }
  }

  exitPointerLock(): void {
    if (this.isPointerLocked() && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  isPointerLocked(): boolean {
    return document.pointerLockElement === this.renderer.domElement;
  }

  setMouseSensitivity(sensitivity: number): void {
    this.mouseSensitivity = Math.max(0.0002, Math.min(0.015, sensitivity));
  }

  setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (!enabled) {
      this.keys.clear();
    }
  }

  getStaminaState(): Readonly<StaminaState> {
    return {
      value: this.stamina.value,
      exhausted: this.stamina.exhausted,
    };
  }

  resetPlayerPosition(): void {
    this.physics.setPlayerPosition(SPAWN_POS.x, SPAWN_POS.y, SPAWN_POS.z);
    this.verticalVelocity = 0;
    this.grounded = true;
    this.stamina.value = 1;
    this.stamina.exhausted = false;
    this.yaw = 0;
    this.pitch = 0;
    if (!this.cameraOverride) {
      this.camera.position.set(
        SPAWN_POS.x,
        SPAWN_POS.y + EYE_HEIGHT,
        SPAWN_POS.z,
      );
      this.applyCameraOrientation();
    }
  }

  update(
    dt: number,
    state: GameState,
    context?: InteractableContext,
    options?: { espressoActive?: boolean },
  ): InteractableHit | null {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);

    if (this.inputEnabled && !this.cameraOverride) {
      this.updateMovement(clampedDt, options?.espressoActive);
    } else {
      stepSprintStamina(
        this.stamina,
        false,
        false,
        clampedDt,
        options?.espressoActive,
      );
    }

    // Smoothly animate interactive restroom & stall doors
    for (const door of this.doors.values()) {
      const target = door.isOpen ? door.openAngle : door.closedAngle;
      const diff = target - door.currentAngle;
      if (Math.abs(diff) > 0.002) {
        door.currentAngle += diff * Math.min(1, clampedDt * 10);
        door.pivot.rotation.y = door.currentAngle;
      } else if (door.currentAngle !== target) {
        door.currentAngle = target;
        door.pivot.rotation.y = target;
      }
    }

    updateCabinetScreens(clampedDt);
    updateLiveScreenTextures();
    this.quotaBoard.update(state);

    if (this.cameraOverride) {
      return null;
    }

    return this.interactables.update(this.camera, state, LOCAL_PLAYER_ID, {
      ...context,
      doorOpenStates: this.getDoorOpenStates(),
    });
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    document.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('blur', this.onWindowBlurBound);
    window.removeEventListener('resize', this.onResizeBound);

    this.exitPointerLock();
    this.keys.clear();
    clearLiveScreenTextures();
    clearCabinetScreenUpdaters();

    this.quotaBoard.dispose();
    this.physics.dispose();

    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTextures = new Set<THREE.Texture>();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry && !disposedGeos.has(obj.geometry)) {
          obj.geometry.dispose();
          disposedGeos.add(obj.geometry);
        }
        const mats = Array.isArray(obj.material)
          ? obj.material
          : [obj.material];
        for (const mat of mats) {
          if (!mat || disposedMats.has(mat)) continue;
          if ('map' in mat && mat.map instanceof THREE.Texture) {
            if (!disposedTextures.has(mat.map)) {
              mat.map.dispose();
              disposedTextures.add(mat.map);
            }
          }
          mat.dispose();
          disposedMats.add(mat);
        }
      }
    });

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private updateMovement(dt: number, espressoActive?: boolean): void {
    let forwardInput = 0;
    let rightInput = 0;

    if (this.keys.has('KeyW')) forwardInput += 1;
    if (this.keys.has('KeyS')) forwardInput -= 1;
    if (this.keys.has('KeyD')) rightInput += 1;
    if (this.keys.has('KeyA')) rightInput -= 1;

    if (this.keys.has('Space') && this.grounded) {
      this.verticalVelocity = JUMP_VELOCITY;
      this.grounded = false;
    }

    const isHorizontalMoving = forwardInput !== 0 || rightInput !== 0;
    const wantsSprint =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const staminaStep = stepSprintStamina(
      this.stamina,
      wantsSprint,
      isHorizontalMoving,
      dt,
      espressoActive,
    );

    if (!isHorizontalMoving && this.grounded && this.verticalVelocity === 0) {
      return;
    }

    let dx = 0;
    let dz = 0;
    if (isHorizontalMoving) {
      const sinYaw = Math.sin(this.yaw);
      const cosYaw = Math.cos(this.yaw);

      // Forward on XZ plane is (-sin(yaw), 0, -cos(yaw))
      // Right on XZ plane is (cos(yaw), 0, -sin(yaw))
      const moveX = -sinYaw * forwardInput + cosYaw * rightInput;
      const moveZ = -cosYaw * forwardInput - sinYaw * rightInput;

      const len = Math.hypot(moveX, moveZ);
      const speed = staminaStep.canSprint
        ? SPRINT_SPEED * staminaStep.speedMultiplier
        : MOVE_SPEED;
      const step = speed * dt;

      dx = (moveX / len) * step;
      dz = (moveZ / len) * step;
    }

    if (!this.grounded || this.verticalVelocity !== 0) {
      this.verticalVelocity += GRAVITY * dt;
    }
    const dy = this.verticalVelocity * dt;

    this.desiredDelta.set(dx, dy, dz);
    const nextPos = this.physics.movePlayer(this.desiredDelta);

    if (nextPos.y <= 0.001 && this.verticalVelocity <= 0) {
      this.verticalVelocity = 0;
      this.grounded = true;
    } else {
      this.grounded = this.physics.isGrounded() && this.verticalVelocity <= 0;
    }

    this.camera.position.set(nextPos.x, nextPos.y + EYE_HEIGHT, nextPos.z);
  }

  private applyCameraOrientation(): void {
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }
}
