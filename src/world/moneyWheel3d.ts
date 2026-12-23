import * as T from 'three';
import { MONEY_WHEEL_SEGMENTS } from '../sim/moneyWheel';
import { CasinoFixture, part, box, label } from './casinoFixture';

const step = (2 * Math.PI) / MONEY_WHEEL_SEGMENTS.length;
const colors = {
  1: 0x066e86,
  2: 0xb42454,
  5: 0x6232af,
  10: 0xc85214,
  20: 0x10773f,
  40: 0xffc124,
};

export class MoneyWheel3D extends CasinoFixture {
  private readonly wheel = new T.Group();
  constructor() {
    super();
    box(this.group, 1.65, 0.22, 0.7, 0x36233c, 0, 0.11, 0);
    box(this.group, 1.6, 0.045, 0.71, 0x40ffff, 0, 0.15, 0, true);
    box(this.group, 0.42, 1.6, 0.26, 0x604058, 0, 0.9, -0.18);
    label(this.group, 'BIG MONEY', 0.4, 0.1, 0, 0.46, -0.04);
    this.group.add(this.wheel);
    this.wheel.position.y = 1.58;
    part(
      this.wheel,
      new T.CylinderGeometry(0.97, 0.97, 0.18, 96),
      0xffbf42,
      0,
      0,
      0,
    ).rotation.x = Math.PI / 2;
    MONEY_WHEEL_SEGMENTS.forEach((tier, i) => {
      const segment = new T.Group();
      this.wheel.add(segment);
      segment.rotation.z = i * step;
      part(
        segment,
        new T.RingGeometry(
          0.13,
          0.93,
          8,
          1,
          Math.PI / 2 - step * 0.49,
          step * 0.98,
        ),
        colors[tier],
        0,
        0,
        0.095,
        true,
      );
      const face = label(
        segment,
        tier + '×',
        0.17,
        0.092,
        0,
        0.78,
        0.105,
        tier === 40 ? '#321536' : '#fff',
      );
      face.name = 'segment_' + i;
      if (tier === 40)
        label(
          segment,
          'JACKPOT',
          0.32,
          0.076,
          0,
          0.52,
          0.105,
          '#321536',
        ).rotation.z = Math.PI / 2;
      part(
        segment,
        new T.SphereGeometry(0.016, 8, 6),
        0xfff0ac,
        0,
        0.95,
        0.1,
        true,
      );
    });
    part(this.wheel, new T.SphereGeometry(0.15), 0xfacb51, 0, 0, 0.09);
    part(
      this.group,
      new T.ConeGeometry(0.085, 0.24, 4),
      0xffce37,
      0,
      2.55,
      0.19,
      true,
    ).rotation.z = Math.PI;
  }
  getCurrentSegmentIndex() {
    const n = MONEY_WHEEL_SEGMENTS.length;
    return ((Math.round(-this.wheel.rotation.z / step) % n) + n) % n;
  }
  spinToSegment(segmentIndex: number, onComplete?: () => void) {
    const start = this.wheel.rotation.z % (2 * Math.PI);
    const target = -segmentIndex * step - 8 * Math.PI;
    this.animate(
      3.2,
      (t) => {
        this.wheel.rotation.z = target + (start - target) * (1 - t) ** 3;
      },
      onComplete,
    );
  }
}
