import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { SoundManager } from '../../src/audio/sfx';
import { RouletteView } from '../../src/minigames/rouletteView';
import { SlotsView } from '../../src/minigames/slotsView';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState, SlotSymbol } from '../../src/sim/types';
import { InteractableManager } from '../../src/world/interactables';
import { RouletteTable3D } from '../../src/world/rouletteTable3d';

function buildTestRouletteTableMesh(
  pos: [number, number, number] = [13.2, 0, 4.2],
  rotY = Math.PI,
): { table: THREE.Group; wheel: THREE.Group } {
  const table = new THREE.Group();
  table.position.set(pos[0], pos[1], pos[2]);
  table.rotation.y = rotY;

  const wheel = new THREE.Group();
  wheel.name = 'roulette_wheel';
  wheel.userData.rouletteWheel = true;
  wheel.position.set(-1.08, 0.945, 0);
  table.add(wheel);

  const seatXs = [-1.05, 0.12, 1.18];
  seatXs.forEach((sx, idx) => {
    const frontSeat = new THREE.Group();
    frontSeat.name = `roulette_seat_${idx}`;
    frontSeat.userData.seatIndex = idx;
    frontSeat.position.set(sx, 0, 1.12);
    table.add(frontSeat);

    const backSeat = new THREE.Group();
    backSeat.name = `roulette_seat_${idx + 3}`;
    backSeat.userData.seatIndex = idx + 3;
    backSeat.position.set(sx, 0, -1.12);
    table.add(backSeat);
  });

  return { table, wheel };
}

