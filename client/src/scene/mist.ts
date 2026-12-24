import * as THREE from 'three';
import type { Stage } from './stage';
import { settings } from '../settings';

/**
 * Mist hanging over a Blender arena's floor (the Dimir hideout), ray-marched as a real volume: every pixel's line of
 * sight is walked through it, and at each step the mist there is lit by what falls on that very spot. The light is the
 * floor's own lightmap, read where a ray from the sun through that spot would land: so each shaft stands exactly on
 * the pool of light Blender drew for it, slants the way the sun does, and is broken by the same branches. The blue
 * magic lights it from below (the glow map, blurred), and each glowing prop from where it stands.
 *
 * It's marched into a small buffer (a third of the scene's height, or a quarter on low detail), since mist has no fine
 * detail to lose, then laid back over the picture twice: on the floor's plane, where cards and props stand in front of
 * it, and, much fainter, over everything, so the light passes over the cards too without veiling them.
 */

export interface MistOptions {
  /** the direction toward the sun, in the game's axes (x right, y up, z toward you) */
  sun: THREE.Vector3;
  /** how high the mist reaches at the table circle's usual size */
  top: number;
  /** how thick it is; and how much of it lies over the cards (0..1) */
  density: number;
  over: number;
  light: string;
  glow: string;
  /** its lamps' colour, when it isn't the magic's */
  lamp?: string;
}

const NOISE = 32;

