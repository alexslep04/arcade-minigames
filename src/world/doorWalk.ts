import * as THREE from 'three';
import type { XZ } from './crowd';
import { doorChokepoints } from './doorRegistry';
import { distanceOnFloor, groundY, placeOf, shifted } from './floors';
import type { InteractableManager } from './interactables';

/** How staff on foot meet a door, and get out from behind an open leaf. Guards and workers share it. */

export type Walkable = (from: XZ, to: XZ) => boolean;

/**
 * This near the nav edge through a doorway, he walks straight on instead of joining it
 * first. Any farther off, he could meet the leaf he opens where it comes to rest.
 */
export const DOOR_LINE_M = 0.1;
/** A nav edge this near a doorway's middle runs through it. */
export const DOORWAY_EDGE_M = 0.3;
/** The farthest he steps to get clear of a leaf resting against him. */
const STEP_OFF_MAX_M = 0.6;
/** From a corner no node can see, he looks this far, in steps this long, for a spot one can, and for nodes this near. */
const WAY_OUT = { max: 2, step: 0.25, node: 5 };
/**
 * And if there is none, this far, in steps that find the narrow gaps: the only node with a
 * clear line to him may be across the room.
 */
const LONG_WAY_OUT = { max: 5, step: 0.15, node: 16 };
/** Every doorway but the stalls'. */
const DOORWAYS = doorChokepoints();
/** What height he feels his way at, over the ground. */
const FEEL_M = .85;

/** The point of the leg from `a` to `b` nearest to `p`, on the floor of the end nearer to it. */
export function nearestOnLeg(p: XZ, a: XZ, b: XZ): XZ {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return placeOf({ x: a.x + dx * t, z: a.z + dz * t, floor: (t < 0.5 ? a : b).floor });
}

/**
 * The route from the first doorway on, if he can walk straight to the edge through it: from
 * the nearest point of that edge, not from the node at its near end, which may be behind him.
 * `clear` takes the doors as they are; `opening` passes those he may open.
 */
export function joinDoorLine(from: XZ, nodes: readonly XZ[], clear: Walkable, opening: Walkable): XZ[] | null {
  const k = nodes.findIndex((a, i) => i + 1 < nodes.length &&
    DOORWAYS.some(door => distanceOnFloor(door, nearestOnLeg(door, a, nodes[i + 1])) <= DOORWAY_EDGE_M));
  if (k < 0) return null;
  const b = nodes[k + 1];
  const join = nearestOnLeg(from, nodes[k], b);
  if (!clear(from, join)) return null;
  const onLine = distanceOnFloor(from, join) <= DOOR_LINE_M && opening(from, b);
  return onLine ? nodes.slice(k + 1) : [join, ...nodes.slice(k + 1)];
}

/** The shortest way, in steps of a small grid round him, to a spot `seesNode` finds a node from. */
export function feelOut(from: XZ, graph: readonly XZ[], clear: Walkable, seesNode: Walkable): XZ[] {
  const way = feelOutNear(from, graph, clear, seesNode);
  return way.length ? way : feelOutFar(from, graph, clear, seesNode);
}

/** `feelOut`'s quick first try, close by. */
export function feelOutNear(from: XZ, graph: readonly XZ[], clear: Walkable, seesNode: Walkable): XZ[] {
  return feelAround(from, graph, clear, seesNode, WAY_OUT);
}

/** Its long second one, which can take tens of milliseconds. */
export function feelOutFar(from: XZ, graph: readonly XZ[], clear: Walkable, seesNode: Walkable): XZ[] {
  return feelAround(from, graph, clear, seesNode, LONG_WAY_OUT);
}

function feelAround(from: XZ, graph: readonly XZ[], clear: Walkable, seesNode: Walkable,
  { max, step, node: nodeRange }: typeof WAY_OUT): XZ[] {
  const near = graph.filter(node => distanceOnFloor(from, node) <= nodeRange);
  if (!near.length) return [];
  interface Cell extends XZ { from: Cell | null }
  const cells: Cell[] = [{ ...placeOf(from), from: null }];
  const seen = new Set(['0,0']);
  for (const cell of cells) {
    if (cell.from && near.some(node => seesNode(cell, node))) {
      const path: XZ[] = [];
      for (let c: Cell = cell; c.from; c = c.from) path.unshift(placeOf(c));
      return path;
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = { ...shifted(cell, dx * step, dz * step), from: cell };
      const key = `${Math.round((next.x - from.x) / step)},${Math.round((next.z - from.z) / step)}`;
      if (seen.has(key) || distanceOnFloor(from, next) > max) continue;
      if (!clear(cell, next)) continue;
      seen.add(key);
      cells.push(next);
    }
  }
  return [];
}

/** The leaves against a body standing at `p`: the check needs a step, however small. */
export function leavesAgainst(world: InteractableManager, p: XZ) {
  return world.blockingDoors(p, shifted(p, 0, 1e-3));
}

/**
 * An open leaf that came to rest against him blocks every way he could walk, and his being
 * there holds the door open: the nearest spot clear of it. Null with no leaf against him, or
 * no such spot.
 */
export function spotOffLeaf(world: InteractableManager, at: XZ): XZ | null {
  const leaves = leavesAgainst(world, at);
  if (!leaves.length) return null;
  const feel = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + FEEL_M, p.z);
  const from = feel(at);
  // Away from the leaf, never through it or anything else.
  const clear = (p: XZ) => !leavesAgainst(world, p).length &&
    world.hasLineOfSight(from, feel(p)) &&
    world.canWalk(at, p, id => leaves.includes(id));
  for (let reach = .05; reach <= STEP_OFF_MAX_M; reach += .05) {
    for (let turn = 0; turn < 2 * Math.PI - .01; turn += Math.PI / 8) {
      const p = shifted(at, Math.sin(turn) * reach, Math.cos(turn) * reach);
      if (clear(p)) return p;
    }
  }
  return null;
}
