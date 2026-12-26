import type { Hue } from '../scene/magic';
import { Effects } from './effects';
import { plan, type BoardPlan } from './layout';
import { cantPlay, info, isCreature, isInstant, isLand, label, make, manaFrom, newGame, PLAYERS, power, TARGETS, toughness, type Card, type Game } from './table';

/**
 * The phone layout's touch prototype (/phone/ on the dev server): sample boards to judge sizes and gestures by, before
 * any of it goes into the game. Ordinary page elements stand in for the 3D table, and nothing here is part of the app.
 *
 * Every press goes through one place (down/move/up below), which decides whether it's a tap, a hold, or a drag, and of
 * what. A tap acts on release, so holding a card to read it never plays it.
 */

const HOLD_MS = 330;
/** how far a finger may wander and still be a tap */
const SLOP = 10;
/** the lower board's share of the height, for the three places the divider rests */
const SPLITS = { theirs: 0.39, even: 0.53, mine: 0.64 };
const HAND_H = 118;
const CARD = 680 / 488;
/** the tethers' colours, as on the desktop table */
const TETHER = { attack: '#ff5a2a', block: '#7fc4ff', target: '#4ea8ff' };
const STACK_W = 176;
const FRAMES: Record<string, string> = { W: '#e6dcbc', U: '#4c93cf', B: '#6d6478', R: '#d0593f', G: '#57975a', L: '#8b7a62' };
const ICONS = {
  library: '<svg viewBox="0 0 20 20"><path d="M3 7l7-4 7 4-7 4zM3 10.500l7 4 7-4M3 14l7 4 7-4"/></svg>',
  grave: '<svg viewBox="0 0 20 20"><path d="M4 17V9a6 6 0 0112 0v8M2.500 17h15M10 7v6M8 9h4"/></svg>',
  exile: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><path d="M5.200 5.200l9.600 9.600"/></svg>',
};

const root = document.getElementById('phone')!;
const el = (cls = '', html = '', tag = 'div'): HTMLElement => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const part = (id: string, parent: HTMLElement = root): HTMLElement => {
  const e = el();
  e.id = id;
  parent.append(e);
  return e;
};
const chips = part('chips'), upper = part('upper'), track = part('track', upper), divider = part('divider'), lower = part('lower');
const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
lines.id = 'lines';
root.append(lines);
const stackBox = part('stack');
const sparks = document.createElement('canvas');
sparks.id = 'sparks';
root.append(sparks);
const effects = new Effects(sparks);
const scrim = part('scrim'), you = part('you'), hand = part('hand'), act = part('act'), toastBox = part('toast'), over = part('over');
scrim.dataset.do = 'closeHand';
act.dataset.do = 'act';
divider.dataset.do = 'stops';

const boards = PLAYERS.map((p, i) => {
  const box = el('board');
  box.dataset.board = String(i);
  const wash = el('wash'), cards = el('cards'), zones = el('zones');
  cards.append(zones);
  box.append(wash, cards);
  (i ? track : lower).append(box);
  if (i) box.style.left = `${(i - 1) * 100}%`;
  return { box, wash, cards, zones, commander: p.commander };
});

let game: Game = newGame(false);
/** the opponent on the upper board */
let view = 2;
let split = SPLITS.even;
let handOpen = false;
let handSel: number | null = null;
/** the stack put aside, at the right edge: by a tap on it, or while a target is being picked */
let stackAside = false;
/** where the card just played is coming from: your hand, or the command zone */
let castFrom: { x: number; y: number; w: number } | null = null;
/** creatures being dragged to who they'll attack or block: where the finger is, and what it's over */
let aim: { ids: number[]; x: number; y: number; card: number | null; player: number | null } | null = null;
let size = { w: 0, h: 0, top: 0, bottom: 0 };
/** changes with every new game, so that what was still under way in the last one stops */
let epoch = 0;
const tiles = new Map<number, HTMLElement>();
const held = new Map<number, HTMLElement>();
const stops = new Map([['Upkeep', false], ['Draw', false], ['Main 1', true], ['Attack', true], ['Main 2', true], ['End step', false], ["Opponents' end step", true]]);

const card = (id: number): Card => game.cards.find((c) => c.id === id)!;
const at = (owner: number, zone: Card['zone']): Card[] => game.cards.filter((c) => c.owner === owner && c.zone === zone);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** a fight on the table: only its creatures are shown, and the upper board stays on the attacker */
const fighting = (): boolean => game.phase === 'block' && game.stack.length === 0 && game.aiming == null;

function toast(text: string, ms = 1700): void {
  toastBox.textContent = text;
  toastBox.classList.add('on');
  clearTimeout(Number(toastBox.dataset.t));
  toastBox.dataset.t = String(setTimeout(() => toastBox.classList.remove('on'), ms));
}

// ---- drawing ----

function measure(): void {
  root.classList.toggle('framed', innerWidth > 600);
  const css = getComputedStyle(chips);
  size = { w: root.clientWidth, h: root.clientHeight, top: parseFloat(css.top) || 0, bottom: 0 };
  // (the bottom inset, read through an element that has it as its height)
  const probe = el();
  probe.style.cssText = 'position:absolute;height:var(--bottom)';
  root.append(probe);
  size.bottom = probe.offsetHeight;
  probe.remove();
  size.top = Math.max(size.top, 6);
  chips.style.top = `${size.top}px`;
  effects.resize(size.w, size.h);
}

function areas(): { upTop: number; upH: number; div: number; loTop: number; loH: number; floor: number } {
  const upTop = size.top + 48, floor = size.h - Math.max(size.bottom, 8);
  const room = floor - HAND_H - upTop - 32;
  const loH = Math.round(room * split), upH = room - loH;
  return { upTop, upH, div: upTop + upH, loTop: upTop + upH + 32, loH, floor };
}

const legal = (c: Card): boolean => game.aiming != null && c.zone === 'field' && c.owner !== 0 && TARGETS[card(game.aiming).name](c);

function paintTile(c: Card): HTMLElement {
  let t = tiles.get(c.id);
  if (!t) {
    t = el('tile', '<div class="art"></div><div class="name"></div>');
    t.dataset.card = String(c.id);
    const i = info(c);
    (t.firstElementChild as HTMLElement).style.backgroundImage = `url(${i.art})`;
    t.children[1].textContent = label(c);
    t.style.setProperty('--frame', i.colors.length > 1 ? '#d9b45f' : FRAMES[i.colors] ?? '#9aa3b2');
    if (isCreature(c)) t.append(el('stat'));
    tiles.set(c.id, t);
    boards[c.owner].cards.append(t);
  }
  return t;
}

