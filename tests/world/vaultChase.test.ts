import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { areaAt } from '../../src/world/doorRegistry';
import { roomChase } from './roomChase';

/**
 * V5D: nowhere between the doors of the two stairs (V7), or in the vault, is a place to wait out a guard:
 * the hallway with its corners, the passage, both stairs, and the corners behind their doors' open leaves.
 */
const down = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const HALLWAY: XZ[] = [];
for (const x of [28.7, 30.9]) for (const z of [-0.4, 3, 6.5, 10, 13.6]) HALLWAY.push(down(x, z));
const PASSAGE = [down(26, 11.4), down(22, 13.6), down(18, 11.4), down(16.4, 13.4)];
const ON_STAIRS: XZ[] = [{ x: 29.8, z: -2.6 }, { x: 30.9, z: -1.4 }, { x: 33, z: -2 }, { x: 35.7, z: -2.6 }, { x: 35.7, z: 0.8 }, down(32, 0.2),
  { x: 13.6, z: 12.6 }, { x: 14.5, z: 13.6 }, { x: 14, z: 15.5 }, { x: 13.6, z: 18.4 }, { x: 16.4, z: 18.4 }, down(16, 15)];
const VAULT: XZ[] = [];
for (const x of [31.9, 32.9, 33.9, 34.6]) for (const z of [3.5, 4.9, 6.5, 8.1, 9.1]) VAULT.push(down(x, z));

describe('chased into the vault or the way to it (V5D, V7)', () => {
  let chase: Awaited<ReturnType<typeof roomChase>>;
  beforeAll(async () => { chase = await roomChase(); }, 60_000);
  afterAll(() => chase.dispose());

  it('the spots are in the two rooms', () => {
    for (const spot of [...HALLWAY, ...PASSAGE, ...ON_STAIRS]) expect(areaAt(spot)?.id, `${spot.x}, ${spot.z}`).toBe('vault_lobby');
    for (const spot of VAULT) expect(areaAt(spot)?.id).toBe('vault');
  });

  it.each([
    ['vault_lobby', 'lit', 'the hallway', HALLWAY], ['vault_lobby', 'dark', 'the hallway', HALLWAY],
    ['vault_lobby', 'lit', 'the passage', PASSAGE], ['vault_lobby', 'dark', 'the passage', PASSAGE],
    ['vault_lobby', 'lit', 'the stairs', ON_STAIRS], ['vault_lobby', 'dark', 'the stairs', ON_STAIRS],
    ['vault', 'lit', 'the vault', VAULT], ['vault', 'dark', 'the vault', VAULT],
  ] as const)(
    '%s, %s, %s: he is caught wherever he stands, alarmed or chased in', (room, light, _, spots) => {
      const escaped: string[] = [];
      for (const spot of spots) {
        if (chase.alarmed(room, spot, light === 'dark') !== 'caught') escaped.push(`alarm: ${spot.x}, ${spot.z}`);
        if (chase.chasedIn(room, spot, light === 'dark') === 'escaped') escaped.push(`chase: ${spot.x}, ${spot.z}`);
      }
      expect(escaped).toEqual([]);
    }, 240_000);
});
