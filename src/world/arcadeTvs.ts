import * as THREE from 'three';
import type { DisguiseId } from '../sim/types';
import { DISGUISES, type DisguisePalette } from '../sim/wardrobe';
import { buildHumanoid } from './assets';
import { keepLit } from './lighting';
import { tvCardKey, type TvCard, type TvFeed } from './tvContent';

/**
 * A TV mount. A `ceiling_pair` hangs two screens back to back (facing `rotY`
 * and `rotY + PI`) from a drop pole, centred at `screenY`; a `wall_arm` holds
 * one screen centred at (x, y, z) facing `rotY` (0 faces +Z), its arm
 * reaching back to a wall plate WALL_PLATE_FACE metres behind the screen.
 */
export type TvMount =
  | { id: string; kind: 'ceiling_pair'; x: number; z: number; rotY: number; screenY: number }
  | { id: string; kind: 'wall_arm'; x: number; y: number; z: number; rotY: number };

/** One screen's centre and facing yaw, before the downward tilt. */
export interface TvScreenPose {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export const TV_CANVAS_WIDTH = 512;
export const TV_CANVAS_HEIGHT = 288;
/** Visible screen, 16:9 like the 512x288 canvas. */
export const TV_SCREEN = { width: 1.5, height: 0.85 } as const;
/** Bezel border and depth: the glossy black bezel box is 1.58 x 0.93 x 0.06. */
export const TV_BEZEL = { border: 0.04, depth: 0.06 } as const;
export const TV_BEZEL_WIDTH = TV_SCREEN.width + 2 * TV_BEZEL.border;
export const TV_BEZEL_HEIGHT = TV_SCREEN.height + 2 * TV_BEZEL.border;
/** Every screen is pitched down toward the floor by this much. */
export const TV_TILT_RAD = 8 * Math.PI / 180;
/** The ceiling the drop poles hang from (matches scene ROOM_HEIGHT). */
export const TV_CEILING_Y = 5.0;
/** Distance from a pair's pole axis to each screen centre (back-to-back gap). */
const PAIR_OFFSET = 0.2;
const YOKE = { y: 0.5, width: 0.08, height: 0.05, depth: 2 * PAIR_OFFSET + 0.06 } as const;
/** Housing top-rear (after tilt) up to the yoke underside, one link per screen. */
const LINK = { bottom: 0.29, z: PAIR_OFFSET - 0.03 } as const;
const POLE_RADIUS = 0.03;
/**
 * Wall arm: the plate's front face sits this far behind the screen centre, so
 * a wall-arm screen centre goes WALL_PLATE_FACE + 0.02 (plate depth) out from
 * the wall face for the plate to sit flush on it.
 */
const WALL_PLATE_FACE = 0.31;
const WALL_ARM_LENGTH = 0.25;
const HOUSING = { width: 1.2, height: 0.6, depth: 0.08 } as const;
const SCREEN_Z = TV_BEZEL.depth / 2 + 0.001;
const SCREEN_W = TV_SCREEN.width;
const SCREEN_H = TV_SCREEN.height;
/** The portrait overlay, scaled 1.25x with the screen (was 0.36 on a 1.2 m screen). */
const PORTRAIT_SIZE = 0.45;
const PORTRAIT_X = -0.4125;
const PORTRAIT_Y = 0.025;
const BOTTOM_BORDER_Y = -(SCREEN_H / 2 + TV_BEZEL.border / 2);

/** The canvas region behind the portrait overlay plane. */
const FRAME = {
  x: (PORTRAIT_X / SCREEN_W + 0.5) * TV_CANVAS_WIDTH - (PORTRAIT_SIZE / SCREEN_W) * TV_CANVAS_WIDTH / 2,
  y: (0.5 - PORTRAIT_Y / SCREEN_H) * TV_CANVAS_HEIGHT - (PORTRAIT_SIZE / SCREEN_H) * TV_CANVAS_HEIGHT / 2,
  w: (PORTRAIT_SIZE / SCREEN_W) * TV_CANVAS_WIDTH,
  h: (PORTRAIT_SIZE / SCREEN_H) * TV_CANVAS_HEIGHT,
};

/** Each screen of a mount, in build order: a pair's front (rotY) then back (rotY + PI). */
export function tvMountScreens(mount: TvMount): TvScreenPose[] {
  if (mount.kind === 'wall_arm') return [{ x: mount.x, y: mount.y, z: mount.z, rotY: mount.rotY }];
  const dx = Math.sin(mount.rotY) * PAIR_OFFSET;
  const dz = Math.cos(mount.rotY) * PAIR_OFFSET;
  return [
    { x: mount.x + dx, y: mount.screenY, z: mount.z + dz, rotY: mount.rotY },
    { x: mount.x - dx, y: mount.screenY, z: mount.z - dz, rotY: mount.rotY + Math.PI },
  ];
}

function disposeTree(root: THREE.Object3D): void {
  const resources = new Set<{ dispose: () => void }>();
  root.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    resources.add(obj.geometry);
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) resources.add(mat);
  });
  for (const res of resources) res.dispose();
}