function mark(t: HTMLElement, cls: string, text: string, color = ''): void {
  let m = t.querySelector<HTMLElement>(`.${cls}`);
  if (!text) return void m?.remove();
  if (!m) t.append((m = el(cls)));
  if (m.textContent !== text) m.textContent = text;
  if (color) m.style.setProperty('--pair', color);
}

function drawBoard(p: number, h: number): BoardPlan {
  const b = boards[p];
  const field = at(p, 'field');
  let only: Set<number> | null = null;
  if (fighting()) only = new Set(p === 0 ? field.filter((c) => isCreature(c) && !c.tapped).map((c) => c.id) : p === game.turn ? game.attackers : []);
  if (only && p !== 0 && p !== game.turn) only = null;
  const apart = (id: number): boolean => game.picks.has(id) || game.attacks.has(id);
  const laid = plan(field, size.w - 16, h - 12, p !== 0, apart, only);
  const art = at(p, 'field').concat(at(p, 'command')).find((c) => c.name === b.commander);
  if (art && !b.wash.style.backgroundImage) b.wash.style.backgroundImage = `url(${info(art).art})`;
  for (const c of field) {
    const t = paintTile(c), s = laid.spots.get(c.id);
    t.classList.toggle('gone', !s);
    if (!s) continue;
    t.style.width = `${s.w}px`;
    t.style.height = `${s.h}px`;
    const up = game.picks.has(c.id) ? (p ? 6 : -6) : 0;
    t.style.transform = `translate(${s.x}px, ${s.y + up}px) rotate(${c.tapped ? 7 : 0}deg)`;
    t.style.zIndex = String(s.z);
    t.classList.toggle('tapped', c.tapped);
    t.classList.toggle('pick', game.picks.has(c.id));
    t.classList.toggle('target', legal(c) || (fighting() && p !== 0 && game.picks.size > 0));
    t.classList.toggle('ready', p === 0 && game.phase === 'attack' && isCreature(c) && !c.tapped && !apart(c.id));
    if (isCreature(c)) {
      const st = t.querySelector('.stat')!;
      st.textContent = `${power(c)}/${toughness(c)}`;
      st.classList.toggle('up', c.plus > 0);
    }
    mark(t, 'many', s.n > 1 ? `×${s.n}` : '');
    const foe = game.attacks.get(c.id);
    const pair = game.blocks.get(c.id) ?? ([...game.blocks.values()].includes(c.id) ? c.id : null);
    if (foe != null) mark(t, 'fight', PLAYERS[foe].name, '#d6452c');
    else if (pair != null) mark(t, 'fight', String(game.attackers.indexOf(pair) + 1), '#2f7fc4');
    else mark(t, 'fight', '');
  }
  const z = b.zones;
  z.style.cssText = `left:${laid.zones.x}px;top:${laid.zones.y}px;height:${laid.zones.h}px;opacity:${laid.zones.h ? 1 : 0};pointer-events:${laid.zones.h ? 'auto' : 'none'}`;
  const cmd = at(p, 'command')[0], grave = at(p, 'grave').length, exile = at(p, 'exile').length;
  z.innerHTML = `<div class="zone">${ICONS.library}${game.library[p]}</div>
    <div class="zone${grave ? '' : ' empty'}" data-do="zone" data-zone="grave" data-p="${p}">${ICONS.grave}${grave}</div>
    <div class="zone${exile ? '' : ' empty'}" data-do="zone" data-zone="exile" data-p="${p}">${ICONS.exile}${exile}</div>
    ${cmd ? `<div class="zone commander${p === 0 && !cantPlay(game, cmd) ? ' can' : ''}" data-card="${cmd.id}" style="background-image:url(${info(cmd).art})"></div>` : ''}`;
  const asked = p !== 0 && ((game.phase === 'attack' && game.picks.size > 0) || game.turn === p);
  b.box.classList.toggle('lit', asked || (p === 0 && game.turn === 0 && game.phase !== 'attack'));
  return laid;
}

function drawChips(): void {
  chips.replaceChildren(...[1, 2, 3].map((p) => {
    const attackers = [...game.attacks.values()].filter((x) => x === p).length;
    const targets = game.aiming != null ? at(p, 'field').filter(legal).length : 0;
    const c = el(`pchip${view === p ? ' on' : ''}${game.turn === p ? ' turn' : ''}${game.picks.size && game.phase === 'attack' ? ' lit' : ''}`,
      `<div class="face"></div><div class="who">${PLAYERS[p].name}</div><b>${game.life[p]}</b>`);
    c.dataset.do = 'chip';
    c.dataset.p = String(p);
    const face = game.cards.find((x) => x.name === PLAYERS[p].commander)!;
    (c.firstElementChild as HTMLElement).style.backgroundImage = `url(${info(face).art})`;
    if (attackers) c.append(el('count sword', String(attackers)));
    else if (targets) c.append(el('count', String(targets)));
    return c;
  }));
}

function button(): { text: string; cls: string } {
  if (handOpen && handSel != null) {
    const c = card(handSel), no = cantPlay(game, c);
    return no ? { text: no, cls: 'off' } : { text: `${isLand(c) ? 'Play' : 'Cast'} ${label(c)}`, cls: '' };
  }
  if (handOpen) return { text: 'Close hand', cls: 'quiet' };
  if (game.aiming != null) return { text: 'Cancel', cls: 'quiet' };
  if (game.stack.length) return { text: 'Resolve', cls: '' };
  if (game.phase === 'attack') {
    if (game.picks.size) return { text: `Attack ${PLAYERS[view].name} with ${game.picks.size}`, cls: 'red' };
    return game.attacks.size ? { text: `Attack with ${game.attacks.size}`, cls: 'red' } : { text: 'No attack', cls: 'quiet' };
  }
  if (game.phase === 'block') return game.blocks.size ? { text: `Block with ${game.blocks.size}`, cls: '' } : { text: 'No blocks', cls: 'quiet' };
  if (game.phase === 'theirs') return { text: `${PLAYERS[game.turn].name}'s turn`, cls: 'off' };
  return { text: game.phase === 'main1' ? 'Go to attack' : 'End turn', cls: '' };
}

function drawStrip(): void {
  const top = game.stack[game.stack.length - 1];
  if (top && game.aiming == null) {
    divider.innerHTML = `<div class="step"><div class="pic" style="background-image:url(${info(card(top.id)).art})"></div><span>${top.text}</span></div><div class="grip"></div>`;
    return;
  }
  const names = { main1: 'Main 1', attack: 'Attack', main2: 'Main 2', theirs: 'Main 1', block: 'Block' };
  let say = game.turn === 0 ? 'Your turn' : `${PLAYERS[game.turn].name}'s turn`;
  if (game.aiming != null) say = `choose a target for ${label(card(game.aiming))}`;
  else if (game.phase === 'attack') say = game.picks.size ? 'tap or drag to who to attack' : 'tap or drag your creatures';
  else if (game.phase === 'block') say = game.picks.size ? 'tap the attacker to block' : 'drag a creature to an attacker';
  divider.innerHTML = `<div class="step"><b>${game.aiming != null ? 'Target' : names[game.phase]}</b><span>${say}</span></div><div class="grip"></div>`;
}

