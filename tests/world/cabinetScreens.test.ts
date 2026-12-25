import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AssetRegistry,
  MACHINE_ASSET_ID,
  clearCabinetScreenUpdaters,
  disposeOutOfOrderTexture,
  setCabinetScreenOutOfOrder,
  updateCabinetScreens,
  type AssetId,
} from '../../src/world/assets';
import { createMock2dContext } from './mock2d';

afterEach(() => {
  clearCabinetScreenUpdaters();
  disposeOutOfOrderTexture();
  vi.unstubAllGlobals();
});

type CanvasRecord = { ctx: ReturnType<typeof createMock2dContext>; options: unknown };

/** Stubs `document` with canvases whose draw calls are recorded per canvas. */
function stubCanvases(): CanvasRecord[] {
  const canvases: CanvasRecord[] = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const record: CanvasRecord = { ctx: createMock2dContext(), options: undefined };
      canvases.push(record);
      return {
        width: 256,
        height: 192,
        getContext: (_kind: string, options?: unknown) => {
          record.options = options;
          return record.ctx;
        },
      };
    },
  });
  return canvases;
}

function screenOf(cabinet: THREE.Object3D): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  let screen: THREE.Mesh | null = null;
  cabinet.traverse((obj) => {
    if (!screen && obj instanceof THREE.Mesh && obj.userData.isLiveScreen) screen = obj;
  });
  return screen! as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

/** The decorative cabinet's screen: the only basic-material mesh with a canvas map. */
function decorativeScreenMap(cabinet: THREE.Object3D): THREE.Texture {
  let map: THREE.Texture | null = null;
  cabinet.traverse((obj) => {
    if (map || !(obj instanceof THREE.Mesh)) return;
    const mat = obj.material as THREE.MeshBasicMaterial;
    if (mat instanceof THREE.MeshBasicMaterial && mat.map && obj.geometry instanceof THREE.PlaneGeometry &&
      obj.geometry.parameters.width === 0.72) map = mat.map;
  });
  return map!;
}

const draws = (canvases: CanvasRecord[]) =>
  canvases.map(({ ctx }) => ctx.fillRect.mock.calls.length + ctx.fillText.mock.calls.length);

const texts = (texture: THREE.Texture) => {
  const ctx = (texture.image as HTMLCanvasElement).getContext('2d') as unknown as
    ReturnType<typeof createMock2dContext>;
  return ctx.fillText.mock.calls.map(([text]) => text);
};

describe('animated cabinet screens', () => {
  it('keep every canvas that redraws in main memory, so its upload never stalls the GPU', async () => {
    const canvases = stubCanvases();

    const assets = new AssetRegistry();
    const ids = [...Object.values(MACHINE_ASSET_ID), 'slot_machine' as const];
    for (const id of ids) await assets.instantiate(id);

    const drawn = canvases.map(({ ctx }) => ctx.fillRect.mock.calls.length);
    for (let i = 0; i < 60; i++) updateCabinetScreens(1 / 30);
    const redrawn = canvases.filter(({ ctx }, i) => ctx.fillRect.mock.calls.length > drawn[i]);

    expect(redrawn).toHaveLength(ids.length);
    for (const { options } of redrawn) expect(options).toEqual({ willReadFrequently: true });
  });
});

