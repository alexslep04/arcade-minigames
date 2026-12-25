import { dispatch } from '../../src/sim/engine';
import type { GameState, PlayerId, ToolId } from '../../src/sim/types';

/** Takes `tool` off its home spot, as a player would (`null`: nothing). Needs a shift and empty hands. */
export function withTool(state: GameState, playerId: PlayerId, tool: ToolId | null): GameState {
  return tool ? dispatch(state, { type: 'TAKE_TOOL', playerId, tool }) : state;
}
