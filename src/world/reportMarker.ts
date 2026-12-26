import * as THREE from 'three';

/** Height of a reporter's "!" marker above the floor (customer hats top out near 1.8 m). */
const REPORT_MARKER_HEIGHT_M = 2.25;

/** The "!" over everyone walking off to report the player. One texture and material, drawn on the first report. */
export class ReportMarkers {
  private material: THREE.SpriteMaterial | null = null;
  /** Each person's marker, built on their first report and reused. */
  private readonly sprites = new Map<THREE.Object3D, THREE.Sprite>();

  show(person: THREE.Object3D, visible: boolean): void {
    let sprite = this.sprites.get(person);
    if (!sprite) {
      if (!visible) return;
      sprite = new THREE.Sprite(this.material ??= createMarkerMaterial());
      sprite.name = 'report_marker';
      sprite.position.set(0, REPORT_MARKER_HEIGHT_M, 0);
      sprite.scale.set(0.45, 0.45, 1);
      person.add(sprite);
      this.sprites.set(person, sprite);
    }
    sprite.visible = visible;
  }

  /** Sprites are not meshes, so whoever frees the bodies' meshes misses them. */
  dispose(): void {
    this.material?.map?.dispose();
    this.material?.dispose();
    this.material = null;
    this.sprites.clear();
  }
}

/** A yellow "!" disc. */
function createMarkerMaterial(): THREE.SpriteMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.beginPath();
    ctx.arc(32, 32, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd23f';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#1b1b1b';
    ctx.stroke();
    ctx.fillStyle = '#1b1b1b';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 32, 34);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: texture, transparent: true });
}
