// Tests for the browser engine client using an in-process fake Stockfish worker.
import assert from 'node:assert';
import { Engine, parseInfo } from '../src/js/engine.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok ', name); };

class FakeWorker {
  constructor() { this.multipv = 1; this.timer = null; this.log = []; }
  say(line) { setTimeout(() => this.onmessage && this.onmessage({ data: line }), 0); }
  postMessage(cmd) {
    this.log.push(cmd);
    const [c, ...a] = cmd.split(' ');
    if (c === 'uci') { this.say('id name FakeFish 1'); this.say('uciok'); }
    else if (c === 'isready') this.say('readyok');
    else if (c === 'setoption' && cmd.includes('MultiPV')) this.multipv = Number(a[a.length - 1]);
    else if (c === 'go') {
      const di = a.indexOf('depth');
      const max = di >= 0 ? Number(a[di + 1]) : Infinity;
      let d = 1;
      this.timer = setInterval(() => {
        this.say('info string ignored');
        this.say(`info depth ${d} seldepth ${d} multipv 1 score cp 50 lowerbound nodes 1 pv d2d4`);
        for (let i = 1; i <= this.multipv; i++) {
          this.say(`info depth ${d} seldepth ${d + 2} multipv ${i} score cp ${60 - i * 10} nodes ${d * 1000} nps 9000 time ${d * 10} pv e2e4 e7e5`);
        }
        if (d >= max) { clearInterval(this.timer); this.timer = null; this.say('bestmove e2e4 ponder e7e5'); }
        d++;
      }, 5);
    } else if (c === 'stop') {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.say('bestmove e2e4');
    }
  }
  terminate() { if (this.timer) clearInterval(this.timer); }
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const BLACK = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
const make = () => {
  const statuses = [];
  const e = new Engine({
    manifestUrl: { js: 'fake.js', name: 'Fake 1' },
    createWorker: () => (e.fake = new FakeWorker()),
    onStatus: (s) => statuses.push(s),
  });
  e.statuses = statuses;
  return e;
};

await ok('parseInfo keeps exact PV lines and drops noise', () => {
  assert.strictEqual(parseInfo('info string hello'), null);
  assert.strictEqual(parseInfo('info depth 3 currmove e2e4 currmovenumber 1'), null);
  assert.strictEqual(parseInfo('info depth 3 multipv 1 score cp 10 lowerbound pv e2e4'), null);
  const i = parseInfo('info depth 12 seldepth 18 multipv 2 score mate -3 nodes 5 nps 6 time 7 pv e2e4 e7e5');
  assert.deepStrictEqual(i.score, { type: 'mate', value: -3 });
  assert.strictEqual(i.multipv, 2);
  assert.deepStrictEqual(i.pv, ['e2e4', 'e7e5']);
});

await ok('start() performs the UCI handshake and reports status', async () => {
  const e = make();
  await e.start();
  assert.deepStrictEqual(e.statuses, ['loading', 'ready']);
  assert.strictEqual(e.name, 'Fake 1');
  assert.ok(e.fake.log.includes('uci') && e.fake.log.some((c) => c.startsWith('setoption name Hash')));
});

await ok('search streams multipv lines from White\'s point of view', async () => {
  const e = make();
  const seen = [];
  const lines = await e.search(START, 3, 2, (l) => seen.push(l.length)).promise;
  assert.strictEqual(lines.length, 2);
  assert.strictEqual(lines[0].score.value, 50);
  assert.ok(seen.length >= 6, 'bound line and info string were filtered');
  const black = await e.search(BLACK, 1, 1).promise;
  assert.strictEqual(black[0].score.value, -50);
});

await ok('a new request replaces the running one', async () => {
  const e = make();
  const first = e.search(START, 0, 1);
  const firstResult = first.promise.then(() => 'done', (err) => err.message);
  await new Promise((r) => setTimeout(r, 30));
  const second = await e.search(BLACK, 2, 1).promise;
  assert.strictEqual(second.length, 1);
  assert.strictEqual(await firstResult, 'cancelled');
});

await ok('cancel() stops the engine and rejects the promise', async () => {
  const e = make();
  const s = e.search(START, 0, 1);
  const r = s.promise.catch((err) => err.message);
  await new Promise((resolve) => setTimeout(resolve, 20));
  s.cancel();
  assert.strictEqual(await r, 'cancelled');
  assert.ok(e.fake.log.includes('stop'));
  const again = await e.search(START, 1, 1).promise; // engine is usable afterwards
  assert.strictEqual(again.length, 1);
});

await ok('worker crash surfaces as an error', async () => {
  const e = new Engine({ manifestUrl: { js: 'x.js' }, createWorker: () => ({ postMessage() { setTimeout(() => this.onerror({ message: 'boom' }), 0); }, terminate() {} }) });
  await assert.rejects(e.start(), /boom/);
  assert.strictEqual(e.status, 'error');
  const err = await e.search(START, 1, 1).promise.catch((x) => x.message);
  assert.match(err, /boom|worker/i);
});

await ok('several UCI lines in one message are handled', async () => {
  const e = new Engine({
    manifestUrl: { js: 'x.js', name: 'Batch' },
    createWorker: () => ({
      postMessage(cmd) {
        if (cmd === 'uci') setTimeout(() => this.onmessage({ data: 'id name Batch\nuciok\n' }), 0);
        if (cmd === 'isready') setTimeout(() => this.onmessage({ data: 'readyok' }), 0);
      },
      terminate() {},
    }),
  });
  await e.start();
  assert.strictEqual(e.status, 'ready');
});

console.log(`\n${n} engine tests passed`);
