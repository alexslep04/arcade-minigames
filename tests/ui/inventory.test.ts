import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { TOOL_IDS } from '../../src/sim/equipment';
import type { GameState, ShiftJob } from '../../src/sim/types';
import { DISGUISES } from '../../src/sim/wardrobe';
import { buildFenceView } from '../../src/ui/fenceModel';
import { HudView } from '../../src/ui/hud';
import { buildInventoryView, restroomChangeHint } from '../../src/ui/inventoryModel';
import { InventoryModal } from '../../src/ui/inventoryModal';
import { DEFAULT_KEY_BINDINGS, formatPrompt } from '../../src/ui/keybinds';
import { createContainer } from './mockDom';
import { withTool } from '../sim/testHelpers';

const OUTSIDE = { insideRestroom: false, pursued: false };
const INSIDE = { insideRestroom: true, pursued: false };

function shiftState(): GameState {
  const state = createInitialState(() => 0.5);
  state.phase = 'shift';
  return withTool(state, LOCAL_PLAYER_ID, 'toolkit');
}

const JOBS: ShiftJob[] = [
  { id: 'job_0', type: 'repair', target: 7, status: 'done', progress: 0 },
  { id: 'job_1', type: 'clean_spill', target: 3, status: 'open', progress: 0 },
  { id: 'job_2', type: 'unjam_claw', target: 1, status: 'done', progress: 0 },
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
    expect(items.slice(2)).toEqual([]);
  });

  it('lists stored cash, tickets and counterfeits under the carried ones, only when there are any', () => {
    const state = shiftState();
    const { locker } = state.players[LOCAL_PLAYER_ID];
    const stored = () => rows(state).filter((r) => r.startsWith('In Your Locker'));
    expect(stored()).toEqual([]);
    locker.cashCents = 400;
    expect(stored()).toEqual(['In Your Locker $4.00']);
    locker.tickets = 1250;
    expect(rows(state)[2]).toBe(`In Your Locker $4.00 + ${(1250).toLocaleString()} Tickets`);
    locker.cashCents = 0;
    locker.tickets = 1;
    expect(stored()).toEqual(['In Your Locker 1 Ticket']);
    locker.counterfeits = 1500;
    expect(stored()).toEqual([`In Your Locker 1 Ticket + ${(1500).toLocaleString()} Counterfeit Tickets`]);
    locker.tickets = 0;
    locker.counterfeits = 1;
    expect(stored()).toEqual(['In Your Locker 1 Counterfeit Ticket']);
  });

  it("shows the vault's code while it works, and the deed among what is held", () => {
    const base: GameState = { ...createInitialState(() => 0.5), phase: 'shift' };
    const withHeist = (heist: Partial<GameState['heist']>): GameState => ({ ...base, heist: { ...base.heist, ...heist } });
    const works = 'Vault code: 4821 Works this shift only.';
    const code = `${works} It's a long run to the front doors. An espresso helps.`;
    expect(rows(base).join('|')).not.toContain('Vault code');
    expect(rows(withHeist({ code: '4821' }))).toContain(code);
    expect(rows(withHeist({ code: '4821', sealed: true })).join('|')).not.toContain('Vault code');
    // With an espresso already in him the player needs no telling.
    const drunk = withHeist({ code: '4821' });
    const me = drunk.players[LOCAL_PLAYER_ID];
    drunk.players = { ...drunk.players, [LOCAL_PLAYER_ID]: { ...me, barBuffs: { ...me.barBuffs, espressoActive: true } } };
    expect(rows(drunk)).toContain(works);

    const view = buildInventoryView(withHeist({ deed: 'hands' }), LOCAL_PLAYER_ID, OUTSIDE);
    expect(view.tools).toEqual([{ id: 'deed', label: 'The Deed', value: 'Carry the deed out of the front entrance' }]);
    expect(view.empty).toBe(false);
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
    ]);
  });

  it("lists the deed's perks that are on, after the upgrades", () => {
    const state = shiftState();
    state.upgrades.sticky_fingers = 2;
    const perks = (deed: Partial<GameState['deed']>) => {
      Object.assign(state.deed, deed);
      const items = rows(state);
      expect(items[2]).toBe('Sticky Fingers Lv 2/2');
      return items.slice(3);
    };
    expect(perks({})).toEqual([]);
    expect(perks({ payments: 1 })).toEqual(['Deed Perk Your first 3 games each shift are free']);
    const three = [
      'Deed Perk Your first 3 games each shift are free',
      'Deed Perk +25% job pay',
      'Deed Perk The first catch each shift brings no following guard',
    ];
    expect(perks({ payments: 3 })).toEqual(three);
    expect(perks({ owner: 'stolen' })).toEqual([...three, 'Deed Perk The arcade is yours']);
  });

  it('lists every active soda and drink, and drops one that has run out', () => {
    const state = shiftState();
    state.timeRemainingSeconds = 300;
    const { barBuffs } = state.players[LOCAL_PLAYER_ID];
    Object.assign(barBuffs, {
      doubleShotActive: true, coldBrewActive: true, loungeLizardEndsAtSeconds: 200, highRollerBetsLeft: 3,
      vending: { soda: 'glow_grape', endsAtSeconds: 260 },
    });
    expect(rows(state).slice(2)).toEqual([
      'Double Shot active this shift',
      'Cold Brew active this shift',
      'Lounge Lizard Lounging customers are distracted',
      'High Roller 3 bets',
      'Glow Grape Hidden finds glint from 10 m',
    ]);
    state.timeRemainingSeconds = 150;
    barBuffs.highRollerBetsLeft = 0;
    expect(rows(state).slice(2)).toEqual(['Double Shot active this shift', 'Cold Brew active this shift']);
    barBuffs.vending = { soda: 'lucky_lime', endsAtSeconds: 260 };
    expect(rows(state).at(-1)).toBe('Lucky Lime Your next arcade play pays +10% tickets');
  });

  it('the card count goes to Pockets, never to an items row', () => {
    const state = shiftState();
    const cards = () => buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).pockets.overrideCards;
    expect(cards()).toBe(0);
    state.players[LOCAL_PLAYER_ID].staff.overrideCards = 1;
    expect(cards()).toBe(1);
    expect(rows(state).join('|')).not.toContain('Override');
  });

  it('Toolkit/Cabinet Key no longer appear in items', () => {
    const state = shiftState();
    const labels = buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).items.map(r => r.label);
    expect(labels).toEqual(['Cash', 'Tickets']);
  });

  it('lists only the one held tool, each with its line', () => {
    const tools = (state: GameState) => buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).tools;
    const none = createInitialState(() => 0.5);
    none.phase = 'shift';
    expect(tools(none)).toEqual([]);
    expect(TOOL_IDS.map((tool) => tools(withTool(none, LOCAL_PLAYER_ID, tool)))).toEqual([
      [{ id: 'cabinetKey', label: 'Cabinet Key', value: 'Opens panels and pulls hoppers — return to the key board' }],
      [{ id: 'toolkit', label: 'Toolkit', value: 'Repairs cabinets, unjams claws, boosts and wipes — return to the maintenance room' }],
      [{ id: 'mop', label: 'Mop', value: 'Cleans spills — return to the maintenance room' }],
      [{ id: 'skimmer', label: 'Skimmer', value: "Empties coin boxes into your pocket — contraband if you're caught" }],
      [{ id: 'jukeboxKey', label: 'Jukebox Key', value: 'Opens the jukebox for repairs — return to the key board' }],
      [{ id: 'plunger', label: 'Plunger', value: 'Unclogs toilets — return to the maintenance room' }],
      [{ id: 'wireClippers', label: 'Wire Clippers', value: "Cuts wires — contraband if you're caught" }],
      [{ id: 'repairKit', label: 'Electrical Kit', value: 'Restores the power after a cut — return to the maintenance room' }],
    ]);
  });

  it('lists carried glasses and job items, with where they go', () => {
    const state = createInitialState(() => 0.5);
    state.phase = 'shift';
    const carrying = (type: ShiftJob['type'], progress: number) => {
      state.jobs.list = [{ id: 'job_0', type, target: 0, status: 'open', progress }];
      return buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE);
    };
    expect(carrying('take_trash', 0)).toMatchObject({ tools: [], empty: true });
    const items = [
      ['collect_glasses', 2, 'glasses', 'Glasses 2/3', 'Bring all 3 glasses to the bartender (2/3)'],
      ['take_trash', 1, 'trash', 'Trash Bag', 'Take the trash bag to the garbage disposal in the maintenance room'],
      ['restock_vending', 1, 'crate', 'Drinks Crate', 'Bring the crate to the SOLD OUT Fizz-O-Matic'],
      ['refill_soap', 1, 'soap', 'Soap Refill', 'Bring the refill to the empty soap dispenser'],
    ] as const;
    for (const [type, progress, id, label, value] of items) {
      expect(carrying(type, progress)).toMatchObject({ tools: [{ id, label, value }], empty: false });
    }
  });

  it('unowned disguises are omitted', () => {
    const state = shiftState();
    const view = () => buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE).disguises;
    expect(view().map(d => d.id)).toEqual(['default']);
    state.players[LOCAL_PLAYER_ID].wardrobe.unlocked.push('chef_hat');
    expect(view().map(d => d.id)).toEqual(['default', 'chef_hat']);
    expect(view().every(d => !('owned' in d))).toBe(true);
  });

  it('a freshly started run has 4 jobs and still empty pockets (jobs are not pocket content)', () => {
    const state = createInitialState(() => 0.5);
    expect(state.jobs.list).toHaveLength(4);
    expect(buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).empty).toBe(true);
    state.phase = 'shift';
    expect(buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).empty).toBe(true);
  });

  it('empty is true when no tools, no cards, no hot loot, and only the default uniform', () => {
    const bare = () => {
      const state = createInitialState(() => 0.5);
      state.phase = 'shift';
      state.jobs.list = [];
      return state;
    };
    const empty = (state: GameState) => buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).empty;
    const base = bare();
    base.players[LOCAL_PLAYER_ID].cashCents = 500;
    base.tickets = 40;
    expect(empty(base)).toBe(true);

    expect(empty(withTool(bare(), LOCAL_PLAYER_ID, 'mop'))).toBe(false);
    const cards = bare();
    cards.players[LOCAL_PLAYER_ID].staff.overrideCards = 1;
    expect(empty(cards)).toBe(false);
    const disguised = bare();
    disguised.players[LOCAL_PLAYER_ID].wardrobe.unlocked.push('chef_hat');
    expect(empty(disguised)).toBe(false);
    const lootCash = bare();
    lootCash.players[LOCAL_PLAYER_ID].crime.stolenCashCents = 100;
    expect(empty(lootCash)).toBe(false);
    const lootTickets = bare();
    lootTickets.players[LOCAL_PLAYER_ID].crime.stolenTickets = 5;
    expect(empty(lootTickets)).toBe(false);
  });

  it('never lists any coins, with or without cards', () => {
    const state = shiftState();
    expect(rows(state).join('|')).not.toContain('Coins');
    state.players[LOCAL_PLAYER_ID].staff.overrideCards = 2;
    expect(rows(state).join('|')).not.toContain('Coins');
  });

  it('lists the 4 shift jobs with their statuses', () => {
    const state = shiftState();
    state.jobs.list = JOBS.map((job) => ({ ...job }));
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE);
    expect(view.jobs.map((j) => j.status)).toEqual(['done', 'open', 'done', 'open']);
    expect(view.jobs[2].label).toBe('Unjam Prize Claw 2 — $3.00 · Needs: Toolkit');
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

  it('allows owned, non-equipped disguises anywhere in a restroom during the shift and lists owned ones in order', () => {
    const state = shiftState();
    const wardrobe = state.players[LOCAL_PLAYER_ID].wardrobe;
    wardrobe.unlocked.push('chef_hat');
    wardrobe.wantedOutfitsThisShift.push('chef_hat');
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE);
    expect(view.equipHint).toBeNull();
    expect(view.disguises.map(d => d.id)).toEqual(['default', 'chef_hat']);
    const chef = view.disguises.find(d => d.id === 'chef_hat')!;
    expect(chef).toMatchObject({ equipped: false, wanted: true, canEquip: true });
    expect(view.disguises.find(d => d.id === 'default')).toMatchObject({ equipped: true, canEquip: false });
  });

  it('with the deed in hand no outfit is tagged clean: any put on is wanted at once', () => {
    const state = shiftState();
    state.players[LOCAL_PLAYER_ID].wardrobe.unlocked.push('chef_hat');
    const wanted = () => buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE).disguises.map(d => d.wanted);
    expect(wanted()).toEqual([false, false]);
    state.heist = { ...state.heist, dialsOpen: 3, deed: 'hands' };
    expect(wanted()).toEqual([true, true]);
    expect(buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE).outfit.wanted).toBe(true);
  });

  it('the inventory lists uniform and carried, then "2 more in your locker"', () => {
    const state = shiftState();
    const me = state.players[LOCAL_PLAYER_ID];
    me.wardrobe.unlocked.push('trench_coat', 'chef_hat', 'neon_shades');
    me.locker.disguises.push('trench_coat', 'neon_shades');
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE);
    expect(view.disguises.map(d => d.id)).toEqual(['default', 'chef_hat']);
    expect(view.disguisesInLocker).toBe(2);
    expect(view.disguises.find(d => d.id === 'chef_hat')).toMatchObject({ canEquip: true });

    const { container } = createContainer();
    new InventoryModal().mount(container as unknown as HTMLElement, view, 'I', vi.fn());
    const section = container.findAll(el => el.classList.contains('inventory-section'))
      .find(el => el.children[0].textContent === 'Disguises')!;
    expect(section.textContent).toContain(DISGUISES.chef_hat.name);
    expect(section.textContent).not.toContain(DISGUISES.trench_coat.name);
    expect(section.textContent).toContain('2 more in your locker');

    // Nothing in the locker: no line; everything in the locker: only the uniform is listed.
    me.locker.disguises.length = 0;
    expect(buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE).disguisesInLocker).toBe(0);
    const bare = createContainer();
    new InventoryModal().mount(bare.container as unknown as HTMLElement,
      buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE), 'I', vi.fn());
    expect(bare.container.textContent).not.toContain('in your locker');
    me.locker.disguises.push('trench_coat', 'chef_hat', 'neon_shades');
    const allStored = buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE);
    expect(allStored.disguises.map(d => d.id)).toEqual(['default']);
    expect(allStored.disguisesInLocker).toBe(3);
  });

  it('only a carried disguise makes the inventory non-empty', () => {
    const state = createInitialState(() => 0.5);
    state.phase = 'shift';
    const me = state.players[LOCAL_PLAYER_ID];
    me.wardrobe.unlocked.push('chef_hat');
    me.locker.disguises.push('chef_hat');
    expect(buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).empty).toBe(true);
    me.locker.disguises.length = 0;
    expect(buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).empty).toBe(false);
  });

  it('never allows equipping outside the shift phase', () => {
    const state = shiftState();
    state.phase = 'pre_shift';
    state.players[LOCAL_PLAYER_ID].wardrobe.unlocked.push('chef_hat');
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, INSIDE);
    expect(view.disguises.every(d => !d.canEquip)).toBe(true);
  });
});

