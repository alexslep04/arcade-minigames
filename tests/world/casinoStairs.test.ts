import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CROWD_BODY_RADIUS_M, CrowdGrid, ONE_PERSON_GAP_M, SEPARATION_RADIUS_M, createSteerState, crowdHold, displaced, stepSteer } from '../../src/world/crowd';
import { CASINO_STAIRS, EYE_HEIGHT_M, FIRE_STAIRS, FLOOR_Y, floorAtY, stairLine, groundPath, groundY, placeOf, walkTowards, type FloorId, type XZ } from '../../src/world/floors';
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

  it('the turn is one open landing: nothing stands out on it, and nothing stands before the doorway', () => {
    for (const { shaft: { turn, door } } of CASINO_STAIRS) {
      const side = Math.sign(turn.minZ);
      const inside = arcade.staticBoxes.filter((b) => b.y + b.hy > 5.1 && b.y - b.hy < 7.4);
      const clear = (x: number, z: number) =>
        !inside.some((b) => Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz);
      for (const x of grid(13.95, 16.75, 0.1)) for (const along of grid(11.65, 14.65, 0.1)) {
        expect(clear(x, side * along), `turn ${x}, ${side * along}`).toBe(true);
      }
      // As wide as the doorway and 0.15 m to its free side, a good way into the room.
      const far = Math.max(Math.abs(door.minZ), Math.abs(door.maxZ));
      for (const x of grid(17.25, 19, 0.1)) for (const along of grid(11.6, far + 0.15, 0.1)) {
        expect(clear(x, side * along), `before the doorway ${x}, ${side * along}`).toBe(true);
      }
    }
  });

  it('the walls are the same red all the way up and round the casino', () => {
    const colourAt = (from: THREE.Vector3, way: THREE.Vector3) => {
      const { object } = firstHit(drawn(0, 1), from, way);
      const material = (object as THREE.Mesh).material as THREE.MeshStandardMaterial;
      return [material.color.getHex(), material.roughness];
    };
    const [west, east, out] = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)];
    for (const side of [-1, 1]) {
      const walls = [
        colourAt(new THREE.Vector3(14.9, 7, side * 9), west), colourAt(new THREE.Vector3(14.9, 7, side * 9), east),
        colourAt(new THREE.Vector3(14.9, 6.6, side * 13), out.clone().multiplyScalar(side)),
        colourAt(new THREE.Vector3(18, 7, side * 8), west),
        colourAt(new THREE.Vector3(18, 9, side * 12.4), west), // over the doorway
        colourAt(new THREE.Vector3(19, 9, side * 15), west),
      ];
      for (const wall of walls) expect(wall).toEqual(walls[0]);
    }
  });

  it('from the steps to the casino the floor is at least 1.3 m wide at every angle, so two can pass', () => {
    const floor = arcade.world.getStaticFloor(1);
    for (const { id, via: [turn], top, shaft } of CASINO_STAIRS) {
      const steps = { x: turn.x, z: Math.sign(turn.z) * Math.min(Math.abs(shaft.turn.minZ), Math.abs(shaft.turn.maxZ)) };
      for (const [from, to] of [[steps, turn], [turn, top]]) for (const t of grid(0, 1, 0.02)) {
        const [x, z] = [from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t];
        expect(floor.blockedDisc(x, z, CROWD_BODY_RADIUS_M), `${id} ${x}, ${z}`).toBe(false);
        for (let turned = 0; turned < 180; turned += 5) {
          const angle = THREE.MathUtils.degToRad(turned);
          expect(floor.clearWidth(x, z, Math.cos(angle), Math.sin(angle), ONE_PERSON_GAP_M), `${id} ${x}, ${z} at ${turned} degrees`)
            .toBeGreaterThanOrEqual(ONE_PERSON_GAP_M);
        }
      }
    }
  });

  it('two people who meet at the bend of the turn, in the doorway or at the top may brush, but never walk through each other', () => {
    // From middle to middle. At a bend in any route, with no wall near, the steering lets two come to 0.32 m.
    const LEAST_M = { bend: 0.3, door: 0.35, top: 0.35 };
    const LATEST = 180; // 9 s: by then the one on his way up is through the doorway before the other comes
    const WALK_M = 1.6 / 20;
    const [ground, upstairs] = [arcade.world.getStaticFloor(0), arcade.world.getStaticFloor(1)];
    for (const stair of CASINO_STAIRS) {
      const { x, z } = stair.top;
      const down: XZ[] = [{ x: 20.95, z: Math.sign(z) * 12.5, floor: 1 }, { x, z, floor: 1 }, ...stairLine(stair).slice(1)];
      const closest = { bend: Infinity, door: Infinity, top: Infinity };
      const where = { bend: '', door: '', top: '' };
      for (const late of grid(0, LATEST, 1)) for (const ids of [['a', 'b'], ['b', 'a']]) {
        const walkers = [down, [...down].reverse()].map((line, i) =>
          ({ id: ids[i], line, next: 1, at: placeOf(line[0]), steer: createSteerState(line[0].x, line[0].z), from: i === 0 ? late : 0 }));
        const input = (w: (typeof walkers)[number]) =>
          ({ id: w.id, kind: 'customer' as const, ...w.at, target: w.line[w.next] ?? null, fixed: false, pursuing: false });
        for (let frame = 0; walkers.every((w) => w.next < w.line.length); frame++) {
          const out = walkers.filter((w) => frame >= w.from);
          const crowd = new CrowdGrid();
          crowd.rebuild(out.map((w) => {
            const to = w.line[w.next];
            const far = Math.hypot(to.x - w.at.x, to.z - w.at.z);
            return { ...input(w), ...displaced(w.steer, w.at.x, w.at.z), heading: far ? { x: (to.x - w.at.x) / far, z: (to.z - w.at.z) / far } : null };
          }));
          const ctx = { grid: crowd, floor: ground, upstairs, player: null, chokepoints: arcade.world.getChokepoints(),
            waiting: new Set<string>(), stepAside: new Map<string, XZ>(), ghosts: new Set<string>() };
          for (const w of out) {
            const to = w.line[w.next];
            if (!crowdHold(w.steer, input(w), ctx, 0.05)) {
              const far = Math.hypot(to.x - w.at.x, to.z - w.at.z);
              walkTowards(w.at, to, Math.min(1, WALK_M / far));
              if (far <= WALK_M) w.next++;
            }
            stepSteer(w.steer, input(w), ctx, 0.05);
          }
          if (out.length < 2) continue;
          const [a, b] = out.map((w) => displaced(w.steer, w.at.x, w.at.z));
          const apart = Math.hypot(a.x - b.x, a.z - b.z);
          const middle = (a.x + b.x) / 2;
          // The doorway's stretch ends with the casino's wall. Beyond is the stair's top point, a bend of its own.
          const place = middle < stair.flights[0].maxX ? 'bend' : middle < stair.shaft.door.maxX + 0.2 ? 'door' : 'top';
          if (apart >= closest[place]) continue;
          closest[place] = apart;
          where[place] = `${stair.id}, ${late} frames later: ${apart.toFixed(3)} m apart at ${a.x.toFixed(2)}, ${a.z.toFixed(2)}`;
        }
      }
      for (const place of ['bend', 'door', 'top'] as const) {
        // They did meet there, near enough to have to make way.
        expect(closest[place], `${place}: ${where[place]}`).toBeLessThan(SEPARATION_RADIUS_M);
        expect.soft(closest[place], `${place}: ${where[place]}`).toBeGreaterThanOrEqual(LEAST_M[place]);
      }
    }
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
        ['the far side of the doorway', spots([17.09], [side * 13.5, side * 14.2, side * 15], [5.2, 7.7, 9.8]), new THREE.Vector3(1, 0, 0)],
        ['the end wall', spots([14.1, 15, 16.5], [side * 14.75], [5.2, 7.7, 9.8]), new THREE.Vector3(0, 0, 1)],
        ['the wall over the foot', spots([14.1, 15, 15.7], [side * 3.5], [2.6, 4.9, 5.2, 9.8]), new THREE.Vector3(0, 0, 1)],
        ['the wall over the doorway', spots([17], [11.7, 12.6, 13.1].map((z) => side * z), [7.7, 9.8]), new THREE.Vector3(1, 0, 0)],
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
      for (const p of spots([16.7, 17, 17.3], [11.7, 12.6, 13.1].map((z) => side * z), [5.1, 6, 7.3])) expect(boxesAt(p), at(p)).toEqual([]);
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
