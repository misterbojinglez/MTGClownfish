import * as THREE from 'three';
import type { Stage } from './stage';

/**
 * Where the environments' life goes: open ground around the mats (never on them, where the cards lie), and of that
 * preferably where the camera can see it and the HUD doesn't cover it. The goat, the flower patches and lawns, the
 * rocks, seagrass beds and fish all choose their places from here.
 */

/** the ground anything is ever placed on: x, z bounds (beyond it the camera never looks) */
export const FIELD = { minX: -56, maxX: 56, minZ: -40, maxZ: 34 };

/** How far a point is outside every mat (negative inside one). Mats are world boxes (minX, minZ, maxX, maxZ). */
export function matClearance(mats: THREE.Vector4[], x: number, z: number): number {
  let d = Infinity;
  for (const m of mats) {
    const qx = Math.abs(x - (m.x + m.z) / 2) - (m.z - m.x) / 2;
    const qz = Math.abs(z - (m.y + m.w) / 2) - (m.w - m.y) / 2;
    d = Math.min(d, Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0));
  }
  return d;
}

/**
 * Where the cards on the table are (world x, z): piles and the odd card sit just outside the mats, so anything
 * that stands on the ground keeps clear of these too. The hand rides with the camera, far above, and is skipped.
 */
export function cardPoints(stage: Stage): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const v = new THREE.Vector3();
  stage.scene.traverse((o) => {
    if (o.userData.cardId === undefined || !o.visible) return;
    o.getWorldPosition(v);
    if (v.y < 4) out.push({ x: v.x, z: v.z });
  });
  return out;
}

/** a card's reach from its centre (half its diagonal), and a little room */
const CARD_REACH = 2.4;

/** How far a point is from every mat and every card on the table (negative: on one). */
export function groundClearance(mats: THREE.Vector4[], cards: { x: number; z: number }[], x: number, z: number): number {
  let d = mats.length ? matClearance(mats, x, z) : 20;
  for (const c of cards) d = Math.min(d, Math.hypot(x - c.x, z - c.z) - CARD_REACH);
  return d;
}

export interface Ground {
  x: number;
  z: number;
  /** distance from the nearest mat or card */
  clear: number;
  /** on screen, clear of the HUD, from the camera's current view */
  seen: boolean;
}

/** Whether world points are on screen from the camera's current view, clear of the top bar and the hand. */
export function onScreen(stage: Stage, pts: THREE.Vector3[]): boolean[] {
  return stage.projectFrom(stage.view, pts).map((n) => n.z < 1 && Math.abs(n.x) < 0.94 && n.y > -0.55 && n.y < 0.8);
}

/** Open ground on a grid (step units) at least minClear from every mat and card (and at most maxClear from a mat). */
export function openGround(stage: Stage, mats: THREE.Vector4[], minClear: number, maxClear = Infinity, step = 1.5): Ground[] {
  const out: Ground[] = [];
  const cards = cardPoints(stage);
  for (let x = FIELD.minX; x <= FIELD.maxX; x += step) {
    for (let z = FIELD.minZ; z <= FIELD.maxZ; z += step) {
      const fromMat = mats.length ? matClearance(mats, x, z) : 20;
      if (fromMat < minClear || fromMat > maxClear) continue;
      const clear = groundClearance(mats, cards, x, z);
      if (clear >= minClear) out.push({ x, z, clear, seen: false });
    }
  }
  const seen = onScreen(stage, out.map((g) => new THREE.Vector3(g.x, 0, g.z)));
  out.forEach((g, i) => (g.seen = seen[i]));
  return out;
}

/** Up to n places from the ground, at least minSep apart, seen ones first (in random order). */
export function scatter(ground: Ground[], n: number, minSep: number, avoid: { x: number; z: number }[] = []): Ground[] {
  const shuffled = ground.slice().sort(() => Math.random() - 0.5);
  const order = [...shuffled.filter((g) => g.seen), ...shuffled.filter((g) => !g.seen)];
  const picked: Ground[] = [];
  const taken = [...avoid];
  for (const g of order) {
    if (picked.length >= n) break;
    if (taken.some((p) => Math.hypot(p.x - g.x, p.z - g.z) < minSep)) continue;
    picked.push(g);
    taken.push(g);
  }
  return picked;
}

/** A seeded random stream (mulberry32), so a layout's rocks keep their shapes when rebuilt. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
