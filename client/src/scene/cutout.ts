/**
 * The picture of a card in layers, on a phone: iOS finds who or what it's a picture of (the app's Shell.m asks Vision),
 * and the ground behind them is filled in, so that the two can move apart (scene/livingCard.ts). Without that (an older
 * iPhone, or a picture with nobody in it) the picture stays in one piece.
 */
import * as THREE from 'three';
import type { CardState } from '../protocol';
import { cardArtUrl } from './textures';

export interface Layers {
  art: THREE.Texture;
  /** where the subject is (red), and the picture without it; null: in one piece */
  mask: THREE.Texture | null;
  ground: THREE.Texture | null;
  /** width for height */
  aspect: number;
  /** the subject's middle across the picture, 0 to 1 */
  middle: number;
  /** how far it may stand out of its frame (0: it fills the picture), and whether over the top (its head isn't cut off there) */
  out: number;
  top: boolean;
}

type Reply = { postMessage(m: string): Promise<string | null> };
const asks = (): Reply | undefined => (window as unknown as { webkit?: { messageHandlers?: { cutout?: Reply } } }).webkit?.messageHandlers?.cutout;

const keyOf = (c: CardState) => `${c.name}|${c.set}|${c.cn}|${c.state}|${c.imageKey}`;
const KEPT = 14;
const ready = new Map<string, Layers>();
const coming = new Map<string, Promise<Layers | null>>();

/** A card's layers if they're made. */
export const layersOf = (c: CardState): Layers | undefined => ready.get(keyOf(c));

/** Has them made, for a card that will soon be shown. */
export function prepareLayers(c: CardState): Promise<Layers | null> {
  const key = keyOf(c), have = ready.get(key);
  if (have) {
    // (the last used are the ones kept)
    ready.delete(key);
    ready.set(key, have);
    return Promise.resolve(have);
  }
  let p = coming.get(key);
  if (!p) {
    p = make(c).catch(() => null).then((l) => {
      coming.delete(key);
      if (l) ready.set(key, l);
      for (const [k, old] of ready) {
        if (ready.size <= KEPT) break;
        ready.delete(k);
        for (const t of [old.art, old.mask, old.ground]) t?.dispose();
      }
      return l;
    });
    coming.set(key, p);
  }
  return p;
}

const picture = async (url: string): Promise<HTMLImageElement> => {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
};

function sheet(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext('2d', { willReadFrequently: false })!];
}

function texture(img: TexImageSource & CanvasImageSource, color: boolean): THREE.Texture {
  const t = new THREE.Texture(img as HTMLImageElement);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

async function make(c: CardState): Promise<Layers | null> {
  const url = await cardArtUrl(c);
  if (!url) return null;
  const blob = await (await fetch(url)).blob();
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  const img = await picture(data);
  const w = img.naturalWidth, h = img.naturalHeight;
  const whole: Layers = { art: texture(img, true), mask: null, ground: null, aspect: w / h, middle: 0.5, out: 0, top: false };
  const found = await asks()?.postMessage(data.slice(data.indexOf(',') + 1)).catch(() => null);
  if (!found) return whole;
  const mask = await picture(`data:image/png;base64,${found}`);

  // what it covers, read small
  const [small, sg] = sheet(64, 48);
  sg.drawImage(mask, 0, 0, 64, 48);
  const px = sg.getImageData(0, 0, 64, 48).data;
  let sum = 0, across = 0, top = 0;
  for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) {
    const v = px[(y * 64 + x) * 4] / 255;
    sum += v;
    across += v * (x + 0.5);
    if (y === 0) top += v;
  }
  const share = sum / (64 * 48);
  if (share < 0.02 || share > 0.9) return whole;
  small.width = 0;

  // the ground: the picture with the subject (and a little round it) taken out, and the hole filled from its edges in,
  // each time from a smaller and so blurrier copy
  const gw = w / 2, gh = h / 2;
  const [hole, hg] = sheet(gw, gh);
  hg.drawImage(mask, 0, 0, gw, gh);
  const d = hg.getImageData(0, 0, hole.width, hole.height);
  for (let i = 0; i < d.data.length; i += 4) d.data[i + 3] = d.data[i];
  hg.putImageData(d, 0, 0);
  const [ground, g] = sheet(gw, gh);
  g.drawImage(img, 0, 0, gw, gh);
  g.globalCompositeOperation = 'destination-out';
  for (const [x, y] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, 4], [4, -4], [-4, -4]]) g.drawImage(hole, x, y);
  g.globalCompositeOperation = 'destination-over';
  let from: HTMLCanvasElement = ground;
  const steps: HTMLCanvasElement[] = [];
  for (let k = 2; k <= 128; k *= 2) {
    const [s, q] = sheet(gw / k, gh / k);
    q.drawImage(from, 0, 0, s.width, s.height);
    steps.push(s);
    from = s;
  }
  // (each is part see-through where it met the hole: laid under itself a few times it's solid)
  for (const s of steps) for (let n = 0; n < 4; n++) g.drawImage(s, 0, 0, gw, gh);
  g.fillStyle = '#15171d';
  g.fillRect(0, 0, gw, gh);

  return {
    ...whole, mask: texture(mask, false), ground: texture(ground, true), middle: across / sum / 64,
    out: 1 - Math.min(1, Math.max(0, (share - 0.5) / 0.2)), top: top / 64 < 0.03,
  };
}
