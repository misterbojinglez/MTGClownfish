/**
 * A card in brief, for a phone: its name and cost, its art, and what it does in letters large enough to read, without
 * the frame and small print of the card itself. What's on the stack is shown so, a card picked out in your hand, and any
 * card you hold a finger on (ui/peek.ts).
 */
import * as THREE from 'three';
import type { CardState } from '../protocol';
import { prettyCounter } from './cardMesh';
import { cardArtUrl, cardFaceTexture, CANVAS_FONT, roundRect } from './textures';
import { ART, FRAMES, loadSymbols, symbol } from './tile';

const FONT = `'Alegreya Sans', ${CANVAS_FONT}`;
const INK = '#f6f2e8', QUIET = '#b9b3a4', GILT = '#e6c983';
const PAD = 12;

export interface Note { text: string; tone?: 'up' | 'down' }
export interface Brief {
  name: string;
  cost: string;
  colors: string;
  /** what it is ("Creature — Human Wizard"), or what kind of ability */
  type: string;
  /** an ability on the stack, not the card itself */
  ability: boolean;
  /** what it does, a paragraph each */
  text: string[];
  /** power and toughness, or loyalty */
  stats: string;
  notes: Note[];
  /** the card its picture is of (none: the card can't be seen) */
  card: CardState | null;
}

/** Rules text a paragraph at a time, without reminder text in brackets or the engine's own notes. */
function paragraphs(text: string): string[] {
  let kept = false; // (the cards the engine remembers for it, a line each with its number, under a heading)
  const all = text.replace(/\\n/g, '\n').split(/\r?\n/).map((l) => l.trim()).filter((l) => {
    if (/^(Remembered|Imprinted):?$/i.test(l)) return !(kept = true);
    if (kept && (!l || /\(\d+\)$/.test(l))) return false;
    kept = false;
    return l && !/^(Remembered|Imprinted|Chosen [a-z]+|Exiled):?/i.test(l);
  }).map((l) => l.replace(/\s*\(\d+\)/g, '').trim());
  // (a basic land says what it does only in brackets)
  const bare = all.map((l) => l.replace(/\s*\([^()]*\)/g, '').trim()).filter(Boolean);
  return bare.length ? bare : all.map((l) => l.replace(/^\(|\)$/g, ''));
}

export function cardBrief(c: CardState, notes: Note[] = []): Brief {
  const more: Note[] = [];
  const text = paragraphs(c.text ?? ''), said = text.join(' ').toLowerCase();
  if (c.zone === 'Battlefield') {
    // what it has now that its own text doesn't say
    for (const k of c.keywords ?? []) if (!said.includes(k.toLowerCase())) more.push({ text: k, tone: 'up' });
    for (const [k, n] of Object.entries(c.counters ?? {})) if (n > 0 && prettyCounter(k) !== 'Loyalty' && !(c.creature && /^[+−]\d/.test(prettyCounter(k)))) more.push({ text: `${n} × ${prettyCounter(k)}` });
    if (c.token) more.push({ text: 'Token' });
  }
  const stats = c.creature && c.power != null ? `${c.power}/${(c.toughness ?? 0) - (c.zone === 'Battlefield' ? c.damage ?? 0 : 0)}` : c.loyalty ?? '';
  return { name: c.name ?? '', cost: (c.manaCost ?? '').split(' // ')[0], colors: c.colors ?? '', type: c.typeLine ?? '', ability: false, text, stats, notes: [...notes, ...more], card: c };
}

export function abilityBrief(kind: string, name: string, text: string, source: CardState | null | undefined): Brief {
  const seen = !!source && source.visible !== false && (!source.faceDown || !!source.peek);
  return { name, cost: '', colors: seen ? source!.colors ?? '' : '', type: kind, ability: true, text: paragraphs(text || name), stats: '', notes: [], card: seen ? source! : null };
}

// ---- its picture ----

type Picture = { img: CanvasImageSource; x: number; y: number; w: number; h: number };
const pictures = new Map<string, Picture>();
const pictureKey = (c: CardState) => `${c.name}|${c.set}|${c.cn}|${c.state}|${c.imageKey}`;

