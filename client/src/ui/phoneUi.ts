import * as THREE from 'three';
import gsap from 'gsap';
import type { CameraDirector } from '../game/camera';
import type { Table } from '../game/table';
import { HAND } from '../scene/layout';
import { sfx } from '../audio';
import { areas, away, BAR_H, chipRect, held, matSpan, phone, zoneSpots } from '../scene/phone';
import { PhoneStrip } from '../scene/phoneStrip';
import { OVERLAY_LAYER, type Stage } from '../scene/stage';
import { onHold } from './hold';
import type { Hud } from './hud';
import './phone.css';
import './phoneSheets.css';
import { sheets } from './sheet';

/** the phases along the bar, and which of them each of the game's steps belongs to */
const PHASES = ['Upkeep', 'Draw', 'Main 1', 'Attack', 'Block', 'Damage', 'Main 2', 'End'];
const STEPS: Record<string, number> = {
  UNTAP: 0, UPKEEP: 0, DRAW: 1, MAIN1: 2, COMBAT_BEGIN: 3, COMBAT_DECLARE_ATTACKERS: 3, COMBAT_DECLARE_BLOCKERS: 4,
  COMBAT_FIRST_STRIKE_DAMAGE: 5, COMBAT_DAMAGE: 5, COMBAT_END: 5, MAIN2: 6, END_OF_TURN: 7, CLEANUP: 7,
};

/** one family of line icons: 24 x 24, 1.8 thick, round ends */
const svg = (body: string): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  menu: svg('<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>'),
  undo: svg('<path d="M8.5 5 4.5 9l4 4"/><path d="M4.5 9H14a5 5 0 0 1 0 10H9"/>'),
  grave: svg('<path d="M12 3.5c-4.4 0-7.5 3-7.5 7 0 2.4 1.1 4 2.8 5.1v3.1c0 .9.6 1.5 1.5 1.5h6.4c.9 0 1.5-.6 1.5-1.5v-3.1c1.7-1.1 2.8-2.7 2.8-5.1 0-4-3.1-7-7.5-7Z"/><circle cx="9" cy="11" r="1.6" fill="currentColor" stroke="none"/><circle cx="15" cy="11" r="1.6" fill="currentColor" stroke="none"/><path d="M10.4 20v-2.6M13.6 20v-2.6"/>'),
  exile: svg('<path d="M3.5 12S6.6 6.2 12 6.2 20.500 12 20.500 12 17.400 17.800 12 17.800 3.500 12 3.500 12Z"/><circle cx="12" cy="12" r="2.500"/><path d="M5 19 19 5"/>'),
  deck: svg('<path d="m12 3.800 8.200 4.200L12 12.200 3.800 8 12 3.800Z"/><path d="m3.800 12 8.200 4.200 8.200-4.200"/><path d="m3.800 16 8.200 4.200 8.200-4.200"/>'),
  cards: svg('<rect x="8.5" y="4" width="11" height="15" rx="1.8"/><path d="M5.500 7.500 4.300 17.800a1.800 1.800 0 0 0 1.600 2l7.600.8"/>'),
  left: svg('<path d="m14.500 5.500-6.500 6.500 6.500 6.500"/>'),
  right: svg('<path d="m9.500 5.500 6.500 6.500-6.500 6.500"/>'),
  heart: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.300C6.200 16 3 12.800 3 8.900 3 6.200 5.100 4.200 7.600 4.200c1.800 0 3.400 1 4.400 2.600 1-1.600 2.600-2.600 4.400-2.600C18.900 4.200 21 6.200 21 8.900c0 3.900-3.200 7.100-9 11.400Z"/></svg>',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
const say = (e: HTMLElement, text: string): void => void (e.textContent !== text && (e.textContent = text));

export interface PhoneActions {
  /** play a hand card */
  play(id: number): void;
  /** look through a player's graveyard or exile */
  pile(player: number, zone: 'Graveyard' | 'Exile'): void;
  menu(): void;
  restart(): void;
  concede(): void;
}

