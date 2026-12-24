import { dispatch } from '../../src/sim/engine';
import type { GameState, PlayerId, ToolId } from '../../src/sim/types';

/** Takes each tool off its home spot, as a player would. Needs a shift in progress. */
export function withTools(state: GameState, playerId: PlayerId, tools: ToolId[]): GameState {
  return tools.reduce((s, tool) => dispatch(s, { type: 'TAKE_TOOL', playerId, tool }), state);
}