/** those whose art itself is in, or can't be had */
const settled = new Set<string>();

/**
 * Its picture: at once what the board has (the art cut from the card's face), then the art alone, which is sharper.
 * `got` is told of each. The last forty are kept.
 */
async function loadPicture(c: CardState, got: () => void): Promise<void> {
  const key = pictureKey(c);
  if (settled.has(key)) return;
  const put = (p: Picture) => {
    pictures.delete(key);
    pictures.set(key, p);
    for (const k of pictures.keys()) {
      if (pictures.size <= 40) break;
      pictures.delete(k);
      settled.delete(k);
    }
    got();
  };
  const face = async () => {
    const img = (await cardFaceTexture(c)).image as CanvasImageSource & { width: number; height: number };
    if (!settled.has(key) && !pictures.has(key)) put({ img, x: img.width * (0.5 - ART.w / 2), y: img.height * (1 - ART.y - ART.h / 2), w: img.width * ART.w, h: img.height * ART.h });
  };
  const art = async () => {
    const url = await cardArtUrl(c);
    if (!url) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    settled.add(key);
    put({ img, x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight });
  };
  await Promise.all([face().catch(() => {}), art().catch(() => {})]);
}

/** Loads what a brief is drawn with (its picture, its symbols); `late` each time something comes in that wasn't there. */
export function loadBrief(b: Brief, late: () => void): void {
  void loadSymbols(b.cost + b.text.join(' ')).then((some) => some && late(), () => {});
  if (b.card) void loadPicture(b.card, late);
}

// ---- its words ----

interface Word { parts: string[]; w: number }
const font = (weight: number, px: number) => `${weight} ${px}px ${FONT}`;

/** Text as lines of words no wider than `w`; mana symbols are parts of words, as large as the letters. */
function flow(g: CanvasRenderingContext2D, text: string, w: number, px: number): Word[][] {
  const space = g.measureText(' ').width, lines: Word[][] = [[]];
  let x = 0;
  for (const t of text.split(/\s+/)) {
    const parts = t.split(/(\{[^}]+\})/).filter(Boolean);
    const word = { parts, w: parts.reduce((sum, p) => sum + (p[0] === '{' ? px * 1.02 : g.measureText(p).width), 0) };
    if (x && x + space + word.w > w) {
      lines.push([]);
      x = 0;
    }
    lines[lines.length - 1].push(word);
    x += (x ? space : 0) + word.w;
  }
  return lines;
}

