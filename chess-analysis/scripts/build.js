#!/usr/bin/env node
'use strict';
// Assembles the static site into dist/:
//   src/*                      -> dist/
//   node_modules/stockfish/... -> dist/engine/  (WASM engine + manifest.json)
//
// STOCKFISH_BUILD picks the engine flavor:
//   lite-single (default)  small (~2 MB), runs everywhere, no special headers
//   single                 full-strength network (~100 MB download), runs everywhere
//   mock                   tiny fake engine used by the browser tests

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src');
const dist = path.join(root, 'dist');
const flavor = process.env.STOCKFISH_BUILD || 'lite-single';

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name);
    const b = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(a, b);
    else if (entry.name !== 'package.json') fs.copyFileSync(a, b); // src/package.json only marks the modules for Node tests
  }
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const versionKey = (name) => (/stockfish-([\d.]+)/.exec(name) || [, '0'])[1].split('.').map(Number);
const compare = (a, b) => {
  const x = versionKey(path.basename(a));
  const y = versionKey(path.basename(b));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0);
  return 0;
};

function fail(msg) {
  console.error(`\nBuild failed: ${msg}\n`);
  process.exit(1);
}

fs.rmSync(dist, { recursive: true, force: true });
copyDir(src, dist);
const engineDir = path.join(dist, 'engine');
fs.mkdirSync(engineDir, { recursive: true });

if (flavor === 'mock') {
  fs.copyFileSync(path.join(root, 'test', 'mock-stockfish.js'), path.join(engineDir, 'stockfish-mock.js'));
  fs.writeFileSync(path.join(engineDir, 'manifest.json'), JSON.stringify({ js: 'stockfish-mock.js', name: 'Mock engine', module: true }));
  console.log('Built dist/ with the MOCK engine (for tests only).');
  process.exit(0);
}

const patterns = {
  'lite-single': { re: /^stockfish-[\d.]+-lite-single\.js$/, label: 'Lite' },
  single: { re: /^stockfish-[\d.]+-single\.js$/, label: 'Full' },
};
const choice = patterns[flavor];
if (!choice) fail(`Unknown STOCKFISH_BUILD "${flavor}". Use lite-single, single or mock.`);

const pkg = path.join(root, 'node_modules', 'stockfish');
if (!fs.existsSync(pkg)) fail('The "stockfish" package is not installed. Run "npm install" first.');

const jsFile = walk(pkg).filter((p) => choice.re.test(path.basename(p))).sort(compare)[0];
if (!jsFile) fail(`No ${flavor} engine found inside node_modules/stockfish. Found: ${walk(pkg).map((p) => path.basename(p)).filter((n) => /^stockfish.*\.(js|wasm)$/.test(n)).join(', ') || 'nothing'}`);

const base = path.basename(jsFile, '.js');
const wasmFile = path.join(path.dirname(jsFile), base + '.wasm');
if (!fs.existsSync(wasmFile)) fail(`Found ${base}.js but its ${base}.wasm is missing.`);

fs.copyFileSync(jsFile, path.join(engineDir, base + '.js'));
fs.copyFileSync(wasmFile, path.join(engineDir, base + '.wasm'));
const version = versionKey(base).join('.');
fs.writeFileSync(path.join(engineDir, 'manifest.json'), JSON.stringify({ js: base + '.js', name: `Stockfish ${version} ${choice.label}` }));

const mb = (f) => (fs.statSync(f).size / 1048576).toFixed(1);
console.log(`Built dist/ with ${base} (${mb(jsFile)} MB js + ${mb(wasmFile)} MB wasm).`);
