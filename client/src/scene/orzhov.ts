import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Stage } from './stage';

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
 */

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
    // the floor's warm pools
    const u = this.stage.lifeUniforms;
    const list = u.uSpots.value as THREE.Vector4[];
    spots.forEach((s, i) => list[i].copy(s));
    u.uSpotCount.value = spots.length;
    this.stage.wake();
  }

  private tick(dt: number): void {
    if (!this.active || !this.lights.length) return;
    this.time += dt;
    this.lights.forEach((l, i) => {
      l.intensity = 60 * (0.82 + 0.1 * Math.sin(this.time * 7.3 + i * 1.9) + 0.08 * Math.sin(this.time * 13.1 + i * 3.1));
    });
  }
}
