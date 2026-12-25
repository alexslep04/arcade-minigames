import * as THREE from 'three';
import type { JobBoardView } from '../ui/jobBoardModel';
import { jobBoardFaceLines, type JobBoardFaceLine, type JobBoardFaceTag } from '../ui/jobBoardFaceModel';

/** The wall board's outer size in metres; its face is local +Z. */
export const JOB_BOARD_SIZE = { width: 2.4, height: 1.4, depth: 0.06 } as const;

const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 700; // 500 px per metre, like the board's 2.4 x 1.4 m
const FRAME_M = 0.05;

export type JobBoardDraw = (
  ctx: CanvasRenderingContext2D,
  lines: readonly JobBoardFaceLine[],
  view: JobBoardView,
  size: { width: number; height: number },
) => void;

const TAG_COLORS: Record<JobBoardFaceTag, string> = {
  OPEN: '#ffd166',
  CARRYING: '#00e5ff',
  DONE: '#00ff88',
  FAILED: '#ff5c77',
};

/** Splits `text` into at most `maxLines` lines no wider than `maxWidth`, ending in … if cut. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let current = '';
  const words = text.split(' ');
  for (let i = 0; i < words.length; i++) {
    const candidate = current ? `${current} ${words[i]}` : words[i];
    if (!current || ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = words[i];
    if (lines.length === maxLines - 1) {
      current = words.slice(i).join(' ');
      break;
    }
  }
  if (current) lines.push(current);
  const last = lines.length - 1;
  if (last >= 0 && ctx.measureText(lines[last]).width > maxWidth) {
    let cut = lines[last];
    while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
    lines[last] = `${cut.trimEnd()}…`;
  }
  return lines;
}

/** Header, one row per job (description and status tag), and the bonus line once paid. */
const drawJobBoard: JobBoardDraw = (ctx, lines, view, { width: w, height: h }) => {
  ctx.fillStyle = '#14101f';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#00e5ff';
  ctx.font = 'bold 76px sans-serif';
  ctx.fillText('JOB BOARD', w / 2, 70);
  ctx.fillStyle = '#ff2a9d';
  ctx.fillRect(60, 118, w - 120, 4);

  const pad = 48;
  const top = 140;
  const bottom = h - (view.bonusAwarded ? 70 : 30);
  if (lines.length === 0) {
    ctx.fillStyle = '#fff3c4';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText('No jobs posted.', w / 2, (top + bottom) / 2);
  }
  const rowH = (bottom - top) / Math.max(4, lines.length);
  const tagW = 230;
  const textW = w - pad * 2 - tagW - 30;
  lines.forEach(({ text, tag }, i) => {
    const midY = top + rowH * (i + 0.5);
    const color = TAG_COLORS[tag];
    ctx.fillStyle = color;
    ctx.fillRect(w - pad - tagW, midY - 30, tagW, 60);
    ctx.fillStyle = '#14101f';
    ctx.font = 'bold 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(tag, w - pad - tagW / 2, midY + 1);

    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = tag === 'DONE' || tag === 'FAILED' ? '#9a93b8' : '#fff3c4';
    const wrapped = wrapText(ctx, text, textW, 2);
    const lineH = 50;
    wrapped.forEach((part, k) => {
      ctx.fillText(part, pad, midY + (k - (wrapped.length - 1) / 2) * lineH);
    });
  });

  if (view.bonusAwarded) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#00ff88';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('ALL JOBS DONE — BONUS PAID', w / 2, h - 50);
  }
};

/**
 * The wall job board: a framed canvas face listing every shift job with its
 * status. Redraws only when the lines or the bonus change.
 */
export class JobBoardFace {
  readonly object = new THREE.Group();

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly geometries: THREE.BufferGeometry[];
  private readonly materials: THREE.Material[];
  private readonly draw: JobBoardDraw;
  private lastKey: string | null = null;

  constructor(options: { draw?: JobBoardDraw } = {}) {
    this.draw = options.draw ?? drawJobBoard;
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_WIDTH;
    this.canvas.height = CANVAS_HEIGHT;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const { width, height, depth } = JOB_BOARD_SIZE;
    const frameGeometry = new THREE.BoxGeometry(width, height, depth);
    const faceGeometry = new THREE.PlaneGeometry(width - FRAME_M * 2, height - FRAME_M * 2);
    const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2140, roughness: 0.6, metalness: 0.3 });
    const faceMaterial = new THREE.MeshBasicMaterial({ map: this.texture });
    this.geometries = [frameGeometry, faceGeometry];
    this.materials = [frameMaterial, faceMaterial];

    const frame = new THREE.Mesh(frameGeometry, frameMaterial);
    frame.name = 'job_board_frame';
    const face = new THREE.Mesh(faceGeometry, faceMaterial);
    face.name = 'job_board_face';
    face.position.z = depth / 2 + 0.001;
    this.object.name = 'job_board';
    this.object.add(frame, face);

    this.update({ jobs: [], bonusAwarded: false });
  }

  update(view: JobBoardView): void {
    const lines = jobBoardFaceLines(view);
    const key = JSON.stringify([lines, view.bonusAwarded]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.draw(this.ctx, lines, view, { width: this.canvas.width, height: this.canvas.height });
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.texture.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}
