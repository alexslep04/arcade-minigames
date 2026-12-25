import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundManager } from '../../src/audio/sfx';
import { AirHockeyMinigame } from '../../src/minigames/airHockey';
import { AsteroidsMinigame } from '../../src/minigames/asteroids';
import { CentipedeZapMinigame } from '../../src/minigames/centipedeZap';
import { ClawMachineMinigame } from '../../src/minigames/clawMachine';
import { CrossyLaneMinigame } from '../../src/minigames/crossyLane';
import { DinoRunnerMinigame } from '../../src/minigames/dinoRunner';
import { FlappyNeonMinigame } from '../../src/minigames/flappyNeon';
import { MemoryMatrixMinigame } from '../../src/minigames/memoryMatrix';
import { MissileCommandMinigame } from '../../src/minigames/missileCommand';
import { PacMazeMinigame } from '../../src/minigames/pacMaze';
import { PickpocketMinigame } from '../../src/minigames/pickpocket';
import { PinballBlitzMinigame } from '../../src/minigames/pinballBlitz';
import { ReactionRushMinigame } from '../../src/minigames/reactionRush';
import { RhythmBeatMinigame } from '../../src/minigames/rhythmBeat';
import { TargetGalleryMinigame } from '../../src/minigames/targetGallery';
import type { MinigameController, MinigameResult } from '../../src/minigames/types';
import { pickpocketZones } from '../../src/sim/crime';
import { createContainer } from '../ui/mockDom';
import { mockSound, mountEnv, type MockSound } from './sfxHarness';

// Games keep their simulation private; scripted scenes reach in directly.
type Internals = Record<string, any>;
type Ctor = new (sound: SoundManager, onFinish: (r: MinigameResult) => void) => MinigameController;

const mounted: MinigameController[] = [];

/** Mounts a game, presses Space to start it and forgets the start-up sounds. */
function start(Game: Ctor) {
  const sound = mockSound();
  const env = mountEnv();
  const game = new Game(sound, vi.fn());
  game.mount(env.container);
  env.press(' ');
  env.press(' ', 'keyup');
  mounted.push(game);
  return { sound, env, game, state: game as unknown as Internals };
}

function startAndReset(Game: Ctor) {
  const session = start(Game);
  for (const fn of Object.values(session.sound)) fn.mockClear();
  return session;
}

function called(sound: MockSound): string[] {
  return Object.keys(sound).filter((name) => sound[name].mock.calls.length > 0);
}

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  for (const game of mounted.splice(0)) game.unmount();
  vi.restoreAllMocks();
});

describe('target gallery', () => {
  it.each([
    ['normal', 'playTargetHit'],
    ['golden', 'playBullseye'],
    ['bomb', 'playBomb'],
  ])('a shot %s target plays %s', (kind, method) => {
    const { sound, state } = startAndReset(TargetGalleryMinigame);
    state.targets = [{ kind, x: 240, y: 240, radius: 20 }];
    state.fireAt(240, 240);
    expect(called(sound)).toEqual(expect.arrayContaining(['playShot', method]));
    expect(called(sound)).toHaveLength(2);
  });

  it('a shot that hits nothing plays playMiss', () => {
    const { sound, state } = startAndReset(TargetGalleryMinigame);
    state.targets = [];
    state.fireAt(240, 240);
    expect(sound.playShot).toHaveBeenCalledTimes(1);
    expect(sound.playMiss).toHaveBeenCalledTimes(1);
  });
});