describe('HUD toasts over an open window', () => {
  it('sit outside the HUD layer, marked, and hide with the HUD', () => {
    vi.stubGlobal('window', { setTimeout: vi.fn(() => 1), clearTimeout: vi.fn() });
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);
    const layer = container.children.find((el) => el.classList.contains('hud-toast-container'))!;
    hud.showToast('plain');
    hud.showToast('notice', 8000, { overWindows: true });
    expect(layer.children.map((t) => t.classList.contains('hud-toast--over-windows'))).toEqual([false, true]);
    hud.clearWindowNotices();
    expect(layer.children.map((t) => t.textContent)).toEqual(['plain']);
    hud.setVisible(false);
    expect(layer.classList.contains('is-hidden')).toBe(true);
    hud.unmount();
    expect(container.children).toHaveLength(0);
    vi.unstubAllGlobals();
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
    modal.mount(container as unknown as HTMLElement, buildInventoryView(state, LOCAL_PLAYER_ID, ctx), 'I', finish);
    const buttons = container.findAll(el => el.tagName === 'BUTTON');
    return { container, modal, finish, buttons };
  }

  it('renders a Jobs section with 4 rows and their statuses', () => {
    const { container } = createContainer();
    const state = shiftState();
    state.jobs.list = JOBS.map((job) => ({ ...job }));
    new InventoryModal().mount(container as unknown as HTMLElement,
      buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE), 'I', vi.fn());
    const jobRows = container.findAll(el => el.classList.contains('inventory-job'));
    expect(jobRows).toHaveLength(4);
    expect(jobRows.map(r => r.children[1].textContent)).toEqual(['Done ✓', 'Open', 'Done ✓', 'Open']);
    expect(jobRows[3].textContent).toContain('Collect 3 glasses in the Token Tap and hand them to the bartender (2/3) — $3.00');
    expect(container.textContent).toContain('Toolkit');
    expect(container.textContent).not.toContain('Override Card');
    expect(container.textContent).not.toContain('Arcade Coins');
  });

  it('lists the Restore Power job below the four, EXTRA while open and done after', () => {
    const cut = dispatch(
      withTool({ ...createInitialState(() => 0.5), phase: 'shift' }, LOCAL_PLAYER_ID, 'wireClippers'),
      { type: 'POWER_CUT', playerId: LOCAL_PLAYER_ID });
    const rows = (state: GameState) => {
      const { container } = createContainer();
      new InventoryModal().mount(container as unknown as HTMLElement,
        buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE), 'I', vi.fn());
      return container.findAll(el => el.classList.contains('inventory-job')).map(r => r.children.map(c => c.textContent));
    };
    const label = 'Restore Power: use the main power panel in the basement electrical room (pass included) — $3.00 · Needs: Electrical Kit';
    expect(rows(cut)).toHaveLength(5);
    expect(rows(cut)[4]).toEqual([label, 'EXTRA']);
    const done = { ...cut, jobs: { ...cut.jobs, list: cut.jobs.list.map((j) =>
      (j.type === 'restore_power' ? { ...j, status: 'done' as const } : j)) } };
    expect(rows(done)[4]).toEqual([label, 'Done ✓']);
    // A worker did it: it is gone.
    expect(rows(dispatch(cut, { type: 'POWER_RESTORED' }))).toHaveLength(4);
  });

  it('renders Outfit, Disguises, Tools, Items and Jobs sections in order using the stealth overlay classes', () => {
    const { container } = mountModal();
    expect(container.findOne(el => el.classList.contains('stealth-overlay'))).toBeDefined();
    expect(container.findOne(el => el.classList.contains('stealth-panel'))).toBeDefined();
    const headings = container.findAll(el => el.tagName === 'H3').map(el => el.textContent);
    expect(headings).toEqual(['Outfit', 'Disguises', 'Tools', 'Items', 'Jobs']);
    expect(container.textContent).toContain('Cash');
    expect(container.textContent).not.toContain('Your pockets are empty.');
  });

  it('hides empty sections and says the pockets are empty', () => {
    const { container } = createContainer();
    const state = createInitialState(() => 0.5);
    new InventoryModal().mount(container as unknown as HTMLElement,
      buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE), 'I', vi.fn());
    const headings = container.findAll(el => el.tagName === 'H3').map(el => el.textContent);
    expect(headings).toEqual(['Outfit', 'Disguises', 'Items', 'Jobs']);
    expect(container.textContent).toContain('Your pockets are empty.');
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
    expect(finish).toHaveBeenCalledExactlyOnceWith({ kind: 'equip', id: 'chef_hat' });
    expect(container.children).toHaveLength(0);
  });

  it('renders no rows or buttons for unowned disguises', () => {
    const { container, buttons } = mountModal(INSIDE);
    expect(buttons.map(b => b.textContent)).toEqual(['Equip', 'Equip', 'Close (Esc / I)']);
    expect(container.textContent).not.toContain('Locked');
  });

  it('closes with null on Escape and from the Close button', () => {
    const { modal, finish, buttons } = mountModal();
    const close = buttons.find(b => b.textContent === 'Close (Esc / I)')!;
    expect(close).toBeDefined();
    modal.handleEscape();
    close.click();
    expect(finish).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('names the live Inventory key on the close button', () => {
    const { container } = createContainer();
    new InventoryModal().mount(container as unknown as HTMLElement,
      buildInventoryView(shiftState(), LOCAL_PLAYER_ID, OUTSIDE), 'Tab', vi.fn());
    const labels = container.findAll(el => el.tagName === 'BUTTON').map(b => b.textContent);
    expect(labels).toContain('Close (Esc / Tab)');
    expect(labels).not.toContain('Close (Esc / I)');
  });

  it('focuses Close without scrolling, so a tall Inventory opens at the top', () => {
    const { container, buttons } = mountModal();
    const close = buttons.at(-1)!;
    expect(container.ownerDocument.activeElement).toBe(close);
    expect(close.focusOptions).toEqual({ preventScroll: true });
  });

  it('shows a WANTED badge on the worn outfit', () => {
    const { container } = createContainer();
    const state = shiftState();
    state.players[LOCAL_PLAYER_ID].wardrobe.wantedOutfitsThisShift.push('default');
    new InventoryModal().mount(container as unknown as HTMLElement,
      buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE), 'I', vi.fn());
    expect(container.textContent).toContain('WANTED');
  });
});

