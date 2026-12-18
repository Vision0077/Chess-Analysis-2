// Chessboard UI: squares, pieces, drag and drop, click-to-move, arrows, badges, promotion picker.
import { pieceSvg } from './pieces.js';

const FILES = 'abcdefgh';
const sqName = (i) => FILES[i & 7] + ((i >> 3) + 1);
const sqIndex = (n) => FILES.indexOf(n[0]) + (n.charCodeAt(1) - 49) * 8;
const pieceColor = (p) => (p === p.toUpperCase() ? 'w' : 'b');

export class Board {
  // handlers: { canSelect(square)->bool, targets(square)->string[], isPromotion(from,to)->bool, onMove(from,to,promotion?) }
  constructor(root, handlers) {
    this.root = root;
    this.h = handlers;
    this.flipped = false;
    this.pieces = new Array(64).fill(null);
    this.interactive = true;
    this.selected = null;
    this.targets = new Set();
    this.drag = null;
    this.pieceEls = new Map();

    root.innerHTML =
      '<div class="sq-layer"></div>' +
      '<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg>' +
      '<div class="piece-layer"></div>' +
      '<div class="badge-layer"></div>';
    this.sqLayer = root.querySelector('.sq-layer');
    this.arrowsEl = root.querySelector('.arrows');
    this.pieceLayer = root.querySelector('.piece-layer');
    this.badgeLayer = root.querySelector('.badge-layer');

    this.sqEls = [];
    for (let i = 0; i < 64; i++) {
      const el = document.createElement('div');
      el.className = 'sq';
      el.dataset.sq = sqName(i);
      el.innerHTML = '<span class="coord rank"></span><span class="coord file"></span>';
      this.sqLayer.appendChild(el);
      this.sqEls.push(el);
    }

    root.addEventListener('pointerdown', (e) => this._down(e));
    root.addEventListener('pointermove', (e) => this._move(e));
    root.addEventListener('pointerup', (e) => this._up(e));
    root.addEventListener('pointercancel', () => this._cancelDrag());
  }

  // ---------- geometry ----------

  _rc(sq) {
    const f = sq & 7;
    const r = sq >> 3;
    return { c: this.flipped ? 7 - f : f, r: this.flipped ? r : 7 - r };
  }

  _squareAt(x, y) {
    const rect = this.root.getBoundingClientRect();
    const c = Math.min(7, Math.max(0, Math.floor(((x - rect.left) / rect.width) * 8)));
    const r = Math.min(7, Math.max(0, Math.floor(((y - rect.top) / rect.height) * 8)));
    const f = this.flipped ? 7 - c : c;
    const r8 = this.flipped ? r : 7 - r;
    return r8 * 8 + f;
  }

  // ---------- rendering ----------

  // opts: { pieces[64], flipped, lastMove:{from,to}, checkSquare, arrows[], badge, interactive, animate:{from,to} }
  render(opts) {
    this.pieces = opts.pieces;
    this.flipped = !!opts.flipped;
    this.interactive = opts.interactive !== false;
    this.selected = null;
    this.targets = new Set();
    this._closePromotion();
    this._cancelDrag();

    this.sqEls.forEach((el, i) => {
      const { c, r } = this._rc(i);
      el.style.left = c * 12.5 + '%';
      el.style.top = r * 12.5 + '%';
      el.className = 'sq ' + (((i & 7) + (i >> 3)) % 2 === 1 ? 'light' : 'dark');
      const rank = el.children[0];
      const file = el.children[1];
      rank.textContent = c === 0 ? String((i >> 3) + 1) : '';
      file.textContent = r === 7 ? FILES[i & 7] : '';
    });
    if (opts.lastMove) {
      this.sqEls[sqIndex(opts.lastMove.from)].classList.add('last');
      this.sqEls[sqIndex(opts.lastMove.to)].classList.add('last');
    }
    if (opts.checkSquare) this.sqEls[sqIndex(opts.checkSquare)].classList.add('check');

    this._renderPieces(opts.animate);
    this._renderArrows(opts.arrows || []);
    this._renderBadge(opts.badge);
  }

  _renderPieces(animate) {
    this.pieceLayer.innerHTML = '';
    this.pieceEls.clear();
    const ok = animate && animate.from && animate.to;
    const animTo = ok ? sqIndex(animate.to) : -1;
    const animFrom = ok ? sqIndex(animate.from) : -1;
    this.pieces.forEach((p, i) => {
      if (!p) return;
      const el = document.createElement('div');
      el.className = 'piece';
      el.innerHTML = pieceSvg(pieceColor(p), p.toLowerCase());
      const place = (sq) => {
        const { c, r } = this._rc(sq);
        el.style.setProperty('--c', c);
        el.style.setProperty('--r', r);
      };
      if (i === animTo && animFrom >= 0) {
        el.style.transition = 'none';
        place(animFrom);
        this.pieceLayer.appendChild(el);
        void el.offsetWidth; // commit the starting position
        el.style.transition = '';
        place(i);
      } else {
        place(i);
        this.pieceLayer.appendChild(el);
      }
      this.pieceEls.set(i, el);
    });
  }

  setArrows(arrows) {
    this._renderArrows(arrows);
  }

