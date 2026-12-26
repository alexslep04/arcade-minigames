import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import { HudView } from '../../src/ui/hud';
import {
  ESPRESSO_DRAIN_SECONDS,
  ESPRESSO_REGEN_SECONDS,
  ESPRESSO_SPRINT_MULTIPLIER,
  SPRINT_DRAIN_SECONDS,
  SPRINT_REGEN_SECONDS,
  STAMINA_RESUME_THRESHOLD,
  NO_STAMINA_MODS,
  createStaminaState,
  stepSprintStamina,
} from '../../src/world/stamina';

describe('Sprint stamina system', () => {
  it('initializes at full stamina (1.0) and not exhausted', () => {
    const state = createStaminaState();
    expect(state).toEqual({ value: 1, exhausted: false });
  });

  it('drains from 1.0 to 0.0 in 3.0s while sprinting and moving, then marks exhausted', () => {
    expect(SPRINT_DRAIN_SECONDS).toBe(3.0);
    const state = createStaminaState();

    // Step 1.5s -> half stamina remaining, still sprinting
    const mid = stepSprintStamina(state, true, true, 1.5);
    expect(mid).toEqual({ canSprint: true, speedMultiplier: 1 });
    expect(state.value).toBeCloseTo(0.5, 6);
    expect(state.exhausted).toBe(false);

    // Step remaining 1.5s in 0.1s increments -> reaches 0.0 and exhausted
    let last = mid;
    for (let i = 0; i < 15; i++) {
      last = stepSprintStamina(state, true, true, 0.1);
    }
    expect(last).toEqual({ canSprint: true, speedMultiplier: 1 });
    expect(state.value).toBe(0);
    expect(state.exhausted).toBe(true);

    // Next frame while still holding Shift -> blocked from sprinting and begins regenerating
    const blocked = stepSprintStamina(state, true, true, 0.1);
    expect(blocked).toEqual({ canSprint: false, speedMultiplier: 1 });
    expect(state.exhausted).toBe(true);
    expect(state.value).toBeGreaterThan(0);
  });

  it('blocks sprinting while exhausted until stamina regenerates to >= 0.10', () => {
    expect(STAMINA_RESUME_THRESHOLD).toBe(0.1);
    const state = { value: 0, exhausted: true };

    // Regenerate 0.54s -> 0.09 (< 0.10), still exhausted
    const beforeThreshold = stepSprintStamina(state, true, true, 0.54);
    expect(beforeThreshold).toEqual({ canSprint: false, speedMultiplier: 1 });
    expect(state.value).toBeCloseTo(0.09, 6);
    expect(state.exhausted).toBe(true);

    // Regenerate another 0.06s -> reaches 0.10, clears exhaustion
    const atThreshold = stepSprintStamina(state, true, true, 0.06);
    expect(atThreshold).toEqual({ canSprint: false, speedMultiplier: 1 });
    expect(state.value).toBeCloseTo(0.1, 6);
    expect(state.exhausted).toBe(false);

    // Subsequent frame can sprint again
    const resumed = stepSprintStamina(state, true, true, 0.1);
    expect(resumed).toEqual({ canSprint: true, speedMultiplier: 1 });
    expect(state.value).toBeLessThan(0.1);
  });

  it('refills from 0.0 to 1.0 in 6.0s when not sprinting', () => {
    expect(SPRINT_REGEN_SECONDS).toBe(6.0);
    const state = { value: 0, exhausted: true };

    for (let i = 0; i < 30; i++) {
      stepSprintStamina(state, false, true, 0.1);
    }
    expect(state.value).toBeCloseTo(0.5, 6);
    expect(state.exhausted).toBe(false);

    for (let i = 0; i < 30; i++) {
      stepSprintStamina(state, false, false, 0.1);
    }
    expect(state.value).toBe(1);
    expect(state.exhausted).toBe(false);
  });

  it('does not drain stamina when holding Shift while stationary (regenerates instead)', () => {
    const state = { value: 0.5, exhausted: false };

    const result = stepSprintStamina(state, true, false, 1.5);
    expect(result).toEqual({ canSprint: false, speedMultiplier: 1 });
    expect(state.value).toBeCloseTo(0.75, 6);
    expect(state.exhausted).toBe(false);
  });

  it('applies Corporate Espresso buff: 6.0s drain, 3.5s regen, and 1.2x sprint speed multiplier', () => {
    expect(ESPRESSO_DRAIN_SECONDS).toBe(6.0);
    expect(ESPRESSO_REGEN_SECONDS).toBe(3.5);
    expect(ESPRESSO_SPRINT_MULTIPLIER).toBe(1.2);

    const state = createStaminaState();

    // 3.0s of espresso sprinting drains only half stamina (6.0s total drain)
    const half = stepSprintStamina(state, true, true, 3.0, true);
    expect(half).toEqual({ canSprint: true, speedMultiplier: 1.2 });
    expect(state.value).toBeCloseTo(0.5, 6);
    expect(state.exhausted).toBe(false);

    // Another 3.0s drains to 0.0 and exhausts
    const empty = stepSprintStamina(state, true, true, 3.0, true);
    expect(empty).toEqual({ canSprint: true, speedMultiplier: 1.2 });
    expect(state.value).toBe(0);
    expect(state.exhausted).toBe(true);

    // Regenerates 0.0 -> 1.0 in 3.5s with Espresso active
    const refilled = stepSprintStamina(state, false, false, 3.5, true);
    expect(refilled).toEqual({ canSprint: false, speedMultiplier: 1 });
    expect(state.value).toBe(1);
    expect(state.exhausted).toBe(false);
  });
});