/**
 * The stack stands in the middle of the screen, the next to resolve in front and the older ones fanned out behind it
 * to the left. It slides up or down to clear what it targets, and goes off to the edge while you pick a target.
 */
function drawStack(): void {
  const cameFrom = castFrom;
  castFrom = null;
  const a = areas(), aside = stackAside || game.aiming != null;
  const shown = [...game.stack].reverse();
  for (const e of [...stackBox.children] as HTMLElement[]) if (!shown.some((s) => String(s.id) === e.dataset.card)) e.remove();
  const h = STACK_W * CARD, cx = size.w / 2 + Math.min(shown.length - 1, 3) * 9;
  let mid = a.div + 16;
  const target = shown[0]?.target;
  if (target != null && (card(target).owner === 0 || card(target).owner === view)) {
    const c = card(target);
    const s = plan(at(c.owner, 'field'), size.w - 16, (c.owner ? a.upH : a.loH) - 12, c.owner !== 0, () => false, null).spots.get(c.id);
    if (s) {
      const y = (c.owner ? a.upTop : a.loTop) + 6 + s.y;
      if (Math.abs(8 + s.x + s.w / 2 - cx) < (STACK_W + s.w) / 2 + 40) {
        mid = c.owner ? Math.max(mid, Math.min(y + s.h + 26 + h / 2, a.floor - HAND_H - h / 2)) : Math.min(mid, Math.max(y - 26 - h / 2, a.upTop + h / 2));
      }
    }
  }
  shown.forEach((s, i) => {
    let e = stackBox.querySelector<HTMLElement>(`[data-card="${s.id}"]`);
    if (!e) {
      e = el('spell');
      e.dataset.card = String(s.id);
      e.dataset.do = 'stack';
      e.style.backgroundImage = `url(${info(card(s.id)).img})`;
      e.style.width = `${STACK_W}px`;
      e.style.height = `${h}px`;
      e.append(el('by', PLAYERS[card(s.id).owner].name));
      // it comes from its caster's side
      const o = cameFrom ?? { x: cx, y: card(s.id).owner ? a.upTop + 40 : a.floor - 60, w: 80 };
      e.style.transform = `translate(${o.x - STACK_W / 2}px, ${o.y - h + (o.w * CARD) / 2}px) scale(${o.w / STACK_W})`;
      stackBox.append(e);
      void e.offsetWidth;
      const made = e;
      effects.trail(() => (made.isConnected ? middle(made) : null), info(card(s.id)).colors, 0.4);
    }
    const d = Math.min(i, 5);
    e.style.zIndex = String(20 - i);
    e.style.transform = aside
      ? `translate(${size.w - STACK_W * 0.7 - d * 7}px, ${mid - h / 2}px) scale(0.34)`
      : `translate(${cx - STACK_W / 2 - d * 17}px, ${mid - h / 2 - d * 2}px) rotate(${-5 * d}deg)`;
    e.classList.toggle('next', i === 0);
  });
}

function drawHand(): void {
  const cards = at(0, 'hand'), n = cards.length, a = areas();
  for (const [id, h] of held) if (!cards.some((c) => c.id === id)) (h.remove(), held.delete(id));
  const w = handOpen ? 122 : 80;
  const left = 8, right = handOpen ? size.w - 8 : size.w - 184;
  const step = n > 1 ? Math.min(w + 6, (right - left - w) / (n - 1)) : 0;
  const start = left + (right - left - w - step * (n - 1)) / 2;
  cards.forEach((c, i) => {
    let h = held.get(c.id);
    if (!h) {
      h = el('held');
      h.dataset.hand = String(c.id);
      h.style.backgroundImage = `url(${info(c).img})`;
      held.set(c.id, h);
      hand.append(h);
    }
    if (h.classList.contains('drag')) return;
    const t = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
    const sel = handOpen && handSel === c.id;
    const cw = sel ? 244 : w, ch = cw * CARD;
    let x = start + i * step, y: number;
    if (sel) x = Math.min(Math.max(x + w / 2 - cw / 2, 8), size.w - cw - 8);
    // open, the cards stand above the button, so it stays under your thumb
    if (handOpen) y = a.floor - 72 - ch + (sel ? 0 : t * t * 10);
    else y = a.floor - 66 + t * t * 5;
    h.style.width = `${cw}px`;
    h.style.height = `${ch}px`;
    h.style.transform = `translate(${x}px, ${y}px) rotate(${sel ? 0 : t * (handOpen ? 5 : 4)}deg)`;
    h.style.zIndex = String(sel ? 50 : i);
    h.classList.toggle('sel', sel);
    h.classList.toggle('can', !cantPlay(game, c));
  });
  // what hangs below the home bar's line is cut off, so nothing to press lies on it
  hand.style.clipPath = handOpen ? 'none' : `inset(0 0 ${size.h - a.floor}px 0)`;
  scrim.classList.toggle('on', handOpen);
}

function render(): void {
  const a = areas();
  upper.style.cssText = `top:${a.upTop}px;height:${a.upH}px`;
  lower.style.cssText = `top:${a.loTop}px;height:${a.loH}px`;
  divider.style.top = `${a.div}px`;
  toastBox.style.top = `${a.div + 16}px`;
  you.style.top = `${a.floor - HAND_H + 3}px`;
  act.style.top = `${a.floor - 60}px`;
  for (const [id, t] of tiles) if (game.cards.find((c) => c.id === id)?.zone !== 'field') (t.remove(), tiles.delete(id));
  PLAYERS.forEach((_, p) => drawBoard(p, p ? a.upH : a.loH));
  drawChips();
  drawStrip();
  if (!game.stack.length) stackAside = false;
  drawStack();
  drawHand();
  you.className = game.turn === 0 ? 'turn' : '';
  you.innerHTML = `<div class="life">${game.life[0]}</div><div class="try" data-do="try">Try…</div>`;
  const b = button();
  act.textContent = b.text;
  act.className = b.cls;
  slide(0, true);
}

function slide(dx: number, ease: boolean): void {
  track.style.transition = ease ? 'transform var(--move)' : 'none';
  track.style.transform = `translateX(${-(view - 1) * size.w + dx}px)`;
}

