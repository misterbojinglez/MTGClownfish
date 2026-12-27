/** What's written over a permanent's art on a phone's board: its name, its colours round the edge, how many are in its pile. */
import { fitName, shortName } from './handLabel';
import { CANVAS_FONT, roundRect } from './textures';

/** a tile's height in card units, for a card's width */
export const TILE_H = 2.5 / 0.86;
/** the part of a printed card its picture is cut from: its share of the width and height, and its middle (0 at the bottom) */
export const ART = { w: 0.536, h: 0.445, y: 0.667 };

const FONT = `'Alegreya Sans', ${CANVAS_FONT}`;

const FRAMES: Record<string, string> = { W: '#ece3c4', U: '#4f94d8', B: '#8a7a94', R: '#d9583a', G: '#4fa864' };

export interface TileText { w: number; n: number; name: string; colors: string; tapped: boolean; sick: boolean }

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
  if (t.name) {
    // two lines of it (smaller when a word wouldn't fit)
    const { lines, line } = fitName(g, shortName(t.name).replace(/^(The|A) /, ''), w - 8, 2, w >= 78 ? 14 : 12);
    const end = 2 + lines.length * line, fade = end + 9;
    const band = g.createLinearGradient(0, 0, 0, fade);
    band.addColorStop(0, 'rgba(6, 8, 12, 0.92)');
    band.addColorStop(end / fade, 'rgba(6, 8, 12, 0.8)');
    band.addColorStop(1, 'rgba(6, 8, 12, 0)');
    g.fillStyle = band;
    g.fillRect(0, 0, w, fade);
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    lines.forEach((s, i) => g.fillText(s, 5, 2.5 + (i + 0.5) * line));
  }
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
    roundRect(g, 2, h - 20, pw, 18, 7);
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = '#7a8498';
    g.stroke();
    g.fillStyle = '#fff';
    g.fillText(text, 7, h - 10.5);
  }
  return resized;
}
