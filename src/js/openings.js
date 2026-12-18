// A compact built-in opening book: ECO code, name, and the main line that defines it.
// Positions are matched by board, side to move and castling rights, so transpositions
// are recognised. It is a curated set of common lines, not the full ECO catalogue.
import { START_FEN, parseFen, legalMoves, makeMove, parseSan, toFen, sqName } from './rules.js';

const LINES = [
  // 1.e4 e5
  ['B00', 'King\'s Pawn Game', 'e4'],
  ['C20', 'King\'s Pawn Game', 'e4 e5'],
  ['C21', 'Center Game', 'e4 e5 d4 exd4'],
  ['C21', 'Danish Gambit', 'e4 e5 d4 exd4 c3'],
  ['C23', 'Bishop\'s Opening', 'e4 e5 Bc4'],
  ['C25', 'Vienna Game', 'e4 e5 Nc3'],
  ['C30', 'King\'s Gambit', 'e4 e5 f4'],
  ['C31', 'Falkbeer Countergambit', 'e4 e5 f4 d5'],
  ['C33', 'King\'s Gambit Accepted', 'e4 e5 f4 exf4'],
  ['C40', 'King\'s Knight Opening', 'e4 e5 Nf3'],
  ['C40', 'Latvian Gambit', 'e4 e5 Nf3 f5'],
  ['C41', 'Philidor Defense', 'e4 e5 Nf3 d6'],
  ['C42', 'Petrov\'s Defense', 'e4 e5 Nf3 Nf6'],
  ['C42', 'Petrov\'s Defense: Classical Attack', 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4'],
  ['C43', 'Petrov\'s Defense: Steinitz Attack', 'e4 e5 Nf3 Nf6 d4'],
  ['C44', 'Scotch Game', 'e4 e5 Nf3 Nc6 d4'],
  ['C44', 'Scotch Gambit', 'e4 e5 Nf3 Nc6 d4 exd4 Bc4'],
  ['C45', 'Scotch Game', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4'],
  ['C45', 'Scotch Game: Classical Variation', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5'],
  ['C45', 'Scotch Game: Mieses Variation', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5'],
  ['C46', 'Three Knights Game', 'e4 e5 Nf3 Nc6 Nc3'],
  ['C47', 'Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6'],
  ['C48', 'Four Knights Game: Spanish Variation', 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5'],
  ['C50', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
  ['C51', 'Evans Gambit', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4'],
  ['C53', 'Italian Game: Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5'],
  ['C54', 'Giuoco Piano: Main Line', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6'],
  ['C55', 'Italian Game: Two Knights Defense', 'e4 e5 Nf3 Nc6 Bc4 Nf6'],
  ['C57', 'Two Knights Defense: Fried Liver Attack', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7'],
  ['C60', 'Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5'],
  ['C61', 'Ruy Lopez: Bird Variation', 'e4 e5 Nf3 Nc6 Bb5 Nd4'],
  ['C62', 'Ruy Lopez: Steinitz Defense', 'e4 e5 Nf3 Nc6 Bb5 d6'],
  ['C64', 'Ruy Lopez: Classical Variation', 'e4 e5 Nf3 Nc6 Bb5 Bc5'],
  ['C65', 'Ruy Lopez: Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 Nf6'],
  ['C67', 'Ruy Lopez: Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4'],
  ['C68', 'Ruy Lopez: Exchange Variation', 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6'],
  ['C70', 'Ruy Lopez: Morphy Defense', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4'],
  ['C84', 'Ruy Lopez: Closed', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'],
  ['C89', 'Ruy Lopez: Marshall Attack', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5'],
  // Sicilian
  ['B20', 'Sicilian Defense', 'e4 c5'],
  ['B21', 'Sicilian Defense: Smith-Morra Gambit', 'e4 c5 d4 cxd4 c3'],
  ['B22', 'Sicilian Defense: Alapin Variation', 'e4 c5 c3'],
  ['B23', 'Sicilian Defense: Closed', 'e4 c5 Nc3'],
  ['B27', 'Sicilian Defense', 'e4 c5 Nf3'],
  ['B28', 'Sicilian Defense: O\'Kelly Variation', 'e4 c5 Nf3 a6'],
  ['B29', 'Sicilian Defense: Nimzowitsch Variation', 'e4 c5 Nf3 Nf6'],
  ['B30', 'Sicilian Defense: Old Sicilian', 'e4 c5 Nf3 Nc6'],
  ['B31', 'Sicilian Defense: Rossolimo Variation', 'e4 c5 Nf3 Nc6 Bb5'],
  ['B33', 'Sicilian Defense: Sveshnikov Variation', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5'],
  ['B40', 'Sicilian Defense: French Variation', 'e4 c5 Nf3 e6'],
  ['B41', 'Sicilian Defense: Kan Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6'],
  ['B44', 'Sicilian Defense: Taimanov Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6'],
  ['B50', 'Sicilian Defense', 'e4 c5 Nf3 d6'],
  ['B54', 'Sicilian Defense: Open', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4'],
  ['B56', 'Sicilian Defense: Open', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3'],
  ['B70', 'Sicilian Defense: Dragon Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'],
  ['B80', 'Sicilian Defense: Scheveningen Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6'],
  ['B90', 'Sicilian Defense: Najdorf Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
  // other replies to 1.e4
  ['C00', 'French Defense', 'e4 e6'],
  ['C01', 'French Defense: Exchange Variation', 'e4 e6 d4 d5 exd5'],
  ['C02', 'French Defense: Advance Variation', 'e4 e6 d4 d5 e5'],
  ['C03', 'French Defense: Tarrasch Variation', 'e4 e6 d4 d5 Nd2'],
  ['C10', 'French Defense: Rubinstein Variation', 'e4 e6 d4 d5 Nc3 dxe4'],
  ['C11', 'French Defense: Classical Variation', 'e4 e6 d4 d5 Nc3 Nf6'],
  ['C15', 'French Defense: Winawer Variation', 'e4 e6 d4 d5 Nc3 Bb4'],
  ['B10', 'Caro-Kann Defense', 'e4 c6'],
  ['B11', 'Caro-Kann Defense: Two Knights Attack', 'e4 c6 Nc3 d5 Nf3'],
  ['B12', 'Caro-Kann Defense: Advance Variation', 'e4 c6 d4 d5 e5'],
  ['B13', 'Caro-Kann Defense: Exchange Variation', 'e4 c6 d4 d5 exd5 cxd5'],
  ['B14', 'Caro-Kann Defense: Panov-Botvinnik Attack', 'e4 c6 d4 d5 exd5 cxd5 c4'],
  ['B15', 'Caro-Kann Defense', 'e4 c6 d4 d5 Nc3'],
  ['B15', 'Caro-Kann Defense: Main Line', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4'],
  ['B17', 'Caro-Kann Defense: Karpov Variation', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7'],
  ['B18', 'Caro-Kann Defense: Classical Variation', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5'],
  ['B01', 'Scandinavian Defense', 'e4 d5'],
  ['B01', 'Scandinavian Defense: Main Line', 'e4 d5 exd5 Qxd5 Nc3 Qa5'],
  ['B02', 'Alekhine\'s Defense', 'e4 Nf6'],
  ['B03', 'Alekhine\'s Defense', 'e4 Nf6 e5 Nd5'],
  ['B00', 'Nimzowitsch Defense', 'e4 Nc6'],
  ['B06', 'Modern Defense', 'e4 g6'],
  ['B07', 'Pirc Defense', 'e4 d6 d4 Nf6 Nc3'],
  ['B08', 'Pirc Defense: Classical Variation', 'e4 d6 d4 Nf6 Nc3 g6 Nf3'],
  ['B09', 'Pirc Defense: Austrian Attack', 'e4 d6 d4 Nf6 Nc3 g6 f4'],
  // 1.d4
  ['A40', 'Queen\'s Pawn Game', 'd4'],
  ['A40', 'Englund Gambit', 'd4 e5'],
  ['D00', 'Queen\'s Pawn Game', 'd4 d5'],
  ['D00', 'Queen\'s Pawn Game: London System', 'd4 d5 Bf4'],
  ['D02', 'Queen\'s Pawn Game: London System', 'd4 d5 Nf3 Nf6 Bf4'],
  ['D01', 'Veresov Attack', 'd4 d5 Nc3 Nf6 Bg5'],
  ['D06', 'Queen\'s Gambit', 'd4 d5 c4'],
  ['D07', 'Queen\'s Gambit Declined: Chigorin Defense', 'd4 d5 c4 Nc6'],
  ['D08', 'Albin Countergambit', 'd4 d5 c4 e5'],
  ['D10', 'Slav Defense', 'd4 d5 c4 c6'],
  ['D20', 'Queen\'s Gambit Accepted', 'd4 d5 c4 dxc4'],
  ['D30', 'Queen\'s Gambit Declined', 'd4 d5 c4 e6'],
  ['D31', 'Semi-Slav Defense', 'd4 d5 c4 e6 Nc3 c6'],
  ['D35', 'Queen\'s Gambit Declined: Exchange Variation', 'd4 d5 c4 e6 Nc3 Nf6 cxd5'],
  ['D43', 'Semi-Slav Defense', 'd4 d5 c4 e6 Nc3 Nf6 Nf3 c6'],
  ['A45', 'Indian Game', 'd4 Nf6'],
  ['A45', 'Trompowsky Attack', 'd4 Nf6 Bg5'],
  ['A46', 'Indian Game', 'd4 Nf6 Nf3'],
  ['A51', 'Budapest Gambit', 'd4 Nf6 c4 e5'],
  ['A56', 'Benoni Defense', 'd4 Nf6 c4 c5'],
  ['A60', 'Modern Benoni', 'd4 Nf6 c4 c5 d5 e6'],
  ['E00', 'Catalan Opening', 'd4 Nf6 c4 e6 g3'],
  ['E01', 'Catalan Opening: Closed', 'd4 Nf6 c4 e6 g3 d5 Bg2'],
  ['E11', 'Bogo-Indian Defense', 'd4 Nf6 c4 e6 Nf3 Bb4'],
  ['E12', 'Queen\'s Indian Defense', 'd4 Nf6 c4 e6 Nf3 b6'],
  ['E20', 'Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nc3 Bb4'],
  ['E32', 'Nimzo-Indian Defense: Classical Variation', 'd4 Nf6 c4 e6 Nc3 Bb4 Qc2'],
  ['E40', 'Nimzo-Indian Defense: Rubinstein Variation', 'd4 Nf6 c4 e6 Nc3 Bb4 e3'],
  ['E60', 'King\'s Indian Defense', 'd4 Nf6 c4 g6'],
  ['E70', 'King\'s Indian Defense', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6'],
  ['E80', 'King\'s Indian Defense: Sämisch Variation', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3'],
  ['E91', 'King\'s Indian Defense: Classical Variation', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2'],
  ['D80', 'Grünfeld Defense', 'd4 Nf6 c4 g6 Nc3 d5'],
  ['D85', 'Grünfeld Defense: Exchange Variation', 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4'],
  ['A80', 'Dutch Defense', 'd4 f5'],
  ['A82', 'Dutch Defense: Staunton Gambit', 'd4 f5 e4'],
  ['A87', 'Dutch Defense: Leningrad Variation', 'd4 f5 c4 Nf6 g3 g6'],
  // flank openings
  ['A10', 'English Opening', 'c4'],
  ['A13', 'English Opening: Agincourt Defense', 'c4 e6'],
  ['A15', 'English Opening: Anglo-Indian Defense', 'c4 Nf6'],
  ['A20', 'English Opening: Reversed Sicilian', 'c4 e5'],
  ['A30', 'English Opening: Symmetrical Variation', 'c4 c5'],
  ['A04', 'Réti Opening', 'Nf3'],
  ['A06', 'Réti Opening', 'Nf3 d5'],
  ['A07', 'King\'s Indian Attack', 'Nf3 d5 g3'],
  ['A09', 'Réti Opening: Réti Accepted', 'Nf3 d5 c4 dxc4'],
  ['A02', 'Bird\'s Opening', 'f4'],
  ['A03', 'Bird\'s Opening: Dutch Variation', 'f4 d5'],
  ['A01', 'Nimzo-Larsen Attack', 'b3'],
  ['A00', 'Polish Opening', 'b4'],
  ['A00', 'Grob Opening', 'g4'],
];

const keyOf = (fen) => fen.split(' ').slice(0, 3).join(' ');
const sameLine = (a, b) => a === b;
let book = null;

function build() {
  const names = new Map();    // position key -> { eco, name, ply }
  const children = new Map(); // position key -> Map(san -> { san, uci, name, eco })
  for (const [eco, name, line] of LINES) {
    let s = parseFen(START_FEN);
    const toks = line.split(' ');
    toks.forEach((tok, i) => {
      const k = keyOf(toFen(s));
      const m = parseSan(s, tok, legalMoves(s));
      const bucket = children.get(k) || new Map();
      if (!bucket.has(tok)) bucket.set(tok, { san: tok, uci: sqName(m.from) + sqName(m.to) + (m.promotion || ''), eco, name });
      children.set(k, bucket);
      s = makeMove(s, m);
      if (i === toks.length - 1) {
        const nk = keyOf(toFen(s));
        const prev = names.get(nk);
        // keep the most specific (latest) naming when lines transpose
        if (!prev || sameLine(prev.name, name) || toks.length >= prev.ply) names.set(nk, { eco, name, ply: toks.length });
      }
    });
  }
  return { names, children };
}

function data() { return book || (book = build()); }

export function openingCount() { return LINES.length; }
export function allLines() { return LINES; }

// The opening that names this exact position, or null.
export function openingAt(fen) { return data().names.get(keyOf(fen)) || null; }

// True when the position is part of known theory: named, or an intermediate step of a listed line.
export function inBook(fen) {
  const d = data();
  const k = keyOf(fen);
  return d.names.has(k) || d.children.has(k);
}

// Theory moves available from this position: [{ san, uci, name, eco }].
export function bookMoves(fen) {
  const b = data().children.get(keyOf(fen));
  return b ? [...b.values()] : [];
}
