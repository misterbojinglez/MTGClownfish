import * as THREE from 'three';
import gsap from 'gsap';
import type { Stage } from './stage';
import { settings } from '../settings';
import { sfx } from '../audio';
import { Crow } from './crows';

/**
 * The Selesnya enclave's defeat: brambles bind the lost player's board and drag it under, and a grave is left where it was.
 *
 * One orchestrated beat: the board is read as clusters (cards that overlap or nearly touch, such as a pile of
 * lands, an aura on its creature, a row of creatures, are bound together, and clusters are kept far enough apart
 * that their brambles never meet). Over each cluster, crossings are laid side by side, slanted across its short
 * side, and threaded by thick serpent-like brambles, smooth broad arches like tentacles: each breaks from the soil at its
 * origin, arches over the cards, dives, tunnels back under them to rise for the next crossing, coiling round them,
 * and so on until it dives into its exit. All of them start together. They constrict: each arch draws down round
 * and low over its cards (never boxing them in), a squeeze rippling along the body; the board shudders in their
 * grip; then they drag it under in three tugs, writhing and squeezing as they go, the cards jolting and tilting
 * into the pull a little ahead of them. Then the whole area consumed heaves
 * up as a heap of fresh soil and headstones push up out of it (the grass grows back round it: Stage.setMatLost,
 * started by the table); the grave stays until the next game.
 *
 * Every arch roots just outside its cards and clears the tallest of them, so no bramble passes through a card. All
 * the brambles of one defeat, thorns included, are one mesh (each stud tied to the tube point it grows
 * from, so it moves with the body). Each bramble is built along two
 * paths sampled at the same points, loose (tall arches) and tight (low round arches), so constricting is a blend
 * in the vertex shader, as are growth (a front running along it from the origin, its tip tapered to a point) and being dragged.
 */

export interface VineTarget {
  /** what is seized: a card's root, or a library pile */
  obj: THREE.Object3D;
  /** what shudders as the coils tighten (a card's wobble layer; the object itself if it has none) */
  wobble?: THREE.Object3D;
  /** the card consumed, 0..1 (its dissolve), as it goes under */
  consume?: (v: number) => void;
}

/** A mat as a world box (minX, minZ, maxX, maxZ), as tableMats gives it. */
export type MatBox = THREE.Vector4;

const RADIAL = 24;
/** samples along each arch, each tunnel between arches, and each end (origin and exit, below the soil) */
const ARCH_SAMPLES = 64;
const LINK_SAMPLES = 18;
const END_SAMPLES = 8;
/** a bramble's girth (radius) */
const GIRTH = 0.6;
/** how far apart neighbouring crossings over a cluster are */
const RIB_SPACING = 2.9;
/** how far a bramble roots outside its cards (in girths): room for a round arch to clear them */
const ROOT_OUT = 2.2;
/** clusters closer than this are bound together, so brambles of neighbouring clusters (thorns and all) never meet */
const MERGE_GAP = 2 * GIRTH * (ROOT_OUT + 1) + 0.25;
/** at most this many crossings threaded by one bramble */
const SERPENT = 3;
/** how deep a bramble tunnels between crossings */
const DEPTH = 1.9;
/** the tight arch's clearance over the highest card under it (room for the shudder) */
const CLEAR = 0.25;
/** the highest card an arch will rise to clear */
const MAX_TOP = 1.2;
/** the arches' fullness (superellipse exponents: 2 is an ellipse) */
const LOOSE_P = 2;
const TIGHT_P = 2.4;
/** how far the crossings slant from square across their cluster (radians) */
const SLANT = 0.5;
/** how far below the floor everything is dragged, past its highest point (the floor hides it on the way) */
const SINK = 1.0;
/** how finely a bramble's course is resampled for the shader (world units between samples) */
const PATH_STEP = 0.1;
/** how far the body slides along its course over the whole beat (thorns start this far back, below the soil) */
const FLOW_MAX = 10;
/** the first tug only strains: the brambles give this much (under CLEAR, so they still clear the cards) */
const STRAIN = 0.2;

/** the beats, in seconds from the start */
const T = {
  grow: 1.8,
  cinch: 1.8,
  cinchFor: 0.45,
  shudder: 2.2,
  /**
   * dragged under in three tugs: when each starts, how far down it takes them (world units; the last, all the way:
   * a hovering flyer goes deeper than the rest), how long it pulls
   */
  tugs: [[2.5, STRAIN, 0.3], [2.95, 1.1, 0.3], [3.4, Infinity, 0.75]] as const,
  consume: 3.2,
  mound: 4.2,
  heave: 1.0,
  stones: 5.15,
  end: 4.3,
};

type Uniforms = {
  uGrow: THREE.IUniform<number>;
  uTight: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
  uTail: THREE.IUniform<number>;
  uSqueeze: THREE.IUniform<number>;
  uSink: THREE.IUniform<number>;
  /** how far the body has slid along its course (world units) */
  uFlow: THREE.IUniform<number>;
  /** each bramble's course, resampled: per bramble four rows (loose centre, tight centre, loose outward, tight outward) */
  uPath: THREE.IUniform<THREE.DataTexture | null>;
};

/** where a point on a bramble has stirred to (barely: the arches stay smooth), and how far it's been dragged down */
const WRITHE_GLSL = /* glsl */ `
  uniform float uGrow;
  uniform float uTight;
  uniform float uTime;
  uniform float uTail;
  uniform float uSqueeze;
  uniform float uSink;
  uniform float uFlow;
  uniform sampler2D uPath;
  vec3 writhe(vec3 c, float dist, float seed) {
    float w = (1.0 - 0.7 * uTight) * 0.03;
    c += vec3(sin(uTime * 1.6 + dist * 0.5 + seed), cos(uTime * 1.3 + dist * 0.4 + seed) * 0.5, cos(uTime * 1.4 + dist * 0.45 + seed)) * w;
    c.y -= uSink;
    return c;
  }
`;

const TUBE_HEAD = /* glsl */ `
  attribute vec3 centerTight;
  attribute vec3 normalTight;
  attribute float along;
  attribute float len;
  attribute float radius;
  attribute float seed;
  attribute float ring;   // round the tube (radians), for the grain
  // a thorn's vertex: its shape's point and size (size 0 on the tube itself), and its shape's normal
  attribute vec4 spike;
  attribute vec3 spikeNormal;
  // a thorn: its bramble's first row in uPath, how far along the body it sits, its turn off straight out, its rake
  attribute vec4 thorn;
  ${WRITHE_GLSL}
  mat3 spikeBasis(vec3 d) {
    vec3 h = abs(d.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 x = normalize(cross(h, d));
    vec3 z = cross(d, x);
    return mat3(x, d, z);
  }
  /** a bramble's course at distance d along it, from one of its rows (linearly between samples, held at its ends) */
  vec3 course(float row, float d) {
    float x = clamp(d / ${PATH_STEP.toFixed(2)}, 0.0, len / ${PATH_STEP.toFixed(2)} - 1.0);
    float i = floor(x);
    vec3 a = texelFetch(uPath, ivec2(int(i), int(row)), 0).xyz;
    vec3 b = texelFetch(uPath, ivec2(int(i) + 1, int(row)), 0).xyz;
    return mix(a, b, x - i);
  }
  /** the girth at distance d: the head tapering to a point ahead, the tail rounded, the body drawing in as it constricts */
  float girthAt(float base, float d) {
    float head = clamp((uGrow * len - d) / 1.6, 0.0, 1.0);
    float tail = clamp((d - uTail * len) / 0.45, 0.0, 1.0);
    float r = base * pow(head, 0.7) * sqrt(tail * (2.0 - tail));
    return r * (1.0 - uSqueeze * 0.07 + uSqueeze * 0.05 * sin(d * 0.9 - uTime * 3.0));
  }
  varying float vGrain;
`;

