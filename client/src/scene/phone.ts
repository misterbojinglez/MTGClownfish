/**
 * The game on a phone held upright: one opponent's board above yours, with the others a swipe away, permanents as art
 * tiles, and your hand along the bottom. It is the Classic board's glass (grid.ts) with panels laid out in screen
 * points and a camera to match (LEAN), so a point on the screen is a place on the table. layout.ts puts the cards in
 * them, ui/phoneUi.ts draws what's on the page, and game/phoneInput.ts reads the touches.
 */
import type { Panel, Rect } from './grid';

export const phone = {
  /** whether the page is laid out for a phone: decided as it loads */
  on: false,
  /** the screen in points, and what its cutout and home bar take */
  w: 420, h: 912, top: 0, bottom: 0,
  /** which opponent is on the upper board, by seat after yours (between two while it slides) */
  shown: 0,
  /** how much of the two boards' room yours has beyond its usual share */
  split: 0,
  /** the hand is open over the table */
  hand: false,
  /** the bar between the boards: its phases, and what's asked under them while something is */
  bar: 32,
  /** something's asked there: the stack stands aside, small, until it's answered */
  asks: false,
  /** the stack stands at the left while you're asked something, clear of what you're to pick, not in the middle */
  aside: false,
  /** the most commanders anyone has: how many each board has a place for */
  command: 1,
};

/** the table's width across the screen, in table units: a full-size tile comes to about what a desktop card does */
const ACROSS = 16;
/** the row of opponents along the top with the dots under it, and your own row (you, and the button) above your hand */
export const CHIPS_H = 48;
const DOTS_H = 16;
export const ACT_H = 52;
/** the phases alone, in the bar between the boards */
export const BAR_H = 32;
/** a tile's width for its height */
const SHAPE = 0.86;
const GAP = 6;
/** the narrowest a tile gets before the row overlaps instead: still a fair target for a thumb */
const MIN_W = 50;
/** the deck, graveyard and exile beside the lands, and the commander's card */
const ZONE_W = 36, ZONE_GAP = 5;
/** (two partners side by side) */
const commandWidth = (): number => (phone.command > 1 ? 66 : 42);
const zonesWidth = (): number => ZONE_W * 3 + ZONE_GAP * 2 + (phone.command ? commandWidth() + ZONE_GAP : 0);
/**
 * The camera looks straight down through a shifted lens, as buildings are photographed: the table keeps the screen's own
 * proportions, while what stands up from it leans up the screen by this much of its height, so embers still rise.
 */
export const LEAN = 0.5;
const TAN = Math.tan((17 * Math.PI) / 180);

export function wantsPhone(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.has('desktop')) return false;
  return q.has('phone') || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600);
}

/**
 * How tall the page really is. Opened from the Home Screen, iOS reports it short by the status bar, though the page
 * runs to the bottom of the screen; in Safari it's 100vh that's wrong, as tall as without the browser's bars.
 */
const reported = Object.getOwnPropertyDescriptor(window, 'innerHeight')?.get;
function trueHeight(): number {
  const inner = reported ? (reported.call(window) as number) : document.documentElement.clientHeight;
  const app = (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!app) return inner;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:0;height:100vh';
  document.body.append(probe);
  const full = probe.offsetHeight;
  probe.remove();
  // (never past the screen itself)
  return Math.max(inner, Math.min(full, Math.max(screen.height, inner)));
}

/** Reads the screen's size and its safe area. */
export function measurePhone(): void {
  phone.h = trueHeight();
  document.documentElement.style.setProperty('--screen', `${phone.h}px`);
  phone.w = window.innerWidth;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:var(--top,env(safe-area-inset-top,0px)) 0 var(--bottom,env(safe-area-inset-bottom,0px))';
  document.body.append(probe);
  const s = getComputedStyle(probe);
  phone.top = Math.max(parseFloat(s.paddingTop) || 0, 6);
  phone.bottom = Math.max(parseFloat(s.paddingBottom) || 0, 8);
  probe.remove();
}