// ---- tethers: who attacks whom, who blocks whom, and what the next spell is aimed at ----

interface Point { x: number; y: number }
const middle = (e: Element, ky = 0.5): Point => {
  const r = e.getBoundingClientRect(), o = root.getBoundingClientRect();
  return { x: r.left - o.left + r.width / 2, y: r.top - o.top + r.height * ky };
};
/** a card's place on the screen, or its player's name while their board isn't showing */
const cardPoint = (id: number): Point | null => {
  const c = card(id), t = tiles.get(id);
  if (!c || !t) return null;
  return c.owner !== 0 && c.owner !== view ? middle(chips.children[c.owner - 1], 0.95) : middle(t);
};

function tether(from: Point, to: Point, color: string): string {
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1;
  // bowed to one side, so two that share a line can be told apart, and stopping just short of the middle
  const bow = Math.min(len * 0.16, 34) * (dx < 0 ? -1 : 1);
  const mx = (from.x + to.x) / 2 - (dy / len) * bow, my = (from.y + to.y) / 2 + (dx / len) * bow;
  const ex = to.x - mx, ey = to.y - my, el_ = Math.hypot(ex, ey) || 1, ux = ex / el_, uy = ey / el_;
  const d = `M${from.x.toFixed(1)} ${from.y.toFixed(1)}Q${mx.toFixed(1)} ${my.toFixed(1)} ${(to.x - ux * 9).toFixed(1)} ${(to.y - uy * 9).toFixed(1)}`;
  const head = [[to.x + ux * 5, to.y + uy * 5], [to.x - ux * 11 - uy * 8, to.y - uy * 11 + ux * 8], [to.x - ux * 11 + uy * 8, to.y - uy * 11 - ux * 8]];
  return `<g stroke="${color}" fill="none" stroke-linecap="round"><path class="halo" d="${d}"/><path class="edge" d="${d}"/><path class="core" d="${d}"/><path class="run" d="${d}"/></g>`
    + `<circle cx="${from.x.toFixed(1)}" cy="${from.y.toFixed(1)}" r="4.5" fill="${color}" stroke="#05070a"/>`
    + `<path d="M${head.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}Z" fill="${color}" stroke="#05070a"/>`;
}

let drawn = '';
/** Followed every frame: the cards they join slide about under them. */
function drawTethers(): void {
  requestAnimationFrame(drawTethers);
  const out: string[] = [];
  const join = (a: Point | null, b: Point | null, color: string): void => void (a && b && out.push(tether(a, b, color)));
  const dragging = new Set(aim?.ids);
  for (const [id, p] of game.attacks) if (!dragging.has(id)) join(cardPoint(id), middle(chips.children[p - 1], 0.95), TETHER.attack);
  if (fighting()) for (const [b, a] of game.blocks) if (!dragging.has(b)) join(cardPoint(b), cardPoint(a), TETHER.block);
  const top = game.stack[game.stack.length - 1];
  const spell = top && stackBox.querySelector(`[data-card="${top.id}"]`);
  if (top?.target != null && spell && card(top.target)?.zone === 'field') join(middle(spell, card(top.target).owner ? 0.12 : 0.88), cardPoint(top.target), TETHER.target);
  if (aim) {
    const to = aim.card != null ? cardPoint(aim.card) : aim.player != null ? middle(chips.children[aim.player - 1], 0.95) : { x: aim.x, y: aim.y };
    for (const id of aim.ids) join(cardPoint(id), to, game.phase === 'attack' ? TETHER.attack : TETHER.block);
  }
  const html = out.join('');
  if (html !== drawn) lines.innerHTML = drawn = html;
}

/** What a dragged attacker or blocker is over: a player (their name or board), or the nearest attacker to the finger. */
function aimOver(x: number, y: number): void {
  if (!aim) return;
  aim.x = x;
  aim.y = y;
  aim.card = aim.player = null;
  if (game.phase === 'attack') {
    const r = root.getBoundingClientRect();
    const chip = document.elementFromPoint(x + r.left, y + r.top)?.closest<HTMLElement>('.pchip');
    aim.player = chip ? Number(chip.dataset.p) : y < areas().div ? view : null;
  } else if (y < areas().div) {
    let best = 70;
    for (const id of game.attackers) {
      const q = cardPoint(id), d = q ? Math.hypot(q.x - x, q.y - y) : 999;
      if (d < best) (best = d), (aim.card = id);
    }
  }
  for (const [id, t] of tiles) t.classList.toggle('over', id === aim.card);
  [...chips.children].forEach((c, i) => c.classList.toggle('over', i + 1 === aim!.player));
}

function dropAim(): void {
  const a = aim!;
  aim = null;
  for (const t of tiles.values()) t.classList.remove('over');
  for (const id of a.ids) {
    if (a.player != null) game.attacks.set(id, a.player);
    else if (a.card != null) game.blocks.set(id, a.card);
    // let go of over nothing: taken back
    else (game.attacks.delete(id), game.blocks.delete(id));
    game.picks.delete(id);
  }
  render();
}

// ---- what happens ----

function look(p: number): void {
  if (p < 1 || p > 3 || p === view) return render();
  view = p;
  render();
}

function float(p: number, amount: number): void {
  const f = el('float', `−${amount}`);
  const at_ = p ? chips.children[p - 1].getBoundingClientRect() : you.getBoundingClientRect();
  const r = root.getBoundingClientRect();
  f.style.left = `${at_.left - r.left + (p ? at_.width * 0.8 : 26)}px`;
  f.style.top = `${at_.top - r.top + (p ? 34 : -34)}px`;
  root.append(f);
  setTimeout(() => f.remove(), 1200);
}

/** Creatures connect with a player: the blow lands on their life. */
function struck(ids: number[], p: number): void {
  const amount = ids.reduce((sum, id) => sum + power(card(id)), 0);
  if (!amount) return;
  const at_ = p ? middle(chips.children[p - 1]) : middle(you.querySelector('.life')!);
  effects.hit(at_, amount, cardPoint(ids[0]), true);
}

function hurt(p: number, amount: number): void {
  if (!amount) return;
  game.life[p] -= amount;
  render();
  float(p, amount);
}

