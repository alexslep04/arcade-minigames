import * as THREE from 'three';
import { box, label } from './casinoFixture';
import { keepLit } from './lighting';
import { STALL_EXTENSION_M, STALL_LOCAL } from './stallLayout';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EUROPEAN_WHEEL_ORDER, getRouletteColor } from '../sim/roulette';
import type { MachineId } from '../sim/types';

export type AssetId =
  | 'claw_machine'
  | 'security_guard_npc'
  | 'maintenance_worker_npc'
  | 'snake_cabinet'
  | 'brick_breaker_cabinet'
  | 'space_shooter_cabinet'
  | 'whack_a_mole_cabinet'
  | 'stack_attack_cabinet'
  | 'laser_dodge_cabinet'
  | 'pong_blitz_cabinet'
  | 'cabinet_asteroids'
  | 'cabinet_flappy_neon'
  | 'cabinet_pac_maze'
  | 'cabinet_crossy_lane'
  | 'cabinet_missile_command'
  | 'cabinet_reaction_rush'
  | 'cabinet_dino_runner'
  | 'cabinet_memory_matrix'
  | 'cabinet_target_gallery'
  | 'cabinet_rhythm_beat'
  | 'cabinet_pinball_blitz'
  | 'cabinet_air_hockey'
  | 'cabinet_centipede_zap'
  | 'cabinet_skee_roll'
  | 'cabinet_hoop_shot'
  | 'cabinet_neon_drift'
  | 'cabinet_wire_runner'
  | 'out_of_order_cabinet'
  | 'blackjack_table'
  | 'roulette_table'
  | 'slot_machine'
  | 'scratch_kiosk'
  | 'front_counter'
  | 'prize_terminal'
  | 'manager_npc'
  | 'customer_npc'
  | 'bathroom_stall'
  | 'bar_counter'
  | 'bartender_npc'
  | 'bar_stool'
  | 'vending_machine'
  | 'arcade_bench'
  | 'potted_plant'
  | 'trash_bin'
  | 'neon_pillar';

export const MACHINE_ASSET_ID: Record<MachineId, AssetId> = {
  snake: 'snake_cabinet',
  brick_breaker: 'brick_breaker_cabinet',
  space_shooter: 'space_shooter_cabinet',
  whack_a_mole: 'whack_a_mole_cabinet',
  stack_attack: 'stack_attack_cabinet',
  laser_dodge: 'laser_dodge_cabinet',
  pong_blitz: 'pong_blitz_cabinet',
  asteroids: 'cabinet_asteroids',
  flappy_neon: 'cabinet_flappy_neon',
  pac_maze: 'cabinet_pac_maze',
  crossy_lane: 'cabinet_crossy_lane',
  missile_command: 'cabinet_missile_command',
  reaction_rush: 'cabinet_reaction_rush',
  dino_runner: 'cabinet_dino_runner',
  memory_matrix: 'cabinet_memory_matrix',
  target_gallery: 'cabinet_target_gallery',
  rhythm_beat: 'cabinet_rhythm_beat',
  pinball_blitz: 'cabinet_pinball_blitz',
  air_hockey: 'cabinet_air_hockey',
  centipede_zap: 'cabinet_centipede_zap',
  skee_roll: 'cabinet_skee_roll',
  hoop_shot: 'cabinet_hoop_shot',
  neon_drift: 'cabinet_neon_drift',
  wire_runner: 'cabinet_wire_runner',
};

type ScreenUpdater = (dt: number) => void;

const activeScreenUpdaters = new Set<ScreenUpdater>();
const cabinetScreenUpdaters = new WeakMap<THREE.Object3D, ScreenUpdater>();
const activeLiveScreens = new Map<THREE.Mesh, THREE.CanvasTexture>();

function registerCabinetScreenUpdater(
  cabinet: THREE.Object3D,
  updater: ScreenUpdater,
): void {
  activeScreenUpdaters.add(updater);
  cabinetScreenUpdaters.set(cabinet, updater);
}

/**
 * Unregisters and stops the procedural attract-mode screen updater associated
 * with a specific cabinet object (used when replacing or removing cabinets).
 */
export function removeCabinetScreenUpdater(cabinet: THREE.Object3D): void {
  const updater = cabinetScreenUpdaters.get(cabinet);
  if (!updater) return;
  activeScreenUpdaters.delete(updater);
  cabinetScreenUpdaters.delete(cabinet);
}

/**
 * Advances all active procedural cabinet attract-mode screens.
 */
export function updateCabinetScreens(dt: number): void {
  for (const update of activeScreenUpdaters) {
    update(dt);
  }
}

/**
 * Removes all registered cabinet screen updaters (used during world disposal).
 */
export function clearCabinetScreenUpdaters(): void {
  activeScreenUpdaters.clear();
}

function findLiveScreenMesh(cabinet: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  cabinet.traverse((obj) => {
    if (!found && obj instanceof THREE.Mesh && obj.userData?.isLiveScreen) {
      found = obj;
    }
  });
  return found;
}

function getScreenMaterial(
  mesh: THREE.Mesh,
): THREE.MeshBasicMaterial | THREE.MeshStandardMaterial | null {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (
    mat instanceof THREE.MeshBasicMaterial ||
    mat instanceof THREE.MeshStandardMaterial
  ) {
    return mat;
  }
  return null;
}

/** The one OUT OF ORDER card every broken and decorative cabinet screen shows. */
let outOfOrderTexture: THREE.CanvasTexture | null = null;

function getOutOfOrderTexture(): THREE.CanvasTexture {
  outOfOrderTexture ??= createOutOfOrderTexture();
  return outOfOrderTexture;
}

/** True for the shared OUT OF ORDER card, which only `disposeOutOfOrderTexture` frees. */
export function isOutOfOrderTexture(texture: THREE.Texture): boolean {
  return texture === outOfOrderTexture;
}

/** Frees the shared OUT OF ORDER card (world disposal); the next use draws a fresh one. */
export function disposeOutOfOrderTexture(): void {
  outOfOrderTexture?.dispose();
  outOfOrderTexture = null;
}

/** What a screen shows when no live game is bound to it. */
function restingScreenTexture(screenMesh: THREE.Mesh): THREE.Texture | null {
  if (screenMesh.userData.outOfOrder) return getOutOfOrderTexture();
  return (screenMesh.userData.attractTexture as THREE.Texture | undefined) ?? null;
}

/**
 * Puts a cabinet out of order: its screen shows only the shared static card and
 * its attract animation stops. Turned off, the attract screen and animation return.
 */
export function setCabinetScreenOutOfOrder(
  cabinet: THREE.Object3D,
  outOfOrder: boolean,
): void {
  const screenMesh = findLiveScreenMesh(cabinet);
  if (!screenMesh) return;
  const mat = getScreenMaterial(screenMesh);
  if (!mat) return;

  if (outOfOrder) {
    cabinet.userData.outOfOrder = true;
    screenMesh.userData.outOfOrder = true;
  } else {
    delete cabinet.userData.outOfOrder;
    delete screenMesh.userData.outOfOrder;
  }

  const updater = cabinetScreenUpdaters.get(cabinet);
  if (updater) {
    if (outOfOrder) activeScreenUpdaters.delete(updater);
    else activeScreenUpdaters.add(updater);
  }

  // A bound live game keeps the screen; unbinding shows the resting texture.
  if (activeLiveScreens.has(screenMesh)) return;
  const resting = restingScreenTexture(screenMesh);
  if (mat.map !== resting) {
    // The shader only changes with whether there is a picture: an outage swaps all 48 at once.
    if (!mat.map !== !resting) mat.needsUpdate = true;
    mat.map = resting;
  }
}

/**
 * Binds a live `<canvas>` to a 3D arcade cabinet or slot machine screen mesh.
 * Passing `null` disposes the temporary live `THREE.CanvasTexture` and restores
 * the cabinet's resting texture: its attract screen, or the OUT OF ORDER card.
 */
export function bindLiveScreenTexture(
  cabinet: THREE.Object3D,
  liveCanvas: HTMLCanvasElement | null,
): void {
  const screenMesh = findLiveScreenMesh(cabinet);
  if (!screenMesh) return;

  const mat = getScreenMaterial(screenMesh);
  if (!mat) return;

  // Always clean up any previous live CanvasTexture bound to this mesh
  const existingLiveTex = activeLiveScreens.get(screenMesh);
  if (existingLiveTex) {
    activeLiveScreens.delete(screenMesh);
    mat.map = restingScreenTexture(screenMesh);
    mat.needsUpdate = true;
    existingLiveTex.dispose();
  }

  if (liveCanvas === null) {
    const resting = restingScreenTexture(screenMesh);
    if (mat.map !== resting) {
      mat.map = resting;
      mat.needsUpdate = true;
    }
    return;
  }

  const liveTex = new THREE.CanvasTexture(liveCanvas);
  liveTex.colorSpace = THREE.SRGBColorSpace;
  liveTex.minFilter = THREE.LinearFilter;
  liveTex.magFilter = THREE.LinearFilter;
  liveTex.generateMipmaps = false;
  liveTex.needsUpdate = true;

  mat.map = liveTex;
  mat.needsUpdate = true;
  activeLiveScreens.set(screenMesh, liveTex);
}

/**
 * Marks all currently bound live cabinet `CanvasTexture`s as needing GPU upload.
 */
export function updateLiveScreenTextures(): void {
  for (const liveTex of activeLiveScreens.values()) {
    liveTex.needsUpdate = true;
  }
}

/**
 * Disposes all live cabinet `CanvasTexture`s and restores the resting textures.
 */
export function clearLiveScreenTextures(): void {
  for (const [screenMesh, liveTex] of activeLiveScreens.entries()) {
    const mat = getScreenMaterial(screenMesh);
    if (mat) {
      mat.map = restingScreenTexture(screenMesh);
      mat.needsUpdate = true;
    }
    liveTex.dispose();
  }
  activeLiveScreens.clear();
}

// ============================================================================
// Procedural Attract-Mode Screen Textures (7 Arcade Games + Slots + OOO)
// ============================================================================

/**
 * The 2D context for a screen that redraws all the time. The canvas stays in main
 * memory: uploading about 25 GPU-backed canvases in one frame stalls the GPU ~36 ms.
 */
function getScreenContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

function createSnakeScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const cols = 16;
  const rows = 10;
  const snake: Array<{ x: number; y: number }> = [
    { x: 6, y: 5 },
    { x: 5, y: 5 },
    { x: 4, y: 5 },
    { x: 3, y: 5 },
    { x: 2, y: 5 },
  ];
  let food = { x: 11, y: 4 };
  let dir = { x: 1, y: 0 };
  let stepAccum = 0;
  let elapsed = 0;

  const draw = (): void => {
    ctx.fillStyle = '#07130c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#00ff88';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SNAKE', canvas.width / 2, 22);

    const padX = 16;
    const padY = 30;
    const cellW = (canvas.width - padX * 2) / cols;
    const cellH = (canvas.height - padY - 26) / rows;

    ctx.strokeStyle = 'rgba(0, 255, 136, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= cols; x++) {
      ctx.beginPath();
      ctx.moveTo(padX + x * cellW, padY);
      ctx.lineTo(padX + x * cellW, padY + rows * cellH);
      ctx.stroke();
    }
    for (let y = 0; y <= rows; y++) {
      ctx.beginPath();
      ctx.moveTo(padX, padY + y * cellH);
      ctx.lineTo(padX + cols * cellW, padY + y * cellH);
      ctx.stroke();
    }

    ctx.fillStyle = '#ff4466';
    ctx.fillRect(
      padX + food.x * cellW + 2,
      padY + food.y * cellH + 2,
      cellW - 4,
      cellH - 4,
    );

    snake.forEach((seg, idx) => {
      ctx.fillStyle = idx === 0 ? '#88ffbb' : '#00dd66';
      ctx.fillRect(
        padX + seg.x * cellW + 1.5,
        padY + seg.y * cellH + 1.5,
        cellW - 3,
        cellH - 3,
      );
    });

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#b8ffd8';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }

    texture.needsUpdate = true;
  };

  draw();

  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    stepAccum += dt;
    if (stepAccum < 0.14) return;
    stepAccum -= 0.14;

    const head = snake[0];
    if (head.x < food.x && dir.x !== -1) dir = { x: 1, y: 0 };
    else if (head.x > food.x && dir.x !== 1) dir = { x: -1, y: 0 };
    else if (head.y < food.y && dir.y !== -1) dir = { x: 0, y: 1 };
    else if (head.y > food.y && dir.y !== 1) dir = { x: 0, y: -1 };

    const next = {
      x: (head.x + dir.x + cols) % cols,
      y: (head.y + dir.y + rows) % rows,
    };
    snake.unshift(next);

    if (next.x === food.x && next.y === food.y) {
      food = {
        x: (food.x * 7 + 5) % cols,
        y: (food.y * 5 + 3) % rows,
      };
      if (snake.length > 9) snake.pop();
    } else {
      snake.pop();
    }

    draw();
  };

  return { texture, updater };
}

function createBrickBreakerScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const rowColors = ['#ff2a9d', '#ff6b4a', '#ffd166', '#00e5ff'];
  const bricks: boolean[][] = Array.from({ length: 4 }, () =>
    Array.from({ length: 8 }, () => true),
  );

  let ballX = 128;
  let ballY = 120;
  let vx = 85;
  let vy = -95;
  let paddleX = 128;
  let elapsed = 0;
  let renderAccum = 0;

  const resetBricks = (): void => {
    for (let r = 0; r < bricks.length; r++) {
      for (let c = 0; c < bricks[r].length; c++) {
        bricks[r][c] = true;
      }
    }
  };

  const draw = (): void => {
    ctx.fillStyle = '#0d081c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#00e5ff';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('BRICK BREAKER', canvas.width / 2, 20);

    const padX = 16;
    const startY = 30;
    const brickW = (canvas.width - padX * 2 - 7 * 4) / 8;
    const brickH = 12;

    for (let r = 0; r < 4; r++) {
      ctx.fillStyle = rowColors[r];
      for (let c = 0; c < 8; c++) {
        if (!bricks[r][c]) continue;
        ctx.fillRect(
          padX + c * (brickW + 4),
          startY + r * (brickH + 4),
          brickW,
          brickH,
        );
      }
    }

    ctx.fillStyle = '#ff2a9d';
    ctx.fillRect(paddleX - 24, 154, 48, 8);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ballX, ballY, 4.5, 0, Math.PI * 2);
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#99f3ff';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }

    texture.needsUpdate = true;
  };

  draw();

  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    ballX += vx * dt;
    ballY += vy * dt;

    if (ballX < 14) {
      ballX = 14;
      vx = Math.abs(vx);
    } else if (ballX > canvas.width - 14) {
      ballX = canvas.width - 14;
      vx = -Math.abs(vx);
    }

    if (ballY < 28) {
      ballY = 28;
      vy = Math.abs(vy);
    } else if (ballY > 148) {
      ballY = 148;
      vy = -Math.abs(vy);
    }

    paddleX += (ballX - paddleX) * Math.min(1, dt * 8);
    paddleX = Math.max(36, Math.min(canvas.width - 36, paddleX));

    const padX = 16;
    const startY = 30;
    const brickW = (canvas.width - padX * 2 - 7 * 4) / 8;
    const brickH = 12;
    let remaining = 0;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 8; c++) {
        if (!bricks[r][c]) continue;
        remaining++;
        const bx = padX + c * (brickW + 4);
        const by = startY + r * (brickH + 4);
        if (
          ballX >= bx &&
          ballX <= bx + brickW &&
          ballY >= by &&
          ballY <= by + brickH
        ) {
          bricks[r][c] = false;
          vy = -vy;
          remaining--;
        }
      }
    }
    if (remaining <= 4) resetBricks();

    renderAccum += dt;
    if (renderAccum >= 1 / 24) {
      renderAccum = 0;
      draw();
    }
  };

  return { texture, updater };
}

function createSpaceShooterScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;
  const stars = Array.from({ length: 24 }, (_, i) => ({
    x: (i * 53 + 17) % 256,
    y: (i * 37 + 11) % 192,
    speed: 18 + (i % 3) * 14,
  }));

  const draw = (): void => {
    ctx.fillStyle = '#090418';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Scrolling starfield
    ctx.fillStyle = 'rgba(210, 190, 255, 0.55)';
    for (const s of stars) {
      const sy = (s.y + elapsed * s.speed) % canvas.height;
      ctx.fillRect(s.x, sy, 2, 2);
    }

    ctx.fillStyle = '#c77dff';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SPACE SHOOTER', canvas.width / 2, 20);

    // Alien wave
    const sway = Math.sin(elapsed * 2.4) * 18;
    const colors = ['#ff4da6', '#c77dff', '#00f5d4'];
    for (let r = 0; r < 3; r++) {
      ctx.fillStyle = colors[r];
      for (let c = 0; c < 6; c++) {
        const ax = 44 + c * 32 + sway;
        const ay = 38 + r * 24;
        ctx.fillRect(ax - 7, ay - 5, 14, 10);
        ctx.fillRect(ax - 10, ay, 20, 4);
      }
    }

    // Player ship + laser bolt
    const shipX = 128 + Math.sin(elapsed * 1.9) * 68;
    const laserY = 148 - ((elapsed * 170) % 112);

    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(shipX - 2, laserY, 4, 14);

    ctx.fillStyle = '#e0aaff';
    ctx.beginPath();
    ctx.moveTo(shipX, 144);
    ctx.lineTo(shipX - 14, 162);
    ctx.lineTo(shipX + 14, 162);
    ctx.closePath();
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#d8b4ff';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }

    texture.needsUpdate = true;
  };

  draw();

  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };

  return { texture, updater };
}

function createWhackAMoleScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let stepAccum = 0;
  let activeMole = 4;
  let activeBomb = 1;

  const draw = (): void => {
    ctx.fillStyle = '#181006';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#ffb703';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('WHACK-A-MOLE', canvas.width / 2, 20);

    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const idx = r * 3 + c;
        const cx = 58 + c * 70;
        const cy = 54 + r * 42;

        // Burrow hole
        ctx.fillStyle = '#2d1c0c';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 8, 22, 9, 0, 0, Math.PI * 2);
        ctx.fill();

        if (idx === activeMole) {
          // Cute mole
          ctx.fillStyle = '#d97706';
          ctx.beginPath();
          ctx.arc(cx, cy, 13, Math.PI, 0);
          ctx.lineTo(cx + 13, cy + 8);
          ctx.lineTo(cx - 13, cy + 8);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#fff3c4';
          ctx.fillRect(cx - 5, cy - 3, 3, 3);
          ctx.fillRect(cx + 2, cy - 3, 3, 3);
        } else if (idx === activeBomb) {
          ctx.fillStyle = '#ff3b3b';
          ctx.beginPath();
          ctx.arc(cx, cy + 1, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffe66d';
          ctx.fillRect(cx - 2, cy - 12, 4, 5);
        }
      }
    }

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#ffe66d';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }

    texture.needsUpdate = true;
  };

  draw();

  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    stepAccum += dt;
    if (stepAccum < 0.45) return;
    stepAccum -= 0.45;
    activeMole = (activeMole * 5 + 2) % 9;
    activeBomb = (activeMole + 3) % 9;
    draw();
  };

  return { texture, updater };
}

function createStackAttackScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;
  const layerColors = ['#ff4da6', '#ff70b8', '#ff99cc', '#ffb3d9', '#ffd6eb'];

  const draw = (): void => {
    ctx.fillStyle = '#190816';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#ff66b8';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('STACK ATTACK', canvas.width / 2, 20);

    // Stacked base floors
    const baseW = 112;
    for (let i = 0; i < 5; i++) {
      const w = baseW - i * 8;
      const y = 152 - i * 18;
      ctx.fillStyle = layerColors[i % layerColors.length];
      ctx.fillRect(canvas.width / 2 - w / 2, y, w, 14);
    }

    // Active sweeping block on top
    const sweepX = canvas.width / 2 + Math.sin(elapsed * 3.4) * 62;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sweepX - 34, 62, 68, 14);
    ctx.strokeStyle = '#ff4da6';
    ctx.lineWidth = 2;
    ctx.strokeRect(sweepX - 34, 62, 68, 14);

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#ffb3d9';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }

    texture.needsUpdate = true;
  };

  draw();

  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 24) {
      renderAccum = 0;
      draw();
    }
  };

  return { texture, updater };
}

function createLaserDodgeScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#18060a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#ff3b5c';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('LASER DODGE', canvas.width / 2, 20);

    // Arena box
    ctx.strokeStyle = 'rgba(255, 59, 92, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 28, 216, 138);

    // Sweeping laser beams
    const laserX = 34 + ((elapsed * 95) % 188);
    const laserY = 40 + ((elapsed * 65 + 48) % 114);

    ctx.fillStyle = 'rgba(255, 46, 76, 0.85)';
    ctx.fillRect(laserX - 3, 30, 6, 134);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(laserX - 1, 30, 2, 134);

    ctx.fillStyle = 'rgba(255, 159, 28, 0.65)';
    ctx.fillRect(22, laserY - 2, 212, 4);

    // Bonus orb
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(182, 74, 6, 0, Math.PI * 2);
    ctx.fill();

    // Dodging player dot
    const px = 128 + Math.cos(elapsed * 2.5) * 56;
    const py = 98 + Math.sin(elapsed * 3.1) * 34;
    ctx.fillStyle = '#00f5d4';
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#ff9aa8';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }

    texture.needsUpdate = true;
  };

  draw();

  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 24) {
      renderAccum = 0;
      draw();
    }
  };

  return { texture, updater };
}

function createPongBlitzScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;
  let bx = 128;
  let by = 96;
  let vx = 135;
  let vy = 84;
  let leftY = 96;
  let rightY = 96;

  const draw = (): void => {
    ctx.fillStyle = '#05171a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#00f5d4';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PONG BLITZ', canvas.width / 2, 20);

    // Center dashed net
    ctx.fillStyle = 'rgba(0, 245, 212, 0.3)';
    for (let y = 32; y < 164; y += 14) {
      ctx.fillRect(canvas.width / 2 - 1, y, 2, 8);
    }

    // Paddles
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(22, leftY - 18, 7, 36);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(canvas.width - 29, rightY - 18, 7, 36);

    // Ball
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(bx, by, 5, 0, Math.PI * 2);
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#8ef9e9';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }

    texture.needsUpdate = true;
  };

  draw();

  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    bx += vx * dt;
    by += vy * dt;

    if (by < 34) {
      by = 34;
      vy = Math.abs(vy);
    } else if (by > 162) {
      by = 162;
      vy = -Math.abs(vy);
    }

    if (bx < 34) {
      bx = 34;
      vx = Math.abs(vx);
    } else if (bx > canvas.width - 34) {
      bx = canvas.width - 34;
      vx = -Math.abs(vx);
    }

    leftY += (by - leftY) * Math.min(1, dt * 7);
    rightY += (by - rightY) * Math.min(1, dt * 7);
    leftY = Math.max(48, Math.min(148, leftY));
    rightY = Math.max(48, Math.min(148, rightY));

    renderAccum += dt;
    if (renderAccum >= 1 / 24) {
      renderAccum = 0;
      draw();
    }
  };

  return { texture, updater };
}

function createAsteroidsScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#060914';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ASTEROIDS', canvas.width / 2, 20);

    // Drifting vector rocks
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const rx = ((48 + i * 56 + elapsed * (22 + i * 6)) % 220) + 18;
      const ry = ((54 + i * 34 + elapsed * (14 + i * 5)) % 108) + 34;
      ctx.beginPath();
      ctx.arc(rx, ry, 14 - (i % 2) * 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotating vector ship + laser
    const angle = elapsed * 1.4;
    const cx = 128;
    const cy = 104;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(-10, 10);
    ctx.lineTo(10, 10);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    const shotDist = 18 + ((elapsed * 110) % 64);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(
      cx + Math.sin(angle) * shotDist - 2,
      cy - Math.cos(angle) * shotDist - 2,
      4,
      4,
    );

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#bae6fd';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createFlappyNeonScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#09061a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#f472b6';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('FLAPPY NEON', canvas.width / 2, 20);

    // Scrolling neon pipes
    for (let i = 0; i < 3; i++) {
      const px = 260 - (((elapsed * 70 + i * 92) % 290));
      const gapY = 74 + ((i * 29) % 44);
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(px, 28, 22, gapY - 28);
      ctx.fillRect(px, gapY + 46, 22, 164 - (gapY + 46));
    }

    // Flapping neon bird
    const birdY = 96 + Math.sin(elapsed * 5.2) * 20;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(72, birdY, 8, 0, Math.PI * 2);
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#fbcfe8';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createPacMazeScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#04081e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PAC-MAZE', canvas.width / 2, 20);

    // Neon blue maze walls
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 30, 220, 134);
    ctx.strokeRect(52, 54, 56, 32);
    ctx.strokeRect(148, 54, 56, 32);
    ctx.strokeRect(86, 114, 84, 24);

    // Pellets along center corridor
    ctx.fillStyle = '#fef08a';
    for (let x = 34; x <= 222; x += 18) {
      ctx.fillRect(x, 99, 4, 4);
    }

    // Chomp runner + chasing ghost
    const pacX = 34 + ((elapsed * 64) % 188);
    const mouth = 0.25 + Math.abs(Math.sin(elapsed * 12)) * 0.35;
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(pacX, 101);
    ctx.arc(pacX, 101, 10, mouth, Math.PI * 2 - mouth);
    ctx.closePath();
    ctx.fill();

    const ghostX = 34 + (((elapsed * 64 + 150) % 188));
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.arc(ghostX, 101, 9, Math.PI, 0);
    ctx.lineTo(ghostX + 9, 110);
    ctx.lineTo(ghostX - 9, 110);
    ctx.closePath();
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createCrossyLaneScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#0f1f14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CROSSY LANE', canvas.width / 2, 20);

    // Highway lanes
    for (let lane = 0; lane < 4; lane++) {
      const y = 38 + lane * 30;
      ctx.fillStyle = lane % 2 === 0 ? '#1f2937' : '#111827';
      ctx.fillRect(16, y, 224, 24);
      const carX = 16 + (((elapsed * (55 + lane * 18) + lane * 60) % 200));
      ctx.fillStyle = lane % 2 === 0 ? '#fb923c' : '#38bdf8';
      ctx.fillRect(carX, y + 5, 28, 14);
    }

    // Hopping character
    const hopY = 156 - (((Math.floor(elapsed * 2.5) % 5)) * 28);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(122, hopY, 12, 12);

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#bbf7d0';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createMissileCommandScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#12080a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#fb7185';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MISSILE COMMAND', canvas.width / 2, 20);

    // City skyline at bottom
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(24 + i * 38, 152, 24, 14);
    }

    // Incoming missile trails
    const prog = (elapsed * 0.55) % 1;
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const sx = 42 + i * 86;
      const ex = 62 + i * 64;
      ctx.beginPath();
      ctx.moveTo(sx, 28);
      ctx.lineTo(sx + (ex - sx) * prog, 28 + 120 * prog);
      ctx.stroke();
    }

    // Intercept blast ring
    const blastR = 6 + ((elapsed * 32) % 24);
    ctx.strokeStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(128, 92, blastR, 0, Math.PI * 2);
    ctx.stroke();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#fda4af';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createReactionRushScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let stepAccum = 0;
  let activePad = 0;

  const draw = (): void => {
    ctx.fillStyle = '#141206';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('REACTION RUSH', canvas.width / 2, 20);

    const padColors = ['#ef4444', '#22c55e', '#3b82f6', '#eab308'];
    for (let i = 0; i < 4; i++) {
      const px = 34 + (i % 2) * 102;
      const py = 42 + Math.floor(i / 2) * 58;
      ctx.fillStyle = i === activePad ? padColors[i] : '#27272a';
      ctx.fillRect(px, py, 86, 46);
      ctx.strokeStyle = padColors[i];
      ctx.lineWidth = 2;
      ctx.strokeRect(px, py, 86, 46);
    }

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    stepAccum += dt;
    if (stepAccum < 0.35) return;
    stepAccum -= 0.35;
    activePad = (activePad + 1) % 4;
    draw();
  };
  return { texture, updater };
}

function createDinoRunnerScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#121811';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#a3e635';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('DINO RUNNER', canvas.width / 2, 20);

    // Ground line
    ctx.fillStyle = '#65a30d';
    ctx.fillRect(16, 146, 224, 3);

    // Scrolling cactus
    const cactusX = 240 - ((elapsed * 105) % 240);
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(cactusX, 118, 12, 28);

    // Jumping dino
    const jumpArc = Math.max(0, Math.sin(elapsed * 3.8)) * 42;
    ctx.fillStyle = '#bef264';
    ctx.fillRect(48, 116 - jumpArc, 20, 30);

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#d9f99d';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createMemoryMatrixScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let stepAccum = 0;
  let phase = 0;

  const draw = (): void => {
    ctx.fillStyle = '#0e0b22';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#a78bfa';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MEMORY MATRIX', canvas.width / 2, 20);

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const idx = r * 4 + c;
        const lit = (idx + phase) % 5 === 0;
        ctx.fillStyle = lit ? '#c084fc' : '#1e1b4b';
        ctx.fillRect(62 + c * 34, 34 + r * 31, 28, 25);
        ctx.strokeStyle = '#6366f1';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(62 + c * 34, 34 + r * 31, 28, 25);
      }
    }

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#ddd6fe';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    stepAccum += dt;
    if (stepAccum < 0.45) return;
    stepAccum -= 0.45;
    phase = (phase + 1) % 5;
    draw();
  };
  return { texture, updater };
}

function createTargetGalleryScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#180d08';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#fb923c';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('TARGET GALLERY', canvas.width / 2, 20);

    // Moving bullseye targets
    for (let i = 0; i < 3; i++) {
      const tx = 44 + (((elapsed * (45 + i * 16) + i * 74) % 168));
      const ty = 52 + i * 38;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(tx, ty, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(tx, ty, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(tx, ty, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sweeping crosshair
    const cx = 128 + Math.sin(elapsed * 2.2) * 56;
    const cy = 96 + Math.cos(elapsed * 1.7) * 32;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.stroke();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#fed7aa';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createRhythmBeatScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#15061c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#e879f9';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('RHYTHM BEAT', canvas.width / 2, 20);

    // 4 note highway lanes + hit bar
    const laneColors = ['#22d3ee', '#f472b6', '#a78bfa', '#facc15'];
    for (let i = 0; i < 4; i++) {
      const lx = 44 + i * 44;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(lx, 30, 34, 132);

      const noteY = 30 + (((elapsed * 96 + i * 33) % 120));
      ctx.fillStyle = laneColors[i];
      ctx.fillRect(lx + 4, noteY, 26, 12);
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(40, 148, 176, 4);

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#f5d0fe';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createPinballBlitzScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#140618';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#ff2d95';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NEON PINBALL', canvas.width / 2, 20);

    // Table outline
    ctx.strokeStyle = '#ff2d95';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 28, canvas.width - 48, 138);

    // 3 glowing bumpers
    const bumpers = [
      { x: 96, y: 74, c: '#ff2d95' },
      { x: 160, y: 74, c: '#00f5d4' },
      { x: 128, y: 106, c: '#facc15' },
    ];
    for (let i = 0; i < bumpers.length; i++) {
      const b = bumpers[i];
      const pulse = Math.sin(elapsed * 6 + i * 2) > 0.5 ? 2 : 0;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 12 + pulse, 0, Math.PI * 2);
      ctx.fillStyle = b.c;
      ctx.fill();
    }

    // Animated flippers
    const flip = Math.sin(elapsed * 5) > 0.3 ? -0.35 : 0.3;
    ctx.strokeStyle = '#ff2d95';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(74, 146);
    ctx.lineTo(74 + Math.cos(flip) * 34, 146 + Math.sin(flip) * 34);
    ctx.moveTo(182, 146);
    ctx.lineTo(182 - Math.cos(flip) * 34, 146 + Math.sin(flip) * 34);
    ctx.stroke();

    // Bouncing silver ball
    const bx = 128 + Math.sin(elapsed * 3.8) * 54;
    const by = 92 + Math.cos(elapsed * 5.2) * 34;
    ctx.beginPath();
    ctx.arc(bx, by, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#fbcfe8';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createAirHockeyScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#061520';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#06b6d4';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('AIR HOCKEY', canvas.width / 2, 20);

    // Rink outline & center line
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 2;
    ctx.strokeRect(26, 28, canvas.width - 52, 138);
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.45)';
    ctx.beginPath();
    ctx.moveTo(26, 97);
    ctx.lineTo(canvas.width - 26, 97);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(canvas.width / 2, 97, 20, 0, Math.PI * 2);
    ctx.stroke();

    // AI mallet & Player mallet
    const aiX = 128 + Math.sin(elapsed * 3.1) * 44;
    const plX = 128 + Math.cos(elapsed * 2.7) * 44;
    ctx.beginPath();
    ctx.arc(aiX, 52, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(plX, 142, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#06b6d4';
    ctx.fill();

    // Puck
    const px = 128 + Math.sin(elapsed * 4.9) * 62;
    const py = 97 + Math.sin(elapsed * 6.3) * 42;
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#a5f3fc';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createCentipedeZapScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#091408';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#84cc16';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CENTIPEDE ZAP', canvas.width / 2, 20);

    // Neon mushrooms
    const mush = [
      { x: 58, y: 66 },
      { x: 186, y: 78 },
      { x: 108, y: 112 },
      { x: 164, y: 124 },
      { x: 76, y: 132 },
    ];
    for (const m of mush) {
      ctx.fillStyle = '#c026d3';
      ctx.beginPath();
      ctx.arc(m.x, m.y, 7, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#a3e635';
      ctx.fillRect(m.x - 2, m.y, 4, 5);
    }

    // Winding centipede segments
    for (let i = 0; i < 8; i++) {
      const t = elapsed * 2.8 - i * 0.22;
      const sx = 128 + Math.sin(t * 1.9) * 74;
      const sy = 44 + ((t * 18) % 92);
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? '#bef264' : '#84cc16';
      ctx.fill();
    }

    // Blaster + bolt
    const px = 128 + Math.sin(elapsed * 2.4) * 56;
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(px - 6, 152, 12, 8);
    const boltY = 148 - ((elapsed * 160) % 108);
    ctx.fillRect(px - 1.5, boltY, 3, 10);

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#d9f99d';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createSkeeRollScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#1f1408';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SKEE-ROLL', canvas.width / 2, 20);

    // Lane
    ctx.fillStyle = '#4a2a10';
    ctx.fillRect(98, 108, 60, 62);

    // Rings, widest first, and the two pockets
    const rings = [
      { radius: 40, color: '#7c2d12' },
      { radius: 29, color: '#c2410c' },
      { radius: 19, color: '#f59e0b' },
      { radius: 9, color: '#fde047' },
    ];
    for (const ring of rings) {
      ctx.beginPath();
      ctx.arc(128, 72, ring.radius, 0, Math.PI * 2);
      ctx.fillStyle = ring.color;
      ctx.fill();
    }
    ctx.fillStyle = '#22d3ee';
    for (const x of [80, 176]) {
      ctx.beginPath();
      ctx.arc(x, 42, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ball rolling up the lane into the centre ring, then resting a moment
    const progress = Math.min(1, (elapsed % 1.8) / 1.2);
    ctx.beginPath();
    ctx.arc(128, 162 - 90 * progress, 8 - 3 * progress, 0, Math.PI * 2);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#a5f3fc';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createHoopShotScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#2a1306';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#fb923c';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HOOP SHOT', canvas.width / 2, 20);

    // Floor and backboard
    ctx.fillStyle = '#7c3f17';
    ctx.fillRect(0, 160, canvas.width, 4);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(218, 56, 5, 46);

    // Ball arcing from the left into the hoop, then dropping through the net
    const cycle = elapsed % 1.8;
    const progress = Math.min(1, cycle / 1.1);
    const drop = Math.max(0, cycle - 1.1) * 100;
    if (drop < 60) {
      ctx.beginPath();
      ctx.arc(
        36 + 160 * progress,
        140 - 50 * progress - 200 * progress * (1 - progress) + drop,
        8,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = '#fb923c';
      ctx.fill();
    }

    // Net and rim, in front of the ball
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const across of [-1, -0.5, 0, 0.5, 1]) {
      ctx.moveTo(196 + 16 * across, 90);
      ctx.lineTo(196 + 9 * across, 114);
    }
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(180, 88, 38, 4);

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#fed7aa';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createNeonDriftScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  // The game's circuit, squeezed to fit between the title and the coin line
  const circuit = [
    [58, 46], [198, 46], [213, 82], [158, 103], [213, 129], [198, 154], [58, 154], [43, 100],
  ] as const;
  const lapSeconds = 5;
  const legs = circuit.map(([x, y], i) => {
    const [nextX, nextY] = circuit[(i + 1) % circuit.length];
    return { x, y, dx: nextX - x, dy: nextY - y, length: Math.hypot(nextX - x, nextY - y) };
  });
  const lapLength = legs.reduce((sum, leg) => sum + leg.length, 0);

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#1a0b24';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#e879f9';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NEON DRIFT', canvas.width / 2, 20);

    // Glowing kerb, then the road over it
    ctx.lineJoin = 'round';
    for (const [width, color] of [[26, '#22d3ee'], [22, '#3b1d4f']] as const) {
      ctx.beginPath();
      circuit.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }

    // Car looping the track
    let along = ((elapsed % lapSeconds) / lapSeconds) * lapLength;
    let legIndex = 0;
    while (legIndex < legs.length - 1 && along > legs[legIndex].length) {
      along -= legs[legIndex].length;
      legIndex += 1;
    }
    const leg = legs[legIndex];
    ctx.save();
    ctx.translate(leg.x + (leg.dx * along) / leg.length, leg.y + (leg.dy * along) / leg.length);
    ctx.rotate(Math.atan2(leg.dy, leg.dx));
    ctx.fillStyle = '#e879f9';
    ctx.fillRect(-8, -4, 16, 8);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(1, -3, 4, 6);
    ctx.restore();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#a5f3fc';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 8);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createWireRunnerScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  // A zig-zag that repeats, so the scroll never ends
  const zigZag = [76, 124, 92, 136, 72, 112] as const;
  const spacing = 48;
  const halfWidth = 18;
  const sparkX = 72;
  const scrollSpeed = 60;
  const circuitY = (along: number): number => {
    const index = Math.floor(along / spacing);
    const from = zigZag[index % zigZag.length];
    const to = zigZag[(index + 1) % zigZag.length];
    return from + (to - from) * (along / spacing - index);
  };

  let elapsed = 0;
  let renderAccum = 0;

  const draw = (): void => {
    ctx.fillStyle = '#061a22';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('WIRE RUNNER', canvas.width / 2, 24);

    // Both walls, glowing: a wide faint stroke under a thin bright one
    const scroll = elapsed * scrollSpeed;
    const firstPoint = Math.floor(scroll / spacing);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let i = firstPoint; (i - 1) * spacing - scroll < canvas.width; i++) {
        const x = i * spacing - scroll;
        const y = zigZag[i % zigZag.length] + side * halfWidth;
        if (i === firstPoint) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#22d3ee';
    ctx.stroke();

    // Spark threading the circuit, with the trail it leaves
    ctx.fillStyle = '#facc15';
    for (let i = 0; i < 4; i++) {
      const back = i * 9;
      ctx.globalAlpha = 1 - i * 0.25;
      ctx.beginPath();
      ctx.arc(sparkX - back, circuitY(scroll + sparkX - back), 5 - i, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('INSERT COIN', canvas.width / 2, canvas.height - 12);
    }
    texture.needsUpdate = true;
  };

  draw();
  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    renderAccum += dt;
    if (renderAccum >= 1 / 20) {
      renderAccum = 0;
      draw();
    }
  };
  return { texture, updater };
}

function createSlotsScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = getScreenContext(canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const symbols = ['7', '★', '♦', '♣', '♥', '$'];
  const colors = ['#ff3b5c', '#ffd166', '#ff6b4a', '#00f5d4', '#ff4da6', '#00ff88'];
  let elapsed = 0;
  let stepAccum = 0;
  let offset = 0;

  const draw = (): void => {
    ctx.fillStyle = '#1d080c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 18px serif';
    ctx.textAlign = 'center';
    ctx.fillText('★ LUCKY 777 SLOTS ★', canvas.width / 2, 28);

    // 3 reel windows
    for (let i = 0; i < 3; i++) {
      const rx = 26 + i * 72;
      const ry = 46;
      ctx.fillStyle = '#fdf8e6';
      ctx.fillRect(rx, ry, 60, 96);
      ctx.strokeStyle = '#9c7822';
      ctx.lineWidth = 3;
      ctx.strokeRect(rx, ry, 60, 96);

      const symIdx = (offset + i * 2) % symbols.length;
      ctx.fillStyle = colors[symIdx];
      ctx.font = 'bold 46px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(symbols[symIdx], rx + 30, ry + 64);
    }

    // Payline bar
    ctx.strokeStyle = 'rgba(255, 59, 92, 0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(18, 94);
    ctx.lineTo(238, 94);
    ctx.stroke();

    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#ffe599';
      ctx.font = 'bold 13px monospace';
      ctx.fillText('PULL LEVER TO WIN CASH', canvas.width / 2, 172);
    }

    texture.needsUpdate = true;
  };

  draw();

  const updater: ScreenUpdater = (dt: number) => {
    elapsed += dt;
    stepAccum += dt;
    if (stepAccum < 0.55) return;
    stepAccum -= 0.55;
    offset = (offset + 1) % symbols.length;
    draw();
  };

  return { texture, updater };
}

function createOutOfOrderTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#120b0d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = 'rgba(255, 60, 60, 0.08)';
  for (let y = 0; y < canvas.height; y += 6) {
    ctx.fillRect(0, y, canvas.width, 2);
  }

  ctx.strokeStyle = '#ff3b3b';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 46, canvas.width - 36, 96);

  ctx.fillStyle = '#ff4444';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('OUT OF', canvas.width / 2, 86);
  ctx.fillText('ORDER', canvas.width / 2, 118);

  ctx.fillStyle = '#aa5555';
  ctx.font = '12px monospace';
  ctx.fillText('MAINTENANCE NOTIFIED', canvas.width / 2, 166);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createMarqueeTexture(
  title: string,
  bgColor: string,
  fgColor: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = fgColor;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

  ctx.fillStyle = fgColor;
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, canvas.width / 2, canvas.height / 2 + 1, canvas.width - 20);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createBlackjackFeltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f5c32';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = 'rgba(218, 178, 76, 0.72)';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

  ctx.fillStyle = 'rgba(235, 200, 100, 0.88)';
  ctx.font = 'bold 22px serif';
  ctx.textAlign = 'center';
  ctx.fillText('BLACKJACK PAYS 3 TO 2', canvas.width / 2, 74);

  ctx.font = 'bold 14px serif';
  ctx.fillStyle = 'rgba(235, 200, 100, 0.68)';
  ctx.fillText('DEALER STANDS ON ALL 17s', canvas.width / 2, 100);

  // 3 Seat betting circles
  const positions = [110, 256, 402];
  ctx.strokeStyle = '#e6c15a';
  ctx.lineWidth = 3;
  positions.forEach((x, idx) => {
    ctx.beginPath();
    ctx.arc(x, 184, 28, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(235, 200, 100, 0.8)';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`SEAT ${idx + 1}`, x, 228);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createRouletteFeltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  ctx.fillStyle = '#0d562e';
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 240);

  // Zero pocket on left
  ctx.fillStyle = '#128a46';
  ctx.fillRect(22, 24, 34, 126);
  ctx.strokeStyle = '#e6c15a';
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 24, 34, 126);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('0', 39, 87);

  // 12x3 number grid
  const cellW = 35;
  const cellH = 42;
  for (let col = 0; col < 12; col++) {
    for (let row = 0; row < 3; row++) {
      const num = col * 3 + (3 - row);
      const x = 58 + col * cellW;
      const y = 24 + row * cellH;
      ctx.fillStyle = getRouletteColor(num) === 'red' ? '#b01e2b' : '#16161c';
      ctx.fillRect(x, y, cellW, cellH);
      ctx.strokeStyle = '#d4af37';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, cellW, cellH);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(String(num), x + cellW / 2, y + cellH / 2);
    }
  }

  // Dozens row
  const dozenW = (12 * cellW) / 3;
  const dozenLabels = ['1st 12', '2nd 12', '3rd 12'];
  for (let i = 0; i < 3; i++) {
    const x = 58 + i * dozenW;
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 152, dozenW, 38);
    ctx.fillStyle = '#ffe599';
    ctx.font = 'bold 15px serif';
    ctx.fillText(dozenLabels[i], x + dozenW / 2, 171);
  }

  // Even-money row
  const outsideW = (12 * cellW) / 6;
  const outsideLabels = ['1-18', 'EVEN', 'RED', 'BLK', 'ODD', '19-36'];
  for (let i = 0; i < 6; i++) {
    const x = 58 + i * outsideW;
    if (i === 2) {
      ctx.fillStyle = '#a01b27';
      ctx.fillRect(x, 192, outsideW, 40);
    } else if (i === 3) {
      ctx.fillStyle = '#181820';
      ctx.fillRect(x, 192, outsideW, 40);
    }
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 192, outsideW, 40);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(outsideLabels[i], x + outsideW / 2, 212);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createRouletteWheelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const cx = 512;
  const cy = 512;
  const segments = EUROPEAN_WHEEL_ORDER.length;
  const slice = (Math.PI * 2) / segments;

  ctx.fillStyle = '#2d180c';
  ctx.fillRect(0, 0, 1024, 1024);

  // Outer wooden/brass ring
  ctx.beginPath();
  ctx.arc(cx, cy, 496, 0, Math.PI * 2);
  ctx.fillStyle = '#3d2010';
  ctx.fill();

  for (let i = 0; i < segments; i++) {
    const num = EUROPEAN_WHEEL_ORDER[i];
    const color = getRouletteColor(num);
    const a0 = i * slice;
    const a1 = (i + 1) * slice;
    const mid = (a0 + a1) / 2;

    // Outer number ring + inner pocket wedge
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 476, a0, a1);
    ctx.closePath();
    ctx.fillStyle =
      color === 'green' ? '#128a46' : color === 'red' ? '#b81d2c' : '#15161c';
    ctx.fill();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Printed pocket number near outer rim of wheel
    ctx.save();
    ctx.translate(cx + Math.cos(mid) * 412, cy + Math.sin(mid) * 412);
    ctx.rotate(mid + Math.PI / 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), 0, 0);
    ctx.restore();
  }

  // Pocket divider ring between numbers and inner ball pockets
  ctx.beginPath();
  ctx.arc(cx, cy, 360, 0, Math.PI * 2);
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 5;
  ctx.stroke();

  // Inner brass & wood center cone
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.fillStyle = '#4a2614';
  ctx.fill();
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 10;
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createPrizeTerminalScreenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0c1628';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 22px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PRIZE COUNTER', canvas.width / 2, 46);

  ctx.fillStyle = '#4de8ff';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('TEAM UPGRADES', canvas.width / 2, 76);

  ctx.fillStyle = '#d8f3ff';
  ctx.font = '13px monospace';
  ctx.fillText('REDEEM EXCESS TICKETS', canvas.width / 2, 114);
  ctx.fillText('PRE-SHIFT ONLY', canvas.width / 2, 138);

  ctx.fillStyle = '#00ffaa';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('[ PRESS E ]', canvas.width / 2, 170);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createPinstripeSuitTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#181a24';
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = 'rgba(210, 215, 235, 0.25)';
  for (let x = 4; x < 128; x += 12) {
    ctx.fillRect(x, 0, 2, 128);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

// ============================================================================
// Procedural 3D Prop Builders
// ============================================================================

function buildArcadeCabinet(options: {
  accentPrimary: number;
  accentSecondary: number;
  bodyColor: number;
  marqueeTitle: string;
  marqueeBg: string;
  marqueeFg: string;
  screenTexture: THREE.Texture;
  dimmed?: boolean;
  isLiveScreen?: boolean;
}): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: options.bodyColor,
    roughness: 0.65,
    metalness: 0.25,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: options.accentPrimary,
    emissive: options.accentPrimary,
    emissiveIntensity: options.dimmed ? 0.25 : 1.4,
    roughness: 0.3,
  });
  const trimMat2 = new THREE.MeshStandardMaterial({
    color: options.accentSecondary,
    emissive: options.accentSecondary,
    emissiveIntensity: options.dimmed ? 0.2 : 1.1,
    roughness: 0.3,
  });

  // Base pedestal
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.92, 0.86), bodyMat);
  base.position.set(0, 0.46, 0);
  group.add(base);

  // Coin door on front
  const coinDoor = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.48, 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x101218,
      metalness: 0.6,
      roughness: 0.4,
    }),
  );
  coinDoor.position.set(0, 0.44, 0.44);
  group.add(coinDoor);

  // Coin slot glow
  const coinSlot = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.08, 0.02),
    trimMat2,
  );
  coinSlot.position.set(0, 0.52, 0.465);
  group.add(coinSlot);

  // Control deck shelf jutting forward
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.14, 0.42), bodyMat);
  deck.position.set(0, 0.95, 0.3);
  deck.rotation.x = 0.12;
  group.add(deck);

  // Joystick + arcade buttons
  const stickBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8),
    new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.8 }),
  );
  stickBase.position.set(-0.22, 1.06, 0.34);
  group.add(stickBase);

  const stickBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.04, 10, 10),
    trimMat,
  );
  stickBall.position.set(-0.22, 1.12, 0.34);
  group.add(stickBall);

  for (let i = 0; i < 2; i++) {
    const btn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.03, 10),
      i === 0 ? trimMat : trimMat2,
    );
    btn.position.set(0.12 + i * 0.11, 1.03, 0.34);
    group.add(btn);
  }

  // Upper monitor housing
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.86, 0.72), bodyMat);
  upper.position.set(0, 1.35, -0.06);
  group.add(upper);

  // Screen bezel & animated/live display (positioned cleanly in front of upper front face z=0.30)
  const screenMat = new THREE.MeshBasicMaterial({ map: options.screenTexture });
  keepLit(screenMat);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.54), screenMat);
  screen.position.set(0, 1.34, 0.365);
  screen.rotation.x = -0.18;
  if (options.isLiveScreen) {
    screen.userData.isLiveScreen = true;
    screen.userData.attractTexture = options.screenTexture;
  }
  group.add(screen);

  // Marquee header box
  const marqueeBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.98, 0.26, 0.42),
    bodyMat,
  );
  marqueeBox.position.set(0, 1.88, 0.14);
  group.add(marqueeBox);

  const marqueeTex = createMarqueeTexture(
    options.marqueeTitle,
    options.marqueeBg,
    options.marqueeFg,
  );
  const marqueeFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.88, 0.2),
    new THREE.MeshBasicMaterial({ map: marqueeTex }),
  );
  marqueeFace.position.set(0, 1.88, 0.355);
  group.add(marqueeFace);

  // Side neon trim strips
  for (const side of [-1, 1]) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 1.92, 0.04),
      trimMat,
    );
    strip.position.set(side * 0.485, 0.98, 0.32);
    group.add(strip);
  }

  return group;
}

