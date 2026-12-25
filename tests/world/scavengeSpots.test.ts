import { describe, expect, it, vi } from 'vitest';
import { SCAVENGE_SPOT_ZONES } from '../../src/sim/config';
import { GLASSES_RETURN, GLASSES_SETS, SPILL_SPOTS } from '../../src/world/jobSpots';
import { SCAVENGE_SPOTS } from '../../src/world/scavengeSpots';

// Fails the whole file if the spot list ever pulls in three.
vi.mock('three', () => {
  throw new Error('scavengeSpots must stay free of three');
});

/** The Token Tap booth kept for Dez. */
const DEZ_BOOTH_X = -27;

describe('scavenge spot candidate list', () => {
  it('has 24 spots whose zones match SCAVENGE_SPOT_ZONES', () => {
    expect(SCAVENGE_SPOTS).toHaveLength(24);
    expect(SCAVENGE_SPOTS.map((s) => s.zone)).toEqual(SCAVENGE_SPOT_ZONES);
    for (const { where } of SCAVENGE_SPOTS) expect(where).toMatch(/^(under|by|beside|behind|between) (the|a) /);
  });

  it('V3C2: spot 0 left the removed lobby bench; spot 3 sits by the Lost and Found bin', () => {
    expect(SCAVENGE_SPOTS[0]).toEqual({ x: -13.5, y: 0.05, z: -21.35, zone: 'lobby', where: 'beside the potted plant' });
    expect(SCAVENGE_SPOTS[3]).toEqual({ x: -11.6, y: 0.05, z: -15.3, zone: 'lobby', where: 'by the Lost and Found bin' });
  });

  it('keeps Token Tap spots off the glasses and away from the booth kept for Dez', () => {
    const glasses = [...GLASSES_SETS.flat(), GLASSES_RETURN];
    for (const spot of SCAVENGE_SPOTS.filter((s) => s.zone === 'bar')) {
      for (const g of glasses) {
        expect(Math.hypot(spot.x - g.x, spot.y - g.y, spot.z - g.z)).toBeGreaterThanOrEqual(0.6);
      }
      // Only the booth row (z > 19) belongs to Dez's table.
      if (spot.z > 19) expect(Math.abs(spot.x - DEZ_BOOTH_X)).toBeGreaterThanOrEqual(2);
    }
    for (const spot of SCAVENGE_SPOTS) {
      for (const spill of SPILL_SPOTS) {
        expect(Math.hypot(spot.x - spill.x, spot.z - spill.z)).toBeGreaterThanOrEqual(0.6);
      }
    }
  });
});