describe('air hockey', () => {
  function rink(puck: Internals) {
    const session = startAndReset(AirHockeyMinigame);
    Object.assign(session.state, { serveTimer: 0, puckVx: 0, puckVy: 0, ...puck });
    return session;
  }

  it('wall bounce plays playPuckWall', () => {
    const { sound, state } = rink({ puckX: 30, puckY: 280, puckVx: -300 });
    state.stepSimulation(1 / 120);
    expect(called(sound)).toEqual(['playPuckWall']);
  });

  it('paddle contact plays playPaddleHit with the closing speed as 0..1', () => {
    const { sound, state } = rink({});
    Object.assign(state, { puckX: state.playerX, puckY: state.playerY - 30, puckVy: 300 });
    state.stepSimulation(1 / 120);
    expect(sound.playPaddleHit).toHaveBeenCalledTimes(1);
    const speed01 = sound.playPaddleHit.mock.calls[0][0] as number;
    expect(speed01).toBeGreaterThan(0.1);
    expect(speed01).toBeLessThanOrEqual(1);
  });

  it.each([
    ['for', 10, 'playGoalFor'],
    ['against', 550, 'playGoalAgainst'],
  ])('a goal %s plays its sound', (_side, puckY, method) => {
    const { sound, state } = rink({ puckX: 220, puckY });
    state.stepSimulation(1 / 120);
    expect(called(sound)).toEqual([method]);
  });
});

describe('pinball blitz', () => {
  function table(ball: Internals) {
    const session = startAndReset(PinballBlitzMinigame);
    Object.assign(session.state, { inPlunger: false, ballVx: 0, ballVy: 0, ...ball });
    return session;
  }

  it('pressing a flipper plays playFlipper once while held', () => {
    const { sound, env } = startAndReset(PinballBlitzMinigame);
    env.press('a');
    env.press('a');
    expect(sound.playFlipper).toHaveBeenCalledTimes(1);
  });

  it('a bumper plays playBumper', () => {
    const { sound, state } = table({ ballX: 144, ballY: 160 });
    state.stepSimulation(1 / 120);
    expect(sound.playBumper).toHaveBeenCalledTimes(1);
  });

  it('a wall bounce plays playPuckWall', () => {
    const { sound, state } = table({ ballX: 22, ballY: 180, ballVx: -300 });
    state.stepSimulation(1 / 120);
    expect(called(sound)).toEqual(['playPuckWall']);
  });

  it('a contact slower than the wall-sound threshold bounces silently', () => {
    const { sound, state } = table({ ballX: 22, ballY: 180, ballVx: -40 });
    state.stepSimulation(1 / 120);
    expect(state.ballVx).toBeGreaterThan(0);

    // Settling onto a rail.
    Object.assign(state, { ballX: 200, ballY: 296, ballVx: 0, ballVy: 40 });
    expect(state.collideSegment(150, 300, 250, 300, 0.72)).toBe(true);
    expect(called(sound)).toEqual([]);
  });

  it('a drain plays playDrain', () => {
    const { sound, state } = table({ ballX: 194, ballY: 700 });
    state.stepSimulation(1 / 120);
    expect(sound.playDrain).toHaveBeenCalledTimes(1);
  });
});

describe('asteroids', () => {
  const rock = (x: number, y: number) => ({
    x, y, vx: 0, vy: 0, radius: 18, size: 'small', angle: 0, spin: 0, offsets: [1, 1, 1],
  });

  it('firing plays playShot', () => {
    const { sound, env, game } = startAndReset(AsteroidsMinigame);
    env.press(' ');
    game.update(1 / 60);
    expect(sound.playShot).toHaveBeenCalledTimes(1);
  });

  it('a rock break plays playExplosion', () => {
    const { sound, state } = startAndReset(AsteroidsMinigame);
    state.asteroids = [rock(60, 60), rock(400, 60)];
    state.bolts = [{ x: 60, y: 60, vx: 0, vy: 0, life: 1 }];
    state.stepSimulation(1 / 60);
    expect(called(sound)).toEqual(['playExplosion']);
  });

  it('a ship hit plays playLifeLost', () => {
    const { sound, state } = startAndReset(AsteroidsMinigame);
    state.asteroids = [rock(state.shipX, state.shipY)];
    state.stepSimulation(1 / 60);
    expect(called(sound)).toEqual(['playLifeLost']);
  });
});

