import * as THREE from 'three';
import gsap from 'gsap';
import { phone } from '../scene/phone';
import type { GameEvent, GameState, Ref, Selection } from '../protocol';
import { homeView, lowered, type CameraView, type Stage } from '../scene/stage';
import { computeLayout, DUEL_CIRCLE, exileStripAnchor, gridCorners, matIdentities, seatFrames, seating, TABLE_CIRCLE, tableMats, type SeatFrame } from '../scene/layout';
import { CARD_H } from '../scene/cardMesh';

/**
 * Multiplayer camera. The table is too big to read all at once, so the camera glides between an
 * overview and closer views of one or two seats: the player whose turn it is, the two sides of a combat,
 * everything a prompt asks you to pick from. You can take over at any time (view bar, number keys,
 * mouse wheel, clicking a player's plate); your choice holds until the next turn begins, except that an
 * attack or a spell aimed at another player always pulls back to show both sides and what happens, then
 * returns to your view.
 * Duels keep Arena's fixed camera.
 */

export type ViewMode = { kind: 'table' } | { kind: 'seats'; players: number[] };

const AUTO_KEY = 'mtg-tabletop.autoCamera';

/** Screen area (normalised -1..1) a framed view should fill; the bottom is left to your hand. */
const REGION_TABLE = { x0: -0.96, x1: 0.96, y0: -0.6, y1: 0.86 };
const REGION_SEATS = { x0: -0.9, x1: 0.9, y0: -0.45, y1: 0.84 };
const REGION_LOCAL = { x0: -0.92, x1: 0.92, y0: -0.6, y1: 0.8 };

/** the Classic board: all its panels between the phase bar and your hand, which laps their bottom edge */
const REGION_GRID = { x0: -0.985, x1: 0.985, y0: -0.655, y1: 0.81 };
const GRID_PITCH = 1.26;

/** The duel framing eased back toward you, leaving room for the band of cards playable from exile below your mat. */
const bandView = (home: CameraView): CameraView => ({ ...home, target: home.target.clone().add(new THREE.Vector3(0, 0, 3.4)), dist: home.dist * 1.1 });

export class CameraDirector {
  auto = true;
  /** whether the band of cards playable from exile is showing (the camera leaves room for it) */
  private bandShown = false;
  mode: ViewMode = { kind: 'table' };
  /** a view the player chose; auto framing waits until the next turn */
  private manual = false;
  private manualMode: ViewMode = { kind: 'table' };
  /** seats of the attack or targeted spell being shown ('' when none) */
  private actionKey = '';
  /** going back to the previous view a moment after an action ends, so its result is seen */
  private restoreTimer = 0;
  /** how long the result of an attack or spell stays framed before the camera goes back */
  private static readonly RESULT_HOLD_MS = 1600;
  private frames: SeatFrame[] = [];
  /** the latest game state, for framing a seat around the cards actually on its battlefield */
  private state: GameState | null = null;
  /** how many cards the framed seat had when it was framed; a change re-frames it */
  private framedCount = -1;
  private localId = -1;
  private activePlayer: number | null = null;
  /** what the current prompt needs on screen, so it isn't re-framed on every update */
  private promptKey = '';
  private lastKey = '';
  /** the view bar listens here */
  onChange: (() => void) | null = null;
  /** the table is closing up into a duel (Table.reseat): the camera is on its way to the duel's view, hands off */
  private reseating = false;

  constructor(private readonly stage: Stage) {
    try {
      this.auto = localStorage.getItem(AUTO_KEY) !== 'off';
    } catch {
      /* default on */
    }
    window.addEventListener('resize', () => this.multiplayer && this.go(this.mode, 0));
    // (each arena is seen from its own height)
    stage.onEnvironment = () => {
      // to or from the Classic board: the seats themselves have moved
      if (this.state && this.frames.length && this.grid !== seating.grid) {
        this.frames = seatFrames(this.state, this.localId);
        this.stage.setTableLayout(tableMats(this.state, this.localId), this.multiplayer ? TABLE_CIRCLE : DUEL_CIRCLE);
        this.mode = { kind: 'table' };
        this.lastKey = 'table';
        this.manual = false;
        this.actionKey = '';
        this.promptKey = '';
        window.setTimeout(() => this.onChange?.());
      } else if (!this.frames.length && this.grid !== seating.grid) this.stage.setTableShape(this.emptyMats(), DUEL_CIRCLE);
      this.grid = seating.grid;
      if (!this.reseating) this.stage.setView(this.multiplayer ? this.viewFor(this.mode) : this.duelView(), 0);
    };
    stage.onEnvironment();
  }

