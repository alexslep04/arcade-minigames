import { describe, expect, it, vi } from 'vitest';
import {
  TERMINAL_X,
  WIRE_COLORS,
  WIRE_X,
  WiringPuzzle,
  wireRowY,
  type WireColor,
} from '../../src/ui/wiringPuzzle';
import { createMock2dContext } from '../world/mock2d';
import { createContainer } from './mockDom';

/** A mock DOM whose canvases record 2D draw calls and report their own size as the client rect. */
function mountPuzzle(rng: () => number = () => 0) {
  const { doc, container } = createContainer();
  const ctx = createMock2dContext();
  const create = doc.createElement.bind(doc);
  let canvas!: ReturnType<typeof create>;
  doc.createElement = (tag: string) => {
    const node = create(tag);
    if (tag === 'canvas') {
      canvas = node;
      const sized = Object.assign(node, {
        width: 0,
        height: 0,
        getContext: () => ctx,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: sized.width, height: sized.height }),
      });
    }
    return node;
  };
  const done = vi.fn();
  const puzzle = new WiringPuzzle(rng, done);
  puzzle.mount(container as unknown as HTMLElement);
  const click = (x: number, y: number) => {
    for (const cb of canvas.listeners['click'] ?? []) cb({ clientX: x, clientY: y });
  };
  const wire = (color: WireColor) => click(WIRE_X, wireRowY(WIRE_COLORS.indexOf(color)));
  const terminal = (color: WireColor) => click(TERMINAL_X, wireRowY(puzzle.terminals.indexOf(color)));
  const draws = () => ctx.clearRect.mock.calls.length;
  return { container, puzzle, done, wire, terminal, click, draws };
}

describe('WiringPuzzle', () => {
  it('connecting all three wires to their terminals solves it exactly once', () => {
    const { puzzle, done, wire, terminal } = mountPuzzle();
    for (const color of WIRE_COLORS) {
      expect(done).not.toHaveBeenCalled();
      wire(color);
      terminal(color);
    }
    expect(done).toHaveBeenCalledExactlyOnceWith(true);
    puzzle.update(20);
    puzzle.handleEscape();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('a wrong terminal does not connect, and the wire can still be connected afterwards', () => {
    const { puzzle, done, wire, terminal } = mountPuzzle();
    wire('red');
    terminal('yellow');
    expect(puzzle.connected).toEqual([]);
    terminal('red');
    expect(puzzle.connected).toEqual(['red']);
    expect(done).not.toHaveBeenCalled();
  });

  it('a terminal with no wire picked, or a click on empty space, does nothing', () => {
    const { puzzle, terminal, click } = mountPuzzle();
    terminal('red');
    click(1, 1);
    expect(puzzle.connected).toEqual([]);
  });

  it('times out after 10 s, once', () => {
    const { puzzle, done } = mountPuzzle();
    puzzle.update(9.9);
    expect(done).not.toHaveBeenCalled();
    puzzle.update(10.01);
    puzzle.update(1);
    expect(done).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('times out exactly at 10 s of small steps', () => {
    const { puzzle, done } = mountPuzzle();
    for (let i = 0; i < 100; i++) puzzle.update(0.1);
    expect(done).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('Esc fails it exactly once', () => {
    const { puzzle, done } = mountPuzzle();
    puzzle.handleEscape();
    puzzle.handleEscape();
    expect(done).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('unmounting never reports, and a removed puzzle ignores time', () => {
    const { container, puzzle, done } = mountPuzzle();
    puzzle.unmount();
    puzzle.update(30);
    puzzle.handleEscape();
    expect(done).not.toHaveBeenCalled();
    expect(container.children).toHaveLength(0);
  });

  it('redraws only when its state changes, with time bucketed to 0.1 s', () => {
    const { puzzle, wire, draws } = mountPuzzle();
    const initial = draws();
    expect(initial).toBe(1);
    puzzle.update(0.01);
    puzzle.update(0.01);
    expect(draws()).toBe(initial);
    puzzle.update(0.1);
    expect(draws()).toBe(initial + 1);
    wire('blue');
    expect(draws()).toBe(initial + 2);
    wire('blue');
    expect(draws()).toBe(initial + 2);
  });

  it('shuffles the terminals with the injected rng', () => {
    expect(mountPuzzle(() => 0).puzzle.terminals).toEqual(['yellow', 'blue', 'red']);
    expect(mountPuzzle(() => 0.999).puzzle.terminals).toEqual(['red', 'yellow', 'blue']);
    const rng = vi.fn(() => 0);
    mountPuzzle(rng);
    expect(rng).toHaveBeenCalledTimes(2);
  });
});
