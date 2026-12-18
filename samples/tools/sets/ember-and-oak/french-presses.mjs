/**
 * Ember & Oak: three French presses steeping on a café counter, drawn as SVG (the brew guide's hero and the
 * "French presses" shop category). Made by Loomwork for the samples, CC0 like the other generated graphics: no
 * photo, brand or logo is used.
 */

/** One press: glass beaker with coffee and crema, steel frame, lid, plunger and handle. x is the centre. */
function press({ x, base, width, height, fill, plunger, id }) {
  const left = x - width / 2;
  const top = base - height;
  const coffeeTop = base - height * fill;
  const crema = Math.max(10, height * 0.045);
  const lidH = height * 0.07;
  const rodTop = top - lidH - height * plunger;
  const handleX = left + width;
  return `
  <g>
    <ellipse cx="${x}" cy="${base + 8}" rx="${width * 0.7}" ry="${width * 0.09}" fill="url(#shadow)"/>
    <!-- coffee and crema -->
    <rect x="${left + 6}" y="${coffeeTop}" width="${width - 12}" height="${base - coffeeTop - 10}" rx="6" fill="url(#coffee${id})"/>
    <rect x="${left + 6}" y="${coffeeTop}" width="${width - 12}" height="${crema}" fill="#B98552"/>
    <rect x="${left + 6}" y="${coffeeTop + crema}" width="${width - 12}" height="${crema * 0.6}" fill="#7A4A26" opacity="0.8"/>
    ${Array.from({ length: 9 }, (_, i) => `<circle cx="${left + 16 + ((i * 37) % (width - 30))}" cy="${coffeeTop + 3 + (i % 3) * 3}" r="${2 + (i % 3)}" fill="#E3C092" opacity="0.7"/>`).join('')}
    <!-- glass -->
    <rect x="${left}" y="${top}" width="${width}" height="${height}" rx="10" fill="url(#glass)" stroke="#E8E1D6" stroke-opacity="0.55" stroke-width="3"/>
    <rect x="${left + width * 0.12}" y="${top + 14}" width="${width * 0.07}" height="${height - 34}" rx="4" fill="#FFFFFF" opacity="0.28"/>
    <rect x="${left + width * 0.24}" y="${top + 14}" width="${width * 0.025}" height="${height - 34}" rx="2" fill="#FFFFFF" opacity="0.18"/>
    <!-- steel frame: base band, two side straps, top band -->
    <rect x="${left - 8}" y="${base - 26}" width="${width + 16}" height="30" rx="8" fill="url(#steel)"/>
    <rect x="${left - 8}" y="${top + height * 0.08}" width="${width + 16}" height="18" rx="6" fill="url(#steel)"/>
    <rect x="${left - 10}" y="${top + 4}" width="14" height="${height - 8}" rx="5" fill="url(#steelV)"/>
    <rect x="${left + width - 4}" y="${top + 4}" width="14" height="${height - 8}" rx="5" fill="url(#steelV)"/>
    <!-- handle -->
    <path d="M${handleX + 8} ${top + height * 0.16} C ${handleX + width * 0.55} ${top + height * 0.16}, ${handleX + width * 0.55} ${top + height * 0.82}, ${handleX + 8} ${top + height * 0.82}" fill="none" stroke="#1E1714" stroke-width="${width * 0.11}" stroke-linecap="round"/>
    <path d="M${handleX + 12} ${top + height * 0.2} C ${handleX + width * 0.46} ${top + height * 0.22}, ${handleX + width * 0.46} ${top + height * 0.76}, ${handleX + 12} ${top + height * 0.78}" fill="none" stroke="#5A4A40" stroke-opacity="0.6" stroke-width="4" stroke-linecap="round"/>
    <!-- lid with spout -->
    <path d="M${left - 6} ${top + 2} Q ${x} ${top - lidH * 1.6} ${left + width + 6} ${top + 2} Z" fill="url(#steel)"/>
    <path d="M${left - 6} ${top + 2} l -16 6 l 18 4 z" fill="#B9B2A8"/>
    <!-- plunger rod and knob -->
    <rect x="${x - 6}" y="${rodTop}" width="12" height="${top - rodTop}" rx="5" fill="url(#steelV)"/>
    <circle cx="${x}" cy="${rodTop}" r="${width * 0.075}" fill="#1E1714"/>
    <circle cx="${x - width * 0.025}" cy="${rodTop - width * 0.025}" r="${width * 0.02}" fill="#FFFFFF" opacity="0.35"/>
  </g>`;
}

