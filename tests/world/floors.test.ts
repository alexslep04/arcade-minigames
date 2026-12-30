import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AREA_SPECS } from '../../src/world/doorRegistry';
import {
  EYE_HEIGHT_M,
  FLOOR_Y,
  STAIRS,
  STEEPEST_FLIGHT,
  distanceOnFloor,
  floorAtY,
  floorOf,
  floorUnderfoot,
  floorsMeet,
  groundPath,
  groundY,
  inRect,
  nearness,
  placeOf,
  placeOfEye,
  placeOfFeet,
  sameFloor,
  shifted,
  stairAt,
  type FloorRect,
  type Place,
  type StairSpec,
} from '../../src/world/floors';
import floorsSource from '../../src/world/floors.ts?raw';

/** Down to the North, over a landing, and on down to the East. */
const STAIR: StairSpec = {
  id: 'made_up',
  flights: [
    { minX: 0, maxX: 2, minZ: -4, maxZ: 0, axis: 'z', from: -2, to: 0 },
    { minX: 0, maxX: 2, minZ: -6, maxZ: -4, axis: 'z', from: -2, to: -2 },
    { minX: 2, maxX: 6, minZ: -6, maxZ: -4, axis: 'x', from: -2, to: -4 },
  ],
  top: { x: 1, z: 1 },
  bottom: { x: 7, z: -5, floor: -1 },
  via: [{ x: 1, z: -5 }],
};
const STAIR_LIST = [STAIR];

const overlap = (a: FloorRect, b: FloorRect) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;

/** What stops a walk down it from point to point: the walkers' rules need each to meet the next. */
function walkFaults({ id, flights, top, via, bottom }: StairSpec, stairs: readonly StairSpec[]): string[] {
  const points = [top, ...via, bottom];
  return [
    ...points.slice(1).filter((p, i) => !floorsMeet(points[i], p, stairs)).map((p) => `${id}: no way to ${p.x}, ${p.z}`),
    ...points.slice(1).flatMap((p, i) => [[points[i], p], [p, points[i]]]).filter(([a, b]) => !groundPath(a, b, stairs))
      .map(([a, b]) => `${id}: no walk from ${a.x}, ${a.z} to ${b.x}, ${b.z}`),
    ...points.filter((p) => floorUnderfoot(p, stairs) !== floorOf(p)).map((p) => `${id}: wrong floor at ${p.x}, ${p.z}`),
    ...(floorOf(top) === 0 && floorOf(bottom) === -1 ? [] : [`${id}: its ends`]),
    ...flights.filter(({ axis, minX, maxX, minZ, maxZ, from, to }) =>
      Math.abs(to - from) > STEEPEST_FLIGHT * (axis === 'x' ? maxX - minX : maxZ - minZ) + 1e-9).map(() => `${id}: too steep`),
  ];
}

/** What is wrong with where the flights lie, seen from above. */
function flightFaults(stairs: readonly StairSpec[], rooms: readonly FloorRect[]): string[] {
  const flights = stairs.flatMap(({ id, flights: own }) => own.map((flight, i) => ({ name: `${id} ${i}`, flight })));
  return flights.flatMap(({ name, flight }, i) => [
    ...flights.slice(i + 1).filter((other) => overlap(flight, other.flight)).map((other) => `${name} over ${other.name}`),
    ...rooms.filter((room) => overlap(flight, room)).map((room) => `${name} over the room at ${room.minX}, ${room.minZ}`),
  ]);
}

