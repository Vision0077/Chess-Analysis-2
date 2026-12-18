import { Chess, START_FEN, sqName, loadGameText, pgnFromGame } from './rules.js';
import { Engine } from './engine.js';
import { Board } from './board.js';
import { installSprite } from './pieces.js';
import { winPct, CLASS_META, CLASS_BY_ID, computeReview, summarize, sacrificeAmount, material } from './review.js';
import { drawGraph } from './graph.js';
import { openingAt, inBook, bookMoves } from './openings.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const EXAMPLE_PGN = `[Event "Opera game"]
[Site "Paris"]
[Date "1858.??.??"]
[White "Paul Morphy"]
[Black "Duke of Brunswick & Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

// ---------- settings ----------

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('kibitz.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('kibitz.' + key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  },
};

const settings = {
  depth: store.get('depth', 16),
  lines: store.get('lines', 3),
  arrows: store.get('arrows', true),
  reviewDepth: store.get('reviewDepth', 14),
  engineOn: true,
};

// ---------- state ----------

const startPositions = () => [{ fen: START_FEN, san: null, from: null, to: null, uci: null }];
const state = {
  positions: startPositions(),
  headers: {},
  ply: 0,
  flipped: false,
  lines: [],
  fresh: true,       // true until the first live result replaces any placeholder lines
  job: null,
  cache: new Map(),  // "fen|depth|lines" -> finished live analysis
  review: null,      // { depth, moves, summary }
  reviewing: null,   // { cancelled, current, depth }
  tab: 'analysis',
};
let chess = new Chess();
const reviewCache = new Map(); // "fen|depth" -> lines from a review search
const reviewKey = (fen, depth) => `${fen}|${depth}`;
const current = () => state.positions[state.ply];
const reviewMove = (ply) => (state.review && state.review.moves[ply]) || null;

// ---------- formatting helpers ----------

function fmtScore(s) {
  if (s.type === 'mate') return (s.value > 0 ? '+' : '-') + 'M' + Math.abs(s.value);
  const v = s.value / 100;
  return (v > 0 ? '+' : '') + v.toFixed(2);
}

// Short label for the eval bar: no sign (the bar shows who is ahead), one decimal.
function barLabel(s) {
  if (s.type === 'mate') return 'M' + Math.abs(s.value);
  const v = Math.abs(s.value) / 100;
  return v >= 10 ? String(Math.round(v)) : v.toFixed(1);
}

function describe(s) {
  if (s.type === 'mate') return `${s.value > 0 ? 'White' : 'Black'} has a forced mate in ${Math.abs(s.value)}`;
  const a = Math.abs(s.value);
  if (a < 20) return 'The position is equal';
  const side = s.value > 0 ? 'White' : 'Black';
  if (a < 80) return `${side} is slightly better`;
  if (a < 200) return `${side} is better`;
  if (a < 500) return `${side} is clearly better`;
  return `${side} is winning`;
}

const fmtNodes = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n || 0));

function pvToSan(fen, pv, max = 10) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    try {
      out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch { break; }
  }
  return out;
}

function formatPv(fen, sans) {
  const parts = fen.split(' ');
  let white = parts[1] === 'w';
  let num = Number(parts[5]);
  return sans.map((san, i) => {
    let prefix = '';
    if (white) prefix = `<span class="num">${num}.</span> `;
    else if (i === 0) prefix = `<span class="num">${num}…</span> `;
    const html = prefix + (i === 0 ? `<span class="first">${san}</span>` : san);
    if (!white) num++;
    white = !white;
    return html;
  }).join(' ');
}

function badgeHtml(cls) {
  const m = CLASS_BY_ID[cls];
  return `<span class="badge" title="${m.label}" style="background:${m.color};color:${m.fg}">${m.symbol}</span>`;
}

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

