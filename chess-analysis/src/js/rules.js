// Dependency-free chess rules: FEN, legal move generation, SAN and PGN.
// Verified with perft against the standard test positions (see test/rules.test.mjs).

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FILES = 'abcdefgh';

export const sqName = (i) => FILES[i & 7] + ((i >> 3) + 1);
export const sqIndex = (n) => FILES.indexOf(n[0]) + (n.charCodeAt(1) - 49) * 8;

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const colorOf = (p) => (p === p.toUpperCase() ? 'w' : 'b');
const typeOf = (p) => p.toLowerCase();
const inside = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8;

// ---------- FEN ----------

export function parseFen(fen) {
  const parts = String(fen).trim().split(/\s+/);
  const rows = parts[0].split('/');
  if (rows.length !== 8) throw new Error('FEN needs 8 ranks');
  const board = new Array(64).fill(null);
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (/[1-8]/.test(ch)) f += Number(ch);
      else if (/[prnbqkPRNBQK]/.test(ch)) {
        if (f > 7) throw new Error('Rank has too many squares');
        board[(7 - r) * 8 + f++] = ch;
      } else throw new Error(`Bad character "${ch}" in FEN`);
    }
    if (f !== 8) throw new Error('Rank does not have 8 squares');
  }
  const turn = parts[1] || 'w';
  if (turn !== 'w' && turn !== 'b') throw new Error('Side to move must be w or b');
  const count = (p) => board.filter((x) => x === p).length;
  if (count('K') !== 1 || count('k') !== 1) throw new Error('Each side needs exactly one king');
  for (let i = 0; i < 8; i++) {
    if (/p/i.test(board[i] || '') || /p/i.test(board[56 + i] || '')) throw new Error('Pawns cannot be on the first or last rank');
  }
  // keep only castling rights that are physically possible
  let castling = '';
  const want = parts[2] && parts[2] !== '-' ? parts[2] : '';
  if (want.includes('K') && board[4] === 'K' && board[7] === 'R') castling += 'K';
  if (want.includes('Q') && board[4] === 'K' && board[0] === 'R') castling += 'Q';
  if (want.includes('k') && board[60] === 'k' && board[63] === 'r') castling += 'k';
  if (want.includes('q') && board[60] === 'k' && board[56] === 'r') castling += 'q';
  const ep = parts[3] && /^[a-h][36]$/.test(parts[3]) ? sqIndex(parts[3]) : -1;
  const state = {
    board, turn, castling, ep,
    half: Number(parts[4]) || 0,
    full: Math.max(1, Number(parts[5]) || 1),
  };
  // the side that just moved cannot have left its own king in check
  const other = turn === 'w' ? 'b' : 'w';
  if (isAttacked(board, board.indexOf(other === 'w' ? 'K' : 'k'), turn)) throw new Error('Illegal position: the side not to move is in check');
  return state;
}

export function toFen(s) {
  let out = '';
  for (let r = 7; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = s.board[r * 8 + f];
      if (!p) empty++;
      else {
        if (empty) { out += empty; empty = 0; }
        out += p;
      }
    }
    if (empty) out += empty;
    if (r) out += '/';
  }
  return `${out} ${s.turn} ${s.castling || '-'} ${s.ep >= 0 ? sqName(s.ep) : '-'} ${s.half} ${s.full}`;
}

// ---------- attacks and move generation ----------

export function isAttacked(board, sq, by) {
  const f = sq & 7;
  const r = sq >> 3;
  const pr = by === 'w' ? r - 1 : r + 1;
  const pawn = by === 'w' ? 'P' : 'p';
  for (const df of [-1, 1]) if (inside(f + df, pr) && board[pr * 8 + f + df] === pawn) return true;
  const knight = by === 'w' ? 'N' : 'n';
  for (const [df, dr] of KNIGHT) if (inside(f + df, r + dr) && board[(r + dr) * 8 + f + df] === knight) return true;
  const king = by === 'w' ? 'K' : 'k';
  for (const [df, dr] of KING) if (inside(f + df, r + dr) && board[(r + dr) * 8 + f + df] === king) return true;
  const diag = by === 'w' ? 'BQ' : 'bq';
  const orth = by === 'w' ? 'RQ' : 'rq';
  for (const [dirs, set] of [[DIAG, diag], [ORTH, orth]]) {
    for (const [df, dr] of dirs) {
      let x = f + df;
      let y = r + dr;
      while (inside(x, y)) {
        const p = board[y * 8 + x];
        if (p) {
          if (set.includes(p)) return true;
          break;
        }
        x += df;
        y += dr;
      }
    }
  }
  return false;
}