/** What lies on the page over one player's board: their piles, and an opponent's life. */
interface BoardMarks { el: HTMLElement; grave: HTMLButtonElement; exile: HTMLButtonElement; deck: HTMLElement; life: HTMLElement; held: HTMLElement }

/**
 * What's on the page of a phone's table besides the players' badges: the menu and Undo in the top corners, dots for
 * the opponents, each board's piles, the bar of phases between the boards (which opens to say what's asked), and one
 * button that says what it will do. The buttons press the prompt's own (Hud.radialActions), which are still there out
 * of sight, so the two never disagree.
 */
export class PhoneUi {
  /** unseen: the bar you see lies on the table (PhoneStrip), and this one takes its touches */
  private readonly strip = el('div', 'ph-bar');
  private readonly lying: PhoneStrip;
  private readonly steps = PHASES.map((p) => el('span', '', p));
  private readonly ask = el('div', 'ph-ask');
  private readonly acts = el('div', 'ph-acts');
  private readonly more = el('div', 'ph-also');
  private readonly main = el('button', 'ph-act');
  private readonly undo = el('button', 'ph-corner ph-undo');
  private readonly menu = el('button', 'ph-corner ph-menu');
  private readonly dots = el('div', 'ph-dots');
  private readonly marks = new Map<number, BoardMarks>();
  private opening: gsap.core.Tween | null = null;
  /** how much of your row the buttons take */
  actsWidth = 176;
  private readonly scrim: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** the question the hand last opened itself for */
  private openedFor: number | undefined;
  /** what was being asked when you opened it yourself, which doesn't put it away */
  private openInput = '';
  /** it opened by itself, for a question about it */
  private openedItself = false;

  constructor(private readonly root: HTMLElement, private readonly stage: Stage, private readonly table: Table, private readonly hud: Hud, private readonly director: CameraDirector, private readonly on: PhoneActions) {
    sheets(root);
    const row = el('div', 'ph-steps');
    row.append(...this.steps);
    // (cards held up in front of it are cut out of it, one to each layer, so that touches reach them: Hud.cutBars)
    let inner: HTMLElement = this.strip;
    for (let i = 0; i < 7; i++) {
      const next = el('div', i < 6 ? 'ph-cut' : 'ph-bar-face');
      inner.append(next);
      inner = next;
    }
    inner.append(row, this.ask);
    this.lying = new PhoneStrip(stage, inner);
    this.undo.innerHTML = ICONS.undo;
    this.menu.innerHTML = ICONS.menu;
    this.undo.setAttribute('aria-label', 'Undo');
    this.menu.setAttribute('aria-label', 'Menu');
    this.acts.append(this.more, this.main);
    root.append(this.strip, this.dots, this.menu, this.undo, this.acts);
    this.undo.onclick = () => this.action('undo')?.run();
    this.menu.onclick = () => this.sheet();
    onHold(this.main, () => this.passMenu());
    this.main.onclick = () => this.pressed();
    this.dragStrip();
    // behind an open hand the table darkens: in the overlay, where the hand is, so it lies between the two
    this.scrim = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: '#05070a', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    this.scrim.layers.set(OVERLAY_LAYER);
    this.scrim.renderOrder = -20;
    this.scrim.visible = false;
    const at = held(phone.w / 2, phone.h / 2, 100, HAND.distance + 0.5);
    this.scrim.position.set(at.x, at.y, -HAND.distance - 0.5);
    stage.cameraRig.add(this.scrim);
  }

  private action(slot: string) {
    return this.hud.radialActions().find((a) => a.slot === slot);
  }

  /** Open or close the hand, one card picked out of it to read and play. */
  hand(open: boolean, picked: number | null): void {
    const was = phone.hand;
    phone.hand = open;
    if (!open || !was) this.openedItself = false;
    if (open && !was) this.openInput = this.table.prompt.input ?? '';
    this.table.hoveredHand = open ? picked : null;
    this.root.classList.toggle('hand-open', open);
    if (was !== open) {
      this.table.handOpened();
      this.scrim.visible = true;
      gsap.to(this.scrim.material, { opacity: open ? 0.74 : 0, duration: 0.2, onUpdate: () => this.stage.wake(0.1), onComplete: () => void (this.scrim.visible = open) });
    } else this.table.relayout(0.2);
    this.stage.wake(0.4);
    this.frame();
  }

