import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { XZ } from '../../src/world/crowd';
import { SOUTH_STAIRS, WEST_STAIRS, distanceOnFloor, floorOf, stairAt, type FloorId } from '../../src/world/floors';
import { FloorView } from '../../src/world/floorView';
import { MONITOR_WALL, monitorSpots } from '../../src/world/securityRoom';
import { SECURITY_CAMERAS, SecurityMonitors } from '../../src/world/securityCameras';
import { guardCount } from '../../src/world/securityGuards';
import { STORAGE_AISLES } from '../../src/world/storageLayout';
import { BASEMENT_GUARD, beatArcade, below, eyeOf } from './basementBeat';
import { runTo } from './basementRun';
import { DT, HIDDEN } from './guardArcade';
import { createMock2dDocument } from './mock2d';

const LONG = 120_000;

/** Both ends of an aisle, in the middle of its width. */
const endsOf = ({ minX, maxX, minZ, maxZ, axis }: (typeof STORAGE_AISLES)[number]): [XZ, XZ] => (axis === 'z'
  ? [below((minX + maxX) / 2, minZ), below((minX + maxX) / 2, maxZ)]
  : [below(minX, (minZ + maxZ) / 2), below(maxX, (minZ + maxZ) / 2)]);

describe('the basement\'s own guard (V7)', () => {
  let arcade: Awaited<ReturnType<typeof beatArcade>>;
  beforeAll(async () => { arcade = await beatArcade(); }, LONG);

  it('there are as many guards upstairs as before', () => {
    expect([1, 4, 5, 9].map(guardCount)).toEqual([4, 4, 5, 5]);
    for (const shift of [1, 4, 5, 9]) {
      arcade.guards.reset(shift);
      const guards = arcade.guards.getAgents();
      expect(guards.filter((g) => floorOf(g) === 0)).toHaveLength(guardCount(shift));
      expect(guards.filter((g) => floorOf(g) === -1).map(({ id }) => id)).toEqual([BASEMENT_GUARD]);
    }
  });

  it('passes an end of every aisle and in view of both stair feet within 90 s', async () => {
    const { him, step, restart } = await beatArcade({ alone: true });
    restart();
    // The short one before the cage's West door he may only look up from the South lane, straight along it.
    const BESIDE_CAGE = STORAGE_AISLES[STORAGE_AISLES.length - 1];
    const goals = [
      ...STORAGE_AISLES.map((aisle, i) => ({ name: `aisle ${i}`, near: aisle === BESIDE_CAGE ? 7 : 4.5, at: endsOf(aisle) as readonly XZ[] })),
      { name: 'South stairs', near: 4.5, at: [SOUTH_STAIRS.bottom] },
      // From 7.2 m, straight ahead of him down the passage they end in.
      { name: 'West stairs', near: 7.5, at: [WEST_STAIRS.bottom] },
    ];
    // Eight rounds, so one of each kind with nearly every aisle he may cross by.
    const crossed = new Set<number>();
    for (let round = 0; round < 8; round++) {
      const passed = new Set<string>();
      let seconds = 0;
      for (; him().round!.number === round && seconds < 100; seconds += DT) {
        step();
        for (const { name, near, at } of goals) if (at.some((p) => distanceOnFloor(p, him()) <= near && him().mode === 'patrolling')) passed.add(name);
        if (Math.abs(him().z - 16.8) < 0.1 && him().x < -13) crossed.add(him().x);
      }
      expect(seconds, `round ${round}`).toBeLessThan(90);
      expect([...passed].sort(), `round ${round}`).toEqual(goals.map(({ name }) => name).sort());
    }
    expect(crossed.size).toBeGreaterThan(1);
  }, LONG);

  it('he follows a chase upstairs and goes home after it', async () => {
    const { guards, him, step, caught } = await beatArcade({ alone: true });
    const line = [...[...SOUTH_STAIRS.via].reverse(), SOUTH_STAIRS.top, { x: 9.5, z: 12 }, { x: 0, z: 9 }];
    Object.assign(him(), below(-1.5, 23.6), { yaw: Math.PI / 2 });
    const player = { ...below(1.5, 23.6) };
    const run = runTo(player, [SOUTH_STAIRS.bottom, ...line]);
    let up = false;
    for (let t = 0; t < 20 && !up; t += DT) {
      run(6.5 * DT);
      step(eyeOf(player), true, [player]);
      up = floorOf(him()) === 0 && !stairAt(him());
    }
    expect(up).toBe(true);
    expect(caught).not.toHaveBeenCalled();
    guards.clearPursuit();
    let home = Infinity;
    for (let t = 0; t < 60 && home === Infinity; t += DT) {
      step();
      expect(him().mode).toBe('patrolling');
      if (floorOf(him()) === -1 && !stairAt(him())) home = t;
    }
    expect(home).toBeLessThan(40);
    const seen = new Set<string>();
    for (let t = 0; t < 90; t += DT) {
      step();
      expect(floorOf(him())).toBe(-1);
      seen.add(`${Math.round(him().x / 6)},${Math.round(him().z / 6)}`);
    }
    expect(seen.size).toBeGreaterThan(10);
  }, LONG);

  it('one sent to stand somewhere below is none of the three, and is not called away to a stair', async () => {
    const { guards, step } = await beatArcade();
    guards.raiseAlarm(below(-14, 27.2));
    const sent = guards.getAgents().slice(0, 3);
    for (const { id } of sent) guards.send(id, { ...below(-20.25, 22.25), yaw: 0 }, 60);
    for (let t = 0; t < 20; t += DT) {
      step(HIDDEN, true);
      expect(guards.getAgents().filter((g) => g.stairPost).map(({ id }) => id)).toEqual([]);
      for (const g of sent) expect(g.postYaw).toBe(0);
    }
    // Taken off it, he has nothing of either left.
    guards.reset(1);
    expect(guards.getAgents().every((g) => g.postYaw === null && g.stairPost === null)).toBe(true);
  }, LONG);

  it('a guard waits at a stair head in a chase of three', async () => {
    const { guards, step } = await beatArcade();
    const at = below(-14, 27.2);
    guards.raiseAlarm(at);
    let waited = 0;
    for (let t = 0; t < 40; t += DT) {
      step(HIDDEN, true);
      const heads = [SOUTH_STAIRS.top, WEST_STAIRS.top];
      const waiting = guards.getAgents().filter((g) => g.mode === 'investigating' && !g.moving && heads.some((p) => distanceOnFloor(p, g) < 0.01));
      expect(waiting.length).toBeLessThan(2);
      if (waiting.length) waited += DT;
    }
    expect(waited).toBeGreaterThan(10);
  }, LONG);
});

