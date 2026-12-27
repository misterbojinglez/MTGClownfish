// Plays a game in the iPhone app by itself, through the page (ios/test/run.sh). It plays what it can, passes otherwise,
// and says in the app's log how it goes. GAME and TURNS are filled in by run.sh.
(() => {
  const log = (m) => webkit.messageHandlers.engine.postMessage('log ' + m);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let frames = 0, slow = 0, last = performance.now();
  const frame = (t) => { frames++; if (t - last > 50) slow++; last = t; requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  const click = (e) => { log('click ' + (e.textContent || e.className).trim().slice(0, 60)); e.click(); };
  const shown = (e) => e.getClientRects().length > 0;
  const run = async () => {
    const card = [...document.querySelectorAll('.menu-card')].find((b) => b.querySelector('.menu-title').textContent === GAME);
    if (!card) return log('no menu');
    click(card);
    await wait(1800);
    log('setup: ' + document.querySelector('.overlay.setup')?.innerText.replace(/\s+/g, ' ').slice(0, 400));
    await wait(1500);
    click([...document.querySelectorAll('.overlay.setup .main-btn')].pop());
    const { table, bridge } = __debug;
    const began = performance.now(), tried = new Set();
    let turn = -1, stuck = 0, key = '';
    for (;;) {
      await wait(700);
      const s = table.state;
      if (!s) { if (performance.now() - began > 90000) return log('no game after 90 s'); continue; }
      if (s.turn !== turn) {
        const secs = (performance.now() - began) / 1000;
        log(`turn ${s.turn} at ${secs.toFixed(0)} s, ${(frames / Math.max(1, secs)).toFixed(0)} frames/s so far, ${slow} slow frames, queue ${JSON.stringify(__debug.queue())}, life ${s.players.map((p) => p.name + ' ' + p.life).join(', ')}`);
        turn = s.turn;
        tried.clear();
      }
      if (s.gameOver) return log('GAME OVER, winner ' + s.winner);
      if (turn > TURNS) return log('DONE');
      const modal = [...document.querySelectorAll('.modal')].filter(shown).pop();
      const p = table.prompt, sel = table.selection, now = JSON.stringify([s.turn, s.phase, p?.message, p?.inputId, s.stack.length, !!modal]);
      stuck = now === key ? stuck + 1 : 0;
      key = now;
      if (stuck === 25) log(`stuck? ${now} main "${document.querySelector('.ph-act')?.textContent}" modal ${modal?.innerText.slice(0, 200)}`);
      if (modal) {
        const go = [...modal.querySelectorAll('.main-btn')].find((b) => !b.disabled && shown(b));
        const option = [...modal.querySelectorAll('.choice-item, .choice-cards > *')].find((b) => shown(b) && !b.matches('.chosen, .on, .selected, .picked'));
        if (go && !(stuck % 4 === 3 && option)) click(go);
        else if (option) click(option);
        continue;
      }
      if (!p) continue;
      const me = s.players.find((x) => x.id === table.localId);
      const mine = (sel.actionable ?? []).find((id) => !tried.has(id) && (me.zones.Hand.includes(id) || me.zones.Command.includes(id)));
      if (p.input === 'InputPassPriority' && s.activePlayer === table.localId && !s.stack.length && mine != null) {
        tried.add(mine);
        log(`play ${s.cards[mine]?.name}`);
        bridge.act({ action: 'card', id: mine });
        continue;
      }
      if (p.ok?.enabled) { bridge.act({ action: 'ok' }); continue; }
      const pick = sel.cards.find((id) => !sel.chosen.some((c) => c.card === id));
      if (pick != null) bridge.act({ action: 'card', id: pick });
      else if (sel.targets?.[0]?.player != null) bridge.act({ action: 'player', id: sel.targets[0].player });
      else if (stuck > 6 && p.cancel?.enabled) bridge.act({ action: 'cancel' });
    }
  };
  run().catch((e) => log('autoplay failed: ' + (e.stack ?? e)));
})()