/** Calls back when what the cutout and the home bar take changes: an app's page can be up before iOS has told it. */
export function watchCutout(changed: () => void): void {
  const probe = document.createElement('div');
  // (as tall as both together, and as wide as the one at the top, so that either changing changes its size)
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;width:env(safe-area-inset-top,0px);height:calc(env(safe-area-inset-top,0px) + env(safe-area-inset-bottom,0px))';
  document.body.append(probe);
  let last = `${phone.top} ${phone.bottom}`;
  new ResizeObserver(() => {
    measurePhone();
    const now = `${phone.top} ${phone.bottom}`;
    if (now !== last) changed();
    last = now;
  }).observe(probe);
}

export interface Areas {
  /** the upper board, the bar's top, the lower board */
  upTop: number; upH: number; strip: number; loTop: number; loH: number;
  /** the top of your own row, and of your hand peeking in under it */
  act: number; hand: number;
}
export function areas(): Areas {
  const upTop = phone.top + CHIPS_H + DOTS_H;
  const hand = phone.h - Math.max(100, phone.bottom + 80), act = hand - ACT_H - 6;
  const room = act - 8 - upTop - phone.bar;
  // the bar stands across the middle of the screen, unless that leaves your board too little
  const middle = 1 - (phone.h / 2 - phone.bar / 2 - upTop) / room;
  const loH = Math.round(room * (Math.max(middle, 0.455) + phone.split)), upH = room - loH;
  return { upTop, upH, strip: upTop + upH, loTop: upTop + upH + phone.bar, loH, act, hand };
}

/** points to a table unit */
export const unit = (): number => phone.w / ACROSS;
/** Where a point on the screen is on the table. */
export const onTable = (x: number, y: number): { x: number; z: number } => ({ x: (x - phone.w / 2) / unit(), z: (y - phone.h / 2) / unit() });
const rect = (x: number, y: number, w: number, h: number): Rect => ({ ...onTable(x, y), w: w / unit(), h: h / unit() });

/** The camera's distance that makes it so (its field of view is 34 degrees). */
export const phoneDistance = (): number => phone.h / unit() / 2 / TAN;

/** A card held up in front of the camera: its middle on the screen and its width in points, `depth` away. */
export function held(x: number, y: number, w: number, depth: number): { x: number; y: number; scale: number } {
  const per = (2 * TAN * depth) / phone.h;
  return { x: (x - phone.w / 2) * per, y: (phone.h / 2 - y) * per + LEAN * depth, scale: (w * per) / 2.5 };
}

/** A speed across the screen, in points a second, for something held `depth` in front of the camera. */
export function heldSpeed(vx: number, vy: number, depth: number): { x: number; y: number } {
  const per = (2 * TAN * depth) / phone.h;
  return { x: vx * per, y: -vy * per };
}

/** How many places from the one shown opponent `i` stands: three go round, so there's always one to either side. */
export function away(i: number, opponents: number, shown = phone.shown): number {
  const d = i - shown;
  return opponents < 3 ? d : ((((d + opponents / 2) % opponents) + opponents) % opponents) - opponents / 2;
}

/** the buttons in the top corners, beside the row of opponents */
export const CORNER_W = 44;
/** Where an opponent's place in the row along the top is: the one shown in the middle, the others narrow beside it. */
export function chipRect(i: number, opponents: number): { x: number; y: number; w: number; h: number; alpha: number } {
  const left = 8 + CORNER_W + 6, room = phone.w - left * 2, gap = 6, small = 50;
  const d = away(i, opponents), far = Math.min(Math.abs(d), 1);
  const wide = room - (opponents - 1) * (small + gap), w = wide + (small - wide) * far;
  let x: number;
  if (opponents < 3) x = left + (i ? room - w : 0);
  else {
    const mid = phone.w / 2, side = wide / 2 + gap + small / 2;
    x = mid + Math.sign(d) * (side * far + (Math.abs(d) - far) * 40) - w / 2;
  }
  return { x, y: phone.top, w, h: CHIPS_H, alpha: Math.max(0, 1 - Math.max(0, Math.abs(d) - 1) * 2) };
}

/** A board's piles beside its lands, in points on the screen: deck, graveyard, exile, commander. */
export function zoneSpots(far: boolean): { x: number; y: number; w: number; h: number }[] {
  const a = areas(), h = landHeight(far ? a.upH - 8 : a.loH - 8), y = far ? a.upTop : a.loTop + a.loH - h;
  const x0 = phone.w - 8 - zonesWidth(), at = (k: number) => ({ x: x0 + k * (ZONE_W + ZONE_GAP), y, w: k === 3 ? commandWidth() : ZONE_W, h });
  return [at(2), at(0), at(1), at(3)];
}

