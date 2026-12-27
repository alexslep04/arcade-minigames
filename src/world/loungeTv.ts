import * as THREE from 'three';
import { DRINKS } from '../sim/config';
import { LOUNGE_SLIDE_SECONDS, loungeSlideKey, type LoungeSlide } from './loungeTvContent';

/** Visible screen, 16:9 like the canvas: about 2.6 m wide (spec 4.10). */
export const LOUNGE_TV_SCREEN = { width: 2.6, height: 1.4625 } as const;
const CANVAS_W = 1024;
const CANVAS_H = 576;
const BEZEL = 0.05;
const DEPTH = 0.06;

const LEAGUE_RESULTS: readonly string[] = [
  'NEON PADDLERS 11 - 7 BIT CRUSHERS',
  'TOKEN TAPPERS 9 - 11 GLITCH CITY',
  'PIXEL PIRATES 11 - 4 HIGH SCORERS',
];
const LEAGUE_TICKER = 'STANDINGS  GLITCH CITY 8-1  •  NEON PADDLERS 7-2  •  PIXEL PIRATES 5-4  •  TOKEN TAPPERS 2-7';

const formatPrice = (cents: number) => (cents === 0 ? 'FREE' : `$${(cents / 100).toFixed(2)}`);

/**
 * The Token Tap lounge's big wall TV: a flush-mounted screen facing local +Z,
 * its back at local z = 0. `update` advances a slide every
 * LOUNGE_SLIDE_SECONDS and redraws the canvas only when the slide index or
 * the shown slide's content changes. `dispose` frees every GPU resource.
 * Another TV can show the same picture with `screenMaterial`, at no redraw of its own.
 */
export class LoungeTv {
  readonly object = new THREE.Group();
  readonly screenMaterial: THREE.MeshBasicMaterial;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private elapsed = 0;
  private lastIndex = -1;
  private lastKey: string | null = null;
  private disposed = false;

  constructor() {
    this.object.name = 'lounge_tv';
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    this.ctx = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    const { width, height } = LOUNGE_TV_SCREEN;
    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(width + 2 * BEZEL, height + 2 * BEZEL, DEPTH),
      new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.25, metalness: 0.4 }),
    );
    bezel.name = 'lounge_tv_bezel';
    bezel.position.z = DEPTH / 2;
    this.screenMaterial = new THREE.MeshBasicMaterial({ map: this.texture });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.screenMaterial);
    screen.name = 'lounge_tv_screen';
    screen.position.z = DEPTH + 0.001;
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.012, 0.004),
      new THREE.MeshBasicMaterial({ color: 0x39ff88 }),
    );
    led.position.set(width / 2 - 0.05, -height / 2 - BEZEL / 2, DEPTH + 0.002);
    this.object.add(bezel, screen, led);
  }

  update(dt: number, slides: readonly LoungeSlide[]): void {
    if (this.disposed || slides.length === 0) return;
    if (dt > 0) this.elapsed += dt;
    const index = Math.floor(this.elapsed / LOUNGE_SLIDE_SECONDS) % slides.length;
    const slide = slides[index];
    const key = loungeSlideKey(slide);
    if (index === this.lastIndex && key === this.lastKey) return;
    this.lastIndex = index;
    this.lastKey = key;
    drawSlide(this.ctx, slide, index, slides.length);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.object.removeFromParent();
    this.object.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    });
    this.texture.dispose();
  }
}

function drawSlide(ctx: CanvasRenderingContext2D, slide: LoungeSlide, index: number, count: number): void {
  const accent = { scores: '#ffd166', league: '#00e5ff', specials: '#ffa630', ad: '#ff5ca8' }[slide.kind];
  const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
  bg.addColorStop(0, '#1d1018');
  bg.addColorStop(1, '#07050a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, CANVAS_W, 14);
  ctx.fillRect(0, CANVAS_H - 56, CANVAS_W, 4);

  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.font = 'bold 72px monospace';
  const title = {
    scores: "TONIGHT'S HIGH SCORES",
    league: 'PIXEL PONG LEAGUE',
    specials: 'TOKEN TAP SPECIALS',
    ad: 'HELP WANTED',
  }[slide.kind];
  ctx.fillText(title, CANVAS_W / 2, 48, CANVAS_W - 80);

  switch (slide.kind) {
    case 'scores': {
      const medals = ['#ffd166', '#d9e2ec', '#e3925b'];
      ctx.font = 'bold 54px monospace';
      if (slide.rows.length === 0) {
        ctx.fillStyle = '#e8ecf5';
        ctx.fillText('NO SCORES YET', CANVAS_W / 2, 250);
        break;
      }
      slide.rows.forEach(({ name, record }, i) => {
        const y = 170 + i * 104;
        ctx.fillStyle = medals[i] ?? '#e8ecf5';
        ctx.textAlign = 'left';
        ctx.fillText(`${i + 1}. ${name.toUpperCase()}`, 70, y, 640);
        ctx.textAlign = 'right';
        ctx.fillText(String(record), CANVAS_W - 70, y, 260);
      });
      break;
    }
    case 'league': {
      ctx.fillStyle = '#e8ecf5';
      ctx.font = 'bold 46px monospace';
      LEAGUE_RESULTS.forEach((line, i) => ctx.fillText(line, CANVAS_W / 2, 170 + i * 82, CANVAS_W - 100));
      ctx.fillStyle = accent;
      ctx.font = 'bold 30px monospace';
      ctx.fillText(LEAGUE_TICKER, CANVAS_W / 2, 440, CANVAS_W - 60);
      break;
    }
    case 'specials': {
      ctx.font = 'bold 50px monospace';
      Object.values(DRINKS).forEach(({ name, costCents }, i) => {
        const y = 170 + i * 92;
        ctx.fillStyle = '#e8ecf5';
        ctx.textAlign = 'left';
        ctx.fillText(name.toUpperCase(), 70, y, 680);
        ctx.fillStyle = accent;
        ctx.textAlign = 'right';
        ctx.fillText(formatPrice(costCents), CANVAS_W - 70, y, 220);
      });
      ctx.textAlign = 'center';
      ctx.fillStyle = '#c9b8a6';
      ctx.font = '32px monospace';
      ctx.fillText('ORDER AT THE BAR', CANVAS_W / 2, 446);
      break;
    }
    case 'ad': {
      ctx.fillStyle = '#e8ecf5';
      ctx.font = 'bold 46px monospace';
      ctx.fillText('EXTRA JOBS POSTED EVERY SHIFT', CANVAS_W / 2, 180, CANVAS_W - 100);
      ctx.fillText('SEE THE JOB BOARD', CANVAS_W / 2, 262, CANVAS_W - 100);
      ctx.fillText('BY THE MANAGER BOOTH', CANVAS_W / 2, 330, CANVAS_W - 100);
      ctx.fillStyle = accent;
      ctx.font = '32px monospace';
      ctx.fillText('PAY TO WORK. WORK TO PAY.', CANVAS_W / 2, 446, CANVAS_W - 100);
      break;
    }
  }

  // Carousel dots and the channel bug.
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8a7f99';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('TOKEN TAP TV', 36, CANVAS_H - 40);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = i === index ? accent : '#3a3342';
    ctx.beginPath();
    ctx.arc(CANVAS_W - 40 - (count - 1 - i) * 30, CANVAS_H - 26, 9, 0, Math.PI * 2);
    ctx.fill();
  }
}