describe('Pockets (V3C)', () => {
  const bare = (phase: GameState['phase'] = 'shift') => {
    const state = createInitialState(() => 0.5);
    state.phase = phase;
    return state;
  };
  const carrying = (state: GameState, plushies = 0, ...cents: number[]) => {
    state.players[LOCAL_PLAYER_ID].pockets = {
      wallets: cents.map((cashCents, n) => ({ id: `wallet_1_${n}`, cashCents })),
      plushies,
      securityKeys: [],
      radios: 0,
      counterfeits: 0,
    };
    return state;
  };
  const view = (state: GameState) => buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE);
  const mount = (state: GameState) => {
    const { container } = createContainer();
    const finish = vi.fn();
    const modal = new InventoryModal();
    modal.mount(container as unknown as HTMLElement, view(state), 'I', finish);
    const buttons = container.findAll(el => el.tagName === 'BUTTON');
    const headings = () => container.findAll(el => el.tagName === 'H3').map(el => el.textContent);
    return { container, modal, finish, buttons, headings };
  };

  it('shows Pockets after Tools, and hides it when nothing is carried', () => {
    const state = carrying(withTool(bare(), LOCAL_PLAYER_ID, 'mop'), 0, 725);
    expect(mount(state).headings()).toEqual(['Outfit', 'Disguises', 'Tools', 'Pockets', 'Items', 'Jobs']);
    expect(mount(bare()).headings()).not.toContain('Pockets');
  });

  it('labels a wallet with its cash and offers Return (disabled, with hint) and Empty', () => {
    const state = carrying(bare(), 0, 725);
    expect(view(state).pockets.wallets)
      .toEqual([{ id: 'wallet_1_0', label: 'Lost Wallet — $7.25 inside', canEmpty: true }]);
    const { container, buttons } = mount(state);
    const button = (text: string) => buttons.find(b => b.textContent === text)!;
    expect(button('Return').disabled).toBe(true);
    expect(button('Empty').disabled).toBe(false);
    expect(container.textContent).toContain('Lost Wallet — $7.25 inside');
    expect(container.textContent).toContain('Return it at the Lost & Found');
  });

  it('disables Empty outside a shift', () => {
    const state = carrying(bare('pre_shift'), 0, 725);
    expect(view(state).pockets.wallets[0].canEmpty).toBe(false);
    const { buttons, finish } = mount(state);
    const empty = buttons.find(b => b.textContent === 'Empty')!;
    expect(empty.disabled).toBe(true);
    empty.click();
    expect(finish).not.toHaveBeenCalled();
  });

  it('before a shift, says when a wallet can be used instead of where', () => {
    const before = mount(carrying(bare('pre_shift'), 0, 725)).container.textContent;
    expect(before).toContain('Once your shift starts');
    expect(before).not.toContain('Lost & Found');
    expect(mount(carrying(bare(), 0, 725)).container.textContent).not.toContain('Once your shift starts');
  });

  it('lists plushies as one row with a count', () => {
    const { container, buttons } = mount(carrying(bare(), 2));
    expect(container.textContent).toContain('Claw Plushie ×2');
    expect(container.textContent).toContain('Dez pays $2.00 each');
    expect(buttons.filter(b => b.textContent === 'Return' || b.textContent === 'Empty')).toHaveLength(0);
  });

  it('lists carried counterfeits with what they are for, and not those in the locker among the pockets', () => {
    const state = bare();
    const { pockets, locker } = state.players[LOCAL_PLAYER_ID];
    locker.counterfeits = 400;
    expect(view(state).empty).toBe(true);
    expect(mount(state).headings()).not.toContain('Pockets');
    pockets.counterfeits = 1500;
    expect(view(state).empty).toBe(false);
    const { container, headings } = mount(state);
    expect(headings()).toContain('Pockets');
    expect(container.textContent).toContain(`Counterfeit Tickets ×${(1500).toLocaleString()}`);
    expect(container.textContent).toContain('Buy upgrades with them. They never count toward quota.');
  });

  it('a wallet or plushie means the inventory is not empty', () => {
    expect(view(bare()).empty).toBe(true);
    expect(view(carrying(bare(), 0, 500)).empty).toBe(false);
    expect(view(carrying(bare(), 1)).empty).toBe(false);
  });

  it('Empty finishes with that wallet id', () => {
    const { buttons, finish, container } = mount(carrying(bare(), 0, 500, 700));
    const empties = buttons.filter(b => b.textContent === 'Empty');
    empties[1].click();
    empties[1].click();
    expect(finish).toHaveBeenCalledExactlyOnceWith({ kind: 'empty', walletId: 'wallet_1_1' });
    expect(container.children).toHaveLength(0);
  });

  it('the Inventory lists carried keys under Pockets', () => {
    const state = bare();
    state.shift = 2;
    state.players[LOCAL_PLAYER_ID].pockets.securityKeys = [{ shift: 2 }, { shift: 1 }];
    state.players[LOCAL_PLAYER_ID].locker.securityKeys = [{ shift: 1 }];
    expect(view(state).pockets.keys).toEqual(['Security Keycard (valid)', 'Security Keycard (expired)']);
    expect(view(state).empty).toBe(false);
    const { container, headings } = mount(state);
    expect(headings()).toContain('Pockets');
    const pockets = container.findAll(el => el.classList.contains('inventory-section'))
      .find(el => el.children[0].textContent === 'Pockets')!;
    expect(pockets.findAll(el => el.classList.contains('inventory-row')).map(el => el.textContent))
      .toEqual(['Security Keycard (valid)', 'Security Keycard (expired)']);
    // A key is only listed: nothing to press.
    expect(pockets.findAll(el => el.tagName === 'BUTTON')).toEqual([]);
    // Keys in the locker only: nothing in the pockets.
    state.players[LOCAL_PLAYER_ID].pockets.securityKeys = [];
    expect(view(state).pockets.keys).toEqual([]);
    expect(view(state).empty).toBe(true);
    expect(mount(state).headings()).not.toContain('Pockets');
  });

  it('Escape still closes with null and Close keeps the focus', () => {
    const { modal, finish, buttons, container } = mount(carrying(bare(), 1, 500));
    expect(container.ownerDocument.activeElement).toBe(buttons.at(-1));
    modal.handleEscape();
    expect(finish).toHaveBeenCalledExactlyOnceWith(null);
  });
});