class MockHudClassList {
  private readonly set = new Set<string>();
  constructor(private readonly owner: MockHudElement) {}
  syncFromString(value: string): void {
    this.set.clear();
    for (const token of value.split(/\s+/)) {
      if (token.length > 0) this.set.add(token);
    }
  }
  add(...tokens: string[]): void {
    for (const t of tokens) this.set.add(t);
    this.owner._className = [...this.set].join(' ');
  }
  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
    this.owner._className = [...this.set].join(' ');
  }
  toggle(token: string, force?: boolean): boolean {
    const shouldAdd = force === undefined ? !this.set.has(token) : force;
    if (shouldAdd) this.set.add(token);
    else this.set.delete(token);
    this.owner._className = [...this.set].join(' ');
    return shouldAdd;
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
}

class MockHudElement {
  _className = '';
  classList = new MockHudClassList(this);
  _textContent = '';
  style: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: MockHudElement[] = [];
  parentElement: MockHudElement | null = null;
  constructor(public ownerDocument: MockHudDocument) {}
  get className(): string {
    return this._className;
  }
  set className(value: string) {
    this._className = value;
    this.classList.syncFromString(value);
  }
  get textContent(): string {
    return this.children.length === 0
      ? this._textContent
      : this._textContent + this.children.map((c) => c.textContent).join('');
  }
  set textContent(value: string) {
    this._textContent = value;
    this.children = [];
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  append(...nodes: MockHudElement[]): void {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }
  appendChild(node: MockHudElement): MockHudElement {
    node.parentElement = this;
    this.children.push(node);
    return node;
  }
  replaceChildren(...nodes: MockHudElement[]): void {
    this.children = [];
    this.append(...nodes);
  }
  remove(): void {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(
        (c) => c !== this,
      );
      this.parentElement = null;
    }
  }
  findOne(pred: (el: MockHudElement) => boolean): MockHudElement | undefined {
    if (pred(this)) return this;
    for (const child of this.children) {
      const hit = child.findOne(pred);
      if (hit) return hit;
    }
    return undefined;
  }
}

class MockHudDocument {
  createElement(_tag: string): MockHudElement {
    return new MockHudElement(this);
  }
}

