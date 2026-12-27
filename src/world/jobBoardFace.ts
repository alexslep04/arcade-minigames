import * as THREE from 'three';
import { NEW_JOBS_COMING, type JobBoardView } from '../ui/jobBoardModel';
import { keepLit } from './lighting';
import {
  JOB_BOARD_PAD,
  JOB_BOARD_TAG_WIDTH,
  jobBoardFaceLines,
  jobBoardRows,
  layoutJobText,
  type JobBoardFaceLine,
  type JobBoardFaceTag,
} from '../ui/jobBoardFaceModel';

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
  DONE: '#00ff88',
  EXTRA: '#ff5c5c',
};

const jobFont = (px: number): string => `bold ${px}px sans-serif`;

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

  const pad = JOB_BOARD_PAD;
  const tagW = JOB_BOARD_TAG_WIDTH;
  const { top, rowHeight, textWidth } = jobBoardRows({ width: w, height: h }, lines.length, view.bonusAwarded);
  const measure = (text: string, px: number): number => {
    ctx.font = jobFont(px);
    return ctx.measureText(text).width;
  };
  if (lines.length === 0) {
    ctx.fillStyle = '#fff3c4';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText('No jobs posted.', w / 2, top + rowHeight * 2);
  }
  lines.forEach(({ text, tag }, i) => {
    const midY = top + rowHeight * (i + 0.5);
    const color = TAG_COLORS[tag];
    ctx.fillStyle = color;
    ctx.fillRect(w - pad - tagW, midY - 30, tagW, 60);
    ctx.fillStyle = '#14101f';
    ctx.font = 'bold 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(tag, w - pad - tagW / 2, midY + 1);

    const job = layoutJobText(text, textWidth, rowHeight, measure);
    ctx.font = jobFont(job.px);
    ctx.textAlign = 'left';
    ctx.fillStyle = tag === 'DONE' ? '#9a93b8' : '#fff3c4';
    job.lines.forEach((part, k) => {
      ctx.fillText(part, pad, midY + (k - (job.lines.length - 1) / 2) * job.lineHeight);
    });
  });

  if (view.bonusAwarded) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#00ff88';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText(`ALL JOBS DONE — ${view.newJobsComing ? NEW_JOBS_COMING : 'BONUS PAID'}`, w / 2, h - 50);
  }
};

/**
 * The wall job board: a framed canvas face listing the current board's jobs, each with its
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
    keepLit(faceMaterial);
    this.geometries = [frameGeometry, faceGeometry];
    this.materials = [frameMaterial, faceMaterial];

    const frame = new THREE.Mesh(frameGeometry, frameMaterial);
    frame.name = 'job_board_frame';
    const face = new THREE.Mesh(faceGeometry, faceMaterial);
    face.name = 'job_board_face';
    face.position.z = depth / 2 + 0.001;
    this.object.name = 'job_board';
    this.object.add(frame, face);

    this.update({ jobs: [], extra: null, bonusAwarded: false, bonusLabel: '', newJobsComing: false });
  }

  update(view: JobBoardView): void {
    const lines = jobBoardFaceLines(view);
    const key = JSON.stringify([lines, view.bonusAwarded, view.newJobsComing]);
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
