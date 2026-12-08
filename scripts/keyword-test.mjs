// Keyword regression suite: for each keyword, sets up a board on a dev-mode bridge, plays the keyword out the way the
// client would (clicks, targets, payments, dialogs) and checks what happened (life, zones, counters, prompts).
// Usage: node scripts/keyword-test.mjs [port=7791] [filter regex]
// Needs a bridge started with -Dbridge.dev=true (devState), on its own port (never the app's 7777).
const PORT = Number(process.argv[2] ?? 7791);
const FILTER = process.argv[3] ? new RegExp(process.argv[3], 'i') : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- connection
const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
let latest = null;            // the newest update
let events = [];              // events since the test began
const requests = [];          // requests answered during the test, for assertions
let answers = [];             // [{ match: RegExp|fn, value: any|fn }] for the current test
let notices = [];
let gameOver = false;
let declining = false;     // the current test turns down optional payments (echo, ward…) with Cancel
let me = null;

const S0 = (m) => `${m.state.phase} stack=${m.state.stack.length}`;
function send(o) { ws.send(JSON.stringify(o)); }
const GUARDED = new Set(['ok', 'cancel', 'card', 'player', 'stack', 'mana', 'floating']);
/** an answer to the prompt on screen, carrying its number (as the client does), so the bridge drops it if Forge has moved on */
function act(action, extra = {}) {
  if (process.env.TRACE) console.log(`      >> ${action} ${JSON.stringify(extra)}`);
  const input = GUARDED.has(action) && latest?.prompt?.inputId != null ? { input: latest.prompt.inputId } : {};
  send({ type: 'action', action, ...input, ...extra });
}

function label(o) { return typeof o === 'string' ? o : (o?.label ?? o?.text ?? o?.name ?? JSON.stringify(o)); }
function describe(req) {
  const opts = (req.options ?? req.buttons ?? []).map(label);
  return `${req.kind}: ${req.message ?? req.title ?? ''} [${opts.join(' | ')}]`;
}
function defaultAnswer(req) {
  switch (req.kind) {
    case 'confirm': return 0;
    case 'choose': case 'modes': return (req.options ?? []).slice(0, req.allOrNone ? req.max : Math.max(req.min ?? 1, 1)).map((_, i) => i);
    case 'order': return (req.options ?? []).map((_, i) => i);
    case 'number': return req.max ?? req.min ?? 0;
    case 'input': return req.initial ?? '0';
    case 'distribute': return (req.options ?? []).map((o) => o.initial ?? 0);
    default: return null;
  }
}
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (process.env.TRACE && msg.type === 'update') console.log(`      [${msg.seq}] #${msg.prompt.inputId} ${msg.prompt.input} ok=${msg.prompt.ok?.enabled} sel=${JSON.stringify(msg.selection.cards)}/${JSON.stringify(msg.selection.chosen)} ${S0(msg)} "${(msg.prompt.message ?? '').replace(/\n/g, ' ').slice(0, 70)}" ${msg.events.map((e) => e.event).join(',')}`);
  if (msg.type === 'gameStarted') me = msg.you[0];
  if (msg.type === 'notice') { notices.push(msg); if (msg.kind === 'gameFinished') gameOver = true; }
  if (msg.type === 'update') {
    // the state carries only the cards that changed: keep the rest from before
    if (latest && latest.state.cards !== msg.state.cards) msg.state.cards = Object.assign(latest.state.cards, msg.state.cards);
    latest = msg;
    events.push(...msg.events);
    if (msg.state.gameOver) gameOver = true;
  }
  if (msg.type === 'request') {
    const text = describe(msg);
    let value;
    const hit = answers.find((a) => (typeof a.match === 'function' ? a.match(msg) : a.match.test(text)));
    if (hit) {
      value = typeof hit.value === 'function' ? hit.value(msg) : hit.value;
      if (hit.once) answers = answers.filter((a) => a !== hit);
    } else value = defaultAnswer(msg);
    requests.push({ ...msg, text, answered: value });
    if (process.env.VERBOSE) console.log('    ? ' + text + ' -> ' + JSON.stringify(value));
    if (process.env.REQJSON) console.log('    REQ ' + JSON.stringify({ ...msg, cardData: undefined, options: (msg.options ?? []).map((o) => (typeof o === 'object' ? { label: o.label, card: o.card } : o)) }));
    setTimeout(() => send({ type: 'response', id: msg.id, value }), 30);
  }
};