describe('soda and drink stamina effects', () => {
  it('Fizz Rush multiplies sprint speed, with Espresso too', () => {
    const fizz = { ...NO_STAMINA_MODS, speedMultiplier: 1.2 };
    expect(stepSprintStamina(createStaminaState(), true, true, 0.1, false, fizz).speedMultiplier).toBeCloseTo(1.2);
    expect(stepSprintStamina(createStaminaState(), true, true, 0.1, true, fizz).speedMultiplier).toBeCloseTo(1.44);
    // Walking is not sprinting.
    expect(stepSprintStamina(createStaminaState(), false, true, 0.1, false, fizz))
      .toEqual({ canSprint: false, speedMultiplier: 1 });
  });

  it('Endless Energy sprints without draining; Double Shot recovers twice as fast', () => {
    const tireless = createStaminaState();
    for (let i = 0; i < 50; i++) {
      expect(stepSprintStamina(tireless, true, true, 0.1, false, { ...NO_STAMINA_MODS, drainFree: true }).canSprint)
        .toBe(true);
    }
    expect(tireless).toEqual({ value: 1, exhausted: false });

    const doubleShot = { ...NO_STAMINA_MODS, regenMultiplier: 2 };
    for (const [espresso, seconds] of [[false, 3], [true, 1.75]] as const) {
      const spent = { value: 0, exhausted: true };
      stepSprintStamina(spent, false, false, seconds / 2, espresso, doubleShot);
      expect(spent.value).toBeCloseTo(0.5, 6);
      stepSprintStamina(spent, false, false, seconds / 2, espresso, doubleShot);
      expect(spent.value).toBeCloseTo(1, 6);
    }
  });
});

describe('HudView stamina bar & active buff pills', () => {
  it('renders top stamina bar states (fill, low, espresso, hidden) and bar drink buff pills', () => {
    const doc = new MockHudDocument();
    const container = doc.createElement('div');
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);

    const state = createInitialState();
    const topCenter = container.findOne((el) =>
      el.classList.contains('hud-top-center'),
    );
    const staminaWrap = container.findOne((el) =>
      el.classList.contains('hud-stamina-wrap'),
    );
    const staminaFill = container.findOne((el) =>
      el.classList.contains('hud-stamina-fill'),
    );
    const buffsRow = container.findOne((el) =>
      el.classList.contains('hud-buffs-row'),
    );

    expect(staminaWrap?.parentElement).toBe(topCenter);
    expect(staminaWrap?.textContent).toContain('STAMINA');
    expect(buffsRow?.classList.contains('is-hidden')).toBe(true);

    // Espresso + Liquid Luck active, stamina healthy
    hud.update(state, LOCAL_PLAYER_ID, null, false, {
      stamina: { value: 0.6, exhausted: false },
      showStamina: true,
      espressoActive: true,
      buffChips: [
        { id: 'espresso', text: '☕ ESPRESSO (+20% Sprint)' },
        { id: 'luck', text: '🍺 LIQUID LUCK (3 plays +25%)' },
      ],
    });

    expect(staminaWrap?.classList.contains('is-hidden')).toBe(false);
    expect(staminaFill?.style.width).toBe('60.0%');
    expect(staminaFill?.classList.contains('hud-stamina-fill--espresso')).toBe(
      true,
    );
    expect(staminaFill?.classList.contains('hud-stamina-fill--low')).toBe(
      false,
    );
    expect(buffsRow?.classList.contains('is-hidden')).toBe(false);
    expect(buffsRow?.children).toHaveLength(2);
    expect(buffsRow?.children[0].textContent).toBe('☕ ESPRESSO (+20% Sprint)');
    expect(buffsRow?.children[1].textContent).toBe(
      '🍺 LIQUID LUCK (3 plays +25%)',
    );

    // Low stamina (<= 0.25) and exhausted
    hud.update(state, LOCAL_PLAYER_ID, null, false, {
      stamina: { value: 0.2, exhausted: true },
      showStamina: true,
      espressoActive: false,
      buffChips: [],
    });
    expect(staminaFill?.style.width).toBe('20.0%');
    expect(staminaFill?.classList.contains('hud-stamina-fill--low')).toBe(true);
    expect(staminaFill?.classList.contains('hud-stamina-fill--espresso')).toBe(
      false,
    );
    expect(buffsRow?.classList.contains('is-hidden')).toBe(true);
    expect(buffsRow?.children).toHaveLength(0);

    // Hidden when showStamina === false
    hud.update(state, LOCAL_PLAYER_ID, null, false, {
      showStamina: false,
    });
    expect(staminaWrap?.classList.contains('is-hidden')).toBe(true);
  });
});
