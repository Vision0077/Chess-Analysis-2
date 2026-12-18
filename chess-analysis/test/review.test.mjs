// Unit tests for the move-classification logic (public/review.js).
import assert from 'node:assert';
import { classify, computeReview, summarize, sacrificeAmount, material, winPct, moverWin, moveAccuracy } from '../src/js/review.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok ', name); };

const base = { loss: 0, isTop: true, wpBefore: 50, wpAfter: 50, gap: 3, sacrifice: 0, prevOppLoss: 0, isRecapture: false };

ok('win percentage curve', () => {
  assert.strictEqual(Math.round(winPct({ type: 'cp', value: 0 })), 50);
  assert.ok(winPct({ type: 'cp', value: 300 }) > 70);
  assert.strictEqual(winPct({ type: 'mate', value: 3 }), 100);
  assert.strictEqual(winPct({ type: 'mate', value: -3 }), 0);
  assert.strictEqual(Math.round(moverWin({ type: 'cp', value: 100 }, 'b')), 41);
  assert.ok(moveAccuracy(0) > 99.9);
  assert.ok(moveAccuracy(30) < 30 && moveAccuracy(30) > 20);
});

ok('best / good / inaccuracy / mistake / blunder by loss', () => {
  const c = (loss) => classify({ ...base, isTop: false, loss });
  assert.strictEqual(c(0.5), 'best');
  assert.strictEqual(c(3), 'good');
  assert.strictEqual(c(8), 'inaccuracy');
  assert.strictEqual(c(15), 'mistake');
  assert.strictEqual(c(35), 'blunder');
});

ok('top engine move is Best, or Great when it is the only good move', () => {
  assert.strictEqual(classify(base), 'best');
  assert.strictEqual(classify({ ...base, gap: 25 }), 'great');
  assert.strictEqual(classify({ ...base, gap: 25, isRecapture: true }), 'best');
  assert.strictEqual(classify({ ...base, gap: null }), 'best');
});

ok('brilliant needs a sound sacrifice and a position that is not already won', () => {
  const sac = { ...base, sacrifice: 3, wpBefore: 55, wpAfter: 60 };
  assert.strictEqual(classify(sac), 'brilliant');
  assert.strictEqual(classify({ ...sac, sacrifice: 1 }), 'best', 'pawn-sized loss is not a sacrifice');
  assert.strictEqual(classify({ ...sac, wpBefore: 95 }), 'best', 'already winning');
  assert.strictEqual(classify({ ...sac, wpAfter: 30 }), 'best', 'sacrifice that leaves you worse');
  assert.strictEqual(classify({ ...sac, isTop: false, loss: 9 }), 'inaccuracy', 'unsound sacrifice');
});

ok('miss: failing to punish the opponent\'s error', () => {
  const m = { ...base, isTop: false, loss: 15, wpBefore: 80, prevOppLoss: 25 };
  assert.strictEqual(classify(m), 'miss');
  assert.strictEqual(classify({ ...m, prevOppLoss: 2 }), 'mistake', 'opponent did not err');
  assert.strictEqual(classify({ ...m, wpBefore: 40 }), 'mistake', 'no advantage to cash in');
  assert.strictEqual(classify({ ...m, loss: 40 }), 'blunder', 'blunders stay blunders');
});

ok('material counting', () => {
  assert.deepStrictEqual(material('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), { w: 39, b: 39 });
});

// Stand-in for chess.js: replays a script of moves.
function stubChess(script) {
  return class {
    constructor(fen) { this.f = fen; this.i = 0; this.stack = []; }
    move() {
      const s = script[this.i++];
      if (!s) throw new Error('illegal');
      this.stack.push(this.f);
      this.f = s.fen;
      return { captured: s.captured };
    }
    undo() { this.f = this.stack.pop(); this.i--; }
    fen() { return this.f; }
  };
}

ok('sacrificeAmount: piece given up and not regained is a sacrifice', () => {
  const before = '4k3/8/8/8/8/8/5PPP/2B1K2Q w - - 0 1'; // white: B(3)+Q(9)+3P = 15, black: 0
  // white plays a quiet move, black captures the bishop, white then plays quietly
  const Chess = stubChess([
    { fen: '4k3/8/8/8/8/8/5PPP/2B1K2Q b - - 0 1', captured: undefined }, // played move
    { fen: '4k3/8/8/8/8/8/5PPP/4K2Q w - - 0 1', captured: 'b' },        // black takes bishop
    { fen: '4k3/8/8/8/8/8/5PPP/4K2Q b - - 0 1', captured: undefined },  // quiet: stop
  ]);
  assert.strictEqual(sacrificeAmount(Chess, before, 'e1d1', ['c8c1', 'h1h2']), 3);
});

ok('sacrificeAmount: an even trade is not a sacrifice', () => {
  const before = '4k3/8/8/3r4/8/8/8/3RK3 w - - 0 1';
  const Chess = stubChess([
    { fen: '4k3/8/8/3R4/8/8/8/4K3 b - - 0 1', captured: 'r' },  // white takes rook
    { fen: '8/8/8/3k4/8/8/8/4K3 w - - 0 1', captured: 'r' },    // black recaptures rook
  ]);
  assert.strictEqual(sacrificeAmount(Chess, before, 'd1d5', ['e8d5']), 0);
});

ok('computeReview ties the pieces together', () => {
  const W = 'w', B = 'b';
  const fen = (turn, id) => `4k3/8/8/8/8/8/8/4K3 ${turn} - - 0 ${id}`;
  const positions = [
    { fen: fen(W, 1) },
    { fen: fen(B, 2), san: 'e4', from: 'e2', to: 'e4', uci: 'e2e4' },   // white plays the best move
    { fen: fen(W, 3), san: 'a6', from: 'a7', to: 'a6', uci: 'a7a6' },   // black blunders
    { fen: fen(B, 4), san: 'Nf3', from: 'g1', to: 'f3', uci: 'g1f3' },  // white plays 2nd best, fails to punish
  ];
  const L = (cp, best, san = best) => [{ score: { type: 'cp', value: cp }, pv: [best], san: [san] }];
  const lines = new Map([
    [positions[0].fen, L(30, 'e2e4', 'e4')],
    [positions[1].fen, L(30, 'e7e5', 'e5')],          // after e4: black to move, +0.30 for white
    [positions[2].fen, [{ score: { type: 'cp', value: 450 }, pv: ['d1h5'], san: ['Qh5'] }, { score: { type: 'cp', value: 100 }, pv: ['g1f3'], san: ['Nf3'] }]],
    [positions[3].fen, L(170, 'a7a5', 'a5')],         // white threw away most of the edge
  ]);
  const review = computeReview(positions, (f) => lines.get(f), () => 0);
  assert.strictEqual(review[1].cls, 'best');
  assert.strictEqual(review[2].cls, 'blunder');
  assert.ok(review[2].loss > 20);
  assert.strictEqual(review[3].cls, 'miss', 'opponent blundered and white did not cash in');
  assert.strictEqual(review[3].bestSan, 'Qh5');
  const s = summarize(review);
  assert.strictEqual(s.w.counts.best, 1);
  assert.strictEqual(s.w.counts.miss, 1);
  assert.strictEqual(s.b.counts.blunder, 1);
  assert.ok(s.w.accuracy > 70 && s.w.accuracy < 90 && s.b.accuracy < 40);
});

console.log(`\n${n} review tests passed`);
