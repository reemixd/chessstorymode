/* ai.js - talks to Stockfish (WASM, runs in a Web Worker) over the UCI protocol.
 *
 * Each story opponent has a config, e.g. in story.js:
 *   { skill: 0, depth: 1, blunder: 0.6 }    a true beginner (60% of moves are random)
 *   { skill: 5, depth: 2, blunder: 0.2 }    casual player
 *   { uciElo: 1600, movetime: 300 }         "play like a ~1600" (Stockfish accepts 1320-3190)
 *   { skill: 20, movetime: 1000 }           full strength
 *
 *   skill     0-20   Stockfish "Skill Level" (ignored when uciElo is set)
 *   uciElo    number UCI_Elo, switches on Stockfish's strength limiter (NOT the rating shown in the UI)
 *   depth     number max search depth (1-2 = very weak). Depth is identical on every device.
 *   movetime  ms     thinking time per move. Careful: a faster device searches deeper in the same
 *                    time, so the same bot plays stronger on a phone/PC that is quicker. Prefer depth.
 *   blunder   0-1    chance that a move is replaced by a random legal move. Stockfish at its weakest
 *                    setting is still far stronger than a real beginner, so this is how you make
 *                    "Martin, rated 250" actually feel like a 250.
 *
 * If the worker can't start (for example the page was opened straight from disk with file://,
 * which browsers block for workers) the opponent falls back to random moves and ChessAI.available
 * becomes false (main.js shows a warning in the log). Run a local server to test the real thing:
 *   python3 -m http.server   then open http://localhost:8000
 */
const ChessAI = (() => {
  const ENGINE_PATH = 'stockfish/stockfish-19-lite-single.js';

  let worker = null;
  let ready = null;
  let onLine = null;
  let queue = Promise.resolve();
  let usable = true;

  function start() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      try { worker = new Worker(ENGINE_PATH); } catch (e) { reject(e); return; }
      worker.onerror = e => reject(e.error || new Error('Stockfish worker failed to load'));
      worker.onmessage = ev => {
        const line = typeof ev.data === 'string' ? ev.data : '';
        if (line === 'uciok') worker.postMessage('isready');
        else if (line === 'readyok' && !onLine) resolve();
        else if (onLine) onLine(line);
      };
      worker.postMessage('uci');
    }).catch(err => {
      usable = false;
      console.warn('[ChessAI] Stockfish unavailable, using random moves.', err);
    });
    return ready;
  }

  const send = c => worker.postMessage(c);

  /** Wait until the engine has processed everything sent so far. */
  function sync() {
    return new Promise(resolve => {
      onLine = line => { if (line === 'readyok') { onLine = null; resolve(); } };
      send('isready');
    });
  }

  async function search(fen, opp) {
    if (opp.uciElo) {
      send('setoption name UCI_LimitStrength value true');
      send(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, opp.uciElo))}`);
    } else {
      send('setoption name UCI_LimitStrength value false');
      send(`setoption name Skill Level value ${opp.skill ?? 20}`);
    }
    await sync(); // make sure the options are really applied before searching, on slow devices too
    return new Promise(resolve => {
      onLine = line => {
        if (line.startsWith('bestmove')) { onLine = null; resolve(line.split(' ')[1]); }
      };
      send(`position fen ${fen}`);
      send(opp.depth ? `go depth ${opp.depth}` : `go movetime ${opp.movetime ?? 300}`);
    });
  }

  const randomMove = moves => moves[Math.floor(Math.random() * moves.length)];

  /** Resolves with one of Chess.legalMoves(state). */
  function chooseMove(state, opp = {}) {
    const moves = Chess.legalMoves(state);
    if (opp.blunder && Math.random() < opp.blunder) { start(); return Promise.resolve(randomMove(moves)); }
    const job = queue.then(async () => {
      await start();
      if (!usable) return randomMove(moves);
      const uci = await search(Chess.toFEN(state), opp);
      const from = Chess.nameSq(uci.slice(0, 2)), to = Chess.nameSq(uci.slice(2, 4)), promo = uci[4];
      return moves.find(m => m.from === from && m.to === to && (m.promo || undefined) === promo) || randomMove(moves);
    });
    queue = job.catch(() => {});
    return job;
  }

  /** Call early so Stockfish is loaded before the first opponent move. */
  const warmUp = () => start();

  return { chooseMove, warmUp, get available() { return usable; } };
})();
