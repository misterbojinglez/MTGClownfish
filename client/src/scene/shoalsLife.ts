import * as THREE from 'three';
import type { Stage } from './stage';
import { FIELD, matClearance, openGround, scatter, seeded, type Ground } from './envLife';
import { settings, onSettings } from '../settings';

/**
 * What lives in the shoals besides the water: rock formations standing out of the sea (a big weathered boulder or
 * two with smaller ones about it, wet and weedy at the waterline, the swell breaking white round them), seagrass
 * beds streaming in the current, and fish: a couple of little schools, a few big loners and a ray, swimming as dark
 * shapes under the surface. All of it keeps to open water around the sandbars, and is placed where the camera sees
 * it. The floor draws the fish, the beds and the rocks' foam (uFish, uSpots, uRocks); the rocks themselves are
 * meshes.
 */

/** fish keep this far from every mat (the sandbars reach up to ~2 beyond their mats' boxes; fish fade out in the shallows) */
const SWIM_CLEAR = 3.4;
/** the middle's own fish swim nearer the sandbars than that (the lagoon is narrow; they fade in the shallows) */
const HOME_CLEAR = 2.6;
const MAX_ROCKS = 12;

interface Fish {
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** its length; a ray is drawn from a negative one */
  len: number;
  ray: boolean;
  /** which fish it follows (-1: its own way) and where it keeps in that one's frame */
  leader: number;
  ox: number;
  oz: number;
  tx: number;
  tz: number;
  /** seconds until it changes its mind */
  wander: number;
  phase: number;
  /** seconds without getting anywhere (a loner then picks somewhere else) */
  stuck: number;
  /** keeps to the water in the middle of the table */
  home: boolean;
}

/** Kinds of rock: slate, sandstone, basalt (linear RGB). */
const ROCK_TONES: [number, number, number][] = [[0.2, 0.21, 0.22], [0.36, 0.28, 0.2], [0.12, 0.11, 0.105]];

/**
 * A weathered rock: a chunky faceted lump, broad and low or (a sea stack) tall, banded with strata, wet and weedy
 * at its foot, pale and lichen-spotted on top.
 */
