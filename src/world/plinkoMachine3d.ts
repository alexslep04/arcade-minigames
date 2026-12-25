import * as T from 'three';
import {
  PLINKO_BUCKETS,
  PLINKO_ROWS,
  PLINKO_COLUMNS,
  plinkoStartPosition,
} from '../sim/plinko';
import { CasinoFixture, part, box, label } from './casinoFixture';

const xAt = (pos: number) => (pos - PLINKO_BUCKETS.length + 1) * 0.075;
const yAt = (row: number) => 2.23 - row * 0.135;

export class PlinkoMachine3D extends CasinoFixture {
  private readonly chip = part(
    this.group,
    new T.SphereGeometry(0.041),
    0xffed43,
    0,
    0,
    0.182,
    true,
  );
  private landed: number | null = null;
  constructor() {
    super();
    box(this.group, 1.8, 2.6, 0.45, 0x241537, 0, 1.3, -0.12);
    box(this.group, 1.8, 0.38, 0.7, 0x482551, 0, 0.19, 0);
    for (const x of [-0.87, 0.87])
      box(this.group, 0.04, 2.6, 0.05, 0xff49be, x, 1.3, 0.13, true);
    label(this.group, 'NEON PLINKO', 1.3, 0.16, 0, 2.47, 0.12, '#70ffff');
    for (let i = 0; i < PLINKO_COLUMNS; i++)
      label(
        this.group,
        String(i + 1),
        0.07,
        0.08,
        xAt(plinkoStartPosition(i)),
        2.34,
        0.12,
      );
    for (let row = 0; row < PLINKO_ROWS; row++) {
      const reach = Math.max(row, PLINKO_COLUMNS - 1 - row);
      for (let offset = -reach; offset <= reach; offset += 2) {
        part(
          this.group,
          new T.CylinderGeometry(0.015, 0.015, 0.1, 10),
          0x66faff,
          offset * 0.075,
          yAt(row) - 0.058,
          0.15,
          true,
        ).rotation.x = Math.PI / 2;
      }
    }
    PLINKO_BUCKETS.forEach((value, i) => {
      const x = xAt(i * 2);
      box(this.group, 0.145, 0.23, 0.03, 0x793675, x, 0.71, 0.125).name =
        'bucket_' + i;
      label(this.group, value + '×', 0.13, 0.062, x, 0.65, 0.15);
    });
    this.chip.name = 'chip';
    this.chip.visible = false;
  }
  getLandedBucketIndex() {
    return this.landed;
  }
  dropChip(
    startColumn: number,
    path: ('L' | 'R')[],
    bucketIndex: number,
    onComplete?: () => void,
    onPeg?: () => void,
  ) {
    let pos = plinkoStartPosition(startColumn);
    const points = [xAt(pos)];
    for (const dir of path) {
      pos += dir === 'L' ? -1 : 1;
      points.push(xAt(pos));
    }
    points.push(xAt(bucketIndex * 2));
    this.chip.visible = true;
    this.landed = null;
    let pegs = 0;
    this.animate(
      0.32 * (points.length - 1),
      (t) => {
        const progress = t * (points.length - 1);
        const row = Math.min(Math.floor(progress), points.length - 2);
        const u = progress - row;
        this.chip.position.x = T.MathUtils.lerp(
          points[row],
          points[row + 1],
          Math.sin((u * Math.PI) / 2),
        );
        this.chip.position.y = yAt(row + u * u);
        if (row > pegs) {
          pegs = row;
          onPeg?.();
        }
        if (t === 1) this.landed = bucketIndex;
      },
      onComplete,
    );
  }
}