/**
 * Portrait-only headwear keyed by disguise id: the hat (or face piece) is what
 * tells the disguises apart on a WANTED poster. Head box: 0.3 m wide, centre
 * y 1.46, top y 1.61, face at z 0.14; no hair or hat face may lie within 1 cm
 * of a parallel head face it overlaps (`hair` / `hat_crown` meshes). Every mesh
 * owns its geometry and material, so disposing the figure frees it all.
 */
export function buildPortraitHeadwear(id: DisguiseId, palette: DisguisePalette): THREE.Group {
  const group = new THREE.Group();
  group.name = 'portrait_headwear';
  group.userData.disguiseId = id;
  const mat = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const add = (geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number, name = '') => {
    const mesh = new THREE.Mesh(geometry, mat(color));
    mesh.name = name;
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  switch (id) {
    case 'default': // Baseball cap.
      add(new THREE.BoxGeometry(0.32, 0.11, 0.3), palette.hat, 0, 1.63, 0, 'hat_crown');
      add(new THREE.BoxGeometry(0.28, 0.03, 0.14), palette.hat, 0, 1.59, 0.18);
      break;
    case 'trench_coat': // Fedora: wide brim, pinched crown, dark band.
      add(new THREE.CylinderGeometry(0.3, 0.3, 0.025, 20), palette.hat, 0, 1.62, 0);
      add(new THREE.CylinderGeometry(0.15, 0.17, 0.15, 20), palette.hat, 0, 1.7, 0, 'hat_crown');
      add(new THREE.CylinderGeometry(0.172, 0.172, 0.035, 20), palette.accent, 0, 1.645, 0);
      break;
    case 'neon_shades': // Sweatband and wrap-around shades.
      add(new THREE.BoxGeometry(0.32, 0.05, 0.3), palette.hat, 0, 1.57, 0, 'hat_crown');
      add(new THREE.BoxGeometry(0.29, 0.06, 0.02), palette.accent, 0, 1.48, 0.155);
      break;
    case 'chef_hat': // Toque: tall band with a puffed top.
      add(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 20), palette.hat, 0, 1.67, 0, 'hat_crown');
      add(new THREE.SphereGeometry(0.13, 16, 10), palette.hat, 0, 1.75, 0);
      add(new THREE.CylinderGeometry(0.155, 0.155, 0.03, 20), palette.accent, 0, 1.62, 0);
      break;
    case 'tourist_shirt': // Bucket hat: sloped crown and drooping brim.
      add(new THREE.CylinderGeometry(0.13, 0.17, 0.12, 20), palette.hat, 0, 1.67, 0, 'hat_crown');
      add(new THREE.CylinderGeometry(0.2, 0.25, 0.04, 20), palette.hat, 0, 1.6, 0);
      add(new THREE.CylinderGeometry(0.171, 0.171, 0.03, 20), palette.accent, 0, 1.63, 0);
      break;
    case 'fake_mustache': // Slicked hair and a bushy fake mustache.
      add(new THREE.BoxGeometry(0.32, 0.06, 0.31), palette.hat, 0, 1.63, -0.005, 'hair');
      add(new THREE.BoxGeometry(0.16, 0.035, 0.03), palette.accent, 0, 1.41, 0.15);
      break;
    case 'mascot_head': { // Giant token head: a coin disc facing forward with a rim.
      const coin = add(new THREE.CylinderGeometry(0.27, 0.27, 0.34, 28), palette.hat, 0, 1.47, 0, 'hat_crown');
      coin.rotation.x = Math.PI / 2;
      add(new THREE.TorusGeometry(0.27, 0.025, 8, 28), palette.accent, 0, 1.47, 0.17);
      add(new THREE.BoxGeometry(0.06, 0.06, 0.02), 0x111111, -0.08, 1.5, 0.175);
      add(new THREE.BoxGeometry(0.06, 0.06, 0.02), 0x111111, 0.08, 1.5, 0.175);
      break;
    }
  }
  return group;
}

