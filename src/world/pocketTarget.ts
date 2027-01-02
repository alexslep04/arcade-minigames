import * as THREE from 'three';
import type { XZ } from './crowd';
import { eyeLevelAt, floorsMeet, placeOfEye } from './floors';
import type { InteractableManager } from './interactables';

const REACH_M = 2;

/**
 * Whose pocket the player could pick (V3C2 §3.3), guards and workers alike: within 2 m, from behind
 * (both facing the same way, the other one ahead) and in reach. The nearest wins; ruling R23: one that
 * `isEmpty` says was tried this shift, only when there is no other.
 */
export function pocketInReach(
  people: Iterable<{ id: string; at: XZ; yaw: number }>, eye: THREE.Vector3, forward: THREE.Vector3,
  world: Pick<InteractableManager, 'canReach'>, isEmpty: (id: string) => boolean = () => false,
): { id: string; distance: number } | null {
  const look = forward.clone().setY(0).normalize();
  const best: Record<'full' | 'empty', { id: string; distance: number } | null> = { full: null, empty: null };
  const player = placeOfEye(eye);
  for (const { id, at, yaw } of people) {
    if (!floorsMeet(at, player)) continue;
    const offset = new THREE.Vector3(at.x - eye.x, 0, at.z - eye.z);
    const distance = offset.length();
    const kind = isEmpty(id) ? 'empty' : 'full';
    const current = best[kind];
    if (distance > REACH_M || (current && distance >= current.distance)) continue;
    const facing = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    if (look.dot(facing) <= .2 || offset.dot(facing) <= 0 || offset.dot(look) <= 0 ||
        !world.canReach(eye, new THREE.Vector3(at.x, eyeLevelAt(at), at.z))) continue;
    best[kind] = { id, distance };
  }
  return best.full ?? best.empty;
}
