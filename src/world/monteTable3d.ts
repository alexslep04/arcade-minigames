import * as T from 'three';
import { CasinoTable, part, label } from './casinoFixture';
import { monteSwapDurations } from '../sim/threeCardMonte';

const xAt = (slot: number) => (slot - 1) * 0.62;
export class MonteTable3D extends CasinoTable {
  private readonly token = part(
    this.group,
    new T.CylinderGeometry(0.1, 0.1, 0.055, 32),
    0x41ffed,
    0,
    1.03,
    0,
    true,
  );
  private readonly cups: T.Group[] = [];
  private slots: T.Group[] = [];

  constructor() {
    super(0x461343);
    label(
      this.group,
      'THREE-CARD MONTE',
      1.45,
      0.14,
      0,
      1.005,
      -0.51,
    ).rotation.x = -Math.PI / 2;
    this.token.name = 'token';
    for (let i = 0; i < 3; i++) {
      const cup = new T.Group();
      cup.name = 'cup_' + i;
      this.cups.push(cup);
      this.group.add(cup);
      part(
        cup,
        new T.CylinderGeometry(0.118, 0.165, 0.34, 40),
        0xa81948,
        0,
        0.17,
        0,
      );
      part(
        cup,
        new T.CylinderGeometry(0.17, 0.17, 0.032, 40),
        0xffbf42,
        0,
        0.016,
        0,
      );
      part(
        cup,
        new T.CylinderGeometry(0.125, 0.125, 0.036, 40),
        0xffbf42,
        0,
        0.33,
        0,
      );
      label(
        this.group,
        String(i + 1),
        0.1,
        0.11,
        xAt(i),
        1.005,
        0.5,
      ).rotation.x = -Math.PI / 2;
    }
    this.resetCups();
  }
  resetCups() {
    this.cancel();
    this.slots = [...this.cups];
    this.slots.forEach((cup, i) => cup.position.set(xAt(i), 1, 0));
    this.token.visible = false;
  }
  startShuffle(
    initialCup: number,
    swaps: [number, number][],
    winningCup: number,
    onComplete?: () => void,
  ) {
    this.resetCups();
    this.token.position.x = xAt(initialCup);
    const preview = 0.95;
    const durations = monteSwapDurations(swaps.length);
    const starts: number[] = [];
    let shuffleSeconds = 0;
    for (const seconds of durations) {
      starts.push(shuffleSeconds);
      shuffleSeconds += seconds;
    }
    const duration = preview + shuffleSeconds;
    let completed = 0;
    this.animate(
      duration,
      (t) => {
        const time = t * duration;
        this.token.visible = time < preview;
        this.cups[initialCup].position.y =
          1 + 0.44 * T.MathUtils.clamp((preview - time) / 0.3, 0, 1);
        if (time < preview) return;
        const elapsed = time - preview;
        let active = t === 1 ? swaps.length : 0;
        while (
          active < swaps.length &&
          elapsed >= starts[active] + durations[active]
        )
          active++;
        while (completed < active) {
          const [a, b] = swaps[completed++];
          [this.slots[a], this.slots[b]] = [this.slots[b], this.slots[a]];
        }
        this.slots.forEach((cup, i) => cup.position.set(xAt(i), 1, 0));
        if (completed === swaps.length) {
          this.token.position.x = xAt(winningCup);
          return;
        }
        const [a, b] = swaps[completed];
        const angle =
          (Math.PI * (elapsed - starts[completed])) / durations[completed];
        const u = (1 - Math.cos(angle)) / 2;
        const depth = 0.42 * Math.sin(angle);
        this.slots[a].position.set(
          T.MathUtils.lerp(xAt(a), xAt(b), u),
          1,
          depth,
        );
        this.slots[b].position.set(
          T.MathUtils.lerp(xAt(b), xAt(a), u),
          1,
          -depth,
        );
      },
      onComplete,
    );
  }
  revealCup(pickedCup: number, winningCup: number, onComplete?: () => void) {
    this.token.position.x = xAt(winningCup);
    this.animate(
      0.58,
      (t) => {
        this.token.visible = t > 0;
        this.slots[pickedCup].position.y = this.slots[winningCup].position.y =
          1 + 0.5 * (1 - (1 - t) ** 3);
      },
      onComplete,
    );
  }
}
