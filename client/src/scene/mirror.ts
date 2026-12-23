import * as THREE from 'three';
import type { Stage } from './stage';

/**
 * What still water mirrors: an arena's own props (the hideout's glowing arches and dead trees), drawn from a camera
 * reflected in the water's surface (at `level`) into a small buffer the floor shader reads, bent by its ripples. The props
 * don't move, so it's drawn again only when the camera does, or when they're laid out anew or something else in it moves.
 * Only objects on MIRROR_LAYER are seen, and every light is on it too, so the props' materials stay as they were.
 */

export const MIRROR_LAYER = 2;
const SIZE = 640;

export class Mirror {
  private readonly target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly seen = new THREE.Matrix4();
  private stale = true;
  private readonly plane = new THREE.Plane();
  private readonly clip = new THREE.Vector4();
  private readonly q = new THREE.Vector4();
  private readonly black = new THREE.Color(0, 0, 0);
  private readonly was = new THREE.Color();

  constructor(private readonly stage: Stage, private readonly level = 0) {
    this.camera.layers.set(MIRROR_LAYER);
    const u = stage.lifeUniforms;
    u.uMirror.value = this.target.texture;
  }

  /** Everything may have changed: draw it again next frame. */
  refresh(): void {
    this.stale = true;
  }

  setOn(on: boolean): void {
    this.stage.lifeUniforms.uHasMirror.value = on ? 1 : 0;
    this.stale = true;
  }

  render(): void {
    const { renderer, camera, scene } = this.stage;
    // (until the sun's shadow map is drawn, or drawn again after a new layout, there's nothing to light the props by)
    if (!this.stage.shadowsReady()) return void (this.stale = true);
    camera.updateMatrixWorld();
    const now = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.stale && now.equals(this.seen)) return;
    this.seen.copy(now);
    this.stale = false;
    const h = SIZE, w = Math.round(SIZE * camera.aspect);
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    // the camera as far under the water as it is above it, looking up along the reflected line
    const m = this.camera;
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
    const y = 2 * this.level - eye.y;
    m.position.set(eye.x, y, eye.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(eye.x + fwd.x, y - fwd.y, eye.z + fwd.z);
    m.updateMatrixWorld();
    m.projectionMatrix.copy(camera.projectionMatrix);
    // where a point on the water falls in this picture
    (this.stage.lifeUniforms.uMirrorAt.value as THREE.Matrix4)
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // nothing under the water's surface is mirrored by it: the near plane laid along it
    this.plane.set(new THREE.Vector3(0, 1, 0), -this.level).applyMatrix4(m.matrixWorldInverse);
    const c = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = m.projectionMatrix.elements;
    this.q.set((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(this.q));
    e[2] = c.x;
    e[6] = c.y;
    e[10] = c.z + 1;
    e[14] = c.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();

    const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate, bg = scene.background;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.was);
    renderer.shadowMap.needsUpdate = false;
    scene.background = null;
    renderer.setClearColor(this.black, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, m);
    renderer.setRenderTarget(before);
    renderer.setClearColor(this.was, alpha);
    scene.background = bg;
    renderer.shadowMap.needsUpdate = shadows;
  }
}
