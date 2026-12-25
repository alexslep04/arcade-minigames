import { MACHINES } from '../sim/config';
import type { GameState } from '../sim/types';
import { topRecords } from './tvContent';

/**
 * Pure content for the Token Tap lounge TV (spec 4.10): a slow carousel of
 * tonight's high scores, the Pixel Pong League ticker, the drink specials and
 * a job board ad. No three.js and no DOM; `LoungeTv` draws what this returns.
 */

export const LOUNGE_SLIDE_SECONDS = 8;

export type LoungeSlide =
  | { kind: 'scores'; rows: { name: string; record: number }[] }
  | { kind: 'league' }
  | { kind: 'specials' }
  | { kind: 'ad' };

/** The carousel in order: high scores (top 3 cabinet records, one per game), league, specials, ad. */
export function buildLoungeSlides(state: GameState): LoungeSlide[] {
  const rows = topRecords(state, 3).map(({ machineId, record }) => ({ name: MACHINES[machineId].name, record }));
  return [{ kind: 'scores', rows }, { kind: 'league' }, { kind: 'specials' }, { kind: 'ad' }];
}

/** Everything a slide draws: equal keys draw the same picture. */
export function loungeSlideKey(slide: LoungeSlide): string {
  if (slide.kind !== 'scores') return slide.kind;
  return `scores|${slide.rows.map(({ name, record }) => `${name}=${record}`).join('|')}`;
}
