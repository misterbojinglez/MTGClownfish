import { native, NativeLink } from './native';
import { type Action, type DeckInfo, type GameplanInfo, type PreconInfo, PROTOCOL, type SeatDeckSpec, type ServerMsg } from './protocol';

type Listener = (msg: ServerMsg) => void;

const TOKEN_KEY = 'mtg-tabletop.token';
const NAME_KEY = 'mtg-tabletop.playerName';

/** This browser's identity: sent in every hello, so a dropped connection gets its seat (and game) back. */
export function playerToken(): string {
  try {
    let t = localStorage.getItem(TOKEN_KEY);
    if (!t || !/^[A-Za-z0-9_-]{16,64}$/.test(t)) {
      const bytes = crypto.getRandomValues(new Uint8Array(18));
      t = Array.from(bytes, (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b % 64]).join('');
      localStorage.setItem(TOKEN_KEY, t);
    }
    return t;
  } catch {
    // no storage (private window): one identity for this page
    return (playerToken as unknown as { t?: string }).t ??= Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => (b % 36).toString(36)).join('');
  }
}

/** The name you play under online. */
export function playerName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setPlayerName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.trim().slice(0, 24));
  } catch {
    /* not remembered */
  }
}

/** WebSocket link to the Forge bridge. Reconnects quietly while the bridge boots. */
export class Bridge {
  private ws: WebSocket | NativeLink | null = null;
  private listeners: Listener[] = [];
  private statusListeners: ((connected: boolean) => void)[] = [];
  connected = false;
  private deckSeq = 0;
  private readonly deckWaiters = new Map<number, (info: DeckInfo) => void>();
  private readonly planWaiters = new Map<number, (info: GameplanInfo) => void>();
  private readonly preconWaiters = new Map<string, ((decks: PreconInfo[]) => void)[]>();
  private readonly precons = new Map<string, PreconInfo[]>();

  private closedListeners: ((reason: string) => void)[] = [];
  /** a game through the relay that's gone for good: stop reconnecting */
  private stopped = false;
  private retries = 0;
  /** the iPhone app's engine takes a while to load, and the menus don't wait for it: what was asked of it meanwhile */
  private readonly held: string[] = [];
  /** the iPhone app's line to its own engine, kept while it's in a friend's game */
  private engine: NativeLink | null = null;
  /** in a friend's game, or on the way into one */
  away = false;
  /** whether the friend's computer has answered yet */
  private heard = false;
  private lastHeard = 0;
  /** why the host let you go */
  private farewell = '';
  private retry = 0;

  constructor(private url = 'ws://127.0.0.1:7777') {}

  /** Join a friend's game: from here on the page talks to their computer, through the relay. */
  join(url: string): void {
    this.away = true;
    this.heard = false;
    this.farewell = '';
    this.switchTo(url);
  }

  /** Leave a friend's game for good. The iPhone app goes back to its own engine, which has been there all along. */
  leaveJoined(): void {
    if (!this.away) return;
    this.stopped = true;
    this.drop();
    if (!native) return;
    this.away = false;
    this.switchTo(this.url);
  }

  private drop(): void {
    clearTimeout(this.retry);
    const old = this.ws;
    this.ws = null;
    if (old && old !== this.engine) {
      old.onclose = null;
      old.onmessage = null;
      old.close();
    }
  }

  private switchTo(url: string): void {
    this.drop();
    this.url = url;
    this.stopped = false;
    this.retries = 0;
    // (another engine, with precons of its own)
    this.precons.clear();
    this.connect();
  }

  /**
   * The page is looked at again. A phone puts a page to sleep in the background, and its connection may have died
   * without a word: ask, and connect anew if no answer comes. The seat is kept meanwhile (the hello's token).
   */
  wake(): void {
    if (!this.away || this.stopped) return;
    const ws = this.ws;
    if (ws?.readyState === WebSocket.CONNECTING) return;
    if (ws?.readyState !== WebSocket.OPEN) return this.again();
    const since = this.lastHeard;
    ws.send(JSON.stringify({ type: 'ping' }));
    setTimeout(() => {
      if (this.ws === ws && this.lastHeard === since) this.again();
    }, 3000);
  }

  private again(): void {
    this.drop();
    this.setConnected(false);
    this.retries = 0;
    this.connect();
  }

  /** Called when the relay says the game is gone (no such code, the host closed it): no more reconnecting. */
  onClosed(l: (reason: string) => void): void {
    this.closedListeners.push(l);
  }

