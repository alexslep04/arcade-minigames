import { it, expect } from 'vitest';
import * as THREE from 'three';
import { MoneyWheel3D } from '../../src/world/moneyWheel3d';
import { MonteTable3D } from '../../src/world/monteTable3d';
import { PlinkoMachine3D } from '../../src/world/plinkoMachine3d';
import { CasinoWarTable3D } from '../../src/world/casinoWarTable3d';
import { AssetRegistry } from '../../src/world/assets';
import {
  InteractableManager,
  type InteractableId,
} from '../../src/world/interactables';
import { rollPlinkoPath, plinkoStartPosition } from '../../src/sim/plinko';
import { createInitialCasinoWarState } from '../../src/sim/casinoWar';
import { createInitialState } from '../../src/sim/engine';
import { monteSwapDurations } from '../../src/sim/threeCardMonte';

it('centers each wheel segment at twelve before callback', () => {
  const wheel = new MoneyWheel3D();
  let count = 0;
  for (let i = 0; i < 24; i++) {
    wheel.spinToSegment(i, () => {
      expect(wheel.isAnimating()).toBe(false);
      expect(wheel.getCurrentSegmentIndex()).toBe(i);
      const center = wheel.group
        .getObjectByName('segment_' + i)!
        .getWorldPosition(new THREE.Vector3());
      expect(center.x).toBeCloseTo(0);
      expect(center.y).toBeGreaterThan(1.6);
      count++;
    });
    wheel.update(2);
    expect(count).toBe(i);
    wheel.update(1.21);
  }
  expect(count).toBe(24);
  wheel.dispose();
});

it('follows recorded guide rows and lands before callback', () => {
  const board = new PlinkoMachine3D();
  const chip = board.group.getObjectByName('chip')!;
  for (const column of [0, 2, 4]) {
    const { path, bucketIndex } = rollPlinkoPath(column, () => 0);
    let landed = false;
    board.dropChip(column, path, bucketIndex, () => {
      expect(board.getLandedBucketIndex()).toBe(bucketIndex);
      expect(chip.position.x).toBeCloseTo(
        board.group.getObjectByName('bucket_' + bucketIndex)!.position.x,
      );
      landed = true;
    });
    let pos = plinkoStartPosition(column);
    for (const dir of path) {
      expect(chip.position.x).toBeCloseTo((pos - 10) * 0.075);
      board.update(0.32);
      pos += dir === 'L' ? -1 : 1;
    }
    expect(landed).toBe(false);
    board.update(1);
    expect(landed).toBe(true);
  }
  board.dispose();
});

it('hides token during swaps and raises picked and winning physical cups', () => {
  const table = new MonteTable3D();
  const cups = [0, 1, 2].map((i) => table.group.getObjectByName('cup_' + i)!);
  const token = table.group.getObjectByName('token')!;
  const base = cups[1].position.y;
  table.startShuffle(
    0,
    [
      [0, 2],
      [2, 1],
    ],
    1,
  );
  expect(token.visible).toBe(true);
  for (let i = 0; i < 200; i++) {
    table.update(0.02);
    for (const cup of cups)
      for (const other of cups)
        if (cup !== other)
          expect(cup.position.distanceTo(other.position)).toBeGreaterThan(0.34);
    if (i > 50) expect(token.visible).toBe(false);
  }
  expect(cups[0].position.x).toBeCloseTo(0);
  table.revealCup(0, 1);
  table.update(1);
  expect(token.visible).toBe(true);
  expect(token.position.x).toBeCloseTo(0);
  expect(cups[0].position.y).toBeGreaterThan(base);
  expect(cups[2].position.y).toBeGreaterThan(base);
  expect(cups[1].position.y).toBe(base);
  table.dispose();
});

it('runs an 11-swap shuffle on the ramping schedule without cup overlap', () => {
  const table = new MonteTable3D();
  const cups = [0, 1, 2].map((i) => table.group.getObjectByName('cup_' + i)!);
  const token = table.group.getObjectByName('token')!;
  const xAt = (slot: number) => (slot - 1) * 0.62;
  const swaps: [number, number][] = [
    [0, 1],
    [1, 2],
    [0, 2],
    [1, 2],
    [0, 1],
    [0, 2],
    [1, 2],
    [0, 1],
    [0, 2],
    [1, 2],
    [0, 1],
  ];
  const order = [0, 1, 2];
  let winningCup = 0;
  for (const [a, b] of swaps) {
    [order[a], order[b]] = [order[b], order[a]];
    if (winningCup === a) winningCup = b;
    else if (winningCup === b) winningCup = a;
  }
  const total =
    0.95 + monteSwapDurations(swaps.length).reduce((sum, d) => sum + d, 0);
  const dt = 0.02;
  let elapsed = 0;
  table.startShuffle(0, swaps, winningCup);
  while (table.isAnimating() && elapsed < 10) {
    table.update(dt);
    elapsed += dt;
    for (let i = 0; i < 3; i++)
      for (let j = i + 1; j < 3; j++)
        expect(
          cups[i].position.distanceTo(cups[j].position),
        ).toBeGreaterThanOrEqual(0.34);
  }
  expect(table.isAnimating()).toBe(false);
  expect(elapsed).toBeGreaterThanOrEqual(total);
  expect(elapsed).toBeLessThanOrEqual(total + dt);
  order.forEach((cup, slot) =>
    expect(cups[cup].position.x).toBeCloseTo(xAt(slot)),
  );
  expect(token.position.x).toBeCloseTo(xAt(winningCup));
  table.dispose();
});

it('renders two hands with tiebreakers and three distinct seats', () => {
  const table = new CasinoWarTable3D();
  const card = { rank: 'A', suit: 'clubs' } as const;
  table.syncState({
    ...createInitialCasinoWarState(),
    phase: 'resolved',
    playerCard: card,
    dealerCard: card,
    warPlayerCard: card,
    warDealerCard: card,
  });
  expect(table.group.getObjectByName('cards')!.children).toHaveLength(4);
  expect(
    new Set([0, 1, 2].map((i) => table.getSeatPose(i).cameraPos.x)).size,
  ).toBe(3);
  table.dispose();
});

it('builds the kiosk and identifies lounge and south prompts', async () => {
  expect(
    (await new AssetRegistry().instantiate('scratch_kiosk')).getObjectByName(
      'LUCKY SCRATCH-OFF',
    ),
  ).toBeTruthy();
  const cases: [InteractableId, string][] = [
    ['slots_7', 'Slots'],
    ['blackjack_1_seat_1', 'Blackjack'],
    ['money_wheel', 'Big Money Wheel'],
    ['casino_war_seat_2', 'Casino War'],
    ['monte_seat_0', 'Three-Card Monte'],
    ['plinko_1', 'Neon Plinko'],
    ['scratch_kiosk', 'Lucky Scratch-Off'],
    ['south_restroom_door', 'Restroom Door'],
    ['south_stall_door_4', 'Stall Door'],
  ];
  for (const [id, label] of cases) {
    const manager = new InteractableManager();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry());
    mesh.position.z = -2;
    mesh.updateMatrixWorld();
    manager.register(id, mesh);
    expect(
      manager.update(new THREE.PerspectiveCamera(), {
        ...createInitialState(),
        phase: 'shift',
      })?.prompt,
    ).toContain(label);
  }
});
