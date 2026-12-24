import * as THREE from 'three';
import type { Stage } from './stage';
import { BURN_GLSL, NOISE_GLSL } from './environments';
import { settings } from '../settings';

/**
 * The hedge of golden moss round the ritual circle's play areas. One line winds round all of them together, so nothing
 * lies across the medallion between two of them; where it passes a player's own side it wears their commander's colours
 * in its blossoms, and burns with them if they lose.
 *
 * It's real: a low dark mound swept along the line, and thousands of strands (one instanced draw) growing from its
 * crest and hanging down either side. They're lit by the moon and by each candle near them, and the light in them
 * wells up at the crest. How far every point of the ground is from the line goes to the floor's shader as a small map
 * (uHedge), which lays the hedge's shade and its glow on the earth.
 */

/** how far outside the play areas it runs, at the least */
const OFF = 1.15;

function noise2(x: number, y: number): number {
  const h = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

/** How far outside the hedge's line a point is. */
function field(mats: THREE.Vector4[], x: number, z: number): number {
  let d = 1e3;
  for (const m of mats) {
    const r = 3.2;
    const qx = Math.abs(x - (m.x + m.z) / 2) - (m.z - m.x) / 2 + r, qz = Math.abs(z - (m.y + m.w) / 2) - (m.w - m.y) / 2 + r;
    const s = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
    // (melting into the next one's, so it doesn't run in between them)
    const k = 7, h = Math.max(k - Math.abs(d - s), 0) / k;
    d = Math.min(d, s) - (h * h * k) / 4;
  }
  // (rounded corners stand inside the mats' own: a little further out)
  return d - OFF - 0.55 - 2.5 * noise2(x * 0.17 + 5, z * 0.17) ** 1.4 - 0.7 * noise2(x * 0.5, z * 0.5 + 9);
}

const lines = new Map<string, THREE.Vector2[]>();

/** The line it follows, round and closed, a point about every fifth of a unit. */
export function hedgeLine(mats: THREE.Vector4[]): THREE.Vector2[] {
  const key = mats.map((m) => m.toArray().map((v) => v.toFixed(2)).join()).join('|');
  const have = lines.get(key);
  if (have) return have;
  const x0 = Math.min(...mats.map((m) => m.x)) - 9, x1 = Math.max(...mats.map((m) => m.z)) + 9;
  const z0 = Math.min(...mats.map((m) => m.y)) - 9, z1 = Math.max(...mats.map((m) => m.w)) + 9;
  const s = 0.5, nx = Math.ceil((x1 - x0) / s), nz = Math.ceil((z1 - z0) / s);
  const v = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) v[j * (nx + 1) + i] = field(mats, x0 + i * s, z0 + j * s);
  // marching squares: each cell's crossing, from edge to edge, keyed by the edges so the pieces join
  const next = new Map<string, { to: string; at: THREE.Vector2 }[]>();
  const V = (i: number, j: number) => v[j * (nx + 1) + i];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = [V(i, j), V(i + 1, j), V(i + 1, j + 1), V(i, j + 1)];
    const cross: { id: string; at: THREE.Vector2 }[] = [];
    const edge = (a: number, b: number, id: string, ax: number, az: number, bx: number, bz: number) => {
      if (c[a] < 0 === c[b] < 0) return;
      const t = c[a] / (c[a] - c[b]);
      cross.push({ id, at: new THREE.Vector2(x0 + (i + ax + (bx - ax) * t) * s, z0 + (j + az + (bz - az) * t) * s) });
    };
    edge(0, 1, `h${i},${j}`, 0, 0, 1, 0);
    edge(1, 2, `v${i + 1},${j}`, 1, 0, 1, 1);
    edge(3, 2, `h${i},${j + 1}`, 0, 1, 1, 1);
    edge(0, 3, `v${i},${j}`, 0, 0, 0, 1);
    for (let n = 0; n + 1 < cross.length; n += 2) {
      const [a, b] = [cross[n], cross[n + 1]];
      (next.get(a.id) ?? next.set(a.id, []).get(a.id)!).push({ to: b.id, at: a.at });
      (next.get(b.id) ?? next.set(b.id, []).get(b.id)!).push({ to: a.id, at: b.at });
    }
  }
  let best: THREE.Vector2[] = [];
  const seen = new Set<string>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: THREE.Vector2[] = [];
    for (let id: string | undefined = start; id && !seen.has(id);) {
      seen.add(id);
      const links: { to: string; at: THREE.Vector2 }[] = next.get(id)!;
      loop.push(links[0].at);
      id = links.find((l) => !seen.has(l.to))?.to;
    }
    if (loop.length > best.length) best = loop;
  }
  const curve = new THREE.SplineCurve([...best.filter((_, i) => i % 3 === 0), best[0]]);
  const line = curve.getSpacedPoints(Math.round(curve.getLength() / 0.2)).slice(0, -1);
  lines.set(key, line);
  return line;
}

