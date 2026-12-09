import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Stage } from './stage';
import { settings } from '../settings';

/**
 * A Blender-built arena's set round the table (arenas/<name>: props built and baked in Blender, exported through
 * blender-to-web into one GLB, a named node per prop), and the sunlight in its air.
 *
 * There is no fixed room: the props stand round the box the players' mats cover (each arena's placements(), which its
 * lookdev.py mirrors to render the look), so the arena fits a duel and a four-player table alike. Tall props stand
 * only at the far corners: the camera sits off your end of the table, and on your side they rose toward it as great
 * blocks over the hand. Some props carry a light (a flickering point light, and a warm pool on the floor: uSpots).
 * GLB axes: the props face -z (toward the top of the screen) as built.
 *
 * The light: beams slanting down through the air onto the pools of sunlight baked into the floor, coming from the
 * same openings and the same sun the floor was rendered with (each config's apertures, mirroring its Blender
 * scripts), scaled with the table's circle as the floor is, so each lands on its pool. Looking down from so high,
 * the camera only ever sees their last stretch to the floor, so they fade just at the floor; motes drift and glint in
 * them, and in the enclave leaves fall through the clearing.
 */

export interface Placed {
  kind: string;
  x: number;
  z: number;
  /** a point it turns toward, or none (faces -z, as built) */
  face?: { x: number; z: number };
  /** a light it carries: its height, and the radius of its pool on the floor (uSpots kind 2) */
  light?: { y: number; pool: number };
  /** only a pool on the floor, no light (uSpots kind 3) */
  pool?: number;
}

/** An opening the sun comes through, in Blender coordinates (x across, y up the table, z up; arenas/kit.py): a span
 *  across y at wall x, from height z0 to z1, the sun travelling along `sun` through it. */
export interface Aperture {
  x: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  sun: THREE.Vector3;
  tint: THREE.Color;
}

export interface ArenaConfig {
  name: string;
  glb: string;
  kinds: string[];
  placements(mats: THREE.Vector4[]): Placed[];
  apertures: Aperture[];
  /** the y (Blender) of the medallion's centre, the table circle's: the floor and the beams scale about it */
  centreY: number;
  /** the props' lights: colour, strength, and how much they flicker (a brazier's fire, a lantern's steadier flame) */
  propLight: { color: string; intensity: number; flicker: number };
  beamStrength: number;
  /** motes in the beams (how many, at full particles) */
  motes: number;
  /** leaves falling through the scene (how many, at full particles) */
  leaves: number;
  /** clouds passing over (their shadows drawn by the floor shader, the key light dimmed under them): how many, how
   *  big (radius, table units), how fast the wind carries them (units a second) */
  clouds?: { count: number; radius: [number, number]; speed: number };
}

/**
 * Where a cloud is at time t: each drifts on the wind across a wide field round the table (beyond the floor's edges,
 * so it enters and leaves out of sight) and wraps round to come again, in its own lane, at its own size. A Vector4 of
 * x, z (the table's units, about its centre), radius and a seed for its shape.
 */