/** Tileable smooth 3D noise, one byte a cell: the wisps. */
export function noiseVolume(): THREE.Data3DTexture {
  const data = new Uint8Array(NOISE ** 3);
  const lattice = (p: number, s: number) => {
    const v = new Float32Array(p ** 3).map((_, i) => {
      const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
      return x - Math.floor(x);
    });
    return (x: number, y: number, z: number) => {
      const f = [x, y, z].map((c) => (c / NOISE) * p);
      const i = f.map(Math.floor);
      const t = f.map((c, k) => { const u = c - i[k]; return u * u * (3 - 2 * u); });
      let sum = 0;
      for (let c = 0; c < 8; c++) {
        const b = [c & 1, (c >> 1) & 1, (c >> 2) & 1];
        const w = b.reduce((a, on, k) => a * (on ? t[k] : 1 - t[k]), 1);
        const j = i.map((q, k) => (q + b[k]) % p);
        sum += w * v[j[0] + p * (j[1] + p * j[2])];
      }
      return sum;
    };
  };
  const o1 = lattice(4, 1), o2 = lattice(8, 2), o3 = lattice(16, 3);
  let n = 0;
  for (let z = 0; z < NOISE; z++) for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) data[n++] = 255 * (o1(x, y, z) * 0.55 + o2(x, y, z) * 0.3 + o3(x, y, z) * 0.15);
  const t = new THREE.Data3DTexture(data, NOISE, NOISE, NOISE);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export const FULLSCREEN = /* glsl */ `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Mist {
  /** the mist laid over the picture: add it to the arena's group */
  readonly group = new THREE.Group();
  /** glowing props that light it: x, y, z, and how far their light carries */
  readonly lamps = { value: Array.from({ length: 8 }, () => new THREE.Vector4()) };
  readonly lampCount = { value: 0 };
  /** each lamp's own colour, and how strongly it lights the mist (at first, the magic's) */
  readonly lampCols: { value: THREE.Color[] };
  private readonly target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly march: THREE.ShaderMaterial;
  private readonly inverse = { value: new THREE.Matrix4() };
  private readonly eye = { value: new THREE.Vector3() };
  private readonly screen = { value: new THREE.Vector2(1, 1) };

  constructor(private readonly stage: Stage, o: MistOptions, ground = 0) {
    const u = stage.lifeUniforms;
    const sun = o.sun.clone().normalize();
    this.lampCols = { value: Array.from({ length: 8 }, () => new THREE.Color(o.glow).multiplyScalar(0.85)) };
    this.march = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      defines: { STEPS: 16 },
      uniforms: {
        // the floor's own, shared, so the mist can't fall out of step with it
        uTime: u.uTime, uMats: u.uMats, uMatCount: u.uMatCount, uMatLost: u.uMatLost, uCircle: u.uCircle, uFloorRect: u.uFloorRect,
        uFloorLight: u.uFloorLight, uHasLight: u.uHasLight, uGold: u.uGold, uHasGold: u.uHasGold, uBolt: u.uBolt,
        uInverse: this.inverse, uEye: this.eye, uLamps: this.lamps, uLampCols: this.lampCols, uLampCount: this.lampCount,
        uNoise: { value: noiseVolume() }, uSun: { value: sun }, uTop: { value: o.top }, uDensity: { value: o.density },
        uLight: { value: new THREE.Color(o.light) }, uGlow: { value: new THREE.Color(o.glow) }, uGround: { value: ground },
      },
      vertexShader: FULLSCREEN,
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform float uTime; uniform vec4 uMats[4]; uniform int uMatCount; uniform float uMatLost[4]; uniform vec3 uCircle; uniform vec4 uFloorRect;
        uniform sampler2D uFloorLight; uniform float uHasLight; uniform sampler2D uGold; uniform float uHasGold; uniform float uBolt;
        uniform mat4 uInverse; uniform vec3 uEye; uniform vec4 uLamps[8]; uniform vec3 uLampCols[8]; uniform int uLampCount;
        uniform sampler3D uNoise; uniform vec3 uSun; uniform float uTop; uniform float uDensity; uniform vec3 uLight; uniform vec3 uGlow; uniform float uGround;
        varying vec2 vUv;
        vec2 floorUv(vec2 p) { return vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, 0.5226 - (p.y - uFloorRect.y) / uFloorRect.w); }
        void main() {
          vec4 far = uInverse * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          // (heights here are over the ground)
          vec3 eye = uEye - vec3(0.0, uGround, 0.0);
          vec3 dir = normalize(far.xyz / far.w - uEye);
          float k = uCircle.z / 9.0;
          float top = uTop * k;
          // through the layer, from where the ray enters it to the water
          if (dir.y > -0.02) { gl_FragColor = vec4(0.0); return; }
          float t0 = max(0.0, (top - eye.y) / dir.y), t1 = -eye.y / dir.y;
          if (t1 <= t0) { gl_FragColor = vec4(0.0); return; }
          float dt = (t1 - t0) / float(STEPS);
          // each pixel starts a different fraction of a step in, so the steps don't show as bands
          float t = t0 + dt * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 sum = vec3(0.0);
          float seen = 1.0;
          for (int i = 0; i < STEPS; i++) {
            vec3 x = eye + dir * t;
            t += dt;
            float h = max(x.y, 0.0) / k;
            // wisps: two sizes of noise drifting different ways
            vec3 q = x / k;
            float n = texture(uNoise, q * vec3(0.024, 0.05, 0.024) + vec3(uTime * 0.008, -uTime * 0.004, uTime * 0.005)).r;
            n = n * 0.65 + texture(uNoise, q * vec3(0.07, 0.11, 0.07) - vec3(uTime * 0.013, uTime * 0.01, -uTime * 0.007)).r * 0.35;
            float wisp = smoothstep(0.34, 0.68, n);
            // thick on the water, thinning upward; a clearer haze above for the shafts to show in
            float d = exp(-h * 0.7) * wisp * 1.5 + (0.1 + 0.4 * wisp) * smoothstep(uTop, uTop * 0.45, h);
            // thinner over the players' mats, so cards read
            float over = 0.0;
            for (int m = 0; m < 4; m++) {
              if (m >= uMatCount) break;
              vec4 b = uMats[m];
              vec2 e = abs(x.xz - (b.xy + b.zw) * 0.5) - (b.zw - b.xy) * 0.5;
              over = max(over, smoothstep(1.2, -1.2, max(e.x, e.y)) * (1.0 - 0.8 * uMatLost[m]));
            }
            d *= uDensity * (1.0 - 0.6 * over) / k;
            // the shaft this spot stands in, if any: the light where a ray from the sun through it lands
            vec2 at = floorUv(x.xz - uSun.xz * (x.y / uSun.y));
            float inside = step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
            float lum = uHasLight > 0.5 ? dot(textureLod(uFloorLight, at, 1.0).rgb, vec3(0.3, 0.5, 0.2)) * inside : 0.0;
            float shaft = smoothstep(0.2, 0.68, lum);
            // the branches it came through split it into rays: noise that's the same all the way along each ray
            vec2 land = (x.xz - uSun.xz * (x.y / uSun.y)) / k;
            float ray = texture(uNoise, vec3(land * 0.11, uTime * 0.006)).r * 0.6 + texture(uNoise, vec3(land * 0.29, 0.37 - uTime * 0.009)).r * 0.4;
            shaft *= 0.18 + 1.25 * smoothstep(0.36, 0.66, ray);
            vec3 lit = uLight * (0.024 + 1.05 * shaft * smoothstep(uTop, uTop * 0.55, h));
            // the magic under it
            if (uHasGold > 0.5 && h < 5.0) {
              float g = textureLod(uGold, floorUv(x.xz), 5.0).r;
              lit += uGlow * g * exp(-h * 0.75) * 3.2 * uBolt;
            }
            for (int l = 0; l < 8; l++) {
              if (l >= uLampCount) break;
              vec3 r = (x - uLamps[l].xyz) / uLamps[l].w;
              lit += uLampCols[l] * exp(-dot(r, r) * 2.2) * uBolt;
            }
            float a = 1.0 - exp(-d * dt);
            sum += lit * a * seen;
            seen *= 1.0 - a;
          }
          gl_FragColor = vec4(sum, 1.0 - seen);
        }`,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const m = new THREE.Mesh(tri, this.march);
    m.frustumCulled = false;
    this.scene.add(m);

    // laid over the picture: its light added, what's behind it dimmed by as much as it hides
    const lay = (share: number, vertexShader: string, depthTest: boolean) => new THREE.ShaderMaterial({
      uniforms: { uMist: { value: this.target.texture }, uScreen: this.screen, uShare: { value: share } },
      transparent: true, depthWrite: false, depthTest,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMist; uniform vec2 uScreen; uniform float uShare;
        void main() {
          // it was marched with a different start for each pixel: five taps smooth the grain that leaves
          vec2 uv = gl_FragCoord.xy / uScreen, t = 1.0 / vec2(textureSize(uMist, 0));
          vec4 c = texture2D(uMist, uv) * 0.2 + 0.2 * (texture2D(uMist, uv + t * vec2(1.5, 0.5)) + texture2D(uMist, uv + t * vec2(-0.5, 1.5)) + texture2D(uMist, uv + t * vec2(-1.5, -0.5)) + texture2D(uMist, uv + t * vec2(0.5, -1.5)));
          gl_FragColor = vec4(c.rgb, c.a * 0.75) * uShare;
        }`,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(500, 500).rotateX(-Math.PI / 2), lay(1 - o.over, /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, true));
    plane.position.y = 0.012;
    plane.renderOrder = -2;       // under anything else see-through that lies on the floor
    const over = new THREE.Mesh(tri, lay(o.over, FULLSCREEN, false));
    over.renderOrder = 9;
    for (const x of [plane, over]) { x.frustumCulled = false; this.group.add(x); }
  }

  /** March the mist for this frame's camera (called once it has been placed, before the scene is drawn). */
  render(): void {
    const { renderer, camera } = this.stage;
    const low = settings.floorDetail === 'low';
    const w = this.stage.sceneBuffer(this.screen.value);
    const cut = low ? 4 : 3;
    const tw = Math.max(1, Math.round(w.x / cut)), th = Math.max(1, Math.round(w.y / cut));
    if (this.target.width !== tw || this.target.height !== th) this.target.setSize(tw, th);
    const steps = low ? 9 : 16;
    if (this.march.defines.STEPS !== steps) { this.march.defines.STEPS = steps; this.march.needsUpdate = true; }
    camera.updateMatrixWorld();
    this.eye.value.setFromMatrixPosition(camera.matrixWorld);
    this.inverse.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    const before = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.shadowMap.needsUpdate = shadows;
  }
}
