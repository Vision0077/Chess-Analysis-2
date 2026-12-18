# Kibitz: chess analysis in the browser

A chess analysis board powered by Stockfish. Load a PGN or FEN, step through the game, and see the engine's best move, evaluation and top lines. A full game review rates every move as Brilliant, Great, Best, Good, Inaccuracy, Mistake, Miss or Blunder, with accuracy scores and an evaluation graph.

It is a **static site**. Stockfish runs in the visitor's browser as WebAssembly inside a Web Worker, so there is no server to run or pay for, and nothing the visitor loads is uploaded.

## Deploy to Vercel

1. Push this folder to a Git repository (the `.gitignore` already excludes `node_modules` and `dist`).
2. In Vercel choose **Add New → Project** and import the repository.
3. Leave the settings alone. `vercel.json` already sets the install command (`npm install`), build command (`npm run build`) and output directory (`dist`).
4. Deploy.

The build copies the Stockfish engine files out of the `stockfish` npm package into `dist/engine/`, so the engine is served from your own domain.

Or from the command line: `npm i -g vercel && vercel --prod`.

### Engine size and strength

| `STOCKFISH_BUILD` | Download | Notes |
|---|---|---|
| `lite-single` (default) | about 2 MB | Starts fast, works on phones. Still very strong, a bit weaker than the full network |
| `single` | about 100 MB | Full-strength network. Slow first load (then cached by the browser) |

To switch, add an environment variable `STOCKFISH_BUILD=single` in Vercel under Project Settings → Environment Variables and redeploy. Both are single-threaded builds, which run in every modern browser without special headers. (Multi-threaded builds need cross-origin isolation headers and are not used here.)

## Run locally

```
npm install
npm run dev          # builds, then serves http://localhost:3000
```

`npm run dev:mock` serves the app with a tiny fake engine instead of Stockfish, which is what the browser tests use.

## Features

- Drag and drop or click to move, with legal-move hints, animations and a promotion picker
- Best move, evaluation, depth and up to 5 engine lines; click a line to play it
- Evaluation bar, best-move and alternative-move arrows
- Game review with move ratings, accuracy, and a clickable evaluation graph
- Import by file picker, drag a `.pgn` onto the page, or paste anywhere; copy FEN and PGN
- Light and dark themes, four board themes, saved between visits
- Keyboard: arrows to step, Home/End to jump, F to flip, Space to play the best move
- Works on phones, tablets and desktops

## How move ratings work

Each move is compared with the engine's best move, using the engine score converted to winning chances (the curve Lichess uses). The labels follow chess.com's names, but chess.com's own algorithm is not public, so the cut-offs are tuned approximations. They all live in the `T` object at the top of `src/js/review.js`.

| Rating | Rule |
|---|---|
| Brilliant | A sound sacrifice of at least a minor piece that is still near-best, doesn't leave you worse, and isn't played when already winning big |
| Great | The best move when the second-best option was at least 15 win-% points worse (an "only move"). Plain recaptures don't count |
| Best | The engine's top move, or within 1 win-% point of it |
| Good | Loses up to 5 win-% points |
| Inaccuracy | Loses 5 to 10 |
| Mistake | Loses 10 to 20 |
| Miss | The opponent just erred and you had a real edge (60%+), but your move gave up an inaccuracy or mistake worth of it |
| Blunder | Loses more than 20 |

Accuracy averages Lichess's per-move accuracy formula. A higher review depth gives steadier ratings but takes longer.

## Project layout

```
src/                 the site (copied to dist/ by the build)
  index.html
  css/app.css
  js/app.js          controller: state, panels, review, import/export
  js/board.js        board UI: drag and drop, arrows, promotion
  js/engine.js       UCI client for the Stockfish Web Worker
  js/review.js       move rating logic
  js/rules.js        chess rules, FEN, SAN, PGN (no dependencies)
  js/graph.js        evaluation graph
  js/pieces.js       original SVG piece set
scripts/build.js     builds dist/ and copies Stockfish out of node_modules
scripts/dev.js       static server for local preview
test/                unit tests, browser test, mock engine
vercel.json
```

## Tests

```
npm test             rules (including perft), engine client, move ratings
npm run test:e2e     drives the real UI in headless Chrome with the mock engine
```

`test:e2e` expects Playwright and Chrome. It uses the paths `/opt/node22/lib/node_modules/playwright` and `/usr/bin/google-chrome` by default; override them with `PLAYWRIGHT_PATH` and `CHROME_PATH`.

## License

Stockfish is GPLv3, and so is this project as a whole because it ships the engine. The footer links to Stockfish. If you deploy a modified version, keep the source available as the GPL requires.

## Design

The interface was refined with the unslop skill by Damir Sokolovsky (@heydamir), licensed CC BY 4.0: https://github.com/heydamir/unslop

## Opening book

`src/js/openings.js` holds about 130 common opening lines with ECO codes. Positions are matched regardless of move order, so transpositions are named correctly. The review marks theory moves as Book. It is a curated subset, not the full ECO catalogue.