describe('the camera over the service corridor (V7)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  beforeAll(() => { mock = createMock2dDocument(); });
  afterAll(() => mock.restore());

  it('the camera feed shows the basement to a player upstairs', () => {
    const index = SECURITY_CAMERAS.findIndex(({ id }) => id === 'camera_basement');
    expect(index).toBe(11);
    expect(floorOf(SECURITY_CAMERAS[index])).toBe(-1);
    expect(SECURITY_CAMERAS).toHaveLength(MONITOR_WALL.slots);
    const spots = monitorSpots(SECURITY_CAMERAS.length);
    expect(new Set(spots.map(({ y, z }) => `${y.toFixed(2)},${z.toFixed(2)}`)).size).toBe(12);
    const screens = SECURITY_CAMERAS.map((_, i) => {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.42), new THREE.MeshBasicMaterial());
      screen.name = `security_monitor_${i}`;
      return screen;
    });
    const monitors = new SecurityMonitors(screens, SECURITY_CAMERAS);
    const floors: FloorId[] = [];
    const view: Pick<FloorView, 'around'> = { around: (floor, draw) => { floors.push(floor); return draw(); } };
    const renderer = { render: vi.fn(), setRenderTarget: vi.fn(), getRenderTarget: () => null };
    for (let frame = 0; frame < 12; frame++) {
      monitors.update(renderer, new THREE.Scene(), true, true, view);
      expect(renderer.render).toHaveBeenCalledTimes(frame + 1);
    }
    expect(floors[index]).toBe(-1);
    expect(floors).toEqual(SECURITY_CAMERAS.map((cam) => floorOf(cam)));
    monitors.dispose();
  });
});
