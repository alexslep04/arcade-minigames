import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  CRATE_LOOK_LIMIT_RAD,
  CRATE_ROUND_CHANCE,
  CRATE_SEARCH_MAX,
  CRATE_SEARCH_RADIUS_M,
  CRATE_SKIP_CHANCE,
  CrateOpening,
  FOOTSTEP_RANGE_M,
  HIDE_CRATE_SIZE,
  KNOCK_SECONDS,
  SEEN_BEFORE_SECONDS,
  crateForRound,
  cratesToSearch,
  foundOutcome,
  guardToOpen,
  loudnessAt,
  lookThroughSlit,
  slitEye,
  type HideCrate,
} from '../../src/world/hideCrates';
import { freePlace, type FreeFloor } from '../../src/world/freePlace';
import { HideCrates3d } from '../../src/world/hideCrates3d';
import { flatDistance, placeOfEye, type FloorId, type XZ } from '../../src/world/floors';

const crate = (n: number, x: number, z = 0, more: Partial<HideCrate> = {}): HideCrate => ({
  id: `hide_crate_${n}`, x, z, floor: -1, yaw: 0,
  stand: [{ x: x - 1.2, z }, { x: x + 1.2, z }], ...more,
});
/** In a row along x, 2 m apart, out of order. */
const ROW = [crate(0, 6), crate(1, 2), crate(2, 4), crate(3, 0), crate(4, 20)];
const below = (x: number, z = 0): XZ => ({ x, z, floor: -1 });
const ids = (crates: readonly HideCrate[]) => crates.map(({ id }) => Number(id.slice('hide_crate_'.length)));
/** Gives these in turn, then fails. */
const draws = (...values: number[]) => vi.fn(() => {
  if (values.length === 0) throw new Error('one draw too many');
  return values.shift()!;
});
/** A plain seeded generator (mulberry32). */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const always = (value: number) => () => value;

describe('the crate a guard on his round opens (V7 B)', () => {
  it('is one at random, about once in three rounds', () => {
    const rng = seeded(7);
    const opened = Array.from({ length: 6000 }, () => crateForRound(ROW, rng));
    const count = (id: string | null) => opened.filter((c) => (c?.id ?? null) === id).length;
    expect(1 - count(null) / 6000).toBeCloseTo(CRATE_ROUND_CHANCE, 1);
    for (const { id } of ROW) expect(count(id) / 6000).toBeCloseTo(CRATE_ROUND_CHANCE / ROW.length, 1);
    expect(CRATE_ROUND_CHANCE).toBe(1 / 3);
  });

  it('draws two values whether he opens one, opens none, or there is none', () => {
    for (const [crates, first, opens] of [[ROW, 0.3, true], [ROW, 0.34, false], [[], 0, false]] as const) {
      const rng = draws(first, 0.999999);
      expect(crateForRound(crates, rng) !== null).toBe(opens);
      expect(rng).toHaveBeenCalledTimes(2);
    }
  });
});

describe('the crates a guard opens after losing the player (V7 B)', () => {
  it('are up to three within 8 m, nearest first', () => {
    expect(ids(cratesToSearch(below(-0.5), ROW, always(0.9)))).toEqual([3, 1, 2]);
    expect(CRATE_SEARCH_MAX).toBe(3);
    expect(CRATE_SEARCH_RADIUS_M).toBe(8);
    expect(ids(cratesToSearch(below(12), ROW, always(0.9)))).toEqual([0, 2, 4]);
    expect(ids(cratesToSearch(below(28), ROW, always(0.9)))).toEqual([4]);
    expect(cratesToSearch(below(28.01), ROW, always(0.9))).toEqual([]);
  });

  it('each is skipped at one in three, and he goes on to the next', () => {
    expect(CRATE_SKIP_CHANCE).toBe(1 / 3);
    // One value a crate, in the order of the list: 1 and 3 are passed over.
    expect(ids(cratesToSearch(below(-0.5), ROW, draws(0.9, 0.33, 0.34, 0, 0.9)))).toEqual([2, 0]);
    const rng = seeded(3);
    const looks = Array.from({ length: 6000 }, () => cratesToSearch(below(0), [crate(0, 1)], rng).length);
    expect(looks.reduce((a, b) => a + b) / 6000).toBeCloseTo(1 - CRATE_SKIP_CHANCE, 1);
  });

  it('draws one value for every crate, near or not', () => {
    for (const at of [below(0), below(100), { x: 0, z: 0 }]) {
      const rng = vi.fn(always(0.9));
      cratesToSearch(at, ROW, rng);
      expect(rng).toHaveBeenCalledTimes(ROW.length);
    }
  });

  it('are never on another floor', () => {
    expect(cratesToSearch({ x: 0, z: 0 }, ROW, always(0.9))).toEqual([]);
  });
});

