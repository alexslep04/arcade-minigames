import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { refuseInTheDark } from '../../src/main';
import { JOB_REWARD_CENTS, LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState, JobType } from '../../src/sim/types';
import { soldOutMachines } from '../../src/sim/vending';
import { AssetRegistry, updateCabinetScreens } from '../../src/world/assets';
import { createCabinetStatusSelector } from '../../src/world/cabinetStatus';
import { darkMachinePrompt, type InteractableId } from '../../src/world/interactables';
import { NpcManager } from '../../src/world/npcs';
import type { ArcadeWorld } from '../../src/world/scene';
import { tvFeed } from '../../src/world/tvContent';
import { workerJobOptions } from '../../src/world/workerBrain';
import { withTool } from '../sim/testHelpers';
import { buildWorld } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

const BROKEN = 5;

/** A shift with only these jobs and cabinet 5 broken. */
function shift(specs: Array<[JobType, number]> = []): GameState {
  const state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  return {
    ...state,
    jobs: {
      ...state.jobs,
      list: specs.map(([type, target], i) => ({ id: `job_${i}`, type, target, status: 'open' as const, progress: 0 })),
    },
    cabinets: { ...state.cabinets, broken: state.cabinets.broken.map((_, i) => i === BROKEN) },
  };
}
const act = (state: GameState, action: Action) => dispatch(state, action, () => 0.5);
const powerCut = (state: GameState) => act(withTool(state, P, 'wireClippers'), { type: 'POWER_CUT', playerId: P });
const powerBack = (state: GameState) => act(state, { type: 'POWER_RESTORED' });

