import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import { DISGUISES } from '../../src/sim/wardrobe';
import {
  ArcadeTvManager,
  TV_BEZEL,
  TV_SCREEN,
  TV_TILT_RAD,
  TvPortraitRenderer,
  tvMountScreens,
  type TvMount,
} from '../../src/world/arcadeTvs';
import { tvFeed, wantedPosterCard, type TvCard } from '../../src/world/tvContent';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

/** 5 ceiling pairs + 2 wall arms = 12 screens, as in the arcade (V3C2). */
const MOUNTS: TvMount[] = [
  ...Array.from({ length: 5 }, (_, i): TvMount => ({
    id: `tv_pair_${i}`, kind: 'ceiling_pair', x: i * 4, z: 0, rotY: (i % 4) * Math.PI / 2, screenY: 3.1,
  })),
  { id: 'tv_wall_0', kind: 'wall_arm', x: -5, y: 3.1, z: 2.5, rotY: 0 },
  { id: 'tv_wall_1', kind: 'wall_arm', x: 28.69, y: 3.1, z: 0, rotY: -Math.PI / 2 },
];
const SCREENS = 12;

function stubRenderer() {
  return {
    setRenderTarget: vi.fn(),
    render: vi.fn(),
    getRenderTarget: vi.fn(() => null),
  };
}

function screenOf(group: THREE.Object3D): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  return group.getObjectByName('tv_screen') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

function ctxOf(group: THREE.Object3D): Mock2dContext {
  const canvas = screenOf(group).material.map!.image as { getContext: () => Mock2dContext };
  return canvas.getContext();
}

/** Mounts every MOUNT under one root and returns the 12 screen units tv_0..tv_11. */
function mountAll(manager: ArcadeTvManager) {
  const root = new THREE.Group();
  const mounts = MOUNTS.map(m => {
    const g = manager.addMount(m);
    root.add(g);
    return g;
  });
  root.updateMatrixWorld(true);
  const screens = Array.from({ length: SCREENS }, (_, i) => root.getObjectByName(`tv_${i}`)!);
  return { root, mounts, screens };
}

function normalFeed(elapsedSeconds = 0) {
  const state = createInitialState(() => 0.5);
  state.phase = 'shift';
  return tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds });
}

function wantedFeed(id: 'trench_coat' | 'chef_hat') {
  return { cards: Array.from({ length: SCREENS }, () => wantedPosterCard(id)), portrait: id };
}

