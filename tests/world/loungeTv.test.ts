import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoungeTv, LOUNGE_TV_SCREEN } from '../../src/world/loungeTv';
import { LOUNGE_SLIDE_SECONDS, type LoungeSlide } from '../../src/world/loungeTvContent';
import { createMock2dDocument } from './mock2d';

const SLIDES: LoungeSlide[] = [
  { kind: 'scores', rows: [{ name: 'Snake', record: 900 }, { name: 'Pong Blitz', record: 700 }] },
  { kind: 'league' },
  { kind: 'specials' },
  { kind: 'ad' },
];

function screenOf(tv: LoungeTv): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const screen = tv.object.getObjectByName('lounge_tv_screen');
  if (!(screen instanceof THREE.Mesh)) throw new Error('no screen');
  return screen as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

describe('LoungeTv (V3B2 Task 9)', () => {
  let mock: { restore: () => void };
  beforeEach(() => {
    mock = createMock2dDocument();
  });
  afterEach(() => mock.restore());

  it('is a wall TV about 2.6 m wide whose screen is a canvas texture', () => {
    const tv = new LoungeTv();
    expect(LOUNGE_TV_SCREEN.width).toBeCloseTo(2.6, 6);
    const size = new THREE.Box3().setFromObject(tv.object).getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(2.55);
    expect(size.x).toBeLessThan(2.8);
    expect(screenOf(tv).material.map).toBeInstanceOf(THREE.CanvasTexture);
    tv.dispose();
  });

  it('TV redraw count unchanged when slides and index unchanged', () => {
    const tv = new LoungeTv();
    const texture = screenOf(tv).material.map!;
    const v0 = texture.version;
    tv.update(0.016, SLIDES);
    const v1 = texture.version;
    expect(v1).toBe(v0 + 1);
    // Same slides (even rebuilt as equal copies), same slide index: no redraw.
    for (let i = 0; i < 100; i++) tv.update(0.05, SLIDES.map(s => ({ ...s })));
    expect(texture.version).toBe(v1);

    // The next slide after LOUNGE_SLIDE_SECONDS: one redraw.
    tv.update(LOUNGE_SLIDE_SECONDS, SLIDES);
    expect(texture.version).toBe(v1 + 1);
    tv.update(0.5, SLIDES);
    expect(texture.version).toBe(v1 + 1);

    // A paused TV (dt = 0) never advances.
    for (let i = 0; i < 10; i++) tv.update(0, SLIDES);
    expect(texture.version).toBe(v1 + 1);
    tv.dispose();
  });

  it('redraws when the shown slide content changes, but not for a change on another slide', () => {
    const tv = new LoungeTv();
    const texture = screenOf(tv).material.map!;
    tv.update(0.016, SLIDES); // scores
    const v = texture.version;
    const otherScores: LoungeSlide[] = [
      { kind: 'scores', rows: [{ name: 'Snake', record: 950 }, { name: 'Pong Blitz', record: 700 }] },
      ...SLIDES.slice(1),
    ];
    tv.update(0.016, otherScores);
    expect(texture.version).toBe(v + 1);

    tv.update(LOUNGE_SLIDE_SECONDS, otherScores); // league
    const v2 = texture.version;
    tv.update(0.016, SLIDES); // scores changed back, but league is on screen
    expect(texture.version).toBe(v2);
    tv.dispose();
  });

  it('dispose frees the canvas texture, every material and geometry, and detaches the TV', () => {
    const tv = new LoungeTv();
    const parent = new THREE.Group();
    parent.add(tv.object);
    const spies: ReturnType<typeof vi.spyOn>[] = [];
    const seen = new Set<{ dispose: () => void }>();
    tv.object.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return;
      for (const res of [obj.geometry, ...(Array.isArray(obj.material) ? obj.material : [obj.material])]) {
        if (seen.has(res)) continue;
        seen.add(res);
        spies.push(vi.spyOn(res, 'dispose'));
      }
    });
    const textureSpy = vi.spyOn(screenOf(tv).material.map!, 'dispose');
    tv.dispose();
    expect(spies.length).toBeGreaterThan(2);
    for (const spy of spies) expect(spy).toHaveBeenCalled();
    expect(textureSpy).toHaveBeenCalled();
    expect(tv.object.parent).toBeNull();
    // Updating after dispose is a no-op.
    expect(() => tv.update(LOUNGE_SLIDE_SECONDS, SLIDES)).not.toThrow();
  });
});