describe('the machines in an outage (V4F)', () => {
  type Screen = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  let mock: ReturnType<typeof createMock2dDocument>;
  let world: ArcadeWorld;
  let scene: THREE.Scene;
  let screens: Screen[];
  let clawMachines: THREE.Object3D[];
  /** What each claw sign says; the spies forget their calls between tests. */
  const signText = new Map<THREE.Object3D, string>();
  const select = createCabinetStatusSelector();

  beforeAll(async () => {
    mock = createMock2dDocument();
    const built = await buildWorld();
    ({ world, scene } = built);
    clawMachines = [0, 1, 2].map((i) => built.registered(`claw_machine_${i}`)!);
    for (const claw of clawMachines) {
      claw.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || obj.name !== 'status_sign') return;
        signText.set(obj, contextOf((obj.material as THREE.MeshBasicMaterial).map!).fillText.mock.calls[0][0]);
      });
    }
    screens = Array.from({ length: 48 }, (_, slot) => {
      let screen: THREE.Object3D | null = null;
      built.registered(`cabinet_${slot}`)!.traverse((obj) => { if (!screen && obj.userData.isLiveScreen) screen = obj; });
      return screen! as Screen;
    });
  });
  afterAll(() => {
    mock.restore();
    vi.unstubAllGlobals();
  });

  /** What a frame of play shows for `state`. */
  const show = (state: GameState): void => {
    const status = select(state);
    world.setPowerOut(state.power.outage);
    world.setCabinetStatus(status.cabinets);
    world.setClawStatus(status.jammedClaws, status.clawJobTargets, status.clawsOut);
  };
  const cards = () => screens.flatMap(({ material, userData }, slot) => (material.map === userData.attractTexture ? [] : [slot]));
  const contextOf = (texture: THREE.Texture) =>
    (texture.image as HTMLCanvasElement).getContext('2d') as unknown as Mock2dContext;
  /** The visible signs and wrenches on each claw. */
  const claws = () => clawMachines.map((claw) => {
    const found: string[] = [];
    claw.traverse((obj) => {
      if (!obj.visible || !(obj instanceof THREE.Mesh)) return;
      if (obj.name === 'status_wrench') found.push('wrench');
      if (obj.name === 'status_sign') found.push(signText.get(obj)!);
    });
    return found;
  });

  it('every cabinet screen shows the OUT OF ORDER card in an outage and its own screen after', () => {
    const lit = shift();
    show(lit);
    expect(cards()).toEqual([BROKEN]);
    const card = screens[BROKEN].material.map!;
    const compiled = screens.map(({ material }) => material.version);

    let state = powerCut(lit);
    show(state);
    expect(screens.every(({ material }) => material.map === card)).toBe(true);
    const redraws = () => screens.map(({ userData }) => (userData.attractTexture as THREE.Texture).version);
    const still = redraws();
    for (let i = 0; i < 60; i++) updateCabinetScreens(1 / 30);
    expect(redraws()).toEqual(still);

    // Another one breaks in the dark; both stay on the card once the power is back.
    state = { ...state, cabinets: { ...state.cabinets, broken: state.cabinets.broken.map((b, i) => b || i === 9) } };
    show(state);
    expect(cards()).toHaveLength(48);
    show(powerBack(state));
    expect(cards()).toEqual([BROKEN, 9]);
    const before = redraws();
    for (let i = 0; i < 60; i++) updateCabinetScreens(1 / 30);
    redraws().forEach((version, slot) => {
      if (slot === BROKEN || slot === 9) expect(version).toBe(before[slot]);
      else expect(version, `cabinet ${slot}`).toBeGreaterThan(before[slot]);
    });
    // Swapping one picture for another recompiles no screen.
    expect(screens.map(({ material }) => material.version)).toEqual(compiled);
  });

  it('NPC players leave the cabinets in an outage', async () => {
    const lit = shift();
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), world.getNavigationGraph(),
      world.getCabinetAnchors(), null, () => 0.5);
    manager.setBlockedSlots(select(lit).blockedSlots);
    const [player, walker] = manager.getAgents();
    Object.assign(player, { activity: 'playing_machine', targetSlotId: 'cabinet_0', targetMachineId: 'snake', stateTimer: 9 });
    Object.assign(walker, { activity: 'roaming', targetSlotId: 'cabinet_7', targetMachineId: 'snake' });

    const { blockedSlots } = select(powerCut(lit));
    expect(blockedSlots.size).toBe(48);
    manager.setBlockedSlots(blockedSlots);
    expect(manager.getOccupiedMachines().size).toBe(0);
    for (let i = 0; i < 600; i++) {
      expect(manager.update(0.1, null)).toEqual([]);
      expect(manager.getAgents().every(({ targetSlotId }) => targetSlotId === null)).toBe(true);
    }
    manager.dispose();
  });

  it("claws show OUT OF ORDER, the JAMMED sign hides, and an unjam job's wrench stays", () => {
    const jammed = shift([['unjam_claw', 1]]);
    show(jammed);
    expect(claws()).toEqual([[], ['JAMMED', 'wrench'], []]);
    const cut = powerCut(jammed);
    show(cut);
    expect(claws()).toEqual([['OUT OF ORDER'], ['wrench', 'OUT OF ORDER'], ['OUT OF ORDER']]);
    // On backup power, so it can be read in the dark.
    const signs: THREE.Mesh[] = [];
    clawMachines[0].traverse((obj) => { if (obj.name === 'status_sign' && obj.visible) signs.push(obj as THREE.Mesh); });
    expect(signs).toHaveLength(1);
    expect((signs[0].material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xffffff);
    expect((signs[0].geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 1.1, height: 0.24 });

    show(powerBack(cut));
    expect(claws()).toEqual([[], ['JAMMED', 'wrench'], []]);
    // Unjammed in the dark: no sign comes back.
    show(cut);
    show(powerBack({ ...cut, jobs: { ...cut.jobs, list: [] } }));
    expect(claws()).toEqual([[], [], []]);
  });

  it('a SOLD OUT card stays readable in the dark, and goes when its machine is restocked there', () => {
    const cardsShown = (): THREE.Mesh[] => {
      const found: THREE.Mesh[] = [];
      scene.traverse((obj) => { if (obj.name === 'vending_sold_out' && obj.visible) found.push(obj as THREE.Mesh); });
      return found;
    };
    const lit = shift([['restock_vending', 2], ['clean_spill', 0]]);
    world.setVendingSoldOut(soldOutMachines(lit));
    const cut = powerCut(lit);
    show(cut);
    world.setVendingSoldOut(soldOutMachines(cut));
    const [card, ...others] = cardsShown();
    expect(others).toEqual([]);
    expect(card.parent!.name).toBe('vending_2');
    expect((card.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xffffff);

    const free = act(cut, { type: 'RETURN_TOOL', playerId: P, tool: 'wireClippers' });
    const crate = act(free, { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' });
    const restocked = act(crate, { type: 'JOB_DELIVER_ITEM', playerId: P, jobId: 'job_0' });
    world.setVendingSoldOut(soldOutMachines(restocked));
    expect(cardsShown()).toEqual([]);
    show(powerBack(restocked));
    expect(cardsShown()).toEqual([]);
    expect((card.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xffffff);
  });

  it('the dark card and sign are drawn once', () => {
    const state = powerCut(shift());
    show(state);
    const card = screens[0].material.map!;
    const feed = () => tvFeed(state, P, { pursued: false, escorted: false, alarm: false, outage: true, elapsedSeconds: 0 });
    world.setTvFeed(feed());
    const canvases = new Set<Mock2dContext>();
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !/^(status_sign|tv_screen)$/.test(obj.name)) return;
      canvases.add(contextOf((obj.material as THREE.MeshBasicMaterial).map!));
    });
    canvases.add(contextOf(card));
    // JAMMED, OUT OF ORDER, the cabinets' card and the 12 TVs.
    expect(canvases.size).toBe(15);
    const draws = () => [...canvases].map(({ fillRect, fillText }) => fillRect.mock.calls.length + fillText.mock.calls.length);
    const once = draws();
    const { version } = card;
    for (let i = 0; i < 60; i++) {
      show({ ...state, timeRemainingSeconds: state.timeRemainingSeconds - i });
      world.setTvFeed(feed());
    }
    expect(draws()).toEqual(once);
    expect(card.version).toBe(version);
    show(powerBack(state));
  });
});

