import * as THREE from 'three';
import gsap from 'gsap';
import type { Stage } from './stage';
import { settings } from '../settings';
import { sfx } from '../audio';
import { Crow } from './crows';

/**
 * The meadow's defeat: brambles bind the lost player's board and pull it under, and a grave is left where it was.
 *
 * One orchestrated beat, not a wave: the board is read as clusters (cards that overlap or nearly touch, such as a
 * pile of lands, an aura on its creature, a row of creatures, are bound together), and over each cluster a row of
 * parallel brambles breaks from the soil along one edge at the same moment, arches high over it and dives back into
 * the ground on the far side, neighbours alternating sides so they read as woven. Together they cinch down onto
 * the cards, the board shudders in their grip, and everything sinks into the earth together. Each arch lies in its
 * own vertical plane across its cluster and roots just outside it, and clusters are kept far enough apart that
 * their brambles never meet, so no bramble passes through a card or another bramble. Then a mound of turned soil
 * heaves up in the middle of the mat and gravestones push up out of it. The grass grows back round it
 * (Stage.setMatLost, started by the table); the grave stays until the next game.
 *
 * All the brambles of one defeat are one tube mesh plus instanced thorns and nodules. Each arch is built along
 * two paths sampled at the same points, loose (a high arch) and tight (a rounded box hugging the cluster), so
 * cinching is a blend in the vertex shader, and growth is a front running along it from the root.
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

const RADIAL = 12;
/** samples along each arch */
const SAMPLES = 140;
/** a bramble's girth (radius) */
const GIRTH = 0.3;
/** how far apart neighbouring arches over a cluster are */
const RIB_SPACING = 1.75;
/** how far a bramble roots outside its cluster's edge (in girths) */
const ROOT_OUT = 1.15;
/** clusters closer than this are bound together, so brambles of neighbouring clusters (thorns and all) never meet */
const MERGE_GAP = 2 * GIRTH * (ROOT_OUT + 1) + 0.25;
/** the part of each arch below the soil, at either end (as a fraction along it), and how deep it goes */
const UNDER = 0.1;
const DEPTH = 1.6;
/** the tight arch's clearance over the highest card under it (room for the shudder) */
const CLEAR = 0.16;
/** how far the arches slant from square across their cluster (radians) */
const SLANT = 0.5;
/** how far below the floor the board is pulled, past its highest point (the floor hides it on the way) */
const SINK = 1.6;

/** the beats, in seconds from the start */
const T = {
  grow: 1.15,
  cinch: 1.15,
  cinchFor: 0.32,
  shudder: 1.45,
  sink: 2.05,
  sinkFor: 1.35,
  consume: 2.45,
  mound: 3.25,
  heave: 1.0,
  stones: 4.2,
};

type Uniforms = { uGrow: THREE.IUniform<number>; uTight: THREE.IUniform<number>; uTime: THREE.IUniform<number> };

/** where a point on a bramble has writhed to: alive until it cinches, still where it meets the soil */
const WRITHE_GLSL = /* glsl */ `
  uniform float uGrow;
  uniform float uTight;
  uniform float uTime;
  vec3 writhe(vec3 c, float along, float seed) {
    float w = (1.0 - uTight) * smoothstep(0.1, 0.3, along) * (1.0 - smoothstep(0.7, 0.9, along)) * 0.09;
    return c + vec3(sin(uTime * 2.6 + along * 17.0 + seed), cos(uTime * 2.1 + along * 13.0 + seed) * 0.5, cos(uTime * 2.4 + along * 15.0 + seed)) * w;
  }
`;

const TUBE_HEAD = /* glsl */ `
  attribute vec3 centerTight;
  attribute vec3 normalTight;
  attribute float along;
  attribute float radius;
  attribute float seed;
  ${WRITHE_GLSL}
`;

const TUBE_BEGIN = /* glsl */ `
  vec3 c = writhe(mix(position, centerTight, uTight), along, seed);
  vec3 nr = normalize(mix(normal, normalTight, uTight));
  // the growing front: full girth behind it, a rounded tip at it, nothing beyond
  float f = clamp((uGrow - along) / 0.035, 0.0, 1.0);
  vec3 transformed = c + nr * radius * sqrt(f * (2.0 - f));
`;