function terminalInfo() {
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'Black' : 'White';
    return { text: `Checkmate. ${winner} wins`, label: winner === 'White' ? '1-0' : '0-1', pct: winner === 'White' ? 100 : 0 };
  }
  const why = chess.isStalemate() ? 'Stalemate' : chess.isInsufficientMaterial() ? 'Insufficient material' : 'Fifty-move rule';
  return { text: `${why}. The game is drawn`, label: '½-½', pct: 50 };
}

// ---------- engine ----------

const engine = new Engine({ manifestUrl: 'engine/manifest.json', onStatus: onEngineStatus });

function onEngineStatus(status, eng) {
  const chip = $('engineChip');
  chip.dataset.state = status;
  $('engineText').textContent = status === 'ready' ? eng.name : status === 'error' ? 'Engine unavailable' : 'Loading engine…';
  const banner = $('banner');
  banner.hidden = status !== 'error';
  if (status === 'error') {
    $('bannerText').textContent = eng.error || 'The engine failed to start.';
    $('bannerRetry').hidden = false;
  }
}

$('bannerRetry').onclick = () => {
  $('bannerText').textContent = 'Restarting the engine…';
  engine.start().then(analyze, () => {});
};

// ---------- board ----------

const board = new Board($('board'), {
  canSelect: (sq) => !state.reviewing && !chess.isGameOver() && chess.get(sq)?.color === chess.turn(),
  targets: (sq) => [...new Set(chess.moves({ square: sq, verbose: true }).map((m) => m.to))],
  isPromotion: (from, to) => chess.moves({ square: from, verbose: true }).some((m) => m.to === to && m.promotion),
  onMove: (from, to, promotion) => playMove({ from, to, promotion }),
});

function arrowList() {
  if (!settings.arrows || !settings.engineOn || chess.isGameOver()) return [];
  const lines = state.lines.filter(Boolean).slice(0, 3);
  const out = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    out.push({
      uci: lines[i].pv[0],
      color: i === 0 ? 'var(--arrow-best)' : 'var(--arrow-alt)',
      opacity: i === 0 ? 0.9 : 0.5,
      width: i === 0 ? 0.17 : 0.13,
    });
  }
  return out;
}

function renderBoard(animate = null) {
  const cur = current();
  const rv = reviewMove(state.ply);
  const meta = rv && CLASS_BY_ID[rv.cls];
  board.render({
    pieces: chess.s.board,
    flipped: state.flipped,
    lastMove: cur.from ? { from: cur.from, to: cur.to } : null,
    checkSquare: chess.isCheck() ? sqName(chess.s.board.indexOf(chess.turn() === 'w' ? 'K' : 'k')) : null,
    arrows: arrowList(),
    badge: meta ? { square: cur.to, color: meta.color, fg: meta.fg, symbol: meta.symbol, label: meta.label } : null,
    interactive: !state.reviewing,
    animate,
  });
}

// ---------- panels ----------

