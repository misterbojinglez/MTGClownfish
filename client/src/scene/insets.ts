import * as THREE from 'three';
import type { Stage } from './stage';

/**
 * Pictures in the picture: the same live table seen by further cameras, each looking straight down on one stretch of it,
 * drawn over the scene and under the cards held up in front of it (your hand, the stack). What they show and where is
 * decided in game/offscreen.ts.
 *
 * Each is drawn into a buffer of its own first: drawn straight to the screen it could have neither round corners nor
 * fade, and its materials would be compiled a second time (the scene is otherwise only ever drawn into a buffer).
 */

/** Sizes of particles drawn as points are in pixels of the main view: how much smaller they are in what's being drawn now. */
export const pointScale: THREE.IUniform<number> = { value: 1 };

/** On screen, in CSS pixels from the top left. */
export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** a longer lens than the table's: a small picture reads better flat */
const FOV = 20;
/** not quite straight down, so flyers and what rises off a card still show their height */
const PITCH = 1.4;
/** the corners' rounding, CSS pixels (.board-inset's border-radius) */
const RADIUS = 10;

export class Inset {
  readonly camera = new THREE.PerspectiveCamera(FOV, 2, 4, 400);
  /** 0..1; nothing is drawn at 0 */
  opacity = 0;
  /** where it is now, and the size it comes to rest at (which its buffer is made for) */
  rect: ScreenRect = { x: 0, y: 0, w: 1, h: 1 };
  full = { w: 1, h: 1 };
  /** the stretch of table it looks at */
  private readonly corners: THREE.Vector3[] = [];
  readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  readonly quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { uMap: { value: this.target.texture }, uAt: { value: new THREE.Vector4() }, uSize: { value: new THREE.Vector2(1, 1) }, uOpacity: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform vec4 uAt; varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(mix(uAt.xy, uAt.zw, uv), 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform vec2 uSize; uniform float uOpacity; varying vec2 vUv;
        void main() {
          vec2 q = abs(vUv - 0.5) * uSize - uSize * 0.5 + ${RADIUS}.0;
          float d = length(max(q, 0.0)) - ${RADIUS}.0;
          float a = smoothstep(0.5, -0.5, d) * uOpacity;
          gl_FragColor = vec4(texture2D(uMap, vUv).rgb, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );

  constructor() {
    this.quad.frustumCulled = false;
  }

  /** Look at this stretch of the table (its corners), filling the picture. */
  lookAt(corners: THREE.Vector3[]): void {
    const aspect = this.full.w / this.full.h;
    if (this.corners.length === corners.length && this.camera.aspect === aspect && corners.every((c, i) => c.equals(this.corners[i]))) return;
    this.corners.splice(0, this.corners.length, ...corners.map((c) => c.clone()));
    const cam = this.camera;
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
    const at = corners.reduce((a, c) => a.add(c), new THREE.Vector3()).multiplyScalar(1 / corners.length);
    const p = new THREE.Vector3();
    const place = (dist: number) => {
      cam.position.set(at.x, at.y + Math.sin(PITCH) * dist, at.z + Math.cos(PITCH) * dist);
      cam.lookAt(at);
      cam.updateMatrixWorld(true);
      let x = 0, y0 = Infinity, y1 = -Infinity;
      for (const c of corners) {
        p.copy(c).project(cam);
        x = Math.max(x, Math.abs(p.x));
        y0 = Math.min(y0, p.y);
        y1 = Math.max(y1, p.y);
      }
      return { x, y0, y1 };
    };
    // the closest it can be with all of it in sight, centred (a few rounds: the one moves the other)
    let dist = 60;
    for (let round = 0; round < 4; round++) {
      let lo = 10, hi = 380;
      for (let i = 0; i < 20; i++) {
        dist = (lo + hi) / 2;
        const b = place(dist);
        if (b.x <= 1 && (b.y1 - b.y0) / 2 <= 1) hi = dist;
        else lo = dist;
      }
      const b = place(dist);
      at.z -= ((b.y0 + b.y1) / 2) * dist * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    }
    place(dist);
  }

  /** Where a point of the table shows in it (CSS pixels on screen). */
  toScreen(world: THREE.Vector3): { x: number; y: number } {
    const v = world.clone().project(this.camera);
    return { x: this.rect.x + (v.x * 0.5 + 0.5) * this.rect.w, y: this.rect.y + (-v.y * 0.5 + 0.5) * this.rect.h };
  }
}

export class Insets {
  readonly list = new Set<Inset>();
  private readonly flat = new THREE.Scene();
  private readonly lens = new THREE.Camera();

  constructor(private readonly stage: Stage) {}

  add(): Inset {
    const inset = new Inset();
    this.list.add(inset);
    this.flat.add(inset.quad);
    return inset;
  }

  /** One drawn off the edge of the screen, for Stage.rehearse; returns what takes it away. */
  rehearse(): () => void {
    const inset = this.add();
    inset.opacity = 1;
    inset.rect = { x: -5000, y: 0, w: 1, h: 1 };
    return () => {
      this.list.delete(inset);
      inset.quad.removeFromParent();
      inset.target.dispose();
    };
  }

  /**
   * Called by the Stage once the scene is on screen, before what's held up in front of it. `mainRatio`: the main view's
   * pixels per CSS pixel. (The pictures always have the canvas's: small as they are, they need it.)
   */
  draw(mainRatio: number): void {
    const { renderer: r, scene, camera } = this.stage;
    const ratio = r.getPixelRatio();
    const fog = scene.fog as THREE.Fog;
    let any = false;
    for (const inset of this.list) {
      const { quad, target, rect, full } = inset;
      quad.visible = inset.opacity > 0.004;
      if (!quad.visible) continue;
      any = true;
      const w = Math.max(1, Math.round(full.w * ratio)), h = Math.max(1, Math.round(full.h * ratio));
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      const near = fog.near, far = fog.far;
      const dist = inset.camera.position.y;
      fog.near = dist + 40;
      fog.far = dist + 110;
      const lens = (fov: number) => Math.tan(THREE.MathUtils.degToRad(fov / 2));
      pointScale.value = (h / lens(FOV)) / ((window.innerHeight * mainRatio) / lens(camera.fov));
      r.setRenderTarget(target);
      r.render(scene, inset.camera);
      r.setRenderTarget(null);
      pointScale.value = 1;
      fog.near = near;
      fog.far = far;
      const u = quad.material.uniforms;
      const W = window.innerWidth, H = window.innerHeight;
      u.uAt.value.set((rect.x / W) * 2 - 1, 1 - ((rect.y + rect.h) / H) * 2, ((rect.x + rect.w) / W) * 2 - 1, 1 - (rect.y / H) * 2);
      u.uSize.value.set(rect.w, rect.h);
      u.uOpacity.value = inset.opacity;
    }
    if (!any) return;
    const auto = r.autoClear;
    r.autoClear = false;
    r.render(this.flat, this.lens);
    r.autoClear = auto;
  }
}