function buildCasinoSeatMarker(
  seatName: string,
  seatIndex: number,
  x: number,
  z: number,
  cushionColor: number,
): THREE.Group {
  const seatGroup = new THREE.Group();
  seatGroup.name = seatName;
  seatGroup.userData.seatIndex = seatIndex;
  seatGroup.position.set(x, 0, z);

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.3,
    metalness: 0.8,
  });
  const velvetMat = new THREE.MeshStandardMaterial({
    color: cushionColor,
    roughness: 0.82,
    metalness: 0.05,
  });

  // Base plate & pedestal post
  const basePlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.24, 0.04, 14),
    brassMat,
  );
  basePlate.position.y = 0.02;
  seatGroup.add(basePlate);

  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.055, 0.6, 10),
    brassMat,
  );
  post.position.y = 0.32;
  seatGroup.add(post);

  // Footrest ring
  const footRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.17, 0.016, 8, 16),
    brassMat,
  );
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = 0.24;
  seatGroup.add(footRing);

  // Plush round seat cushion
  const cushion = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.2, 0.1, 16),
    velvetMat,
  );
  cushion.position.y = 0.65;
  seatGroup.add(cushion);

  // Low brass seat back rail
  const backRail = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.12, 0.05),
    velvetMat,
  );
  backRail.position.set(0, 0.84, 0.18);
  seatGroup.add(backRail);

  for (const sx of [-0.12, 0.12]) {
    const strut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6),
      brassMat,
    );
    strut.position.set(sx, 0.74, 0.18);
    seatGroup.add(strut);
  }

  // Generous transparent raycast hitbox covering stool + adjacent table seat zone
  // (Three.js Raycaster ignores visible=false, so use opacity: 0 transparent material)
  const hitboxMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 1.15, 0.92),
    hitboxMat,
  );
  hitbox.position.set(0, 0.62, -0.22);
  seatGroup.add(hitbox);

  return seatGroup;
}

