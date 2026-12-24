import * as THREE from 'three';
import type { DisguiseId } from '../sim/types';
import { DISGUISES, type DisguisePalette } from '../sim/wardrobe';
import { buildHumanoid } from './assets';
import { tvCardKey, type TvCard, type TvFeed } from './tvContent';

export interface TvPlacement {
  id: string;
  /** Screen centre. */
  x: number;
  y: number;
  z: number;
  /** Yaw of the screen's facing direction (0 faces +Z). */
  rotY: number;
}

export const TV_CANVAS_WIDTH = 512;
export const TV_CANVAS_HEIGHT = 288;
export const TV_BEZEL = { width: 1.28, height: 0.76, depth: 0.08 } as const;
const SCREEN_W = 1.2;
const SCREEN_H = 0.675;
const PORTRAIT_SIZE = 0.36;
const PORTRAIT_X = -0.33;
const PORTRAIT_Y = 0.02;

/** The canvas region behind the portrait overlay plane. */
const FRAME = {
  x: (PORTRAIT_X / SCREEN_W + 0.5) * TV_CANVAS_WIDTH - (PORTRAIT_SIZE / SCREEN_W) * TV_CANVAS_WIDTH / 2,
  y: (0.5 - PORTRAIT_Y / SCREEN_H) * TV_CANVAS_HEIGHT - (PORTRAIT_SIZE / SCREEN_H) * TV_CANVAS_HEIGHT / 2,
  w: (PORTRAIT_SIZE / SCREEN_W) * TV_CANVAS_WIDTH,
  h: (PORTRAIT_SIZE / SCREEN_H) * TV_CANVAS_HEIGHT,
};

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
    // Head and torso: from the belt (~0.8 m) to the cap (~1.7 m).
    this.camera.position.set(0, 1.3, 2.0);
    this.camera.lookAt(0, 1.24, 0);
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  render(palette: DisguisePalette): void {
    this.disposeFigure();
    this.figure = buildHumanoid({
      shirt: palette.shirt,
      pants: palette.pants,
      hat: palette.hat,
      accent: palette.accent,
      headwear: 'cap',
    });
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
 * The arcade's wall and pillar TVs. Each TV owns a 512x288 canvas that is
 * redrawn only when its card key changes; wanted cards also show a shared
 * portrait overlay backed by the TvPortraitRenderer's render target.
 */
export class ArcadeTvManager {
  private readonly tvs: TvEntry[] = [];
  private lastPortrait: DisguiseId | null = null;
  private readonly bezelGeometry = new THREE.BoxGeometry(TV_BEZEL.width, TV_BEZEL.height, TV_BEZEL.depth);
  private readonly screenGeometry = new THREE.PlaneGeometry(SCREEN_W, SCREEN_H);
  private readonly overlayGeometry = new THREE.PlaneGeometry(PORTRAIT_SIZE, PORTRAIT_SIZE);
  private readonly mountGeometry = new THREE.BoxGeometry(0.36, 0.22, 0.02);
  private readonly bezelMaterial = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.45, metalness: 0.4 });
  private readonly mountMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2d36, roughness: 0.6, metalness: 0.6 });
  private readonly overlayMaterial: THREE.MeshBasicMaterial;

  constructor(private readonly portrait: TvPortraitRenderer | null) {
    this.overlayMaterial = new THREE.MeshBasicMaterial({ map: portrait?.texture ?? null });
  }

  addTv(placement: TvPlacement): THREE.Group {
    const group = new THREE.Group();
    group.name = placement.id;
    group.position.set(placement.x, placement.y, placement.z);
    group.rotation.y = placement.rotY;

    const bezel = new THREE.Mesh(this.bezelGeometry, this.bezelMaterial);
    bezel.name = 'tv_bezel';
    group.add(bezel);

    const canvas = document.createElement('canvas');
    canvas.width = TV_CANVAS_WIDTH;
    canvas.height = TV_CANVAS_HEIGHT;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const screenMaterial = new THREE.MeshBasicMaterial({ map: texture });
    const screen = new THREE.Mesh(this.screenGeometry, screenMaterial);
    screen.name = 'tv_screen';
    screen.position.z = 0.041;
    group.add(screen);

    const overlay = new THREE.Mesh(this.overlayGeometry, this.overlayMaterial);
    overlay.name = 'tv_portrait';
    overlay.position.set(PORTRAIT_X, PORTRAIT_Y, 0.043);
    overlay.visible = false;
    group.add(overlay);

    // Bracket between the bezel back and its pillar or wall.
    const mount = new THREE.Mesh(this.mountGeometry, this.mountMaterial);
    mount.name = 'tv_mount';
    mount.position.z = -TV_BEZEL.depth / 2 - 0.01;
    group.add(mount);

    this.tvs.push({
      group,
      ctx: canvas.getContext('2d')!,
      texture,
      screenMaterial,
      overlay,
      lastKey: null,
    });
    return group;
  }

  update(feed: TvFeed): void {
    if (feed.portrait !== this.lastPortrait) {
      if (feed.portrait && this.portrait) this.portrait.render(DISGUISES[feed.portrait].palette);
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
    for (const tv of this.tvs) {
      tv.group.removeFromParent();
      tv.texture.dispose();
      tv.screenMaterial.dispose();
    }
    this.tvs.length = 0;
    for (const res of [
      this.bezelGeometry, this.screenGeometry, this.overlayGeometry, this.mountGeometry,
      this.bezelMaterial, this.mountMaterial, this.overlayMaterial,
    ]) res.dispose();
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

  ctx.font = '28px monospace';
  ctx.fillStyle = '#e8ecf5';
  let y = 26 + title.length * 48 + 18;
  for (const text of card.lines) {
    for (const line of wrapText(ctx, text, maxWidth)) {
      if (y + 32 > H) return;
      ctx.fillText(line, 32, y, maxWidth);
      y += 36;
    }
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
