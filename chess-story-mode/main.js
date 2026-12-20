/* main.js - board UI, map, game flow, story runner, settings. */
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
    typeMs: 26,               // typing speed of story text (ms per character); 0 = instant
    fogAhead: 2,              // map nodes this many steps ahead of the player are covered in fog
    bigSwing: 5,              // material swing (in pawns) that counts as "winning/losing by a lot"
  };

  const UI = Object.assign({
    mapTitle: 'Kingdom Map', mapNext: 'Up next', mapBoss: 'Boss', startBattle: 'Start battle',
    tryAgain: 'Try again', viewBoard: 'View current board', backToMap: 'Back to map',
    nameOk: 'OK', rematch: 'Rematch', rematchWon: 'Rematch won!',
  }, STORY.ui);

  const $ = id => document.getElementById(id);
  const stageEl = $('stage'), mapEl = $('map');
  const boardEl = $('board'), logEl = $('log'), tabEl = $('btn-viewboard');
  const PLAYER = STORY.player.color;
  const chapters = STORY.chapters;
  const GLYPH = { k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F' };
  const CODES = ['w', 'b'].flatMap(c => ['k', 'q', 'r', 'b', 'n', 'p'].map(t => c + t));
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const SORT = { q: 0, r: 1, b: 2, n: 3, p: 4, k: 5 };
  const useGlyph = {};            // piece codes whose image failed to load -> draw a text glyph
  const avatarOK = {};            // avatar files that loaded
  const pieceEls = new Map();     // square -> element, rebuilt every render
  const flags = { ...STORY.flags };
  const playerState = { image: STORY.player.image, color: '#81b64c' };

  let game = null;
  let flipped = PLAYER === 'b';
  let drag = null;
  let promoOpen = false;
  let mode = 'map';               // 'map' | 'board' | 'preview'
  let cleared = 0;                // chapters 0..cleared-1 are finished
  let mapWait = null;             // set while the player is expected to click a map node
  let moveLine = null;            // the log line currently collecting "1. e4  e5"
  let engineWarned = false;
  let endingShown = false;
  const seenIntro = new Set();

  const fill = t => String(t).replace(/\{(\w+)\}/g, (m, k) => (flags[k] !== undefined ? flags[k] : m));
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const speaker = name => (STORY.speakers && STORY.speakers[name]) || {};
  const isEvent = ch => ch.type === 'event';
  const nodeName = ch => (isEvent(ch) ? ch.name : ch.opponent.name);

  Sound.configure({ assetPath: CONFIG.assetPath, files: STORY.audio || {} });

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

    const files = new Set();
    Object.values(STORY.speakers || {}).forEach(s => s.image && files.add(s.image));
    if (STORY.player.image) files.add(STORY.player.image);
    (STORY.player.avatars || []).forEach(a => files.add(typeof a === 'string' ? a : a.image));
    chapters.forEach(ch => isEvent(ch) && ch.image && files.add(ch.image));
    for (const f of files) {
      if (!f) continue;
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
  const playerInfo = () => ({ image: playerState.image, color: playerState.color, elo: STORY.player.elo });
  const playerName = () => fill(STORY.player.name);
  function unknownAvatar() {
    const el = document.createElement('div');
    el.className = 'avatar unknown';
    el.textContent = '?';
    return el;
  }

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

  /** Types `text` into `el` with Undertale-style blips. Click the log to finish instantly. */
  async function typeText(el, text, voice, onStart) {
    const full = fill(text);
    const shown = document.createElement('span'), rest = document.createElement('span');
    rest.style.visibility = 'hidden'; // keeps the final size so the bubble never jumps around
    rest.textContent = full;
    el.append(shown, rest);
    if (onStart) onStart();
    if (!CONFIG.typeMs) { shown.textContent = full; rest.remove(); return; }

    let skip = false;
    const onClick = () => { skip = true; };
    logEl.addEventListener('click', onClick);
    let spoken = 0;
    for (let n = 1; n <= full.length && !skip; n++) {
      shown.textContent = full.slice(0, n);
      rest.textContent = full.slice(n);
      const ch = full[n - 1];
      if (ch !== ' ' && /[\p{L}\p{N}]/u.test(ch) && spoken++ % 2 === 0) Sound.blip(voice);
      await sleep(/[.!?]/.test(ch) ? CONFIG.typeMs * 6 : /[,;:]/.test(ch) ? CONFIG.typeMs * 3 : CONFIG.typeMs);
    }
    shown.textContent = full;
    rest.remove();
    logEl.removeEventListener('click', onClick);
  }

  async function logNarration(t) {
    const d = addLine('narration');
    await typeText(d, t, { pitch: 115, wave: 'triangle', vol: 0.45 }, () => anchorTo(d));
  }
  function logSystem(t) {
    const d = addLine('system');
    d.textContent = fill(t);
    anchorTo(d);
  }
  async function logSay(who, text) {
    const sp = speaker(who);
    const d = addLine('say');
    d.style.setProperty('--c', sp.color || '#6b6860');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    const n = document.createElement('span');
    n.className = 'who';
    n.textContent = fill(who);
    const t = document.createElement('span');
    bubble.append(n, t);
    d.append(makeAvatar(who, sp), bubble);
    const voice = sp.voice || (fill(who) === playerName() ? STORY.player.voice : null) || { pitch: 200, wave: 'square' };
    await typeText(t, text, voice, () => anchorTo(d));
  }
  /** The player's side of the conversation: option = { label, image? } */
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
    d.append(bubble, makeAvatar(playerName(), playerInfo()));
    anchorTo(d);
  }

  /** White and Black's move share one line: "1. e4   e5". */
  function logMove(fullmove, mover, san) {
    const part = (color, text) => {
      const sp = document.createElement('span');
      sp.className = 'mv';
      const dot = document.createElement('i');
      dot.className = 'mv-dot ' + color;
      sp.append(dot, document.createTextNode(text));
      return sp;
    };
    if (mover === 'b' && moveLine && moveLine.el === logEl.lastElementChild && moveLine.num === fullmove && !moveLine.black) {
      moveLine.el.appendChild(part('b', san));
      moveLine.black = true;
      anchorTo(moveLine.el);
      return;
    }
    const d = addLine('move');
    d.appendChild(part(mover, mover === 'w' ? `${fullmove}. ${san}` : `${fullmove}\u2026 ${san}`));
    moveLine = { el: d, num: fullmove, black: mover === 'b' };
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

  /** Material on the board: { w, b } in pawns. */
  function material(board) {
    const m = { w: 0, b: 0 };
    for (const p of board) if (p) m[p[0]] += VAL[p[1]];
    return m;
  }

  /** Avatar, name, rating, captured pieces and "+3" advantage above and below the board. */
  function updateBars() {
    if (!game) return;
    const opp = game.chapter.opponent;
    const sides = {
      [PLAYER]: { name: playerName(), ...playerInfo() },
      [Chess.other(PLAYER)]: { name: opp.name, ...speaker(opp.name) },
    };
    const m = material(game.state.board);
    for (const [pos, side] of [['top', flipped ? 'w' : 'b'], ['bottom', flipped ? 'b' : 'w']]) {
      const s = sides[side];
      setAvatar($(pos + '-avatar'), s.name, s);
      $(pos + '-name').textContent = s.name;
      $(pos + '-elo').textContent = s.elo != null ? `(${s.elo})` : '';
      $(pos + '-dot').className = 'dot ' + side;

      const cap = $(pos + '-cap');
      cap.replaceChildren();
      [...game.captured[side]].sort((a, b) => SORT[a[1]] - SORT[b[1]]).forEach(code => cap.appendChild(pieceDiv(code, 'mini')));
      const adv = side === 'w' ? m.w - m.b : m.b - m.w;
      if (adv > 0) {
        const a = document.createElement('span');
        a.className = 'adv';
        a.textContent = '+' + adv;
        cap.appendChild(a);
      }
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

  // after the keyboard closes on phones, make sure the page isn't left panned
  const unpan = () => { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; };
  window.addEventListener('resize', unpan); document.addEventListener('focusout', () => setTimeout(unpan, 60));

  tabEl.onclick = () => setMode(mode === 'map' ? 'preview' : 'map');

  function focusMap() {
    const cur = mapEl.querySelector('.current') || mapEl.querySelector('.map-node:last-child');
    if (cur) { // scroll only the map itself, never the whole page
      const host = mapEl.parentElement, r = cur.getBoundingClientRect(), h = host.getBoundingClientRect();
      host.scrollTo({ left: host.scrollLeft + r.left - h.left - h.width / 2 + r.width / 2, top: host.scrollTop + r.top - h.top - h.height / 2 + r.height / 2, behavior: 'smooth' });
    }
  }

  // ---- map: starts bottom-left, climbs to the top-right
  function mapLayout() {
    const n = chapters.length, DX = 120, DY = 105, PX = 90, PY = 120;
    const W = PX * 2 + Math.max(0, n - 1) * DX, H = PY * 2 + Math.max(0, n - 1) * DY;
    const pts = chapters.map((_, i) => ({ x: PX + i * DX, y: H - PY - i * DY + Math.sin(i * 1.9) * 26 }));
    return { W, H, pts, DX };
  }
  /** Far-ahead nodes and boss nodes hide in fog until they are next in line. */
  const isFogged = (i, c) => i > c && (i - c >= CONFIG.fogAhead || !!chapters[i].boss);

  /** `prev` = how many chapters were cleared before the last change (so fog that just lifted can animate). */
  function renderMap(prev = cleared, justDone = -1) {
    const { W, H, pts, DX } = mapLayout();
    mapEl.style.width = W + 'px';
    mapEl.style.height = H + 'px';

    let paths = '';
    for (let i = 0; i < chapters.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], k = DX * 0.55;
      const cls = i < cleared ? 'done' : isFogged(i + 1, cleared) ? 'fogged' : '';
      paths += `<path class="map-path ${cls}" d="M${a.x} ${a.y} C${a.x + k} ${a.y}, ${b.x - k} ${b.y}, ${b.x} ${b.y}"/>`;
    }
    mapEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${paths}</svg>`;

    chapters.forEach((ch, i) => {
      const ev = isEvent(ch);
      const info = ev ? { image: ch.image, color: ch.color || '#8aa4c8' } : speaker(ch.opponent.name);
      const state = i < cleared ? 'done' : i === cleared ? 'current' : 'locked';
      const fogNow = isFogged(i, cleared), fogLifting = isFogged(i, prev) && !fogNow;
      const clickable = state === 'current' || (state === 'done' && !ev);

      const node = document.createElement('div');
      node.className = ['map-node', state, ev ? 'event' : 'battle', ch.boss ? 'boss' : '', fogNow ? 'fogged' : '',
        clickable ? 'clickable' : '', i === justDone ? 'pop' : ''].join(' ').replace(/\s+/g, ' ').trim();
      node.dataset.i = i;
      node.style.left = pts[i].x + 'px';
      node.style.top = pts[i].y + 'px';

      const circle = document.createElement('div');
      circle.className = 'node-circle';
      circle.appendChild(fogNow ? unknownAvatar() : makeAvatar(nodeName(ch), info));
      if (state === 'done') {
        const badge = document.createElement('span');
        badge.className = 'node-badge';
        badge.textContent = '\u2713';
        circle.appendChild(badge);
      }

      const label = document.createElement('div');
      label.className = 'node-label';
      label.textContent = fogNow ? '???' : nodeName(ch);
      if (!fogNow && !ev && info.elo != null) {
        const e = document.createElement('span');
        e.textContent = ` (${info.elo})`;
        label.appendChild(e);
      }
      node.append(circle, label);

      if (state === 'current' || (ch.boss && !fogNow && state !== 'done')) {
        const tag = document.createElement('div');
        tag.className = 'node-tag';
        tag.textContent = ch.boss ? UI.mapBoss : UI.mapNext;
        node.appendChild(tag);
      }
      if (state === 'done' && !ev) {
        const hint = document.createElement('div');
        hint.className = 'node-hint';
        hint.textContent = UI.rematch;
        node.appendChild(hint);
      }
      if (fogNow || fogLifting) {
        const fog = document.createElement('div');
        fog.className = 'fog' + (fogLifting ? ' lifting' : '');
        fog.innerHTML = '<i></i><i></i><i></i><i></i>';
        node.appendChild(fog);
      }
      mapEl.appendChild(node);
    });
  }

  mapEl.addEventListener('click', e => {
    const node = e.target.closest('.map-node');
    if (!node || !mapWait) return;
    if (node.classList.contains('clickable')) { mapWait(Number(node.dataset.i)); return; }
    node.classList.remove('shake');
    void node.offsetWidth; // restart the animation
    node.classList.add('shake');
  });

  /** Resolves with the index of the node the player clicks. */
  function pickNode() {
    return new Promise(resolve => {
      mapEl.classList.add('active');
      mapWait = i => { mapWait = null; mapEl.classList.remove('active'); resolve(i); };
    });
  }

  // ------------------------------------------------------------------ game state
  function initGame(chapter) {
    const state = Chess.fromFEN(chapter.fen || Chess.START_FEN);
    const m = material(state.board);
    game = {
      chapter, state,
      legal: Chess.legalMoves(state),
      active: false, over: false,
      lastMove: null, selected: null, targets: new Map(),
      reps: new Map([[Chess.positionKey(state), 1]]),
      captured: { w: [], b: [] },
      baseDiff: PLAYER === 'w' ? m.b - m.w : m.w - m.b, // opponent's material lead at the start (negative = player has extras)
      ply: 0, lastQuip: 0, idleAfter: 4, mood: null, lastPlayer: { capture: false, check: false },
      resolve: null,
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

    g.state = Chess.apply(s, move);
    g.legal = Chess.legalMoves(g.state);
    g.lastMove = move;
    g.ply++;
    if (move.captured) g.captured[mover].push(move.captured);
    deselect();

    const anims = [];
    if (animate) {
      anims.push({ from: move.from, to: move.to });
      if (move.flag === 'castleK') anims.push({ from: move.to + 1, to: move.to - 1 });
      if (move.flag === 'castleQ') anims.push({ from: move.to - 2, to: move.to + 1 });
    }
    render(anims);
    updateBars();
    logMove(s.fullmove, mover, san);

    const key = Chess.positionKey(g.state);
    g.reps.set(key, (g.reps.get(key) || 0) + 1);
    let st = Chess.status(g.state, g.legal);
    if (!st.over && g.reps.get(key) >= 3) st = { over: true, result: 'repetition', check: st.check };

    if (st.check && !st.over) Sound.sfx('check');
    else Sound.sfx(move.captured ? 'capture' : 'move');
    if (st.over) { endGame(st); return; }

    if (mover === PLAYER) g.lastPlayer = { capture: !!move.captured, check: st.check };
    else react(g, move, st);

    if (g.state.turn !== PLAYER) scheduleAI();
  }

  function scheduleAI() {
    const g = game;
    setTimeout(async () => {
      if (game !== g || g.over) return;
      const move = await ChessAI.chooseMove(g.state, g.chapter.opponent);
      if (game !== g || g.over) return;
      if (!ChessAI.available && !engineWarned) {
        engineWarned = true;
        logSystem('Heads up: the chess engine could not start (is the page opened straight from a file?). Opponents are playing random moves. Use a web server or GitHub Pages.');
      }
      commitMove(move, true);
    }, CONFIG.aiDelayMs);
  }

  // ---- opponents talk: reactions, big swings, and small talk when it has been quiet
  function quipsFor(opp) {
    const d = STORY.defaultQuips || {}, o = opp.quips || {};
    const q = {};
    for (const k of new Set([...Object.keys(d), ...Object.keys(o)])) q[k] = o[k] && o[k].length ? o[k] : d[k] || [];
    return q;
  }

  /** Called after each opponent move (so the move list stays tidy: both moves, then the comment). */
  function react(g, move, st) {
    const opp = g.chapter.opponent, q = quipsFor(opp), m = material(g.state.board);
    const oppLead = PLAYER === 'w' ? m.b - m.w : m.w - m.b;
    const swing = oppLead - g.baseDiff; // how far the balance has moved since the start of the game

    let kind = null;
    if (swing >= CONFIG.bigSwing && g.mood !== 'winningBig') { g.mood = 'winningBig'; kind = 'winningBig'; }
    else if (swing <= -CONFIG.bigSwing && g.mood !== 'losingBig') { g.mood = 'losingBig'; kind = 'losingBig'; }
    else if (Math.abs(swing) < CONFIG.bigSwing - 2) g.mood = null;

    if (!kind) {
      const events = [];
      if (g.lastPlayer.capture) events.push('playerCapture');
      if (g.lastPlayer.check) events.push('playerCheck');
      if (move.captured) events.push('opponentCapture');
      if (st.check) events.push('opponentCheck');
      if (events.length && Math.random() < 0.5) kind = pick(events);
    }

    const since = g.ply - g.lastQuip;
    let line = null;
    if (kind && since >= 2) line = q[kind] && q[kind].length ? pick(q[kind]) : null;
    else if (!kind && since >= g.idleAfter) {
      const pool = [...(q.idle || []), ...(g.mood ? q[g.mood] || [] : [])];
      line = pool.length ? pick(pool) : null;
    }
    if (line) {
      g.lastQuip = g.ply;
      g.idleAfter = 4 + 2 * Math.floor(Math.random() * 2); // next small talk after 2 or 3 more moves
      logSay(opp.name, line);
    }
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
    Sound.bossStop(0.4);
    Sound.sfx(outcome === 'win' ? 'win' : outcome === 'lose' ? 'lose' : 'draw');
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
  const afterText = text => Math.min(1500, 450 + String(text).length * 9);

  /** Buttons on the right, under the latest text. Option: { label, image?, silent?, ... } */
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

  /** The player types their name. */
  function askName() {
    return new Promise(resolve => {
      const form = document.createElement('form');
      form.className = 'nameform';
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 14;
      input.placeholder = flags.name;
      input.autocomplete = 'off';
      input.setAttribute('aria-label', 'Your name');
      const ok = document.createElement('button');
      ok.className = 'choice';
      ok.type = 'submit';
      ok.textContent = UI.nameOk;
      form.append(input, ok);
      form.onsubmit = e => {
        e.preventDefault();
        const v = input.value.replace(/[{}]/g, '').trim().slice(0, 14) || flags.name;
        flags.name = v;
        form.remove();
        logYou({ label: v });
        updateBars();
        resolve(v);
      };
      logEl.appendChild(form);
      anchorTo(form.previousElementSibling || form, form);
      setTimeout(() => input.focus({ preventScroll: true }), 60);
    });
  }

  /** The player picks one of STORY.player.avatars. */
  function pickAvatar() {
    const list = (STORY.player.avatars || []).map(a => (typeof a === 'string' ? { image: a } : a));
    if (!list.length) return Promise.resolve();
    const palette = ['#d98a6c', '#8a7fd9', '#e0b24a', '#6cbf9a', '#d96c9b', '#6cb0d9'];
    return new Promise(resolve => {
      const box = document.createElement('div');
      box.className = 'avatars';
      list.forEach((a, idx) => {
        const info = { image: a.image, color: a.color || palette[idx % palette.length] };
        const b = document.createElement('button');
        b.className = 'avatar-pick';
        b.title = a.label || '';
        b.appendChild(makeAvatar(a.label || flags.name, info));
        if (a.label) b.appendChild(document.createTextNode(a.label));
        b.onclick = () => {
          playerState.image = info.image;
          playerState.color = info.color;
          box.remove();
          logYou({ label: a.say || a.label || '\u2026this one!' });
          updateBars();
          resolve();
        };
        box.appendChild(b);
      });
      logEl.appendChild(box);
      anchorTo(box.previousElementSibling || box, box);
    });
  }

  async function play(lines = []) {
    for (const l of lines) {
      if (typeof l === 'string') { await logNarration(l); await wait(afterText(l)); }
      else if (l.say) { await logSay(l.say, l.text); await wait(afterText(l.text)); }
      else if (l.choose) {
        const o = await choose(l.choose);
        if (o.set) Object.assign(flags, o.set);
        await play(o.then);
      }
      else if (l.askName) await askName();
      else if (l.pickAvatar) await pickAvatar();
      else if (l.set) Object.assign(flags, l.set);
    }
  }

  async function playGame(chapter) {
    for (;;) {
      initGame(chapter);
      game.active = true;
      moveLine = null;
      setMode('board');
      if (chapter.boss) Sound.bossStart();
      logSystem(`Battle: ${playerName()} vs ${chapter.opponent.name}`);
      if (game.state.turn !== PLAYER) scheduleAI();
      const outcome = await new Promise(resolve => { game.resolve = resolve; });
      Sound.bossStop(0.4);
      if (outcome !== 'restart') return outcome;
      logSystem('Battle restarted.');
    }
  }

  /** First chapter at or after the player's progress that is an actual battle (what "View current board" shows). */
  function nextBattleIndex() {
    for (let i = cleared; i < chapters.length; i++) if (!isEvent(chapters[i])) return i;
    for (let i = chapters.length - 1; i >= 0; i--) if (!isEvent(chapters[i])) return i;
    return 0;
  }

  /** Mark chapter i as done and show the map (fog lifts, next node lights up). */
  async function advance(i) {
    const prev = cleared;
    cleared = i + 1;
    setMode('map');
    renderMap(prev, i);
    focusMap();
    await sleep(1300);
    if (cleared >= chapters.length && !endingShown) {
      endingShown = true;
      await play(STORY.ending);
      logSystem('The End (for now) \u2014 you can still rematch anyone from the map.');
    }
  }

  async function runNode(i) {
    const ch = chapters[i];
    const first = i === cleared;

    if (isEvent(ch)) { await play(ch.script); await advance(i); return; }

    if (first) {
      if (!seenIntro.has(i)) { seenIntro.add(i); await play(ch.intro); }
    } else {
      await play(ch.rematch);
    }
    const go = await choose([{ label: UI.startBattle, silent: true }, { label: UI.backToMap, silent: true, back: true }]);
    if (go.back) return;

    for (;;) {
      const result = await playGame(ch);
      if (result === 'win') break;
      if (first) await play(result === 'draw' ? ch.draw || ch.lose : ch.lose);
      const again = await choose([{ label: UI.tryAgain, silent: true }, { label: UI.backToMap, silent: true, back: true }]);
      if (again.back) return;
    }
    if (first) { await play(ch.win); await advance(i); }
    else logSystem(UI.rematchWon);
  }

  async function run() {
    renderMap();
    setMode('map');
    initGame(chapters[nextBattleIndex()]);
    await play(STORY.prologue);
    for (;;) { // the map is the hub: click a node, play it, come back
      setMode('map');
      initGame(chapters[nextBattleIndex()]);
      renderMap();
      focusMap();
      await runNode(await pickNode());
    }
  }

  // ------------------------------------------------------------------ settings, title screen, toolbar
  const settingsEl = $('settings');
  function openSettings() {
    Sound.unlock();
    settingsEl.querySelectorAll('input').forEach(inp => {
      const v = Sound.settings[inp.dataset.key];
      if (inp.type === 'checkbox') inp.checked = !!v;
      else { inp.value = Math.round(v * 100); inp.parentElement.querySelector('output').textContent = inp.value + '%'; }
    });
    settingsEl.hidden = false;
  }
  const closeSettings = () => { settingsEl.hidden = true; };
  settingsEl.querySelectorAll('input').forEach(inp => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.key;
      if (inp.type === 'checkbox') { Sound.set(k, inp.checked); return; }
      Sound.set(k, inp.value / 100);
      inp.parentElement.querySelector('output').textContent = inp.value + '%';
      if (k === 'voice') Sound.blip({ pitch: 260, wave: 'square' });
    });
    inp.addEventListener('change', () => { if (inp.dataset.key === 'sfx') Sound.sfx('capture'); });
  });
  $('settings-close').onclick = closeSettings;
  settingsEl.addEventListener('click', e => { if (e.target === settingsEl) closeSettings(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSettings(); });
  $('btn-settings').onclick = openSettings;
  $('title-settings').onclick = openSettings;

  $('btn-flip').onclick = () => { if (!promoOpen) { flipped = !flipped; render(); updateBars(); } };
  $('btn-restart').onclick = () => {
    if (game && game.active && !game.over && game.resolve) game.resolve('restart');
  };

  // Wire the Play button FIRST so nothing below can leave it dead.
  let started = false;
  let assetsReady = Promise.resolve();
  $('title-play').onclick = async () => {
    if (started) return;
    started = true;
    try { Sound.unlock(); } catch (e) { console.warn('audio unavailable', e); } // browsers only allow sound after a click
    // never wait more than 4 s for pictures (a stuck image must not block the game)
    await Promise.race([assetsReady, new Promise(r => setTimeout(r, 4000))]);
    $('title').hidden = true;
    run();
  };
  try { $('map-title').textContent = UI.mapTitle; } catch (e) { console.warn(e); }
  try { ChessAI.warmUp(); } catch (e) { console.warn('engine warm-up failed', e); }
  try { assetsReady = preloadAssets(); } catch (e) { console.warn(e); }
  window.__csmReady = true;
})();
