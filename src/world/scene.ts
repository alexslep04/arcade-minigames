import * as THREE from 'three';
import { LOCAL_PLAYER_ID } from '../sim/config';
import type { GameState, MachineId } from '../sim/types';
import {
  AssetRegistry,
  MACHINE_ASSET_ID,
  bindLiveScreenTexture,
  clearCabinetScreenUpdaters,
  clearLiveScreenTextures,
  removeCabinetScreenUpdater,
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
 * Builds the symmetric, collision-free navigable waypoint graph covering the
 * 36m x 26m multi-room hallway arcade: Front Lobby, Main Retro Hall aisles,
 * West Corridor (Restroom approach), The Token Tap Bar entrance, and the
 * East Corridor (x ∈ [6.5, 9.2], z = 0) into the expanded Lucky Lounge.
 * No edge crosses any wall, corridor partition, bar counter, pillar, island, or table.
 */
export function createArcadeNavigationGraph(): WaypointNode[] {
  return [
    // Front Lobby Cross Aisle (z = -7.6)
    /* 0  */ { x: 0.0, z: -7.6, neighbors: [1, 4] },
    /* 1  */ { x: -2.4, z: -7.6, neighbors: [0, 2, 9] },
    /* 2  */ { x: -7.1, z: -7.6, neighbors: [1, 3, 7] },
    /* 3  */ { x: -11.0, z: -7.6, neighbors: [2, 5] },
    /* 4  */ { x: 3.4, z: -7.6, neighbors: [0, 11] },
    // West Corridor (x = -11.0, outside Restroom doorway at x = -13.0, z = -1.0)
    /* 5  */ { x: -11.0, z: -1.0, neighbors: [3, 6] },
    /* 6  */ { x: -11.0, z: 4.3, neighbors: [5, 8] },
    // Main Arcade Hall — West-Inner Aisle (x = -7.1)
    /* 7  */ { x: -7.1, z: -0.7, neighbors: [2, 8] },
    /* 8  */ { x: -7.1, z: 4.3, neighbors: [6, 7, 10, 16] },
    // Main Arcade Hall — Center Aisle (x = -2.4, between Islands A & B)
    /* 9  */ { x: -2.4, z: -0.7, neighbors: [1, 10] },
    /* 10 */ { x: -2.4, z: 4.3, neighbors: [8, 9, 12] },
    // Main Arcade Hall — East Aisle (x = 3.4, west of East Corridor entrance)
    /* 11 */ { x: 3.4, z: 0.0, neighbors: [4, 12, 18] },
    /* 12 */ { x: 3.4, z: 4.3, neighbors: [10, 11, 13] },
    /* 13 */ { x: 3.4, z: 9.8, neighbors: [12, 14] },
    // Main Arcade Hall — South Aisle (z = 9.8, south of Island C)
    /* 14 */ { x: -2.4, z: 9.8, neighbors: [13, 15] },
    /* 15 */ { x: -7.1, z: 9.8, neighbors: [14, 16] },
    // The Token Tap Bar Entrance (archway at x = -10.0, z ∈ [6.2, 9.4])
    /* 16 */ { x: -7.1, z: 7.8, neighbors: [8, 15, 17] },
    /* 17 */ { x: -11.6, z: 7.8, neighbors: [16] },
    // East Corridor (sole crossing of x ∈ [6.5, 9.2] partition, z ∈ [-2, 2])
    /* 18 */ { x: 7.85, z: 0.0, neighbors: [11, 19] },
    // Expanded Lucky Lounge Interior (x ∈ [9.2, 18.0])
    /* 19 */ { x: 10.6, z: 0.0, neighbors: [18, 20, 22, 23] },
    /* 20 */ { x: 10.6, z: -3.4, neighbors: [19, 21] },
    /* 21 */ { x: 15.6, z: -3.4, neighbors: [20, 22] },
    /* 22 */ { x: 15.6, z: 0.0, neighbors: [19, 21, 24] },
    /* 23 */ { x: 10.6, z: 2.2, neighbors: [19, 24, 25] },
    /* 24 */ { x: 15.6, z: 2.2, neighbors: [22, 23] },
    /* 25 */ { x: 10.6, z: 6.8, neighbors: [23, 26] },
    /* 26 */ { x: 14.2, z: 6.8, neighbors: [25] },
  ];
}

export interface MachineSlotTransform {
  x: number;
  z: number;
  rotY: number;
}

export interface CabinetAnchor {
  machineId: MachineId;
  /** World standing spot directly in front of the cabinet screen. */
  position: THREE.Vector3;
  /** Three.js Y-rotation for a +Z-facing NPC to look straight at the cabinet. */
  facingYaw: number;
}

export const TOKEN_TAP_BAR_LAYOUT = {
  counterX: -15.4,
  counterHalfX: 0.44,
  counterZ: 9.0,
  counterHalfZ: 2.22,
  bartenderX: -16.25,
  bartenderHalfX: 0.35,
  bartenderZ: 9.0,
  stoolX: -14.35,
  stoolHalfExtent: 0.24,
  stoolZPositions: [7.0, 8.15, 9.85, 11.0] as const,
} as const;

const ROOM_WIDTH = 36;
const ROOM_DEPTH = 26;
const ROOM_HEIGHT = 4.5;

const EYE_HEIGHT = 1.65;
const MOVE_SPEED = 4.8;
const SPRINT_SPEED = 7.6;
const JUMP_VELOCITY = 5.8;
const GRAVITY = -16.0;
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(80);
const SPAWN_POS = new THREE.Vector3(0, 0, -6.2);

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
  texture.repeat.set(18, 13);
  return texture;
}

function createBarWoodFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2d1a10';
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal warm wood planks
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = (y / 32) % 2 === 0 ? '#362014' : '#2a170e';
    ctx.fillRect(0, y, 256, 30);
    ctx.fillStyle = '#1b0e08';
    ctx.fillRect(0, y + 30, 256, 2);
    const seamX = ((y * 3) % 192) + 32;
    ctx.fillRect(seamX, y, 2, 32);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 5);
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

interface PlacedCabinet {
  machineId: MachineId;
  object: THREE.Object3D;
}

function createCabinetAnchor(
  machineId: MachineId,
  slot: MachineSlotTransform,
): CabinetAnchor {
  const frontX = Math.sin(slot.rotY);
  const frontZ = Math.cos(slot.rotY);
  return {
    machineId,
    position: new THREE.Vector3(
      slot.x + frontX * 1.18,
      0,
      slot.z + frontZ * 1.18,
    ),
    facingYaw: Math.atan2(-frontX, -frontZ),
  };
}