describe('the Technician Override Card (V5A)', () => {
  /** A started shift in which Dez has sold one card for the player's $10. */
  function boughtFromDez(cardsBefore = 0): GameState {
    const start = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
    const me = start.players[LOCAL_PLAYER_ID];
    me.cashCents = 1000;
    me.staff.overrideCards = cardsBefore;
    const deal = buildFenceView(start, LOCAL_PLAYER_ID, false).buy.find((d) => d.key === 'card')!;
    return dispatch(start, { ...deal.action, playerId: LOCAL_PLAYER_ID, guardSees: false });
  }
  function open(state: GameState) {
    const { container } = createContainer();
    new InventoryModal().mount(container as unknown as HTMLElement,
      buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE), 'I', vi.fn());
    return container;
  }
  const section = (container: ReturnType<typeof open>, heading: string): string =>
    container.findAll(el => el.classList.contains('inventory-section'))
      .find(el => el.children[0].textContent === heading)?.textContent ?? '';

  it('a card bought from Dez shows in Pockets under the name he sold it by', () => {
    const container = open(boughtFromDez());
    expect(section(container, 'Pockets')).toContain('Technician Override Card ×1');
    expect(section(container, 'Pockets')).toContain('Boosts a game or wipes its record; use with the Toolkit');
    expect(section(container, 'Items')).not.toContain('Override');
    expect(container.textContent).not.toContain('Your pockets are empty.');
  });

  it('a second card makes one row of ×2', () => {
    const container = open(boughtFromDez(1));
    const cards = container.findAll(el => el.classList.contains('inventory-row'))
      .filter(el => el.textContent.includes('Override Card'));
    expect(cards.map(el => el.children[0].textContent)).toEqual(['Technician Override Card ×2']);
  });

  it('has no row, and no Pockets of its own, without a card', () => {
    const state = createInitialState(() => 0.5);
    expect(buildInventoryView(state, LOCAL_PLAYER_ID, OUTSIDE).pockets.overrideCards).toBe(0);
    expect(section(open(state), 'Pockets')).toBe('');
  });
});

