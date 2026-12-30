import * as THREE from 'three';
import type { AssetRegistry } from './assets';
import type { InteractableManager } from './interactables';
import { DELUXE_PRICE_CENTS, SODAS } from '../sim/config';
import type { SodaId } from '../sim/types';
import { SODA_IDS } from '../sim/vending';
import { DELUXE_MACHINE, VENDING_MACHINES, type VendingId } from './jobSpots';
import { keepLit } from './lighting';
import type { PhysicsWorld } from './physics';

/** The machine a `vending_${i}` id names, or null for any other id. */
export function parseVendingId(id: string): number | null {
  const machine = VENDING_MACHINES.findIndex((spot) => spot.id === id);
  return machine < 0 ? null : machine;
}

export function isVendingId(id: string): id is VendingId {
  return parseVendingId(id) !== null;
}

/** The SOLD OUT card, over the machine's display (local x, y, z, facing +Z). */
const SOLD_OUT_CARD = { x: -0.08, y: 1.24, z: 0.39, w: 0.62, h: 0.4 } as const;

function createSoldOutTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 496;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1a0508';
  ctx.fillRect(0, 0, 496, 320);
  ctx.strokeStyle = '#ff3b4e';
  ctx.lineWidth = 14;
  ctx.strokeRect(14, 14, 468, 292);
  ctx.fillStyle = '#ff5c6c';
  ctx.font = 'bold 92px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SOLD OUT', 248, 164, 430);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The SOLD OUT cards of the six Fizz-O-Matics, sharing one geometry, material and texture. */
export class VendingMachines {
  private readonly geometry = new THREE.PlaneGeometry(SOLD_OUT_CARD.w, SOLD_OUT_CARD.h);
  private readonly texture = createSoldOutTexture();
  private readonly material = new THREE.MeshBasicMaterial({ map: this.texture });
  private readonly cards: THREE.Mesh[];
  private readonly soldOut: boolean[];
  private disposed = false;

  constructor(machines: readonly THREE.Object3D[]) {
    keepLit(this.material);
    this.cards = machines.map((machine) => {
      const card = new THREE.Mesh(this.geometry, this.material);
      card.name = 'vending_sold_out';
      card.position.set(SOLD_OUT_CARD.x, SOLD_OUT_CARD.y, SOLD_OUT_CARD.z);
      card.visible = false;
      machine.add(card);
      return card;
    });
    this.soldOut = machines.map(() => false);
  }

  /** Shows the card on each SOLD OUT machine, by machine index; cheap to call every frame. */
  setSoldOut(soldOut: readonly boolean[]): void {
    this.cards.forEach((card, machine) => {
      const next = soldOut[machine] === true;
      if (this.soldOut[machine] === next) return;
      this.soldOut[machine] = next;
      card.visible = next;
    });
  }

  /** Detaches the cards, so a later scene sweep never frees them again. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const card of this.cards) card.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

export type DeluxeId = 'deluxe' | `deluxe_${SodaId}`;

export function deluxeChoice(id: string): SodaId | undefined {
  return id.startsWith('deluxe_') ? SODA_IDS.find(soda => id === `deluxe_${soda}`) : undefined;
}

const FLAVOUR_COLOURS: Record<SodaId, string> = {
  fizz_rush: '#ff8386', steady_cola: '#f2b079', glow_grape: '#c7a3ff',
  quick_ginger: '#ffd754', endless_energy: '#65efed', lucky_lime: '#b7ed68',
};

/** The illuminated fascia and each selection key are part of the cabinet. No overlay or pause. */
function addDeluxePanel(machine: THREE.Object3D, interactables: InteractableManager): void {
  function panel(width: number, height: number, x: number, y: number, z: number, paint: (ctx: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * 1000);
    canvas.height = Math.round(height * 1000);
    const ctx = canvas.getContext('2d')!;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    paint(ctx);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map }));
    face.position.set(x, y, z);
    machine.add(face);
    return face;
  }

  panel(0.92, 1.28, 0, 1.24, 0.41, ctx => {
    ctx.fillStyle = '#ffce6d';
    ctx.fillRect(0, 0, 920, 1280);
    ctx.fillStyle = '#25152c';
    ctx.fillRect(12, 12, 896, 1256);
    ctx.fillStyle = '#ffce6d';
    ctx.font = 'bold 118px sans-serif';
    ctx.fillText('DELUXE', 460, 103);
    ctx.font = 'bold 41px monospace';
    ctx.fillText(`PICK YOUR FIZZ  /  $${(DELUXE_PRICE_CENTS / 100).toFixed(2)}`, 460, 210);
    ctx.fillText('AIM AT A DRINK + PRESS E', 460, 1190);
  });

  SODA_IDS.forEach((soda, i) => {
    const key = panel(0.40, 0.25, i % 2 ? 0.215 : -0.215, 1.475 - Math.floor(i / 2) * 0.28, 0.418, ctx => {
      ctx.fillStyle = FLAVOUR_COLOURS[soda];
      ctx.fillRect(0, 0, 400, 250);
      ctx.fillStyle = '#211632';
      ctx.font = 'bold 66px sans-serif';
      SODAS[soda].name.split(' ').forEach((word, row) => ctx.fillText(word, 200, 86 + row * 77, 366));
    });
    interactables.register(`deluxe_${soda}`, key);
  });
}

/** Only the ordinary Fizz-O-Matics have restock jobs and SOLD OUT cards. */
export async function buildVendingMachines(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
  assets: AssetRegistry,
): Promise<VendingMachines> {
  const machines: THREE.Object3D[] = [];
  for (const { id, x, z, rotY } of [...VENDING_MACHINES, DELUXE_MACHINE]) {
    const machine = await assets.instantiate('vending_machine');
    machine.name = id;
    machine.position.set(x, 0, z);
    machine.rotation.y = rotY;
    scene.add(machine);
    interactables.registerOccluder(machine);
    interactables.register(id, machine);
    physics.addStaticBox(x, 1.0, z, 0.46, 1.0, 0.5);
    if (id === 'deluxe') addDeluxePanel(machine, interactables);
    else machines.push(machine);
  }
  return new VendingMachines(machines);
}
