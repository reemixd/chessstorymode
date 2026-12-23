/* engine.js - chess rules with no dependencies.
 *
 * Board: array of 64 squares, index 0 = a8 ... 63 = h1.
 * Pieces are two-letter strings: colour + type, e.g. 'wk', 'bb', 'wp'.
 * State:  { board, turn:'w'|'b', castling:'KQkq', ep:squareIndex|-1, halfmove, fullmove }
 * A move: { from, to, piece, captured, promo, flag }
 *         flag is undefined | 'double' | 'ep' | 'castleK' | 'castleQ'
 */
const Chess = (() => {
  const FILES = 'abcdefgh';
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const sqName = i => FILES[i & 7] + (8 - (i >> 3));
  const nameSq = s => (8 - Number(s[1])) * 8 + FILES.indexOf(s[0]);
  const other = c => (c === 'w' ? 'b' : 'w');
  const onBoard = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

  function fromFEN(fen = START_FEN) {
    const [place, turn = 'w', castling = '-', ep = '-', half = '0', full = '1'] = fen.split(' ');
    const board = [];
    for (const ch of place) {
      if (ch === '/') continue;
      if (/\d/.test(ch)) for (let k = 0; k < Number(ch); k++) board.push(null);
      else board.push((ch === ch.toUpperCase() ? 'w' : 'b') + ch.toLowerCase());
    }
    return {
      board,
      turn,
      castling: castling === '-' ? '' : castling,
      ep: ep === '-' ? -1 : nameSq(ep),
      halfmove: Number(half) || 0,
      fullmove: Number(full) || 1,
    };
  }

  function toFEN(s) {
    let place = '';
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = s.board[r * 8 + c];
        if (!p) { empty++; continue; }
        if (empty) { place += empty; empty = 0; }
        place += p[0] === 'w' ? p[1].toUpperCase() : p[1];
      }
      if (empty) place += empty;
      if (r < 7) place += '/';
    }
    return `${place} ${s.turn} ${s.castling || '-'} ${s.ep >= 0 ? sqName(s.ep) : '-'} ${s.halfmove} ${s.fullmove}`;
  }

  const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  /** Is `sq` attacked by any piece of colour `by`? */
  function isAttacked(board, sq, by) {
    const r = sq >> 3, c = sq & 7;
    const pr = by === 'w' ? r + 1 : r - 1; // row a pawn of colour `by` would stand on
    for (const dc of [-1, 1]) {
      if (onBoard(pr, c + dc) && board[pr * 8 + c + dc] === by + 'p') return true;
    }
    for (const [dr, dc] of KNIGHT) {
      if (onBoard(r + dr, c + dc) && board[(r + dr) * 8 + c + dc] === by + 'n') return true;
    }
    for (const [dr, dc] of KING) {
      if (onBoard(r + dr, c + dc) && board[(r + dr) * 8 + c + dc] === by + 'k') return true;
    }
    for (const [dirs, a, b] of [[DIAG, 'b', 'q'], [ORTH, 'r', 'q']]) {
      for (const [dr, dc] of dirs) {
        let rr = r + dr, cc = c + dc;
        while (onBoard(rr, cc)) {
          const p = board[rr * 8 + cc];
          if (p) {
            if (p === by + a || p === by + b) return true;
            break;
          }
          rr += dr; cc += dc;
        }
      }
    }
    return false;
  }

  function pseudoMoves(s) {
    const { board, turn: me } = s;
    const op = other(me);
    const out = [];

    const add = (from, to, flag) => {
      const piece = board[from];
      const captured = flag === 'ep' ? op + 'p' : board[to];
      const promoting = piece[1] === 'p' && (to >> 3) === (me === 'w' ? 0 : 7);
      if (promoting) {
        for (const promo of ['q', 'r', 'b', 'n']) out.push({ from, to, piece, captured, promo, flag });
      } else {
        out.push({ from, to, piece, captured, flag });
      }
    };

    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (!p || p[0] !== me) continue;
      const t = p[1], r = i >> 3, c = i & 7;

      if (t === 'p') {
        const dir = me === 'w' ? -1 : 1;
        const home = me === 'w' ? 6 : 1;
        const r1 = r + dir;
        if (!board[r1 * 8 + c]) {
          add(i, r1 * 8 + c);
          if (r === home && !board[(r + 2 * dir) * 8 + c]) add(i, (r + 2 * dir) * 8 + c, 'double');
        }
        for (const dc of [-1, 1]) {
          const cc = c + dc;
          if (cc < 0 || cc > 7) continue;
          const to = r1 * 8 + cc;
          if (board[to] && board[to][0] === op) add(i, to);
          else if (to === s.ep) add(i, to, 'ep');
        }
      } else if (t === 'n' || t === 'k') {
        for (const [dr, dc] of t === 'n' ? KNIGHT : KING) {
          const rr = r + dr, cc = c + dc;
          if (!onBoard(rr, cc)) continue;
          const q = board[rr * 8 + cc];
          if (!q || q[0] === op) add(i, rr * 8 + cc);
        }
      } else {
        const dirs = t === 'b' ? DIAG : t === 'r' ? ORTH : DIAG.concat(ORTH);
        for (const [dr, dc] of dirs) {
          let rr = r + dr, cc = c + dc;
          while (onBoard(rr, cc)) {
            const q = board[rr * 8 + cc];
            if (!q) add(i, rr * 8 + cc);
            else { if (q[0] === op) add(i, rr * 8 + cc); break; }
            rr += dr; cc += dc;
          }
        }
      }
    }

    // Castling
    const home = me === 'w' ? 60 : 4;
    if (board[home] === me + 'k' && !isAttacked(board, home, op)) {
      const K = me === 'w' ? 'K' : 'k', Q = me === 'w' ? 'Q' : 'q';
      if (s.castling.includes(K) && !board[home + 1] && !board[home + 2] && board[home + 3] === me + 'r' &&
          !isAttacked(board, home + 1, op) && !isAttacked(board, home + 2, op)) {
        add(home, home + 2, 'castleK');
      }
      if (s.castling.includes(Q) && !board[home - 1] && !board[home - 2] && !board[home - 3] && board[home - 4] === me + 'r' &&
          !isAttacked(board, home - 1, op) && !isAttacked(board, home - 2, op)) {
        add(home, home - 2, 'castleQ');
      }
    }
    return out;
  }

  /** Returns a NEW state; the old one is untouched. */
  function apply(s, m) {
    const board = s.board.slice();
    const me = s.turn;
    board[m.from] = null;
    board[m.to] = m.promo ? me + m.promo : m.piece;
    if (m.flag === 'ep') board[m.to + (me === 'w' ? 8 : -8)] = null;
    if (m.flag === 'castleK') { board[m.to - 1] = board[m.to + 1]; board[m.to + 1] = null; }
    if (m.flag === 'castleQ') { board[m.to + 1] = board[m.to - 2]; board[m.to - 2] = null; }

    let castling = s.castling;
    const strip = chars => { for (const ch of chars) castling = castling.replace(ch, ''); };
    if (m.piece === 'wk') strip('KQ');
    if (m.piece === 'bk') strip('kq');
    for (const sq of [m.from, m.to]) {
      if (sq === 63) strip('K');
      if (sq === 56) strip('Q');
      if (sq === 7) strip('k');
      if (sq === 0) strip('q');
    }

    return {
      board,
      turn: other(me),
      castling,
      ep: m.flag === 'double' ? (m.from + m.to) / 2 : -1,
      halfmove: m.piece[1] === 'p' || m.captured ? 0 : s.halfmove + 1,
      fullmove: s.fullmove + (me === 'b' ? 1 : 0),
    };
  }

  function inCheck(s, color = s.turn) {
    const k = s.board.indexOf(color + 'k');
    return k >= 0 && isAttacked(s.board, k, other(color));
  }

  function legalMoves(s) {
    const me = s.turn, op = other(me);
    return pseudoMoves(s).filter(m => {
      const n = apply(s, m);
      const k = n.board.indexOf(me + 'k');
      return k < 0 || !isAttacked(n.board, k, op);
    });
  }

  function insufficient(board) {
    const rest = board.filter(p => p && p[1] !== 'k');
    if (!rest.length) return true;
    return rest.length === 1 && (rest[0][1] === 'b' || rest[0][1] === 'n');
  }

  function status(s, moves = legalMoves(s)) {
    const check = inCheck(s);
    if (!moves.length) {
      return check
        ? { over: true, result: 'checkmate', winner: other(s.turn), check }
        : { over: true, result: 'stalemate', check };
    }
    if (s.halfmove >= 100) return { over: true, result: 'fifty-move', check };
    if (insufficient(s.board)) return { over: true, result: 'insufficient', check };
    return { over: false, check };
  }

  /** Standard algebraic notation for move `m` played from state `s`. */
  function san(s, m) {
    const t = m.piece[1];
    let out;
    if (m.flag === 'castleK') out = 'O-O';
    else if (m.flag === 'castleQ') out = 'O-O-O';
    else if (t === 'p') {
      out = (m.captured ? FILES[m.from & 7] + 'x' : '') + sqName(m.to) + (m.promo ? '=' + m.promo.toUpperCase() : '');
    } else {
      const rivals = legalMoves(s).filter(o => o.piece === m.piece && o.to === m.to && o.from !== m.from);
      let dis = '';
      if (rivals.length) {
        const sameFile = rivals.some(o => (o.from & 7) === (m.from & 7));
        const sameRank = rivals.some(o => (o.from >> 3) === (m.from >> 3));
        if (!sameFile) dis = FILES[m.from & 7];
        else if (!sameRank) dis = String(8 - (m.from >> 3));
        else dis = sqName(m.from);
      }
      out = t.toUpperCase() + dis + (m.captured ? 'x' : '') + sqName(m.to);
    }
    const st = status(apply(s, m));
    return out + (st.result === 'checkmate' ? '#' : st.check ? '+' : '');
  }

  /** Key used for threefold-repetition counting. */
  const positionKey = s => s.board.map(p => p || '-').join('') + s.turn + s.castling;

  function perft(s, depth) {
    if (!depth) return 1;
    let n = 0;
    for (const m of legalMoves(s)) n += perft(apply(s, m), depth - 1);
    return n;
  }

  return { START_FEN, FILES, sqName, nameSq, other, fromFEN, toFEN, apply, legalMoves, inCheck, isAttacked, status, san, positionKey, perft };
})();

if (typeof module !== 'undefined') module.exports = Chess;
