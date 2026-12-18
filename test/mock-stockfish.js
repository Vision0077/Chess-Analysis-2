// A tiny fake Stockfish for browser tests. Runs as a MODULE worker, speaks UCI over postMessage,
// and "analyzes" with a 2-ply material search using the app's own rules library.
import { parseFen, legalMoves, makeMove, inCheck, sqName } from '../js/rules.js';

const VAL = { p: 100, n: 300, b: 300, r: 500, q: 900 };
const uci = (m) => sqName(m.from) + sqName(m.to) + (m.promotion || '');
const say = (line) => self.postMessage(line);

function material(board, color) {
  let s = 0;
  for (const p of board) {
    if (!p) continue;
    const v = VAL[p.toLowerCase()] || 0;
    s += (p === p.toUpperCase()) === (color === 'w') ? v : -v;
  }
  return s;
}

// Score of a move for the side to move, looking one reply ahead.
function scoreMove(state, move) {
  const after = makeMove(state, move);
  const replies = legalMoves(after);
  if (!replies.length) return inCheck(after) ? { type: 'mate', value: 1, reply: null } : { type: 'cp', value: 0, reply: null };
  let worst = Infinity;
  let reply = null;
  for (const r of replies) {
    const s = material(makeMove(after, r).board, state.turn);
    if (s < worst) { worst = s; reply = r; }
  }
  return { type: 'cp', value: worst, reply };
}

let fen = null;
let multipv = 1;
let timer = null;
let searching = false;

function search(maxDepth) {
  const state = parseFen(fen);
  const moves = legalMoves(state);
  if (!moves.length) { say('bestmove (none)'); return; }
  searching = true;
  const scored = moves
    .map((m) => ({ m, s: scoreMove(state, m) }))
    .sort((a, b) => (b.s.type === 'mate') - (a.s.type === 'mate') || b.s.value - a.s.value);
  let d = 1;
  const step = () => {
    for (let i = 0; i < Math.min(multipv, scored.length); i++) {
      const { m, s } = scored[i];
      const score = s.type === 'mate' ? `mate ${s.value}` : `cp ${s.value + (d % 2)}`;
      const pv = [uci(m), s.reply ? uci(s.reply) : null].filter(Boolean).join(' ');
      say(`info depth ${d} seldepth ${d + 1} multipv ${i + 1} score ${score} nodes ${d * 1500} nps 150000 time ${d * 10} pv ${pv}`);
    }
    if (maxDepth && d >= maxDepth) {
      timer = null;
      searching = false;
      say(`bestmove ${uci(scored[0].m)}`);
      return;
    }
    d = Math.min(d + 1, 40);
    timer = setTimeout(step, 8);
  };
  step();
}

self.onmessage = (e) => {
  const line = String(e.data).trim();
  const [cmd, ...rest] = line.split(/\s+/);
  if (cmd === 'uci') { say('id name Mock engine'); say('uciok'); }
  else if (cmd === 'isready') say('readyok');
  else if (cmd === 'setoption') { if (/MultiPV/.test(line)) multipv = Number(rest[rest.length - 1]); }
  else if (cmd === 'position') fen = line.replace(/^position fen /, '');
  else if (cmd === 'go') { const i = rest.indexOf('depth'); search(i >= 0 ? Number(rest[i + 1]) : 0); }
  else if (cmd === 'stop') {
    if (searching) {
      if (timer) clearTimeout(timer);
      timer = null;
      searching = false;
      say('bestmove 0000');
    }
  }
};
