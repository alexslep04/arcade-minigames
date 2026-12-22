import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { SoundManager } from '../../src/audio/sfx';
import { BlackjackView } from '../../src/minigames/blackjackView';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, Card, GameState } from '../../src/sim/types';
import { BlackjackTable3D } from '../../src/world/blackjackTable3d';
import { SeatedTableController, type SeatAnchor } from '../../src/world/seatedTable';

function buildTestBlackjackTableMesh(
  pos: [number, number, number] = [8.6, 0, -4.4],
  rotY = 0,
): THREE.Group {
  const table = new THREE.Group();
  table.position.set(pos[0], pos[1], pos[2]);
  table.rotation.y = rotY;

  const seatXs = [-0.78, 0, 0.78];
  seatXs.forEach((sx, idx) => {
    const seat = new THREE.Group();
    seat.name = `blackjack_seat_${idx}`;
    seat.userData.seatIndex = idx;
    seat.position.set(sx, 0, 0.94);
    table.add(seat);
  });

  return table;
}

function makeShiftStateWithHand(overrides: {
  phase: 'betting' | 'player_turn' | 'resolved';
  dealerHand?: Card[];
  playerHand?: Card[];
  betCents?: number;
  outcome?: 'win' | 'lose' | 'push' | 'blackjack' | null;
  payoutCents?: number;
  cashCents?: number;
  handsPlayed?: number;
}): GameState {
  let state = createInitialState();
  state = dispatch(state, { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
  const player = state.players[LOCAL_PLAYER_ID];
  return {
    ...state,
    players: {
      ...state.players,
      [LOCAL_PLAYER_ID]: {
        ...player,
        cashCents: overrides.cashCents ?? player.cashCents,
        blackjack: {
          ...player.blackjack,
          phase: overrides.phase,
          dealerHand: overrides.dealerHand ?? [],
          playerHand: overrides.playerHand ?? [],
          betCents: overrides.betCents ?? 0,
          outcome: overrides.outcome ?? null,
          payoutCents: overrides.payoutCents ?? 0,
        },
        shiftStats: {
          ...player.shiftStats,
          blackjackHandsPlayed:
            overrides.handsPlayed ?? player.shiftStats.blackjackHandsPlayed,
        },
      },
    },
  };
}

interface MockElement {
  tagName: string;
  className: string;
  textContent: string;
  type: string;
  disabled: boolean;
  style: Record<string, string>;
  children: MockElement[];
  listeners: Record<string, Array<() => void>>;
  removed: boolean;
  append: (...nodes: MockElement[]) => void;
  appendChild: (node: MockElement) => MockElement;
  addEventListener: (type: string, cb: () => void) => void;
  remove: () => void;
}

function createMockDom() {
  const created: MockElement[] = [];

  const createEl = (tag: string): MockElement => {
    const el: MockElement = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      type: '',
      disabled: false,
      style: {},
      children: [],
      listeners: {},
      removed: false,
      append(...nodes: MockElement[]) {
        this.children.push(...nodes);
      },
      appendChild(node: MockElement) {
        this.children.push(node);
        return node;
      },
      addEventListener(type: string, cb: () => void) {
        this.listeners[type] = this.listeners[type] ?? [];
        this.listeners[type].push(cb);
      },
      remove() {
        this.removed = true;
      },
    };
    created.push(el);
    return el;
  };

  const container = {
    ...createEl('div'),
    ownerDocument: {
      createElement: (tag: string) => createEl(tag),
    },
  } as unknown as HTMLElement;

  return { container, created };
}

function createMockSound(): SoundManager {
  return {
    playUiClick: vi.fn(),
    playCardDeal: vi.fn(),
    playCoinInsert: vi.fn(),
    playWin: vi.fn(),
    playLose: vi.fn(),
  } as unknown as SoundManager;
}

describe('SeatedTableController', () => {
  it('smoothly eases camera into seat over ~0.35s and restores safe stand-up pose', () => {
    const controller = new SeatedTableController();
    const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.08, 85);
    camera.position.set(8.6, 1.65, -2.5);
    camera.lookAt(8.6, 1.65, -4.4);

    expect(controller.isSeated()).toBe(false);
    expect(controller.getActiveSeat()).toBeNull();
    expect(controller.standUp()).toBeNull();

    const anchor: SeatAnchor = {
      id: 'blackjack_seat_1',
      seatIndex: 1,
      cameraPos: new THREE.Vector3(8.6, 1.56, -3.44),
      lookAt: new THREE.Vector3(8.6, 0.93, -4.32),
      standUpPos: new THREE.Vector3(8.6, 0, -2.92),
      standUpYaw: 0,
      cardOrigin: new THREE.Vector3(8.6, 0.925, -4.12),
      cardForward: new THREE.Vector3(0, 0, -1),
      cardRight: new THREE.Vector3(1, 0, 0),
    };

    controller.sitAt(anchor, camera);
    expect(controller.isSeated()).toBe(true);
    expect(controller.getActiveSeat()?.id).toBe('blackjack_seat_1');

    // Halfway through 0.35s cubic ease-out: rawT = 0.5 -> eased = 1 - 0.5^3 = 0.875
    controller.updateCamera(0.175, camera);
    expect(camera.position.z).toBeCloseTo(-2.5 + (-3.44 - -2.5) * 0.875, 4);

    // Finish transition
    controller.updateCamera(0.25, camera);
    expect(camera.position.x).toBeCloseTo(anchor.cameraPos.x, 5);
    expect(camera.position.y).toBeCloseTo(anchor.cameraPos.y, 5);
    expect(camera.position.z).toBeCloseTo(anchor.cameraPos.z, 5);

    // Camera forward vector (-Z) should point directly from cameraPos to lookAt
    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(
      camera.quaternion,
    );
    const expectedForward = anchor.lookAt
      .clone()
      .sub(anchor.cameraPos)
      .normalize();
    expect(camForward.dot(expectedForward)).toBeGreaterThan(0.9999);

    const stand = controller.standUp();
    expect(stand).not.toBeNull();
    expect(stand!.position.x).toBeCloseTo(8.6, 5);
    expect(stand!.position.y).toBeCloseTo(0, 5);
    expect(stand!.position.z).toBeCloseTo(-2.92, 5);
    expect(stand!.yaw).toBeCloseTo(0, 5);
    expect(controller.isSeated()).toBe(false);
    expect(controller.getActiveSeat()).toBeNull();
  });
});