// ---------------------------------------------------------------- reading the game
const S = () => latest.state;
const P = () => latest.prompt;
const sel = () => latest.selection;
const meP = () => S().players.find((p) => p.id === me);
const aiP = () => S().players.find((p) => p.id !== me);
const cards = () => Object.values(S().cards);
/** where each card is, by the players' zone lists (the truth: a board set up from scratch drops cards without a word) */
function located() {
  const out = new Map();
  for (const p of S().players) for (const [z, ids] of Object.entries(p.zones)) if (Array.isArray(ids)) for (const id of ids) out.set(id, z);
  for (const it of S().stack ?? []) if (it.source != null && !out.has(it.source)) out.set(it.source, 'Stack');
  return out;
}
function all(name, { zone, mine } = {}) {
  const where = located();
  return [...where.keys()].map((id) => S().cards[id]).filter((c) => c && c.name === name && (!zone || where.get(c.id) === zone)
    && (mine == null || (c.controller === me) === mine));
}
function find(name, opts = {}) { return all(name, opts)[0]; }
function zoneOf(player, zone) { return (player.zones[zone] ?? []).map((id) => S().cards[id]).filter(Boolean); }
const COUNTER_NAMES = { P1P1: '+1/+1', M1M1: '-1/-1' };
const counter = (c, kind) => { const k = c?.counters ?? {}; return k[kind] ?? k[COUNTER_NAMES[kind]] ?? k[kind.toUpperCase()] ?? Object.entries(k).find(([n]) => n.toLowerCase() === kind.toLowerCase())?.[1] ?? 0; };
const priority = () => P().input === 'InputPassPriority' && P().ok?.enabled;

async function until(pred, ms = 8000, what = 'condition') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (latest && pred()) return true; } catch { /* mid-update */ }
    await sleep(60);
  }
  throw new Error(`timed out waiting for ${what} (prompt: ${P()?.input} "${(P()?.message ?? '').replace(/\n/g, ' ').slice(0, 90)}")`);
}
/** quiet: no new update for `ms` */
async function settle(ms = 500) {
  let seq = latest?.seq, t = Date.now();
  while (Date.now() - t < ms) { await sleep(50); if (latest?.seq !== seq) { seq = latest.seq; t = Date.now(); } }
}

// ---------------------------------------------------------------- doing things
const BASE = { humanlife: 20, ailife: 20 };
/** back to a priority prompt of ours, whatever was left open: attacks and blocks declared empty, choices cancelled */
async function home() {
  for (let i = 0; i < 40; i++) {
    if (gameOver) return;
    if (latest && priority()) return;
    const p = latest?.prompt;
    if (!p) { await sleep(200); continue; }
    if (p.input === 'InputAttack') {
      // creatures that must attack (Ulamog's Crusher) are declared, or Forge won't take the attack
      for (const m of p.mustAttack ?? []) if (!S().cards[m.card]?.attacking) { act('card', { id: m.card, button: 1 }); await settle(300); }
      act('ok');
    } else if (p.input === 'InputBlock') act('ok');
    else if (p.cancel?.enabled) act('cancel');
    else if (!(await answerBoard())) await sleep(300);
    await settle(300);
  }
}
async function setup(lines) {
  const o = { ...BASE, ...lines };
  const text = [
    `humanlife=${o.humanlife}`, `ailife=${o.ailife}`, `turn=${o.turn ?? 5}`,
    `activeplayer=${o.active ?? 'human'}`, `activephase=${o.phase ?? 'MAIN1'}`,
    // a Tormod's Crypt: always something the player could do, so Forge's "pass when there's nothing to do" doesn't
    // carry the game on past the moment a test looks at (the AI recasting what a test bounced, say)
    `humanbattlefield=${[o.human, o.stopper === false ? '' : 'Tormod\'s Crypt'].filter(Boolean).join(';')}`, `humanhand=${o.hand ?? ''}`, `humangraveyard=${o.grave ?? ''}`,
    `humanlibrary=${o.library ?? 'Plains;Plains;Plains;Plains;Plains;Plains'}`, `humanexile=${o.exile ?? ''}`,
    `aibattlefield=${o.ai ?? ''}`, `aihand=${o.aihand ?? ''}`, `aigraveyard=${o.aigrave ?? ''}`,
    `ailibrary=${o.ailibrary ?? 'Plains;Plains;Plains;Plains;Plains;Plains'}`, `aiexile=`,
    `removesummoningsickness=${o.sick ? 'false' : 'true'}`,
    ...(o.extra ?? []),
  ].join('\n');
  await home();
  send({ type: 'devState', text });
  await sleep(1700);
  await until(() => latest.prompt.input != null, 6000, 'the board to be set up');
  await settle(300);
  events = [];
}