function buildBlackjackTable(): THREE.Group {
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x3b1f14,
    roughness: 0.45,
    metalness: 0.15,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.28,
    metalness: 0.78,
  });
  const railPadMat = new THREE.MeshStandardMaterial({
    color: 0x1c1214,
    roughness: 0.55,
    metalness: 0.1,
  });

  // Pedestal legs
  for (const x of [-0.82, 0.82]) {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.22, 0.78, 12),
      woodMat,
    );
    leg.position.set(x, 0.39, 0);
    group.add(leg);

    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.05, 12),
      goldMat,
    );
    ring.position.set(x, 0.03, 0);
    group.add(ring);
  }

  // Wide wooden table body
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.16, 1.32), woodMat);
  frame.position.set(0, 0.84, 0);
  group.add(frame);

  // Padded leather player armrest along front edge
  const armrest = new THREE.Mesh(
    new THREE.BoxGeometry(2.58, 0.08, 0.14),
    railPadMat,
  );
  armrest.position.set(0, 0.93, 0.62);
  group.add(armrest);

  // Gold trim rails
  const goldRailBack = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.04, 0.04),
    goldMat,
  );
  goldRailBack.position.set(0, 0.92, -0.66);
  group.add(goldRailBack);

  for (const sx of [-1.28, 1.28]) {
    const sideRail = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.04, 1.34),
      goldMat,
    );
    sideRail.position.set(sx, 0.92, 0);
    group.add(sideRail);
  }

  // Green felt playing surface
  const feltTex = createBlackjackFeltTexture();
  const felt = new THREE.Mesh(
    new THREE.PlaneGeometry(2.34, 1.1),
    new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.9,
      metalness: 0.0,
    }),
  );
  felt.rotation.x = -Math.PI / 2;
  felt.position.set(0, 0.925, -0.02);
  group.add(felt);

  // Dealer placard
  const placardCanvas = document.createElement('canvas');
  placardCanvas.width = 256;
  placardCanvas.height = 96;
  const pCtx = placardCanvas.getContext('2d')!;
  pCtx.fillStyle = '#1b0d0d';
  pCtx.fillRect(0, 0, 256, 96);
  pCtx.strokeStyle = '#d4af37';
  pCtx.lineWidth = 6;
  pCtx.strokeRect(4, 4, 248, 88);
  pCtx.fillStyle = '#ffd978';
  pCtx.font = 'bold 26px serif';
  pCtx.textAlign = 'center';
  pCtx.fillText('BLACKJACK', 128, 42);
  pCtx.fillStyle = '#ffffff';
  pCtx.font = 'bold 18px monospace';
  pCtx.fillText('$1 MIN BET', 128, 72);

  const placardTex = new THREE.CanvasTexture(placardCanvas);
  placardTex.colorSpace = THREE.SRGBColorSpace;
  const placard = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.18, 0.04),
    [
      goldMat,
      goldMat,
      goldMat,
      goldMat,
      new THREE.MeshBasicMaterial({ map: placardTex }),
      goldMat,
    ],
  );
  placard.position.set(-0.88, 1.02, -0.4);
  placard.rotation.x = -0.15;
  group.add(placard);

  // Decorative card shoe + chip stacks on dealer side
  const shoe = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.12, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x16161c, roughness: 0.35 }),
  );
  shoe.position.set(0.95, 0.98, -0.36);
  shoe.rotation.y = -0.25;
  group.add(shoe);

  const chipColors = [0xd62828, 0xf77f00, 0x003049];
  chipColors.forEach((color, idx) => {
    const stack = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.06 + idx * 0.02, 12),
      new THREE.MeshStandardMaterial({ color, roughness: 0.4 }),
    );
    stack.position.set(0.54 + idx * 0.1, 0.95 + idx * 0.01, -0.38);
    group.add(stack);
  });

  // 3 individually raycastable seat stool markers along front (+Z)
  const seatXs = [-0.78, 0, 0.78];
  seatXs.forEach((sx, idx) => {
    const seat = buildCasinoSeatMarker(
      `blackjack_seat_${idx}`,
      idx,
      sx,
      0.94,
      0x7a1220,
    );
    group.add(seat);
  });

  return group;
}

function buildRouletteTable(): THREE.Group {
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x3b1f14,
    roughness: 0.42,
    metalness: 0.16,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x26120b,
    roughness: 0.38,
    metalness: 0.18,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.25,
    metalness: 0.82,
  });

  // Pedestal legs
  for (const x of [-0.95, 0.95]) {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.24, 0.78, 12),
      woodMat,
    );
    leg.position.set(x, 0.39, 0);
    group.add(leg);

    const baseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.25, 0.05, 12),
      goldMat,
    );
    baseRing.position.set(x, 0.03, 0);
    group.add(baseRing);
  }

  // Extended casino table body (3.60m x 1.60m) for larger numbered wheel & readable felt
  const frame = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.18, 1.6), woodMat);
  frame.position.set(0, 0.83, 0);
  group.add(frame);

  // Gold perimeter rails
  for (const sz of [-0.8, 0.8]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(3.64, 0.045, 0.045),
      goldMat,
    );
    rail.position.set(0, 0.935, sz);
    group.add(rail);
  }
  for (const sx of [-1.8, 1.8]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.045, 1.64),
      goldMat,
    );
    rail.position.set(sx, 0.935, 0);
    group.add(rail);
  }

  // Green betting felt on right two-thirds (2.12m x 1.24m centered at x = 0.62)
  const feltTex = createRouletteFeltTexture();
  const felt = new THREE.Mesh(
    new THREE.PlaneGeometry(2.12, 1.24),
    new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.9,
      metalness: 0.0,
    }),
  );
  felt.rotation.x = -Math.PI / 2;
  felt.position.set(0.62, 0.925, 0);
  group.add(felt);

  // Physical brass "CLEAR BETS" plaque on the right end of the table
  const clearPlaque = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.04, 0.36),
    goldMat,
  );
  clearPlaque.name = 'roulette_clear_bets';
  clearPlaque.userData.rouletteClearPlaque = true;
  clearPlaque.position.set(1.74, 0.945, 0);
  group.add(clearPlaque);

  // Larger 3D recessed wooden wheel basin on left side (x = -1.08)
  const wheelX = -1.08;
  const basinOuter = new THREE.Mesh(
    new THREE.TorusGeometry(0.58, 0.075, 12, 36),
    darkWoodMat,
  );
  basinOuter.rotation.x = Math.PI / 2;
  basinOuter.position.set(wheelX, 0.96, 0);
  group.add(basinOuter);

  const basinRimGold = new THREE.Mesh(
    new THREE.TorusGeometry(0.63, 0.022, 8, 36),
    goldMat,
  );
  basinRimGold.rotation.x = Math.PI / 2;
  basinRimGold.position.set(wheelX, 0.985, 0);
  group.add(basinRimGold);

  const basinFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.5, 0.04, 32),
    darkWoodMat,
  );
  basinFloor.position.set(wheelX, 0.915, 0);
  group.add(basinFloor);

  // Spinning inner wheel group (larger 0.50m radius with printed 0-36 numbers)
  const wheelGroup = new THREE.Group();
  wheelGroup.name = 'roulette_wheel';
  wheelGroup.userData.rouletteWheel = true;
  wheelGroup.position.set(wheelX, 0.945, 0);

  const wheelTex = createRouletteWheelTexture();
  const wheelDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 0.025, 48),
    [
      goldMat,
      new THREE.MeshStandardMaterial({ map: wheelTex, roughness: 0.38 }),
      darkWoodMat,
    ],
  );
  wheelGroup.add(wheelDisc);

  // Brass center turret & 4 cross-spokes so spinning is unmistakably visible
  const turret = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.125, 0.16, 14),
    goldMat,
  );
  turret.position.y = 0.08;
  wheelGroup.add(turret);

  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 12, 12),
    goldMat,
  );
  finial.position.y = 0.175;
  wheelGroup.add(finial);

  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, 0.3, 6),
      goldMat,
    );
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = (i * Math.PI) / 4;
    spoke.position.y = 0.105;
    wheelGroup.add(spoke);
  }

  group.add(wheelGroup);

  // 6 individually raycastable seat stool markers — 3 on +Z side and 3 on -Z side
  const seatXs = [-1.05, 0.12, 1.18];
  seatXs.forEach((sx, idx) => {
    const frontSeat = buildCasinoSeatMarker(
      `roulette_seat_${idx}`,
      idx,
      sx,
      1.12,
      0x8b1526,
    );
    group.add(frontSeat);

    const backSeat = buildCasinoSeatMarker(
      `roulette_seat_${idx + 3}`,
      idx + 3,
      sx,
      -1.12,
      0x8b1526,
    );
    backSeat.rotation.y = Math.PI;
    group.add(backSeat);
  });

  return group;
}

function buildSlotMachine(screenTexture: THREE.Texture): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x260b12,
    roughness: 0.45,
    metalness: 0.35,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.25,
    metalness: 0.85,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd9dee8,
    roughness: 0.2,
    metalness: 0.9,
  });
  const glowRedMat = new THREE.MeshStandardMaterial({
    color: 0xff2e4c,
    emissive: 0xff2e4c,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  const glowGoldMat = new THREE.MeshStandardMaterial({
    color: 0xffd166,
    emissive: 0xffb703,
    emissiveIntensity: 1.3,
    roughness: 0.25,
  });

  // Lower stand / cabinet base
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.88, 0.68), bodyMat);
  base.position.set(0, 0.44, 0);
  group.add(base);

  // Chrome coin payout tray
  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.12, 0.16),
    chromeMat,
  );
  tray.position.set(0, 0.46, 0.38);
  group.add(tray);

  // Slanted button deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.12, 0.28), bodyMat);
  deck.position.set(0, 0.9, 0.32);
  deck.rotation.x = 0.2;
  group.add(deck);

  for (let i = 0; i < 3; i++) {
    const btn = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.04, 0.09),
      i === 2 ? glowRedMat : glowGoldMat,
    );
    btn.position.set(-0.22 + i * 0.22, 0.97, 0.36);
    btn.rotation.x = 0.2;
    group.add(btn);
  }

  // Upper reel housing
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.88, 0.6), bodyMat);
  upper.position.set(0, 1.38, -0.02);
  group.add(upper);

  // Live screen mesh for reels (positioned cleanly in front of upper front face z=0.28)
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTexture });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.46), screenMat);
  screen.position.set(0, 1.3, 0.308);
  screen.rotation.x = -0.06;
  screen.userData.isLiveScreen = true;
  screen.userData.attractTexture = screenTexture;
  group.add(screen);

  // Marquee header
  const marqueeTex = createMarqueeTexture('LUCKY SLOTS', '#2b080e', '#ffd166');
  const marquee = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 0.18),
    new THREE.MeshBasicMaterial({ map: marqueeTex }),
  );
  marquee.position.set(0, 1.69, 0.285);
  group.add(marquee);

  // Gold side trim strips
  for (const side of [-1, 1]) {
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 1.78, 0.04),
      goldMat,
    );
    trim.position.set(side * 0.4, 0.92, 0.28);
    group.add(trim);
  }

  // Glowing jackpot beacon dome on top
  const beaconBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.13, 0.06, 12),
    goldMat,
  );
  beaconBase.position.set(0, 1.85, 0);
  group.add(beaconBase);

  const beaconDome = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.095, 0.14, 12),
    glowGoldMat,
  );
  beaconDome.position.set(0, 1.95, 0);
  group.add(beaconDome);

  // Classic right-side pull lever
  const pivot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.065, 0.09, 12),
    chromeMat,
  );
  pivot.rotation.z = Math.PI / 2;
  pivot.position.set(0.44, 1.06, 0.04);
  group.add(pivot);

  const leverArm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.025, 0.56, 8),
    chromeMat,
  );
  leverArm.position.set(0.49, 1.32, 0.08);
  leverArm.rotation.x = 0.16;
  group.add(leverArm);

  const leverKnob = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 12, 12),
    glowRedMat,
  );
  leverKnob.position.set(0.49, 1.6, 0.13);
  group.add(leverKnob);

  return group;
}

function buildFrontCounter(): THREE.Group {
  const group = new THREE.Group();

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x202235,
    roughness: 0.55,
    metalness: 0.2,
  });
  const topMat = new THREE.MeshStandardMaterial({
    color: 0x323650,
    roughness: 0.35,
    metalness: 0.3,
  });
  const neonTrimMat = new THREE.MeshStandardMaterial({
    color: 0x00d9ff,
    emissive: 0x00d9ff,
    emissiveIntensity: 1.2,
  });
  const warmTrimMat = new THREE.MeshStandardMaterial({
    color: 0xffb703,
    emissive: 0xffb703,
    emissiveIntensity: 1.0,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.96, 0.9), baseMat);
  body.position.set(0, 0.48, 0);
  group.add(body);

  const top = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.1, 1.04), topMat);
  top.position.set(0, 1.01, 0);
  group.add(top);

  const topStrip = new THREE.Mesh(
    new THREE.BoxGeometry(5.64, 0.04, 0.03),
    neonTrimMat,
  );
  topStrip.position.set(0, 0.91, 0.46);
  group.add(topStrip);

  const bottomStrip = new THREE.Mesh(
    new THREE.BoxGeometry(5.64, 0.04, 0.03),
    warmTrimMat,
  );
  bottomStrip.position.set(0, 0.12, 0.46);
  group.add(bottomStrip);

  return group;
}

function buildPrizeTerminal(): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1a2238,
    roughness: 0.45,
    metalness: 0.35,
  });
  const goldTrim = new THREE.MeshStandardMaterial({
    color: 0xffd166,
    emissive: 0xffb703,
    emissiveIntensity: 1.1,
  });
  const cyanTrim = new THREE.MeshStandardMaterial({
    color: 0x00e5ff,
    emissive: 0x00e5ff,
    emissiveIntensity: 1.2,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.9, 0.64), bodyMat);
  base.position.set(0, 0.45, 0);
  group.add(base);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.72, 0.56), bodyMat);
  hood.position.set(0, 1.26, -0.02);
  group.add(hood);

  const screenTex = createPrizeTerminalScreenTexture();
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.52),
    new THREE.MeshBasicMaterial({ map: screenTex }),
  );
  screen.position.set(0, 1.26, 0.298);
  screen.rotation.x = -0.1;
  group.add(screen);

  for (const side of [-1, 1]) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 1.56, 0.04),
      goldTrim,
    );
    bar.position.set(side * 0.42, 0.82, 0.28);
    group.add(bar);
  }

  const slot = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.06, 0.04),
    cyanTrim,
  );
  slot.position.set(0, 0.72, 0.32);
  group.add(slot);

  return group;
}

