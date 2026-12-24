import { expect, it, vi } from 'vitest';
import { PickpocketMinigame } from '../../src/minigames/pickpocket';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import { HudView } from '../../src/ui/hud';
import { WardrobeModal } from '../../src/ui/wardrobeModal';
import { createContainer } from './mockDom';

function setup() {
  const { doc, container } = createContainer();
  const view = new EventTarget();
  Object.assign(doc, { defaultView: view });
  const stop = () => view.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Space' }));
  return { container, host: container as unknown as HTMLElement, stop };
}

const options = { pocket: { kind: 'tickets' as const, amount: 100 }, distracted: false, stickyFingersLevel: 0 };

it.each([[0, 10], [1, 25], [2, 50]])('awards the level %i cap once', (stickyFingersLevel, cap) => {
  const { host, stop } = setup();
  const finish = vi.fn();
  const game = new PickpocketMinigame({ ...options, stickyFingersLevel }, finish);
  game.mount(host);
  game.update(50 / 140);
  stop();
  game.handleEscape();
  stop();
  expect(finish).toHaveBeenCalledExactlyOnceWith(cap);
});

it.each([
  // Normal sweep 140%/s: half zones are 28-44% and 56-72%.
  [false, 0, 35 / 140, 5],
  [false, 2, 35 / 140, 25],
  [false, 1, 135 / 140, 12], // on the return sweep at 65%
  [false, 0, 50 / 140, 10], // full cap between the half zones
  // Distracted sweep 90%/s: half zones are 18-34% and 66-82%.
  [true, 0, 25 / 90, 5],
  [true, 2, 70 / 90, 25],
])('times a grab (distracted %s, level %i, %fs) to %i%%', (distracted, stickyFingersLevel, seconds, prize) => {
  const { host, stop } = setup();
  const finish = vi.fn();
  const game = new PickpocketMinigame({ ...options, distracted, stickyFingersLevel }, finish);
  game.mount(host);
  game.update(seconds);
  stop();
  expect(finish).toHaveBeenCalledExactlyOnceWith(prize);
});

it('widens safe and top zones and slows the distracted sweep', () => {
  for (const distracted of [false, true]) {
    const { host, stop, container } = setup();
    const finish = vi.fn();
    const game = new PickpocketMinigame({ ...options, distracted }, finish);
    game.mount(host);
    const track = container.findOne(el => el.className === 'pocket-track')!;
    expect(track.children[0].style.width).toBe(distracted ? '18%' : '28%');
    expect(track.children[2].style.width).toBe(distracted ? '32%' : '12%');
    game.update(0.55);
    stop();
    expect(finish).toHaveBeenCalledWith(distracted ? 10 : 0);
  }
});

it('cancels without a theft and unmounts silently', () => {
  const { host, stop } = setup();
  const finish = vi.fn();
  const game = new PickpocketMinigame(options, finish);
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
  modal.mount(host, { wardrobe, doorOpen: true, witnessed: false }, finish);
  expect(container.textContent).toContain('Door open');
  expect(container.textContent).toContain('WANTED');
  expect(container.textContent).toContain('Clean');
  const buttons = container.findAll(el => el.tagName === 'BUTTON');
  expect(buttons).toHaveLength(3);
  expect(buttons[0].disabled).toBe(true);
  buttons[1].click();
  expect(finish).toHaveBeenCalledExactlyOnceWith('chef_hat');
  modal.mount(host, { wardrobe, doorOpen: false, witnessed: true }, finish);
  expect(container.textContent).toContain('Witness');
  buttons[1].click();
  modal.handleEscape();
  expect(finish.mock.calls).toEqual([['chef_hat'], [null]]);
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