/**
 * A thorn rides the body as it slides along its course: it sits at its own distance along it plus the flow, found
 * in the course texture, pointing out from the arch (away from the cards) on whichever path the bramble is on.
 */
const TUBE_NORMAL = /* glsl */ `
  vec3 objectNormal = normalize(mix(normal, normalTight, uTight));
  vec3 tC = vec3(0.0);
  vec3 tOut = vec3(0.0, 1.0, 0.0);
  vec3 tDir = vec3(0.0, 1.0, 0.0);
  float tD = 0.0;
  if (spike.w > 0.0) {
    tD = thorn.y + uFlow;
    tC = mix(course(thorn.x, tD), course(thorn.x + 1.0, tD), uTight);
    vec3 ahead = mix(course(thorn.x, tD + 0.15), course(thorn.x + 1.0, tD + 0.15), uTight);
    vec3 behind = mix(course(thorn.x, tD - 0.15), course(thorn.x + 1.0, tD - 0.15), uTight);
    vec3 t = normalize(ahead - behind + vec3(0.0, 1e-5, 0.0));
    vec3 o = mix(course(thorn.x + 2.0, tD), course(thorn.x + 3.0, tD), uTight);
    o = normalize(o - t * dot(o, t) + vec3(1e-5, 0.0, 0.0));
    tOut = o * cos(thorn.z) + cross(t, o) * sin(thorn.z);
    tDir = normalize(tOut + t * thorn.w);
    objectNormal = spikeBasis(tDir) * spikeNormal;
  }
`;

/**
 * The tube, and the thorns on it, as one body. The tube stays on its course; what's on it slides along: thorns ride
 * the course (TUBE_NORMAL) and the fluted grain is laid on by distance less the flow, so the body reads as moving
 * through its tunnels, over and under, like a snake.
 */
const TUBE_BEGIN = /* glsl */ `
  float dist = along * len;
  vec3 transformed;
  if (spike.w > 0.0) {
    vec3 c = writhe(tC, tD, seed);
    float r = girthAt(radius, tD);
    // folding away as the body it grows from goes under the soil (so no thorn pokes up from a sunken bramble)
    float above = smoothstep(-0.1, 0.35, c.y + r);
    transformed = c + tOut * r * 0.88 + spikeBasis(tDir) * (spike.xyz * spike.w * min(1.0, r / radius) * above);
    vGrain = 1.0;
  } else {
    vec3 c = writhe(mix(position, centerTight, uTight), dist, seed);
    vec3 nr = normalize(mix(normal, normalTight, uTight));
    float slid = dist - uFlow;
    float grain = 0.5 + 0.5 * sin(ring * 8.0 + slid * 0.55 + seed);
    float fine = 0.5 + 0.5 * sin(ring * 23.0 + slid * 1.4 + seed * 2.0);
    vGrain = (0.42 + 0.58 * pow(grain, 1.6)) * (0.86 + 0.14 * fine) * (0.95 + 0.05 * sin(slid * 0.7 + seed));
    transformed = c + nr * girthAt(radius, dist) * (1.0 + 0.045 * (grain - 0.5));
  }
`;

/**
 * A soft fill of the bramble's own colour, so the side away from the sun reads as lime in shade (as a sculpted
 * bramble does under studio light) rather than going black against the grass.
 */
const FILL_GLSL = /* glsl */ `
  #include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * 0.16;
`;

function tubeMaterial(u: Uniforms): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = TUBE_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', TUBE_NORMAL)
      .replace('#include <begin_vertex>', TUBE_BEGIN)
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vColor *= vGrain;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', FILL_GLSL);
  };
  mat.customProgramCacheKey = () => 'bramble-8';
  return mat;
}

/** A thorn: a slender cone standing on its base at the origin, pointing up +y; amber, paling to gold at its point. */
function thornGeometry(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.3, 1.5, 10, 1);
  g.translate(0, 0.72, 0);
  const pos = g.attributes.position;
  const col: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = Math.min(1, Math.max(0, pos.getY(i) / 1.5));
    col.push(0.5 + 0.42 * k, 0.33 + 0.43 * k, 0.1 + 0.28 * k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/**
 * A collar of heaped soil round the hole a bramble comes up through: a low lumpy ring, its hole just the bramble's
 * girth, dark fresh earth paling to moss at its outer foot.
 */
function collarGeometry(): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(GIRTH * 1.25, GIRTH * 0.62, 10, 28);
  g.rotateX(Math.PI / 2);
  const pos = g.attributes.position;
  const col: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const a = Math.atan2(v.z, v.x);
    const n = Math.sin(a * 5) * 0.5 + Math.sin(a * 11 + 1.3) * 0.3 + Math.sin(a * 23 + 0.4) * 0.2;
    // squat and lumpy, tucked a little under the floor
    v.y = v.y * (0.55 + 0.2 * n) + 0.02;
    const rr = Math.hypot(v.x, v.z);
    const out = rr * (1 + 0.08 * n);
    v.x *= out / rr;
    v.z *= out / rr;
    pos.setXYZ(i, v.x, v.y, v.z);
    const foot = THREE.MathUtils.smoothstep(rr, GIRTH * 1.5, GIRTH * 1.9);
    const shade = 0.85 + 0.15 * n;
    col.push((0.085 * (1 - foot) + 0.13 * foot) * shade, (0.058 * (1 - foot) + 0.17 * foot) * shade, (0.04 * (1 - foot) + 0.06 * foot) * shade);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A footprint on the ground (world units). */
interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** the heap reaches this far past each card it covers */
const HEAP_PAD = 0.45;
/** how readily neighbouring footprints run together into one heap */
const HEAP_SMOOTH = 1.4;
/** how far in from its foot the heap reaches full height, and that height */
const HEAP_RAMP = 1.5;
const HEAP_HIGH = 1.45;
/** the heap's mesh spacing */
const HEAP_CELL = 0.22;

/** smooth 2D value noise (-1..1), irregular where the sine lumps would stripe */
function noise2(x: number, z: number): number {
  const hash = (i: number, j: number) => {
    const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return (h - Math.floor(h)) * 2 - 1;
  };
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * ux;
  const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * ux;
  return a + (b - a) * uz;
}

/** heaped soil's relief: big swells, clods on them, crumbs */
function soilRelief(x: number, z: number): number {
  return noise2(x * 0.35, z * 0.35) * 0.55 + noise2(x * 1.3 + 7.1, z * 1.3 - 3.7) * 0.3 + noise2(x * 3.9 - 2.3, z * 3.9 + 5.3) * 0.15;
}

/** polynomial smooth minimum: footprints blend into one outline rather than meeting at creases */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/**
 * The grave heap over what was consumed: soil heaped over the union of the footprints, its outline the cards'
 * own (rounded, run together, a little wandering), easing up from its foot to a gently crowned top.
 */
class Heap {
  readonly geometry: THREE.BufferGeometry;
  /** points well up on the heap (x, z, inward distance), for headstones */
  readonly crest: { x: number; z: number; depth: number }[] = [];
  readonly foot: THREE.Vector3[] = [];

  constructor(private readonly rects: Rect[]) {
    const minX = Math.min(...rects.map((r) => r.minX)) - HEAP_PAD - 0.8;
    const maxX = Math.max(...rects.map((r) => r.maxX)) + HEAP_PAD + 0.8;
    const minZ = Math.min(...rects.map((r) => r.minZ)) - HEAP_PAD - 0.8;
    const maxZ = Math.max(...rects.map((r) => r.maxZ)) + HEAP_PAD + 0.8;
    const nx = Math.ceil((maxX - minX) / HEAP_CELL);
    const nz = Math.ceil((maxZ - minZ) / HEAP_CELL);
    const pos: number[] = [];
    const col: number[] = [];
    const depth: number[] = [];
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = minX + ((maxX - minX) * i) / nx;
        const z = minZ + ((maxZ - minZ) * j) / nz;
        const d = this.depth(x, z);
        const y = Heap.height(d, x, z);
        pos.push(x, y, z);
        depth.push(d);
        if (d > HEAP_RAMP * 0.9 && i % 3 === 0 && j % 3 === 0) this.crest.push({ x, z, depth: d });
        if (d > 0 && d < 0.35 && Math.random() < 0.02) this.foot.push(new THREE.Vector3(x, 0.1, z));
        // paler crumbs, moss creeping in at the foot
        const n = soilRelief(x, z);
        const crumb = Math.max(0, noise2(x * 6.1, z * 6.1)) ** 3;
        const moss = 1 - THREE.MathUtils.smoothstep(d, 0.05, 0.6);
        const shade = 0.86 + 0.14 * n;
        // freshly dug: dark, damp, near black-brown, well darker than the trodden earth of the clearings
        const soil = [(0.075 + 0.05 * crumb) * shade, (0.052 + 0.033 * crumb) * shade, (0.036 + 0.02 * crumb) * shade];
        col.push(soil[0] * (1 - moss) + 0.13 * moss, soil[1] * (1 - moss) + 0.19 * moss, soil[2] * (1 - moss) + 0.06 * moss);
      }
    }
    const idx: number[] = [];
    const row = nx + 1;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * row + i;
        // nothing to draw well outside the heap (it's under the floor there)
        if (Math.max(depth[a], depth[a + 1], depth[a + row], depth[a + row + 1]) < -0.3) continue;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.geometry = g;
  }

  /** How far inside the heap's outline a point is (negative outside). */
  depth(x: number, z: number): number {
    let d = Infinity;
    for (const r of this.rects) {
      const hx = (r.maxX - r.minX) / 2 + HEAP_PAD;
      const hz = (r.maxZ - r.minZ) / 2 + HEAP_PAD;
      const rc = Math.min(0.7, hx, hz);
      const qx = Math.abs(x - (r.minX + r.maxX) / 2) - (hx - rc);
      const qz = Math.abs(z - (r.minZ + r.maxZ) / 2) - (hz - rc);
      const sd = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - rc;
      d = d === Infinity ? sd : smin(d, sd, HEAP_SMOOTH);
    }
    // the outline wanders a little, as heaped soil does
    return -(d + noise2(x * 0.5 + 11.3, z * 0.5 - 4.1) * 0.3);
  }

  /** The heap's surface at a point `d` inside its outline: easing up from the foot, lumpy, crowned. */
  static height(d: number, x: number, z: number): number {
    if (d <= 0) return d * 0.6;
    const up = THREE.MathUtils.smoothstep(d, 0, HEAP_RAMP);
    const crown = 0.85 + 0.15 * Math.min(1, d / (HEAP_RAMP * 2));
    return HEAP_HIGH * up * crown + soilRelief(x, z) * 0.32 * up;
  }

  heightAt(x: number, z: number): number {
    return Heap.height(this.depth(x, z), x, z);
  }
}

