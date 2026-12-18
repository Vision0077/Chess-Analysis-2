// Browser-side UCI client. Runs Stockfish (WASM) in a Web Worker and serializes searches:
// a new request stops the running one and starts when the engine answers "bestmove".

// Parse one UCI "info" line. Returns null for anything that is not a complete, exact PV line.
export function parseInfo(line) {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'info') return null;
  const info = {};
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'string': return null;
      case 'depth': info.depth = Number(t[++i]); break;
      case 'seldepth': info.seldepth = Number(t[++i]); break;
      case 'multipv': info.multipv = Number(t[++i]); break;
      case 'nodes': info.nodes = Number(t[++i]); break;
      case 'nps': info.nps = Number(t[++i]); break;
      case 'time': info.time = Number(t[++i]); break;
      case 'score':
        info.score = { type: t[++i], value: Number(t[++i]) };
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') return null;
        break;
      case 'pv':
        info.pv = t.slice(i + 1);
        i = t.length;
        break;
      default: break;
    }
  }
  if (!info.pv || !info.pv.length || !info.score || !info.depth) return null;
  info.multipv = info.multipv || 1;
  return info;
}

const START_TIMEOUT_MS = 30000;

export class Engine {
  // manifest: { js, name, module? } describing the worker script (see scripts/build.js).
  constructor({ manifestUrl = 'engine/manifest.json', createWorker, hash = 64, onStatus = () => {} } = {}) {
    this.manifestUrl = manifestUrl;
    this.createWorker = createWorker || ((url, opts) => new Worker(url, opts));
    this.hash = hash;
    this.onStatus = onStatus;
    this.name = null;
    this.status = 'idle'; // idle | loading | ready | error
    this.error = null;
    this.worker = null;
    this.ready = null;
    this.state = 'idle'; // idle | running | stopping
    this.current = null;
    this.pending = null;
    this.handshake = null;
  }

  _setStatus(status, error = null) {
    this.status = status;
    this.error = error;
    this.onStatus(status, this);
  }

  start() {
    if (this.ready) return this.ready;
    this._setStatus('loading');
    this.ready = new Promise((resolve, reject) => {
      let timer;
      const fail = (err) => {
        clearTimeout(timer);
        this._teardown(err);
        reject(err);
      };
      this._resolveReady = () => { clearTimeout(timer); resolve(); };

      Promise.resolve()
        .then(() => (typeof WebAssembly === 'object' ? null : Promise.reject(new Error('This browser does not support WebAssembly.'))))
        .then(() => (typeof this.manifestUrl === 'object' ? this.manifestUrl : fetch(this.manifestUrl).then((r) => {
          if (!r.ok) throw new Error(`Engine files not found (${r.status}). Was the build step run?`);
          return r.json();
        })))
        .then((manifest) => {
          this.name = manifest.name || 'Stockfish';
          const base = typeof this.manifestUrl === 'string' ? new URL(this.manifestUrl, globalThis.location?.href || 'http://localhost/') : null;
          const url = base ? new URL(manifest.js, base).href : manifest.js;
          this.worker = this.createWorker(url, manifest.module ? { type: 'module' } : undefined);
          this.worker.onmessage = (ev) => {
            const text = typeof ev.data === 'string' ? ev.data : String(ev.data?.data ?? ev.data);
            for (const line of text.split('\n')) if (line.trim()) this._onLine(line); // a message may carry several UCI lines
          };
          this.worker.onerror = (ev) => fail(new Error(ev?.message || 'The engine worker crashed.'));
          this.handshake = 'uci';
          timer = setTimeout(() => fail(new Error('The engine did not start in time.')), START_TIMEOUT_MS);
          this._send('uci');
        })
        .catch(fail);
    });
    this.ready.catch(() => {});
    return this.ready;
  }

  _teardown(err) {
    const jobs = [this.current, this.pending].filter(Boolean);
    this.current = null;
    this.pending = null;
    this.state = 'idle';
    this.handshake = null;
    this.ready = null;
    if (this.worker) {
      try { this.worker.terminate(); } catch { /* ignore */ }
      this.worker = null;
    }
    this._setStatus('error', err.message);
    for (const job of jobs) if (!job.cancelled && job.onError) job.onError(err);
  }

  _send(cmd) {
    if (this.worker) this.worker.postMessage(cmd);
  }

  _onLine(raw) {
    const line = raw.trim();
    if (this.handshake === 'uci') {
      if (line.startsWith('id name ')) this.name = this.name || line.slice(8);
      if (line === 'uciok') {
        this._send(`setoption name Hash value ${this.hash}`);
        this._send('isready');
        this.handshake = 'ready';
      }
      return;
    }
    if (this.handshake === 'ready') {
      if (line === 'readyok') {
        this.handshake = 'done';
        this._setStatus('ready');
        this._resolveReady();
      }
      return;
    }
    if (line.startsWith('info ')) {
      if (this.state !== 'running' || !this.current) return;
      const info = parseInfo(line);
      if (!info) return;
      const sign = this.current.fen.split(' ')[1] === 'w' ? 1 : -1; // report scores from White's point of view
      this.current.onInfo({ ...info, score: { type: info.score.type, value: info.score.value * sign } });
    } else if (line.startsWith('bestmove')) {
      const job = this.current;
      const wasRunning = this.state === 'running';
      this.current = null;
      this.state = 'idle';
      if (job && wasRunning && !job.cancelled) {
        const [, bestmove, , ponder] = line.split(/\s+/);
        job.onDone({ bestmove, ponder });
      }
      if (this.pending) this._begin();
    }
  }

  _begin() {
    const job = this.pending;
    this.pending = null;
    if (!job) return;
    this.current = job;
    this.state = 'running';
    this._send(`setoption name MultiPV value ${job.multipv}`);
    this._send(`position fen ${job.fen}`);
    this._send(job.depth > 0 ? `go depth ${job.depth}` : 'go infinite');
  }

  // job: { fen, depth (0 = infinite), multipv, onInfo(info), onDone({bestmove}), onError(err), onCancel() }
  async analyze(job) {
    try {
      await this.start();
    } catch (err) {
      if (job.onError) job.onError(err);
      return;
    }
    if (this.pending) {
      this.pending.cancelled = true;
      if (this.pending.onCancel) this.pending.onCancel();
    }
    this.pending = job;
    if (this.state === 'running') {
      this.current.cancelled = true;
      if (this.current.onCancel) this.current.onCancel();
      this.state = 'stopping';
      this._send('stop');
    } else if (this.state === 'idle') {
      this._begin();
    }
  }

  cancel(job) {
    job.cancelled = true;
    if (this.pending === job) this.pending = null;
    else if (this.current === job && this.state === 'running') {
      this.state = 'stopping';
      this._send('stop');
    }
  }

  // Promise wrapper for one search. Resolves with the final lines (best first).
  search(fen, depth, multipv, onProgress) {
    const lines = [];
    let job;
    const promise = new Promise((resolve, reject) => {
      job = {
        fen, depth, multipv,
        onInfo: (info) => {
          lines[info.multipv - 1] = info;
          if (onProgress) onProgress(lines.filter(Boolean));
        },
        onDone: () => resolve(lines.filter(Boolean)),
        onError: reject,
        onCancel: () => reject(new Error('cancelled')),
      };
      this.analyze(job);
    });
    return {
      promise,
      cancel: () => {
        this.cancel(job);
        job.onCancel();
      },
    };
  }
}