function rockGeometry(rnd: () => number, r: number, h: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const pos = g.attributes.position;
  const dirs = Array.from({ length: 6 }, () => new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(1.5 + rnd() * 3));
  const phases = dirs.map(() => rnd() * 6.28);
  const tone = ROCK_TONES[Math.floor(rnd() * ROCK_TONES.length)];
  const v = new THREE.Vector3();
  const bottom = -0.3;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let d = 1;
    dirs.forEach((dir, k) => (d += Math.sin(v.dot(dir) + phases[k]) * (k < 2 ? 0.22 : 0.08)));
    // a worn crown and a broad foot
    let y = v.y * d;
    if (y > 0.6) y = 0.6 + (y - 0.6) * 0.35;
    y = Math.max(y, bottom);
    const flare = 1 + Math.max(0, 0.2 - y) * 0.5;
    pos.setXYZ(i, v.x * d * r * flare, y * h, v.z * d * r * 0.85 * flare);
  }
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  const colors: number[] = [];
  // per face (the geometry is unindexed, three vertices to a face), so each facet reads as one plane of stone
  for (let f = 0; f < pos.count; f += 3) {
    const y = (pos.getY(f) + pos.getY(f + 1) + pos.getY(f + 2)) / 3 / h;
    const up = (nrm.getY(f) + nrm.getY(f + 1) + nrm.getY(f + 2)) / 3;
    const vary = 0.8 + rnd() * 0.35;
    const strata = 0.9 + 0.12 * Math.sin(y * 19 + tone[0] * 10);
    let c = tone.map((k) => k * vary * strata) as [number, number, number];
    // sun-bleached on top, an orange-gold lichen here and there
    if (up > 0.6 && y > 0.35) {
      c = c.map((k) => k * 1.2 + 0.03) as [number, number, number];
      if (rnd() < 0.07) c = [0.42, 0.3, 0.1];
      else if (rnd() < 0.05) c = [0.55, 0.53, 0.48];
    }
    // the wet band at the waterline, green weed below it
    if (y < 0.18) c = c.map((k) => k * 0.5) as [number, number, number];
    if (y < 0.06) c = [0.035, 0.08, 0.03].map((k, j) => k * 0.6 + c[j] * 0.4) as [number, number, number];
    for (let k = 0; k < 3; k++) colors.push(c[0], c[1], c[2]);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

export class ShoalsLife {
  private readonly group = new THREE.Group();
  private readonly rockMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
  private mats: THREE.Vector4[] = [];
  private rocks: { x: number; z: number; r: number }[] = [];
  private beds: { x: number; z: number; r: number }[] = [];
  private fish: Fish[] = [];
  /** open water in view, where loners wander to; refreshed now and then as the camera moves */
  private water: Ground[] = [];
  /** the open water nearest the middle of the table (in a four-player game, the lagoon the sandbars ring), home to a
   * school and a big fish of their own so the middle of the table is never empty */
  private centre: Ground[] = [];
  private waterAge = 0;
  private clock = 0;
  private active = false;
  private placed = false;
  private placeTimer = 0;
  private layoutSeed = 1;

  constructor(private readonly stage: Stage) {
    this.group.visible = false;
    stage.scene.add(this.group);
    stage.onTick((dt) => {
      if (this.active && this.placed) this.swim(dt);
    });
    onSettings(() => {
      if (this.active && this.placed) this.spawnFish();
    });
  }

  setActive(on: boolean): void {
    this.active = on;
    this.group.visible = on;
    const u = this.stage.lifeUniforms;
    if (!on) {
      u.uFishCount.value = 0;
      return;
    }
    if (!this.placed) this.place();
    else this.writeSpots();
  }

  setMats(mats: THREE.Vector4[]): void {
    this.mats = mats.map((m) => m.clone());
    this.layoutSeed = Math.floor(mats.reduce((a, m) => a + m.x * 13 + m.y * 7 + m.z * 3 + m.w, 1000)) || 1;
    window.clearTimeout(this.placeTimer);
    this.placed = false;
    if (this.active) this.placeTimer = window.setTimeout(() => this.active && this.place(), 1000);
  }

  // ---- layout --------------------------------------------------------------------------------------------------

  private place(): void {
    const rnd = seeded(this.layoutSeed);
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      (c as THREE.Mesh).geometry.dispose();
    }
    // rock formations: a main boulder with a few smaller ones huddled about it
    const ground = openGround(this.stage, this.mats, 4.2, 20);
    const centres = scatter(ground, 5, 9);
    this.rocks = [];
    for (const c of centres) {
      const main = Math.min(1.2 + rnd() * 0.9, c.clear - 2.4);
      // now and then the main one is a sea stack, standing tall
      const stack = rnd() < 0.35;
      const parts = [{ x: c.x, z: c.z, r: stack ? main * 0.75 : main, h: stack ? 2.2 + rnd() * 0.8 : 0.9 + rnd() * 0.7 }];
      const extra = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < extra; k++) {
        const a = rnd() * Math.PI * 2;
        const d = main * (1.1 + rnd() * 0.9);
        const r = 0.35 + rnd() * 0.5;
        const x = c.x + Math.cos(a) * d;
        const z = c.z + Math.sin(a) * d;
        if (matClearance(this.mats, x, z) < r + 2.6) continue;
        parts.push({ x, z, r, h: r * (0.8 + rnd() * 0.6) });
      }
      for (const p of parts) {
        if (this.rocks.length >= MAX_ROCKS) break;
        const mesh = new THREE.Mesh(rockGeometry(rnd, p.r, p.h), this.rockMaterial);
        mesh.position.set(p.x, -0.12 * p.h, p.z);
        mesh.rotation.y = rnd() * Math.PI * 2;
        mesh.castShadow = true;
        this.group.add(mesh);
        this.rocks.push({ x: p.x, z: p.z, r: p.r * 0.92 });
      }
    }
    // seagrass beds, out in the channels and the lagoon
    const bedGround = openGround(this.stage, this.mats, 3.0, 18).filter((g) => !this.nearRock(g.x, g.z, 3));
    this.beds = scatter(bedGround, 5, 7, centres).map((g) => ({ x: g.x, z: g.z, r: 2.4 + Math.random() * 2.2 }));
    this.placed = true;
    this.writeSpots();
    this.refreshWater();
    this.spawnFish();
  }

  private writeSpots(): void {
    const u = this.stage.lifeUniforms;
    const spots = u.uSpots.value as THREE.Vector4[];
    let n = 0;
    for (const b of this.beds) spots[n++].set(b.x, b.z, b.r, 0);
    u.uSpotCount.value = n;
    const rocks = u.uRocks.value as THREE.Vector4[];
    this.rocks.forEach((r, i) => rocks[i].set(r.x, r.z, r.r, 0));
    u.uRockCount.value = this.rocks.length;
  }

  private nearRock(x: number, z: number, margin: number): boolean {
    return this.rocks.some((r) => Math.hypot(x - r.x, z - r.z) < r.r + margin);
  }

  /** How open the water is at a point: its distance from the nearest sandbar's edge or rock (negative: too close). */
  private room(x: number, z: number, clear = SWIM_CLEAR): number {
    let d = matClearance(this.mats, x, z) - clear;
    for (const r of this.rocks) d = Math.min(d, Math.hypot(x - r.x, z - r.z) - r.r - 1.2);
    d = Math.min(d, x - FIELD.minX, FIELD.maxX - x, z - FIELD.minZ, FIELD.maxZ - z);
    return d;
  }

  private refreshWater(): void {
    this.water = openGround(this.stage, this.mats, SWIM_CLEAR + 1.5, 24, 2.5).filter((g) => !this.nearRock(g.x, g.z, 2));
    this.waterAge = 0;
    // the middle: the water nearest the table's centre (home fish may swim a little nearer the sandbars: the lagoon
    // is narrow)
    const cx = this.mats.reduce((a, m) => a + (m.x + m.z) / 2, 0) / Math.max(1, this.mats.length);
    const cz = this.mats.reduce((a, m) => a + (m.y + m.w) / 2, 0) / Math.max(1, this.mats.length);
    const near = openGround(this.stage, this.mats, HOME_CLEAR + 1, 24, 2)
      .filter((g) => !this.nearRock(g.x, g.z, 2))
      .map((g) => ({ g, d: Math.hypot(g.x - cx, g.z - cz) }))
      .sort((a, b) => a.d - b.d);
    this.centre = near.slice(0, 40).map((n) => n.g);
  }

  /** The fish: a school and a big fish living in the middle, and roaming the rest a ray, loners and another school (fewer at low floor detail). */
  private spawnFish(): void {
    const low = settings.floorDetail === 'low';
    const seen = this.water.filter((g) => g.seen);
    const from = seen.length ? seen : this.water;
    if (!from.length) {
      this.fish = [];
      this.stage.lifeUniforms.uFishCount.value = 0;
      return;
    }
    const fish: Fish[] = [];
    const add = (len: number, ray: boolean, home: boolean, leader = -1, ox = 0, oz = 0, near?: Fish) => {
      const pool = home && this.centre.length ? this.centre : from;
      const p = near ?? pool[Math.floor(Math.random() * pool.length)];
      fish.push({
        x: p.x + (near ? ox : 0), z: p.z + (near ? oz : 0), heading: near ? near.heading : Math.random() * Math.PI * 2,
        speed: ray ? 1.0 : len > 1.5 ? 1.3 : 1.9, len, ray, leader, ox, oz, tx: p.x, tz: p.z, wander: 0, phase: Math.random() * 10, stuck: 0, home,
      });
    };
    const school = (home: boolean, n: number) => {
      const lead = fish.length;
      // the middle's fish are seen from afar, across the whole table: a size bigger
      const size = home ? 1.3 : 1;
      add((1.1 + Math.random() * 0.15) * size, false, home);
      // a tight school when it lives in the narrow middle
      const spread = home ? 0.7 : 1;
      for (let k = 0; k < n; k++) add((0.85 + Math.random() * 0.25) * size, false, home, lead, (-1.2 - Math.random() * 2.0) * spread, (Math.random() - 0.5) * 2.8 * spread, fish[lead]);
    };
    // the middle's own: a school and a big fish
    school(true, low ? 3 : 5);
    add(2.3 + Math.random() * 0.5, false, true);
    // and roaming everywhere else: the ray, big loners, another school
    add(3.8, true, false);
    if (!low) {
      for (let k = 0; k < 2; k++) add(1.9 + Math.random() * 0.6, false, false);
      school(false, 4);
    }
    this.fish = fish.slice(0, 16);
    this.stage.lifeUniforms.uFishCount.value = this.fish.length;
    this.writeFish();
  }

  // ---- swimming ------------------------------------------------------------------------------------------------

  private swim(dt: number): void {
    this.clock += dt;
    this.waterAge += dt;
    if (this.waterAge > 6) this.refreshWater();
    for (const f of this.fish) {
      let tx: number;
      let tz: number;
      let speed = f.speed * (0.85 + 0.25 * Math.sin(f.phase + this.clock * 0.7));
      if (f.leader >= 0) {
        // keep station in the school (only its lead finds the way, so the school never splits on a sandbar),
        // weaving a little about its place
        const l = this.fish[f.leader];
        const c = Math.cos(l.heading);
        const s = Math.sin(l.heading);
        const wob = Math.sin(this.clock * 0.9 + f.phase) * 0.35;
        const ox = f.ox + Math.sin(this.clock * 0.6 + f.phase * 2) * 0.3;
        const oz = f.oz + wob;
        tx = l.x + c * ox - s * oz;
        tz = l.z + s * ox + c * oz;
        const k = Math.min(1, dt * 2.5);
        const mx = (tx - f.x) * k;
        const mz = (tz - f.z) * k;
        f.x += mx;
        f.z += mz;
        // face the way it's going (the leader's way when it's barely moving)
        const want = Math.hypot(mx, mz) > 0.002 ? Math.atan2(mz, mx) : l.heading;
        let turn = want - f.heading;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        f.heading += Math.max(-3 * dt, Math.min(3 * dt, turn));
        continue;
      } else {
        f.wander -= dt;
        if (f.wander <= 0 || Math.hypot(f.tx - f.x, f.tz - f.z) < 2.5) {
          const seen = f.home && this.centre.length ? this.centre : this.water.filter((g) => g.seen && Math.hypot(g.x - f.x, g.z - f.z) < 30);
          const from = seen.length ? seen : this.water;
          if (from.length) {
            const g = from[Math.floor(Math.random() * from.length)];
            f.tx = g.x;
            f.tz = g.z;
          }
          f.wander = 8 + Math.random() * 10;
        }
        tx = f.tx;
        tz = f.tz;
      }
      let want = Math.atan2(tz - f.z, tx - f.x);
      // look ahead: turn away from the shallows, rocks and the edge
      const clear = f.home ? HOME_CLEAR : SWIM_CLEAR;
      const ahead = (f.home ? 1.6 : 2.2) + f.len * 1.5;
      const ax = f.x + Math.cos(f.heading) * ahead;
      const az = f.z + Math.sin(f.heading) * ahead;
      const room = this.room(ax, az, clear);
      if (room < (f.home ? 1 : 1.5)) {
        const e = 0.6;
        const gx = this.room(ax + e, az, clear) - this.room(ax - e, az, clear);
        const gz = this.room(ax, az + e, clear) - this.room(ax, az - e, clear);
        if (gx || gz) want = Math.atan2(gz, gx);
        speed *= 0.8;
      }
      // caught in the shallows (a school squeezing through, a corner): out toward open water first
      const here = this.room(f.x, f.z, clear);
      if (here < 0) {
        const e = 0.6;
        const gx = this.room(f.x + e, f.z, clear) - this.room(f.x - e, f.z, clear);
        const gz = this.room(f.x, f.z + e, clear) - this.room(f.x, f.z - e, clear);
        if (gx || gz) want = Math.atan2(gz, gx);
      }
      let turn = want - f.heading;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      const rate = f.ray ? 0.45 : f.len > 1.5 ? 0.8 : 1.5;
      f.heading += Math.max(-rate * dt, Math.min(rate * dt, turn));
      const nx = f.x + Math.cos(f.heading) * speed * dt;
      const nz = f.z + Math.sin(f.heading) * speed * dt;
      // never deeper into the shallows: hold position and keep turning
      const there = this.room(nx, nz, clear);
      if (there > -1 || there >= here - 0.01) {
        f.x = nx;
        f.z = nz;
        f.stuck = 0;
      } else if ((f.stuck += dt) > 4 && f.leader < 0) {
        f.wander = 0;
        f.stuck = 0;
      }
    }
    this.writeFish();
  }

  private writeFish(): void {
    const u = this.stage.lifeUniforms.uFish.value as THREE.Vector4[];
    this.fish.forEach((f, i) => u[i].set(f.x, f.z, f.heading, f.ray ? -f.len : f.len));
  }
}
