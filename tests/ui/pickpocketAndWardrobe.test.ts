import { expect, it, vi } from 'vitest';
import { PickpocketMinigame } from '../../src/minigames/pickpocket';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { PICKPOCKET_BAND_PERCENT, guardBarZones, pickpocketMarkerSpeed, pickpocketZones } from '../../src/sim/crime';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { NpcPocket } from '../../src/sim/types';
import {
  choosePickpocketTarget,
  GUARD_LIFT_BUSTED_TOAST,
  GUARD_LIFTED_PROMPT,
  guardLiftOutcome,
  pickpocketTargetEmpty,
  pickpocketPrompt,
} from '../../src/stealthFlow';
import { HudView } from '../../src/ui/hud';
import { DISGUISES, wearableDisguises } from '../../src/sim/wardrobe';
import { WardrobeModal } from '../../src/ui/wardrobeModal';
import { createContainer } from './mockDom';
import { mockSound } from '../minigames/sfxHarness';

function setup() {
  const { doc, container } = createContainer();
  const view = new EventTarget();
  Object.assign(doc, { defaultView: view });
  const stop = () => view.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Space' }));
  return { container, host: container as unknown as HTMLElement, stop };
}

const options = { pocket: { kind: 'tickets' as const, amount: 100 } as NpcPocket, distracted: false, stickyFingersLevel: 0 };
/** A customer lift with the flat test options. */
const lift = ({ pocket, distracted, stickyFingersLevel }: typeof options) =>
  ({ target: { kind: 'customer' as const, pocket, distracted }, stickyFingersLevel });

it.each([0, 1, 2])('awards the centre prize once at level %i', (stickyFingersLevel) => {
  const { host, stop } = setup();
  const finish = vi.fn();
  const game = new PickpocketMinigame(mockSound(), lift({ ...options, stickyFingersLevel }), finish);
  game.mount(host);
  game.update(50 / pickpocketZones(false, stickyFingersLevel).markerSpeed);
  stop();
  game.handleEscape();
  stop();
  expect(finish).toHaveBeenCalledExactlyOnceWith(50);
});

it.each([
  // Normal sweep 140%/s: 25% bands are 28-44% and 56-72%.
  [false, 0, 35 / 140, 25],
  [false, 0, 50 / 140, 50],
  [false, 0, 135 / 140, 25], // on the return sweep at 65%
  [false, 0, 20 / 140, 0],
  // Level 2 sweeps 98%/s: bands are 17-41% and 59-83%.
  [false, 2, 20 / 98, 25],
  // Distracted sweep 90%/s: bands are 18-34% and 66-82%.
  [true, 0, 25 / 90, 25],
  [true, 0, 40 / 90, 50],
])('times a grab (distracted %s, level %i, %fs) to %i%%', (distracted, stickyFingersLevel, seconds, prize) => {
  const { host, stop } = setup();
  const finish = vi.fn();
  const game = new PickpocketMinigame(mockSound(), lift({ ...options, distracted, stickyFingersLevel }), finish);
  game.mount(host);
  game.update(seconds);
  stop();
  expect(finish).toHaveBeenCalledExactlyOnceWith(prize);
});

it.each([
  [{ kind: 'cash' as const, amount: 150 }, false, 'Pickpocket / $1.50'],
  [{ kind: 'tickets' as const, amount: 37 }, true, 'Pickpocket / 37 tickets (Distracted)'],
])('titles the lift with what is left in the pocket it takes from (%o)', (pocket, distracted, title) => {
  const { host, container } = setup();
  const game = new PickpocketMinigame(mockSound(), lift({ ...options, pocket, distracted }), vi.fn());
  game.mount(host);
  expect(container.findOne(el => el.tagName === 'STRONG')?.textContent).toBe(title);
  game.unmount();
});

it('labels the zones and widens them for distracted targets', () => {
  for (const distracted of [false, true]) {
    const { host, stop, container } = setup();
    const finish = vi.fn();
    const game = new PickpocketMinigame(mockSound(), lift({ ...options, distracted }), finish);
    game.mount(host);
    const track = container.findOne(el => el.className === 'pocket-track')!;
    expect(track.children.slice(0, 5).map(el => el.textContent)).toEqual(['Busted', '25%', '50%', '25%', 'Busted']);
    expect(track.children[0].style.width).toBe(distracted ? '18%' : '28%');
    expect(track.children[2].style.width).toBe(distracted ? '32%' : '12%');
    // One 0.6 s step: the press counts the last 50 ms swept, 77–84 % (Busted) or 49.5–54 % (centre).
    game.update(0.6);
    stop();
    expect(finish).toHaveBeenCalledWith(distracted ? 50 : 0);
  }
});

