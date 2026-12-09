import * as THREE from 'three';

/**
 * Cloud shadows drifting over a battlefield on the wind (the Boros fortress's noon sky; the Meadow had them first): one
 * tileable cloud map (soft fbm, generated here) that slides across the table. A multiply-blended sheet lying just above
 * the battlefield shades the floor and the cards lying on it, so a cloud's edge is seen to pass over them; its shadow
 * a little cooler than the sunlight it takes away, as shade under an open sky is.
 */

const SIZE = 128;

export interface CloudOptions {
  /** world units one tile of the map covers (clouds come out a fifth to a quarter of it across) */
  tile: number;
  /** how fast they drift, units per second */
  speed: number;
  /** how dark a cloud's shadow is at its heart (0..1) */
  depth: number;
  /** how much of the sky is cloud: the map's threshold (0.5 about half; higher, fewer) */
  threshold: number;
  /** the way the wind blows, across the table (x, z) */
  wind: THREE.Vector2;
}

function cloudData(threshold: number): Float32Array {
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
      const k = Math.min(1, Math.max(0, (v - threshold) / 0.1));
      out[y * SIZE + x] = k * k * (3 - 2 * k);
    }
  }
  return out;
}

export class Clouds {
  readonly texture: THREE.DataTexture;
  readonly sheet: THREE.Mesh;
  private readonly uniforms: { uCloud: THREE.IUniform; uCloudXf: THREE.IUniform<THREE.Vector3>; uDepth: THREE.IUniform<number> };
  private readonly wind: THREE.Vector2;

  constructor(private readonly opts: CloudOptions) {
    const data = cloudData(opts.threshold);
    this.texture = new THREE.DataTexture(Uint8Array.from(data, (v) => Math.round(v * 255)), SIZE, SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.wind = opts.wind.clone().normalize();
    this.uniforms = { uCloud: { value: this.texture }, uCloudXf: { value: new THREE.Vector3(0, 0, 1 / opts.tile) }, uDepth: { value: opts.depth } };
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
        uniform sampler2D uCloud;
        uniform vec3 uCloudXf;
        uniform float uDepth;
        varying vec2 vP;
        void main() {
          float c = texture2D(uCloud, (vP + uCloudXf.xy) * uCloudXf.z).r;
          // the sun taken away, the cooler skylight left: blue held back a little less than red
          vec3 shade = vec3(1.0) - uDepth * c * vec3(1.0, 0.93, 0.78);
          gl_FragColor = vec4(shade, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
    });
    // just above the cards lying on the table (under anything raised: a lifted card, the props above their feet)
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mat);
    this.sheet.rotation.x = -Math.PI / 2;
    this.sheet.position.y = 0.32;
    // first among the see-through things, so glows and badges drawn later stay bright
    this.sheet.renderOrder = -1;
    this.sheet.frustumCulled = false;
  }

  /** Where the wind has taken them by t (seconds). */
  tick(t: number): void {
    const o = this.uniforms.uCloudXf.value;
    o.x = -this.wind.x * this.opts.speed * t;
    o.y = -this.wind.y * this.opts.speed * t;
  }

  dispose(): void {
    this.texture.dispose();
    this.sheet.geometry.dispose();
    (this.sheet.material as THREE.Material).dispose();
  }
}
