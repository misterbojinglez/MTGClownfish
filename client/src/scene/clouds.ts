import * as THREE from 'three';
import { WIND_DIR } from './environments';

/**
 * Cloud shadows drifting over the meadow on the wind: one tileable cloud map (soft fbm, generated here) that slides
 * across the table. A multiply-blended sheet lying just above the battlefield shades the ground and the cards on it;
 * the grass blades and flowers read the same map in their shaders (CLOUD_GLSL), and the goat samples it here
 * (shadeAt), so everything darkens together as a cloud passes over.
 */

const SIZE = 128;
/** world units one tile of the map covers (clouds ~15-30 across) */
const TILE = 110;
/** how fast they drift, units per second */
const SPEED = 1.6;
/** how dark a cloud's shadow is at its heart */
const DEPTH = 0.42;

function cloudData(): Float32Array {
  // tileable value noise: lattice values wrap at the period, octaves summed
  const rnd = (i: number, j: number, p: number, s: number) => {
    const x = Math.sin(((i % p) + p) % p * 127.1 + (((j % p) + p) % p) * 311.7 + s * 74.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let v = 0;
      let a = 0.5;
      let norm = 0;
      for (let o = 0; o < 4; o++) {
        const p = 4 << o;
        const fx = (x / SIZE) * p;
        const fy = (y / SIZE) * p;
        const i = Math.floor(fx);
        const j = Math.floor(fy);
        const u = fx - i;
        const w = fy - j;
        const su = u * u * (3 - 2 * u);
        const sw = w * w * (3 - 2 * w);
        const n = (rnd(i, j, p, o) * (1 - su) + rnd(i + 1, j, p, o) * su) * (1 - sw) + (rnd(i, j + 1, p, o) * (1 - su) + rnd(i + 1, j + 1, p, o) * su) * sw;
        v += n * a;
        norm += a;
        a *= 0.5;
      }
      v /= norm;
      // shadow strength 0..1: clear sky between soft-edged clouds
      const k = Math.min(1, Math.max(0, (v - 0.5) / 0.11));
      out[y * SIZE + x] = k * k * (3 - 2 * k);
    }
  }
  return out;
}

/** GLSL for a shader that shades itself by the clouds: cloudShade(world xz) is 1 in sunlight, darker under a cloud. */
export const CLOUD_GLSL = /* glsl */ `
  uniform sampler2D uCloud;
  uniform vec3 uCloudXf;   // offset x, z, 1 / tile
  float cloudShade(vec2 p) {
    return 1.0 - ${DEPTH.toFixed(2)} * texture2D(uCloud, (p + uCloudXf.xy) * uCloudXf.z).r;
  }
`;

export class Clouds {
  readonly texture: THREE.DataTexture;
  /** uniforms for any shader using CLOUD_GLSL (shared by reference, kept moving by tick) */
  readonly uniforms: { uCloud: THREE.IUniform; uCloudXf: THREE.IUniform<THREE.Vector3> };
  readonly sheet: THREE.Mesh;
  private readonly data = cloudData();

  constructor() {
    // 8-bit (always filterable); shadeAt reads the unrounded values, a hair's difference
    this.texture = new THREE.DataTexture(Uint8Array.from(this.data, (v) => Math.round(v * 255)), SIZE, SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.uniforms = { uCloud: { value: this.texture }, uCloudXf: { value: new THREE.Vector3(0, 0, 1 / TILE) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vP = w.xz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${CLOUD_GLSL}
        varying vec2 vP;
        void main() { gl_FragColor = vec4(vec3(cloudShade(vP)), 1.0); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
    });
    // just above the cards lying on the table (but under anything raised: the goat, the grass's tops, a lifted card)
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mat);
    this.sheet.rotation.x = -Math.PI / 2;
    this.sheet.position.y = 0.32;
    // first among the see-through things, so glows and badges drawn later stay bright
    this.sheet.renderOrder = -1;
    this.sheet.frustumCulled = false;
  }

  tick(t: number): void {
    const o = this.uniforms.uCloudXf.value;
    o.x = -WIND_DIR.x * SPEED * t;
    o.y = -WIND_DIR.y * SPEED * t;
  }

  /** The cloud shade at a world point (as cloudShade). */
  shadeAt(x: number, z: number): number {
    const o = this.uniforms.uCloudXf.value;
    let u = ((x + o.x) / TILE) * SIZE - 0.5;
    let v = ((z + o.y) / TILE) * SIZE - 0.5;
    u = ((u % SIZE) + SIZE) % SIZE;
    v = ((v % SIZE) + SIZE) % SIZE;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = u - i;
    const fv = v - j;
    const at = (a: number, b: number) => this.data[(b % SIZE) * SIZE + (a % SIZE)];
    const c = (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
    return 1 - DEPTH * c;
  }
}