  /** Whether a hand card can be played or used now. */
  usable(id: number): boolean {
    return this.table.selection.actionable.includes(id) || this.table.selection.cards.includes(id);
  }

  private pressed(): void {
    const picked = this.table.hoveredHand;
    if (phone.hand) {
      if (picked != null && this.usable(picked)) {
        if (!this.fromHand()) this.hand(false, null);
        return this.on.play(picked);
      }
      if (!this.asksHand()) {
        if (picked == null) this.hand(false, null);
        return;
      }
      this.hand(false, null);
    }
    this.primary()?.run();
  }

  /** Whether what's asked is to choose among the cards in your hand. */
  private fromHand(): boolean {
    const { selection, prompt } = this.table;
    return prompt.input === 'InputLondonMulligan' || selection.cards.some((id) => this.table.inPhoneHand(id));
  }

  /** Whether the hand is what the question is about (to choose from, or to keep), so the prompt's buttons go with it open. */
  private asksHand(): boolean {
    return this.fromHand() || this.table.prompt.input === 'InputConfirmMulligan';
  }

  private primary() {
    const all = this.hud.radialActions();
    return all.find((a) => a.slot === 'ok' && a.enabled) ?? all.find((a) => a.slot === 'cancel' && a.enabled)
      // (nothing asked while you pass: the button takes it back)
      ?? (this.table.prompt.passing && !this.table.prompt.input ? all.find((a) => a.slot === 'pass' && a.enabled) : undefined);
  }

  /** Whether the button, held, offers to pass for longer: not while a cost or a choice waits for its answer, or a pass is on. */
  private canPass(): boolean {
    const { state, prompt } = this.table;
    return !!state && !state.gameOver && !phone.hand && !prompt.passing && ['', 'InputPassPriority', 'InputAttack', 'InputBlock'].includes(prompt.input ?? '');
  }

  /** Over the button, held: pass until your next turn, or only to the end of this one. */
  private passMenu(): void {
    if (!this.canPass()) return;
    this.root.querySelector('.ph-over')?.remove();
    const over = el('div', 'ph-over ph-passes'), box = el('div', 'ph-pop'), close = () => over.remove();
    box.setAttribute('role', 'menu');
    box.style.bottom = `${phone.h - areas().act + 6}px`;
    box.append(
      this.line('Pass until my next turn', close, () => this.hud.passUntilNextTurn()),
      this.line('Pass until end of turn', close, () => this.action('pass')?.run()),
    );
    over.append(box);
    over.onclick = (e) => e.target === over && close();
    this.root.append(over);
  }

