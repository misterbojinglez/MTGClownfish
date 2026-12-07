import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Stage } from './stage';
import { settings } from '../settings';

/**
 * The Orzhov basilica's furniture round the table: compound pillars with gilded capitals, hooded statues holding
 * the guild's scales, bronze braziers of live coals, candelabra and pews. Built and baked in Blender
 * (arenas/orzhov: props.py, exported through blender-to-web into one GLB, a named node per prop).
 *
 * There is no fixed room: the props stand round the box the players' mats cover, so the church fits a duel and a
 * four-player table alike (lookdev.py places them by the same rule to render the look):
 *   at the two far corners, a pillar 7 out diagonally (clear of the library and graveyard piles that sit by the
 *   corners) and a statue outward of it facing the table; at all four, a brazier (a flickering light, and a warm
 *   pool on the floor: uSpots kind 2); a candelabrum off each side (kind 3); rows of pews beyond, facing the altar.
 * GLB axes: the props face -z (toward the altar, the top of the screen) as built.
 *
 * And the light: beams from the stained glass slanting down through the air onto the pools they make on the floor,
 * with dust drifting in them. They come from the same windows and the same sun the floor was rendered with
 * (church.py, mirrored in WINDOWS below), scaled with the table's circle as the floor is, so each lands on its pool.
 */

/** church.py's windows and suns, in Blender coordinates (x across, y toward the altar, z up; see kit.py) */
const WINDOWS = {
  wallX: 58, sill: 9, width: 9.5, rect: 17, ys: [-27, -9, 9, 27], centreY: 2.35,
  /** where each side's sun shines from toward where, as church.suns() aims it */
  sun: (side: number) => new THREE.Vector3(-side * 110, -48, -62),
  tint: (side: number) => (side < 0 ? new THREE.Color(1.0, 0.78, 0.42) : new THREE.Color(0.7, 0.55, 1.0)),
};

const GLB = '/arena/orzhov/props.glb';
const CORNER = 7;

interface Placed {
  kind: 'Pillar' | 'Pew' | 'Statue' | 'Brazier' | 'Candelabrum';
  x: number;
  z: number;
  /** facing: a point it turns toward, or none (faces the altar) */
  face?: { x: number; z: number };
}

export function orzhovPlacements(mats: THREE.Vector4[]): Placed[] {
  if (!mats.length) return [];
  const minX = Math.min(...mats.map((m) => m.x)), maxX = Math.max(...mats.map((m) => m.z));
  const minZ = Math.min(...mats.map((m) => m.y)), maxZ = Math.max(...mats.map((m) => m.w));
  const centre = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
  const out: Placed[] = [];
  for (const [sx, x] of [[-1, minX - CORNER], [1, maxX + CORNER]] as const) {
    for (const z of [minZ - CORNER, maxZ + CORNER]) {
      out.push({ kind: 'Brazier', x: x - sx * 6.5, z });
      // pillars and statues only at the far corners: the camera sits off your end of the table, and on your side
      // they rose toward it as great blocks over the hand
      if (z > centre.z) continue;
      out.push({ kind: 'Pillar', x, z, face: centre });
      out.push({ kind: 'Statue', x: x + sx * 6.5, z, face: centre });
    }
    out.push({ kind: 'Candelabrum', x: x - sx * 2, z: centre.z, face: centre });
    for (let z = minZ - 2; z < maxZ + 2; z += 3.6) out.push({ kind: 'Pew', x: x + sx * 11, z });
  }
  return out;
}

export class OrzhovSet {
  private readonly group = new THREE.Group();
  private templates: Map<string, THREE.Object3D> | null = null;
  private loading: Promise<void> | null = null;
  private active = false;
  private mats: THREE.Vector4[] = [];
  private readonly lights: THREE.PointLight[] = [];
  private time = 0;
  private beams: THREE.Mesh | null = null;
  private dust: THREE.Points | null = null;
  private readonly lightUniforms = { uTime: { value: 0 }, uScale: { value: 800 }, uK: { value: 1 } };

  constructor(private readonly stage: Stage) {
    this.group.name = 'orzhov';
    this.group.visible = false;
    stage.scene.add(this.group);
    stage.onTick((dt) => this.tick(dt));
  }

  setActive(on: boolean): void {
    this.active = on;
    this.group.visible = on;
    if (on) void this.load().then(() => this.layout());
  }