function pseudoMoves(s) {
  const { board, turn } = s;
  const enemy = turn === 'w' ? 'b' : 'w';
  const moves = [];
  const add = (from, to, piece, extra = {}) => {
    const target = board[to];
    moves.push({ from, to, piece, color: turn, captured: target ? typeOf(target) : undefined, ...extra });
  };
  for (let from = 0; from < 64; from++) {
    const p = board[from];
    if (!p || colorOf(p) !== turn) continue;
    const t = typeOf(p);
    const f = from & 7;
    const r = from >> 3;
    if (t === 'p') {
      const dir = turn === 'w' ? 1 : -1;
      const startRank = turn === 'w' ? 1 : 6;
      const lastRank = turn === 'w' ? 7 : 0;
      const push = (to, extra = {}) => {
        if (to >> 3 === lastRank) for (const promo of 'qrbn') add(from, to, 'p', { ...extra, promotion: promo });
        else add(from, to, 'p', extra);
      };
      const one = from + dir * 8;
      if (!board[one]) {
        push(one);
        if (r === startRank && !board[one + dir * 8]) add(from, one + dir * 8, 'p', { double: true });
      }
      for (const df of [-1, 1]) {
        if (!inside(f + df, r + dir)) continue;
        const to = (r + dir) * 8 + f + df;
        if (board[to] && colorOf(board[to]) === enemy) push(to);
        else if (to === s.ep) add(from, to, 'p', { enPassant: true, captured: 'p' });
      }
    } else if (t === 'n' || t === 'k') {
      for (const [df, dr] of t === 'n' ? KNIGHT : KING) {
        if (!inside(f + df, r + dr)) continue;
        const to = (r + dr) * 8 + f + df;
        if (!board[to] || colorOf(board[to]) === enemy) add(from, to, t);
      }
      if (t === 'k') {
        const home = turn === 'w' ? 4 : 60;
        if (from === home && !isAttacked(board, home, enemy)) {
          const ks = turn === 'w' ? 'K' : 'k';
          const qs = turn === 'w' ? 'Q' : 'q';
          if (s.castling.includes(ks) && !board[home + 1] && !board[home + 2] &&
              !isAttacked(board, home + 1, enemy) && !isAttacked(board, home + 2, enemy)) {
            add(from, home + 2, 'k', { castle: 'k' });
          }
          if (s.castling.includes(qs) && !board[home - 1] && !board[home - 2] && !board[home - 3] &&
              !isAttacked(board, home - 1, enemy) && !isAttacked(board, home - 2, enemy)) {
            add(from, home - 2, 'k', { castle: 'q' });
          }
        }
      }
    } else {
      const dirs = t === 'b' ? DIAG : t === 'r' ? ORTH : [...DIAG, ...ORTH];
      for (const [df, dr] of dirs) {
        let x = f + df;
        let y = r + dr;
        while (inside(x, y)) {
          const to = y * 8 + x;
          const target = board[to];
          if (!target) add(from, to, t);
          else {
            if (colorOf(target) === enemy) add(from, to, t);
            break;
          }
          x += df;
          y += dr;
        }
      }
    }
  }
  return moves;
}

export function makeMove(s, m) {
  const board = s.board.slice();
  const piece = board[m.from];
  board[m.from] = null;
  if (m.enPassant) board[m.to + (s.turn === 'w' ? -8 : 8)] = null;
  board[m.to] = m.promotion ? (s.turn === 'w' ? m.promotion.toUpperCase() : m.promotion) : piece;
  if (m.castle === 'k') { board[m.to - 1] = board[m.to + 1]; board[m.to + 1] = null; }
  if (m.castle === 'q') { board[m.to + 1] = board[m.to - 2]; board[m.to - 2] = null; }

  let castling = s.castling;
  const strip = (chars) => { for (const c of chars) castling = castling.replace(c, ''); };
  if (piece === 'K') strip('KQ');
  if (piece === 'k') strip('kq');
  for (const sq of [m.from, m.to]) {
    if (sq === 0) strip('Q');
    if (sq === 7) strip('K');
    if (sq === 56) strip('q');
    if (sq === 63) strip('k');
  }
  return {
    board,
    turn: s.turn === 'w' ? 'b' : 'w',
    castling,
    ep: m.double ? (m.from + m.to) / 2 : -1,
    half: m.piece === 'p' || m.captured ? 0 : s.half + 1,
    full: s.full + (s.turn === 'b' ? 1 : 0),
  };
}

export function legalMoves(s) {
  const king = s.turn === 'w' ? 'K' : 'k';
  const enemy = s.turn === 'w' ? 'b' : 'w';
  return pseudoMoves(s).filter((m) => {
    const next = makeMove(s, m);
    return !isAttacked(next.board, next.board.indexOf(king), enemy);
  });
}

