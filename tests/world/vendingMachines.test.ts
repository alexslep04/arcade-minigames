import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buySoda, jukeboxTuneVolume } from '../../src/main';
import { LOCAL_PLAYER_ID as P, SODAS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { withCash } from '../sim/testHelpers';
import { SODA_IDS } from '../../src/sim/vending';
import type { Action, GameState } from '../../src/sim/types';
import { sodaSaleToast } from '../../src/stealthFlow';
import type { AssetRegistry } from '../../src/world/assets';
import { InteractableManager } from '../../src/world/interactables';
import { JUKEBOX_SPOT, VENDING_MACHINES } from '../../src/world/jobSpots';
import { JUKEBOX_SPOTS, type JukeboxId } from '../../src/world/jukeboxes';
import { ArcadeWorld, disposeObjectTree } from '../../src/world/scene';
import { buildVendingMachines, isVendingId, parseVendingId } from '../../src/world/vendingMachines';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';
import { expectNavEdgesWalkable, walkGap } from './walkClearance';

const PLAYER_RADIUS = 0.35;

async function withMock(run: () => Promise<void>): Promise<void> {
  const mock = createMock2dDocument();
  try {
    await run();
  } finally {
    mock.restore();
  }
}

/** The six machines alone, on a plain cabinet model. */
async function buildStandalone() {
  const scene = new THREE.Scene();
  const interactables = new InteractableManager();
  const addStaticBox = vi.fn();
  const assets = { instantiate: vi.fn(async () => new THREE.Group()) };
  const machines = await buildVendingMachines(
    scene, { addStaticBox } as never, interactables, assets as unknown as AssetRegistry);
  const cards: THREE.Mesh[] = [];
  scene.traverse((o) => { if (o.name === 'vending_sold_out') cards.push(o as THREE.Mesh); });
  return { scene, machines, cards };
}

const shift = (): GameState => {
  const state = dispatch(withCash(createInitialState(() => 0.5), 1000), { type: 'START_SHIFT', playerId: P });
  return { ...state, jobs: { ...state.jobs, list: [] } };
};

describe('the Fizz-O-Matics (V4B)', () => {
  it('parses vending ids', () => {
    expect(VENDING_MACHINES.map(({ id }) => parseVendingId(id))).toEqual([0, 1, 2, 3, 4, 5]);
    for (const id of ['vending_6', 'vending_', 'vending_01', 'xvending_0', 'cabinet_1']) {
      expect(parseVendingId(id), id).toBeNull();
      expect(isVendingId(id), id).toBe(false);
    }
    expect(isVendingId('vending_3')).toBe(true);
  });

  it('six machines stand where the decor stood, solid and registered as vending_0..5', () => withMock(async () => {
    const { registered, staticBoxes, interactables } = await buildArcade();
    const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
    const old = [[-30.2, -18.2], [-30.2, -16.6], [-30.2, -3.6], [-30.2, -2.0], [12.1, 16.0], [12.1, 17.8]];
    old.forEach(([x, z], i) => {
      const machine = registered(`vending_${i}`)!;
      expect(machine.position.toArray()).toEqual([x, 0, z]);
      expect(machine.rotation.y).toBeCloseTo(x < 0 ? Math.PI / 2 : -Math.PI / 2);
      expect(occluders.has(machine)).toBe(true);
      expect(staticBoxes.filter((b) => b.x === x && b.z === z)).toEqual([{ x, y: 1, z, hx: 0.46, hy: 1, hz: 0.5 }]);
    });
  }));

  it('the world passes the sold out machines and the broken jukebox on to its props', () => withMock(async () => {
    const { scene, populated } = await buildArcade();
    const world = Object.assign(Object.create(ArcadeWorld.prototype), populated) as ArcadeWorld;
    world.setVendingSoldOut([false, false, false, false, true, false]);
    world.setJukeboxBroken(true);
    const cards: THREE.Object3D[] = [];
    scene.traverse((o) => { if (o.name === 'vending_sold_out' && o.visible) cards.push(o.parent!); });
    expect(cards.map((machine) => machine.name)).toEqual(['vending_4']);
    expect(scene.getObjectByName('jukebox_out_of_order')!.visible).toBe(true);
  }));

  it('a SOLD OUT machine shows the card and says so; the card is drawn once', () => withMock(async () => {
    const { scene, machines, cards } = await buildStandalone();
    const shown = () => cards.map((card) => card.visible);
    expect(shown()).toEqual([false, false, false, false, false, false]);
    expect(cards[1].position.toArray()).toEqual([-0.08, 1.24, 0.39]);
    const { width, height } = (cards[0].geometry as THREE.PlaneGeometry).parameters;
    expect([width, height]).toEqual([0.62, 0.4]);

    const texture = (cards[0].material as THREE.MeshBasicMaterial).map as THREE.CanvasTexture;
    expect(new Set(cards.map((c) => (c.material as THREE.MeshBasicMaterial).map))).toEqual(new Set([texture]));
    const ctx = texture.image.getContext('2d') as unknown as Mock2dContext;
    expect(ctx.fillText.mock.calls.map(([text]) => text)).toEqual(['SOLD OUT']);
    for (let i = 0; i < 3; i++) machines.setSoldOut([false, true, false, false, false, false]);
    expect(shown()).toEqual([false, true, false, false, false, false]);
    machines.setSoldOut([true, false, false, false, false, false]);
    expect(shown()).toEqual([true, false, false, false, false, false]);
    expect(ctx.fillText).toHaveBeenCalledTimes(1);

    const freed = vi.spyOn(texture, 'dispose');
    machines.dispose();
    machines.dispose();
    disposeObjectTree(scene);
    expect(freed).toHaveBeenCalledTimes(1);
  }));

  it('setSoldOut touches only the machines whose flag changed', () => withMock(async () => {
    const { machines, cards } = await buildStandalone();
    machines.setSoldOut([false, true, false, false, false, false]);
    // A write would undo these.
    cards[1].visible = false;
    cards[2].visible = true;
    machines.setSoldOut([false, true, false, false, false, true]);
    expect(cards.map((c) => c.visible)).toEqual([false, false, true, false, false, true]);
  }));

  it('E buys a soda and toasts what it does', () => {
    let state = shift();
    const applied: Action[] = [];
    const toast = vi.fn();
    const sound = { playCoinInsert: vi.fn(), playWrong: vi.fn() };
    const deps = {
      getState: () => state,
      applyAction: (action: Action) => {
        applied.push(action);
        return (state = dispatch(state, action, () => 2.5 / 6));
      },
      toast,
      sound,
    };
    const cash = state.players[P].cashCents;
    buySoda(3, deps);
    expect(applied).toEqual([{ type: 'VEND_BUY', playerId: P, machine: 3 }]);
    expect(state.players[P].cashCents).toBe(cash - 50);
    expect(toast.mock.calls.map(([text]) => text)).toEqual(
      ['Fizz-O-Matic: Glow Grape! Hidden finds glint from 10 m for 60 s.']);
    expect(sound.playCoinInsert).toHaveBeenCalledTimes(1);
    expect(sound.playWrong).not.toHaveBeenCalled();

    // Refused, with a soda still active: only the buzzer.
    state = { ...state, jobs: { ...state.jobs, list: [
      { id: 'job_0', type: 'restock_vending', target: 3, status: 'open', progress: 0 },
    ] } };
    buySoda(3, deps);
    expect(state.players[P].cashCents).toBe(cash - 50);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(sound.playCoinInsert).toHaveBeenCalledTimes(1);
    expect(sound.playWrong).toHaveBeenCalledTimes(1);
  });

  it('the sale toast gives 60 s for every soda but Lucky Lime', () => {
    for (const soda of SODA_IDS) {
      expect(sodaSaleToast(soda)).toBe(soda === 'lucky_lime'
        ? 'Fizz-O-Matic: Lucky Lime! Your next arcade play pays +10% tickets.'
        : `Fizz-O-Matic: ${SODAS[soda].name}! ${SODAS[soda].effect} for 60 s.`);
    }
  });

  it('every nav edge stays walkable; each vending stand point is clear and aimable', () => withMock(async () => {
    const arcade = await buildArcade();
    expectNavEdgesWalkable(arcade);
    const { staticBoxes, interactables } = arcade;
    const solids = staticBoxes.filter((b: StaticBox) => b.y + b.hy > 0 && b.y - b.hy < 1.8);
    for (const { id, x, z, stand } of VENDING_MACHINES) {
      expect(walkGap(stand, stand, solids), id).toBeGreaterThanOrEqual(PLAYER_RADIUS);
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(stand.x, 1.65, stand.z);
      camera.lookAt(x, 1.24, z);
      camera.updateMatrixWorld(true);
      expect(interactables.update(camera, shift(), P), id)
        .toEqual({ id, prompt: '[E] Fizz-O-Matic — $0.50', actionable: true });
    }
  }));
});

describe('when the jukebox plays (V4B)', () => {
  it('is silent when broken, paused, on the title and on the shift report', () => {
    /** So far from the Token Tap's, with the others farther. */
    const away = (distanceM: number) => ({ x: JUKEBOX_SPOT.x, z: JUKEBOX_SPOT.z + distanceM });
    const none = new Set<JukeboxId>();
    for (const mode of ['walking', 'bar', 'slots'] as const) expect(jukeboxTuneVolume(mode, away(11), none)).toBe(0.5);
    for (const mode of ['pause', 'title', 'report'] as const) expect(jukeboxTuneVolume(mode, away(1), none)).toBe(0);
    // Right before it, and out of the West wing one's hearing.
    const alone = { x: JUKEBOX_SPOT.x + 0.9, z: JUKEBOX_SPOT.z + 1.75 };
    expect(jukeboxTuneVolume('walking', alone, none)).toBe(1);
    expect(jukeboxTuneVolume('walking', alone, new Set<JukeboxId>(['jukebox']))).toBe(0);
    expect(jukeboxTuneVolume('walking', away(1), none, true)).toBe(0); // the power is out
    expect(jukeboxTuneVolume('walking', away(1), none, false)).toBe(1);
  });

  it('every jukebox follows the same rules, and only the Token Tap\'s goes quiet when it breaks (V6)', () => {
    const broken = new Set<JukeboxId>(['jukebox']);
    for (const spot of JUKEBOX_SPOTS) {
      for (const mode of ['walking', 'bar', 'slots'] as const) expect(jukeboxTuneVolume(mode, spot, new Set()), spot.id).toBe(1);
      for (const mode of ['pause', 'title', 'report', 'ending'] as const) expect(jukeboxTuneVolume(mode, spot, new Set()), spot.id).toBe(0);
      expect(jukeboxTuneVolume('walking', spot, new Set(), true), spot.id).toBe(0);
      // At the broken one only the West wing's is heard, faintly from 18.1 m.
      expect(jukeboxTuneVolume('walking', spot, broken), spot.id).toBeCloseTo(spot.id === 'jukebox' ? 0.104 : 1, 3);
    }
  });
});

it('the tune fades along the East stairs and never comes through the slab', () => {
  const hear = (x: number, floor: 0 | -1 = 0) => jukeboxTuneVolume('walking', { x, z: -2, floor }, new Set());
  expect(hear(28, -1)).toBe(0);
  expect(hear(32)).toBeGreaterThan(hear(33));
  expect(hear(33)).toBeGreaterThan(0);
});