  /** Every frame: the buttons and the strip as things stand (the page is touched only where something changed). */
  frame(): void {
    const { state, prompt, localId } = this.table;
    if (!state) return;
    const a = areas(), put = (e: HTMLElement, k: 'top' | 'height' | 'width', v: number) => {
      const s = `${Math.round(v * 2) / 2}px`;
      if (e.style[k] !== s) e.style[k] = s;
    };
    put(this.strip, 'top', a.strip);
    put(this.strip, 'height', phone.bar);
    if (!phone.hand) put(this.acts, 'top', a.act);
    else if (this.acts.style.top) this.acts.style.top = '';
    const command = Math.min(2, Math.max(...state.players.map((p) => Math.max(p.commanders?.length ?? 0, p.zones.Command.length))));
    if (command !== phone.command) {
      phone.command = command;
      this.director.slideTo(phone.shown);
    }
    this.boards();
    // a question about your hand opens it, once
    const asks = this.asksHand();
    if (asks && !phone.hand && this.openedFor !== prompt.inputId) {
      this.openedFor = prompt.inputId;
      this.hand(true, null);
      this.openedItself = true;
      return;
    }
    // opened for a question that's been answered, it goes away with it
    if (!asks && phone.hand && this.openedItself) return this.hand(false, null);
    // and one about the table (a target, a cost to pay) puts it away
    if (!asks && phone.hand && prompt.input && !['InputPassPriority', this.openInput].includes(prompt.input)) return this.hand(false, null);
    this.root.classList.toggle('hand-asked', asks && phone.hand);

    const all = this.hud.radialActions(), first = this.primary(), picked = phone.hand ? this.table.hoveredHand : null;
    const others = all.filter((x) => x.visible && x.enabled && x.slot !== first?.slot && ['cancel', 'all', 'life', 'floating'].includes(x.slot) && x.label !== 'Undo');
    let text = first?.label ?? '', cls = first ? (first.slot === 'cancel' || first.slot === 'pass' ? 'quiet' : '') : 'off';
    if (picked != null && (this.usable(picked) || !asks)) {
      const c = this.table.cards.get(picked)?.state;
      const name = (c?.name ?? 'it').split(/,| \/\/ /)[0];
      [text, cls] = this.usable(picked) ? [`${asks ? 'Choose' : c?.land ? 'Play' : 'Cast'} ${name}`, ''] : ["Can't play it now", 'off'];
    } else if (phone.hand && !asks) [text, cls] = ['Close hand', 'quiet'];
    else if (!first && (asks || this.table.selection.cards.length || this.table.selection.targets.length)) text = 'Choose…';
    else if (!first) {
      const who = state.players.find((p) => p.id === state.activePlayer);
      text = who && who.id !== localId ? `${who.name}'s turn` : 'Wait…';
    } else if (/^attack with/i.test(text)) cls = 'red';
    else if (/^no (attack|blocks)|^choose nothing/i.test(text)) cls = 'quiet';
    say(this.main, text);
    this.main.className = `ph-act ${cls}${this.canPass() ? ' holds' : ''}`;
    const extra = phone.hand && !asks ? [] : others;
    const key = extra.map((x) => x.label).join('|');
    if (this.more.dataset.k !== key) {
      this.more.dataset.k = key;
      this.actsWidth = extra.length ? 176 + 6 + 104 : 176;
      this.acts.classList.toggle('two', extra.length > 0);
      this.more.replaceChildren(...extra.map((x) => {
        const b = el('button', 'ph-act small', x.label);
        // (looked up again when pressed: by then it may be another one's)
        b.onclick = () => this.hud.radialActions().find((y) => y.slot === x.slot && y.enabled)?.run();
        return b;
      }));
    }
    this.undo.disabled = !this.action('undo')?.enabled || phone.hand;
    this.steps.forEach((e, i) => e.classList.toggle('on', i === STEPS[state.phase ?? '']));
    this.question();
    if (document.body.classList.contains('in-game')) this.lying.frame(a.strip, `${STEPS[state.phase ?? '']}|${this.ask.innerHTML}`);
  }

  /** A small picture of another board opens over the piles and life of the one shown, which are on the page above it. */
  under(pictures: string[]): void {
    const clip = pictures.length ? `path(evenodd, "M0 0H${phone.w}V${phone.h}H0Z${pictures.join('')}")` : '';
    for (const far of this.root.querySelectorAll<HTMLElement>('.ph-board.far')) if (far.dataset.clip !== clip) {
      far.dataset.clip = clip;
      far.style.clipPath = clip;
    }
  }

