/**
 * The Classic board's panels: where each player's rectangle lies on the table, and what goes where inside it. Every
 * panel faces you, two by two (you at the bottom right), instead of seats round a table: two players one above the
 * other, three with yours across the bottom. Those above the middle of the table have their rows the other way up, so
 * creatures face each other across it. All in world units (x right, z toward you), so a panel's rows, piles and
 * hand need no turning. layout.ts puts the cards in them; classicBoard.ts draws them.
 */

export interface Rect {
  x: number;
  z: number;
  w: number;
  h: number;
}

export interface Panel {
  rect: Rect;
  /** the strip along the top for the player's name, life and counts (the HUD's bar lies on it) */
  header: Rect;
  creatures: Rect;
  /** lands on the left of it, everything else on the right: the split moves with what's there (lowerSplit) */
  lower: Rect;
  /** deck, graveyard, exile, commander; one of no width isn't drawn (your commander has its slot by your hand) */
  slots: [Rect, Rect, Rect, Rect];
  /** how large a card lies in a slot */
  pileScale: number;
  /** where an opponent's hand is fanned, face down */
  hand: Rect;
  /** where the cards you may play from exile are laid out */
  band: Rect;
  /** laid out for a phone (phone.ts): tiles in rows of their own, no names on the glass */
  phone?: { bleed: Rect; mat: Rect; commandScale: number };
}

/** The slots' captions take this much off their tops; the pile lies below. */
export const SLOT_CAPTION = 0.68;
/** The space between lands and the rest. */
export const SPLIT_GAP = 0.7;

/** what's left under the header of a panel the other way up, before its hand and piles */
const STRIP_TOP = 0.3;
const GAP = 0.9;
const PAD = 0.8;
const HEADER = 2.5;
const CREATURES = 8.1;
const LOWER = 6.9;
/** two by two: a strip along the bottom of each panel for its hand and piles */
const QUAD = { w: 50, d: 22.5, strip: 3.55 };
/** one above the other: the hand and piles stand in a column at the right, so the rows (and the cards) are larger */
const DUEL = { w: 85, d: 19.4, column: 13 };

/** Whether a panel is the other way up: its creatures along its bottom edge, the rest above them. */
export function upended(panel: Panel): boolean {
  return panel.creatures.z > panel.lower.z;
}

/**
 * The header and the two rows of a panel, their right ends `right` in from its edge. For one above the middle of the
 * table (`far`) the creatures come last, and `above` is left over the rows for its hand and piles.
 */
function rows(rect: Rect, right: number, far: boolean, above = 0): Pick<Panel, 'rect' | 'header' | 'creatures' | 'lower'> {
  const x = rect.x + PAD, w = rect.w - PAD - right;
  const header = { x: rect.x, z: rect.z, w: rect.w, h: HEADER };
  if (far) {
    const lower = { x, z: rect.z + HEADER + (above ? STRIP_TOP + above + 0.55 : 0.35), w, h: LOWER };
    // (the strip and the row's name under it take a little of the creatures' height)
    return { rect, header, lower, creatures: { x, z: lower.z + LOWER + 0.65, w, h: above ? CREATURES - 0.35 : CREATURES } };
  }
  const creatures = { x, z: rect.z + HEADER + 0.35, w, h: CREATURES };
  return { rect, header, creatures, lower: { x, z: creatures.z + CREATURES + 0.7, w, h: LOWER } };
}

function quadPanel(rect: Rect, local: boolean, far = false): Panel {
  const base = rows(rect, PAD, far, QUAD.strip);
  const z = far ? rect.z + HEADER + STRIP_TOP : base.lower.z + LOWER + 0.25;
  const pitch = 3.65, w = 3.4;
  // an opponent's piles are at the right, their hand at the left; yours at the left, clear of the buttons
  // (and in a full-width panel, of the aura rising from your commander at the corner)
  const x0 = local ? rect.x + PAD + (rect.w > QUAD.w ? 7 : 0) : rect.x + rect.w - PAD - pitch * 4 + (pitch - w);
  const slot = (i: number): Rect => ({ x: x0 + i * pitch, z, w, h: QUAD.strip });
  return {
    ...base,
    slots: [slot(0), slot(1), slot(2), local ? { ...slot(3), w: 0 } : slot(3)],
    pileScale: 0.78,
    hand: { x: rect.x + PAD + 0.4, z, w: 15, h: QUAD.strip },
    band: { x: x0 + pitch * 3 + 1, z, w: rect.w - pitch * 3 - PAD * 2 - 18, h: QUAD.strip },
  };
}