  /** whether the seats were last framed as the Classic board's panels */
  private grid = false;

  /** The mats shown before there's a game: a duel's. */
  private emptyMats(): THREE.Vector4[] {
    if (!seating.grid) return [new THREE.Vector4(-21.8, -0.6, 21.8, 10.6), new THREE.Vector4(-21.8, -14.8, 21.8, -4.1)];
    const c = gridCorners(2);
    return [0, 4].map((i) => new THREE.Vector4(c[i].x, c[i].z, c[i + 2].x, c[i + 2].z));
  }

  /** The Classic board, all of it (`n` players' panels). */
  private gridView(n: number): CameraView {
    const pts = gridCorners(n);
    // your band of cards playable from exile lies below a duel's panels
    if (n <= 2 && this.bandShown) pts.push(...pts.slice(2, 4).map((p) => p.clone().add(new THREE.Vector3(0, 0, 5.6))));
    return this.fit(pts, 0, GRID_PITCH, REGION_GRID);
  }

  /** A duel's framing here and now. */
  private duelView(): CameraView {
    if (seating.grid) return this.gridView(2);
    const home = homeView(this.stage.environment());
    return this.bandShown ? bandView(home) : home;
  }

  // ---- a phone: the camera keeps still, and its upper board slides from one opponent to another ----

  /** The upper board moved (a finger dragging it, or on its way to another opponent): what's on it goes along. */
  onSlide: (() => void) | null = null;
  private sliding: gsap.core.Tween | null = null;
  /** the opponent on a phone's upper board, or sliding there */
  private upper: number | null = null;

  /** The opponent on a phone's upper board. */
  get shownOpponent(): number | null {
    return this.upper ?? this.frames[1]?.playerId ?? null;
  }

  get opponents(): number[] {
    return this.frames.slice(1).map((f) => f.playerId);
  }

  /** The upper board to this place in the row (between two while a finger drags it). */
  slideTo(at: number): void {
    phone.shown = at;
    if (this.state) this.frames = seatFrames(this.state, this.localId);
    this.onSlide?.();
  }

  private showOpponent(pid: number, seconds = 0.38): void {
    const n = this.opponents.length;
    let to = this.opponents.indexOf(pid);
    if (to < 0) return;
    // (three go round: the short way)
    if (n > 2) to += n * Math.round((phone.shown - to) / n);
    this.upper = pid;
    this.sliding?.kill();
    if (phone.shown === to) return;
    if (seconds <= 0) return this.slideTo(to);
    const st = { at: phone.shown };
    this.sliding = gsap.to(st, { at: to, duration: seconds, ease: 'power3.out', onUpdate: () => this.slideTo(st.at) });
  }

  private lastTimer = 0;

  /** Only one opponent left on a phone: once the defeat has been seen, their board slides in if a beaten one's is showing. */
  private lastOpponent(was: GameState, now: GameState): void {
    const left = (s: GameState) => s.players.filter((p) => !p.lost && p.id !== this.localId);
    if (left(now).length !== 1 || left(was).length < 2) return;
    clearTimeout(this.lastTimer);
    this.lastTimer = window.setTimeout(() => {
      const s = this.state, rest = s ? left(s) : [];
      if (!s || s.gameOver || rest.length !== 1 || !s.players.find((p) => p.id === this.shownOpponent)?.lost) return;
      this.showOpponent(rest[0].id, 0.5);
    }, 2600);
  }

  /** A finger has let go of the upper board: on to the next one that way, or back. */
  settleSlide(step: number): void {
    const all = this.opponents, now = Math.max(0, all.indexOf(this.shownOpponent ?? -1));
    const pid = all[all.length > 2 ? (now + step + all.length) % all.length : Math.min(Math.max(now + step, 0), all.length - 1)];
    if (pid == null) return;
    if (step) this.focusPlayer(pid);
    this.showOpponent(pid);
  }