function buildClawMachine(): THREE.Group {
  const group = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: 0x542f97 });
  const light = new THREE.MeshBasicMaterial({ color: 0x56f4df });
  const trim = new THREE.MeshStandardMaterial({ color: 0xff518b });
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  box(1.4, .74, 1.19, 0, .37, 0, shell);
  box(.64, .27, .04, 0, .36, .58, new THREE.MeshStandardMaterial({ color: 0x17152d }));
  box(1.4, .06, 1.2, 0, .77, 0, light);
  box(1.4, .3, 1.19, 0, 2.15, 0, trim);
  box(1.34, .27, .02, 0, 2.15, .59, new THREE.MeshBasicMaterial({
    map: createMarqueeTexture('PRIZE CLAW — TICKETS ONLY', '#211951', '#56f4df'),
  }));
  box(1.36, 1.2, 1.16, 0, 1.4, 0, new THREE.MeshStandardMaterial({
    transparent: true, opacity: .13, color: 0x9ceeff, depthWrite: false,
  }));
  for (const x of [-.66, .66]) {
    for (const z of [-.56, .56]) box(.08, 1.2, .08, x, 1.4, z, trim);
  }
  box(.04, .34, .04, 0, 1.83, .25, light);
  for (const side of [-1, 1]) {
    box(.045, .2, .045, side * .07, 1.61, .25, light).rotation.z = side * .7;
  }
  const sphere = new THREE.SphereGeometry(.145, 16, 12);
  [0xff6998, 0x56f4df, 0xffce48, 0xaf91ff].forEach((color, i) => {
    const material = new THREE.MeshStandardMaterial({ color });
    const x = (i - 1.5) * .31;
    const height = 1.3 + (i % 2) * .19;
    box(.009, 2 - height, .009, x, 1 + height / 2, -.25, light);
    for (const [y, z] of [[height, -.25], [.95, .25]]) {
      const capsule = new THREE.Mesh(sphere, material);
      capsule.position.set(x, y, z);
      group.add(capsule);
      box(.29, .026, .12, x, y, z + .07, shell);
    }
  });
  // Teddy plush hanging behind the capsule row, above the low x=.155 capsule and
  // beside the gripper column, so nothing overlaps it.
  const plush = new THREE.Group();
  plush.name = 'claw_plush';
  const fur = new THREE.MeshStandardMaterial({ color: 0xc98a4b });
  const muzzle = new THREE.MeshStandardMaterial({ color: 0xf1d3a8 });
  const eye = new THREE.MeshBasicMaterial({ color: 0x15111c });
  const ball = (r: number, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), material);
    mesh.position.set(x, y, z);
    plush.add(mesh);
  };
  ball(.1, fur, 0, 1.66, 0);
  ball(.075, fur, 0, 1.8, 0);
  for (const side of [-1, 1]) {
    ball(.032, fur, side * .058, 1.865, 0);
    ball(.035, fur, side * .07, 1.6, .04);
    ball(.012, eye, side * .028, 1.82, .066);
  }
  ball(.032, muzzle, 0, 1.78, .065);
  const string = new THREE.Mesh(new THREE.BoxGeometry(.009, .11, .009), light);
  string.position.set(0, 1.945, 0);
  plush.add(string);
  plush.position.set(.2, 0, -.45);
  group.add(plush);
  return group;
}

function buildManagerNpc(): THREE.Group {
  const group = new THREE.Group();

  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x1e2433,
    roughness: 0.8,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: 0xb8d4f0,
    roughness: 0.7,
  });
  const tieMat = new THREE.MeshStandardMaterial({
    color: 0xd62828,
    roughness: 0.5,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf1c29b,
    roughness: 0.65,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a1e,
    roughness: 0.85,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });

  for (const x of [-0.12, 0.12]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.74, 0.18), pantsMat);
    leg.position.set(x, 0.37, 0);
    group.add(leg);
  }

  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.6, 0.26),
    shirtMat,
  );
  torso.position.set(0, 1.04, 0);
  group.add(torso);

  const tie = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.36, 0.03), tieMat);
  tie.position.set(0, 1.06, 0.14);
  group.add(tie);

  const nametag = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.06, 0.02),
    new THREE.MeshStandardMaterial({
      color: 0xffd166,
      metalness: 0.5,
      roughness: 0.3,
    }),
  );
  nametag.position.set(0.13, 1.18, 0.14);
  group.add(nametag);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.52, 0.16),
      shirtMat,
    );
    arm.position.set(side * 0.32, 1.04, 0.04);
    arm.rotation.x = -0.25;
    group.add(arm);
  }

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.3), skinMat);
  head.name = 'head';
  head.position.set(0, 1.52, 0);
  group.add(head);

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.34), hairMat);
  hair.name = 'hair';
  hair.position.set(0, 1.66, -0.01);
  group.add(hair);

  for (const x of [-0.07, 0.07]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.02), eyeMat);
    eye.position.set(x, 1.54, 0.155);
    group.add(eye);
  }

  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.02, 0.02),
    eyeMat,
  );
  mouth.position.set(0, 1.44, 0.155);
  group.add(mouth);

  return group;
}

export interface HumanoidLook {
  shirt: number;
  pants: number;
  hat: number;
  skin?: number;
  accent?: number;
  headwear: 'cap' | 'security_cap' | 'none';
  guardTrim?: boolean;
}

/**
 * The shared customer body used by customers, guards and the TV portrait:
 * hip pivots `left_leg` / `right_leg` and shoulder pivots `left_arm` /
 * `right_arm` for `characterRig`. Mirrored parts share one geometry per body.
 */
export function buildHumanoid(look: HumanoidLook): THREE.Group {
  const group = new THREE.Group();
  // Guards keep fixed uniform colours; only customer bodies are tintable.
  const tintable = !look.guardTrim;

  // Dedicated per-instance materials so NpcManager can tint shirt/hat cleanly per NPC
  const shirtMat = new THREE.MeshStandardMaterial({
    color: look.shirt,
    roughness: 0.72,
  });
  const hatMat = new THREE.MeshStandardMaterial({
    color: look.hat,
    roughness: 0.68,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: look.pants,
    roughness: 0.82,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0x161820,
    roughness: 0.8,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: look.skin ?? 0xefc29d,
    roughness: 0.65,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  // Created only for looks that use an accent, so customers carry no extra material.
  let accentMat: THREE.MeshStandardMaterial | null = null;
  const accent = () => (accentMat ??= new THREE.MeshStandardMaterial({
    color: look.accent ?? 0xffce48,
    roughness: 0.4,
    metalness: 0.35,
  }));

  group.userData.shirtMaterial = shirtMat;
  group.userData.hatMaterial = hatMat;
  group.userData.pantsMaterial = pantsMat;

  // Legs (with hip pivot groups for walking animation)
  const legGeo = new THREE.BoxGeometry(0.15, 0.66, 0.16);
  const shoeGeo = new THREE.BoxGeometry(0.16, 0.08, 0.22);
  for (const [side, name] of [
    [-1, 'left_leg'],
    [1, 'right_leg'],
  ] as const) {
    const legPivot = new THREE.Group();
    legPivot.name = name;
    legPivot.position.set(side * 0.11, 0.72, 0);
    const legMesh = new THREE.Mesh(legGeo, pantsMat);
    legMesh.position.y = -0.33;
    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(0, -0.68, 0.03);
    legPivot.add(legMesh, shoe);
    group.add(legPivot);
  }

  // Torso (shirt)
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.56, 0.24),
    shirtMat,
  );
  torso.name = 'torso';
  if (tintable) torso.userData.tintRole = 'shirt';
  torso.position.set(0, 1.0, 0);
  group.add(torso);

  // Arms (with shoulder pivots)
  const sleeveGeo = new THREE.BoxGeometry(0.13, 0.28, 0.14);
  const forearmGeo = new THREE.BoxGeometry(0.11, 0.24, 0.12);
  const epauletteGeo = look.guardTrim ? new THREE.BoxGeometry(0.14, 0.03, 0.15) : null;
  for (const [side, name] of [
    [-1, 'left_arm'],
    [1, 'right_arm'],
  ] as const) {
    const armPivot = new THREE.Group();
    armPivot.name = name;
    armPivot.position.set(side * 0.3, 1.22, 0);

    const sleeve = new THREE.Mesh(sleeveGeo, shirtMat);
    if (tintable) sleeve.userData.tintRole = 'shirt';
    sleeve.position.y = -0.14;

    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    forearm.position.y = -0.38;

    armPivot.add(sleeve, forearm);
    if (epauletteGeo) {
      // Rides the shoulder pivot so it swings with the arm.
      const epaulette = new THREE.Mesh(epauletteGeo, accent());
      epaulette.name = 'guard_epaulette';
      epaulette.position.y = 0.015;
      armPivot.add(epaulette);
    }
    group.add(armPivot);
  }

  // Head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.28), skinMat);
  head.name = 'head';
  head.position.set(0, 1.46, 0);
  group.add(head);

  // Eyes
  const eyeGeo = new THREE.BoxGeometry(0.038, 0.038, 0.02);
  for (const ex of [-0.065, 0.065]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(ex, 1.48, 0.145);
    group.add(eye);
  }

  if (look.headwear === 'cap') {
    // Baseball cap (tintable hat)
    const capCrown = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.11, 0.3),
      hatMat,
    );
    capCrown.name = 'hat_crown';
    if (tintable) capCrown.userData.tintRole = 'hat';
    capCrown.position.set(0, 1.63, 0);
    group.add(capCrown);

    const capBrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.03, 0.14),
      hatMat,
    );
    if (tintable) capBrim.userData.tintRole = 'hat';
    capBrim.position.set(0, 1.59, 0.18);
    group.add(capBrim);
  } else if (look.headwear === 'security_cap') {
    const cap = new THREE.Group();
    cap.name = 'security_cap';
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.12, 0.31), hatMat);
    crown.name = 'hat_crown';
    crown.position.set(0, 1.64, 0);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.16), hatMat);
    brim.position.set(0, 1.59, 0.2);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.335, 0.03, 0.315), accent());
    band.position.set(0, 1.6, 0);
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.01), accent());
    badge.position.set(0, 1.66, 0.16);
    cap.add(crown, brim, band, badge);
    group.add(cap);
  }

  if (look.guardTrim) {
    const chestBadge = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.015), accent());
    chestBadge.name = 'guard_chest_badge';
    chestBadge.position.set(0.12, 1.1, 0.125);
    group.add(chestBadge);

    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.06, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 }),
    );
    belt.name = 'guard_belt';
    belt.position.set(0, 0.74, 0);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.01), accent());
    buckle.position.set(0, 0.74, 0.13);
    group.add(belt, buckle);

    // Small flashlight clipped to the outside of the right forearm.
    const flashlight = new THREE.Group();
    flashlight.name = 'guard_flashlight';
    flashlight.position.set(0.075, -0.34, 0.02);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.14, 8),
      new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.4, metalness: 0.6 }),
    );
    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.012, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff8c2 }),
    );
    lens.position.y = -0.076;
    flashlight.add(barrel, lens);
    group.getObjectByName('right_arm')!.add(flashlight);
  }

  return group;
}

function buildCustomerNpc(): THREE.Group {
  return buildHumanoid({ shirt: 0x3a86ff, pants: 0x262c3d, hat: 0xff006e, headwear: 'cap' });
}

function buildSecurityGuard(): THREE.Group {
  return buildHumanoid({
    shirt: 0x1b2a5c,
    pants: 0x101a3a,
    hat: 0x101a3a,
    accent: 0xffce48,
    headwear: 'security_cap',
    guardTrim: true,
  });
}

/** Orange coveralls, a navy cap and a pale patch on the chest. */
export function buildMaintenanceWorker(): THREE.Group {
  const group = buildHumanoid({ shirt: 0xd9661a, pants: 0xd9661a, hat: 0x1f3a5f, headwear: 'cap' });
  const patch = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.1, 0.015),
    new THREE.MeshStandardMaterial({ color: 0xe6e6e6, roughness: 0.7 }),
  );
  patch.name = 'worker_chest_patch';
  patch.position.set(0.1, 1.12, 0.125);
  group.add(patch);
  return group;
}

function buildBathroomStall(): THREE.Group {
  const group = new THREE.Group();

  const partitionMat = new THREE.MeshStandardMaterial({
    color: 0x355c72,
    roughness: 0.55,
    metalness: 0.25,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x3f6c85,
    roughness: 0.5,
    metalness: 0.25,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd0d7e2,
    roughness: 0.22,
    metalness: 0.85,
  });
  const porcelainMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.25,
    metalness: 0.05,
  });

  // Side partition walls raised 0.25m off the floor
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 1.8, STALL_LOCAL.frontZ - STALL_LOCAL.backZ),
      partitionMat,
    );
    wall.position.set(side * STALL_LOCAL.halfWidth, 1.15, (STALL_LOCAL.frontZ + STALL_LOCAL.backZ) / 2);
    group.add(wall);

    // Chrome support pilasters
    const pilaster = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 2.05, 0.12),
      partitionMat,
    );
    pilaster.position.set(side * 0.64, 1.025, 0.7);
    group.add(pilaster);

    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.28, 8),
      chromeMat,
    );
    leg.position.set(side * STALL_LOCAL.halfWidth, 0.14, -0.58 - STALL_EXTENSION_M);
    group.add(leg);
  }

  // Top headrail bar
  const headrail = new THREE.Mesh(
    new THREE.BoxGeometry(1.38, 0.06, 0.06),
    chromeMat,
  );
  headrail.position.set(0, 2.05, STALL_LOCAL.doorZ);
  group.add(headrail);

  // Interactive hinged stall door (starts closed; swings open on E)
  const doorPivot = new THREE.Group();
  doorPivot.name = 'stall_door_pivot';
  doorPivot.userData.stallDoorPivot = true;
  doorPivot.position.set(-0.58, 1.15, STALL_LOCAL.doorZ);
  doorPivot.rotation.y = 0;

  const doorPanel = new THREE.Mesh(
    new THREE.BoxGeometry(1.12, 1.72, 0.05),
    doorMat,
  );
  doorPanel.position.set(0.56, 0, 0);
  doorPivot.add(doorPanel);

  const latch = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.06, 0.08),
    chromeMat,
  );
  latch.position.set(1.02, -0.05, 0.03);
  doorPivot.add(latch);

  group.add(doorPivot);

  // Low-poly porcelain toilet inside the stall
  const toiletBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.12, 0.4, 12),
    porcelainMat,
  );
  toiletBase.position.set(0, 0.2, -0.34 - STALL_EXTENSION_M);
  group.add(toiletBase);

  const toiletRim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.17, 0.08, 14),
    porcelainMat,
  );
  toiletRim.position.set(0, 0.42, -0.3 - STALL_EXTENSION_M);
  group.add(toiletRim);

  const toiletTank = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.44, 0.2),
    porcelainMat,
  );
  toiletTank.position.set(0, 0.62, -0.55 - STALL_EXTENSION_M);
  group.add(toiletTank);

  const flushHandle = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.025, 0.04),
    chromeMat,
  );
  flushHandle.position.set(-0.22, 0.76, -0.45 - STALL_EXTENSION_M);
  group.add(flushHandle);

  return group;
}

