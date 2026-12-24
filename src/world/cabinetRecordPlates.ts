import * as THREE from 'three';
import type { MachineId } from '../sim/types';
import { cabinetPlateText } from './recordDisplay';

const CANVAS_WIDTH = 256;
const CANVAS_HEIGHT = 44;
/** Widest the text may run before it is squeezed to fit. */
const TEXT_MAX_WIDTH = 248;
const STAR_PREFIX = '★ ';

/** `userData` key marking meshes whose GPU resources this class disposes. */
export const RECORD_PLATE_FLAG = 'isRecordPlate';

interface Plate {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
  lastKey: string | null;
}

/** One "TODAY'S BEST" plate per cabinet slot, redrawn only when its text changes. */
export class CabinetRecordPlates {
  private readonly geometry = new THREE.PlaneGeometry(0.7, 0.12);
  private readonly plates: Plate[];
  /** Inputs of the last update; sim arrays are replaced, never mutated. */
  private seen: {
    records: readonly number[];
    assignment: readonly MachineId[];
    challengeMachineId: MachineId | null;
  } | null = null;

  constructor(slotCount: number) {
    this.plates = Array.from({ length: slotCount }, () => {
      const canvas = document.createElement('canvas');
      canvas.width = CANVAS_WIDTH;
      canvas.height = CANVAS_HEIGHT;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(this.geometry, new THREE.MeshBasicMaterial({ map: texture }));
      mesh.name = 'record_plate';
      mesh.userData[RECORD_PLATE_FLAG] = true;
      // Between the screen top and the marquee bottom, proud of both.
      mesh.position.set(0, 1.7, 0.37);
      return { mesh, ctx: canvas.getContext('2d'), texture, lastKey: null };
    });
  }

  /** Moves the slot's plate onto `cabinet` and redraws it on the next update. */
  attach(slotIndex: number, cabinet: THREE.Object3D): void {
    const plate = this.plates[slotIndex];
    if (!plate) return;
    cabinet.add(plate.mesh);
    plate.lastKey = null;
    this.seen = null;
  }

  update(
    records: readonly number[],
    assignment: readonly MachineId[],
    challengeMachineId: MachineId | null,
  ): void {
    const seen = this.seen;
    if (
      seen &&
      seen.records === records &&
      seen.assignment === assignment &&
      seen.challengeMachineId === challengeMachineId
    ) return;
    this.seen = { records, assignment, challengeMachineId };
    for (let i = 0; i < this.plates.length; i++) {
      const record = records[i];
      if (record === undefined) continue;
      const plate = this.plates[i];
      const key = cabinetPlateText(record, assignment[i] === challengeMachineId);
      if (key === plate.lastKey) continue;
      plate.lastKey = key;
      this.draw(plate, key);
    }
  }

  dispose(): void {
    for (const { mesh, texture } of this.plates) {
      mesh.removeFromParent();
      texture.dispose();
      mesh.material.dispose();
    }
    this.geometry.dispose();
    this.plates.length = 0;
  }

  private draw({ ctx, texture }: Plate, text: string): void {
    if (!ctx) return;
    ctx.fillStyle = '#0b0c10';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.font = 'bold 26px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const fullWidth = ctx.measureText(text).width;
    const squeeze = Math.min(1, TEXT_MAX_WIDTH / fullWidth);
    let x = (CANVAS_WIDTH - fullWidth * squeeze) / 2;
    const y = CANVAS_HEIGHT / 2;
    let rest = text;
    if (text.startsWith(STAR_PREFIX)) {
      const starWidth = ctx.measureText(STAR_PREFIX).width * squeeze;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(STAR_PREFIX, x, y, starWidth);
      x += starWidth;
      rest = text.slice(STAR_PREFIX.length);
    }
    ctx.fillStyle = '#ffd166';
    ctx.fillText(rest, x, y, ctx.measureText(rest).width * squeeze);
    texture.needsUpdate = true;
  }
}
