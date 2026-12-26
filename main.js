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
    mapMinZoom: 0.5,          // map zoom limits (1 = normal size)
    mapMaxZoom: 1.8,
    lowTimeMs: 15000,         // clock turns red below this
  };

  const UI = Object.assign({
    mapTitle: 'Kingdom Map', mapNext: 'Up next', mapBoss: 'Boss', startBattle: 'Start battle',
    tryAgain: 'Try again', viewBoard: 'View current board', backToMap: 'Back to map',
    nameOk: 'OK', rematch: 'Rematch', rematchWon: 'Rematch won!',
    screenshot: 'Save a screenshot of the final position', screenshotSaved: 'Screenshot saved',
    customiseBoard: 'Customise board',
  }, STORY.ui);

  const $ = id => document.getElementById(id);
  const stageEl = $('stage'), mapEl = $('map');
  const boardEl = $('board'), logEl = $('log'), tabEl = $('btn-viewboard');
  const BUILD = 9;
  const HOME = STORY.player.color;
  let PLAYER = HOME;                  // your colour in the game on screen (see setSide)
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
  let background = false;         // true while the other board (the twins) is being updated
  let engineWarned = false;
  let endingShown = false;
  let prologueDone = false;       // true once the opening scene has been played (or a save was loaded)
  let loadedSave = false;         // a save code was loaded on the title screen
  const seenIntro = new Set();
  const inventory = {};           // itemId -> count (the bag)
  const unlocked = new Set();     // ids from STORY.unlocks the player owns
  const army = { extras: {}, assign: {} }; // extras: unlockId -> on/off ; assign: abilityId -> start square ('c1') or null
  const stats = {};               // running counters: check, capture, brilliant, win ...
  const tasks = {};               // taskId -> { progress, done }
  const taskEls = {};             // taskId -> { card, fill, count }
  let planOpen = false;

  const fill = t => String(t).replace(/\{(\w+)\}/g, (m, k) => (flags[k] !== undefined ? flags[k] : m));
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const speaker = name => (STORY.speakers && STORY.speakers[name]) || {};
  const isEvent = ch => ch.type === 'event';
  /** A chapter on a road you did not take (`when: { road: 'left' }`). */
  const skipped = i => Object.entries(chapters[i].when || {}).some(([k, v]) => flags[k] !== undefined && flags[k] !== v);
  /** Map column of each chapter: chapters sharing a `fork` name sit side by side. */
  const COLS = chapters.reduce((a, ch, i) => { a.push(i && ch.fork && chapters[i - 1].fork === ch.fork ? a[i - 1] : i ? a[i - 1] + 1 : 0); return a; }, []);
  /** The road you skipped, once the Dark Lord has opened it up again. */
  const openRoad = i => skipped(i) && !!flags.backtrack;
  /** A chapter with `redeemed` changes for good once you have beaten it (flags[redeemed.flag]). */
  const formOf = ch => {
    const r = ch.redeemed;
    return r && flags[r.flag] ? { ...ch, ...r, opponent: { ...ch.opponent, ...r.opponent } } : ch;
  };
  const nodeName = ch => (isEvent(ch) ? ch.name : formOf(ch).opponent.name);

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
    ((STORY.club || {}).coaches || []).forEach(c => { if (c.image) files.add(c.image); if (c.evilImage) files.add(c.evilImage); });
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
  const clubEl = $('club-view');
  const clubOpen = () => clubEl.parentNode === logEl && !clubEl.hidden;
  function addLine(cls) {
    const d = document.createElement('div');
    d.className = 'line ' + cls;
    if (clubOpen()) logEl.insertBefore(d, clubEl); // the club stays at the bottom
    else logEl.appendChild(d);
    return d;
  }

  /** Scroll so `el` sits just below the middle of the log (and `tail`, if given, is still visible). */
  function anchorTo(el, tail = el) {
    const h = logEl.clientHeight;
    if (clubOpen()) { // keep the coaches in view (from their heading, if they don't all fit)
      const top = Math.min(clubEl.offsetTop - 8, clubEl.offsetTop + clubEl.offsetHeight + 10 - h);
      logEl.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      return;
    }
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
    if (!CONFIG.typeMs || skipping) { shown.textContent = full; rest.remove(); return; }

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
  const boardTag = () => (background && game ? `[${game.chapter.opponent.name}] ` : '');

  /** Speech bubbles beside the avatars above and below the board. */
  const bubbleTimers = {};
  function showBubble(pos, text, action) {
    const b = $(pos + '-bubble');
    b.textContent = text;
    b.classList.toggle('action', !!action);
    b.hidden = false;
    clearTimeout(bubbleTimers[pos]);
    bubbleTimers[pos] = setTimeout(() => { b.hidden = true; }, Math.min(6500, 2500 + text.length * 45));
  }
  const hideBubbles = () => ['top', 'bottom'].forEach(p => { clearTimeout(bubbleTimers[p]); $(p + '-bubble').hidden = true; });
  function npcBubble(who, text, action) {
    if (background || !game || mode !== 'board' || who !== game.chapter.opponent.name) return;
    showBubble(foeAt(), fill(text), action);
  }

  function logSystem(t) {
    const d = addLine('system');
    d.textContent = boardTag() + fill(t);
    anchorTo(d);
  }
  async function logSay(who, text) {
    npcBubble(who, text);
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
    const open = game.moveLine;
    if (mover === 'b' && open && open.el === logEl.lastElementChild && open.num === fullmove && !open.black) {
      open.el.appendChild(part('b', san));
      open.black = true;
      anchorTo(open.el);
      return;
    }
    const d = addLine('move');
    d.appendChild(part(mover, boardTag() + (mover === 'w' ? `${fullmove}. ${san}` : `${fullmove}\u2026 ${san}`)));
    game.moveLine = { el: d, num: fullmove, black: mover === 'b' };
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
    for (const h of Object.values(game.hops || {}).flat()) { add('hl hop', h.from); add('hl hop', h.to); }
    if (game.hint) { const cls = game.hint.foe ? 'hl hint foe' : 'hl hint'; add(cls, game.hint.from); add(cls, game.hint.to); }
    for (const sq of game.danger || []) add('hl hint foe', sq);
    if (game.selected !== null) add('hl sel', game.selected);
    if (Chess.inCheck(s)) add('hl check', s.board.indexOf(s.turn + 'k'));
    for (const u of units(game)) {
      if (u.frozen) add('hl frozensq', u.sq);
      const planning = game.planning && game.planning.unit === u;
      const path = game.over || u.owner !== PLAYER ? [] : planning ? game.planning.path : u.plan ? u.plan.path.slice(u.plan.i) : [];
      const base = !planning && u.plan ? u.plan.i : 0;
      path.forEach((sq, n) => {
        const danger = game.active && Chess.isAttacked(s.board, sq, Chess.other(u.owner));
        const el = add('hl projsq' + (u.owner !== PLAYER ? ' foe' : '') + (danger ? ' danger' : ''), sq);
        const lab = document.createElement('span');
        lab.textContent = base + n + 1;
        el.appendChild(lab);
      });
    }
    const mine = game.gamble[PLAYER];
    if (mine && mine.queued >= 0) add('hl pick', mine.queued);
    if (game.picking === 'watch') s.board.forEach((p, sq) => { if (p && p[0] !== PLAYER && p[1] !== 'k') add('hl pick', sq); });
    else if (game.picking) s.board.forEach((p, sq) => { if (p === PLAYER + 'p') add('hl pick', sq); });
    for (const f of Object.values(game.frozen)) if (f) add('hl frozensq', f.sq);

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
      const u = p[1] === 'b' && unitAt(game, sq, p[0]);
      if (u) el.classList.add('proj', ...(u.frozen ? ['frozen'] : []));
      boardEl.appendChild(el);
      pieceEls.set(sq, el);
    });

    for (const [sq, moves] of game.targets) add('mark ' + (moves[0].captured ? 'capture' : 'move'), sq);
    if (game.planning) for (const sq of planReach(game)) add('mark plan', sq);
    if (mode === 'preview' && assignPick) for (const sq of pickCandidates()) add('hl pick', sq);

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
    updateCoach();
    updateClocks();
  }

  // ------------------------------------------------------------------ views: map / board / preview
  function setMode(m) {
    mode = m;
    stageEl.dataset.mode = m;
    tabEl.hidden = m === 'board' || m === 'club';
    tabEl.textContent = m === 'preview' ? UI.backToMap : (UI.customiseBoard || UI.viewBoard);
    $('custom-panel').hidden = m !== 'preview';
    if (m === 'preview') { assignPick = assignPick || firstAbilityToPick(); refreshPreview(); }
    if (m === 'map') focusMap();
  }

  // after the keyboard closes on phones, make sure the page isn't left panned
  const unpan = () => { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; };
  window.addEventListener('resize', unpan); document.addEventListener('focusout', () => setTimeout(unpan, 60));

  tabEl.onclick = () => setMode(mode === 'map' ? 'preview' : 'map');

  // ---- map camera: drag to pan, wheel / pinch / buttons to zoom (a CSS transform, so it is smooth and never scrolls the page)
  const vpEl = $('map-viewport');
  const view = { x: 0, y: 0, z: 1 };
  let mapSize = { W: 0, H: 0, pts: [] };
  let zoomTouched = false;

  function clampView() {
    const vw = vpEl.clientWidth, vh = vpEl.clientHeight, keep = 140; // always keep at least this much of the map on screen
    const mw = mapSize.W * view.z, mh = mapSize.H * view.z;
    view.x = Math.min(vw - keep, Math.max(keep - mw, view.x));
    view.y = Math.min(vh - keep, Math.max(keep - mh, view.y));
  }
  function applyView(glide = false) {
    clampView();
    mapEl.classList.toggle('glide', glide);
    mapEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
  }
  function zoomAt(factor, cx, cy) {
    const z = Math.min(CONFIG.mapMaxZoom, Math.max(CONFIG.mapMinZoom, view.z * factor));
    const k = z / view.z;
    view.x = cx - (cx - view.x) * k;
    view.y = cy - (cy - view.y) * k;
    view.z = z;
    zoomTouched = true;
    applyView();
  }
  /** Glide the camera so the node the player is up to sits in the middle. */
  function focusMap(glide = true) {
    if (!vpEl.clientWidth || !mapSize.pts.length) return;
    if (!zoomTouched) view.z = vpEl.clientWidth < 520 ? 0.8 : 1;
    const p = mapSize.pts[Math.min(cleared, mapSize.pts.length - 1)];
    view.x = vpEl.clientWidth / 2 - p.x * view.z;
    view.y = vpEl.clientHeight / 2 - p.y * view.z;
    applyView(glide);
  }

  const ptrs = new Map();
  let pan = null, pinch = null, dragged = false;
  vpEl.addEventListener('pointerdown', e => {
    if (e.target.closest('.map-ctl') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    mapEl.classList.remove('glide');
    if (ptrs.size === 1) { pan = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; dragged = false; }
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
      pan = null; dragged = true;
    }
  });
  vpEl.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const r = vpEl.getBoundingClientRect();
      zoomAt(d / pinch.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      pinch.d = d;
      return;
    }
    if (!pan) return;
    const dx = e.clientX - pan.sx, dy = e.clientY - pan.sy;
    if (!dragged && Math.hypot(dx, dy) > 6) {
      dragged = true;
      vpEl.classList.add('dragging');
      try { vpEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    if (dragged) { view.x = pan.vx + dx; view.y = pan.vy + dy; applyView(); }
  });
  const endPtr = e => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (!ptrs.size) {
      pan = null;
      vpEl.classList.remove('dragging');
      if (dragged) { mapDragEnd = performance.now(); }
    } else if (ptrs.size === 1) { // one finger left after a pinch: carry on panning from here
      const [p] = [...ptrs.values()];
      pan = { sx: p.x, sy: p.y, vx: view.x, vy: view.y };
    }
  };
  let mapDragEnd = 0;
  vpEl.addEventListener('pointerup', endPtr);
  vpEl.addEventListener('pointercancel', endPtr);
  vpEl.addEventListener('wheel', e => {
    e.preventDefault();
    const r = vpEl.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  const zoomBy = f => zoomAt(f, vpEl.clientWidth / 2, vpEl.clientHeight / 2);
  $('map-zoom-in').onclick = () => { mapEl.classList.add('glide'); zoomBy(1.25); };
  $('map-zoom-out').onclick = () => { mapEl.classList.add('glide'); zoomBy(0.8); };
  $('map-recenter').onclick = () => focusMap(true);
  window.addEventListener('resize', () => { if (mode === 'map') applyView(); });

  // ---- map: starts bottom-left, climbs to the top-right
  function mapLayout() {
    const n = COLS[COLS.length - 1] + 1, DX = 135, DY = 115, PX = 110, PY = 140;
    const W = PX * 2 + Math.max(0, n - 1) * DX, H = PY * 2 + Math.max(0, n - 1) * DY;
    const pts = chapters.map((ch, i) => {
      const c = COLS[i], sibs = COLS.filter(x => x === c).length, side = sibs > 1 ? (COLS.indexOf(c) === i ? -1 : 1) : 0;
      return { x: PX + c * DX + side * 68, y: H - PY - c * DY + Math.sin(c * 1.9) * 22 + side * 62 }; // -1 = the left road
    });
    return { W, H, pts, DX };
  }
  /** Far-ahead nodes and boss nodes hide in fog until they are next in line. */
  const isFogged = (i, c) => {
    const d = COLS[i] - (c < chapters.length ? COLS[c] : COLS[c - 1] + 1);
    return d > 0 && (d >= CONFIG.fogAhead || !!chapters[i].boss);
  };

  /** `prev` = how many chapters were cleared before the last change (so fog that just lifted can animate). */
  function renderMap(prev = cleared, justDone = -1) {
    const { W, H, pts, DX } = mapLayout();
    mapSize = { W, H, pts };
    mapEl.style.width = W + 'px';
    mapEl.style.height = H + 'px';

    let paths = '';
    for (let i = 0; i < chapters.length; i++) {
      for (let j = 0; j < chapters.length; j++) {
        if (COLS[j] !== COLS[i] + 1) continue;
        const a = pts[i], b = pts[j], k = DX * 0.45;
        const off = (skipped(i) && !openRoad(i)) || (skipped(j) && !openRoad(j));
        const cls = off ? 'fogged' : i < cleared ? 'done' : isFogged(j, cleared) ? 'fogged' : '';
        paths += `<path class="map-path ${cls}" d="M${a.x} ${a.y} C${a.x + k} ${a.y}, ${b.x - k} ${b.y}, ${b.x} ${b.y}"/>`;
      }
    }
    mapEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${paths}</svg>`;

    chapters.forEach((ch, i) => {
      const ev = isEvent(ch);
      const info = ev ? { image: ch.image, color: ch.color || '#8aa4c8' } : speaker(formOf(ch).opponent.name);
      const missed = i < cleared && ((ch.club && !flags.club) || (ch.moat && !myCoaches().includes('stockfish'))); // can still be visited
      const state = skipped(i) ? (!openRoad(i) ? 'locked skipped' : flags['done_' + ch.id] ? 'done' : 'current side')
        : missed ? 'current side' : i < cleared ? 'done' : COLS[i] === COLS[cleared] ? 'current' : 'locked';
      const fogNow = isFogged(i, cleared), fogLifting = isFogged(i, prev) && !fogNow;
      const clickable = state.startsWith('current') || (state === 'done' && !ev && !ch.noRematch);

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

      if (state.startsWith('current') || (ch.boss && !fogNow && state === 'locked')) {
        const tag = document.createElement('div');
        tag.className = 'node-tag';
        tag.textContent = ch.boss ? UI.mapBoss : state === 'current side' ? (missed ? 'Visit' : 'Side road') : UI.mapNext;
        node.appendChild(tag);
      }
      if (state === 'done' && !ev && !ch.noRematch) {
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
    if (!node || !mapWait || dragged || performance.now() - mapDragEnd < 80) return; // a drag is not a click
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


  // ------------------------------------------------------------------ your colour
  const WHITE_CHANCE = 0.75;
  function setSide(color) { PLAYER = color; flipped = color === 'b'; }
  /** Screen edge the opponent / you are drawn on (the Flip button can swap them). */
  const foeAt = () => (flipped === (PLAYER === 'w') ? 'bottom' : 'top');
  const meAt = () => (foeAt() === 'top' ? 'bottom' : 'top');

  // ------------------------------------------------------------------ army (what the player brings into EVERY fight)
  const UNL = id => (STORY.unlocks && STORY.unlocks[id]) || null;
  const mirrorSq = name => (PLAYER === 'w' ? name : name[0] + (9 - Number(name[1])));

  /** Standard start plus every extra piece the player has unlocked AND switched on in "Customise board". */
  function armyFEN() {
    const st = Chess.fromFEN(Chess.START_FEN);
    for (const id of unlocked) {
      const u = UNL(id);
      if (!u || u.type !== 'piece' || !army.extras[id]) continue;
      const sq = Chess.nameSq(mirrorSq(u.square));
      if (!st.board[sq]) st.board[sq] = PLAYER + u.piece.slice(-1);
    }
    return Chess.toFEN(st);
  }
  const startFEN = chapter => chapter.fen || armyFEN();

  /** The bishops with the projection power in this game: your assigned one, plus the opponent's if they have it. */
  function makeUnits(state, opp) {
    const out = [];
    for (const id of unlocked) {
      const u = UNL(id);
      if (!u || u.ability !== 'projection' || !army.assign[id]) continue;
      const sq = Chess.nameSq(mirrorSq(army.assign[id]));
      if (state.board[sq] === PLAYER + 'b') out.push({ owner: PLAYER, sq, cd: 0, frozen: false, plan: null, justSet: false, dead: false });
    }
    const theirs = (opp.powers || {}).projection;
    for (const name of [].concat(theirs || [])) {
      const color = Chess.other(PLAYER), sq = Chess.nameSq(color === 'w' ? name[0] + (9 - Number(name[1])) : name); // written for Black
      if (state.board[sq] === color + 'b') out.push({ owner: color, sq, cd: 0, frozen: false, plan: null, justSet: false, dead: false });
    }
    return out;
  }
  function makeGamble(opp) {
    const g = {}, fresh = () => ({ wait: gambleCfg().every, queued: -1, justSet: false });
    if (unlocked.has('gamble')) g[PLAYER] = fresh();
    if ((opp.powers || {}).gamble) g[Chess.other(PLAYER)] = fresh();
    return g;
  }
  const powerCfg = id => Object.assign({ every: 5 }, (STORY.abilities || {})[id]);
  /** g.long / g.lee = { w?: { wait, armed }, b?: ... } for whoever owns that power. */
  function makePower(id, opp) {
    const out = {}, fresh = () => ({ wait: powerCfg(id).every - 1, armed: false });
    if (unlocked.has(id)) out[PLAYER] = fresh();
    if ((opp.powers || {})[id]) out[Chess.other(PLAYER)] = fresh();
    return out;
  }
  /** Long Shot: a rook, bishop or queen moves or captures THROUGH one piece. Never takes a king. */
  function longMoves(state) {
    const me = state.turn, out = [], ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]], DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    state.board.forEach((piece, from) => {
      if (!piece || piece[0] !== me || !'rbq'.includes(piece[1])) return;
      for (const [dr, dc] of [...(piece[1] !== 'b' ? ORTH : []), ...(piece[1] !== 'r' ? DIAG : [])]) {
        let r = from >> 3, c = from & 7, jumped = false;
        for (;;) {
          r += dr; c += dc;
          if (r < 0 || r > 7 || c < 0 || c > 7) break;
          const to = r * 8 + c, target = state.board[to];
          if (!jumped) { if (target) jumped = true; continue; }
          if (target && (target[0] === me || target[1] === 'k')) break;
          const move = { from, to, piece, long: true };
          if (target) move.captured = target;
          const after = Chess.apply(state, move);
          if (!Chess.isAttacked(after.board, after.board.indexOf(me + 'k'), Chess.other(me))) out.push(move);
          if (target) break;
        }
      }
    });
    return out;
  }
  /** What the side to move may really do: an armed Long Shot adds moves, a watched piece loses them. */
  function applyPowers(g) {
    const color = g.state.turn;
    let list = Chess.legalMoves(g.state);
    if (color === PLAYER && g.long[color] && g.long[color].armed) list = list.concat(longMoves(g.state));
    const held = g.frozen[color];
    if (held) { const free = list.filter(m => m.from !== held.sq); if (free.length) list = free; }
    g.legal = list;
  }
  /** After `mover` moves: count down, and lift or drop any surveillance. */
  function tickPowers(g, mover, move) {
    const foe = Chess.other(mover);
    if (g.frozen[foe] && g.frozen[foe].sq === move.to) g.frozen[foe] = null; // the watched piece was taken
    const held = g.frozen[mover];
    if (held && --held.turns <= 0) g.frozen[mover] = null;
    for (const [id, set] of [['longshot', g.long], ['lockdown', g.lee], ['rookspawn', g.rooks]]) {
      const p = set[mover];
      if (!p) continue;
      if (id === 'longshot' && move.long) { p.wait = powerCfg(id).every; p.armed = false; }
      else {
        p.armed = false;
        if (p.wait > 0 && --p.wait === 0 && mover === PLAYER) logSystem(`${UNL(id).name} is ready! Press Act.`);
      }
    }
  }
  /** The boss with Surveillance watches your best piece for your next turn. */
  function bossWatches(g) {
    const p = g.lee[Chess.other(PLAYER)];
    if (!p || p.wait > 0) return;
    const movable = new Set(Chess.legalMoves(g.state).filter(m => m.piece[1] !== 'k').map(m => m.from));
    const best = [...movable].sort((a, b) => VAL[g.state.board[b][1]] - VAL[g.state.board[a][1]] || Math.random() - 0.5)[0];
    if (best === undefined) return;
    g.frozen[PLAYER] = { sq: best, turns: 1 };
    p.wait = powerCfg('lockdown').every;
    logSystem(`${g.chapter.opponent.name} is watching your piece on ${Chess.sqName(best)}. It cannot move this turn.`);
    Sound.sfx('freeze');
  }
  /** The boss with Long Shot takes it when it wins real material. */
  function bossLongShot(g) {
    const color = g.state.turn, p = g.long[color];
    if (!p || p.wait > 0) return null;
    let best = null, top = 2;
    for (const m of longMoves(g.state)) {
      if (!m.captured || (g.frozen[color] && g.frozen[color].sq === m.from)) continue;
      const after = Chess.apply(g.state, m);
      const net = VAL[m.captured[1]] - (Chess.isAttacked(after.board, m.to, after.turn) ? VAL[m.piece[1]] : 0);
      if (net > top) { top = net; best = m; }
    }
    return best;
  }
  function startWatch() {
    const g = game, p = g && g.lee[PLAYER];
    if (!p || !canPlay() || p.wait > 0) return;
    deselect();
    g.planning = null;
    g.picking = 'watch';
    updatePlanBar();
    render();
  }

  const projCfg = () => Object.assign({ hops: 3, cooldown: 2, freezeAt: 'arrival' }, (STORY.abilities || {}).projection);
  const gambleCfg = () => {
    const c = (STORY.abilities || {}).gamble || {};
    return { every: c.every || 5, odds: Object.assign({ r: 30, b: 25, proj: 5, n: 25, q: 10 }, c.odds) };
  };

  function grant(id, silent) {
    const u = UNL(id);
    if (!u || unlocked.has(id)) return;
    unlocked.add(id);
    if (u.type === 'piece' && army.extras[id] === undefined) army.extras[id] = true;
    if (!silent) { logSystem(`Unlocked: ${u.name}. Open "${UI.customiseBoard}" on the map to use it.`); Sound.sfx('check'); }
  }

  // ------------------------------------------------------------------ game state
  function initGame(chapter) {
    const state = Chess.fromFEN(startFEN(chapter));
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
      clock: makeClock(chapter.opponent),
      hops: { w: [], b: [] }, hint: null, moveLine: null, instant: false, slow: false, brilliant: null, rookWait: 0,
      units: makeUnits(state, chapter.opponent), gamble: makeGamble(chapter.opponent), planning: null, picking: false,
      long: makePower('longshot', chapter.opponent), lee: makePower('lockdown', chapter.opponent), frozen: { w: null, b: null },
      myMoves: 0, puzzle: false, rooks: makePower('rookspawn', chapter.opponent),
      session,
    };
    resetGameTasks();
    planOpen = false;
    $('plan-bar').hidden = true;
    drag = null;
    render();
    updateBars();
  }

  // ------------------------------------------------------------------ clocks
  /** opponent.time = seconds per side (0 or missing = no clock), opponent.increment = seconds added per move. */
  function makeClock(opp) {
    const t = Number(opp.time) || 0;
    if (t <= 0) return null;
    return { w: t * 1000, b: t * 1000, inc: (Number(opp.increment) || 0) * 1000 };
  }
  const clockRunning = () => !!(game && game.clock && game.active && !game.over && mode === 'board' && (game.ply >= 2 || game.instant));
  const overlayOpen = () => !!document.querySelector('.overlay:not([hidden])');
  const fmtClock = ms => {
    ms = Math.max(0, ms);
    if (ms < 10000) return (ms / 1000).toFixed(1);
    const sec = Math.ceil(ms / 1000);
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  };
  function updateClocks() {
    for (const [pos, side] of [['top', flipped ? 'w' : 'b'], ['bottom', flipped ? 'b' : 'w']]) {
      const el = $(pos + '-clock');
      el.hidden = !(game && game.clock);
      if (el.hidden) continue;
      const ms = game.clock[side];
      el.textContent = fmtClock(ms);
      el.classList.toggle('running', clockRunning() && game.state.turn === side);
      el.classList.toggle('low', ms <= CONFIG.lowTimeMs && !game.over);
    }
  }
  let lastTick = performance.now();
  setInterval(() => {
    const now = performance.now(), dt = now - lastTick;
    lastTick = now;
    if (mode !== 'board' || overlayOpen() || dt > 2000) return; // paused while a dialog is open or the tab slept
    let ticked = false;
    for (const g of match || (game ? [game] : [])) { // both of the twins' clocks run at once
      if (!g.clock || !g.active || g.over || (g.ply < 2 && !g.instant)) continue; // starts once both sides have moved (at once for the twins)
      const side = g.state.turn;
      const rush = g.puzzle && side === PLAYER ? (g.chapter.opponent.puzzles || {}).clockSpeed || 2 : 1;
      g.clock[side] -= dt * rush * (side === PLAYER && g.slow ? 0.85 : 1);
      ticked = true;
      if (g.clock[side] <= 0) {
        g.clock[side] = 0;
        withBoard(g, () => { updateClocks(); endGame({ over: true, result: 'timeout', winner: Chess.other(side), loser: side }); });
      }
    }
    if (ticked) { updateClocks(); if (match) twinStatus(); }
    if (puzzle && puzzle.g.clock) $('puzzle-clock').textContent = fmtClock(puzzle.g.clock[PLAYER]);
  }, 100);

  const canPlay = () => game && game.active && !game.over && !promoOpen && !game.puzzle && game.state.turn === PLAYER;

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
    if (mode === 'preview' && e.button <= 0) { const q = sqAt(e); if (q >= 0) { e.preventDefault(); previewClick(q); } return; }
    if (!canPlay() || e.button > 0) return;
    const sq = sqAt(e);
    if (sq < 0) return;
    e.preventDefault();
    const now = performance.now(), double = lastTap.sq === sq && now - lastTap.t < 400;
    lastTap = { sq, t: now };
    if (game.planning) { planClick(sq); return; }
    if (game.picking) { pickClick(sq); return; }
    if (double) { // double-click your projection bishop to start planning
      const u = unitAt(game, sq, PLAYER);
      if (u && !u.cd && !u.plan) { lastTap.sq = -1; startPlan(u); return; }
    }
    if (game.selected !== null && game.targets.has(sq)) { tryMove(sq, true); return; } // click-to-move
    const piece = game.state.board[sq];
    if (piece && piece[0] === PLAYER && bishopLocked(sq)) { deselect(); render(); return; }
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

  // ------------------------------------------------------------------ rule-breaking powers (yours and your opponents')
  // Projection bishop: plan up to 3 hops. After each of its owner's normal moves it makes one (2 moves a turn).
  //   If it lands on an attacked square it freezes there. Then a cooldown.
  // Lucky promotion ("gamble"): every 5 turns a chosen pawn turns into a random piece.
  const OPP = () => Chess.other(PLAYER);
  const units = (g, owner) => (g ? g.units.filter(u => !u.dead && (!owner || u.owner === owner)) : []);
  const unitAt = (g, sq, owner) => units(g, owner).find(u => u.sq === sq) || null;
  const newUnit = (owner, sq) => ({ owner, sq, cd: 0, frozen: false, plan: null, justSet: false, dead: false });
  const plural = n => `${n} move${n === 1 ? '' : 's'}`;
  const sideName = (g, c) => (c === PLAYER ? playerName() : g.chapter.opponent.name);
  const unitName = (g, u) => (u.owner === PLAYER ? 'Projection Bishop' : `${g.chapter.opponent.name}'s bishop`) +
    (units(g, u.owner).length > 1 ? ` (${Chess.sqName(u.sq)})` : '');
  const PIECE_NAME = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight', proj: 'Projection Bishop' };
  let lockMsgAt = 0, lastTap = { sq: -1, t: 0 };

  /** Squares holding a bishop that may not be moved by hand right now (frozen, or following its path). */
  function heldSquares(g, color) {
    const held = new Set(units(g, color).filter(u => u.frozen || u.plan).map(u => u.sq));
    if (g.frozen[color]) held.add(g.frozen[color].sq);
    if (held.size && g.legal.every(m => held.has(m.from))) return new Set(); // never leave a side with no move at all
    return held;
  }
  function bishopLocked(sq) {
    const u = unitAt(game, sq, PLAYER);
    if (!u || !heldSquares(game, PLAYER).has(sq)) return false;
    if (performance.now() - lockMsgAt > 1500) {
      lockMsgAt = performance.now();
      logSystem(u.frozen ? `Your projection bishop is frozen for ${plural(u.cd)}.` : 'Your projection bishop is following its locked-in path.');
    }
    return true;
  }

  /** Where a bishop of `color` on `from` can go (`origin`, its own starting square, counts as empty). Kings are never targets. */
  function bishopReach(board, from, origin, color = PLAYER) {
    const out = [], r0 = from >> 3, c0 = from & 7;
    for (const [dr, dc] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      let r = r0 + dr, c = c0 + dc;
      while (r >= 0 && r < 8 && c >= 0 && c < 8) {
        const sq = r * 8 + c, p = sq === origin ? null : board[sq];
        if (p) { if (p[0] !== color && p[1] !== 'k') out.push(sq); break; }
        out.push(sq);
        r += dr; c += dc;
      }
    }
    return out;
  }
  /** Squares you may add next. From the 2nd hop on, that includes the square the bishop started on. */
  function planReach(g) {
    const P = g && g.planning;
    if (!P || P.path.length >= projCfg().hops) return [];
    const from = P.path.length ? P.path[P.path.length - 1] : P.unit.sq;
    return bishopReach(g.state.board, from, P.unit.sq).filter(q => !P.path.includes(q));
  }

  function updatePlanBar() {
    const g = game, bar = $('plan-bar');
    bar.hidden = !(g && (g.planning || g.picking));
    if (bar.hidden) return;
    $('plan-lock').hidden = !!g.picking;
    if (g.picking) { $('plan-text').textContent = 'Lucky promotion: tap one of your pawns'; return; }
    const n = g.planning.path.length, max = projCfg().hops;
    $('plan-text').textContent = n ? `Projection ${n}/${max}: add squares or lock in` : `Projection: tap up to ${max} squares`;
    $('plan-lock').disabled = n === 0;
  }
  function startPlan(unit) {
    const g = game, u = unit || units(g, PLAYER).find(x => !x.cd && !x.plan);
    if (!u || !canPlay() || u.cd > 0 || u.plan) return;
    deselect();
    g.picking = false;
    g.planning = { unit: u, path: [] };
    updatePlanBar();
    render();
  }
  function planClick(sq) {
    const path = game.planning.path;
    if (path.length && path[path.length - 1] === sq) path.pop();
    else if (planReach(game).includes(sq)) path.push(sq);
    updatePlanBar();
    render();
  }
  function lockPlan() {
    const g = game, P = g && g.planning;
    if (!P || !P.path.length) return;
    P.unit.plan = { path: [...P.path], i: 0 };
    g.planning = null;
    updatePlanBar();
    render();
    Sound.sfx('proj');
    logSystem(`Projection locked in: ${P.unit.plan.path.map(Chess.sqName).join(' \u2192 ')}. Now make your normal move; the bishop follows it with its first hop.`);
  }
  function cancelPlan() {
    const g = game;
    if (!g) return;
    if (g.planning || g.picking) { g.planning = null; g.picking = false; updatePlanBar(); render(); return; }
    const u = units(g, PLAYER).find(x => x.plan && x.plan.i === 0);
    if (u) { u.plan = null; render(); logSystem('Projection cancelled.'); }
  }
  $('plan-lock').onclick = lockPlan;
  $('plan-cancel').onclick = cancelPlan;

  function endProjection(u, how) { // how: 'done' | 'frozen' | 'broken'
    u.plan = null;
    u.cd = projCfg().cooldown;
    u.justSet = true;
    u.frozen = how === 'frozen';
  }

  function logHop(color, san) {
    const sp = document.createElement('span');
    sp.className = 'mv proj';
    const dot = document.createElement('i');
    dot.className = 'mv-dot ' + color;
    sp.append(dot, document.createTextNode('\u27E1' + san));
    const open = game.moveLine;
    if (open && open.el === logEl.lastElementChild) open.el.appendChild(sp);
    else { const d = addLine('move'); if (background) sp.prepend(boardTag()); d.appendChild(sp); game.moveLine = { el: d, num: -1, black: true }; }
    anchorTo(game.moveLine.el);
  }

  /** A position changed outside a normal move: refresh it and see whether the game just ended. */
  function settle(g, state) {
    g.state = state;
    g.legal = Chess.legalMoves(state);
    const key = Chess.positionKey(state);
    g.reps.set(key, (g.reps.get(key) || 0) + 1);
    return Chess.status(state, g.legal);
  }

  /** One planned hop for one bishop, right after its owner's normal move. Returns true if the game ended. */
  function executeHop(g, u) {
    const cfg = projCfg(), to = u.plan.path[u.plan.i], mine = u.owner === PLAYER;
    const T = { ...g.state, turn: u.owner, ep: -1 }; // pretend it is still the owner's turn for this extra move
    const mv = Chess.legalMoves(T).find(m => m.from === u.sq && m.to === to && !(m.captured && m.captured[1] === 'k'));
    if (!mv) {
      endProjection(u, 'broken');
      logSystem(`The projection fell apart (the path was blocked). ${unitName(g, u)} cooldown: ${plural(cfg.cooldown)}.`);
      return false;
    }
    const R = Chess.apply(T, mv);
    R.fullmove = g.state.fullmove;
    R.ep = g.state.ep;
    const covered = Chess.isAttacked(R.board, to, Chess.other(u.owner));

    if (covered && cfg.freezeAt === 'start') { // variant: the bishop never leaves if the landing square is covered
      endProjection(u, 'frozen');
      Sound.sfx('freeze');
      logSystem(`${Chess.sqName(to)} is covered! ${unitName(g, u)} freezes on ${Chess.sqName(u.sq)} for ${plural(cfg.cooldown)}.`);
      return false;
    }

    const san = Chess.san(T, mv);
    g.hops[u.owner].push({ from: mv.from, to: mv.to });
    if (mv.captured) {
      g.captured[u.owner].push(mv.captured);
      captureAt(g, to, u.owner);
    }
    u.sq = to;
    u.plan.i++;
    const st = settle(g, R);
    render([{ from: mv.from, to }]);
    updateBars();
    logHop(u.owner, san);
    Sound.sfx(st.check && !st.over ? 'check' : mv.captured ? 'capture' : 'proj');
    if (mine) {
      trackEvent('hop');
      if (mv.captured) trackEvent('capture');
      if (st.check) trackEvent('check');
    }
    if (st.over) { endGame(st); return true; }

    if (covered) {
      endProjection(u, 'frozen');
      Sound.sfx('freeze');
      logSystem(`${Chess.sqName(to)} is under attack! ${unitName(g, u)} is frozen there for ${plural(cfg.cooldown)}.`);
    } else if (u.plan.i >= u.plan.path.length) {
      endProjection(u, 'done');
      logSystem(`Projection complete. ${unitName(g, u)} cooldown: ${plural(cfg.cooldown)}.`);
    }
    render();
    return false;
  }
  function runHops(g, color) {
    for (const u of units(g, color)) if (!u.dead && u.plan && executeHop(g, u)) return true;
    return false;
  }

  /** Something of colour `by` landed on `sq`: a bishop or queued pawn standing there is gone. */
  function captureAt(g, sq, by) {
    const u = unitAt(g, sq, Chess.other(by));
    if (u) { u.dead = true; u.plan = null; logSystem(u.owner === PLAYER ? 'Your projection bishop was captured!' : 'The projecting bishop was captured!'); }
    const gm = g.gamble[Chess.other(by)];
    if (gm && gm.queued === sq) { gm.queued = -1; if (Chess.other(by) === PLAYER) logSystem('That pawn was captured. Your promotion is still ready.'); }
  }

  // ---- lucky promotion
  function rollPiece(withProjection) {
    const odds = gambleCfg().odds, w = { r: odds.r, b: odds.b, proj: odds.proj, n: odds.n, q: odds.q };
    if (!withProjection) { w.b += w.proj; w.proj = 0; }
    let x = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const k of Object.keys(w)) { x -= w[k]; if (x < 0) return k; }
    return 'n';
  }
  /** Turn the queued pawn into its random piece. Returns true if that ended the game. */
  function runGamble(g, color) {
    const gm = g.gamble[color];
    if (!gm || gm.queued < 0) return false;
    const sq = gm.queued, mine = color === PLAYER;
    gm.queued = -1;
    if (g.state.board[sq] !== color + 'p') return false;
    const got = rollPiece(mine && unlocked.has('projection'));
    const board = g.state.board.slice();
    board[sq] = color + (got === 'proj' ? 'b' : got);
    if (got === 'proj') g.units.push(newUnit(color, sq));
    gm.wait = gambleCfg().every;
    gm.justSet = true;
    const st = settle(g, { ...g.state, board, halfmove: 0 });
    render();
    updateBars();
    const d = addLine('gamble');
    d.textContent = `\uD83C\uDFB2 ${boardTag()}${mine ? 'Your' : sideName(g, color) + "'s"} pawn on ${Chess.sqName(sq)} became a ${PIECE_NAME[got]}!`;
    anchorTo(d);
    Sound.sfx(got === 'q' || got === 'proj' ? 'brilliant' : 'task');
    if (st.over) { endGame(st); return true; }
    return false;
  }
  function startPick() {
    const g = game, gm = g && g.gamble[PLAYER];
    if (!gm || !canPlay() || gm.wait > 0 || gm.queued >= 0) return;
    deselect();
    g.planning = null;
    g.picking = true;
    updatePlanBar();
    render();
  }
  function pickClick(sq) {
    const g = game;
    if (g.picking === 'watch') {
      const p = g.state.board[sq];
      if (!p || p[0] === PLAYER || p[1] === 'k') return;
      g.frozen[Chess.other(PLAYER)] = { sq, turns: 2 };
      g.lee[PLAYER].wait = powerCfg('lockdown').every;
      g.picking = false;
      updatePlanBar();
      render();
      logSystem(`The piece on ${Chess.sqName(sq)} is under surveillance. It cannot move for 2 turns.`);
      Sound.sfx('freeze');
      return;
    }
    if (g.state.board[sq] !== PLAYER + 'p') return;
    g.gamble[PLAYER].queued = sq;
    g.picking = false;
    updatePlanBar();
    render();
    logSystem(`The pawn on ${Chess.sqName(sq)} will transform after your next move.`);
  }

  // ---- opponents using the same powers
  /** Search every path for the projecting bishop: captures are good, landing on a covered square is bad. */
  function aiPlan(g, u) {
    const me = u.owner, foe = Chess.other(me), hops = projCfg().hops;
    const legalFirst = new Set(Chess.legalMoves({ ...g.state, turn: me, ep: -1 }).filter(m => m.from === u.sq).map(m => m.to));
    let best = null, bestScore = 0;
    const walk = (board, from, path, score) => {
      if (path.length) {
        const s = score + Math.random() * 0.5;
        if (s > bestScore) { bestScore = s; best = [...path]; }
      }
      if (path.length >= hops) return;
      for (const to of bishopReach(board, from, -1, me)) {
        if (path.includes(to) || (!path.length && !legalFirst.has(to))) continue;
        const next = board.slice();
        const gain = next[to] ? VAL[next[to][1]] * 10 : 0;
        next[to] = next[from];
        next[from] = null;
        if (Chess.isAttacked(next, to, foe)) { // it would freeze here: only worth it for a big prize
          const s = score + gain - 35;
          if (s > bestScore) { bestScore = s; best = [...path, to]; }
          continue;
        }
        const k = next.indexOf(foe + 'k');
        const threat = Chess.isAttacked(next, k, me) ? 4 : bishopReach(next, to, -1, me).some(q => next[q] && VAL[next[q][1]] >= 5) ? 2 : 0;
        path.push(to);
        walk(next, to, path, score + gain + threat);
        path.pop();
      }
    };
    walk(g.state.board.slice(), u.sq, [], 0);
    return best;
  }
  /** After the opponent's normal move: project, hop and gamble. Returns true if the game ended. */
  function opponentPowers(g) {
    const color = OPP();
    for (const u of units(g, color)) {
      if (u.plan || u.cd > 0 || g.ply < 6) continue;
      const path = aiPlan(g, u);
      if (!path) continue;
      u.plan = { path, i: 0 };
      Sound.sfx('proj');
      logSystem(`${g.chapter.opponent.name} projects a bishop! Guess where it is going and cover the square to freeze it.`);
    }
    if (runHops(g, color)) return true;
    const gm = g.gamble[color];
    if (gm && gm.wait <= 0) {
      const pawns = g.state.board.map((p, sq) => (p === color + 'p' ? sq : -1)).filter(sq => sq >= 0);
      const rank = sq => (color === 'b' ? sq >> 3 : 7 - (sq >> 3)) - (Chess.isAttacked(g.state.board, sq, PLAYER) ? 10 : 0) + Math.random();
      if (pawns.length) { gm.queued = pawns.sort((a, b) => rank(b) - rank(a))[0]; if (runGamble(g, color)) return true; }
    }
    return false;
  }

  /** After each of a side's turns: tick its cooldowns (one that just started does not tick this turn). */
  function tickCooldowns(g, color) {
    for (const u of units(g, color)) {
      if (u.cd <= 0) continue;
      if (u.justSet) { u.justSet = false; continue; }
      u.cd--;
      if (u.cd === 0) {
        logSystem(u.frozen ? `${unitName(g, u)} thaws out. It can move again.` : `${unitName(g, u)} is ready again.`);
        u.frozen = false;
      }
    }
    const gm = g.gamble[color];
    if (!gm) return;
    if (gm.justSet) { gm.justSet = false; return; }
    if (gm.wait > 0 && --gm.wait === 0 && color === PLAYER) logSystem('Lucky promotion is ready! Press Act.');
  }
  /** After every full move: list the active cooldowns / projections. */
  function announceStatus(g) {
    const parts = [];
    for (const u of units(g)) {
      if (u.plan) parts.push(u.owner === PLAYER
        ? `${unitName(g, u)}: next hop ${u.plan.i + 1}/${u.plan.path.length} to ${Chess.sqName(u.plan.path[u.plan.i])}`
        : `${unitName(g, u)}: projecting`);
      else if (u.cd > 0) parts.push(`${unitName(g, u)}: cooldown ${plural(u.cd)}${u.frozen ? ` (frozen on ${Chess.sqName(u.sq)})` : ''}`);
    }
    for (const [id, set] of [['longshot', g.long], ['lockdown', g.lee], ['rookspawn', g.rooks]]) {
      for (const [c, p] of Object.entries(set)) if (p.wait > 0) parts.push(`${c === PLAYER ? UNL(id).name : sideName(g, c) + "'s " + UNL(id).name}: ${plural(p.wait)}`);
    }
    for (const [c, gm] of Object.entries(g.gamble)) {
      if (gm.wait > 0) parts.push(`${c === PLAYER ? 'Lucky promotion' : sideName(g, c) + "'s promotion"}: ${plural(gm.wait)}`);
    }
    if (!parts.length) return;
    const d = addLine('cooldowns');
    d.textContent = '\u23F3 ' + boardTag() + parts.join('  \u00b7  ');
    anchorTo(d);
  }

  // ------------------------------------------------------------------ brilliant moves
  /** Cheap pre-check: did the move leave a minor piece or better en prise at a real material loss (a sacrifice)? */
  function looksLikeSacrifice(move, after) {
    const V = VAL[move.piece[1]];
    if (V < 3) return false;
    const gain = move.captured ? VAL[move.captured[1]] : 0;
    const caps = Chess.legalMoves(after).filter(m => m.to === move.to && m.captured);
    if (!caps.length) return false;
    let worst = Infinity;
    for (const m of caps) {
      const n = Chess.apply(after, m);
      const recapture = Chess.legalMoves(n).some(r => r.to === move.to && r.captured);
      const net = gain - V + (recapture ? VAL[m.piece[1]] : 0);
      worst = Math.min(worst, net);
    }
    return worst <= -2;
  }
  async function maybeBrilliant(g, before, move, after, san) {
    if (!looksLikeSacrifice(move, after) || !ChessAI.available) return;
    const best = await ChessAI.analyze(Chess.toFEN(before), 10);
    const aft = await ChessAI.analyze(Chess.toFEN(after), 10);
    if (!best || !aft || g.session !== session) return;
    const ev = -aft.cp; // the engine scored it for the opponent, who is to move
    if (ev >= -50 && ev >= best.cp - 70 && best.cp < 700) {
      const d = addLine('brilliant');
      d.textContent = `\u2728 Brilliant move! ${san}`;
      anchorTo(d);
      Sound.sfx('brilliant');
      trackEvent('brilliant');
    }
  }

  // ------------------------------------------------------------------ tasks (quests that pin to the top once scrolled past)
  const taskDef = id => (STORY.tasks && STORY.tasks[id]) || null;
  let rewardChain = Promise.resolve();

  function makeTaskCard(id, announce) {
    const t = tasks[id];
    const card = addLine('task' + (t.done ? ' done' : ''));
    card.innerHTML = '<div class="t-head"><span class="t-title"></span><span class="t-tag"></span></div><div class="t-desc"></div><div class="t-bar"><i></i></div>';
    taskEls[id] = { card, title: card.querySelector('.t-title'), tag: card.querySelector('.t-tag'), desc: card.querySelector('.t-desc'), fill: card.querySelector('.t-bar i') };
    paintTask(id);
    anchorTo(card);
    if (announce) Sound.sfx('task');
  }
  function paintTask(id) {
    const d = taskDef(id), t = tasks[id], e = taskEls[id];
    if (!d || !e) return;
    const goal = d.goal || 1;
    e.title.textContent = d.title;
    e.desc.textContent = fill(d.desc || '');
    e.tag.textContent = t.done ? 'Task complete \u2713' : goal > 1 ? `Task \u00b7 ${Math.min(t.progress, goal)}/${goal}` : 'Task';
    e.fill.style.width = (t.done ? 100 : Math.min(100, (t.progress / goal) * 100)) + '%';
    e.card.classList.toggle('done', t.done);
    updateTray();
  }
  function giveTask(id) {
    if (!taskDef(id) || tasks[id]) return;
    tasks[id] = { progress: 0, done: false };
    makeTaskCard(id, true);
  }
  function completeTask(id) {
    const t = tasks[id], d = taskDef(id);
    t.done = true;
    paintTask(id);
    Sound.sfx('task');
    logSystem(`\u2713 Task complete: ${d.title}`);
    if (d.reward) {
      rewardChain = rewardChain.then(async () => { // rewards wait until the fight is over so dialogue never talks over a game
        while (game && game.active && !game.over && mode === 'board') await sleep(500);
        await play(d.reward);
      });
    }
  }
  /** Count something that happened. Tasks with a matching `on` advance. */
  function trackEvent(name, n = 1, data = {}) {
    stats[name] = (stats[name] || 0) + n;
    for (const id of Object.keys(tasks)) {
      const t = tasks[id], d = taskDef(id);
      if (!d || t.done || d.on !== name || (d.target && d.target !== data.chapter)) continue;
      t.progress += n;
      if (t.progress >= (d.goal || 1)) completeTask(id); else paintTask(id);
    }
  }
  function resetGameTasks() {
    for (const id of Object.keys(tasks)) {
      const d = taskDef(id);
      if (d && d.scope === 'game' && !tasks[id].done && tasks[id].progress) { tasks[id].progress = 0; paintTask(id); }
    }
  }
  function restoreTaskCards() {
    logEl.querySelectorAll('.line.task').forEach(n => n.remove());
    for (const k of Object.keys(taskEls)) delete taskEls[k];
    const open = Object.keys(tasks).filter(id => taskDef(id) && !tasks[id].done);
    if (open.length) logSystem('Your tasks:');
    open.forEach(id => makeTaskCard(id, false));
  }

  const trayEl = $('task-tray');
  function updateTray() {
    const top = logEl.scrollTop, ids = [];
    for (const id of Object.keys(tasks)) {
      const e = taskEls[id];
      if (tasks[id].done || !e || !e.card.isConnected) continue;
      if (e.card.offsetTop + e.card.offsetHeight < top + 4) ids.push(id); // its card has scrolled out of the top: pin it
    }
    trayEl.style.top = document.querySelector('.log-head').offsetHeight + 'px';
    trayEl.hidden = !ids.length;
    trayEl.replaceChildren(...ids.map(id => {
      const d = taskDef(id), t = tasks[id], goal = d.goal || 1;
      const chip = document.createElement('div');
      chip.className = 'task-chip';
      const a = document.createElement('span'), b = document.createElement('span');
      a.textContent = d.title;
      b.textContent = goal > 1 ? `${Math.min(t.progress, goal)}/${goal}` : '';
      chip.append(a, b);
      chip.onclick = () => logEl.scrollTo({ top: Math.max(0, taskEls[id].card.offsetTop - 70), behavior: 'smooth' });
      return chip;
    }));
  }
  logEl.addEventListener('scroll', () => requestAnimationFrame(updateTray), { passive: true });

  // ------------------------------------------------------------------ "Customise board" (the old View current board)
  let assignPick = null;
  const abilityUnlockIds = () => [...unlocked].filter(id => (UNL(id) || {}).type === 'ability');
  const firstAbilityToPick = () => abilityUnlockIds().find(id => !army.assign[id]) || null;
  function pickCandidates() {
    const u = UNL(assignPick);
    if (!u || !game) return [];
    const letter = (u.pieces || ['b'])[0].slice(-1), out = [];
    game.state.board.forEach((p, sq) => { if (p === PLAYER + letter) out.push(sq); });
    return out;
  }
  function previewClick(sq) {
    if (!assignPick || !pickCandidates().includes(sq)) return;
    const name = Chess.sqName(sq);
    const was = army.assign[assignPick] === name;
    for (const k of Object.keys(army.assign)) if (army.assign[k] === name) army.assign[k] = null; // one ability per piece
    army.assign[assignPick] = was ? null : name;
    refreshPreview();
  }
  function refreshPreview() {
    setSide(HOME);
    initGame(chapters[nextBattleIndex()]);
    renderCustom();
  }
  function renderCustom() {
    const p = $('custom-panel');
    p.replaceChildren();
    const make = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
    p.appendChild(make('h3', '', UI.customiseBoard || 'Customise board'));
    const pieceIds = [...unlocked].filter(id => (UNL(id) || {}).type === 'piece'), abIds = abilityUnlockIds();
    const powers = [...unlocked].filter(id => (UNL(id) || {}).type === 'power');
    const coaches = myCoaches();
    if (coaches.length) {
      p.appendChild(make('h3', '', 'Current coach'));
      const row = make('div', 'row coach-row');
      for (const id of coaches) {
        const chip = make('button', 'coach-tile' + (flags.coach === id ? ' on' : ''));
        chip.title = `${coachInfo(id).name}: ${coachInfo(id).abilityText}`;
        chip.append(makeAvatar(coachInfo(id).name, coachInfo(id)));
        chip.setAttribute('aria-label', coachInfo(id).name);
        chip.onclick = () => { flags.coach = id; renderCustom(); };
        row.appendChild(chip);
      }
      p.appendChild(row);
    }
    for (const id of powers) p.appendChild(make('p', 'note', `${UNL(id).name}: use it in a fight with Act.`));
    if (!pieceIds.length && !abIds.length && !powers.length && !coaches.length) {
      p.appendChild(make('p', 'note', 'Win fights to unlock extra pieces and piece abilities. They will show up here.'));
      return;
    }
    if (pieceIds.length) {
      p.appendChild(make('p', 'note', 'Extra pieces: switch them on or off for every fight.'));
      const row = make('div', 'row');
      for (const id of pieceIds) {
        const c = make('button', 'chip' + (army.extras[id] ? ' on' : ''), `${army.extras[id] ? '\u2713 ' : ''}${UNL(id).name}`);
        c.onclick = () => { army.extras[id] = !army.extras[id]; refreshPreview(); };
        row.appendChild(c);
      }
      p.appendChild(row);
    }
    if (abIds.length) {
      p.appendChild(make('p', 'note', 'Abilities: pick one, then tap the piece on the board that should get it.'));
      const row = make('div', 'row');
      for (const id of abIds) {
        const u = UNL(id), at = army.assign[id];
        const c = make('button', 'chip blue' + (assignPick === id || at ? ' on' : ''), `${u.name} \u2192 ${at || 'tap a piece'}`);
        c.title = u.desc || '';
        c.onclick = () => { assignPick = assignPick === id ? null : id; refreshPreview(); };
        row.appendChild(c);
        if (at) { const x = make('button', 'chip', 'Remove'); x.onclick = () => { army.assign[id] = null; refreshPreview(); }; row.appendChild(x); }
      }
      p.appendChild(row);
    }
  }

  // ------------------------------------------------------------------ making moves
  function commitMove(move, animate) {
    const g = game;
    const s = g.state, mover = s.turn;
    const san = move.illegal || move.long ? `${GLYPH[s.board[move.from][1]]}${Chess.sqName(move.from)}\u21E2${Chess.sqName(move.to)}${move.illegal ? '??' : '!'}` : Chess.san(s, move);

    const before = s;
    g.state = Chess.apply(s, move);
    g.legal = Chess.legalMoves(g.state);
    g.lastMove = move;
    g.hops[mover] = [];
    g.hint = null;
    g.danger = null;
    g.ply++;
    if (move.captured) g.captured[mover].push(move.captured);
    deselect();
    if (move.captured) captureAt(g, move.to, mover);
    const moved = unitAt(g, move.from, mover);
    if (moved) moved.sq = move.to;
    const gm = g.gamble[mover];
    if (gm && gm.queued === move.from) gm.queued = move.promo ? -1 : move.to;

    const spawned = mover !== PLAYER && spawnRook(g);

    const anims = [];
    if (animate) {
      anims.push({ from: move.from, to: move.to });
      if (move.flag === 'castleK') anims.push({ from: move.to + 1, to: move.to - 1 });
      if (move.flag === 'castleQ') anims.push({ from: move.to - 2, to: move.to + 1 });
    }
    if (g.clock && g.ply > 2) g.clock[mover] += g.clock.inc; // increment starts once the clocks run
    render(anims);
    updateBars();
    logMove(s.fullmove, mover, san);
    tickPowers(g, mover, move);
    if (move.illegal) callOut(g, s, move);
    if (spawned) { logSystem(`${g.chapter.opponent.name} spawns a rook on ${spawned}!`); Sound.sfx('freeze'); }

    const key = Chess.positionKey(g.state);
    g.reps.set(key, (g.reps.get(key) || 0) + 1);
    let st = Chess.status(g.state, g.legal);
    if (!st.over && g.reps.get(key) >= 3) st = { over: true, result: 'repetition', check: st.check };

    if (st.check && !st.over) Sound.sfx('check');
    else Sound.sfx(move.captured ? 'capture' : 'move');
    if (st.over) { endGame(st); return; }

    if (mover === PLAYER) {
      g.myMoves++;
      g.lastPlayer = { capture: !!move.captured, check: st.check };
      if (st.check) trackEvent('check');
      if (move.captured) trackEvent('capture');
      const after = g.state;
      maybeBrilliant(g, before, move, after, san);
      if (runHops(g, mover) || runGamble(g, mover)) return; // the game ended on an extra move
      tickCooldowns(g, mover);
    } else {
      if (opponentPowers(g)) return;
      react(g, move, st);
      tickCooldowns(g, mover);
      bossWatches(g);
      announceStatus(g);
      coachNudge(g, move, st);
      updateCoach();
      if (flags.coach === 'magnus') findBrilliant(g).then(() => { if (game === g) updateCoach(); });
    }

    applyPowers(g);
    render();
    if (g.state.turn !== PLAYER) { scheduleAI(); return; }
    const every = (g.chapter.opponent.puzzles || {}).every;
    if (every && (g.myMoves + 1) % every === 0) openPuzzle(g);
  }

  // ---- the final boss cheats. opponent.cheat = { normal, illegal, blunder (chances per move), rooks: { square, cooldown } }
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  function spawnRook(g) {
    const cfg = (g.chapter.opponent.cheat || {}).rooks;
    if (!cfg) return null;
    if (g.rookWait > 0) { g.rookWait--; return null; }
    const corner = Chess.other(PLAYER) === 'b' ? 'a8' : 'a1'; // its own queen's-rook corner
    const sq = Chess.nameSq(corner);
    if (g.state.board[sq]) return null;
    const board = [...g.state.board];
    board[sq] = Chess.other(PLAYER) + 'r';
    g.state = { ...g.state, board };
    g.legal = Chess.legalMoves(g.state);
    g.rookWait = cfg.cooldown ?? 3;
    return corner;
  }

  /** The same trick in your hands (the Rook Spawner power). It does not use up your turn. */
  function summonRook(g) {
    const p = g.rooks[PLAYER], corner = PLAYER === 'w' ? 'a1' : 'a8', sq = Chess.nameSq(corner);
    if (!p || p.wait > 0 || !canPlay()) return;
    if (g.state.board[sq]) { logSystem(`${corner} is occupied. Clear the corner first.`); return; }
    const board = [...g.state.board];
    board[sq] = PLAYER + 'r';
    if (Chess.isAttacked(board, board.indexOf(Chess.other(PLAYER) + 'k'), PLAYER)) { logSystem('A rook there would give check on your own turn. Not allowed.'); return; }
    g.state = { ...g.state, board };
    p.wait = powerCfg('rookspawn').every;
    applyPowers(g);
    deselect();
    render();
    updateBars();
    Sound.sfx('task');
    logSystem(`A rook appears on ${corner}.`);
  }

  async function cheatingMove(g, opp) {
    const c = { normal: 0, illegal: 0, blunder: 0, ...opp.cheat }, roll = Math.random(), state = g.state;
    if (roll < c.illegal) {
      const move = await illegalMove(state, opp.ban);
      if (move) return move;
    } else if (roll < c.illegal + c.blunder) return blunderMove(state);
    else if (roll < c.illegal + c.blunder + c.normal) return ChessAI.chooseMove(state, { ...opp, skill: 6, depth: 6 });
    return ChessAI.chooseMove(state, opp);
  }

  /** Throws material away on purpose: the move that leaves the most valuable thing hanging. */
  function blunderMove(state) {
    let worst = [], v = -Infinity;
    for (const m of Chess.legalMoves(state)) {
      const after = Chess.apply(state, m), mine = VALUE[state.board[m.from][1]];
      const score = (Chess.isAttacked(after.board, m.to, after.turn) ? mine : 0) - (m.captured ? VALUE[m.captured[1]] : 0);
      if (score > v) { v = score; worst = [m]; } else if (score === v) worst.push(m);
    }
    return pick(worst);
  }

  /** Any piece (not the king) jumps wherever it helps most. It may not take the king or hand out instant checkmate. */
  async function illegalMove(state, ban) {
    const me = state.turn, foe = Chess.other(me), legal = new Set(Chess.legalMoves(state).map(m => m.from * 64 + m.to));
    const found = [];
    for (let from = 0; from < 64; from++) {
      const piece = state.board[from];
      if (!piece || piece[0] !== me || piece[1] === 'k' || (ban && ban.has(from))) continue;
      for (let to = 0; to < 64; to++) {
        const target = state.board[to];
        if (legal.has(from * 64 + to) || (target && (target[0] === me || target[1] === 'k'))) continue;
        if (piece[1] === 'p' && (to < 8 || to >= 56)) continue;
        const move = { from, to, piece, illegal: true };
        if (target) move.captured = target;
        const after = Chess.apply(state, move);
        if (Chess.isAttacked(after.board, after.board.indexOf(me + 'k'), foe)) continue;
        const hanging = Chess.isAttacked(after.board, to, foe);
        const score = (target ? VALUE[target[1]] * 10 : 0) - (hanging ? VALUE[piece[1]] * 8 : 0) + (Chess.inCheck(after) ? 4 : 0) + Math.random();
        found.push({ move, after, score });
      }
    }
    found.sort((a, b) => b.score - a.score);
    let best = null, bestCp = Infinity, tried = 0;
    for (const f of found) {
      if (tried >= 6) break;
      const st = Chess.status(f.after);
      if (st.over) continue; // no instant wins or stalemates
      tried++;
      const res = await ChessAI.analyze(Chess.toFEN(f.after), 8);
      const cp = res ? res.cp : -f.score; // from your side: lower is better for the cheat
      if (cp < bestCp) { bestCp = cp; best = f.move; }
    }
    return best;
  }

  /** Your current coach shouts when the boss breaks the rules. */
  function callOut(g, before, move) {
    const c = coachInfo(flags.coach), who = c ? c.name : 'Great Sage';
    const piece = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' }[before.board[move.from][1]];
    const text = `Illegal move! That ${piece} cannot get from ${Chess.sqName(move.from)} to ${Chess.sqName(move.to)}.`;
    showBubble(meAt(), text);
    logSay(who, text);
    Sound.sfx('check');
  }

  function scheduleAI() {
    const g = game;
    const alive = () => g.session === session && !g.over && (match ? match.includes(g) : game === g);
    setTimeout(async () => {
      if (!alive()) return;
      const opp = { ...g.chapter.opponent };
      if (g.clock) { // never think for longer than ~1/25 of the time left
        const cap = Math.max(60, Math.floor(g.clock[g.state.turn] / 25));
        opp.movetime = Math.min(opp.movetime || cap, cap);
      }
      opp.ban = heldSquares(g, g.state.turn);
      const hissed = g.hissed;
      if (hissed) Object.assign(opp, { skill: 0, depth: 1, style: null, cheat: null, blunder: 0 }); // Mittens rattled them
      const move = (hissed ? null : bossLongShot(g)) || await (opp.cheat ? cheatingMove(g, opp) : ChessAI.chooseMove(g.state, opp));
      if (hissed && alive()) { g.hissed = false; g.hissAt = g.ply + 12; } // six of your moves
      if (!alive()) return;
      if (!ChessAI.available && !engineWarned) {
        engineWarned = true;
        logSystem('Heads up: the chess engine could not start. Opponents are playing random moves. Check that the whole stockfish folder is next to index.html.');
      }
      const apply = () => {
        if (!alive()) return;
        if (match && (drag || promoOpen)) { setTimeout(apply, 120); return; } // don't yank a piece out of the player's hand
        withBoard(g, () => commitMove(move, g === game && !background));
      };
      apply();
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
      if (opp.quiet) { npcBubble(opp.name, line, true); logNarration(line); } else logSay(opp.name, line);
    }
    coachReact(g, move, st);
  }

  function endGame(st) {
    game.over = true;
    if (game.puzzle) closePuzzle();
    let outcome = 'draw', text;
    if (st.result === 'checkmate') {
      outcome = st.winner === PLAYER ? 'win' : 'lose';
      text = `Checkmate \u2014 ${st.winner === 'w' ? 'White' : 'Black'} wins.`;
    } else if (st.result === 'timeout') {
      outcome = st.winner === PLAYER ? 'win' : 'lose';
      text = `${st.loser === PLAYER ? playerName() : game.chapter.opponent.name} ran out of time \u2014 ${st.winner === 'w' ? 'White' : 'Black'} wins.`;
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
    updateClocks();
    render();
    offerScreenshot(text, outcome);
    if (match) {
      const done = game, other = match.find(x => x !== done);
      if (outcome === 'win' && !other.over) {
        logSystem(`One board down! Finish off ${other.chapter.opponent.name}.`);
        const mine = session;
        if (!background) setTimeout(() => { if (mine === session && match && game === done) showBoard(other); }, 1500);
        return;
      }
    }
    if (game.resolve) game.resolve(outcome);
  }

  // ------------------------------------------------------------------ puzzles: a boss with `puzzles: { every }` makes you solve one before you may move
  const puzzleEl = $('puzzle'), puzzleBoard = $('puzzle-board');
  let puzzle = null, puzzleDeck = [];
  const mates = s => Chess.legalMoves(s).filter(m => { const a = Chess.apply(s, m); return Chess.inCheck(a) && !Chess.legalMoves(a).length; });
  /** A first move is right if every reply to it runs into mate. */
  const forcesMate = (s, m) => {
    const a = Chess.apply(s, m), replies = Chess.legalMoves(a);
    return replies.length ? replies.every(r => mates(Chess.apply(a, r)).length) : Chess.inCheck(a);
  };

  function openPuzzle(g) {
    if (!(STORY.puzzles || []).length) return;
    if (!puzzleDeck.length) puzzleDeck = [...STORY.puzzles].sort(() => Math.random() - 0.5);
    const start = Chess.fromFEN(puzzleDeck.pop());
    g.puzzle = true;
    deselect();
    puzzle = { g, start, state: start, step: 1, sel: -1, wrong: 0, busy: false };
    puzzleEl.hidden = false;
    $('puzzle-title').textContent = `${g.chapter.opponent.name}: puzzle time!`;
    $('puzzle-msg').textContent = 'White to play. Mate in 2, and it starts with a rook sacrifice. Your clock is running DOUBLE speed!';
    logSystem(`${g.chapter.opponent.name} sets you a puzzle. Solve it before you can move.`);
    Sound.sfx('freeze');
    drawPuzzle();
  }
  function closePuzzle() {
    if (puzzle) puzzle.g.puzzle = false;
    puzzle = null;
    puzzleEl.hidden = true;
  }
  function drawPuzzle() {
    const P = puzzle;
    if (!P) return;
    puzzleBoard.replaceChildren();
    const put = (el, sq) => { el.style.left = (sq & 7) * 12.5 + '%'; el.style.top = (sq >> 3) * 12.5 + '%'; puzzleBoard.appendChild(el); };
    const mark = (cls, sq) => { const d = document.createElement('div'); d.className = cls; put(d, sq); };
    if (P.sel >= 0) mark('hl sel', P.sel);
    if (Chess.inCheck(P.state)) mark('hl check', P.state.board.indexOf(P.state.turn + 'k'));
    if (P.step === 1 && P.wrong >= 3) { const key = Chess.legalMoves(P.start).find(m => forcesMate(P.start, m)); if (key) mark('hl hint', key.from); }
    P.state.board.forEach((p, sq) => { if (p) { const el = pieceDiv(p); el.dataset.sq = sq; put(el, sq); } });
    if (P.sel >= 0) for (const m of Chess.legalMoves(P.state)) if (m.from === P.sel) mark('mark ' + (m.captured ? 'capture' : 'move'), m.to);
  }
  // tap a piece then a square, or drag it there
  let pdrag = null;
  const puzzleSq = e => {
    const r = puzzleBoard.getBoundingClientRect();
    const col = Math.floor(((e.clientX - r.left) / r.width) * 8), row = Math.floor(((e.clientY - r.top) / r.height) * 8);
    return col < 0 || col > 7 || row < 0 || row > 7 ? -1 : row * 8 + col;
  };
  const puzzleMove = (P, from, to) => Chess.legalMoves(P.state).find(m => m.from === from && m.to === to && (!m.promo || m.promo === 'q'));
  puzzleBoard.onpointerdown = e => {
    const P = puzzle, sq = P ? puzzleSq(e) : -1;
    if (!P || P.busy || sq < 0) return;
    e.preventDefault();
    const move = puzzleMove(P, P.sel, sq);
    if (move) { puzzleTry(P, move); return; }
    P.sel = Chess.legalMoves(P.state).some(m => m.from === sq) ? sq : -1;
    drawPuzzle();
    if (P.sel < 0) return;
    pdrag = { P, from: sq, el: puzzleBoard.querySelector(`.piece[data-sq="${sq}"]`) };
    try { puzzleBoard.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  };
  puzzleBoard.onpointermove = e => {
    if (!pdrag || pdrag.P !== puzzle) return;
    const r = puzzleBoard.getBoundingClientRect();
    pdrag.el.style.left = ((e.clientX - r.left) / r.width) * 100 - 6.25 + '%';
    pdrag.el.style.top = ((e.clientY - r.top) / r.height) * 100 - 6.25 + '%';
    pdrag.el.style.zIndex = 5;
  };
  puzzleBoard.onpointerup = puzzleBoard.onpointercancel = e => {
    const d = pdrag;
    pdrag = null;
    if (!d || d.P !== puzzle || d.P.busy) return;
    const move = e.type === 'pointerup' && puzzleMove(d.P, d.from, puzzleSq(e));
    if (move) puzzleTry(d.P, move);
    else drawPuzzle(); // snap back, still selected
  };
  function puzzleTry(P, move) {
    P.sel = -1;
    const after = Chess.apply(P.state, move);
    const right = P.step === 1 ? forcesMate(P.state, move) : Chess.inCheck(after) && !Chess.legalMoves(after).length;
    P.state = after;
    P.busy = true;
    drawPuzzle();
    Sound.sfx(move.captured ? 'capture' : 'move');
    const later = (ms, fn) => setTimeout(() => { if (puzzle !== P) return; fn(); P.busy = false; drawPuzzle(); }, ms);
    if (!right) {
      P.wrong++;
      $('puzzle-msg').textContent = P.wrong >= 3 ? 'No. Look at the glowing rook. Try again.' : 'Not that one. Try again.';
      later(700, () => { P.state = P.start; P.step = 1; });
    } else if (P.step === 1 && Chess.legalMoves(after).length) {
      $('puzzle-msg').textContent = 'Good. Now finish it.';
      later(600, () => { P.state = Chess.apply(P.state, pick(Chess.legalMoves(P.state))); P.step = 2; });
    } else {
      $('puzzle-msg').textContent = 'Solved! Back to the game.';
      Sound.sfx('brilliant');
      setTimeout(() => { if (puzzle !== P) return; closePuzzle(); updateBars(); render(); }, 900);
    }
  };

  // ------------------------------------------------------------------ two boards at once (the twins)
  let match = null, session = 0;
  /** Run `fn` as if board `g` were on screen (the twins play on while you look at the other one). */
  function withBoard(g, fn) {
    if (g === game) { fn(); return; }
    const shown = game;
    game = g;
    background = true;
    try { fn(); } finally {
      background = false;
      game = shown;
      render();
      updateBars();
      updatePlanBar();
      drawTwinPanel();
    }
  }
  function showBoard(g) {
    if (!match || g === game || promoOpen || drag) return;
    game = g;
    hideBubbles();
    actEl.hidden = true;
    updatePlanBar();
    render();
    updateBars();
    drawTwinPanel();
  }
  function twinStatus() {
    const box = $('twin-panel'), label = box.querySelector('span');
    if (!match || !label) return;
    const other = match.find(x => x !== game);
    const yours = !other.over && other.state.turn === PLAYER;
    const time = other.clock ? ` \u00b7 ${fmtClock(other.clock[PLAYER])}` : '';
    label.textContent = other.over ? `${other.chapter.opponent.name}: finished` : `${other.chapter.opponent.name}: ${yours ? 'YOUR MOVE' : 'thinking...'}${time}`;
    box.classList.toggle('urgent', yours);
  }
  /** A live picture of the board you are not on. Tap it to swap. */
  function drawTwinPanel() {
    const box = $('twin-panel');
    box.hidden = !match;
    stageEl.classList.toggle('twins', !!match);
    if (!match) return;
    const other = match.find(x => x !== game), mini = document.createElement('div');
    mini.className = 'mini-board';
    const lit = other.lastMove ? [other.lastMove.from, other.lastMove.to] : [];
    for (let i = 0; i < 64; i++) {
      const sq = flipped ? 63 - i : i, p = other.state.board[sq], c = document.createElement('i');
      c.className = ((sq >> 3) + (sq & 7)) % 2 ? 'd' : 'l';
      if (lit.includes(sq)) c.classList.add('lit');
      if (p) { c.textContent = GLYPH[p[1]]; c.classList.add(p[0]); }
      mini.appendChild(c);
    }
    const t = document.createElement('div');
    t.innerHTML = '<strong>\u21C4 Swap board</strong><span></span>';
    box.replaceChildren(mini, t);
    box.onclick = () => showBoard(other);
    twinStatus();
  }

  // ------------------------------------------------------------------ final-position screenshot
  const loadImg = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

  /** Paint the final position (board, last move, both players, result) onto a canvas. */
  async function drawShot(snap, useImages) {
    if (location.protocol === 'file:') useImages = false;
    const S = 100, BAR = 84, FOOT = 64, W = S * 8, H = BAR * 2 + S * 8 + FOOT;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const A = CONFIG.assetPath;
    const boardImg = useImages ? await loadImg(A + CONFIG.boardFile) : null;
    const pieceImgs = {};
    if (useImages) await Promise.all(CODES.map(async c => { pieceImgs[c] = await loadImg(`${A}${c}.${CONFIG.pieceExt}`); }));
    const avatar = async (info) => (useImages && info.image && avatarOK[info.image]) ? loadImg(A + info.image) : null;
    const topInfo = snap.top, botInfo = snap.bottom;
    const [topAv, botAv] = await Promise.all([avatar(topInfo), avatar(botInfo)]);

    g.fillStyle = '#262522'; g.fillRect(0, 0, W, H);

    const bar = (info, av, y) => {
      g.fillStyle = '#312e2b'; g.fillRect(0, y, W, BAR);
      const sz = 56, ax = 16, ay = y + (BAR - sz) / 2;
      if (av) g.drawImage(av, ax, ay, sz, sz);
      else { g.fillStyle = info.color || '#6b6860'; g.fillRect(ax, ay, sz, sz); g.fillStyle = '#fff'; g.font = '700 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText((info.name || '?').charAt(0), ax + sz / 2, ay + sz / 2 + 2); }
      g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = '700 26px system-ui, sans-serif';
      g.fillText(info.name + (info.elo != null ? `  (${info.elo})` : ''), ax + sz + 14, y + BAR / 2);
      if (info.clock) { g.textAlign = 'right'; g.fillStyle = '#bdbab3'; g.font = '700 26px ui-monospace, Menlo, Consolas, monospace'; g.fillText(info.clock, W - 18, y + BAR / 2); }
    };
    bar(topInfo, topAv, 0);
    bar(botInfo, botAv, BAR + S * 8);

    // board
    const by = BAR;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      g.fillStyle = (r + c) % 2 === 0 ? '#ebecd0' : '#779556';
      g.fillRect(c * S, by + r * S, S, S);
    }
    if (boardImg) g.drawImage(boardImg, 0, by, S * 8, S * 8);
    const pos = sq => (snap.flipped ? [7 - (sq >> 3), 7 - (sq & 7)] : [sq >> 3, sq & 7]);
    const tint = (sq, col) => { const [r, c] = pos(sq); g.fillStyle = col; g.fillRect(c * S, by + r * S, S, S); };
    if (snap.last) { tint(snap.last.from, 'rgba(255, 235, 60, 0.45)'); tint(snap.last.to, 'rgba(255, 235, 60, 0.45)'); }
    if (snap.checkSq >= 0) tint(snap.checkSq, 'rgba(230, 60, 40, 0.55)');
    snap.board.forEach((p, sq) => {
      if (!p) return;
      const [r, c] = pos(sq), img = pieceImgs[p];
      if (img) g.drawImage(img, c * S, by + r * S, S, S);
      else {
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${S * 0.78}px "Segoe UI Symbol", "Noto Sans Symbols 2", "DejaVu Sans", serif`;
        g.lineWidth = 4; g.strokeStyle = p[0] === 'w' ? '#222' : '#eee'; g.fillStyle = p[0] === 'w' ? '#fff' : '#111';
        g.strokeText(GLYPH[p[1]], c * S + S / 2, by + r * S + S / 2 + 4);
        g.fillText(GLYPH[p[1]], c * S + S / 2, by + r * S + S / 2 + 4);
      }
    });

    // result banner
    const fy = BAR * 2 + S * 8;
    g.fillStyle = snap.outcome === 'win' ? '#5d8c2c' : snap.outcome === 'lose' ? '#a8433a' : '#6b6860';
    g.fillRect(0, fy, W, FOOT);
    g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = '700 24px system-ui, sans-serif';
    g.fillText(snap.text, 16, fy + FOOT / 2);
    g.textAlign = 'right'; g.font = '600 16px system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,.75)';
    g.fillText('Chess Story Mode', W - 16, fy + FOOT / 2);
    return cv;
  }

  const toBlob = cv => new Promise((res, rej) => { try { cv.toBlob(b => (b ? res(b) : rej(new Error('no blob'))), 'image/png'); } catch (e) { rej(e); } });

  async function saveShot(snap) {
    let blob;
    try { blob = await toBlob(await drawShot(snap, true)); }
    catch (e) { blob = await toBlob(await drawShot(snap, false)); } // pictures taint the canvas when the page is opened from a file: draw plain pieces instead
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chess-story-mode-${snap.opponent}-${snap.outcome}.png`.replace(/[^\p{L}\p{N} ._-]/gu, '');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  }

  /** After a game: a button in the log that saves a picture of the final position. */
  function offerScreenshot(text, outcome) {
    const g = game, s = g.state, opp = g.chapter.opponent;
    const topSide = flipped ? 'w' : 'b', botSide = flipped ? 'b' : 'w';
    const info = side => (side === PLAYER
      ? { name: playerName(), ...playerInfo() }
      : { name: opp.name, ...speaker(opp.name) });
    const withClock = (i, side) => (g.clock ? { ...i, clock: fmtClock(g.clock[side]) } : i);
    const snap = {
      board: [...s.board], last: g.lastMove ? { from: g.lastMove.from, to: g.lastMove.to } : null, flipped,
      checkSq: Chess.inCheck(s) ? s.board.indexOf(s.turn + 'k') : -1,
      top: withClock(info(topSide), topSide), bottom: withClock(info(botSide), botSide),
      text, outcome, opponent: opp.name,
    };
    const d = addLine('offer');
    const b = document.createElement('button');
    b.textContent = '\uD83D\uDCF7 ' + UI.screenshot;
    b.onclick = async () => {
      b.disabled = true;
      try { await saveShot(snap); d.replaceChildren(Object.assign(document.createElement('span'), { className: 'done', textContent: '\u2713 ' + UI.screenshotSaved })); }
      catch (e) { console.warn(e); b.disabled = false; b.textContent = 'Could not save the screenshot \u2014 try again'; }
    };
    d.appendChild(b);
    anchorTo(d);
  }

  // ------------------------------------------------------------------ story runner
  // "Skip to battle": text appears at once and pauses are dropped. Real choices still stop and wait for you.
  let skipping = false;
  const skipEl = $('btn-skip');
  skipEl.onclick = () => {
    skipping = true;
    logEl.click(); // finish the line being typed / the pause in progress
    const start = logEl.querySelector('.choice[data-auto]');
    if (start) start.click();
    else if (mapWait) mapWait(cleared);
  };
  setInterval(() => {
    const fighting = !!(game && game.active && !game.over && mode === 'board');
    skipEl.hidden = !started || fighting || !!moat || document.body.classList.contains('in-club') || skipping || cleared >= chapters.length;
  }, 250);

  function wait(ms) {
    if (skipping) return Promise.resolve();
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
        if (o.auto) b.dataset.auto = '1';
        b.onclick = () => { box.remove(); if (o.back) skipping = false; if (!o.silent) logYou(o); resolve(o); };
        box.appendChild(b);
      }
      logEl.appendChild(box);
      reveal();
      const auto = skipping && box.querySelector('[data-auto]');
      if (auto) auto.click();
      else if (skipping) { skipping = false; setTimeout(reveal, 350); } // a real decision: stop skipping and wait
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
      else if (l.give) { giveItem(l.give, l.count || 1); }
      else if (l.kidnap) kidnap();
      else if (l.unlock) grant(l.unlock);
      else if (l.task) giveTask(l.task);
      else if (l.set) Object.assign(flags, l.set);
    }
  }

  async function playGame(chapter) {
    // 75% White, 25% Black. Fixed positions (the tutorial) keep your usual colour. Restart keeps the same colour.
    const side = chapter.fen ? HOME : Math.random() < WHITE_CHANCE ? 'w' : 'b';
    for (;;) {
      session++;
      skipping = false;
      match = null;
      closePuzzle();
      setSide(side);
      setMode('board');
      hideBubbles();
      if (chapter.boards) { // several opponents at once: one game each, swap whenever you like
        const games = chapter.boards.map(opp => { initGame({ ...chapter, opponent: opp }); game.instant = true; return game; });
        match = games;
        game = games[0];
        render();
        updateBars();
      } else initGame(chapter);
      (match || [game]).forEach(g => { g.active = true; });
      drawTwinPanel();
      if (chapter.boss) Sound.bossStart();
      logSystem(`Battle: ${playerName()} vs ${chapter.opponent.name}. You play ${side === 'w' ? 'White' : 'Black'}.`);
      if (match) logSystem('Two boards, one of you. Tap the small board to swap whenever you like. Beat both to win.');
      const shown = game;
      for (const g of match || [game]) if (g.state.turn !== PLAYER) { game = g; scheduleAI(); }
      game = shown;
      const outcome = await new Promise(resolve => { (match || [game]).forEach(g => { g.resolve = resolve; }); });
      (match || []).forEach(g => { g.active = false; });
      Sound.bossStop(0.4);
      if (outcome !== 'restart') { session++; match = null; drawTwinPanel(); return outcome; }
      logSystem('Battle restarted.');
    }
  }

  /** First chapter at or after the player's progress that is an actual battle (what "View current board" shows). */
  function nextBattleIndex() {
    const undecided = i => Object.keys(chapters[i].when || {}).some(k => flags[k] === undefined); // never guess a road
    const open = i => !isEvent(chapters[i]) && !skipped(i) && !undecided(i);
    for (let i = cleared; i < chapters.length; i++) if (open(i)) return i;
    for (let i = chapters.length - 1; i >= 0; i--) if (open(i)) return i;
    return 0;
  }

  /** Mark chapter i as done and show the map (fog lifts, next node lights up). */
  async function advance(i) {
    const prev = cleared;
    cleared = i + 1;
    while (cleared < chapters.length && skipped(cleared)) cleared++;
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
    const base = chapters[i], ch = formOf(base);
    const side = skipped(i);
    const first = side ? !flags['done_' + ch.id] : i >= cleared;
    const backToTheMap = () => { setMode('map'); renderMap(); focusMap(); };
    if (ch.opensSideRoad) flags.backtrack = 1;

    if (isEvent(ch)) {
      await play(ch.script);
      if (ch.club) { await runClub(); flags.club = 1; }
      if (ch.moat) await runMoat();
      (ch.grants || []).forEach(id => grant(id));
      if (i >= cleared) await advance(i); else backToTheMap();
      return;
    }

    if (first) {
      if (!seenIntro.has(i)) { seenIntro.add(i); await play(ch.intro); }
    } else {
      await play(ch.rematch);
    }
    const go = await choose([{ label: UI.startBattle, silent: true, auto: true }, { label: UI.backToMap, silent: true, back: true }]);
    if (go.back) return;

    for (;;) {
      const result = await playGame(ch);
      if (result === 'win') break;
      // the opponent speaks their "I beat you" line every time, rematch or not
      await play(result === 'draw' ? ch.draw || ch.lose : ch.lose);
      const again = await choose([{ label: UI.tryAgain, silent: true }, { label: UI.backToMap, silent: true, back: true }]);
      if (again.back) return;
    }
    // ...and their "you beat me" line too (set `rematchWin` on a chapter if you want a different one for rematches)
    await play(first ? ch.win : ch.rematchWin || ch.win);
    if (first && ch.id === 'darklord') rescue();
    if (first) (ch.grants || []).forEach(id => grant(id)); // rewards that stick around for every later fight (see "Customise board")
    if (base.redeemed) {
      if (ch === base) flags[base.redeemed.flag] = 1;       // beaten once: they are themselves again
      else if (base.redeemed.coach) joinCoach(base.redeemed.coach); // beaten again: they will coach you
    }
    const reward = base.coachReward;
    if (reward && flags.coach === reward.needs) joinCoach(reward.coach);
    else if (reward && !myCoaches().includes(reward.coach) && reward.hint) logNarration(reward.hint);
    trackEvent('win', 1, { chapter: ch.id });
    if (!first) logSystem(UI.rematchWon);
    else if (side) { flags['done_' + ch.id] = 1; backToTheMap(); }
    else await advance(i);
  }

  // ------------------------------------------------------------------ the chess club and your coach
  const CLUB = STORY.club || { coaches: [] };
  const coachInfo = id => CLUB.coaches.find(c => c.id === id) || null;
  const myCoaches = () => String(flags.coaches || '').split(',').filter(coachInfo);
  const addCoach = id => { flags.coaches = [...new Set(myCoaches()).add(id)].join(','); };

  function joinCoach(id) {
    if (myCoaches().includes(id)) return;
    addCoach(id);
    if (!coachInfo(flags.coach)) flags.coach = id;
    logSystem(`${coachInfo(id).name} can now be your coach! Pick them in "${UI.customiseBoard}" on the map.`);
    Sound.sfx('win');
  }

  /** Deep in the forest, one of Magnus or Hikaru is taken. */
  function kidnap() {
    if (flags.kidnapped) return;
    const mine = myCoaches().filter(id => id === 'magnus' || id === 'hikaru');
    const id = pick(mine.length ? mine : ['magnus', 'hikaru']), name = coachInfo(id).name;
    flags.kidnapped = id;
    logNarration(`${name} is gone.`);
    flags.coaches = myCoaches().filter(x => x !== id).join(',');
    if (flags.coach === id) flags.coach = myCoaches()[0] || '';
    logSystem(`${name} has been kidnapped! You can no longer use them as a coach.`);
    Sound.sfx('lose');
  }

  /** Beating the Dark Lord frees the coach you did not pick. */
  function rescue() {
    const id = ['magnus', 'hikaru'].find(x => x !== flags.kidnapped && !myCoaches().includes(x));
    if (!id) return;
    addCoach(id);
    if (!coachInfo(flags.coach)) flags.coach = id;
    logNarration(`A cage behind the throne swings open. ${coachInfo(id).name} climbs out and joins you.`);
    logSystem(`${coachInfo(id).name} is now your coach.`);
    Sound.sfx('win');
  }

  let moat = null; // set while the player is at the still water after the Dark Lord
  function runMoat() {
    skipping = false;
    if (myCoaches().includes('stockfish')) return Promise.resolve();
    const act = $('btn-help');
    return new Promise(resolve => {
      const done = () => {
        moat = null;
        act.classList.remove('glow');
        logEl.querySelectorAll('.choices').forEach(x => x.remove());
        resolve();
      };
      moat = {
        cast: false,
        keepWalkOn() { const b = logEl.querySelector('.choices'); if (b) { logEl.appendChild(b); anchorTo(b); } },
        call() {
          if (!this.cast) { logSay('Great Sage', inventory.rod ? 'Nobody comes. Maybe get a line in the water first.' : 'Nobody comes. You would need something to fish with, {name}.').then(() => moat && moat.keepWalkOn()); return; }
          logNarration('You yell for help. Together you haul on the line, and up comes a small, extremely smug fish.');
          addCoach('stockfish');
          flags.coach = 'stockfish';
          logSystem('Stockfish joins you as a coach! In a fight, tap it under the board to see the opponent\u2019s engine move.');
          Sound.sfx('win');
          done();
        },
      };
      act.classList.add('glow');
      choose([{ label: 'Walk on', silent: true }]).then(() => { if (moat) done(); });
    });
  }

  function updateCoach() {
    const c = coachInfo(flags.coach), box = $('coach-box');
    const show = !!c && mode === 'board' && !!game;
    box.hidden = !show;
    stageEl.classList.toggle('has-coach', show);
    if (!show) return;
    const face = $('coach-face');
    setAvatar(face, c.name, c);
    face.classList.add('coach');
    const ready = !!(c.id === 'magnus' && game.brilliant && game.brilliant.ply === game.ply && game.brilliant.move);
    const used = (c.id === 'hikaru' && game.slow) || (c.id === 'mittens' && (game.hissed || (game.hissAt || 0) > game.ply));
    $('coach-name').textContent = `Coach ${c.name}`;
    $('coach-line').textContent = ready ? c.readyLine : used ? c.usedLine : game.coachLine || (c.ask || [''])[0];
    const asking = c.id === 'stockfish' && game.asking;
    $('coach-use').textContent = used ? 'Active' : asking ? 'Thinking\u2026' : c.abilityName;
    $('coach-use').disabled = used || !!asking;
    box.classList.toggle('ready', ready || (!!game.coachNudge && !used));
  }

  /** The coach pipes up: when you are in check, after losing something, or if you haven't asked for a while. */
  function coachNudge(g, move, st) {
    const c = coachInfo(flags.coach);
    if (!c) return;
    g.idleCoach = (g.idleCoach || 0) + 1;
    const urgent = st.check || (move.captured && move.captured[1] !== 'p') || move.illegal;
    g.coachNudge = urgent || g.idleCoach >= 3;
    if (g.coachNudge) {
      g.coachLine = pick(c.ask);
      g.idleCoach = 0;
      if (!background) Sound.blip({ pitch: 420, wave: 'sine' });
    } else g.coachLine = c.ask[0];
  }

  /** Your pieces that are attacked and either undefended or attacked by something cheaper. */
  function looseSquares(board) {
    const foe = Chess.other(PLAYER), out = [];
    board.forEach((p, sq) => {
      if (!p || p[0] !== PLAYER || p[1] === 'k' || !Chess.isAttacked(board, sq, foe)) return;
      const without = [...board];
      without[sq] = foe + 'p'; // could you take back on this square?
      const cheaper = board.some((q, from) => q && q[0] === foe && VALUE[q[1]] < VALUE[p[1]] &&
        Chess.legalMoves({ ...Chess.fromFEN(Chess.START_FEN), board, turn: foe, ep: -1, castling: '' }).some(m => m.from === from && m.to === sq));
      if (cheaper || !Chess.isAttacked(without, sq, PLAYER)) out.push(sq);
    });
    return out;
  }

  /** Is there a brilliant move on the board right now? Remembered until the next move. */
  async function findBrilliant(g) {
    if (g.brilliant && g.brilliant.ply === g.ply) return g.brilliant.move;
    const ply = g.ply, state = g.state;
    const sacs = g.legal.filter(m => looksLikeSacrifice(m, Chess.apply(state, m)));
    let move = null;
    if (sacs.length && ChessAI.available) {
      const uci = m => Chess.sqName(m.from) + Chess.sqName(m.to) + (m.promo || '');
      const fen = Chess.toFEN(state);
      const best = await ChessAI.analyze(fen, 10), sac = await ChessAI.analyze(fen, 10, sacs.map(uci));
      if (best && sac && sac.cp >= -50 && sac.cp >= best.cp - 70 && best.cp < 700) move = sacs.find(m => uci(m) === sac.best) || null;
    }
    if (g.ply === ply) g.brilliant = { ply, move };
    return move;
  }

  async function useCoach() {
    const c = coachInfo(flags.coach), g = game;
    if (!c || mode !== 'board' || !g || !g.active || g.over) return;
    const say = text => { showBubble(meAt(), text, true); logSystem(text); };
    g.coachNudge = false;
    g.idleCoach = 0;
    if (c.id === 'hikaru') {
      if (g.slow) { say('Hikaru is already slowing your clock.'); return; }
      (match || [g]).forEach(x => { x.slow = true; });
      say('Hikaru takes charge of your clock: it now runs 15% slower.');
      Sound.sfx('task');
    } else if (c.id === 'magnus') {
      if (g.state.turn !== PLAYER) { say('Magnus waits for your turn.'); return; }
      const ply = g.ply, move = await findBrilliant(g);
      if (game !== g || g.ply !== ply) return;
      if (!move) { say('Magnus shakes his head: no brilliant move here.'); return; }
      g.hint = { from: move.from, to: move.to };
      render();
      say(`Magnus points: ${Chess.san(g.state, move)} is brilliant.`);
      Sound.sfx('brilliant');
    } else if (c.id === 'stockfish') {
      let state = g.state;
      if (state.turn === PLAYER) { // what they would do if it were their go
        if (Chess.inCheck(state)) { say('Stockfish: get out of check first.'); return; }
        state = { ...state, turn: Chess.other(PLAYER), ep: -1 };
      }
      if (g.asking) return;
      g.asking = true;
      updateCoach();
      const ply = g.ply, res = await ChessAI.advise(Chess.toFEN(state), 12);
      g.asking = false;
      if (game !== g) return;
      const m = res && Chess.legalMoves(state).find(x => res.best.startsWith(Chess.sqName(x.from) + Chess.sqName(x.to)));
      if (g.ply !== ply) { say('Stockfish: they moved before I could answer. Ask again.'); updateCoach(); return; }
      if (!m) {
        say('Stockfish could not work this one out. Tap again.');
        updateCoach();
        return;
      }
      g.hint = { from: m.from, to: m.to, foe: true };
      render();
      say(`Stockfish: their engine move is ${Chess.san(state, m)}.`);
    } else if (c.id === 'levy') {
      if (g.state.turn !== PLAYER) { say('Levy waits for your turn.'); return; }
      const loose = looseSquares(g.state.board);
      g.danger = loose;
      render();
      say(loose.length ? `Levy circles ${loose.map(Chess.sqName).join(', ')}: you could lose material there.` : 'Levy checks every piece: nothing is hanging.');
      Sound.sfx('task');
    } else if (c.id === 'mittens') {
      const wait = Math.ceil(((g.hissAt || 0) - g.ply) / 2);
      if (g.hissed) { say('Mittens has already hissed. Make your move.'); return; }
      if (wait > 0) { say(`Mittens is napping. Ready in ${plural(wait)}.`); return; }
      (match || [g]).forEach(x => { x.hissed = true; });
      say('Mittens hisses. Your opponent is rattled: their next move will be a poor one.');
      Sound.sfx('freeze');
    }
    updateCoach();
  }
  $('coach-use').onclick = useCoach;
  $('coach-face').onclick = useCoach;

  /** Small comments from your coach, in a bubble beside you. */
  function coachReact(g, move, st) {
    const c = coachInfo(flags.coach);
    if (!c || !c.reactions || background || mode !== 'board') return;
    const kind = st.check ? 'inCheck' : move.captured ? 'lostPiece' : g.lastPlayer.capture ? 'tookPiece' : null;
    if (kind && c.reactions[kind] && Math.random() < 0.6) showBubble(meAt(), pick(c.reactions[kind]), true);
  }

  function runClub() {
    skipping = false;
    setMode('map');
    document.body.classList.add('in-club');
    const coaches = CLUB.coaches.filter(c => !c.secret && c.id !== flags.kidnapped);
    const hasCoach = () => myCoaches().some(id => id === 'magnus' || id === 'hikaru');
    logEl.appendChild(clubEl);
    clubEl.hidden = false;
    const row = $('club-row'), leave = $('club-leave');
    const S = { open: null, trap: false, evil: false, busy: false, gone: new Set(), say: {} };
    return new Promise(resolve => {
      const bubble = (c, key) => {
        const text = c.lines[key], action = text.startsWith('*');
        S.say = { [c.id]: { text: text.replace(/\*/g, ''), action } };
        if (action) logNarration(text.replace(/\*/g, '')); else logSay(c.name, text);
      };
      const join = c => {
        const have = new Set(myCoaches()).add(c.id);
        flags.coaches = [...have].join(',');
        flags.coach = flags.picked = c.id;
        bubble(c, 'join');
        logSystem(`${c.name} joins the adventure as your coach.`);
        S.open = null;
        draw();
      };
      const walkOut = c => {
        S.busy = true;
        bubble(c, 'leave');
        S.open = null;
        draw();
        setTimeout(() => { S.gone.add(c.id); S.say = {}; S.busy = false; draw(); }, 2200);
      };
      /** Trying to back out of choosing Levy. */
      const provoke = () => {
        if (S.evil) return;
        S.evil = true;
        const levy = coachInfo('levy');
        bubble(levy, 'evil');
        Sound.sfx('freeze');
      };
      const click = c => {
        if (S.busy) return;
        const levyHere = !S.gone.has('levy');
        if (S.trap && levyHere && c.id !== 'levy') provoke();
        else if (c.id === 'levy') { S.trap = true; bubble(c, S.evil ? 'evil' : 'hello'); }
        else bubble(c, 'hello');
        S.open = c.id;
        draw();
      };
      function menu(c) {
        const m = document.createElement('div');
        m.className = 'club-menu';
        const button = (label, onclick, disabled, cls = '') => {
          const b = document.createElement('button');
          b.textContent = label;
          b.className = cls;
          b.disabled = !!disabled;
          b.onclick = e => { e.stopPropagation(); if (!S.busy) onclick(); };
          m.appendChild(b);
        };
        const levyHere = !S.gone.has('levy');
        if (myCoaches().includes(c.id)) button('\u2713 Joined', () => {}, true);
        else if (c.id === 'levy') {
          button('Select', () => walkOut(c));
          button('Unselect', () => { provoke(); draw(); }, false, 'quiet');
        } else if (levyHere) button(S.trap ? 'Just Levy' : 'Check all other options first', () => {}, true);
        else if (!c.leaves && hasCoach()) button('One coach only', () => {}, true);
        else button('Select', () => (c.leaves ? walkOut(c) : join(c)));
        return m;
      }
      function draw() {
        row.replaceChildren();
        for (const c of coaches) {
          const card = document.createElement('div');
          card.className = 'coach-card' + (S.gone.has(c.id) ? ' gone' : '') + (S.open === c.id ? ' open' : '') + (myCoaches().includes(c.id) ? ' joined' : '');
          card.dataset.id = c.id;
          const talk = S.say[c.id], b = document.createElement('div');
          b.className = 'club-bubble' + (talk ? (talk.action ? ' action' : '') : ' empty');
          b.textContent = talk ? talk.text : '';
          const face = document.createElement('button');
          face.className = 'coach-face';
          const info = c.id === 'levy' && S.evil ? { ...c, image: c.evilImage, color: '#8b1e2d' } : c;
          face.appendChild(makeAvatar(c.name, info));
          face.appendChild(document.createTextNode(c.id === 'levy' && S.evil ? 'Evil Levy' : c.name));
          face.onclick = () => click(c);
          card.append(b, face);
          if (S.open === c.id) card.appendChild(menu(c));
          row.appendChild(card);
        }
        leave.disabled = !(S.gone.has('levy') && hasCoach());
        leave.textContent = leave.disabled ? 'Pick a coach first' : 'Leave the club';
        anchorTo(clubEl);
      }
      leave.onclick = async () => {
        leave.onclick = null;
        document.body.classList.remove('in-club');
        clubEl.hidden = true;
        await play(CLUB.outro);
        resolve();
      };
      draw();
    });
  }

  async function run() {
    renderMap();
    setMode('map');
    setSide(HOME);
    initGame(chapters[nextBattleIndex()]);
    if (prologueDone) { logSystem(`Welcome back, ${playerName()}!`); restoreTaskCards(); }
    else { await play(STORY.prologue); prologueDone = true; }
    for (;;) { // the map is the hub: click a node, play it, come back
      setMode('map');
      setSide(HOME);
      initGame(chapters[nextBattleIndex()]);
      renderMap();
      focusMap();
      const picking = pickNode();
      if (skipping && cleared < chapters.length) mapWait(cleared);
      const next = await picking;
      if (next < 0) { logSystem('Save loaded.'); continue; } // a save code was loaded while on the map: redraw from the new state
      await runNode(next);
    }
  }


  // ------------------------------------------------------------------ bag, help
  const itemDef = id => (STORY.items && STORY.items[id]) || { name: id };
  function giveItem(id, n = 1) {
    inventory[id] = (inventory[id] || 0) + n;
    logSystem(`Received ${n > 1 ? n + '\u00d7 ' : ''}${itemDef(id).name || id}.`);
    renderBag();
  }

  const bagEl = $('bag');
  function useItem(id) {
    const d = itemDef(id);
    if (d.use !== 'fish' || !moat || moat.cast) { logSystem(d.useText || `${d.name || id} can't be used here.`); return; }
    moat.cast = true;
    logNarration('You cast the line into the still water. Something very clever tugs at it, but it is too heavy to lift alone.').then(() => moat && moat.keepWalkOn());
    Sound.sfx('brilliant');
  }
  function renderBag() {
    const box = $('bag-items');
    box.replaceChildren();
    const ids = Object.keys(inventory).filter(k => inventory[k] > 0);
    if (!ids.length) {
      const p = document.createElement('div');
      p.className = 'bag-empty';
      p.textContent = (STORY.bagEmpty) || 'Your bag is empty. Items you find on your adventure will turn up here.';
      box.appendChild(p);
      return;
    }
    for (const id of ids) {
      const d = itemDef(id), b = document.createElement('button');
      b.className = 'bag-item';
      const t = document.createElement('span');
      t.textContent = d.name || id;
      if (d.desc) { const sm = document.createElement('small'); sm.textContent = d.desc; t.appendChild(sm); }
      const c = document.createElement('span');
      c.className = 'count';
      c.textContent = '\u00d7' + inventory[id];
      b.append(t, c);
      b.onclick = () => { bagEl.hidden = true; useItem(id); };
      box.appendChild(b);
    }
  }
  $('btn-use').onclick = () => { actEl.hidden = true; renderBag(); bagEl.hidden = !bagEl.hidden; };
  $('bag-close').onclick = () => { bagEl.hidden = true; };

  // "Help" insults the player until the story says help is really needed (set the flag helpReady: see story.js -> help)
  let helpDeck = [], helpBusy = false;
  async function askHelp() {
    if (helpBusy) return;
    bagEl.hidden = true;
    actEl.hidden = true;
    const H = STORY.help || {};
    const real = flags.helpReady && H.real && H.real.length;
    const pool = real ? H.real : (H.insults || ['Help? From me? No.']);
    if (!helpDeck.length || helpDeck.real !== !!real) { helpDeck = [...pool].sort(() => Math.random() - 0.5); helpDeck.real = !!real; }
    helpBusy = true;
    try { await logSay(H.speaker || 'Great Sage', helpDeck.pop()); } finally { helpBusy = false; }
  }

  // "Act": use abilities (and, because it is funny, ask for help)
  const actEl = $('actmenu');
  function renderAct() {
    const box = $('act-items');
    box.replaceChildren();
    const item = (title, sub, onclick, { disabled = false, cls = '' } = {}) => {
      const b = document.createElement('button');
      b.className = 'act-item ' + cls;
      b.disabled = disabled;
      b.textContent = title;
      if (sub) { const sm = document.createElement('small'); sm.textContent = sub; b.appendChild(sm); }
      b.onclick = () => { if (onclick) onclick(); };
      box.appendChild(b);
    };
    if (moat) item('Call for help', 'Shout for someone. Anyone.', () => { actEl.hidden = true; moat.call(); }, { cls: 'blue' });
    const g = game, inBattle = !!(g && g.active && !g.over && mode === 'board');
    const mine = inBattle ? units(g, PLAYER) : [], gm = inBattle ? g.gamble[PLAYER] : null;
    const cfg = projCfg(), close = () => { actEl.hidden = true; };
    for (const u of mine) {
      const at = Chess.sqName(u.sq), name = unitName(g, u), blue = { cls: 'blue' }, off = { disabled: true, cls: 'blue' };
      if (g.planning && g.planning.unit === u) item('Planning projection...', 'Tap squares on the board, then lock in.', close, blue);
      else if (u.plan && u.plan.i === 0) item('Projection locked in', `${u.plan.path.map(Chess.sqName).join(' \u2192 ')}. Tap to cancel before you move.`, () => { u.plan = null; render(); logSystem('Projection cancelled.'); close(); }, blue);
      else if (u.plan) item(`${name}: projecting`, `Hop ${u.plan.i + 1} of ${u.plan.path.length} comes after your next move.`, null, off);
      else if (u.frozen) item(`${name}: frozen`, `Bishop on ${at} can't move for ${plural(u.cd)}.`, null, off);
      else if (u.cd > 0) item(`${name}: cooldown`, `${plural(u.cd)} left.`, null, off);
      else if (!canPlay()) item(name, 'Wait for your turn.', null, off);
      else item(`${name}: project`, `Plan up to ${cfg.hops} hops for the bishop on ${at} (or double-click it).`, () => { close(); startPlan(u); }, blue);
    }
    if (gm) {
      const name = 'Lucky promotion';
      if (gm.queued >= 0) item(`${name}: ${Chess.sqName(gm.queued)} chosen`, 'It transforms after your next move. Tap to cancel.', () => { gm.queued = -1; render(); close(); });
      else if (gm.wait > 0) item(`${name}: charging`, `Ready in ${plural(gm.wait)}.`, null, { disabled: true });
      else item(`${name}: pick a pawn`, 'It becomes a random Rook, Bishop, Knight or Queen.', () => { close(); startPick(); }, { disabled: !canPlay() });
    }
    const ls = inBattle ? g.long[PLAYER] : null, lee = inBattle ? g.lee[PLAYER] : null;
    if (ls) {
      if (ls.wait > 0) item('Long Shot: charging', `Ready in ${plural(ls.wait)}.`, null, { disabled: true });
      else if (ls.armed) item('Long Shot: armed', 'Your rooks, bishops and queen can go through one piece. Tap to stand down.', () => { ls.armed = false; applyPowers(g); deselect(); render(); close(); });
      else item('Long Shot', 'This turn, move or capture through one piece.', () => { ls.armed = true; applyPowers(g); deselect(); render(); close(); logSystem('Long Shot armed: tap a rook, bishop or queen.'); }, { disabled: !canPlay() });
    }
    if (lee) {
      if (lee.wait > 0) item('Surveillance: charging', `Ready in ${plural(lee.wait)}.`, null, { disabled: true });
      else item('Surveillance', 'Pick an enemy piece. It cannot move for 2 turns.', () => { close(); startWatch(); }, { disabled: !canPlay() });
    }
    const rk = inBattle ? g.rooks[PLAYER] : null;
    if (rk) {
      if (rk.wait > 0) item('Rook Spawner: charging', `Ready in ${plural(rk.wait)}.`, null, { disabled: true });
      else item('Rook Spawner', `Conjure a rook on ${PLAYER === 'w' ? 'a1' : 'a8'} if it is empty.`, () => { close(); summonRook(g); }, { disabled: !canPlay() });
    }
    if (!mine.length && !gm && !ls && !lee && !rk) {
      const note = document.createElement('div');
      note.className = 'bag-empty';
      note.style.marginBottom = '8px';
      note.textContent = inBattle ? 'No abilities on the board. Set them up in "Customise board" on the map.' : 'Abilities can be used during a fight.';
      box.appendChild(note);
    }
    item('Ask for help', null, () => { actEl.hidden = true; askHelp(); });
  }
  $('btn-help').onclick = () => { bagEl.hidden = true; renderAct(); actEl.hidden = !actEl.hidden; };
  $('act-close').onclick = () => { actEl.hidden = true; };

  // ------------------------------------------------------------------ save / load
  // The save is a short code: JSON -> bytes -> scrambled with a seeded keystream -> base64 + checksum.
  // It is not secure (it is only meant to look like a password, not stop editing) - but typos are caught.
  const SAVE_TAG = 'CSM1';
  const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
  const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/=+$/, '');
  const unb64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));
  function keystream(seed) { let x = (seed * 2654435761 + 0x9E3779B9) >>> 0; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x & 255; }; }
  function checksum(bytes) { let h = 0x811c9dc5; for (const b of bytes) { h ^= b; h = Math.imul(h, 16777619) >>> 0; } return h & 0xffff; }

  function saveData() {
    const defaults = STORY.flags || {};
    const f = {};
    for (const k of Object.keys(flags)) if (flags[k] !== defaults[k] || k === 'name') f[k] = flags[k];
    const avatars = (STORY.player.avatars || []).map(a => (typeof a === 'string' ? a : a.image));
    const inv = {};
    for (const k of Object.keys(inventory)) if (inventory[k] > 0) inv[k] = inventory[k];
    const tk = {};
    for (const k of Object.keys(tasks)) tk[k] = [tasks[k].progress, tasks[k].done ? 1 : 0];
    const on = Object.keys(army.extras).filter(k => army.extras[k]);
    const as = {};
    for (const k of Object.keys(army.assign)) if (army.assign[k]) as[k] = army.assign[k];
    const st = {};
    for (const k of Object.keys(stats)) if (stats[k]) st[k] = stats[k];
    return [7, cleared, f, avatars.indexOf(playerState.image), playerState.color, [...seenIntro], endingShown ? 1 : 0, prologueDone ? 1 : 0, inv, [...unlocked], on, as, tk, st];
  }
  function makeSaveCode() {
    const text = JSON.stringify(saveData());
    const plain = new TextEncoder().encode(text);
    const seed = Math.floor(Math.random() * 255) + 1, ks = keystream(seed);
    const body = new Uint8Array(plain.length + 3);
    body[0] = seed;
    plain.forEach((b, i) => { body[i + 1] = b ^ ks(); });
    const sum = checksum(plain);
    body[body.length - 2] = sum >> 8; body[body.length - 1] = sum & 255;
    return SAVE_TAG + b64(body).replace(/\+/g, '-').replace(/\//g, '_');
  }
  /** Returns the parsed save array, or throws an Error with a message fit for the player. */
  function readSaveCode(code) {
    const raw = String(code).replace(/[\s"'`]+/g, '');
    if (!raw.startsWith(SAVE_TAG)) throw new Error("That doesn't look like a Chess Story Mode save code (it should start with " + SAVE_TAG + ').');
    let body;
    try { body = unb64(raw.slice(SAVE_TAG.length).replace(/-/g, '+').replace(/_/g, '/')); } catch (e) { throw new Error('That code has some wrong characters. Copy the whole thing again.'); }
    if (body.length < 5) throw new Error('That code is too short - some of it is missing.');
    const ks = keystream(body[0]);
    const plain = body.slice(1, -2).map(b => b ^ ks());
    const sum = (body[body.length - 2] << 8) | body[body.length - 1];
    if (sum !== checksum(plain)) throw new Error('That code is damaged or incomplete. Make sure you copied all of it.');
    let d;
    try { d = JSON.parse(new TextDecoder().decode(plain)); } catch (e) { throw new Error('That code could not be read.'); }
    if (!Array.isArray(d) || ![1, 2, 3, 4, 5, 6, 7].includes(d[0])) throw new Error('That save is from a different version of the game.');
    return d;
  }
  function applySave(d) {
    const [ver, cl, f, avIdx, avColor, seen, ending, prologue, inv, unl, extrasOn, assign, tk, st] = d;
    cleared = Math.max(0, Math.min(chapters.length, Number(cl) || 0));
    for (const k of Object.keys(flags)) delete flags[k];
    Object.assign(flags, STORY.flags);
    for (const k of Object.keys(f || {})) {
      if (!/^\w{1,24}$/.test(k) || FORBIDDEN.has(k)) continue;
      const v = f[k];
      flags[k] = typeof v === 'string' ? v.replace(/[{}]/g, '').slice(0, 40) : (typeof v === 'number' || typeof v === 'boolean' ? v : String(v).slice(0, 40));
    }
    const avatars = (STORY.player.avatars || []).map(a => (typeof a === 'string' ? { image: a } : a));
    if (avIdx >= 0 && avatars[avIdx]) { playerState.image = avatars[avIdx].image; playerState.color = typeof avColor === 'string' ? avColor.slice(0, 20) : playerState.color; }
    let seenNow = seen || [];
    if (ver < 3) { // older saves were made before the fork and the twins were added
      seenNow = seenNow.map(n => (n === 4 ? 5 : n === 5 ? 7 : n));
      if (cleared === 4) cleared = 3;                  // walk the crossroads again and choose a road
      else if (cleared === 5) { cleared = 6; flags.road = 'right'; } // already beat Naoya
      else if (cleared >= 6) { cleared = 8; flags.road = 'right'; }
    }
    if (ver < 4) { // the chess club was added as the second node
      seenNow = seenNow.map(n => (n >= 1 ? n + 1 : n));
      if (cleared >= 2) cleared += 1;
    }
    if (ver < 5) {
      seenNow = seenNow.map(n => (n === 0 ? 2 : n === 1 ? 0 : n + 1));
      if (cleared === 1) cleared = 3; else if (cleared >= 2) cleared += 1;
    }
    if (ver < 6) { // Zach moved to the front, a second crossroads and Levy were added
      seenNow = seenNow.map(n => (n === 0 ? 1 : n === 1 ? 0 : n === 9 ? 12 : n === 10 ? 13 : n === 11 ? 15 : n));
      if (cleared === 1) cleared = 0; else if (cleared > 9) cleared = 9;
    }
    if (ver < 7) { // Mittens and Rey Enigma were added before ChatGPT
      seenNow = seenNow.map(n => (n === 15 ? 17 : n));
      if (cleared > 15) cleared = 15;
    }
    chapters.forEach((ch, i) => { // already beaten before they could change back
      if (ch.redeemed && cleared > i) flags[ch.redeemed.flag] = 1;
    });
    chapters.forEach((ch, i) => { // past a crossroads without having chosen: go back and choose
      for (const k of Object.keys(ch.when || {})) if (cleared >= i && flags[k] === undefined) cleared = Math.min(cleared, i - 1);
    });
    seenIntro.clear();
    seenNow.forEach(n => { if (Number.isInteger(n) && n >= 0 && n < chapters.length) seenIntro.add(n); });
    endingShown = ver >= 7 && !!ending; // older saves have new chapters before the ending
    prologueDone = !!prologue;
    for (const k of Object.keys(inventory)) delete inventory[k];
    for (const k of Object.keys(inv || {})) if (/^\w{1,24}$/.test(k) && !FORBIDDEN.has(k) && Number.isInteger(inv[k]) && inv[k] > 0) inventory[k] = Math.min(inv[k], 999);
    if (inventory.stockfish) { delete inventory.stockfish; addCoach('stockfish'); flags.coach = flags.coach || 'stockfish'; } // it used to be an item
    renderBag();
    // army: unlocks, switches, assignments, tasks, counters (version 1 saves have none of these)
    unlocked.clear();
    for (const k of Object.keys(army.extras)) delete army.extras[k];
    for (const k of Object.keys(army.assign)) delete army.assign[k];
    for (const k of Object.keys(tasks)) delete tasks[k];
    for (const k of Object.keys(stats)) delete stats[k];
    (unl || []).forEach(id => { if (typeof id === 'string' && UNL(id)) unlocked.add(id); });
    chapters.forEach((ch, i) => { if (i < cleared && !skipped(i)) (ch.grants || []).forEach(id => grant(id, true)); }); // older saves: hand out rewards they already earned
    const on = new Set(extrasOn || []);
    for (const id of unlocked) if (UNL(id).type === 'piece') army.extras[id] = ver >= 2 ? on.has(id) : true;
    for (const k of Object.keys(assign || {})) if (unlocked.has(k) && /^[a-h][1-8]$/.test(assign[k])) army.assign[k] = assign[k];
    for (const k of Object.keys(tk || {})) if (taskDef(k) && Array.isArray(tk[k])) tasks[k] = { progress: Math.max(0, Number(tk[k][0]) || 0), done: !!tk[k][1] };
    for (const k of Object.keys(st || {})) if (/^\w{1,24}$/.test(k) && !FORBIDDEN.has(k) && Number.isFinite(st[k])) stats[k] = st[k];
    assignPick = null;
  }

  const saveEl = $('savebox'), saveText = $('save-text'), saveMsg = $('save-msg');
  const say = (t, bad) => { saveMsg.textContent = t; saveMsg.style.color = bad ? '#ff8d7d' : ''; };
  function openSave(titleScreen) {
    Sound.unlock();
    saveText.readOnly = false;
    if (titleScreen) {
      $('save-title').textContent = 'Load game';
      $('save-hint').textContent = 'Paste a save code below (or choose a save file) to carry on where you left off.';
      saveText.value = '';
      saveText.placeholder = 'CSM1...';
    } else {
      $('save-title').textContent = 'Save / Load';
      $('save-hint').textContent = 'This code is your save. Copy it (or download the file) and keep it somewhere safe. To load a save, paste a code here' + (mapWait ? '.' : ' once you are back on the map (or on the title screen).');
      saveText.value = makeSaveCode();
    }
    $('save-load').hidden = false;
    say('');
    saveEl.hidden = false;
    if (titleScreen) saveText.focus(); else saveText.select();
  }
  const loadFromText = text => {
    const d = readSaveCode(text);
    const inGame = $('title').hidden;
    if (inGame && !mapWait) throw new Error('Finish what you are doing first, then load from the map. (Or reload the page and load from the title screen.)');
    applySave(d);
    loadedSave = true;
    if (inGame) { restoreTaskCards(); mapWait(-1); } else { $('title-play').textContent = 'Continue'; }
    return d;
  };
  // Testing shortcuts. Deliberately not mentioned anywhere in the game.
  const plain = t => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
  function command(line) {
    const [cmd, ...rest] = line.trim().slice(1).split(/\s+/), arg = plain(rest.join(''));
    if (plain(cmd) === 'win') {
      const games = (match || (game ? [game] : [])).filter(g => g.active && !g.over);
      if (mode !== 'board' || !games.length) throw new Error('No game is being played.');
      saveEl.hidden = true;
      closePuzzle();
      if (match) { games.forEach(g => { g.over = true; }); logSystem('Checkmate.'); Sound.sfx('win'); games[0].resolve('win'); }
      else endGame({ over: true, result: 'checkmate', winner: PLAYER });
      return 'Done.';
    }
    if (plain(cmd) !== 'enable' || !arg) throw new Error('Unknown command.');
    const all = arg === 'all', done = [];
    for (const [id, u] of Object.entries(STORY.unlocks || {})) {
      const names = [plain(id), plain(u.name), ...(u.type === 'piece' ? ['extraknight', 'extraknights'] : [])];
      if (!all && !names.includes(arg)) continue;
      grant(id, true);
      if (u.type === 'piece') army.extras[id] = true;
      if (u.type === 'ability' && !army.assign[id]) army.assign[id] = 'c1';
      done.push(u.name);
    }
    for (const c of CLUB.coaches.filter(c => ['magnus', 'hikaru', 'stockfish', 'levy', 'mittens'].includes(c.id))) {
      if (!all && arg !== c.id) continue;
      if (c.id === 'levy') flags.levyGood = 1;
      if (flags.kidnapped === c.id) flags.kidnapped = '';
      addCoach(c.id);
      if (!all || !coachInfo(flags.coach)) flags.coach = c.id;
      done.push(c.name);
    }
    if (all || arg === 'rod' || arg === 'fishingrod') { if (!inventory.rod) { giveItem('rod', 1); done.push('Fishing Rod'); } }
    if (!done.length) throw new Error('Nothing by that name.');
    for (const g of match || (game ? [game] : [])) { // powers work in the current game too, ready at once
      if (!g.active || g.over) continue;
      for (const [id, set] of [['longshot', g.long], ['lockdown', g.lee], ['rookspawn', g.rooks]]) if (unlocked.has(id) && !set[PLAYER]) set[PLAYER] = { wait: 0, armed: false };
      if (unlocked.has('gamble') && !g.gamble[PLAYER]) g.gamble[PLAYER] = { wait: 0, queued: -1, justSet: false };
    }
    updateCoach();
    return `Enabled: ${done.join(', ')}. Extra pieces and the projection bishop appear from the next battle (or press Restart).`;
  }

  $('save-load').onclick = () => {
    if (saveText.value.trim().startsWith('/')) {
      try { say(command(saveText.value)); } catch (e) { say(e.message, true); }
      return;
    }
    try { loadFromText(saveText.value); say('Save loaded!'); setTimeout(() => { saveEl.hidden = true; }, 500); }
    catch (e) { say(e.message, true); }
  };
  $('save-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(saveText.value); say('Copied to the clipboard.'); }
    catch (e) { saveText.focus(); saveText.select(); say('Press Ctrl+C (or long-press) to copy the selected code.'); }
  };
  $('save-download').onclick = () => {
    const code = saveText.value.trim();
    if (!code) { say('There is nothing to download yet. Use Save once you are in the game.', true); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([code + '\n'], { type: 'application/octet-stream' }));
    a.download = 'chess-story-mode-save.csm';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    say('Save file downloaded.');
  };
  $('save-file').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    saveText.value = (await f.text()).trim();
    $('save-load').click();
  };
  $('save-close').onclick = () => { saveEl.hidden = true; };
  saveEl.addEventListener('click', e => { if (e.target === saveEl) saveEl.hidden = true; });
  $('btn-save').onclick = () => openSave(false);
  $('title-load').onclick = () => openSave(true);

  // ------------------------------------------------------------------ settings, title screen, toolbar
  const settingsEl = $('settings');
  function openSettings() {
    Sound.unlock();
    settingsEl.querySelectorAll('input').forEach(inp => {
      const v = Sound.settings[inp.dataset.key];
      if (inp.type === 'checkbox') inp.checked = !!v;
      else { inp.value = Math.round(v * 100); inp.parentElement.querySelector('output').textContent = inp.value + '%'; }
    });
    const engineState = !ChessAI.available ? 'NOT RUNNING (bots are weak)' : 'running';
    $('build-info').textContent = `Version ${BUILD} \u00b7 Stockfish ${engineState}`;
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
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSettings(); saveEl.hidden = true; bagEl.hidden = true; actEl.hidden = true; cancelPlan(); } });
  $('btn-settings').onclick = openSettings;
  const toolsEl = document.querySelector('.tools');
  $('btn-menu').onclick = e => { e.stopPropagation(); toolsEl.classList.toggle('open'); };
  document.addEventListener('click', () => toolsEl.classList.remove('open'));
  $('title-settings').onclick = openSettings;

  $('btn-flip').onclick = () => { if (!promoOpen) { flipped = !flipped; render(); updateBars(); } };
  $('btn-restart').onclick = () => {
    if (game && game.active && !game.over && game.resolve) game.resolve('restart');
  };

  // keep the sound alive: phones suspend audio when the tab sleeps, and only a tap can wake it again
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { try { Sound.resume(); } catch (e) { /* ignore */ } }, { passive: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) try { Sound.resume(); } catch (e) { /* ignore */ } });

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