/** The shared character body in a disguise palette, wearing that disguise's headwear. */
export function buildPortraitFigure(palette: DisguisePalette, id: DisguiseId): THREE.Group {
  const figure = buildHumanoid({
    shirt: palette.shirt,
    pants: palette.pants,
    hat: palette.hat,
    accent: palette.accent,
    headwear: 'none',
  });
  figure.add(buildPortraitHeadwear(id, palette));
  return figure;
}

/**
 * Renders the shared character body, dressed in a disguise palette, into one
 * 256x256 render target. Called once per wanted-outfit change, never per frame.
 */
export class TvPortraitRenderer {
  readonly target = new THREE.WebGLRenderTarget(256, 256);
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
  figure: THREE.Group | null = null;

  constructor(
    private readonly renderer: Pick<THREE.WebGLRenderer, 'setRenderTarget' | 'render' | 'getRenderTarget'>,
  ) {
    this.scene.background = new THREE.Color(0xb8b0a0);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x5a4a3a, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(1.2, 2.4, 2.6);
    this.scene.add(key);
    // Head and torso: from the belt (~0.8 m) to the top of the tallest
    // disguise headwear (the chef toque, ~1.88 m).
    this.camera.position.set(0, 1.36, 2.1);
    this.camera.lookAt(0, 1.32, 0);
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  render(palette: DisguisePalette, disguiseId: DisguiseId = 'default'): void {
    this.disposeFigure();
    this.figure = buildPortraitFigure(palette, disguiseId);
    this.scene.add(this.figure);
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(previous);
  }

  dispose(): void {
    this.disposeFigure();
    this.target.dispose();
  }

  private disposeFigure(): void {
    if (!this.figure) return;
    this.scene.remove(this.figure);
    disposeTree(this.figure);
    this.figure = null;
  }
}

/** Adds a named mesh at a local position under `parent` and returns it. */
function addMesh(
  parent: THREE.Object3D,
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

interface TvEntry {
  group: THREE.Group;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  screenMaterial: THREE.MeshBasicMaterial;
  overlay: THREE.Mesh;
  lastKey: string | null;
}

/** Wraps `text` into lines no wider than `maxWidth` at the context's current font. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The arcade's ceiling-hung and wall-arm TVs. Each screen owns a 512x288
 * canvas that is redrawn only when its card key changes; wanted cards also
 * show a shared portrait overlay backed by the TvPortraitRenderer's render
 * target. Every other geometry and material is created once per manager.
 */
export class ArcadeTvManager {
  private readonly tvs: TvEntry[] = [];
  private readonly mounts: THREE.Group[] = [];
  private lastPortrait: DisguiseId | null = null;
  private readonly geometries = {
    bezel: new THREE.BoxGeometry(TV_BEZEL_WIDTH, TV_BEZEL_HEIGHT, TV_BEZEL.depth),
    screen: new THREE.PlaneGeometry(SCREEN_W, SCREEN_H),
    overlay: new THREE.PlaneGeometry(PORTRAIT_SIZE, PORTRAIT_SIZE),
    housing: new THREE.BoxGeometry(HOUSING.width, HOUSING.height, HOUSING.depth),
    vent: new THREE.BoxGeometry(0.9, 0.025, 0.004),
    badge: new THREE.PlaneGeometry(0.12, 0.03),
    led: new THREE.BoxGeometry(0.012, 0.012, 0.012),
    /** Unit-height pole, scaled to each drop. */
    pole: new THREE.CylinderGeometry(POLE_RADIUS, POLE_RADIUS, 1, 12),
    canopy: new THREE.CylinderGeometry(0.09, 0.09, 0.03, 16),
    yoke: new THREE.BoxGeometry(YOKE.width, YOKE.height, YOKE.depth),
    link: new THREE.BoxGeometry(0.05, YOKE.y - YOKE.height / 2 - LINK.bottom, 0.04),
    plate: new THREE.BoxGeometry(0.3, 0.3, 0.02),
    arm: new THREE.BoxGeometry(0.06, 0.06, WALL_ARM_LENGTH),
  };
  private readonly materials = {
    bezel: new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.25, metalness: 0.3 }),
    glass: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, depthWrite: false }),
    housing: new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.6, metalness: 0.2 }),
    vent: new THREE.MeshStandardMaterial({ color: 0x030304, roughness: 0.9, metalness: 0 }),
    badge: new THREE.MeshBasicMaterial({ color: 0x9aa0ab }),
    led: new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2020, emissiveIntensity: 1.6 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x2a2d36, roughness: 0.5, metalness: 0.7 }),
    overlay: new THREE.MeshBasicMaterial(),
  };

  constructor(private readonly portrait: TvPortraitRenderer | null) {
    this.materials.overlay.map = portrait?.texture ?? null;
    keepLit(this.materials.overlay);
  }

  /**
   * Builds a mount group (named `mount.id`) with its screens, named `tv_<n>`
   * in the order they join the internal list (the order `update` reads cards).
   */
  addMount(mount: TvMount): THREE.Group {
    const group = new THREE.Group();
    group.name = mount.id;
    const g = this.geometries;
    const m = this.materials;
    const add = addMesh.bind(null, group);

    if (mount.kind === 'ceiling_pair') {
      group.position.set(mount.x, mount.screenY, mount.z);
      group.rotation.y = mount.rotY;
      const poleBottom = YOKE.y + YOKE.height / 2;
      const poleTop = TV_CEILING_Y - mount.screenY;
      const pole = add('tv_pole', g.pole, m.metal, 0, (poleTop + poleBottom) / 2, 0);
      pole.scale.y = poleTop - poleBottom;
      add('tv_canopy', g.canopy, m.metal, 0, poleTop - 0.015, 0);
      add('tv_yoke', g.yoke, m.metal, 0, YOKE.y, 0);
      const linkY = (LINK.bottom + YOKE.y - YOKE.height / 2) / 2;
      add('tv_link', g.link, m.metal, 0, linkY, LINK.z);
      add('tv_link', g.link, m.metal, 0, linkY, -LINK.z);
      group.add(this.buildScreen(0, PAIR_OFFSET, 0));
      group.add(this.buildScreen(0, -PAIR_OFFSET, Math.PI));
    } else {
      group.position.set(mount.x, mount.y, mount.z);
      group.rotation.y = mount.rotY;
      add('tv_wall_plate', g.plate, m.metal, 0, 0, -WALL_PLATE_FACE - 0.01);
      add('tv_arm', g.arm, m.metal, 0, 0, -WALL_PLATE_FACE + WALL_ARM_LENGTH / 2);
      group.add(this.buildScreen(0, 0, 0));
    }
    this.mounts.push(group);
    return group;
  }

  /** One screen unit facing local +Z after `yaw`, pitched down by TV_TILT_RAD about its centre. */
  private buildScreen(x: number, z: number, yaw: number): THREE.Group {
    const g = this.geometries;
    const m = this.materials;
    const unit = new THREE.Group();
    unit.name = `tv_${this.tvs.length}`;
    unit.position.set(x, 0, z);
    unit.rotation.set(TV_TILT_RAD, yaw, 0, 'YXZ');
    const add = addMesh.bind(null, unit);

    add('tv_bezel', g.bezel, m.bezel, 0, 0, 0);

    const canvas = document.createElement('canvas');
    canvas.width = TV_CANVAS_WIDTH;
    canvas.height = TV_CANVAS_HEIGHT;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const screenMaterial = new THREE.MeshBasicMaterial({ map: texture });
    keepLit(screenMaterial);
    add('tv_screen', g.screen, screenMaterial, 0, 0, SCREEN_Z);

    const overlay = add('tv_portrait', g.overlay, m.overlay, PORTRAIT_X, PORTRAIT_Y, SCREEN_Z + 0.001);
    overlay.visible = false;
    add('tv_glass', g.screen, m.glass, 0, 0, SCREEN_Z + 0.002);

    const housingZ = -TV_BEZEL.depth / 2 - HOUSING.depth / 2;
    add('tv_housing', g.housing, m.housing, 0, 0, housingZ);
    for (let k = 0; k < 5; k++) {
      add('tv_vent', g.vent, m.vent, 0, -0.2 + k * 0.1, housingZ - HOUSING.depth / 2 - 0.002);
    }
    add('tv_badge', g.badge, m.badge, 0, BOTTOM_BORDER_Y, SCREEN_Z);
    add('tv_led', g.led, m.led, TV_SCREEN.width / 2 - 0.04, BOTTOM_BORDER_Y, TV_BEZEL.depth / 2 + 0.003);

    this.tvs.push({
      group: unit,
      ctx: canvas.getContext('2d')!,
      texture,
      screenMaterial,
      overlay,
      lastKey: null,
    });
    return unit;
  }

  update(feed: TvFeed): void {
    if (feed.portrait !== this.lastPortrait) {
      if (feed.portrait && this.portrait) {
        this.portrait.render(DISGUISES[feed.portrait].palette, feed.portrait);
      }
      this.lastPortrait = feed.portrait;
    }
    this.tvs.forEach((tv, i) => {
      const card = feed.cards[i];
      if (!card) return;
      tv.overlay.visible = card.kind === 'wanted' && this.portrait !== null;
      const key = tvCardKey(card);
      if (key === tv.lastKey) return;
      tv.lastKey = key;
      if (card.kind === 'wanted') drawWantedCard(tv.ctx, card, this.portrait !== null);
      else drawInfoCard(tv.ctx, card);
      tv.texture.needsUpdate = true;
    });
  }

  dispose(): void {
    for (const mount of this.mounts) mount.removeFromParent();
    this.mounts.length = 0;
    for (const tv of this.tvs) {
      tv.texture.dispose();
      tv.screenMaterial.dispose();
    }
    this.tvs.length = 0;
    for (const res of [...Object.values(this.geometries), ...Object.values(this.materials)]) res.dispose();
    this.portrait?.dispose();
  }
}

