/**
 * What's written over a card's art where a phone shows it as a tile. On a board: its name, its colours round the edge, how
 * many are in its pile. In your hand: the same, with what it costs along the bottom.
 */
import { symbolImages } from '../rebuilt/scryfall.js';
import { CANVAS_FONT, roundRect } from './textures';
import { fontAt, titleFont } from './titleFont';

/** a tile's height in card units, for a card's width */
export const TILE_H = 2.5 / 0.86;
/** the part of a printed card its picture is cut from: its share of the width and height, and its middle (0 at the bottom) */
export const ART = { w: 0.536, h: 0.445, y: 0.667 };

const FONT = `'Alegreya Sans', ${CANVAS_FONT}`;

/** the colour round a card of one colour */
export const FRAMES: Record<string, string> = { W: '#ece3c4', U: '#4f94d8', B: '#8a7a94', R: '#d9583a', G: '#4fa864' };

const symbols = new Map<string, CanvasImageSource>();
/** A mana symbol ("{W}"), if it's loaded. */
export const symbol = (s: string): CanvasImageSource | undefined => symbols.get(s);
/** The cost's symbols, once they're loaded; whether any of them weren't yet. */
export async function loadSymbols(cost: string): Promise<boolean> {
  const missing = (cost.match(/\{[^}]+\}/g) ?? []).filter((s) => !symbols.has(s));
  if (!missing.length) return false;
  for (const [k, img] of await symbolImages(missing.join('')) as Map<string, CanvasImageSource>) symbols.set(k, img);
  return true;
}