export function frenchPressesSvg({ width = 1600, height = 1200 } = {}) {
  const counter = height * 0.78;
  const presses = [
    { x: 470, base: counter + 34, width: 210, height: 430, fill: 0.78, plunger: 0.26, id: 'a' },
    { x: 860, base: counter + 52, width: 250, height: 520, fill: 0.8, plunger: 0.3, id: 'b' },
    { x: 1250, base: counter + 30, width: 200, height: 400, fill: 0.72, plunger: 0.24, id: 'c' },
  ];
  const bokeh = [
    [160, 210, 70, '#F2B45E', 0.16], [330, 120, 40, '#F7D9A0', 0.18], [620, 180, 90, '#E8963F', 0.12],
    [1010, 120, 55, '#F7D9A0', 0.15], [1180, 240, 100, '#E39B3C', 0.1], [1450, 150, 65, '#F2B45E', 0.16],
    [1520, 380, 45, '#F7D9A0', 0.12], [80, 470, 50, '#E39B3C', 0.1],
  ];
  const coffee = (id, a, b) => `<linearGradient id="coffee${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${a}"/><stop offset="0.5" stop-color="${b}"/><stop offset="1" stop-color="${a}"/></linearGradient>`;
  const grain = Array.from({ length: 22 }, (_, i) => {
    const y = counter + 20 + i * ((height - counter) / 22);
    return `<path d="M0 ${y} C ${width * 0.3} ${y + ((i % 3) - 1) * 6}, ${width * 0.6} ${y - ((i % 4) - 1.5) * 5}, ${width} ${y + ((i % 2) * 4)}" fill="none" stroke="#2A1810" stroke-opacity="${0.08 + (i % 3) * 0.04}" stroke-width="${2 + (i % 3)}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B1D16"/><stop offset="0.7" stop-color="#47301F"/><stop offset="1" stop-color="#5A3B24"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8A5A34"/><stop offset="0.25" stop-color="#6E4427"/><stop offset="1" stop-color="#3E2616"/></linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.16"/><stop offset="0.3" stop-color="#FFFFFF" stop-opacity="0.04"/><stop offset="0.8" stop-color="#FFFFFF" stop-opacity="0.06"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0.2"/></linearGradient>
    <linearGradient id="steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F2EEE8"/><stop offset="0.45" stop-color="#A9A39B"/><stop offset="1" stop-color="#6E6862"/></linearGradient>
    <linearGradient id="steelV" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#77716A"/><stop offset="0.45" stop-color="#EDE8E1"/><stop offset="1" stop-color="#7E7871"/></linearGradient>
    ${coffee('a', '#1C0F08', '#3A2112')}${coffee('b', '#1A0E07', '#36200F')}${coffee('c', '#1E110A', '#402414')}
    <radialGradient id="shadow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#120A05" stop-opacity="0.65"/><stop offset="1" stop-color="#120A05" stop-opacity="0"/></radialGradient>
    <radialGradient id="glow" cx="0.5" cy="0.35" r="0.65"><stop offset="0" stop-color="#F0A85A" stop-opacity="0.32"/><stop offset="1" stop-color="#F0A85A" stop-opacity="0"/></radialGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>
    <linearGradient id="vignette" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.45"/><stop offset="0.2" stop-color="#000" stop-opacity="0"/><stop offset="0.8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#wall)"/>
  <rect width="${width}" height="${height}" fill="url(#glow)"/>
  <g filter="url(#blur)">${bokeh.map(([cx, cy, r, c, o]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}" opacity="${o}"/>`).join('')}</g>
  <!-- shelf line and counter -->
  <rect y="${counter - 6}" width="${width}" height="10" fill="#A06A3C" opacity="0.6"/>
  <rect y="${counter}" width="${width}" height="${height - counter}" fill="url(#wood)"/>
  ${grain}
  ${presses.map(press).join('')}
  <!-- a few beans on the counter -->
  ${[[700, counter + 150, 20], [728, counter + 162, -35], [1060, counter + 140, 60], [1090, counter + 158, 10], [300, counter + 170, -15]]
    .map(([bx, by, a]) => `<g transform="translate(${bx} ${by}) rotate(${a})"><ellipse rx="14" ry="19" fill="#3A2213"/><path d="M0 -16 C 5 -7 -5 0 1 9 S -2 15 0 17" fill="none" stroke="#000" stroke-opacity="0.45" stroke-width="2.5" stroke-linecap="round"/></g>`)
    .join('')}
  <rect width="${width}" height="${height}" fill="url(#vignette)"/>
</svg>`;
}
