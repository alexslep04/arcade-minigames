import { describe, expect, it, vi } from 'vitest';
import { GLASSES_PER_JOB, GLASSES_SET_COUNT, SPILL_SPOT_COUNT } from '../../src/sim/config';
import { GLASSES_SETS, SPILL_SPOTS } from '../../src/world/jobSpots';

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

  it('spreads spills 3 bar, 3 restroom hallway, 2 snack alcove', () => {
    expect(SPILL_SPOTS.map((s) => s.area)).toEqual(
      ['bar', 'bar', 'bar', 'restrooms', 'restrooms', 'restrooms', 'snack', 'snack']);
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
