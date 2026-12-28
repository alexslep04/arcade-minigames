import type { StaticObstacleGrid, XZ } from '../../src/world/crowd';
import { PLAYER_RADIUS_M } from '../../src/world/physics';

/** The floor in cells the player's body fits on, the doors aside. */
const STEP_M = 0.1;
const cell = (v: number) => Math.round(v / STEP_M);
const key = (cx: number, cz: number) => `${cx},${cz}`;

export function floorWalk(floor: StaticObstacleGrid) {
  const known = new Map<string, boolean>();
  const free = (cx: number, cz: number) => {
    let fits = known.get(key(cx, cz));
    if (fits === undefined) known.set(key(cx, cz), fits = !floor.blockedDisc(cx * STEP_M, cz * STEP_M, PLAYER_RADIUS_M));
    return fits;
  };
  /** The free cells round a point: its own may be rounded into a wall. */
  const cellsAt = ({ x, z }: XZ): [number, number][] => [0, -1, 1].flatMap((dx) => [0, -1, 1]
    .map((dz): [number, number] => [cell(x) + dx, cell(z) + dz])).filter(([cx, cz]) => free(cx, cz));

  /** Whether a body gets to a point from any of these. */
  const reachableFrom = (starts: readonly XZ[]) => {
    const reached = new Set<string>();
    const queue = starts.map(({ x, z }) => [cell(x), cell(z)]);
    while (queue.length > 0) {
      const [cx, cz] = queue.pop()!;
      if (reached.has(key(cx, cz)) || !free(cx, cz)) continue;
      reached.add(key(cx, cz));
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) queue.push([cx + dx, cz + dz]);
    }
    return (at: XZ) => cellsAt(at).some(([cx, cz]) => reached.has(key(cx, cz)));
  };

  /** How far every cell within `maxM` on foot is from a point, in the 16 directions of a knight's and a king's moves. */
  const metresFrom = (from: XZ, maxM: number) => {
    const MOVES = [[1, 0], [1, 1], [2, 1], [1, 2]].flatMap(([a, b]) =>
      [[a, b], [-a, b], [a, -b], [-a, -b], [b, a], [-b, a], [b, -a], [-b, -a]])
      .filter(([a, b], i, all) => all.findIndex(([c, d]) => a === c && b === d) === i)
      .map(([dx, dz]) => ({ dx, dz, m: Math.hypot(dx, dz) * STEP_M }));
    const best = new Map<string, number>();
    const layers: [number, number, number][][] = [];
    const put = (cx: number, cz: number, m: number) => {
      if (m > maxM || m >= (best.get(key(cx, cz)) ?? Infinity)) return;
      best.set(key(cx, cz), m);
      (layers[Math.floor(m / STEP_M)] ??= []).push([cx, cz, m]);
    };
    for (const [cx, cz] of cellsAt(from)) put(cx, cz, Math.hypot(cx * STEP_M - from.x, cz * STEP_M - from.z));
    for (let layer = 0; layer < layers.length; layer++) {
      for (const [cx, cz, m] of layers[layer] ?? []) {
        if (m > best.get(key(cx, cz))!) continue;
        for (const { dx, dz, m: step } of MOVES) {
          // A knight's move passes over two cells more.
          if (!free(cx + dx, cz + dz)) continue;
          if (Math.abs(dx) + Math.abs(dz) === 3 &&
            !(free(cx + Math.trunc(dx / 2), cz + Math.trunc(dz / 2)) && free(cx + Math.sign(dx), cz + Math.sign(dz)))) continue;
          put(cx + dx, cz + dz, m + step);
        }
      }
    }
    return (to: XZ) => Math.min(...cellsAt(to).map(([cx, cz]) =>
      (best.get(key(cx, cz)) ?? Infinity) + Math.hypot(cx * STEP_M - to.x, cz * STEP_M - to.z)));
  };
  return { reachableFrom, metresFrom };
}
