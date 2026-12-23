import './style.css';
import { MoneyWheelView } from './minigames/moneyWheelView';
import { CasinoWarView } from './minigames/casinoWarView';
import { PlinkoView } from './minigames/plinkoView';
import { MonteView } from './minigames/monteView';
import { ScratchOffView } from './minigames/scratchOffView';

import { SoundManager } from './audio/sfx';
import { AirHockeyMinigame } from './minigames/airHockey';
import { AsteroidsMinigame } from './minigames/asteroids';
import { BaccaratView } from './minigames/baccaratView';
import { BlackjackView } from './minigames/blackjackView';
import { BrickBreakerMinigame } from './minigames/brickBreaker';
import { CentipedeZapMinigame } from './minigames/centipedeZap';
import { CrossyLaneMinigame } from './minigames/crossyLane';
import { DiceView } from './minigames/diceView';
import { DinoRunnerMinigame } from './minigames/dinoRunner';
import { FlappyNeonMinigame } from './minigames/flappyNeon';
import { LaserDodgeMinigame } from './minigames/laserDodge';
import { MemoryMatrixMinigame } from './minigames/memoryMatrix';
import { MissileCommandMinigame } from './minigames/missileCommand';
import { PacMazeMinigame } from './minigames/pacMaze';
import { PinballBlitzMinigame } from './minigames/pinballBlitz';
import { PongBlitzMinigame } from './minigames/pongBlitz';
import { ReactionRushMinigame } from './minigames/reactionRush';
import { RhythmBeatMinigame } from './minigames/rhythmBeat';
import { RouletteView } from './minigames/rouletteView';
import { SlotsView } from './minigames/slotsView';
import { SnakeMinigame } from './minigames/snake';
import { SpaceShooterMinigame } from './minigames/spaceShooter';
import { StackAttackMinigame } from './minigames/stackAttack';
import { TargetGalleryMinigame } from './minigames/targetGallery';
import type { MinigameController, MinigameResult } from './minigames/types';
import { WhackAMoleMinigame } from './minigames/whackAMole';
import {
  DRINKS,
  EVENTS,
  LOCAL_PLAYER_ID,
  MACHINES,
  MANAGER_QUIPS,
  ROULETTE_CONFIG,
} from './sim/config';
import {
  createInitialState,
  dispatch,
  getEffectiveMachineCostCents,
  isBankrupt,
  isNextArcadePlayFree,
} from './sim/engine';
import { getRouletteColor } from './sim/roulette';
import type {
  Action,
  BaccaratBetTarget,
  DiceBetTarget,
  DrinkId,
  GameState,
  MachineId,
  UpgradeId,
} from './sim/types';
import { BarModal } from './ui/barModal';
import { HudView } from './ui/hud';
import { LoanSharkModal } from './ui/loanSharkModal';
import { PauseMenuModal } from './ui/pauseMenu';
import { ShiftReportModal } from './ui/shiftReport';
import { UpgradeShopModal } from './ui/upgradeShop';
import { BlackjackTable3D } from './world/blackjackTable3d';
import {
  isCasinoWarSeatId,
  isMonteSeatId,
  isPlinkoId,
  isBaccaratSeatId,
  isBlackjackSeatId,
  isDiceSeatId,
  isDoorInteractableId,
  isMachineInteractableId,
  isMachineSlotId,
  isOutOfOrderId,
  isRouletteBetId,
  isRouletteSeatId,
  isSlotInteractableId,
  parseRouletteBetId,
  type BlackjackSeatId,
  type InteractableHit,
  type MachineSlotInteractableId,
  type RouletteSeatId,
  type SlotInteractableId,
} from './world/interactables';
import { NpcManager } from './world/npcs';
import { RouletteTable3D } from './world/rouletteTable3d';
import { ArcadeWorld } from './world/scene';
import { SeatedTableController } from './world/seatedTable';

type LoungeMode = 'money_wheel' | 'casino_war' | 'plinko' | 'three_card_monte' | 'scratch_off';

type AppMode =
  | LoungeMode
  | 'title'
  | 'walking'
  | 'minigame'
  | 'blackjack'
  | 'roulette'
  | 'baccarat'
  | 'high_low_dice'
  | 'slots'
  | 'shop'
  | 'bar'
  | 'loan_shark'
  | 'report'
  | 'pause';

type MinigameFactory = (
  sound: SoundManager,
  onComplete: (result: MinigameResult) => void,
) => MinigameController;

export const BASE_MOUSE_SENSITIVITY = 0.0011;

const MINIGAME_FACTORIES: Record<MachineId, MinigameFactory> = {
  snake: (sound, onComplete) => new SnakeMinigame(sound, onComplete),
  brick_breaker: (sound, onComplete) =>
    new BrickBreakerMinigame(sound, onComplete),
  space_shooter: (sound, onComplete) =>
    new SpaceShooterMinigame(sound, onComplete),
  whack_a_mole: (sound, onComplete) =>
    new WhackAMoleMinigame(sound, onComplete),
  stack_attack: (sound, onComplete) =>
    new StackAttackMinigame(sound, onComplete),
  laser_dodge: (sound, onComplete) => new LaserDodgeMinigame(sound, onComplete),
  pong_blitz: (sound, onComplete) => new PongBlitzMinigame(sound, onComplete),
  asteroids: (_sound, onComplete) => new AsteroidsMinigame(onComplete),
  flappy_neon: (_sound, onComplete) => new FlappyNeonMinigame(onComplete),
  pac_maze: (_sound, onComplete) => new PacMazeMinigame(onComplete),
  crossy_lane: (_sound, onComplete) => new CrossyLaneMinigame(onComplete),
  missile_command: (_sound, onComplete) =>
    new MissileCommandMinigame(onComplete),
  reaction_rush: (_sound, onComplete) => new ReactionRushMinigame(onComplete),
  dino_runner: (_sound, onComplete) => new DinoRunnerMinigame(onComplete),
  memory_matrix: (_sound, onComplete) => new MemoryMatrixMinigame(onComplete),
  target_gallery: (_sound, onComplete) => new TargetGalleryMinigame(onComplete),
  rhythm_beat: (_sound, onComplete) => new RhythmBeatMinigame(onComplete),
  pinball_blitz: (_sound, onComplete) => new PinballBlitzMinigame(onComplete),
  air_hockey: (_sound, onComplete) => new AirHockeyMinigame(onComplete),
  centipede_zap: (_sound, onComplete) => new CentipedeZapMinigame(onComplete),
};

function createMinigame(
  machineId: MachineId,
  sound: SoundManager,
  onComplete: (result: MinigameResult) => void,
): MinigameController {
  return MINIGAME_FACTORIES[machineId](sound, onComplete);
}