/** The place on the hedge nearest a point. */
export function onHedge(mats: THREE.Vector4[], x: number, z: number): { x: number; z: number } {
  let best = { x, z }, d = Infinity;
  for (const p of hedgeLine(mats)) {
    const e = (p.x - x) ** 2 + (p.y - z) ** 2;
    if (e < d) { d = e; best = { x: p.x, z: p.y }; }
  }
  return best;
}

const HEDGE_GLSL = /* glsl */ `
  uniform float uTime; uniform vec4 uMats[4]; uniform int uMatCount; uniform vec3 uMatCols[20]; uniform int uMatColN[4];
  uniform float uMatLost[4]; uniform vec4 uRift[4]; uniform vec4 uSpots[8]; uniform int uSpotCount;
  ${NOISE_GLSL}
  float fbm3(vec2 p) { return noise(p) * 0.57 + noise(p * 2.03) * 0.29 + noise(p * 4.1) * 0.14; }
  float sdBox(vec2 p, vec4 b) { vec2 q = abs(p - (b.xy + b.zw) * 0.5) - (b.zw - b.xy) * 0.5; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
  ${BURN_GLSL}
  int ownerOf(vec2 p) {
    int o = 0; float d = 1e3;
    for (int i = 0; i < 4; i++) { if (i >= uMatCount) break; float s = sdBox(p, uMats[i]); if (s < d) { d = s; o = i; } }
    return o;
  }
  // the light that falls on it: the moon, the night, and the candles near by
  vec3 fall(vec3 at, vec3 n) {
    vec3 c = vec3(0.10, 0.085, 0.2) * (0.6 + 0.4 * n.y) + vec3(0.42, 0.46, 0.75) * max(dot(n, normalize(vec3(-0.58, 0.64, -0.5))), 0.0) * 0.8;
    for (int i = 0; i < 8; i++) {
      if (i >= uSpotCount) break;
      vec4 s = uSpots[i];
      vec3 l = vec3(s.x, s.w < 2.5 ? 2.3 : 0.6, s.y) - at;
      float d2 = dot(l, l);
      float fl = 0.88 + 0.07 * sin(uTime * 6.3 + s.x) + 0.05 * sin(uTime * 10.7 + s.y * 1.3);
      c += (s.w < 2.5 ? vec3(1.0, 0.5, 0.14) * 17.0 : vec3(0.42, 0.13, 1.0) * 5.0) * fl * (0.35 + 0.65 * max(dot(n, l) / sqrt(d2), 0.0)) / (d2 + 2.0) * smoothstep(400.0, 40.0, d2);
    }
    return c;
  }
`;

export class Hedge {
  readonly group = new THREE.Group();
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly strandMat: THREE.ShaderMaterial;
  private readonly moundMat: THREE.ShaderMaterial;
  private readonly budMat: THREE.ShaderMaterial;
  private map: THREE.DataTexture | null = null;