  _renderArrows(arrows) {
    let html = '';
    for (const a of arrows) {
      const from = this._rc(sqIndex(a.uci.slice(0, 2)));
      const to = this._rc(sqIndex(a.uci.slice(2, 4)));
      const x1 = from.c + 0.5, y1 = from.r + 0.5, x2 = to.c + 0.5, y2 = to.r + 0.5;
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (!len) continue;
      const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      const w = a.width || 0.16;
      const head = 0.4;
      const bx = x2 - ux * head, by = y2 - uy * head;
      const px = -uy * (w * 1.35), py = ux * (w * 1.35);
      html +=
        `<g fill="${a.color}" stroke="${a.color}" opacity="${a.opacity ?? 0.85}">` +
        `<line x1="${x1 + ux * 0.18}" y1="${y1 + uy * 0.18}" x2="${bx}" y2="${by}" stroke-width="${w}" stroke-linecap="round"/>` +
        `<polygon stroke="none" points="${x2 - ux * 0.06},${y2 - uy * 0.06} ${bx + px},${by + py} ${bx - px},${by - py}"/></g>`;
    }
    this.arrowsEl.innerHTML = html;
  }

  _renderBadge(badge) {
    this.badgeLayer.innerHTML = '';
    if (!badge) return;
    const { c, r } = this._rc(sqIndex(badge.square));
    const el = document.createElement('div');
    el.className = 'sq-badge';
    el.style.left = (c + 1) * 12.5 + '%';
    el.style.top = r * 12.5 + '%';
    el.style.background = badge.color;
    el.style.color = badge.fg;
    el.title = badge.label;
    el.textContent = badge.symbol;
    this.badgeLayer.appendChild(el);
  }

  _renderHints() {
    this.sqEls.forEach((el, i) => {
      const name = sqName(i);
      el.classList.toggle('sel', name === this.selected);
      el.classList.toggle('target', this.targets.has(name));
      el.classList.toggle('capture', this.targets.has(name) && !!this.pieces[i]);
      el.classList.remove('hover');
    });
  }

  // ---------- selection and moving ----------

  _select(name) {
    this.selected = name;
    this.targets = new Set(name ? this.h.targets(name) : []);
    this._renderHints();
  }

  _attempt(from, to) {
    if (this.h.isPromotion(from, to)) {
      this._openPromotion(from, to);
      return;
    }
    this.h.onMove(from, to);
  }

  _down(e) {
    if (!this.interactive || e.button !== 0 || this.promo) return;
    const sq = this._squareAt(e.clientX, e.clientY);
    const name = sqName(sq);
    if (this.selected && this.targets.has(name)) {
      const from = this.selected;
      this._select(null);
      this._attempt(from, name);
      return;
    }
    const p = this.pieces[sq];
    if (p && this.h.canSelect(name)) {
      const wasSelected = this.selected === name;
      this._select(name);
      this.drag = { sq, name, wasSelected, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, el: this.pieceEls.get(sq) };
      try { this.root.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    } else {
      this._select(null);
    }
  }

  _move(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.moved = true;
    const rect = this.root.getBoundingClientRect();
    const size = rect.width / 8;
    if (d.el) {
      d.el.classList.add('dragging');
      d.el.style.transition = 'none';
      d.el.style.transform = `translate(${e.clientX - rect.left - size / 2}px, ${e.clientY - rect.top - size / 2}px)`;
    }
    const over = sqName(this._squareAt(e.clientX, e.clientY));
    this.sqEls.forEach((el) => el.classList.toggle('hover', el.dataset.sq === over && this.targets.has(over)));
  }

  _up(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    try { this.root.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (d.el) {
      d.el.classList.remove('dragging');
      d.el.style.transition = '';
      d.el.style.transform = '';
    }
    this.sqEls.forEach((el) => el.classList.remove('hover'));
    if (!d.moved) {
      // a plain click: a second click on the selected piece deselects it
      if (d.wasSelected) this._select(null);
      return;
    }
    const target = sqName(this._squareAt(e.clientX, e.clientY));
    if (this.targets.has(target)) {
      this._select(null);
      this._attempt(d.name, target);
    } else if (target !== d.name) {
      this._select(null);
    }
  }

  _cancelDrag() {
    const d = this.drag;
    this.drag = null;
    if (d && d.el) {
      d.el.classList.remove('dragging');
      d.el.style.transition = '';
      d.el.style.transform = '';
    }
  }

  // ---------- promotion picker ----------

  _openPromotion(from, to) {
    const color = pieceColor(this.pieces[sqIndex(from)]);
    const { c, r } = this._rc(sqIndex(to));
    const down = r === 0;
    const wrap = document.createElement('div');
    wrap.className = 'promo';
    wrap.innerHTML = '<div class="promo-scrim"></div>';
    ['q', 'n', 'r', 'b'].forEach((t, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'promo-piece';
      b.setAttribute('aria-label', { q: 'Queen', n: 'Knight', r: 'Rook', b: 'Bishop' }[t]);
      b.style.left = c * 12.5 + '%';
      b.style.top = (down ? i : 7 - i) * 12.5 + '%';
      b.innerHTML = pieceSvg(color, t);
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._closePromotion();
        this.h.onMove(from, to, t);
      });
      wrap.appendChild(b);
    });
    wrap.querySelector('.promo-scrim').addEventListener('click', () => this._closePromotion());
    this.root.appendChild(wrap);
    this.promo = wrap;
  }

  _closePromotion() {
    if (this.promo) this.promo.remove();
    this.promo = null;
  }
}