async function click(id, button = 1) { act('card', { id, button }); await settle(350); }
async function target(t) {
  if (typeof t === 'object' && t.player != null) act('player', { id: t.player, button: 1 });
  else act('card', { id: t, button: 1 });
  await settle(350);
}

/** a prompt on the board that isn't priority (a choice made by clicking): targets prefer the opponent, else the first offered */
async function answerBoard() {
  const p = P();
  if (p.input === 'InputSelectTargets') {
    const ts = sel().targets;
    const opp = ts.find((t) => t.player != null && t.player !== me);
    if (opp) { await target(opp); return true; }
    // a card target: the opponent's first (most targeted effects are harmful), else the first offered
    const open = sel().cards.filter((id) => !sel().chosen.some((x) => x.card === id));
    const c = open.find((id) => S().cards[id]?.controller !== me) ?? open[0];
    if (c != null) { await target(c); return true; }
    if (ts.length) { await target(ts[0]); return true; }
    if (p.ok?.enabled) { act('ok'); await settle(300); return true; }
    return false;
  }
  if (p.input?.startsWith('InputSelect') || p.input === 'InputConfirm' || p.input === 'InputProliferate') {
    // as a player would: pick something before OK (a cost's OK with nothing picked backs out of the spell)
    const pick = sel().cards.find((id) => !sel().chosen.some((x) => x.card === id));
    if (pick != null && !sel().chosen.length) { act('card', { id: pick, button: 1 }); await settle(300); return true; }
    if (p.ok?.enabled) { act('ok'); await settle(300); return true; }
    if (pick != null) { act('card', { id: pick, button: 1 }); await settle(300); return true; }
    if (sel().targets.length) { await target(sel().targets[0]); return true; }
    return false;
  }
  if (p.input?.startsWith('InputPayMana')) {
    if (declining && p.cancel?.enabled) { act('cancel'); await settle(300); return true; }
    if (p.ok?.enabled) { act('ok'); await settle(300); return true; }
    if (p.lifePay) { act('player', { id: me, button: 1 }); await settle(300); return true; }
    if (p.cancel?.enabled && S().stack.length) { act('cancel'); await settle(300); return true; }
    return false;
  }
  if (p.input === 'InputAttack' || p.input === 'InputBlock') return false;
  if (p.ok?.enabled && !priority()) { act('ok'); await settle(300); return true; }
  return false;
}

const AI = () => ({ player: aiP().id });
const ME = () => ({ player: me });

/**
 * Plays a spell or ability: clicks the card, then answers what Forge asks on the board: targets (in order),
 * payment (Auto), confirmation. Stops at the next priority prompt (the spell on the stack) or when stuck.
 */
/**
 * convoke: on the convoke / improvise prompt, 'manual' taps what's offered one at a time, 'auto' presses Auto (the
 * bridge picks), 'none' presses Mana only. onPrompt: called with each prompt met on the way, for assertions.
 */