function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry && !disposedGeos.has(obj.geometry)) {
      obj.geometry.dispose();
      disposedGeos.add(obj.geometry);
    }
    if (obj.userData?.attractTexture instanceof THREE.Texture) {
      const attractTex = obj.userData.attractTexture;
      if (!disposedTextures.has(attractTex)) {
        attractTex.dispose();
        disposedTextures.add(attractTex);
      }
      delete obj.userData.attractTexture;
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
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
  });
}

interface PopulateResult {
  liveScreenTargets: Map<MachineId | SlotInteractableId, THREE.Object3D>;
  machineSlots: MachineSlotTransform[];
  cabinetAnchors: CabinetAnchor[];
  placedCabinets: PlacedCabinet[];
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
  private readonly machineSlots: MachineSlotTransform[];
  private readonly cabinetAnchors: CabinetAnchor[];
  private readonly placedCabinets: PlacedCabinet[];
  private targetMachineAssignment: MachineId[];
  private assignmentEpoch = 0;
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
    this.machineSlots = populated.machineSlots;
    this.cabinetAnchors = populated.cabinetAnchors;
    this.placedCabinets = populated.placedCabinets;
    this.targetMachineAssignment = populated.placedCabinets.map(
      (cab) => cab.machineId,
    );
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

    // Static perimeter wall colliders enclosing 36m x 26m room (x ∈ [-18, 18], z ∈ [-13, 13])
    physics.addStaticBox(0, ROOM_HEIGHT / 2, -13.25, 18.5, ROOM_HEIGHT / 2, 0.25); // North
    physics.addStaticBox(0, ROOM_HEIGHT / 2, 13.25, 18.5, ROOM_HEIGHT / 2, 0.25); // South
    physics.addStaticBox(-18.25, ROOM_HEIGHT / 2, 0, 0.25, ROOM_HEIGHT / 2, 13.5); // West
    physics.addStaticBox(18.25, ROOM_HEIGHT / 2, 0, 0.25, ROOM_HEIGHT / 2, 13.5); // East
  }

  private static buildZonePartitions(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interactables: InteractableManager,
    doors: Map<DoorInteractableId, InteractiveDoorEntry>,
  ): void {
    // ------------------------------------------------------------------------
    // 1. East Corridor (x ∈ [6.5, 9.2], z ∈ [-2, 2]) → Expanded Lucky Lounge (x ∈ [9.2, 18])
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

    // West face of East Corridor (x = 6.5): North segment z ∈ [-13, -2], South segment z ∈ [2, 13]
    const loungeWestNorth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 11.0),
      loungeWallMat,
    );
    loungeWestNorth.position.set(6.5, ROOM_HEIGHT / 2, -7.5);
    scene.add(loungeWestNorth);
    interactables.registerOccluder(loungeWestNorth);
    physics.addStaticBox(6.5, ROOM_HEIGHT / 2, -7.5, 0.18, ROOM_HEIGHT / 2, 5.5);

    const loungeWestSouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 11.0),
      loungeWallMat,
    );
    loungeWestSouth.position.set(6.5, ROOM_HEIGHT / 2, 7.5);
    scene.add(loungeWestSouth);
    interactables.registerOccluder(loungeWestSouth);
    physics.addStaticBox(6.5, ROOM_HEIGHT / 2, 7.5, 0.18, ROOM_HEIGHT / 2, 5.5);

    // Overhead lintel at x = 6.5 (z ∈ [-2, 2], y ∈ [3.15, 4.5], thickness 0.40m)
    const westArchHeader = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 1.35, 4.0),
      loungeWallMat,
    );
    westArchHeader.position.set(6.5, 3.825, 0.0);
    scene.add(westArchHeader);
    interactables.registerOccluder(westArchHeader);

    // East Corridor side walls (x ∈ [6.5, 9.2], at z = -2.0 and z = +2.0)
    for (const cz of [-2.0, 2.0]) {
      const corridorWall = new THREE.Mesh(
        new THREE.BoxGeometry(2.7, ROOM_HEIGHT, 0.36),
        loungeWallMat,
      );
      corridorWall.position.set(7.85, ROOM_HEIGHT / 2, cz);
      scene.add(corridorWall);
      interactables.registerOccluder(corridorWall);
      physics.addStaticBox(7.85, ROOM_HEIGHT / 2, cz, 1.35, ROOM_HEIGHT / 2, 0.18);
    }

    // East face of East Corridor (x = 9.2): North segment z ∈ [-13, -2], South segment z ∈ [2, 13]
    const loungeEastNorth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 11.0),
      loungeWallMat,
    );
    loungeEastNorth.position.set(9.2, ROOM_HEIGHT / 2, -7.5);
    scene.add(loungeEastNorth);
    interactables.registerOccluder(loungeEastNorth);
    physics.addStaticBox(9.2, ROOM_HEIGHT / 2, -7.5, 0.18, ROOM_HEIGHT / 2, 5.5);

    const loungeEastSouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 11.0),
      loungeWallMat,
    );
    loungeEastSouth.position.set(9.2, ROOM_HEIGHT / 2, 7.5);
    scene.add(loungeEastSouth);
    interactables.registerOccluder(loungeEastSouth);
    physics.addStaticBox(9.2, ROOM_HEIGHT / 2, 7.5, 0.18, ROOM_HEIGHT / 2, 5.5);

    // Overhead lintel at x = 9.2 (z ∈ [-2, 2], y ∈ [3.15, 4.5])
    const eastArchHeader = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 1.35, 4.0),
      loungeWallMat,
    );
    eastArchHeader.position.set(9.2, 3.825, 0.0);
    scene.add(eastArchHeader);
    interactables.registerOccluder(eastArchHeader);

    // Glowing gold/crimson archway pillars at both ends of East Corridor
    for (const ax of [6.5, 9.2]) {
      for (const pz of [-2.0, 2.0]) {
        const pillar = new THREE.Mesh(
          new THREE.BoxGeometry(0.44, 3.2, 0.18),
          goldMat,
        );
        pillar.position.set(ax, 1.6, pz);
        scene.add(pillar);
        interactables.registerOccluder(pillar);

        const neonStrip = new THREE.Mesh(
          new THREE.BoxGeometry(0.46, 3.1, 0.04),
          redGlowMat,
        );
        neonStrip.position.set(ax, 1.6, pz + (pz < 0 ? 0.1 : -0.1));
        scene.add(neonStrip);
      }
    }

    // Glowing "★ LUCKY LOUNGE ★" sign protruding cleanly outside the 0.40m header lintel at x = 6.5
    const archSignTex = createZoneSignTexture(
      '★ LUCKY LOUNGE ★',
      '#1c080c',
      '#ff4444',
      '#ffd166',
      'bold 46px serif',
    );
    const archSignBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.78, 3.4),
      [
        new THREE.MeshBasicMaterial({ map: archSignTex }), // +X Corridor side (protrudes +0.07m)
        new THREE.MeshBasicMaterial({ map: archSignTex }), // -X Main Hall side (protrudes -0.07m)
        goldMat,
        goldMat,
        goldMat,
        goldMat,
      ],
    );
    archSignBox.position.set(6.5, 3.72, 0.0);
    scene.add(archSignBox);

    // Velvet corridor carpet (x ∈ [6.5, 9.2], z ∈ [-1.82, 1.82])
    const loungeCarpetTex = createCasinoCarpetTexture();
    const corridorCarpet = new THREE.Mesh(
      new THREE.PlaneGeometry(2.75, 3.64),
      new THREE.MeshStandardMaterial({
        map: loungeCarpetTex,
        roughness: 0.94,
      }),
    );
    corridorCarpet.rotation.x = -Math.PI / 2;
    corridorCarpet.position.set(7.85, 0.006, 0);
    scene.add(corridorCarpet);

    // Crimson casino carpet across Expanded Lucky Lounge (x ∈ [9.2, 18.0], z ∈ [-12.9, 12.9])
    const loungeCarpet = new THREE.Mesh(
      new THREE.PlaneGeometry(8.75, 25.8),
      new THREE.MeshStandardMaterial({
        map: loungeCarpetTex,
        roughness: 0.94,
      }),
    );
    loungeCarpet.rotation.x = -Math.PI / 2;
    loungeCarpet.position.set(13.6, 0.006, 0);
    scene.add(loungeCarpet);

    const loungeBorder = new THREE.Mesh(
      new THREE.PlaneGeometry(8.85, 25.9),
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.4,
        metalness: 0.6,
      }),
    );
    loungeBorder.rotation.x = -Math.PI / 2;
    loungeBorder.position.set(13.6, 0.003, 0);
    scene.add(loungeBorder);

    // ------------------------------------------------------------------------
    // 2. Separate Enclosed Restroom off West Corridor (x ∈ [-18, -13], z ∈ [-5, 3])
    // ------------------------------------------------------------------------
    const tileFloorTex = createCheckeredTileTexture();
    const bathFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(4.95, 7.95),
      new THREE.MeshStandardMaterial({
        map: tileFloorTex,
        roughness: 0.35,
        metalness: 0.08,
      }),
    );
    bathFloor.rotation.x = -Math.PI / 2;
    bathFloor.position.set(-15.5, 0.008, -1.0);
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

    // Restroom West interior tile overlay against West perimeter wall (x = -17.98)
    const bathWestOverlay = new THREE.Mesh(
      new THREE.PlaneGeometry(8.0, ROOM_HEIGHT),
      bathWallMat,
    );
    bathWestOverlay.rotation.y = Math.PI / 2;
    bathWestOverlay.position.set(-17.98, ROOM_HEIGHT / 2, -1.0);
    scene.add(bathWestOverlay);

    // Restroom North wall: z = -5.0, x ∈ [-18, -13] (length 5.0m)
    const bathNorthWall = new THREE.Mesh(
      new THREE.BoxGeometry(5.0, ROOM_HEIGHT, 0.34),
      [
        arcadeExteriorMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat, // +Z inside restroom
        arcadeExteriorMat, // -Z facing NW alcove
      ],
    );
    bathNorthWall.position.set(-15.5, ROOM_HEIGHT / 2, -5.0);
    scene.add(bathNorthWall);
    interactables.registerOccluder(bathNorthWall);
    physics.addStaticBox(-15.5, ROOM_HEIGHT / 2, -5.0, 2.5, ROOM_HEIGHT / 2, 0.17);

    // Restroom South wall: z = 3.0, x ∈ [-18, -13] (length 5.0m)
    const bathSouthWall = new THREE.Mesh(
      new THREE.BoxGeometry(5.0, ROOM_HEIGHT, 0.34),
      [
        arcadeExteriorMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        arcadeExteriorMat, // +Z facing utility niche
        bathWallMat, // -Z inside restroom
      ],
    );
    bathSouthWall.position.set(-15.5, ROOM_HEIGHT / 2, 3.0);
    scene.add(bathSouthWall);
    interactables.registerOccluder(bathSouthWall);
    physics.addStaticBox(-15.5, ROOM_HEIGHT / 2, 3.0, 2.5, ROOM_HEIGHT / 2, 0.17);

    // Restroom East wall (separating Restroom from West Corridor at x = -13.0)
    // North segment: z ∈ [-5.0, -1.6] (length 3.4m)
    const bathEastNorth = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, ROOM_HEIGHT, 3.4),
      [
        arcadeExteriorMat, // +X facing West Corridor
        bathWallMat, // -X inside restroom
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
      ],
    );
    bathEastNorth.position.set(-13.0, ROOM_HEIGHT / 2, -3.3);
    scene.add(bathEastNorth);
    interactables.registerOccluder(bathEastNorth);
    physics.addStaticBox(-13.0, ROOM_HEIGHT / 2, -3.3, 0.17, ROOM_HEIGHT / 2, 1.7);

    // South segment: z ∈ [-0.4, 3.0] (length 3.4m)
    const bathEastSouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, ROOM_HEIGHT, 3.4),
      [
        arcadeExteriorMat, // +X facing West Corridor
        bathWallMat, // -X inside restroom
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
      ],
    );
    bathEastSouth.position.set(-13.0, ROOM_HEIGHT / 2, 1.3);
    scene.add(bathEastSouth);
    interactables.registerOccluder(bathEastSouth);
    physics.addStaticBox(-13.0, ROOM_HEIGHT / 2, 1.3, 0.17, ROOM_HEIGHT / 2, 1.7);

    // Overhead doorway lintel: x = -13.0, z ∈ [-1.6, -0.4], y ∈ [2.35, 4.5]
    const bathHeader = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, ROOM_HEIGHT - 2.35, 1.26),
      [
        arcadeExteriorMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
        bathWallMat,
      ],
    );
    bathHeader.position.set(-13.0, 2.35 + (ROOM_HEIGHT - 2.35) / 2, -1.0);
    scene.add(bathHeader);
    interactables.registerOccluder(bathHeader);

    // Door jamb trim posts & top frame around z ∈ [-1.6, -0.4], y ∈ [0, 2.35]
    for (const jz of [-1.58, -0.42]) {
      const jamb = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 2.38, 0.08),
        doorFrameMat,
      );
      jamb.position.set(-13.0, 1.19, jz);
      scene.add(jamb);
    }
    const topJamb = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.08, 1.26),
      doorFrameMat,
    );
    topJamb.position.set(-13.0, 2.36, -1.0);
    scene.add(topJamb);

    // Interactive hinged Restroom Entrance Door (hinged at north jamb z = -1.54, swings inward -X)
    const restroomDoorPivot = new THREE.Group();
    restroomDoorPivot.name = 'restroom_door_pivot';
    restroomDoorPivot.position.set(-13.0, 0, -1.54);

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
      new THREE.BoxGeometry(0.06, 2.3, 1.08),
      restroomDoorMat,
    );
    restroomDoorPanel.position.set(0, 1.15, 0.54);
    restroomDoorPivot.add(restroomDoorPanel);

    // Door handles on both ±X sides
    for (const hx of [-0.055, 0.055]) {
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.04, 0.14),
        brassHandleMat,
      );
      handle.position.set(hx, 1.04, 0.95);
      restroomDoorPivot.add(handle);
    }

    // Small metal plaque on outside (+X West Corridor side) of door
    const doorPlaque = new THREE.Mesh(
      new THREE.BoxGeometry(0.015, 0.14, 0.36),
      brassHandleMat,
    );
    doorPlaque.position.set(0.036, 1.56, 0.54);
    restroomDoorPivot.add(doorPlaque);

    scene.add(restroomDoorPivot);
    interactables.register('restroom_door', restroomDoorPivot);

    const restroomDoorCollider = physics.addStaticBox(
      -13.0,
      1.15,
      -1.0,
      0.1,
      1.15,
      0.58,
    );
    doors.set('restroom_door', {
      id: 'restroom_door',
      pivot: restroomDoorPivot,
      collider: restroomDoorCollider,
      closedAngle: 0,
      openAngle: -Math.PI * 0.52, // swings inward into restroom (-X side)
      currentAngle: 0,
      isOpen: false,
    });

    // Glowing "RESTROOMS" sign protruding cleanly into West Corridor (+X outside lintel x = -12.83)
    const restroomSignTex = createZoneSignTexture(
      'RESTROOMS',
      '#0b1d2a',
      '#00e5ff',
      '#e0fbff',
      'bold 52px monospace',
    );
    const restroomSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.46, 1.75),
      [
        new THREE.MeshBasicMaterial({ map: restroomSignTex }), // +X facing West Corridor
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
        doorFrameMat,
      ],
    );
    restroomSign.position.set(-12.76, 2.86, -1.0);
    scene.add(restroomSign);

    // Bathroom sink counter & reflective mirror along North interior wall (z = -4.45)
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
      new THREE.BoxGeometry(2.6, 0.86, 0.68),
      counterMat,
    );
    sinkCounter.position.set(-15.5, 0.43, -4.45);
    scene.add(sinkCounter);
    interactables.registerOccluder(sinkCounter);
    physics.addStaticBox(-15.5, 0.45, -4.45, 1.32, 0.45, 0.36);

    for (const sx of [-16.15, -14.85]) {
      const basin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.16, 0.06, 16),
        porcelainMat,
      );
      basin.position.set(sx, 0.87, -4.45);
      scene.add(basin);

      const faucet = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.14, 0.14),
        chromeMat,
      );
      faucet.position.set(sx, 0.94, -4.68);
      scene.add(faucet);
    }

    // Reflective mirror panel + vanity light along North restroom wall
    const mirrorFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.42, 1.08, 0.06),
      chromeMat,
    );
    mirrorFrame.position.set(-15.5, 1.62, -4.8);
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
    mirrorGlass.position.set(-15.5, 1.62, -4.765);
    scene.add(mirrorGlass);

    const vanityLight = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.08, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xebfcff }),
    );
    vanityLight.position.set(-15.5, 2.28, -4.76);
    scene.add(vanityLight);

    // ------------------------------------------------------------------------
    // 3. South-West Room: "The Token Tap" Sit-Down Bar (x ∈ [-18, -10], z ∈ [5, 13])
    // ------------------------------------------------------------------------
    const barFloorTex = createBarWoodFloorTexture();
    const barFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(7.95, 7.95),
      new THREE.MeshStandardMaterial({
        map: barFloorTex,
        roughness: 0.65,
        metalness: 0.08,
      }),
    );
    barFloor.rotation.x = -Math.PI / 2;
    barFloor.position.set(-14.0, 0.007, 9.0);
    scene.add(barFloor);

    const barWallMat = new THREE.MeshStandardMaterial({
      color: 0x3b2316,
      roughness: 0.72,
      metalness: 0.08,
    });
    const amberGlowMat = new THREE.MeshBasicMaterial({ color: 0xffa630 });

    // Bar North wall: z = 5.0, x ∈ [-18, -10] (length 8.0m)
    const barNorthWall = new THREE.Mesh(
      new THREE.BoxGeometry(8.0, ROOM_HEIGHT, 0.34),
      [
        barWallMat,
        barWallMat,
        barWallMat,
        barWallMat,
        barWallMat, // +Z inside bar
        arcadeExteriorMat, // -Z facing Main Hall / West Corridor
      ],
    );
    barNorthWall.position.set(-14.0, ROOM_HEIGHT / 2, 5.0);
    scene.add(barNorthWall);
    interactables.registerOccluder(barNorthWall);
    physics.addStaticBox(-14.0, ROOM_HEIGHT / 2, 5.0, 4.0, ROOM_HEIGHT / 2, 0.17);

    // Bar East partition wall (x = -10.0) with glowing archway z ∈ [6.2, 9.4]
    // North stub: z ∈ [5.0, 6.2] (length 1.2m)
    const barEastNorth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 1.2),
      barWallMat,
    );
    barEastNorth.position.set(-10.0, ROOM_HEIGHT / 2, 5.6);
    scene.add(barEastNorth);
    interactables.registerOccluder(barEastNorth);
    physics.addStaticBox(-10.0, ROOM_HEIGHT / 2, 5.6, 0.18, ROOM_HEIGHT / 2, 0.6);

    // South segment: z ∈ [9.4, 13.0] (length 3.6m)
    const barEastSouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, ROOM_HEIGHT, 3.6),
      barWallMat,
    );
    barEastSouth.position.set(-10.0, ROOM_HEIGHT / 2, 11.2);
    scene.add(barEastSouth);
    interactables.registerOccluder(barEastSouth);
    physics.addStaticBox(-10.0, ROOM_HEIGHT / 2, 11.2, 0.18, ROOM_HEIGHT / 2, 1.8);

    // Overhead Bar Archway lintel: z ∈ [6.2, 9.4], y ∈ [3.15, 4.5] (thickness 0.40m)
    const barArchHeader = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 1.35, 3.2),
      barWallMat,
    );
    barArchHeader.position.set(-10.0, 3.825, 7.8);
    scene.add(barArchHeader);
    interactables.registerOccluder(barArchHeader);

    // Bar archway brass pillars & warm amber glow strips
    for (const pz of [6.2, 9.4]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 3.2, 0.18),
        goldMat,
      );
      pillar.position.set(-10.0, 1.6, pz);
      scene.add(pillar);
      interactables.registerOccluder(pillar);

      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 3.1, 0.04),
        amberGlowMat,
      );
      strip.position.set(-10.0, 1.6, pz + (pz < 7.8 ? 0.1 : -0.1));
      scene.add(strip);
    }

    // Glowing "THE TOKEN TAP" sign protruding cleanly outside the 0.40m lintel at x = -10.0
    const barSignTex = createZoneSignTexture(
      'THE TOKEN TAP',
      '#211108',
      '#ffa630',
      '#ffe5a3',
      'bold 48px serif',
    );
    const barSignBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.72, 2.9),
      [
        new THREE.MeshBasicMaterial({ map: barSignTex }), // +X Main Hall side (protrudes +0.07m)
        new THREE.MeshBasicMaterial({ map: barSignTex }), // -X Bar interior side (protrudes -0.07m)
        goldMat,
        goldMat,
        goldMat,
        goldMat,
      ],
    );
    barSignBox.position.set(-10.0, 3.72, 7.8);
    scene.add(barSignBox);

    // Backlit bottle shelves mounted on the West Bar wall (x = -17.7, z = 9.0)
    const backBarShelf = new THREE.Group();
    const shelfBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 1.9, 4.0),
      barWallMat,
    );
    shelfBack.position.set(0, 1.9, 0);
    backBarShelf.add(shelfBack);

    const shelfGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 1.65),
      new THREE.MeshBasicMaterial({ color: 0x5c3012 }),
    );
    shelfGlow.rotation.y = Math.PI / 2;
    shelfGlow.position.set(0.065, 1.9, 0);
    backBarShelf.add(shelfGlow);

    const bottleColors = [0x2ec4b6, 0xff9f1c, 0xe71d36, 0x8ac926, 0x9b5de5];
    for (let row = 0; row < 3; row++) {
      const sy = 1.25 + row * 0.52;
      const plank = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.05, 3.9),
        barWallMat,
      );
      plank.position.set(0.16, sy, 0);
      backBarShelf.add(plank);

      for (let b = 0; b < 8; b++) {
        const bottle = new THREE.Mesh(
          new THREE.CylinderGeometry(0.04, 0.045, 0.24, 8),
          new THREE.MeshStandardMaterial({
            color: bottleColors[(row * 3 + b) % bottleColors.length],
            roughness: 0.22,
            metalness: 0.15,
          }),
        );
        bottle.position.set(0.18, sy + 0.15, -1.55 + b * 0.44);
        backBarShelf.add(bottle);
      }
    }
    backBarShelf.position.set(-17.82, 0, 9.0);
    scene.add(backBarShelf);
  }

  private static buildLighting(scene: THREE.Scene): void {
    // Broad hemisphere ambient fill so all zones read crisply
    const hemi = new THREE.HemisphereLight(0x9cb6ff, 0x251a3a, 0.9);
    scene.add(hemi);

    // Front Lobby & Counter lighting
    const lobbyLight = new THREE.PointLight(0xdceeff, 15, 20, 1.3);
    lobbyLight.position.set(0, 3.8, -8.5);
    scene.add(lobbyLight);

    const prizeLight = new THREE.PointLight(0xffe199, 9, 13, 1.4);
    prizeLight.position.set(3.8, 3.4, -9.2);
    scene.add(prizeLight);

    // Main Retro Arcade Hall colorful neon pools
    const westCorridorLight = new THREE.PointLight(0x00ffaa, 12, 17, 1.35);
    westCorridorLight.position.set(-11.0, 3.6, -1.0);
    scene.add(westCorridorLight);

    const islandALight = new THREE.PointLight(0xc77dff, 14, 17, 1.35);
    islandALight.position.set(-5.2, 3.7, -0.7);
    scene.add(islandALight);

    const islandBLight = new THREE.PointLight(0x00e5ff, 14, 17, 1.35);
    islandBLight.position.set(0.6, 3.7, -0.7);
    scene.add(islandBLight);

    const southHallLight = new THREE.PointLight(0xff4da6, 13, 17, 1.35);
    southHallLight.position.set(-2.0, 3.6, 6.8);
    scene.add(southHallLight);

    // East Corridor dramatic warm glow
    const eastCorridorLight = new THREE.PointLight(0xffb84d, 10, 10, 1.35);
    eastCorridorLight.position.set(7.85, 3.4, 0.0);
    scene.add(eastCorridorLight);

    // Expanded Lucky Lounge warm red & gold casino atmosphere
    const loungeNorthGold = new THREE.PointLight(0xffb84d, 16, 18, 1.3);
    loungeNorthGold.position.set(13.2, 3.6, -6.0);
    scene.add(loungeNorthGold);

    const loungeSouthGold = new THREE.PointLight(0xffaa44, 16, 18, 1.3);
    loungeSouthGold.position.set(13.2, 3.6, 4.2);
    scene.add(loungeSouthGold);

    const loungeRedAccent = new THREE.PointLight(0xff2244, 11, 15, 1.35);
    loungeRedAccent.position.set(16.0, 3.3, 9.0);
    scene.add(loungeRedAccent);

    const slotsWarmLight = new THREE.PointLight(0xffd166, 10, 12, 1.4);
    slotsWarmLight.position.set(15.6, 3.2, -2.2);
    scene.add(slotsWarmLight);

    // Separate Restroom crisp cool fluorescent lighting
    const bathroomLight = new THREE.PointLight(0xe4f7ff, 13, 14, 1.3);
    bathroomLight.position.set(-15.5, 3.9, -1.0);
    scene.add(bathroomLight);

    // "The Token Tap" Bar cozy warm amber wood lighting
    const barLight = new THREE.PointLight(0xffa94d, 15, 15, 1.3);
    barLight.position.set(-14.2, 3.5, 9.0);
    scene.add(barLight);

    const barAccentLight = new THREE.PointLight(0xff7b29, 9, 11, 1.4);
    barAccentLight.position.set(-16.4, 2.8, 9.0);
    scene.add(barAccentLight);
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
    // 1. Front Entrance & Lobby (North, z ∈ [-13, -7])
    // ========================================================================
    const frontCounter = await assets.instantiate('front_counter');
    frontCounter.position.set(0, 0, -10.2);
    scene.add(frontCounter);
    interactables.registerOccluder(frontCounter);
    physics.addStaticBox(0, 0.55, -10.2, 2.92, 0.55, 0.54);

    const managerNpc = await assets.instantiate('manager_npc');
    managerNpc.position.set(0, 0, -11.35);
    scene.add(managerNpc);
    interactables.register('manager', managerNpc);

    const prizeTerminal = await assets.instantiate('prize_terminal');
    prizeTerminal.position.set(3.8, 0, -10.2);
    scene.add(prizeTerminal);
    physics.addStaticBox(3.8, 0.8, -10.2, 0.45, 0.8, 0.36);
    interactables.register('prize_counter', prizeTerminal);

    quotaBoard.mesh.position.set(0, 3.35, -12.6);
    scene.add(quotaBoard.mesh);

    // ========================================================================
    // 2. Main Retro Arcade Hall — 7 Playable Slots + 10 Reserved OOO + Decor
    // ========================================================================
    const playablePlacements: Array<{
      machineId: MachineId;
      x: number;
      z: number;
      rotY: number;
    }> = [
      // Island A (West-Center, x = -5.2): West-facing & East-facing back-to-back
      { machineId: 'snake', x: -5.75, z: -2.3, rotY: -Math.PI / 2 },
      { machineId: 'brick_breaker', x: -5.75, z: -0.7, rotY: -Math.PI / 2 },
      { machineId: 'space_shooter', x: -5.75, z: 0.9, rotY: -Math.PI / 2 },
      { machineId: 'whack_a_mole', x: -4.65, z: -2.3, rotY: Math.PI / 2 },
      { machineId: 'stack_attack', x: -4.65, z: -0.7, rotY: Math.PI / 2 },
      { machineId: 'laser_dodge', x: -4.65, z: 0.9, rotY: Math.PI / 2 },
      // Island B (East-Center, x = 0.6): West-facing
      { machineId: 'pong_blitz', x: 0.05, z: -2.3, rotY: -Math.PI / 2 },
    ];

    const machineSlots: MachineSlotTransform[] = playablePlacements.map(
      ({ x, z, rotY }) => ({ x, z, rotY }),
    );

    const placedCabinets: PlacedCabinet[] = [];

    for (const p of playablePlacements) {
      const cab = await assets.instantiate(MACHINE_ASSET_ID[p.machineId]);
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
      placedCabinets.push({ machineId: p.machineId, object: cab });
      cabinetAnchors.push(createCabinetAnchor(p.machineId, p));
    }

    // Glowing divider spines inside cabinet islands A, B, and C
    const spineMat = new THREE.MeshStandardMaterial({
      color: 0x16192c,
      roughness: 0.6,
      metalness: 0.3,
    });
    const spineNeonCyan = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const spineNeonPink = new THREE.MeshBasicMaterial({ color: 0xff2a9d });

    // Island A spine (x = -5.2, z ∈ [-3.2, 1.8])
    const islandASpine = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 2.25, 5.0),
      spineMat,
    );
    islandASpine.position.set(-5.2, 1.125, -0.7);
    scene.add(islandASpine);
    interactables.registerOccluder(islandASpine);
    physics.addStaticBox(-5.2, 1.125, -0.7, 0.08, 1.125, 2.5);

    const islandATopBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.08, 5.04),
      spineNeonCyan,
    );
    islandATopBar.position.set(-5.2, 2.28, -0.7);
    scene.add(islandATopBar);

    // Island B spine (x = 0.6, z ∈ [-3.2, 1.8])
    const islandBSpine = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 2.25, 5.0),
      spineMat,
    );
    islandBSpine.position.set(0.6, 1.125, -0.7);
    scene.add(islandBSpine);
    interactables.registerOccluder(islandBSpine);
    physics.addStaticBox(0.6, 1.125, -0.7, 0.08, 1.125, 2.5);

    const islandBTopBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.08, 5.04),
      spineNeonPink,
    );
    islandBTopBar.position.set(0.6, 2.28, -0.7);
    scene.add(islandBTopBar);

    // Island C spine (South row, z = 6.8, x ∈ [-5.6, 1.6])
    const islandCSpine = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 2.25, 0.14),
      spineMat,
    );
    islandCSpine.position.set(-2.0, 1.125, 6.8);
    scene.add(islandCSpine);
    interactables.registerOccluder(islandCSpine);
    physics.addStaticBox(-2.0, 1.125, 6.8, 3.6, 1.125, 0.08);

    const islandCTopBar = new THREE.Mesh(
      new THREE.BoxGeometry(7.24, 0.08, 0.18),
      spineNeonCyan,
    );
    islandCTopBar.position.set(-2.0, 2.28, 6.8);
    scene.add(islandCTopBar);

    // 10 reserved Out-of-Order slots (out_of_order_0..9) + 3 decorative OOO cabinets
    const oooPlacements: Array<{ x: number; z: number; rotY: number }> = [
      // Island B remaining 5 slots (0..4)
      { x: 0.05, z: -0.7, rotY: -Math.PI / 2 },
      { x: 0.05, z: 0.9, rotY: -Math.PI / 2 },
      { x: 1.15, z: -2.3, rotY: Math.PI / 2 },
      { x: 1.15, z: -0.7, rotY: Math.PI / 2 },
      { x: 1.15, z: 0.9, rotY: Math.PI / 2 },
      // Island C North-facing row (5..8)
      { x: -4.4, z: 6.25, rotY: Math.PI },
      { x: -2.8, z: 6.25, rotY: Math.PI },
      { x: -1.2, z: 6.25, rotY: Math.PI },
      { x: 0.4, z: 6.25, rotY: Math.PI },
      // Island C South-facing row (9 + 3 decorative)
      { x: -4.4, z: 7.35, rotY: 0 },
      { x: -2.8, z: 7.35, rotY: 0 },
      { x: -1.2, z: 7.35, rotY: 0 },
      { x: 0.4, z: 7.35, rotY: 0 },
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

    // Architectural Neon Pillars (all registered as raycast occluders + colliders)
    const pillarPositions: Array<[number, number]> = [
      [-8.5, -6.2],
      [4.8, -6.2],
      [-8.5, 3.6],
      [4.8, 5.2],
    ];
    for (const [px, pz] of pillarPositions) {
      const pillar = await assets.instantiate('neon_pillar');
      pillar.position.set(px, 0, pz);
      scene.add(pillar);
      interactables.registerOccluder(pillar);
      physics.addStaticBox(px, ROOM_HEIGHT / 2, pz, 0.32, ROOM_HEIGHT / 2, 0.32);
    }

    // Decorative Vending Machines
    const vendingPlacements: Array<{ x: number; z: number; rotY: number }> = [
      { x: -17.3, z: -9.2, rotY: Math.PI / 2 },
      { x: -17.3, z: -7.6, rotY: Math.PI / 2 },
      { x: -17.3, z: 4.0, rotY: Math.PI / 2 },
      { x: 5.8, z: -4.4, rotY: -Math.PI / 2 },
      { x: 5.8, z: 9.6, rotY: -Math.PI / 2 },
    ];
    for (const vp of vendingPlacements) {
      const vm = await assets.instantiate('vending_machine');
      vm.position.set(vp.x, 0, vp.z);
      vm.rotation.y = vp.rotY;
      scene.add(vm);
      interactables.registerOccluder(vm);
      physics.addStaticBox(vp.x, 1.0, vp.z, 0.46, 1.0, 0.5);
    }

    // Waiting Benches
    const benchPlacements: Array<{ x: number; z: number; rotY: number }> = [
      { x: -5.0, z: -11.8, rotY: 0 },
      { x: -8.8, z: -11.8, rotY: 0 },
      { x: -2.0, z: 12.1, rotY: Math.PI },
    ];
    for (const bp of benchPlacements) {
      const bench = await assets.instantiate('arcade_bench');
      bench.position.set(bp.x, 0, bp.z);
      bench.rotation.y = bp.rotY;
      scene.add(bench);
      physics.addStaticBox(bp.x, 0.42, bp.z, 1.02, 0.42, 0.34);
    }

    // Potted Plants
    const plantPositions: Array<[number, number]> = [
      [-3.4, -10.2],
      [5.4, -10.2],
      [5.7, 2.7],
      [10.1, -2.8],
      [10.1, 2.8],
    ];
    for (const [px, pz] of plantPositions) {
      const plant = await assets.instantiate('potted_plant');
      plant.position.set(px, 0, pz);
      scene.add(plant);
      physics.addStaticBox(px, 0.65, pz, 0.3, 0.65, 0.3);
    }

    // Trash Bins
    const trashPositions: Array<[number, number]> = [
      [-3.6, -12.2],
      [-12.3, -4.6],
      [5.8, -2.8],
      [-9.4, 5.4],
    ];
    for (const [tx, tz] of trashPositions) {
      const bin = await assets.instantiate('trash_bin');
      bin.position.set(tx, 0, tz);
      scene.add(bin);
      physics.addStaticBox(tx, 0.4, tz, 0.24, 0.4, 0.24);
    }

    // ========================================================================
    // 3. "The Token Tap" Sit-Down Bar (South-West, x ∈ [-18, -10], z ∈ [5, 13])
    // ========================================================================
    const barCounter = await assets.instantiate('bar_counter');
    barCounter.position.set(
      TOKEN_TAP_BAR_LAYOUT.counterX,
      0,
      TOKEN_TAP_BAR_LAYOUT.counterZ,
    );
    barCounter.rotation.y = Math.PI / 2;
    scene.add(barCounter);
    interactables.registerOccluder(barCounter);
    physics.addStaticBox(
      TOKEN_TAP_BAR_LAYOUT.counterX,
      0.55,
      TOKEN_TAP_BAR_LAYOUT.counterZ,
      TOKEN_TAP_BAR_LAYOUT.counterHalfX,
      0.55,
      TOKEN_TAP_BAR_LAYOUT.counterHalfZ,
    );

    const bartenderNpc = await assets.instantiate('bartender_npc');
    bartenderNpc.position.set(
      TOKEN_TAP_BAR_LAYOUT.bartenderX,
      0,
      TOKEN_TAP_BAR_LAYOUT.bartenderZ,
    );
    bartenderNpc.rotation.y = Math.PI / 2;
    scene.add(bartenderNpc);
    physics.addStaticBox(
      TOKEN_TAP_BAR_LAYOUT.bartenderX,
      0.9,
      TOKEN_TAP_BAR_LAYOUT.bartenderZ,
      TOKEN_TAP_BAR_LAYOUT.bartenderHalfX,
      0.9,
      TOKEN_TAP_BAR_LAYOUT.bartenderHalfX,
    );
    interactables.register('bartender', bartenderNpc);

    // 4 Bar Stools in front of the counter (widened center gap for walk-up access)
    for (const sz of TOKEN_TAP_BAR_LAYOUT.stoolZPositions) {
      const stool = await assets.instantiate('bar_stool');
      stool.position.set(TOKEN_TAP_BAR_LAYOUT.stoolX, 0, sz);
      scene.add(stool);
      physics.addStaticBox(
        TOKEN_TAP_BAR_LAYOUT.stoolX,
        0.38,
        sz,
        TOKEN_TAP_BAR_LAYOUT.stoolHalfExtent,
        0.38,
        TOKEN_TAP_BAR_LAYOUT.stoolHalfExtent,
      );
    }

    // 2 Cozy Bar Tables along the South wall of The Token Tap
    const barTablePedestalMat = new THREE.MeshStandardMaterial({
      color: 0x26262e,
      roughness: 0.45,
      metalness: 0.6,
    });
    const barTableTopMat = new THREE.MeshStandardMaterial({
      color: 0x5c2e17,
      roughness: 0.35,
      metalness: 0.1,
    });
    for (const tx of [-13.6, -11.6]) {
      const table = new THREE.Group();
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.22, 0.78, 12),
        barTablePedestalMat,
      );
      ped.position.y = 0.39;
      const top = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 0.06, 16),
        barTableTopMat,
      );
      top.position.y = 0.8;
      table.add(ped, top);
      table.position.set(tx, 0, 11.7);
      scene.add(table);
      physics.addStaticBox(tx, 0.42, 11.7, 0.48, 0.42, 0.48);
    }

    // ========================================================================
    // 4. Expanded Lucky Lounge (East Wing, x ∈ [9.2, 18.0])
    // ========================================================================
    // Physical 3D Seated Blackjack (3 seats) at (13.2, 0, -6.0)
    const blackjackTable = await assets.instantiate('blackjack_table');
    blackjackTable.position.set(13.2, 0, -6.0);
    blackjackTable.rotation.y = 0;
    scene.add(blackjackTable);
    physics.addStaticBox(13.2, 0.5, -6.0, 1.3, 0.5, 0.68);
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

    // Physical 3D Extended Roulette (6 seats, 3.60m x 1.60m) at (13.2, 0, 4.2)
    const rouletteTable = await assets.instantiate('roulette_table');
    rouletteTable.position.set(13.2, 0, 4.2);
    rouletteTable.rotation.y = Math.PI;
    scene.add(rouletteTable);
    physics.addStaticBox(13.2, 0.5, 4.2, 1.84, 0.5, 0.84);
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

    // 3 Slot Machines along East Wall (x = 17.35, facing West)
    const slotPlacements: Array<{ id: SlotInteractableId; z: number }> = [
      { id: 'slots_0', z: -4.4 },
      { id: 'slots_1', z: -2.2 },
      { id: 'slots_2', z: 0.0 },
    ];
    for (const sp of slotPlacements) {
      const slot = await assets.instantiate('slot_machine');
      slot.position.set(17.35, 0, sp.z);
      slot.rotation.y = -Math.PI / 2;
      scene.add(slot);
      physics.addStaticBox(17.35, 1.0, sp.z, 0.44, 1.0, 0.45);
      interactables.register(sp.id, slot);
      liveScreenTargets.set(sp.id, slot);
    }

    // Frank's VIP Loan Booth in South-East corner (16.2, 0, 9.2)
    const loanSharkNpc = await assets.instantiate('loan_shark_npc');
    loanSharkNpc.position.set(16.2, 0, 9.2);
    loanSharkNpc.rotation.y = -Math.PI * 0.72;
    scene.add(loanSharkNpc);
    physics.addStaticBox(16.2, 0.9, 9.2, 0.35, 0.9, 0.35);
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
    vipTable.position.set(16.95, 0, 10.05);
    scene.add(vipTable);
    physics.addStaticBox(16.95, 0.45, 10.05, 0.42, 0.45, 0.42);

    // ========================================================================
    // 5. Separate Enclosed Restroom — 2 Walk-In Bathroom Stalls (z = 2.05)
    // ========================================================================
    const stallXs = [-16.6, -14.8] as const;
    for (let stallIdx = 0; stallIdx < stallXs.length; stallIdx++) {
      const sx = stallXs[stallIdx];
      const stall = await assets.instantiate('bathroom_stall');
      stall.position.set(sx, 0, 2.05);
      stall.rotation.y = Math.PI;
      scene.add(stall);

      // Side partition colliders so the player can walk INSIDE the stall when the door opens
      physics.addStaticBox(sx - 0.65, 1.05, 2.05, 0.05, 1.05, 0.74);
      physics.addStaticBox(sx + 0.65, 1.05, 2.05, 0.05, 1.05, 0.74);
      // Toilet collider near the back wall of the stall
      physics.addStaticBox(sx, 0.45, 2.5, 0.25, 0.45, 0.32);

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
        // Stall is rotated Math.PI so local z=+0.72 sits at world z = 2.05 - 0.72 = 1.33
        const doorCollider = physics.addStaticBox(
          sx,
          1.1,
          1.33,
          0.56,
          1.1,
          0.08,
        );
        doors.set(doorId, {
          id: doorId,
          pivot: doorPivot,
          collider: doorCollider,
          closedAngle: 0,
          openAngle: -Math.PI * 0.5, // swings outward into restroom floor
          currentAngle: 0,
          isOpen: false,
        });
      }
    }

    // ========================================================================
    // 6. Collision-Free Navigation Graph & Room Waypoints for Customer NPCs
    // ========================================================================
    const navigationGraph = createArcadeNavigationGraph();
    const roomWaypoints: THREE.Vector3[] = navigationGraph.map(
      (node) => new THREE.Vector3(node.x, 0, node.z),
    );

    return {
      liveScreenTargets,
      machineSlots,
      cabinetAnchors,
      placedCabinets,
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

  /**
   * Replaces the 7 playable arcade cabinets to match `assignment`, cleanly
   * disposing old cabinet GPU resources, live screen bindings, and attract
   * updaters while keeping the 7 fixed Rapier slot colliders untouched.
   * Returns `true` when the assignment was applied, or `false` if skipped
   * (already matching or superseded by a newer assignment call).
   */
  async applyMachineSlotAssignment(
    assignment: readonly MachineId[],
  ): Promise<boolean> {
    if (assignment.length !== this.machineSlots.length) {
      throw new Error(
        `Expected ${this.machineSlots.length} machine IDs for cabinet slots, got ${assignment.length}`,
      );
    }

    const matchesTarget =
      this.targetMachineAssignment.length === assignment.length &&
      this.targetMachineAssignment.every((id, idx) => id === assignment[idx]);
    const matchesPlaced =
      this.placedCabinets.length === assignment.length &&
      this.placedCabinets.every((cab, idx) => cab.machineId === assignment[idx]);
    if (matchesTarget && matchesPlaced) {
      return false;
    }

    const epoch = ++this.assignmentEpoch;
    this.targetMachineAssignment = [...assignment];

    const newCabinets = await Promise.all(
      assignment.map((machineId) =>
        this.assetRegistry.instantiate(MACHINE_ASSET_ID[machineId]),
      ),
    );

    if (epoch !== this.assignmentEpoch) {
      for (const cab of newCabinets) {
        removeCabinetScreenUpdater(cab);
        disposeObjectTree(cab);
      }
      return false;
    }

    for (const old of this.placedCabinets) {
      bindLiveScreenTexture(old.object, null);
      removeCabinetScreenUpdater(old.object);
      this.interactables.unregister(old.machineId);
      this.liveScreenTargets.delete(old.machineId);
      this.scene.remove(old.object);
      disposeObjectTree(old.object);
    }

    this.placedCabinets.length = 0;
    this.cabinetAnchors.length = 0;

    for (let i = 0; i < assignment.length; i++) {
      const machineId = assignment[i];
      const slot = this.machineSlots[i];
      const cab = newCabinets[i];

      cab.position.set(slot.x, 0, slot.z);
      cab.rotation.y = slot.rotY;
      this.scene.add(cab);

      this.interactables.register(machineId, cab);
      this.liveScreenTargets.set(machineId, cab);
      this.placedCabinets.push({ machineId, object: cab });
      this.cabinetAnchors.push(createCabinetAnchor(machineId, slot));
    }

    return true;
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

  getMachineSlots(): MachineSlotTransform[] {
    return this.machineSlots.map((slot) => ({ ...slot }));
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
      stall_door_2: this.doors.get('stall_door_2')?.isOpen ?? false,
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
    options?: { espressoActive?: boolean; paused?: boolean },
  ): InteractableHit | null {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);

    if (!options?.paused) {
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
    this.assignmentEpoch++;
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

    disposeObjectTree(this.scene);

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
