import { describe, expect, it, vi } from 'vitest';
import { ArcadeFrame } from '../../src/minigames/arcadeFrame';

interface MockNode {
  tagName: string;
  className: string;
  textContent: string | null;
  type: string;
  width: number;
  height: number;
  style: {
    color?: string;
    borderColor?: string;
    aspectRatio?: string;
    cursor?: string;
    setProperty?: (name: string, value: string) => void;
  };
  children: unknown[];
  listeners: Record<string, Array<() => void>>;
  removed: boolean;
  append: (...nodes: unknown[]) => void;
  appendChild: (node: unknown) => unknown;
  addEventListener: (type: string, cb: () => void) => void;
  removeEventListener: (type: string, cb: () => void) => void;
  getContext: (id: string) => unknown;
  remove: () => void;
}

function createMockDom(mockCtx: unknown = null) {
  const created: MockNode[] = [];
  const cssVars: Record<string, string> = {};

  const createEl = (tag: string): MockNode => {
    const node: MockNode = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      type: '',
      width: 0,
      height: 0,
      style: {
        setProperty(name: string, value: string) {
          cssVars[name] = value;
        },
      },
      children: [],
      listeners: {},
      removed: false,
      append(...nodes: unknown[]) {
        this.children.push(...nodes);
      },
      appendChild(child: unknown) {
        this.children.push(child);
        return child;
      },
      addEventListener(type: string, cb: () => void) {
        this.listeners[type] = this.listeners[type] ?? [];
        this.listeners[type].push(cb);
      },
      removeEventListener(type: string, cb: () => void) {
        const list = this.listeners[type];
        if (!list) return;
        const idx = list.indexOf(cb);
        if (idx >= 0) list.splice(idx, 1);
      },
      getContext() {
        return mockCtx;
      },
      remove() {
        this.removed = true;
      },
    };
    created.push(node);
    return node;
  };

  const container = {
    ...createEl('div'),
    ownerDocument: {
      createElement: (tag: string) => createEl(tag),
    },
  } as unknown as HTMLElement;

  return { container, created, cssVars };
}

describe('ArcadeFrame', () => {
  it('mounts standardized cabinet elements, updates stats/action/footer, wires action click, and unmounts cleanly', () => {
    const onActionClick = vi.fn();
    const { container, created, cssVars } = createMockDom(null);

    const frame = new ArcadeFrame(container, {
      title: 'TEST CABINET',
      accentColor: '#22c55e',
      canvasWidth: 600,
      canvasHeight: 600,
      primaryStatLabel: 'SCORE',
      initialPrimaryStatValue: '10',
      footerText: 'INITIAL FOOTER',
      onActionClick,
    });

    expect(cssVars['--arcade-accent']).toBe('#22c55e');
    expect(frame.canvas.width).toBe(600);
    expect(frame.canvas.height).toBe(600);
    expect(frame.ctx).toBeNull();

    const findByClass = (cls: string) =>
      created.find((el) => el.className.split(' ').includes(cls));

    expect(findByClass('arcade-frame-backdrop')).toBe(frame.root);
    expect(findByClass('arcade-frame-title')?.textContent).toBe('TEST CABINET');
    expect(findByClass('arcade-frame-stat-value')?.textContent).toBe('10');
    expect(findByClass('arcade-frame-tickets-value')?.textContent).toBe('0');
    expect(findByClass('arcade-frame-footer')?.textContent).toBe('INITIAL FOOTER');

    frame.setPrimaryStat('42');
    frame.setTickets(125);
    frame.setHint('NEXT BONUS AT 50');
    frame.setActionButton('[ESC] CONTINUE', 'continue');
    frame.setFooterText('UPDATED FOOTER');

    expect(findByClass('arcade-frame-stat-value')?.textContent).toBe('42');
    expect(findByClass('arcade-frame-tickets-value')?.textContent).toBe('125');
    expect(findByClass('arcade-frame-hint')?.textContent).toBe('NEXT BONUS AT 50');
    expect(findByClass('arcade-frame-footer')?.textContent).toBe('UPDATED FOOTER');

    const actionBtn = findByClass('arcade-frame-action');
    expect(actionBtn?.textContent).toBe('[ESC] CONTINUE');
    expect(actionBtn?.className).toContain('arcade-frame-action--continue');

    actionBtn?.listeners.click?.[0]();
    expect(onActionClick).toHaveBeenCalledTimes(1);

    // Drawing banners with null ctx is a safe no-op
    expect(() => frame.drawStartBanner('START', 'SUB')).not.toThrow();
    expect(() => frame.drawGameOverBanner('OVER', 'DETAIL')).not.toThrow();

    frame.unmount();
    expect((frame.root as unknown as MockNode).removed).toBe(true);
    expect(actionBtn?.listeners.click ?? []).toHaveLength(0);
  });

  it('draws start and game-over banners onto a non-null 2D canvas context', () => {
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      textAlign: '',
      textBaseline: '',
      font: '',
    };
    const { container } = createMockDom(mockCtx);

    const frame = new ArcadeFrame(container, {
      title: 'DEMO',
      accentColor: '#22d3ee',
      canvasWidth: 480,
      canvasHeight: 480,
      primaryStatLabel: 'WAVE',
      footerText: 'FOOTER',
      onActionClick: () => {},
    });

    frame.drawStartBanner('PRESS SPACE', 'ARROWS TO MOVE');
    expect(mockCtx.fillText).toHaveBeenCalledWith(
      'PRESS SPACE',
      240,
      expect.any(Number),
    );
    expect(mockCtx.fillText).toHaveBeenCalledWith(
      'ARROWS TO MOVE',
      240,
      expect.any(Number),
    );

    mockCtx.fillText.mockClear();
    frame.drawGameOverBanner('GAME OVER', '+100 TICKETS\nPRESS SPACE');
    expect(mockCtx.fillText).toHaveBeenCalledWith(
      'GAME OVER',
      240,
      expect.any(Number),
    );
    expect(mockCtx.fillText).toHaveBeenCalledWith(
      '+100 TICKETS',
      240,
      expect.any(Number),
    );
    expect(mockCtx.fillText).toHaveBeenCalledWith(
      'PRESS SPACE',
      240,
      expect.any(Number),
    );

    frame.unmount();
  });
});
