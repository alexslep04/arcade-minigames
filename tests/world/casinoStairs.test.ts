import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CASINO_STAIRS, FLOOR_Y, stairLine, groundPath, groundY } from '../../src/world/floors';
import { walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';

describe('casino balcony', () => {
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
