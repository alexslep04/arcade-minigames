import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CROWD_BODY_RADIUS_M } from '../../src/world/crowd';
import { AREA_SPECS } from '../../src/world/doorRegistry';
import { EMPLOYEE_ROOM_BOUNDS } from '../../src/world/employeeRoom';
import { floorOf } from '../../src/world/floors';
import { InteractableManager } from '../../src/world/interactables';
import { JUKEBOX_SPOT, SPILL_SPOTS, TRASH_BINS, VENDING_MACHINES } from '../../src/world/jobSpots';
import {
  JUKEBOX_SPOTS,
  buildJukeboxes,
  isJukeboxId,
  jukeboxesVolumeAt,
  type JukeboxId,
} from '../../src/world/jukeboxes';
import { SCAVENGE_SPOTS } from '../../src/world/scavengeSpots';
import {
  TOKEN_TAP_BAR_LAYOUT,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  createWorkerNavigationGraph,
} from '../../src/world/scene';
import { SECURITY_CAMERAS, cameraSeesPoint } from '../../src/world/securityCameras';
import { buildArcade, buildWorld, type StaticBox } from './buildArcade';
import { createMock2dDocument, type Mock2dContext } from './mock2d';
import { walkGap } from './walkClearance';

const WORKING: ReadonlySet<JukeboxId> = new Set();
const NEW_SPOTS = JUKEBOX_SPOTS.slice(1);
const AREAS: Record<JukeboxId, { minX: number; maxX: number; minZ: number; maxZ: number }> = {
  jukebox: { minX: -31, maxX: -15.18, minZ: 2.17, maxZ: 23 },
  jukebox_arcade: { minX: -15, maxX: 13, minZ: -12.82, maxZ: 15 },
  jukebox_west_wing: { minX: -31, maxX: -15, minZ: -23, maxZ: 2 },
  jukebox_south_lounge: { minX: -15, maxX: 13, minZ: 15, maxZ: 23 },
  jukebox_casino: { minX: 17, maxX: 29, minZ: -17, maxZ: 17 },
  jukebox_break_room: EMPLOYEE_ROOM_BOUNDS,
};

const boundsOf = (object: THREE.Object3D) => {
  object.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(object);
};
const boxAt = ({ x, y, z, hx, hy, hz }: StaticBox) =>
  new THREE.Box3(new THREE.Vector3(x - hx, y - hy, z - hz), new THREE.Vector3(x + hx, y + hy, z + hz));
const materialsOf = (root: THREE.Object3D) => {
  const found = new Set<THREE.MeshBasicMaterial>();
  root.traverse((o) => { if (o instanceof THREE.Mesh) found.add(o.material as THREE.MeshBasicMaterial); });
  return [...found];
};
/** The colours of its lights, the OUT OF ORDER plate aside. */
const lightsOf = (jukebox: THREE.Object3D) => materialsOf(jukebox)
  .filter((m) => m instanceof THREE.MeshBasicMaterial && !m.userData.keepLit).map((m) => m.color.getHex());

function buildStandalone() {
  const scene = new THREE.Scene();
  const boxes: StaticBox[] = [];
  const physics = {
    addStaticBox: vi.fn((x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
      boxes.push({ x, y, z, hx, hy, hz });
      return { id: boxes.length };
    }),
  };
  const interactables = new InteractableManager();
  const jukeboxes = buildJukeboxes(scene, physics as unknown as Parameters<typeof buildJukeboxes>[1], interactables);
  scene.updateMatrixWorld(true);
  return { scene, boxes, interactables, jukeboxes };
}