  connect(): void {
    if (this.stopped) return;
    clearTimeout(this.retry);
    const own = native && !this.away;
    if (own && this.engine) {
      // back from a friend's game
      this.ws = this.engine;
      this.setConnected(this.engine.readyState === WebSocket.OPEN);
      return;
    }
    const ws = own ? (this.engine = new NativeLink()) : new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      // who this is: a returning token gets its seat (and its game) back
      ws.send(JSON.stringify({ type: 'hello', token: playerToken(), name: playerName(), protocol: PROTOCOL }));
      if (ws === this.engine) for (const text of this.held.splice(0)) ws.send(text);
      if (this.ws === ws) this.setConnected(true);
    };
    ws.onclose = (ev: { code: number; reason: string }) => {
      if (this.ws !== ws) return;
      this.setConnected(false);
      if (ev.code === 4404 || ev.code === 4403) return this.gone(ev.reason || 'That game has closed.');
      // (let go by the host, who has usually said why)
      if (this.away && ev.code === 1000) return this.gone(this.farewell || 'The host closed the game, or gave your seat away.');
      // the bridge booting, the host reconnecting (4000) or away (4001): keep trying, gently
      this.retries++;
      // (a game never reached is given up on, so nobody is left looking at "Joining…")
      if (this.away && !this.heard && this.retries > 5) return this.gone(ev.code === 4001 ? 'The host is away. Try again when they’re back.' : 'That game couldn’t be reached. Check your connection and try again.');
      this.retry = window.setTimeout(() => this.connect(), Math.min(5000, 600 * this.retries));
    };
    ws.onerror = () => ws.close();
    ws.onmessage = (ev: { data: unknown }) => {
      // (what the app's own engine says while you're in a friend's game is nothing to do with it)
      if (this.ws !== ws) return;
      // (heard from, not just let in: the relay opens a line even to a host who's away, and closes it again)
      this.retries = 0;
      this.heard = true;
      this.lastHeard = performance.now();
      const msg = JSON.parse(ev.data as string) as ServerMsg;
      if (msg.type === 'lobbyClosed') this.farewell = msg.reason;
      // deck checks answer the setup screen directly, outside the game's message queue
      if (msg.type === 'deckInfo') {
        this.deckWaiters.get(msg.id)?.(msg);
        this.deckWaiters.delete(msg.id);
        return;
      }
      if (msg.type === 'gameplan') {
        this.planWaiters.get(msg.id)?.(msg);
        this.planWaiters.delete(msg.id);
        return;
      }
      if (msg.type === 'precons') {
        this.precons.set(msg.format, msg.decks);
        for (const w of this.preconWaiters.get(msg.format) ?? []) w(msg.decks);
        this.preconWaiters.delete(msg.format);
        return;
      }
      for (const l of this.listeners) l(msg);
    };
  }

  /** No such game, or not any more. */
  private gone(reason: string): void {
    this.leaveJoined();
    this.stopped = !native;
    for (const l of this.closedListeners) l(reason);
  }

  private setConnected(v: boolean): void {
    this.connected = v;
    for (const l of this.statusListeners) l(v);
  }

  onMessage(l: Listener): void {
    this.listeners.push(l);
  }

  onStatus(l: (connected: boolean) => void): void {
    this.statusListeners.push(l);
  }

  private send(obj: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
    else if (native && !this.away) this.held.push(JSON.stringify(obj));
  }

  // ---- online lobby ----

  /** Open an online lobby (this computer hosts; the relay gives it a code). */
  hostLobby(format: 'constructed' | 'commander', players: number, name: string): void {
    this.send({ type: 'hostLobby', format, players, name });
  }

  /** Your own seat in the lobby: its deck (and what to show for it), your readiness, your name. */
  lobbySeat(update: { deck?: SeatDeckSpec | null; info?: unknown; ready?: boolean; name?: string }): void {
    this.send({ type: 'lobbySeat', ...update });
  }

  /** Host only: the table (format, seats) and the AI seats' decks and gameplans. */
  lobbyConfig(update: Record<string, unknown>): void {
    this.send({ type: 'lobbyConfig', ...update });
  }

  /** Host only: start the game. */
  lobbyStart(apiKey?: string): void {
    this.send({ type: 'lobbyStart', ...(apiKey ? { apiKey } : {}) });
  }

  /** Leave the lobby (the host closes it). */
  leaveLobby(): void {
    this.send({ type: 'leaveLobby' });
  }

  /** deck: optional "4 Forest" per line list for the local player (others get precons) */
  /** names: what to call each seat (index 0 is you; opponents can be named) */
  /** Stop the current game (leaving for the main menu). */
  endGame(): void {
    this.send({ type: 'endGame' });
  }

  /** Restart the game with the same seats and decks (put to a vote when other people are playing). */
  restart(): void {
    this.send({ type: 'restart' });
  }

  /** Answer a restart vote. */
  restartVote(agree: boolean): void {
    this.send({ type: 'restartVote', agree });
  }

  /** apiKey: the player's Claude API key, for opponents' gameplans not yet turned into AI settings */
  /** skill: how savvy the AI opponents are (the bridge's default when left out) */
  start(format: 'constructed' | 'commander', players: number, deck?: string, decks?: (SeatDeckSpec | null)[], names?: string[], apiKey?: string, talk = false, skill?: string): void {
    this.send({ type: 'start', format, players, ...(deck ? { deck } : {}), ...(decks ? { decks } : {}), ...(names ? { names } : {}), ...(apiKey ? { apiKey } : {}), ...(talk ? { talk } : {}), ...(skill ? { skill } : {}) });
  }

  /** Always pass (or stop passing) when an ability with this key is on the Stack. */
  autoYield(key: string, on: boolean): void {
    this.send({ type: 'autoYield', key, on });
  }

  /** Always answer this optional trigger yes, no, or ask again. */
  triggerDecision(key: string, decision: 'accept' | 'decline' | 'ask'): void {
    this.send({ type: 'triggerDecision', key, decision });
  }

  /** Forget every remembered answer at the current scope. */
  autoDecisionsClear(): void {
    this.send({ type: 'autoDecisionsClear' });
  }

  /** Stop repeating the loop. */
  loopStop(): void {
    this.send({ type: 'loopStop' });
  }

  /** Say something to the table (Tabletalk). */
  talk(text: string): void {
    this.send({ type: 'talk', text });
  }

  /** Answer a deal offered to you. */
  answerOffer(id: number, accept: boolean): void {
    this.send({ type: 'offer', id, accept });
  }

  /**
   * Turn an opponent's plain-language gameplan into AI settings (one Claude request on the bridge, then cached
   * there) and get back how the AI will read it. Can take a minute the first time.
   */
  compileGameplan(spec: SeatDeckSpec, format: 'constructed' | 'commander', gameplan: string, apiKey?: string): Promise<GameplanInfo> {
    const id = ++this.deckSeq;
    return new Promise((resolve) => {
      this.planWaiters.set(id, resolve);
      this.send({ type: 'compileGameplan', id, spec, format, gameplan, ...(apiKey ? { apiKey } : {}) });
      setTimeout(() => {
        if (!this.planWaiters.has(id)) return;
        this.planWaiters.delete(id);
        resolve({ type: 'gameplan', id, ok: false, error: 'The rules engine did not answer in time. Try again.' });
      }, 300000);
    });
  }

  /** Forge's precon decks for a format (fetched once, then remembered). */
  listPrecons(format: 'constructed' | 'commander'): Promise<PreconInfo[]> {
    const have = this.precons.get(format);
    if (have) return Promise.resolve(have);
    return new Promise((resolve) => {
      const waiting = this.preconWaiters.get(format);
      if (waiting) return waiting.push(resolve);
      this.preconWaiters.set(format, [resolve]);
      this.send({ type: 'listPrecons', format });
      setTimeout(() => {
        const w = this.preconWaiters.get(format);
        if (!w) return;
        this.preconWaiters.delete(format);
        w.forEach((f) => f([]));
      }, 30000);
    });
  }

  /** Ask the engine to read a pasted deck list (Moxfield, MTGA, MTGO or plain text). */
  validateDeck(list: string, format: 'constructed' | 'commander', commanders?: string[]): Promise<DeckInfo> {
    const id = ++this.deckSeq;
    return new Promise((resolve) => {
      this.deckWaiters.set(id, resolve);
      this.send({ type: 'validateDeck', id, list, format, ...(commanders?.length ? { commanders } : {}) });
      setTimeout(() => {
        if (!this.deckWaiters.has(id)) return;
        this.deckWaiters.delete(id);
        resolve({ type: 'deckInfo', id, ok: false, needsCommander: false, unknown: [], warnings: [], candidates: [], problem: 'The rules engine did not answer' });
      }, 20000);
    });
  }

  /**
   * The prompt the player is looking at. The client animates a beat behind Forge, so prompt answers carry
   * it and the bridge drops any that arrive after Forge has moved on to a different prompt.
   */
  shownInput: number | undefined;

  act(a: Action, input = this.shownInput): void {
    this.send({ type: 'action', ...a, ...(input != null ? { input } : {}) });
  }

  /** How the player wants the table to behave; sent on connecting, at each game, and on every change. */
  options(options: Record<string, unknown>): void {
    this.send({ type: 'options', options });
  }

  respond(id: number, value: unknown): void {
    this.send({ type: 'response', id, value });
  }
}
