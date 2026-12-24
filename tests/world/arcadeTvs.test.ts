import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import { DISGUISES } from '../../src/sim/wardrobe';
import { ArcadeTvManager, TvPortraitRenderer, type TvPlacement } from '../../src/world/arcadeTvs';
import { tvFeed, wantedPosterCard, type TvCard } from '../../src/world/tvContent';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

const PLACEMENTS: TvPlacement[] = Array.from({ length: 8 }, (_, i) => ({
  id: `tv_${i}`, x: i * 3, y: 3, z: 0, rotY: 0,
}));

function stubRenderer() {
  return {
    setRenderTarget: vi.fn(),
    render: vi.fn(),
    getRenderTarget: vi.fn(() => null),
  };
}

function screenOf(group: THREE.Group): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  return group.getObjectByName('tv_screen') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

function ctxOf(group: THREE.Group): Mock2dContext {
  const canvas = screenOf(group).material.map!.image as { getContext: () => Mock2dContext };
  return canvas.getContext();
}

function normalFeed(elapsedSeconds = 0) {
  const state = createInitialState(() => 0.5);
  state.phase = 'shift';
  return tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, elapsedSeconds });
}

function wantedFeed(id: 'trench_coat' | 'chef_hat') {
  return { cards: Array.from({ length: 8 }, () => wantedPosterCard(id)), portrait: id };
}