describe('the jukeboxes (V6)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  beforeAll(() => { mock = createMock2dDocument(); });
  afterAll(() => mock.restore());

  it('there are six, the Token Tap\'s first and where it always stood', () => {
    expect(JUKEBOX_SPOTS.map(({ id }) => id)).toEqual(Object.keys(AREAS));
    expect(JUKEBOX_SPOTS[0]).toEqual({ id: 'jukebox', x: JUKEBOX_SPOT.x, z: JUKEBOX_SPOT.z, yaw: 0 });
    for (const { id } of JUKEBOX_SPOTS) expect(isJukeboxId(id)).toBe(true);
    for (const id of ['jukebox_', 'jukebox_lobby', 'vending_0']) expect(isJukeboxId(id)).toBe(false);
  });

  it('each is solid from the floor up, its collider fitting its mesh, and hides what is behind it', () => {
    const { boxes, interactables, jukeboxes } = buildStandalone();
    const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
    expect(boxes).toHaveLength(6);
    jukeboxes.props.forEach((jukebox, i) => {
      expect(jukebox.userData.interactableId).toBe(JUKEBOX_SPOTS[i].id);
      expect(occluders.has(jukebox)).toBe(true);
      const mesh = boundsOf(jukebox);
      const solid = boxAt(boxes[i]);
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(solid.min[axis]).toBeCloseTo(mesh.min[axis], 2);
        expect(solid.max[axis]).toBeCloseTo(mesh.max[axis], 2);
      }
      expect(solid.min.y).toBeCloseTo(0, 6);
    });
    jukeboxes.dispose();
  });

  it('they share their geometry and materials; only the Token Tap\'s lights are its own', () => {
    const { jukeboxes } = buildStandalone();
    const [tokenTap, ...others] = jukeboxes.props;
    const geometries = (o: THREE.Object3D) => o.children.map((m) => (m as THREE.Mesh).geometry);
    for (const other of others) {
      expect(geometries(other)).toEqual(geometries(tokenTap).slice(0, 7));
      geometries(other).forEach((g, i) => expect(g).toBe(geometries(tokenTap)[i]));
      materialsOf(other).forEach((m, i) => expect(m).toBe(materialsOf(others[0])[i]));
      expect(materialsOf(other).filter((m) => materialsOf(tokenTap).includes(m))).toHaveLength(2);
    }
    jukeboxes.dispose();
  });

  it('the broken jukebox is dark with an OUT OF ORDER light, and lights up when fixed', () => {
    const { jukeboxes, boxes } = buildStandalone();
    const [jukebox, ...others] = jukeboxes.props;
    expect(jukebox.name).toBe('lounge_jukebox');
    expect(jukebox.userData.interactableId).toBe('jukebox');
    expect([jukebox.position.x, jukebox.position.z]).toEqual([JUKEBOX_SPOT.x, JUKEBOX_SPOT.z]);
    const [solid] = boxes.filter(b => Math.abs(b.x - JUKEBOX_SPOT.x) < 0.1 && b.z < 3);
    expect(solid.z + solid.hz).toBeCloseTo(JUKEBOX_SPOT.frontZ, 1);

    const plate = jukebox.getObjectByName('jukebox_out_of_order') as THREE.Mesh;
    const { width, height } = (plate.geometry as THREE.PlaneGeometry).parameters;
    expect([width, height, plate.position.y]).toEqual([0.6, 0.3, 1.05]);
    const glows: THREE.MeshBasicMaterial[] = [];
    jukebox.traverse(o => {
      if (o !== plate && o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) glows.push(o.material);
    });
    const colours = () => glows.map(m => m.color.getHex());
    const lit = colours();
    expect(new Set(lit)).toEqual(new Set([0xff9f1c, 0xff2fa0, 0x00e5ff]));
    const ctx = ((plate.material as THREE.MeshBasicMaterial).map as THREE.CanvasTexture)
      .image.getContext('2d') as unknown as Mock2dContext;

    expect(plate.visible).toBe(false);
    for (let i = 0; i < 3; i++) jukeboxes.setTokenTapBroken(true);
    expect(plate.visible).toBe(true);
    for (const m of glows) expect(Math.max(m.color.r, m.color.g, m.color.b)).toBeLessThan(0.05);
    // The others play on, and have no plate.
    for (const other of others) {
      expect(new Set(lightsOf(other))).toEqual(new Set(lit));
      expect(other.getObjectByName('jukebox_out_of_order')).toBeUndefined();
    }
    // On top of the record window it covers.
    const hit = new THREE.Raycaster(
      new THREE.Vector3(JUKEBOX_SPOT.x, 1.05, 4), new THREE.Vector3(0, 0, -1)).intersectObject(jukebox, true)[0];
    expect(hit.object).toBe(plate);
    jukeboxes.setTokenTapBroken(false);
    expect(plate.visible).toBe(false);
    expect(colours()).toEqual(lit);
    expect(ctx.fillText.mock.calls.map(([text]) => text).join(' ')).toBe('OUT OF ORDER');

    jukeboxes.dispose();
    expect(jukebox.userData.interactableId).toBeUndefined();
  });

  it('dispose detaches them all, unregisters them and frees every geometry, material and texture', () => {
    const { scene, interactables, jukeboxes } = buildStandalone();
    const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
    const resources = new Set<{ dispose(): void }>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      resources.add(o.geometry).add(o.material);
      if (o.material.map) resources.add(o.material.map);
    });
    const spies = [...resources].map((resource) => vi.spyOn(resource, 'dispose'));
    expect(spies).toHaveLength(7 + 9 + 1);
    jukeboxes.dispose();
    jukeboxes.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(scene.children).toEqual([]);
    expect(occluders.size).toBe(0);
    for (const jukebox of jukeboxes.props) expect(jukebox.userData.interactableId).toBeUndefined();
  });
});

