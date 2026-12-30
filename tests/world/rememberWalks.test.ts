import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { floorOf, groundY } from '../../src/world/floors';
import { InteractableManager, type DoorInteractableId } from '../../src/world/interactables';
import { GoodsLift, liftLanding } from '../../src/world/goodsLift';
import { LIFT } from '../../src/world/storageLayout';
import { DOORS, guardArcade } from './guardArcade';

/** The harness's short cut (rememberWalks.ts) gives the answers of the arcade itself. */
it('a remembered walk is the real one, whichever doors stand open or may be passed', async () => {
  const { interactables, world, nodes } = await guardArcade({ x: 0, z: 0 });
  const { canWalk: real, blockingDoors: blocking } = InteractableManager.prototype;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const passes: ((id: DoorInteractableId) => boolean)[] = [() => true, (id) => !id.includes('stall'), (id) => id === 'closet_door'];
  const walks: [XZ, XZ][] = [];
  // To its neighbours, across the doorways, and from beside each node to it.
  for (const n of nodes) {
    for (const j of n.neighbors) walks.push([n, nodes[j]]);
    walks.push([{ x: n.x + random() * 3 - 1.5, z: n.z + random() * 3 - 1.5, floor: floorOf(n) }, n]);
  }
  for (const [, at, dir] of DOORS as readonly (readonly [string, XZ, XZ])[]) {
    const from = (d: number): XZ => ({ x: at.x + dir.x * d, z: at.z + dir.z * d, floor: floorOf(at) });
    walks.push([from(-1), from(1)], [from(1), from(-1)], [from(0.6), from(1.4)]);
    // And short ones all round it, over its leaf wherever that is.
    const beside = (): XZ => ({ x: at.x + random() * 4 - 2, z: at.z + random() * 4 - 2, floor: floorOf(at) });
    for (let i = 0; i < 20; i++) walks.push([beside(), beside()]);
  }
  const counts = { yes: 0, no: 0 };
  // No way at all: one on each floor.
  for (const [, at] of DOORS as readonly (readonly [string, XZ, XZ])[]) walks.push([at, { x: at.x, z: at.z, floor: floorOf(at) === 0 ? -1 : 0 }]);
  const eye = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + 0.85, p.z);
  const { doors } = world as unknown as { doors: Map<string, { pivot: THREE.Object3D; openAngle: number; closedAngle: number }> };
  const compare = () => {
    // All of them first, so that no answer of the arcade's own has just set the leaves right.
    const ask = (walk: typeof real, doorsIn: typeof blocking) => walks.map(([from, to]) =>
      [...[undefined, ...passes].map((pass) => walk.call(interactables, from, to, pass)), doorsIn.call(interactables, from, to).join()]);
    const { canWalk, blockingDoors } = interactables;
    const anew = ask(canWalk, blockingDoors);
    // Nor has it moved a leaf behind the arcade's back: what is seen is what is seen with every leaf looked up afresh.
    const look = () => walks.map(([from, to]) => interactables.hasLineOfSight(eye(from), eye(to)));
    const seen = look();
    for (const { pivot } of doors.values()) (interactables as unknown as { doorTransforms: WeakMap<object, unknown> }).doorTransforms.delete(pivot);
    expect(seen).toEqual(look());
    const kept = ask(canWalk, blockingDoors);
    const own = ask(real, blocking);
    expect(anew).toEqual(own);
    expect(kept).toEqual(own);
    for (const row of own) for (const is of row) if (typeof is === 'boolean') counts[is ? 'yes' : 'no']++;
  };
  // Asked for the first time with leaves that have moved: one half way, open, shut, and open once more. Then with all shut.
  for (const id of ['vault_door', 'prize_cage_west_door', 'break_room_wing_door']) {
    const door = doors.get(id)!;
    for (const part of [0.5, 1, 0, 1]) {
      door.pivot.rotation.y = door.closedAngle + (door.openAngle - door.closedAngle) * part;
      compare();
    }
    door.pivot.rotation.y = door.closedAngle;
  }
  compare();
  // And every one open, the stalls' too.
  for (const door of doors.values()) door.pivot.rotation.y = door.openAngle;
  compare();
  for (const door of doors.values()) door.pivot.rotation.y = door.closedAngle;
  // A leaf seen open, asked about on no way at all while it is half shut, and open again: it is seen where it hangs.
  const leaf = doors.get('closet_door')!;
  leaf.pivot.rotation.y = leaf.openAngle;
  const middle = leaf.pivot.getObjectByName('door_leaf')!.getWorldPosition(new THREE.Vector3());
  const across = [middle.clone().add(new THREE.Vector3(-0.3, 0, -0.3)), middle.clone().add(new THREE.Vector3(0.3, 0, 0.3))] as const;
  expect(interactables.hasLineOfSight(...across)).toBe(false);
  leaf.pivot.rotation.y = (leaf.openAngle + leaf.closedAngle) / 2;
  expect(interactables.blockingDoors({ x: 1.234, z: 5 }, { x: 1.234, z: 5, floor: -1 })).toEqual([]);
  leaf.pivot.rotation.y = leaf.openAngle;
  expect(interactables.hasLineOfSight(...across)).toBe(false);
  leaf.pivot.rotation.y = leaf.closedAngle;
  // Something new in the way.
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1));
  const [a, b] = walks.find(([from, to]) => floorOf(from) === 0 && floorOf(to) === 0 && real.call(interactables, from, to))!;
  box.position.set((a.x + b.x) / 2, 1, (a.z + b.z) / 2);
  expect(interactables.canWalk(a, b)).toBe(true);
  interactables.registerOccluder(box);
  expect(interactables.canWalk(a, b)).toBe(false);
  expect(Math.min(counts.yes, counts.no)).toBeGreaterThan(500);
}, 60_000);

it("forgets them when the goods lift's doors move", async () => {
  const { interactables, world, physics } = await guardArcade({ x: 0, z: 0 });
  Object.assign(physics, { stepAgents: () => {} });
  const { canWalk: real } = InteractableManager.prototype;
  const walks = ([0, -1] as const).map((floor): [XZ, XZ] => [liftLanding(LIFT, floor), { x: LIFT.x, z: LIFT.z, floor }]);
  const lift = new GoodsLift();
  for (const at of [0, -1, 0] as const) {
    lift.reset(at);
    world.showLift(lift, false, false);
    // Asked twice: anew, and remembered.
    for (let i = 0; i < 2; i++) expect(walks.map(([from, to]) => interactables.canWalk(from, to))).toEqual([at === 0, at === -1]);
    expect(walks.map(([from, to]) => real.call(interactables, from, to))).toEqual([at === 0, at === -1]);
  }
}, 60_000);