describe('centipede zap', () => {
  const segment = (x: number, y: number) => ({ x, y, dir: 1, row: Math.floor(y / 24), isHead: true });
  function field() {
    const session = startAndReset(CentipedeZapMinigame);
    session.state.mushrooms.clear();
    session.state.chains = [[segment(400, 12)]];
    return session;
  }

  it('firing plays playShot', () => {
    const { sound, state } = field();
    state.tryFire();
    expect(called(sound)).toEqual(['playShot']);
  });

  it('a segment kill plays playTargetHit', () => {
    const { sound, state } = field();
    state.chains.push([segment(200, 108)]);
    state.bolts = [{ x: 200, y: 112 }];
    state.stepSimulation(0.001);
    expect(called(sound)).toEqual(['playTargetHit']);
  });

  it('a destroyed mushroom plays playExplosion', () => {
    const { sound, state } = field();
    state.mushrooms.set('8,8', 1);
    state.bolts = [{ x: 204, y: 204 }];
    state.stepSimulation(0.001);
    expect(called(sound)).toEqual(['playExplosion']);
  });

  it('getting touched plays playLifeLost', () => {
    const { sound, state } = field();
    state.chains = [[segment(state.playerX, state.playerY)]];
    state.stepSimulation(0.001);
    expect(sound.playLifeLost).toHaveBeenCalledTimes(1);
    expect(sound.playExplosion).toHaveBeenCalledTimes(1);
  });
});

describe('missile command', () => {
  const warhead = (x: number, y: number) => ({
    startX: x, startY: 0, x, y, vx: 0, vy: 0, targetX: x, targetY: 448, alive: true,
  });
  function sky() {
    const session = startAndReset(MissileCommandMinigame);
    Object.assign(session.state, { warheadsRemainingToSpawn: 1, spawnTimer: 99 });
    return session;
  }

  it('firing plays playShot', () => {
    const { sound, state } = sky();
    state.fireInterceptor(200, 100);
    expect(called(sound)).toEqual(['playShot']);
  });

  it('an interceptor detonating plays playExplosion', () => {
    const { sound, state } = sky();
    state.interceptors = [{ x: 200, y: 100, vx: 0, vy: 0, targetX: 200, targetY: 100 }];
    state.stepSimulation(1 / 60);
    expect(called(sound)).toEqual(['playExplosion']);
  });

  it('an intercept plays playTargetHit', () => {
    const { sound, state } = sky();
    state.blasts = [{ x: 200, y: 100, radius: 30, maxRadius: 30, age: 0.2, duration: 1, color: '' }];
    state.warheads = [warhead(200, 100)];
    state.stepSimulation(1 / 60);
    expect(called(sound)).toEqual(['playTargetHit']);
  });

  it('losing a base plays playExplosion and playLifeLost', () => {
    const { sound, state } = sky();
    state.warheads = [warhead(state.bases[0].x, 448)];
    state.stepSimulation(1 / 60);
    expect(sound.playExplosion).toHaveBeenCalledTimes(1);
    expect(sound.playLifeLost).toHaveBeenCalledTimes(1);
  });
});

describe('pac maze', () => {
  function maze() {
    const session = startAndReset(PacMazeMinigame);
    Object.assign(session.state, { playerDir: 'none', queuedDir: 'none', ghosts: [] });
    return session;
  }
  const ghost = (x: number, y: number, frightened: boolean) => ({
    x, y, dir: 'none', homeCol: 1, homeRow: 1, lastTurnCol: x, lastTurnRow: y, color: '', frightened,
  });

  it.each([
    ['dots', 'playPellet'],
    ['pellets', 'playPowerUp'],
  ])('eating from %s plays %s', (grid, method) => {
    const { sound, state } = maze();
    state.dots[state.playerY][state.playerX] = false;
    state[grid][state.playerY][state.playerX] = true;
    state.stepSimulation(0.001);
    expect(called(sound)).toEqual([method]);
  });

  it.each([
    [true, 'playTargetHit'],
    [false, 'playLifeLost'],
  ])('meeting a ghost (frightened: %s) plays %s', (frightened, method) => {
    const { sound, state } = maze();
    state.dots[state.playerY][state.playerX] = false;
    state.ghosts = [ghost(state.playerX, state.playerY, frightened)];
    state.stepSimulation(0.001);
    expect(called(sound)).toEqual([method]);
  });
});

