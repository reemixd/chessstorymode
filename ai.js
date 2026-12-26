/* ai.js - talks to Stockfish (WASM, runs in a Web Worker) over the UCI protocol.
 *
 * Each story opponent has a config, e.g. in story.js:
 *   { skill: 0, depth: 1, blunder: 0.6 }    a true beginner (60% of moves are random)
 *   { skill: 5, depth: 2, blunder: 0.2 }    casual player
 *   { uciElo: 1600, movetime: 300 }         "play like a ~1600" (Stockfish accepts 1320-3190)
 *   { skill: 20, movetime: 1000 }           full strength
 *
 *   skill     0-20   Stockfish "Skill Level" (ignored when uciElo is set)
 *   uciElo    number UCI_Elo, switches on Stockfish's strength limiter (NOT the rating shown in the UI).
 *             Careful: in this fast, tiny browser build it plays MUCH weaker than the number says (a
 *             "1500" lost to plain skill 5 / depth 3 in my tests). For real strength use skill 20 + depth.
 *   depth     number max search depth (1-2 = very weak). Depth is identical on every device.
 *   (depth and movetime together: whichever limit is hit first ends the search)
 *   movetime  ms     thinking time per move. Careful: a faster device searches deeper in the same
 *                    time, so the same bot plays stronger on a phone/PC that is quicker. Prefer depth.
 *   blunder   0-1    chance that a move is replaced by a random legal move. Stockfish at its weakest
 *                    setting is still far stronger than a real beginner, so this is how you make
 *                    "Martin, rated 250" actually feel like a 250.
 *
 * Opened straight from disk (file://) the engines are started from stockfish/offline.js instead.
 * If a worker still can't start the opponent falls back to random moves and ChessAI.available
 * becomes false (main.js shows a warning in the log). Run a local server to test the real thing:
 *   python3 -m http.server   then open http://localhost:8000
 */
