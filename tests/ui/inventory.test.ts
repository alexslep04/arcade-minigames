import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState, ShiftJob } from '../../src/sim/types';
import { DISGUISES } from '../../src/sim/wardrobe';
import { HudView } from '../../src/ui/hud';
import { buildInventoryView, restroomChangeHint } from '../../src/ui/inventoryModel';
import { InventoryModal } from '../../src/ui/inventoryModal';
import { DEFAULT_KEY_BINDINGS, formatPrompt } from '../../src/ui/keybinds';
import { createContainer } from './mockDom';
import { withTools } from '../sim/testHelpers';

const OUTSIDE = { insideRestroom: false, pursued: false };
const INSIDE = { insideRestroom: true, pursued: false };

function shiftState(): GameState {
  const state = createInitialState(() => 0.5);
  state.phase = 'shift';
  return withTools(state, LOCAL_PLAYER_ID, ['cabinetKey', 'toolkit']);
}

const STAFF_ROWS = [
  'Toolkit Repairs and unjams',
  'Cabinet Key Opens coin boxes',
  'Override Cards ×0 For boost or wipe',
];

const JOBS: ShiftJob[] = [
  { id: 'job_0', type: 'repair', target: 7, status: 'done', progress: 0 },
  { id: 'job_1', type: 'collect_coins', target: 12, status: 'carrying', progress: 0 },
  { id: 'job_2', type: 'unjam_claw', target: 1, status: 'failed', progress: 0 },
  { id: 'job_3', type: 'collect_glasses', target: 0, status: 'open', progress: 2 },
];

const rows = (state: GameState, ctx = OUTSIDE) =>
  buildInventoryView(state, LOCAL_PLAYER_ID, ctx).items.map(r => `${r.label} ${r.value}`);

describe('buildInventoryView', () => {
  it('lists cash and tickets first and no hot loot by default', () => {
    const state = shiftState();
    state.players[LOCAL_PLAYER_ID].cashCents = 1234;
    state.tickets = 40;
    state.quota = 500;
    const items = rows(state);
    expect(items[0]).toBe('Cash $12.34');
    expect(items[1]).toBe('Tickets 40 / Quota 500');
    expect(items.join('|')).not.toContain('Hot Loot');
    expect(items.join('|')).not.toContain('Job Cash');
    expect(items.slice(2)).toEqual(STAFF_ROWS);
  });

  it('adds hot loot, loan debt, buffs and owned upgrades in order', () => {
    const state = shiftState();
    const player = state.players[LOCAL_PLAYER_ID];
    player.crime.stolenCashCents = 250;
    player.crime.stolenTickets = 30;
    player.loan.debtCents = 5000;
    player.barBuffs.espressoActive = true;
    player.barBuffs.liquidLuckPlaysRemaining = 3;
    state.upgrades.sticky_fingers = 2;
    const items = rows(state);
    expect(items.slice(2)).toEqual([
      'Hot Loot $2.50 + 30 Tickets — returned if caught',
      'Loan Debt $50.00',
      'Corporate Espresso active this shift',
      'Liquid Luck 3 plays',
      'Sticky Fingers Lv 2/2',
      ...STAFF_ROWS,
    ]);
  });

  it('shows the Override Card count and Job Cash only when non-zero', () => {
    const state = shiftState();
    const staff = state.players[LOCAL_PLAYER_ID].staff;
    staff.overrideCards = 2;
    staff.jobCashCents = 350;
    const items = rows(state);
    expect(items).toContain('Override Cards ×2 For boost or wipe');
    expect(items).toContain('Job Cash $3.50 — deliver at the Job Board');
  });

  it('lists the 4 shift jobs with their statuses', () => {
    const state = shiftState();
    state.jobs.list = JOBS.map((job) => ({ ...job }));
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE);
    expect(view.jobs.map((j) => j.status)).toEqual(['done', 'carrying', 'failed', 'open']);
    expect(view.jobs[2].label).toBe('Unjam Prize Claw 2 — 40 Tickets');
    expect(view.jobs[0].label).toContain('(cabinet 8)');
  });

  it('flags the wanted equipped outfit and pursuit', () => {
    const state = shiftState();
    state.players[LOCAL_PLAYER_ID].wardrobe.wantedOutfitsThisShift.push('default');
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, { insideRestroom: false, pursued: true });
    expect(view.outfit).toEqual({
      id: 'default', icon: DISGUISES.default.icon, name: DISGUISES.default.name, wanted: true, pursued: true,
    });
  });

  it('blocks every equip outside a restroom with a hint', () => {
    const state = shiftState();
    state.players[LOCAL_PLAYER_ID].wardrobe.unlocked.push('chef_hat');
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE);
    expect(view.disguises.every(d => !d.canEquip)).toBe(true);
    expect(view.equipHint).toBe('Change in a restroom');
  });

  it('allows owned, non-equipped disguises anywhere in a restroom during the shift and lists all 7 in order', () => {
    const state = shiftState();
    const wardrobe = state.players[LOCAL_PLAYER_ID].wardrobe;
    wardrobe.unlocked.push('chef_hat');
    wardrobe.wantedOutfitsThisShift.push('chef_hat');
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE);
    expect(view.equipHint).toBeNull();
    expect(view.disguises.map(d => d.id)).toEqual(Object.keys(DISGUISES));
    const chef = view.disguises.find(d => d.id === 'chef_hat')!;
    expect(chef).toMatchObject({ owned: true, equipped: false, wanted: true, canEquip: true });
    expect(view.disguises.find(d => d.id === 'default')).toMatchObject({ owned: true, equipped: true, canEquip: false });
    const locked = view.disguises.filter(d => d.id !== 'chef_hat' && d.id !== 'default');
    expect(locked).toHaveLength(5);
    expect(locked.every(d => !d.owned && !d.canEquip)).toBe(true);
  });

  it('never allows equipping outside the shift phase', () => {
    const state = shiftState();
    state.phase = 'pre_shift';
    state.players[LOCAL_PLAYER_ID].wardrobe.unlocked.push('chef_hat');
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE);
    expect(view.disguises.every(d => !d.canEquip)).toBe(true);
  });
});

