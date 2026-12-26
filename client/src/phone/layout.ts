import { isCreature, isLand, isToken, type Card } from './table';

/** Where a card lies on its board, in points. `n` is how many the pile holds (on its top card only). */
export interface Spot { x: number; y: number; w: number; h: number; z: number; n: number; under: number }
export interface BoardPlan { spots: Map<number, Spot>; zones: { x: number; y: number; h: number } }

const GAP = 6;
/** a tile's width for its height */
const SHAPE = 0.86;
/** the narrowest a tile gets before the row overlaps instead: still a fair target for a thumb */
const MIN_W = 50;
export const ZONES_W = 158;

/** Lands and tokens that look the same lie in one pile; anything picked out or fighting stands by itself. */
export function piles(cards: Card[], apart: (id: number) => boolean): Card[][] {
  const by = new Map<string, Card[]>();
  for (const c of cards) {
    const key = (isLand(c) || isToken(c)) && !apart(c.id) ? `${c.name}|${c.tapped}|${c.plus}` : `#${c.id}`;
    const pile = by.get(key);
    if (pile) pile.push(c);
    else by.set(key, [c]);
  }
  return [...by.values()];
}

function row(out: Map<number, Spot>, all: Card[][], x0: number, w: number, y: number, h: number, maxRows: number, maxH: number, left = false): void {
  if (!all.length) return;
  let best = { rows: 1, w: 0 };
  for (let rows = 1; rows <= maxRows; rows++) {
    const per = Math.ceil(all.length / rows);
    const byHeight = Math.min((h - (rows - 1) * GAP) / rows, maxH) * SHAPE;
    // (when even the narrowest tiles overlap, more rows are better: count how much of each shows)
    const fit = (w - (per - 1) * GAP) / per;
    const size = Math.min(byHeight, Math.max(fit, 0));
    // (another row has to be worth it: the whole board moves when one token stepping out of its pile adds a row)
    if (size > best.w * 1.15) best = { rows, w: size };
  }
  const { rows } = best;
  const per = Math.ceil(all.length / rows);
  const tileH0 = Math.min((h - (rows - 1) * GAP) / rows, maxH);
  const tw = Math.min(tileH0 * SHAPE, Math.max(best.w, MIN_W));
  const th = Math.min(tw / SHAPE, tileH0);
  const top = y + (h - rows * th - (rows - 1) * GAP) / 2;
  for (let r = 0; r < rows; r++) {
    const line = all.slice(r * per, (r + 1) * per);
    const step = line.length > 1 ? Math.min(tw + GAP, (w - tw) / (line.length - 1)) : 0;
    const start = left ? x0 : x0 + (w - step * (line.length - 1) - tw) / 2;
    line.forEach((pile, i) => {
      pile.forEach((c, k) => {
        const under = pile.length - 1 - k;
        const peek = Math.min(under, 2) * 3;
        out.set(c.id, { x: start + i * step - peek, y: top + r * (th + GAP) - peek, w: tw, h: th, z: 10 + i * 4 + Math.max(0, 3 - under), n: under === 0 ? pile.length : 0, under });
      });
    });
  }
}

/**
 * One player's board in a w × h space. Creatures lie along the edge the two boards share, lands along the outer one
 * with the graveyard and the rest beside them. `only` is a fight: just those creatures, as large as they fit.
 */
export function plan(cards: Card[], w: number, h: number, far: boolean, apart: (id: number) => boolean, only: Set<number> | null): BoardPlan {
  const spots = new Map<number, Spot>();
  if (only) {
    row(spots, cards.filter((c) => only.has(c.id)).map((c) => [c]), 0, w, 4, h - 8, 3, 128);
    return { spots, zones: { x: w - ZONES_W, y: 0, h: 0 } };
  }
  const creatures = cards.filter(isCreature), lands = cards.filter(isLand);
  const others = cards.filter((c) => !isCreature(c) && !isLand(c));
  const landH = Math.min(Math.max(h * 0.19, 40), 62);
  const otherH = others.length ? Math.min(Math.max(h * 0.19, 38), 66) : 0;
  const mid = otherH ? otherH + GAP : 0;
  const fightH = h - landH - GAP * 1.5 - mid;
  const landY = far ? 0 : h - landH;
  const otherY = far ? landH + GAP : h - landH - GAP - otherH;
  row(spots, piles(lands, apart), 4, w - ZONES_W - 14, landY, landH, 1, 62, true);
  row(spots, piles(others, apart), 0, w, otherY, otherH, 1, 66);
  row(spots, piles(creatures, apart), 0, w, far ? h - fightH : 8, fightH - 8, 3, 104);
  return { spots, zones: { x: w - ZONES_W, y: landY, h: landH } };
}