function drawInfoCard(ctx: CanvasRenderingContext2D, card: TvCard): void {
  const W = TV_CANVAS_WIDTH;
  const H = TV_CANVAS_HEIGHT;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#161b2e');
  bg.addColorStop(1, '#05060c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = card.accent;
  ctx.fillRect(0, 0, W, 10);
  ctx.fillRect(0, 0, 12, H);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const maxWidth = W - 60;
  ctx.font = 'bold 44px monospace';
  const title = wrapText(ctx, card.title, maxWidth).slice(0, 2);
  title.forEach((line, i) => ctx.fillText(line, 32, 26 + i * 48, maxWidth));

  ctx.fillStyle = '#e8ecf5';
  let y = 26 + title.length * 48 + 18;
  // Body text steps down a size when the wrapped lines would run off the screen.
  let lines: string[] = [];
  let step = 0;
  for (const size of [28, 22]) {
    ctx.font = `${size}px monospace`;
    lines = card.lines.flatMap(text => wrapText(ctx, text, maxWidth));
    step = size + 8;
    if (y + (lines.length - 1) * step + size + 4 <= H) break;
  }
  for (const line of lines) {
    if (y + step - 4 > H) return;
    ctx.fillText(line, 32, y, maxWidth);
    y += step;
  }
}

function drawWantedCard(ctx: CanvasRenderingContext2D, card: TvCard, hasPortrait: boolean): void {
  const W = TV_CANVAS_WIDTH;
  const H = TV_CANVAS_HEIGHT;
  ctx.fillStyle = '#a3001a';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, W - 12, H - 12);

  // Portrait frame; the overlay plane covers its inside.
  ctx.fillStyle = '#2a0006';
  ctx.fillRect(FRAME.x - 6, FRAME.y - 6, FRAME.w + 12, FRAME.h + 12);
  if (!hasPortrait) {
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 96px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', FRAME.x + FRAME.w / 2, FRAME.y + FRAME.h / 2);
  }

  const colX = FRAME.x + FRAME.w + 18;
  const colW = W - colX - 20;
  const centre = colX + colW / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff1c1';
  ctx.font = 'bold 64px monospace';
  ctx.fillText(card.title, centre, 22, colW);

  ctx.font = 'bold 22px monospace';
  let y = 104;
  card.lines.forEach((text, i) => {
    ctx.fillStyle = i === 0 ? '#ffffff' : '#ffd166';
    for (const line of wrapText(ctx, text, colW)) {
      if (y + 24 > H - 14) return;
      ctx.fillText(line, centre, y, colW);
      y += 27;
    }
    y += 6;
  });
}
