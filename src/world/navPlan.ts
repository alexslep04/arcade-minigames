import type { FloorId, Place, XZ } from './crowd';
import type { WaypointXZ } from './npcs';

/** Route planning over a nav graph (pure: no three, no rapier, and nothing else at run time). */

const EPS = 1e-6;

/** Metres seen from above, whatever the floors: `canWalk` knows which of them meet. */
const distance = (a: XZ, b: XZ): number => Math.hypot(a.x - b.x, a.z - b.z);
const floorOf = ({ floor }: XZ): FloorId => (typeof floor === 'number' ? floor : 0);
/** One point right over another is not the same. */
const isSame = (a: XZ, b: XZ): boolean => distance(a, b) < EPS && floorOf(a) === floorOf(b);
const copyOf = (p: XZ): Place => ({ x: p.x, z: p.z, ...(floorOf(p) === 0 ? {} : { floor: floorOf(p) }) });

/** A step not yet checked: to node `node` (the target when past the last one) from node `via` (-1 is the start). */
interface Step {
  node: number;
  via: number;
  /** Metres walked on reaching `node`. */
  walked: number;
  /** `walked`, plus the straight line left to the target. */
  total: number;
}

/**
 * The shortest walk from `from` to `to`, which ends the route: straight there, or in at any
 * node, along the graph and out at any node. Null when there is none. `canWalk` is a raycast,
 * so a step is only checked once it is the most promising one left.
 */
export function planRoute(
  graph: readonly WaypointXZ[], from: XZ, to: XZ, canWalk: (a: XZ, b: XZ) => boolean,
): XZ[] | null {
  const walkable = (a: XZ, b: XZ): boolean => isSame(a, b) || canWalk(a, b);
  const target = copyOf(to);
  if (walkable(from, target)) return [target];

  const seesTarget = new Map<number, boolean>();
  const canLeave = (i: number): boolean => {
    let sees = seesTarget.get(i);
    if (sees === undefined) seesTarget.set(i, sees = walkable(graph[i], target));
    return sees;
  };
  // A sealed-off target would have the whole graph searched, so look for a last node first.
  const byDistance = graph.map((_, i) => i).sort((a, b) => distance(graph[a], target) - distance(graph[b], target));
  if (!byDistance.some(canLeave)) return null;

  const end = graph.length;
  /** The node before each one reached. */
  const reached = new Map<number, number>();
  const open: Step[] = [];
  const add = (via: number, at: XZ, walked: number, node: number): void => {
    if (reached.has(node)) return;
    const p = node === end ? target : graph[node];
    const there = walked + distance(at, p);
    open.push({ node, via, walked: there, total: there + distance(p, target) });
  };
  for (let i = 0; i < end; i++) add(-1, from, 0, i);

  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i].total < open[best].total) best = i;
    const { node, via, walked } = open[best];
    open[best] = open[open.length - 1];
    open.pop();
    if (reached.has(node)) continue;
    if (!(node === end ? canLeave(via) : walkable(via < 0 ? from : graph[via], graph[node]))) continue;
    reached.set(node, via);
    if (node === end) break;
    add(node, graph[node], walked, end);
    for (const next of graph[node].neighbors ?? []) {
      if (next >= 0 && next < end) add(node, graph[node], walked, next);
    }
  }
  if (!reached.has(end)) return null;

  const route = [target];
  for (let i = reached.get(end)!; i >= 0; i = reached.get(i)!) {
    const p = copyOf(graph[i]);
    if (!isSame(p, route[0])) route.unshift(p);
  }
  if (route.length > 1 && isSame(from, route[0])) route.shift();
  return route;
}

/** Metres along `route`, starting at `from`. */
export function routeLength(from: XZ, route: readonly XZ[]): number {
  let length = 0;
  let at = from;
  for (const p of route) {
    length += distance(at, p);
    at = p;
  }
  return length;
}