  constructor(private readonly stage: Stage) {
    const u = stage.lifeUniforms;
    this.uniforms = {
      uTime: u.uTime, uMats: u.uMats, uMatCount: u.uMatCount, uMatCols: u.uMatCols, uMatColN: u.uMatColN, uMatLost: u.uMatLost, uRift: u.uRift,
      uSpots: u.uSpots, uSpotCount: u.uSpotCount,
    };
    // a strand: from its root on the crest it rises a little, then arches out and hangs down the hedge's side
    this.strandMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aAt;    // x, z of its root; how high the crest is; which way it hangs
        attribute vec4 aHow;   // how far out it reaches, how far down, how wide, its own number
        varying vec3 vLit; varying float vU; varying vec4 vHow; varying vec2 vBurn; varying float vAlight; varying float vSide;
        ${HEDGE_GLSL}
        void main() {
          float u = position.y;
          vec2 dir = vec2(cos(aAt.w), sin(aAt.w));
          vec2 b = burnAt(aAt.xy, ownerOf(aAt.xy));
          float dead = smoothstep(0.0, 0.12, b.x);
          // (the air moves in it)
          float sway = (noise(aAt.xy * 0.7 + uTime * 0.35) - 0.5) * 0.22 + 0.05 * sin(uTime * 1.7 + aHow.w * 40.0);
          float out_ = aHow.x * (u + 0.25 * u * u) * mix(1.0, 0.55, dead);
          float y = aAt.z * mix(1.0, 0.62, dead) + 0.24 * sin(u * 2.4) * (0.4 + aHow.w) - aHow.y * u * u;
          vec3 at = vec3(aAt.x + dir.x * out_, max(y, 0.03), aAt.y + dir.y * out_);
          at.xz += vec2(-dir.y, dir.x) * sway * u * (1.0 - dead);
          vec3 across = vec3(-dir.y, 0.0, dir.x);
          float w = aHow.z * (1.0 - u * u * 0.85) * mix(1.0, 0.6, dead);
          at += across * position.x * w;
          // rounded: its sides lean away
          vec3 n = normalize(vec3(dir.x * (0.35 + u), 1.1 - u * 0.8, dir.y * (0.35 + u)) + across * position.x * 0.9);
          vLit = fall(at, n) * (0.35 + 0.65 * smoothstep(0.0, 0.7, at.y));
          vU = u; vHow = aHow; vBurn = vec2(b.x, dead); vSide = position.x;
          vAlight = smoothstep(0.4, 0.72, noise(aAt.xy * 0.42 + vec2(uTime * 0.06, 0.0)) * 0.65 + noise(aAt.xy * 1.7) * 0.35);
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vLit; varying float vU; varying vec4 vHow; varying vec2 vBurn; varying float vAlight; varying float vSide;
        void main() {
          float r = vHow.w;
          vec3 leaf = mix(vec3(0.016, 0.012, 0.005), vec3(0.4, 0.2, 0.03), smoothstep(0.1, 0.95, vU) * (0.15 + 0.85 * r * r));
          vec3 col = leaf * vLit * 1.25;
          // the light in it, welling up at the crest and running out along the brightest strands
          float well = exp(-vU * 2.6) * 0.55 + smoothstep(0.55, 1.0, vU) * 0.4;
          float some = smoothstep(0.35, 1.0, fract(r * 7.31));
          float twinkle = 0.75 + 0.25 * sin(uTime * (0.8 + r * 1.6) + r * 50.0);
          col += vec3(1.0, 0.46, 0.07) * well * (0.07 + vAlight * (0.3 + 1.9 * some * some)) * twinkle * (1.0 - 0.4 * abs(vSide));
          col += vec3(1.0, 0.72, 0.3) * smoothstep(0.93, 1.0, fract(r * 13.7)) * smoothstep(0.5, 1.0, vU) * (0.3 + 1.6 * vAlight) * twinkle;
          // burnt: black, grey at its tips, the last of the fire running along it
          vec3 dead = mix(vec3(0.006, 0.005, 0.006), vec3(0.06, 0.055, 0.058), vU * r) * (0.4 + vLit);
          dead += vec3(0.7, 0.13, 0.015) * exp(-max(vBurn.x, 0.0) * 7.0) * (0.3 + 1.4 * vU) * step(0.4, r);
          col = mix(col, dead, vBurn.y);
          col += vec3(1.1, 0.26, 0.03) * smoothstep(0.05, 0.0, abs(vBurn.x)) * step(-0.05, vBurn.x) * (0.5 + r);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.moundMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vLit; varying vec2 vAt; varying float vUp; varying float vDead;
        ${HEDGE_GLSL}
        void main() {
          vec2 b = burnAt(position.xz, ownerOf(position.xz));
          vDead = smoothstep(0.0, 0.12, b.x);
          vec3 at = position * vec3(1.0, mix(1.0, 0.6, vDead), 1.0);
          vLit = fall(at, normalize(normal)); vAt = at.xz; vUp = at.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vLit; varying vec2 vAt; varying float vUp; varying float vDead;
        ${NOISE_GLSL}
        void main() {
          float n = noise(vAt * 9.0) * 0.6 + noise(vAt * 23.0) * 0.4;
          vec3 col = mix(vec3(0.02, 0.014, 0.007), vec3(0.11, 0.065, 0.016), n) * vLit * (0.25 + 0.75 * smoothstep(0.0, 0.6, vUp));
          col += vec3(1.0, 0.42, 0.06) * smoothstep(0.45, 0.9, vUp) * 0.05 * n * (1.0 - vDead);
          gl_FragColor = vec4(mix(col, vec3(0.006) * (0.4 + n) * (0.5 + vLit), vDead), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    // blossoms: five petals, open to the sky
    this.budMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aAt; attribute vec3 aLean; varying vec2 vUv; varying vec3 vHue; varying vec3 vLit; varying float vR;
        ${HEDGE_GLSL}
        void main() {
          int o = ownerOf(aAt.xz);
          int n = uMatColN[o];
          vR = aAt.w;
          vHue = n == 0 ? vec3(1.0, 0.7, 0.3) : uMatCols[o * 5 + int(mod(floor(fract(vR * 5.7) * float(n)), float(n)))];
          float open = (1.0 - smoothstep(-0.02, 0.05, burnAt(aAt.xz, o).x)) * (0.13 + 0.09 * vR);
          vec3 N = normalize(aLean), T = normalize(cross(N, vec3(0.3, 0.1, 1.0))), B = cross(N, T);
          vec3 at = aAt.xyz + (T * position.x + B * position.y) * open * 2.0 + N * dot(position.xy, position.xy) * open;
          vLit = fall(at, N); vUv = position.xy * 2.0;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv; varying vec3 vHue; varying vec3 vLit; varying float vR;
        void main() {
          float r = length(vUv), a = atan(vUv.y, vUv.x) + vR * 6.0;
          float petal = 0.62 + 0.36 * abs(cos(a * 2.5));
          if (r > petal) discard;
          vec3 c = vHue * (0.35 + 0.65 * r) * (0.75 + 0.25 * abs(cos(a * 2.5)));
          vec3 col = c * (vLit * 1.2 + 0.34 + 0.12 * sin(uTime * 1.3 + vR * 20.0)) + vec3(1.0, 0.75, 0.3) * smoothstep(0.24, 0.08, r) * 0.9;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
  }

  /** Grow it round these play areas. gaps: where something stands on the line (a candle), and how wide. */
  grow(mats: THREE.Vector4[], gaps: { x: number; z: number; r: number }[]): void {
    this.clear();
    if (!mats.length) return;
    const line = hedgeLine(mats);
    const N = line.length;
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const open = (p: THREE.Vector2) => Math.min(1, ...gaps.map((g) => THREE.MathUtils.smoothstep(Math.hypot(p.x - g.x, p.y - g.z), g.r * 0.75, g.r * 1.5)));
    const side = line.map((_, i) => {
      const a = line[(i + N - 1) % N], b = line[(i + 1) % N];
      return new THREE.Vector2(b.y - a.y, a.x - b.x).normalize();
    });
    const tall = line.map((p) => (0.3 + 0.42 * noise2(p.x * 0.45, p.y * 0.45 + 3) + 0.3 * noise2(p.x * 1.7, p.y * 1.7 + 3)) * open(p));
    const wide = line.map((p, i) => (0.22 + 0.42 * noise2(p.x * 0.42 + 8, p.y * 0.42)) * (0.4 + 0.6 * Math.min(1, tall[i] * 3)));

    const pos: number[] = [], idx: number[] = [];
    const ring = [[-1, 0], [-0.78, 0.62], [-0.32, 0.95], [0.32, 0.95], [0.78, 0.62], [1, 0]];
    for (let i = 0; i < N; i++) for (const [a, h] of ring) {
      const lump = 0.8 + 0.4 * noise2(line[i].x * 2.3 + a * 2, line[i].y * 2.3);
      pos.push(line[i].x + side[i].x * a * wide[i] * lump, h * tall[i] * lump - 0.02, line[i].y + side[i].y * a * wide[i] * lump);
    }
    const w = ring.length;
    for (let i = 0; i < N; i++) for (let j = 0; j + 1 < w; j++) {
      const a = i * w + j, b = ((i + 1) % N) * w + j;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const mound = new THREE.BufferGeometry();
    mound.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    mound.setIndex(idx);
    mound.computeVertexNormals();
    // (whichever way round the line runs, the mound faces up)
    if (mound.attributes.normal.getY(2) < 0) {
      for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
      mound.setIndex(idx);
      mound.computeVertexNormals();
    }
    this.add(new THREE.Mesh(mound, this.moundMat));

    const share = settings.floorDetail === 'low' ? 0.45 : 1;
    const at: number[] = [], how: number[] = [];
    for (let i = 0; i < N; i++) {
      if (tall[i] < 0.08) continue;
      const count = Math.floor(22 * share + rnd());
      for (let n = 0; n < count; n++) {
        const f = rnd(), j = (i + 1) % N, s = rnd() < 0.5 ? -1 : 1, off = rnd() * 0.55 * s;
        // (they lie in tufts: those side by side lean the same way)
        const tuft = noise2(line[i].x * 2.1 + s * 20, line[i].y * 2.1) - 0.5;
        const lean = Math.atan2(side[i].y * s, side[i].x * s) + tuft * 2.6 + (rnd() - 0.5) * 0.9;
        const h = tall[i] * (0.72 + 0.35 * rnd());
        at.push(line[i].x + (line[j].x - line[i].x) * f + side[i].x * off * wide[i], line[i].y + (line[j].y - line[i].y) * f + side[i].y * off * wide[i], h, lean);
        const up = rnd() < 0.34, long = 0.45 + 0.9 * rnd() * (1 + tuft);
        how.push(wide[i] * (up ? 0.5 : 1.05) * long, h * (up ? 0.25 : 1.1) * long, (up ? 0.03 : 0.036) + 0.04 * rnd(), rnd());
      }
    }
    const blade = new THREE.InstancedBufferGeometry();
    const bp: number[] = [], bi: number[] = [];
    for (let i = 0; i <= 4; i++) bp.push(-1, i / 4, 0, 1, i / 4, 0);
    for (let i = 0; i < 4; i++) bi.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
    blade.setIndex(bi);
    blade.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
    blade.setAttribute('aHow', new THREE.InstancedBufferAttribute(new Float32Array(how), 4));
    blade.instanceCount = at.length / 4;
    this.add(new THREE.Mesh(blade, this.strandMat));

    const bAt: number[] = [], bLean: number[] = [];
    for (let i = 0; i < N; i++) {
      if (tall[i] < 0.3 || rnd() > 0.55 * THREE.MathUtils.smoothstep(noise2(line[i].x * 0.45, line[i].y * 0.45 + 40), 0.6, 0.85)) continue;
      const s = (rnd() - 0.5) * 1.5;
      bAt.push(line[i].x + side[i].x * wide[i] * s, tall[i] * (1.12 - 0.3 * Math.abs(s)) + 0.08, line[i].y + side[i].y * wide[i] * s, rnd());
      bLean.push(side[i].x * s * 0.7 + (rnd() - 0.5) * 0.4, 1, side[i].y * s * 0.7 + 0.35);
    }
    const bud = new THREE.InstancedBufferGeometry();
    bud.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    bud.setIndex([0, 1, 2, 0, 2, 3]);
    bud.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(bAt), 4));
    bud.setAttribute('aLean', new THREE.InstancedBufferAttribute(new Float32Array(bLean), 3));
    bud.instanceCount = bAt.length / 4;
    this.add(new THREE.Mesh(bud, this.budMat));

    this.chart(line, tall);
  }

  /** How far each point of the floor is from the line (up to 8), and how tall it stands there, for the floor's shader. */
  private chart(line: THREE.Vector2[], tall: number[]): void {
    const u = this.stage.lifeUniforms;
    const r = u.uFloorRect.value as THREE.Vector4;
    const W = 232, H = 208, reach = 8;
    const d = new Float32Array(W * H * 2);
    for (let i = 0; i < W * H; i++) d[i * 2] = reach;
    const cx = r.z / W, cz = r.w / H, x0 = r.x - r.z / 2, z0 = r.y - r.w * (1 - 0.5226);
    line.forEach((p, n) => {
      const i0 = Math.max(0, Math.floor((p.x - reach - x0) / cx)), i1 = Math.min(W - 1, Math.ceil((p.x + reach - x0) / cx));
      const j0 = Math.max(0, Math.floor((p.y - reach - z0) / cz)), j1 = Math.min(H - 1, Math.ceil((p.y + reach - z0) / cz));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const e = Math.hypot(x0 + (i + 0.5) * cx - p.x, z0 + (j + 0.5) * cz - p.y), k = (j * W + i) * 2;
        if (e < d[k]) { d[k] = e; d[k + 1] = tall[n]; }
      }
    });
    const half = new Uint16Array(d.length);
    for (let i = 0; i < d.length; i++) half[i] = THREE.DataUtils.toHalfFloat(d[i]);
    this.map?.dispose();
    this.map = new THREE.DataTexture(half, W, H, THREE.RGFormat, THREE.HalfFloatType);
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter;
    this.map.needsUpdate = true;
    u.uHedge.value = this.map;
    (u.uHedgeAt.value as THREE.Vector4).set(x0, z0, r.z, r.w);
  }

  private add(m: THREE.Mesh): void {
    m.frustumCulled = false;
    this.group.add(m);
  }

  private clear(): void {
    for (const m of [...this.group.children] as THREE.Mesh[]) {
      m.geometry.dispose();
      this.group.remove(m);
    }
  }
}
