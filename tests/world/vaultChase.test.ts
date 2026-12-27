import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { VAULT_LOBBY_BOUNDS, VAULT_ROOM_BOUNDS } from '../../src/world/vaultLayout';
import { roomChase } from './roomChase';

/** V5D: nowhere in the lobby or the vault is a place to wait out a guard, the corner behind the open leaf included. */
const LOBBY: XZ[] = [];
for (const x of [29.75, 30.4, 31.0, 31.4]) for (const z of [-4.0, -3.4, -2.0, -0.6, 0]) LOBBY.push({ x, z });
const VAULT: XZ[] = [];
for (const x of [32.4, 33.4, 34.4, 35.1]) for (const z of [-5.0, -3.6, -2.0, -0.4, 0.6]) VAULT.push({ x, z });

describe('chased into the vault or its lobby (V5D)', () => {
  let chase: Awaited<ReturnType<typeof roomChase>>;
  beforeAll(async () => { chase = await roomChase(); }, 60_000);
  afterAll(() => chase.dispose());

  it('the spots are in the two rooms', () => {
    for (const [spots, r] of [[LOBBY, VAULT_LOBBY_BOUNDS], [VAULT, VAULT_ROOM_BOUNDS]] as const) {
      for (const { x, z } of spots) expect(x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ).toBe(true);
    }
  });

  it.each([['vault_lobby', 'lit', LOBBY], ['vault_lobby', 'dark', LOBBY], ['vault', 'lit', VAULT], ['vault', 'dark', VAULT]] as const)(
    '%s, %s: he is caught wherever he stands, alarmed or chased in', (room, light, spots) => {
      const escaped: string[] = [];
      for (const spot of spots) {
        if (chase.alarmed(room, spot, light === 'dark') !== 'caught') escaped.push(`alarm: ${spot.x}, ${spot.z}`);
        if (chase.chasedIn(room, spot, light === 'dark') === 'escaped') escaped.push(`chase: ${spot.x}, ${spot.z}`);
      }
      expect(escaped).toEqual([]);
    }, 240_000);
});