describe('E on a dark machine (V4F)', () => {
  const press = (state: GameState, hitId: InteractableId) => {
    const toast = vi.fn();
    const playWrong = vi.fn();
    const refused = refuseInTheDark(state, hitId, { toast, sound: { playWrong } });
    return { refused, toasts: toast.mock.calls.map(([text]) => text), buzzes: playWrong.mock.calls.length };
  };

  it("claws, slots, the kiosk, the wheel and the Fizz-O-Matics answer The power's out., even to the penniless", () => {
    const lit = shift();
    const dark = powerCut({ ...lit, tickets: 0, players: { ...lit.players, [P]: { ...lit.players[P], cashCents: 0 } } });
    for (const hitId of ['claw_machine_0', 'slots_7', 'scratch_kiosk', 'money_wheel', 'vending_5'] as const) {
      expect(press(dark, hitId), hitId).toEqual({ refused: true, toasts: ["The power's out."], buzzes: 1 });
      expect(press(lit, hitId), hitId).toEqual({ refused: false, toasts: [], buzzes: 0 });
      expect(press(powerBack(dark), hitId).refused, hitId).toBe(false);
    }
  });

  it('refuses exactly where the prompt says the machine is out', () => {
    const dark = powerCut(shift([['unjam_claw', 1], ['restock_vending', 2]]));
    for (const hitId of ['claw_machine_0', 'claw_machine_1', 'vending_2', 'cabinet_3', 'plinko_0', 'blackjack_seat_0',
      'bartender', 'restroom_door', 'job_board'] as const) {
      expect(press(dark, hitId).refused, hitId).toBe(darkMachinePrompt(dark, P, hitId) !== null);
    }
    // A jammed claw still opens its panel, and a cabinet its own.
    expect(press(dark, 'claw_machine_1').refused).toBe(false);
    expect(press(dark, 'cabinet_3').refused).toBe(false);
  });
});

describe('repairs in the dark (V4F)', () => {
  it('a worker mends a breakdown, and the player does a repair job, as with the power on', () => {
    const random = powerCut(shift());
    // The outage is no breakdown: nobody is sent to the 47 others.
    expect(workerJobOptions(random).brokenSlots).toEqual([BROKEN]);
    const mended = act(random, { type: 'WORKER_REPAIR_CABINET', slotIndex: BROKEN });
    expect(mended.cabinets.broken[BROKEN]).toBe(false);

    const job = powerCut(shift([['repair', BROKEN], ['clean_spill', 0]]));
    const free = act(job, { type: 'RETURN_TOOL', playerId: P, tool: 'wireClippers' });
    const ready = act(free, { type: 'TAKE_TOOL', playerId: P, tool: 'toolkit' });
    const done = act(ready, { type: 'JOB_COMPLETE', playerId: P, jobId: 'job_0' });
    expect(done.players[P].cashCents).toBe(ready.players[P].cashCents + JOB_REWARD_CENTS.repair);
    expect(done.cabinets.broken[BROKEN]).toBe(false);
    const select = createCabinetStatusSelector();
    for (const state of [mended, done]) {
      expect(select(state).cabinets.outOfOrder[BROKEN]).toBe(true);
      expect(select(powerBack(state)).cabinets.outOfOrder[BROKEN]).toBe(false);
    }
  });
});
