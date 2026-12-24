import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, JobType, ToolId } from '../../src/sim/types';
import { InteractableManager } from '../../src/world/interactables';
import { withTools } from '../sim/testHelpers';

function cameraAtOrigin(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
  camera.position.set(0, 0, 1.5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function boxAtOrigin(): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld(true);
  return mesh;
}

/** A shift with only these jobs and cabinet 2 broken. */
function shift(specs: Array<[JobType, number]>, tools: ToolId[] = []): GameState {
  let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  state = withTools(state, P, tools);
  return {
    ...state,
    jobs: {
      ...state.jobs,
      list: specs.map(([type, target], i) => ({
        id: `job_${i}`, type, target, status: 'open' as const, progress: 0,
      })),
    },
    cabinets: { ...state.cabinets, broken: state.cabinets.broken.map((_, i) => i === 2) },
  };
}

function withOverrideCards(state: GameState, cards: number): GameState {
  const player = state.players[P];
  return {
    ...state,
    players: { ...state.players, [P]: { ...player, staff: { ...player.staff, overrideCards: cards } } },
  };
}

describe('InteractableManager V3B2 equipment prompts', () => {
  it('a broken cabinet reads OUT OF ORDER, actionable only when the panel can open', () => {
    const mgr = new InteractableManager();
    mgr.registerMachineSlot('cabinet_2', 'snake', boxAtOrigin());
    const aim = (state: GameState) => mgr.update(cameraAtOrigin(), state, P);
    const bare = shift([['repair', 2]], ['toolkit']);

    const locked = aim(bare);
    expect(locked?.id).toBe('cabinet_2');
    expect(locked?.prompt).toMatch(/^OUT OF ORDER/);
    expect(locked?.actionable).toBe(false);
    expect(aim(withTools(bare, P, ['cabinetKey']))?.actionable).toBe(true);
    expect(aim(withOverrideCards(bare, 1))?.actionable).toBe(true);
  });

  it('a jammed claw is not actionable while unjam is missing a tool', () => {
    const mgr = new InteractableManager();
    mgr.register('claw_machine_1', boxAtOrigin());
    const aim = (state: GameState) => mgr.update(cameraAtOrigin(), state, P);

    expect(aim(shift([['unjam_claw', 1]], ['cabinetKey']))).toEqual({
      id: 'claw_machine_1', prompt: 'JAMMED · [F] Unjam (Job) — Needs the Toolkit', actionable: false,
    });
    expect(aim(shift([['unjam_claw', 1]]))?.prompt).toBe('JAMMED · [F] Unjam (Job) — Needs the Cabinet Key');
    expect(aim(shift([['unjam_claw', 1]], ['cabinetKey', 'toolkit']))).toEqual({
      id: 'claw_machine_1', prompt: 'JAMMED · [F] Unjam (Job)', actionable: true,
    });
  });
});