describe('crossy lane, flappy neon and dino runner', () => {
  it('crossy lane: a hop onto a new row plays playStep and playPoint', () => {
    const { sound, env } = startAndReset(CrossyLaneMinigame);
    env.press('w');
    expect(called(sound)).toEqual(expect.arrayContaining(['playStep', 'playPoint']));
  });

  it('crossy lane: a crash plays playCrash once', () => {
    const { sound, state } = startAndReset(CrossyLaneMinigame);
    state.playerX = 0;
    state.checkHazardCollision();
    state.checkHazardCollision();
    expect(sound.playCrash).toHaveBeenCalledTimes(1);
  });

  it('flappy neon: a flap plays playStep', () => {
    const { sound, env } = startAndReset(FlappyNeonMinigame);
    env.press(' ');
    expect(called(sound)).toEqual(['playStep']);
  });

  it('flappy neon: a passed gate plays playPoint', () => {
    const { sound, state } = startAndReset(FlappyNeonMinigame);
    Object.assign(state, { birdY: 200, birdVy: 0 });
    state.gates = [{ x: 60, gapY: 200, gapHeight: 200, passed: false }];
    state.stepSimulation(0.001);
    expect(called(sound)).toEqual(['playPoint']);
  });

  it('flappy neon: a crash plays playCrash', () => {
    const { sound, state } = startAndReset(FlappyNeonMinigame);
    state.birdY = -50;
    state.stepSimulation(0.001);
    expect(sound.playCrash).toHaveBeenCalledTimes(1);
  });

  it('dino runner: a jump plays playStep', () => {
    const { sound, env } = startAndReset(DinoRunnerMinigame);
    env.press(' ');
    expect(called(sound)).toEqual(['playStep']);
  });

  it.each([
    ['cleared obstacle', 10, 'playPoint'],
    ['collision', 92, 'playCrash'],
  ])('dino runner: a %s plays its sound', (_case, x, method) => {
    const { sound, state } = startAndReset(DinoRunnerMinigame);
    state.spawnTimer = 99;
    state.obstacles = [{ kind: 'spike', x, y: 336, width: 22, height: 36, cleared: false }];
    state.stepSimulation(0.001);
    expect(called(sound)).toEqual([method]);
  });
});

describe('memory matrix, reaction rush and rhythm beat', () => {
  it.each([
    ['memory matrix', MemoryMatrixMinigame],
    ['reaction rush', ReactionRushMinigame],
    ['rhythm beat', RhythmBeatMinigame],
  ])('%s: starting plays playRoundStart', (_name, Game) => {
    const { sound } = start(Game);
    expect(called(sound)).toEqual(['playRoundStart']);
  });

  it.each([
    [2, 'playCorrect'],
    [5, 'playWrong'],
  ])('memory matrix: tapping tile %i plays %s', (tile, method) => {
    const { sound, state } = startAndReset(MemoryMatrixMinigame);
    Object.assign(state, { phase: 'input', sequence: [2, 3], inputIndex: 0 });
    state.handleTileInput(tile);
    expect(called(sound)).toEqual([method]);
  });

  it('reaction rush: an in-zone strike plays playCorrect then playRoundStart', () => {
    const { sound, env, state } = startAndReset(ReactionRushMinigame);
    state.cursorPos = state.zoneCenter;
    env.press(' ');
    expect(called(sound)).toEqual(expect.arrayContaining(['playCorrect', 'playRoundStart']));
  });

  it('reaction rush: a miss plays playWrong', () => {
    const { sound, env, state } = startAndReset(ReactionRushMinigame);
    state.cursorPos = 0;
    env.press(' ');
    expect(called(sound)).toEqual(['playWrong']);
  });

  it('rhythm beat: an on-beat tap plays playNoteHit, an empty one playNoteMiss', () => {
    const { sound, env, state } = startAndReset(RhythmBeatMinigame);
    state.chartTime = state.notes[0].hitTime;
    env.press(['d', 'f', 'j', 'k'][state.notes[0].lane]);
    expect(called(sound)).toEqual(['playNoteHit']);
    env.press('k');
    expect(sound.playNoteMiss).toHaveBeenCalledTimes(1);
  });

  it('rhythm beat: a note running past plays playNoteMiss', () => {
    const { sound, state } = startAndReset(RhythmBeatMinigame);
    state.stepSimulation(state.notes[0].hitTime + 1);
    expect(called(sound)).toEqual(['playNoteMiss']);
  });
});