describe('InventoryModal', () => {
  const restore: (() => void)[] = [];
  afterEach(() => { restore.splice(0).forEach(fn => fn()); });

  function mountModal(ctx = OUTSIDE) {
    const { container } = createContainer();
    // Any innerHTML access on the mock DOM fails the test.
    const proto = Object.getPrototypeOf(container) as object;
    Object.defineProperty(proto, 'innerHTML', {
      configurable: true,
      get() { throw new Error('innerHTML is forbidden'); },
      set() { throw new Error('innerHTML is forbidden'); },
    });
    restore.push(() => { delete (proto as Record<string, unknown>).innerHTML; });
    const state = shiftState();
    state.players[LOCAL_PLAYER_ID].wardrobe.unlocked.push('chef_hat');
    const finish = vi.fn();
    const modal = new InventoryModal();
    modal.mount(container as unknown as HTMLElement, buildInventoryView(state, LOCAL_PLAYER_ID, ctx), finish);
    const buttons = container.findAll(el => el.tagName === 'BUTTON');
    return { container, modal, finish, buttons };
  }

  it('renders a Jobs section with 4 rows and their statuses', () => {
    const { container } = createContainer();
    const state = shiftState();
    state.jobs.list = JOBS.map((job) => ({ ...job }));
    new InventoryModal().mount(container as unknown as HTMLElement,
      buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE), vi.fn());
    const jobRows = container.findAll(el => el.classList.contains('inventory-job'));
    expect(jobRows).toHaveLength(4);
    expect(jobRows.map(r => r.children[1].textContent)).toEqual(['Done ✓', 'Carrying', 'Failed ✗', 'Open']);
    expect(jobRows[3].textContent).toContain('Collect 3 glasses at Token Tap (2/3) — 35 Tickets');
    expect(container.textContent).toContain('Toolkit');
    expect(container.textContent).toContain('Cabinet Key');
    expect(container.textContent).toContain('Override Cards ×0');
    expect(container.textContent).not.toContain('Job Cash');
  });

  it('renders Items, Wearing and Disguises sections using the stealth overlay classes', () => {
    const { container } = mountModal();
    expect(container.findOne(el => el.classList.contains('stealth-overlay'))).toBeDefined();
    expect(container.findOne(el => el.classList.contains('stealth-panel'))).toBeDefined();
    const headings = container.findAll(el => el.tagName === 'H3').map(el => el.textContent);
    expect(headings).toEqual(['Items', 'Jobs', 'Wearing', 'Disguises']);
    expect(container.textContent).toContain('Cash');
  });

  it('disables Equip outside a restroom and shows the hint', () => {
    const { container, buttons } = mountModal(OUTSIDE);
    const equips = buttons.filter(b => b.textContent === 'Equip');
    expect(equips).toHaveLength(2);
    expect(equips.every(b => b.disabled)).toBe(true);
    expect(container.textContent).toContain('Change in a restroom');
  });

  it('equips an enabled disguise exactly once', () => {
    const { buttons, finish, container } = mountModal(INSIDE);
    const enabled = buttons.filter(b => b.textContent === 'Equip' && !b.disabled);
    expect(enabled).toHaveLength(1);
    enabled[0].click();
    enabled[0].click();
    expect(finish).toHaveBeenCalledExactlyOnceWith('chef_hat');
    expect(container.children).toHaveLength(0);
  });

  it('renders locked disguises as disabled buttons', () => {
    const { buttons } = mountModal(INSIDE);
    const locked = buttons.filter(b => b.textContent === '🔒 Locked — win it from a Prize Claw');
    expect(locked).toHaveLength(5);
    expect(locked.every(b => b.disabled)).toBe(true);
  });

  it('closes with null on Escape and from the Close button', () => {
    const { modal, finish, buttons } = mountModal();
    const close = buttons.find(b => b.textContent === 'Close (Esc / I)')!;
    expect(close).toBeDefined();
    modal.handleEscape();
    close.click();
    expect(finish).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('shows a WANTED badge on the worn outfit', () => {
    const { container } = createContainer();
    const state = shiftState();
    state.players[LOCAL_PLAYER_ID].wardrobe.wantedOutfitsThisShift.push('default');
    new InventoryModal().mount(container as unknown as HTMLElement,
      buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE), vi.fn());
    expect(container.textContent).toContain('WANTED');
  });
});

