import { describe, expect, it, vi } from 'vitest';
import {
  GLASSES_PER_JOB,
  GLASSES_SET_COUNT,
  SOAP_DISPENSER_COUNT,
  SPILL_SPOT_COUNT,
  TOILET_COUNT,
  TRASH_BIN_COUNT,
  VENDING_MACHINE_COUNT,
} from '../../src/sim/config';
import {
  GLASSES_SETS,
  JUKEBOX_SPOT,
  SOAP_DISPENSERS,
  SPILL_SPOTS,
  TOILET_SPOTS,
  TRASH_BINS,
  VENDING_MACHINES,
} from '../../src/world/jobSpots';

// Fails the whole file if the spot lists ever pull in three.
vi.mock('three', () => {
  throw new Error('jobSpots must stay free of three');
});

describe('job spot candidate lists', () => {
  it('match the sim job target ranges', () => {
    expect(SPILL_SPOTS).toHaveLength(SPILL_SPOT_COUNT);
    expect(GLASSES_SETS).toHaveLength(GLASSES_SET_COUNT);
    for (const set of GLASSES_SETS) expect(set).toHaveLength(GLASSES_PER_JOB);
  });

  it('the job spots match their counts and the stall mapping', () => {
    expect([TRASH_BINS, VENDING_MACHINES, SOAP_DISPENSERS, TOILET_SPOTS].map((spots) => spots.length))
      .toEqual([TRASH_BIN_COUNT, VENDING_MACHINE_COUNT, SOAP_DISPENSER_COUNT, TOILET_COUNT]);
    expect(TOILET_SPOTS.map(({ restroom, stall }) => `${restroom} ${stall}`)).toEqual([
      'west 0', 'west 1', 'west 2', 'west 3', 'west 4', 'south 0', 'south 1', 'south 2', 'south 3', 'south 4']);
    for (const [index, x, z] of [[2, -37.65, -11.0], [7, -1.5, 29.65]]) {
      expect(TOILET_SPOTS[index].x).toBeCloseTo(x, 6);
      expect(TOILET_SPOTS[index].z).toBeCloseTo(z, 6);
    }
    expect(JUKEBOX_SPOT).toEqual({ x: -22.4, z: 2.5, frontZ: 2.81 });
  });

  it('every bin has its own area label', () => {
    const areas = TRASH_BINS.map(({ area }) => area);
    expect(areas.every((area) => area?.trim())).toBe(true);
    expect(new Set(areas).size).toBe(TRASH_BINS.length);
    expect(areas).toEqual(['lobby', 'West Wing', 'east hall', 'west hall', 'near the bar', 'casino']);
  });

  it('pins the bins, vending machines and soap dispensers', () => {
    expect(TRASH_BINS.map(({ x, z }) => [x, z])).toEqual(
      [[-4.2, -21.8], [-29.8, -14.8], [12.2, -11.5], [-14.2, 3.2], [-14.2, 14.8], [18.2, -11.5]]);
    expect(VENDING_MACHINES.map((m) => [m.id, m.x, m.z, m.area, m.stand.x])).toEqual([
      ['vending_0', -30.2, -18.2, 'west', -29.2],
      ['vending_1', -30.2, -16.6, 'west', -29.2],
      ['vending_2', -30.2, -3.6, 'west', -29.2],
      ['vending_3', -30.2, -2.0, 'west', -29.2],
      ['vending_4', 12.1, 16.0, 'snack', 11.1],
      ['vending_5', 12.1, 17.8, 'snack', 11.1],
    ]);
    for (const { z, rotY, area, stand } of VENDING_MACHINES) {
      expect(stand.z).toBe(z);
      expect(rotY).toBe(area === 'west' ? Math.PI / 2 : -Math.PI / 2);
    }
    expect(SOAP_DISPENSERS.map(({ x, y, z, restroom }) => [x, y, z, restroom])).toEqual([
      [-31.5, 0.95, -7.88, 'west'], [-31.5, 0.95, -6.88, 'west'], [-31.5, 0.95, -5.88, 'west'],
      [1.62, 0.95, 23.5, 'south'], [2.62, 0.95, 23.5, 'south'], [3.62, 0.95, 23.5, 'south'],
    ]);
  });

  it('spreads spills 3 bar, 3 restroom hallway, 2 snack alcove, 1 casino restroom', () => {
    expect(SPILL_SPOTS.map((s) => s.area)).toEqual(
      ['bar', 'bar', 'bar', 'restrooms', 'restrooms', 'restrooms', 'snack', 'snack', 'restrooms']);
    expect(SPILL_SPOTS[8]).toEqual({ x: 31.2, z: -10.5, area: 'restrooms' });
    for (const { x, z, area } of SPILL_SPOTS) {
      if (area !== 'snack') continue;
      expect(x).toBeGreaterThanOrEqual(-15);
      expect(x).toBeLessThanOrEqual(13);
      expect(z).toBeGreaterThanOrEqual(15);
      expect(z).toBeLessThanOrEqual(23);
    }
  });

  it('has 4 layouts of 3 spots, one table, one bar end and one booth each', () => {
    expect(GLASSES_SETS).toHaveLength(GLASSES_SET_COUNT);
    for (const layout of GLASSES_SETS) {
      expect(layout.map((spot) => spot.place).sort()).toEqual(['bar_end', 'booth', 'table']);
    }
  });

  it('pins the layouts', () => {
    expect(GLASSES_SETS).toEqual([
      [
        { x: -27.05, y: 0.45, z: 5.45, place: 'table' },
        { x: -28.0, y: 1.08, z: 14.35, place: 'bar_end' },
        { x: -22.8, y: 0.835, z: 20.4, place: 'booth' },
      ],
      [
        { x: -28.1, y: 0.45, z: 5.75, place: 'table' },
        { x: -28.0, y: 1.08, z: 9.65, place: 'bar_end' },
        { x: -18.3, y: 0.835, z: 20.4, place: 'booth' },
      ],
      [
        { x: -27.05, y: 0.45, z: 5.78, place: 'table' },
        { x: -29.0, y: 1.08, z: 14.35, place: 'bar_end' },
        { x: -17.7, y: 0.835, z: 20.75, place: 'booth' },
      ],
      [
        { x: -28.1, y: 0.45, z: 5.45, place: 'table' },
        { x: -29.0, y: 1.08, z: 9.65, place: 'bar_end' },
        { x: -22.2, y: 0.835, z: 20.75, place: 'booth' },
      ],
    ]);
  });

  it('never puts two glasses, across all layouts, close enough to share a hit volume', () => {
    const all = GLASSES_SETS.flat();
    expect(all).toHaveLength(12);
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(0.25);
    }));
  });
});