/** A small live copy of a board that isn't showing, on the side you'd swipe to for it (two take a side each). */
function picture(p: number, i: number, all: number[]): () => void {
  const a = areas(), w = 176, k = w / size.w;
  const box = el('pic-live shut');
  box.style.height = `${a.upH * k}px`;
  box.style.top = `${a.upTop + 4}px`;
  box.style.left = `${(all.length > 1 ? i === 0 : p < view) ? 8 : size.w - w - 8}px`;
  box.dataset.do = 'chip';
  box.dataset.p = String(p);
  const inner = el('inner'), copy = boards[p].box.cloneNode(true) as HTMLElement;
  inner.style.cssText = `width:${size.w}px;height:${a.upH}px;transform:scale(${k})`;
  copy.style.left = '0';
  inner.append(copy);
  box.append(inner, el('', PLAYERS[p].name, 'p'));
  root.append(box);
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('shut')));
  return () => {
    box.classList.add('shut');
    setTimeout(() => box.remove(), 280);
  };
}

/** the blocks are being fought out: the dead leave the fight only once it's over */
let busyFighting = false;
async function destroy(ids: number[], to: 'grave' | 'exile' = 'grave'): Promise<void> {
  if (!ids.length) return;
  const mine = epoch;
  game.attackers = game.attackers.filter((id) => !ids.includes(id) || busyFighting);
  if (!busyFighting) for (const [b, a] of [...game.blocks]) if (ids.includes(a) || ids.includes(b)) game.blocks.delete(b);
  const away = [...new Set(ids.map((id) => card(id).owner))].filter((p) => p !== 0 && p !== view).sort();
  const close = away.map(picture);
  if (away.length) await wait(480);
  if (mine !== epoch) return close.forEach((c) => c());
  const burnt = new Set<string>();
  ids.forEach((id, i) => {
    root.querySelectorAll<HTMLElement>(`[data-card="${id}"].tile`).forEach((t) => {
      t.style.animationDelay = `${Math.min(i * 22, 500)}ms`;
      t.classList.add('dying');
      // embers off each card in sight, the live pictures' too; a pile burns as one
      const box = t.getBoundingClientRect(), o = root.getBoundingClientRect(), x = box.left - o.left + box.width / 2;
      const key = `${Math.round(x / 12)}|${Math.round(box.top / 12)}`;
      if (x < 0 || x > size.w || burnt.has(key)) return;
      burnt.add(key);
      const p = middle(t);
      setTimeout(() => effects.death(p, box.width, to === 'exile'), Math.min(i * 22, 500) + 120);
    });
  });
  await wait(800 + Math.min(ids.length * 22, 500));
  if (mine === epoch) {
    for (const id of ids) {
      const c = card(id);
      c.zone = c.name === PLAYERS[c.owner].commander ? 'command' : to;
      c.tapped = false;
      c.plus = 0;
    }
    game.cards = game.cards.filter((c) => c.zone === 'field' || !c.name.endsWith(' Token'));
    render();
  }
  if (away.length) await wait(500);
  close.forEach((c) => c());
}

function play(id: number): void {
  const c = card(id);
  handOpen = false;
  handSel = null;
  const no = cantPlay(game, c);
  if (no) toast(no);
  else if (isLand(c)) {
    const h = held.get(id)!;
    const from = { ...middle(h), w: h.offsetWidth };
    c.zone = 'field';
    game.landed = true;
    render();
    void arrive(id, from, false);
    return;
  }
  else if (TARGETS[c.name]) {
    game.aiming = id;
    if (!at(view, 'field').some(legal)) view = [1, 2, 3].find((p) => at(p, 'field').some(legal)) ?? view;
  } else cast(id, null);
  render();
}

function cast(id: number, target: number | null): void {
  const c = card(id);
  const source = held.get(id) ?? boards[0].zones.querySelector<HTMLElement>('.commander');
  castFrom = source && { ...middle(source), w: source.offsetWidth };
  c.zone = 'stack';
  game.aiming = null;
  let due = info(c).mv;
  const pays = at(0, 'field').filter((l) => manaFrom(l) > 0).sort((a, b) => Number(isLand(b)) - Number(isLand(a)));
  // each mana goes from what made it into the spell; a source of any colour makes one the spell wants
  const wants = [...info(c).colors.replace('L', '')] as Hue[];
  const spell = (): Point | null => {
    const e = stackBox.querySelector(`[data-card="${id}"]`);
    return e && middle(e, 0.4);
  };
  let n = 0;
  for (const l of pays) {
    if (due <= 0) break;
    due -= manaFrom(l);
    const from = tiles.get(l.id), at_ = from && middle(from);
    const hue: Hue = l.name === 'Forest' ? 'G' : l.name === 'Plains' ? 'W' : isLand(l) ? wants[0] ?? 'C' : 'C';
    if (at_) for (let i = 0; i < manaFrom(l); i++) effects.pay(at_, spell, hue, 0.12 + n++ * 0.07);
    l.tapped = true;
  }
  stackAside = false;
  game.stack.push({ id, target, text: target != null ? `${label(c)} → ${label(card(target))}` : label(c) });
  render();
}

/** A card flies to its place on the board as a whole card, sheds its colours on the way, and lands as a tile. */
async function arrive(id: number, from: { x: number; y: number; w: number }, cast_: boolean): Promise<void> {
  const c = card(id), t = tiles.get(id);
  const seen = c.owner === 0 || c.owner === view;
  if (!t || !seen) return;
  t.style.visibility = 'hidden';
  // (its board may still be making room: aim for where it's going, not where it is)
  const a = areas();
  const s = plan(at(c.owner, 'field'), size.w - 16, (c.owner ? a.upH : a.loH) - 12, c.owner !== 0, () => false, null).spots.get(id);
  const to = s ? { x: 8 + s.x + s.w / 2, y: (c.owner ? a.upTop : a.loTop) + 6 + s.y + s.h / 2 } : middle(t);
  const w = s?.w ?? t.offsetWidth;
  const ghost = el('ghost');
  ghost.style.cssText = `width:${from.w}px;height:${from.w * CARD}px;background-image:url(${info(c).img})`;
  root.append(ghost);
  const h = from.w * CARD, put = (p: Point, k: number): string => `translate(${p.x - from.w / 2}px, ${p.y - h / 2}px) scale(${k})`;
  if (cast_) effects.trail(() => (ghost.isConnected ? middle(ghost) : null), info(c).colors, 0.42);
  const mid = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 24 };
  await ghost.animate([{ transform: put(from, 1) }, { transform: put(mid, (1 + w / from.w) / 2 + 0.12), offset: 0.45 }, { transform: put(to, w / from.w) }], { duration: 440, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)', fill: 'forwards' }).finished;
  ghost.remove();
  t.style.visibility = '';
  t.animate([{ scale: '1.16', filter: 'brightness(1.9)' }, { scale: '1', filter: 'brightness(1)' }], { duration: 260, easing: 'ease-out' });
  effects.land(to, w, info(c).colors, cast_, isCreature(c) ? power(c) : 0, c.name === PLAYERS[c.owner].commander);
}

