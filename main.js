/* main.js - board UI, map, game flow and story runner. */
(() => {
  'use strict';

  // ------------------------------------------------------------------ config
  const CONFIG = {
    assetPath: 'assets/',     // folder holding board.png, wk.png, bb.png, martin.png ...
    pieceExt: 'png',
    boardFile: 'board.png',
    showCoords: true,         // set false if board.png already has a1-h8 letters/numbers drawn on it
    aiDelayMs: 450,           // pause before the opponent moves
    moveAnimMs: 160,
    logAnchor: 0.55,          // where the newest line sits in the log: 0 = top, 0.5 = centre, 1 = bottom
  };

  const UI = Object.assign({
    mapTitle: 'Kingdom Map', mapNext: 'Up next', startBattle: 'Start battle',
    tryAgain: 'Try again', viewBoard: 'View current board', backToMap: 'Back to map',
  }, STORY.ui);

  const $ = id => document.getElementById(id);
  const stageEl = $('stage'), mapEl = $('map'), mapViewEl = $('map-view');
  const boardEl = $('board'), logEl = $('log'), tabEl = $('btn-viewboard');
  const PLAYER = STORY.player.color;
  const GLYPH = { k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F' };
  const CODES = ['w', 'b'].flatMap(c => ['k', 'q', 'r', 'b', 'n', 'p'].map(t => c + t));
  const useGlyph = {};            // piece codes whose image failed to load -> draw a text glyph
  const avatarOK = {};            // avatar files that loaded
  const pieceEls = new Map();     // square -> element, rebuilt every render
  const flags = { ...STORY.flags };

  let game = null;
  let flipped = PLAYER === 'b';
  let drag = null;
  let promoOpen = false;
  let mode = 'map';               // 'map' | 'board' | 'preview'

  const fill = t => String(t).replace(/\{(\w+)\}/g, (m, k) => (flags[k] !== undefined ? flags[k] : m));
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const speaker = name => (STORY.speakers && STORY.speakers[name]) || {};

  // ------------------------------------------------------------------ assets
  function preloadAssets() {
    boardEl.style.setProperty('--board-img', `url("${CONFIG.assetPath}${CONFIG.boardFile}")`);
    let css = '';
    const jobs = CODES.map(code => new Promise(resolve => {
      const url = `${CONFIG.assetPath}${code}.${CONFIG.pieceExt}`;
      const img = new Image();
      img.onload = () => { css += `.pc-${code}{background-image:url("${url}")}\n`; resolve(); };
      img.onerror = () => { useGlyph[code] = true; resolve(); };
      img.src = url;
    }));

    const avatarFiles = new Set();
    Object.values(STORY.speakers || {}).forEach(s => s.image && avatarFiles.add(s.image));
    if (STORY.player.image) avatarFiles.add(STORY.player.image);
    for (const f of avatarFiles) {
      jobs.push(new Promise(resolve => {
        const img = new Image();
        img.onload = () => { avatarOK[f] = true; resolve(); };
        img.onerror = resolve; // missing avatar -> coloured letter instead
        img.src = CONFIG.assetPath + f;
      }));
    }

    return Promise.all(jobs).then(() => {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.appendChild(style);
      if (Object.keys(useGlyph).length) console.warn('Missing piece images, using text glyphs for:', Object.keys(useGlyph).join(', '));
    });
  }

  function pieceDiv(code, extra = '') {
    const el = document.createElement('div');
    el.className = `piece pc-${code} ${extra}`.trim();
    if (useGlyph[code]) {
      el.classList.add('glyph', code[0] === 'w' ? 'gw' : 'gb');
      el.textContent = GLYPH[code[1]];
    }
    return el;
  }

  /** Fill `el` with the character's picture, or a coloured square with their first letter. */
  function setAvatar(el, name, info = {}) {
    el.className = 'avatar';
    el.style.cssText = '';
    el.textContent = '';
    if (info.image && avatarOK[info.image]) {
      el.style.backgroundImage = `url("${CONFIG.assetPath}${info.image}")`;
    } else {
      el.style.background = info.color || '#6b6860';
      el.textContent = fill(name).trim().charAt(0);
    }
    return el;
  }
  const makeAvatar = (name, info) => setAvatar(document.createElement('div'), name, info);
  const playerInfo = () => ({ image: STORY.player.image, elo: STORY.player.elo, color: '#81b64c' });

  // ------------------------------------------------------------------ log
  function addLine(cls) {
    const d = document.createElement('div');
    d.className = 'line ' + cls;
    logEl.appendChild(d);
    return d;
  }

  /** Scroll so `el` sits just below the middle of the log (and `tail`, if given, is still visible). */
  function anchorTo(el, tail = el) {
    const h = logEl.clientHeight;
    const top = Math.max(0, el.offsetTop - h * CONFIG.logAnchor, tail.offsetTop + tail.offsetHeight - h * 0.94);
    logEl.scrollTo({ top, behavior: 'smooth' });
  }

  function logNarration(t) {
    const d = addLine('narration');
    d.textContent = fill(t);
    anchorTo(d);
  }
  function logSystem(t) {
    const d = addLine('system');
    d.textContent = fill(t);
    anchorTo(d);
  }
  function logSay(who, text) {
    const sp = speaker(who);
    const d = addLine('say');
    d.style.setProperty('--c', sp.color || '#6b6860');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    const n = document.createElement('span');
    n.className = 'who';
    n.textContent = fill(who);
    const t = document.createElement('span');
    t.textContent = fill(text);
    bubble.append(n, t);
    d.append(makeAvatar(who, sp), bubble);
    anchorTo(d);
  }
  function logYou(option) {
    const d = addLine('you');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (option.image) {
      const img = new Image();
      img.alt = fill(option.label || '');
      img.onload = () => anchorTo(d);
      img.onerror = () => { img.replaceWith(document.createTextNode(fill(option.label || ''))); };
      img.src = CONFIG.assetPath + option.image;
      bubble.appendChild(img);
    } else {
      bubble.textContent = fill(option.label);
    }
    d.appendChild(bubble);
    if (STORY.player.image) d.appendChild(makeAvatar(STORY.player.name, playerInfo()));
    anchorTo(d);
  }
  function logMove(num, san, color) {
    const d = addLine('move');
    d.innerHTML = `<span class="mv-dot ${color}"></span><span></span>`;
    d.lastChild.textContent = `${num} ${san}`;
    anchorTo(d);
  }

  // ------------------------------------------------------------------ board geometry
  const viewPos = sq => (flipped ? [7 - (sq >> 3), 7 - (sq & 7)] : [sq >> 3, sq & 7]);
  function place(el, sq) {
    const [r, c] = viewPos(sq);
    el.style.left = c * 12.5 + '%';
    el.style.top = r * 12.5 + '%';
  }
  function sqAt(e) {
    const r = boardEl.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x < 0 || x >= 1 || y < 0 || y >= 1) return -1;
    const col = Math.floor(x * 8), row = Math.floor(y * 8);
    return flipped ? (7 - row) * 8 + (7 - col) : row * 8 + col;
  }

  // ------------------------------------------------------------------ rendering
  function render(anims = []) {
    boardEl.replaceChildren();
    pieceEls.clear();
    if (!game) return;
    const s = game.state;
    const add = (cls, sq) => {
      const el = document.createElement('div');
      el.className = cls;
      place(el, sq);
      boardEl.appendChild(el);
      return el;
    };

    if (game.lastMove) { add('hl last', game.lastMove.from); add('hl last', game.lastMove.to); }
    if (game.selected !== null) add('hl sel', game.selected);
    if (Chess.inCheck(s)) add('hl check', s.board.indexOf(s.turn + 'k'));

    if (CONFIG.showCoords) {
      for (let i = 0; i < 8; i++) {
        const rEl = document.createElement('span');
        rEl.className = `coord rank ${i % 2 === 0 ? 'on-light' : 'on-dark'}`;
        rEl.textContent = flipped ? i + 1 : 8 - i;
        rEl.style.left = '0';
        rEl.style.top = i * 12.5 + '%';
        boardEl.appendChild(rEl);

        const fEl = document.createElement('span');
        fEl.className = `coord file ${(7 + i) % 2 === 0 ? 'on-light' : 'on-dark'}`;
        fEl.textContent = Chess.FILES[flipped ? 7 - i : i];
        fEl.style.left = i * 12.5 + '%';
        fEl.style.top = '87.5%';
        boardEl.appendChild(fEl);
      }
    }

    s.board.forEach((p, sq) => {
      if (!p) return;
      const el = pieceDiv(p);
      place(el, sq);
      if (drag && drag.from === sq) el.classList.add('lifted');
      boardEl.appendChild(el);
      pieceEls.set(sq, el);
    });

    for (const [sq, moves] of game.targets) add('mark ' + (moves[0].captured ? 'capture' : 'move'), sq);

    for (const a of anims) {
      const el = pieceEls.get(a.to);
      if (!el) continue;
      const [r0, c0] = viewPos(a.from), [r1, c1] = viewPos(a.to);
      el.style.transition = 'none';
      el.style.zIndex = 5;
      el.style.transform = `translate(${(c0 - c1) * 100}%, ${(r0 - r1) * 100}%)`;
      el.getBoundingClientRect(); // force reflow so the transition starts from the offset
      el.style.transition = `transform ${CONFIG.moveAnimMs}ms ease-out`;
      el.style.transform = '';
    }
  }

  /** Avatar, name and rating above and below the board. */
  function updateBars() {
    if (!game) return;
    const opp = game.chapter.opponent;
    const sides = {
      [PLAYER]: { name: fill(STORY.player.name), ...playerInfo() },
      [Chess.other(PLAYER)]: { name: opp.name, ...speaker(opp.name) },
    };
    for (const [pos, side] of [['top', flipped ? 'w' : 'b'], ['bottom', flipped ? 'b' : 'w']]) {
      const s = sides[side];
      setAvatar($(pos + '-avatar'), s.name, s);
      $(pos + '-name').textContent = s.name;
      $(pos + '-elo').textContent = s.elo != null ? `(${s.elo})` : '';
      $(pos + '-dot').className = 'dot ' + side;
    }
  }

  // ------------------------------------------------------------------ views: map / board / preview
  function setMode(m) {
    mode = m;
    stageEl.dataset.mode = m;
    tabEl.hidden = m === 'board';
    tabEl.textContent = m === 'preview' ? UI.backToMap : UI.viewBoard;
    if (m === 'map') focusMap();
  }

  tabEl.onclick = () => setMode(mode === 'map' ? 'preview' : 'map');

  function focusMap() {
    const cur = mapEl.querySelector('.current') || mapEl.querySelector('.map-node:last-child');
    if (cur) cur.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /** `done` = how many chapters are finished (that node is "current"). `justDone` gets a little pop. */
  function renderMap(done, justDone = -1) {
    const list = STORY.chapters, n = list.length;
    const STEP = 150, TOP = 80, H = TOP + (n - 1) * STEP + 90;
    const xs = list.map((_, i) => 200 + Math.sin(i * 1.3) * 100);   // 0..400 wide
    const ys = list.map((_, i) => TOP + i * STEP);

    let paths = '';
    for (let i = 0; i < n - 1; i++) {
      const m = STEP / 2;
      paths += `<path class="map-path ${i < done ? 'done' : ''}" d="M${xs[i]} ${ys[i]} C${xs[i]} ${ys[i] + m}, ${xs[i + 1]} ${ys[i + 1] - m}, ${xs[i + 1]} ${ys[i + 1]}"/>`;
    }
    mapEl.style.height = H + 'px';
    mapEl.innerHTML = `<svg viewBox="0 0 400 ${H}" preserveAspectRatio="none">${paths}</svg>`;

    list.forEach((ch, i) => {
      const sp = speaker(ch.opponent.name);
      const state = i < done ? 'done' : i === done ? 'current' : 'locked';
      const node = document.createElement('div');
      node.className = `map-node ${state}${i === justDone ? ' pop' : ''}`;
      node.style.left = xs[i] / 4 + '%';
      node.style.top = ys[i] + 'px';

      const circle = document.createElement('div');
      circle.className = 'node-circle';
      circle.appendChild(makeAvatar(ch.opponent.name, sp));
      if (state === 'done') {
        const badge = document.createElement('span');
        badge.className = 'node-badge';
        badge.textContent = '\u2713';
        circle.appendChild(badge);
      }
      const label = document.createElement('div');
      label.className = 'node-label';
      label.textContent = ch.opponent.name;
      if (sp.elo != null) {
        const e = document.createElement('span');
        e.textContent = ` (${sp.elo})`;
        label.appendChild(e);
      }
      node.append(circle, label);
      if (state === 'current') {
        const tag = document.createElement('div');
        tag.className = 'node-tag';
        tag.textContent = UI.mapNext;
        node.appendChild(tag);
      }
      mapEl.appendChild(node);
    });
  }

  // ------------------------------------------------------------------ game state
  function initGame(chapter) {
    const state = Chess.fromFEN(chapter.fen || Chess.START_FEN);
    game = {
      chapter, state,
      legal: Chess.legalMoves(state),
      active: false, over: false,
      lastMove: null, selected: null, targets: new Map(),
      reps: new Map([[Chess.positionKey(state), 1]]),
      ply: 0, lastQuip: -99, resolve: null,
    };
    drag = null;
    render();
    updateBars();
  }

  const canPlay = () => game && game.active && !game.over && !promoOpen && game.state.turn === PLAYER;

  function select(sq) {
    game.selected = sq;
    game.targets = new Map();
    for (const m of game.legal) {
      if (m.from !== sq) continue;
      if (!game.targets.has(m.to)) game.targets.set(m.to, []);
      game.targets.get(m.to).push(m);
    }
  }
  function deselect() { game.selected = null; game.targets = new Map(); }

  // ------------------------------------------------------------------ input
  boardEl.addEventListener('pointerdown', e => {
    if (!canPlay() || e.button > 0) return;
    const sq = sqAt(e);
    if (sq < 0) return;
    e.preventDefault();
    if (game.selected !== null && game.targets.has(sq)) { tryMove(sq, true); return; } // click-to-move
    const piece = game.state.board[sq];
    if (piece && piece[0] === PLAYER) {
      const wasSelected = game.selected === sq;
      select(sq);
      drag = { from: sq, wasSelected, moved: false, x: e.clientX, y: e.clientY, ghost: pieceDiv(piece, 'ghost') };
      render();
      boardEl.appendChild(drag.ghost);
      moveGhost(e);
      boardEl.setPointerCapture(e.pointerId);
    } else {
      deselect();
      render();
    }
  });

  function moveGhost(e) {
    const r = boardEl.getBoundingClientRect();
    drag.ghost.style.left = ((e.clientX - r.left) / r.width) * 100 - 6.25 + '%';
    drag.ghost.style.top = ((e.clientY - r.top) / r.height) * 100 - 6.25 + '%';
  }

  boardEl.addEventListener('pointermove', e => {
    if (drag) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
      moveGhost(e);
      return;
    }
    if (!canPlay()) { boardEl.style.cursor = 'default'; return; }
    const sq = sqAt(e);
    const p = sq >= 0 && game.state.board[sq];
    boardEl.style.cursor = (p && p[0] === PLAYER) || game.targets.has(sq) ? 'pointer' : 'default';
  });

  boardEl.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.ghost.remove();
    const sq = sqAt(e);
    if (d.moved && sq >= 0 && sq !== d.from && game.targets.has(sq)) { tryMove(sq, false); return; }
    if (!d.moved && d.wasSelected) deselect(); // clicking the selected piece again un-selects it
    render();
  });

  boardEl.addEventListener('pointercancel', () => {
    if (!drag) return;
    drag.ghost.remove();
    drag = null;
    render();
  });

  boardEl.addEventListener('contextmenu', e => e.preventDefault());

  async function tryMove(to, animate) {
    const g = game;
    const moves = g.targets.get(to);
    let move = moves[0];
    if (moves.length > 1) { // promotion: ask which piece
      promoOpen = true;
      const choice = await askPromotion();
      promoOpen = false;
      if (game !== g) return;
      if (!choice) { render(); return; }
      move = moves.find(m => m.promo === choice);
    }
    commitMove(move, animate);
  }

  function askPromotion() {
    return new Promise(resolve => {
      const overlay = document.createElement('div');
      overlay.className = 'promo';
      const box = document.createElement('div');
      box.className = 'promo-box';
      for (const t of ['q', 'n', 'r', 'b']) {
        const btn = document.createElement('button');
        btn.className = 'promo-btn';
        btn.title = { q: 'Queen', n: 'Knight', r: 'Rook', b: 'Bishop' }[t];
        btn.appendChild(pieceDiv(PLAYER + t));
        btn.onclick = ev => { ev.stopPropagation(); overlay.remove(); resolve(t); };
        box.appendChild(btn);
      }
      overlay.appendChild(box);
      overlay.onclick = () => { overlay.remove(); resolve(null); }; // click outside = cancel
      overlay.onpointerdown = ev => ev.stopPropagation();
      boardEl.appendChild(overlay);
    });
  }

  // ------------------------------------------------------------------ making moves
  function commitMove(move, animate) {
    const g = game;
    const s = g.state, mover = s.turn;
    const san = Chess.san(s, move);
    const num = `${s.fullmove}${mover === 'w' ? '.' : '\u2026'}`;

    g.state = Chess.apply(s, move);
    g.legal = Chess.legalMoves(g.state);
    g.lastMove = move;
    g.ply++;
    deselect();

    const anims = [];
    if (animate) {
      anims.push({ from: move.from, to: move.to });
      if (move.flag === 'castleK') anims.push({ from: move.to + 1, to: move.to - 1 });
      if (move.flag === 'castleQ') anims.push({ from: move.to - 2, to: move.to + 1 });
    }
    render(anims);
    logMove(num, san, mover);

    const key = Chess.positionKey(g.state);
    g.reps.set(key, (g.reps.get(key) || 0) + 1);
    let st = Chess.status(g.state, g.legal);
    if (!st.over && g.reps.get(key) >= 3) st = { over: true, result: 'repetition', check: st.check };
    if (st.over) { endGame(st); return; }

    const side = mover === PLAYER ? 'player' : 'opponent';
    if (st.check) maybeQuip(side + 'Check');
    else if (move.captured) maybeQuip(side + 'Capture');

    if (g.state.turn !== PLAYER) scheduleAI();
  }

  function scheduleAI() {
    const g = game;
    setTimeout(async () => {
      if (game !== g || g.over) return;
      const move = await ChessAI.chooseMove(g.state, g.chapter.opponent);
      if (game !== g || g.over) return;
      commitMove(move, true);
    }, CONFIG.aiDelayMs);
  }

  function maybeQuip(kind) {
    const lines = game.chapter.opponent.quips && game.chapter.opponent.quips[kind];
    if (!lines || !lines.length) return;
    if (game.ply - game.lastQuip < 4 || Math.random() > 0.4) return;
    game.lastQuip = game.ply;
    logSay(game.chapter.opponent.name, pick(lines));
  }

  function endGame(st) {
    game.over = true;
    let outcome = 'draw', text;
    if (st.result === 'checkmate') {
      outcome = st.winner === PLAYER ? 'win' : 'lose';
      text = `Checkmate \u2014 ${st.winner === 'w' ? 'White' : 'Black'} wins.`;
    } else {
      text = {
        stalemate: 'Draw by stalemate.',
        'fifty-move': 'Draw by the 50-move rule.',
        insufficient: 'Draw \u2014 not enough material.',
        repetition: 'Draw by repetition.',
      }[st.result];
    }
    logSystem(text);
    render();
    if (game.resolve) game.resolve(outcome);
  }

  // ------------------------------------------------------------------ story runner
  function wait(ms) {
    return new Promise(resolve => {
      const done = () => { clearTimeout(t); logEl.removeEventListener('click', done); resolve(); };
      const t = setTimeout(done, ms);
      logEl.addEventListener('click', done, { once: true }); // click the log to skip the pause
    });
  }
  const readTime = text => Math.min(2600, 700 + String(text).length * 28);

  /** Shows buttons in the log right under the latest text. Option: { label, image?, silent?, ... } */
  function choose(options) {
    return new Promise(resolve => {
      const box = document.createElement('div');
      box.className = 'choices';
      const reveal = () => anchorTo(box.previousElementSibling || box, box);

      for (const o of options) {
        const b = document.createElement('button');
        b.className = 'choice';
        b.title = fill(o.label || '');
        if (o.image) {
          b.classList.add('img');
          const img = new Image();
          img.alt = fill(o.label || '');
          img.onload = reveal; // image heights are only known once loaded
          img.onerror = () => { b.classList.remove('img'); b.textContent = fill(o.label || ''); reveal(); }; // missing PNG -> text button
          img.src = CONFIG.assetPath + o.image;
          b.appendChild(img);
        } else {
          b.textContent = fill(o.label);
        }
        b.onclick = () => { box.remove(); if (!o.silent) logYou(o); resolve(o); };
        box.appendChild(b);
      }
      logEl.appendChild(box);
      reveal();
    });
  }

  async function play(lines = []) {
    for (const l of lines) {
      if (typeof l === 'string') { logNarration(l); await wait(readTime(l)); }
      else if (l.say) { logSay(l.say, l.text); await wait(readTime(l.text)); }
      else if (l.choose) {
        const o = await choose(l.choose);
        if (o.set) Object.assign(flags, o.set);
        await play(o.then);
      }
      else if (l.set) Object.assign(flags, l.set);
    }
  }

  async function playGame(chapter) {
    for (;;) {
      initGame(chapter);
      game.active = true;
      setMode('board');
      logSystem(`Battle: ${fill(STORY.player.name)} vs ${chapter.opponent.name}`);
      if (game.state.turn !== PLAYER) scheduleAI();
      const outcome = await new Promise(resolve => { game.resolve = resolve; });
      if (outcome !== 'restart') return outcome;
      logSystem('Battle restarted.');
    }
  }

  async function main() {
    ChessAI.warmUp();
    await preloadAssets();
    $('map-title').textContent = UI.mapTitle;
    const chapters = STORY.chapters;
    initGame(chapters[0]);
    renderMap(0);
    setMode('map');
    await play(STORY.prologue);

    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];
      initGame(ch);                       // inactive board = what "View current board" shows
      await play(ch.intro);
      await choose([{ label: UI.startBattle, silent: true }]);

      for (;;) {
        const result = await playGame(ch);
        if (result === 'win') break;
        await play(result === 'draw' ? ch.draw || ch.lose : ch.lose);
        await choose([{ label: UI.tryAgain, silent: true }]);
      }
      await play(ch.win);                 // the finished board stays visible while the winner's lines play

      renderMap(i);                       // back to the map, then tick this chapter off
      setMode('map');
      await sleep(700);
      renderMap(i + 1, i);
      focusMap();
      await sleep(600);
    }

    initGame(chapters[chapters.length - 1]);
    await play(STORY.ending);
    logSystem('The End (for now)');
  }

  // ------------------------------------------------------------------ toolbar
  $('btn-flip').onclick = () => { if (!promoOpen) { flipped = !flipped; render(); updateBars(); } };
  $('btn-restart').onclick = () => {
    if (game && game.active && !game.over && game.resolve) game.resolve('restart');
  };

  main();
})();