const ChessAI = (() => {
  // Stockfish 19 refuses any position with more than 32 pieces (or 16 per side), which extra pieces cause.
  // Stockfish 10 has no such limit, so it takes over for those positions only.
  const MAIN = 'stockfish/stockfish-19-lite-single.js', BIG = 'stockfish/big/stockfish.js';
  const engines = {};
  let queue = Promise.resolve();
  let usable = true;

  // Browsers will not start a worker from a file on disk, but they will from memory (a blob: address).
  const blobs = {};
  function workerURL(path) {
    const pack = location.protocol === 'file:' && window.SF_OFFLINE;
    if (!pack) return path;
    const which = path === BIG ? 'big' : 'main';
    if (!blobs[which]) {
      // The worker may not fetch anything from a file:// page, so it carries the engine inside itself
      // and answers its own request for the .wasm.
      const prelude = `(() => {
        const bytes = Uint8Array.from(atob('${pack[which].wasm}'), c => c.charCodeAt(0));
        const mine = URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }));
        const isWasm = u => String(u && u.url || u).indexOf('engine.wasm') !== -1;
        const realFetch = self.fetch.bind(self), realOpen = XMLHttpRequest.prototype.open;
        self.fetch = (u, o) => isWasm(u) ? Promise.resolve(new Response(bytes.slice(), { headers: { 'Content-Type': 'application/wasm' } })) : realFetch(u, o);
        XMLHttpRequest.prototype.open = function (method, u, ...rest) { return realOpen.call(this, method, isWasm(u) ? mine : u, ...rest); };
      })();\n`;
      const source = atob(pack[which].js);
      const code = Uint8Array.from(source, c => c.charCodeAt(0));
      blobs[which] = URL.createObjectURL(new Blob([prelude, code], { type: 'text/javascript' })) + '#engine.wasm';
    }
    return blobs[which];
  }
  function engine(path, key = path) {
    if (engines[key]) return engines[key];
    const E = engines[key] = { onLine: null, ok: true };
    E.ready = new Promise((resolve, reject) => {
      try { E.worker = new Worker(workerURL(path)); } catch (e) { reject(e); return; }
      E.worker.onerror = e => reject(e.error || new Error('Stockfish worker failed to load'));
      setTimeout(() => reject(new Error('Stockfish did not start in time')), 45000); // never leave the game waiting forever
      E.worker.onmessage = ev => {
        const line = typeof ev.data === 'string' ? ev.data : '';
        if (line === 'uciok') E.worker.postMessage('isready');
        else if (line === 'readyok' && !E.onLine) resolve();
        else if (E.onLine) E.onLine(line);
      };
      E.worker.postMessage('uci');
    }).catch(err => {
      E.ok = false;
      usable = false;
      console.warn('[ChessAI] Stockfish unavailable, using random moves.', err);
    });
    E.send = c => E.worker.postMessage(c);
    /** Wait until the engine has processed everything sent so far. */
    E.sync = () => new Promise(resolve => {
      E.onLine = line => { if (line === 'readyok') { E.onLine = null; resolve(); } };
      E.send('isready');
    });
    return E;
  }

  function tooCrowded(fen) {
    const board = fen.split(' ')[0];
    const count = re => (board.match(re) || []).length;
    // it also refuses more "extra" pieces than missing pawns could have promoted into (e.g. 4 knights and 7 pawns)
    const over = (...set) => set.reduce((sum, [ch, start]) => sum + Math.max(0, count(new RegExp(ch, 'g')) - start), 0);
    const w = count(/[A-Z]/g), b = count(/[a-z]/g);
    return w > 16 || b > 16 || w + b > 32 ||
      count(/P/g) + over(['Q', 1], ['R', 2], ['B', 2], ['N', 2]) > 8 ||
      count(/p/g) + over(['q', 1], ['r', 2], ['b', 2], ['n', 2]) > 8;
  }
  async function engineFor(fen) {
    const E = engine(tooCrowded(fen) ? BIG : MAIN);
    await E.ready;
    return E.ok ? E : null;
  }

  /** Resolves { best, lines: [{ uci, cp }] } (lines only when more than one was asked for). */
  async function search(E, fen, opp, only, count = 1) {
    if (opp.uciElo) {
      E.send('setoption name UCI_LimitStrength value true');
      E.send(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, opp.uciElo))}`);
    } else {
      E.send('setoption name UCI_LimitStrength value false');
      E.send(`setoption name Skill Level value ${opp.style ? 20 : opp.skill ?? 20}`);
    }
    E.send(`setoption name MultiPV value ${count}`);
    await E.sync(); // make sure the options are really applied before searching, on slow devices too
    return new Promise(resolve => {
      const lines = [];
      E.onLine = line => {
        if (line.startsWith('info')) {
          const sc = line.match(/ score (cp|mate) (-?\d+)/), pv = line.match(/ pv (\S+)/);
          if (!sc || !pv) return;
          const k = +(line.match(/ multipv (\d+)/) || [0, 1])[1];
          lines[k - 1] = { uci: pv[1], cp: sc[1] === 'cp' ? +sc[2] : (+sc[2] > 0 ? 1 : -1) * (10000 - Math.abs(+sc[2])) };
        } else if (line.startsWith('bestmove')) { E.onLine = null; resolve({ best: line.split(' ')[1], lines: lines.filter(Boolean) }); }
      };
      E.send(`position fen ${fen}`);
      const limit = only ? ' searchmoves ' + only.join(' ') : ''; // must come last on the command
      // depth and movetime can be combined: the search stops at whichever limit comes first
      if (opp.depth || opp.movetime) E.send('go' + (opp.depth ? ` depth ${opp.depth}` : '') + (opp.movetime ? ` movetime ${opp.movetime}` : '') + limit);
      else E.send('go movetime 300' + limit);
    });
  }

  // ---- personality: opp.style = { aggression: 0..10, opening: ['e7e5', ...], bias: { p, n, b, r, q, k, castle }, maxLoss, noise }
  const uciOf = m => Chess.sqName(m.from) + Chess.sqName(m.to) + (m.promo || '');
  const dist = (a, b) => Math.max(Math.abs((a >> 3) - (b >> 3)), Math.abs((a & 7) - (b & 7)));
  const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };

  /** How much this character likes a move, in "centipawns" added on top of the engine's score. */
  function liking(state, move, style) {
    const aggr = style.aggression ?? 5, bias = style.bias || {}, me = state.turn;
    const piece = state.board[move.from][1];
    let v = bias[piece] || 0;
    if (move.flag === 'castleK' || move.flag === 'castleQ') v += bias.castle || 0;
    if (move.captured) v += aggr * 5;
    const after = Chess.apply(state, move);
    if (Chess.inCheck(after)) v += aggr * 5;
    const king = state.board.indexOf(Chess.other(me) + 'k');
    if (piece !== 'k') v += (dist(move.from, king) - dist(move.to, king)) * (aggr - 3) * 3;
    return v;
  }

  /** Written for Black; mirrored if this character has White. */
  const forColor = (uci, color) => (color === 'b' ? uci : uci[0] + (9 - uci[1]) + uci[2] + (9 - uci[3]));
  function bookMove(state, moves, style) {
    if (!style.opening || state.fullmove > 8) return null;
    for (const entry of style.opening) {
      const m = moves.find(x => uciOf(x) === forColor(entry, state.turn));
      if (!m) continue;
      const after = Chess.apply(state, m), mine = WORTH[state.board[m.from][1]], got = m.captured ? WORTH[m.captured[1]] : 0;
      if (Chess.isAttacked(after.board, m.to, after.turn) && got < mine && mine > 1) continue; // would just hang the piece
      return m;
    }
    return null;
  }

  /** Pick from the engine's candidate moves according to the character's taste. */
  function styledPick(state, moves, lines, style) {
    const cands = lines.map(l => ({ ...l, move: moves.find(m => uciOf(m) === l.uci) })).filter(l => l.move);
    if (!cands.length) return null;
    const top = Math.max(...cands.map(c => c.cp));
    if (top > 9000) return cands.find(c => c.cp === top).move; // never pass up a forced mate
    const maxLoss = style.maxLoss ?? 10 + (style.aggression ?? 5) * 4;
    let best = null, bestV = -Infinity;
    for (const c of cands) {
      if (c.cp < top - maxLoss) continue;
      const v = c.cp + liking(state, c.move, style) + Math.random() * (style.noise || 8);
      if (v > bestV) { bestV = v; best = c.move; }
    }
    return best;
  }

  /** A random (blunder) move still has a bit of personality. */
  function likedRandom(state, moves, style) {
    const w = moves.map(m => Math.exp(liking(state, m, style) / 40));
    let x = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < moves.length; i++) { x -= w[i]; if (x < 0) return moves[i]; }
    return moves[moves.length - 1];
  }

  const randomMove = moves => moves[Math.floor(Math.random() * moves.length)];

  /** Resolves with one of Chess.legalMoves(state). */
  function chooseMove(state, opp = {}) {
    let moves = Chess.legalMoves(state), only = null;
    if (opp.ban && opp.ban.size) {
      const free = moves.filter(m => !opp.ban.has(m.from));
      if (free.length && free.length < moves.length) { moves = free; only = free.map(m => Chess.sqName(m.from) + Chess.sqName(m.to) + (m.promo || '')); }
    }
    const style = opp.style || null;
    if (opp.blunder && Math.random() < opp.blunder) { engine(MAIN); return Promise.resolve(style ? likedRandom(state, moves, style) : randomMove(moves)); }
    const job = queue.then(async () => {
      const fen = Chess.toFEN(state), E = await engineFor(fen);
      if (!E) return randomMove(moves);
      const count = style && !opp.uciElo && (opp.skill ?? 20) > 0 ? (style.maxLoss <= 10 ? 3 : 5) : 1; // fewer lines = a stronger search
      let E2 = E, res = await search(E, fen, opp, only, count);
      if (res.best === '(none)') { // safety net for any other position Stockfish 19 will not accept
        E2 = engine(BIG);
        await E2.ready;
        if (E2.ok) res = await search(E2, fen, opp, only, count);
      }
      const byUci = u => moves.find(m => uciOf(m) === u);
      if (count > 1) {
        const book = bookMove(state, moves, style);
        if (book) { // follow the pet opening unless it would be a real mistake
          let line = res.lines.find(l => l.uci === uciOf(book));
          if (!line) line = (await search(E2, fen, opp, [uciOf(book)], 1)).lines[0];
          const top = Math.max(...res.lines.map(l => l.cp));
          if (line && line.cp >= top - (style.bookLoss ?? 30)) return book;
        }
        const liked = styledPick(state, moves, res.lines, style);
        if (liked) return liked;
      }
      return byUci(res.best) || randomMove(moves);
    });
    queue = job.catch(() => {});
    return job;
  }

  /** Full-strength evaluation of a position, in centipawns for the side to move. Resolves null if the engine is unavailable. */
  function analyze(fen, depth = 10, only = null) {
    const job = queue.then(async () => {
      const E = await engineFor(fen);
      if (!E) return null;
      E.send('setoption name UCI_LimitStrength value false');
      E.send('setoption name Skill Level value 20');
      E.send('setoption name MultiPV value 1');
      await E.sync();
      return new Promise(resolve => {
        let cp = null;
        E.onLine = line => {
          if (line.startsWith('info')) {
            const m = line.match(/score (cp|mate) (-?\d+)/);
            if (m) cp = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? 1 : -1) * (10000 - Math.abs(+m[2]));
          } else if (line.startsWith('bestmove')) { E.onLine = null; resolve(cp === null ? null : { cp, best: line.split(' ')[1] }); }
        };
        E.send(`position fen ${fen}`);
        E.send(`go depth ${depth}` + (only ? ' searchmoves ' + only.join(' ') : ''));
      });
    });
    queue = job.catch(() => {});
    return job.catch(() => null);
  }

  /**
   * The Stockfish COACH has an engine of its own, so asking it never waits behind the opponent's thinking.
   * Resolves { best } or null (engine could not start, or did not answer in time).
   */
  async function advise(fen, depth = 12) {
    const key = tooCrowded(fen) ? 'coachBig' : 'coach';
    const E = engine(tooCrowded(fen) ? BIG : MAIN, key);
    const timeout = new Promise(res => setTimeout(() => res(null), 12000));
    const ask = (async () => {
      await E.ready;
      if (!E.ok) return null;
      E.send('setoption name Skill Level value 20');
      await E.sync();
      return new Promise(resolve => {
        E.onLine = line => { if (line.startsWith('bestmove')) { E.onLine = null; resolve({ best: line.split(' ')[1] }); } };
        E.send(`position fen ${fen}`);
        E.send(`go depth ${depth} movetime 2500`);
      });
    })();
    const res = await Promise.race([ask, timeout]).catch(() => null);
    if (!res && engines[key]) { try { engines[key].worker.terminate(); } catch (e) { /* ignore */ } delete engines[key]; }
    return res;
  }

  /** Call early so Stockfish is loaded before the first opponent move. */
  const warmUp = () => engine(MAIN).ready;

  return { chooseMove, analyze, advise, warmUp, get available() { return usable; } };
})();