function duelPanel(rect: Rect, local: boolean): Panel {
  const base = rows(rect, PAD + DUEL.column + 0.7, !local);
  const x0 = rect.x + rect.w - PAD - DUEL.column;
  const z0 = Math.min(base.creatures.z, base.lower.z);
  // yours: three in a row, what's asked of you showing below; an opponent's: four in a square, their hand below
  const w = local ? DUEL.column / 3 - 0.25 : DUEL.column / 2 - 0.25;
  const h = local ? 4.9 : 5;
  const slot = (i: number): Rect => (local
    ? { x: x0 + (Math.min(i, 2) * DUEL.column) / 3, z: z0, w: i === 3 ? 0 : w, h }
    : { x: x0 + ((i % 2) * DUEL.column) / 2, z: z0 + Math.floor(i / 2) * (h + 0.3), w, h });
  return {
    ...base,
    slots: [slot(0), slot(1), slot(2), slot(3)],
    pileScale: 1.12,
    hand: { x: x0, z: z0 + (h + 0.3) * 2, w: DUEL.column, h: 4.4 },
    // (below the panel: the camera makes room for it)
    band: { x: rect.x + 14, z: rect.z + rect.h + 0.4, w: rect.w - 28, h: 5 },
  };
}

const at = (x: number, z: number, w: number, h: number): Rect => ({ x, z, w, h });

/** The panels for a table of `n`, in seat order: you, then clockwise. */
export function gridPanels(n: number): Panel[] {
  if (n <= 2) {
    const x = -DUEL.w / 2;
    return [duelPanel(at(x, GAP / 2, DUEL.w, DUEL.d), true), duelPanel(at(x, -GAP / 2 - DUEL.d, DUEL.w, DUEL.d), false)].slice(0, Math.max(1, n));
  }
  const left = -QUAD.w - GAP / 2, right = GAP / 2, top = -QUAD.d - GAP / 2, bottom = GAP / 2;
  const topLeft = quadPanel(at(left, top, QUAD.w, QUAD.d), false, true);
  const topRight = quadPanel(at(right, top, QUAD.w, QUAD.d), false, true);
  if (n === 3) return [quadPanel(at(left, bottom, QUAD.w * 2 + GAP, QUAD.d), true), topLeft, topRight];
  return [quadPanel(at(right, bottom, QUAD.w, QUAD.d), true), quadPanel(at(left, bottom, QUAD.w, QUAD.d), false), topLeft, topRight];
}

/** Part of the way from one value to another of the same shape (numbers all the way down). */
function between<T>(a: T, b: T, t: number): T {
  if (typeof a === 'number') return (a + ((b as number) - a) * t) as T;
  if (Array.isArray(a)) return a.map((v, i) => between(v, (b as unknown[])[i], t)) as T;
  return Object.fromEntries(Object.entries(a as object).map(([k, v]) => [k, between(v, (b as Record<string, unknown>)[k], t)])) as T;
}

/** A panel on its way to being another, as a table of three or four closes up into a duel. */
export function panelBetween(a: Panel, b: Panel, t: number): Panel {
  return between(a, b, t);
}

/**
 * How the lower row divides between lands and the rest: as it's laid out, unless one side needs more room than it has
 * (natural widths, at full size) while the other has room to spare.
 */
export function lowerSplit(panel: Panel, local: boolean, lands: number, other: number): { lands: Rect; other: Rect } {
  const { lower } = panel;
  const room = lower.w - SPLIT_GAP;
  let share = local ? 0.54 : 0.64;
  if (lands > room * share || other > room * (1 - share)) {
    share = lands + other <= room ? (lands + (room - lands - other) / 2) / room : lands / (lands + other);
    share = Math.min(0.8, Math.max(0.24, share));
  }
  const w = room * share;
  return { lands: { ...lower, w }, other: { ...lower, x: lower.x + w + SPLIT_GAP, w: room - w } };
}

/** Where a slot's pile lies: its middle, below the caption. */
export function slotCentre(s: Rect, caption = SLOT_CAPTION): { x: number; z: number } {
  return { x: s.x + s.w / 2, z: s.z + caption + (s.h - caption) / 2 };
}