function parseSeatIndex(id: BlackjackSeatId | RouletteSeatId): number {
  const parsed = Number.parseInt(id.slice(id.lastIndexOf('_') + 1), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function loungeEntryWarning(pendingBets: number, spinning: boolean) {
  if (spinning) return 'Wait for the roulette spin to finish first.';
  if (pendingBets) return 'Spin or clear your roulette bets first.';
  return null;
}

export function createLounge(
  fixtures: ArcadeWorld['casinoFixtures'],
  container: HTMLElement,
  read: () => GameState,
  act: (action: Action) => GameState,
  onExit: () => void,
) {
  const playerId = LOCAL_PLAYER_ID;
  const { moneyWheel, casinoWar, monte, plinko } = fixtures;
  let board = plinko[0];
  let active: LoungeMode | undefined;
  let maskedPlayer: GameState['players'][string] | undefined;

  function play(action: Action) {
    if (!active || maskedPlayer) return;
    const before = read();
    const next = act(action);
    if (next === before) return;
    const player = next.players[playerId];
    const wheel = player.moneyWheel;
    const drop = player.plinko;
    const cups = player.threeCardMonte;
    switch (action.type) {
      case 'MONEY_WHEEL_SPIN':
        moneyWheel.spinToSegment(wheel.landedSegmentIndex!);
        break;
      case 'PLINKO_DROP':
        board.dropChip(action.column, drop.path, drop.bucketIndex!);
        break;
      case 'MONTE_START':
        monte.startShuffle(cups.initialCup!, cups.swaps, cups.winningCup!);
        break;
      case 'MONTE_PICK':
        monte.revealCup(action.cupIndex, cups.winningCup!);
        break;
      case 'MONTE_RESET':
        monte.resetCups();
        break;
    }
    // Keep cash AND bankruptcy status independent of the hidden result.
    if (animating()) maskedPlayer = before.players[playerId];
    render();
  }

  const views = {
    money_wheel: new MoneyWheelView({
      onExit,
      onSpin: (tier, betCents) => play({ type: 'MONEY_WHEEL_SPIN', playerId, tier, betCents }),
      onReset: () => play({ type: 'MONEY_WHEEL_RESET', playerId }),
    }),
    plinko: new PlinkoView({
      onExit,
      onDrop: (column, betCents) => play({ type: 'PLINKO_DROP', playerId, column, betCents }),
      onReset: () => play({ type: 'PLINKO_RESET', playerId }),
    }),
    casino_war: new CasinoWarView({
      onExit,
      onDeal: betCents => play({ type: 'CASINO_WAR_BET', playerId, betCents }),
      onSurrender: () => play({ type: 'CASINO_WAR_SURRENDER', playerId }),
      onWar: () => play({ type: 'CASINO_WAR_GO_TO_WAR', playerId }),
      onReset: () => play({ type: 'CASINO_WAR_RESET', playerId }),
    }),
    three_card_monte: new MonteView({
      onExit,
      onStart: betCents => play({ type: 'MONTE_START', playerId, betCents }),
      onPick: cupIndex => play({ type: 'MONTE_PICK', playerId, cupIndex }),
      onReset: () => play({ type: 'MONTE_RESET', playerId }),
    }),
    scratch_off: new ScratchOffView({
      onExit,
      onBuy: tierId => play({ type: 'SCRATCH_BUY', playerId, tierId }),
      onReveal: panelIndex => play({ type: 'SCRATCH_REVEAL', playerId, panelIndex }),
      onReset: () => play({ type: 'SCRATCH_RESET', playerId }),
    }),
  };

  function animating() {
    return moneyWheel.isAnimating() || board.isAnimating() || monte.isAnimating();
  }

  function render() {
    const p = read().players[playerId];
    const busy = animating();
    switch (active) {
      case 'money_wheel': views.money_wheel.update(p.moneyWheel, p.cashCents, busy); break;
      case 'plinko': views.plinko.update(p.plinko, p.cashCents, busy); break;
      case 'three_card_monte': views.three_card_monte.update(p.threeCardMonte, p.cashCents, busy); break;
      case 'casino_war':
        casinoWar.syncState(p.casinoWar);
        views.casino_war.update(p.casinoWar, p.cashCents);
        break;
      case 'scratch_off': views.scratch_off.update(p.scratchOff, p.cashCents); break;
    }
  }

  return {
    isOpen: () => !!active,
    open(game: LoungeMode, boardIndex: number) {
      active = game;
      board = plinko[boardIndex];
      const player = read().players[playerId];
      const cups = player.threeCardMonte;
      if (game === 'three_card_monte' && cups.phase === 'picking') {
        monte.startShuffle(cups.initialCup!, cups.swaps, cups.winningCup!);
        maskedPlayer = player;
      }
      views[game].mount(container);
      render();
    },
    update(dt: number) {
      if (!maskedPlayer) return;
      moneyWheel.update(dt);
      board.update(dt);
      monte.update(dt);
      if (!animating()) {
        maskedPlayer = undefined;
        render();
      }
    },
    hudState() {
      const state = read();
      return maskedPlayer
        ? { ...state, players: { ...state.players, [playerId]: maskedPlayer } }
        : state;
    },
    unmount() {
      if (!active) return;
      views[active].unmount();
      active = undefined;
      maskedPlayer = undefined;
      // Finish paid outcomes in place. No detached callbacks or replayed wagers.
      moneyWheel.update(Infinity);
      board.update(Infinity);
      monte.resetCups();
      casinoWar.syncState(null);
    },
  };
}

function createTitleOverlay(
  doc: Document,
  onStart: () => void,
): { overlay: HTMLDivElement; startButton: HTMLButtonElement } {
  const overlay = doc.createElement('div');
  overlay.className = 'title-overlay';

  const card = doc.createElement('div');
  card.className = 'title-card';

  const kicker = doc.createElement('div');
  kicker.className = 'title-kicker';
  kicker.textContent = 'PAY TO WORK CORP. · EMPLOYEE TERMINAL';

  const heading = doc.createElement('h1');
  heading.className = 'title-heading';
  heading.textContent = 'PAY TO WORK';

  const subtitle = doc.createElement('p');
  subtitle.className = 'title-subtitle';
  subtitle.textContent = "World's Most Underpaid Arcade Employee";

  const startButton = doc.createElement('button');
  startButton.type = 'button';
  startButton.className = 'ptw-btn ptw-btn--primary title-start-btn';
  startButton.textContent = 'Loading Arcade...';
  startButton.disabled = true;

  const controls = doc.createElement('p');
  controls.className = 'title-controls';
  controls.textContent =
    'WASD Move · Shift Sprint · Space Jump · Mouse Look · E Interact · Esc Pause';

  const triggerStart = (): void => {
    if (startButton.disabled) return;
    onStart();
  };

  startButton.addEventListener('click', (event) => {
    event.stopPropagation();
    triggerStart();
  });
  overlay.addEventListener('click', triggerStart);

  card.append(kicker, heading, subtitle, startButton, controls);
  overlay.appendChild(card);

  return { overlay, startButton };
}

async function bootstrap(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) {
    throw new Error('Missing #app root element.');
  }

  const worldContainer = document.createElement('div');
  worldContainer.className = 'world-container';
  const minigameContainer = document.createElement('div');
  app.append(worldContainer, minigameContainer);

  const sound = new SoundManager();
  const hud = new HudView();
  const upgradeShop = new UpgradeShopModal();
  const barModal = new BarModal();
  const loanSharkModal = new LoanSharkModal();
  const shiftReportModal = new ShiftReportModal();
  const pauseMenu = new PauseMenuModal();
  const blackjackView = new BlackjackView(sound);
  const rouletteView = new RouletteView(sound);
  const slotsView = new SlotsView(sound);
  const baccaratView = new BaccaratView({
    onBet: (target: BaccaratBetTarget, betCents: number) => {
      if (state.phase !== 'shift') return;
      const prevPhase = state.players[LOCAL_PLAYER_ID]?.baccarat.phase;
      applyAction({
        type: 'BACCARAT_BET',
        playerId: LOCAL_PLAYER_ID,
        target,
        betCents,
      });
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;
      world?.getBaccaratTable().syncHand(player.baccarat);
      if (prevPhase === 'betting' && player.baccarat.phase === 'resolved') {
        if (player.baccarat.payoutCents > player.baccarat.betCents) {
          sound.playWin();
        } else if (player.baccarat.payoutCents === player.baccarat.betCents) {
          sound.playCoinInsert();
        } else {
          sound.playLose();
        }
      } else {
        sound.playLose();
      }
      baccaratView.update(player.baccarat, player.cashCents);
    },
    onReset: () => {
      applyAction({ type: 'BACCARAT_RESET', playerId: LOCAL_PLAYER_ID });
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;
      sound.playUiClick();
      world?.getBaccaratTable().syncHand(player.baccarat);
      baccaratView.update(player.baccarat, player.cashCents);
    },
    onExit: () => {
      sound.playUiClick();
      closeBaccarat(true);
    },
  });
  const diceView = new DiceView({
    onRoll: (target: DiceBetTarget, betCents: number) => {
      if (state.phase !== 'shift') return;
      const diceTable = world?.getDiceTable();
      if (diceTable?.isRolling()) return;

      const prevPhase = state.players[LOCAL_PLAYER_ID]?.highLowDice.phase;
      applyAction({
        type: 'DICE_ROLL',
        playerId: LOCAL_PLAYER_ID,
        target,
        betCents,
      });
      const updatedPlayer = state.players[LOCAL_PLAYER_ID];
      if (!updatedPlayer) return;

      if (
        prevPhase !== 'betting' ||
        updatedPlayer.highLowDice.phase !== 'resolved' ||
        !updatedPlayer.highLowDice.dice
      ) {
        sound.playLose();
        diceView.update(
          updatedPlayer.highLowDice,
          updatedPlayer.cashCents,
          diceTable?.isRolling() ?? false,
        );
        return;
      }

      sound.playCoinInsert();
      const rolledDice = updatedPlayer.highLowDice.dice;
      if (diceTable) {
        diceTable.startRoll(rolledDice, () => {
          if (mode !== 'high_low_dice') return;
          const latestPlayer = state.players[LOCAL_PLAYER_ID];
          if (!latestPlayer) return;
          if (latestPlayer.highLowDice.won) {
            sound.playWin();
          } else {
            sound.playLose();
          }
          diceView.update(
            latestPlayer.highLowDice,
            latestPlayer.cashCents,
            false,
          );
        });
        diceView.update(
          updatedPlayer.highLowDice,
          Math.max(
            0,
            updatedPlayer.cashCents - updatedPlayer.highLowDice.payoutCents,
          ),
          true,
        );
      } else {
        if (updatedPlayer.highLowDice.won) {
          sound.playWin();
        } else {
          sound.playLose();
        }
        diceView.update(
          updatedPlayer.highLowDice,
          updatedPlayer.cashCents,
          false,
        );
      }
    },
    onReset: () => {
      const diceTable = world?.getDiceTable();
      if (diceTable?.isRolling()) return;
      applyAction({ type: 'DICE_RESET', playerId: LOCAL_PLAYER_ID });
      diceTable?.reset();
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;
      sound.playUiClick();
      diceView.update(player.highLowDice, player.cashCents, false);
    },
    onExit: () => {
      sound.playUiClick();
      closeHighLowDice(true);
    },
  });

  let state: GameState = createInitialState();
  let mode: AppMode = 'title';
  let currentHit: InteractableHit | null = null;
  let activeMinigame: MinigameController | null = null;
  let activeMachineId: MachineId | null = null;
  let activeCabinetSlotId: MachineSlotInteractableId | null = null;
  let activeSlotId: SlotInteractableId | null = null;
  let activeBlackjackSeatIndex = 1;
  let sensitivityMultiplier = 1.0;

  let world: ArcadeWorld | null = null;
  let seatedTable: SeatedTableController | null = null;
  let blackjackTable3d: BlackjackTable3D | null = null;
  let rouletteTable3d: RouletteTable3D | null = null;
  let npcManager: NpcManager | null = null;

  let wasPointerLocked = false;
  let suppressNextPointerLock = false;

  const quipCounters: Record<keyof typeof MANAGER_QUIPS, number> = {
    clockIn: 0,
    quotaNotMet: 0,
    clockOutPass: 0,
  };

  const nextManagerQuip = (category: keyof typeof MANAGER_QUIPS): string => {
    const pool = MANAGER_QUIPS[category];
    const quip = pool[quipCounters[category] % pool.length];
    quipCounters[category] += 1;
    return `Manager: "${quip}"`;
  };

  const setMode = (nextMode: AppMode): void => {
    mode = nextMode;
    world?.setInputEnabled(mode === 'walking');
  };

  const applyAction = (action: Action): GameState => {
    state = dispatch(state, action);
    return state;
  };

  const showActiveEventAnnouncement = (): void => {
    if (state.activeEvents.length === 0) return;
    sound.playPaChime();
    for (const eventId of state.activeEvents) {
      let message = EVENTS[eventId].paAnnouncement;
      if (eventId === 'jackpot_night' && state.jackpotMachineId) {
        message += ` Featured cabinet: ${MACHINES[state.jackpotMachineId].name}!`;
      }
      hud.showToast(message, 6000);
    }
  };

  const unmountActiveMinigame = (): void => {
    const liveScreenTarget = activeCabinetSlotId ?? activeMachineId;
    if (liveScreenTarget) {
      world?.setLiveCabinetScreen(liveScreenTarget, null);
    }
    if (activeMinigame) {
      activeMinigame.unmount();
      activeMinigame = null;
    }
    activeMachineId = null;
    activeCabinetSlotId = null;
  };

  const unmountActiveSlots = (): void => {
    if (activeSlotId) {
      world?.setLiveCabinetScreen(activeSlotId, null);
      activeSlotId = null;
    }
    slotsView.unmount();
  };

  const standUpFromTable = (): void => {
    if (!seatedTable?.isSeated()) return;
    const stand = seatedTable.standUp();
    world?.setCameraOverride(false);
    if (stand) {
      world?.setPlayerPose(stand.position, stand.yaw, 0);
    }
  };

  const closeShop = (requestLock = true): void => {
    if (mode !== 'shop') return;
    sound.playUiClick();
    upgradeShop.close();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeBar = (requestLock = true): void => {
    if (mode !== 'bar') return;
    sound.playUiClick();
    barModal.close();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeLoanShark = (requestLock = true): void => {
    if (mode !== 'loan_shark') return;
    sound.playUiClick();
    loanSharkModal.close();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const syncDailyCabinetLayout = async (): Promise<void> => {
    if (!world) return;
    try {
      const applied = await world.applyMachineSlotAssignment(
        state.machineSlotAssignment,
      );
      if (applied) {
        npcManager?.setCabinetAnchors(world.getCabinetAnchors());
      }
    } catch (err) {
      console.error('Failed to sync daily cabinet layout:', err);
    }
  };

  const closeBlackjack = (requestLock = true): void => {
    if (mode !== 'blackjack') return;
    if (!blackjackView.canClose(state, LOCAL_PLAYER_ID)) return;
    blackjackView.unmount();
    standUpFromTable();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeRoulette = (requestLock = true): void => {
    if (mode !== 'roulette') return;
    if (!rouletteView.canClose(rouletteTable3d?.isSpinning() ?? false)) return;

    const pendingBets =
      state.players[LOCAL_PLAYER_ID]?.roulette.pendingBets ?? [];
    if (pendingBets.length > 0) {
      applyAction({ type: 'ROULETTE_CLEAR_BETS', playerId: LOCAL_PLAYER_ID });
      rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
    }

    rouletteView.unmount();
    standUpFromTable();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeSlots = (requestLock = true): void => {
    if (mode !== 'slots') return;
    if (!slotsView.canClose()) return;
    unmountActiveSlots();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeBaccarat = (requestLock = true): void => {
    if (mode !== 'baccarat') return;
    const player = state.players[LOCAL_PLAYER_ID];
    if (player?.baccarat.phase === 'resolved') {
      applyAction({ type: 'BACCARAT_RESET', playerId: LOCAL_PLAYER_ID });
    }
    const updatedPlayer = state.players[LOCAL_PLAYER_ID];
    if (updatedPlayer) {
      world?.getBaccaratTable().syncHand(updatedPlayer.baccarat);
    }
    baccaratView.unmount();
    standUpFromTable();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeHighLowDice = (requestLock = true): void => {
    if (mode !== 'high_low_dice') return;
    diceView.unmount();
    world?.getDiceTable().reset();
    if (state.players[LOCAL_PLAYER_ID]?.highLowDice.phase === 'resolved') {
      applyAction({ type: 'DICE_RESET', playerId: LOCAL_PLAYER_ID });
    }
    standUpFromTable();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const resumeFromPause = (): void => {
    if (mode !== 'pause') return;
    sound.playUiClick();
    pauseMenu.close();
    setMode('walking');
    world?.requestPointerLock();
  };

  const handleShiftEnded = (): void => {
    unmountActiveMinigame();
    teardownLounge();
    rouletteTable3d?.cancelSpinAnimation();
    world?.getDiceTable().reset();
    blackjackView.unmount();
    rouletteView.unmount();
    baccaratView.unmount();
    diceView.unmount();
    unmountActiveSlots();
    standUpFromTable();
    blackjackTable3d?.syncState(
      state,
      activeBlackjackSeatIndex,
      LOCAL_PLAYER_ID,
    );
    rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
    const playerAfter = state.players[LOCAL_PLAYER_ID];
    if (playerAfter) {
      world?.getBaccaratTable().syncHand(playerAfter.baccarat);
    }

    if (upgradeShop.isOpen()) {
      upgradeShop.close();
    }
    if (barModal.isOpen()) {
      barModal.close();
    }
    if (loanSharkModal.isOpen()) {
      loanSharkModal.close();
    }
    if (pauseMenu.isOpen()) {
      pauseMenu.close();
    }

    sound.playShiftBell();
    setMode('report');
    world?.exitPointerLock();

    if (state.phase === 'report' && state.lastReport) {
      sound.playWin();
      shiftReportModal.showReport(state.lastReport);
    } else {
      sound.playLose();
      shiftReportModal.showFired(state, LOCAL_PLAYER_ID);
    }
  };

  const handleMinigameComplete = (
    machineId: MachineId,
    result: MinigameResult,
  ): void => {
    if (!activeMinigame) return;

    unmountActiveMinigame();

    const playerBefore = state.players[LOCAL_PLAYER_ID];
    const refundsBefore = playerBefore?.shiftStats.refundsTriggered ?? 0;
    const ticketsBefore = state.tickets;

    applyAction({
      type: 'RECORD_ARCADE_RESULT',
      playerId: LOCAL_PLAYER_ID,
      machineId,
      baseTickets: result.baseTickets,
      forfeited: !result.completedNaturally,
    });

    const earned = state.tickets - ticketsBefore;
    if (earned > 0) {
      sound.playTicketPayout();
      hud.showToast(`+${earned} Tickets! (${MACHINES[machineId].name})`);
    }

    const refundsAfter =
      state.players[LOCAL_PLAYER_ID]?.shiftStats.refundsTriggered ?? 0;
    if (refundsAfter > refundsBefore) {
      hud.showToast('Spare Change: Entry fee refunded!');
    }

    if (state.phase === 'shift') {
      setMode('walking');
      if (!suppressNextPointerLock) {
        world?.requestPointerLock();
      }
      suppressNextPointerLock = false;
    }
  };

  const handleNextShift = (): void => {
    sound.playUiClick();
    applyAction({ type: 'NEXT_SHIFT' });
    void syncDailyCabinetLayout();
    blackjackTable3d?.syncState(
      state,
      activeBlackjackSeatIndex,
      LOCAL_PLAYER_ID,
    );
    rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
    world?.getDiceTable().reset();
    const playerNext = state.players[LOCAL_PLAYER_ID];
    if (playerNext) {
      world?.getBaccaratTable().syncHand(playerNext.baccarat);
    }
    shiftReportModal.hide();
    world?.resetPlayerPosition();
    setMode('walking');
    world?.requestPointerLock();
    const loanAfter = state.players[LOCAL_PLAYER_ID]?.loan;
    if (loanAfter && loanAfter.lastGarnishedCents > 0) {
      hud.showToast(
        `Frank's Collections: -$${(loanAfter.lastGarnishedCents / 100).toFixed(2)} garnished from your morning budget! (Remaining debt: $${(loanAfter.debtCents / 100).toFixed(2)})`,
        6000,
      );
    }
    showActiveEventAnnouncement();
  };

  const handleRestartRun = (): void => {
    sound.playUiClick();
    unmountActiveMinigame();
    teardownLounge();
    rouletteTable3d?.cancelSpinAnimation();
    world?.getDiceTable().reset();
    blackjackView.unmount();
    rouletteView.unmount();
    baccaratView.unmount();
    diceView.unmount();
    unmountActiveSlots();
    standUpFromTable();
    if (upgradeShop.isOpen()) {
      upgradeShop.close();
    }
    if (barModal.isOpen()) {
      barModal.close();
    }
    if (loanSharkModal.isOpen()) {
      loanSharkModal.close();
    }
    if (shiftReportModal.isOpen()) {
      shiftReportModal.hide();
    }
    if (pauseMenu.isOpen()) {
      pauseMenu.close();
    }
    hud.clearToasts();
    applyAction({ type: 'START_RUN' });
    void syncDailyCabinetLayout();
    blackjackTable3d?.syncState(
      state,
      activeBlackjackSeatIndex,
      LOCAL_PLAYER_ID,
    );
    rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
    const playerRestart = state.players[LOCAL_PLAYER_ID];
    if (playerRestart) {
      world?.getBaccaratTable().syncHand(playerRestart.baccarat);
    }
    world?.resetPlayerPosition();
    setMode('walking');
    world?.requestPointerLock();
  };

  const { overlay: titleOverlay, startButton } = createTitleOverlay(
    document,
    () => {
      sound.unlock();
      sound.playUiClick();
      titleOverlay.classList.add('is-hidden');
      hud.setVisible(true);
      setMode('walking');
      world?.requestPointerLock();
    },
  );
  app.appendChild(titleOverlay);

  hud.mount(app);
  hud.setVisible(false);

  upgradeShop.mount(
    app,
    (upgradeId: UpgradeId) => {
      const prevLevel = state.upgrades[upgradeId];
      applyAction({
        type: 'BUY_UPGRADE',
        playerId: LOCAL_PLAYER_ID,
        upgradeId,
      });
      if (state.upgrades[upgradeId] > prevLevel) {
        sound.playTicketPayout();
        upgradeShop.update(state);
      } else {
        sound.playLose();
      }
    },
    closeShop,
  );

  barModal.mount(
    app,
    (drinkId: DrinkId) => {
      const playerBefore = state.players[LOCAL_PLAYER_ID];
      const cashBefore = playerBefore?.cashCents ?? 0;
      const boughtBefore =
        playerBefore?.barBuffs.boughtDrinksThisShift.includes(drinkId) ?? false;
      applyAction({
        type: 'BAR_BUY_DRINK',
        playerId: LOCAL_PLAYER_ID,
        drinkId,
      });
      const playerAfter = state.players[LOCAL_PLAYER_ID];
      const cashAfter = playerAfter?.cashCents ?? 0;
      const boughtAfter =
        playerAfter?.barBuffs.boughtDrinksThisShift.includes(drinkId) ?? false;
      const purchased =
        (drinkId === 'tap_water' && state.phase === 'shift') ||
        cashAfter < cashBefore ||
        (!boughtBefore && boughtAfter);
      if (purchased) {
        if (drinkId === 'tap_water') {
          sound.playUiClick();
        } else {
          sound.playCoinInsert();
        }
        hud.showToast(DRINKS[drinkId].toast, 4500);
        barModal.update(state, LOCAL_PLAYER_ID);
      } else {
        sound.playLose();
      }
    },
    () => closeBar(true),
  );

  loanSharkModal.mount(
    app,
    (principalCents: number) => {
      const debtBefore = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      applyAction({
        type: 'LOAN_BORROW',
        playerId: LOCAL_PLAYER_ID,
        principalCents,
      });
      const debtAfter = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      if (debtAfter > debtBefore) {
        sound.playCoinInsert();
        hud.showToast(
          `Frank: "Here's $${(principalCents / 100).toFixed(2)}. Owe me $${(debtAfter / 100).toFixed(2)} next shift."`,
          5000,
        );
        loanSharkModal.update(state, LOCAL_PLAYER_ID);
      } else {
        sound.playLose();
      }
    },
    (amountCents: number) => {
      const debtBefore = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      applyAction({
        type: 'LOAN_REPAY',
        playerId: LOCAL_PLAYER_ID,
        amountCents,
      });
      const debtAfter = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      if (debtAfter < debtBefore) {
        if (debtAfter === 0) {
          sound.playWin();
          hud.showToast(
            'Frank: "Pleasure doing business. Debt cleared."',
            4500,
          );
        } else {
          sound.playCoinInsert();
          hud.showToast(
            `Paid Frank $${((debtBefore - debtAfter) / 100).toFixed(2)}.`,
            4000,
          );
        }
        loanSharkModal.update(state, LOCAL_PLAYER_ID);
      } else {
        sound.playLose();
      }
    },
    () => closeLoanShark(true),
  );

  shiftReportModal.mount(app, handleNextShift, handleRestartRun);

  pauseMenu.mount(app, {
    onResume: resumeFromPause,
    onRestart: handleRestartRun,
    onSensitivityChange: (value: number) => {
      sensitivityMultiplier = value;
      world?.setMouseSensitivity(BASE_MOUSE_SENSITIVITY * sensitivityMultiplier);
    },
    onVolumeChange: (value: number) => {
      sound.setVolume(value);
    },
  });

  world = await ArcadeWorld.create(worldContainer);
  world.setMouseSensitivity(BASE_MOUSE_SENSITIVITY * sensitivityMultiplier);
  world.setInputEnabled(false);

  seatedTable = new SeatedTableController();
  const blackjackTables = [
    new BlackjackTable3D(world.getBlackjackTableObject()),
    new BlackjackTable3D(world.getBlackjackTableObject(1)),
  ];
  blackjackTable3d = blackjackTables[0];
  const fixtures = world.casinoFixtures;
  const lounge = createLounge(fixtures, minigameContainer, () => state, applyAction, () => closeLounge());

  function teardownLounge() {
    if (!lounge.isOpen()) return;
    lounge.unmount();
    world?.setCameraOverride(false);
  }

  function closeLounge(requestLock = true) {
    teardownLounge();
    standUpFromTable();
    setMode('walking');
    if (requestLock) world?.requestPointerLock();
  }
  rouletteTable3d = new RouletteTable3D(world.getRouletteTableObject());
  rouletteTable3d.registerDirectInteractables(world.getInteractableManager());
  npcManager = await NpcManager.create(
    world.getScene(),
    world.assetRegistry,
    world.getNavigationGraph(),
    world.getCabinetAnchors(),
    world.getLoanSharkObject(),
  );
  await syncDailyCabinetLayout();

  const triggerRouletteSpin = (): void => {
    if (state.phase !== 'shift') return;
    if (rouletteTable3d?.isSpinning()) return;
    const pendingBets =
      state.players[LOCAL_PLAYER_ID]?.roulette.pendingBets ?? [];
    if (pendingBets.length === 0) return;

    applyAction({ type: 'ROULETTE_SPIN', playerId: LOCAL_PLAYER_ID });
    const rouletteAfter = state.players[LOCAL_PLAYER_ID]?.roulette;
    const winningNumber = rouletteAfter?.lastWinningNumber ?? 0;
    const payoutCents = rouletteAfter?.lastPayoutCents ?? 0;
    const color = getRouletteColor(winningNumber).toUpperCase();
    sound.playCoinInsert();

    if (rouletteTable3d) {
      rouletteTable3d.startSpinAnimation(winningNumber, () => {
        rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
        if (mode === 'roulette') {
          rouletteView.render(state, LOCAL_PLAYER_ID, false);
        } else {
          if (payoutCents > 0) {
            sound.playWin();
            hud.showToast(
              `ROULETTE: ${winningNumber} ${color} — YOU WIN +$${(payoutCents / 100).toFixed(2)}!`,
              5000,
            );
          } else {
            sound.playLose();
            hud.showToast(
              `ROULETTE: ${winningNumber} ${color} — No Win.`,
              4000,
            );
          }
        }
      });
      if (mode === 'roulette') {
        rouletteView.render(state, LOCAL_PLAYER_ID, true);
      } else {
        hud.showToast('Roulette wheel spinning — No more bets!', 3000);
      }
    } else if (mode === 'roulette') {
      rouletteView.render(state, LOCAL_PLAYER_ID, false);
    }
  };

  startButton.textContent = 'Click to Clock In';
  startButton.disabled = false;

  // Clicking the 3D canvas while walking re-acquires Pointer Lock if needed
  worldContainer.addEventListener('click', () => {
    if (mode === 'walking' && world && !world.isPointerLocked()) {
      sound.unlock();
      world.requestPointerLock();
    }
  });

  // Pointer Lock exit while walking opens Pause Menu (only when actually transitioning from locked -> unlocked)
  document.addEventListener('pointerlockchange', () => {
    const isLocked = world?.isPointerLocked() ?? false;
    if (wasPointerLocked && !isLocked && mode === 'walking') {
      setMode('pause');
      pauseMenu.open(sensitivityMultiplier, sound.getVolume());
    }
    wasPointerLocked = isLocked;
  });

  // Global keyboard handler for Esc and E interactions
  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.repeat) return;

    if (event.key === 'Escape') {
      if (lounge.isOpen()) {
        event.preventDefault();
        closeLounge(false);
        return;
      }
      if (mode === 'minigame') {
        event.preventDefault();
        suppressNextPointerLock = true;
        activeMinigame?.handleEscape();
        suppressNextPointerLock = false;
        return;
      }
      if (mode === 'blackjack') {
        event.preventDefault();
        if (blackjackView.canClose(state, LOCAL_PLAYER_ID)) {
          sound.playUiClick();
          closeBlackjack(false);
        }
        return;
      }
      if (mode === 'roulette') {
        event.preventDefault();
        if (rouletteView.canClose(rouletteTable3d?.isSpinning() ?? false)) {
          sound.playUiClick();
          closeRoulette(false);
        }
        return;
      }
      if (mode === 'baccarat') {
        event.preventDefault();
        sound.playUiClick();
        closeBaccarat(false);
        return;
      }
      if (mode === 'high_low_dice') {
        event.preventDefault();
        sound.playUiClick();
        closeHighLowDice(false);
        return;
      }
      if (mode === 'slots') {
        event.preventDefault();
        if (slotsView.canClose()) {
          sound.playUiClick();
          closeSlots(false);
        }
        return;
      }
      if (mode === 'shop') {
        event.preventDefault();
        closeShop(false);
        return;
      }
      if (mode === 'bar') {
        event.preventDefault();
        closeBar(false);
        return;
      }
      if (mode === 'loan_shark') {
        event.preventDefault();
        closeLoanShark(false);
        return;
      }
      if (mode === 'pause') {
        event.preventDefault();
        resumeFromPause();
        return;
      }
      if (mode === 'walking' && world && !world.isPointerLocked()) {
        event.preventDefault();
        setMode('pause');
        pauseMenu.open(sensitivityMultiplier, sound.getVolume());
      }
      return;
    }

    if (event.code !== 'KeyE') return;
    if (mode !== 'walking' || !currentHit) return;

    const hitId = currentHit.id;

    if (isOutOfOrderId(hitId)) {
      sound.playUiClick();
      hud.showToast(
        'Out of Order — Management refuses to pay for repairs.',
        3000,
      );
      return;
    }

    if (isDoorInteractableId(hitId)) {
      sound.playUiClick();
      world?.toggleDoor(hitId);
      return;
    }

    if (hitId === 'bartender') {
      if (state.phase === 'shift') {
        sound.playUiClick();
        setMode('bar');
        world?.exitPointerLock();
        barModal.open(state, LOCAL_PLAYER_ID);
      } else if (state.phase === 'pre_shift') {
        sound.playUiClick();
        hud.showToast('The Token Tap opens once your shift starts!');
      }
      return;
    }

    if (hitId === 'loan_shark') {
      const debtCents = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      if (
        state.phase === 'shift' ||
        (state.phase === 'pre_shift' && debtCents > 0)
      ) {
        sound.playUiClick();
        setMode('loan_shark');
        world?.exitPointerLock();
        loanSharkModal.open(state, LOCAL_PLAYER_ID);
      } else {
        sound.playUiClick();
        hud.showToast(
          'Frank: "Come see me during your shift if you need cash."',
          4000,
        );
      }
      return;
    }

    if (hitId === 'manager') {
      if (state.phase === 'pre_shift') {
        applyAction({ type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
        sound.playShiftBell();
        hud.showToast(nextManagerQuip('clockIn'), 5500);
      } else if (state.phase === 'shift') {
        if (
          state.tickets >= state.quota ||
          isBankrupt(state, LOCAL_PLAYER_ID)
        ) {
          const next = applyAction({
            type: 'CLOCK_OUT',
            playerId: LOCAL_PLAYER_ID,
          });
          if (next.phase === 'report') {
            hud.showToast(nextManagerQuip('clockOutPass'), 5000);
            handleShiftEnded();
          } else if (next.phase === 'fired') {
            handleShiftEnded();
          }
        } else {
          sound.playUiClick();
          hud.showToast(nextManagerQuip('quotaNotMet'), 4500);
        }
      }
      return;
    }

    if (hitId === 'prize_counter') {
      if (state.phase === 'pre_shift') {
        sound.playUiClick();
        setMode('shop');
        world?.exitPointerLock();
        upgradeShop.open(state);
      } else if (state.phase === 'shift') {
        sound.playUiClick();
        hud.showToast('Prize Counter is only open during Pre-Shift.');
      }
      return;
    }

    if (isMachineSlotId(hitId) || isMachineInteractableId(hitId)) {
      if (state.phase !== 'shift') return;

      const machineId = isMachineSlotId(hitId)
        ? world?.getSlotMachineId(hitId) ?? null
        : hitId;
      if (!machineId) return;

      const slotId: MachineSlotInteractableId | null = isMachineSlotId(hitId)
        ? hitId
        : null;

      if (npcManager?.getOccupiedMachines().has(hitId)) {
        sound.playLose();
        hud.showToast(`${MACHINES[machineId].name} — Machine in Use!`, 2500);
        return;
      }

      const player = state.players[LOCAL_PLAYER_ID];
      const wasLoyaltyFree = isNextArcadePlayFree(state);
      const wasFree = isNextArcadePlayFree(state, machineId);
      const costCents = getEffectiveMachineCostCents(state, machineId);

      if (!wasFree && (!player || player.cashCents < costCents)) {
        sound.playLose();
        hud.showToast('Not enough cash!');
        return;
      }

      applyAction({
        type: 'PAY_MACHINE_ENTRY',
        playerId: LOCAL_PLAYER_ID,
        machineId,
      });

      if (!state.players[LOCAL_PLAYER_ID]?.activeMachine) {
        sound.playLose();
        hud.showToast('Not enough cash!');
        return;
      }

      sound.playCoinInsert();
      if (wasLoyaltyFree) {
        hud.showToast('Loyalty Card: FREE PLAY!');
      } else if (wasFree) {
        hud.showToast('Free Samples: FREE PLAY!');
      }

      setMode('minigame');
      world?.exitPointerLock();

      activeMachineId = machineId;
      activeCabinetSlotId = slotId;
      activeMinigame = createMinigame(machineId, sound, (res) =>
        handleMinigameComplete(machineId, res),
      );
      activeMinigame.mount(minigameContainer);
      world?.setLiveCabinetScreen(
        activeCabinetSlotId ?? machineId,
        activeMinigame.getDisplayCanvas(),
      );
      return;
    }

    const game = isCasinoWarSeatId(hitId) ? 'casino_war'
      : isMonteSeatId(hitId) ? 'three_card_monte'
      : isPlinkoId(hitId) ? 'plinko'
      : hitId === 'money_wheel' ? 'money_wheel'
      : hitId === 'scratch_kiosk' ? 'scratch_off' : null;
    if (game && world && state.phase === 'shift') {
      const warning = loungeEntryWarning(
        state.players[LOCAL_PLAYER_ID].roulette.pendingBets.length,
        rouletteTable3d?.isSpinning() ?? false,
      );
      if (warning) {
        hud.showToast(warning);
        return;
      }
      sound.playUiClick();
      setMode(game);
      world.exitPointerLock();
      const boardIndex = hitId === 'plinko_1' ? 1 : 0;
      const camera = world.getCamera();
      if (game === 'casino_war' || game === 'three_card_monte') {
        const table = game === 'casino_war' ? fixtures.casinoWar : fixtures.monte;
        const seatIndex = Number(hitId.slice(-1));
        const pose = table.getSeatPose(seatIndex);
        world.setCameraOverride(true);
        seatedTable?.sitAt({
          ...pose, id: hitId, seatIndex, cardOrigin: pose.lookAt,
          cardForward: pose.lookAt.clone().sub(pose.cameraPos).normalize(),
          cardRight: pose.lookAt.clone().sub(pose.cameraPos).cross(camera.up).normalize(),
        }, camera);
      } else if (game === 'money_wheel' || game === 'plinko') {
        const machine = game === 'money_wheel' ? fixtures.moneyWheel : fixtures.plinko[boardIndex];
        const pose = machine.getViewPose();
        world.setCameraOverride(true);
        camera.position.copy(pose.cameraPos);
        camera.lookAt(pose.lookAt);
      }
      lounge.open(game, boardIndex);
      return;
    }

    if (isBlackjackSeatId(hitId)) {
      if (state.phase !== 'shift') return;

      const seatIndex = parseSeatIndex(hitId);
      const selectedTable = blackjackTables[hitId.startsWith('blackjack_1_') ? 1 : 0];
      if (blackjackTable3d !== selectedTable) {
        // The previous table no longer has a seated player or a hand to display.
        blackjackTable3d?.syncState({ ...state, players: {} }, activeBlackjackSeatIndex, LOCAL_PLAYER_ID);
        blackjackTable3d = selectedTable;
      }
      const anchor = blackjackTable3d?.getSeatByIndex(seatIndex);
      activeBlackjackSeatIndex = seatIndex;

      sound.playUiClick();
      setMode('blackjack');
      world?.exitPointerLock();

      if (anchor && seatedTable && world) {
        world.setCameraOverride(true);
        seatedTable.sitAt(anchor, world.getCamera());
      }

      blackjackView.mount(
        minigameContainer,
        (action: Action) => {
          applyAction(action);
          blackjackTable3d?.syncState(
            state,
            activeBlackjackSeatIndex,
            LOCAL_PLAYER_ID,
          );
          blackjackView.render(state, LOCAL_PLAYER_ID);
        },
        () => closeBlackjack(true),
      );
      blackjackTable3d?.syncState(
        state,
        activeBlackjackSeatIndex,
        LOCAL_PLAYER_ID,
      );
      blackjackView.render(state, LOCAL_PLAYER_ID);
      return;
    }

    if (hitId === 'roulette_wheel_spin') {
      if (state.phase !== 'shift') return;
      if (rouletteTable3d?.isSpinning()) return;
      const pendingBets =
        state.players[LOCAL_PLAYER_ID]?.roulette.pendingBets ?? [];
      if (pendingBets.length === 0) {
        sound.playUiClick();
        hud.showToast('Place at least one $0.50 bet on the felt first!');
        return;
      }
      triggerRouletteSpin();
      return;
    }

    if (hitId === 'roulette_clear_bets') {
      if (state.phase !== 'shift') return;
      if (rouletteTable3d?.isSpinning()) return;
      const pendingBets =
        state.players[LOCAL_PLAYER_ID]?.roulette.pendingBets ?? [];
      if (pendingBets.length === 0) return;
      applyAction({ type: 'ROULETTE_CLEAR_BETS', playerId: LOCAL_PLAYER_ID });
      sound.playUiClick();
      rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
      hud.showToast('Roulette bets cleared & refunded.', 2500);
      return;
    }

    if (isRouletteBetId(hitId)) {
      if (state.phase !== 'shift') return;
      if (rouletteTable3d?.isSpinning()) return;
      const parsed = parseRouletteBetId(hitId);
      if (!parsed) return;

      const player = state.players[LOCAL_PLAYER_ID];
      const betAmount = ROULETTE_CONFIG.minBetCents;
      if (!player || player.cashCents < betAmount) {
        sound.playLose();
        hud.showToast('Not enough cash ($0.50 per chip)!');
        return;
      }

      applyAction({
        type: 'ROULETTE_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        betType: parsed.betType,
        straightNumber: parsed.straightNumber,
        amountCents: betAmount,
      });
      sound.playCoinInsert();
      rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
      return;
    }

    if (isRouletteSeatId(hitId)) {
      if (state.phase !== 'shift') return;

      const seatIndex = parseSeatIndex(hitId);
      const anchor = rouletteTable3d?.getSeatByIndex(seatIndex);

      sound.playUiClick();
      setMode('roulette');
      world?.exitPointerLock();

      if (anchor && seatedTable && world) {
        world.setCameraOverride(true);
        seatedTable.sitAt(anchor, world.getCamera());
      }

      rouletteView.mount(
        minigameContainer,
        (action: Action) => {
          applyAction(action);
          rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
          rouletteView.render(
            state,
            LOCAL_PLAYER_ID,
            rouletteTable3d?.isSpinning() ?? false,
          );
        },
        () => {
          triggerRouletteSpin();
        },
        () => closeRoulette(true),
      );
      rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
      rouletteView.render(
        state,
        LOCAL_PLAYER_ID,
        rouletteTable3d?.isSpinning() ?? false,
      );
      return;
    }

    if (isBaccaratSeatId(hitId)) {
      if (state.phase !== 'shift') return;
      const anchor = world?.getBaccaratSeatAnchor(hitId);
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;

      sound.playUiClick();
      setMode('baccarat');
      world?.exitPointerLock();

      if (anchor && seatedTable && world) {
        world.setCameraOverride(true);
        seatedTable.sitAt(anchor, world.getCamera());
      }

      baccaratView.mount(minigameContainer);
      world?.getBaccaratTable().syncHand(player.baccarat);
      baccaratView.update(player.baccarat, player.cashCents);
      return;
    }

    if (isDiceSeatId(hitId)) {
      if (state.phase !== 'shift') return;
      const anchor = world?.getDiceSeatAnchor(hitId);
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;

      sound.playUiClick();
      setMode('high_low_dice');
      world?.exitPointerLock();

      if (anchor && seatedTable && world) {
        world.setCameraOverride(true);
        seatedTable.sitAt(anchor, world.getCamera());
      }

      diceView.mount(minigameContainer);
      diceView.update(
        player.highLowDice,
        player.cashCents,
        world?.getDiceTable().isRolling() ?? false,
      );
      return;
    }

    if (isSlotInteractableId(hitId)) {
      if (state.phase !== 'shift') return;

      activeSlotId = hitId;
      sound.playUiClick();
      setMode('slots');
      world?.exitPointerLock();

      slotsView.mount(
        minigameContainer,
        (action: Action) => {
          applyAction(action);
          slotsView.render(state, LOCAL_PLAYER_ID);
        },
        () => closeSlots(true),
      );
      slotsView.render(state, LOCAL_PLAYER_ID);
      world?.setLiveCabinetScreen(activeSlotId, slotsView.getDisplayCanvas());
    }
  });

  // Main requestAnimationFrame loop
  let lastTime = performance.now();

  const tick = (now: number): void => {
    const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    if (activeMinigame && mode === 'minigame') {
      activeMinigame.update(dt);
    }

    if (mode === 'slots') {
      slotsView.update(dt);
    }

    if (state.phase === 'shift' && mode !== 'pause' && mode !== 'title') {
      // Critical timer-expiry ordering: finalize active arcade/casino state before TICK_TIMER hits 0
      if (state.timeRemainingSeconds - dt <= 0) {
        if (activeMinigame && activeMachineId) {
          const finishedMachineId = activeMachineId;
          const forced = activeMinigame.forceEnd();
          unmountActiveMinigame();
          applyAction({
            type: 'RECORD_ARCADE_RESULT',
            playerId: LOCAL_PLAYER_ID,
            machineId: finishedMachineId,
            baseTickets: forced.baseTickets,
            forfeited: false,
          });
        }

        teardownLounge();
        rouletteTable3d?.cancelSpinAnimation();
        world?.getDiceTable().reset();
        blackjackView.unmount();
        rouletteView.unmount();
        baccaratView.unmount();
        diceView.unmount();
        unmountActiveSlots();
        standUpFromTable();
        if (barModal.isOpen()) {
          barModal.close();
        }
        if (loanSharkModal.isOpen()) {
          loanSharkModal.close();
        }
      }

      const prevPhase = state.phase;
      const next = applyAction({ type: 'TICK_TIMER', deltaSeconds: dt });

      if (
        prevPhase === 'shift' &&
        (next.phase === 'report' || next.phase === 'fired')
      ) {
        handleShiftEnded();
      }
    }

    const player = state.players[LOCAL_PLAYER_ID];
    const barBuffs = player?.barBuffs;
    const espressoActive = barBuffs?.espressoActive ?? false;
    const liquidLuckPlaysRemaining = barBuffs?.liquidLuckPlaysRemaining ?? 0;

    if (world) {
      if (seatedTable?.isSeated()) {
        seatedTable.updateCamera(dt, world.getCamera());
      }
      lounge.update(dt);
      blackjackTable3d?.update(dt);
      rouletteTable3d?.update(dt);
      npcManager?.update(dt, activeCabinetSlotId ?? activeMachineId);

      currentHit = world.update(
        dt,
        state,
        {
          occupiedMachines: npcManager?.getOccupiedMachines(),
          rouletteSpinning: rouletteTable3d?.isSpinning() ?? false,
        },
        { espressoActive, paused: mode === 'pause' || mode === 'title' },
      );
      rouletteTable3d?.setHighlightedBetId(
        mode === 'walking' ? (currentHit?.id ?? null) : null,
      );
      world.render();
    }

    const promptText =
      mode === 'walking'
        ? currentHit?.prompt ??
          (world && !world.isPointerLocked() ? 'Click to look around' : null)
        : null;
    const promptActionable =
      mode === 'walking' ? currentHit?.actionable ?? false : false;

    let cashOverrideCents: number | undefined;
    if (rouletteTable3d?.isSpinning() && player) {
      cashOverrideCents = Math.max(
        0,
        player.cashCents - player.roulette.lastPayoutCents,
      );
    } else if (world?.getDiceTable().isRolling() && player) {
      cashOverrideCents = Math.max(
        0,
        player.cashCents - player.highLowDice.payoutCents,
      );
    } else if (mode === 'slots' && slotsView.isSpinning()) {
      cashOverrideCents = slotsView.getDisplayedCashCents(
        state,
        LOCAL_PLAYER_ID,
      );
    }

    hud.update(lounge.hudState(), LOCAL_PLAYER_ID, promptText, promptActionable, {
      showCrosshair: mode === 'walking',
      cashOverrideCents,
      stamina: world?.getStaminaState(),
      showStamina: mode === 'walking',
      espressoActive,
      liquidLuckPlaysRemaining,
    });

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

if (typeof document !== 'undefined') void bootstrap().catch((err: unknown) => {
  console.error('Failed to initialize Pay to Work:', err);
  const message =
    err instanceof Error && err.message
      ? err.message
      : 'WebGL or graphics initialization failed.';
  const startBtn = document.querySelector<HTMLButtonElement>('.title-start-btn');
  if (startBtn) {
    startBtn.textContent = 'Failed to Initialize';
    startBtn.disabled = true;
  }
  const controlsEl = document.querySelector<HTMLElement>('.title-controls');
  if (controlsEl) {
    controlsEl.textContent = `Error: ${message} — Ensure WebGL is enabled and reload.`;
    controlsEl.style.color = '#ff6b6b';
  } else {
    const app = document.getElementById('app');
    if (app) {
      app.textContent = `Failed to initialize Pay to Work: ${message}`;
    }
  }
});
