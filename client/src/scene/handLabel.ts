/**
 * What a card in a phone's hand is and costs, large enough to read there: its own title bar made taller, and its cost
 * across the top edge, at the right of the part of the card its neighbour leaves showing.
 */
import { symbolImages } from '../rebuilt/scryfall.js';
import { CANVAS_FONT, roundRect } from './textures';

export const LABEL_FONT = `'Alegreya Sans', ${CANVAS_FONT}`;

/** the card's width, and how much of it shows from its left edge (points) */
export interface HandLabel { w: number; strip: number }

const symbols = new Map<string, CanvasImageSource>();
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
export function fitName(g: CanvasRenderingContext2D, name: string, w: number, max: number, px: number): { lines: string[]; line: number } {
  for (;; px -= 0.5) {
    g.font = `800 ${px}px ${LABEL_FONT}`;
    const lines = nameLines(g, name, w, max);
    if (px <= 10 || lines.every((t) => g.measureText(t).width <= w + 1)) return { lines, line: px + 0.5 };
  }
}

/** What a card is known by: its name before the comma, or the front of a two-part card. */
export const shortName = (name: string): string => name.split(' // ')[0].split(',')[0];

/** the printed card's own title face (theme.css), or the game's */
const NAME_FONT = `'Beleren', 'Alegreya', ${CANVAS_FONT}`;
export const nameFontReady = (): Promise<unknown> => document.fonts?.load(`700 16px 'Beleren'`) ?? Promise.resolve();

/** the label's sheet, in shares of the card's width: how far it stands over the card's top edge, and its whole height */
export const LABEL_OVER = 0.3, LABEL_TALL = 0.56;
/** a mana symbol at its largest, and the space between two (points) */
const PIP = 16.5, GAP = 1;
/** the title bar of each colour's frame, with the ink on it */
const BAR: Record<string, string> = { W: '#f4efdf', U: '#cfe1ee', B: '#cdc7c6', R: '#f1cdb9', G: '#cfe0cd', gold: '#ecdca6', land: '#ddd3c4', none: '#d9dee2' };
const INK = '#15120e';

export function drawHandLabel(canvas: HTMLCanvasElement, l: HandLabel, card: { name: string; cost: string; colors: string; land: boolean }): void {
  const k = Math.min(3, window.devicePixelRatio || 1), w = l.w, over = w * LABEL_OVER;
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(w * LABEL_TALL * k);
  const g = canvas.getContext('2d')!;
  g.setTransform(k, 0, 0, k, 0, 0);

  // the card's title bar, where it's printed and as it's printed, only taller
  const bx = w * 0.05, by = over + w * 0.05, bw = w * 0.9, bh = 16.5;
  g.fillStyle = BAR[card.land ? 'land' : card.colors.length > 1 ? 'gold' : card.colors || 'none'] ?? BAR.none;
  roundRect(g, bx, by, bw, bh, 3.5);
  g.fill();
  g.lineWidth = 0.8;
  g.strokeStyle = 'rgba(20, 16, 12, 0.75)';
  g.stroke();
  g.save();
  g.beginPath();
  g.rect(bx, by, Math.min(bw, l.strip - bx) - 1, bh);
  g.clip();
  g.fillStyle = INK;
  g.textBaseline = 'middle';
  g.font = `700 11.75px ${NAME_FONT}`;
  g.fillText(shortName(card.name), bx + 3.5, by + bh / 2 + 0.6);
  g.restore();

  // the cost, large, across the card's top edge at the right of what shows of it: a long one in two rows, the upper
  // one clear of the card
  const pips = card.cost.split(' // ')[0].match(/\{[^}]+\}/g) ?? [];
  if (!pips.length) return;
  const right = Math.min(l.strip, w) - 2, room = right - 1;
  const fit = (n: number) => Math.min(PIP, (room + GAP) / n - GAP);
  const rows = fit(pips.length) < 12.5 ? 2 : 1, across = Math.ceil(pips.length / rows), size = fit(across);
  Object.assign(g, { shadowColor: 'rgba(0, 0, 0, 0.75)', shadowBlur: 2 * k, shadowOffsetY: k });
  pips.forEach((s, i) => {
    // (the last row is the full one)
    const lead = pips.length - across * (rows - 1), row = i < lead ? 0 : 1, at = i < lead ? lead - 1 - i : pips.length - 1 - i;
    const x = right - size - at * (size + GAP), y = over + w * 0.055 - size - (rows - 1 - row) * (size + GAP);
    const img = symbols.get(s);
    if (img) return g.drawImage(img, x, y, size, size);
    // (not loaded, or Scryfall out of reach: its letters on a plain disc)
    g.fillStyle = '#cfc8bc';
    g.beginPath();
    g.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.shadowColor = 'transparent';
    g.fillStyle = INK;
    g.font = `800 ${Math.round(size * (s.length > 3 ? 0.5 : 0.8))}px ${LABEL_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s.slice(1, -1), x + size / 2, y + size / 2 + 0.5);
    g.restore();
  });
}
