import * as THREE from 'three';
import { EVENTS, MACHINES, SHIFT_DURATION_SECONDS } from '../sim/config';
import type { EventConfig } from '../sim/config';
import type { GameState } from '../sim/types';

function formatInGameClock(timeRemainingSeconds: number): string {
  const clamped = Math.max(
    0,
    Math.min(SHIFT_DURATION_SECONDS, timeRemainingSeconds),
  );
  const elapsedFraction = 1 - clamped / SHIFT_DURATION_SECONDS;
  // 9:00 AM (540 min) to 5:00 PM (1020 min) = 480 in-game minutes
  const totalMinutes = 9 * 60 + Math.floor(elapsedFraction * 8 * 60);
  const hour24 = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

function formatCountdown(timeRemainingSeconds: number): string {
  const totalSec = Math.max(0, Math.ceil(timeRemainingSeconds));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getEventColor(category: EventConfig['category']): string {
  if (category === 'positive') return '#00ff88';
  if (category === 'negative') return '#ff5c77';
  return '#ffd166';
}

function getEventBadgePrefix(category: EventConfig['category']): string {
  if (category === 'positive') return '★';
  if (category === 'negative') return '!';
  return '⚡';
}

export class QuotaBoard {
  readonly mesh: THREE.Mesh;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly geometry: THREE.BoxGeometry;
  private readonly materials: THREE.Material[];
  private lastRenderKey = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 320;
    this.ctx = this.canvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    this.geometry = new THREE.BoxGeometry(5.0, 1.56, 0.14);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x161826,
      roughness: 0.5,
      metalness: 0.4,
    });
    const faceMat = new THREE.MeshBasicMaterial({ map: this.texture });

    this.materials = [
      frameMat,
      frameMat,
      frameMat,
      frameMat,
      faceMat, // +Z front face
      frameMat,
    ];

    this.mesh = new THREE.Mesh(this.geometry, this.materials);
  }

  update(state: GameState): void {
    const clockText = formatInGameClock(state.timeRemainingSeconds);
    const countdownText = formatCountdown(state.timeRemainingSeconds);
    const displayedEvents = state.activeEvents.slice(0, 3);
    const eventKey = displayedEvents.join(',');
    const quotaMet = state.tickets >= state.quota;

    const renderKey = [
      state.shift,
      state.phase,
      clockText,
      countdownText,
      state.tickets,
      state.quota,
      eventKey,
      state.jackpotMachineId ?? '',
    ].join('|');

    if (renderKey === this.lastRenderKey) {
      return;
    }
    this.lastRenderKey = renderKey;

    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;
    const maxContentWidth = w - 64;

    // Background LED panel
    ctx.fillStyle = '#090c18';
    ctx.fillRect(0, 0, w, h);

    // Outer neon border
    ctx.strokeStyle = quotaMet ? '#00ff88' : '#00d9ff';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    // Top row: SHIFT # | IN-GAME CLOCK | COUNTDOWN
    ctx.textBaseline = 'top';

    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'left';
    const shiftText = `SHIFT #${state.shift}`;
    const phaseTag = state.phase === 'pre_shift' ? ' (PRE-SHIFT)' : '';
    ctx.fillText(`${shiftText}${phaseTag}`, 32, 22, 420);

    ctx.fillStyle = '#e8f6ff';
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(clockText, w / 2 + 60, 22, 240);

    const lowTime =
      state.phase === 'shift' && state.timeRemainingSeconds <= 60;
    ctx.fillStyle = lowTime ? '#ff4d6d' : '#4de8ff';
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(countdownText, w - 32, 22, 220);

    // Top divider line
    ctx.fillStyle = 'rgba(0, 217, 255, 0.25)';
    ctx.fillRect(28, 66, w - 56, 2);

    // Middle: TICKETS: X / QUOTA + progress bar
    ctx.fillStyle = quotaMet ? '#00ff88' : '#ffffff';
    ctx.font = 'bold 46px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `TICKETS: ${state.tickets.toLocaleString()} / ${state.quota.toLocaleString()}`,
      32,
      78,
      quotaMet ? 680 : maxContentWidth,
    );

    if (quotaMet) {
      ctx.fillStyle = '#00ff88';
      ctx.font = 'bold 28px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('QUOTA MET!', w - 32, 92, 250);
    }

    // Progress bar
    const barX = 32;
    const barY = 136;
    const barW = w - 64;
    const barH = 24;
    const ratio = state.quota > 0 ? Math.min(1, state.tickets / state.quota) : 1;

    ctx.fillStyle = '#182038';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = quotaMet ? '#00ff88' : '#00d9ff';
    ctx.fillRect(barX, barY, Math.round(barW * ratio), barH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 2;
    ctx.strokeRect(barX, barY, barW, barH);

    // Bottom divider line
    ctx.fillStyle = 'rgba(0, 217, 255, 0.22)';
    ctx.fillRect(28, 174, w - 56, 2);

    // Bottom: Up to 3 stacked active events cleanly clamped with maxWidth
    ctx.textAlign = 'center';
    if (displayedEvents.length === 0) {
      ctx.fillStyle = '#9ab3d4';
      ctx.font = 'bold 30px monospace';
      ctx.fillText('STANDARD OPERATIONS', w / 2, 224, maxContentWidth);
    } else {
      const count = displayedEvents.length;
      const fontSize = count === 1 ? 30 : count === 2 ? 25 : 22;
      const lineStep = count === 1 ? 0 : count === 2 ? 44 : 34;
      const startY = count === 1 ? 224 : count === 2 ? 200 : 190;

      ctx.font = `bold ${fontSize}px monospace`;
      displayedEvents.forEach((eventId, idx) => {
        const cfg = EVENTS[eventId];
        const prefix = getEventBadgePrefix(cfg.category);
        let label = `${prefix} EVENT: ${cfg.name.toUpperCase()}`;
        if (eventId === 'jackpot_night' && state.jackpotMachineId) {
          const machineName = MACHINES[state.jackpotMachineId].name.toUpperCase();
          label += ` (${machineName})`;
        }

        ctx.fillStyle = getEventColor(cfg.category);
        ctx.fillText(label, w / 2, startY + idx * lineStep, maxContentWidth);
      });
    }

    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    const disposed = new Set<THREE.Material>();
    for (const mat of this.materials) {
      if (!disposed.has(mat)) {
        mat.dispose();
        disposed.add(mat);
      }
    }
    this.texture.dispose();
  }
}