async function play(id, { targets = [], button = 1, pay = 'auto', tap = [], convoke = 'manual', onPrompt } = {}) {
  if (id == null) throw new Error('no such card to play');
  await click(id, button);
  let queue = [...targets];
  const convoked = new Set();
  for (let i = 0; i < 40; i++) {
    await settle(250);
    const p = P();
    if (priority()) return;
    onPrompt?.(p);
    // with nothing more they could do, the player passes priority by themselves and the game moves on (to
    // declaring attackers, say): that's where the play ends, not something to answer
    if (p.input === 'InputAttack' || p.input === 'InputBlock') return;
    if (p.input === 'InputSelectTargets') {
      if (queue.length) { await target(queue.shift()); continue; }
      if (p.ok?.enabled) { act('ok'); continue; }
      // targets the test didn't name (a copy's, a cast trigger's): the opponent if allowed, else the first offered
      if (await answerBoard()) continue;
      throw new Error('asked for a target nobody gave: ' + p.message);
    }
    if (p.input?.startsWith('InputPayMana')) {
      if (tap.length) { await click(tap.shift()); continue; }
      if (p.ok?.enabled) { act('ok'); continue; }
      if (p.lifePay) { act('player', { id: me, button: 1 }); continue; }
      // a cost that can't be paid (a ward or "unless" cost with the mana gone): declined, as a player would
      if (p.cancel?.enabled && S().stack.length) { act('cancel'); continue; }
      throw new Error('payment stuck: ' + p.message.replace(/\n/g, ' ') + ` (cancel: ${JSON.stringify(p.cancel)})`);
    }
    if (p.input === 'InputSelectCardsForConvokeOrImprovise' && !tap.length && convoke !== 'manual') {
      if (!p.ok?.enabled) continue;
      act(convoke === 'auto' ? 'ok' : 'cancel');
      await settle(400);
      continue;
    }
    if (p.input === 'InputSelectCardsForConvokeOrImprovise' && !tap.length) {
      // convoke / improvise: tap what's offered, one at a time, until the cost is covered (OK) or nothing is left
      const next = sel().cards.find((id) => !sel().chosen.some((c) => c.card === id) && !S().cards[id]?.tapped);
      if (next != null && !convoked.has(next)) { convoked.add(next); await click(next); continue; }
      if (p.ok?.enabled) { act('ok'); continue; }
    }
    if (p.input === 'InputSelectCardsFromList' || p.input === 'InputSelectCardsForConvokeOrImprovise' || p.input?.startsWith('InputSelect')) {
      if (tap.length) { await click(tap.shift()); continue; }
      if (queue.length) { await target(queue.shift()); continue; }
      if (await answerBoard()) continue;
      throw new Error(`stuck at ${p.input}: ${p.message.replace(/\n/g, ' ')}`);
    }
    if (p.input === 'InputConfirm' || p.input === 'InputPayment') { act('ok'); continue; }
    if (p.input && p.input !== 'InputPassPriority' && await answerBoard()) continue;
  }
  throw new Error(`play didn't finish: ${P().input} ${P().message}`);
}

/** passes priority until the stack is empty again (everything on it resolved), answering prompts on the way */
async function resolve(maxPasses = 16) {
  for (let i = 0; i < maxPasses; i++) {
    await settle(300);
    if (!S().stack.length && priority()) return;
    if (!S().stack.length && (P().input === 'InputAttack' || P().input === 'InputBlock')) return; // passed on by itself
    if (priority()) { act('ok'); await settle(400); continue; }
    if (P().input === 'InputAttack' || P().input === 'InputBlock') { act('ok'); continue; }
    if (await answerBoard()) continue;
    await sleep(300);
  }
  if (S().stack.length) throw new Error('stack never emptied: ' + S().stack.map((s) => s.text).join(' / '));
  if (!priority() && P().input !== 'InputAttack' && P().input !== 'InputBlock') throw new Error(`stuck after resolving at ${P().input}: ${(P().message ?? '').replace(/\n/g, ' ').slice(0, 100)}`);
}

async function cast(name, opts = {}) {
  const c = find(name, { zone: opts.zone ?? 'Hand', mine: true });
  if (!c) throw new Error(`${name} not in ${opts.zone ?? 'Hand'}`);
  await play(c.id, opts);
  if (opts.noResolve) return;
  await resolve();
}

/** from a main phase with an empty stack: into combat, declaring the given attackers, through to the second main phase */
async function attack(names, { blocks, beforeDamage } = {}) {
  await until(() => priority() || P().input === 'InputAttack', 6000, 'priority before combat');
  if (P().input !== 'InputAttack') act('ok');
  await until(() => P().input === 'InputAttack' || /postcombat|end of turn/i.test(P().message), 8000, 'the attack prompt');
  if (P().input !== 'InputAttack') throw new Error('no attack prompt (nothing could attack?)');
  for (const n of names) {
    const c = typeof n === 'number' ? S().cards[n] : find(n, { zone: 'Battlefield', mine: true });
    if (!c) throw new Error('no attacker ' + n);
    await click(c.id);
  }
  act('ok');
  await settle(500);
  if (beforeDamage) await beforeDamage();
  await toMain2();
}

/** passes priority until the second main phase (or end of turn), answering prompts like resolve() */
async function toMain2(max = 24) {
  for (let i = 0; i < max; i++) {
    await settle(350);
    if (S().phase === 'MAIN2' && priority() && !S().stack.length) return;
    if (S().activePlayer !== me) return;
    if (priority()) { act('ok'); continue; }
    await answerBoard();
  }
}