  holdSlide(): void {
    this.sliding?.kill();
  }

  get multiplayer(): boolean {
    return this.frames.length > 2;
  }

  get seats(): SeatFrame[] {
    return this.frames;
  }

  /** A new game: back to the duel camera until the seats are known. */
  reset(): void {
    this.frames = [];
    this.sliding?.kill();
    this.upper = null;
    phone.shown = 0;
    this.manual = false;
    this.promptKey = '';
    this.lastKey = '';
    this.actionKey = '';
    clearTimeout(this.restoreTimer);
    this.activePlayer = null;
    this.mode = { kind: 'table' };
    this.bandShown = false;
    this.stage.setView(this.duelView(), 0);
    this.stage.setMatColors([]);
    this.onChange?.();
  }

  /** Called with every update before it animates, so the camera is already looking where things happen. */
  update(state: GameState, localId: number, events: GameEvent[], selection: Selection, targetable: Set<number> = new Set()): void {
    const was = this.state;
    this.state = state;
    if (this.reseating) return;
    if (phone.on && was) this.lastOpponent(was, state);
    const seats = seatFrames(state, localId).length;
    if (this.frames.length !== seats || this.localId !== localId) {
      this.localId = localId;
      this.frames = seatFrames(state, localId);
      if (this.multiplayer) {
        this.stage.setTableLayout(tableMats(state, localId), TABLE_CIRCLE);
        this.go({ kind: 'table' }, 0);
      } else {
        const mats = tableMats(state, localId);
        if (mats.length === 2) this.stage.setTableLayout(mats, DUEL_CIRCLE);
        this.mode = { kind: 'table' };
        this.lastKey = 'table';
        this.stage.setView(this.duelView(), 0);
      }
      this.onChange?.();
    }
    // each mat's cracks run in its commander's colours (identity arrives once commanders are known)
    this.stage.setMatColors(matIdentities(state, localId));
    // your band of cards playable from exile sits just below your mat: in a duel the camera eases back a
    // little while it's there, or your hand would cover it
    const band = exileStripAnchor(state, localId) != null;
    if (band !== this.bandShown) {
      this.bandShown = band;
      if (!this.multiplayer) this.stage.setView(this.duelView(), 0.6);
      else if (this.mode.kind === 'seats' && this.mode.players.length === 1 && this.mode.players[0] === localId) this.stage.setView(this.viewFor(this.mode), 0.6);
    }
    if (!this.multiplayer) return;
    // an opponent's board framed on its own grows or shrinks: keep it filling the view
    // (the Classic board frames the whole panel, however many cards are on it)
    if (!seating.grid && this.mode.kind === 'seats' && this.mode.players.length === 1 && this.mode.players[0] !== localId) {
      const n = state.players.find((p) => p.id === (this.mode as { players: number[] }).players[0])?.zones.Battlefield.length ?? -1;
      if (this.framedCount >= 0 && n !== this.framedCount) this.stage.setView(this.viewFor(this.mode), 0.6);
    }

    const turnBegan = events.find((e) => e.event === 'TurnBegan');
    if (turnBegan) {
      this.manual = false;
      this.promptKey = '';
      this.activePlayer = (turnBegan.turnOwner as Ref)?.player ?? state.activePlayer;
    } else if (this.activePlayer == null) {
      this.activePlayer = state.activePlayer;
    }
    if (!this.auto) return;

    // 1. a prompt that needs things on screen: frame every seat it involves (unless you've picked a view)
    const hadPrompt = this.promptKey !== '';
    if (!this.manual) {
      const needed = this.seatsNeeded(state, selection, targetable);
      const key = [...needed].sort().join(',');
      if (needed.size > 0) {
        if (key !== this.promptKey) {
          this.promptKey = key;
          this.frameSeats([...needed]);
        }
        return;
      }
      this.promptKey = '';
    }

    // 2. an attack, or a spell or ability aimed at another player: always pull back to show both sides
    //    (even over a view you picked), and hold on the result for a moment once it's over
    const sides = this.actionSeats(state);
    if (sides.size > 1) {
      clearTimeout(this.restoreTimer);
      this.restoreTimer = 0;
      const key = [...sides].sort().join(',');
      if (key !== this.actionKey) {
        this.actionKey = key;
        this.frameSeats([...sides]);
      }
      return;
    }
    if (this.actionKey) {
      this.actionKey = '';
      clearTimeout(this.restoreTimer);
      this.restoreTimer = window.setTimeout(() => {
        this.restoreTimer = 0;
        if (this.actionKey || !this.auto) return;
        if (this.manual) this.go(this.manualMode);
        else this.frameTurn();
      }, CameraDirector.RESULT_HOLD_MS);
      return;
    }
    if (this.restoreTimer || this.manual) return;

    // 3. otherwise: the player whose turn it is (your own turn shows the whole table)
    if (turnBegan || hadPrompt || this.lastKey === '') this.frameTurn();
  }