describe('BlackjackTable3D', () => {
  it('computes 3 world-space seat anchors with standUpPos strictly outside the Rapier table collider', () => {
    const tableObj = buildTestBlackjackTableMesh([8.6, 0, -4.4], 0);
    const bj3d = new BlackjackTable3D(tableObj);

    const seats = bj3d.getSeats();
    expect(seats).toHaveLength(3);
    expect(seats.map((s) => s.id)).toEqual([
      'blackjack_seat_0',
      'blackjack_seat_1',
      'blackjack_seat_2',
    ]);
    expect(bj3d.getSeatByIndex(1)?.id).toBe('blackjack_seat_1');
    expect(bj3d.getSeatByIndex(9)).toBeUndefined();

    // Scene.ts Blackjack collider: center (8.6, 0.5, -4.4), half-extents (1.3, 0.5, 0.68)
    // Player capsule radius = 0.35, controller offset = 0.05 -> min safe clearance z >= -4.4 + 0.68 + 0.40 = -3.32
    const colliderMaxZ = -4.4 + 0.68;
    const minSafeZ = colliderMaxZ + 0.35 + 0.05;

    for (const seat of seats) {
      expect(seat.standUpPos.y).toBeCloseTo(0, 5);
      expect(seat.standUpPos.z).toBeGreaterThan(minSafeZ);
      expect(seat.standUpYaw).toBeCloseTo(0, 5);
      expect(seat.cardOrigin.y).toBeCloseTo(0.925, 4);
      expect(seat.cardForward.z).toBeCloseTo(-1, 5);
      expect(seat.cardRight.x).toBeCloseTo(1, 5);
    }

    // Verify rotated table transforms anchors & standUpYaw cleanly
    const rotatedTable = buildTestBlackjackTableMesh([4, 0, 2], Math.PI);
    const rotatedBj3d = new BlackjackTable3D(rotatedTable);
    const rotSeat1 = rotatedBj3d.getSeatByIndex(1)!;
    // Local +Z rotated by PI points along world -Z, so standUpPos is North of table facing South (+Z -> yaw = PI)
    expect(rotSeat1.standUpPos.z).toBeLessThan(2 - 1.08);
    expect(Math.abs(rotSeat1.standUpYaw)).toBeCloseTo(Math.PI, 4);

    bj3d.dispose();
    rotatedBj3d.dispose();
  });

  it('renders physical 3D cards on felt, flips dealer hole card 180 degrees on resolution, and stacks bet chips', () => {
    const tableObj = buildTestBlackjackTableMesh([8.6, 0, -4.4], 0);
    const bj3d = new BlackjackTable3D(tableObj);

    const dealerHand: Card[] = [
      { rank: 'K', suit: 'spades' },
      { rank: '7', suit: 'hearts' },
    ];
    const playerHand: Card[] = [
      { rank: 'A', suit: 'diamonds' },
      { rank: '9', suit: 'clubs' },
    ];

    const turnState = makeShiftStateWithHand({
      phase: 'player_turn',
      dealerHand,
      playerHand,
      betCents: 200,
    });

    bj3d.syncState(turnState, 1, LOCAL_PLAYER_ID);
    // Advance past deal stagger + slide duration
    for (let i = 0; i < 20; i++) {
      bj3d.update(0.05);
    }

    const overlay = tableObj.getObjectByName('blackjack_table_3d_overlay')!;
    const dealerGroup = overlay.getObjectByName('blackjack_dealer_cards')!;
    const seat1Cards = overlay.getObjectByName('blackjack_seat_1_cards')!;
    const seat1Chips = overlay.getObjectByName('blackjack_seat_1_chips')!;

    expect(dealerGroup.children).toHaveLength(2);
    expect(seat1Cards.children).toHaveLength(2);
    expect(seat1Chips.children).toHaveLength(2); // $2.00 = 2x $1 chips

    // Cards sit strictly above feltTopY (0.925)
    const dealerUpcard = dealerGroup.children[0] as THREE.Mesh;
    const dealerHoleCard = dealerGroup.children[1] as THREE.Mesh;
    expect(dealerUpcard.position.y).toBeCloseTo(0.925 + 0.005, 4);
    expect(dealerHoleCard.position.y).toBeCloseTo(0.925 + 0.007, 4);
    expect(dealerUpcard.rotation.z).toBeCloseTo(0, 4);
    expect(dealerHoleCard.rotation.z).toBeCloseTo(Math.PI, 4);

    // Resolve hand -> hole card smoothly flips 180 degrees from PI -> 0
    const resolvedState = makeShiftStateWithHand({
      phase: 'resolved',
      dealerHand,
      playerHand,
      betCents: 200,
      outcome: 'win',
      payoutCents: 400,
      handsPlayed: 1,
    });

    bj3d.syncState(resolvedState, 1, LOCAL_PLAYER_ID);

    // Mid-flip: card lifts smoothly above felt so corners never clip
    bj3d.update(0.16);
    expect(dealerHoleCard.rotation.z).toBeGreaterThan(0.1);
    expect(dealerHoleCard.rotation.z).toBeLessThan(Math.PI - 0.1);
    expect(dealerHoleCard.position.y).toBeGreaterThan(0.95);

    // Complete flip
    for (let i = 0; i < 10; i++) {
      bj3d.update(0.05);
    }
    expect(dealerHoleCard.rotation.z).toBeCloseTo(0, 4);
    expect(dealerHoleCard.position.y).toBeCloseTo(0.925 + 0.007, 4);

    // Dispose cleans up overlay from tableObject
    bj3d.dispose();
    expect(tableObj.getObjectByName('blackjack_table_3d_overlay')).toBeUndefined();
  });

  it('does not accumulate card y height when flipping while slideDelay is still active', () => {
    const tableObj = buildTestBlackjackTableMesh([8.6, 0, -4.4], 0);
    const bj3d = new BlackjackTable3D(tableObj);

    const dealerHand: Card[] = [
      { rank: 'A', suit: 'spades' },
      { rank: 'K', suit: 'hearts' },
    ];
    const playerHand: Card[] = [
      { rank: '10', suit: 'diamonds' },
      { rank: '9', suit: 'clubs' },
    ];

    // Deal face-down hole card (has non-zero slideDelay due to stagger)
    bj3d.syncState(
      makeShiftStateWithHand({
        phase: 'player_turn',
        dealerHand,
        playerHand,
        betCents: 100,
      }),
      1,
      LOCAL_PLAYER_ID,
    );

    // Immediately resolve before slideDelay elapses so hole card flips while slideDelay > 0
    bj3d.syncState(
      makeShiftStateWithHand({
        phase: 'resolved',
        dealerHand,
        playerHand,
        betCents: 100,
        outcome: 'lose',
        payoutCents: 0,
        handsPlayed: 1,
      }),
      1,
      LOCAL_PLAYER_ID,
    );

    const overlay = tableObj.getObjectByName('blackjack_table_3d_overlay')!;
    const dealerGroup = overlay.getObjectByName('blackjack_dealer_cards')!;
    const holeCard = dealerGroup.children[1] as THREE.Mesh;

    // Step multiple tiny frames during slideDelay; y must stay bounded near shoe height (0.98) + max flipLift (0.068)
    for (let i = 0; i < 8; i++) {
      bj3d.update(0.02);
      expect(holeCard.position.y).toBeLessThanOrEqual(0.98 + 0.075);
    }

    bj3d.dispose();
  });
});

