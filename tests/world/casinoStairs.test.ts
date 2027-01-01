import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CROWD_BODY_RADIUS_M } from '../../src/world/crowd';
import { CASINO_STAIRS, EYE_HEIGHT_M, FIRE_STAIRS, FLOOR_Y, floorAtY, stairLine, groundPath, groundY, type FloorId, type XZ } from '../../src/world/floors';
import { floorGroup, floorsInView, stairsGroup } from '../../src/world/floorView';
import { CAMERA_RANGE_M, SECURITY_CAMERAS, createFeedCamera } from '../../src/world/securityCameras';
import { walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';

/** Seated, standing and at the top of a jump, over the feet. */
const EYES = [1.1, EYE_HEIGHT_M, EYE_HEIGHT_M + 1.05];
const grid = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step + 1e-6) + 1 }, (_, i) => from + i * step);
const spots = (xs: readonly number[], zs: readonly number[], ys: readonly number[]) =>
  xs.flatMap((x) => zs.flatMap((z) => ys.map((y) => new THREE.Vector3(x, y, z))));
const at = (v: THREE.Vector3) => v.toArray().map((n) => n.toFixed(2)).join();
/** All round, up and down. */
const AROUND = Array.from({ length: 300 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 300;
  const turn = i * Math.PI * (3 - Math.sqrt(5));
  return new THREE.Vector3(Math.cos(turn) * Math.sqrt(1 - y * y), y, Math.sin(turn) * Math.sqrt(1 - y * y));
});