describe('ArcadeTvManager', () => {
  let mockDoc: { restore: () => void };
  beforeEach(() => { mockDoc = createMock2dDocument(); });
  afterEach(() => mockDoc.restore());

  it('builds a bezel, a 512x288 canvas screen, a shared portrait overlay and a mount', () => {
    const manager = new ArcadeTvManager(new TvPortraitRenderer(stubRenderer()));
    const group = manager.addTv({ id: 'tv_9', x: 1, y: 3, z: 2, rotY: Math.PI / 2 });
    expect(group.position.toArray()).toEqual([1, 3, 2]);
    expect(group.rotation.y).toBeCloseTo(Math.PI / 2);
    const bezel = group.getObjectByName('tv_bezel') as THREE.Mesh<THREE.BoxGeometry>;
    expect(bezel.geometry.parameters).toMatchObject({ width: 1.28, height: 0.76, depth: 0.08 });
    const screen = screenOf(group);
    expect(screen.position.z).toBeCloseTo(0.041);
    const map = screen.material.map as THREE.CanvasTexture;
    expect(map).toBeInstanceOf(THREE.CanvasTexture);
    expect([map.image.width, map.image.height]).toEqual([512, 288]);
    const overlay = group.getObjectByName('tv_portrait') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    expect(overlay.position.toArray()).toEqual([-0.33, 0.02, 0.043]);
    expect(overlay.visible).toBe(false);
    const second = manager.addTv(PLACEMENTS[0]);
    const overlay2 = second.getObjectByName('tv_portrait') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    expect(overlay2.material).toBe(overlay.material);
    expect(group.getObjectByName('tv_mount')).toBeDefined();
    manager.dispose();
  });

  it('redraws each canvas only when its card key changes', () => {
    const manager = new ArcadeTvManager(null);
    const groups = PLACEMENTS.map(p => manager.addTv(p));
    const versions = () => groups.map(g => screenOf(g).material.map!.version);
    const before = versions();
    const feed = normalFeed();
    manager.update(feed);
    manager.update(normalFeed());
    manager.update(feed);
    expect(versions()).toEqual(before.map(v => v + 1));
    for (const g of groups) expect(ctxOf(g).fillText.mock.calls.length).toBeGreaterThan(0);
    const draws = groups.map(g => ctxOf(g).fillText.mock.calls.length);

    // Change TV 2 only.
    const changed = { ...feed, cards: feed.cards.slice() };
    const custom: TvCard = { kind: 'news', title: 'ARCADE NEWS', lines: ['BREAKING'], accent: '#00e5ff' };
    changed.cards[2] = custom;
    manager.update(changed);
    expect(versions()).toEqual(before.map((v, i) => v + (i === 2 ? 2 : 1)));
    expect(groups.map(g => ctxOf(g).fillText.mock.calls.length).filter((n, i) => n !== draws[i]))
      .toHaveLength(1);
    expect(ctxOf(groups[2]).fillText.mock.calls.some(([text]) => text === 'BREAKING')).toBe(true);
    manager.dispose();
  });

  it('renders the portrait once per wanted outfit and shows overlays only on wanted cards', () => {
    const renderer = stubRenderer();
    const portrait = new TvPortraitRenderer(renderer);
    const manager = new ArcadeTvManager(portrait);
    const groups = PLACEMENTS.map(p => manager.addTv(p));
    const overlays = () => groups.map(g => g.getObjectByName('tv_portrait')!.visible);

    manager.update(normalFeed());
    expect(renderer.render).not.toHaveBeenCalled();
    expect(overlays().every(v => !v)).toBe(true);

    manager.update(wantedFeed('trench_coat'));
    manager.update(wantedFeed('trench_coat'));
    manager.update(wantedFeed('trench_coat'));
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(renderer.setRenderTarget).toHaveBeenNthCalledWith(1, portrait.target);
    expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(null);
    expect(overlays().every(v => v)).toBe(true);
    const ctx = ctxOf(groups[0]);
    expect(ctx.fillText.mock.calls.some(([text]) => text === 'WANTED')).toBe(true);
    // Long lines word-wrap, so check the drawn words in order.
    expect(ctx.fillText.mock.calls.map(([text]) => text).join(' ')).toContain(DISGUISES.trench_coat.name);

    // The figure wears the wanted palette.
    const shirt = portrait.figure!.userData.shirtMaterial as THREE.MeshStandardMaterial;
    expect(shirt.color.getHex()).toBe(DISGUISES.trench_coat.palette.shirt);

    manager.update(wantedFeed('chef_hat'));
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect((portrait.figure!.userData.shirtMaterial as THREE.MeshStandardMaterial).color.getHex())
      .toBe(DISGUISES.chef_hat.palette.shirt);

    // Mixed feed: only the wanted TV shows its overlay.
    const mixed = normalFeed();
    mixed.cards[4] = wantedPosterCard('chef_hat');
    manager.update({ cards: mixed.cards, portrait: 'chef_hat' });
    expect(overlays()).toEqual([false, false, false, false, true, false, false, false]);
    expect(renderer.render).toHaveBeenCalledTimes(2);

    // Clearing wanted hides every overlay without re-rendering.
    manager.update(normalFeed());
    expect(overlays().every(v => !v)).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    manager.dispose();
  });

  it('dresses the portrait in per-disguise headwear, rebuilt (and disposed) on each outfit change', () => {
    const portrait = new TvPortraitRenderer(stubRenderer());
    const signature = (root: THREE.Object3D) => {
      const parts: string[] = [];
      root.traverse(obj => {
        if (obj instanceof THREE.Mesh) {
          parts.push(`${obj.geometry.type}:${JSON.stringify(obj.geometry.parameters)}`);
        }
      });
      return parts.sort().join('|');
    };
    const headwearOf = () => portrait.figure!.getObjectByName('portrait_headwear')!;
    const seen = new Map<string, string>();
    for (const id of Object.keys(DISGUISES) as (keyof typeof DISGUISES)[]) {
      portrait.render(DISGUISES[id].palette, id);
      const hw = headwearOf();
      expect(hw.userData.disguiseId).toBe(id);
      seen.set(id, signature(hw));
    }
    // Every disguise has a distinct headwear silhouette.
    expect(new Set(seen.values()).size).toBe(Object.keys(DISGUISES).length);
    expect(seen.get('trench_coat')).not.toBe(seen.get('chef_hat'));
    // The body never also wears the stock baseball cap under the disguise headwear.
    portrait.render(DISGUISES.chef_hat.palette, 'chef_hat');
    expect(portrait.figure!.children.filter(c => c.name === 'portrait_headwear')).toHaveLength(1);

    // Switching outfits disposes the previous headwear.
    const oldMeshes: THREE.Mesh[] = [];
    headwearOf().traverse(o => { if (o instanceof THREE.Mesh) oldMeshes.push(o); });
    const spies = oldMeshes.map(m => vi.spyOn(m.geometry, 'dispose'));
    portrait.render(DISGUISES.trench_coat.palette, 'trench_coat');
    for (const spy of spies) expect(spy).toHaveBeenCalled();
    portrait.dispose();
  });

  it('draws posters without a portrait renderer', () => {
    const manager = new ArcadeTvManager(null);
    const group = manager.addTv(PLACEMENTS[0]);
    expect(() => manager.update({ cards: [wantedPosterCard('chef_hat')], portrait: 'chef_hat' })).not.toThrow();
    expect(ctxOf(group).fillText.mock.calls.some(([text]) => text === 'WANTED')).toBe(true);
    expect(group.getObjectByName('tv_portrait')!.visible).toBe(false);
    manager.dispose();
  });

  it('dispose frees all 8 canvas textures, the render target and the figure', () => {
    const portrait = new TvPortraitRenderer(stubRenderer());
    const manager = new ArcadeTvManager(portrait);
    const groups = PLACEMENTS.map(p => manager.addTv(p));
    manager.update(wantedFeed('trench_coat'));

    const textureSpies = groups.map(g => vi.spyOn(screenOf(g).material.map!, 'dispose'));
    const targetSpy = vi.spyOn(portrait.target, 'dispose');
    const figureMaterials = new Set<THREE.Material>();
    const figureGeometries = new Set<THREE.BufferGeometry>();
    portrait.figure!.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        figureGeometries.add(obj.geometry);
        figureMaterials.add(obj.material as THREE.Material);
      }
    });
    expect(figureMaterials.size).toBeGreaterThan(3);
    const materialSpies = [...figureMaterials].map(m => vi.spyOn(m, 'dispose'));
    const geometrySpies = [...figureGeometries].map(g => vi.spyOn(g, 'dispose'));
    const tvGeometrySpies: Array<ReturnType<typeof vi.spyOn>> = [];
    const tvMaterialSpies: Array<ReturnType<typeof vi.spyOn>> = [];
    const seen = new Set<object>();
    for (const g of groups) {
      g.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        for (const res of [obj.geometry, obj.material as THREE.Material]) {
          if (seen.has(res)) continue;
          seen.add(res);
          (res instanceof THREE.BufferGeometry ? tvGeometrySpies : tvMaterialSpies).push(vi.spyOn(res, 'dispose'));
        }
      });
    }

    manager.dispose();
    for (const spy of textureSpies) expect(spy).toHaveBeenCalledTimes(1);
    expect(targetSpy).toHaveBeenCalledTimes(1);
    for (const spy of [...materialSpies, ...geometrySpies]) expect(spy).toHaveBeenCalled();
    for (const spy of [...tvGeometrySpies, ...tvMaterialSpies]) expect(spy).toHaveBeenCalled();
    expect(portrait.figure).toBeNull();
  });
});