it.each([
  [1, ['', '25%', '50%', '25%', '']],
  [2, ['', '25%', '50%', '25%', '']],
])('drops labels from zones too narrow to hold them (distracted, level %i)', (stickyFingersLevel, labels) => {
  const { host, container } = setup();
  const game = new PickpocketMinigame(mockSound(), lift({ ...options, distracted: true, stickyFingersLevel }), vi.fn());
  game.mount(host);
  const spans = container.findOne(el => el.className === 'pocket-track')!.children.slice(0, 5);
  expect(spans.map(el => el.textContent)).toEqual(labels);
  expect(spans.reduce((sum, el) => sum + parseFloat(el.style.width!), 0)).toBeCloseTo(100);
  game.unmount();
});

it("zoneScale doubles a customer lift's zones; a guard's zones come as given", () => {
  const widths = (target: ReturnType<typeof lift>['target'] | { kind: 'guard'; zones: ReturnType<typeof guardBarZones> }, zoneScale?: number) => {
    const { host, container } = setup();
    const game = new PickpocketMinigame(mockSound(), { target, stickyFingersLevel: 0, zoneScale }, vi.fn());
    game.mount(host);
    // The marker is the last child.
    const spans = container.findOne(el => el.className === 'pocket-track')!.children.slice(0, -1);
    const result = spans.map(el => parseFloat(el.style.width!));
    game.unmount();
    return result;
  };
  const { target } = lift(options);
  expect(widths(target)).toEqual([28, 16, 12, 16, 28]);
  expect(widths(target, 2)).toEqual([6, 32, 24, 32, 6]);
  const guard = { kind: 'guard' as const, zones: guardBarZones(0, 2) };
  expect(widths(guard)).toEqual([22, 16, 6, 12, 6, 16, 22]);
  expect(widths(guard, 2)).toEqual(widths(guard));
});

it('slows the marker with Sticky Fingers', () => {
  for (const [stickyFingersLevel, left] of [[0, 14], [2, 9.8]]) {
    const { host, container } = setup();
    const game = new PickpocketMinigame(mockSound(), lift({ ...options, stickyFingersLevel }), vi.fn());
    game.mount(host);
    game.update(0.1);
    const track = container.findOne(el => el.className === 'pocket-track')!;
    expect(parseFloat((track.children[5].style as unknown as { left: string }).left)).toBeCloseTo(left);
    game.unmount();
  }
});

it('Steady Cola slows the pickpocket marker by 15%', () => {
  const customer = { kind: 'customer' as const, pocket: options.pocket, distracted: false };
  for (const target of [customer, { kind: 'guard' as const, zones: guardBarZones(0) }]) {
    const markerAt = (markerSpeedScale?: number) => {
      const { host, container } = setup();
      const game = new PickpocketMinigame(mockSound(), { target, stickyFingersLevel: 0, markerSpeedScale }, vi.fn());
      game.mount(host);
      game.update(0.1);
      const { left } = container.findOne(el => el.className === 'pocket-track')!.children.at(-1)!
        .style as unknown as { left: string };
      game.unmount();
      return parseFloat(left);
    };
    expect(markerAt()).toBeGreaterThan(5);
    expect(markerAt(0.85)).toBeCloseTo(markerAt() * 0.85);
  }
});

it('cancels without a theft and unmounts silently', () => {
  const { host, stop } = setup();
  const finish = vi.fn();
  const game = new PickpocketMinigame(mockSound(), lift(options), finish);
  game.mount(host);
  game.handleEscape();
  game.mount(host);
  game.unmount();
  stop();
  expect(finish).toHaveBeenCalledExactlyOnceWith(null);
});

it('shows unlocked outfits, status, privacy warnings and ignores stale choices', () => {
  const { host, container } = setup();
  const finish = vi.fn();
  const modal = new WardrobeModal();
  const state = createInitialState();
  const wardrobe = state.players[LOCAL_PLAYER_ID].wardrobe;
  wardrobe.unlocked.push('chef_hat');
  wardrobe.wantedOutfitsThisShift.push('default');
  const wearable = ['default', 'chef_hat'] as const;
  modal.mount(host, { wardrobe, wearable: [...wearable], inStall: true, doorOpen: true, witnessed: false }, finish);
  expect(container.textContent).toContain('Door open');
  expect(container.textContent).toContain('WANTED');
  expect(container.textContent).toContain('Clean');
  const buttons = container.findAll(el => el.tagName === 'BUTTON');
  expect(buttons).toHaveLength(3);
  expect(buttons[0].disabled).toBe(true);
  buttons[1].click();
  expect(finish).toHaveBeenCalledExactlyOnceWith('chef_hat');
  modal.mount(host, { wardrobe, wearable: [...wearable], inStall: true, doorOpen: false, witnessed: true }, finish);
  expect(container.textContent).toContain('Witness');
  buttons[1].click();
  modal.handleEscape();
  expect(finish.mock.calls).toEqual([['chef_hat'], [null]]);
});