describe('BlackjackView (compact bottom-docked casino bar)', () => {
  it('renders bottom-docked cash-only controls, blocks Stand Up during player_turn, and fires outcome audio once', () => {
    const sound = createMockSound();
    const view = new BlackjackView(sound);
    const { container, created } = createMockDom();
    const dispatched: Action[] = [];
    const onClose = vi.fn();

    view.mount(
      container,
      (action) => dispatched.push(action),
      onClose,
    );

    const findButton = (labelPrefix: string) =>
      created.find(
        (el) =>
          el.tagName === 'BUTTON' && el.textContent.startsWith(labelPrefix),
      );
    const findByClass = (cls: string) =>
      created.find((el) => el.className.split(' ').includes(cls));

    expect(findByClass('casino-dock-overlay')).toBeDefined();
    expect(findByClass('casino-dock-bar')).toBeDefined();

    // Betting phase: canClose true, Stand Up enabled, wager buttons enabled
    const bettingState = makeShiftStateWithHand({
      phase: 'betting',
      cashCents: 1000,
    });
    view.render(bettingState, LOCAL_PLAYER_ID);

    expect(view.canClose(bettingState, LOCAL_PLAYER_ID)).toBe(true);
    const standUpBtn = findButton('Stand Up')!;
    expect(standUpBtn.disabled).toBe(false);

    // Verify Cash-only rule: no element mentions "ticket"
    const allText = created.map((el) => el.textContent).join(' ');
    expect(allText.toLowerCase()).not.toContain('ticket');

    // Click $2.00 preset wager
    const bet2Btn = findButton('$2.00')!;
    bet2Btn.listeners.click[0]();
    expect(dispatched).toEqual([
      { type: 'BJ_PLACE_BET', playerId: LOCAL_PLAYER_ID, amountCents: 200 },
    ]);

    // Player turn: Stand Up disabled, canClose false, Dealer shows "10 + ?"
    const turnState = makeShiftStateWithHand({
      phase: 'player_turn',
      dealerHand: [
        { rank: '10', suit: 'spades' },
        { rank: '8', suit: 'hearts' },
      ],
      playerHand: [
        { rank: '9', suit: 'clubs' },
        { rank: '9', suit: 'diamonds' },
      ],
      betCents: 200,
      cashCents: 800,
    });
    view.render(turnState, LOCAL_PLAYER_ID);

    expect(view.canClose(turnState, LOCAL_PLAYER_ID)).toBe(false);
    expect(standUpBtn.disabled).toBe(true);
    expect(
      created.some((el) => el.textContent === 'Dealer: 10 + ?'),
    ).toBe(true);
    expect(created.some((el) => el.textContent === 'You: 18')).toBe(true);

    // Clicking disabled Stand Up does not call onClose
    standUpBtn.listeners.click[0]();
    expect(onClose).not.toHaveBeenCalled();

    // Resolved win: fires playWin exactly once even across repeated renders
    const winState = makeShiftStateWithHand({
      phase: 'resolved',
      dealerHand: [
        { rank: '10', suit: 'spades' },
        { rank: '7', suit: 'hearts' },
      ],
      playerHand: [
        { rank: '9', suit: 'clubs' },
        { rank: '9', suit: 'diamonds' },
      ],
      betCents: 200,
      payoutCents: 400,
      outcome: 'win',
      cashCents: 1200,
      handsPlayed: 1,
    });
    view.render(winState, LOCAL_PLAYER_ID);
    view.render(winState, LOCAL_PLAYER_ID);

    expect(sound.playWin).toHaveBeenCalledTimes(1);
    expect(sound.playLose).not.toHaveBeenCalled();
    expect(findByClass('casino-dock-outcome')?.textContent).toBe(
      'YOU WIN! +$2.00',
    );
    expect(view.canClose(winState, LOCAL_PLAYER_ID)).toBe(true);
    expect(standUpBtn.disabled).toBe(false);

    standUpBtn.listeners.click[0]();
    expect(onClose).toHaveBeenCalledTimes(1);

    view.unmount();
  });
});
