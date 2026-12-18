// Move classification for game review. Pure logic, no DOM.
//
// Each move is judged by how much "win chance" the mover gave up compared with
// the engine's best move. Scores are converted to a 0-100 win percentage using
// the same logistic curve Lichess uses. The labels follow chess.com's names,
// but chess.com's own algorithm is not public, so the cut-offs below are
// tuned approximations. Tweak them in T if the labels feel too strict or lax.

export const T = {
  // Win-% points lost versus the best move
  best: 1,         // within this of the engine's best counts as Best
  good: 5,         // up to here: Good
  inaccuracy: 10,  // up to here: Inaccuracy
  mistake: 20,     // up to here: Mistake, beyond it: Blunder

  greatGap: 15,    // Great: best move beats the 2nd-best by this many win-% points

  // Brilliant: a sound piece sacrifice
  sacPieces: 3,            // material given up (pawn=1, minor=3, rook=5, queen=9)
  sacMaxPlies: 8,          // how far down the engine line to follow captures
  brilliantMaxLoss: 2,     // the move must still be (near) best
  brilliantMinAfter: 45,   // and must not leave the mover worse off
  brilliantMaxBefore: 85,  // and the mover must not already be winning big

  // Miss: failing to punish the opponent's previous error
  missPrevLoss: 10,  // opponent's last move lost more than this
  missMinBefore: 60, // and the mover really had an edge to cash in
};

export const CLASS_META = [
  { id: 'brilliant',  label: 'Brilliant',  phrase: 'a brilliant move', symbol: '!!', color: '#1baca6', fg: '#fff' },
  { id: 'great',      label: 'Great',      phrase: 'a great move',     symbol: '!',  color: '#5c8bb0', fg: '#fff' },
  { id: 'best',       label: 'Best',       phrase: 'the best move',    symbol: '★',  color: '#81b64c', fg: '#fff' },
  { id: 'book',       label: 'Book',       phrase: 'a book move',      symbol: 'B',  color: '#a88865', fg: '#fff' },
  { id: 'good',       label: 'Good',       phrase: 'a good move',      symbol: '✓',  color: '#96af8b', fg: '#fff' },
  { id: 'inaccuracy', label: 'Inaccuracy', phrase: 'an inaccuracy',    symbol: '?!', color: '#f7c631', fg: '#222' },
  { id: 'mistake',    label: 'Mistake',    phrase: 'a mistake',        symbol: '?',  color: '#e58f2a', fg: '#fff' },
  { id: 'miss',       label: 'Miss',       phrase: 'a miss',           symbol: '✕',  color: '#e6648b', fg: '#fff' },
  { id: 'blunder',    label: 'Blunder',    phrase: 'a blunder',        symbol: '??', color: '#c93a3a', fg: '#fff' },
];
export const CLASS_BY_ID = Object.fromEntries(CLASS_META.map((m) => [m.id, m]));

// White's winning chances (0-100) from a White-POV score.
export function winPct(s) {
  if (s.type === 'mate') return s.value > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * s.value)) - 1);
}

// Winning chances from the mover's point of view.
export function moverWin(score, mover) {
  const w = winPct(score);
  return mover === 'w' ? w : 100 - w;
}

// Per-move accuracy (0-100), the curve Lichess publishes.
export function moveAccuracy(loss) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
}

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export function material(fen) {
  const out = { w: 0, b: 0 };
  for (const ch of fen.split(' ')[0]) {
    const v = VAL[ch.toLowerCase()];
    if (v) out[ch === ch.toUpperCase() ? 'w' : 'b'] += v;
  }
  return out;
}

const toMove = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

// How much material (in pawns) the mover is down after playing `uci` and the
// engine's follow-up captures have settled. A trade comes out near 0; a real
// sacrifice comes out at 3 or more.
export function sacrificeAmount(Chess, fenBefore, uci, pvAfter) {
  const mover = fenBefore.split(' ')[1];
  const diff = (fen) => {
    const m = material(fen);
    return mover === 'w' ? m.w - m.b : m.b - m.w;
  };
  try {
    const c = new Chess(fenBefore);
    c.move(toMove(uci));
    for (let k = 0; k < Math.min(pvAfter.length, T.sacMaxPlies); k++) {
      const mv = c.move(toMove(pvAfter[k]));
      if (!mv.captured) { c.undo(); break; }
    }
    return diff(fenBefore) - diff(c.fen());
  } catch {
    return 0;
  }
}

