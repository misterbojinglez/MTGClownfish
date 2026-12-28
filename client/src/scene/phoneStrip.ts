/**
 * The bar of phases across a phone's table, as part of the scene: it lies on the table under everything that goes on
 * there, so attack and target lines, bolts, damage and cards on their way all pass over it. The page has the same bar,
 * unseen, for its touches and to lay out the words, which are painted here where the page put them.
 */
import * as THREE from 'three';
import { onTable, phone, unit } from './phone';
import type { Stage } from './stage';
import { loadSymbols, symbol } from './tile';

/** the heights its picture is made in, in points: no larger than it needs to be, as every change of it is sent to the GPU whole */
const HEIGHTS = [40, 100, 240];
const MAX_H = 240;

export class PhoneStrip {
  private readonly canvas = document.createElement('canvas');
  private readonly g = this.canvas.getContext('2d')!;
  private map: THREE.CanvasTexture | null = null;
  private readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private key = '';
  /** symbols asked for (one that can't be had isn't asked for again) */
  private readonly tried = new Set<string>();

  /** face: the page's bar, which this paints */
  constructor(private readonly stage: Stage, private readonly face: HTMLElement) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false }));
    // after the boards' glass, before anything see-through over the table
    this.mesh.renderOrder = -1.5;
    this.mesh.visible = false;
    stage.scene.add(this.mesh);
    // (words painted before their font was there)
    void document.fonts?.ready.then(() => this.repaint());
  }

  private repaint(): void {
    this.key = '';
    this.stage.wake(0.1);
  }

  hide(): void {
    this.mesh.visible = false;
  }

  /** Every frame: where the bar is; `says` changes when its words do. */
  frame(top: number, says: string): void {
    const h = Math.min(phone.bar, MAX_H), at = onTable(phone.w / 2, top + h / 2);
    this.mesh.visible = true;
    this.mesh.position.set(at.x, 0, at.z);
    this.mesh.scale.set(phone.w / unit(), 1, h / unit());
    const key = `${phone.w}|${h.toFixed(1)}|${window.devicePixelRatio}|${says}`;
    if (key === this.key) return;
    this.key = key;
    this.paint(h);
    this.stage.wake(0.1);
  }

  private paint(h: number): void {
    const { canvas, g } = this, k = Math.min(3, window.devicePixelRatio || 1);
    const full = HEIGHTS.find((x) => x >= h) ?? MAX_H;
    const cw = Math.round(phone.w * k), ch = Math.round(full * k);
    if (canvas.width !== cw || canvas.height !== ch || !this.map) {
      canvas.width = cw;
      canvas.height = ch;
      this.map?.dispose();
      this.map = new THREE.CanvasTexture(canvas);
      this.map.colorSpace = THREE.SRGBColorSpace;
      this.map.generateMipmaps = false;
      this.map.minFilter = THREE.LinearFilter;
      this.mesh.material.map = this.map;
      this.mesh.material.needsUpdate = true;
    }
    // the canvas is often taller than the bar: only the part it fills now is shown
    this.map.repeat.set(1, h / full);
    this.map.offset.set(0, 1 - h / full);
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = '#0d0f14';
    g.fillRect(0, 0, phone.w, full);
    const o = this.face.getBoundingClientRect(), missing: string[] = [];
    const walk = document.createTreeWalker(this.face, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n instanceof HTMLImageElement) {
        const r = n.getBoundingClientRect(), img = symbol(n.alt);
        if (img) g.drawImage(img, r.left - o.left, r.top - o.top, r.height, r.height);
        else if (!this.tried.has(n.alt)) missing.push(n.alt);
      } else if (n instanceof HTMLElement) {
        if (!n.classList.contains('on')) continue;
        const r = n.getBoundingClientRect();
        g.fillStyle = '#d9b45f';
        g.fillRect(r.left - o.left, r.bottom - o.top - 2, r.width, 2);
      } else if (n.parentElement) {
        const s = getComputedStyle(n.parentElement), text = n.nodeValue ?? '';
        g.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        if ('letterSpacing' in g) g.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing;
        g.fillStyle = s.color;
        const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = g.measureText('x');
        // a word at a time, so that lines break where the page's do
        for (const m of text.matchAll(/\S+/g)) {
          range.setStart(n, m.index);
          range.setEnd(n, m.index + m[0].length);
          // (one broken over two lines, as at a hyphen, in the pieces it was broken into)
          const pieces: { text: string; r: DOMRect }[] = [];
          if (range.getClientRects().length < 2) pieces.push({ text: m[0], r: range.getBoundingClientRect() });
          else {
            for (let i = 0; i < m[0].length; i++) {
              range.setStart(n, m.index + i);
              range.setEnd(n, m.index + i + 1);
              const r = range.getBoundingClientRect(), last = pieces[pieces.length - 1];
              if (last && Math.abs(last.r.top - r.top) < r.height / 2) last.text += m[0][i];
              else pieces.push({ text: m[0][i], r });
            }
          }
          for (const { text: part, r } of pieces) if (r.width) g.fillText(s.textTransform === 'uppercase' ? part.toUpperCase() : part, r.left - o.left, r.top - o.top + (r.height - up - down) / 2 + up);
        }
      }
    }
    g.fillStyle = 'rgba(217, 180, 95, 0.34)';
    g.fillRect(0, 0, phone.w, 1);
    g.fillRect(0, h - 1, phone.w, 1);
    this.map.needsUpdate = true;
    for (const s of missing) this.tried.add(s);
    if (missing.length) void loadSymbols(missing.join('')).then((some) => some && this.repaint(), () => {});
  }
}
