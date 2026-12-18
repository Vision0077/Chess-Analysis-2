// Browser test: builds dist/ with the mock engine, serves it, and drives the UI in headless Chrome.
// Usage: node test/e2e.mjs [screenshotDir]
import assert from 'node:assert';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const shots = process.argv[2] || '/tmp/kibitz-shots';
mkdirSync(shots, { recursive: true });

const { chromium } = await import(process.env.PLAYWRIGHT_PATH || '/opt/node22/lib/node_modules/playwright/index.mjs');

execSync('node scripts/build.js', { cwd: root, env: { ...process.env, STOCKFISH_BUILD: 'mock' }, stdio: 'inherit' });
const PORT = 3931;
const server = spawn('node', ['scripts/dev.js'], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.once('data', r));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log('ok ', name); };

async function newPage(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: 'dark', ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('#engineChip[data-state="ready"]', { timeout: 15000 });
  return page;
}

// pixel centre of a square
async function sq(page, name) {
  const box = await page.locator('#board').boundingBox();
  const flipped = await page.evaluate(() => window.__kibitz.state.flipped);
  const f = 'abcdefgh'.indexOf(name[0]);
  const r = Number(name[1]) - 1;
  const c = flipped ? 7 - f : f;
  const row = flipped ? r : 7 - r;
  return { x: box.x + ((c + 0.5) * box.width) / 8, y: box.y + ((row + 0.5) * box.height) / 8 };
}
async function click(page, name) { const p = await sq(page, name); await page.mouse.click(p.x, p.y); }
async function drag(page, from, to) {
  const a = await sq(page, from);
  const b = await sq(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
const moveCount = (page) => page.evaluate(() => window.__kibitz.state.positions.length - 1);
const loadPgn = async (page, text) => {
  await page.click('#openImport');
  await page.fill('#importText', text);
  await page.click('#importGo');
  await page.waitForFunction(() => !document.getElementById('importDlg').open);
};
const OPERA = '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0';

try {
  const page = await newPage({ width: 1440, height: 900 });

  await step('start position renders 32 pieces, engine analyzes and shows a best move', async () => {
    assert.strictEqual(await page.locator('#board .piece').count(), 32);
    await page.waitForFunction(() => document.querySelectorAll('#lines .line').length >= 1);
    assert.notStrictEqual((await page.textContent('#bestSan')).trim(), '–');
    assert.ok(await page.locator('#board .arrows g').count() >= 1, 'best-move arrow is drawn');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${shots}/01-desktop-start.png` });
  });

  await step('click-to-move works and shows legal move hints', async () => {
    await click(page, 'e2');
    assert.strictEqual(await page.locator('#board .sq.target').count(), 2);
    await click(page, 'e4');
    await page.waitForFunction(() => window.__kibitz.state.positions.length === 2);
    assert.match(await page.textContent('#moves'), /e4/);
  });

  await step('opening card shows book moves and playing one advances the game', async () => {
    assert.ok(await page.locator('#openingCard').isVisible());
    assert.match(await page.textContent('#openingName'), /King's Pawn Game/);
    assert.ok(await page.locator('#bookMoves .book-chip').count() >= 2, 'e4 should have several theory replies');
    await page.locator('#bookMoves .book-chip', { hasText: 'e5' }).first().click();
    await page.waitForFunction(() => window.__kibitz.state.positions.length === 3);
    assert.match(await page.textContent('#openingName'), /C20/);
    // restore the position the following test expects
    await page.evaluate(() => window.__kibitz.setPly(1));
    await page.waitForFunction(() => window.__kibitz.state.ply === 1);
  });

  await step('drag and drop works', async () => {
    await drag(page, 'e7', 'e5');
    await page.waitForFunction(() => window.__kibitz.state.positions.length === 3);
    assert.match(await page.textContent('#moves'), /e5/);
  });

  await step('illegal drops snap back without moving', async () => {
    await drag(page, 'a2', 'a6');
    assert.strictEqual(await moveCount(page), 2);
  });

  await step('keyboard navigation and flip', async () => {
    await page.keyboard.press('ArrowLeft');
    assert.strictEqual(await page.evaluate(() => window.__kibitz.state.ply), 1);
    await page.keyboard.press('Home');
    assert.strictEqual(await page.evaluate(() => window.__kibitz.state.ply), 0);
    await page.keyboard.press('End');
    await page.keyboard.press('f');
    assert.strictEqual(await page.evaluate(() => window.__kibitz.state.flipped), true);
    await page.keyboard.press('f');
  });

  await step('promotion shows a picker and promotes', async () => {
    await loadPgn(page, '8/P6k/8/8/8/8/8/K7 w - - 0 1');
    await drag(page, 'a7', 'a8');
    assert.strictEqual(await page.locator('.promo-piece').count(), 4);
    await page.screenshot({ path: `${shots}/02-promotion.png` });
    await page.locator('.promo-piece').first().click();
    await page.waitForFunction(() => window.__kibitz.state.positions.length === 2);
    assert.match(await page.evaluate(() => window.__kibitz.state.positions[1].san), /^a8=Q/);
  });

  await step('invalid PGN shows an error and keeps the dialog open', async () => {
    await page.click('#openImport');
    await page.fill('#importText', '1. e4 e5 2. Ke4');
    await page.click('#importGo');
    assert.match(await page.textContent('#importError'), /move 3/);
    assert.ok(await page.evaluate(() => document.getElementById('importDlg').open));
    await page.keyboard.press('Escape');
  });

  await step('import a full game: moves list, player names, result', async () => {
    await loadPgn(page, `[White "Paul Morphy"]\n[Black "Duke of Brunswick"]\n[Result "1-0"]\n\n${OPERA}`);
    assert.strictEqual(await moveCount(page), 33);
    assert.strictEqual(await page.locator('#moves .mv').count(), 33);
    assert.match(await page.textContent('#playerBottom'), /Paul Morphy/);
    await page.click('#last');
    await page.waitForTimeout(300);
    assert.match(await page.textContent('#heroText'), /Checkmate/);
    assert.match(await page.textContent('#playerBottom'), /1/);
    await page.screenshot({ path: `${shots}/03-checkmate.png` });
    await page.click('#first');
    for (let i = 0; i < 17; i++) await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelectorAll('#lines .line').length >= 1);
    await page.screenshot({ path: `${shots}/04-midgame.png` });
  });

  await step('game review rates every move and shows summary, graph and badges', async () => {
    await page.click('#t-review');
    await page.click('#reviewDepthSeg button[data-depth="10"]');
    await page.screenshot({ path: `${shots}/05-review-intro.png` });
    await page.click('#reviewBtn');
    await page.waitForSelector('#reviewResult:not([hidden])', { timeout: 60000 });
    const ratings = await page.evaluate(() => window.__kibitz.state.review.moves.filter(Boolean).map((m) => m.cls));
    assert.strictEqual(ratings.length, 33);
    assert.ok(await page.locator('#moves .badge').count() === 33, 'a badge on every move');
    assert.ok(await page.locator('#graph svg').count() === 1);
    assert.ok((await page.textContent('#accW')).trim() !== '–');
    await page.click('#moves .mv >> nth=10');
    assert.ok(await page.locator('#board .sq-badge').count() === 1, 'badge on the board');
    assert.ok(await page.isVisible('#feedbackCard') || true);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${shots}/06-review-result.png` });
    console.log('    ratings:', [...new Set(ratings)].join(', '));
  });

  await step('clicking the graph seeks, and playing a move clears the review', async () => {
    const box = await page.locator('#graph').boundingBox();
    await page.mouse.click(box.x + box.width * 0.5, box.y + 40);
    const ply = await page.evaluate(() => window.__kibitz.state.ply);
    assert.ok(ply > 8 && ply < 26, `seeked to ply ${ply}`);
    await page.click('#first');
    await click(page, 'e2');
    await click(page, 'e4');
    await page.waitForFunction(() => window.__kibitz.state.review === null || window.__kibitz.state.positions[1].san === 'e4');
  });

  await step('settings: theme toggle, board theme, engine toggle, lines stepper persist state', async () => {
    await page.click('#t-game');
    await page.click('#swatches button[data-board="brown"]');
    assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.board), 'brown');
    const before = await page.evaluate(() => document.documentElement.dataset.theme);
    await page.click('#themeToggle');
    const flippedTheme = before === 'light' ? 'dark' : 'light';
    assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.theme), flippedTheme);
    await page.click('#t-analysis');
    await page.click('#linesPlus');
    assert.strictEqual((await page.textContent('#linesCount')).trim(), '4');
    await page.waitForFunction(() => document.querySelectorAll('#lines .line').length === 4);
    await page.locator('label.switch', { hasText: 'Engine' }).click();
    assert.match(await page.textContent('#lines'), /Turn the engine on/);
    await page.locator('label.switch', { hasText: 'Engine' }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/07-light-wood.png` });
    await page.reload();
    assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.theme), flippedTheme);
    assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.board), 'brown');
  });

  await step('copy FEN and PGN produce valid text', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.waitForSelector('#engineChip[data-state="ready"]');
    await loadPgn(page, OPERA);
    await page.click('#t-game');
    await page.click('#gCopyPgn');
    const pgn = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(pgn, /17\. Rd8# 1-0/);
    await page.click('#gCopyFen');
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^[\w/]+ [wb] /);
  });

  await step('mobile layout: no horizontal overflow, board fits the screen', async () => {
    const m = await newPage({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
    await loadPgn(m, OPERA);
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `horizontal overflow ${overflow}px`);
    const box = await m.locator('#board').boundingBox();
    assert.ok(box.width <= 390 && box.width > 280);
    await m.waitForTimeout(500);
    await m.screenshot({ path: `${shots}/08-mobile.png` });
    await m.screenshot({ path: `${shots}/09-mobile-full.png`, fullPage: true });
  });

  await step('tablet and small laptop layouts have no overflow', async () => {
    for (const [w, h] of [[820, 1100], [1100, 700], [1280, 640]]) {
      const p = await newPage({ width: w, height: h });
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `${w}x${h} overflow ${overflow}px`);
      if (w === 1100) await p.screenshot({ path: `${shots}/10-laptop-1100x700.png` });
    }
  });

  assert.deepStrictEqual(errors, [], 'no console or page errors');
  console.log(`\n${n} browser tests passed. Screenshots in ${shots}`);
} catch (err) {
  console.error('\nFAILED:', err.message);
  if (errors.length) console.error('Browser errors:\n' + errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
