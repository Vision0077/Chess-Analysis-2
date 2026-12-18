// Original SVG piece set (45x45 viewBox). One <symbol> per piece: wK, bQ, ...

const SHAPES = {
  p: (d) => `
    <circle cx="22.5" cy="13.2" r="5.6"/>
    <path d="M16.6 21.6h11.8l-.7 2.4c3.2 2.6 5.4 6.6 5.4 11.5H11.9c0-4.9 2.2-8.9 5.4-11.5z"/>
    <path d="M13.6 28.6h17.8" stroke="${d}" fill="none" opacity=".35"/>
    <rect x="9.5" y="35.4" width="26" height="4.2" rx="1.8"/>`,

  r: (d) => `
    <path d="M12 9.4h5.2v3.4H20V9.4h5v3.4h2.8V9.4H33v8.8l-3.5 3.4h-14L12 18.2z"/>
    <path d="M15.2 21.6h14.6v10.6H15.2z"/>
    <path d="M17.6 21.8v10" stroke="${d}" fill="none" opacity=".3"/>
    <path d="M13 32.2h19l2 3.4H11z"/>
    <rect x="9.5" y="35.4" width="26" height="4.2" rx="1.8"/>`,

  b: (d) => `
    <circle cx="22.5" cy="7.8" r="2.7"/>
    <path d="M22.5 10.6c-5.4 3.6-8 7.4-8 11.4 0 3 1.8 5.2 4.2 6.4h7.6c2.4-1.2 4.2-3.4 4.2-6.4 0-4-2.6-7.8-8-11.4z"/>
    <path d="M19.6 16.6l5.8 6" stroke="${d}" stroke-width="2" fill="none" stroke-linecap="round"/>
    <path d="M17 28.4h11l1.8 3.6H15.2z"/>
    <path d="M13.8 32h17.4l2.4 3.6H11.4z"/>
    <rect x="9.5" y="35.4" width="26" height="4.2" rx="1.8"/>`,

  n: (d) => `
    <path d="M12 35.6c.1-6.8 2.5-10 6.4-12.8-2.2-.6-3.8-1.8-5.6-3.4l-3.6-1.2c-.6-1.2-.3-2.4.6-3.6l4.6-5.8c.6-2.6 1.6-4.4 3.2-5.6l.6-2 3 2.6c8.6-.4 15.6 5 15.6 15.8v15.4z"/>
    <circle cx="16.8" cy="13.4" r="1.3" fill="${d}" stroke="none"/>
    <path d="M21 11.2c4.4.4 8.6 3.4 10 9.6" stroke="${d}" fill="none" opacity=".45"/>
    <path d="M10.4 18.6l2.8-.2" stroke="${d}" fill="none" opacity=".6"/>
    <rect x="9.5" y="35.4" width="26" height="4.2" rx="1.8"/>`,

  q: (d) => `
    <path d="M13 33.4L9.6 15l3.6 9L16 11.5l3.4 7.5 3.1-9.5 3.1 9.5 3.4-7.5 2.8 12.5 3.6-9L32 33.4z"/>
    <circle cx="9.6" cy="13.4" r="2.2"/><circle cx="16" cy="9.8" r="2.2"/><circle cx="22.5" cy="8" r="2.2"/>
    <circle cx="29" cy="9.8" r="2.2"/><circle cx="35.4" cy="13.4" r="2.2"/>
    <path d="M13.4 29h18.2" stroke="${d}" fill="none" opacity=".35"/>
    <path d="M12.6 33.4h19.8l1.2 2.2H11.4z"/>
    <rect x="9.5" y="35.4" width="26" height="4.2" rx="1.8"/>`,

  k: (d) => `
    <path d="M21.1 3.6h2.8v3.2h3.2v2.8h-3.2v3.2h-2.8V9.6h-3.2V6.8h3.2z"/>
    <path d="M22.5 14.2c-5.8-3.6-14 .4-12.8 8.4.8 5 5 7 6.2 9.6v3.2h13.2v-3.2c1.2-2.6 5.4-4.6 6.2-9.6 1.2-8-7-12-12.8-8.4z"/>
    <path d="M22.5 14.4v17.4" stroke="${d}" fill="none" opacity=".3"/>
    <path d="M15.6 28.4h13.8" stroke="${d}" fill="none" opacity=".35"/>
    <rect x="9.5" y="35.4" width="26" height="4.2" rx="1.8"/>`,
};

const COLORS = {
  w: { fill: '#f7f4ec', stroke: '#2d2a27', detail: '#2d2a27' },
  b: { fill: '#4a474f', stroke: '#131214', detail: '#d4d0dc' },
};

export function spriteSvg() {
  const symbols = [];
  for (const color of ['w', 'b']) {
    const c = COLORS[color];
    for (const type of 'pnbrqk') {
      symbols.push(
        `<symbol id="${color}${type.toUpperCase()}" viewBox="0 0 45 45">` +
        `<g fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">` +
        `${SHAPES[type](c.detail)}</g></symbol>`
      );
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${symbols.join('')}</defs></svg>`;
}

export function installSprite() {
  if (!document.getElementById('wK')) document.body.insertAdjacentHTML('afterbegin', spriteSvg());
}

export const pieceSvg = (color, type, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 45 45" aria-hidden="true"><use href="#${color}${type.toUpperCase()}"/></svg>`;