/** a stud (thorn or nodule): placed on both paths, pointing out along each, sprouting as the front passes */
const STUD_HEAD = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aPosT;
  attribute vec3 aDir;
  attribute vec3 aDirT;
  attribute vec3 aStud;   // along, size, seed
  ${WRITHE_GLSL}
  mat3 studBasis(vec3 d) {
    vec3 h = abs(d.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 x = normalize(cross(h, d));
    vec3 z = cross(d, x);
    return mat3(x, d, z);
  }
`;

const STUD_NORMAL = /* glsl */ `
  vec3 sDir = normalize(mix(aDir, aDirT, uTight));
  mat3 sBasis = studBasis(sDir);
  vec3 objectNormal = sBasis * normal;
`;

const STUD_BEGIN = /* glsl */ `
  float sGrow = smoothstep(aStud.x, aStud.x + 0.05, uGrow);
  vec3 transformed = writhe(mix(aPos, aPosT, uTight), aStud.x, aStud.z) + sBasis * (position * aStud.y * sGrow);
`;

/**
 * A soft fill of the bramble's own colour, so the side away from the sun reads as lime in shade (as a sculpted
 * bramble does under studio light) rather than going black against the grass.
 */
const FILL_GLSL = /* glsl */ `
  #include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * 0.38;
`;

function tubeMaterial(u: Uniforms): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = TUBE_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(normal, normalTight, uTight));')
      .replace('#include <begin_vertex>', TUBE_BEGIN);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', FILL_GLSL);
  };
  mat.customProgramCacheKey = () => 'bramble-tube-2';
  return mat;
}

function studMaterial(u: Uniforms): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = STUD_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', STUD_NORMAL)
      .replace('#include <begin_vertex>', STUD_BEGIN);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', FILL_GLSL);
  };
  mat.customProgramCacheKey = () => 'bramble-stud-2';
  return mat;
}

/** A thorn: a cone standing on its base at the origin, pointing up +y; pale toward its point. */
function thornGeometry(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.42, 1.25, 10, 1);
  g.translate(0, 0.6, 0);
  const pos = g.attributes.position;
  const col: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = Math.min(1, Math.max(0, pos.getY(i) / 1.25));
    col.push(0.24 + 0.36 * k, 0.52 + 0.2 * k, 0.05 + 0.14 * k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** A nodule: a little rounded knob. */
function noduleGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  g.scale(1, 0.75, 1);
  const col: number[] = [];
  for (let i = 0; i < g.attributes.position.count; i++) col.push(0.32, 0.62, 0.08);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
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

interface Grave {
  group: THREE.Group;
  textures: THREE.Texture[];
  crows: Crow[];
}

export class VineDefeat {
  private readonly clodGeo = new THREE.DodecahedronGeometry(0.16, 0);
  private readonly clodMat = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 1 });
  private readonly thornGeo = thornGeometry();
  private readonly noduleGeo = noduleGeometry();
  private readonly moundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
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
    const ribs = this.clusters(boxes).flatMap((c) => this.ribsOver(c));
    const uniforms: Uniforms = { uGrow: { value: 0 }, uTight: { value: 0 }, uTime: { value: 0 } };
    const group = this.build(ribs, uniforms);
    this.stage.scene.add(group);

    const middle = boxes.reduce((a, b) => a.add(b.getCenter(new THREE.Vector3())), new THREE.Vector3()).multiplyScalar(1 / boxes.length);
    const pan = this.pan(mat ? new THREE.Vector3((mat.x + mat.z) / 2, 0, 0) : middle);

    const held = targets.map((t) => {
      gsap.killTweensOf(t.obj.position);
      const wobble = t.wobble ?? t.obj;
      return { t, wobble, y: t.obj.position.y, rot: wobble.rotation.clone() };
    });
    // deep enough that the tallest thing bound (and its bramble) goes wholly under
    const depth = SINK + Math.max(GIRTH * 4, ...ribs.map((r) => r.top + GIRTH * 3), ...boxes.map((b) => b.max.y));
    const sink = { y: 0 };
    const wob = { a: 0 };
    const consume = { v: 0 };

    const gone = new Promise<void>((resolve) => {
      const tl = gsap.timeline({
        onComplete: () => {
          group.removeFromParent();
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
      // all at once: the soil breaks along every cluster's edge and the brambles arch over
      tl.call(() => {
        sfx.rumble(pan);
        this.stage.addShake(0.3);
        for (const r of ribs) this.spray(r.mid.clone().addScaledVector(r.across, r.from * r.half), 3);
      }, [], 0);
      tl.to(uniforms.uGrow, { value: 1, duration: T.grow, ease: 'power2.inOut' }, 0);
      tl.to(uniforms.uTime, { value: 4, duration: T.sink, ease: 'none' }, 0);
      // they cinch down onto the cards together; the board shudders in their grip
      tl.to(uniforms.uTight, { value: 1, duration: T.cinchFor, ease: 'power3.in' }, T.cinch);
      tl.call(() => {
        sfx.thunk(pan);
        this.stage.addShake(0.25);
      }, [], T.cinch + T.cinchFor);
      tl.to(wob, {
        a: 1, duration: 0.6, ease: 'none',
        onUpdate: () => {
          const k = Math.sin(wob.a * Math.PI) * 0.05;
          held.forEach((h, i) => {
            const p = i * 1.7;
            h.wobble.rotation.set(h.rot.x + Math.sin(wob.a * 60 + p) * k, h.rot.y + Math.cos(wob.a * 47 + p) * k, h.rot.z + Math.sin(wob.a * 53 + p) * k);
          });
        },
        onComplete: () => held.forEach((h) => void h.wobble.rotation.copy(h.rot)),
      }, T.shudder);
      // and everything is pulled down into the earth as one, going green as it goes
      tl.to(sink, {
        y: depth, duration: T.sinkFor, ease: 'power2.in',
        onUpdate: () => {
          group.position.y = -sink.y;
          for (const h of held) h.t.obj.position.y = h.y - sink.y;
        },
      }, T.sink);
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
        top = Math.max(top, box.max.y);
      }
      if (a > b) continue;
      const mid = c0.clone().addScaledVector(normal, o).addScaledVector(across, (a + b) / 2);
      ribs.push({ mid, across, normal, half: (b - a) / 2 + GIRTH * ROOT_OUT, top, from: ribs.length % 2 ? 1 : -1, seed: Math.random() * 10 });
    }
    return ribs;
  }

  /** A point on an arch's loose path (a tall half-ellipse) at s (0..1 over the arch), as (across, up). */
  private static loose(r: Rib, s: number): [number, number] {
    const rise = r.top + THREE.MathUtils.clamp(r.half * 0.7, 1.5, 3.4);
    const th = Math.PI * s;
    return [r.from * r.half * Math.cos(th), rise * Math.sin(th)];
  }

  /** A point on an arch's tight path (a rounded box hugging its cards) at s, by length along it. */
  private static tight(r: Rib, s: number): [number, number] {
    const h = r.top + GIRTH + CLEAR;
    const rc = Math.min(0.5, h * 0.8, r.half * 0.5);
    const side = h - rc;
    const quarter = (Math.PI * rc) / 2;
    const flat = 2 * (r.half - rc);
    const total = 2 * side + 2 * quarter + flat;
    let d = s * total;
    const f = r.from;
    if (d < side) return [f * r.half, d];
    d -= side;
    if (d < quarter) {
      const a = d / rc;
      return [f * (r.half - rc + rc * Math.cos(a)), side + rc * Math.sin(a)];
    }
    d -= quarter;
    if (d < flat) return [f * (r.half - rc - d), h];
    d -= flat;
    if (d < quarter) {
      const a = Math.PI / 2 + d / rc;
      return [f * (-(r.half - rc) + rc * Math.cos(a)), side + rc * Math.sin(a)];
    }
    d -= quarter;
    return [-f * r.half, Math.max(0, side - d)];
  }

  /** A point on an arch at t (0..1 along the whole bramble, root to tip), in the world. */
  private static point(r: Rib, t: number, tightPath: boolean, out: THREE.Vector3): THREE.Vector3 {
    let w: number;
    let h: number;
    if (t < UNDER) {
      w = r.from * r.half;
      h = -DEPTH * (1 - t / UNDER);
    } else if (t > 1 - UNDER) {
      w = -r.from * r.half;
      h = -DEPTH * ((t - (1 - UNDER)) / UNDER);
    } else {
      const s = (t - UNDER) / (1 - 2 * UNDER);
      [w, h] = tightPath ? VineDefeat.tight(r, s) : VineDefeat.loose(r, s);
    }
    return out.copy(r.mid).addScaledVector(r.across, w).setY(h);
  }

  /** Every arch as one tube mesh, with thorns and nodules: the whole defeat's brambles in three draws. */
  private build(ribs: Rib[], uniforms: Uniforms): THREE.Group {
    const ring = SAMPLES + 1;
    const nv = ribs.length * ring * RADIAL;
    const pos = new Float32Array(nv * 3);
    const posT = new Float32Array(nv * 3);
    const nrm = new Float32Array(nv * 3);
    const nrmT = new Float32Array(nv * 3);
    const along = new Float32Array(nv);
    const radius = new Float32Array(nv);
    const seed = new Float32Array(nv);
    const color = new Float32Array(nv * 3);
    const idx: number[] = [];
    const thorns: number[][] = [[], [], [], [], []];
    const nodules: number[][] = [[], [], [], [], []];
    const pl: THREE.Vector3[] = [];
    const pt: THREE.Vector3[] = [];
    const tl: THREE.Vector3[] = [];
    const tt: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    const nl = new THREE.Vector3();
    const nt = new THREE.Vector3();
    let base = 0;
    for (const r of ribs) {
      for (let i = 0; i <= SAMPLES; i++) {
        pl[i] = VineDefeat.point(r, i / SAMPLES, false, pl[i] ?? new THREE.Vector3());
        pt[i] = VineDefeat.point(r, i / SAMPLES, true, pt[i] ?? new THREE.Vector3());
      }
      for (let i = 0; i <= SAMPLES; i++) {
        const a = Math.max(0, i - 1);
        const b = Math.min(SAMPLES, i + 1);
        tl[i] = (tl[i] ?? new THREE.Vector3()).subVectors(pl[b], pl[a]).normalize();
        tt[i] = (tt[i] ?? new THREE.Vector3()).subVectors(pt[b], pt[a]).normalize();
      }
      for (let i = 0; i <= SAMPLES; i++) {
        const u = i / SAMPLES;
        // the arch is planar: its plane's normal is a twist-free binormal all along it
        nl.crossVectors(r.normal, tl[i]).normalize();
        nt.crossVectors(r.normal, tt[i]).normalize();
        const g = GIRTH * (1 + 0.07 * Math.sin(u * 31 + r.seed));
        // soil-stained where it comes out of the ground and goes back in, fresh lime between
        const soil = 1 - THREE.MathUtils.smoothstep(Math.min(u, 1 - u), UNDER - 0.01, UNDER + 0.07);
        for (let j = 0; j < RADIAL; j++) {
          const ang = (j / RADIAL) * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const o = base + i * RADIAL + j;
          v.copy(nl).multiplyScalar(ca).addScaledVector(r.normal, sa);
          nrm.set([v.x, v.y, v.z], o * 3);
          v.copy(nt).multiplyScalar(ca).addScaledVector(r.normal, sa);
          nrmT.set([v.x, v.y, v.z], o * 3);
          pos.set([pl[i].x, pl[i].y, pl[i].z], o * 3);
          posT.set([pt[i].x, pt[i].y, pt[i].z], o * 3);
          along[o] = u;
          radius[o] = g;
          seed[o] = r.seed;
          const k = (1.05 + 0.1 * Math.sin(u * 9 + r.seed)) * (0.92 + 0.08 * Math.sin(u * 47 + ang * 3));
          color.set([(0.24 * (1 - soil) + 0.16 * soil) * k, (0.55 * (1 - soil) + 0.15 * soil) * k, (0.05 * (1 - soil) + 0.06 * soil) * k], o * 3);
        }
      }
      for (let i = 0; i < SAMPLES; i++) {
        for (let j = 0; j < RADIAL; j++) {
          const a = base + i * RADIAL + j;
          const b = base + i * RADIAL + ((j + 1) % RADIAL);
          idx.push(a, a + RADIAL, b, b, a + RADIAL, b + RADIAL);
        }
      }
      base += ring * RADIAL;
      // thorns, big and raking back toward the root; nodules, small knobs between; above ground only, and only on
      // the outside of the arch, so none points into the cards it binds
      const span = Math.PI * r.half + 2 * r.top + 2;
      this.studs(thorns, r, Math.round(span / 0.75), pl, pt, tl, tt, () => GIRTH * (0.9 + Math.random() * 0.5), -0.35);
      this.studs(nodules, r, Math.round(span / 0.7), pl, pt, tl, tt, () => GIRTH * (0.12 + Math.random() * 0.1), 0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('centerTight', new THREE.BufferAttribute(posT, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute('normalTight', new THREE.BufferAttribute(nrmT, 3));
    geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geo.setAttribute('radius', new THREE.BufferAttribute(radius, 1));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    const tube = new THREE.Mesh(geo, tubeMaterial(uniforms));
    tube.castShadow = true;
    tube.frustumCulled = false;
    const group = new THREE.Group();
    group.add(tube, this.studMesh(this.thornGeo, thorns, uniforms), this.studMesh(this.noduleGeo, nodules, uniforms));
    return group;
  }

  /** Studs scattered over one arch: each knowing its place and heading on both paths. */
  private studs(
    out: number[][], r: Rib, n: number, pl: THREE.Vector3[], pt: THREE.Vector3[], tl: THREE.Vector3[], tt: THREE.Vector3[],
    size: () => number, rake: number,
  ): void {
    const [aPos, aPosT, aDir, aDirT, aStud] = out;
    const o = new THREE.Vector3();
    const side = new THREE.Vector3();
    const d = new THREE.Vector3();
    const centre = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const u = UNDER + 0.02 + Math.random() * (1 - 2 * UNDER - 0.04);
      const i = Math.round(u * SAMPLES);
      // round from straight out, at most ~65 degrees to either side
      const b = (Math.random() * 2 - 1) * 1.15;
      for (const [p, t, outP, outD] of [[pl, tl, aPos, aDir], [pt, tt, aPosT, aDirT]] as const) {
        // straight out from the arch: away from the middle of the cards under it, square to the bramble
        centre.copy(r.mid).setY(Math.min(r.top * 0.5, p[i].y));
        o.subVectors(p[i], centre);
        o.addScaledVector(t[i], -o.dot(t[i])).normalize();
        side.crossVectors(t[i], o);
        d.copy(o).multiplyScalar(Math.cos(b)).addScaledVector(side, Math.sin(b));
        const at = p[i].clone().addScaledVector(d, GIRTH * 0.88);
        // raked along the bramble (thorns lean back toward the root)
        d.addScaledVector(t[i], rake).normalize();
        outP.push(at.x, at.y, at.z);
        outD.push(d.x, d.y, d.z);
      }
      aStud.push(u, size(), r.seed);
    }
  }

  private studMesh(base: THREE.BufferGeometry, data: number[][], uniforms: Uniforms): THREE.Mesh {
    const [aPos, aPosT, aDir, aDirT, aStud] = data;
    // its own copy of the (small) base shape, so it can be disposed with the brambles
    const g = new THREE.InstancedBufferGeometry();
    if (base.index) g.setIndex(base.index.clone());
    g.setAttribute('position', base.attributes.position.clone());
    g.setAttribute('normal', base.attributes.normal.clone());
    g.setAttribute('color', base.attributes.color.clone());
    g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(aPos), 3));
    g.setAttribute('aPosT', new THREE.InstancedBufferAttribute(new Float32Array(aPosT), 3));
    g.setAttribute('aDir', new THREE.InstancedBufferAttribute(new Float32Array(aDir), 3));
    g.setAttribute('aDirT', new THREE.InstancedBufferAttribute(new Float32Array(aDirT), 3));
    g.setAttribute('aStud', new THREE.InstancedBufferAttribute(new Float32Array(aStud), 3));
    g.instanceCount = aStud.length / 3;
    const mesh = new THREE.Mesh(g, studMaterial(uniforms));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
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
      group.add(crow.root);
      crows.push(crow);
    }
    this.graves.push({ group, textures, crows });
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
          sfx.thunk(pan);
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