let busy = false;
async function resolve(): Promise<void> {
  const top = game.stack[game.stack.length - 1];
  const c = card(top.id), colors = info(c).colors, mine = epoch;
  busy = true;
  stackAside = false;
  const hits = top.target != null && card(top.target)?.zone === 'field' ? top.target : null;
  // look at what it's about to happen to
  const owner = hits != null ? card(hits).owner : 0;
  if (owner && owner !== view) {
    view = owner;
    render();
    await wait(400);
  }
  const e = stackBox.querySelector<HTMLElement>(`[data-card="${top.id}"]`)!;
  const from = { ...middle(e), w: STACK_W };
  const permanent = !isInstant(c);
  if (hits != null) await effects.bolt(from, cardPoint(hits)!, colors);
  else if (!permanent) effects.burst(from, colors, c.name === 'Blasphemous Act' ? 1.8 : 1);
  if (mine !== epoch) return;
  game.stack.pop();
  c.zone = permanent ? 'field' : 'grave';
  render();
  if (permanent) await arrive(c.id, from, true);
  else if (c.name === 'Blasphemous Act') await destroy(game.cards.filter((x) => x.zone === 'field' && isCreature(x)).map((x) => x.id));
  else if (hits != null) await destroy([hits], c.name.startsWith('Swords') ? 'exile' : 'grave');
  if (mine !== epoch) return;
  busy = false;
  render();
}

function lunge(ids: number[], up: boolean): void {
  for (const id of ids) tiles.get(id)?.animate([{ translate: '0 0' }, { translate: `0 ${up ? -46 : 46}px`, offset: 0.4 }, { translate: '0 0' }], { duration: 420, easing: 'ease-in-out' });
}

async function attack(): Promise<void> {
  for (const id of game.picks) game.attacks.set(id, view);
  game.picks.clear();
  busy = true;
  const all = new Map(game.attacks);
  render();
  for (const p of [1, 2, 3]) {
    const ids = [...all].filter(([, foe]) => foe === p).map(([id]) => id);
    if (!ids.length) continue;
    look(p);
    await wait(380);
    lunge(ids, true);
    await wait(200);
    struck(ids, p);
    hurt(p, ids.reduce((sum, id) => sum + power(card(id)), 0));
    await wait(520);
  }
  for (const id of all.keys()) card(id).tapped = true;
  game.attacks.clear();
  game.phase = 'main2';
  busy = false;
  render();
}

