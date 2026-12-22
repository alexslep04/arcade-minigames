import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type AssetId =
  | 'snake_cabinet'
  | 'brick_breaker_cabinet'
  | 'out_of_order_cabinet'
  | 'blackjack_table'
  | 'front_counter'
  | 'prize_terminal'
  | 'manager_npc';

type ScreenUpdater = (dt: number) => void;

const activeScreenUpdaters = new Set<ScreenUpdater>();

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

function createSnakeScreenTexture(): {
  texture: THREE.CanvasTexture;
  updater: ScreenUpdater;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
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

    // Header
    ctx.fillStyle = '#00ff88';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SNAKE', canvas.width / 2, 22);

    // Grid area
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

    // Food
    ctx.fillStyle = '#ff4466';
    ctx.fillRect(
      padX + food.x * cellW + 2,
      padY + food.y * cellH + 2,
      cellW - 4,
      cellH - 4,
    );

    // Snake
    snake.forEach((seg, idx) => {
      ctx.fillStyle = idx === 0 ? '#88ffbb' : '#00dd66';
      ctx.fillRect(
        padX + seg.x * cellW + 1.5,
        padY + seg.y * cellH + 1.5,
        cellW - 3,
        cellH - 3,
      );
    });

    // Blinking prompt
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
    if (stepAccum < 0.14) {
      return;
    }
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
      if (snake.length > 9) {
        snake.pop();
      }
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
  const ctx = canvas.getContext('2d')!;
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

    // Bricks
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

    // Paddle
    ctx.fillStyle = '#ff2a9d';
    ctx.fillRect(paddleX - 24, 154, 48, 8);

    // Ball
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

    // Smooth auto-tracking paddle
    paddleX += (ballX - paddleX) * Math.min(1, dt * 8);
    paddleX = Math.max(36, Math.min(canvas.width - 36, paddleX));

    // Simple brick hit check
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
    if (remaining <= 4) {
      resetBricks();
    }

    renderAccum += dt;
    if (renderAccum >= 1 / 24) {
      renderAccum = 0;
      draw();
    }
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

  // Subtle scanlines
  ctx.fillStyle = 'rgba(255, 60, 60, 0.08)';
  for (let y = 0; y < canvas.height; y += 6) {
    ctx.fillRect(0, y, canvas.width, 2);
  }

  // Warning box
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
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, canvas.width / 2, canvas.height / 2 + 1);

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

  // Subtle felt border arc
  ctx.strokeStyle = 'rgba(218, 178, 76, 0.7)';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

  ctx.fillStyle = 'rgba(235, 200, 100, 0.85)';
  ctx.font = 'bold 20px serif';
  ctx.textAlign = 'center';
  ctx.fillText('BLACKJACK PAYS 3 TO 2', canvas.width / 2, 84);

  ctx.font = 'bold 14px serif';
  ctx.fillStyle = 'rgba(235, 200, 100, 0.65)';
  ctx.fillText('DEALER STANDS ON ALL 17s', canvas.width / 2, 110);

  // Betting circles
  const positions = [146, 256, 366];
  ctx.strokeStyle = '#e6c15a';
  ctx.lineWidth = 3;
  for (const x of positions) {
    ctx.beginPath();
    ctx.arc(x, 182, 26, 0, Math.PI * 2);
    ctx.stroke();
  }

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