describe('seen getting in (V7 B)', () => {
  const at = (id: string, x: number, sinceSeen: number | null) => ({ id, ...below(x), sinceSeen });

  it('sends the guard who sees it, or saw the player in the 2 s before', () => {
    expect(SEEN_BEFORE_SECONDS).toBe(2);
    expect(guardToOpen([at('guard_0', 1, null), at('guard_1', 9, 0)], ROW[3])).toBe('guard_1');
    expect(guardToOpen([at('guard_0', 1, 2)], ROW[3])).toBe('guard_0');
    expect(guardToOpen([at('guard_0', 1, 2.01), at('guard_1', 1, null)], ROW[3])).toBeNull();
    expect(guardToOpen([], ROW[3])).toBeNull();
  });

  it('is one guard: who saw him last, and of two as late the nearer', () => {
    expect(guardToOpen([at('guard_0', 1, 1.5), at('guard_1', 9, 0.5)], ROW[3])).toBe('guard_1');
    expect(guardToOpen([at('guard_0', 9, 0), at('guard_1', 3, 0)], ROW[3])).toBe('guard_1');
  });
});

describe('a guard opens a crate (V7 B)', () => {
  it('knocks at once, and the lid is up 1.5 s later, each once', () => {
    expect(KNOCK_SECONDS).toBe(1.5);
    const opening = new CrateOpening('hide_crate_2', 'guard_1');
    const said: [number, string][] = [];
    for (let frame = 0; frame < 180; frame++) {
      const event = opening.step(1 / 60);
      if (event) said.push([frame, event]);
    }
    expect(said).toEqual([[0, 'knock'], [90, 'lid']]);
  });

  it('stands still with the guards', () => {
    const opening = new CrateOpening('hide_crate_2', 'guard_1');
    expect(opening.step(0)).toBe('knock');
    for (let i = 0; i < 500; i++) expect(opening.step(0)).toBeNull();
    expect(opening.step(KNOCK_SECONDS)).toBe('lid');
  });

  it('found with nothing against him he is sent out; wanted, with the alarm on or with the deed he is caught', () => {
    const clean = { wanted: false, alarm: false, deed: false };
    expect(foundOutcome(clean)).toBe('sent_out');
    for (const why of ['wanted', 'alarm', 'deed'] as const) expect(foundOutcome({ ...clean, [why]: true })).toBe('caught');
  });
});