function drawSymbol(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number): void {
  const img = symbol(s);
  if (img) return void g.drawImage(img, x, y - size / 2, size, size);
  const ink = g.fillStyle, was = g.font;
  g.fillStyle = '#cfc8bc';
  g.beginPath();
  g.arc(x + size / 2, y, size / 2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#15120e';
  g.font = font(800, size * (s.length > 3 ? 0.5 : 0.78));
  g.textAlign = 'center';
  g.fillText(s.slice(1, -1), x + size / 2, y + 0.5);
  g.textAlign = 'left';
  Object.assign(g, { fillStyle: ink, font: was });
}

function drawLine(g: CanvasRenderingContext2D, line: Word[], x: number, y: number, px: number): void {
  const space = g.measureText(' ').width;
  for (const word of line) {
    for (const p of word.parts) {
      if (p[0] === '{') {
        drawSymbol(g, p, x + px * 0.03, y - px * 0.03, px * 0.92);
        x += px * 1.02;
      } else {
        g.fillText(p, x, y);
        x += g.measureText(p).width;
      }
    }
    x += space;
  }
}

/** Whole words until `w` runs out, with an ellipsis. */
function clip(g: CanvasRenderingContext2D, text: string, w: number): string {
  if (g.measureText(text).width <= w) return text;
  while (text && g.measureText(`${text}…`).width > w) text = text.slice(0, -1);
  return `${text.trimEnd()}…`;
}

/** how large the words may be: a card in brief `w` points wide starts from this and goes down until it all fits */
const START = (w: number) => Math.min(17, Math.max(12, w * 0.066));
const LEAST = 10;

/**
 * Draws it `w` points wide, and `h` tall: to fill that with its art taking what the words leave (a card on the stack), or,
 * with `h` the most it may be (`grow`), only as tall as it needs. Returns how tall it came out.
 */
export function drawBrief(canvas: HTMLCanvasElement, b: Brief, w: number, h: number, grow = false): number {
  const g = canvas.getContext('2d')!, k = Math.min(3, window.devicePixelRatio || 1), room = w - PAD * 2;
  // the name, in as many as two lines, the cost at the right of the first
  const pips = b.cost.match(/\{[^}]+\}/g) ?? [], pip = Math.min(17, w * 0.075);
  const costW = pips.length ? pips.length * (pip + 1) + 6 : 0, under = costW > room * 0.5;
  let title = Math.min(20, w * 0.083), names: string[] = [];
  for (; ; title -= 0.5) {
    g.font = font(800, title);
    names = flow(g, b.name.split(' // ')[0], room - (under ? 0 : costW), title).map((l) => l.map((x) => x.parts.join('')).join(' '));
    if (names.length <= 2 || title <= 11) break;
  }
  names = names.slice(0, 2);
  const head = 8 + names.length * title * 1.08 + (under ? pip + 4 : 0) + 7;
  // the words, as large as leaves the art its least
  const kindH = 24, leastArt = w * (grow ? 0.34 : 0.24);
  g.font = font(700, 12.5);
  const chips: { note: Note; x: number; y: number; w: number }[] = [];
  let cx = 0, cy = 0;
  for (const note of b.notes) {
    const cw = Math.min(room, g.measureText(note.text).width + 14);
    if (cx && cx + cw > room) {
      cx = 0;
      cy += 23;
    }
    chips.push({ note, x: cx, y: cy, w: cw });
    cx += cw + 5;
  }
  const chipH = chips.length ? cy + 20 + 9 : 0;
  let px = START(w), paras: Word[][][] = [], tall = 0;
  for (; ; px -= 0.5) {
    g.font = font(500, px);
    paras = b.text.map((t) => flow(g, t, room, px));
    tall = paras.reduce((sum, p) => sum + p.length * px * 1.2, 0) + Math.max(0, paras.length - 1) * px * 0.45;
    if (px <= LEAST || head + leastArt + kindH + tall + chipH + PAD <= h) break;
  }
  const needs = kindH + (tall ? tall + 2 : 0) + chipH + PAD - 2;
  const art = grow ? Math.max(Math.min(w * 0.5, h - head - needs), leastArt * 0.6) : Math.max(h - head - needs, leastArt);
  if (grow) h = Math.min(h, Math.round(head + art + needs));

  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  g.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  const edge = b.colors.length > 1 ? '#d9b45f' : FRAMES[b.colors] ?? '#9aa3b2';
  g.save();
  roundRect(g, 0, 0, w, h, w * 0.052);
  g.clip();
  g.fillStyle = '#10131a';
  g.fillRect(0, 0, w, h);
  // its picture, the middle of it, whole across
  const pic = b.card ? pictures.get(pictureKey(b.card)) : null;
  g.fillStyle = '#1b202b';
  g.fillRect(0, head, w, art);
  if (pic) {
    const s = Math.max(w / pic.w, art / pic.h), sw = w / s, sh = art / s;
    g.drawImage(pic.img, pic.x + (pic.w - sw) / 2, pic.y + (pic.h - sh) * 0.3, sw, sh, 0, head, w, art);
  }
  g.fillStyle = edge;
  g.globalAlpha = 0.55;
  g.fillRect(0, head - 1, w, 1);
  g.fillRect(0, head + art, w, 1);
  g.globalAlpha = 1;

  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.font = font(800, title);
  names.forEach((n, i) => g.fillText(clip(g, n, room - (under ? 0 : costW)), PAD, 8 + (i + 0.5) * title * 1.08 + 0.5));
  pips.forEach((s, i) => drawSymbol(g, s, under ? PAD + i * (pip + 1) : w - PAD - (pips.length - i) * (pip + 1) + 1, under ? head - 7 - pip / 2 : 8 + title * 0.54, pip));

  // what it is, and its size on the edge of the picture, as on the board
  let y = head + art + 1;
  const big = Math.min(17, w * 0.105), tallBox = big * 1.6;
  g.font = font(800, big);
  const box = b.stats ? Math.max(big * 2.4, g.measureText(b.stats).width + big) : 0;
  if (box) {
    roundRect(g, w - PAD - box, y - tallBox / 2, box, tallBox, big * 0.42);
    g.fillStyle = '#f0ece0';
    g.fill();
    g.fillStyle = '#17130d';
    g.textAlign = 'center';
    g.fillText(b.stats, w - PAD - box / 2, y + 1.5);
    g.textAlign = 'left';
  }
  let small = Math.min(13.5, w * 0.06);
  g.font = font(700, small);
  while (small > 10 && g.measureText(b.type).width > room - (box ? box + 6 : 0)) g.font = font(700, (small -= 0.5));
  g.fillStyle = b.ability ? '#c9a8ff' : GILT;
  g.fillText(clip(g, b.type, room - (box ? box + 6 : 0)), PAD, y + 13.5);
  y += kindH;

  g.font = font(500, px);
  g.fillStyle = INK;
  const lh = px * 1.2, end = h - PAD + 4 - chipH;
  let full = false;
  for (const p of paras) {
    for (let i = 0; i < p.length && !full; i++) {
      // (more than fits even at its smallest: held, it's shown whole)
      full = y + lh * 2 > end && !(p === paras[paras.length - 1] && i === p.length - 1);
      drawLine(g, full ? [...p[i], { parts: ['…'], w: 0 }] : p[i], PAD, y + lh / 2, px);
      y += lh;
    }
    y += px * 0.45;
  }
  if (chips.length) {
    const top = h - PAD - (cy + 20);
    g.font = font(700, 12.5);
    for (const c of chips) {
      roundRect(g, PAD + c.x, top + c.y, c.w, 20, 7);
      g.fillStyle = '#222836';
      g.fill();
      g.fillStyle = c.note.tone === 'up' ? '#7fe093' : c.note.tone === 'down' ? '#ff9a8c' : QUIET;
      g.fillText(clip(g, c.note.text, c.w - 12), PAD + c.x + 7, top + c.y + 10.5);
    }
  }
  g.restore();
  g.lineWidth = 2.5;
  g.strokeStyle = edge;
  roundRect(g, 1.25, 1.25, w - 2.5, h - 2.5, w * 0.047);
  g.stroke();
  return h;
}

