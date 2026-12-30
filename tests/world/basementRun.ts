import type { XZ } from '../../src/world/crowd';
import { flatDistance, walkTowards, type Place } from '../../src/world/floors';

/** Moves `who` along the points; each call takes him on by so many metres. True once he is at the last one. */
export function runTo(who: Place, points: readonly XZ[]): (metres: number) => boolean {
  const left = [...points];
  return (metres) => {
    while (left.length > 0 && metres > 0) {
      const gap = flatDistance(who, left[0]);
      if (gap > metres) {
        walkTowards(who, left[0], metres / gap);
        return false;
      }
      walkTowards(who, left[0], 1);
      metres -= gap;
      left.shift();
    }
    return left.length === 0;
  };
}