function renderMoves() {
  const box = $('moves');
  const ps = state.positions;
  $('movesCount').textContent = ps.length > 1 ? `${ps.length - 1} ${ps.length === 2 ? 'move' : 'moves'}` : '';
  if (ps.length === 1) {
    box.innerHTML = '<div class="mv-empty">No moves yet. Drag a piece to play, or import a game.</div>';
    return;
  }
  const startWhite = ps[0].fen.split(' ')[1] === 'w';
  let num = Number(ps[0].fen.split(' ')[5]) || 1;
  const cell = (p) => {
    const r = reviewMove(p);
    return `<button type="button" class="mv${p === state.ply ? ' cur' : ''}" data-ply="${p}"><span>${ps[p].san}</span>${r ? badgeHtml(r.cls) : ''}</button>`;
  };
  let html = '';
  let i = 1;
  if (!startWhite) {
    html += `<span class="n">${num}.</span><span></span>${cell(1)}`;
    i = 2;
    num++;
  }
  for (; i < ps.length; i += 2) {
    html += `<span class="n">${num++}.</span>${cell(i)}${i + 1 < ps.length ? cell(i + 1) : '<span></span>'}`;
  }
  box.innerHTML = html;
  const cur = box.querySelector('.cur');
  if (cur) {
    if (cur.offsetTop < box.scrollTop) box.scrollTop = Math.max(0, cur.offsetTop - 8);
    else if (cur.offsetTop + cur.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = cur.offsetTop + cur.offsetHeight - box.clientHeight + 8;
  }
}
$('moves').addEventListener('click', (e) => {
  const b = e.target.closest('.mv');
  if (b) setPly(Number(b.dataset.ply));
});

function renderStrips() {
  const h = state.headers;
  const mat = material(current().fen);
  const diff = mat.w - mat.b;
  const last = state.ply === state.positions.length - 1;
  const result = last ? h.Result : null;
  const scoreFor = (color) => {
    if (result === '1/2-1/2') return '½';
    if (result === '1-0') return color === 'w' ? '1' : '0';
    if (result === '0-1') return color === 'b' ? '1' : '0';
    return '';
  };
  const html = (color) => {
    const name = (color === 'w' ? h.White : h.Black) || (color === 'w' ? 'White' : 'Black');
    const elo = color === 'w' ? h.WhiteElo : h.BlackElo;
    const adv = color === 'w' ? diff : -diff;
    return `<div class="avatar ${color}">${esc(name.trim()[0] || '?').toUpperCase()}</div>` +
      `<span class="pname" title="${esc(name)}">${esc(name)}</span>` +
      (elo && elo !== '?' ? `<span class="prating">(${esc(elo)})</span>` : '') +
      `<span class="pmat">${adv > 0 ? '+' + adv : ''}</span>` +
      `<span class="pscore">${scoreFor(color)}</span><span class="turn-dot"></span>`;
  };
  const top = state.flipped ? 'w' : 'b';
  const bottom = state.flipped ? 'b' : 'w';
  const over = chess.isGameOver();
  for (const [id, color] of [['playerTop', top], ['playerBottom', bottom]]) {
    const el = $(id);
    el.innerHTML = html(color);
    el.classList.toggle('active', chess.turn() === color && !over);
  }
}

function renderTransport() {
  const n = state.positions.length - 1;
  $('first').disabled = $('prev').disabled = state.ply === 0;
  $('next').disabled = $('last').disabled = state.ply === n;
}

const startsStandard = () => state.positions[0].fen.split(' ').slice(0, 3).join(' ') === START_FEN.split(' ').slice(0, 3).join(' ');

// The opening named at or before the given ply, plus where the game left theory.
function openingInfo(ply = state.ply) {
  if (!startsStandard()) return null;
  for (let p = ply; p >= 0; p--) {
    const o = openingAt(state.positions[p].fen);
    if (o) return { ...o, atPly: p };
  }
  return null;
}

function renderOpening() {
  const card = $('openingCard');
  if (!startsStandard()) { card.hidden = true; return; }
  const fen = current().fen;
  const info = openingInfo();
  const theory = inBook(fen);
  card.hidden = false;
  if (info) {
    let out = '';
    if (!theory) {
      let p = 1;
      while (p <= state.ply && inBook(state.positions[p].fen)) p++;
      out = `<div class="muted small">Out of book after move ${Math.ceil((p - 1) / 2) || 1}</div>`;
    }
    $('openingName').innerHTML = `<span class="eco">${esc(info.eco)}</span><b>${esc(info.name)}</b>${out}`;
  } else {
    $('openingName').innerHTML = theory ? '<span class="muted">Opening theory</span>' : '<span class="muted">Out of book</span>';
  }
  const moves = theory ? bookMoves(fen) : [];
  $('bookMoves').innerHTML = moves.length
    ? moves.map((m) => `<button type="button" class="book-chip" data-uci="${m.uci}" title="${esc(m.name)}"${state.reviewing ? ' disabled' : ''}><b>${esc(m.san)}</b><span class="muted">${esc(m.name)}</span></button>`).join('')
    : `<div class="muted small">${theory ? 'No further theory moves are stored here.' : 'No theory moves for this position.'}</div>`;
}
$('bookMoves').addEventListener('click', (e) => {
  const b = e.target.closest('.book-chip');
  if (b && !state.reviewing) playUci(b.dataset.uci);
});

function renderFeedback() {
  const r = reviewMove(state.ply);
  const cards = [$('feedbackCard'), $('feedbackCard2')];
  if (!r) { cards.forEach((c) => { c.hidden = true; }); return; }
  const m = CLASS_BY_ID[r.cls];
  const san = current().san;
  const best = r.bestSan || 'the engine move';
  const lost = `about ${Math.round(r.loss)}% of its winning chances`;
  const why = {
    brilliant: 'A sound sacrifice. Material is given up, yet the engine agrees the position holds up.',
    great: 'The strongest move here. Most alternatives were clearly worse.',
    book: (() => { const o = openingInfo(); return o ? `A known theory move in the ${o.name}.` : 'A known theory move.'; })(),
    best: "This is the engine's top choice.",
    good: `A solid move. The engine slightly preferred ${best}.`,
    inaccuracy: `This gives up ${lost}. Better was ${best}.`,
    mistake: `This gives up ${lost}. Better was ${best}.`,
    miss: `The opponent slipped, but this lets the advantage go (${lost}). Better was ${best}.`,
    blunder: `This gives up ${lost}. Better was ${best}.`,
  }[r.cls];
  const html = `<div class="fb-title">${badgeHtml(r.cls)}<b style="color:${m.color}">${esc(san)} is ${m.phrase}</b></div><div class="why">${why}</div>`;
  cards.forEach((c) => { c.hidden = false; });
  $('feedback').innerHTML = html;
  $('feedback2').innerHTML = html;
}

function setEvalBar(pct, label) {
  $('evalFill').style.height = pct + '%';
  const el = $('evalLabel');
  el.textContent = label;
  const inWhite = pct >= 50;
  const whiteAtBottom = !state.flipped;
  const atBottom = inWhite ? whiteAtBottom : !whiteAtBottom;
  el.className = 'eval-label ' + (atBottom ? 'at-bottom' : 'at-top') + ' ' + (inWhite ? 'in-white' : 'in-black');
  $('evalbar').classList.toggle('flipped', state.flipped);
}

function renderAnalysis() {
  const lines = state.lines.filter(Boolean);
  const top = lines[0];
  const fen = chess.fen();
  const over = chess.isGameOver();
  const box = $('lines');
  let heroEval = '–';
  let headline;
  let meta = '';
  let status = '';
  let best = null;

  if (over) {
    const t = terminalInfo();
    heroEval = t.label;
    headline = t.text;
    setEvalBar(t.pct, t.label);
    box.innerHTML = '<div class="empty">The game is over. There are no moves to analyze.</div>';
    status = '';
  } else if (!settings.engineOn) {
    headline = 'Engine paused';
    box.innerHTML = '<div class="empty">Turn the engine on to analyze this position.</div>';
    status = 'Paused';
  } else if (!top) {
    headline = engine.status === 'error' ? 'Engine unavailable' : 'Thinking…';
    box.innerHTML = Array.from({ length: settings.lines }, () => '<div class="skeleton"></div>').join('');
    status = engine.status === 'ready' ? 'Analyzing…' : engine.status === 'error' ? 'Unavailable' : 'Loading engine…';
  } else {
    heroEval = fmtScore(top.score);
    headline = describe(top.score);
    meta = `Depth ${top.depth} · ${fmtNodes(top.nodes)} nodes${top.nps ? ` · ${Math.round(top.nps / 1000)} kn/s` : ''}`;
    best = top.san[0];
    setEvalBar(winPct(top.score), barLabel(top.score));
    box.innerHTML = lines.map((l, i) => {
      const neg = l.score.value < 0;
      return `<button type="button" class="line" data-i="${i}" title="Play ${l.san[0]}"><span class="score${neg ? ' neg' : ''}">${fmtScore(l.score)}</span><span class="pv">${formatPv(fen, l.san)}</span></button>`;
    }).join('');
    status = state.job ? `Analyzing · depth ${top.depth}` : `Depth ${top.depth}`;
  }

  $('heroEval').textContent = heroEval;
  $('heroText').textContent = headline;
  $('heroMeta').textContent = meta;
  $('status').textContent = status;
  $('bestSan').textContent = best || '–';
  $('playBest').disabled = !best || !!state.reviewing;
  board.setArrows(arrowList());
}
$('lines').addEventListener('click', (e) => {
  const row = e.target.closest('.line');
  const l = row && state.lines.filter(Boolean)[Number(row.dataset.i)];
  if (l) playUci(l.pv[0]);
});
$('playBest').onclick = () => {
  const top = state.lines.filter(Boolean)[0];
  if (top && !state.reviewing) playUci(top.pv[0]);
};

function renderAll(animate = null) {
  renderBoard(animate);
  renderMoves();
  renderStrips();
  renderTransport();
  renderOpening();
  renderFeedback();
  renderGameInfo();
  updateReviewIntro();
  renderAnalysis();
  renderGraph();
}

// ---------- navigation and moves ----------

function setPly(i, { analyzeNow = true } = {}) {
  const prev = state.ply;
  state.ply = Math.max(0, Math.min(state.positions.length - 1, i));
  chess = new Chess(current().fen);
  let animate = null;
  if (prev >= 0 && state.ply === prev + 1 && current().from) animate = { from: current().from, to: current().to };
  else if (prev > 0 && state.ply === prev - 1 && state.positions[prev] && state.positions[prev].from) {
    animate = { from: state.positions[prev].to, to: state.positions[prev].from };
  }
  if (analyzeNow) analyze(); // resets the live lines first so the board never shows stale arrows
  renderAll(animate);
}

function playUci(uci) {
  playMove({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

function playMove({ from, to, promotion }) {
  const c = new Chess(chess.fen());
  let mv;
  try { mv = c.move({ from, to, promotion }); } catch { return; }
  const uci = mv.from + mv.to + (mv.promotion || '');
  const next = state.positions[state.ply + 1];
  if (next && next.uci === uci) { setPly(state.ply + 1); return; }
  invalidateReview();
  state.positions = state.positions.slice(0, state.ply + 1);
  state.positions.push({ fen: mv.after, san: mv.san, from: mv.from, to: mv.to, uci });
  delete state.headers.Result;
  setPly(state.positions.length - 1);
}

function setGame({ headers, positions }) {
  invalidateReview();
  state.headers = headers;
  state.positions = positions;
  state.cache.clear();
  state.flipped = false;
  state.ply = -1; // force a clean render without a move animation
  setPly(0);
}

// ---------- live analysis ----------

function cancelJob() {
  if (state.job) {
    engine.cancel(state.job);
    state.job = null;
  }
}

function analyze() {
  cancelJob();
  const fen = chess.fen();
  state.lines = [];
  state.fresh = true;

  if (chess.isGameOver() || !settings.engineOn) return;

  if (state.reviewing) {
    // The engine is busy with the review; show what it has already analyzed.
    const done = reviewCache.get(reviewKey(fen, state.reviewing.depth));
    if (done) state.lines = done;
    return;
  }

  const { depth, lines: multipv } = settings;
  const key = `${fen}|${depth}|${multipv}`;
  const cached = state.cache.get(key);
  if (cached) {
    state.lines = cached;
    return;
  }
  // Show lines from a finished review instantly while the live search warms up.
  if (state.review) {
    const rc = reviewCache.get(reviewKey(fen, state.review.depth));
    if (rc && !rc[0]?.terminal) state.lines = rc;
  }

  const job = {
    fen, depth, multipv,
    onInfo: (info) => {
      if (state.job !== job) return;
      info.san = pvToSan(fen, info.pv);
      if (!info.san.length) return;
      if (state.fresh) { state.lines = []; state.fresh = false; }
      state.lines[info.multipv - 1] = info;
      renderAnalysis();
    },
    onDone: () => {
      if (state.job !== job) return;
      state.job = null;
      state.fresh = false;
      if (depth > 0 && state.lines.length) state.cache.set(key, state.lines.slice());
      renderAnalysis();
    },
    onError: (err) => {
      if (state.job !== job) return;
      state.job = null;
      $('status').textContent = err.message === 'cancelled' ? '' : 'Engine error';
    },
  };
  state.job = job;
  engine.analyze(job);
}

// ---------- game review ----------

function terminalLines(fen) {
  const c = new Chess(fen);
  if (!c.isGameOver()) return null;
  let value = 0;
  if (c.isCheckmate()) value = c.turn() === 'w' ? -100000 : 100000;
  return [{ depth: 0, multipv: 1, score: { type: 'cp', value }, pv: [], san: [], terminal: true }];
}

function buildReview(ps, depth) {
  const getLines = (fen) => reviewCache.get(reviewKey(fen, depth));
  const sacrificeFn = (i, pvAfter) => sacrificeAmount(Chess, ps[i - 1].fen, ps[i].uci, pvAfter);
  // Book moves: a contiguous run from the start while every position is known theory.
  let bookUntil = 0;
  if (startsStandard()) { while (bookUntil + 1 < ps.length && inBook(ps[bookUntil + 1].fen)) bookUntil++; }
  const moves = computeReview(ps, getLines, sacrificeFn, (i) => i <= bookUntil);
  return { depth, moves, summary: summarize(moves) };
}

function showReviewPanel(which) {
  $('reviewIntro').hidden = which !== 'intro';
  $('reviewProgress').hidden = which !== 'progress';
  $('reviewResult').hidden = which !== 'result';
}

function updateReviewIntro() {
  const can = state.positions.length > 1;
  $('reviewBtn').disabled = !can;
  $('reviewHint').textContent = can ? `${state.positions.length - 1} moves will be analyzed. Standard depth takes about a minute for a typical game.` : 'Import a game or play a few moves first.';
}

function invalidateReview() {
  const rv = state.reviewing;
  if (rv) {
    rv.cancelled = true;
    if (rv.current) rv.current.cancel();
    state.reviewing = null;
  }
  state.review = null;
  showReviewPanel('intro');
  updateReviewIntro();
}

async function runReview() {
  const ps = state.positions.slice();
  if (ps.length < 2) return;
  invalidateReview();
  cancelJob();
  const depth = settings.reviewDepth;
  const rv = { cancelled: false, current: null, depth };
  state.reviewing = rv;
  showReviewPanel('progress');
  $('progressBar').style.width = '0%';
  board.interactive = false;
  analyze();
  renderAll();

  try {
    for (let i = 0; i < ps.length; i++) {
      $('reviewCount').textContent = `${i + 1} / ${ps.length}`;
      $('progressBar').style.width = `${(i / ps.length) * 100}%`;
      const key = reviewKey(ps[i].fen, depth);
      if (reviewCache.has(key)) continue;
      const term = terminalLines(ps[i].fen);
      if (term) { reviewCache.set(key, term); continue; }
      rv.current = engine.search(ps[i].fen, depth, 2);
      const found = await rv.current.promise;
      for (const l of found) l.san = pvToSan(ps[i].fen, l.pv);
      reviewCache.set(key, found);
      if (rv.cancelled) return;
      if (ps[i].fen === current().fen) { analyze(); renderAnalysis(); }
    }
  } catch (err) {
    if (rv.cancelled) return;
    state.reviewing = null;
    showReviewPanel('intro');
    updateReviewIntro();
    toast(err.message || 'The review failed.');
    analyze();
    renderAll();
    return;
  }
  if (rv.cancelled) return;
  state.reviewing = null;
  state.review = buildReview(ps, depth);
  showReviewPanel('result');
  renderReviewResult();
  setTab('review');
  analyze();
  renderAll();
  const s = state.review.summary;
  toast(`Review complete. Accuracy: White ${s.w.accuracy?.toFixed(0) ?? '–'}, Black ${s.b.accuracy?.toFixed(0) ?? '–'}`);
}

function renderReviewResult() {
  const r = state.review;
  if (!r) return;
  const fmt = (x) => (x == null ? '–' : x.toFixed(1));
  $('accW').textContent = fmt(r.summary.w.accuracy);
  $('accB').textContent = fmt(r.summary.b.accuracy);
  const cell = (n) => `<span class="c${n ? '' : ' zero'}">${n}</span>`;
  $('summary').innerHTML =
    '<span></span><span></span><span class="c h">White</span><span class="c h">Black</span>' +
    CLASS_META.map((m) => `${badgeHtml(m.id)}<span>${m.label}</span>${cell(r.summary.w.counts[m.id])}${cell(r.summary.b.counts[m.id])}`).join('');
  renderGraph();
}

const NOTABLE = new Set(['brilliant', 'great', 'mistake', 'miss', 'blunder']);
function renderGraph() {
  const r = state.review;
  if (!r || state.tab !== 'review') return;
  const values = state.positions.map((p) => {
    const l = reviewCache.get(reviewKey(p.fen, r.depth));
    return l && l[0] ? winPct(l[0].score) : 50;
  });
  const marks = [];
  r.moves.forEach((m, ply) => { if (m && NOTABLE.has(m.cls)) marks.push({ ply, color: CLASS_BY_ID[m.cls].color }); });
  drawGraph($('graph'), { values, marks, current: state.ply, onSelect: (i) => setPly(i) });
}
new ResizeObserver(() => renderGraph()).observe($('graph'));

$('reviewBtn').onclick = runReview;
$('reReview').onclick = runReview;
$('reviewCancel').onclick = () => { invalidateReview(); analyze(); renderAll(); };

// ---------- tabs and controls ----------

function setTab(name) {
  state.tab = name;
  for (const b of document.querySelectorAll('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const p of document.querySelectorAll('.pane')) p.hidden = p.id !== `pane-${name}`;
  if (name === 'review') renderGraph();
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

function syncControls() {
  document.querySelectorAll('#depthSeg button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.depth) === settings.depth)));
  document.querySelectorAll('#reviewDepthSeg button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.depth) === settings.reviewDepth)));
  document.querySelectorAll('#swatches button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.board === document.documentElement.dataset.board)));
  $('linesCount').textContent = settings.lines;
  $('linesMinus').disabled = settings.lines <= 1;
  $('linesPlus').disabled = settings.lines >= 5;
  $('engineOn').checked = settings.engineOn;
  $('arrowsOn').checked = settings.arrows;
}

$('depthSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  settings.depth = Number(b.dataset.depth);
  store.set('depth', settings.depth);
  syncControls();
  analyze();
  renderAnalysis();
});
$('reviewDepthSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  settings.reviewDepth = Number(b.dataset.depth);
  store.set('reviewDepth', settings.reviewDepth);
  syncControls();
});
const setLines = (n) => {
  settings.lines = Math.max(1, Math.min(5, n));
  store.set('lines', settings.lines);
  syncControls();
  analyze();
  renderAnalysis();
};
$('linesMinus').onclick = () => setLines(settings.lines - 1);
$('linesPlus').onclick = () => setLines(settings.lines + 1);
$('engineOn').onchange = (e) => {
  settings.engineOn = e.target.checked;
  analyze();
  renderAnalysis();
};
$('arrowsOn').onchange = (e) => {
  settings.arrows = e.target.checked;
  store.set('arrows', settings.arrows);
  board.setArrows(arrowList());
};
$('swatches').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  document.documentElement.dataset.board = b.dataset.board;
  store.set('board', b.dataset.board);
  syncControls();
});
$('themeToggle').onclick = () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  store.set('theme', next);
};

$('first').onclick = () => setPly(0);
$('prev').onclick = () => setPly(state.ply - 1);
$('next').onclick = () => setPly(state.ply + 1);
$('last').onclick = () => setPly(state.positions.length - 1);
$('flip').onclick = () => {
  state.flipped = !state.flipped;
  renderBoard();
  renderStrips();
  renderAnalysis();
};

// ---------- game tab, import and export ----------

function renderGameInfo() {
  const h = state.headers;
  const el = $('gameInfo');
  const n = state.positions.length - 1;
  if (!h.White && !h.Black && !h.Event) {
    el.innerHTML = n ? `Custom game · <b>${n}</b> moves` : state.positions[0].fen === START_FEN ? 'New board' : 'Custom position';
    return;
  }
  const bits = [h.Event, h.Date && !h.Date.includes('?') ? h.Date : null, h.Result].filter((x) => x && x !== '?');
  el.innerHTML = `<b>${esc(h.White || '?')}</b> vs <b>${esc(h.Black || '?')}</b><br>${esc(bits.join(' · '))}${bits.length ? ' · ' : ''}${n} moves`;
}

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    toast('Copy failed. Your browser blocked clipboard access.');
  }
}
$('gCopyFen').onclick = () => copy(chess.fen(), 'FEN');
$('gCopyPgn').onclick = () => copy(pgnFromGame({ headers: state.headers, positions: state.positions }), 'PGN');
$('gReset').onclick = () => setGame({ headers: {}, positions: startPositions() });
$('gImport').onclick = () => openImport();

const dlg = $('importDlg');
function openImport() {
  $('importError').textContent = '';
  if (!dlg.open) dlg.showModal();
  $('importText').focus();
}
$('openImport').onclick = openImport;

function loadFromText(text, { fromDialog = false } = {}) {
  try {
    const game = loadGameText(text);
    setGame(game);
    if (fromDialog) { dlg.close(); $('importText').value = ''; }
    const n = game.positions.length - 1;
    toast(n ? `Loaded ${n} moves` : 'Position loaded');
    return true;
  } catch (err) {
    if (fromDialog) $('importError').textContent = err.message;
    else toast(err.message);
    return false;
  }
}
$('importGo').onclick = () => loadFromText($('importText').value, { fromDialog: true });
$('loadExample').onclick = () => loadFromText(EXAMPLE_PGN, { fromDialog: true });

async function readFile(file) {
  if (!file) return;
  if (file.size > 5_000_000) { toast('That file is too large.'); return; }
  loadFromText(await file.text(), { fromDialog: dlg.open });
}
$('fileInput').onchange = (e) => { readFile(e.target.files[0]); e.target.value = ''; };

// drag a file anywhere on the page
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; document.body.classList.add('dragover'); } });
window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragover'); } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragover');
  readFile(e.dataTransfer.files[0]);
});

// paste a PGN or FEN anywhere
document.addEventListener('paste', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return;
  const text = e.clipboardData && e.clipboardData.getData('text');
  if (text && text.trim().length > 8) {
    e.preventDefault();
    loadFromText(text);
  }
});

// ---------- keyboard ----------

document.addEventListener('keydown', (e) => {
  if (dlg.open || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
  if (e.key === 'ArrowLeft') { setPly(state.ply - 1); e.preventDefault(); }
  else if (e.key === 'ArrowRight') { setPly(state.ply + 1); e.preventDefault(); }
  else if (e.key === 'Home') { setPly(0); e.preventDefault(); }
  else if (e.key === 'End') { setPly(state.positions.length - 1); e.preventDefault(); }
  else if (e.key === 'f' || e.key === 'F') $('flip').click();
  else if (e.key === ' ' && document.activeElement === document.body) { $('playBest').click(); e.preventDefault(); }
});

// ---------- boot ----------

installSprite();
syncControls();
updateReviewIntro();
showReviewPanel('intro');
setTab('analysis');
setPly(0);
engine.start().catch(() => {});
window.__kibitz = { state, engine, setPly, loadFromText }; // handy for debugging in the console