  setMats(mats: THREE.Vector4[]): void {
    this.mats = mats.map((m) => m.clone());
    if (this.active && this.templates) this.layout();
  }

  private load(): Promise<void> {
    if (this.loading) return this.loading;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    this.loading = loader.loadAsync(GLB).then((gltf) => {
      const t = new Map<string, THREE.Object3D>();
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            const sm = m as THREE.MeshStandardMaterial;
            // the coals and candle flames: lit from within
            if (sm.emissive && sm.emissive.getHex() !== 0) sm.emissiveIntensity = 2.4;
          }
        }
      });
      for (const kind of ['Pillar', 'Pew', 'Statue', 'Brazier', 'Candelabrum']) {
        const node = gltf.scene.getObjectByName(kind);
        if (node) t.set(kind, node);
      }
      this.templates = t;
    }).catch((err) => {
      console.warn('[orzhov] props failed to load', err);
      this.templates = new Map();
    });
    return this.loading;
  }

  private layout(): void {
    if (!this.templates) return;
    for (const c of [...this.group.children]) this.group.remove(c);
    this.lights.length = 0;
    const spots: THREE.Vector4[] = [];
    for (const p of orzhovPlacements(this.mats)) {
      const t = this.templates.get(p.kind);
      if (!t) continue;
      const ob = t.clone();
      ob.position.set(p.x, 0, p.z);
      // built facing -z: turn to face the point given
      if (p.face) ob.rotation.y = Math.atan2(-(p.face.x - p.x), -(p.face.z - p.z));
      this.group.add(ob);
      if (p.kind === 'Brazier') {
        const l = new THREE.PointLight('#ff8a3a', 60, 18, 2);
        l.position.set(p.x, 4.6, p.z);
        this.group.add(l);
        this.lights.push(l);
        if (spots.length < 8) spots.push(new THREE.Vector4(p.x, p.z, 6.5, 2));
      } else if (p.kind === 'Candelabrum' && spots.length < 8) {
        spots.push(new THREE.Vector4(p.x, p.z, 3.5, 3));
      }
    }
    this.buildLight();
    // the floor's warm pools
    const u = this.stage.lifeUniforms;
    const list = u.uSpots.value as THREE.Vector4[];
    spots.forEach((s, i) => list[i].copy(s));
    u.uSpotCount.value = spots.length;
    this.stage.wake();
  }

  /**
   * The beams and the dust in them. Each window's three lights (between its mullions) cast a shaft: four sheets
   * stacked through the window's height, each running from the wall down along the sun to the floor, drawn additively
   * and soft-edged so together they read as a volume of lit air. Looking down from so high, the camera only ever
   * sees their last stretch to the floor, so they fade just at the floor and the dust hangs in that stretch, each
   * mote drifting on its own slow loop (all in the vertex shader).
   */
  private buildLight(): void {
    for (const o of [this.beams, this.dust]) {
      if (!o) continue;
      this.group.remove(o);
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    const circle = this.stage.tableCircle();
    const k = circle.r / 9;
    this.lightUniforms.uK.value = k;
    // a Blender point to the game's world (y up), scaled about the medallion's centre as the floor is
    const toGame = (b: THREE.Vector3) => new THREE.Vector3(circle.x + k * b.x, k * b.z, circle.z - k * (b.y - WINDOWS.centreY));
    const pos: number[] = [], uv: number[] = [], col: number[] = [];
    const lancets: { a: THREE.Vector3; side: number; y0: number; y1: number; tint: THREE.Color }[] = [];
    const third = WINDOWS.width / 3;
    for (const side of [-1, 1]) {
      const d = WINDOWS.sun(side);
      const tint = WINDOWS.tint(side);
      for (const wy of WINDOWS.ys) {
        for (let j = -1; j <= 1; j++) {
          const yc = WINDOWS.centreY + wy + j * third;
          const y0 = yc - third / 2 + 0.2, y1 = yc + third / 2 - 0.2;
          lancets.push({ a: new THREE.Vector3(side * WINDOWS.wallX, 0, 0), side, y0, y1, tint });
          for (let s = 0; s < 4; s++) {
            const z = WINDOWS.sill + 1.5 + (WINDOWS.rect + 1.5) * (s / 3);
            const t = z / -d.z;
            const A = new THREE.Vector3(side * WINDOWS.wallX, y0, z), B = new THREE.Vector3(side * WINDOWS.wallX, y1, z);
            const A2 = A.clone().addScaledVector(d, t), B2 = B.clone().addScaledVector(d, t);
            const quad = [toGame(A), toGame(B), toGame(B2), toGame(A), toGame(B2), toGame(A2)];
            const uvs = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
            quad.forEach((q) => pos.push(q.x, q.y, q.z));
            uv.push(...uvs);
            for (let n = 0; n < 6; n++) col.push(tint.r, tint.g, tint.b);
          }
        }
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const beamMat = new THREE.ShaderMaterial({
      uniforms: this.lightUniforms,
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
        uniform float uTime; uniform float uK;
        varying vec2 vUv; varying vec3 vColor; varying vec3 vWorld;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
        void main() {
          float across = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.65, vUv.x);
          float along = smoothstep(0.0, 0.2, vUv.y);
          // only the last stretch down to the floor is ever in the camera's frame (the rest is out by the walls): it
          // fades only right at the floor, so the light rises off its pools as a haze
          float height = smoothstep(0.15 * uK, 2.5 * uK, vWorld.y);
          // the air moving in it
          float shimmer = 0.7 + 0.3 * noise(vec2(vUv.x * 3.0, vUv.y * 6.0 - uTime * 0.08)) * (0.8 + 0.2 * sin(uTime * 0.7));
          gl_FragColor = vec4(vColor * 0.062 * across * along * height * shimmer, 1.0);
        }`,
    });
    this.beams = new THREE.Mesh(bg, beamMat);
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 9;
    this.group.add(this.beams);

    // dust motes in the shafts
    const level = settings.particles;
    if (level === 'off') { this.dust = null; return; }
    const n = level === 'reduced' ? 400 : 900;
    const dpos: number[] = [], dseed: number[] = [], dcol: number[] = [];
    for (let i = 0; i < n; i++) {
      const L = lancets[i % lancets.length];
      const d = WINDOWS.sun(L.side);
      const z = WINDOWS.sill + 1 + Math.random() * (WINDOWS.rect + 3);
      const y = L.y0 + Math.random() * (L.y1 - L.y0);
      // in the last stretch of the beam, which is what the camera sees
      const t = (0.62 + Math.random() * 0.36) * (z / -d.z);
      const b = new THREE.Vector3(L.side * WINDOWS.wallX, y, z).addScaledVector(d, t);
      const g = toGame(b);
      dpos.push(g.x, g.y, g.z);
      dseed.push(Math.random() * 100, 0.4 + Math.random() * 0.8, Math.random());
      const c = L.tint.clone().lerp(new THREE.Color(1, 1, 1), 0.55);
      dcol.push(c.r, c.g, c.b);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3));
    dg.setAttribute('seed', new THREE.Float32BufferAttribute(dseed, 3));
    dg.setAttribute('color', new THREE.Float32BufferAttribute(dcol, 3));
    const dustMat = new THREE.ShaderMaterial({
      uniforms: this.lightUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime; uniform float uScale; uniform float uK;
        attribute vec3 seed; attribute vec3 color; varying vec3 vColor; varying float vAlpha;
        void main() {
          // each mote wanders on its own slow loop round where it hangs
          float t = uTime * 0.12 * seed.y + seed.x;
          vec3 p = position + uK * vec3(sin(t) * 0.9 + sin(t * 2.3) * 0.3, sin(t * 0.7 + 1.3) * 0.6, cos(t * 0.9) * 0.9);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (0.09 + 0.1 * seed.z) * uK * uScale / -mv.z;
          // twinkling as it turns in the light, faded near the table like the beams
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
    });
    this.dust = new THREE.Points(dg, dustMat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 10;
    this.group.add(this.dust);
  }

  private tick(dt: number): void {
    if (!this.active) return;
    this.time += dt;
    this.lightUniforms.uTime.value = this.time;
    const buf = this.stage.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.lightUniforms.uScale.value = buf.y / (2 * Math.tan(THREE.MathUtils.degToRad(this.stage.camera.fov / 2)));
    if (!this.lights.length) return;
    this.lights.forEach((l, i) => {
      l.intensity = 60 * (0.82 + 0.1 * Math.sin(this.time * 7.3 + i * 1.9) + 0.08 * Math.sin(this.time * 13.1 + i * 3.1));
    });
  }
}
