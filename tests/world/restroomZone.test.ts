import { describe, expect, it } from 'vitest';
import { ArcadeWorld, getPlayerRestroom } from '../../src/world/scene';

describe('getPlayerRestroom', () => {
  it.each([
    ['west_restroom', 'mid-floor', { x: -33, z: -10.5 }],
    ['west_restroom', 'inside a stall', { x: -36.6, z: -11 }],
    ['west_restroom', 'at the back of a stall', { x: -37.95, z: -11 }],
    ['south_restroom', 'mid-floor', { x: -1, z: 25 }],
    ['south_restroom', 'inside a stall', { x: -1.5, z: 28.65 }],
    ['south_restroom', 'at the back of a stall', { x: -1.5, z: 29.95 }],
    ['employee_restroom', 'mid-floor', { x: -15, z: -30.2 }],
    ['employee_restroom', 'inside its stall', { x: -13.0, z: -31.88 }],
  ] as const)('is %s for a point %s', (zone, _where, pos) => {
    expect(getPlayerRestroom(pos)).toBe(zone);
  });

  it.each([
    ['the central hall', { x: 0, z: 0 }],
    ['the arcade side of the West doorway', { x: -30.5, z: -10.5 }],
    ['the arcade side of the South doorway', { x: -1, z: 22.5 }],
    ['the employee room', { x: -12.65, z: -24.6 }],
    ['the employee room\'s West end, where the restroom was', { x: -15, z: -24.2 }],
    ['the lobby in front of the employee room', { x: -15.7, z: -22.5 }],
  ])('is null in %s', (_where, pos) => {
    expect(getPlayerRestroom(pos)).toBeNull();
  });

  it('is exposed on the world', () => {
    expect(ArcadeWorld.prototype.getPlayerRestroom({ x: -33, z: -10.5 })).toBe('west_restroom');
  });
});