  /**
   * Seats involved in what's happening between players: an attack (attacker and everyone attacked) or
   * the next spell/ability on the stack that targets another player or their permanents.
   */
  private actionSeats(state: GameState): Set<number> {
    const out = new Set<number>();
    const attacks = state.combat ?? [];
    if (attacks.length && state.activePlayer != null) {
      out.add(state.activePlayer);
      for (const a of attacks) {
        const pid = a.defender?.player ?? (a.defender?.card != null ? state.cards[a.defender.card]?.controller : null);
        if (pid != null) out.add(pid);
      }
      return out;
    }
    for (const item of state.stack) {
      if (item.controller == null) continue;
      const seats = new Set<number>([item.controller]);
      for (const t of item.targets) {
        const pid = t?.player ?? (t?.card != null ? state.cards[t.card]?.controller : t?.stack != null ? state.stack.find((x) => x.id === t.stack)?.controller : null);
        if (pid != null) seats.add(pid);
      }
      if (seats.size > 1) return seats;
    }
    return out;
  }

  /** The player picked a view. */
  choose(mode: ViewMode): void {
    if (!this.multiplayer) return;
    this.manual = true;
    this.manualMode = mode;
    // a view picked mid-action wins until the next action
    this.actionKey = '';
    clearTimeout(this.restoreTimer);
    this.restoreTimer = 0;
    this.go(mode);
  }

  /** Back to automatic framing right away. */
  setAuto(on: boolean): void {
    this.auto = on;
    try {
      localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');
    } catch {
      /* not remembered */
    }
    if (on) {
      this.manual = false;
      this.promptKey = '';
      this.actionKey = '';
      this.frameTurn();
    }
    this.onChange?.();
  }

  focusPlayer(pid: number): void {
    this.choose({ kind: 'seats', players: [pid] });
  }

  showTable(): void {
    this.choose({ kind: 'table' });
  }

  /** The Classic board, on Auto: whether the camera has closed in on others and left this player's panel out of sight. */
  offScreen(pid: number): boolean {
    if (phone.on) return this.multiplayer && !this.reseating && pid !== this.localId && pid !== this.shownOpponent;
    return seating.grid && this.auto && this.multiplayer && !this.reseating && this.mode.kind === 'seats' && !this.mode.players.includes(pid);
  }

  isShowing(pid: number | 'table'): boolean {
    if (phone.on) return pid === this.shownOpponent;
    if (pid === 'table') return this.mode.kind === 'table';
    return this.mode.kind === 'seats' && this.mode.players.length === 1 && this.mode.players[0] === pid;
  }

  private frameTurn(): void {
    const pid = this.activePlayer;
    if (pid == null || pid === this.localId) this.go({ kind: 'table' });
    else this.go({ kind: 'seats', players: [pid] });
  }

  private frameSeats(players: number[]): void {
    // (two of the Classic board's panels take as much room as all of them: nothing to gain by leaving the rest out)
    if (!phone.on && (players.length >= this.frames.length || (seating.grid && players.length > 1))) this.go({ kind: 'table' });
    else this.go({ kind: 'seats', players });
  }