it('with the deed in hand the wardrobe calls no outfit clean', () => {
  const { host, container } = setup();
  const { wardrobe } = createInitialState().players[LOCAL_PLAYER_ID];
  wardrobe.unlocked.push('chef_hat');
  for (const [inStall, witnessed] of [[true, false], [true, true], [false, false]]) {
    const modal = new WardrobeModal();
    modal.mount(host, { wardrobe, wearable: ['default', 'chef_hat'], inStall, doorOpen: false, witnessed, hunted: true }, vi.fn());
    expect(container.textContent).toContain('no outfit is clean while you carry it');
    expect(container.textContent).not.toContain('Clean');
    expect(container.findAll(el => el.tagName === 'B').map(el => el.textContent)).toEqual(['WANTED', 'WANTED']);
    modal.unmount();
  }
});

it('the wardrobe offers the uniform and both carried disguises', () => {
  const { host, container } = setup();
  const finish = vi.fn();
  const player = createInitialState(() => 0.5).players[LOCAL_PLAYER_ID];
  player.wardrobe.unlocked.push('trench_coat', 'chef_hat', 'neon_shades', 'mascot_head');
  player.locker.disguises.push('trench_coat', 'neon_shades');
  const wearable = wearableDisguises(player);
  expect(wearable).toEqual(['default', 'chef_hat', 'mascot_head']);
  new WardrobeModal().mount(host, { wardrobe: player.wardrobe, wearable, inStall: true, doorOpen: false, witnessed: false }, finish);
  const buttons = container.findAll(el => el.tagName === 'BUTTON');
  expect(buttons.map(b => b.textContent.split(/Clean|WANTED/)[0])).toEqual([
    `${DISGUISES.default.icon} ${DISGUISES.default.name} (Wearing)`,
    `${DISGUISES.chef_hat.icon} ${DISGUISES.chef_hat.name}`,
    `${DISGUISES.mascot_head.icon} ${DISGUISES.mascot_head.name}`,
    'Cancel (Esc)',
  ]);
  expect(container.textContent).not.toContain(DISGUISES.trench_coat.name);
  expect(container.textContent).not.toContain(DISGUISES.neon_shades.name);
  buttons[2].click();
  expect(finish).toHaveBeenCalledExactlyOnceWith('mascot_head');
});

it('tells the open restroom floor apart from a stall with its door open', () => {
  const { host, container } = setup();
  const modal = new WardrobeModal();
  const wardrobe = createInitialState(() => 0.5).players[LOCAL_PLAYER_ID].wardrobe;
  modal.mount(host, { wardrobe, wearable: ['default'], inStall: false, doorOpen: true, witnessed: false }, vi.fn());
  expect(container.textContent).toContain('Out in the open! Use a closed stall for privacy.');
  expect(container.textContent).not.toContain('Door open');
  modal.mount(host, { wardrobe, wearable: ['default'], inStall: true, doorOpen: true, witnessed: false }, vi.fn());
  expect(container.textContent).toContain('Door open! Close it before changing for privacy.');
  expect(container.textContent).not.toContain('Out in the open');
});

it('shows pursuit ahead of wanted status and clears on changing clothes', () => {
  const { host, container } = setup();
  const hud = new HudView();
  hud.mount(host);
  const state = createInitialState();
  const wardrobe = state.players[LOCAL_PLAYER_ID].wardrobe;
  wardrobe.wantedOutfitsThisShift.push('default');
  hud.update(state, LOCAL_PLAYER_ID, null);
  expect(container.textContent).toContain('WANTED');
  hud.update(state, LOCAL_PLAYER_ID, null, false, { pursued: true, holdProgress: 0.5 });
  expect(container.findOne(el => el.classList.contains('is-holding'))?.style)
    .toMatchObject({ '--hold': '180deg' });
  expect(container.textContent).toContain('PURSUED');
  wardrobe.equipped = 'chef_hat';
  hud.update(state, LOCAL_PLAYER_ID, null);
  expect(container.textContent).toContain('Chef');
  expect(container.textContent).not.toMatch(/PURSUED|WANTED/);
});