/**
 * The Token Tap bar: one seamless U-shaped counter, open to the West back-bar
 * wall. Built in group-local coordinates (world minus the group origin at
 * `TOKEN_TAP_BAR_LAYOUT.counterX/counterZ`, `rotation.y = 0`).
 *
 * - Three non-overlapping walnut body blocks share faces exactly (front run
 *   plus north/south returns), y 0..1.0.
 * - One mahogany top extruded from a single U outline (union of the bodies,
 *   grown 0.08 on the patron faces), y 1.0..1.08.
 * - One 0.04-thick U front panel, one brass footrail and one amber LED strip
 *   following the patron faces with rounded corners.
 */
function buildBarCounter(): THREE.Group {
  const group = new THREE.Group();

  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0x3b2214,
    roughness: 0.65,
    metalness: 0.08,
  });
  const mahoganyTopMat = new THREE.MeshStandardMaterial({
    color: 0x5c2e17,
    roughness: 0.28,
    metalness: 0.14,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.25,
    metalness: 0.85,
  });
  const amberGlowMat = new THREE.MeshBasicMaterial({ color: 0xffa630 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdff6ff,
    roughness: 0.15,
    metalness: 0.2,
    transparent: true,
    opacity: 0.75,
  });

  // Local footprint (world: counterX = -27.4, counterZ = 12.0).
  const frontX = 0.36; // patron face of the front run (world x = -27.04)
  const innerX = -0.36; // bartender face of the front run (world x = -27.76)
  const backX = -3.4; // open West end of both returns (world x = -30.8)
  const innerZ = 1.88; // front/return shared faces (world z = 10.12 / 13.88)
  const outerZ = 2.6; // return patron faces (world z = 9.40 / 14.60)
  const overhang = 0.08;

  // Three abutting body blocks (no overlap, shared faces at z = ±innerZ).
  const addBody = (name: string, minX: number, maxX: number, minZ: number, maxZ: number) => {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(maxX - minX, 1.0, maxZ - minZ),
      walnutMat,
    );
    body.name = name;
    body.position.set((minX + maxX) / 2, 0.5, (minZ + maxZ) / 2);
    group.add(body);
  };
  addBody('bar_counter_body_front', innerX, frontX, -innerZ, innerZ);
  addBody('bar_counter_body_north', backX, frontX, -outerZ, -innerZ);
  addBody('bar_counter_body_south', backX, frontX, innerZ, outerZ);

  // Extrude an XZ outline upward: the shape lives in (x, -z) and is rotated
  // -90° about X so extrusion depth runs along +Y.
  const flatExtrusion = (outline: Array<[number, number]>, depth: number) => {
    const shape = new THREE.Shape();
    outline.forEach(([x, z], i) => {
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  };

  // Single polished U top, flush with the inner faces and the open West end.
  const topThickness = 0.08;
  const top = new THREE.Mesh(
    flatExtrusion([
      [backX, -outerZ - overhang],
      [frontX + overhang, -outerZ - overhang],
      [frontX + overhang, outerZ + overhang],
      [backX, outerZ + overhang],
      [backX, innerZ],
      [innerX, innerZ],
      [innerX, -innerZ],
      [backX, -innerZ],
    ], topThickness),
    mahoganyTopMat,
  );
  top.name = 'bar_counter_top';
  top.position.y = 1.0;
  group.add(top);

  // One continuous 0.04 m raised front panel hugging the three patron faces.
  const panelThickness = 0.04;
  const panelHeight = 0.62;
  const frontPanel = new THREE.Mesh(
    flatExtrusion([
      [backX, -outerZ - panelThickness],
      [frontX + panelThickness, -outerZ - panelThickness],
      [frontX + panelThickness, outerZ + panelThickness],
      [backX, outerZ + panelThickness],
      [backX, outerZ],
      [frontX, outerZ],
      [frontX, -outerZ],
      [backX, -outerZ],
    ], panelHeight),
    mahoganyTopMat,
  );
  frontPanel.name = 'bar_counter_front_panel';
  frontPanel.position.y = 0.54 - panelHeight / 2;
  group.add(frontPanel);

  // U path `offset` metres outside the patron faces with rounded corners.
  const patronPath = (offset: number, y: number, cornerRadius: number) => {
    const x = frontX + offset;
    const z = outerZ + offset;
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(new THREE.LineCurve3(
      new THREE.Vector3(backX, y, -z),
      new THREE.Vector3(x - cornerRadius, y, -z),
    ));
    path.add(new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x - cornerRadius, y, -z),
      new THREE.Vector3(x, y, -z),
      new THREE.Vector3(x, y, -z + cornerRadius),
    ));
    path.add(new THREE.LineCurve3(
      new THREE.Vector3(x, y, -z + cornerRadius),
      new THREE.Vector3(x, y, z - cornerRadius),
    ));
    path.add(new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x, y, z - cornerRadius),
      new THREE.Vector3(x, y, z),
      new THREE.Vector3(x - cornerRadius, y, z),
    ));
    path.add(new THREE.LineCurve3(
      new THREE.Vector3(x - cornerRadius, y, z),
      new THREE.Vector3(backX, y, z),
    ));
    return path;
  };

  // Brass footrail 0.10 m outside the patron faces.
  const footrail = new THREE.Mesh(
    new THREE.TubeGeometry(patronPath(0.1, 0.22, 0.12), 256, 0.025, 10, false),
    brassMat,
  );
  footrail.name = 'bar_counter_footrail';
  group.add(footrail);

  for (const bz of [-1.8, -0.6, 0.6, 1.8]) {
    const bracket = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.04, 0.04),
      brassMat,
    );
    bracket.position.set(0.41, 0.22, bz);
    group.add(bracket);
  }

  // Warm amber under-counter LED strip, 0.03 m inside the top's patron edge.
  const ledStrip = new THREE.Mesh(
    new THREE.TubeGeometry(patronPath(overhang - 0.03, 0.98, 0.12), 256, 0.015, 6, false),
    amberGlowMat,
  );
  ledStrip.name = 'bar_counter_led_strip';
  group.add(ledStrip);

  // Draft beer tap tower on the front run at world (-27.5, 13.2), clear of the
  // centre ray to the bartender at z = 12.
  const tapTower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.08, 0.36, 12),
    brassMat,
  );
  tapTower.position.set(-0.1, 1.26, 1.2);
  group.add(tapTower);

  for (const tz of [1.32, 1.2, 1.08]) {
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.012, 0.16, 8),
      amberGlowMat,
    );
    handle.position.set(-0.02, 1.44, tz);
    handle.rotation.z = -0.25; // lean toward the patrons (+X)
    group.add(handle);
  }

  // Pint glasses on the front run
  for (const gz of [0.45, -0.95, -1.45]) {
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.032, 0.14, 10),
      glassMat,
    );
    glass.position.set(0.14, 1.15, gz);
    group.add(glass);
  }

  return group;
}

function buildBartenderNpc(): THREE.Group {
  const group = new THREE.Group();

  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a22,
    roughness: 0.78,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: 0xf4f1ea,
    roughness: 0.6,
  });
  const vestMat = new THREE.MeshStandardMaterial({
    color: 0x4a1420,
    roughness: 0.55,
  });
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x1f1918,
    roughness: 0.7,
  });
  const bowtieMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.35,
    metalness: 0.5,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe6b89c,
    roughness: 0.65,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x2b1d14,
    roughness: 0.85,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const shakerMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    roughness: 0.18,
    metalness: 0.9,
  });

  // Legs
  for (const lx of [-0.12, 0.12]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.72, 0.18),
      pantsMat,
    );
    leg.position.set(lx, 0.36, 0);
    group.add(leg);
  }

  // Apron over lower torso/legs
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.56, 0.05),
    apronMat,
  );
  apron.position.set(0, 0.62, 0.14);
  group.add(apron);

  // Torso (white shirt + burgundy vest)
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.58, 0.26),
    vestMat,
  );
  torso.position.set(0, 1.02, 0);
  group.add(torso);

  const shirtFront = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.34, 0.02),
    shirtMat,
  );
  shirtFront.position.set(0, 1.12, 0.132);
  group.add(shirtFront);

  const bowtie = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.05, 0.03),
    bowtieMat,
  );
  bowtie.position.set(0, 1.24, 0.145);
  group.add(bowtie);

  // Arms (rolled-up white sleeves)
  for (const side of [-1, 1]) {
    const sleeve = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.32, 0.14),
      shirtMat,
    );
    sleeve.position.set(side * 0.32, 1.12, 0.04);
    sleeve.rotation.x = -0.35;
    group.add(sleeve);

    const forearm = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.24, 0.12),
      skinMat,
    );
    forearm.position.set(side * 0.32, 0.94, 0.18);
    forearm.rotation.x = -0.9;
    group.add(forearm);
  }

  // Chrome cocktail shaker in right hand
  const shaker = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.035, 0.18, 12),
    shakerMat,
  );
  shaker.position.set(0.32, 0.96, 0.3);
  shaker.rotation.z = 0.25;
  group.add(shaker);

  // Head
  const head = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.32, 0.3),
    skinMat,
  );
  head.name = 'head';
  head.position.set(0, 1.48, 0);
  group.add(head);

  // Hair & handlebar mustache
  const hair = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.11, 0.34),
    hairMat,
  );
  hair.name = 'hair';
  hair.position.set(0, 1.66, -0.01);
  group.add(hair);

  const mustache = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.035, 0.03),
    hairMat,
  );
  mustache.position.set(0, 1.41, 0.16);
  group.add(mustache);

  // Eyes
  for (const ex of [-0.07, 0.07]) {
    const eye = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.04, 0.02),
      eyeMat,
    );
    eye.position.set(ex, 1.5, 0.155);
    group.add(eye);
  }

  return group;
}

function buildBarStool(): THREE.Group {
  const group = new THREE.Group();

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xcfd7e3,
    roughness: 0.22,
    metalness: 0.88,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x7c1c28,
    roughness: 0.45,
    metalness: 0.08,
  });

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.24, 0.04, 16),
    chromeMat,
  );
  base.position.y = 0.02;
  group.add(base);

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.036, 0.66, 12),
    chromeMat,
  );
  stem.position.y = 0.35;
  group.add(stem);

  const footrest = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.014, 8, 18),
    chromeMat,
  );
  footrest.rotation.x = Math.PI / 2;
  footrest.position.y = 0.26;
  group.add(footrest);

  const cushion = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.19, 0.1, 16),
    leatherMat,
  );
  cushion.position.y = 0.72;
  group.add(cushion);

  return group;
}

function buildVendingMachine(): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x16243b,
    roughness: 0.45,
    metalness: 0.35,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x0e1624,
    roughness: 0.5,
    metalness: 0.4,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });

  // Main cabinet (0.94m x 1.94m x 0.76m)
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.94, 1.94, 0.76),
    bodyMat,
  );
  body.position.set(0, 0.97, 0);
  group.add(body);

  // Backlit front display canvas
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#091426';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = '#00e5ff';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('FIZZ-O-MATIC', 128, 42);

  const rowColors = ['#ff4d6d', '#00f5d4', '#ffd166', '#9b5de5'];
  for (let r = 0; r < 4; r++) {
    ctx.fillStyle = '#1b2c47';
    ctx.fillRect(18, 66 + r * 64, 220, 48);
    ctx.fillStyle = rowColors[r];
    for (let c = 0; c < 5; c++) {
      ctx.fillRect(28 + c * 42, 74 + r * 64, 28, 34);
    }
  }
  const displayTex = new THREE.CanvasTexture(canvas);
  displayTex.colorSpace = THREE.SRGBColorSpace;

  const display = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 1.12),
    new THREE.MeshBasicMaterial({ map: displayTex }),
  );
  display.position.set(-0.08, 1.24, 0.386);
  group.add(display);

  // Keypad & coin slot panel on right side
  const keypad = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.44, 0.03),
    trimMat,
  );
  keypad.position.set(0.32, 1.15, 0.385);
  group.add(keypad);

  // Dispenser chute at bottom
  const chute = new THREE.Mesh(
    new THREE.BoxGeometry(0.66, 0.24, 0.05),
    trimMat,
  );
  chute.position.set(0, 0.34, 0.375);
  group.add(chute);

  // Top neon accent strip
  const topStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 0.05, 0.04),
    glowMat,
  );
  topStrip.position.set(0, 1.9, 0.38);
  group.add(topStrip);

  return group;
}

function buildArcadeBench(): THREE.Group {
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x1c2030,
    roughness: 0.5,
    metalness: 0.6,
  });
  const cushionMat = new THREE.MeshStandardMaterial({
    color: 0x2b1d4a,
    roughness: 0.72,
    metalness: 0.08,
  });
  const neonMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });

  // Seat cushion (2.0m x 0.12m x 0.56m)
  const seat = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 0.12, 0.56),
    cushionMat,
  );
  seat.position.set(0, 0.46, 0);
  group.add(seat);

  // Low backrest
  const backrest = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 0.32, 0.1),
    cushionMat,
  );
  backrest.position.set(0, 0.68, -0.24);
  group.add(backrest);

  // Steel legs
  for (const lx of [-0.84, 0.84]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.42, 0.48),
      frameMat,
    );
    leg.position.set(lx, 0.21, 0);
    group.add(leg);
  }

  // Front neon trim strip
  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(1.96, 0.03, 0.02),
    neonMat,
  );
  trim.position.set(0, 0.4, 0.285);
  group.add(trim);

  return group;
}