function makeShiftState(cashCents = 1000): GameState {
  let state = createInitialState();
  state = dispatch(state, { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
  const player = state.players[LOCAL_PLAYER_ID];
  return {
    ...state,
    players: {
      ...state.players,
      [LOCAL_PLAYER_ID]: {
        ...player,
        cashCents,
      },
    },
  };
}

interface MockElement {
  tagName: string;
  className: string;
  textContent: string;
  type: string;
  value: string;
  width: number;
  height: number;
  disabled: boolean;
  style: Record<string, string>;
  attributes: Record<string, string>;
  children: MockElement[];
  listeners: Record<string, Array<() => void>>;
  removed: boolean;
  append: (...nodes: MockElement[]) => void;
  appendChild: (node: MockElement) => MockElement;
  addEventListener: (type: string, cb: () => void) => void;
  setAttribute: (name: string, value: string) => void;
  getContext: (type: string) => null;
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
      value: '',
      width: 0,
      height: 0,
      disabled: false,
      style: {},
      attributes: {},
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
      setAttribute(name: string, value: string) {
        this.attributes[name] = value;
      },
      getContext() {
        return null;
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

describe('RouletteTable3D', () => {
  it('computes 6 world-space seat anchors on both sides with standUpPos strictly outside extended collider + capsule + 0.40m clearance', () => {
    // Matches scene.ts: Extended Roulette table at (13.2, 0, 4.2), rotY = Math.PI, collider half-extents (1.84, 0.5, 0.84)
    const { table } = buildTestRouletteTableMesh([13.2, 0, 4.2], Math.PI);
    const r3d = new RouletteTable3D(table);

    const seats = r3d.getSeats();
    expect(seats).toHaveLength(6);
    expect(seats.map((s) => s.id)).toEqual([
      'roulette_seat_0',
      'roulette_seat_1',
      'roulette_seat_2',
      'roulette_seat_3',
      'roulette_seat_4',
      'roulette_seat_5',
    ]);
    expect(r3d.getSeatByIndex(5)?.id).toBe('roulette_seat_5');
    expect(r3d.getSeatByIndex(6)).toBeUndefined();

    // Local +Z (seats 0..2) rotated by Math.PI maps to world -Z (North): z <= 4.2 - 0.84 - 0.80 = 2.56
    // Local -Z (seats 3..5) rotated by Math.PI maps to world +Z (South): z >= 4.2 + 0.84 + 0.80 = 5.84
    const maxSafeNorthZ = 4.2 - 0.84 - (0.35 + 0.05 + 0.4);
    const minSafeSouthZ = 4.2 + 0.84 + (0.35 + 0.05 + 0.4);

    for (const seat of seats.slice(0, 3)) {
      expect(seat.standUpPos.y).toBeCloseTo(0, 5);
      expect(seat.standUpPos.z).toBeLessThanOrEqual(maxSafeNorthZ);
      expect(Math.abs(seat.standUpYaw)).toBeCloseTo(Math.PI, 4);
    }
    for (const seat of seats.slice(3, 6)) {
      expect(seat.standUpPos.y).toBeCloseTo(0, 5);
      expect(seat.standUpPos.z).toBeGreaterThanOrEqual(minSafeSouthZ);
      expect(seat.standUpYaw).toBeCloseTo(0, 4);
    }

    // Register direct physical felt betting zones, wheel spin, and clear plaque
    const interactables = new InteractableManager();
    r3d.registerDirectInteractables(interactables);
    const hitZones = table.getObjectByName('roulette_direct_hit_zones');
    expect(hitZones).toBeDefined();
    // 37 straight numbers + 3 dozens + 6 outside + 1 wheel spin + 1 fallback clear = 48
    expect(hitZones!.children.length).toBeGreaterThanOrEqual(47);

    r3d.dispose();
  });

  it('spins wheel and counter-orbiting ball over 5.5s, hides winning pocket until landing, and supports cancelSpinAnimation', () => {
    const { table, wheel } = buildTestRouletteTableMesh();
    const r3d = new RouletteTable3D(table);

    const ball = wheel.getObjectByName('roulette_ball') as THREE.Mesh;
    const indicator = wheel.getObjectByName('roulette_pocket_indicator')!;
    expect(ball).toBeDefined();
    expect(indicator).toBeDefined();
    expect(r3d.isSpinning()).toBe(false);

    const onComplete = vi.fn();
    r3d.startSpinAnimation(17, onComplete);
    expect(r3d.isSpinning()).toBe(true);
    // Winning pocket indicator must NOT spoil the result before the ball lands
    expect(indicator.visible).toBe(false);

    const startWheelY = wheel.rotation.y;

    // Advance partway through the 5.5s spin
    r3d.update(2.0);
    expect(r3d.isSpinning()).toBe(true);
    expect(indicator.visible).toBe(false);
    expect(wheel.rotation.y).toBeGreaterThan(startWheelY + 1);
    expect(onComplete).not.toHaveBeenCalled();

    // Advance past 5.5s completion
    for (let i = 0; i < 40; i++) {
      r3d.update(0.1);
    }
    expect(r3d.isSpinning()).toBe(false);
    expect(indicator.visible).toBe(true);
    expect(onComplete).toHaveBeenCalledTimes(1);

    // Extra updates never re-fire onSpinComplete
    r3d.update(1.0);
    expect(onComplete).toHaveBeenCalledTimes(1);

    // Ball settled at pocket radius ~0.305 (inside colored pocket below printed number)
    const settledRadius = Math.hypot(ball.position.x, ball.position.z);
    expect(settledRadius).toBeCloseTo(0.305, 3);

    // cancelSpinAnimation cleanly aborts without invoking callback
    const cancelledCb = vi.fn();
    r3d.startSpinAnimation(0, cancelledCb);
    expect(r3d.isSpinning()).toBe(true);
    r3d.update(0.5);
    r3d.cancelSpinAnimation();
    expect(r3d.isSpinning()).toBe(false);
    r3d.update(6.0);
    expect(cancelledCb).not.toHaveBeenCalled();

    // dispose removes overlay & ball cleanly
    r3d.dispose();
    expect(wheel.getObjectByName('roulette_ball')).toBeUndefined();
    expect(table.getObjectByName('roulette_table_3d_overlay')).toBeUndefined();
  });

  it('aligns slot 0 ball & pocket indicator with CylinderGeometry top-cap UV mapping for canvas angle 0.5 * slice', () => {
    const { table, wheel } = buildTestRouletteTableMesh();
    const r3d = new RouletteTable3D(table);

    // Spin and settle past 5.5s onto winningNumber = 0 (green slot 0, canvas angle = 0.5 * 2pi/37)
    r3d.startSpinAnimation(0, vi.fn());
    r3d.update(6.0);

    const ball = wheel.getObjectByName('roulette_ball') as THREE.Mesh;
    const indicator = wheel.getObjectByName('roulette_pocket_indicator')!;
    const slice = (Math.PI * 2) / 37;
    const canvasAngle = 0.5 * slice;

    // Inspect an actual CylinderGeometry top-cap vertex at the closest UV to canvasAngle (flipY = true)
    const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.025, 370);
    const posAttr = wheelGeo.getAttribute('position');
    const uvAttr = wheelGeo.getAttribute('uv');
    const targetU = 0.5 + 0.5 * Math.cos(canvasAngle);
    const targetV = 0.5 - 0.5 * Math.sin(canvasAngle);

    let bestDistSq = Infinity;
    let bestAngle = 0;
    for (let i = 0; i < posAttr.count; i++) {
      const y = posAttr.getY(i);
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      if (y <= 0 || Math.hypot(x, z) < 0.45) continue; // outer rim of top cap
      const du = uvAttr.getX(i) - targetU;
      const dv = uvAttr.getY(i) - targetV;
      const distSq = du * du + dv * dv;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestAngle = Math.atan2(z, x);
      }
    }
    wheelGeo.dispose();

    const expectedLocalAngle = Math.PI / 2 + canvasAngle;
    expect(bestAngle).toBeCloseTo(expectedLocalAngle, 2);

    const ballAngle = Math.atan2(ball.position.z, ball.position.x);
    const indicatorAngle = Math.atan2(indicator.position.z, indicator.position.x);
    expect(ballAngle).toBeCloseTo(expectedLocalAngle, 5);
    expect(indicatorAngle).toBeCloseTo(expectedLocalAngle, 5);

    r3d.dispose();
  });

  it('syncs 3D chip stacks onto the betting felt for pending bets and clears them on clear', () => {
    const { table } = buildTestRouletteTableMesh();
    const r3d = new RouletteTable3D(table);

    let state = makeShiftState(1000);
    state = dispatch(state, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'red',
      amountCents: 200,
    });
    state = dispatch(state, {
      type: 'ROULETTE_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      betType: 'straight',
      straightNumber: 17,
      amountCents: 50,
    });

    r3d.syncBets(state, LOCAL_PLAYER_ID);

    const chipsGroup = table.getObjectByName('roulette_felt_chips')!;
    // $2.00 on RED (2x $1 chips) + $0.50 on Straight 17 (1x 50c chip) = 3 chips
    expect(chipsGroup.children).toHaveLength(3);
    for (const chip of chipsGroup.children) {
      expect(chip.position.y).toBeGreaterThan(0.925);
    }

    state = dispatch(state, {
      type: 'ROULETTE_CLEAR_BETS',
      playerId: LOCAL_PLAYER_ID,
    });
    r3d.syncBets(state, LOCAL_PLAYER_ID);
    expect(chipsGroup.children).toHaveLength(0);

    r3d.dispose();
  });

  it('keeps the same chip count per stack after moving chip rendering to casinoChips (regression)', () => {
    const { table } = buildTestRouletteTableMesh();
    const r3d = new RouletteTable3D(table);

    let state = makeShiftState(20000);
    const place = (betType: 'red' | 'black' | 'odd' | 'even', amountCents: number): void => {
      state = dispatch(state, {
        type: 'ROULETTE_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        betType,
        amountCents,
      });
    };
    place('red', 750); // $5 + $1 + $1 + 50c = 4 chips
    place('black', 2650); // $25 + $1 + 50c = 3 chips
    place('odd', 7450); // 2x$25 + 4x$5 + 4x$1 + 50c = 11 -> capped at 10
    place('even', 50); // 1 chip
    place('even', 50); // merged $1.00 -> 1x $1 chip

    r3d.syncBets(state, LOCAL_PLAYER_ID);
    const chipsGroup = table.getObjectByName('roulette_felt_chips')!;
    const perStack = new Map<string, number>();
    for (const chip of chipsGroup.children) {
      const key = `${chip.position.x.toFixed(4)},${chip.position.z.toFixed(4)}`;
      perStack.set(key, (perStack.get(key) ?? 0) + 1);
    }
    expect([...perStack.values()].sort((a, b) => a - b)).toEqual([1, 3, 4, 10]);
    expect(chipsGroup.children).toHaveLength(18);

    r3d.dispose();
  });
});

describe('RouletteView', () => {
  it('renders Cash-only bottom dock, dispatches bets/spin, and blocks closing while spinning', () => {
    const sound = createMockSound();
    const view = new RouletteView(sound);
    const { container, created } = createMockDom();
    const dispatched: Action[] = [];
    const onSpinRequest = vi.fn();
    const onClose = vi.fn();

    view.mount(
      container,
      (action) => dispatched.push(action),
      onSpinRequest,
      onClose,
    );

    const findButton = (label: string) =>
      created.find((el) => el.tagName === 'BUTTON' && el.textContent === label);

    let state = makeShiftState(1000);
    view.render(state, LOCAL_PLAYER_ID, false);

    // Cash-only rule: zero mentions of "ticket"
    const allText = created.map((el) => el.textContent).join(' ');
    expect(allText.toLowerCase()).not.toContain('ticket');

    const spinBtn = findButton('SPIN')!;
    const clearBtn = findButton('Clear')!;
    const standUpBtn = findButton('Stand Up (Esc)')!;
    const redBtn = findButton('RED')!;
    const chip2Btn = findButton('$2.00')!;
    const betStraightBtn = findButton('Bet Straight')!;
    const straightSelect = created.find((el) => el.tagName === 'SELECT')!;

    expect(spinBtn.disabled).toBe(true);
    expect(clearBtn.disabled).toBe(true);
    expect(standUpBtn.disabled).toBe(false);
    expect(view.canClose(false)).toBe(true);
    expect(view.canClose(true)).toBe(false);

    // Select $5.00 chip when cash is only $1.00 -> bet buttons immediately disable, then re-enable on $0.50
    const chip5Btn = findButton('$5.00')!;
    const chip50cBtn = findButton('$0.50')!;
    view.render(makeShiftState(100), LOCAL_PLAYER_ID, false);
    chip5Btn.listeners.click[0]();
    expect(redBtn.disabled).toBe(true);
    expect(betStraightBtn.disabled).toBe(true);
    chip50cBtn.listeners.click[0]();
    expect(redBtn.disabled).toBe(false);
    expect(betStraightBtn.disabled).toBe(false);

    // Restore $10.00 state and select $2.00 chip & place RED bet + Straight 7 bet
    view.render(state, LOCAL_PLAYER_ID, false);
    chip2Btn.listeners.click[0]();
    redBtn.listeners.click[0]();
    straightSelect.value = '7';
    betStraightBtn.listeners.click[0]();

    expect(dispatched).toEqual([
      {
        type: 'ROULETTE_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        betType: 'red',
        amountCents: 200,
      },
      {
        type: 'ROULETTE_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        betType: 'straight',
        straightNumber: 7,
        amountCents: 200,
      },
    ]);

    // Apply bet to state and re-render -> SPIN enabled
    state = dispatch(state, dispatched[0]);
    view.render(state, LOCAL_PLAYER_ID, false);
    expect(spinBtn.disabled).toBe(false);
    expect(clearBtn.disabled).toBe(false);

    spinBtn.listeners.click[0]();
    expect(onSpinRequest).toHaveBeenCalledTimes(1);

    // Simulate spin in progress (spinning = true) -> Stand Up & SPIN disabled
    // rng returning 1/37 -> number 1 (RED) wins $4.00
    state = dispatch(state, { type: 'ROULETTE_SPIN', playerId: LOCAL_PLAYER_ID }, () => 1 / 37);
    view.render(state, LOCAL_PLAYER_ID, true);

    expect(standUpBtn.disabled).toBe(true);
    expect(spinBtn.disabled).toBe(true);
    standUpBtn.listeners.click[0]();
    expect(onClose).not.toHaveBeenCalled();
    expect(sound.playWin).not.toHaveBeenCalled();

    // Spin settles (spinning = false) -> reveals RED 1 + WIN +$4.00 and plays win SFX once
    view.render(state, LOCAL_PLAYER_ID, false);
    view.render(state, LOCAL_PLAYER_ID, false);

    expect(sound.playWin).toHaveBeenCalledTimes(1);
    const numberBadge = created.find((el) =>
      el.className.includes('roulette-number-badge'),
    )!;
    expect(numberBadge.textContent).toBe('1 RED');
    expect(numberBadge.className).toContain('roulette-number-badge--red');

    const outcome = created.find((el) =>
      el.className.includes('casino-dock-outcome'),
    )!;
    expect(outcome.textContent).toBe('WIN +$4.00');

    expect(standUpBtn.disabled).toBe(false);
    standUpBtn.listeners.click[0]();
    expect(onClose).toHaveBeenCalledTimes(1);

    view.unmount();
  });
});

/** A shift with $10.00 and High Roller running. */
function highRollerShift(): GameState {
  const state = makeShiftState(1000);
  state.players[LOCAL_PLAYER_ID].barBuffs.highRollerBetsLeft = 5;
  return state;
}

it('the roulette dock hides the payout and the High Roller bonus until the wheel stops', () => {
  const { container, created } = createMockDom();
  const view = new RouletteView(createMockSound());
  const shown = (text: string) => created.some((el) => el.textContent === text);
  view.mount(container, vi.fn(), vi.fn(), vi.fn());
  let state = dispatch(highRollerShift(), {
    type: 'ROULETTE_PLACE_BET', playerId: LOCAL_PLAYER_ID, betType: 'red', amountCents: 200,
  });
  view.render(state, LOCAL_PLAYER_ID, false);
  state = dispatch(state, { type: 'ROULETTE_SPIN', playerId: LOCAL_PLAYER_ID }, () => 1 / 37);
  view.render(state, LOCAL_PLAYER_ID, true);
  expect(shown('$8.00')).toBe(true);
  view.render(state, LOCAL_PLAYER_ID, false);
  expect(shown('$8.00')).toBe(false);
  expect(shown('$12.20')).toBe(true);
  view.unmount();

  // Sitting down while the wheel is already spinning gives nothing away either.
  view.mount(container, vi.fn(), vi.fn(), vi.fn());
  view.render(state, LOCAL_PLAYER_ID, true);
  expect(shown('$8.00')).toBe(true);
  view.unmount();
});

it('the slots cabinet and the HUD hide the High Roller bonus until the reels stop', () => {
  const { container, created } = createMockDom();
  const view = new SlotsView(createMockSound());
  const shown = (text: string) => created.some((el) => el.textContent === text);
  view.mount(container, vi.fn(), vi.fn());
  let state = highRollerShift();
  view.render(state, LOCAL_PLAYER_ID);
  state = dispatch(state, { type: 'SLOTS_SPIN', playerId: LOCAL_PLAYER_ID, amountCents: 100 }, () => 0.5);
  // A $3.00 return on $1.00, and 20 cents on top.
  expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(1220);
  view.render(state, LOCAL_PLAYER_ID);
  expect(view.isSpinning()).toBe(true);
  expect(shown('$9.00')).toBe(true);
  expect(view.getDisplayedCashCents(state, LOCAL_PLAYER_ID)).toBe(900);
  view.update(1.2);
  expect(shown('$12.20')).toBe(true);
  expect(view.getDisplayedCashCents(state, LOCAL_PLAYER_ID)).toBe(1220);
  view.unmount();
});

it('a power cut mid-spin: the money is settled, and the closed view plays, sounds and pays nothing more (V4F)', () => {
  const { container } = createMockDom();
  const sound = createMockSound();
  const view = new SlotsView(sound);
  let state = highRollerShift();
  const onDispatch = vi.fn((action: Action) => { state = dispatch(state, action, () => 0.5); });
  view.mount(container, onDispatch, vi.fn());
  view.render(state, LOCAL_PLAYER_ID);
  onDispatch({ type: 'SLOTS_SPIN', playerId: LOCAL_PLAYER_ID, amountCents: 100 });
  view.render(state, LOCAL_PLAYER_ID);
  expect(view.isSpinning()).toBe(true);
  vi.mocked(sound.playWin).mockClear();
  view.unmount(); // what the cut does, even mid-spin
  view.update(5);
  expect(view.isSpinning()).toBe(false);
  expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(1220);
  expect(sound.playWin).not.toHaveBeenCalled();
  // Space takes no coin any more.
  (view as unknown as { triggerSpin(): void }).triggerSpin();
  expect(sound.playCoinInsert).not.toHaveBeenCalled();
  expect(onDispatch).toHaveBeenCalledTimes(1);
});

describe('SlotsView', () => {
  it('manages getDisplayCanvas lifecycle, enforces Cash-only text, animates staggered reels, and blocks Esc mid-spin', () => {
    const sound = createMockSound();
    const view = new SlotsView(sound);
    const { container, created } = createMockDom();
    const dispatched: Action[] = [];
    const onClose = vi.fn();

    expect(view.getDisplayCanvas()).toBeNull();
    expect(view.isSpinning()).toBe(false);
    expect(view.canClose()).toBe(true);

    view.mount(
      container,
      (action) => dispatched.push(action),
      onClose,
    );

    const canvas = view.getDisplayCanvas();
    expect(canvas).not.toBeNull();
    expect(canvas!.width).toBe(560);
    expect(canvas!.height).toBe(360);

    // Cash-only rule: zero mentions of "ticket" across all rendered UI text
    const allText = created.map((el) => el.textContent).join(' ');
    expect(allText.toLowerCase()).not.toContain('ticket');

    const findButton = (label: string) =>
      created.find((el) => el.tagName === 'BUTTON' && el.textContent === label);

    let state = makeShiftState(1000);
    view.render(state, LOCAL_PLAYER_ID);

    // Select $1.00 bet and click PULL LEVER (Space)
    const bet1Btn = findButton('$1.00')!;
    const pullBtn = findButton('PULL LEVER (Space)')!;
    const leaveBtn = findButton('[ESC] LEAVE')!;

    bet1Btn.listeners.click[0]();
    pullBtn.listeners.click[0]();

    expect(dispatched).toEqual([
      { type: 'SLOTS_SPIN', playerId: LOCAL_PLAYER_ID, amountCents: 100 },
    ]);

    // Force a deterministic triple-seven win via state update (slotsSpins increments 0 -> 1)
    const winReels: [SlotSymbol, SlotSymbol, SlotSymbol] = [
      'seven',
      'seven',
      'seven',
    ];
    state = {
      ...state,
      players: {
        ...state.players,
        [LOCAL_PLAYER_ID]: {
          ...state.players[LOCAL_PLAYER_ID],
          cashCents: 2400,
          lastSlotsResult: {
            reels: winReels,
            betCents: 100,
            payoutCents: 1500,
            label: 'TRIPLE SEVENS! 15x',
          },
          shiftStats: {
            ...state.players[LOCAL_PLAYER_ID].shiftStats,
            slotsSpins: 1,
          },
        },
      },
    };

    view.render(state, LOCAL_PLAYER_ID);
    expect(view.isSpinning()).toBe(true);
    expect(view.canClose()).toBe(false);
    expect(leaveBtn.disabled).toBe(true);
    // Mid-spin displayed cash hides the 1500c payout so HUD matches SlotsView
    expect(view.getDisplayedCashCents(state, LOCAL_PLAYER_ID)).toBe(900);

    // Escape is blocked mid-spin
    view.handleEscape();
    expect(onClose).not.toHaveBeenCalled();

    // Partway through spin (~0.6s): still spinning, no win SFX yet
    view.update(0.6);
    expect(view.isSpinning()).toBe(true);
    expect(view.getDisplayedCashCents(state, LOCAL_PLAYER_ID)).toBe(900);
    expect(sound.playWin).not.toHaveBeenCalled();

    // Finish staggered 1.12s spin -> stops spinning, fires playWin once, unlocks Escape
    view.update(0.6);
    expect(view.isSpinning()).toBe(false);
    expect(view.getDisplayedCashCents(state, LOCAL_PLAYER_ID)).toBe(2400);
    expect(view.canClose()).toBe(true);
    expect(leaveBtn.disabled).toBe(false);
    expect(sound.playWin).toHaveBeenCalledTimes(1);
    expect(sound.playLose).not.toHaveBeenCalled();

    view.handleEscape();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Trigger a losing spin (slotsSpins increments 1 -> 2) and verify playLose fires once
    state = {
      ...state,
      players: {
        ...state.players,
        [LOCAL_PLAYER_ID]: {
          ...state.players[LOCAL_PLAYER_ID],
          cashCents: 2300,
          lastSlotsResult: {
            reels: ['cherry', 'lemon', 'bell'],
            betCents: 100,
            payoutCents: 0,
            label: 'No Match',
          },
          shiftStats: {
            ...state.players[LOCAL_PLAYER_ID].shiftStats,
            slotsSpins: 2,
          },
        },
      },
    };
    view.render(state, LOCAL_PLAYER_ID);
    expect(view.isSpinning()).toBe(true);
    view.update(1.2);
    expect(view.isSpinning()).toBe(false);
    expect(sound.playLose).toHaveBeenCalledTimes(1);

    // Unmount clears display canvas reference
    view.unmount();
    expect(view.getDisplayCanvas()).toBeNull();
  });

  it('ignores repeated Space keydown events while still spinning on fresh Space presses', () => {
    const sound = createMockSound();
    const view = new SlotsView(sound);
    const { container } = createMockDom();
    const dispatched: Action[] = [];
    const listeners: Array<(e: KeyboardEvent) => void> = [];

    const origWindow = globalThis.window;
    vi.stubGlobal('window', {
      addEventListener: (type: string, cb: (e: KeyboardEvent) => void) => {
        if (type === 'keydown') listeners.push(cb);
      },
      removeEventListener: (type: string, cb: (e: KeyboardEvent) => void) => {
        if (type === 'keydown') {
          const idx = listeners.indexOf(cb);
          if (idx >= 0) listeners.splice(idx, 1);
        }
      },
    });

    try {
      view.mount(
        container,
        (action) => dispatched.push(action),
        vi.fn(),
      );
      view.render(makeShiftState(1000), LOCAL_PLAYER_ID);

      // Key-repeat Space must be ignored
      const repeatPrevent = vi.fn();
      for (const cb of [...listeners]) {
        cb({
          code: 'Space',
          repeat: true,
          preventDefault: repeatPrevent,
        } as unknown as KeyboardEvent);
      }
      expect(dispatched).toHaveLength(0);
      expect(repeatPrevent).not.toHaveBeenCalled();

      // Fresh Space press dispatches SLOTS_SPIN
      const freshPrevent = vi.fn();
      for (const cb of [...listeners]) {
        cb({
          code: 'Space',
          repeat: false,
          preventDefault: freshPrevent,
        } as unknown as KeyboardEvent);
      }
      expect(dispatched).toEqual([
        { type: 'SLOTS_SPIN', playerId: LOCAL_PLAYER_ID, amountCents: 50 },
      ]);
      expect(freshPrevent).toHaveBeenCalledTimes(1);

      view.unmount();
      expect(listeners).toHaveLength(0);
    } finally {
      vi.stubGlobal('window', origWindow);
    }
  });
});