it.each([0, 2])('a guard lift pays the keycard only in its zone at level %i', (stickyFingersLevel) => {
  const zones = guardBarZones(stickyFingersLevel);
  const markerSpeed = pickpocketMarkerSpeed(false, stickyFingersLevel);
  const width = zones[3].end - zones[2].end;
  // The keycard's centre, the gap's far edge just before it, and the edge bust.
  for (const [seconds, loot] of [[50 / markerSpeed, 'keycard'], [(zones[2].end - 0.1) / markerSpeed, 'bust'], [0.1, 'bust']] as const) {
    const { host, stop, container } = setup();
    const finish = vi.fn();
    const game = new PickpocketMinigame(mockSound(), { target: { kind: 'guard', zones }, stickyFingersLevel }, finish);
    game.mount(host);
    expect(container.findOne(el => el.tagName === 'STRONG')?.textContent).toBe('Pickpocket / Security Guard');
    const spans = container.findOne(el => el.className === 'pocket-track')!.children.slice(0, 7);
    expect(parseFloat(spans[3].style.width!)).toBeCloseTo(width);
    expect(spans.reduce((sum, el) => sum + parseFloat(el.style.width!), 0)).toBeCloseTo(100);
    // Too narrow for a label: no 'Busted' text on the keycard zone.
    expect(spans[3].textContent).toBe('');
    // A last small step, so the swept span stays inside the zone.
    game.update(seconds - 0.001);
    game.update(0.001);
    stop();
    expect(finish).toHaveBeenCalledExactlyOnceWith(loot);
  }
});

/**
 * Mounts a lift, steps `offset` s, then whole frames at `fps` until the marker
 * has swept past `pastPercent` on its first pass, and presses Space.
 */
function pressAfterCrossing(target: ConstructorParameters<typeof PickpocketMinigame>[1]['target'],
  markerSpeed: number, fps: number, offset: number, pastPercent: number) {
  const { host, stop } = setup();
  const finish = vi.fn();
  const game = new PickpocketMinigame(mockSound(), { target, stickyFingersLevel: 0 }, finish);
  game.mount(host);
  game.update(offset);
  let position = offset * markerSpeed;
  while (position < pastPercent) {
    game.update(1 / fps);
    position += markerSpeed / fps;
  }
  stop();
  return { finish, position };
}

it.each([60, 30, 20])('a press lands on any zone the marker crossed this frame, at %i fps (frame-rate independent)', (fps) => {
  // The guard's 6 % keycard zone at 140 %/s: about 43 ms of travel, under one 20 fps frame.
  const target = { kind: 'guard' as const, zones: guardBarZones(0) };
  const guardSpeed = pickpocketMarkerSpeed(false, 0);
  const [keyStart, keyEnd] = [target.zones[2].end, target.zones[3].end];
  let skipped = false;
  for (const offset of [0, 0.004, 0.01, 0.017, 0.025, 0.03]) {
    // Pressed on the frame whose sweep crossed the zone's centre.
    const { finish, position } = pressAfterCrossing(target, guardSpeed, fps, offset, 50);
    expect(finish, `offset ${offset}`).toHaveBeenCalledExactlyOnceWith('keycard');
    // Some of these frames never drew the marker inside the zone at all.
    if (position >= keyEnd && position - guardSpeed / fps < keyStart) skipped = true;
    // A press clearly short of every loot zone, or clearly past them, takes nothing.
    expect(pressAfterCrossing(target, guardSpeed, fps, offset, 25).finish).toHaveBeenCalledWith('bust');
    expect(pressAfterCrossing(target, guardSpeed, fps, offset, 75).finish).toHaveBeenCalledWith('bust');
  }
  if (fps === 20) expect(skipped).toBe(true);

  // Customers alike: leaving the upper 25 % band (56–72 %) for Busted, a press that frame still lifts.
  const customer = pickpocketZones(false, 0);
  const pocket = { target: { kind: 'customer' as const, pocket: options.pocket, distracted: false } };
  const bandEnd = customer.zones[3].end;
  for (const offset of [0, 0.01, 0.02]) {
    const { finish, position } = pressAfterCrossing(pocket.target, customer.markerSpeed, fps, offset, bandEnd);
    expect(position, `offset ${offset}`).toBeGreaterThanOrEqual(bandEnd);
    expect(finish, `offset ${offset}`).toHaveBeenCalledExactlyOnceWith(PICKPOCKET_BAND_PERCENT);
    expect(pressAfterCrossing(pocket.target, customer.markerSpeed, fps, offset, bandEnd + 10).finish)
      .toHaveBeenCalledWith(0);
  }
});