describe('what is heard and seen from inside (V7 B)', () => {
  it('footsteps are louder nearer, and silent from 10 m', () => {
    expect(FOOTSTEP_RANGE_M).toBe(10);
    const heard = [0, 1, 3, 6, 9.9].map((x) => loudnessAt(ROW[3], below(x)));
    expect(heard[0]).toBe(1);
    expect(heard).toEqual([...heard].sort((a, b) => b - a));
    expect(new Set(heard).size).toBe(heard.length);
    expect(heard[4]).toBeGreaterThan(0);
    expect(loudnessAt(ROW[3], below(10))).toBe(0);
    expect(loudnessAt(ROW[3], below(50))).toBe(0);
    // Straight overhead.
    expect(loudnessAt(ROW[3], { x: 0, z: 0 })).toBe(0);
  });

  it('he looks up to 35 degrees each way, whichever way the crate faces', () => {
    expect(CRATE_LOOK_LIMIT_RAD).toBeCloseTo((35 * Math.PI) / 180);
    const limit = CRATE_LOOK_LIMIT_RAD;
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const box = crate(0, 0, 0, { yaw });
      // The camera's yaw turns the other way about: it looks along -Z at 0.
      const ahead = yaw + Math.PI;
      const inside = { yaw: ahead - 0.6, pitch: 0.6 };
      expect(lookThroughSlit(box, inside)).toBe(inside);
      expect(lookThroughSlit(box, { yaw: ahead + 1, pitch: 0 }).yaw).toBeCloseTo(ahead + limit);
      expect(lookThroughSlit(box, { yaw: ahead - 1, pitch: 0 }).yaw).toBeCloseTo(ahead - limit);
      expect(lookThroughSlit(box, { yaw: ahead, pitch: 1.2 }).pitch).toBeCloseTo(limit);
      expect(lookThroughSlit(box, { yaw: ahead, pitch: -1.2 }).pitch).toBeCloseTo(-limit);
      // Turned round many times before he got in: his yaw doesn't jump.
      const turned = ahead + 6 * Math.PI;
      expect(lookThroughSlit(box, { yaw: turned + 1, pitch: 0 }).yaw).toBeCloseTo(turned + limit);
    }
  });
});

describe('where he climbs out (V7 B)', () => {
  const box = ROW[3];
  const open = () => true;
  /** As `hiding.ts` asks for it. */
  const climbOutPlace = (from: HideCrate, floor: FreeFloor) =>
    freePlace(from.stand.map((p) => ({ ...p, floor: from.floor })), floor, from);

  it('is the first of its two places, or the other one', () => {
    expect(climbOutPlace(box, { isOpen: open, isClear: open })).toEqual(below(-1.2));
    expect(climbOutPlace(box, { isOpen: open, isClear: (p) => p.x > 0 })).toEqual(below(1.2));
    expect(climbOutPlace(box, { isOpen: (p) => p.x > 0, isClear: open })).toEqual(below(1.2));
  });

  it('is on the floor of the crate, on the middle one too', () => {
    for (const floor of [0, -1] as FloorId[]) {
      expect(climbOutPlace({ ...box, floor }, { isOpen: open, isClear: open }).floor ?? 0).toBe(floor);
      expect(climbOutPlace({ ...box, floor }, { isOpen: open, isClear: (p) => p.z > 1 }).floor ?? 0).toBe(floor);
    }
  });

  it('a crate whose both sides are taken lets him out on the nearest free floor', () => {
    const taken = box.stand;
    const isClear = (p: XZ) => taken.every((t) => flatDistance(t, p) >= 0.7);
    const isOpen = (p: XZ) => Math.abs(p.x) > 0.9 || Math.abs(p.z) > 0.9; // the crate itself
    const at = climbOutPlace(box, { isOpen, isClear });
    expect(isClear(at) && isOpen(at)).toBe(true);
    expect(flatDistance(at, box)).toBeLessThan(1.5);
  });

  it('never lets him out behind a wall, though that is nearer', () => {
    // Another room behind the wall North of it, and walls beside it; the free floor he can walk to is a long way South.
    const isOpen = (p: XZ) => p.z < -1.5 || (p.z > -0.5 && Math.abs(p.x) < 1.6);
    const isClear = (p: XZ) => p.z < -1 || p.z > 3;
    const at = climbOutPlace(box, { isOpen, isClear });
    expect(at.z).toBeGreaterThan(3);
  });

  it('with no free floor anywhere near it is one of its own places, never inside the crate', () => {
    expect(climbOutPlace(box, { isOpen: open, isClear: () => false })).toEqual(below(-1.2));
  });

  it('is never on a stair', () => {
    // Beside the foot of the South stairs, both places taken.
    const by = crate(9, 7.95, 24, { stand: [{ x: 7.95, z: 24.6 }, { x: 7.95, z: 23.4 }] });
    const at = climbOutPlace(by, { isOpen: open, isClear: (p) => p.z > 25 });
    expect(at.z >= 25.1 && at.z <= 29.9 && at.x >= 6.95 && at.x <= 11.15).toBe(false);
  });
});