describe('where the jukeboxes stand (V6)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  let props: THREE.Object3D[];
  let own: StaticBox[];

  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
    props = JUKEBOX_SPOTS.map(({ id }) => arcade.registered(id) as THREE.Object3D);
    own = props.map((prop) => {
      const middle = boundsOf(prop).getCenter(new THREE.Vector3());
      const found = arcade.staticBoxes.filter((b) => new THREE.Vector3(b.x, b.y, b.z).distanceTo(middle) < 0.01);
      expect(found, prop.name).toHaveLength(1);
      return found[0];
    });
  });
  afterAll(() => mock.restore());

  /** `check` runs with the new jukeboxes out of the way of every sight line. */
  const without = <T>(check: () => T): T => {
    const added = props.slice(1);
    for (const prop of added) arcade.interactables.unregisterOccluder(prop);
    try {
      return check();
    } finally {
      for (const prop of added) arcade.interactables.registerOccluder(prop);
    }
  };
  /** Flat distance to the nearest of the new jukeboxes. */
  const gapTo = (p: { x: number; z: number }) => walkGap(p, p, own.slice(1));

  it('one in each area, inside its walls, its back to one of them and touching nothing', () => {
    JUKEBOX_SPOTS.forEach(({ id, x, z, yaw }, i) => {
      const box = boundsOf(props[i]);
      const area = AREAS[id];
      expect(box.min.x, id).toBeGreaterThan(area.minX);
      expect(box.max.x, id).toBeLessThan(area.maxX);
      expect(box.min.z, id).toBeGreaterThan(area.minZ);
      expect(box.max.z, id).toBeLessThan(area.maxZ);
      const others = arcade.staticBoxes.filter((b) => b !== own[i]);
      for (const other of others) expect(boxAt(other).intersectsBox(boxAt(own[i])), id).toBe(false);
      // A wall, taller than anyone, right behind the whole of its back.
      for (const side of [-0.45, 0, 0.45]) {
        const back = {
          x: x - Math.sin(yaw) * 0.41 + Math.cos(yaw) * side,
          z: z - Math.cos(yaw) * 0.41 - Math.sin(yaw) * side,
        };
        expect(others.some((b) => b.y + b.hy > 2.5 && walkGap(back, back, [b]) === 0), id).toBe(true);
      }
    });
  });

  it('each faces open floor that people can walk to', () => {
    const floor = arcade.world.getStaticFloor();
    const nodes = createGuardNavigationGraph();
    for (const { id, x, z, yaw } of JUKEBOX_SPOTS) {
      for (const ahead of [0.75, 1, 1.4]) {
        for (const side of [-0.2, 0, 0.2]) {
          const at = {
            x: x + Math.sin(yaw) * ahead + Math.cos(yaw) * side,
            z: z + Math.cos(yaw) * ahead - Math.sin(yaw) * side,
          };
          expect(floor.blockedDisc(at.x, at.z, CROWD_BODY_RADIUS_M), `${id} ${ahead} ${side}`).toBe(false);
          expect(nodes.some((node) => arcade.interactables.canWalk(node, at)), `${id} ${ahead} ${side}`).toBe(true);
        }
      }
    }
  });

  it('none is by a walked line, a door\'s swing, a search point, a job, a hiding spot or a seat', () => {
    for (const graph of [createCustomerNavigationGraph(), createGuardNavigationGraph(), createWorkerNavigationGraph()]) {
      graph.forEach((node, i) => {
        // The basement has its walks under these.
        for (const j of node.neighbors) if (j > i && (floorOf(node) === 0 || floorOf(graph[j]) === 0)) expect(walkGap(node, graph[j], own.slice(1)), `${i} -> ${j}`).toBeGreaterThan(1);
      });
    }
    for (const [id, entry] of arcade.doors) {
      for (const part of [0, 0.25, 0.5, 0.75, 1]) {
        entry.pivot.rotation.y = entry.openAngle * part;
        const swept = boundsOf(entry.pivot).expandByScalar(2 * CROWD_BODY_RADIUS_M);
        for (const box of own.slice(1)) expect(swept.intersectsBox(boxAt(box)), id).toBe(false);
      }
      entry.pivot.rotation.y = 0;
      entry.pivot.updateMatrixWorld(true);
    }
    for (const { id, searchPoints, waitPoint } of AREA_SPECS) {
      for (const p of [...searchPoints, ...(waitPoint ? [waitPoint] : [])]) expect(gapTo(p), id).toBeGreaterThan(1);
    }
    for (const p of [...SPILL_SPOTS, ...SCAVENGE_SPOTS, ...VENDING_MACHINES.map((m) => m.stand)]) {
      expect(gapTo(p), `${p.x}, ${p.z}`).toBeGreaterThan(1);
    }
    for (const bin of TRASH_BINS) expect(gapTo(bin), bin.area).toBeGreaterThan(0.6);
    const { casinoSeatSpots, barSeatSpots } = arcade.populated as unknown as Record<string, { x: number; z: number;
      approach: { x: number; z: number }; entry: { x: number; z: number } }[]>;
    for (const spot of [...casinoSeatSpots, ...barSeatSpots]) {
      for (const p of [spot, spot.approach, spot.entry]) expect(gapTo(p)).toBeGreaterThan(1);
    }
  });

  it('the Token Tap\'s is clear of the bar, its stools and the spills there by 0.6 m', () => {
    const L = TOKEN_TAP_BAR_LAYOUT;
    const { min, max } = boundsOf(props[0]);
    const gap = (minX: number, maxX: number, minZ: number, maxZ: number) =>
      Math.hypot(Math.max(0, minX - max.x, min.x - maxX), Math.max(0, minZ - max.z, min.z - maxZ));
    const patronX = L.counterX + L.counterHalfX + L.topOverhang;
    expect(gap(L.returnMinX, patronX, L.northReturnZ[0] - L.topOverhang, L.southReturnZ[1] + L.topOverhang)).toBeGreaterThanOrEqual(0.6);
    const half = L.stoolHalfExtent;
    for (const z of L.stoolZPositions) expect(gap(L.stoolX - half, L.stoolX + half, z - half, z + half)).toBeGreaterThanOrEqual(0.6);
    for (const { x, z, area } of SPILL_SPOTS) if (area === 'bar') expect(gap(x, x, z, z)).toBeGreaterThan(0.6);
  });

  it('they hide nobody on the floor from a camera, nor from a guard searching the Break Room', () => {
    const cameras = SECURITY_CAMERAS.filter(({ x, z }) => props.slice(1)
      .some((prop) => Math.hypot(prop.position.x - x, prop.position.z - z) < 14));
    expect(cameras.length).toBeGreaterThan(3);
    const floor = arcade.world.getStaticFloor();
    const eyes: THREE.Vector3[] = [];
    for (let x = -30.6; x < 29; x += 0.6) {
      for (let z = -28.4; z < 23; z += 0.6) {
        if (gapTo({ x, z }) < 4 && !floor.blockedDisc(x, z, CROWD_BODY_RADIUS_M)) eyes.push(new THREE.Vector3(x, 1.6, z));
      }
    }
    const seen = () => cameras.map((camera) => eyes.map((eye) => cameraSeesPoint(camera, eye, arcade.interactables)));
    expect(seen()).toEqual(without(seen));
    expect(seen().flat().filter(Boolean).length).toBeGreaterThan(50);

    const room = AREA_SPECS.find(({ id }) => id === 'employee_room')!;
    const { minX, maxX, minZ } = EMPLOYEE_ROOM_BOUNDS;
    // As far behind the jukebox as a body fits, which the samples miss.
    const behind = new THREE.Vector3(-10.55, 1.6, -28.2);
    const solids = arcade.staticBoxes.filter((b) => b.y - b.hy < 1.8 && b.y + b.hy > 0.1);
    expect(walkGap(behind, behind, solids)).toBeGreaterThan(CROWD_BODY_RADIUS_M);
    const inRoom = [...eyes.filter((e) => e.x > minX && e.x < maxX && e.z > minZ && e.z < -23.4), behind];
    const found = () => inRoom.map((eye) =>
      room.searchPoints.some((p) => arcade.interactables.hasLineOfSight(new THREE.Vector3(p.x, 1.6, p.z), eye)));
    expect(found()).toEqual(without(found));
    expect(found().at(-1)).toBe(true);
    expect(found().length).toBeGreaterThan(21);
  });
});