it('the nearer of a guard and a customer is the target; a guard reads empty only once he was tried this shift', () => {
  const state = createInitialState(() => 0.5);
  const customer = { id: 'customer_0', distracted: true, distance: 1.5 };
  const guard = { id: 'guard_1', distance: 1.2 };
  expect(choosePickpocketTarget(state, customer, guard))
    .toEqual({ kind: 'guard', id: 'guard_1', distracted: false, empty: false });
  expect(choosePickpocketTarget(state, customer, { ...guard, distance: 1.8 }))
    .toEqual({ kind: 'customer', id: 'customer_0', distracted: true, empty: false });
  expect(choosePickpocketTarget(state, null, guard)?.kind).toBe('guard');
  expect(choosePickpocketTarget(state, null, null)).toBeNull();
  // A guard has no purse, and that never makes him empty.
  const tail = choosePickpocketTarget(state, null, { id: 'guard_tail', distance: 1 });
  expect(tail?.empty).toBe(false);
  expect(pickpocketPrompt(tail!.distracted, tail!.empty)).toBe('[Hold E] Pickpocket');
  const lifted = { ...state, security: { ...state.security, guardsLifted: ['guard_1'] } };
  const empty = choosePickpocketTarget(lifted, null, guard)!;
  expect(empty.empty).toBe(true);
  // R23: a guard already tried says so, not the customer line.
  expect(GUARD_LIFTED_PROMPT).toBe('You already tried this guard this shift');
  expect(pickpocketPrompt(empty.distracted, empty.empty, empty.kind)).toBe(GUARD_LIFTED_PROMPT);
  expect(pickpocketPrompt(false, true, 'customer')).toBe('Their pockets are empty');
  expect(pickpocketPrompt(false, false, 'guard')).toBe('[Hold E] Pickpocket');
  // A customer with an emptied purse still reads empty.
  const drained = { ...state, purses: state.purses.map((p, i) => i === 0 ? { ...p, cashLeft: 0, ticketsLeft: 0 } : p) };
  expect(choosePickpocketTarget(drained, customer, null)?.empty).toBe(true);

  // R23: a lootable target in reach wins over a nearer empty one; with both empty, the nearer.
  expect(choosePickpocketTarget(lifted, customer, guard))
    .toEqual({ kind: 'customer', id: 'customer_0', distracted: true, empty: false });
  expect(choosePickpocketTarget(drained, { ...customer, distance: 0.8 }, guard))
    .toEqual({ kind: 'guard', id: 'guard_1', distracted: false, empty: false });
  const both = { ...drained, security: { ...drained.security, guardsLifted: ['guard_1'] } };
  expect(choosePickpocketTarget(both, customer, guard)).toMatchObject({ kind: 'guard', empty: true });
  expect(choosePickpocketTarget(both, { ...customer, distance: 0.8 }, guard))
    .toMatchObject({ kind: 'customer', empty: true });
  // The finders' emptiness tests, as main.ts passes them in.
  expect(pickpocketTargetEmpty(lifted, 'guard', 'guard_1')).toBe(true);
  expect(pickpocketTargetEmpty(state, 'guard', 'guard_1')).toBe(false);
  expect(pickpocketTargetEmpty(drained, 'customer', 'customer_0')).toBe(true);
  expect(pickpocketTargetEmpty(state, 'customer', 'customer_0')).toBe(false);
});

it('a bust on a guard starts a shakedown at once', () => {
  expect(guardLiftOutcome('bust', 0, false)).toEqual({ shakedown: true, wanted: true, toast: GUARD_LIFT_BUSTED_TOAST });
  expect(guardLiftOutcome('keycard', 0, false)).toEqual({ shakedown: false, wanted: false,
    toast: 'Lifted a Security Keycard.' });
  const seen = guardLiftOutcome('keycard', 0, true);
  expect(seen).toMatchObject({ shakedown: false, wanted: true });
  expect(seen.toast).toContain('someone saw you');
  // The sim side: the bust marks the outfit wanted, so the shakedown can begin at once.
  let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
  state = dispatch(state, { type: 'PICKPOCKET_GUARD', playerId: LOCAL_PLAYER_ID, guardId: 'guard_0', loot: 'bust' });
  state = dispatch(state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: LOCAL_PLAYER_ID });
  expect(state.players[LOCAL_PLAYER_ID].crime.shakedownActive).toBe(true);
  expect(state.security.guardsLifted).toEqual(['guard_0']);
});
