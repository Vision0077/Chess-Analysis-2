// Evaluation graph: White's winning chances (0-100) across the game, with markers for key moves.
// values[i] is the value at ply i. marks: [{ ply, color }]. Clicking or dragging seeks.

export function drawGraph(el, { values, marks = [], current = 0, onSelect }) {
  const n = values.length;
  const w = Math.max(160, el.clientWidth || 320);
  const h = 96;
  if (n < 2) {
    el.innerHTML = '';
    return;
  }
  const x = (i) => (i / (n - 1)) * w;
  const y = (v) => h - (Math.max(0, Math.min(100, v)) / 100) * h;
  let area = `M0 ${h}`;
  let line = '';
  values.forEach((v, i) => {
    const p = `${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    area += ` L${p}`;
    line += `${i ? 'L' : 'M'}${p} `;
  });
  area += ` L${w} ${h} Z`;
  const dots = marks
    .map((m) => `<circle cx="${x(m.ply).toFixed(1)}" cy="${y(values[m.ply]).toFixed(1)}" r="3.6" fill="${m.color}" stroke="var(--graph-bg)" stroke-width="1.5"/>`)
    .join('');
  const cx = x(current).toFixed(1);
  el.innerHTML =
    `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Evaluation graph">` +
    `<rect width="${w}" height="${h}" rx="8" fill="var(--graph-bg)"/>` +
    `<path d="${area}" fill="var(--graph-fill)"/>` +
    `<path d="M0 ${h / 2} H${w}" stroke="var(--graph-mid)" stroke-width="1" stroke-dasharray="3 4"/>` +
    `<path d="${line}" fill="none" stroke="var(--graph-line)" stroke-width="1.6" stroke-linejoin="round"/>` +
    dots +
    `<path d="M${cx} 0 V${h}" stroke="var(--accent)" stroke-width="1.6"/>` +
    `<circle cx="${cx}" cy="${y(values[current]).toFixed(1)}" r="4" fill="var(--accent)" stroke="var(--graph-bg)" stroke-width="1.5"/>` +
    '</svg>';

  const seek = (e) => {
    const rect = el.getBoundingClientRect();
    const i = Math.round(((e.clientX - rect.left) / rect.width) * (n - 1));
    onSelect(Math.max(0, Math.min(n - 1, i)));
  };
  el.onpointerdown = (e) => {
    seek(e);
    const move = (ev) => seek(ev);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
}