describe('the jukeboxes in a live world (V6)', () => {
  it('a power cut darkens them all, a breakdown the Token Tap\'s alone, and they go with the world', async () => {
    const mock = createMock2dDocument();
    try {
      const { world, registered } = await buildWorld();
      const props = JUKEBOX_SPOTS.map(({ id }) => registered(id) as THREE.Object3D);
      const working = props.map(lightsOf);
      const brightest = (jukebox: THREE.Object3D) => Math.max(...materialsOf(jukebox)
        .filter((m) => m instanceof THREE.MeshBasicMaterial && !m.userData.keepLit).flatMap((m) => m.color.toArray()));
      for (const jukebox of props) expect(brightest(jukebox)).toBe(1);
      world.setPowerOut(true);
      for (const jukebox of props) expect(brightest(jukebox)).toBeLessThan(0.25);
      world.setPowerOut(false);
      expect(props.map(lightsOf)).toEqual(working);
      world.setJukeboxBroken(true);
      expect(props.map(lightsOf).slice(1)).toEqual(working.slice(1));
      expect(brightest(props[0])).toBeLessThan(0.05);
      world.setJukeboxBroken(false);
      expect(props.map(lightsOf)).toEqual(working);
      world.dispose();
      for (const jukebox of props) expect(jukebox.userData.interactableId).toBeUndefined();
    } finally {
      mock.restore();
      vi.unstubAllGlobals();
    }
  });
});