describe('out-of-order cabinet screens', () => {
  it('a broken cabinet shows only the static OUT OF ORDER card and stops its attract updater', async () => {
    const canvases = stubCanvases();
    const cabinet = await new AssetRegistry().instantiate('snake_cabinet');
    const screen = screenOf(cabinet);
    const attract = screen.userData.attractTexture as THREE.Texture;

    setCabinetScreenOutOfOrder(cabinet, true);
    expect(cabinet.userData.outOfOrder).toBe(true);
    const card = screen.material.map!;
    expect(card).not.toBe(attract);
    expect(card).toBeInstanceOf(THREE.CanvasTexture);
    expect(texts(card)).toEqual(expect.arrayContaining(['OUT OF', 'ORDER']));

    const before = draws(canvases);
    const attractVersion = attract.version;
    const cardVersion = card.version;
    for (let i = 0; i < 60; i++) updateCabinetScreens(1 / 30);
    expect(draws(canvases)).toEqual(before);
    expect(attract.version).toBe(attractVersion);
    expect(card.version).toBe(cardVersion);
    expect(screen.material.map).toBe(card);
  });

  it('repair restores the attract texture and the animation', async () => {
    stubCanvases();
    const cabinet = await new AssetRegistry().instantiate('snake_cabinet');
    const screen = screenOf(cabinet);
    const attract = screen.userData.attractTexture as THREE.Texture;

    setCabinetScreenOutOfOrder(cabinet, true);
    setCabinetScreenOutOfOrder(cabinet, false);
    expect(cabinet.userData.outOfOrder).toBeFalsy();
    expect(screen.material.map).toBe(attract);

    const version = attract.version;
    for (let i = 0; i < 60; i++) updateCabinetScreens(1 / 30);
    expect(attract.version).toBeGreaterThan(version);
  });

  it('the decorative cabinets and broken ones share one card texture', async () => {
    const canvases = stubCanvases();
    const assets = new AssetRegistry();
    const decorative = [
      await assets.instantiate('out_of_order_cabinet'),
      await assets.instantiate('out_of_order_cabinet'),
    ];
    const broken = [
      await assets.instantiate('snake_cabinet'),
      await assets.instantiate(MACHINE_ASSET_ID.air_hockey),
    ];
    for (const cabinet of broken) setCabinetScreenOutOfOrder(cabinet, true);

    const maps = [
      ...decorative.map(decorativeScreenMap),
      ...broken.map((cabinet) => screenOf(cabinet).material.map!),
    ];
    expect(new Set(maps).size).toBe(1);
    // Drawn once, on one canvas.
    const cardCanvases = canvases.filter(({ ctx }) =>
      ctx.fillText.mock.calls.some(([text]) => text === 'OUT OF'));
    expect(cardCanvases).toHaveLength(1);
    expect(texts(maps[0]).filter((text) => text === 'ORDER')).toHaveLength(1);
  });

  it('dispose frees the shared card once, and the next request draws a fresh one', async () => {
    stubCanvases();
    const assets = new AssetRegistry();
    const decorative = await assets.instantiate('out_of_order_cabinet');
    const card = decorativeScreenMap(decorative);
    const dispose = vi.fn();
    card.addEventListener('dispose', dispose);

    disposeOutOfOrderTexture();
    disposeOutOfOrderTexture();
    expect(dispose).toHaveBeenCalledTimes(1);

    const next = decorativeScreenMap(await assets.instantiate('out_of_order_cabinet'));
    expect(next).not.toBe(card);
  });
});

/** The V4C cabinets, listed by asset id because they are built before their games are registered. */
const V4C_CABINETS: AssetId[] = ['cabinet_skee_roll', 'cabinet_hoop_shot', 'cabinet_neon_drift', 'cabinet_wire_runner'];

describe('V4C attract screens', () => {
  it.each(V4C_CABINETS)('%s has a live attract screen that redraws at most 20 times a second', async (id) => {
    const canvases = stubCanvases();
    const cabinet = await new AssetRegistry().instantiate(id);
    const screen = screenOf(cabinet);
    expect(screen).not.toBeNull();

    const attract = screen.material.map!;
    const before = draws(canvases);
    const version = attract.version;
    for (let i = 0; i < 30; i++) updateCabinetScreens(1 / 60);

    const redraws = attract.version - version;
    expect(redraws).toBeGreaterThanOrEqual(1);
    expect(redraws).toBeLessThanOrEqual(10);

    const after = draws(canvases);
    const redrawn = canvases.filter((_canvas, i) => after[i] > before[i]);
    expect(redrawn).toHaveLength(1);
    expect(redrawn[0].options).toEqual({ willReadFrequently: true });
  });

  it.each(V4C_CABINETS)('%s shows the shared OUT OF ORDER card and stops redrawing when broken', async (id) => {
    const canvases = stubCanvases();
    const assets = new AssetRegistry();
    const cabinet = await assets.instantiate(id);
    const sharedCard = decorativeScreenMap(await assets.instantiate('out_of_order_cabinet'));

    setCabinetScreenOutOfOrder(cabinet, true);
    expect(screenOf(cabinet).material.map).toBe(sharedCard);

    const before = draws(canvases);
    for (let i = 0; i < 60; i++) updateCabinetScreens(1 / 30);
    expect(draws(canvases)).toEqual(before);
  });
});