/** A brief on a card in the scene: the texture for its face, drawn again as its picture comes in or its size changes. */
export class BriefFace {
  readonly map: THREE.CanvasTexture;
  private key = '';
  private gone = false;

  constructor(private readonly changed: () => void = () => {}) {
    this.map = new THREE.CanvasTexture(document.createElement('canvas'));
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.generateMipmaps = false;
    this.map.minFilter = THREE.LinearFilter;
  }

  /** `w`: how wide the card is on the screen, in points. */
  show(b: Brief, w: number): void {
    const { card, ...words } = b, key = `${Math.round(w)}|${card ? pictureKey(card) : ''}|${JSON.stringify(words)}`;
    if (key === this.key) return;
    this.key = key;
    const draw = () => {
      const c = this.map.image as HTMLCanvasElement, was = c.width;
      drawBrief(c, b, w, w * 1.4);
      if (c.width !== was) this.map.dispose();
      this.map.needsUpdate = true;
      this.changed();
    };
    draw();
    loadBrief(b, () => !this.gone && this.key === key && draw());
  }

  dispose(): void {
    this.gone = true;
    this.map.dispose();
    // (WebKit holds a canvas's pixels until it's collected, which can be much later)
    const c = this.map.image as HTMLCanvasElement;
    c.width = c.height = 0;
  }
}