export function classify({ loss, isTop, wpBefore, wpAfter, gap, sacrifice, prevOppLoss, isRecapture }) {
  if (
    sacrifice >= T.sacPieces &&
    loss <= T.brilliantMaxLoss &&
    wpAfter >= T.brilliantMinAfter &&
    wpBefore <= T.brilliantMaxBefore
  ) return 'brilliant';
  if (isTop && gap != null && gap >= T.greatGap && !isRecapture) return 'great';
  if (isTop || loss <= T.best) return 'best';
  if (loss <= T.good) return 'good';
  if (loss > T.mistake) return 'blunder';
  if (prevOppLoss > T.missPrevLoss && wpBefore >= T.missMinBefore) return 'miss';
  return loss > T.inaccuracy ? 'mistake' : 'inaccuracy';
}

// positions[i] = { fen, san, from, to, uci }. positions[0] is the start.
// getLines(fen) -> engine lines (best first, White-POV scores, pv as UCI), or undefined.
// sacrificeFn(i, pvAfter) -> material sacrificed by move i.
// Returns an array aligned with positions (index 0 is null).
export function computeReview(positions, getLines, sacrificeFn, isBook) {
  const moves = new Array(positions.length).fill(null);
  let prevLoss = 0;
  for (let i = 1; i < positions.length; i++) {
    const before = positions[i - 1];
    const after = positions[i];
    const mover = before.fen.split(' ')[1];
    const lb = getLines(before.fen);
    const la = getLines(after.fen);
    if (isBook && isBook(i)) {
      moves[i] = {
        cls: 'book', loss: 0, mover, wpBefore: null, wpAfter: null,
        bestUci: lb && lb[0] ? lb[0].pv[0] : null, bestSan: lb && lb[0] && lb[0].san ? lb[0].san[0] : null,
        bestScore: lb && lb[0] ? lb[0].score : null,
      };
      prevLoss = 0;
      continue;
    }
    if (!lb || !lb.length || !la || !la.length) { prevLoss = 0; continue; }

    const wpBefore = moverWin(lb[0].score, mover);
    const wpAfter = moverWin(la[0].score, mover);
    const isTop = after.uci === lb[0].pv[0];
    const loss = isTop ? 0 : Math.max(0, wpBefore - wpAfter);
    const gap = lb[1] ? wpBefore - moverWin(lb[1].score, mover) : null;
    const isRecapture = /x/.test(after.san || '') && /x/.test(before.san || '') && before.to === after.to;
    const sacrifice = sacrificeFn && loss <= T.brilliantMaxLoss ? sacrificeFn(i, la[0].pv || []) : 0;

    const cls = classify({ loss, isTop, wpBefore, wpAfter, gap, sacrifice, prevOppLoss: prevLoss, isRecapture });
    moves[i] = {
      cls, loss, mover, wpBefore, wpAfter,
      bestUci: lb[0].pv[0],
      bestSan: lb[0].san ? lb[0].san[0] : null,
      bestScore: lb[0].score,
    };
    prevLoss = loss;
  }
  return moves;
}

// Counts per class and average accuracy for each side.
export function summarize(moves) {
  const blank = () => ({ counts: Object.fromEntries(CLASS_META.map((m) => [m.id, 0])), acc: 0, n: 0 });
  const side = { w: blank(), b: blank() };
  for (const m of moves) {
    if (!m) continue;
    const s = side[m.mover];
    s.counts[m.cls]++;
    s.acc += moveAccuracy(m.loss);
    s.n++;
  }
  const out = {};
  for (const k of ['w', 'b']) out[k] = { counts: side[k].counts, accuracy: side[k].n ? side[k].acc / side[k].n : null };
  return out;
}