function buildPottedPlant(): THREE.Group {
  const group = new THREE.Group();

  const potMat = new THREE.MeshStandardMaterial({
    color: 0x9c4a2d,
    roughness: 0.78,
    metalness: 0.05,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x2b1e14,
    roughness: 0.95,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x1f7a4c,
    roughness: 0.65,
  });
  const brightLeafMat = new THREE.MeshStandardMaterial({
    color: 0x2ca664,
    roughness: 0.6,
  });

  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.18, 0.44, 12),
    potMat,
  );
  pot.position.y = 0.22;
  group.add(pot);

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.04, 12),
    soilMat,
  );
  soil.position.y = 0.43;
  group.add(soil);

  // Layered low-poly foliage crown
  const lowerFoliage = new THREE.Mesh(
    new THREE.ConeGeometry(0.36, 0.56, 7),
    leafMat,
  );
  lowerFoliage.position.y = 0.72;
  group.add(lowerFoliage);

  const midFoliage = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.5, 7),
    brightLeafMat,
  );
  midFoliage.position.y = 1.02;
  midFoliage.rotation.y = 0.5;
  group.add(midFoliage);

  const topFoliage = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.36, 7),
    leafMat,
  );
  topFoliage.position.y = 1.26;
  group.add(topFoliage);

  return group;
}

function buildTrashBin(): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x232a38,
    roughness: 0.55,
    metalness: 0.4,
  });
  const lidMat = new THREE.MeshStandardMaterial({
    color: 0x3b4559,
    roughness: 0.38,
    metalness: 0.65,
  });
  const trimMat = new THREE.MeshBasicMaterial({ color: 0xff2a9d });

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.66, 0.42),
    bodyMat,
  );
  body.position.y = 0.33;
  group.add(body);

  const lid = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.14, 0.46),
    lidMat,
  );
  lid.position.y = 0.72;
  group.add(lid);

  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.03, 0.44),
    trimMat,
  );
  trim.position.y = 0.64;
  group.add(trim);

  return group;
}

function buildNeonPillar(): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x181c30,
    roughness: 0.52,
    metalness: 0.35,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x262d47,
    roughness: 0.4,
    metalness: 0.5,
  });
  const cyanGlow = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
  const pinkGlow = new THREE.MeshBasicMaterial({ color: 0xff2a9d });

  // Main column shaft (0.56m x 4.5m x 0.56m)
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 4.5, 0.56),
    bodyMat,
  );
  shaft.position.y = 2.25;
  group.add(shaft);

  // Base plinth & ceiling capital
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.24, 0.68),
    capMat,
  );
  base.position.y = 0.12;
  group.add(base);

  const capital = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.24, 0.68),
    capMat,
  );
  capital.position.y = 4.38;
  group.add(capital);

  // Corner vertical neon light tubes
  const corners: Array<[number, number, THREE.Material]> = [
    [-0.28, -0.28, cyanGlow],
    [0.28, -0.28, pinkGlow],
    [-0.28, 0.28, pinkGlow],
    [0.28, 0.28, cyanGlow],
  ];
  for (const [cx, cz, mat] of corners) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 4.0, 0.04),
      mat,
    );
    strip.position.set(cx, 2.25, cz);
    group.add(strip);
  }

  return group;
}

export class AssetRegistry {
  private readonly loader = new GLTFLoader();
  private readonly glbUrls = new Map<AssetId, string>();
  private readonly glbCache = new Map<AssetId, Promise<THREE.Object3D>>();

  registerGlb(id: AssetId, url: string): void {
    this.glbUrls.set(id, url);
    this.glbCache.delete(id);
  }

  async instantiate(id: AssetId): Promise<THREE.Object3D> {
    const glbUrl = this.glbUrls.get(id);
    if (glbUrl) {
      let templatePromise = this.glbCache.get(id);
      if (!templatePromise) {
        templatePromise = this.loader
          .loadAsync(glbUrl)
          .then((gltf) => gltf.scene);
        this.glbCache.set(id, templatePromise);
      }
      const template = await templatePromise;
      return template.clone(true);
    }

    switch (id) {
      case 'snake_cabinet': {
        const { texture, updater } = createSnakeScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x00ff66,
          accentSecondary: 0x88ffaa,
          bodyColor: 0x161b24,
          marqueeTitle: 'SNAKE',
          marqueeBg: '#062612',
          marqueeFg: '#00ff66',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'brick_breaker_cabinet': {
        const { texture, updater } = createBrickBreakerScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x00e5ff,
          accentSecondary: 0xff2a9d,
          bodyColor: 0x1a1528,
          marqueeTitle: 'BRICK BREAKER',
          marqueeBg: '#1c092a',
          marqueeFg: '#00e5ff',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'space_shooter_cabinet': {
        const { texture, updater } = createSpaceShooterScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x9b5de5,
          accentSecondary: 0x00f5d4,
          bodyColor: 0x17112b,
          marqueeTitle: 'SPACE SHOOTER',
          marqueeBg: '#160830',
          marqueeFg: '#c77dff',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'whack_a_mole_cabinet': {
        const { texture, updater } = createWhackAMoleScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xffa600,
          accentSecondary: 0xffe66d,
          bodyColor: 0x241910,
          marqueeTitle: 'WHACK-A-MOLE',
          marqueeBg: '#2a1805',
          marqueeFg: '#ffb703',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'stack_attack_cabinet': {
        const { texture, updater } = createStackAttackScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xff4da6,
          accentSecondary: 0xffb3d9,
          bodyColor: 0x261221,
          marqueeTitle: 'STACK ATTACK',
          marqueeBg: '#2b0920',
          marqueeFg: '#ff66b8',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'laser_dodge_cabinet': {
        const { texture, updater } = createLaserDodgeScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xff2e4c,
          accentSecondary: 0xff9f1c,
          bodyColor: 0x241016,
          marqueeTitle: 'LASER DODGE',
          marqueeBg: '#2b060d',
          marqueeFg: '#ff3b5c',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'pong_blitz_cabinet': {
        const { texture, updater } = createPongBlitzScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x00e5c8,
          accentSecondary: 0x72efdd,
          bodyColor: 0x0f2124,
          marqueeTitle: 'PONG BLITZ',
          marqueeBg: '#062428',
          marqueeFg: '#00f5d4',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_asteroids': {
        const { texture, updater } = createAsteroidsScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x38bdf8,
          accentSecondary: 0xbae6fd,
          bodyColor: 0x0d1626,
          marqueeTitle: 'ASTEROIDS',
          marqueeBg: '#061529',
          marqueeFg: '#7dd3fc',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_flappy_neon': {
        const { texture, updater } = createFlappyNeonScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xf472b6,
          accentSecondary: 0x22d3ee,
          bodyColor: 0x1b102b,
          marqueeTitle: 'FLAPPY NEON',
          marqueeBg: '#24092c',
          marqueeFg: '#f472b6',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_pac_maze': {
        const { texture, updater } = createPacMazeScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xfacc15,
          accentSecondary: 0x3b82f6,
          bodyColor: 0x121933,
          marqueeTitle: 'PAC-MAZE',
          marqueeBg: '#0a1438',
          marqueeFg: '#facc15',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_crossy_lane': {
        const { texture, updater } = createCrossyLaneScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x4ade80,
          accentSecondary: 0xfb923c,
          bodyColor: 0x14261a,
          marqueeTitle: 'CROSSY LANE',
          marqueeBg: '#0b2615',
          marqueeFg: '#4ade80',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_missile_command': {
        const { texture, updater } = createMissileCommandScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xf43f5e,
          accentSecondary: 0xfde047,
          bodyColor: 0x261115,
          marqueeTitle: 'MISSILE CMD',
          marqueeBg: '#2b090f',
          marqueeFg: '#fb7185',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_reaction_rush': {
        const { texture, updater } = createReactionRushScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xeab308,
          accentSecondary: 0xef4444,
          bodyColor: 0x26210f,
          marqueeTitle: 'REACTION RUSH',
          marqueeBg: '#292005',
          marqueeFg: '#facc15',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_dino_runner': {
        const { texture, updater } = createDinoRunnerScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xa3e635,
          accentSecondary: 0x4ade80,
          bodyColor: 0x192414,
          marqueeTitle: 'DINO RUNNER',
          marqueeBg: '#122409',
          marqueeFg: '#a3e635',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_memory_matrix': {
        const { texture, updater } = createMemoryMatrixScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xa78bfa,
          accentSecondary: 0x6366f1,
          bodyColor: 0x17142e,
          marqueeTitle: 'MEMORY MATRIX',
          marqueeBg: '#130d36',
          marqueeFg: '#c084fc',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_target_gallery': {
        const { texture, updater } = createTargetGalleryScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xfb923c,
          accentSecondary: 0xef4444,
          bodyColor: 0x291710,
          marqueeTitle: 'TARGET GALLERY',
          marqueeBg: '#2e1408',
          marqueeFg: '#fb923c',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_rhythm_beat': {
        const { texture, updater } = createRhythmBeatScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xe879f9,
          accentSecondary: 0x22d3ee,
          bodyColor: 0x230f2b,
          marqueeTitle: 'RHYTHM BEAT',
          marqueeBg: '#270933',
          marqueeFg: '#e879f9',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_pinball_blitz': {
        const { texture, updater } = createPinballBlitzScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xff2d95,
          accentSecondary: 0x00f5d4,
          bodyColor: 0x240f24,
          marqueeTitle: 'NEON PINBALL',
          marqueeBg: '#2b0926',
          marqueeFg: '#ff2d95',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_air_hockey': {
        const { texture, updater } = createAirHockeyScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x06b6d4,
          accentSecondary: 0xf59e0b,
          bodyColor: 0x0d212b,
          marqueeTitle: 'AIR HOCKEY',
          marqueeBg: '#08202c',
          marqueeFg: '#22d3ee',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_centipede_zap': {
        const { texture, updater } = createCentipedeZapScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x84cc16,
          accentSecondary: 0xc026d3,
          bodyColor: 0x162412,
          marqueeTitle: 'CENTIPEDE ZAP',
          marqueeBg: '#12240c',
          marqueeFg: '#a3e635',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_skee_roll': {
        const { texture, updater } = createSkeeRollScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xf59e0b,
          accentSecondary: 0x22d3ee,
          bodyColor: 0x1f1408,
          marqueeTitle: 'SKEE-ROLL',
          marqueeBg: '#2b1a06',
          marqueeFg: '#fbbf24',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_hoop_shot': {
        const { texture, updater } = createHoopShotScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xfb923c,
          accentSecondary: 0xf8fafc,
          bodyColor: 0x2a1306,
          marqueeTitle: 'HOOP SHOT',
          marqueeBg: '#3b1a07',
          marqueeFg: '#fdba74',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_neon_drift': {
        const { texture, updater } = createNeonDriftScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0xe879f9,
          accentSecondary: 0x22d3ee,
          bodyColor: 0x1a0b24,
          marqueeTitle: 'NEON DRIFT',
          marqueeBg: '#2e1065',
          marqueeFg: '#f0abfc',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'cabinet_wire_runner': {
        const { texture, updater } = createWireRunnerScreenTexture();
        const cabinet = buildArcadeCabinet({
          accentPrimary: 0x22d3ee,
          accentSecondary: 0xfacc15,
          bodyColor: 0x061a22,
          marqueeTitle: 'WIRE RUNNER',
          marqueeBg: '#083344',
          marqueeFg: '#a5f3fc',
          screenTexture: texture,
          isLiveScreen: true,
        });
        registerCabinetScreenUpdater(cabinet, updater);
        return cabinet;
      }
      case 'out_of_order_cabinet': {
        const texture = getOutOfOrderTexture();
        return buildArcadeCabinet({
          accentPrimary: 0x882222,
          accentSecondary: 0x551818,
          bodyColor: 0x18161a,
          marqueeTitle: 'OUT OF ORDER',
          marqueeBg: '#1c0c0c',
          marqueeFg: '#cc4444',
          screenTexture: texture,
          dimmed: true,
          isLiveScreen: false,
        });
      }
      case 'blackjack_table':
        return buildBlackjackTable();
      case 'roulette_table':
        return buildRouletteTable();
      case 'scratch_kiosk': {
        const kiosk = new THREE.Group();
        box(kiosk, .95, 2, .7, 0x331b46, 0, 1, 0);
        box(kiosk, .9, .22, .04, 0x781356, 0, 1.82, .36);
        label(kiosk, 'LUCKY SCRATCH-OFF', .84, .11, 0, 1.82, .39);
        box(kiosk, .72, .62, .045, 0xffbf48, 0, 1.31, .365, true);
        label(kiosk, '★  ★  ★', .62, .2, 0, 1.31, .4, '#93134c');
        box(kiosk, .57, .12, .1, 0xe6a64b, 0, .81, .37);
        box(kiosk, .49, .046, .02, 0x10091a, 0, .81, .42);
        for (const x of [-.44, .44]) {
          box(kiosk, .022, 1.48, .03, 0xff49bb, x, .9, .36, true);
        }
        return kiosk;
      }
      case 'slot_machine': {
        const { texture, updater } = createSlotsScreenTexture();
        const slot = buildSlotMachine(texture);
        registerCabinetScreenUpdater(slot, updater);
        return slot;
      }
      case 'front_counter':
        return buildFrontCounter();
      case 'prize_terminal':
        return buildPrizeTerminal();
      case 'manager_npc':
        return buildManagerNpc();
      case 'claw_machine':
        return buildClawMachine();
      case 'security_guard_npc':
        return buildSecurityGuard();
      case 'maintenance_worker_npc':
        return buildMaintenanceWorker();
      case 'customer_npc':
        return buildCustomerNpc();
      case 'bathroom_stall':
        return buildBathroomStall();
      case 'bar_counter':
        return buildBarCounter();
      case 'bartender_npc':
        return buildBartenderNpc();
      case 'bar_stool':
        return buildBarStool();
      case 'vending_machine':
        return buildVendingMachine();
      case 'arcade_bench':
        return buildArcadeBench();
      case 'potted_plant':
        return buildPottedPlant();
      case 'trash_bin':
        return buildTrashBin();
      case 'neon_pillar':
        return buildNeonPillar();
    }
  }
}
