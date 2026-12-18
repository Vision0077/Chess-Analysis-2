import test from 'node:test';
import assert from 'node:assert/strict';
import { allLines, openingAt, bookMoves, inBook } from '../src/js/openings.js';
import { Chess, START_FEN } from '../src/js/rules.js';
import { computeReview } from '../src/js/review.js';

const play = (san) => { const c = new Chess(); san.split(' ').forEach((m) => c.move(m)); return c.fen(); };

test('every stored line is legal and the table is not empty', () => {
  assert.ok(allLines().length > 100);
  openingAt(START_FEN); // forces the build, which throws on any illegal line
});
test('names the Najdorf and the Sicilian', () => {
  assert.match(openingAt(play('e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6')).name, /Najdorf/);
  assert.equal(openingAt(play('e4 c5')).name, 'Sicilian Defense');
});
test('recognises transpositions', () => {
  assert.equal(openingAt(play('Nf3 d5 d4 Nf6 Bf4')).eco, 'D02');
  assert.equal(openingAt(play('d4 Nf6 Nf3 d5 Bf4')).eco, 'D02');
});
test('book moves and out-of-book detection', () => {
  const moves = bookMoves(START_FEN).map((m) => m.san);
  for (const m of ['e4', 'd4', 'c4', 'Nf3']) assert.ok(moves.includes(m));
  assert.ok(bookMoves(START_FEN).every((m) => /^[a-h][1-8][a-h][1-8]/.test(m.uci)));
  assert.equal(inBook(play('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7')), true);
  assert.equal(inBook(play('a3 a6 h3 h6')), false);
});
test('review marks theory moves as book without needing engine lines', () => {
  const fens = ['e4', 'e5'].reduce((a, m) => { const c = new Chess(a[a.length - 1].fen); const mv = c.move(m); a.push({ fen: c.fen(), san: m, uci: mv.from + mv.to }); return a; }, [{ fen: START_FEN }]);
  const r = computeReview(fens, () => undefined, null, (i) => i <= 2);
  assert.equal(r[1].cls, 'book');
  assert.equal(r[2].cls, 'book');
});
