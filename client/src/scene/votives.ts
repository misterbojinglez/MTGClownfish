import * as THREE from 'three';
import type { Stage } from './stage';
import { BURN_GLSL, NOISE_GLSL } from './environments';
import { settings } from '../settings';

/**
 * The votive candles that mark out the ritual circle's play areas: stubs of wax and little glasses set down by hand round
 * each, so their line wanders, bunches and leaves gaps. The ends of a play area, where the piles lie, have theirs beyond them.
 *
 * Three instanced draws (wax, glass, flames). What they throw on the ground goes to the floor's shader as a small map
 * (uVotive: how much light, and from where), so the carving is raked by it. They go out when the table starts to
 * close up into a duel, and are lit again, from the middle outward, round the new places. A lost player's are put out by the fire.
 */

/** how far past a play area's end its piles of cards reach (layout.ts) */
const PILES = 3.2;
const REACH = 5;

interface Votive { x: number; z: number; h: number; r: number; glass: boolean; seed: number; order: number }

/** How far outside a mat a point is. */
const outside = (m: THREE.Vector4, x: number, z: number) => {
  const qx = Math.abs(x - (m.x + m.z) / 2) - (m.z - m.x) / 2, qz = Math.abs(z - (m.y + m.w) / 2) - (m.w - m.y) / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
};

const COMMON = /* glsl */ `
  uniform float uTime; uniform float uAge; uniform float uOut; uniform vec4 uMats[4]; uniform int uMatCount; uniform float uMatLost[4]; uniform vec4 uRift[4];
  attribute vec4 aAt;    // x, z, height, radius
  attribute vec3 aHow;   // its own number, when it's lit, whether it stands in a glass
  ${NOISE_GLSL}
  float fbm3(vec2 p) { return noise(p) * 0.57 + noise(p * 2.03) * 0.29 + noise(p * 4.1) * 0.14; }
  ${BURN_GLSL}
  // how much of it stands there, and how well it burns
  float stands() { return smoothstep(aHow.y - 0.35, aHow.y, uAge) * (1.0 - smoothstep(0.35, 0.8, uOut)); }
  float burns() {
    int o = 0; float d = 1e3;
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      vec2 q = abs(aAt.xy - (uMats[i].xy + uMats[i].zw) * 0.5) - (uMats[i].zw - uMats[i].xy) * 0.5;
      float s = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      if (s < d) { d = s; o = i; }
    }
    return smoothstep(aHow.y, aHow.y + 0.3, uAge) * (1.0 - smoothstep(0.0, 0.3, uOut)) * (1.0 - smoothstep(-0.02, 0.05, burnAt(aAt.xy, o).x));
  }
`;

export class Votives {
  readonly group = new THREE.Group();
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly wax: THREE.ShaderMaterial;
  private readonly glass: THREE.ShaderMaterial;
  private readonly flame: THREE.ShaderMaterial;
  private readonly waxShape: THREE.BufferGeometry;
  private readonly glassShape: THREE.BufferGeometry;
  private readonly flameShape: THREE.BufferGeometry;
  private map: THREE.DataTexture | null = null;
  /** the mats they stand round */
  private mats: THREE.Vector4[] = [];