describe('HUD hint', () => {
  it('renders the stall hint and hides it when null', () => {
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);
    const state = shiftState();
    hud.update(state, LOCAL_PLAYER_ID, null, false, { hint: 'Press [I] to change disguise' });
    const hint = container.findOne(el => el.classList.contains('hud-hint'))!;
    expect(hint.textContent).toBe('Press [I] to change disguise');
    expect(hint.classList.contains('is-hidden')).toBe(false);
    hud.update(state, LOCAL_PLAYER_ID, null, false, { hint: null });
    expect(hint.textContent).toBe('');
    expect(hint.classList.contains('is-hidden')).toBe(true);
  });

  it('renders prompt lines one div each, muting disabled lines, and rebuilds only on change', () => {
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);
    const state = shiftState();
    const lines = [
      { text: '[Hold E] Open Panel — Needs the Cabinet Key', enabled: false },
      { text: '[Hold G] Skim', enabled: true },
    ];
    hud.update(state, LOCAL_PLAYER_ID, '[E] Play Snake', true, { hint: lines });
    const hint = container.findOne(el => el.classList.contains('hud-hint'))!;
    expect(hint.classList.contains('is-hidden')).toBe(false);
    expect(hint.children.map(c => c.textContent)).toEqual(lines.map(l => l.text));
    expect(hint.children.map(c => c.classList.contains('hud-hint-line--muted'))).toEqual([true, false]);
    const pill = container.findOne(el => el.classList.contains('hud-prompt'))!;
    expect(pill.classList.contains('hud-prompt--over-2-lines')).toBe(true);
    const builds = hint.replaceChildrenCalls;
    hud.update(state, LOCAL_PLAYER_ID, '[E] Play Snake', true, { hint: lines.map(l => ({ ...l })) });
    expect(hint.replaceChildrenCalls).toBe(builds);
    hud.update(state, LOCAL_PLAYER_ID, '[E] Play Snake', true, {
      hint: [{ ...lines[0], enabled: true }, lines[1]],
    });
    expect(hint.replaceChildrenCalls).toBe(builds + 1);
    expect(hint.children[0].classList.contains('hud-hint-line--muted')).toBe(false);
    hud.update(state, LOCAL_PLAYER_ID, null, false, { hint: [] });
    expect(hint.textContent).toBe('');
    expect(hint.classList.contains('is-hidden')).toBe(true);
    expect(pill.classList.contains('hud-prompt--over-2-lines')).toBe(false);
  });
});

describe('restroomChangeHint', () => {
  const baseWardrobe = () => createInitialState(() => 0.5).players[LOCAL_PLAYER_ID].wardrobe;
  const otherId = (Object.keys(DISGUISES) as (keyof typeof DISGUISES)[]).find(id => id !== 'default')!;
  const withOther = () => ({ ...baseWardrobe(), unlocked: [...baseWardrobe().unlocked, otherId] });

  it('is null outside a restroom', () => {
    expect(restroomChangeHint(false, withOther())).toBeNull();
  });
  it('is null in a restroom when only the default outfit is owned', () => {
    const wardrobe = baseWardrobe();
    expect(wardrobe.unlocked).toEqual(['default']);
    expect(restroomChangeHint(true, wardrobe)).toBeNull();
  });
  it('gives the change-key token in a restroom when another disguise is owned', () => {
    expect(restroomChangeHint(true, withOther())).toBe('Press [C] to change disguise');
  });
  it('shows the bound key once formatted', () => {
    const bindings = { ...DEFAULT_KEY_BINDINGS, changeDisguise: 'KeyV' };
    expect(formatPrompt(restroomChangeHint(true, withOther())!, bindings))
      .toBe('Press [V] to change disguise');
  });
});