describe('how loud the jukeboxes are (V6)', () => {
  const at = (id: JukeboxId) => JUKEBOX_SPOTS.find((spot) => spot.id === id)!;

  it('full at each, and nothing far from all', () => {
    for (const spot of JUKEBOX_SPOTS) expect(jukeboxesVolumeAt(spot, WORKING), spot.id).toBe(1);
    expect(jukeboxesVolumeAt({ x: 7, z: 4.5 }, WORKING)).toBe(0);
  });

  it.each([
    ['lobby', -15, 13, -23, -13], ['arcade hall', -15, 13, -13, 15], ['West wing', -31, -15, -23, 2],
    ['South lounge', -15, 13, 15, 23], ['Token Tap', -31, -15, 2, 23], ['corridor', 13, 17, -3, 3],
    ['casino', 17, 29, -17, 17],
  ] as const)('the music reaches the %s: at most a twentieth of its floor is silent', (_name, minX, maxX, minZ, maxZ) => {
    let silent = 0;
    let all = 0;
    for (let x = minX + 0.25; x < maxX; x += 0.5) {
      for (let z = minZ + 0.25; z < maxZ; z += 0.5) {
        all++;
        if (jukeboxesVolumeAt({ x, z }, WORKING) === 0) silent++;
      }
    }
    expect(silent / all).toBeLessThanOrEqual(0.05);
  });

  it('between two it follows the nearer, without a jump on the way', () => {
    const [from, to] = [at('jukebox_arcade'), at('jukebox_break_room')];
    const between = (t: number) => ({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t });
    const apart = Math.hypot(to.x - from.x, to.z - from.z);
    expect(jukeboxesVolumeAt(between(0.5), WORKING)).toBeCloseTo((20 - apart / 2) / 18, 9);
    expect(jukeboxesVolumeAt(between(5.6 / apart), WORKING)).toBeCloseTo(0.8, 9);
    expect(jukeboxesVolumeAt(between(1 - 5.6 / apart), WORKING)).toBeCloseTo(0.8, 9);
    let last = 1;
    for (let t = 0; t <= 1; t += 0.001) {
      const volume = jukeboxesVolumeAt(between(t), WORKING);
      expect(Math.abs(volume - last)).toBeLessThan(0.0011);
      expect(volume).toBeGreaterThan(0.68);
      last = volume;
    }
  });

  it('a broken one is left out, and the others play on', () => {
    const broken = new Set<JukeboxId>(['jukebox']);
    // At the broken one only the West wing's is heard, by its own distance.
    const [tokenTap, westWing] = [at('jukebox'), at('jukebox_west_wing')];
    const apart = Math.hypot(tokenTap.x - westWing.x, tokenTap.z - westWing.z);
    expect(jukeboxesVolumeAt(tokenTap, broken)).toBeCloseTo((20 - apart) / 18, 9);
    expect(jukeboxesVolumeAt(tokenTap, new Set<JukeboxId>(['jukebox', 'jukebox_west_wing']))).toBe(0);
    for (const spot of NEW_SPOTS) expect(jukeboxesVolumeAt(spot, broken), spot.id).toBe(1);
  });
});
