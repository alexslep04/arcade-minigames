import { describe, expect, it, vi } from 'vitest';
import { GLASSES_PER_JOB, GLASSES_SET_COUNT, SPILL_SPOT_COUNT } from '../../src/sim/config';
import { GLASSES_RETURN, GLASSES_SETS, SPILL_SPOTS } from '../../src/world/jobSpots';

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

  it('never puts two glasses close enough to share a hit volume', () => {
    const all = [...GLASSES_SETS.flat(), GLASSES_RETURN];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(0.2);
    }));
  });
});