/** The framed part of a board, inside its lands: top and height on the screen. */
export function matSpan(far: boolean): { y: number; h: number } {
  const a = areas(), h = (far ? a.upH : a.loH) - 8, land = landHeight(h) + 8;
  return { y: far ? a.upTop + land : a.loTop + 8, h: h - land };
}

/** The panels for a table of `n`, in seat order, with opponent `shown` in view. */
export function phonePanels(n: number, shown = phone.shown): Panel[] {
  const a = areas();
  const panel = (x: number, y: number, h: number, far: boolean, chip: { x: number; y: number; w: number; h: number }): Panel => {
    const slots = zoneSpots(far).map((s, i) => rect(x + s.x, s.y, i === 3 && !phone.command ? 0 : s.w, s.h)) as Panel['slots'];
    const board = rect(x + 8, far ? y : y + 8, phone.w - 16, h - 8), mat = matSpan(far);
    // the colour runs on behind the row of opponents, or your hand, to the edge of the screen
    const bleed = far ? rect(x, -80, phone.w, a.strip + phone.bar / 2 + 80) : rect(x, a.strip + phone.bar / 2, phone.w, phone.h - a.strip + 80);
    return {
      rect: rect(x, y, phone.w, h), header: rect(x, y, phone.w, 0), creatures: board, lower: board,
      // (the piles are buttons on the page: cards going there shrink away into them)
      slots, pileScale: 0.03, band: board, phone: { bleed, mat: rect(x + 8, mat.y, phone.w - 16, mat.h), commandScale: Math.min(phone.command > 1 ? 32 : 42, zoneSpots(far)[3].h / 1.4) / unit() / 2.5 },
      // (an opponent's hand lies under their place in the row along the top, where their cards come from)
      hand: rect(chip.x, chip.y, chip.w, chip.h),
    };
  };
  return Array.from({ length: Math.max(1, n) }, (_, i) => (i === 0
    ? panel(0, a.loTop, a.loH, false, { x: 0, y: a.hand, w: phone.w, h: 40 })
    : panel(away(i - 1, n - 1, shown) * phone.w, a.upTop, a.upH, true, chipRect(i - 1, n - 1))));
}

// ---- tiles on a board ----

export type Kind = 'creatures' | 'lands' | 'other';
/** Cards alike in one pile (the last on top), and which row they belong in. */
export interface Pile { ids: number[]; kind: Kind }
/** Where a card's tile lies on its board, in points; `n` is how many its pile holds, on the top card only. */
export interface Spot { x: number; y: number; w: number; h: number; layer: number; n: number; pile: number }

const landHeight = (h: number): number => Math.min(Math.max(h * 0.2, 44), 60);

function row(out: Map<number, Spot>, all: Pile[], x0: number, w: number, y: number, h: number, maxRows: number, maxH: number, left = false): void {
  if (!all.length) return;
  let best = { rows: 1, w: 0 };
  for (let rows = 1; rows <= maxRows; rows++) {
    const per = Math.ceil(all.length / rows);
    const size = Math.min(Math.min((h - (rows - 1) * GAP) / rows, maxH) * SHAPE, Math.max((w - (per - 1) * GAP) / per, 0));
    // (another row has to be worth it: the whole board moves when one token stepping out of its pile adds one)
    if (size > best.w * 1.15) best = { rows, w: size };
  }
  const { rows } = best;
  const per = Math.ceil(all.length / rows);
  const tall = Math.min((h - (rows - 1) * GAP) / rows, maxH);
  const tw = Math.min(tall * SHAPE, Math.max(best.w, MIN_W)), th = tw / SHAPE;
  const top = y + (h - rows * th - (rows - 1) * GAP) / 2;
  for (let r = 0; r < rows; r++) {
    const line = all.slice(r * per, (r + 1) * per);
    const step = line.length > 1 ? Math.min(tw + GAP, (w - tw) / (line.length - 1)) : 0;
    const start = left ? x0 : x0 + (w - step * (line.length - 1) - tw) / 2;
    line.forEach(({ ids }, i) => ids.forEach((id, k) => {
      const under = ids.length - 1 - k, peek = Math.min(under, 2) * 3;
      out.set(id, { x: start + i * step - peek, y: top + r * (th + GAP) - peek, w: tw, h: th, layer: (step < tw ? i : 0) * 3 + Math.max(0, 2 - under), n: under === 0 ? ids.length : 0, pile: ids[0] });
    }));
  }
}

