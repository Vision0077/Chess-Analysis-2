// Tests for src/js/rules.js, including perft against the standard reference positions.
import assert from 'node:assert';
import { Chess, parseFen, toFen, legalMoves, makeMove, loadGameText, pgnFromGame, START_FEN } from '../src/js/rules.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok ', name); };

function perft(s, depth) {
  if (depth === 0) return 1;
  const moves = legalMoves(s);
  if (depth === 1) return moves.length;
  let total = 0;
  for (const m of moves) total += perft(makeMove(s, m), depth - 1);
  return total;
}

const PERFT = [
  ['start position', START_FEN, [20, 400, 8902, 197281]],
  ['kiwipete (castling, pins, ep)', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['endgame with en passant checks', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['promotions and castling rights', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['promotion captures', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];
for (const [name, fen, counts] of PERFT) {
  ok(`perft: ${name}`, () => {
    const s = parseFen(fen);
    counts.forEach((expected, i) => assert.strictEqual(perft(s, i + 1), expected, `depth ${i + 1}`));
  });
}

ok('FEN round trip', () => {
  const f = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  assert.strictEqual(toFen(parseFen(f)), f);
});

ok('invalid FEN is rejected', () => {
  assert.throws(() => new Chess('nonsense'));
  assert.throws(() => new Chess('8/8/8/8/8/8/8/8 w - - 0 1'), /king/);
  assert.throws(() => new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN w KQkq - 0 1'));
  assert.throws(() => new Chess('4k3/8/8/8/8/8/4q3/4K3 b - - 0 1'), /check/);
});

ok('SAN: disambiguation, captures, promotion, check and mate', () => {
  const c = new Chess('3k4/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  assert.strictEqual(c.move('O-O-O').san, 'O-O-O+');
  const d = new Chess('1k6/8/8/8/8/8/8/R3K3 w - - 0 1');
  assert.strictEqual(d.move({ from: 'a1', to: 'a8' }).san, 'Ra8+');
  const e = new Chess('2k5/8/8/8/8/8/8/R3R1K1 w - - 0 1');
  assert.strictEqual(e.move('Re8').san, 'Re8+'); // only the e1 rook can reach e8, so no disambiguation
  const mate = new Chess('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1');
  assert.strictEqual(mate.move('Ra8').san, 'Ra8#');
  const f = new Chess('3k4/8/8/8/8/8/8/R3R1K1 w - - 0 1');
  assert.strictEqual(f.move('Rad1').san, 'Rad1+');
  const g = new Chess('1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  assert.strictEqual(g.move({ from: 'a7', to: 'b8', promotion: 'n' }).san, 'axb8=N');
});

ok('en passant and castling are played correctly', () => {
  const c = new Chess('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3');
  const m = c.move('dxe3');
  assert.strictEqual(m.flags, 'e');
  assert.strictEqual(c.get('e4'), null, 'captured pawn removed');
  const k = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  k.move('O-O');
  assert.deepStrictEqual(k.get('f1'), { type: 'r', color: 'w' });
  assert.strictEqual(k.get('h1'), null);
  assert.strictEqual(k.fen().split(' ')[2], 'kq');
});

ok('game end detection', () => {
  const fool = new Chess();
  for (const m of ['f3', 'e5', 'g4', 'Qh4#']) fool.move(m);
  assert.ok(fool.isCheckmate() && fool.isGameOver() && !fool.isDraw());
  assert.ok(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').isStalemate());
  assert.ok(new Chess('8/8/4k3/8/8/3K4/8/8 w - - 0 1').isInsufficientMaterial());
  assert.ok(!new Chess().isGameOver());
});

ok('illegal moves throw', () => {
  const c = new Chess();
  assert.throws(() => c.move('e5'));
  assert.throws(() => c.move({ from: 'e2', to: 'e5' }));
  assert.throws(() => c.move('Nf6'));
});

ok('undo restores the position', () => {
  const c = new Chess();
  c.move('e4');
  c.undo();
  assert.strictEqual(c.fen(), START_FEN);
});

ok('PGN: headers, comments, variations, NAGs, results', () => {
  const pgn = `[Event "Test"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 {best by test} e5 (1... c5 2. Nf3) 2. Nf3 $1 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0`;
  const g = loadGameText(pgn);
  assert.strictEqual(g.headers.White, 'Alice');
  assert.strictEqual(g.positions.length, 11);
  assert.strictEqual(g.positions[1].san, 'e4');
  assert.strictEqual(g.positions[1].uci, 'e2e4');
  assert.strictEqual(g.positions[9].san, 'O-O');
  assert.strictEqual(g.positions[9].uci, 'e1g1');
});

ok('PGN: move numbers glued to moves, bad move reports its position', () => {
  assert.strictEqual(loadGameText('1.e4 e5 2.Nf3').positions.length, 4);
  assert.throws(() => loadGameText('1. e4 e5 2. Ke4'), /move 3/);
});

ok('PGN export reads back identically', () => {
  const g = loadGameText('1. d4 d5 2. c4 e6 3. Nc3 Nf6 *');
  const again = loadGameText(pgnFromGame({ headers: { White: 'A', Black: 'B' }, positions: g.positions }));
  assert.deepStrictEqual(again.positions.map((p) => p.fen), g.positions.map((p) => p.fen));
  assert.strictEqual(again.headers.White, 'A');
});

ok('FEN game with Black to move exports with a continuation marker', () => {
  const g = loadGameText('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
  assert.strictEqual(g.positions.length, 1);
  const c = new Chess(g.positions[0].fen);
  c.move('c5');
  const pgn = pgnFromGame({ positions: [g.positions[0], { fen: c.fen(), san: 'c5' }] });
  assert.match(pgn, /1\.\.\. c5/);
  assert.match(pgn, /\[FEN /);
});

ok('result at the end of the movetext is kept, and move numbers stay with their move when wrapping', () => {
  const g = loadGameText('1. e4 e5 2. Nf3 Nc6 1-0');
  assert.strictEqual(g.headers.Result, '1-0');
  assert.match(pgnFromGame(g), /2\. Nf3 Nc6 1-0/);
});

console.log(`\n${n} rules tests passed`);