  constructor(private readonly stage: Stage) {
    const u = stage.lifeUniforms;
    this.uniforms = { uTime: u.uTime, uMats: u.uMats, uMatCount: u.uMatCount, uMatLost: u.uMatLost, uRift: u.uRift, uAge: u.uVotiveAge, uOut: u.uVotiveOut };
    const profile = [[1.3, 0], [1.12, 0.05], [1.0, 0.16], [0.98, 0.55], [0.99, 0.92], [0.94, 1], [0.8, 0.98], [0.62, 0.9], [0, 0.87]].map(([x, y]) => new THREE.Vector2(x, y));
    this.waxShape = new THREE.LatheGeometry(profile, 14);
    this.glassShape = new THREE.CylinderGeometry(1.32, 1.12, 1.35, 16, 1, true).translate(0, 0.675, 0);
    this.flameShape = new THREE.PlaneGeometry(2, 2);
    this.wax = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        ${COMMON}
        varying vec3 vN; varying float vY; varying float vDown; varying float vLit; varying float vSeed; varying float vA;
        void main() {
          float on = stands();
          vLit = burns(); vY = position.y; vSeed = aHow.x; vDown = (1.0 - position.y) * aAt.z;
          vec3 q = position;
          float a = atan(q.z, q.x);
          vA = a;
          // wax has run down it, and it leans
          float run = noise(vec2(cos(a), sin(a)) * 2.6 + aHow.x * 40.0);
          q.xz *= 1.0 + (1.0 - aHow.z) * (run - 0.45) * 0.5 * step(0.7, length(position.xz));
          q.y -= (1.0 - aHow.z) * step(0.9, position.y) * run * 0.16;
          q *= vec3(aAt.w, aAt.z * on, aAt.w);
          q.xz += (vec2(fract(aHow.x * 17.3), fract(aHow.x * 31.7)) - 0.5) * 0.22 * q.y;
          vN = normal;
          gl_Position = projectionMatrix * viewMatrix * vec4(q + vec3(aAt.x, 0.01, aAt.y), 1.0);
          if (on < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec3 vN; varying float vY; varying float vDown; varying float vLit; varying float vSeed; varying float vA;
        void main() {
          vec3 n = normalize(vN);
          vec3 wax = mix(vec3(0.42, 0.33, 0.25), vec3(0.3, 0.12, 0.16), step(0.72, fract(vSeed * 7.7)));
          float fl = 0.9 + 0.1 * sin(uTime * 9.0 + vSeed * 60.0) * sin(uTime * 5.3 + vSeed * 20.0);
          vec3 col = wax * (vec3(0.1, 0.085, 0.2) + vec3(0.42, 0.46, 0.75) * max(dot(n, normalize(vec3(-0.58, 0.64, -0.5))), 0.0) * 0.45);
          // the flame's light, soaked down through the wax
          col += wax * vec3(1.0, 0.42, 0.1) * (2.6 * exp(-vDown * 4.2) + 0.12) * vLit * fl;
          col += vec3(1.0, 0.5, 0.15) * smoothstep(0.93, 0.86, vY) * step(0.8, n.y) * step(0.8, vY) * 0.9 * vLit * fl;
          col *= 0.35 + 0.65 * smoothstep(0.0, 0.2, vY);
          gl_FragColor = vec4(mix(col * 0.3, col, max(vLit, 0.35)), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.glass = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        ${COMMON}
        varying vec3 vN; varying vec3 vW; varying float vY; varying float vLit; varying float vSeed;
        void main() {
          float on = stands() * step(0.5, aHow.z);
          vLit = burns(); vSeed = aHow.x; vY = uv.y; vN = normal;
          vec3 q = position * vec3(aAt.w, aAt.z * on, aAt.w) + vec3(aAt.x, 0.01, aAt.y);
          vW = q;
          gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
          if (on < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN; varying vec3 vW; varying float vY; varying float vLit; varying float vSeed;
        void main() {
          float nv = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
          vec3 tint = fract(vSeed * 5.3) < 0.4 ? vec3(0.5, 0.16, 1.0) : vec3(1.0, 0.42, 0.12);
          vec3 col = tint * (0.1 + 0.5 * pow(1.0 - nv, 2.0)) * (0.15 + 0.85 * vLit) * (1.1 - 0.5 * vY) + vec3(0.8, 0.75, 1.0) * smoothstep(0.93, 0.99, vY) * 0.22;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.flame = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        ${COMMON}
        varying vec2 vQ; varying float vLit; varying float vSeed;
        void main() {
          vLit = burns(); vSeed = aHow.x; vQ = position.xy;
          float heat = max(max(uRift[0].w, uRift[1].w), max(uRift[2].w, uRift[3].w));
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          up = normalize(up + vec3(0.0, 0.8, 0.0));
          float t = uTime + aHow.x * 50.0;
          // (they stand taller while the pit's open)
          float tall = (0.85 + 0.2 * noise(vec2(t * 3.1, aHow.x * 9.0))) * (1.0 + 0.45 * heat);
          vec3 at = vec3(aAt.x, aAt.z * 0.9 + 0.22, aAt.y);
          at.xz += (vec2(fract(aHow.x * 17.3), fract(aHow.x * 31.7)) - 0.5) * 0.22 * aAt.z;
          float lean = (noise(vec2(t * 1.4, 3.0)) - 0.5) * 0.35 * (0.5 + 0.5 * position.y);
          vec3 q = at + (right * (position.x + lean) + up * position.y * tall) * (0.44 + 0.9 * aAt.w);
          gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
          if (vLit < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ; varying float vLit; varying float vSeed;
        void main() {
          // a drop of fire, pointed at the top, in its own faint halo
          float y = (vQ.y + 0.38) / 0.92;
          float w = 0.17 * pow(max(y, 0.0), 0.45) * pow(max(1.0 - y, 0.0), 0.8) * 1.9;
          float body = smoothstep(w, w * 0.35, abs(vQ.x)) * step(0.0, y) * step(y, 1.0);
          float core = smoothstep(w * 0.6, 0.0, abs(vQ.x)) * smoothstep(0.85, 0.2, y) * step(0.0, y);
          float halo = max(1.0 - length(vQ), 0.0);
          vec3 col = vec3(1.7, 0.6, 0.11) * body + vec3(1.3, 0.95, 0.5) * core * body + vec3(1.0, 0.36, 0.08) * halo * halo * halo * 0.34;
          col += vec3(0.1, 0.15, 0.6) * body * smoothstep(0.18, 0.0, y);
          gl_FragColor = vec4(col * vLit, 1.0);
        }`,
    });
    stage.onTick((dt) => {
      if (!this.group.parent?.visible || !this.mats.length) return;
      u.uVotiveAge.value += dt;
      // the table on the move: they're no longer where the play areas are
      const now = u.uMats.value as THREE.Vector4[];
      const moved = this.mats.length !== u.uMatCount.value || this.mats.some((m, i) => Math.abs(m.x - now[i].x) + Math.abs(m.y - now[i].y) + Math.abs(m.z - now[i].z) + Math.abs(m.w - now[i].w) > 0.05);
      if (moved) u.uVotiveOut.value = Math.min(1, u.uVotiveOut.value + dt * 1.3);
      if (moved || u.uVotiveAge.value < 4) stage.wake();
    });
  }

  /** Sets them out round these mats, clear of what else stands there, and lights them. */
  grow(mats: THREE.Vector4[], clear: { x: number; z: number; r: number }[]): void {
    for (const m of [...this.group.children] as THREE.Mesh[]) {
      m.geometry.dispose();
      this.group.remove(m);
    }
    const same = mats.length === this.mats.length && mats.every((m, i) => m.equals(this.mats[i]));
    this.mats = mats.map((m) => m.clone());
    if (!mats.length) return;
    const all = this.set(mats, clear);
    const at = new Float32Array(all.length * 4), how = new Float32Array(all.length * 3);
    all.forEach((v, i) => {
      at.set([v.x, v.z, v.h, v.r], i * 4);
      how.set([v.seed, v.order, v.glass ? 1 : 0], i * 3);
    });
    const a1 = new THREE.InstancedBufferAttribute(at, 4), a2 = new THREE.InstancedBufferAttribute(how, 3);
    for (const [shape, mat, order] of [[this.waxShape, this.wax, 0], [this.glassShape, this.glass, 4], [this.flameShape, this.flame, 4]] as const) {
      const g = new THREE.InstancedBufferGeometry();
      g.setIndex(shape.index);
      for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, shape.getAttribute(k));
      g.setAttribute('aAt', a1);
      g.setAttribute('aHow', a2);
      g.instanceCount = all.length;
      const mesh = new THREE.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.group.add(mesh);
    }
    const u = this.stage.lifeUniforms;
    if (!same || u.uVotiveOut.value > 0) u.uVotiveAge.value = 0;
    u.uVotiveOut.value = 0;
    this.chart(all);
  }

  /** Where each stands. */
  private set(mats: THREE.Vector4[], clear: { x: number; z: number; r: number }[]): Votive[] {
    // (always the same for the same table)
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    const out: Votive[] = [];
    // the piles past each play area's ends
    const piles = mats.map((m) => (m.z - m.x > m.w - m.y ? new THREE.Vector4(m.x - PILES, m.y, m.z + PILES, m.w) : new THREE.Vector4(m.x, m.y - PILES, m.z, m.w + PILES)));
    const put = (x: number, z: number, big: number) => {
      const r = 0.15 + 0.16 * big * (0.5 + 0.5 * rnd());
      if (mats.some((m) => outside(m, x, z) < 0.3) || piles.some((m) => outside(m, x, z) < 0.1)) return;
      if (clear.some((c) => Math.hypot(c.x - x, c.z - z) < c.r) || out.some((v) => Math.hypot(v.x - x, v.z - z) < (v.r + r) * 1.2)) return;
      // (between two play areas they'd have two lines of them: half as many)
      if (mats.filter((m) => outside(m, x, z) < 2.4).length > 1 && rnd() < 0.55) return;
      const glass = rnd() < 0.38;
      out.push({ x, z, r, glass, h: glass ? 0.34 + 0.12 * rnd() : 0.2 + 0.75 * big * rnd() + 0.1 * rnd(), seed: rnd(), order: 0.4 + Math.abs(x) / 9 + rnd() * 0.5 });
    };
    for (const p of piles) {
      const corners = [[p.x, p.y], [p.z, p.y], [p.z, p.w], [p.x, p.w]];
      for (let e = 0; e < 4; e++) {
        const [ax, az] = corners[e], [bx, bz] = corners[(e + 1) % 4];
        const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
        // (which way is out)
        const nx = dz, nz = -dx;
        const drift = rnd() * 6.28, slow = 0.2 + 0.14 * rnd(), swing = 0.35 + 0.3 * rnd();
        // set down by the handful: a huddle of them, a pair, one alone, with uneven gaps between; the line wanders in and out
        for (let d = 0.4 + 0.9 * rnd(); d < len - 0.3; ) {
          const kind = rnd(), many = kind < 0.3 ? 1 : kind < 0.62 ? 2 + Math.floor(rnd() * 1.6) : 4 + Math.floor(rnd() * 3.4);
          const off = 0.85 + swing * Math.sin(d * slow + drift) + (rnd() - 0.5) * 0.7;
          const wide = 0.32 * Math.sqrt(many) + (many > 1 ? 0.25 : 0);
          for (let n = 0; n < many; n++) {
            const a = rnd() * 6.28, far = n ? wide * (0.45 + 0.75 * rnd()) : 0;
            // (the tallest in the middle of its huddle)
            put(ax + dx * d + nx * off + Math.cos(a) * far * 1.25, az + dz * d + nz * off + Math.sin(a) * far * 0.9, n ? 0.25 + 0.6 * rnd() : 0.7 + 0.5 * rnd());
          }
          // a stray, off on its own
          if (rnd() < 0.22) {
            const o = 1.5 + 0.9 * rnd(), e2 = d + (rnd() - 0.3) * 2;
            put(ax + dx * e2 + nx * o, az + dz * e2 + nz * o, 0.4);
          }
          d += wide + 1.1 + 2.3 * rnd() * rnd() + (rnd() < 0.15 ? 1.3 : 0);
        }
      }
    }
    return settings.floorDetail === 'low' ? out.filter((_, i) => i % 3 < 2) : out;
  }

  /** Their light on the ground, over the floor: how much, and which way it comes (uVotive). */
  private chart(all: Votive[]): void {
    const u = this.stage.lifeUniforms;
    const f = u.uFloorRect.value as THREE.Vector4;
    const W = 320, H = 288, cx = f.z / W, cz = f.w / H, x0 = f.x - f.z / 2, z0 = f.y - f.w * (1 - 0.5226);
    const d = new Float32Array(W * H * 4);
    for (const v of all) {
      const i0 = Math.max(0, Math.floor((v.x - REACH - x0) / cx)), i1 = Math.min(W - 1, Math.ceil((v.x + REACH - x0) / cx));
      const j0 = Math.max(0, Math.floor((v.z - REACH - z0) / cz)), j1 = Math.min(H - 1, Math.ceil((v.z + REACH - z0) / cz));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx = v.x - (x0 + (i + 0.5) * cx), dz = v.z - (z0 + (j + 0.5) * cz), q = dx * dx + dz * dz, h = v.h + 0.3;
        const fade = Math.max(0, 1 - Math.sqrt(q) / REACH), e = (v.glass ? 0.8 : 1) * fade * fade / (q + 0.55), l = Math.sqrt(q + h * h), k = (j * W + i) * 4;
        d[k] += e;
        d[k + 1] += (e * dx) / l;
        d[k + 2] += (e * dz) / l;
      }
    }
    const half = new Uint16Array(d.length);
    for (let i = 0; i < d.length; i++) half[i] = THREE.DataUtils.toHalfFloat(d[i]);
    this.map?.dispose();
    this.map = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter;
    this.map.needsUpdate = true;
    u.uVotive.value = this.map;
    (u.uVotiveAt.value as THREE.Vector4).set(x0, z0, f.z, f.w);
  }
}
