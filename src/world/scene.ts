import * as THREE from 'three';
import { LOCAL_PLAYER_ID } from '../sim/config';
import type { GameState } from '../sim/types';
import {
  AssetRegistry,
  clearCabinetScreenUpdaters,
  updateCabinetScreens,
} from './assets';
import { InteractableManager, type InteractableHit } from './interactables';
import { PhysicsWorld } from './physics';
import { QuotaBoard } from './quotaBoard';

const ROOM_WIDTH = 16;
const ROOM_DEPTH = 12;
const ROOM_HEIGHT = 4;

const EYE_HEIGHT = 1.65;
const MOVE_SPEED = 4.5;
const SPRINT_SPEED = 7.2;
const JUMP_VELOCITY = 5.8;
const GRAVITY = -16.0;
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(80);
const SPAWN_POS = new THREE.Vector3(0, 0, 2.5);

function createRetroCarpetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Deep retro arcade indigo base
  ctx.fillStyle = '#120d26';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle dark grid weave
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

  // Deterministic pseudo-random geometric confetti (triangles, squiggles, dots)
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
      // Neon triangle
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
      // Retro zigzag squiggle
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
      // Star dot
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
  texture.repeat.set(8, 6);
  return texture;
}

function createLuckyLoungeSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1c080c';
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = '#ff4444';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, 480, 96);

  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 46px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★ LUCKY LOUNGE ★', 256, 66);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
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

  private yaw = 0;
  private pitch = 0;
  private mouseSensitivity = 0.0022;
  private inputEnabled = false;
  private readonly keys = new Set<string>();
  private readonly desiredDelta = new THREE.Vector3();

  private verticalVelocity = 0;
  private grounded = true;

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
  ) {
    this.container = container;
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.physics = physics;
    this.assetRegistry = assetRegistry;
    this.interactables = interactables;
    this.quotaBoard = quotaBoard;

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
      if (!this.inputEnabled || !this.isPointerLocked()) return;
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
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0b18);
    scene.fog = new THREE.FogExp2(0x0b0b18, 0.024);

    const camera = new THREE.PerspectiveCamera(72, width / height, 0.08, 60);
    camera.rotation.order = 'YXZ';

    ArcadeWorld.buildRoomShell(scene, physics);
    ArcadeWorld.buildLighting(scene);
    await ArcadeWorld.populateArcade(
      scene,
      physics,
      assetRegistry,
      interactables,
      quotaBoard,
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
    );
  }

  private static buildRoomShell(
    scene: THREE.Scene,
    physics: PhysicsWorld,
  ): void {
    // Floor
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
        color: 0x0e0f1d,
        roughness: 0.95,
      }),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = ROOM_HEIGHT;
    scene.add(ceiling);

    // Walls (visual)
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

    const southWall = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_HEIGHT),
      wallMat,
    );
    southWall.rotation.y = Math.PI;
    southWall.position.set(0, ROOM_HEIGHT / 2, ROOM_DEPTH / 2);
    scene.add(southWall);

    const westWall = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_DEPTH, ROOM_HEIGHT),
      wallMat,
    );
    westWall.rotation.y = Math.PI / 2;
    westWall.position.set(-ROOM_WIDTH / 2, ROOM_HEIGHT / 2, 0);
    scene.add(westWall);

    const eastWall = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_DEPTH, ROOM_HEIGHT),
      wallMat,
    );
    eastWall.rotation.y = -Math.PI / 2;
    eastWall.position.set(ROOM_WIDTH / 2, ROOM_HEIGHT / 2, 0);
    scene.add(eastWall);

    // Wall neon trim strips (upper cyan & lower magenta)
    const cyanTrimMat = new THREE.MeshBasicMaterial({ color: 0x00d9ff });
    const magentaTrimMat = new THREE.MeshBasicMaterial({ color: 0xff2a9d });

    const addWallTrim = (
      x: number,
      z: number,
      width: number,
      rotY: number,
    ): void => {
      const upper = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.06, 0.04),
        cyanTrimMat,
      );
      upper.position.set(x, 3.65, z);
      upper.rotation.y = rotY;
      scene.add(upper);

      const lower = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.05, 0.04),
        magentaTrimMat,
      );
      lower.position.set(x, 1.05, z);
      lower.rotation.y = rotY;
      scene.add(lower);
    };

    addWallTrim(0, -ROOM_DEPTH / 2 + 0.03, ROOM_WIDTH, 0);
    addWallTrim(0, ROOM_DEPTH / 2 - 0.03, ROOM_WIDTH, Math.PI);
    addWallTrim(-ROOM_WIDTH / 2 + 0.03, 0, ROOM_DEPTH, Math.PI / 2);
    addWallTrim(ROOM_WIDTH / 2 - 0.03, 0, ROOM_DEPTH, -Math.PI / 2);

    // Static wall colliders (4 perimeter walls enclosing 16m x 12m room)
    physics.addStaticBox(0, 2, -6.25, 8.5, 2, 0.25); // North
    physics.addStaticBox(0, 2, 6.25, 8.5, 2, 0.25); // South
    physics.addStaticBox(-8.25, 2, 0, 0.25, 2, 6.5); // West
    physics.addStaticBox(8.25, 2, 0, 0.25, 2, 6.5); // East
  }

  private static buildLighting(scene: THREE.Scene): void {
    // Ambient hemisphere light so low-poly geometry reads clearly
    const hemi = new THREE.HemisphereLight(0x99b3ff, 0x241938, 0.85);
    scene.add(hemi);

    // Front counter overhead key light
    const frontLight = new THREE.PointLight(0xdceeff, 9, 14, 1.4);
    frontLight.position.set(0, 3.3, -3.2);
    scene.add(frontLight);

    // Main arcade floor neon lights
    const snakeLight = new THREE.PointLight(0x00ff88, 7, 10, 1.5);
    snakeLight.position.set(-4.2, 3.0, -1.5);
    scene.add(snakeLight);

    const brickLight = new THREE.PointLight(0x00d9ff, 7, 10, 1.5);
    brickLight.position.set(-4.2, 3.0, 1.4);
    scene.add(brickLight);

    // Lucky Lounge warm red/gold alcove lights
    const loungeGold = new THREE.PointLight(0xffaa44, 10, 11, 1.4);
    loungeGold.position.set(5.2, 3.1, 2.8);
    scene.add(loungeGold);

    const loungeRed = new THREE.PointLight(0xff2244, 6, 9, 1.5);
    loungeRed.position.set(6.8, 2.6, 4.4);
    scene.add(loungeRed);
  }

  private static async populateArcade(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    assets: AssetRegistry,
    interactables: InteractableManager,
    quotaBoard: QuotaBoard,
  ): Promise<void> {
    // 1. Front Counter Zone (North, z ≈ -4.5)
    const frontCounter = await assets.instantiate('front_counter');
    frontCounter.position.set(0, 0, -4.3);
    scene.add(frontCounter);
    physics.addStaticBox(0, 0.55, -4.3, 2.9, 0.55, 0.52);

    const managerNpc = await assets.instantiate('manager_npc');
    managerNpc.position.set(0, 0, -5.2);
    scene.add(managerNpc);
    interactables.register('manager', managerNpc);

    const prizeTerminal = await assets.instantiate('prize_terminal');
    prizeTerminal.position.set(3.65, 0, -4.35);
    scene.add(prizeTerminal);
    physics.addStaticBox(3.65, 0.8, -4.35, 0.45, 0.8, 0.36);
    interactables.register('prize_counter', prizeTerminal);

    quotaBoard.mesh.position.set(0, 2.9, -5.88);
    scene.add(quotaBoard.mesh);

    // 2. Main Arcade Floor (Center/West)
    const snakeCabinet = await assets.instantiate('snake_cabinet');
    snakeCabinet.position.set(-5.0, 0, -1.6);
    snakeCabinet.rotation.y = Math.PI / 2;
    scene.add(snakeCabinet);
    physics.addStaticBox(-5.0, 1.0, -1.6, 0.5, 1.0, 0.52);
    interactables.register('snake', snakeCabinet);

    const brickCabinet = await assets.instantiate('brick_breaker_cabinet');
    brickCabinet.position.set(-5.0, 0, 1.2);
    brickCabinet.rotation.y = Math.PI / 2;
    scene.add(brickCabinet);
    physics.addStaticBox(-5.0, 1.0, 1.2, 0.5, 1.0, 0.52);
    interactables.register('brick_breaker', brickCabinet);

    // 4 decorative Out of Order cabinets along walls
    const oooPlacements: Array<{
      x: number;
      z: number;
      rotY: number;
      hx: number;
      hz: number;
    }> = [
      { x: -7.35, z: -4.2, rotY: Math.PI / 2, hx: 0.5, hz: 0.52 },
      { x: -7.35, z: 3.8, rotY: Math.PI / 2, hx: 0.5, hz: 0.52 },
      { x: -3.8, z: 5.35, rotY: Math.PI, hx: 0.52, hz: 0.5 },
      { x: -2.2, z: 5.35, rotY: Math.PI, hx: 0.52, hz: 0.5 },
    ];

    for (const p of oooPlacements) {
      const cab = await assets.instantiate('out_of_order_cabinet');
      cab.position.set(p.x, 0, p.z);
      cab.rotation.y = p.rotY;
      scene.add(cab);
      physics.addStaticBox(p.x, 1.0, p.z, p.hx, 1.0, p.hz);
    }

    // 3. Lucky Lounge (East/Back corner)
    const loungeRug = new THREE.Mesh(
      new THREE.PlaneGeometry(4.6, 5.0),
      new THREE.MeshStandardMaterial({
        color: 0x4a0e1a,
        roughness: 0.95,
      }),
    );
    loungeRug.rotation.x = -Math.PI / 2;
    loungeRug.position.set(5.5, 0.006, 3.0);
    scene.add(loungeRug);

    // Gold rug border trim
    const rugBorder = new THREE.Mesh(
      new THREE.PlaneGeometry(4.75, 5.15),
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.4,
        metalness: 0.6,
      }),
    );
    rugBorder.rotation.x = -Math.PI / 2;
    rugBorder.position.set(5.5, 0.003, 3.0);
    scene.add(rugBorder);

    // Glowing "LUCKY LOUNGE" sign on East wall
    const signTex = createLuckyLoungeSignTexture();
    const loungeSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.75, 0.1),
      [
        new THREE.MeshStandardMaterial({ color: 0x2b0b0e }),
        new THREE.MeshStandardMaterial({ color: 0x2b0b0e }),
        new THREE.MeshStandardMaterial({ color: 0x2b0b0e }),
        new THREE.MeshStandardMaterial({ color: 0x2b0b0e }),
        new THREE.MeshBasicMaterial({ map: signTex }),
        new THREE.MeshStandardMaterial({ color: 0x2b0b0e }),
      ],
    );
    loungeSign.position.set(7.88, 2.75, 2.8);
    loungeSign.rotation.y = -Math.PI / 2;
    scene.add(loungeSign);

    const blackjackTable = await assets.instantiate('blackjack_table');
    blackjackTable.position.set(5.4, 0, 2.8);
    blackjackTable.rotation.y = -Math.PI / 2;
    scene.add(blackjackTable);
    physics.addStaticBox(5.4, 0.5, 2.8, 0.68, 0.5, 1.22);
    interactables.register('blackjack', blackjackTable);
  }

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

  resetPlayerPosition(): void {
    this.physics.setPlayerPosition(SPAWN_POS.x, SPAWN_POS.y, SPAWN_POS.z);
    this.verticalVelocity = 0;
    this.grounded = true;
    this.yaw = 0;
    this.pitch = 0;
    this.camera.position.set(
      SPAWN_POS.x,
      SPAWN_POS.y + EYE_HEIGHT,
      SPAWN_POS.z,
    );
    this.applyCameraOrientation();
  }

  update(dt: number, state: GameState): InteractableHit | null {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);

    if (this.inputEnabled) {
      this.updateMovement(clampedDt);
    }

    updateCabinetScreens(clampedDt);
    this.quotaBoard.update(state);

    return this.interactables.update(this.camera, state, LOCAL_PLAYER_ID);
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

  private updateMovement(dt: number): void {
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
      const isSprinting =
        this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const speed = isSprinting ? SPRINT_SPEED : MOVE_SPEED;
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
