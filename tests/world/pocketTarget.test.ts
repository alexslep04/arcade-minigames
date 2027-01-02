import * as THREE from 'three';
import { expect, it } from 'vitest';
import { pocketInReach } from '../../src/world/pocketTarget';

const eye = new THREE.Vector3(0, 1.65, 0);
const ahead = new THREE.Vector3(0, 0, 1);
const world = { canReach: () => true };
const person = (id: string, z: number, yaw = 0, floor: 0 | 1 = 0) => ({ id, at: { x: 0, z, floor }, yaw });

it('takes the nearest pocket in reach from behind, and a full one before an empty', () => {
  expect(pocketInReach([person('a', 1.8), person('b', 1)], eye, ahead, world)).toEqual({ id: 'b', distance: 1 });
  expect(pocketInReach([person('a', 1.8), person('b', 1)], eye, ahead, world, (id) => id === 'b')?.id).toBe('a');
  expect(pocketInReach([person('b', 1)], eye, ahead, world, () => true)?.id).toBe('b');
});

it('nobody too far, facing him, behind him, on another floor or behind something', () => {
  for (const p of [person('a', 2.1), person('a', 1, Math.PI), person('a', -1), person('a', 1, 0, 1)]) {
    expect(pocketInReach([p], eye, ahead, world)).toBeNull();
  }
  expect(pocketInReach([person('a', 1)], eye, ahead, { canReach: () => false })).toBeNull();
});