  /** The row of opponents, and what lies over each board. */
  private boards(): void {
    const state = this.table.state!, all = this.director.opponents, n = all.length;
    const shown = this.director.shownOpponent;
    for (const plate of this.root.querySelectorAll<HTMLElement>('.plate.bar[data-pid]')) {
      const pid = Number(plate.dataset.pid), i = all.indexOf(pid);
      plate.classList.toggle('you', i < 0);
      if (i < 0) continue;
      const near = Math.abs(away(i, n)) < 0.5, { alpha } = chipRect(i, n);
      plate.classList.toggle('on', near);
      plate.classList.toggle('alone', n === 1);
      if (plate.style.opacity !== String(alpha)) plate.style.opacity = String(alpha);
      if (!plate.querySelector('.ph-turnto')) for (const side of ['left', 'right'] as const) {
        const c = el('span', `ph-turnto ${side}`);
        c.innerHTML = ICONS[side];
        plate.append(c);
      }
    }
    const dots = n > 1 ? all.map((p) => (p === shown ? 'o' : '.')).join('') : '';
    if (this.dots.dataset.k !== dots) {
      this.dots.dataset.k = dots;
      this.dots.replaceChildren(...[...dots].map((d) => el('i', d === 'o' ? 'on' : '')));
    }
    const top = `${phone.top + 48}px`;
    if (this.dots.style.top !== top) this.dots.style.top = top;

    for (const p of state.players) {
      const i = all.indexOf(p.id), far = i >= 0;
      if (!far && p.id !== this.table.localId) continue;
      const m = this.marks.get(p.id) ?? this.board(p.id, far);
      const x = far ? away(i, n) * phone.w : 0;
      m.el.style.visibility = Math.abs(x) >= phone.w ? 'hidden' : '';
      const [deck, grave, exile] = zoneSpots(far), mat = matSpan(far);
      const at = `${Math.round(x)}|${Math.round(deck.x)}|${Math.round(deck.y)}|${Math.round(deck.h)}|${Math.round(mat.y)}`;
      if (m.el.dataset.at !== at) {
        m.el.dataset.at = at;
        m.el.style.transform = `translateX(${Math.round(x)}px)`;
        for (const [e, s] of [[m.deck, deck], [m.grave, grave], [m.exile, exile]] as const) Object.assign(e.style, { left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px` });
        m.life.style.top = m.held.style.top = `${mat.y + 9}px`;
      }
      const usable = (ids: number[]) => ids.some((id) => this.usable(id));
      const fill = (e: HTMLElement, count: number, lit = false) => {
        say(e.lastElementChild as HTMLElement, String(count));
        e.classList.toggle('none', !count);
        e.classList.toggle('lit', lit);
      };
      fill(m.deck, p.zones.LibraryCount);
      // (a card you may see on top of it lies there instead)
      m.deck.classList.toggle('seen', p.zones.LibraryTop != null);
      fill(m.grave, p.zones.Graveyard.length, usable(p.zones.Graveyard));
      fill(m.exile, p.zones.Exile.length, usable(p.zones.Exile));
      say(m.life.firstElementChild as HTMLElement, String(p.life));
      say(m.held.lastElementChild as HTMLElement, String(p.zones.Hand.length));
      m.el.classList.toggle('lost', !!p.lost);
    }
    // (a new game's players, or one whose board has gone)
    for (const [pid, m] of this.marks) if (!state.players.some((p) => p.id === pid) || (pid !== this.table.localId && !all.includes(pid))) {
      m.el.remove();
      this.marks.delete(pid);
    }
  }

  private board(pid: number, far: boolean): BoardMarks {
    const tile = (tag: 'button' | 'div', icon: string, label: string) => {
      const e = el(tag, 'ph-pile');
      e.innerHTML = icon;
      e.append(el('b', ''));
      e.setAttribute('aria-label', label);
      return e;
    };
    const life = el('div', 'ph-life');
    life.append(el('b', ''));
    life.insertAdjacentHTML('beforeend', ICONS.heart);
    const held = el('div', 'ph-life ph-held');
    held.innerHTML = ICONS.cards;
    held.append(el('b', ''));
    held.setAttribute('aria-label', 'Cards in hand');
    const m: BoardMarks = { el: el('div', far ? 'ph-board far' : 'ph-board'), grave: tile('button', ICONS.grave, 'Graveyard') as HTMLButtonElement, exile: tile('button', ICONS.exile, 'Exile') as HTMLButtonElement, deck: tile('div', ICONS.deck, 'Library'), life, held };
    m.grave.onclick = () => this.on.pile(pid, 'Graveyard');
    m.exile.onclick = () => this.on.pile(pid, 'Exile');
    m.el.append(m.grave, m.exile, m.deck, ...(far ? [held, life] : []));
    this.marks.set(pid, m);
    this.root.prepend(m.el);
    return m;
  }

  /** What's asked, under the phases: the bar opens for it and the boards give way, so it covers no cards. */
  private question(): void {
    const { prompt, selection } = this.table;
    // (as it's drawn, mana symbols and all)
    const asked = this.hud.asked().replace(/\n+/g, ' ').trim();
    let line = '';
    if (prompt.input === 'InputAttack') {
      const must = /[^.<>]*must attack[^.<>\n]*?(?=\s*(Declare|Select|$))/.exec(asked);
      line = must ? must[0] : 'Tap creatures to attack, or drag them at a player';
    } else if (prompt.input === 'InputBlock') line = 'Drag a creature onto an attacker to block it';
    // (a payment that's about to make itself isn't asked)
    else if (this.table.payingItself()) line = '';
    // (with nothing to answer it's only the state of things: who's being waited for, or that you're passing)
    else if (prompt.input && prompt.input !== 'InputPassPriority' && asked && !/^Waiting for/.test(asked)) {
      line = asked;
      if (selection.targets.some((t) => t?.player !== undefined) && !/portrait/i.test(line)) line += ' (tap a player by their name)';
      line = line.replace(/\(?click on (the|a) (player's )?portrait\.?\)?/i, '(tap a player)').replace(/\bclick\b/g, 'tap').replace(/\bClick\b/g, 'Tap');
      // paying: only for what, and how much (its whole text comes before that)
      const cost = /^(.*?)(?: - .*?)?\s*Pay Mana Cost:\s*(.+)$/i.exec(line), help = /\b(Convoke|Improvise|Waterbend):\s*(.+)$/.exec(line);
      if (cost) line = `<b>${cost[1]}</b> · Pay ${cost[2]}`;
      else if (help) line = `<b>${help[1]}</b> · ${help[2]}`;
      const name = prompt.source?.name;
      if (name && line.startsWith(name)) line = `<b>${name}</b>${line.slice(name.length)}`;
    }
    if (this.ask.dataset.v === line) return;
    this.ask.dataset.v = line;
    phone.asks = !!line;
    this.strip.classList.toggle('asks', !!line);
    // (closing, the words stay until it's shut)
    // (a name with a hyphen stays on one line)
    if (line) this.ask.innerHTML = line.replace(/(<[^>]*>|&[^;\s]+;)|[\w'’]+(?:-[\w'’]+)+[?.,:;]?/g, (m, tag) => (tag ? m : `<span style="white-space:nowrap">${m}</span>`));
    const to = BAR_H + (line ? this.ask.offsetHeight : 0);
    this.opening?.kill();
    if (Math.abs(phone.bar - to) < 1) return;
    const st = { v: phone.bar };
    this.opening = gsap.to(st, { v: to, duration: 0.24, ease: 'power3.out', onUpdate: () => {
      phone.bar = st.v;
      this.director.slideTo(phone.shown);
    } });
  }

  /** The bar, dragged up or down, gives one board more room; tapped, it shows the whole Stack or the stops. */
  private dragStrip(): void {
    let from: { y: number; split: number; moved: boolean } | null = null;
    this.strip.addEventListener('pointerdown', (e) => {
      from = { y: e.clientY, split: phone.split, moved: false };
      this.strip.setPointerCapture(e.pointerId);
    });
    this.strip.addEventListener('pointermove', (e) => {
      if (!from) return;
      const dy = e.clientY - from.y, a = areas();
      if (!from.moved && Math.abs(dy) < 8) return;
      from.moved = true;
      this.split(Math.min(Math.max(from.split - dy / (a.upH + a.loH), -0.14), 0.18));
    });
    const up = () => {
      const was = from;
      from = null;
      if (!was) return;
      if (!was.moved) {
        if (this.table.state?.stack.length) this.hud.toggleStack();
        else this.hud.toggleStops();
        return;
      }
      const to = [-0.12, 0, 0.15].reduce((a, b) => (Math.abs(b - phone.split) < Math.abs(a - phone.split) ? b : a));
      const st = { v: phone.split };
      gsap.to(st, { v: to, duration: 0.22, onUpdate: () => this.split(st.v) });
    };
    this.strip.addEventListener('pointerup', up);
    this.strip.addEventListener('pointercancel', () => (from = null));
  }

  private split(v: number): void {
    phone.split = v;
    this.director.slideTo(phone.shown);
  }

  /** A sheet up from the bottom: a heading, and rows to tap. Tapping beside it closes it. */
  private open(title: string, note: string, rows: (close: () => void) => HTMLElement[]): void {
    this.root.querySelector('.ph-over')?.remove();
    const over = el('div', 'ph-over'), box = el('div', 'ph-sheet');
    const close = () => over.remove();
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    box.append(el('h2', '', title));
    if (note) box.append(el('p', '', note));
    box.append(...rows(close));
    over.append(box);
    over.onclick = (e) => e.target === over && close();
    this.root.append(over);
  }

  private line(label: string, close: () => void, run: () => void): HTMLElement {
    const b = el('button', 'ph-line', label);
    // (after this touch is over, or what it opens takes it for one outside itself)
    b.onclick = () => (close(), window.setTimeout(run));
    return b;
  }

  /** A row that ends something: it says so at the first tap, and does it at the second. */
  private sure(label: string, warning: string, close: () => void, run: () => void): HTMLElement {
    const b = el('button', 'ph-line', label);
    b.onclick = () => {
      if (b.classList.contains('sure')) return close(), void window.setTimeout(run);
      for (const o of b.parentElement!.querySelectorAll<HTMLElement>('.sure')) {
        o.classList.remove('sure');
        o.textContent = o.dataset.label!;
      }
      b.dataset.label = label;
      b.classList.add('sure');
      b.textContent = warning;
    };
    return b;
  }

  private sheet(): void {
    this.open('Menu', '', (close) => {
      const sound = el('div', 'ph-switches');
      // (one turned on lifts the mute, which changes what the others say)
      const shows: (() => void)[] = [];
      for (const [label, get, set] of [
        ['Sound', () => !sfx.muted && sfx.fx, (v: boolean) => (v && sfx.setMuted(false), sfx.setFx(v))],
        ['Music', () => !sfx.muted && sfx.music, (v: boolean) => (v && sfx.setMuted(false), sfx.setMusic(v))],
      ] as [string, () => boolean, (v: boolean) => void][]) {
        const b = el('button', 'ph-switch', label);
        const show = () => b.setAttribute('aria-pressed', String(get()));
        shows.push(show);
        b.onclick = () => (set(!get()), shows.forEach((f) => f()));
        show();
        sound.append(b);
      }
      return [
        this.line('Resume', close, () => {}),
        ...this.hud.phoneMenu().map(({ label, run }) => this.line(label, close, run)),
        sound,
        this.sure('Restart match', 'Tap again to deal a new game', close, this.on.restart),
        this.sure('Concede', 'Tap again to concede', close, this.on.concede),
        this.sure('Main menu', 'Tap again to end this game', close, this.on.menu),
      ];
    });
  }

  /** The game is over or left: nothing of it carries into the next. */
  reset(): void {
    if (phone.hand) this.hand(false, null);
    this.opening?.kill();
    phone.bar = BAR_H;
    phone.asks = false;
    this.ask.dataset.v = '';
    this.strip.classList.remove('asks');
    this.lying.hide();
    this.openedFor = undefined;
    for (const m of this.marks.values()) m.el.remove();
    this.marks.clear();
    this.root.querySelector('.ph-over')?.remove();
  }

  /** The page was opened again on a game still going: carry on, or start afresh? */
  welcomeBack(): void {
    this.open('Your game is still going', 'Carry on from where you left it, or end it here.', (close) => [
      this.line('Continue game', close, () => {}),
      this.line('Restart match', close, this.on.restart),
      this.line('Main menu', close, this.on.menu),
    ]);
  }
}