describe('HUD at $0', () => {
  it('never says the player is out of funds', () => {
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);
    const state = shiftState();
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    hud.update(state, LOCAL_PLAYER_ID, null, false);
    expect(container.textContent).not.toMatch(/out of funds/i);
    expect(container.findOne(el => el.classList.contains('hud-bankrupt-banner'))).toBeFalsy();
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
      { text: '[Hold E] Open Panel — Needs the Cabinet Key, Toolkit or Skimmer', enabled: false },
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
  const basePlayer = () => createInitialState(() => 0.5).players[LOCAL_PLAYER_ID];
  const otherId = (Object.keys(DISGUISES) as (keyof typeof DISGUISES)[]).find(id => id !== 'default')!;
  const withOther = () => {
    const player = basePlayer();
    return { ...player, wardrobe: { ...player.wardrobe, unlocked: [...player.wardrobe.unlocked, otherId] } };
  };

  it('is null outside a restroom', () => {
    expect(restroomChangeHint(false, withOther())).toBeNull();
  });
  it('is null in a restroom when only the default outfit is owned', () => {
    const player = basePlayer();
    expect(player.wardrobe.unlocked).toEqual(['default']);
    expect(restroomChangeHint(true, player)).toBeNull();
  });
  it('gives the change-key token in a restroom when another disguise is owned', () => {
    expect(restroomChangeHint(true, withOther())).toBe('Press [C] to change disguise');
  });
  it('the restroom hint shows with one or two carried', () => {
    const player = basePlayer();
    for (const carried of [['chef_hat'], ['chef_hat', 'trench_coat']] as const) {
      const wardrobe = { ...player.wardrobe, unlocked: ['default' as const, ...carried] };
      expect(restroomChangeHint(true, { ...player, wardrobe })).toBe('Press [C] to change disguise');
    }
  });
  it('is null in a restroom when the only other disguise is in the locker', () => {
    const player = withOther();
    expect(restroomChangeHint(true, { ...player, locker: { ...player.locker, disguises: [otherId] } })).toBeNull();
  });
  it('shows the bound key once formatted', () => {
    const bindings = { ...DEFAULT_KEY_BINDINGS, changeDisguise: 'KeyV' };
    expect(formatPrompt(restroomChangeHint(true, withOther())!, bindings))
      .toBe('Press [V] to change disguise');
  });
});