type StoneKind = 'round' | 'gothic' | 'cross';

/** A headstone's outline, standing on y 0. */
function stoneShape(kind: StoneKind, w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  if (kind === 'cross') {
    const t = w * 0.32;
    const arm = h * 0.68;
    s.moveTo(-t / 2, 0);
    s.lineTo(-t / 2, arm - t / 2);
    s.lineTo(-w / 2, arm - t / 2);
    s.lineTo(-w / 2, arm + t / 2);
    s.lineTo(-t / 2, arm + t / 2);
    s.lineTo(-t / 2, h);
    s.lineTo(t / 2, h);
    s.lineTo(t / 2, arm + t / 2);
    s.lineTo(w / 2, arm + t / 2);
    s.lineTo(w / 2, arm - t / 2);
    s.lineTo(t / 2, arm - t / 2);
    s.lineTo(t / 2, 0);
  } else if (kind === 'gothic') {
    s.moveTo(-w / 2, 0);
    s.lineTo(-w / 2, h * 0.7);
    s.quadraticCurveTo(-w / 2, h * 0.9, 0, h);
    s.quadraticCurveTo(w / 2, h * 0.9, w / 2, h * 0.7);
    s.lineTo(w / 2, 0);
  } else {
    s.moveTo(-w / 2, 0);
    s.lineTo(-w / 2, h - w / 2);
    s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true);
    s.lineTo(w / 2, 0);
  }
  s.closePath();
  return s;
}

