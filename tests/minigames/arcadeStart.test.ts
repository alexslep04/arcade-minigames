import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundManager } from '../../src/audio/sfx';
import { AirHockeyMinigame } from '../../src/minigames/airHockey';
import { AsteroidsMinigame } from '../../src/minigames/asteroids';
import { BrickBreakerMinigame } from '../../src/minigames/brickBreaker';
import { CentipedeZapMinigame } from '../../src/minigames/centipedeZap';
import { CrossyLaneMinigame } from '../../src/minigames/crossyLane';
import { DinoRunnerMinigame } from '../../src/minigames/dinoRunner';
import { FlappyNeonMinigame } from '../../src/minigames/flappyNeon';
import { HoopShotMinigame } from '../../src/minigames/hoopShot';
import { LaserDodgeMinigame } from '../../src/minigames/laserDodge';
import { MemoryMatrixMinigame } from '../../src/minigames/memoryMatrix';
import { MissileCommandMinigame } from '../../src/minigames/missileCommand';
import { NeonDriftMinigame } from '../../src/minigames/neonDrift';
import { PacMazeMinigame } from '../../src/minigames/pacMaze';
import { PinballBlitzMinigame } from '../../src/minigames/pinballBlitz';
import { PongBlitzMinigame } from '../../src/minigames/pongBlitz';
import { ReactionRushMinigame } from '../../src/minigames/reactionRush';
import { RhythmBeatMinigame } from '../../src/minigames/rhythmBeat';
import { SkeeRollMinigame } from '../../src/minigames/skeeRoll';
import { SnakeMinigame } from '../../src/minigames/snake';
import { SpaceShooterMinigame } from '../../src/minigames/spaceShooter';
import { StackAttackMinigame } from '../../src/minigames/stackAttack';
import { TargetGalleryMinigame } from '../../src/minigames/targetGallery';
import type { ArcadeMinigame, MinigameResult } from '../../src/minigames/types';
import { WhackAMoleMinigame } from '../../src/minigames/whackAMole';
import { WireRunnerMinigame } from '../../src/minigames/wireRunner';
import { ALL_MACHINE_IDS } from '../../src/sim/config';
import type { MachineId } from '../../src/sim/types';
import { mockSound, mountEnv } from './sfxHarness';

type Ctor = new (sound: SoundManager, onComplete: (r: MinigameResult) => void) => ArcadeMinigame;

// Typed as a full record, so a new cabinet game fails to compile here until it is listed.
const GAMES: Record<MachineId, Ctor> = {
  snake: SnakeMinigame,
  brick_breaker: BrickBreakerMinigame,
  space_shooter: SpaceShooterMinigame,
  whack_a_mole: WhackAMoleMinigame,
  stack_attack: StackAttackMinigame,
  laser_dodge: LaserDodgeMinigame,
  pong_blitz: PongBlitzMinigame,
  asteroids: AsteroidsMinigame,
  flappy_neon: FlappyNeonMinigame,
  pac_maze: PacMazeMinigame,
  crossy_lane: CrossyLaneMinigame,
  missile_command: MissileCommandMinigame,
  reaction_rush: ReactionRushMinigame,
  dino_runner: DinoRunnerMinigame,
  memory_matrix: MemoryMatrixMinigame,
  target_gallery: TargetGalleryMinigame,
  rhythm_beat: RhythmBeatMinigame,
  pinball_blitz: PinballBlitzMinigame,
  air_hockey: AirHockeyMinigame,
  centipede_zap: CentipedeZapMinigame,
  skee_roll: SkeeRollMinigame,
  hoop_shot: HoopShotMinigame,
  neon_drift: NeonDriftMinigame,
  wire_runner: WireRunnerMinigame,
};

const mounted: ArcadeMinigame[] = [];

function open(id: MachineId) {
  const env = mountEnv();
  const onComplete = vi.fn();
  const game = new GAMES[id](mockSound(), onComplete);
  game.mount(env.container);
  mounted.push(game);
  return { env, game, onComplete };
}

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  for (const game of mounted.splice(0)) game.unmount();
  vi.restoreAllMocks();
});

describe('arcade start screens', () => {
  it.each(ALL_MACHINE_IDS)('%s: hasStarted is false on the start screen and true after the start', (id) => {
    const { env, game } = open(id);
    expect(game.hasStarted()).toBe(false);

    // Time passing and other keys leave the start screen up.
    game.update(0.1);
    env.press('a');
    env.press('a', 'keyup');
    env.press('Enter');
    game.update(0.1);
    expect(game.hasStarted()).toBe(false);

    env.press(' ');
    env.press(' ', 'keyup');
    expect(game.hasStarted()).toBe(true);
    game.update(0.05);
    expect(game.hasStarted()).toBe(true);
  });

  it('Esc on the start screen forfeits with zero tickets and is still not started', () => {
    for (const id of ALL_MACHINE_IDS) {
      const { game, onComplete } = open(id);
      game.handleEscape();
      expect(game.hasStarted(), id).toBe(false);
      expect(onComplete, id).toHaveBeenCalledTimes(1);
      expect(onComplete.mock.calls[0][0], id).toEqual({ baseTickets: 0, completedNaturally: false });
    }
  });

  it('Brick Breaker starts on its first launch and stays started after a board clear', () => {
    const { env, game } = open('brick_breaker');
    // Reaches into the simulation to stage the last brick.
    const internals = game as unknown as { state: Record<string, any> };
    const state = internals.state;
    expect(game.hasStarted()).toBe(false);

    env.press(' ');
    expect(state.launched).toBe(true);
    expect(game.hasStarted()).toBe(true);

    for (let i = 0; i < state.bricks.length - 1; i++) state.bricks[i].alive = false;
    const last = state.bricks[state.bricks.length - 1];
    state.ballX = last.x + last.width / 2;
    state.ballY = last.y + last.height + state.ballRadius + 1;
    state.ballVx = 0;
    state.ballVy = -state.ballSpeed;
    game.update(0.016);

    expect(state.boardsCleared).toBe(1);
    expect(state.launched).toBe(false);
    expect(game.hasStarted()).toBe(true);
  });

  it('Brick Breaker also starts on a click launch', () => {
    const { game } = open('brick_breaker');
    const internals = game as unknown as { handleCanvasClick: () => void };
    expect(game.hasStarted()).toBe(false);
    internals.handleCanvasClick();
    expect(game.hasStarted()).toBe(true);
  });
});