describe('floors', () => {
  it('a missing floor is the middle one', () => {
    expect(floorOf({})).toBe(0);
    expect(floorOf({ floor: -1 })).toBe(-1);
    expect(sameFloor({}, { floor: 0 })).toBe(true);
    expect(sameFloor({}, { floor: -1 })).toBe(false);
  });

  it('people straight above each other are infinitely far apart', () => {
    expect(distanceOnFloor({ x: 3, z: 4 }, { x: 3, z: 4, floor: -1 })).toBe(Infinity);
    expect(distanceOnFloor({ x: 0, z: 0, floor: -1 }, { x: 3, z: 4, floor: -1 })).toBe(5);
    expect(distanceOnFloor({ x: 0, z: 0 }, { x: 3, z: 4, floor: 0 })).toBe(5);
  });

  it('floorAtY changes halfway down', () => {
    expect(FLOOR_Y).toEqual({ [-1]: -4, 0: 0, 1: 5 });
    expect([1, 0, -1.99, -2, -2.01, -4].map(floorAtY)).toEqual([0, 0, 0, 0, -1, -1]);
  });

  it('ground height runs evenly along a flight and is flat on a landing', () => {
    const y = (x: number, z: number) => groundY({ x, z }, STAIR_LIST);
    expect([0, -1, -2, -3, -4].map((z) => y(1, z))).toEqual([0, -0.5, -1, -1.5, -2]);
    expect([-4.5, -5, -5.9].map((z) => y(1, z))).toEqual([-2, -2, -2]);
    expect([2, 3, 4, 5, 6].map((x) => y(x, -5))).toEqual([-2, -2.5, -3, -3.5, -4]);
  });

  it('off the stairs the ground is the floor the point is on', () => {
    expect(groundY({ x: 20, z: 20 }, STAIR_LIST)).toBe(0);
    expect(groundY({ x: 20, z: 20, floor: -1 }, STAIR_LIST)).toBe(-4);
    expect(groundY({ x: 1, z: -2 })).toBe(0);
  });

  it('knows which stair a point is on', () => {
    expect(stairAt({ x: 1, z: -5 }, STAIR_LIST)).toBe(STAIR);
    expect(stairAt({ x: 3, z: -1 }, STAIR_LIST)).toBeNull();
    expect(stairAt({ x: 1, z: -5 })).toBeNull();
  });

  it('a rectangle holds only points of its own floor', () => {
    const room = { minX: 0, maxX: 4, minZ: 0, maxZ: 4 };
    expect(inRect({ x: 2, z: 2 }, room)).toBe(true);
    expect(inRect({ x: 2, z: 5 }, room)).toBe(false);
    expect(inRect({ x: 2, z: 2, floor: -1 }, room)).toBe(false);
    expect(inRect({ x: 2, z: 2, floor: -1 }, { ...room, floor: -1 })).toBe(true);
    expect(inRect({ x: 2, z: 2 }, { ...room, floor: -1 })).toBe(false);
  });

  it('a copy keeps its floor, and leaves the middle one unsaid', () => {
    const below = { x: 1, z: 2, floor: -1, yaw: 3 } as const;
    expect(placeOf(below)).toStrictEqual({ x: 1, z: 2, floor: -1 });
    expect(placeOf({ x: 1, z: 2, floor: 0 })).toStrictEqual({ x: 1, z: 2 });
    expect(shifted(below, 1, -1)).toStrictEqual({ x: 2, z: 1, floor: -1 });
  });

  it('takes the floor from the feet or the eye, also in a seat and in a jump', () => {
    expect(placeOfFeet({ x: 1, y: 0, z: 2 })).toStrictEqual({ x: 1, z: 2 });
    expect(placeOfFeet({ x: 1, y: -4, z: 2 })).toStrictEqual({ x: 1, z: 2, floor: -1 });
    for (const up of [0, EYE_HEIGHT_M, 1.2, 2.8]) {
      expect(placeOfEye({ x: 1, y: up, z: 2 }), `${up}`).toStrictEqual({ x: 1, z: 2 });
      expect(placeOfEye({ x: 1, y: up - 4, z: 2 }), `${up} below`).toStrictEqual({ x: 1, z: 2, floor: -1 });
    }
  });

  it('sorts what is on the same floor before anything on another', () => {
    const from = { x: 0, z: 0, floor: -1 } as const;
    const spots = [{ x: 0, z: 0 }, { x: 50, z: 0, floor: -1 }, { x: 5, z: 0 }, { x: 2, z: 0, floor: -1 }] as const;
    const order = [0, 1, 2, 3].sort((a, b) => nearness(from, spots[a]) - nearness(from, spots[b]));
    expect(order).toEqual([3, 1, 0, 2]);
  });

  it('no two flights share a point seen from above, and none lies over or under a room', () => {
    // A stair's own well is a part of the corridor it leads to.
    const inWell = (r: FloorRect) => STAIRS.some(({ well }) => well && r.minX >= well.block.minX && r.maxX <= well.block.maxX &&
      r.minZ >= well.block.minZ && r.maxZ <= well.block.maxZ);
    const rooms = AREA_SPECS.flatMap((area) => area.bounds).filter((bounds) => !inWell(bounds));
    expect(flightFaults(STAIRS, rooms)).toEqual([]);
    expect(flightFaults(STAIR_LIST, [])).toEqual([]);
    expect(flightFaults([STAIR, { ...STAIR, id: 'again' }], [])).not.toEqual([]);
    expect(flightFaults(STAIR_LIST, [{ minX: 1, maxX: 3, minZ: -3, maxZ: 3, floor: -1 }])).toHaveLength(1);
  });

  it('every stair can be walked, point to point', () => {
    expect(STAIRS.flatMap((stair) => walkFaults(stair, STAIRS))).toEqual([]);
    expect(walkFaults(STAIR, STAIR_LIST)).toEqual([]);
    const straight = { ...STAIR, via: [] };
    expect(walkFaults(straight, [straight])).toContain('made_up: no way to 7, -5');
    const steep = { ...STAIR, flights: [{ ...STAIR.flights[0], from: -5 }] };
    expect(walkFaults(steep, [steep])).toContain('made_up: too steep');
  });

  it('no stair is one-way for a rounding error at the edge of a flight', () => {
    // 6.13 comes out a hair farther on when the way up is measured from the foot.
    const line = (minZ: number, maxZ: number, via: number): StairSpec => {
      const stair: StairSpec = {
        id: `${minZ} to ${maxZ}`, flights: [{ minX: 0, maxX: 2, minZ, maxZ, axis: 'z', from: 0, to: -4 }],
        top: { x: 1, z: minZ - 1 }, bottom: { x: 1, z: maxZ + 1, floor: -1 }, via: [],
      };
      const landing = { x: 1, z: via };
      return { ...stair, via: [{ ...landing, floor: floorUnderfoot(landing, [stair]) }] };
    };
    const known = line(-0.1, 6.13, 3.02);
    for (const top of [known.top, { x: 1, z: -0.7 }, { x: 1, z: -1.5 }]) {
      expect(walkFaults({ ...known, top }, [known])).toEqual([]);
    }
    const faults: string[] = [];
    for (let i = 0; i < 3000; i++) {
      const minZ = ((i * 37) % 2000 - 1000) / 100;
      const maxZ = minZ + (400 + (i * 53) % 400) / 100;
      const stair = line(minZ, maxZ, Math.round((minZ + maxZ) * 50) / 100);
      faults.push(...walkFaults(stair, [stair]));
    }
    expect(faults).toEqual([]);
  });

  it('the tolerance at an edge is no step, off the stair or between two of its flights', () => {
    for (const d of [-2e-6, -5e-7, 0, 5e-7, 2e-6]) {
      expect(groundY({ x: 1, z: d }, STAIR_LIST), `top ${d}`).toBeCloseTo(0, 5);
      expect(groundY({ x: 1, z: d }, STAIR_LIST)).toBeLessThanOrEqual(0);
      expect(groundY({ x: 1, z: -4 + d }, STAIR_LIST), `landing ${d}`).toBeCloseTo(-2, 5);
      expect(groundY({ x: 2 + d, z: -5 }, STAIR_LIST), `second flight ${d}`).toBeCloseTo(-2, 5);
      expect(groundY({ x: 6 + d, z: -5, floor: -1 }, STAIR_LIST), `foot ${d}`).toBeCloseTo(-4, 5);
      expect(groundY({ x: 6 + d, z: -5, floor: -1 }, STAIR_LIST)).toBeGreaterThanOrEqual(-4);
    }
    expect(stairAt({ x: 1, z: 0.001 }, STAIR_LIST)).toBeNull();
  });

  it('two people on the landing at half height meet, whichever floor each counts as', () => {
    const player = placeOfFeet({ x: 0.5, y: -2.0000000238, z: -5 });
    const node: Place = { x: 1.5, z: -5 };
    expect([floorOf(player), floorOf(node)]).toEqual([-1, 0]);
    expect(distanceOnFloor(player, node, STAIR_LIST)).toBe(1);
    expect(groundPath(player, node, STAIR_LIST)).not.toBeNull();
    expect(groundPath(node, player, STAIR_LIST)).not.toBeNull();
  });

  it('a jump in the basement is still in the basement', () => {
    const jump = 1.05;
    const eye = new Vector3(1, FLOOR_Y[-1] + jump + EYE_HEIGHT_M, 2);
    expect(eye.y).toBeCloseTo(-1.3);
    expect(placeOfEye(eye)).toStrictEqual({ x: 1, z: 2, floor: -1 });
    // The eye's own height is upstairs already, so a bare vector is no position.
    expect(floorAtY(eye.y)).toBe(0);
    // @ts-expect-error `floor` is a method of a vector
    const position: Place = eye;
    expect(position).toBe(eye);
  });

  it('imports nothing', () => {
    expect(floorsSource).not.toMatch(/^\s*import\b|\bimport\(|\bfrom '/m);
  });
});