export function inCheck(s) {
  const king = s.turn === 'w' ? 'K' : 'k';
  return isAttacked(s.board, s.board.indexOf(king), s.turn === 'w' ? 'b' : 'w');
}

// ---------- SAN ----------

export function toSan(s, m, legals = legalMoves(s)) {
  let san;
  if (m.castle) san = m.castle === 'k' ? 'O-O' : 'O-O-O';
  else {
    const dest = sqName(m.to);
    if (m.piece === 'p') {
      san = (m.captured ? FILES[m.from & 7] + 'x' : '') + dest;
    } else {
      const rivals = legals.filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from);
      let dis = '';
      if (rivals.length) {
        if (!rivals.some((o) => (o.from & 7) === (m.from & 7))) dis = FILES[m.from & 7];
        else if (!rivals.some((o) => o.from >> 3 === m.from >> 3)) dis = String((m.from >> 3) + 1);
        else dis = sqName(m.from);
      }
      san = m.piece.toUpperCase() + dis + (m.captured ? 'x' : '') + dest;
    }
    if (m.promotion) san += '=' + m.promotion.toUpperCase();
  }
  const next = makeMove(s, m);
  if (inCheck(next)) san += legalMoves(next).length ? '+' : '#';
  return san;
}

export function parseSan(s, san, legals = legalMoves(s)) {
  const clean = san.trim().replace(/[+#!?]+$/g, '').replace(/e\.p\.$/, '');
  if (/^(O-O-O|0-0-0)$/i.test(clean)) {
    const m = legals.find((x) => x.castle === 'q');
    if (m) return m;
    throw new Error(`Illegal move ${san}`);
  }
  if (/^(O-O|0-0)$/i.test(clean)) {
    const m = legals.find((x) => x.castle === 'k');
    if (m) return m;
    throw new Error(`Illegal move ${san}`);
  }
  const re = /^([KQRBN])?([a-h])?([1-8])?[x:-]?([a-h][1-8])(?:=?([QRBNqrbn]))?$/.exec(clean);
  if (!re) throw new Error(`Cannot read move ${san}`);
  const [, pieceLetter, file, rank, dest, promo] = re;
  const type = pieceLetter ? pieceLetter.toLowerCase() : 'p';
  const to = sqIndex(dest);
  const found = legals.filter((m) =>
    m.piece === type && m.to === to &&
    (!file || (m.from & 7) === FILES.indexOf(file)) &&
    (!rank || (m.from >> 3) === Number(rank) - 1) &&
    (promo ? m.promotion === promo.toLowerCase() : !m.promotion || m.promotion === 'q')
  );
  const exact = found.filter((m) => !m.promotion || promo || m.promotion === 'q');
  if (exact.length === 1) return exact[0];
  if (!exact.length) throw new Error(`Illegal move ${san}`);
  throw new Error(`Ambiguous move ${san}`);
}

// ---------- Chess: a small chess.js-like wrapper ----------

export class Chess {
  constructor(fen = START_FEN) {
    this.s = parseFen(fen);
    this.stack = [];
  }

  fen() { return toFen(this.s); }
  turn() { return this.s.turn; }

  get(sq) {
    const p = this.s.board[sqIndex(sq)];
    return p ? { type: typeOf(p), color: colorOf(p) } : null;
  }

  // 8x8 array, rank 8 first. Entries are { square, type, color } or null.
  board() {
    const out = [];
    for (let r = 7; r >= 0; r--) {
      const row = [];
      for (let f = 0; f < 8; f++) {
        const p = this.s.board[r * 8 + f];
        row.push(p ? { square: sqName(r * 8 + f), type: typeOf(p), color: colorOf(p) } : null);
      }
      out.push(row);
    }
    return out;
  }

  _verbose(m, before, after) {
    return {
      color: m.color, from: sqName(m.from), to: sqName(m.to), piece: m.piece,
      captured: m.captured, promotion: m.promotion, flags: m.castle || (m.enPassant ? 'e' : ''),
      before, after,
    };
  }

  // Legal moves. With verbose: [{ from, to, piece, captured, promotion, ... }], otherwise SAN strings.
  moves({ square, verbose = false } = {}) {
    let list = legalMoves(this.s);
    if (square) list = list.filter((m) => m.from === sqIndex(square));
    if (!verbose) return list.map((m) => toSan(this.s, m));
    const before = this.fen();
    return list.map((m) => this._verbose(m, before, null));
  }

  // move('Nf3') or move({ from, to, promotion }). Throws on illegal moves.
  move(arg) {
    const legals = legalMoves(this.s);
    let m;
    if (typeof arg === 'string') m = parseSan(this.s, arg, legals);
    else {
      const from = sqIndex(arg.from);
      const to = sqIndex(arg.to);
      m = legals.find((x) => x.from === from && x.to === to && (!x.promotion || x.promotion === (arg.promotion || 'q')));
      if (!m) throw new Error(`Illegal move ${arg.from}${arg.to}`);
    }
    const before = this.fen();
    const san = toSan(this.s, m, legals);
    this.stack.push(this.s);
    this.s = makeMove(this.s, m);
    return { ...this._verbose(m, before, this.fen()), san };
  }

  undo() {
    if (this.stack.length) this.s = this.stack.pop();
  }

  isCheck() { return inCheck(this.s); }
  isCheckmate() { return inCheck(this.s) && legalMoves(this.s).length === 0; }
  isStalemate() { return !inCheck(this.s) && legalMoves(this.s).length === 0; }

  isInsufficientMaterial() {
    const rest = this.s.board.filter((p) => p && typeOf(p) !== 'k').map(typeOf);
    return rest.length === 0 || (rest.length === 1 && (rest[0] === 'n' || rest[0] === 'b'));
  }

  // Checkmate excluded. Threefold repetition is not tracked here.
  isDraw() { return this.s.half >= 100 || this.isStalemate() || this.isInsufficientMaterial(); }
  isGameOver() { return this.isCheckmate() || this.isDraw(); }
}

// ---------- PGN ----------

function stripVariations(text) {
  let prev;
  do {
    prev = text;
    text = text.replace(/\([^()]*\)/g, ' ');
  } while (text !== prev);
  return text;
}

// Reads the first game in a PGN. Returns { headers, positions }, where positions[0] is the
// starting position and positions[i] = { fen, san, from, to, uci }.
export function gameFromPgn(text) {
  const src = String(text).replace(/^\uFEFF/, '').replace(/\r/g, '');
  const headers = {};
  const lines = src.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  while (i < lines.length && /^\s*\[/.test(lines[i])) {
    const h = /^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/.exec(lines[i]);
    if (h) headers[h[1]] = h[2].replace(/\\(["\\])/g, '$1');
    i++;
  }
  let body = lines.slice(i).join('\n');
  const next = /\n\s*\n\s*\[Event\s/.exec(body);
  if (next) body = body.slice(0, next.index);

  body = body
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ')
    .replace(/^%.*$/gm, ' ');
  body = stripVariations(body).replace(/\$\d+/g, ' ');

  const startFen = headers.FEN && headers.SetUp !== '0' ? headers.FEN : START_FEN;
  const chess = new Chess(startFen);
  const positions = [{ fen: chess.fen(), san: null, from: null, to: null, uci: null }];
  let n = 0;
  for (let tok of body.split(/\s+/)) {
    tok = tok.replace(/^\d+\.+/, '');
    if (/^(1-0|0-1|1\/2-1\/2)$/.test(tok) && !headers.Result) headers.Result = tok;
    if (!tok || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) continue;
    n++;
    let mv;
    try {
      mv = chess.move(tok);
    } catch {
      throw new Error(`Could not read move ${n} ("${tok}")`);
    }
    positions.push({ fen: mv.after, san: mv.san, from: mv.from, to: mv.to, uci: mv.from + mv.to + (mv.promotion || '') });
  }
  return { headers, positions };
}

export function pgnFromGame({ headers = {}, positions }) {
  const h = { Event: '?', Site: '?', Date: '????.??.??', Round: '?', White: '?', Black: '?', Result: '*', ...headers };
  const start = positions[0].fen;
  if (start !== START_FEN) { h.SetUp = '1'; h.FEN = start; }
  const tags = Object.entries(h).map(([k, v]) => `[${k} "${String(v).replace(/(["\\])/g, '\\$1')}"]`).join('\n');
  let num = Number(start.split(' ')[5]) || 1;
  let white = start.split(' ')[1] === 'w';
  const out = [];
  positions.slice(1).forEach((p, idx) => {
    if (white) out.push(`${num}. ${p.san}`);
    else if (idx === 0) out.push(`${num}... ${p.san}`);
    else out.push(p.san);
    if (!white) num++;
    white = !white;
  });
  out.push(h.Result);
  const wrapped = [];
  let line = '';
  for (const t of out) {
    if ((line + ' ' + t).trim().length > 80) { wrapped.push(line); line = t; } else line = (line + ' ' + t).trim();
  }
  wrapped.push(line);
  return `${tags}\n\n${wrapped.join('\n')}\n`;
}

// Accepts a FEN or a PGN. Returns { headers, positions }.
export function loadGameText(text) {
  const t = text.trim();
  if (!t) throw new Error('Nothing to load');
  if (!t.includes('[') && /^\S+(\/\S+){7}(\s|$)/.test(t)) {
    const c = new Chess(t);
    return { headers: {}, positions: [{ fen: c.fen(), san: null, from: null, to: null, uci: null }] };
  }
  return gameFromPgn(t);
}
