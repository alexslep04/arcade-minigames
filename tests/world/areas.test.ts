import { describe, expect, it } from 'vitest';
import { pocketAreaAt, RESTROOM_AREAS } from '../../src/world/areas';
import { RESTROOM_ANNEX_BOUNDS, SOUTH_RESTROOM_ANNEX_BOUNDS } from '../../src/world/scene';
import { CASINO_RESTROOM_BOUNDS } from '../../src/world/stallLayout';

describe('pocketAreaAt', () => {
  it.each([
    [23, 0, 'casino'], [-25, 10, 'bar'], [-34, -10, 'restroom'],
    [-1, 26, 'restroom'], [0, 0, 'arcade'], [-20, -10, 'arcade'],
  ])('maps (%d, %d) to %s', (x, z, area) => {
    expect(pocketAreaAt(x, z)).toBe(area);
  });

  it('keeps restroom rectangles in step with the scene annexes', () => {
    expect(RESTROOM_AREAS).toEqual(
      [RESTROOM_ANNEX_BOUNDS, SOUTH_RESTROOM_ANNEX_BOUNDS, CASINO_RESTROOM_BOUNDS].map(
        ({ minX, maxX, minZ, maxZ }) => ({ minX, maxX, minZ, maxZ }),
      ),
    );
  });
});