function cloudAt(i: number, n: number, t: number, cfg: NonNullable<ArenaConfig['clouds']>): THREE.Vector4 {
  const h = (k: number) => {
    const s = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const W = 200, D = 150;
  const dir = new THREE.Vector2(1, 0.35).normalize();
  const along = (i / n) * W + h(1) * 20 + t * cfg.speed * (0.85 + 0.3 * h(2));
  const lane = (h(3) - 0.5) * D;
  const a = ((along % W) + W) % W - W / 2;
  const r = cfg.radius[0] + (cfg.radius[1] - cfg.radius[0]) * h(4);
  return new THREE.Vector4(dir.x * a - dir.y * lane, dir.y * a + dir.x * lane, r, h(5) * 100);
}

/** How deep in cloud shadow a point (x, z) is, 0..1: the clouds' outline as the floor shader draws it, without its
 *  fine ragged edge. */
function cloudCover(clouds: THREE.Vector4[], x: number, z: number): number {
  let shade = 0;
  for (const c of clouds) {
    const dx = (x - c.x) / c.z, dz = (z - c.y) / c.z;
    const a = Math.atan2(dz, dx);
    const r = 1 + 0.16 * Math.sin(3 * a + c.w) + 0.09 * Math.sin(5 * a + c.w * 1.7);
    const d = Math.hypot(dx, dz);
    const s = Math.min(1, Math.max(0, (r - d) / 0.3));
    shade = Math.max(shade, s * s * (3 - 2 * s));
  }
  return shade;
}

/** Where props go round the mats: the box they cover, its centre, and the corners 7 out diagonally. */
export function matBox(mats: THREE.Vector4[]) {
  const minX = Math.min(...mats.map((m) => m.x)), maxX = Math.max(...mats.map((m) => m.z));
  const minZ = Math.min(...mats.map((m) => m.y)), maxZ = Math.max(...mats.map((m) => m.w));
  return { minX, maxX, minZ, maxZ, centre: { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 } };
}
const CORNER = 7;

// ---- the Orzhov basilica --------------------------------------------------------------------------------------------

/** church.py's windows (both walls, three lights each between the mullions) and its two suns */
function orzhovApertures(): Aperture[] {
  const out: Aperture[] = [];
  const width = 9.5, third = width / 3, sill = 9, rect = 17;
  for (const side of [-1, 1]) {
    const sun = new THREE.Vector3(-side * 110, -48, -62);
    const tint = side < 0 ? new THREE.Color(1.0, 0.78, 0.42) : new THREE.Color(0.7, 0.55, 1.0);
    for (const wy of [-27, -9, 9, 27]) {
      for (let j = -1; j <= 1; j++) {
        const yc = 2.35 + wy + j * third;
        out.push({ x: side * 58, y0: yc - third / 2 + 0.2, y1: yc + third / 2 - 0.2, z0: sill + 1.5, z1: sill + rect + 3, sun, tint });
      }
    }
  }
  return out;
}

export const ORZHOV: ArenaConfig = {
  name: 'orzhov',
  glb: '/arena/orzhov/props.glb',
  kinds: ['Pillar', 'Pew', 'Statue', 'Brazier', 'Candelabrum'],
  // pillars 7 out from the far corners (clear of the library and graveyard piles by the corners) and a statue
  // outward of each facing the table; a brazier at every corner; a candelabrum off each side; pews beyond, facing
  // the altar
  placements(mats) {
    if (!mats.length) return [];
    const b = matBox(mats);
    const out: Placed[] = [];
    for (const [sx, x] of [[-1, b.minX - CORNER], [1, b.maxX + CORNER]] as const) {
      for (const z of [b.minZ - CORNER, b.maxZ + CORNER]) {
        out.push({ kind: 'Brazier', x: x - sx * 6.5, z, light: { y: 4.6, pool: 6.5 } });
        if (z > b.centre.z) continue;
        out.push({ kind: 'Pillar', x, z, face: b.centre });
        out.push({ kind: 'Statue', x: x + sx * 6.5, z, face: b.centre });
      }
      out.push({ kind: 'Candelabrum', x: x - sx * 2, z: b.centre.z, face: b.centre, pool: 3.5 });
      for (let z = b.minZ - 2; z < b.maxZ + 2; z += 3.6) out.push({ kind: 'Pew', x: x + sx * 11, z });
    }
    return out;
  },
  apertures: orzhovApertures(),
  centreY: 2.35,
  propLight: { color: '#ff8a3a', intensity: 60, flicker: 1 },
  beamStrength: 0.062,
  motes: 900,
  leaves: 0,
};

// ---- the Selesnya enclave -----------------------------------------------------------------------------------------

/** grove.py's gaps between the trunks on the left (y from the centre, width), up to GAP_TOP, and its low sun */
function selesnyaApertures(): Aperture[] {
  const sun = new THREE.Vector3(110, -40, -44);
  const tint = new THREE.Color(1.0, 0.86, 0.5);
  return ([[-30, 8], [-11, 9], [8, 8.5], [27, 9]] as const).map(([gy, gw]) => ({
    x: -60, y0: 2.35 + gy - gw / 2 + 0.4, y1: 2.35 + gy + gw / 2 - 0.4, z0: 1.5, z1: 30, sun, tint,
  }));
}

export const SELESNYA: ArenaConfig = {
  name: 'selesnya',
  glb: '/arena/selesnya/props.glb',
  kinds: ['Tree', 'Bench', 'Statue', 'Lantern', 'Fern', 'Bush', 'Mushrooms', 'Boulder'],
  // an ancient tree 7 out from each far corner and a dryad's statue outward of it facing the table; a stone lantern
  // at every corner, a bush beside the near ones; down each side a fern, mossy boulders and mushrooms at their
  // feet; benches of living wood beyond the sides, facing in
  placements(mats) {
    if (!mats.length) return [];
    const b = matBox(mats);
    const out: Placed[] = [];
    for (const [sx, x] of [[-1, b.minX - CORNER], [1, b.maxX + CORNER]] as const) {
      for (const z of [b.minZ - CORNER, b.maxZ + CORNER]) {
        out.push({ kind: 'Lantern', x: x - sx * 6.5, z, light: { y: 4.3, pool: 5.5 } });
        if (z > b.centre.z) {
          out.push({ kind: 'Bush', x, z, face: b.centre });
          continue;
        }
        out.push({ kind: 'Tree', x, z, face: b.centre });
        out.push({ kind: 'Statue', x: x + sx * 6.5, z, face: b.centre });
      }
      out.push({ kind: 'Fern', x: x - sx * 2, z: b.centre.z });
      for (const dz of [-9, 9]) out.push({ kind: 'Boulder', x: x + sx * 1.5, z: b.centre.z + dz, face: b.centre });
      for (const dz of [-4.5, 5]) out.push({ kind: 'Mushrooms', x: x - sx * 1.2, z: b.centre.z + dz });
      for (let z = b.minZ; z < b.maxZ; z += 9) out.push({ kind: 'Bench', x: x + sx * 11, z, face: { x: b.centre.x, z } });
    }
    return out;
  },
  apertures: selesnyaApertures(),
  centreY: 2.35,
  propLight: { color: '#ffcf7a', intensity: 40, flicker: 0.4 },
  beamStrength: 0.19,
  motes: 700,
  leaves: 70,
};

// ---- the Boros fortress -------------------------------------------------------------------------------------------

export const BOROS: ArenaConfig = {
  name: 'boros',
  glb: '/arena/boros/props.glb',
  kinds: ['Statue', 'Brazier', 'WeaponRack', 'Dummy', 'Target', 'Barrels', 'Crates', 'Banner'],
  // a winged knight 7 out from each far corner and a Legion banner outward of it, both facing the table; a brazier
  // at every corner; barrels and crates by the near ones (low: nothing tall rises toward the camera); down each side
  // a weapon rack, targets and dummies; more dummies beyond, in the yards, facing in (lookdev.py mirrors this)
  placements(mats) {
    if (!mats.length) return [];
    const b = matBox(mats);
    const out: Placed[] = [];
    const at = (x: number, z: number) => ({ x, z });
    for (const [sx, x] of [[-1, b.minX - CORNER], [1, b.maxX + CORNER]] as const) {
      for (const z of [b.minZ - CORNER, b.maxZ + CORNER]) {
        out.push({ kind: 'Brazier', x: x - sx * 6.5, z, light: { y: 3.6, pool: 6 } });
        if (z > b.centre.z) {
          out.push({ kind: 'Barrels', x, z, face: b.centre });
          out.push({ kind: 'Crates', x: x + sx * 3.2, z: z - 2.5, face: b.centre });
          continue;
        }
        out.push({ kind: 'Statue', x, z, face: b.centre });
        out.push({ kind: 'Banner', x: x + sx * 6.5, z, face: b.centre });
      }
      out.push({ kind: 'WeaponRack', x: x - sx * 2.5, z: b.centre.z, face: b.centre });
      for (const dz of [-8.5, 8.5]) out.push({ kind: 'Dummy', x: x - sx * 0.5, z: b.centre.z + dz, face: b.centre });
      for (const dz of [-4.2, 4.6]) out.push({ kind: 'Target', x: x - sx * 1.5, z: b.centre.z + dz, face: b.centre });
      for (let z = b.minZ; z < b.maxZ; z += 8) out.push({ kind: 'Dummy', x: x + sx * 11, z, face: at(b.centre.x, z) });
    }
    return out;
  },
  // the noon sun stands overhead: no shafts through the walls; a few clouds pass over instead
  apertures: [],
  clouds: { count: 7, radius: [11, 19], speed: 2.4 },
  centreY: 2.35,
  propLight: { color: '#ff8a3a', intensity: 55, flicker: 1 },
  beamStrength: 0,
  motes: 0,
  leaves: 0,
};

// ---- the set ------------------------------------------------------------------------------------------------------

export class ArenaSet {
  private readonly group = new THREE.Group();
  private templates: Map<string, THREE.Object3D> | null = null;
  private loading: Promise<void> | null = null;
  private active = false;
  private mats: THREE.Vector4[] = [];
  private readonly lights: THREE.PointLight[] = [];
  private time = 0;
  private readonly air: THREE.Object3D[] = [];
  private readonly lightUniforms = { uTime: { value: 0 }, uScale: { value: 800 }, uK: { value: 1 } };

  constructor(private readonly stage: Stage, private readonly cfg: ArenaConfig) {
    this.group.name = cfg.name;
    this.group.visible = false;
    stage.scene.add(this.group);
    stage.onTick((dt) => this.tick(dt));
  }

  setActive(on: boolean): void {
    this.active = on;
    this.group.visible = on;
    if (on) void this.load().then(() => this.layout());
    else if (this.cfg.clouds) {
      // the clear sky the other arenas have
      this.stage.lifeUniforms.uCloudCount.value = 0;
      this.stage.setSunShade(0);
    }
  }

  setMats(mats: THREE.Vector4[]): void {
    this.mats = mats.map((m) => m.clone());
    if (this.active && this.templates) this.layout();
  }

  private load(): Promise<void> {
    if (this.loading) return this.loading;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    this.loading = loader.loadAsync(this.cfg.glb).then((gltf) => {
      const t = new Map<string, THREE.Object3D>();
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            const sm = m as THREE.MeshStandardMaterial;
            // coals, candle flames, a lantern's light: lit from within
            if (sm.emissive && sm.emissive.getHex() !== 0) sm.emissiveIntensity = 2.4;
          }
        }
      });
      for (const kind of this.cfg.kinds) {
        const node = gltf.scene.getObjectByName(kind);
        if (node) t.set(kind, node);
      }
      this.templates = t;
    }).catch((err) => {
      console.warn(`[${this.cfg.name}] props failed to load`, err);
      this.templates = new Map();
    });
    return this.loading;
  }

  private layout(): void {
    if (!this.templates) return;
    for (const c of [...this.group.children]) this.group.remove(c);
    this.lights.length = 0;
    const spots: THREE.Vector4[] = [];
    for (const p of this.cfg.placements(this.mats)) {
      const t = this.templates.get(p.kind);
      if (!t) continue;
      const ob = t.clone();
      ob.position.set(p.x, 0, p.z);
      if (p.face) ob.rotation.y = Math.atan2(-(p.face.x - p.x), -(p.face.z - p.z));
      this.group.add(ob);
      if (p.light) {
        const l = new THREE.PointLight(this.cfg.propLight.color, this.cfg.propLight.intensity, 18, 2);
        l.position.set(p.x, p.light.y, p.z);
        this.group.add(l);
        this.lights.push(l);
        if (spots.length < 8) spots.push(new THREE.Vector4(p.x, p.z, p.light.pool, 2));
      } else if (p.pool && spots.length < 8) {
        spots.push(new THREE.Vector4(p.x, p.z, p.pool, 3));
      }
    }
    this.buildLight();
    const u = this.stage.lifeUniforms;
    const list = u.uSpots.value as THREE.Vector4[];
    spots.forEach((s, i) => list[i].copy(s));
    u.uSpotCount.value = spots.length;
    this.stage.wake();
  }

  /**
   * The beams, the motes in them and the falling leaves. Each opening casts a shaft: four sheets stacked through its
   * height, each running from the opening down along the sun to the floor, drawn additively and soft-edged so
   * together they read as a volume of lit air. The motes hang in the last stretch of the shafts (what the camera
   * sees), each drifting on its own slow loop; leaves fall and sway over the whole table. All animated in shaders.
   */
  private buildLight(): void {
    for (const o of this.air) {
      this.group.remove(o);
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.air.length = 0;
    const circle = this.stage.tableCircle();
    const k = circle.r / 9;
    this.lightUniforms.uK.value = k;
    const cy = this.cfg.centreY;
    // a Blender point to the game's world (y up), scaled about the medallion's centre as the floor is
    const toGame = (b: THREE.Vector3) => new THREE.Vector3(circle.x + k * b.x, k * b.z, circle.z - k * (b.y - cy));
    const pos: number[] = [], uv: number[] = [], col: number[] = [];
    for (const a of this.cfg.apertures) {
      for (let s = 0; s < 4; s++) {
        const z = a.z0 + (a.z1 - a.z0) * (s / 3);
        const t = z / -a.sun.z;
        const A = new THREE.Vector3(a.x, a.y0, z), B = new THREE.Vector3(a.x, a.y1, z);
        const A2 = A.clone().addScaledVector(a.sun, t), B2 = B.clone().addScaledVector(a.sun, t);
        [toGame(A), toGame(B), toGame(B2), toGame(A), toGame(B2), toGame(A2)].forEach((q) => pos.push(q.x, q.y, q.z));
        uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
        for (let n = 0; n < 6; n++) col.push(a.tint.r, a.tint.g, a.tint.b);
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const beams = new THREE.Mesh(bg, new THREE.ShaderMaterial({
      uniforms: { ...this.lightUniforms, uStrength: { value: this.cfg.beamStrength } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 color; varying vec2 vUv; varying vec3 vColor; varying vec3 vWorld;
        void main() {
          vUv = uv; vColor = color;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uK; uniform float uStrength;
        varying vec2 vUv; varying vec3 vColor; varying vec3 vWorld;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
        void main() {
          float across = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.65, vUv.x);
          float along = smoothstep(0.0, 0.2, vUv.y);
          // fades only right at the floor, so the light rises off its pools as a haze
          float height = smoothstep(0.15 * uK, 2.5 * uK, vWorld.y);
          float shimmer = 0.7 + 0.3 * noise(vec2(vUv.x * 3.0, vUv.y * 6.0 - uTime * 0.08)) * (0.8 + 0.2 * sin(uTime * 0.7));
          gl_FragColor = vec4(vColor * uStrength * across * along * height * shimmer, 1.0);
        }`,
    }));
    beams.frustumCulled = false;
    beams.renderOrder = 9;
    this.add(beams);

    const level = settings.particles;
    if (level === 'off') return;
    const share = level === 'reduced' ? 0.45 : 1;
    // motes in the shafts
    const n = Math.round(this.cfg.motes * share);
    if (n > 0) {
      const dpos: number[] = [], dseed: number[] = [], dcol: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = this.cfg.apertures[i % this.cfg.apertures.length];
        const z = a.z0 + Math.random() * (a.z1 - a.z0);
        const y = a.y0 + Math.random() * (a.y1 - a.y0);
        const t = (0.62 + Math.random() * 0.36) * (z / -a.sun.z);
        const g = toGame(new THREE.Vector3(a.x, y, z).addScaledVector(a.sun, t));
        dpos.push(g.x, g.y, g.z);
        dseed.push(Math.random() * 100, 0.4 + Math.random() * 0.8, Math.random());
        const c = a.tint.clone().lerp(new THREE.Color(1, 1, 1), 0.55);
        dcol.push(c.r, c.g, c.b);
      }
      const dg = new THREE.BufferGeometry();
      dg.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3));
      dg.setAttribute('seed', new THREE.Float32BufferAttribute(dseed, 3));
      dg.setAttribute('color', new THREE.Float32BufferAttribute(dcol, 3));
      const motes = new THREE.Points(dg, new THREE.ShaderMaterial({
        uniforms: this.lightUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform float uTime; uniform float uScale; uniform float uK;
          attribute vec3 seed; attribute vec3 color; varying vec3 vColor; varying float vAlpha;
          void main() {
            float t = uTime * 0.12 * seed.y + seed.x;
            vec3 p = position + uK * vec3(sin(t) * 0.9 + sin(t * 2.3) * 0.3, sin(t * 0.7 + 1.3) * 0.6, cos(t * 0.9) * 0.9);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = (0.09 + 0.1 * seed.z) * uK * uScale / -mv.z;
            vAlpha = (0.55 + 0.45 * sin(uTime * (0.8 + seed.y) + seed.x * 3.0)) * smoothstep(0.2 * uK, 1.5 * uK, p.y);
            vColor = color;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vColor; varying float vAlpha;
          void main() {
            float r = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.0, r);
            gl_FragColor = vec4(vColor * a * a * vAlpha * 0.9, 1.0);
          }`,
      }));
      motes.frustumCulled = false;
      motes.renderOrder = 10;
      this.add(motes);
    }
    // leaves falling through the clearing, turning as they sway down, over and over (a looping fall per leaf)
    const nl = Math.round(this.cfg.leaves * share);
    if (nl > 0) {
      const lpos: number[] = [], lseed: number[] = [], lcol: number[] = [];
      const greens = [new THREE.Color(0.42, 0.62, 0.16), new THREE.Color(0.62, 0.7, 0.2), new THREE.Color(0.78, 0.62, 0.18), new THREE.Color(0.3, 0.5, 0.12)];
      for (let i = 0; i < nl; i++) {
        lpos.push(circle.x + (Math.random() - 0.5) * 90 * k, 0, circle.z + (Math.random() - 0.5) * 60 * k);
        lseed.push(Math.random() * 100, 0.6 + Math.random() * 0.8, Math.random());
        const c = greens[i % greens.length];
        lcol.push(c.r, c.g, c.b);
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3));
      lg.setAttribute('seed', new THREE.Float32BufferAttribute(lseed, 3));
      lg.setAttribute('color', new THREE.Float32BufferAttribute(lcol, 3));
      const leaves = new THREE.Points(lg, new THREE.ShaderMaterial({
        uniforms: this.lightUniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          uniform float uTime; uniform float uScale; uniform float uK;
          attribute vec3 seed; attribute vec3 color; varying vec3 vColor; varying float vAlpha; varying float vSpin;
          void main() {
            // each leaf's own cycle: it falls from 26 to the ground, swaying and turning, then lies there a while,
            // still, fading away, and a new one starts falling elsewhere above
            float fall = 26.0 * uK;
            float h = fract(uTime * 0.02 * seed.y + seed.x);
            float f = min(h / 0.68, 1.0);
            float landed = step(0.68, h);
            vec3 p = position;
            p.y = mix((1.0 - f) * fall, 0.06, landed);
            float sway = uTime * 0.9 * seed.y + seed.x * 7.0;
            // the sway eases out over the last of the fall, so it drifts to a stop and lies just where it touched down
            float ease = 1.0 - smoothstep(0.8, 1.0, f);
            p.x += sin(sway) * 1.6 * uK * ease + f * 6.0 * uK;
            p.z += cos(sway * 0.7) * 0.8 * uK * ease;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = (0.9 + 0.5 * seed.z) * uK * uScale / -mv.z;
            vSpin = mix(sway * 0.8, seed.x * 13.0, landed);
            // in at the top; on the ground, fading away
            vAlpha = smoothstep(0.0, 0.06, h) * mix(1.0, smoothstep(1.0, 0.78, h), landed);
            vColor = color;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vColor; varying float vAlpha; varying float vSpin;
          void main() {
            vec2 q = gl_PointCoord - 0.5;
            float c = cos(vSpin), s = sin(vSpin);
            q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
            // a leaf: a pointed oval with a paler midrib, tipping as it turns (squashed across)
            float w = 0.2 * (0.55 + 0.45 * abs(sin(vSpin * 1.3)));
            float d = (q.x * q.x) / (w * w) + (q.y * q.y) / 0.19;
            if (d > 1.0) discard;
            vec3 col = vColor * (0.8 + 0.4 * (1.0 - d));
            col = mix(col, vColor * 1.35, smoothstep(0.03, 0.0, abs(q.x)) * 0.6);
            gl_FragColor = vec4(col, vAlpha * 0.95);
          }`,
      }));
      leaves.frustumCulled = false;
      leaves.renderOrder = 11;
      this.add(leaves);
    }
  }

  /** The clouds where the wind has taken them: their shadows to the floor shader, and the sun on the table dimmed by
   *  however much cloud is over its middle. Scaled with the table's circle, as the floor is. */
  private moveClouds(): void {
    const cfg = this.cfg.clouds!;
    const circle = this.stage.tableCircle();
    const k = circle.r / 9;
    const u = this.stage.lifeUniforms;
    const list = u.uClouds.value as THREE.Vector4[];
    const local: THREE.Vector4[] = [];
    for (let i = 0; i < Math.min(cfg.count, 8); i++) {
      const c = cloudAt(i, cfg.count, this.time, cfg);
      local.push(c);
      list[i].set(circle.x + c.x * k, circle.z + c.y * k, c.z * k, c.w);
    }
    u.uCloudCount.value = local.length;
    this.stage.setSunShade(cloudCover(local, 0, 0));
  }

  private add(o: THREE.Object3D): void {
    this.group.add(o);
    this.air.push(o);
  }

  private tick(dt: number): void {
    if (!this.active) return;
    this.time += dt;
    this.lightUniforms.uTime.value = this.time;
    this.lightUniforms.uScale.value = this.stage.sceneBufferHeight() / (2 * Math.tan(THREE.MathUtils.degToRad(this.stage.camera.fov / 2)));
    if (this.cfg.clouds) this.moveClouds();
    const f = this.cfg.propLight.flicker, base = this.cfg.propLight.intensity;
    this.lights.forEach((l, i) => {
      l.intensity = base * (1 - 0.18 * f + 0.1 * f * Math.sin(this.time * 7.3 + i * 1.9) + 0.08 * f * Math.sin(this.time * 13.1 + i * 3.1));
    });
  }
}