/** A weathered stone face: speckled grey, moss creeping up from the foot, and (on a slab) a carved R.I.P. */
function stoneTexture(carved: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a3a49d';
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 900; i++) {
    const l = 120 + Math.floor(Math.random() * 70);
    g.fillStyle = `rgba(${l},${l},${l - 6},0.35)`;
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  const moss = g.createLinearGradient(0, c.height, 0, c.height * 0.55);
  moss.addColorStop(0, 'rgba(88,116,52,0.75)');
  moss.addColorStop(1, 'rgba(88,116,52,0)');
  g.fillStyle = moss;
  g.fillRect(0, 0, c.width, c.height);
  if (carved) {
    g.font = 'bold 34px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // cut in: a dark letter with a pale lip below it
    g.fillStyle = 'rgba(255,255,250,0.35)';
    g.fillText('R.I.P.', c.width / 2, c.height * 0.36 + 2);
    g.fillStyle = 'rgba(52,52,48,0.85)';
    g.fillText('R.I.P.', c.width / 2, c.height * 0.36);
    g.fillRect(c.width * 0.3, c.height * 0.5, c.width * 0.4, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // the caps' UVs are the shape's own coordinates: fitted onto the stone in stoneMesh
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

interface Cluster {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  boxes: THREE.Box3[];
}

/** One arch over a cluster, in its own vertical plane. */
interface Rib {
  /** the arch's middle, on the ground */
  mid: THREE.Vector3;
  /** across the arch (its plane's horizontal), unit */
  across: THREE.Vector3;
  /** the plane's normal (along the cluster), unit */
  normal: THREE.Vector3;
  /** half the distance between its roots */
  half: number;
  /** the highest card under it */
  top: number;
  /** which side it breaks out on (-1 / 1 along `across`) */
  from: number;
  seed: number;
}

/** One bramble's way: its points on both paths, which arch each is on, how far along it each is. */
interface Serpent {
  pl: THREE.Vector3[];
  pt: THREE.Vector3[];
  rib: (Rib | null)[];
  along: number[];
  len: number;
  /** the crossings' plane normal (its frame starts square to it), and their across */
  normal: THREE.Vector3;
  across: THREE.Vector3;
  /** where (and how far along) it comes up out of the soil */
  rises: { at: THREE.Vector3; along: number }[];
  /** every place it goes through the soil (out and back in), and how far along that is */
  holes: { at: THREE.Vector3; along: number }[];
  exit: THREE.Vector3;
}

/** The vertex data of the brambles' one mesh, tube and studs alike. */
class BodyBuffers {
  private readonly a: Record<string, number[]> = {
    position: [], centerTight: [], normal: [], normalTight: [], along: [], len: [], radius: [], seed: [], color: [],
    ring: [], spike: [], spikeNormal: [], thorn: [],
  };
  readonly index: number[] = [];
  count = 0;

  /** a vertex of the tube (spike/thorn left zero), or of a thorn (its place found by the shader) */
  vertex(
    p: THREE.Vector3, pt: THREE.Vector3, n: THREE.Vector3, nt: THREE.Vector3, along: number, len: number, radius: number,
    seed: number, color: number[], ring = 0, spike = [0, 0, 0, 0], spikeNormal: THREE.Vector3 = n, thorn = [0, 0, 0, 0],
  ): void {
    const a = this.a;
    a.position.push(p.x, p.y, p.z);
    a.centerTight.push(pt.x, pt.y, pt.z);
    a.normal.push(n.x, n.y, n.z);
    a.normalTight.push(nt.x, nt.y, nt.z);
    a.along.push(along);
    a.len.push(len);
    a.radius.push(radius);
    a.seed.push(seed);
    a.color.push(color[0], color[1], color[2]);
    a.ring.push(ring);
    a.spike.push(spike[0], spike[1], spike[2], spike[3]);
    a.spikeNormal.push(spikeNormal.x, spikeNormal.y, spikeNormal.z);
    a.thorn.push(thorn[0], thorn[1], thorn[2], thorn[3]);
    this.count++;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const sizes: Record<string, number> = { along: 1, len: 1, radius: 1, seed: 1, ring: 1, spike: 4, thorn: 4 };
    for (const [k, v] of Object.entries(this.a)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, sizes[k] ?? 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1));
    return g;
  }
}

interface Grave {
  group: THREE.Group;
  /** the middle of the ground it covers */
  at: { x: number; z: number };
  textures: THREE.Texture[];
  crows: Crow[];
}

export class VineDefeat {
  private readonly clodGeo = new THREE.DodecahedronGeometry(0.16, 0);
  private readonly clodMat = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 1 });
  private readonly thornGeo = thornGeometry();
  private readonly moundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  private readonly collarGeo = collarGeometry();
  private readonly stoneSideMat = new THREE.MeshStandardMaterial({ color: '#8f908a', roughness: 0.92 });
  private readonly clods: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];
  private readonly graves: Grave[] = [];

  constructor(private readonly stage: Stage) {
    stage.onTick((dt) => {
      this.tickClods(dt);
      for (const g of this.graves) for (const c of g.crows) c.update(dt);
    });
    stage.onBusy(() => this.clods.length > 0 || this.graves.some((g) => g.crows.some((c) => c.moving)));
  }

  /**
   * Bind every target and pull it under, then raise a grave on the mat (if given). One promise per target,
   * resolving when it has gone under (all at the same moment).
   */
  play(targets: VineTarget[], mat?: MatBox): Promise<void>[] {
    if (!targets.length) {
      if (mat) this.grave(mat, true);
      return [];
    }
    const boxes = targets.map((t) => new THREE.Box3().setFromObject(t.obj));
    const serpents = this.clusters(boxes).flatMap((c) => this.serpentsOver(c)).map((ribs) => this.path(ribs));
    const uniforms: Uniforms = {
      uGrow: { value: 0 }, uTight: { value: 0 }, uTime: { value: 0 }, uTail: { value: -0.1 }, uSqueeze: { value: 0 }, uSink: { value: 0 }, uFlow: { value: 0 }, uPath: { value: null },
    };
    const group = this.build(serpents, uniforms);
    this.stage.scene.add(group);

    const middle = boxes.reduce((a, b) => a.add(b.getCenter(new THREE.Vector3())), new THREE.Vector3()).multiplyScalar(1 / boxes.length);
    const pan = this.pan(mat ? new THREE.Vector3((mat.x + mat.z) / 2, 0, 0) : middle);

    const held = targets.map((t) => {
      gsap.killTweensOf(t.obj.position);
      const wobble = t.wobble ?? t.obj;
      return { t, wobble, y: t.obj.position.y, rot: wobble.rotation.clone() };
    });
    // deep enough that the tallest card, and the brambles over it, go wholly under (the brambles sink at least
    // 0.76 of the way: their descent ripples)
    const arches = serpents.flatMap((sp) => sp.rib.filter((r): r is Rib => r !== null));
    const highest = Math.max(0.5, ...arches.map((r) => VineDefeat.tightHeight(r) + GIRTH * 2.2));
    const depth = Math.max(SINK + Math.max(0.5, ...boxes.map((b) => b.max.y)), (highest + 0.3) / 0.76);
    // each card's lean as it's dragged (a little ahead of the brambles, so it never meets them)
    const lean = targets.map(() => ({ x: (Math.random() - 0.5) * 0.14, z: (Math.random() - 0.5) * 0.14 }));
    // the cards: jolted in the brambles' grip at each tug, and from the second on dragged under ahead of them
    const jolt = { a: 1 };
    const place = () => {
      const down = Math.max(0, sink.y - STRAIN) * 1.15;
      const k = Math.min(1, down / depth);
      const j = Math.sin(jolt.a * Math.PI) * 0.045;
      held.forEach((h, i) => {
        h.t.obj.position.y = h.y + lift - down;
        const p = i * 2.3;
        h.wobble.rotation.set(
          h.rot.x + lean[i].x * k + Math.sin(jolt.a * 40 + p) * j * 0.3,
          h.rot.y + lean[i].z * k * 0.5 + Math.cos(jolt.a * 31 + p) * j,
          h.rot.z + lean[i].z * k + Math.sin(jolt.a * 37 + p) * j * 0.3,
        );
      });
    };
    const sink = { y: 0 };
    let lift = 0;
    const wob = { a: 0 };
    const consume = { v: 0 };
    // a collar of heaped soil round every hole a bramble goes through, heaped up as it breaks through there (so the
    // floor's cut across it never shows), and falling in when the brambles are dragged under
    const holes = serpents.flatMap((sp) => sp.holes);
    const collars = new THREE.InstancedMesh(this.collarGeo, this.moundMat, holes.length);
    collars.frustumCulled = false;
    collars.receiveShadow = true;
    const spin = holes.map(() => Math.random() * Math.PI * 2);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const clock = { t: 0 };
    // the collars fall in as the brambles start to go under (the second tug): by then what reaches the floor has
    // moved in off their holes
    const fallIn = T.tugs[1][0];
    const heap = () => {
      holes.forEach((h, i) => {
        const out = THREE.MathUtils.clamp((clock.t - h.along * T.grow + 0.05) / 0.25, 0, 1);
        const gone = THREE.MathUtils.clamp((clock.t - fallIn) / 0.3, 0, 1);
        const k = (out < 1 ? 1 - (1 - out) ** 3 : 1) * (1 - gone);
        sc.set(k, k * (0.6 + 0.4 * out), k);
        q.setFromAxisAngle(up, spin[i]);
        m4.compose(h.at, q, sc.lengthSq() > 0 ? sc : sc.setScalar(1e-4));
        collars.setMatrixAt(i, m4);
      });
      collars.instanceMatrix.needsUpdate = true;
    };
    heap();
    this.stage.scene.add(collars);

    const gone = new Promise<void>((resolve) => {
      const tl = gsap.timeline({
        onComplete: () => {
          group.removeFromParent();
          collars.removeFromParent();
          collars.dispose();
          uniforms.uPath.value?.dispose();
          group.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
          });
          for (const h of held) h.t.obj.visible = false;
          resolve();
        },
      });
      // all at once: every bramble breaks from the soil at its origin, then threads its crossings at an even pace,
      // the soil bursting each time it comes up again
      tl.call(() => {
        sfx.rumble(pan);
        this.stage.addShake(0.3);
      }, [], 0);
      for (const sp of serpents) {
        for (const r of sp.rises) tl.call(() => this.spray(r.at, 3), [], r.along * T.grow);
      }
      tl.to(uniforms.uGrow, { value: 1, duration: T.grow, ease: 'none' }, 0);
      tl.to(clock, { t: T.end, duration: T.end, ease: 'none', onUpdate: heap }, 0);
      // the body slides along its course: steadily as it comes, slowing as it holds, surging with each tug
      tl.to(uniforms.uFlow, { value: 4.5, duration: T.grow, ease: 'none' }, 0);
      tl.to(uniforms.uFlow, { value: 5.4, duration: T.tugs[0][0] - T.grow, ease: 'none' }, T.grow);
      for (const [at] of T.tugs) tl.to(uniforms.uFlow, { value: '+=1.2', duration: 0.45, ease: 'power2.out' }, at);
      tl.to(uniforms.uTime, { value: 13, duration: T.end, ease: 'none' }, 0);
      // they constrict together, round and low over the cards, a squeeze rippling along them; the board shudders
      tl.to(uniforms.uTight, { value: 1, duration: T.cinchFor, ease: 'sine.inOut' }, T.cinch);
      tl.to(uniforms.uSqueeze, { value: 1, duration: 0.35, ease: 'sine.out' }, T.cinch);
      // their creaking stretch as they tighten, landing with the squeeze
      tl.call(() => sfx.bramble(pan), [], Math.max(0, T.cinch - 0.15));
      tl.call(() => this.stage.addShake(0.25), [], T.cinch + T.cinchFor);
      tl.to(wob, {
        a: 1, duration: 0.6, ease: 'none',
        onUpdate: () => {
          const k = Math.sin(wob.a * Math.PI) * 0.05;
          // mostly a twist in their grip: tipping far would dip a corner under the floor; lifted a hair to clear it
          lift = Math.sin(wob.a * Math.PI) * 0.05;
          held.forEach((h, i) => {
            const p = i * 1.7;
            h.wobble.rotation.set(h.rot.x + Math.sin(wob.a * 60 + p) * k * 0.35, h.rot.y + Math.cos(wob.a * 47 + p) * k, h.rot.z + Math.sin(wob.a * 53 + p) * k * 0.35);
            h.t.obj.position.y = h.y + lift - sink.y;
          });
        },
        onComplete: () => held.forEach((h) => void h.wobble.rotation.copy(h.rot)),
      }, T.shudder);
      // then they drag it all under in three tugs, writhing as they go: each a squeeze, a thud, a jolt
      T.tugs.forEach(([at], n) => {
        tl.call(() => {
          sfx.bramble(pan, n);
          this.stage.addShake(0.16);
        }, [], at);
      });
      for (const [at, to, pull] of T.tugs) {
        tl.to(uniforms.uSqueeze, { value: 1.8, duration: 0.14, yoyo: true, repeat: 1, ease: 'sine.inOut' }, at);
        tl.fromTo(jolt, { a: 0 }, { a: 1, duration: 0.3, ease: 'none', immediateRender: false, onUpdate: place }, at);
        tl.to(sink, {
          y: Math.min(depth, to), duration: pull, ease: to < depth ? 'power3.out' : 'power2.in',
          onUpdate: () => {
            uniforms.uSink.value = sink.y;
            place();
          },
        }, at);
      }
      tl.to(consume, {
        v: 1, duration: 0.9, ease: 'power1.in',
        onUpdate: () => {
          for (const h of held) h.t.consume?.(consume.v);
        },
      }, T.consume);
    });
    // the ground where the board went under heaves up into its grave
    const area = boxes.map((b) => ({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z }));
    gsap.delayedCall(T.mound, () => this.raise(area, true));
    return targets.map(() => gone);
  }

  private pan(at: THREE.Vector3): number {
    return Math.max(-1, Math.min(1, at.x / 30));
  }

  /** Targets that overlap or nearly touch, gathered into clusters (their footprints' bounds). */
  private clusters(boxes: THREE.Box3[]): Cluster[] {
    let out: Cluster[] = boxes.map((b) => ({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, boxes: [b] }));
    const near = (a: Cluster, b: Cluster) =>
      a.minX - MERGE_GAP < b.maxX && b.minX - MERGE_GAP < a.maxX && a.minZ - MERGE_GAP < b.maxZ && b.minZ - MERGE_GAP < a.maxZ;
    // merge until nothing is near anything else (a merged cluster can reach a new neighbour)
    for (let merged = true; merged; ) {
      merged = false;
      const next: Cluster[] = [];
      for (const c of out) {
        const into = next.find((n) => near(n, c));
        if (!into) {
          next.push(c);
          continue;
        }
        into.minX = Math.min(into.minX, c.minX);
        into.maxX = Math.max(into.maxX, c.maxX);
        into.minZ = Math.min(into.minZ, c.minZ);
        into.maxZ = Math.max(into.maxZ, c.maxZ);
        into.boxes.push(...c.boxes);
        merged = true;
      }
      out = next;
    }
    return out;
  }

  /**
   * The arches over a cluster: parallel, slanting across its short side (so from the camera above each shows its
   * curve rather than lying edge-on), evenly spaced along its long one. Each spans only the cards in its own slice
   * (an L-shaped board gets shorter arches over its narrow part), roots just beyond them and clears the tallest.
   */
  private ribsOver(c: Cluster): Rib[] {
    const alongX = c.maxX - c.minX >= c.maxZ - c.minZ;
    const axis = alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const square = alongX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const across = square.clone().multiplyScalar(Math.cos(SLANT)).addScaledVector(axis, Math.sin(SLANT));
    const normal = axis.clone().multiplyScalar(Math.cos(SLANT)).addScaledVector(square, -Math.sin(SLANT));
    const c0 = new THREE.Vector3((c.minX + c.maxX) / 2, 0, (c.minZ + c.maxZ) / 2);
    const corner = new THREE.Vector3();
    // a box's footprint measured along a direction from the cluster's middle
    const extent = (minX: number, maxX: number, minZ: number, maxZ: number, dir: THREE.Vector3): [number, number] => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const x of [minX, maxX]) {
        for (const z of [minZ, maxZ]) {
          const d = corner.set(x, 0, z).sub(c0).dot(dir);
          lo = Math.min(lo, d);
          hi = Math.max(hi, d);
        }
      }
      return [lo, hi];
    };
    const [lo, hi] = extent(c.minX, c.maxX, c.minZ, c.maxZ, normal);
    const n = Math.max(2, Math.round((hi - lo) / RIB_SPACING));
    const step = (hi - lo) / n;
    const ribs: Rib[] = [];
    for (let k = 0; k < n; k++) {
      const o = lo + step * (k + 0.5);
      // the cards this arch passes over (its girth either side)
      let a = Infinity;
      let b = -Infinity;
      let top = 0.05;
      for (const box of c.boxes) {
        const [nLo, nHi] = extent(box.min.x, box.max.x, box.min.z, box.max.z, normal);
        if (nHi < o - GIRTH * 1.5 || nLo > o + GIRTH * 1.5) continue;
        const [aLo, aHi] = extent(box.min.x, box.max.x, box.min.z, box.max.z, across);
        a = Math.min(a, aLo);
        b = Math.max(b, aHi);
        // never over anything standing taller than a card heap could: whatever slips through is dragged under all
        // the same, and an arch over something high in the air reached up to the camera
        top = Math.max(top, Math.min(box.max.y, MAX_TOP));
      }
      if (a > b) continue;
      const mid = c0.clone().addScaledVector(normal, o).addScaledVector(across, (a + b) / 2);
      ribs.push({ mid, across, normal, half: (b - a) / 2 + GIRTH * ROOT_OUT, top, from: ribs.length % 2 ? 1 : -1, seed: Math.random() * 10 });
    }
    return ribs;
  }

  /** A cluster's crossings, threaded in runs of up to SERPENT by one bramble each (runs as even as can be). */
  private serpentsOver(c: Cluster): Rib[][] {
    const ribs = this.ribsOver(c);
    const runs = Math.ceil(ribs.length / SERPENT);
    const size = Math.ceil(ribs.length / Math.max(1, runs));
    const out: Rib[][] = [];
    for (let i = 0; i < ribs.length; i += size) {
      // each bramble coils one way round its cards (over, then back under them through the soil, and over again);
      // neighbours coil the other way
      const run = ribs.slice(i, i + size);
      for (const r of run) r.from = out.length % 2 ? 1 : -1;
      out.push(run);
    }
    return out;
  }

  /** An arch at s (0..1, origin root to exit root) as (across, up): a superellipse of height b. */
  private static arch(r: Rib, s: number, b: number, p: number): [number, number] {
    const th = Math.PI * s;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    return [r.from * r.half * Math.sign(c) * Math.abs(c) ** (2 / p), b * Math.abs(sn) ** (2 / p)];
  }

  /** The tight arch's height: as low as lets it clear the tallest card under it, edge to edge, while staying round. */
  private static tightHeight(r: Rib): number {
    const need = r.top + GIRTH + CLEAR;
    const e = Math.max(0, r.half - GIRTH * ROOT_OUT) / r.half;
    return need / Math.max(0.25, (1 - e ** TIGHT_P) ** (1 / TIGHT_P));
  }

  /**
   * A bramble's way, loose and tight, sampled at the same points: up from under its origin, over each crossing,
   * down and tunnelling to the next (these are below the soil, so loose and tight agree), and down into its exit.
   */
  private path(ribs: Rib[]): Serpent {
    const pl: THREE.Vector3[] = [];
    const pt: THREE.Vector3[] = [];
    const rib: (Rib | null)[] = [];
    const riseAt: number[] = [];
    const root = (r: Rib, exit: boolean) => r.mid.clone().addScaledVector(r.across, (exit ? -1 : 1) * r.from * r.half);
    const both = (p: THREE.Vector3, q: THREE.Vector3 = p, of: Rib | null = null) => {
      pl.push(p);
      pt.push(q);
      rib.push(of);
    };
    const first = root(ribs[0], false);
    for (let i = 0; i < END_SAMPLES; i++) both(first.clone().setY(-DEPTH * (1 - i / END_SAMPLES)));
    ribs.forEach((r, k) => {
      riseAt.push(pl.length);
      const bt = VineDefeat.tightHeight(r);
      const bl = bt + THREE.MathUtils.clamp(r.half * 0.55, 1.3, 3);
      for (let i = 0; i <= ARCH_SAMPLES; i++) {
        const sv = i / ARCH_SAMPLES;
        const [wl, hl] = VineDefeat.arch(r, sv, bl, LOOSE_P);
        const [wt, ht] = VineDefeat.arch(r, sv, bt, TIGHT_P);
        both(r.mid.clone().addScaledVector(r.across, wl).setY(hl), r.mid.clone().addScaledVector(r.across, wt).setY(ht), r);
      }
      const from = root(r, true);
      if (k < ribs.length - 1) {
        // tunnelling back under the cards to the next crossing's root, on the side it set out from
        const to = root(ribs[k + 1], false);
        for (let i = 1; i < LINK_SAMPLES; i++) {
          const u = i / LINK_SAMPLES;
          both(from.clone().lerp(to, THREE.MathUtils.smootherstep(u, 0, 1)).setY(-DEPTH * Math.sin(Math.PI * u)));
        }
      } else {
        for (let i = 1; i <= END_SAMPLES; i++) both(from.clone().setY(-DEPTH * (i / END_SAMPLES)));
      }
    });
    // how far along it each point is (by the loose path, so the head runs at an even pace)
    const along = [0];
    for (let i = 1; i < pl.length; i++) along.push(along[i - 1] + pl[i].distanceTo(pl[i - 1]));
    const len = along[along.length - 1];
    for (let i = 0; i < along.length; i++) along[i] /= len;
    const last = ribs[ribs.length - 1];
    return {
      pl, pt, rib, along, len, normal: ribs[0].normal, across: ribs[0].across,
      rises: riseAt.map((i) => ({ at: pl[i].clone().setY(0.05), along: along[i] })),
      holes: riseAt.flatMap((i) => [i, i + ARCH_SAMPLES]).map((i) => ({ at: pl[i].clone().setY(0), along: along[i] })),
      exit: root(last, true).setY(0.05),
    };
  }

  /** Tangents and a twist-free frame along a path (each normal carried on from the last). */
  private static frames(p: THREE.Vector3[], plane: THREE.Vector3): { t: THREE.Vector3[]; n: THREE.Vector3[]; b: THREE.Vector3[] } {
    const t: THREE.Vector3[] = [];
    const n: THREE.Vector3[] = [];
    const b: THREE.Vector3[] = [];
    for (let i = 0; i < p.length; i++) {
      t.push(new THREE.Vector3().subVectors(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)]).normalize());
    }
    for (let i = 0; i < p.length; i++) {
      const prev = i === 0 ? new THREE.Vector3().crossVectors(plane, t[0]) : n[i - 1].clone();
      prev.addScaledVector(t[i], -prev.dot(t[i]));
      if (prev.lengthSq() < 1e-8) prev.copy(plane);
      n.push(prev.normalize());
      b.push(new THREE.Vector3().crossVectors(t[i], n[i]));
    }
    return { t, n, b };
  }

  /**
   * Every bramble, with its thorns, as one mesh (one draw), and the course texture the thorns ride along (handed to
   * the shader as uPath).
   */
  private build(serpents: Serpent[], uniforms: Uniforms): THREE.Mesh {
    const b = new BodyBuffers();
    const v = new THREE.Vector3();
    const width = Math.max(...serpents.map((sp) => Math.ceil(sp.len / PATH_STEP) + 2));
    const tex = new Float32Array(width * serpents.length * 4 * 4);
    serpents.forEach((sp, si) => {
      const fl = VineDefeat.frames(sp.pl, sp.normal);
      const ft = VineDefeat.frames(sp.pt, sp.normal);
      const sd = Math.random() * 10;
      const n = sp.pl.length;
      const base = b.count;
      for (let i = 0; i < n; i++) {
        const d = sp.along[i] * sp.len;
        const g = GIRTH * (1 + 0.05 * Math.sin(d * 0.8 + sd));
        // soil-stained where it comes up out of the ground and goes back in, olive between (the grain is laid on by
        // the shader, sliding with the body)
        const soil = 1 - THREE.MathUtils.smoothstep(sp.pl[i].y, -0.05, 0.45);
        const colour = [0.22 * (1 - soil) + 0.15 * soil, 0.29 * (1 - soil) + 0.13 * soil, 0.085 * (1 - soil) + 0.05 * soil];
        for (let j = 0; j < RADIAL; j++) {
          const ang = (j / RADIAL) * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const nl = v.copy(fl.n[i]).multiplyScalar(ca).addScaledVector(fl.b[i], sa).clone();
          const nt = v.copy(ft.n[i]).multiplyScalar(ca).addScaledVector(ft.b[i], sa).clone();
          b.vertex(sp.pl[i], sp.pt[i], nl, nt, sp.along[i], sp.len, g, sd, colour, ang);
        }
      }
      for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < RADIAL; j++) {
          const a = base + i * RADIAL + j;
          const c = base + i * RADIAL + ((j + 1) % RADIAL);
          // wound so the outside faces out (the ring runs n → b = t × n, the right-handed way round the tangent)
          b.index.push(a, c, a + RADIAL, c, c + RADIAL, a + RADIAL);
        }
      }
      this.course(tex, width, si * 4, sp, fl, ft);
      this.thorns(b, sp, si * 4, sd);
    });
    const data = new THREE.DataTexture(tex, width, serpents.length * 4, THREE.RGBAFormat, THREE.FloatType);
    data.minFilter = data.magFilter = THREE.NearestFilter;
    data.needsUpdate = true;
    uniforms.uPath.value = data;
    const mesh = new THREE.Mesh(b.geometry(), tubeMaterial(uniforms));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }

  /**
   * One bramble's course, resampled every PATH_STEP along it into its four rows: loose and tight centres, and loose
   * and tight "outward" (on an arch, straight out away from the middle of the cards under it; below the soil, the
   * tube's frame).
   */
  private course(
    tex: Float32Array, width: number, row: number, sp: Serpent,
    fl: { t: THREE.Vector3[]; n: THREE.Vector3[] }, ft: { t: THREE.Vector3[]; n: THREE.Vector3[] },
  ): void {
    const centre = new THREE.Vector3();
    const outward = (p: THREE.Vector3[], f: { t: THREE.Vector3[]; n: THREE.Vector3[] }, i: number) => {
      const r = sp.rib[i];
      if (!r) return f.n[i].clone();
      centre.copy(r.mid).setY(Math.min(r.top * 0.5, p[i].y));
      const o = new THREE.Vector3().subVectors(p[i], centre);
      o.addScaledVector(f.t[i], -o.dot(f.t[i]));
      return o.lengthSq() > 1e-8 ? o.normalize() : f.n[i].clone();
    };
    const oL = sp.pl.map((_, i) => outward(sp.pl, fl, i));
    const oT = sp.pt.map((_, i) => outward(sp.pt, ft, i));
    const put = (r: number, x: number, q: THREE.Vector3) => tex.set([q.x, q.y, q.z, 1], ((row + r) * width + x) * 4);
    let seg = 0;
    const q = new THREE.Vector3();
    for (let x = 0; x < width; x++) {
      const d = Math.min(1, (x * PATH_STEP) / sp.len);
      while (seg < sp.along.length - 2 && sp.along[seg + 1] < d) seg++;
      const span = sp.along[seg + 1] - sp.along[seg];
      const f = span > 0 ? THREE.MathUtils.clamp((d - sp.along[seg]) / span, 0, 1) : 0;
      put(0, x, q.lerpVectors(sp.pl[seg], sp.pl[seg + 1], f));
      put(1, x, q.lerpVectors(sp.pt[seg], sp.pt[seg + 1], f));
      put(2, x, q.lerpVectors(oL[seg], oL[seg + 1], f).normalize());
      put(3, x, q.lerpVectors(oT[seg], oT[seg + 1], f).normalize());
    }
  }

  /**
   * A bramble's thorns, built into its body: strewn along its whole length and back below its origin (they come up
   * out of the soil there as the body slides on), each pointing out from the arch, turned up to ~50 degrees off
   * straight, raked back toward the origin. The shader places them (TUBE_NORMAL).
   */
  private thorns(b: BodyBuffers, sp: Serpent, row: number, sd: number): void {
    const shape = this.thornGeo;
    const pos = shape.attributes.position;
    const nrm = shape.attributes.normal;
    const col = shape.attributes.color;
    const idx = shape.index;
    const n = Math.round((sp.len + FLOW_MAX) / 0.7);
    const local = new THREE.Vector3();
    const ln = new THREE.Vector3();
    const zero = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const d0 = -FLOW_MAX + Math.random() * (sp.len + FLOW_MAX);
      const turn = (Math.random() * 2 - 1) * 0.9;
      const size = GIRTH * (0.7 + Math.random() * 0.3);
      const first = b.count;
      for (let q = 0; q < pos.count; q++) {
        local.fromBufferAttribute(pos, q);
        ln.fromBufferAttribute(nrm, q);
        b.vertex(zero, zero, ln, ln, 0, sp.len, GIRTH, sd, [col.getX(q), col.getY(q), col.getZ(q)], 0,
          [local.x, local.y, local.z, size], ln.clone(), [row, d0, turn, -0.3]);
      }
      if (idx) for (let q = 0; q < idx.count; q++) b.index.push(first + idx.getX(q));
      else for (let q = 0; q < pos.count; q++) b.index.push(first + q);
    }
  }

  /**
   * A grave for a loss that happened before this game was joined (the board it took is unknown): heaped over the
   * mat's middle.
   */
  grave(mat: MatBox, animate: boolean): void {
    const inset = 3;
    this.raise([{ minX: mat.x + inset, maxX: mat.z - inset, minZ: mat.y + inset, maxZ: mat.w - inset }], animate);
  }

  /**
   * The grave: the whole area consumed heaves up as one heap of turned soil (the cards' footprints run together)
   * and headstones push up out of it along its crest. Stays until the next game.
   */
  private raise(rects: Rect[], animate: boolean): void {
    if (!rects.length) return;
    const heap = new Heap(rects);
    const group = new THREE.Group();
    const mound = new THREE.Mesh(heap.geometry, this.moundMat);
    mound.position.y = 0.01;
    mound.castShadow = true;
    mound.receiveShadow = true;
    group.add(mound);

    // the headstones: spread along the heap's crest, facing the camera, each leaning its own way
    const minX = Math.min(...rects.map((r) => r.minX));
    const maxX = Math.max(...rects.map((r) => r.maxX));
    const minZ = Math.min(...rects.map((r) => r.minZ));
    const maxZ = Math.max(...rects.map((r) => r.maxZ));
    const alongX = maxX - minX >= maxZ - minZ;
    const lo = alongX ? minX : minZ;
    const len = alongX ? maxX - minX : maxZ - minZ;
    const cam = this.stage.camera.getWorldPosition(new THREE.Vector3());
    const kinds: StoneKind[] = ['round', 'gothic', 'cross', 'round'];
    const count = len > 14 ? 4 : len > 6 ? 3 : len > 3 ? 2 : 1;
    // a mix of headstones, starting anywhere in the round
    const first = Math.floor(Math.random() * kinds.length);
    const textures: THREE.Texture[] = [];
    const stones: { mesh: THREE.Object3D; y: number; h: number }[] = [];
    const placed: { x: number; z: number }[] = [];
    for (let i = 0; i < count; i++) {
      const target = lo + (len * (i + 0.5)) / count;
      // the highest ground near this stretch, clear of the stones already standing
      let best: { x: number; z: number; depth: number } | undefined;
      for (const c of heap.crest) {
        if (Math.abs((alongX ? c.x : c.z) - target) > len / count / 2) continue;
        if (placed.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 2)) continue;
        if (!best || c.depth + Math.random() * 0.3 > best.depth) best = c;
      }
      if (!best) continue;
      placed.push(best);
      const kind = kinds[(first + i) % kinds.length];
      const h = (kind === 'cross' ? 2.7 : 2.3) * (0.88 + Math.random() * 0.24);
      const w = kind === 'cross' ? h * 0.62 : h * 0.66;
      const tex = stoneTexture(kind !== 'cross');
      textures.push(tex);
      const mesh = this.stone(kind, w, h, tex);
      const rest = heap.heightAt(best.x, best.z) - 0.4;
      mesh.position.set(best.x, rest, best.z);
      // facing the camera, settled back a little so they read from above
      mesh.rotation.order = 'YXZ';
      mesh.rotation.set(-0.32 + (Math.random() - 0.5) * 0.16, Math.atan2(cam.x - best.x, cam.z - best.z) + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.24);
      group.add(mesh);
      stones.push({ mesh, y: rest, h });
    }
    this.stage.scene.add(group);

    // a crow or two drop in once it's quiet and start working the fresh soil
    const perch = {
      heightAt: (x: number, z: number) => heap.heightAt(x, z) * mound.scale.y,
      ok: (x: number, z: number) => heap.depth(x, z) > 0.7 && placed.every((p) => Math.hypot(p.x - x, p.z - z) > 1),
    };
    const spots = heap.crest.filter((c) => perch.ok(c.x, c.z)).sort(() => Math.random() - 0.5);
    const crows: Crow[] = [];
    const arrive = T.stones - T.mound + stones.length * 0.22 + 0.9;
    const side = Math.random() < 0.5 ? -1 : 1;
    const flock = Math.random() < 0.5 ? 1 : 2;
    for (const spot of spots) {
      if (crows.length >= flock) break;
      if (crows.some((c) => Math.hypot(c.root.position.x - spot.x, c.root.position.z - spot.z) < 2.5)) continue;
      const land = new THREE.Vector3(spot.x, heap.heightAt(spot.x, spot.z), spot.z);
      // in from one side of the table, high up, the second a little behind and off the first one's line
      const from = animate ? land.clone().add(new THREE.Vector3(side * (20 + Math.random() * 6), 11 + Math.random() * 3, (Math.random() - 0.5) * 10)) : null;
      const crow = new Crow(perch, land, from, arrive + crows.length * (0.6 + Math.random() * 0.6));
      const which = crows.length;
      crow.onCaw = () => sfx.crow(this.pan(crow.root.getWorldPosition(new THREE.Vector3())), which);
      group.add(crow.root);
      crows.push(crow);
    }
    this.graves.push({ group, textures, crows, at: { x: (minX + maxX) / 2, z: (Math.min(...rects.map((r) => r.minZ)) + Math.max(...rects.map((r) => r.maxZ))) / 2 } });
    if (!animate) return;

    // the ground heaves up where the board went under, then the stones push up through it, one after another
    const pan = this.pan(new THREE.Vector3((minX + maxX) / 2, 0, 0));
    mound.scale.y = 0.001;
    sfx.rumble(pan);
    this.stage.addShake(0.18);
    gsap.to(mound.scale, { y: 1, duration: T.heave, ease: 'power2.out' });
    for (const at of heap.foot.slice(0, 24)) this.spray(at, 2);
    stones.forEach((s, i) => {
      s.mesh.position.y = s.y - s.h - 0.4;
      s.mesh.visible = false;
      gsap.to(s.mesh.position, {
        y: s.y, duration: 0.5, delay: T.stones - T.mound + i * 0.22, ease: 'back.out(2.2)',
        onStart: () => {
          s.mesh.visible = true;
          sfx.graveDirt(pan, i);
          this.spray(s.mesh.position.clone().setY(Math.max(0.2, s.y)), 4);
        },
      });
    });
  }

  /** A headstone: its outline extruded, bevelled, the face weathered (a carved R.I.P. on a slab). */
  private stone(kind: StoneKind, w: number, h: number, tex: THREE.Texture): THREE.Mesh {
    const depth = 0.24;
    const geo = new THREE.ExtrudeGeometry(stoneShape(kind, w, h), {
      depth, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2, curveSegments: 14,
    });
    geo.translate(0, 0, -depth / 2);
    // the faces' UVs are the outline's own coordinates: fit the texture over the stone
    tex.repeat.set(1 / w, 1 / h);
    tex.offset.set(0.5, 0);
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
    const mesh = new THREE.Mesh(geo, [face, this.stoneSideMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Soil thrown up: a few clods flying out and falling back. */
  private spray(at: THREE.Vector3, n: number): void {
    if (settings.particles === 'off') return;
    if (settings.particles === 'reduced') n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(this.clodGeo, this.clodMat);
      mesh.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.05, (Math.random() - 0.5) * 0.5));
      mesh.scale.setScalar(0.5 + Math.random() * 1.0);
      mesh.castShadow = true;
      this.stage.scene.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const out = 0.8 + Math.random() * 1.8;
      this.clods.push({
        mesh,
        v: new THREE.Vector3(Math.cos(a) * out, 3 + Math.random() * 3, Math.sin(a) * out),
        spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 1.5,
      });
    }
  }

  private tickClods(dt: number): void {
    for (let i = this.clods.length - 1; i >= 0; i--) {
      const c = this.clods[i];
      c.life -= dt;
      c.v.y -= 14 * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      // they land and settle into the soil
      if (c.mesh.position.y < 0.05) {
        c.mesh.position.y = 0.05 - (1.5 - c.life) * 0.05;
        c.v.multiplyScalar(0.3);
        c.v.y = 0;
      }
      if (c.life <= 0) {
        c.mesh.removeFromParent();
        this.clods.splice(i, 1);
      }
    }
  }

  /** A new game: anything still flying is cleared away, and the graves with it. */
  /**
   * The grave on a mat that's leaving the table (a game down to two closing up into a duel) goes back into the
   * ground: its crows take off and fly away, and the heap and its headstones sink out of sight, over `seconds`.
   */
  lowerGrave(mat: MatBox, seconds: number): Promise<void> {
    const cx = (mat.x + mat.z) / 2;
    const cz = (mat.y + mat.w) / 2;
    const g = this.graves.find((x) => x.at.x > mat.x && x.at.x < mat.z && x.at.z > mat.y && x.at.z < mat.w);
    if (!g) return Promise.resolve();
    for (const c of g.crows) {
      this.stage.scene.attach(c.root);
      // away from the table's middle, up and out past the edge
      const out = new THREE.Vector3(cx, 0, cz).setY(0);
      if (out.lengthSq() < 1) out.set(0, 0, -1);
      out.normalize();
      const to = c.root.position.clone().addScaledVector(out, 34).add(new THREE.Vector3((Math.random() - 0.5) * 10, 16 + Math.random() * 4, (Math.random() - 0.5) * 10));
      c.flyOff(to);
    }
    const box = new THREE.Box3().setFromObject(g.group);
    const drop = Math.max(1, box.max.y) + 0.3;
    return new Promise((resolve) => {
      gsap.to(g.group.position, {
        y: -drop,
        duration: seconds,
        ease: 'sine.in',
        onComplete: () => {
          g.group.visible = false;
          resolve();
        },
      });
    });
  }

  clear(): void {
    for (const c of this.clods) c.mesh.removeFromParent();
    this.clods.length = 0;
    for (const g of this.graves) {
      g.group.removeFromParent();
      for (const c of g.crows) c.dispose();
      g.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) if (mat !== this.stoneSideMat && mat !== this.moundMat) mat.dispose();
      });
      for (const t of g.textures) t.dispose();
    }
    this.graves.length = 0;
  }
}