/**
 * One player's board in a w x h space. Creatures lie along the edge the two boards share, lands along the outer one
 * with the deck and the rest beside them.
 */
export function plan(piles: Pile[], w: number, h: number, far: boolean): Map<number, Spot> {
  const spots = new Map<number, Spot>();
  // (turned on its side the screen has no room for two boards: the page asks for it upright, and nothing shrinks away)
  h = Math.max(h, 180);
  w = Math.max(w, 300);
  const of = (k: Kind): Pile[] => piles.filter((p) => p.kind === k);
  const others = of('other');
  // the lands lie outside the mat, on the board's outer edge; the rest is on it
  const landH = landHeight(h), otherH = others.length ? Math.min(Math.max(h * 0.19, 40), 64) : 0;
  const pad = 9, matTop = far ? landH + 8 : 0, matH = h - landH - 8;
  const mid = otherH ? otherH + GAP : 0;
  row(spots, of('lands'), 0, w - zonesWidth() - 12, far ? 0 : h - landH, landH, 1, 60, true);
  // (their life stands in the mat's corner beside these)
  row(spots, others, far ? 62 : pad, w - (far ? 124 : pad * 2), far ? matTop + pad : matH - pad - otherH, otherH, 1, 64);
  row(spots, of('creatures'), pad, w - pad * 2, matTop + pad + (far ? mid : 0), matH - pad * 2 - mid, 3, 108);
  return spots;
}

// ---- your hand ----

/** strip: how much of the card shows past the next one, from its left edge */
export interface HandSpot { x: number; y: number; w: number; strip: number }
/**
 * Your hand's cards, by their middles: a row of tiles like the board's along the bottom; or larger, open over the table,
 * in as many rows as show each of them whole, with the one picked out as the full card.
 */
export function handSpots(n: number, picked: number): HandSpot[] {
  const a = areas(), room = phone.w - 16;
  if (!phone.hand) {
    // (they reach down to the home bar, no further)
    const top = a.hand + 8, h = phone.h - top - Math.max(phone.bottom - 20, 8), w = h * SHAPE;
    const step = n > 1 ? Math.min(w + GAP, (room - w) / (n - 1)) : 0;
    // (the last one shows whole, but its words are laid out like the others')
    const start = phone.w / 2 - (step * (n - 1)) / 2, strip = n > 1 ? Math.min(step, w) : w;
    return Array.from({ length: n }, (_, i) => ({ x: start + i * step, y: top + h / 2, w, strip }));
  }
  // the cards stand above the button, so it stays under your thumb
  const floor = phone.h - phone.bottom - 80;
  const rows = Math.max(1, Math.ceil(n / (n > 10 ? 5 : 4))), per = Math.ceil(n / rows);
  const w = Math.min(124, (room - (per - 1) * GAP) / per), h = w / SHAPE;
  return Array.from({ length: n }, (_, i) => {
    if (i === picked) {
      const cw = 248, at = phone.w / 2 + ((i % per) - (per - 1) / 2) * (w + GAP);
      return { x: Math.min(Math.max(at, cw / 2 + 8), phone.w - cw / 2 - 8), y: floor - (cw * 1.4) / 2, w: cw, strip: cw };
    }
    const row = Math.floor(i / per), many = row < rows - 1 ? per : n - per * (rows - 1);
    return { x: phone.w / 2 + ((i % per) - (many - 1) / 2) * (w + GAP), y: floor - h / 2 - (rows - 1 - row) * (h + GAP), w, strip: w };
  });
}

phone.on = wantsPhone();
if (phone.on) {
  // everything that asks the window its height (the camera, touches, menus) is told the true one
  if (reported) Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => phone.h });
  measurePhone();
  document.documentElement.classList.add('phone');
}