  /** Seats whose cards or player the current prompt lets you pick. */
  private seatsNeeded(state: GameState, sel: Selection, targetable: Set<number>): Set<number> {
    const out = new Set<number>();
    for (const id of sel.cards) {
      const c = state.cards[id];
      if (c?.zone === 'Battlefield' && c.controller != null) out.add(c.controller);
    }
    for (const t of sel.targets) if (t?.player != null) out.add(t.player);
    // includes every possible defender while you declare attackers
    for (const pid of targetable) out.add(pid);
    // choosing among your own permanents only (paying costs, blocking with nothing to block) doesn't move anything
    if (out.size === 1 && out.has(this.localId)) out.clear();
    if (out.size > 0 && state.activePlayer != null && state.combat?.length) out.add(state.activePlayer);
    return out;
  }

  /**
   * The table is closing up into a duel over `seconds`: the camera glides to the duel's view alongside it and
   * stops following the game until reseated().
   */
  reseat(seconds: number): number {
    // framing one seat (turned toward it), the camera first comes back to the whole table, so the table isn't
    // seen spinning while the seats move; returns how long that takes, for the seats to wait
    const lead = this.multiplayer && (this.mode.kind !== 'table' || this.manual) ? 0.8 : 0;
    if (lead) this.stage.setView(this.viewFor({ kind: 'table' }), lead);
    this.reseating = true;
    clearTimeout(this.restoreTimer);
    this.restoreTimer = 0;
    this.manual = false;
    this.actionKey = '';
    this.promptKey = '';
    const end = this.duelView();
    if (lead) window.setTimeout(() => this.reseating && this.stage.setView(end, seconds), lead * 1000);
    else this.stage.setView(end, seconds);
    return lead;
  }

  /** The table is a duel now: the camera is a duel's (the seats and mats as they've become). */
  reseated(state: GameState, localId: number): void {
    this.reseating = false;
    this.upper = null;
    phone.shown = 0;
    this.state = state;
    this.localId = localId;
    this.frames = seatFrames(state, localId);
    this.mode = { kind: 'table' };
    this.lastKey = 'table';
    this.onChange?.();
  }

  private go(mode: ViewMode, duration = 0.95): void {
    if (this.reseating) return;
    const key = mode.kind === 'table' ? 'table' : [...mode.players].sort().join(',');
    const changed = key !== this.lastKey;
    this.mode = mode;
    this.lastKey = key;
    if (phone.on) {
      // whoever of them isn't you; the one already there stays if they're among them
      const others = mode.kind === 'seats' ? mode.players.filter((p) => p !== this.localId) : [];
      if (others.length && !others.includes(this.shownOpponent ?? -1)) this.showOpponent(others[0], duration && 0.38);
      if (changed) this.onChange?.();
      return;
    }
    if (changed || duration === 0) this.stage.setView(this.viewFor(mode), duration);
    if (changed) this.onChange?.();
  }