async function block(): Promise<void> {
  busy = true;
  const dead: number[] = [];
  let through = 0;
  const open: number[] = [];
  for (const id of game.attackers) {
    const by = [...game.blocks].filter(([, a]) => a === id).map(([b]) => b);
    if (!by.length) {
      through += power(card(id));
      open.push(id);
      continue;
    }
    if (by.reduce((s, b) => s + power(card(b)), 0) >= toughness(card(id))) dead.push(id);
    let left = power(card(id));
    for (const b of by) if (left >= toughness(card(b))) ((left -= toughness(card(b))), dead.push(b));
  }
  lunge(game.attackers, false);
  await wait(200);
  struck(open, 0);
  for (const [b, a_] of game.blocks) {
    const p = cardPoint(b), q = cardPoint(a_);
    if (p && q) effects.hit({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, power(card(b)), null, false);
  }
  hurt(0, through);
  await wait(400);
  busyFighting = true;
  await destroy(dead);
  busyFighting = false;
  for (const id of game.attackers) if (card(id)) card(id).tapped = true;
  game.attackers = [];
  game.blocks.clear();
  game.picks.clear();
  game.phase = 'theirs';
  busy = false;
  render();
}

/** An attack on you, as large as this player can make it (six at most). */
function comeAt(p: number): boolean {
  const ids = at(p, 'field').filter((c) => isCreature(c) && !c.tapped).slice(0, 6).map((c) => c.id);
  if (!ids.length) return false;
  Object.assign(game, { turn: p, phase: 'block', attackers: ids, stack: [], aiming: null });
  game.picks.clear();
  game.attacks.clear();
  game.blocks.clear();
  handOpen = false;
  view = p;
  render();
  return true;
}

/** The others' turns: Geoff and Alex each add a creature, Biff attacks you, then it's your turn again. */
async function around(): Promise<void> {
  const mine = epoch;
  const adds: Record<number, string> = { 1: 'Drake Token', 3: 'Goblin Token' };
  for (const p of [1, 2, 3]) {
    Object.assign(game, { turn: p, phase: 'theirs' });
    at(p, 'field').forEach((c) => (c.tapped = false));
    look(p);
    await wait(800);
    if (mine !== epoch) return;
    if (adds[p]) {
      const token = make(adds[p], p, 'field');
      game.cards.push(token);
      render();
      const t = tiles.get(token.id);
      await wait(120);
      if (t) effects.land(middle(t), t.offsetWidth, info(token).colors, true);
      await wait(800);
    } else if (comeAt(p)) {
      while (game.phase === 'block' && mine === epoch) await wait(120);
      await wait(400);
    }
    if (mine !== epoch) return;
  }
  Object.assign(game, { turn: 0, phase: 'main1' });
  at(0, 'field').forEach((c) => (c.tapped = false));
  game.landed = false;
  game.library[0]--;
  game.cards.push(make(['Forest', 'Bear Cub', 'Swords to Plowshares', 'Runeclaw Bear'][game.library[0] % 4], 0, 'hand'));
  render();
  toast('Your turn');
}

function press(): void {
  if (busy) return;
  if (handOpen && handSel != null) return play(handSel);
  if (handOpen) handOpen = false;
  else if (game.aiming != null) game.aiming = null;
  else if (game.stack.length) return void resolve();
  else if (game.phase === 'main1') game.phase = 'attack';
  else if (game.phase === 'attack') {
    if (game.picks.size || game.attacks.size) return void attack();
    game.phase = 'main2';
  } else if (game.phase === 'main2') return void around();
  else if (game.phase === 'block') return void block();
  render();
}

function tapCard(id: number): void {
  const c = card(id);
  if (busy || !c) return;
  if (game.aiming != null) {
    if (legal(c)) cast(game.aiming, id);
    else toast(c.owner ? 'Not a legal target' : "Pick something of an opponent's");
    return;
  }
  if (c.zone === 'command') {
    if (c.owner !== 0) return;
    const no = cantPlay(game, c);
    return no ? toast(no) : cast(id, null);
  }
  if (game.phase === 'attack' && c.owner === 0 && isCreature(c)) {
    if (c.tapped) return toast('Already tapped');
    if (game.attacks.has(id)) game.attacks.delete(id);
    else if (!game.picks.delete(id)) game.picks.add(id);
    return render();
  }
  if (game.phase === 'attack' && c.owner !== 0) return aimAt(c.owner);
  if (game.phase === 'block' && c.owner === 0 && isCreature(c)) {
    if (game.blocks.has(id)) game.blocks.delete(id);
    else if (!game.picks.delete(id)) game.picks.add(id);
    return render();
  }
  if (game.phase === 'block' && game.attackers.includes(id) && game.picks.size) {
    for (const b of game.picks) game.blocks.set(b, id);
    game.picks.clear();
    return render();
  }
  if (c.owner === 0 && isLand(c)) {
    c.tapped = !c.tapped;
    render();
  }
}

/** Sends the creatures you've tapped at this player. */
function aimAt(p: number): void {
  if (!game.picks.size) return;
  for (const id of game.picks) game.attacks.set(id, p);
  game.picks.clear();
  render();
}

// ---- over the table ----

function read(id: number): void {
  const c = card(id);
  const same = game.cards.filter((x) => x.zone === 'field' && x.owner === c.owner && x.name === c.name);
  const note = c.zone === 'field' && same.length > 1 ? `${same.length} of these, ${same.filter((x) => !x.tapped).length} untapped` : c.plus ? `${c.plus} +1/+1 counters` : 'Tap to close';
  over.innerHTML = `<img class="read" src="${info(c).img}" alt="${c.name}"><div class="note">${note}</div>`;
  over.className = 'on';
}

function sheet(html: string): void {
  over.innerHTML = `<div class="sheet">${html}</div>`;
  over.className = 'on';
}

function showZone(p: number, zone: 'grave' | 'exile'): void {
  const cards = at(p, zone);
  const title = `${p ? `${PLAYERS[p].name}'s` : 'Your'} ${zone === 'grave' ? 'graveyard' : 'exile'}`;
  sheet(`<h2>${title}</h2>${cards.length ? `<div class="grid">${cards.map((c) => `<div data-card="${c.id}" data-in="sheet" style="background-image:url(${info(c).img})"></div>`).join('')}</div>` : '<p>Nothing here yet.</p>'}`);
}

const showStops = (): void => sheet(`<h2>Where the game stops for you</h2>${[...stops].map(([k, on]) => `<div class="line" data-do="stop" data-k="${k}">${k}<div class="sw${on ? ' on' : ''}"></div></div>`).join('')}`);
const showStack = (): void => sheet(`<h2>Waiting to resolve</h2>${[...game.stack].reverse().map((s, i) => `<div class="line" data-card="${s.id}" data-in="sheet">${s.text}<small>${i ? '' : 'next'}</small></div>`).join('')}`);
const showTry = (): void => sheet(`<h2>Try…</h2>${[
  ['attacked', 'Biff attacks you', 'blocking'], ['murder', 'Biff targets your creature', 'the stack, and answering'], ['wipe', 'Alex wipes the board', 'live pictures'], ['normal', 'New game', 'a few cards each'], ['crowded', 'New game, crowded', 'late-game boards'],
].map(([k, t, s]) => `<div class="line" data-do="scene" data-k="${k}">${t}<small>${s}</small></div>`).join('')}`);
const showMore = (): void => sheet(`<h2>More</h2>${[['pass', 'Pass the turn'], ['undo', 'Undo'], ['all', 'Attack with everything']].map(([k, t]) => `<div class="line" data-do="more" data-k="${k}">${t}</div>`).join('')}`);

function scene(k: string): void {
  if (k === 'normal' || k === 'crowded') {
    epoch++;
    busy = false;
    for (const t of tiles.values()) t.remove();
    tiles.clear();
    game = newGame(k === 'crowded');
    view = 2;
    split = SPLITS.even;
    return render();
  }
  if (busy || game.phase === 'theirs' || game.phase === 'block' || game.stack.length) return toast("Finish what's happening first");
  if (k === 'attacked') {
    if (!comeAt(2)) return toast('Biff has no creatures left. Start a new game');
    const mine = epoch;
    void (async () => {
      while (game.phase === 'block' && mine === epoch) await wait(120);
      if (mine !== epoch) return;
      Object.assign(game, { turn: 0, phase: 'main1' });
      at(0, 'field').forEach((c) => (c.tapped = false));
      at(2, 'field').forEach((c) => (c.tapped = false));
      render();
    })();
  } else if (k === 'murder') {
    const mine = at(0, 'field').filter(isCreature);
    const target = mine.find((x) => x.name.startsWith('Ayula')) ?? mine[0];
    if (!target) return toast('You have no creatures left. Start a new game');
    const c = make('Murder', 2, 'stack');
    game.cards.push(c);
    game.aiming = null;
    game.stack.push({ id: c.id, target: target.id, text: `Biff: Murder → ${label(target)}` });
    render();
  } else {
    const c = make('Blasphemous Act', 3, 'stack');
    game.cards.push(c);
    game.picks.clear();
    game.attacks.clear();
    game.aiming = null;
    game.stack.push({ id: c.id, target: null, text: 'Alex: Blasphemous Act' });
    render();
  }
}

function more(k: string): void {
  if (busy) return;
  if (k === 'undo') return toast('Undo would go here');
  if (game.turn !== 0 || game.stack.length || game.aiming != null) return toast('Not right now');
  if (k === 'pass') {
    game.picks.clear();
    game.attacks.clear();
    return void around();
  }
  game.phase = 'attack';
  for (const c of at(0, 'field')) if (isCreature(c) && !c.tapped && !game.attacks.has(c.id)) game.picks.add(c.id);
  render();
}

// ---- touch ----

type Kind = 'none' | 'aim' | 'swipe' | 'split' | 'lift' | 'scrub' | 'open' | 'scroll';
interface Press { id: number; x: number; y: number; t: number; target: HTMLElement; kind: Kind; hold: number; held: boolean; split0: number; card: number | null; inHand: number | null }
let p0: Press | null = null;

const point = (e: PointerEvent): { x: number; y: number } => {
  const r = root.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};
const num = (v: string | undefined): number | null => (v == null ? null : Number(v));

function down(e: PointerEvent): void {
  if (p0 || !e.isPrimary || e.button > 0) return;
  const target = e.target as HTMLElement, { x, y } = point(e);
  const inHand = num(target.closest<HTMLElement>('[data-hand]')?.dataset.hand);
  const id = inHand ?? num(target.closest<HTMLElement>('[data-card]')?.dataset.card);
  p0 = { id: e.pointerId, x, y, t: performance.now(), target, kind: 'none', hold: 0, held: false, split0: split, card: id, inHand };
  const onAct = target.closest('#act');
  if (onAct) act.classList.add('down');
  p0.hold = window.setTimeout(() => {
    if (!p0 || p0.kind !== 'none') return;
    if (id != null) (p0.held = true), read(id);
    else if (onAct) (p0.held = true), act.classList.remove('down'), showMore();
  }, HOLD_MS);
}

function begin(p: Press, dx: number, dy: number): Kind {
  if (over.classList.contains('on')) return 'scroll';
  const across = Math.abs(dx) > Math.abs(dy);
  if (p.inHand != null) {
    if (!handOpen) return dy < 0 && !across ? 'open' : 'scroll';
    return across ? 'scrub' : dy < 0 ? 'lift' : 'scroll';
  }
  const c = p.card != null ? card(p.card) : null;
  if (c && !busy && c.owner === 0 && c.zone === 'field' && isCreature(c) && !c.tapped && (game.phase === 'attack' || fighting())) return 'aim';
  if (p.target.closest('#divider')) return across ? 'scroll' : 'split';
  if (p.target.closest('#upper, #chips') && across) return 'swipe';
  return 'scroll';
}

function move(e: PointerEvent): void {
  const p = p0;
  if (!p || e.pointerId !== p.id || p.held) return;
  const { x, y } = point(e), dx = x - p.x, dy = y - p.y;
  if (p.kind === 'none') {
    if (Math.hypot(dx, dy) < SLOP) return;
    clearTimeout(p.hold);
    act.classList.remove('down');
    p.kind = begin(p, dx, dy);
    if (p.kind === 'open') {
      handOpen = true;
      handSel = null;
      render();
    }
    if (p.kind === 'split') root.classList.add('sizing');
    // one of several you've tapped brings them all
    if (p.kind === 'aim') aim = { ids: game.picks.has(p.card!) ? [...game.picks] : [p.card!], x, y, card: null, player: null };
  }
  if (p.kind === 'aim') return aimOver(x, y);
  if (p.kind === 'swipe') {
    const end = fighting() || (dx > 0 && view === 1) || (dx < 0 && view === 3);
    slide(end ? dx * 0.18 : dx, false);
  } else if (p.kind === 'split') {
    const room = areas().upH + areas().loH;
    split = Math.min(Math.max(p.split0 - dy / room, 0.34), 0.68);
    render();
  } else if (p.kind === 'lift') {
    const h = held.get(p.inHand!)!;
    const w = 150;
    h.classList.add('drag');
    h.style.width = `${w}px`;
    h.style.height = `${w * CARD}px`;
    h.style.zIndex = '60';
    h.style.transform = `translate(${x - w / 2}px, ${y - w * CARD * 0.7}px)`;
    h.classList.toggle('go', dy < -90);
  } else if (p.kind === 'scrub') {
    // slide along the hand and each card under your finger comes up in turn
    const cards = at(0, 'hand');
    const i = Math.round(((x - 8) / (size.w - 16)) * cards.length - 0.5);
    const next = cards[Math.min(Math.max(i, 0), cards.length - 1)]?.id ?? null;
    if (next !== handSel) {
      handSel = next;
      render();
    }
  }
}

function up(e: PointerEvent): void {
  const p = p0;
  if (!p || e.pointerId !== p.id) return;
  p0 = null;
  clearTimeout(p.hold);
  act.classList.remove('down');
  const { x, y } = point(e), dx = x - p.x, dy = y - p.y;
  const cancelled = e.type === 'pointercancel';
  if (p.kind === 'aim') {
    if (cancelled) aim!.card = aim!.player = null;
    return dropAim();
  }
  if (p.kind === 'swipe') {
    const fast = Math.abs(dx) / Math.max(performance.now() - p.t, 1) > 0.35;
    const go = !cancelled && !fighting() && (Math.abs(dx) > size.w * 0.28 || fast);
    if (fighting()) toast(`${PLAYERS[game.turn].name} is attacking you`);
    view = go ? Math.min(Math.max(view - Math.sign(dx), 1), 3) : view;
    return render();
  }
  if (p.kind === 'split') {
    split = Object.values(SPLITS).reduce((a, b) => (Math.abs(b - split) < Math.abs(a - split) ? b : a));
    root.classList.remove('sizing');
    return render();
  }
  if (p.kind === 'lift') {
    held.get(p.inHand!)?.classList.remove('drag', 'go');
    if (!cancelled && dy < -90) return play(p.inHand!);
    return render();
  }
  if (cancelled || p.held || p.kind !== 'none') return;
  tap(p);
}

function tap(p: Press): void {
  const d = p.target.closest<HTMLElement>('[data-do]');
  if (over.classList.contains('on')) {
    if (p.card != null && p.target.closest('[data-in]')) return read(p.card);
    if (d?.dataset.do === 'stop') {
      stops.set(d.dataset.k!, !stops.get(d.dataset.k!));
      return showStops();
    }
    if (p.target.closest('.sheet') && !d) return;
    over.className = '';
    if (d?.dataset.do === 'scene') scene(d.dataset.k!);
    if (d?.dataset.do === 'more') more(d.dataset.k!);
    return;
  }
  if (p.inHand != null) {
    if (!handOpen) handSel = null;
    else handSel = handSel === p.inHand ? null : p.inHand;
    handOpen = true;
    return render();
  }
  if (d?.dataset.do === 'stack') {
    // out of the way to see what's under it, and back
    stackAside = !stackAside;
    return render();
  }
  if (p.card != null) return tapCard(p.card);
  switch (d?.dataset.do) {
    case 'act': return press();
    case 'closeHand':
      handOpen = false;
      handSel = null;
      return render();
    case 'stops': return game.stack.length ? showStack() : showStops();
    case 'try': return showTry();
    case 'zone': return showZone(Number(d.dataset.p), d.dataset.zone as 'grave' | 'exile');
    case 'chip': {
      const who = Number(d.dataset.p);
      if (game.phase === 'attack' && game.picks.size) return aimAt(who);
      return fighting() ? toast(`${PLAYERS[game.turn].name} is attacking you`) : look(who);
    }
  }
  if (game.phase === 'attack' && p.target.closest('#upper')) aimAt(view);
}

root.addEventListener('pointerdown', down);
addEventListener('pointermove', move);
addEventListener('pointerup', up);
addEventListener('pointercancel', up);
root.addEventListener('contextmenu', (e) => e.preventDefault());
// (Safari still pinches and bounces the page unless its own touch events are refused)
root.addEventListener('touchmove', (e) => !(e.target as HTMLElement).closest('.grid') && e.preventDefault(), { passive: false });
const refit = (): void => {
  measure();
  render();
};
addEventListener('resize', refit);
refit();
drawTethers();
// the reader's pictures, fetched ahead for the hand
at(0, 'hand').forEach((c) => (new Image().src = info(c).img));