describe('ArcadeTvManager', () => {
  let mockDoc: { restore: () => void };
  beforeEach(() => { mockDoc = createMock2dDocument(); });
  afterEach(() => mockDoc.restore());

  it('a ceiling pair gives 2 back-to-back screens and a wall arm 1, so 5 pairs + 2 walls = 12 screens', () => {
    expect(TV_SCREEN).toEqual({ width: 1.5, height: 0.85 });
    expect(TV_BEZEL).toEqual({ border: 0.04, depth: 0.06 });
    expect(TV_TILT_RAD).toBeCloseTo(8 * Math.PI / 180);
    const manager = new ArcadeTvManager(new TvPortraitRenderer(stubRenderer()));
    const pair = manager.addMount(MOUNTS[0]);
    expect(pair.name).toBe('tv_pair_0');
    expect(pair.children.filter(c => c.name.startsWith('tv_') && /^tv_\d+$/.test(c.name)).map(c => c.name))
      .toEqual(['tv_0', 'tv_1']);
    expect(pair.getObjectByName('tv_pole')).toBeDefined();
    expect(pair.getObjectByName('tv_yoke')).toBeDefined();
    const wall = manager.addMount(MOUNTS[5]);
    expect(wall.children.filter(c => /^tv_\d+$/.test(c.name)).map(c => c.name)).toEqual(['tv_2']);
    expect(wall.getObjectByName('tv_wall_plate')).toBeDefined();
    expect(wall.getObjectByName('tv_arm')).toBeDefined();
    manager.dispose();

    const all = new ArcadeTvManager(null);
    const { screens } = mountAll(all);
    expect(screens.every(s => s instanceof THREE.Object3D)).toBe(true);
    expect(new Set(screens).size).toBe(SCREENS);
    all.dispose();
  });

  it('tvMountScreens: pairs face rotY and rotY + PI, wall arms face rotY, matching the built screens', () => {
    const manager = new ArcadeTvManager(null);
    const { screens } = mountAll(manager);
    const poses = MOUNTS.flatMap(m => tvMountScreens(m));
    expect(poses).toHaveLength(SCREENS);
    const pair = tvMountScreens(MOUNTS[1]);
    expect(pair[1].rotY - pair[0].rotY).toBeCloseTo(Math.PI);
    poses.forEach((pose, i) => {
      const world = screens[i].getWorldPosition(new THREE.Vector3());
      expect(world.x, `tv_${i}`).toBeCloseTo(pose.x, 5);
      expect(world.y, `tv_${i}`).toBeCloseTo(pose.y, 5);
      expect(world.z, `tv_${i}`).toBeCloseTo(pose.z, 5);
      // The screen's facing (ignoring tilt) points along the pose yaw.
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(screenOf(screens[i]).getWorldQuaternion(new THREE.Quaternion()));
      expect(Math.atan2(n.x, n.z)).toBeCloseTo(Math.atan2(Math.sin(pose.rotY), Math.cos(pose.rotY)), 5);
    });
    // The two screens of a pair sit back to back without touching.
    const a = new THREE.Box3().setFromObject(screens[0]);
    const b = new THREE.Box3().setFromObject(screens[1]);
    expect(a.intersectsBox(b)).toBe(false);
    manager.dispose();
  });

  it('builds a 1.5 x 0.85 canvas screen in a 1.58 x 0.93 x 0.06 bezel, pitched 8 degrees down, with glass, housing, vents, badge and LED', () => {
    const manager = new ArcadeTvManager(new TvPortraitRenderer(stubRenderer()));
    const { screens } = mountAll(manager);
    for (const unit of screens) {
      const screen = screenOf(unit);
      expect((screen.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 1.5, height: 0.85 });
      const map = screen.material.map as THREE.CanvasTexture;
      expect(map).toBeInstanceOf(THREE.CanvasTexture);
      expect([map.image.width, map.image.height]).toEqual([512, 288]);
      const bezel = unit.getObjectByName('tv_bezel') as THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
      expect(bezel.geometry.parameters.width).toBeCloseTo(1.58);
      expect(bezel.geometry.parameters.height).toBeCloseTo(0.93);
      expect(bezel.geometry.parameters.depth).toBeCloseTo(0.06);
      expect(bezel.material.color.getHex()).toBe(0x0b0c10);
      expect(bezel.material.roughness).toBeCloseTo(0.25);
      expect(bezel.material.metalness).toBeCloseTo(0.3);
      // Pitched 8 deg (+-0.5) below horizontal.
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(screen.getWorldQuaternion(new THREE.Quaternion()));
      const pitchDeg = Math.asin(-n.y) * 180 / Math.PI;
      expect(pitchDeg).toBeGreaterThan(7.5);
      expect(pitchDeg).toBeLessThan(8.5);

      const glass = unit.getObjectByName('tv_glass') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      expect(glass.material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect(glass.material.transparent).toBe(true);
      expect(glass.material.opacity).toBeCloseTo(0.06);
      expect(glass.material.depthWrite).toBe(false);
      expect(glass.position.z - screen.position.z).toBeCloseTo(0.002);
      const housing = unit.getObjectByName('tv_housing') as THREE.Mesh<THREE.BoxGeometry>;
      expect(housing.geometry.parameters).toMatchObject({ width: 1.2, height: 0.6, depth: 0.08 });
      const vents: THREE.Object3D[] = [];
      unit.traverse(o => { if (o.name === 'tv_vent') vents.push(o); });
      expect(vents).toHaveLength(5);
      const badge = unit.getObjectByName('tv_badge') as THREE.Mesh<THREE.PlaneGeometry>;
      expect(badge.geometry.parameters).toMatchObject({ width: 0.12, height: 0.03 });
      expect(badge.position.y).toBeLessThan(-TV_SCREEN.height / 2);
      const led = unit.getObjectByName('tv_led') as THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
      expect(led.geometry.parameters.width).toBeCloseTo(0.012);
      expect(led.material.emissive.r).toBeGreaterThan(0.5);
      expect(led.position.x).toBeGreaterThan(0);
      expect(led.position.y).toBeLessThan(-TV_SCREEN.height / 2);
      const overlay = unit.getObjectByName('tv_portrait') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
      expect(overlay.visible).toBe(false);
      expect(overlay.position.z).toBeGreaterThan(screen.position.z);
    }
    // Every screen gets its own canvas texture and material; the overlay material is shared.
    expect(new Set(screens.map(s => screenOf(s).material)).size).toBe(SCREENS);
    expect(new Set(screens.map(s => screenOf(s).material.map)).size).toBe(SCREENS);
    const overlayMats = new Set(screens.map(s => (s.getObjectByName('tv_portrait') as THREE.Mesh).material));
    expect(overlayMats.size).toBe(1);
    // Shared geometry: one bezel geometry for all 12 screens.
    expect(new Set(screens.map(s => (s.getObjectByName('tv_bezel') as THREE.Mesh).geometry)).size).toBe(1);
    manager.dispose();
  });

  it('hangs pairs from the ceiling on a drop pole and pitches every screen bottom above 2.55 m', () => {
    const manager = new ArcadeTvManager(null);
    const { mounts, screens } = mountAll(manager);
    const pole = mounts[0].getObjectByName('tv_pole')!;
    const poleBox = new THREE.Box3().setFromObject(pole);
    expect(poleBox.max.y).toBeCloseTo(5.0, 3);
    const yokeBox = new THREE.Box3().setFromObject(mounts[0].getObjectByName('tv_yoke')!);
    expect(poleBox.min.y).toBeCloseTo(yokeBox.max.y, 3);
    for (const unit of screens) {
      expect(new THREE.Box3().setFromObject(unit).min.y).toBeGreaterThanOrEqual(2.55);
    }
    manager.dispose();
  });

  it('redraws each canvas only when its card key changes', () => {
    const manager = new ArcadeTvManager(null);
    const { screens: groups } = mountAll(manager);
    const versions = () => groups.map(g => screenOf(g).material.map!.version);
    const before = versions();
    const feed = normalFeed();
    manager.update(feed);
    manager.update(normalFeed());
    manager.update(feed);
    expect(versions()).toEqual(before.map(v => v + 1));
    for (const g of groups) expect(ctxOf(g).fillText.mock.calls.length).toBeGreaterThan(0);
    const draws = groups.map(g => ctxOf(g).fillText.mock.calls.length);

    // Change the last TV only.
    const last = SCREENS - 1;
    const changed = { ...feed, cards: feed.cards.slice() };
    const custom: TvCard = { kind: 'news', title: 'ARCADE NEWS', lines: ['BREAKING'], accent: '#00e5ff' };
    changed.cards[last] = custom;
    manager.update(changed);
    expect(versions()).toEqual(before.map((v, i) => v + (i === last ? 2 : 1)));
    expect(groups.map(g => ctxOf(g).fillText.mock.calls.length).filter((n, i) => n !== draws[i]))
      .toHaveLength(1);
    expect(ctxOf(groups[last]).fillText.mock.calls.some(([text]) => text === 'BREAKING')).toBe(true);
    manager.dispose();
  });

  it('fits all three lines of the longest Technical Difficulties card on the canvas', () => {
    const manager = new ArcadeTvManager(null);
    const group = manager.addMount(MOUNTS[5]).getObjectByName('tv_0')!;
    const ctx = ctxOf(group);
    // Monospace advance: 0.6 em, so wrapping follows the font the card picks.
    ctx.measureText.mockImplementation((text: string) =>
      ({ width: text.length * Number(/(\d+)px/.exec(ctx.font)![1]) * 0.6 }));
    const lines = ['Neon Air Hockey', 'Missile Command', 'Memory Matrix'].map(n => `${n} — OUT OF ORDER`);
    manager.update({
      cards: [{ kind: 'tech_difficulties', title: 'TECHNICAL DIFFICULTIES', lines, accent: '#ff5c5c' }],
      portrait: null,
    });
    const drawn = ctx.fillText.mock.calls.map(([text]) => text).join(' ');
    for (const line of lines) expect(drawn).toContain(line);
    for (const [, , y] of ctx.fillText.mock.calls) expect(y).toBeLessThan(288 - 20);
    manager.dispose();
  });

  it('renders the portrait once per wanted outfit and shows overlays only on wanted cards', () => {
    const renderer = stubRenderer();
    const portrait = new TvPortraitRenderer(renderer);
    const manager = new ArcadeTvManager(portrait);
    const { screens: groups } = mountAll(manager);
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
    expect(ctx.fillText.mock.calls.map(([text]) => text).join(' ')).toContain(DISGUISES.trench_coat.name);

    const shirt = portrait.figure!.userData.shirtMaterial as THREE.MeshStandardMaterial;
    expect(shirt.color.getHex()).toBe(DISGUISES.trench_coat.palette.shirt);

    // The escorted poster is a new key (redraw) but the same outfit (no re-render).
    const escorted = { cards: Array.from({ length: SCREENS }, () => wantedPosterCard('trench_coat', true)), portrait: 'trench_coat' as const };
    const v0 = screenOf(groups[SCREENS - 1]).material.map!.version;
    manager.update(escorted);
    manager.update(escorted);
    expect(screenOf(groups[SCREENS - 1]).material.map!.version).toBe(v0 + 1);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(ctxOf(groups[SCREENS - 1]).fillText.mock.calls.some(([text]) => text === 'BEING ESCORTED')).toBe(true);

    manager.update(wantedFeed('chef_hat'));
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect((portrait.figure!.userData.shirtMaterial as THREE.MeshStandardMaterial).color.getHex())
      .toBe(DISGUISES.chef_hat.palette.shirt);

    // Mixed feed: only the wanted TV shows its overlay.
    const mixed = normalFeed();
    mixed.cards[4] = wantedPosterCard('chef_hat');
    manager.update({ cards: mixed.cards, portrait: 'chef_hat' });
    expect(overlays()).toEqual(groups.map((_, i) => i === 4));
    expect(renderer.render).toHaveBeenCalledTimes(2);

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
    const group = manager.addMount(MOUNTS[5]).getObjectByName('tv_0')!;
    expect(() => manager.update({ cards: [wantedPosterCard('chef_hat')], portrait: 'chef_hat' })).not.toThrow();
    expect(ctxOf(group).fillText.mock.calls.some(([text]) => text === 'WANTED')).toBe(true);
    expect(group.getObjectByName('tv_portrait')!.visible).toBe(false);
    manager.dispose();
  });

  it('dispose frees all 12 canvas textures, every shared geometry and material, the render target and the figure', () => {
    const portrait = new TvPortraitRenderer(stubRenderer());
    const manager = new ArcadeTvManager(portrait);
    const { root, mounts, screens: groups } = mountAll(manager);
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
    const tvSpies: Array<ReturnType<typeof vi.spyOn>> = [];
    const seen = new Set<object>();
    for (const g of mounts) {
      g.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        for (const res of [obj.geometry, obj.material as THREE.Material]) {
          if (seen.has(res)) continue;
          seen.add(res);
          tvSpies.push(vi.spyOn(res, 'dispose'));
        }
      });
    }
    // 12 screen materials plus the shared bezel, glass, housing, vent, badge, LED, overlay and metal materials.
    expect(seen.size).toBeGreaterThan(SCREENS + 10);

    manager.dispose();
    for (const spy of textureSpies) expect(spy).toHaveBeenCalledTimes(1);
    expect(targetSpy).toHaveBeenCalledTimes(1);
    for (const spy of [...materialSpies, ...geometrySpies]) expect(spy).toHaveBeenCalled();
    for (const spy of tvSpies) expect(spy).toHaveBeenCalledTimes(1);
    expect(portrait.figure).toBeNull();
    // Mount groups are detached from the scene.
    expect(root.children).toHaveLength(0);
  });
});