describe('claw machine', () => {
  function claw() {
    const sound = mockSound();
    const env = mountEnv();
    const game = new ClawMachineMinigame(sound, vi.fn(), () => 0.5, () => 80);
    game.mount(env.container);
    const drop = () => env.press('Space');
    return { sound, env, game, drop };
  }

  it('silences the motor while the page is hidden and resumes it on return', () => {
    const { sound, env, game, drop } = claw();
    drop();
    env.setVisibility('hidden');
    expect(sound.playClawMotorStop).toHaveBeenCalledTimes(1);
    env.setVisibility('visible');
    expect(sound.playClawMotorStart).toHaveBeenCalledTimes(2);
    game.unmount();
  });

  it('does not restart the motor on return when the claw is not moving, or after unmount', () => {
    const { sound, env, game, drop } = claw();
    env.setVisibility('hidden');
    env.setVisibility('visible');
    expect(sound.playClawMotorStart).not.toHaveBeenCalled();
    drop();
    game.unmount();
    sound.playClawMotorStart.mockClear();
    sound.playClawMotorStop.mockClear();
    env.setVisibility('hidden');
    env.setVisibility('visible');
    expect(sound.playClawMotorStart).not.toHaveBeenCalled();
    expect(sound.playClawMotorStop).not.toHaveBeenCalled();
  });

  it('runs the motor while moving, plays drop and grab, then stops the motor', () => {
    const { sound, game, drop } = claw();
    expect(sound.playClawMotorStart).not.toHaveBeenCalled();
    drop();
    expect(sound.playClawMotorStart).toHaveBeenCalledTimes(1);
    drop();
    expect(sound.playClawDrop).toHaveBeenCalledTimes(1);
    game.update(0.5);
    expect(sound.playClawGrab).not.toHaveBeenCalled();
    game.update(0.2);
    game.update(0.2);
    expect(sound.playClawGrab).toHaveBeenCalledTimes(1);
    expect(sound.playClawMotorStop).not.toHaveBeenCalled();
    game.update(0.8);
    expect(sound.playClawMotorStop).toHaveBeenCalled();
    game.unmount();
  });

  it.each(['unmount', 'forceEnd', 'handleEscape'] as const)(
    '%s while the motor runs stops it',
    (teardown) => {
      const { sound, game, drop } = claw();
      drop();
      game[teardown]();
      expect(sound.playClawMotorStop).toHaveBeenCalled();
      game.unmount();
    },
  );
});

describe('pickpocket', () => {
  const options = {
    target: { kind: 'customer' as const, pocket: { kind: 'tickets' as const, amount: 100 }, distracted: false },
    stickyFingersLevel: 0,
  };

  function reach() {
    const { doc, container } = createContainer();
    const view = new EventTarget();
    Object.assign(doc, { defaultView: view });
    const sound = mockSound();
    const game = new PickpocketMinigame(sound, options, vi.fn());
    game.mount(container as unknown as HTMLElement);
    const sweepTo = (percent: number) =>
      game.update(percent / pickpocketZones(false, 0).markerSpeed);
    const grab = () => view.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Space' }));
    return { sound, game, sweepTo, grab };
  }

  it('ticks when the marker crosses into another zone, not within one', () => {
    const { sound, game, sweepTo } = reach();
    sweepTo(1);
    expect(sound.playLiftTick).not.toHaveBeenCalled();
    sweepTo(49);
    expect(sound.playLiftTick).toHaveBeenCalledTimes(1);
    game.unmount();
  });

  it('a lifted pocket plays playCoinInsert', () => {
    const { sound, sweepTo, grab } = reach();
    sweepTo(50);
    grab();
    expect(sound.playCoinInsert).toHaveBeenCalledTimes(1);
    expect(sound.playFumble).not.toHaveBeenCalled();
  });

  it('a fumbled grab plays playFumble', () => {
    const { sound, grab } = reach();
    grab();
    expect(sound.playFumble).toHaveBeenCalledTimes(1);
    expect(sound.playCoinInsert).not.toHaveBeenCalled();
  });
});

