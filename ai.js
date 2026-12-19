/* ai.js - talks to Stockfish (WASM, runs in a Web Worker) over the UCI protocol.
 *
 * Each story opponent has a config, e.g. in story.js:
 *   { skill: 0,  depth: 1 }                 a total beginner
 *   { skill: 5,  movetime: 150 }            casual player
 *   { uciElo: 1600, movetime: 300 }         "play like a ~1600" (Stockfish accepts 1320-3190)
 *   { skill: 20, movetime: 1000 }           full strength
 *
 *   skill     0-20   Stockfish "Skill Level" (ignored when uciElo is set)
 *   uciElo    number UCI_Elo, switches on Stockfish's strength limiter (NOT the rating shown in the UI)
 *   depth     number max search depth (great for making bots weaker: depth 1 or 2)
 *   movetime  ms     thinking time per move (default 300)
 *
 * If the worker can't start (for example the page was opened straight from disk
 * with file://, which browsers block for workers) the game still works: the
 * opponent falls back to random legal moves. Run a local server to test the real
 * thing:  python3 -m http.server  then open http://localhost:8000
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
        else if (line === 'readyok') resolve();
        else if (onLine) onLine(line);
      };
      worker.postMessage('uci');
    }).catch(err => {
      usable = false;
      console.warn('[ChessAI] Stockfish unavailable, using random moves.', err);
    });
    return ready;
  }

  function search(fen, opp) {
    return new Promise(resolve => {
      onLine = line => {
        if (line.startsWith('bestmove')) {
          onLine = null;
          resolve(line.split(' ')[1]);
        }
      };
      const send = c => worker.postMessage(c);
      if (opp.uciElo) {
        send('setoption name UCI_LimitStrength value true');
        send(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, opp.uciElo))}`);
      } else {
        send('setoption name UCI_LimitStrength value false');
        send(`setoption name Skill Level value ${opp.skill ?? 20}`);
      }
      send(`position fen ${fen}`);
      send(opp.depth ? `go depth ${opp.depth}` : `go movetime ${opp.movetime ?? 300}`);
    });
  }

  const randomMove = moves => moves[Math.floor(Math.random() * moves.length)];

  /** Resolves with one of Chess.legalMoves(state). */
  function chooseMove(state, opp = {}) {
    const moves = Chess.legalMoves(state);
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
  const warmUp = () => { start(); };

  return { chooseMove, warmUp, get available() { return usable; } };
})();
