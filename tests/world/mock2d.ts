import { vi } from 'vitest';

/** A canvas 2D context stub whose draw calls are spies. */
export function createMock2dContext() {
  return {
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    clearRect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
  };
}

export type Mock2dContext = ReturnType<typeof createMock2dContext>;

/**
 * Stubs `document.createElement` with canvases whose `getContext('2d')`
 * returns one stable context per canvas, so tests can count draws per canvas.
 */
export function createMock2dDocument(): { restore: () => void } {
  const origDocument = globalThis.document;
  vi.stubGlobal('document', {
    createElement: () => {
      const ctx = createMock2dContext();
      return { width: 256, height: 192, getContext: () => ctx };
    },
  });
  return {
    restore: () => {
      vi.stubGlobal('document', origDocument);
    },
  };
}
