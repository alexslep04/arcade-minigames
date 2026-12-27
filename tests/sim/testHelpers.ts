import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { dispatch } from '../../src/sim/engine';
import type { GameState, PlayerId, ToolId } from '../../src/sim/types';

/** Takes `tool` off its home spot, as a player would (`null`: nothing). Needs a shift and empty hands. */
export function withTool(state: GameState, playerId: PlayerId, tool: ToolId | null): GameState {
  return tool ? dispatch(state, { type: 'TAKE_TOOL', playerId, tool }) : state;
}

/** The player with exactly `cashCents`: a run starts with $0, so a test that pays sets its own. */
export function withCash(state: GameState, cashCents: number, playerId: PlayerId = LOCAL_PLAYER_ID): GameState {
  return { ...state, players: { ...state.players, [playerId]: { ...state.players[playerId], cashCents } } };
}
