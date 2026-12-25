import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AssetRegistry,
  MACHINE_ASSET_ID,
  clearCabinetScreenUpdaters,
  updateCabinetScreens,
} from '../../src/world/assets';
import { createMock2dContext } from './mock2d';

afterEach(() => {
  clearCabinetScreenUpdaters();
  vi.unstubAllGlobals();
});

describe('animated cabinet screens', () => {
  it('keep every canvas that redraws in main memory, so its upload never stalls the GPU', async () => {
    const canvases: { ctx: ReturnType<typeof createMock2dContext>; options: unknown }[] = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const record = { ctx: createMock2dContext(), options: undefined as unknown };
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
