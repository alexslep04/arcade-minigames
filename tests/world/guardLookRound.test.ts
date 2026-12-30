import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AreaId } from '../../src/world/doorRegistry';
import type { FloorId } from '../../src/world/floors';
import { roomChase } from './roomChase';

/** V4F: a guard in a room the player hides in looks all round it. The player stands still in the open. */
const SPOTS = [
  ['security_room', 'the locker front', 14, -21.7],
  ['security_room', 'beside the door', 14, -16.2],
  ['security_room', 'the north-east corner', 16, -22],
  // As far from the walls as in the old stockroom.
  ['prize_cage', 'behind the open door', -3.8, 13.3, -1],
  ['prize_cage', 'the far end', -4, 11.9, -1],
  ['manager_office', 'behind the open door', -24.5, -27.4],
  ['manager_office', 'the west side', -25, -28.6],
  ['electrical_room', 'behind the open door', 3.96, 21.1, -1],
  ['electrical_room', 'the west side', 0.96, 20.1, -1],
  ['employee_room', 'behind the open door', -13.69, -24.27],
  ['employee_room', 'the front west corner', -16.4, -23.9],
  ['employee_room', 'past the bench', -16.4, -28.1],
  ['employee_room', 'the back east corner', -10.1, -28.1],
  ['employee_room', 'the corner by the couch', -10.1, -24.9],
  ['employee_restroom', 'behind the open door', -16.35, -29.4],
  ['employee_restroom', 'the back west corner', -16.4, -32.2],
  ['employee_restroom', 'between the sink and the door wall', -12.6, -29.35],
  ['employee_restroom', 'between the sink and the stall', -12.6, -30.75],
] as const satisfies readonly (readonly [AreaId, string, number, number, FloorId?])[];
const LONG = 60_000;

describe.each([['lit', false], ['dark', true]] as const)('a player standing still in a room, %s', (_, dark) => {
  let chase: Awaited<ReturnType<typeof roomChase>>;
  beforeAll(async () => { chase = await roomChase(); }, LONG);
  afterAll(() => chase.dispose());

  it.each(SPOTS)('%s, %s: a guard sent by the alarm finds him', (room, _name, x, z, floor?: FloorId) => {
    expect(chase.alarmed(room, { x, z, floor }, dark)).toBe('caught');
    // He could stand there: nothing pushed him off.
    expect(Math.hypot(chase.here().x - x, chase.here().z - z)).toBeLessThan(0.3);
  }, LONG);

  it.each(SPOTS)('%s, %s: a guard chasing him in finds him', (room, _name, x, z, floor?: FloorId) => {
    // Null: caught before he got there.
    expect(chase.chasedIn(room, { x, z, floor }, dark)).not.toBe('escaped');
  }, LONG);
});