describe('the crate (V7 B)', () => {
  const CRATES = [crate(0, -5, 20, { yaw: Math.PI / 2 }), crate(1, 3, 4, { floor: 0 })];
  const build = () => {
    const scene = new THREE.Scene();
    const crates = new HideCrates3d(scene, CRATES);
    scene.updateMatrixWorld(true);
    return { scene, crates, group: (n: number) => scene.getObjectByName(`hide_crate_${n}`)! };
  };
  const lidOf = (group: THREE.Object3D) => group.getObjectByName('crate_lid')!;
  /** How far its front edge is up. */
  const gap = (group: THREE.Object3D) => -Math.sin(lidOf(group).rotation.x) * HIDE_CRATE_SIZE.d;

  it('stands on its own floor, where it should, big enough for a person', () => {
    const { group, crates } = build();
    expect(group(0).parent!.name).toBe('floor_-1');
    expect(group(1).parent!.name).toBe('floor_0');
    const box = new THREE.Box3().setFromObject(crates.solid('hide_crate_0')!);
    const size = box.getSize(new THREE.Vector3());
    expect(box.min.y).toBeCloseTo(-4);
    // Its front faces East, so its width runs along z.
    expect([size.x, size.y, size.z].map((v) => Number(v.toFixed(3)))).toEqual([HIDE_CRATE_SIZE.d, HIDE_CRATE_SIZE.h, HIDE_CRATE_SIZE.w]);
    expect(Math.min(size.x, size.z)).toBeGreaterThanOrEqual(0.9);
    expect(size.y).toBeGreaterThanOrEqual(1.1);
    // A guard sees over it, but for the lid.
    expect(size.y).toBeLessThan(1.65);
    expect(crates.group('hide_crate_0')).toBe(group(0));
    expect(crates.solid('hide_crate_7')).toBeNull();
  });

  it('its lid is always a little open, and lifts and falls back', () => {
    const { group, crates } = build();
    const [ajar, other] = [gap(group(0)), gap(group(1))];
    expect(ajar).toBeGreaterThan(0.1);
    expect(ajar).toBeLessThan(0.35);
    crates.openLid('hide_crate_0');
    crates.openLid('hide_crate_7');
    crates.update(0);
    expect(gap(group(0))).toBeCloseTo(ajar);
    let last = ajar;
    for (let i = 0; i < 30; i++) {
      crates.update(1 / 60);
      expect(gap(group(0))).toBeGreaterThanOrEqual(last - 1e-9);
      last = gap(group(0));
    }
    expect(last).toBeGreaterThan(0.9 * HIDE_CRATE_SIZE.d);
    expect(gap(group(1))).toBe(other);
    for (let i = 0; i < 180; i++) crates.update(1 / 60);
    expect(gap(group(0))).toBeCloseTo(ajar);
  });

  it('adds no light, and nothing that shines', () => {
    const { scene } = build();
    scene.traverse((o) => {
      expect((o as THREE.Light).isLight ?? false).toBe(false);
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        expect(o.material.emissive.getHex()).toBe(0);
      }
    });
  });

  it('is dark inside for the player in it alone', () => {
    const { group, crates } = build();
    const dark = (n: number) => {
      const shown: boolean[] = [];
      group(n).traverse((o) => { if (o.name.startsWith('crate_inside')) shown.push(o.visible); });
      expect(shown).toHaveLength(2);
      return shown.every(Boolean);
    };
    expect([dark(0), dark(1)]).toEqual([false, false]);
    crates.showInside('hide_crate_0');
    expect([dark(0), dark(1)]).toEqual([true, false]);
    crates.showInside('hide_crate_1');
    expect([dark(0), dark(1)]).toEqual([false, true]);
    crates.showInside(null);
    expect([dark(0), dark(1)]).toEqual([false, false]);
  });

  /** What is drawn of the crate he is in. */
  const drawn = (group: THREE.Object3D) => {
    const meshes: THREE.Mesh[] = [];
    group.traverseVisible((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
    return meshes;
  };
  const NEAR = 0.08; // the game's camera
  const HALF_FOV = THREE.MathUtils.degToRad(36);

  it('through the slit he sees out ahead and to both sides, and somebody standing there', () => {
    const { group, crates } = build();
    CRATES.forEach((spec, n) => {
      crates.showInside(spec.id);
      const eye = new THREE.Vector3().copy(slitEye(spec) as THREE.Vector3);
      expect(placeOfEye(eye).floor ?? 0).toBe(spec.floor);
      for (const side of [-35, 0, 35]) {
        const way = spec.yaw + THREE.MathUtils.degToRad(side);
        for (const [far, height] of [[2.5, 1.65], [6, 1], [9, 1.65]]) {
          const at = new THREE.Vector3(spec.x + Math.sin(way) * far, eye.y - 1.25 + height, spec.z + Math.cos(way) * far);
          const ray = new THREE.Raycaster(eye, at.clone().sub(eye).normalize(), 0, eye.distanceTo(at));
          expect(ray.intersectObjects(drawn(group(n)), false).map((h) => h.object.name), `${side} ${far} ${height}`).toEqual([]);
        }
      }
      // But not up over it, nor down at the floor by it.
      for (const pitch of [-35, 60]) {
        const [y, flat] = [Math.sin(THREE.MathUtils.degToRad(pitch)), Math.cos(THREE.MathUtils.degToRad(pitch))];
        const ray = new THREE.Raycaster(eye, new THREE.Vector3(Math.sin(spec.yaw) * flat, y, Math.cos(spec.yaw) * flat));
        expect(ray.intersectObjects(drawn(group(n)), false).length).toBeGreaterThan(0);
      }
    });
  });

  it('nothing of the crate is so near that the camera cuts it open, wherever he looks', () => {
    const { group, crates } = build();
    const [spec] = CRATES;
    crates.showInside(spec.id);
    const camera = new THREE.PerspectiveCamera(72, 21 / 9, NEAR, 120);
    camera.rotation.order = 'YXZ';
    camera.position.copy(slitEye(spec) as THREE.Vector3);
    const right = Math.tan(HALF_FOV) * camera.aspect;
    for (const yaw of [-1, -0.5, 0, 0.5, 1]) {
      for (const pitch of [-1, -0.5, 0, 0.5, 1]) {
        camera.rotation.set(pitch * CRATE_LOOK_LIMIT_RAD, spec.yaw + Math.PI + yaw * CRATE_LOOK_LIMIT_RAD, 0);
        camera.updateMatrixWorld(true);
        for (const sx of [-1, -0.5, 0, 0.5, 1]) {
          for (const sy of [-1, -0.5, 0, 0.5, 1]) {
            const way = new THREE.Vector3(sx * right, sy * Math.tan(HALF_FOV), -1);
            const perDepth = way.length();
            const ray = new THREE.Raycaster(camera.position, way.normalize().applyQuaternion(camera.quaternion));
            const [hit] = ray.intersectObjects(drawn(group(0)), false);
            if (hit) expect(hit.distance / perDepth, `${yaw} ${pitch} ${sx} ${sy}`).toBeGreaterThan(NEAR);
          }
        }
      }
    }
  });

  it('goes with everything it made, each once', () => {
    const { scene, crates } = build();
    const freed = new Map<object, number>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const resource of [o.geometry, o.material] as THREE.EventDispatcher<{ dispose: object }>[]) {
        if (freed.has(resource)) continue;
        freed.set(resource, 0);
        resource.addEventListener('dispose', () => freed.set(resource, freed.get(resource)! + 1));
      }
    });
    expect(freed.size).toBeGreaterThan(4);
    crates.dispose();
    expect([...freed.values()].every((times) => times === 1)).toBe(true);
    expect(scene.getObjectByName('hide_crate_0')).toBeUndefined();
    expect(scene.getObjectByName('hide_crate_1')).toBeUndefined();
  });
});