/** A name as at most `max` lines no wider than `w`, broken between words (a word too long for it runs off the edge). */
function nameLines(g: CanvasRenderingContext2D, name: string, w: number, max: number): string[] {
  const lines: string[] = [];
  for (const word of name.split(' ')) {
    const last = lines[lines.length - 1];
    if (last != null && (g.measureText(`${last} ${word}`).width <= w || lines.length === max)) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** nameLines as large as `px`, or smaller (to 10) when a word of it wouldn't fit; the font is left set. */
export function fitName(g: CanvasRenderingContext2D, name: string, w: number, max: number, px: number, font = (at: number) => `800 ${at}px ${FONT}`, least = 10): { lines: string[]; line: number } {
  for (;; px -= 0.5) {
    g.font = font(px);
    const lines = nameLines(g, name, w, max);
    if (px <= least || lines.every((t) => g.measureText(t).width <= w + 1)) return { lines, line: px + 0.5 };
  }
}

/** What a card is known by: its name before the comma, or the front of a two-part card. */
export const shortName = (name: string): string => name.split(' // ')[0].split(',')[0];

/** How a card is shown as a tile (Placement.tile). */
export interface TileSize {
  w: number; n: number; strip?: number;
  /** an opponent's permanent */
  far?: boolean;
  /** on a board: the first card of its pile (flyers in a pile hover as one), and whether it's this one, at the bottom */
  pile?: number; bottom?: boolean;
}
/** strip, cost: in your hand, how much of the tile shows from its left edge (points), and what the card costs */
export interface TileText { w: number; n: number; name: string; colors: string; tapped: boolean; sick: boolean; strip?: number; cost?: string;
  /** a creature on a board: its name along its foot, as it was when it was held up (livingCard.ts), its P/T over it at the top */
  foot?: boolean;
}

/** a mana symbol at its largest, and the space between two (points) */
const PIP = 17, PIP_GAP = 1;

/** The cost along a tile's bottom edge, from the left, in what shows of it: a long one in two rows. */
function drawCost(g: CanvasRenderingContext2D, k: number, cost: string, w: number, h: number, strip: number): void {
  const pips = cost.split(' // ')[0].match(/\{[^}]+\}/g) ?? [];
  if (!pips.length) return;
  const x0 = 4, room = Math.min(strip, w - 3) - x0 - 1;
  const fit = (n: number) => Math.min(PIP, (room + PIP_GAP) / n - PIP_GAP);
  const rows = fit(pips.length) < 13 ? 2 : 1, across = Math.ceil(pips.length / rows), size = fit(across);
  const tall = rows * (size + PIP_GAP) + 4, fade = tall + 9;
  const band = g.createLinearGradient(0, h, 0, h - fade);
  band.addColorStop(0, 'rgba(6, 8, 12, 0.92)');
  band.addColorStop(tall / fade, 'rgba(6, 8, 12, 0.72)');
  band.addColorStop(1, 'rgba(6, 8, 12, 0)');
  g.fillStyle = band;
  g.fillRect(0, h - fade, w, fade);
  Object.assign(g, { shadowColor: 'rgba(0, 0, 0, 0.75)', shadowBlur: 2 * k, shadowOffsetY: k });
  pips.forEach((s, i) => {
    const row = Math.floor(i / across), x = x0 + (i % across) * (size + PIP_GAP), y = h - tall + row * (size + PIP_GAP) + 0.5;
    const img = symbols.get(s);
    if (img) return g.drawImage(img, x, y, size, size);
    // (not loaded, or Scryfall out of reach: its letters on a plain disc)
    g.fillStyle = '#cfc8bc';
    g.beginPath();
    g.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.shadowColor = 'transparent';
    g.fillStyle = '#15120e';
    g.font = `800 ${Math.round(size * (s.length > 3 ? 0.5 : 0.8))}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s.slice(1, -1), x + size / 2, y + size / 2 + 0.5);
    g.restore();
  });
  g.shadowColor = 'transparent';
}

/** Draws it, sized for how large the tile is on screen; whether the canvas changed size. */
export function drawTile(canvas: HTMLCanvasElement, t: TileText): boolean {
  const k = Math.min(3, window.devicePixelRatio || 1), w = Math.round(t.w), h = Math.round(t.w / 0.86);
  const resized = canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k);
  if (resized) {
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  g.save();
  roundRect(g, 0, 0, w, h, w * 0.084);
  g.clip();
  if (t.tapped || t.sick) {
    g.fillStyle = `rgba(5, 7, 11, ${t.tapped ? 0.5 : 0.22})`;
    g.fillRect(0, 0, w, h);
  }
  if (t.name && t.foot) {
    const f = titleFont(t.colors);
    const { lines, line } = fitName(g, shortName(t.name).replace(/^(The|A) /, ''), w - 8, 2, w >= 78 ? 15 : 12.5, (px) => fontAt(f, px * f.size), 7.5);
    const top = h - 4 - lines.length * line, fade = h - top + 10;
    const band = g.createLinearGradient(0, h, 0, h - fade);
    band.addColorStop(0, 'rgba(6, 8, 12, 0.8)');
    band.addColorStop(0.6, 'rgba(6, 8, 12, 0.45)');
    band.addColorStop(1, 'rgba(6, 8, 12, 0)');
    g.fillStyle = band;
    g.fillRect(0, h - fade, w, fade);
    Object.assign(g, { textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 3.4, strokeStyle: 'rgba(8, 9, 13, 0.94)' });
    lines.forEach((s, i) => {
      const y = top + (i + 0.5) * line, fill = g.createLinearGradient(0, y - line * 0.4, 0, y + line * 0.4);
      fill.addColorStop(0, '#ffffff');
      fill.addColorStop(1, '#f0d9a2');
      g.strokeText(s, w / 2, y);
      g.fillStyle = fill;
      g.fillText(s, w / 2, y);
      if (f.bold) {
        g.save();
        g.lineWidth = f.bold;
        g.strokeStyle = fill;
        g.strokeText(s, w / 2, y);
        g.restore();
      }
    });
    g.textAlign = 'left';
  } else if (t.name) {
    // two lines of it (smaller when a word wouldn't fit), or three in the narrow part that shows in a full hand
    const room = Math.min(w, t.strip ?? w) - 8;
    const name = shortName(t.name).replace(/^(The|A) /, ''), max = room < 52 ? 3 : 2;
    // in your hand every name is the same size, whatever its length: a word too wide for it is drawn narrower instead
    const held = t.strip != null, px = !held ? (w >= 78 && room > 60 ? 14 : 12) : room > 60 && w >= 78 ? 13 : 11;
    if (held) g.font = `800 ${px}px ${FONT}`;
    const { lines, line } = held ? { lines: nameLines(g, name, room, max), line: px + 0.5 } : fitName(g, name, room, max, px);
    const end = 2 + lines.length * line, fade = end + 9;
    const band = g.createLinearGradient(0, 0, 0, fade);
    band.addColorStop(0, 'rgba(6, 8, 12, 0.92)');
    band.addColorStop(end / fade, 'rgba(6, 8, 12, 0.8)');
    band.addColorStop(1, 'rgba(6, 8, 12, 0)');
    g.fillStyle = band;
    g.fillRect(0, 0, w, fade);
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    lines.forEach((s, i) => g.fillText(s, 5, 2.5 + (i + 0.5) * line, held ? Math.max(room + 1, g.measureText(s).width * 0.72) : undefined));
  }
  if (t.cost) drawCost(g, k, t.cost, w, h, t.strip ?? w);
  g.restore();
  g.lineWidth = 2;
  g.strokeStyle = t.colors.length > 1 ? '#d9b45f' : FRAMES[t.colors] ?? '#9aa3b2';
  roundRect(g, 1, 1, w - 2, h - 2, w * 0.075);
  g.stroke();
  if (t.n > 1) {
    const text = `×${t.n}`;
    g.font = `800 13px ${FONT}`;
    g.textBaseline = 'middle';
    const pw = g.measureText(text).width + 10;
    g.fillStyle = '#0b0e14';
    const y = t.foot ? 2 : h - 20;
    roundRect(g, 2, y, pw, 18, 7);
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = '#7a8498';
    g.stroke();
    g.fillStyle = '#fff';
    g.fillText(text, 7, y + 9.5);
  }
  return resized;
}