  private viewFor(mode: ViewMode): CameraView {
    if (mode.kind === 'table' || mode.players.length === 0) {
      if (seating.grid) return this.gridView(this.frames.length);
      return this.fit(this.frames.flatMap((f) => f.corners), 0, 1.24, REGION_TABLE);
    }
    const frames = this.frames.filter((f) => mode.players.includes(f.playerId));
    if (frames.length === 0) return this.viewFor({ kind: 'table' });
    const pts = frames.flatMap((f) => f.corners);
    if (seating.grid) return this.fit(pts, 0, GRID_PITCH, REGION_GRID);
    if (frames.length === 1) {
      // one seat, seen the way a duel shows it (an opponent's cards upright)
      const f = frames[0];
      if (f.local) {
        // your own side sits just above your hand, with some of the table in front of it
        const toCentre = f.center.clone().negate().setY(0).normalize();
        pts.push(f.center.clone().addScaledVector(toCentre, 14));
        // and the band of cards playable from exile below your mat, when there is one
        if (this.bandShown) pts.push(...f.corners.slice(2).map((c) => c.clone().addScaledVector(toCentre, -3.2)));
        return this.fit(pts, f.rotY, 1.2, REGION_LOCAL);
      }
      // an opponent's turn: close in on the cards on their battlefield, so they can be read
      this.framedCount = this.state?.players.find((p) => p.id === f.playerId)?.zones.Battlefield.length ?? -1;
      return this.fit(this.boardPoints(f), f.rotY, 1.2, REGION_SEATS);
    }
    // several seats: whichever direction frames them closest, preferring your own point of view
    const yaws = [0, this.meanAngle(frames.map((f) => f.rotY)), ...frames.map((f) => f.rotY)];
    let best: CameraView | null = null;
    let bestScore = Infinity;
    for (const yaw of new Set(yaws.map((y) => Math.round(y * 1000) / 1000))) {
      const v = this.fit(pts, yaw, 1.22, REGION_SEATS);
      const score = v.dist * (Math.abs(yaw) < 1e-3 ? 1 : 1.12);
      if (score < bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best!;
  }

  /**
   * The area to frame for one opponent's seat: where their battlefield cards come to rest (with a card's
   * margin round each), widened to at least ~60% of their mat so a near-empty board isn't framed huge.
   * Falls back to the seat's whole footprint when there's no state yet.
   */
  private boardPoints(f: SeatFrame): THREE.Vector3[] {
    const state = this.state;
    const player = state?.players.find((p) => p.id === f.playerId);
    if (!state || !player) return f.corners;
    const layout = computeLayout(state, this.localId, { hoveredHand: null, handOrder: [] });
    const pts: THREE.Vector3[] = [];
    for (const id of player.zones.Battlefield) {
      const at = layout.get(id);
      if (!at || at.space !== 'table') continue;
      const m = (CARD_H / 2) * at.scale + 0.4;
      for (const [dx, dz] of [[-m, -m], [m, -m], [m, m], [-m, m]]) pts.push(at.pos.clone().add(new THREE.Vector3(dx, 0, dz)));
    }
    // the seat's own left-right axis, from its footprint corners
    const axis = f.corners[1].clone().sub(f.corners[0]);
    const minHalf = axis.length() * 0.3;
    axis.normalize();
    const mid = pts.length ? pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length) : f.center.clone();
    pts.push(mid.clone().addScaledVector(axis, minHalf), mid.clone().addScaledVector(axis, -minHalf));
    return pts;
  }

  /** Circular mean; opposite seats (no sensible middle) look from your side. */
  private meanAngle(a: number[]): number {
    const x = a.reduce((s, v) => s + Math.cos(v), 0);
    const z = a.reduce((s, v) => s + Math.sin(v), 0);
    if (Math.hypot(x, z) < 1e-3 * a.length) return 0;
    return Math.atan2(z, x);
  }

  /**
   * The closest view from a given direction that fits the points into a screen region:
   * search the distance, then slide the target to centre them, and repeat.
   */
  private fit(points: THREE.Vector3[], yaw: number, pitch: number, region: typeof REGION_TABLE): CameraView {
    pitch -= lowered(this.stage.environment());
    const center = points.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / points.length);
    const view: CameraView = { target: center.clone(), yaw, dist: 60, pitch };
    const rw = region.x1 - region.x0;
    const rh = region.y1 - region.y0;
    const rcx = (region.x0 + region.x1) / 2;
    const rcy = (region.y0 + region.y1) / 2;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const bounds = (v: CameraView) => {
      const pr = this.stage.projectFrom(v, points);
      const xs = pr.map((p) => p.x);
      const ys = pr.map((p) => p.y);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    };
    for (let iter = 0; iter < 5; iter++) {
      let lo = 12;
      let hi = 260;
      for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) / 2;
        const b = bounds({ ...view, dist: mid });
        if (b.x1 - b.x0 <= rw && b.y1 - b.y0 <= rh) hi = mid;
        else lo = mid;
      }
      view.dist = hi;
      const b = bounds(view);
      const halfH = Math.tan(THREE.MathUtils.degToRad(this.stage.camera.fov / 2)) * view.dist;
      const dx = (b.x0 + b.x1) / 2 - rcx;
      const dy = (b.y0 + b.y1) / 2 - rcy;
      view.target.addScaledVector(right, dx * halfH * this.stage.camera.aspect);
      view.target.addScaledVector(forward, (dy * halfH) / Math.sin(pitch));
    }
    return view;
  }
}