describe('the casino and its two stairs', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => {
    mock.restore();
    vi.restoreAllMocks();
  });

  /** Everything solid to the eye in those floors' groups and the stairs'. Small things close no view and are left out. */
  const drawn = (...floors: FloorId[]) => {
    const found: THREE.Mesh[] = [];
    const look = (obj: THREE.Object3D) => {
      if (!obj.visible) return;
      if (obj instanceof THREE.Mesh && [obj.material].flat().every((m) => !m.transparent)
        && Math.max(...new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()).toArray()) > 1) found.push(obj);
      obj.children.forEach(look);
    };
    for (const group of [stairsGroup(arcade.scene), ...floors.map((floor) => floorGroup(arcade.scene, floor))]) look(group);
    // What was built straight into the scene belongs to the middle floor.
    if (floors.includes(0)) arcade.scene.children.filter(({ name }) => !/^(floor_|stairs_)/.test(name)).forEach(look);
    return found;
  };
  const isOn = (mesh: THREE.Object3D, floor: FloorId) => {
    for (let obj: THREE.Object3D | null = mesh; obj; obj = obj.parent) {
      if (obj === floorGroup(arcade.scene, 1)) return floor === 1;
      if (obj === stairsGroup(arcade.scene)) return false;
    }
    return floor === 0;
  };
  const firstHit = (meshes: THREE.Mesh[], eye: THREE.Vector3, way: THREE.Vector3) =>
    new THREE.Raycaster(eye, way).intersectObjects(meshes, false)[0];

  const HALL = { xs: grid(-12, 12, 4), zs: [-11, -6, 0, 5, 11] };
  const CORRIDOR = { xs: [13.5, 14.2, 14.9, 15.6, 16.5], zs: [-2.5, 0, 2.5] };
  const COURT = { xs: [17.6, 21, 25, 28.4], zs: [-14, -7, 0, 7, 14] };
  const CASINO = { xs: [17.6, 21, 25, 28.4], zs: [-16, -12.6, -7, -2, 2, 7, 12.6, 16] };
  const feetToEyes = (floor: 0 | 1) => EYES.map((eye) => FLOOR_Y[floor] + eye);
  const landingEyes = CASINO_STAIRS.flatMap(({ shaft: { turn: { minZ, maxZ } } }) =>
    spots([14.2, 14.9, 15.6, 16.3, 16.7], [minZ + 0.3, (minZ + maxZ) / 2, maxZ - 0.3], feetToEyes(1)));

  it('nobody on one floor has the other in sight, seated, standing or jumping', () => {
    const below = [HALL, CORRIDOR, COURT].flatMap(({ xs, zs }) => spots(xs, zs, feetToEyes(0)));
    const above = spots(CASINO.xs, CASINO.zs, feetToEyes(1));
    const seen = below.flatMap((a) => above.filter((b) => arcade.interactables.hasLineOfSight(a, b)).map((b) => `${at(a)} - ${at(b)}`));
    expect(seen.slice(0, 5)).toEqual([]);
  });

  it('from the top turn the arcade hall and the food court are out of sight', () => {
    const below = [
      ...spots(grid(-12, 12, 3), grid(-12, 12, 3), [0.1, 1, 1.65, 3, 4.6]),
      ...spots([12.3, 12.7], grid(-2.8, 2.8, 0.2), [0.02, 0.5, 1, 1.65, 3]),
      ...spots([17.3, 17.7, 21, 25], grid(-2.8, 2.8, 0.4), [0.02, 1, 1.65, 3]),
    ];
    const seen = landingEyes.flatMap((a) => below.filter((b) => arcade.interactables.hasLineOfSight(a, b)).map((b) => `${at(a)} - ${at(b)}`));
    expect(seen.slice(0, 5)).toEqual([]);
  });

  it('no step shows anything of the casino, standing or jumping, up to and with the last', () => {
    for (const { id, flights: [flight], shaft: { turn } } of CASINO_STAIRS) {
      const side = turn.minZ < 0 ? -1 : 1;
      const [first, last] = [flight.minZ, flight.maxZ].map(Math.abs).sort((a, b) => a - b);
      const [near, far] = [turn.minZ, turn.maxZ].map(Math.abs).sort((a, b) => a - b);
      // All over the room, and close together just behind the doorway, which every look into it goes through.
      const casino = [
        ...spots(grid(17.6, 28.6, 2), grid(-16.5, 16.5, 3), [5.1, 7]),
        ...spots([17.25], grid(near + 0.03, far - 0.03, 0.08).map((z) => side * z), [5.05, 5.8, 6.65, 7.4]),
      ];
      const seen: string[] = [];
      for (const along of grid(first, last, 0.25)) for (const x of [14.05, 14.2, 14.9, 15.6, 15.75]) for (const eye of EYES.slice(1)) {
        const from = new THREE.Vector3(x, groundY({ x, z: side * along }) + eye, side * along);
        const count = casino.filter((to) => arcade.interactables.hasLineOfSight(from, to)).length;
        if (count) seen.push(`${id} ${at(from)}: ${count} of ${casino.length}`);
      }
      expect(seen).toEqual([]);
    }
  });

  it('the way round the turn is wide enough for two, and its corners leave a body room', () => {
    const near = (p: XZ) => Math.min(...arcade.staticBoxes.filter((b) => b.y + b.hy > 5.1 && b.y - b.hy < 6.8).map((b) =>
      Math.hypot(Math.max(0, Math.abs(p.x - b.x) - b.hx), Math.max(0, Math.abs(p.z - b.z) - b.hz))));
    for (const { via: [turn], top } of CASINO_STAIRS) {
      for (const t of grid(0, 1, 0.02)) {
        const p = { x: turn.x + (top.x - turn.x) * t, z: turn.z + (top.z - turn.z) * t };
        expect(near(p), JSON.stringify(p)).toBeGreaterThanOrEqual(CROWD_BODY_RADIUS_M + 0.1);
      }
    }
    const gaps = arcade.world.getChokepoints().filter(({ x, floor }) => floor === 1 && x < 18);
    expect(gaps).toEqual([]);
  });

  it('only what is drawn is in view, without a hole: nothing of a hidden floor would show', () => {
    const all = drawn(0, 1);
    const check = (eyes: THREE.Vector3[], floor: 0 | 1) => {
      for (const eye of eyes) for (const way of AROUND) {
        const hit = firstHit(all, eye, way);
        expect(hit, `a hole from ${at(eye)} towards ${at(way)}`).toBeDefined();
        if (isOn(hit.object, floor === 0 ? 1 : 0)) expect.fail(`${at(eye)} sees ${at(hit.point)} of the other floor`);
      }
    };
    // From the corridor, the stairs' feet and the hall, and from the casino up to the very doorway.
    check([...spots([13.6, 14.9, 16.2], [-2.5, 0, 2.5], feetToEyes(0).slice(1)),
      ...spots([14.2, 15.6], [-3.9, -3.3, 3.3, 3.9], [1.1, 1.65, 2.3]), ...spots([-8, 2, 11], [-9, 1, 9], [1.65, 2.7])], 0);
    // And from the food court, the booths and both its ends.
    check(spots([17.7, 20, 24, 28.3], [-14.5, -9, -2, 2, 9, 14.5], [1.1, 1.65, 2.7]), 0);
    check(CASINO_STAIRS.flatMap(({ top: { z } }) => spots([17.01, 17.3, 19, 25], [z - 0.8, z, z + 0.8], feetToEyes(1))), 1);
  });

  it('both floors are drawn where both can be seen: on the steps and the top turn', () => {
    for (const { via: [turn], top, bottom } of CASINO_STAIRS) {
      const floors = (x: number, y: number, z: number) => [...floorsInView({ x, y, z })].sort();
      for (const x of [14, 15, 16.9]) for (const y of [5, 6]) expect(floors(x, y, turn.z)).toEqual([0, 1]);
      expect(floors(turn.x, 2.5, Math.sign(turn.z) * 7.75)).toEqual([0, 1]);
      expect(floors(top.x, 5, top.z)).toEqual([1]);
      expect(floors(bottom.x, 0, bottom.z)).toEqual([0]);
      // Under the turn: the fire stairs on the South side.
      expect(floors(turn.x, -4, turn.z)).not.toContain(1);
    }
    const all = drawn(0, 1);
    for (const eye of landingEyes) for (const way of AROUND) {
      expect(firstHit(all, eye, way), `a hole from ${at(eye)} towards ${at(way)}`).toBeDefined();
    }
  });

  it("the casino's two camera feeds show the casino alone, and no hole", () => {
    const shown = drawn(1);
    const all = drawn(0, 1);
    const cameras = SECURITY_CAMERAS.filter(({ zone }) => zone === 'casino');
    expect(cameras).toHaveLength(2);
    for (const camera of cameras.map(createFeedCamera)) {
      for (const sx of grid(-0.98, 0.98, 0.07)) for (const sy of grid(-0.98, 0.98, 0.07)) {
        const way = new THREE.Vector3(sx, sy, 0.5).unproject(camera).sub(camera.position).normalize();
        const hit = firstHit(shown, camera.position, way);
        expect(hit, at(way)).toBeDefined();
        expect(hit.point.y, at(hit.point)).toBeGreaterThan(FLOOR_Y[1] - 0.2);
        const real = firstHit(all, camera.position, way);
        if (real.distance < CAMERA_RANGE_M) expect(isOn(real.object, 0), at(real.point)).toBe(false);
      }
    }
  });

  it("no feed of the arcade shows anything of the casino", () => {
    const all = drawn(0, 1);
    for (const spec of SECURITY_CAMERAS.filter(({ zone }) => ['lobby', 'hall', 'snack'].includes(zone))) {
      const camera = createFeedCamera(spec);
      for (const sx of grid(-0.95, 0.95, 0.1)) for (const sy of grid(-0.95, 0.95, 0.1)) {
        const way = new THREE.Vector3(sx, sy, 0.5).unproject(camera).sub(camera.position).normalize();
        const hit = firstHit(all, camera.position, way);
        expect(hit, `${spec.id} ${at(way)}`).toBeDefined();
        expect(isOn(hit.object, 1), `${spec.id} ${at(hit.point)}`).toBe(false);
      }
    }
  });

  it('every wall, ceiling and roof round the stairs stops the eye, a guard and a body alike', () => {
    const across: [name: string, points: THREE.Vector3[], way: THREE.Vector3][] = [
      ["the casino's West wall", spots([17], grid(-11, 11, 2), [5.2, 7, 9.8]), new THREE.Vector3(1, 0, 0)],
      ["the hall's ceiling", spots([-10, 0, 9, 12], [-10, 0, 10], [5.02]), new THREE.Vector3(0, 1, 0)],
      ["the corridor's ceiling", spots([13.5, 15, 16.5], [-2, 0, 2], [5.02]), new THREE.Vector3(0, 1, 0)],
      ...[-1, 1].flatMap((side): [string, THREE.Vector3[], THREE.Vector3][] => [
        ['the West side', spots([13.85], [3.5, 6, 9, 11, 12, 13.3].map((z) => side * z), [5.2, 7.7, 9.8]), new THREE.Vector3(1, 0, 0)],
        ['the East side', spots([15.95], [3.5, 6, 9, 11].map((z) => side * z), [5.2, 7.7, 9.8]), new THREE.Vector3(1, 0, 0)],
        ['the wall round the turn', spots([16.3, 16.7], [side * 11.5], [5.2, 7.7, 9.8]), new THREE.Vector3(0, 0, 1)],
        ['the return beside the steps', spots([15.95], [11.7, 12.2, 12.6].map((z) => side * z), [5.2, 7.7, 9.8]), new THREE.Vector3(1, 0, 0)],
        ['the far side of the doorway', spots([17], [side * 13.5, side * 14.4], [5.2, 7.7, 9.8]), new THREE.Vector3(1, 0, 0)],
        ['the end wall', spots([14.1, 15, 16.5], [side * 14.15], [5.2, 7.7, 9.8]), new THREE.Vector3(0, 0, 1)],
        ['the wall over the foot', spots([14.1, 15, 15.7], [side * 3.5], [2.6, 4.9, 5.2, 9.8]), new THREE.Vector3(0, 0, 1)],
        ['the wall over the doorway', spots([17], [11.7, 12.6, 13.3].map((z) => side * z), [7.7, 9.8]), new THREE.Vector3(1, 0, 0)],
        ['the roof', spots([14.1, 15, 16.5], [4.5, 9, 12.5].map((z) => side * z).filter((z) => Math.abs(z) > 11.5), [10.05]), new THREE.Vector3(0, 1, 0)],
        ['the roof over the steps', spots([14.1, 15.7], [4.5, 8, 11].map((z) => side * z), [10.05]), new THREE.Vector3(0, 1, 0)],
      ]),
    ];
    const all = drawn(0, 1);
    for (const [name, points, way] of across) for (const point of points) {
      const label = `${name} at ${at(point)}`;
      for (const turn of [1, -1]) {
        const ray = way.clone().multiplyScalar(turn);
        const hit = firstHit(all, point.clone().addScaledVector(ray, -0.7), ray);
        expect(hit?.distance, label).toBeLessThan(0.75);
      }
      expect(arcade.interactables.hasLineOfSight(point.clone().addScaledVector(way, -0.7), point.clone().addScaledVector(way, 0.7)), label).toBe(false);
      expect(arcade.staticBoxes.some((b) =>
        Math.abs(point.x - b.x) <= b.hx + 1e-6 && Math.abs(point.y - b.y) <= b.hy + 1e-6 && Math.abs(point.z - b.z) <= b.hz + 1e-6), label).toBe(true);
    }
  });

  it('nothing unseen stands in the two doorways or on the steps, and the fire stairs below keep their headroom', async () => {
    const boxesAt = (p: THREE.Vector3) => arcade.staticBoxes.filter((b) =>
      Math.abs(p.x - b.x) < b.hx && Math.abs(p.y - b.y) < b.hy && Math.abs(p.z - b.z) < b.hz);
    for (const side of [-1, 1]) {
      for (const p of spots([16.7, 17, 17.3], [11.7, 12.6, 13.3].map((z) => side * z), [5.1, 6, 7.3])) expect(boxesAt(p), at(p)).toEqual([]);
      for (const p of spots([14, 14.9, 15.8], [2.9, 3.5, 3.95].map((z) => side * z), [0.1, 1, 2.3])) expect(boxesAt(p), at(p)).toEqual([]);
      for (const x of [14, 14.9, 15.8]) for (const along of grid(4.1, 11.4, 0.5)) for (const over of [0.1, 1, 2.3, 3.2]) {
        const p = new THREE.Vector3(x, groundY({ x, z: side * along }) + over, side * along);
        expect(boxesAt(p), at(p)).toEqual([]);
      }
    }
    const player = await walker(arcade);
    try {
      const up = [...stairLine(FIRE_STAIRS)].reverse();
      for (const way of [up, [...up].reverse()]) {
        player.put(way[0]);
        expect(player.walk(way, 1 / 60)).toBeNull();
        expect(floorAtY(player.physics.getPlayerPosition().y)).toBe(way === up ? 0 : -1);
      }
    } finally {
      player.physics.dispose();
    }
  });

  it('one can run and jump up and down them, along either wall, without catching on the walls over the doorways', async () => {
    const player = await walker(arcade);
    try {
      for (const stair of CASINO_STAIRS) for (const aside of [-0.55, 0.55]) {
        const up = [...stairLine(stair)].reverse().map((p) => (p.x === 14.9 ? { ...p, x: p.x + aside } : p));
        for (const path of [up, [...up].reverse()]) {
          player.put(path[0]);
          expect(player.walk(path, 1 / 60, () => ['Space', 'ShiftLeft']), stair.id).toBeNull();
        }
      }
    } finally {
      player.physics.dispose();
    }
  });

  it('cannot walk through the ceiling from the food court to the tables', () => {
    const at = { x: 23, z: 4 };
    expect(groundPath(at, { ...at, floor: 1 })).toBeNull();
  });

  for (const stair of CASINO_STAIRS) {
    it(stair.id + ' is walkable both ways for players and customers', async () => {
      const up = [...stairLine(stair)].reverse();
      const player = await walker(arcade);
      try {
        for (const path of [up, [...up].reverse()]) {
          player.put(path[0]);
          for (let i = 1; i < path.length; i++) {
            expect(arcade.interactables.canWalk(path[i - 1], path[i]), 'leg ' + i).toBe(true);
          }
          expect(player.walk(path, 1 / 60)).toBeNull();
          expect(player.physics.getPlayerPosition().y).toBeCloseTo(groundY(path[path.length - 1]), 2);
        }
        expect(groundY(stair.top)).toBe(FLOOR_Y[1]);
      } finally {
        player.physics.dispose();
      }
    });
  }
});