describe('V3C2 sound audit', () => {
  const rock = (x: number, y: number) => ({
    x, y, vx: 0, vy: 0, radius: 18, size: 'small', angle: 0, spin: 0, offsets: [1, 1, 1],
  });
  const segment = (x: number, y: number) => ({ x, y, dir: 1, row: Math.floor(y / 24), isHead: true });
  const warhead = (x: number, y: number) => ({
    startX: x, startY: 0, x, y, vx: 0, vy: 0, targetX: x, targetY: 448, alive: true,
  });

  it.each([
    ['asteroids', AsteroidsMinigame],
    ['centipede zap', CentipedeZapMinigame],
    ['missile command', MissileCommandMinigame],
    ['pac maze', PacMazeMinigame],
    ['crossy lane', CrossyLaneMinigame],
    ['dino runner', DinoRunnerMinigame],
    ['target gallery', TargetGalleryMinigame],
    ['pinball blitz', PinballBlitzMinigame],
    ['air hockey', AirHockeyMinigame],
  ] as [string, Ctor][])('%s: starting plays playRoundStart once', (_name, Game) => {
    const { sound, env, game } = start(Game);
    expect(called(sound)).toEqual(['playRoundStart']);
    env.press(' ');
    env.press(' ', 'keyup');
    game.update(1 / 60);
    expect(sound.playRoundStart).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['asteroids', AsteroidsMinigame],
    ['missile command', MissileCommandMinigame],
    ['pac maze', PacMazeMinigame],
    ['pinball blitz', PinballBlitzMinigame],
    ['air hockey', AirHockeyMinigame],
  ] as [string, Ctor][])('%s: the start screen and its frames are silent', (_name, Game) => {
    const sound = mockSound();
    const env = mountEnv();
    const game = new Game(sound, vi.fn());
    game.mount(env.container);
    mounted.push(game);
    game.update(1 / 60);
    game.update(1 / 60);
    expect(called(sound)).toEqual([]);
  });

  it('asteroids: a wave clear plays playWin', () => {
    const { sound, state, game } = startAndReset(AsteroidsMinigame);
    state.asteroids = [rock(60, 60)];
    state.bolts = [{ x: 60, y: 60, vx: 0, vy: 0, life: 1 }];
    state.stepSimulation(1 / 60);
    expect(called(sound).sort()).toEqual(['playExplosion', 'playWin']);
    expect(state.wave).toBe(2);
    game.update(1 / 60);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
  });

  it('centipede zap: a wave clear plays playWin', () => {
    const { sound, state, game } = startAndReset(CentipedeZapMinigame);
    state.mushrooms.clear();
    state.chains = [[segment(200, 108)]];
    state.bolts = [{ x: 200, y: 112 }];
    state.stepSimulation(0.001);
    expect(called(sound).sort()).toEqual(['playTargetHit', 'playWin']);
    expect(state.wave).toBe(2);
    game.update(1 / 60);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
  });

  it('missile command: a wave clear plays playWin', () => {
    const { sound, state, game } = startAndReset(MissileCommandMinigame);
    Object.assign(state, { warheadsRemainingToSpawn: 0, spawnTimer: 99 });
    state.blasts = [{ x: 200, y: 100, radius: 30, maxRadius: 30, age: 0.2, duration: 1, color: '' }];
    state.warheads = [warhead(200, 100)];
    state.stepSimulation(1 / 60);
    expect(called(sound).sort()).toEqual(['playTargetHit', 'playWin']);
    expect(state.wave).toBe(2);
    game.update(1 / 60);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
  });

  it('missile command: losing the last base plays playLose once instead of playLifeLost', () => {
    const { sound, state, game } = startAndReset(MissileCommandMinigame);
    Object.assign(state, { warheadsRemainingToSpawn: 1, spawnTimer: 99 });
    state.bases[1].alive = false;
    state.bases[2].alive = false;
    state.warheads = [warhead(state.bases[0].x, 448)];
    state.stepSimulation(1 / 60);
    expect(state.gameOver).toBe(true);
    expect(called(sound).sort()).toEqual(['playExplosion', 'playLose']);
    game.update(1 / 60);
    game.update(1 / 60);
    expect(sound.playLose).toHaveBeenCalledTimes(1);
  });

  it('pac maze: a maze clear plays playWin', () => {
    const { sound, state, game } = startAndReset(PacMazeMinigame);
    Object.assign(state, { playerDir: 'none', queuedDir: 'none', ghosts: [], remainingDots: 1 });
    state.pellets[state.playerY][state.playerX] = false;
    state.dots[state.playerY][state.playerX] = true;
    state.stepSimulation(0.001);
    expect(called(sound).sort()).toEqual(['playPellet', 'playWin']);
    expect(state.level).toBe(2);
    state.ghosts = [];
    game.update(0.001);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
  });

  it('rhythm beat: a completed song plays playWin once', () => {
    const { sound, state, game } = startAndReset(RhythmBeatMinigame);
    for (const note of state.notes) note.hit = true;
    state.stepSimulation(60);
    expect(state.chartCompleted).toBe(true);
    expect(called(sound)).toEqual(['playWin']);
    game.update(1 / 60);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
  });

  it('target gallery: time up plays playWin once', () => {
    const { sound, state, game } = startAndReset(TargetGalleryMinigame);
    state.timeRemaining = 0.01;
    state.stepSimulation(0.1);
    expect(state.gameOver).toBe(true);
    expect(called(sound)).toEqual(['playWin']);
    game.update(1 / 60);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
  });

  describe('pinball blitz', () => {
    function table(ball: Internals) {
      const session = startAndReset(PinballBlitzMinigame);
      Object.assign(session.state, { inPlunger: false, ballVx: 0, ballVy: 0, ...ball });
      return session;
    }

    it('the plunger launch plays playShot once', () => {
      const { sound, env } = startAndReset(PinballBlitzMinigame);
      env.press(' ');
      env.press(' ', 'keyup');
      env.press(' ');
      expect(called(sound)).toEqual(['playShot']);
      expect(sound.playShot).toHaveBeenCalledTimes(1);
    });

    it('a rollover plays playPoint once per pass', () => {
      const { sound, state } = table({ ballX: 128, ballY: 100 });
      state.stepSimulation(1 / 120);
      state.stepSimulation(1 / 120);
      expect(sound.playPoint).toHaveBeenCalledTimes(1);
    });

    it('a drop target plays playTargetHit', () => {
      const { sound, state } = table({ ballX: 42 + 6, ballY: 252 });
      state.stepSimulation(1 / 120);
      expect(state.dropTargets[0].dropped).toBe(true);
      expect(sound.playTargetHit).toHaveBeenCalledTimes(1);
    });

    it('the spinner plays playPegTick once per pass', () => {
      const { sound, state } = table({ ballX: 346, ballY: 237 });
      state.stepSimulation(1 / 120);
      state.stepSimulation(1 / 120);
      expect(sound.playPegTick).toHaveBeenCalledTimes(1);
    });
  });

  it('air hockey: a shutout at the bell plays playWin once', () => {
    const { sound, state, game } = startAndReset(AirHockeyMinigame);
    state.timeRemaining = 0.001;
    state.stepSimulation(1 / 120);
    expect(state.shutoutBonusAwarded).toBe(true);
    expect(called(sound)).toEqual(['playWin']);
    game.update(1 / 60);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
  });

  it('air hockey: a conceded goal plays no playWin', () => {
    const { sound, state } = startAndReset(AirHockeyMinigame);
    Object.assign(state, { serveTimer: 0, puckVx: 0, puckVy: 0, puckX: 220, puckY: 550 });
    state.stepSimulation(1 / 120);
    expect(called(sound)).toEqual(['playGoalAgainst']);
  });
});