/** the AI is attacking (set up with |Attacking in COMBAT_DECLARE_ATTACKERS): block as given ([[blocker, attacker]...]), then to its second main */
async function defend(pairs = []) {
  // to the block prompt; none comes when nothing can block (Forge skips the step), so stop once blockers are past
  const past = () => ['COMBAT_FIRST_STRIKE_DAMAGE', 'COMBAT_DAMAGE', 'COMBAT_END', 'MAIN2', 'END_OF_TURN', 'CLEANUP'].includes(S().phase) || S().activePlayer === me;
  for (let i = 0; i < 24 && P().input !== 'InputBlock' && !past(); i++) {
    if (priority()) act('ok');
    await settle(350);
  }
  if (P().input === 'InputBlock') for (const [b, a] of pairs) {
    const bc = typeof b === 'number' ? S().cards[b] : find(b, { zone: 'Battlefield', mine: true });
    const ac = typeof a === 'number' ? S().cards[a] : find(a, { zone: 'Battlefield', mine: false });
    await click(ac.id);
    await click(bc.id);
  }
  if (P().input === 'InputBlock') act('ok');
  await settle(500);
  for (let i = 0; i < 20; i++) {
    await settle(350);
    if (S().phase === 'MAIN2' || S().phase === 'END_OF_TURN' || S().phase === 'CLEANUP') return;
    if (S().activePlayer === me) return;
    if (priority()) { act('ok'); continue; }
    await answerBoard();
  }
}

/** passes priority on an empty stack until the phase named (e.g. 'UPKEEP' of the next player's turn) */
async function passUntil(pred, max = 60) {
  for (let i = 0; i < max; i++) {
    await settle(300);
    if (pred()) return;
    if (priority()) act('ok');
    else await answerBoard();
  }
  throw new Error('never reached the expected point (turn of ' + S().activePlayer + ', phase ' + S().phase + ', ' + P().input + ')');
}

// ---------------------------------------------------------------- assertions
class Fail extends Error {}
function expect(cond, what) { if (!cond) throw new Fail(what); }
function eq(actual, wanted, what) { if (actual !== wanted) throw new Fail(`${what}: expected ${wanted}, got ${actual}`); }
const asked = (re) => requests.find((r) => re.test(r.text));

// ---------------------------------------------------------------- the tests
const T = [];
const test = (name, fn) => T.push({ name, fn });
import('./keyword-cases.mjs').then(async (mod) => {
  mod.default({ decline: () => { declining = true; }, answerBoard, test, setup, cast, play, resolve, attack, defend, toMain2, passUntil, click, target, act, settle, until,
    find, all, zoneOf, counter, meP, aiP, S, P, sel, AI, ME, expect, eq, asked, requests: () => requests, events: () => events,
    answer: (match, value, once = true) => answers.push({ match, value, once }), priority, notices: () => notices, sleep, over: () => gameOver });
  await new Promise((r) => (ws.readyState === 1 ? r() : (ws.onopen = r)));
  await startGame();
  const results = [];
  for (const t of T) {
    if (FILTER && !FILTER.test(t.name)) continue;
    answers = []; requests.length = 0; notices = []; declining = false;
    if (gameOver) await startGame();
    const t0 = Date.now();
    let status = 'PASS', detail = '';
    try { await t.fn(); } catch (e) { status = e instanceof Fail ? 'FAIL' : 'ERROR'; detail = e.message; }
    const asks = requests.map((r) => r.text.slice(0, 110)).join(' || ');
    results.push({ name: t.name, status, detail, asks });
    console.log(`${status.padEnd(5)} ${t.name}${detail ? '  — ' + detail : ''}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    if (status !== 'PASS' && asks) console.log('      dialogs: ' + asks);
    await home();
  }
  const bad = results.filter((r) => r.status !== 'PASS');
  console.log(`\n${results.length - bad.length}/${results.length} passed`);
  if (process.env.JSON_OUT) (await import('node:fs')).writeFileSync(process.env.JSON_OUT, JSON.stringify(results, null, 1));
  process.exit(bad.length ? 1 : 0);
});

async function startGame() {
  gameOver = false;
  latest = null;
  send({ type: 'start', format: 'constructed', players: 2 });
  // through the coin toss and mulligans to our own main phase
  for (let i = 0; i < 300; i++) {
    await sleep(200);
    if (!latest) continue;
    const p = latest.prompt;
    if (p.input === 'InputSelectEntitiesFromList' && /coin|toss|play first|go first/i.test(p.message)) { act('player', { id: me, button: 1 }); continue; }
    if (p.input === 'InputPassPriority' && p.ok?.enabled) return;
    if (p.ok?.enabled) act('ok');
  }
  throw new Error('the game never got going');
}
