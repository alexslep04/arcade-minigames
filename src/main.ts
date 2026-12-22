import './style.css';

import { SoundManager } from './audio/sfx';
import { BlackjackView } from './minigames/blackjackView';
import { BrickBreakerMinigame } from './minigames/brickBreaker';
import { SnakeMinigame } from './minigames/snake';
import type { MinigameController, MinigameResult } from './minigames/types';
import { EVENTS, LOCAL_PLAYER_ID, MACHINES } from './sim/config';
import {
  createInitialState,
  dispatch,
  getEffectiveMachineCostCents,
  isBankrupt,
  isNextArcadePlayFree,
} from './sim/engine';
import type { Action, GameState, MachineId, UpgradeId } from './sim/types';
import { HudView } from './ui/hud';
import { PauseMenuModal } from './ui/pauseMenu';
import { ShiftReportModal } from './ui/shiftReport';
import { UpgradeShopModal } from './ui/upgradeShop';
import {
  isBlackjackSeatId,
  type InteractableHit,
} from './world/interactables';
import { ArcadeWorld } from './world/scene';

type AppMode =
  | 'title'
  | 'walking'
  | 'minigame'
  | 'blackjack'
  | 'shop'
  | 'report'
  | 'pause';

const BASE_MOUSE_SENSITIVITY = 0.0022;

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
  controls.textContent = 'WASD Move · Mouse Look · E Interact · Esc Pause';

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
  const shiftReportModal = new ShiftReportModal();
  const pauseMenu = new PauseMenuModal();
  const blackjackView = new BlackjackView(sound);

  let state: GameState = createInitialState();
  let mode: AppMode = 'title';
  let currentHit: InteractableHit | null = null;
  let activeMinigame: MinigameController | null = null;
  let activeMachineId: MachineId | null = null;
  let sensitivityMultiplier = 1.0;

  let world: ArcadeWorld | null = null;
  let wasPointerLocked = false;
  let suppressNextPointerLock = false;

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
    if (activeMinigame) {
      activeMinigame.unmount();
      activeMinigame = null;
    }
    activeMachineId = null;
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

  const closeBlackjack = (requestLock = true): void => {
    if (mode !== 'blackjack') return;
    if (!blackjackView.canClose(state, LOCAL_PLAYER_ID)) return;
    blackjackView.unmount();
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
    blackjackView.unmount();
    if (upgradeShop.isOpen()) {
      upgradeShop.close();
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
    shiftReportModal.hide();
    world?.resetPlayerPosition();
    setMode('walking');
    world?.requestPointerLock();
    showActiveEventAnnouncement();
  };

  const handleRestartRun = (): void => {
    sound.playUiClick();
    unmountActiveMinigame();
    blackjackView.unmount();
    if (upgradeShop.isOpen()) {
      upgradeShop.close();
    }
    if (shiftReportModal.isOpen()) {
      shiftReportModal.hide();
    }
    if (pauseMenu.isOpen()) {
      pauseMenu.close();
    }
    hud.clearToasts();
    applyAction({ type: 'START_RUN' });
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
      if (mode === 'shop') {
        event.preventDefault();
        closeShop(false);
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

    if (hitId === 'manager') {
      if (state.phase === 'pre_shift') {
        applyAction({ type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
        sound.playShiftBell();
        showActiveEventAnnouncement();
      } else if (state.phase === 'shift') {
        if (state.tickets >= state.quota || isBankrupt(state, LOCAL_PLAYER_ID)) {
          const next = applyAction({ type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
          if (next.phase === 'report' || next.phase === 'fired') {
            handleShiftEnded();
          }
        } else {
          sound.playUiClick();
          hud.showToast('Manager: "Hit your quota first!"');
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

    if (hitId === 'snake' || hitId === 'brick_breaker') {
      if (state.phase !== 'shift') return;

      const machineId: MachineId = hitId;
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
      activeMinigame =
        machineId === 'snake'
          ? new SnakeMinigame(sound, (res) =>
              handleMinigameComplete(machineId, res),
            )
          : new BrickBreakerMinigame(sound, (res) =>
              handleMinigameComplete(machineId, res),
            );
      activeMinigame.mount(minigameContainer);
      return;
    }

    if (isBlackjackSeatId(hitId)) {
      if (state.phase !== 'shift') return;

      sound.playUiClick();
      setMode('blackjack');
      world?.exitPointerLock();

      blackjackView.mount(
        minigameContainer,
        (action: Action) => {
          applyAction(action);
          blackjackView.render(state, LOCAL_PLAYER_ID);
        },
        closeBlackjack,
      );
      blackjackView.render(state, LOCAL_PLAYER_ID);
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

    if (state.phase === 'shift' && mode !== 'pause' && mode !== 'title') {
      // Critical timer-expiry ordering: record in-progress arcade tickets before TICK_TIMER hits 0
      if (
        state.timeRemainingSeconds - dt <= 0 &&
        activeMinigame &&
        activeMachineId
      ) {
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

      const prevPhase = state.phase;
      const next = applyAction({ type: 'TICK_TIMER', deltaSeconds: dt });

      if (
        prevPhase === 'shift' &&
        (next.phase === 'report' || next.phase === 'fired')
      ) {
        handleShiftEnded();
      }
    }

    if (world) {
      currentHit = world.update(dt, state);
      world.render();
    }

    const promptText =
      mode === 'walking'
        ? currentHit?.prompt ??
          (world && !world.isPointerLocked() ? 'Click to look around' : null)
        : null;
    const promptActionable =
      mode === 'walking' ? currentHit?.actionable ?? false : false;
    hud.update(state, LOCAL_PLAYER_ID, promptText, promptActionable);

    if (mode === 'blackjack') {
      blackjackView.render(state, LOCAL_PLAYER_ID);
    }

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

void bootstrap().catch((err: unknown) => {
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
