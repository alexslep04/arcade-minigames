import { describe, expect, it, vi } from 'vitest';
import type { ShiftReport } from '../../src/sim/types';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { PauseMenuModal, type PauseMenuCallbacks } from '../../src/ui/pauseMenu';
import { ShiftReportModal } from '../../src/ui/shiftReport';
import { createContainer } from './mockDom';

type El = ReturnType<typeof createContainer>['container'];
const label = (el: El) => el.textContent;
const buttonIn = (root: El, text: string) => root.findOne((el) => el.tagName === 'BUTTON' && el.textContent === text)!;
const noteIn = (root: El) => root.findOne((el) => el.classList.contains('save-note'))!;
const FREE = { blocked: null, notice: null };

function pause() {
  const { doc, container } = createContainer();
  Object.assign(doc, { defaultView: new EventTarget() });
  const callbacks = {
    onResume: vi.fn(), onRestart: vi.fn(), onSaveRun: vi.fn(), onReturnHome: vi.fn(),
    onSensitivityChange: vi.fn(), onVolumeChange: vi.fn(), onRebind: vi.fn(), onResetKeybinds: vi.fn(),
  } satisfies PauseMenuCallbacks;
  const menu = new PauseMenuModal();
  menu.mount(container as unknown as HTMLElement, callbacks);
  menu.showSave(FREE);
  menu.open(1.4, 0.3, DEFAULT_KEY_BINDINGS);
  return { doc, container, callbacks, menu };
}

describe('the actions of the Pause menu', () => {
  it('are four, in order, and each does its own thing', () => {
    const { container, callbacks } = pause();
    const actions = container.findOne((el) => el.classList.contains('pause-actions'))!;
    const buttons = actions.findAll((el) => el.tagName === 'BUTTON');
    expect(buttons.map(label)).toEqual(['Resume', 'Restart Run', 'Save Run', 'Return to Home']);
    const fns = [callbacks.onResume, callbacks.onRestart, callbacks.onSaveRun, callbacks.onReturnHome];
    buttons.forEach((button, i) => {
      button.click();
      expect(fns.map((fn) => fn.mock.calls.length)).toEqual(fns.map((_, j) => (j <= i ? 1 : 0)));
    });
  });

  it('start with the focus on the window: Space and Enter press nothing, and Tab comes to Resume first', () => {
    const { doc, container, callbacks } = pause();
    const panel = container.findOne((el) => el.attributes.role === 'dialog')!;
    expect(doc.activeElement).toBe(panel);
    expect((panel as unknown as HTMLElement).tabIndex).toBe(-1);
    for (const key of [' ', 'Enter']) {
      for (const [target, prevented] of [[panel, 1], [buttonIn(container, 'Resume'), 0]] as const) {
        const preventDefault = vi.fn();
        for (const cb of panel.listeners.keydown) cb({ key, repeat: false, target, preventDefault });
        // Else Space would scroll the window.
        expect(preventDefault, key).toHaveBeenCalledTimes(prevented);
      }
    }
    expect(Object.values(callbacks).every((fn) => fn.mock.calls.length === 0)).toBe(true);
    expect(container.findOne((el) => ['BUTTON', 'INPUT'].includes(el.tagName))).toBe(buttonIn(container, 'Resume'));
  });

  it('keep the settings below', () => {
    const { container } = pause();
    for (const text of ['Mouse Sensitivity', '1.4x', 'Master Volume', '30%', 'Controls']) expect(container.textContent).toContain(text);
  });

  it('Save Run stays in sight and off with the reason, and says what came of a press', () => {
    const { container, callbacks, menu } = pause();
    menu.showSave({ blocked: 'Not during a shift.', notice: { text: 'old', ok: true } });
    buttonIn(container, 'Save Run').click();
    expect([buttonIn(container, 'Save Run').disabled, callbacks.onSaveRun.mock.calls.length]).toEqual([true, 0]);
    expect(noteIn(container).textContent).toBe('Not during a shift.');
    menu.showSave({ blocked: null, notice: { text: 'Full.', ok: false } });
    expect([buttonIn(container, 'Save Run').disabled, noteIn(container).textContent]).toEqual([false, 'Full.']);
    expect(noteIn(container).classList.contains('save-note--failed')).toBe(true);
    menu.showSave({ blocked: null, notice: { text: 'Saved.', ok: true } });
    expect([noteIn(container).classList.contains('save-note--ok'), noteIn(container).classList.contains('save-note--failed')]).toEqual([true, false]);
    menu.showSave(FREE);
    expect(noteIn(container).textContent).toBe('');
  });

  it('any of them drops a key being rebound, so the next key is not taken for it', () => {
    for (const text of ['Restart Run', 'Save Run', 'Return to Home']) {
      const { container, menu } = pause();
      buttonIn(container, 'E').click();
      expect(menu.isCapturingKey()).toBe(true);
      buttonIn(container, text).click();
      expect(menu.isCapturingKey(), text).toBe(false);
    }
  });
});

describe('the report', () => {
  const shift = { ...dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P }) };
  const passed = dispatch({ ...shift, tickets: shift.quota }, { type: 'CLOCK_OUT', playerId: P }).lastReport as ShiftReport;

  function report() {
    const { doc, container } = createContainer();
    const next = vi.fn();
    const restart = vi.fn();
    const onSaveRun = vi.fn();
    const onReturnHome = vi.fn();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, next, restart, { onSaveRun, onReturnHome });
    return { doc, container, next, restart, onSaveRun, onReturnHome, modal };
  }

  it('has Save Run and Return to Home beside the next shift', () => {
    const r = report();
    r.modal.showSave(FREE);
    r.modal.showReport(passed);
    expect(r.container.findAll((el) => el.tagName === 'BUTTON').map(label)).toEqual(['Return to Home', 'Save Run', 'Proceed to Next Shift']);
    buttonIn(r.container, 'Save Run').click();
    buttonIn(r.container, 'Return to Home').click();
    expect([r.onSaveRun, r.onReturnHome, r.next].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 0]);
    r.modal.showSave({ blocked: null, notice: { text: 'Saved.', ok: true } });
    expect(noteIn(r.container).textContent).toBe('Saved.');
  });

  it('of a fired run says why it cannot be saved', () => {
    const r = report();
    r.modal.showSave({ blocked: 'This run is over.', notice: null });
    r.modal.showFired({ ...shift, phase: 'fired' }, P);
    expect(r.container.findAll((el) => el.tagName === 'BUTTON').map(label)).toEqual(['Return to Home', 'Save Run', 'Start New Run']);
    expect([buttonIn(r.container, 'Save Run').disabled, noteIn(r.container).textContent]).toEqual([true, 'This run is over.']);
  });

  it('takes the focus on itself, not on a button, and cannot be reached while Pause is over it', () => {
    const r = report();
    r.modal.showReport(passed);
    const panel = r.container.findOne((el) => el.classList.contains('report-panel'))!;
    expect(r.doc.activeElement).toBe(panel);
    r.modal.setCovered(true);
    expect((r.container.children[0] as unknown as { inert: boolean }).inert).toBe(true);
    r.doc.activeElement = null;
    r.modal.setCovered(false);
    expect((r.container.children[0] as unknown as { inert: boolean }).inert).toBe(false);
    expect(r.doc.activeElement).toBe(panel);
    // A restart from Pause hides it covered: the next report can be used again.
    r.modal.setCovered(true);
    r.modal.hide();
    r.modal.showReport(passed);
    expect((r.container.children[0] as unknown as { inert: boolean }).inert).toBe(false);
  });
});