function buildArcadeCabinet(options: {
  accentPrimary: number;
  accentSecondary: number;
  bodyColor: number;
  marqueeTitle: string;
  marqueeBg: string;
  marqueeFg: string;
  screenTexture: THREE.Texture;
  dimmed?: boolean;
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

  // Screen bezel & animated display
  const screenMat = new THREE.MeshBasicMaterial({ map: options.screenTexture });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.54), screenMat);
  screen.position.set(0, 1.34, 0.315);
  screen.rotation.x = -0.18;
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

  // Pedestal legs
  for (const x of [-0.75, 0.75]) {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.22, 0.78, 12),
      woodMat,
    );
    leg.position.set(x, 0.39, 0);
    group.add(leg);

    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.23, 0.23, 0.05, 12),
      goldMat,
    );
    ring.position.set(x, 0.03, 0);
    group.add(ring);
  }

  // Outer wooden table body
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.16, 1.26), woodMat);
  frame.position.set(0, 0.84, 0);
  group.add(frame);

  // Gold trim rail around outer perimeter
  const goldRailFront = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.04, 0.04),
    goldMat,
  );
  goldRailFront.position.set(0, 0.91, 0.63);
  group.add(goldRailFront);

  const goldRailBack = goldRailFront.clone();
  goldRailBack.position.set(0, 0.91, -0.63);
  group.add(goldRailBack);

  const goldRailLeft = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.04, 1.3),
    goldMat,
  );
  goldRailLeft.position.set(-1.18, 0.91, 0);
  group.add(goldRailLeft);

  const goldRailRight = goldRailLeft.clone();
  goldRailRight.position.set(1.18, 0.91, 0);
  group.add(goldRailRight);

  // Green felt playing surface
  const feltTex = createBlackjackFeltTexture();
  const felt = new THREE.Mesh(
    new THREE.PlaneGeometry(2.14, 1.06),
    new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.9,
      metalness: 0.0,
    }),
  );
  felt.rotation.x = -Math.PI / 2;
  felt.position.set(0, 0.925, 0);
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
  pCtx.fillText('LUCKY LOUNGE', 128, 42);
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
  placard.position.set(-0.78, 1.02, -0.36);
  placard.rotation.x = -0.15;
  group.add(placard);

  // Small decorative chip stack
  const chipColors = [0xd62828, 0xf77f00, 0x003049];
  chipColors.forEach((color, idx) => {
    const stack = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.06 + idx * 0.02, 12),
      new THREE.MeshStandardMaterial({ color, roughness: 0.4 }),
    );
    stack.position.set(0.74 + idx * 0.1, 0.95 + idx * 0.01, -0.32);
    group.add(stack);
  });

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

  // Main body
  const body = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.96, 0.9), baseMat);
  body.position.set(0, 0.48, 0);
  group.add(body);

  // Countertop slab
  const top = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.1, 1.04), topMat);
  top.position.set(0, 1.01, 0);
  group.add(top);

  // Neon trim strips across front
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

  // Pedestal base
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.9, 0.64), bodyMat);
  base.position.set(0, 0.45, 0);
  group.add(base);

  // Upper kiosk hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.72, 0.56), bodyMat);
  hood.position.set(0, 1.26, -0.02);
  group.add(hood);

  // Screen
  const screenTex = createPrizeTerminalScreenTexture();
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.52),
    new THREE.MeshBasicMaterial({ map: screenTex }),
  );
  screen.position.set(0, 1.26, 0.27);
  screen.rotation.x = -0.1;
  group.add(screen);

  // Side accent bars
  for (const side of [-1, 1]) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 1.56, 0.04),
      goldTrim,
    );
    bar.position.set(side * 0.42, 0.82, 0.28);
    group.add(bar);
  }

  // Ticket dispenser slot glow
  const slot = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.06, 0.04),
    cyanTrim,
  );
  slot.position.set(0, 0.72, 0.32);
  group.add(slot);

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

  // Legs
  for (const x of [-0.12, 0.12]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.74, 0.18), pantsMat);
    leg.position.set(x, 0.37, 0);
    group.add(leg);
  }

  // Torso
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.6, 0.26),
    shirtMat,
  );
  torso.position.set(0, 1.04, 0);
  group.add(torso);

  // Tie
  const tie = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.36, 0.03), tieMat);
  tie.position.set(0, 1.06, 0.14);
  group.add(tie);

  // Nametag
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

  // Arms
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.52, 0.16),
      shirtMat,
    );
    arm.position.set(side * 0.32, 1.04, 0.04);
    arm.rotation.x = -0.25;
    group.add(arm);
  }

  // Head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.3), skinMat);
  head.position.set(0, 1.52, 0);
  group.add(head);

  // Hair cap
  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.32), hairMat);
  hair.position.set(0, 1.66, -0.01);
  group.add(hair);

  // Eyes
  for (const x of [-0.07, 0.07]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.02), eyeMat);
    eye.position.set(x, 1.54, 0.155);
    group.add(eye);
  }

  // Subtle unimpressed mouth line
  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.02, 0.02),
    eyeMat,
  );
  mouth.position.set(0, 1.44, 0.155);
  group.add(mouth);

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
        activeScreenUpdaters.add(updater);
        return buildArcadeCabinet({
          accentPrimary: 0x00ff66,
          accentSecondary: 0x88ffaa,
          bodyColor: 0x161b24,
          marqueeTitle: 'SNAKE',
          marqueeBg: '#062612',
          marqueeFg: '#00ff66',
          screenTexture: texture,
        });
      }
      case 'brick_breaker_cabinet': {
        const { texture, updater } = createBrickBreakerScreenTexture();
        activeScreenUpdaters.add(updater);
        return buildArcadeCabinet({
          accentPrimary: 0x00e5ff,
          accentSecondary: 0xff2a9d,
          bodyColor: 0x1a1528,
          marqueeTitle: 'BRICK BREAKER',
          marqueeBg: '#1c092a',
          marqueeFg: '#00e5ff',
          screenTexture: texture,
        });
      }
      case 'out_of_order_cabinet': {
        const texture = createOutOfOrderTexture();
        return buildArcadeCabinet({
          accentPrimary: 0x882222,
          accentSecondary: 0x551818,
          bodyColor: 0x18161a,
          marqueeTitle: 'OUT OF ORDER',
          marqueeBg: '#1c0c0c',
          marqueeFg: '#cc4444',
          screenTexture: texture,
          dimmed: true,
        });
      }
      case 'blackjack_table':
        return buildBlackjackTable();
      case 'front_counter':
        return buildFrontCounter();
      case 'prize_terminal':
        return buildPrizeTerminal();
      case 'manager_npc':
        return buildManagerNpc();
    }
  }
}
