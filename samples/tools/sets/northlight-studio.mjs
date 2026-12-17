/**
 * Northlight Studio: portfolio deliverables for the studio's fictional clients,
 * drawn as SVG and rendered to PNG. Called by generate-graphics.mjs.
 *
 * Every client, logo and product here is made up for the Loomwork samples.
 */
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";

const CLIENTS = {
  fenwick: {
    name: 'Fenwick Mutual', domain: 'fenwickmutual.example', font: SERIF,
    colors: { primary: '#0F4C3A', accent: '#C9A227', light: '#F4EFE3', ink: '#14231D', extra: '#7FA38F' },
    swatchNames: ['Ledger Green', 'Brass', 'Paper', 'Ink', 'Sage'],
    mark: (c) => `<path d="M10 92V44a40 40 0 0 1 80 0v48z" fill="${c.primary}"/><path d="M36 92V50a14 14 0 0 1 28 0v42z" fill="${c.light}"/><rect x="44" y="12" width="12" height="14" rx="2" fill="${c.accent}"/>`,
  },
  saltmarsh: {
    name: 'Saltmarsh Museum', domain: 'saltmarsh.example', font: SANS,
    colors: { primary: '#2E3A46', accent: '#F2C14E', light: '#EDE6D6', ink: '#1C242C', extra: '#8FB996' },
    swatchNames: ['Slate', 'Signal', 'Sand', 'Night', 'Marsh'],
    mark: (c) => `<rect x="4" y="4" width="92" height="92" rx="6" fill="${c.primary}"/><path d="M18 40c10-8 22-8 32 0s22 8 32 0M18 58c10-8 22-8 32 0s22 8 32 0M18 76c10-8 22-8 32 0s22 8 32 0" fill="none" stroke="${c.light}" stroke-width="6" stroke-linecap="round"/><circle cx="74" cy="22" r="7" fill="${c.accent}"/>`,
  },
  kestrel: {
    name: 'Kestrel Outfitters', domain: 'kestrel.example', font: SANS,
    colors: { primary: '#C4512C', accent: '#1F3B2D', light: '#E9E4DA', ink: '#1A1A17', extra: '#D9A441' },
    swatchNames: ['Rust', 'Pine', 'Stone', 'Basalt', 'Larch'],
    mark: (c) => `<path d="M6 82L40 22l16 28 10-14 28 46z" fill="${c.primary}"/><path d="M28 60l22-10 22 10-22-4z" fill="${c.light}"/>`,
  },
  commonacre: {
    name: 'Common Acre Co-op', domain: 'commonacre.example', font: SANS,
    colors: { primary: '#3D7A3A', accent: '#D9482B', light: '#F3E7CF', ink: '#2B2B2B', extra: '#E8B04A' },
    swatchNames: ['Field', 'Tomato', 'Kraft', 'Soil', 'Grain'],
    mark: (c) => `<circle cx="50" cy="50" r="46" fill="${c.primary}"/><circle cx="50" cy="42" r="14" fill="${c.extra}"/><path d="M14 66h72M20 76h60M30 86h40" stroke="${c.light}" stroke-width="5" stroke-linecap="round"/>`,
  },
  brightwater: {
    name: 'Brightwater Literacy Project', short: 'Brightwater', domain: 'brightwater.example', font: SANS,
    colors: { primary: '#1E5AA8', accent: '#FFC94A', light: '#F2F6FC', ink: '#0E1E33', extra: '#7DB3E8' },
    swatchNames: ['Harbor Blue', 'Lamp', 'Page', 'Deep Water', 'Sky'],
    mark: (c) => `<path d="M50 44l-36-10v46l36 10 36-10V34z" fill="${c.primary}"/><path d="M50 44v46" stroke="${c.light}" stroke-width="3"/><path d="M50 30V8M34 32l-8-16M66 32l8-16" stroke="${c.accent}" stroke-width="6" stroke-linecap="round"/>`,
  },
  ostra: {
    name: 'Ostra Clayworks', domain: 'ostra.example', font: SERIF,
    colors: { primary: '#B5643C', accent: '#2C2A28', light: '#EFEAE2', ink: '#2C2A28', extra: '#A8B3A0' },
    swatchNames: ['Terracotta', 'Charcoal', 'Ash', 'Kiln', 'Celadon'],
    mark: (c) => `<circle cx="50" cy="50" r="44" fill="none" stroke="${c.primary}" stroke-width="8"/><circle cx="56" cy="46" r="24" fill="${c.primary}"/>`,
  },
  transit: {
    name: 'Alder Bay Transit', domain: 'abtransit.example', font: SANS,
    colors: { primary: '#0B2545', accent: '#E63946', light: '#F1F4F8', ink: '#0B2545', extra: '#2A9D8F' },
    swatchNames: ['Night Line', 'Red Line', 'Platform', 'Navy', 'Green Line'],
    mark: (c) => `<circle cx="50" cy="50" r="46" fill="${c.primary}"/><path d="M30 74l20-48 20 48M38 58h24" fill="none" stroke="${c.light}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="76" cy="26" r="8" fill="${c.accent}"/>`,
  },
  quarrylane: {
    name: 'Quarrylane Analytics', short: 'Quarrylane', domain: 'quarrylane.example', font: SANS,
    colors: { primary: '#3A36DB', accent: '#2EC4B6', light: '#F4F5FA', ink: '#1F2433', extra: '#FFB547' },
    swatchNames: ['Indigo 600', 'Mint 400', 'Grey 50', 'Grey 900', 'Amber 400'],
    mark: (c) => `<rect x="8" y="14" width="84" height="16" rx="4" fill="${c.primary}"/><rect x="20" y="42" width="72" height="16" rx="4" fill="${c.accent}"/><rect x="8" y="70" width="56" height="16" rx="4" fill="${c.primary}" opacity="0.55"/>`,
  },
};

export default async function northlight({ png, helpers }) {
  const { esc } = helpers;
  const T = (x, y, s, { size = 24, weight = 400, fill = '#111', font = SANS, anchor = 'start', ls = 0, opacity = 1 } = {}) =>
    `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" letter-spacing="${ls}" opacity="${opacity}">${esc(s)}</text>`;
  const R = (x, y, w, h, fill, rx = 0, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
  const svg = (w, h, body, bg = '#FFFFFF') =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${R(0, 0, w, h, bg)}${body}</svg>`;
  const mark = (c, x, y, size) => `<g transform="translate(${x} ${y}) scale(${size / 100})">${c.mark(c.colors)}</g>`;
  const lockup = (c, x, y, size, color) =>
    `${mark(c, x, y, size)}${T(x + size * 1.2, y + size * 0.7, c.short ?? c.name, { size: size * 0.52, weight: 700, fill: color ?? c.colors.ink, font: c.font, ls: -0.5 })}`;
  /** Placeholder text lines. */
  const lines = (x, y, widths, { gap = 18, h = 8, fill = '#000', opacity = 0.15 } = {}) =>
    widths.map((w, i) => R(x, y + i * gap, w, h, fill, h / 2, `opacity="${opacity}"`)).join('');
  const browser = (x, y, w, h, url, inner) => `
    <g transform="translate(${x} ${y})">
      ${R(0, 0, w, h, '#FFFFFF', 14, 'stroke="#D5D2CB" stroke-width="2"')}
      ${R(0, 0, w, 44, '#ECE9E3', 14)}${R(0, 30, w, 14, '#ECE9E3')}
      <circle cx="24" cy="22" r="6" fill="#E26D5C"/><circle cx="44" cy="22" r="6" fill="#E5B649"/><circle cx="64" cy="22" r="6" fill="#7DB46C"/>
      ${R(110, 11, w - 220, 22, '#FFFFFF', 11)}${T(w / 2, 27, url, { size: 13, fill: '#6B6B6B', anchor: 'middle' })}
      <g transform="translate(0 44)">${inner}</g>
    </g>`;
  const phone = (x, y, inner, { w = 300, h = 620, frame = '#1B1B1D' } = {}) => `
    <g transform="translate(${x} ${y})">
      ${R(0, 0, w, h, frame, 44)}
      <clipPath id="ph${x}${y}"><rect x="12" y="12" width="${w - 24}" height="${h - 24}" rx="34"/></clipPath>
      <g clip-path="url(#ph${x}${y})"><g transform="translate(12 12)">${inner}</g></g>
      ${R(w / 2 - 44, 20, 88, 22, frame, 11)}
    </g>`;
  const frameBoard = (c, title, body, bg = '#F6F3EC') =>
    svg(1600, 1000, `${body}${T(60, 960, `${c.name}: ${title}`, { size: 18, fill: '#111827', opacity: 0.55 })}${T(1540, 960, 'Northlight Studio', { size: 18, fill: '#111827', opacity: 0.55, anchor: 'end' })}`, bg);

  // --- Client logos (used together in a "clients" strip) -------------------------
  const logoFiles = {
    fenwick: 'client-logo-fenwick.png', saltmarsh: 'client-logo-saltmarsh.png', kestrel: 'client-logo-kestrel.png',
    commonacre: 'client-logo-common-acre.png', brightwater: 'client-logo-brightwater.png', ostra: 'client-logo-ostra.png',
    transit: 'client-logo-alder-bay-transit.png', quarrylane: 'client-logo-quarrylane.png',
  };
  for (const [key, file] of Object.entries(logoFiles)) {
    const c = CLIENTS[key];
    const word = c.short ?? c.name;
    const size = 92;
    const textW = word.length * size * 0.3;
    const x0 = Math.round((640 - (size * 1.2 + textW)) / 2);
    await png(svg(640, 240, lockup(c, x0, 74, size)), file, `${c.name} logo (fictional client)`, 'illustration');
  }

  // --- Identity boards: logo, palette, type, a small application -----------------
  const identityBoard = (c, application) => {
    const { primary, accent, light, ink, extra } = c.colors;
    const sw = [primary, accent, light, ink, extra];
    return frameBoard(c, 'identity system', `
      ${R(60, 60, 900, 520, light, 20)}
      ${(() => { const len = (c.short ?? c.name).length; const size = Math.min(150, Math.floor(780 / (1.2 + 0.29 * len))); const w = size * (1.2 + 0.29 * len); return lockup(c, Math.round(510 - w / 2), Math.round(320 - size / 2), size); })()}
      ${R(990, 60, 550, 520, '#FFFFFF', 20)}
      ${mark(c, 1165, 150, 200)}
      ${T(1265, 450, 'Primary mark', { size: 22, fill: ink, anchor: 'middle', opacity: 0.6 })}
      ${R(1105, 480, 80, 60, primary, 30)}${R(1195, 480, 80, 60, ink, 30)}${R(1285, 480, 80, 60, light, 30, 'stroke="#D8D2C4" stroke-width="2"')}
      ${T(1265, 566, 'Approved backgrounds', { size: 16, fill: ink, anchor: 'middle', opacity: 0.5 })}
      ${sw.map((s, i) => `${R(60 + i * 182, 610, 166, 170, s, 14, s === light ? 'stroke="#D8D2C4" stroke-width="2"' : '')}
        ${T(74 + i * 182, 812, c.swatchNames[i], { size: 18, weight: 700, fill: '#111827' })}
        ${T(74 + i * 182, 836, s.toUpperCase(), { size: 16, fill: '#111827', opacity: 0.6 })}`).join('')}
      ${R(990, 610, 550, 300, '#FFFFFF', 20)}
      ${T(1020, 730, 'Aa', { size: 120, weight: 700, fill: ink, font: c.font })}
      ${T(1200, 670, 'Display', { size: 18, fill: ink, opacity: 0.6 })}
      ${T(1200, 700, c.font === SERIF ? 'Serif, Bold' : 'Grotesk, Bold', { size: 26, weight: 700, fill: ink, font: c.font })}
      ${T(1200, 740, 'Text', { size: 18, fill: ink, opacity: 0.6 })}
      ${T(1200, 768, 'Grotesk, Regular', { size: 24, fill: ink })}
      ${T(1020, 830, 'ABCDEFGHIJKLM abcdefghijklm 0123456789', { size: 22, fill: ink, font: c.font })}
      ${T(1020, 870, application, { size: 18, fill: ink, opacity: 0.6 })}
      ${R(60, 860, 900, 50, '#FFFFFF', 12)}
      ${T(80, 893, `Clear space: one mark height. Minimum size: 24 px on screen, 12 mm in print.`, { size: 18, fill: ink, opacity: 0.75 })}
    `);
  };

  // ---------------- Fenwick Mutual ----------------
  const F = CLIENTS.fenwick;
  await png(identityBoard(F, 'Used on branch signage, cards, statements and the app'), 'fenwick-identity.png', 'Fenwick Mutual identity board: arch mark, ledger green and brass palette, and type specimen', 'illustration');
  await png(frameBoard(F, 'website home page', browser(160, 50, 1280, 860, 'fenwickmutual.example', `
      ${R(0, 0, 1280, 70, '#FFFFFF')}${lockup(F, 40, 14, 42)}
      ${['Accounts', 'Mortgages', 'Business', 'Branches', 'Help'].map((l, i) => T(620 + i * 120, 44, l, { size: 17, fill: F.colors.ink })).join('')}
      ${R(0, 70, 1280, 400, F.colors.primary)}
      ${T(60, 190, 'Banking that', { size: 58, weight: 700, fill: F.colors.light, font: SERIF })}
      ${T(60, 256, 'knows your street.', { size: 58, weight: 700, fill: F.colors.light, font: SERIF })}
      ${T(60, 310, 'Forty-one branches. Real people on the phone. Since 1914.', { size: 22, fill: F.colors.light, opacity: 0.85 })}
      ${R(60, 350, 210, 56, F.colors.accent, 28)}${T(165, 385, 'Open an account', { size: 18, weight: 700, fill: F.colors.ink, anchor: 'middle' })}
      ${R(290, 350, 200, 56, 'none', 28, `stroke="${F.colors.light}" stroke-width="2"`)}${T(390, 385, 'Find a branch', { size: 18, weight: 700, fill: F.colors.light, anchor: 'middle' })}
      <g opacity="0.9">${mark({ ...F, colors: { ...F.colors, primary: '#175C47', light: F.colors.primary } }, 860, 110, 330)}</g>
      ${[['Everyday checking', 'No monthly fee with one deposit a month.'], ['Home loans', 'Decisions made in the branch, not a call centre.'], ['Small business', 'A named banker for every business account.']]
        .map(([h, t], i) => `${R(60 + i * 400, 510, 370, 220, F.colors.light, 12)}${T(90 + i * 400, 570, h, { size: 26, weight: 700, fill: F.colors.ink, font: SERIF })}${T(90 + i * 400, 610, t, { size: 16, fill: F.colors.ink, opacity: 0.75 })}${T(90 + i * 400, 690, 'Learn more  →', { size: 17, weight: 700, fill: F.colors.primary })}`).join('')}
    `)), 'fenwick-web.png', 'Fenwick Mutual website home page in a browser window: green hero with the line "Banking that knows your street"', 'illustration');
  await png(frameBoard(F, 'cards and stationery', `
      <g transform="rotate(-6 520 420)">${R(220, 230, 600, 380, F.colors.primary, 28)}${mark({ ...F, colors: { ...F.colors, light: F.colors.primary } }, 270, 280, 80)}
        ${R(270, 420, 70, 52, F.colors.accent, 8)}${T(270, 540, '4000 1234 5678 9010', { size: 32, fill: F.colors.light, ls: 3 })}${T(270, 580, 'R. MERRIWEATHER', { size: 20, fill: F.colors.light, opacity: 0.8, ls: 2 })}
        ${T(780, 580, 'Fenwick', { size: 28, weight: 700, fill: F.colors.accent, anchor: 'end', font: SERIF })}</g>
      ${R(960, 120, 480, 660, '#FFFFFF', 4, 'stroke="#DDD6C6" stroke-width="2"')}
      ${lockup(F, 1000, 160, 50)}${lines(1000, 280, [360, 300, 380, 340, 250], { fill: F.colors.ink, gap: 26, opacity: 0.18 })}
      ${lines(1000, 450, [390, 370, 395, 380, 300, 360, 220], { fill: F.colors.ink, gap: 26, opacity: 0.12 })}
      ${R(1000, 700, 400, 2, F.colors.accent)}${T(1000, 740, 'Fenwick Mutual Savings · 12 Front Street · fenwickmutual.example', { size: 14, fill: F.colors.ink, opacity: 0.6 })}
      ${R(220, 700, 600, 180, F.colors.light, 12)}${T(250, 760, 'Your branch:', { size: 18, fill: F.colors.ink, opacity: 0.6 })}${T(250, 810, 'Harlow Street, open Saturdays', { size: 32, weight: 700, fill: F.colors.primary, font: SERIF })}${T(250, 850, 'Branch window card', { size: 16, fill: F.colors.ink, opacity: 0.5 })}
    `), 'fenwick-cards.png', 'Fenwick Mutual debit card, letterhead and branch window card in the new identity', 'illustration');

  // ---------------- Saltmarsh Museum ----------------
  const S = CLIENTS.saltmarsh;
  const sign = (x, y, w, h, title, sub, arrow, color = S.colors.primary) => `
    ${R(x, y, w, h, color, 10)}
    ${arrow ? `<path d="M${x + 40} ${y + h / 2}h56m-22-22l22 22-22 22" fill="none" stroke="${S.colors.accent}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
    ${T(x + (arrow ? 130 : 40), y + h / 2 + 4, title, { size: 40, weight: 700, fill: S.colors.light })}
    ${sub ? T(x + (arrow ? 130 : 40), y + h / 2 + 40, sub, { size: 22, fill: S.colors.light, opacity: 0.75 }) : ''}`;
  await png(frameBoard(S, 'wayfinding sign family', `
      ${R(60, 60, 700, 840, '#E3DCCB', 16)}
      ${T(100, 120, 'Directional', { size: 22, weight: 700, fill: S.colors.ink, opacity: 0.6 })}
      ${sign(100, 150, 620, 140, 'Tidal Gallery', 'Level 1 · 2 min walk', true)}
      ${sign(100, 310, 620, 140, 'Boat Hall', 'Level 0 · lift on your left', true)}
      ${sign(100, 470, 620, 140, 'Café and shop', 'Level 0', true, '#4A5B6A')}
      ${T(100, 680, 'Room identifier', { size: 22, weight: 700, fill: S.colors.ink, opacity: 0.6 })}
      ${R(100, 710, 300, 150, S.colors.extra, 10)}${T(130, 790, 'G4', { size: 64, weight: 700, fill: S.colors.ink })}${T(250, 790, 'Nets', { size: 30, weight: 700, fill: S.colors.ink })}
      ${R(800, 60, 740, 840, S.colors.light, 16)}
      ${T(840, 120, 'Totem, entrance hall', { size: 22, weight: 700, fill: S.colors.ink, opacity: 0.6 })}
      ${R(1010, 150, 320, 720, S.colors.primary, 12)}${mark(S, 1120, 180, 100)}
      ${[['2', 'Tidal Gallery', S.colors.accent], ['1', 'Saltworks', S.colors.extra], ['0', 'Boat Hall', '#FFFFFF'], ['-1', 'Archive', '#9AA8B5']]
        .map(([lvl, name, col], i) => `${R(1040, 320 + i * 130, 60, 60, col, 30)}${T(1070, 361 + i * 130, lvl, { size: 26, weight: 700, fill: S.colors.ink, anchor: 'middle' })}${T(1120, 360 + i * 130, name, { size: 30, weight: 700, fill: S.colors.light })}`).join('')}
    `), 'saltmarsh-signs.png', 'Saltmarsh Museum wayfinding sign family: directional signs, a room identifier and an entrance totem', 'illustration');
  await png(frameBoard(S, 'website visit page', browser(160, 50, 1280, 860, 'saltmarsh.example/visit', `
      ${R(0, 0, 1280, 70, S.colors.primary)}${lockup({ ...S, colors: { ...S.colors } }, 40, 14, 42, S.colors.light)}
      ${['Visit', "What's on", 'Collection', 'Learn', 'Support'].map((l, i) => T(640 + i * 115, 44, l, { size: 17, fill: S.colors.light })).join('')}
      ${T(60, 160, 'Plan your visit', { size: 56, weight: 700, fill: S.colors.ink })}
      ${T(60, 210, 'Open Tuesday to Sunday, 10:00 to 17:00. Free for under-18s.', { size: 22, fill: S.colors.ink, opacity: 0.75 })}
      ${[['Getting here', 'Bus 4 and 11 stop outside. Bike racks by the north door.'], ['Access', 'Step-free on every level. Quiet room on level 1.'], ['With children', 'Free trail booklet at the desk. Buggy park by the lift.']]
        .map(([h, t], i) => `${R(60 + i * 395, 260, 370, 190, S.colors.light, 10)}${R(60 + i * 395, 260, 8, 190, S.colors.accent)}${T(90 + i * 395, 310, h, { size: 26, weight: 700, fill: S.colors.ink })}${helpers.wrap(t, 36).map((l, j) => T(90 + i * 395, 350 + j * 24, l, { size: 16, fill: S.colors.ink, opacity: 0.75 })).join('')}`).join('')}
      ${T(60, 520, 'Level guide', { size: 30, weight: 700, fill: S.colors.ink })}
      ${[['2', 'Tidal Gallery', S.colors.accent], ['1', 'Saltworks · Quiet room', S.colors.extra], ['0', 'Boat Hall · Café · Shop', '#C9D3DC']]
        .map(([l, n, col], i) => `${R(60, 550 + i * 80, 1160, 64, '#FFFFFF', 8, 'stroke="#D9D3C4" stroke-width="2"')}${R(76, 562 + i * 80, 40, 40, col, 20)}${T(96, 590 + i * 80, l, { size: 20, weight: 700, fill: S.colors.ink, anchor: 'middle' })}${T(140, 590 + i * 80, n, { size: 22, fill: S.colors.ink })}`).join('')}
    `)), 'saltmarsh-web.png', 'Saltmarsh Museum website visit page with opening hours, access information and a level guide', 'illustration');
  await png(frameBoard(S, 'visitor map, level 0', `
      ${R(60, 60, 1480, 840, S.colors.light, 16)}
      <path d="M200 200h700v120h300v420H200z" fill="#FFFFFF" stroke="${S.colors.primary}" stroke-width="6"/>
      <path d="M200 460h520M720 200v540M900 320v420" stroke="${S.colors.primary}" stroke-width="3"/>
      ${R(220, 220, 480, 220, S.colors.extra, 6, 'opacity="0.7"')}${T(460, 340, 'Boat Hall', { size: 34, weight: 700, fill: S.colors.ink, anchor: 'middle' })}
      ${R(220, 480, 480, 240, '#C9D3DC', 6)}${T(460, 610, 'Entrance hall', { size: 30, weight: 700, fill: S.colors.ink, anchor: 'middle' })}
      ${R(740, 220, 140, 500, '#E3DCCB', 6)}${T(810, 470, 'Lift · Stairs', { size: 20, weight: 700, fill: S.colors.ink, anchor: 'middle' })}
      ${R(920, 340, 260, 180, S.colors.accent, 6, 'opacity="0.8"')}${T(1050, 440, 'Café', { size: 30, weight: 700, fill: S.colors.ink, anchor: 'middle' })}
      ${R(920, 540, 260, 180, '#F5D98B', 6)}${T(1050, 640, 'Shop', { size: 30, weight: 700, fill: S.colors.ink, anchor: 'middle' })}
      <path d="M460 760v-60" stroke="${S.colors.primary}" stroke-width="8" stroke-linecap="round"/><path d="M440 720l20-24 20 24" fill="none" stroke="${S.colors.primary}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
      ${T(460, 800, 'Main entrance', { size: 22, weight: 700, fill: S.colors.ink, anchor: 'middle' })}
      <circle cx="380" cy="560" r="22" fill="${S.colors.accent}" stroke="${S.colors.primary}" stroke-width="4"/>${T(420, 568, 'You are here', { size: 22, weight: 700, fill: S.colors.ink })}
      ${R(1240, 200, 260, 300, '#FFFFFF', 10)}${T(1260, 240, 'Key', { size: 22, weight: 700, fill: S.colors.ink })}
      ${[['Galleries', S.colors.extra], ['Visitor services', '#C9D3DC'], ['Food and shop', S.colors.accent], ['Circulation', '#E3DCCB']]
        .map(([n, col], i) => `${R(1260, 265 + i * 55, 32, 32, col, 6)}${T(1305, 288 + i * 55, n, { size: 18, fill: S.colors.ink })}`).join('')}
    `), 'saltmarsh-floorplan.png', 'Saltmarsh Museum visitor map of level 0 with colour-coded zones and a you-are-here marker', 'illustration');

  // ---------------- Kestrel Outfitters ----------------
  const K = CLIENTS.kestrel;
  const topo = (w, h, color) => Array.from({ length: 9 }, (_, i) =>
    `<path d="M-20 ${40 + i * 60} C ${w * 0.25} ${10 + i * 62}, ${w * 0.45} ${90 + i * 55}, ${w * 0.7} ${40 + i * 60} S ${w + 40} ${20 + i * 64}, ${w + 40} ${50 + i * 60}" fill="none" stroke="${color}" stroke-width="2" opacity="0.35"/>`).join('');
  const kScreen = (title, inner) => `${R(0, 0, 276, 596, K.colors.light)}${R(0, 0, 276, 90, K.colors.accent)}${T(20, 76, title, { size: 22, weight: 700, fill: K.colors.light })}${inner}`;
  await png(frameBoard(K, 'trail app screens', `
      ${phone(180, 170, kScreen('Trail map', `${topo(276, 500, K.colors.accent)}<g transform="translate(0 90)">
        <path d="M40 430 C 80 360, 60 300, 120 260 S 200 160, 230 80" fill="none" stroke="${K.colors.primary}" stroke-width="7" stroke-linecap="round"/>
        <circle cx="40" cy="430" r="10" fill="${K.colors.accent}"/><circle cx="230" cy="80" r="10" fill="${K.colors.primary}"/>
        ${R(14, 404, 248, 92, '#FFFFFF', 14)}${T(30, 438, 'Larch Ridge Loop', { size: 18, weight: 700, fill: K.colors.ink })}${T(30, 466, '11.2 km · 640 m up · Offline', { size: 14, fill: K.colors.ink, opacity: 0.7 })}</g>`))}
      ${phone(650, 170, kScreen('Pack list', `${[['Rain shell', true], ['Headlamp', true], ['Water filter', false], ['Map, printed', true], ['Insulated layer', false], ['First-aid kit', true]]
        .map(([n, done], i) => `${R(16, 110 + i * 70, 244, 58, '#FFFFFF', 10)}${R(30, 126 + i * 70, 26, 26, done ? K.colors.primary : '#FFFFFF', 6, `stroke="${K.colors.primary}" stroke-width="2"`)}${T(72, 146 + i * 70, n, { size: 17, fill: K.colors.ink, opacity: done ? 0.5 : 1 })}`).join('')}
        ${R(16, 530, 244, 50, K.colors.primary, 25)}${T(138, 561, 'Share with group', { size: 17, weight: 700, fill: '#FFFFFF', anchor: 'middle' })}`))}
      ${phone(1120, 170, kScreen('Conditions', `${T(20, 160, '6°C', { size: 64, weight: 700, fill: K.colors.ink })}${T(20, 196, 'Wind 24 km/h, gusting 40 on the ridge', { size: 14, fill: K.colors.ink, opacity: 0.7 })}
        ${R(16, 230, 244, 120, '#FFFFFF', 12)}${R(16, 230, 8, 120, '#D9A441')}${T(36, 266, 'Snow above 1,400 m', { size: 17, weight: 700, fill: K.colors.ink })}${T(36, 294, 'Reported 2 h ago by', { size: 14, fill: K.colors.ink, opacity: 0.7 })}${T(36, 316, 'a ranger at Cold Spring', { size: 14, fill: K.colors.ink, opacity: 0.7 })}
        ${T(20, 400, 'Sunset 16:52', { size: 20, weight: 700, fill: K.colors.ink })}${T(20, 428, 'Turn back by 15:30 to finish in daylight', { size: 14, fill: K.colors.ink, opacity: 0.7 })}`))}
      ${T(180, 120, 'Map, pack list and conditions all work offline', { size: 28, weight: 700, fill: K.colors.ink })}
    `), 'kestrel-screens.png', 'Three Kestrel Outfitters app screens: an offline trail map, a shared pack list and trail conditions', 'illustration');
  await png(identityBoard(K, 'Used in the app, on hang tags and on the shop floor'), 'kestrel-identity.png', 'Kestrel Outfitters refreshed identity board: peak mark, rust and pine palette, and type specimen', 'illustration');

  // ---------------- Common Acre Co-op ----------------
  const C = CLIENTS.commonacre;
  const pack = (x, y, w, h, product, note, band) => `
    ${R(x, y, w, h, C.colors.light, 10, 'stroke="#D8C49E" stroke-width="2"')}
    ${R(x, y + h * 0.48, w, h * 0.22, band)}
    ${mark(C, x + 20, y + 20, 56)}${T(x + w - 20, y + 54, 'Common Acre', { size: 16, weight: 700, fill: C.colors.ink, anchor: 'end' })}
    ${T(x + 20, y + h * 0.42, product, { size: Math.min(34, w / 7), weight: 700, fill: C.colors.ink })}
    ${T(x + 20, y + h * 0.48 + h * 0.13, note, { size: 18, weight: 700, fill: '#FFFFFF' })}
    ${lines(x + 20, y + h * 0.78, [w * 0.6, w * 0.45], { fill: C.colors.ink, gap: 20, opacity: 0.2 })}`;
  await png(frameBoard(C, 'own-label packaging', `
      ${pack(80, 120, 300, 520, 'Rolled oats', 'Grown 60 km away', C.colors.primary)}
      ${pack(420, 220, 260, 420, 'Red lentils', 'Bulk refill size', C.colors.accent)}
      ${pack(720, 300, 220, 340, 'Wildflower honey', 'Hives in Alder Bay', C.colors.extra)}
      ${pack(980, 180, 260, 460, 'Tomato passata', 'Picked in August', C.colors.accent)}
      ${pack(1280, 260, 240, 380, 'Apple cider vinegar', 'Unfiltered', '#8A6D3B')}
      ${R(80, 700, 1440, 4, C.colors.ink, 2, 'opacity="0.15"')}
      ${T(80, 770, 'One grid, one type family, a colour band per category. Suppliers fill in a template; the studio no longer draws each label.', { size: 22, fill: C.colors.ink, opacity: 0.8 })}
    `), 'common-acre-packaging.png', 'Common Acre Co-op own-label packaging: five products sharing one layout with a coloured category band', 'illustration');
  await png(frameBoard(C, 'label template and category colours', `
      ${R(80, 80, 700, 800, '#FFFFFF', 12, 'stroke="#D8C49E" stroke-width="2"')}
      ${Array.from({ length: 7 }, (_, i) => `<path d="M${80 + 100 * (i + 1)} 80v800" stroke="${C.colors.accent}" stroke-width="1" stroke-dasharray="6 6" opacity="0.6"/>`).join('')}
      ${Array.from({ length: 7 }, (_, i) => `<path d="M80 ${80 + 100 * (i + 1)}h700" stroke="${C.colors.accent}" stroke-width="1" stroke-dasharray="6 6" opacity="0.6"/>`).join('')}
      ${R(100, 100, 120, 120, 'none', 4, `stroke="${C.colors.ink}" stroke-width="2"`)}${T(160, 168, 'Mark', { size: 18, fill: C.colors.ink, anchor: 'middle' })}
      ${R(100, 340, 660, 120, 'none', 4, `stroke="${C.colors.ink}" stroke-width="2"`)}${T(120, 410, 'Product name: 1 to 3 words', { size: 22, fill: C.colors.ink })}
      ${R(80, 480, 700, 140, C.colors.primary, 0, 'opacity="0.8"')}${T(120, 560, 'Category band: origin or use note', { size: 22, weight: 700, fill: '#FFFFFF' })}
      ${R(100, 660, 660, 200, 'none', 4, `stroke="${C.colors.ink}" stroke-width="2"`)}${T(120, 720, 'Ingredients, weight, supplier', { size: 22, fill: C.colors.ink })}
      ${[['Grains and pulses', C.colors.primary], ['Preserves and sauces', C.colors.accent], ['Sweet things', C.colors.extra], ['Oils and vinegars', '#8A6D3B'], ['Household', '#4E6E8E'], ['Frozen', '#6FA8B8']]
        .map(([n, col], i) => `${R(860, 100 + i * 130, 110, 110, col, 10)}${T(1000, 150 + i * 130, n, { size: 30, weight: 700, fill: C.colors.ink })}${T(1000, 186 + i * 130, col.toUpperCase(), { size: 18, fill: C.colors.ink, opacity: 0.6 })}`).join('')}
    `), 'common-acre-labels.png', 'Common Acre Co-op label template on a grid with the six category colours', 'illustration');

  // ---------------- Brightwater Literacy Project ----------------
  const B = CLIENTS.brightwater;
  const bScreen = (step, title, inner) => `${R(0, 0, 276, 596, '#FFFFFF')}${R(0, 0, 276, 70, B.colors.primary)}${T(20, 52, 'Brightwater', { size: 20, weight: 700, fill: '#FFFFFF' })}
    ${[0, 1, 2].map((i) => R(20 + i * 82, 90, 74, 6, i <= step ? B.colors.primary : '#D9E3F0', 3)).join('')}
    ${T(20, 140, title, { size: 22, weight: 700, fill: B.colors.ink })}${inner}`;
  await png(frameBoard(B, 'three-step donation flow', `
      ${phone(180, 170, bScreen(0, 'Choose an amount', `${[['$15', 'A book bag for one child'], ['$40', 'A month of reading club'], ['$120', 'Train one volunteer tutor']]
        .map(([a, t], i) => `${R(20, 166 + i * 92, 236, 78, i === 1 ? B.colors.light : '#FFFFFF', 12, `stroke="${i === 1 ? B.colors.primary : '#D9E3F0'}" stroke-width="${i === 1 ? 3 : 2}"`)}${T(36, 200 + i * 92, a, { size: 24, weight: 700, fill: B.colors.ink })}${T(36, 226 + i * 92, t, { size: 13, fill: B.colors.ink, opacity: 0.7 })}`).join('')}
        ${R(20, 450, 236, 40, '#FFFFFF', 8, 'stroke="#D9E3F0" stroke-width="2"')}${T(36, 476, 'Other amount', { size: 14, fill: B.colors.ink, opacity: 0.6 })}
        ${R(20, 510, 236, 54, B.colors.accent, 27)}${T(138, 543, 'Continue', { size: 18, weight: 700, fill: B.colors.ink, anchor: 'middle' })}`))}
      ${phone(650, 170, bScreen(1, 'Your details', `${['Email', 'Name on card', 'Card number'].map((l, i) => `${T(20, 186 + i * 86, l, { size: 13, fill: B.colors.ink, opacity: 0.7 })}${R(20, 196 + i * 86, 236, 46, '#FFFFFF', 8, 'stroke="#C5D3E6" stroke-width="2"')}`).join('')}
        ${R(20, 452, 22, 22, B.colors.primary, 4)}${T(52, 469, 'Make it monthly', { size: 15, fill: B.colors.ink })}
        ${R(20, 510, 236, 54, B.colors.accent, 27)}${T(138, 543, 'Give $40', { size: 18, weight: 700, fill: B.colors.ink, anchor: 'middle' })}`))}
      ${phone(1120, 170, bScreen(2, 'Thank you, Sam', `${R(20, 170, 236, 180, B.colors.light, 14)}<g transform="translate(98 186) scale(0.8)">${B.mark(B.colors)}</g>
        ${T(20, 390, 'Your $40 pays for a month of', { size: 15, fill: B.colors.ink })}${T(20, 412, 'reading club at Pell Street', { size: 15, fill: B.colors.ink })}${T(20, 434, 'Library. A receipt is on its way.', { size: 15, fill: B.colors.ink })}
        ${R(20, 510, 236, 54, '#FFFFFF', 27, `stroke="${B.colors.primary}" stroke-width="2"`)}${T(138, 543, 'Share with a friend', { size: 17, weight: 700, fill: B.colors.primary, anchor: 'middle' })}`))}
      ${T(180, 120, 'Amount, details, thanks: three screens instead of seven', { size: 28, weight: 700, fill: B.colors.ink })}
    `), 'brightwater-flow.png', 'Brightwater Literacy Project donation flow on three phone screens: choose an amount, enter details, thank-you', 'illustration');
  await png(svg(1200, 1600, `
      ${R(0, 0, 1200, 1600, B.colors.primary)}
      <circle cx="900" cy="420" r="340" fill="${B.colors.accent}" opacity="0.95"/>
      <g transform="translate(700 220) scale(4)">${B.mark({ ...B.colors, primary: B.colors.ink, light: B.colors.accent, accent: B.colors.primary })}</g>
      ${T(90, 900, 'One in five', { size: 120, weight: 700, fill: '#FFFFFF', ls: -3 })}
      ${T(90, 1020, 'kids in Alder Bay', { size: 84, weight: 700, fill: '#FFFFFF', ls: -2 })}
      ${T(90, 1120, "can't read a bus", { size: 84, weight: 700, fill: B.colors.accent, ls: -2 })}
      ${T(90, 1210, 'timetable.', { size: 84, weight: 700, fill: B.colors.accent, ls: -2 })}
      ${T(90, 1310, 'An hour a week as a reading tutor changes that.', { size: 40, fill: '#FFFFFF', opacity: 0.9 })}
      ${R(90, 1380, 540, 90, B.colors.accent, 45)}${T(360, 1438, 'brightwater.example/tutor', { size: 34, weight: 700, fill: B.colors.ink, anchor: 'middle' })}
    `), 'brightwater-poster.png', 'Brightwater Literacy Project volunteer recruitment poster in blue and yellow', 'illustration');

  // ---------------- Ostra Clayworks ----------------
  const O = CLIENTS.ostra;
  const bowl = (cx, cy, r, glaze) => `<ellipse cx="${cx}" cy="${cy + r * 0.55}" rx="${r * 1.05}" ry="${r * 0.18}" fill="#000" opacity="0.08"/><path d="M${cx - r} ${cy - r * 0.2} A ${r} ${r * 0.75} 0 0 0 ${cx + r} ${cy - r * 0.2} Z" fill="${glaze}"/><ellipse cx="${cx}" cy="${cy - r * 0.2}" rx="${r}" ry="${r * 0.22}" fill="${O.colors.light}" stroke="${glaze}" stroke-width="4"/>`;
  await png(frameBoard(O, 'product page', browser(160, 50, 1280, 860, 'ostra.example/shop/tide-bowl', `
      ${R(0, 0, 1280, 70, O.colors.light)}${lockup(O, 40, 14, 42)}
      ${['Shop', 'Studio', 'Care', 'Stockists'].map((l, i) => T(760 + i * 110, 44, l, { size: 17, fill: O.colors.ink })).join('')}${T(1240, 44, 'Bag (1)', { size: 17, fill: O.colors.ink, anchor: 'end' })}
      ${R(40, 100, 640, 640, '#E6DFD4', 6)}${bowl(360, 440, 220, O.colors.primary)}
      ${[O.colors.primary, O.colors.extra, O.colors.ink].map((g, i) => `${R(40 + i * 110, 756, 96, 70, '#E6DFD4', 4)}${bowl(88 + i * 110, 796, 30, g)}`).join('')}
      ${T(740, 170, 'Tide bowl', { size: 52, weight: 700, fill: O.colors.ink, font: SERIF })}
      ${T(740, 220, '$58 · Stoneware · 18 cm', { size: 22, fill: O.colors.ink, opacity: 0.75 })}
      ${T(740, 290, 'Glaze', { size: 16, weight: 700, fill: O.colors.ink, opacity: 0.6 })}
      ${[O.colors.primary, O.colors.extra, O.colors.ink].map((g, i) => `<circle cx="${760 + i * 56}" cy="${326}" r="20" fill="${g}" ${i === 0 ? `stroke="${O.colors.ink}" stroke-width="3"` : ''}/>`).join('')}
      ${lines(740, 390, [460, 430, 470, 300], { fill: O.colors.ink, gap: 24, opacity: 0.14 })}
      ${R(740, 520, 460, 64, O.colors.ink, 4)}${T(970, 560, 'Add to bag', { size: 20, weight: 700, fill: O.colors.light, anchor: 'middle' })}
      ${T(740, 630, 'Thrown by hand in Alder Bay. Ships in 5 days.', { size: 17, fill: O.colors.ink, opacity: 0.75 })}
      ${T(740, 660, 'Every piece varies slightly. That is the point.', { size: 17, fill: O.colors.ink, opacity: 0.75 })}
    `)), 'ostra-product-page.png', 'Ostra Clayworks online shop product page for a terracotta stoneware bowl', 'illustration');
  await png(identityBoard(O, 'Used on the shop, tissue paper, care cards and the kiln room door'), 'ostra-identity.png', 'Ostra Clayworks identity board: ring mark, terracotta and ash palette, and serif type specimen', 'illustration');

  // ---------------- Alder Bay Transit ----------------
  const A = CLIENTS.transit;
  const LINES = [
    { name: 'Red', color: '#E63946', d: 'M140 760 L420 480 L760 480 L1040 200 L1440 200' },
    { name: 'Green', color: '#2A9D8F', d: 'M160 240 L460 240 L760 480 L760 820 L1300 820' },
    { name: 'Blue', color: '#457B9D', d: 'M300 860 L300 600 L560 340 L1100 340 L1440 680' },
    { name: 'Gold', color: '#E9A23B', d: 'M600 120 L600 280 L760 480 L1200 480 L1200 860' },
  ];
  const stops = [[420, 480], [760, 480], [1040, 200], [460, 240], [760, 820], [300, 600], [560, 340], [1100, 340], [600, 280], [1200, 480], [1440, 680], [140, 760], [1300, 820]];
  await png(frameBoard(A, 'frequent network map', `
      ${R(60, 60, 1480, 840, '#FFFFFF', 16)}
      <path d="M60 640 C 300 600, 420 700, 700 660 S 1200 560, 1540 620 V 900 H 60 Z" fill="#DCEBF5"/>
      ${T(1500, 860, 'Alder Bay', { size: 28, weight: 700, fill: '#457B9D', anchor: 'end', opacity: 0.7 })}
      ${LINES.map((l) => `<path d="${l.d}" fill="none" stroke="${l.color}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}
      ${stops.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="13" fill="#FFFFFF" stroke="${A.colors.primary}" stroke-width="5"/>`).join('')}
      <circle cx="760" cy="480" r="24" fill="#FFFFFF" stroke="${A.colors.primary}" stroke-width="7"/>
      ${T(790, 530, 'Central Station', { size: 26, weight: 700, fill: A.colors.ink })}
      ${[['Harbor', 1040, 175], ['Old Mill', 460, 215], ['University', 560, 315], ['Ropewalk', 1100, 315], ['Hospital', 1300, 860], ['Eastgate', 1440, 720], ['Westfield', 140, 800]]
        .map(([n, x, y]) => T(x, y, n, { size: 20, weight: 700, fill: A.colors.ink, anchor: 'middle' })).join('')}
      ${R(800, 580, 360, 190, A.colors.light, 10)}${T(820, 620, 'Every 10 minutes or better', { size: 20, weight: 700, fill: A.colors.ink })}
      ${LINES.map((l, i) => `${R(820, 640 + i * 30, 60, 12, l.color, 6)}${T(895, 652 + i * 30, `${l.name} line`, { size: 17, fill: A.colors.ink })}`).join('')}
    `), 'alder-transit-map.png', 'Alder Bay Transit frequent network map with four coloured lines meeting at Central Station', 'illustration');
  await png(frameBoard(A, 'stop signs and timetable panel', `
      ${R(120, 80, 120, 820, '#9AA5B1', 6)}
      ${R(40, 80, 560, 300, A.colors.primary, 14)}${mark(A, 70, 110, 90)}${T(180, 175, 'Pell Street', { size: 46, weight: 700, fill: '#FFFFFF' })}${T(180, 215, 'Stop 2214', { size: 22, fill: '#FFFFFF', opacity: 0.8 })}
      ${[['R', '#E63946'], ['G', '#2A9D8F'], ['4', '#5C6B7A'], ['11', '#5C6B7A']].map(([n, col], i) => `${R(70 + i * 110, 260, 90, 90, col, 45)}${T(115 + i * 110, 318, n, { size: 36, weight: 700, fill: '#FFFFFF', anchor: 'middle' })}`).join('')}
      ${R(700, 80, 840, 820, '#FFFFFF', 14, `stroke="${A.colors.primary}" stroke-width="3"`)}
      ${R(700, 80, 840, 110, A.colors.accent, 14)}${R(700, 160, 840, 30, A.colors.accent)}${T(740, 155, 'Red line to Harbor', { size: 40, weight: 700, fill: '#FFFFFF' })}
      ${T(740, 250, 'Every 8 minutes, 6:00 to 21:00', { size: 28, weight: 700, fill: A.colors.ink })}${T(740, 290, 'Every 15 minutes, 21:00 to 0:30', { size: 24, fill: A.colors.ink, opacity: 0.75 })}
      ${['Pell Street', 'Central Station', 'Ropewalk', 'Market Square', 'Harbor'].map((n, i) => `${R(760, 350 + i * 100, 10, i < 4 ? 100 : 0, '#E63946')}<circle cx="765" cy="${360 + i * 100}" r="16" fill="#FFFFFF" stroke="#E63946" stroke-width="6"/>${T(810, 370 + i * 100, n, { size: 28, weight: i === 0 ? 700 : 400, fill: A.colors.ink })}${T(1490, 370 + i * 100, `${i * 3} min`, { size: 24, fill: A.colors.ink, anchor: 'end', opacity: 0.7 })}`).join('')}
    `, '#E9EDF2'), 'alder-transit-signs.png', 'Alder Bay Transit bus stop flag and a Red line timetable panel showing minutes to each stop', 'illustration');

  // ---------------- Quarrylane Analytics ----------------
  const Q = CLIENTS.quarrylane;
  await png(frameBoard(Q, 'component library', `
      ${R(60, 60, 1480, 840, '#FFFFFF', 16)}
      ${T(100, 120, 'Buttons', { size: 20, weight: 700, fill: Q.colors.ink, opacity: 0.6 })}
      ${R(100, 140, 170, 52, Q.colors.primary, 8)}${T(185, 173, 'Run query', { size: 18, weight: 700, fill: '#FFFFFF', anchor: 'middle' })}
      ${R(290, 140, 150, 52, '#FFFFFF', 8, `stroke="${Q.colors.primary}" stroke-width="2"`)}${T(365, 173, 'Export', { size: 18, weight: 700, fill: Q.colors.primary, anchor: 'middle' })}
      ${R(460, 140, 130, 52, '#FDECEC', 8)}${T(525, 173, 'Delete', { size: 18, weight: 700, fill: '#C0392B', anchor: 'middle' })}
      ${T(100, 260, 'Inputs', { size: 20, weight: 700, fill: Q.colors.ink, opacity: 0.6 })}
      ${T(100, 295, 'Dataset', { size: 15, fill: Q.colors.ink, opacity: 0.7 })}${R(100, 305, 490, 50, '#FFFFFF', 8, 'stroke="#C9CDD8" stroke-width="2"')}${T(118, 337, 'shipments_2026', { size: 17, fill: Q.colors.ink })}
      ${T(100, 395, 'Date range', { size: 15, fill: Q.colors.ink, opacity: 0.7 })}${R(100, 405, 490, 50, '#FFFFFF', 8, `stroke="${Q.colors.primary}" stroke-width="3"`)}${T(118, 437, 'Last 90 days', { size: 17, fill: Q.colors.ink })}
      ${T(100, 520, 'Status', { size: 20, weight: 700, fill: Q.colors.ink, opacity: 0.6 })}
      ${[['Healthy', '#E3F8F5', '#13806F'], ['Delayed', '#FFF3DC', '#9A6200'], ['Failing', '#FDECEC', '#C0392B']].map(([n, bg, fg], i) => `${R(100 + i * 150, 540, 130, 38, bg, 19)}${T(165 + i * 150, 565, n, { size: 16, weight: 700, fill: fg, anchor: 'middle' })}`).join('')}
      ${T(100, 650, 'Table', { size: 20, weight: 700, fill: Q.colors.ink, opacity: 0.6 })}
      ${R(100, 670, 490, 44, Q.colors.light, 6)}${['Source', 'Rows', 'Updated'].map((h, i) => T(116 + i * 160, 698, h, { size: 15, weight: 700, fill: Q.colors.ink })).join('')}
      ${[['Orders', '2.4M', '3 min'], ['Returns', '88K', '1 h']].map((r, j) => r.map((v, i) => T(116 + i * 160, 750 + j * 44, v, { size: 15, fill: Q.colors.ink })).join('')).join('')}
      ${R(680, 100, 820, 760, Q.colors.light, 12)}
      ${T(720, 150, 'Chart card', { size: 20, weight: 700, fill: Q.colors.ink, opacity: 0.6 })}
      ${R(720, 170, 740, 340, '#FFFFFF', 12)}${T(750, 215, 'Late shipments by region', { size: 20, weight: 700, fill: Q.colors.ink })}
      ${[120, 180, 90, 220, 160, 250, 140].map((h, i) => R(770 + i * 95, 480 - h, 56, h, i === 5 ? Q.colors.primary : '#B9B7F2', 4)).join('')}
      ${T(720, 570, 'Empty state', { size: 20, weight: 700, fill: Q.colors.ink, opacity: 0.6 })}
      ${R(720, 590, 740, 230, '#FFFFFF', 12, 'stroke="#C9CDD8" stroke-width="2" stroke-dasharray="8 8"')}
      ${T(1090, 690, 'No data in this range yet', { size: 22, weight: 700, fill: Q.colors.ink, anchor: 'middle' })}${T(1090, 725, 'Try the last 90 days, or connect a source.', { size: 17, fill: Q.colors.ink, anchor: 'middle', opacity: 0.7 })}
    `), 'quarrylane-components.png', 'Quarrylane design system component sheet: buttons, inputs, status pills, a table, a chart card and an empty state', 'illustration');
  await png(frameBoard(Q, 'pipeline health dashboard', browser(160, 50, 1280, 860, 'app.quarrylane.example/pipelines', `
      ${R(0, 0, 220, 816, Q.colors.ink)}${mark(Q, 24, 24, 36)}${T(70, 52, 'Quarrylane', { size: 18, weight: 700, fill: '#FFFFFF' })}
      ${['Pipelines', 'Datasets', 'Alerts', 'Reports', 'Settings'].map((n, i) => `${i === 0 ? R(12, 96 + i * 50, 196, 40, '#2E3550', 8) : ''}${T(32, 122 + i * 50, n, { size: 16, fill: '#FFFFFF', opacity: i === 0 ? 1 : 0.7 })}`).join('')}
      ${T(260, 70, 'Pipelines', { size: 32, weight: 700, fill: Q.colors.ink })}
      ${R(1060, 38, 180, 46, Q.colors.primary, 8)}${T(1150, 68, 'New pipeline', { size: 16, weight: 700, fill: '#FFFFFF', anchor: 'middle' })}
      ${[['Healthy', '42', '#13806F'], ['Delayed', '3', '#9A6200'], ['Failing', '1', '#C0392B']].map(([n, v, col], i) => `${R(260 + i * 330, 110, 310, 120, Q.colors.light, 10)}${T(284 + i * 330, 150, n, { size: 16, fill: Q.colors.ink, opacity: 0.7 })}${T(284 + i * 330, 205, v, { size: 44, weight: 700, fill: col })}`).join('')}
      ${R(260, 260, 980, 300, Q.colors.light, 10)}${T(284, 300, 'Rows processed, last 14 days', { size: 18, weight: 700, fill: Q.colors.ink })}
      <path d="M290 520 ${Array.from({ length: 14 }, (_, i) => `L${290 + i * 68} ${500 - [40, 60, 55, 90, 120, 100, 140, 150, 130, 170, 190, 160, 200, 210][i]}`).join(' ')}" fill="none" stroke="${Q.colors.primary}" stroke-width="4"/>
      ${R(260, 590, 980, 200, '#FFFFFF', 10, 'stroke="#E2E5EE" stroke-width="2"')}
      ${[['orders_daily', 'Healthy', '#E3F8F5', '#13806F'], ['returns_sync', 'Delayed', '#FFF3DC', '#9A6200'], ['carrier_feed', 'Failing', '#FDECEC', '#C0392B']].map(([n, s, bg, fg], i) => `${T(284, 640 + i * 54, n, { size: 17, fill: Q.colors.ink })}${R(900, 618 + i * 54, 110, 32, bg, 16)}${T(955, 640 + i * 54, s, { size: 14, weight: 700, fill: fg, anchor: 'middle' })}`).join('')}
    `)), 'quarrylane-dashboard.png', 'Quarrylane pipeline health dashboard built with the new design system', 'illustration');
  await png(frameBoard(Q, 'design tokens', `
      ${R(60, 60, 1480, 840, '#FFFFFF', 16)}
      ${T(100, 120, 'Colour', { size: 22, weight: 700, fill: Q.colors.ink })}
      ${['#EEEDFC', '#D2D0F8', '#B9B7F2', '#7F7BE8', '#3A36DB', '#2A27A6', '#1C1A70'].map((c, i) => `${R(100 + i * 130, 140, 116, 116, c, 10)}${T(100 + i * 130, 282, `indigo-${(i + 1) * 100}`, { size: 15, fill: Q.colors.ink })}`).join('')}
      ${['#E3F8F5', '#A8EBE3', '#2EC4B6', '#13806F'].map((c, i) => `${R(100 + i * 130, 310, 116, 80, c, 10)}${T(100 + i * 130, 416, `mint-${[50, 200, 400, 700][i]}`, { size: 15, fill: Q.colors.ink })}`).join('')}
      ${T(100, 490, 'Spacing (4 px base)', { size: 22, weight: 700, fill: Q.colors.ink })}
      ${[4, 8, 12, 16, 24, 32, 48, 64].map((s, i) => `${R(100 + i * 110, 520, s, s, Q.colors.primary, 2)}${T(100 + i * 110, 610, `space-${i + 1}`, { size: 14, fill: Q.colors.ink })}${T(100 + i * 110, 630, `${s}px`, { size: 14, fill: Q.colors.ink, opacity: 0.6 })}`).join('')}
      ${T(100, 700, 'Type scale', { size: 22, weight: 700, fill: Q.colors.ink })}
      ${[[14, 'body-sm'], [16, 'body'], [20, 'heading-sm'], [28, 'heading'], [40, 'display']].map(([s, n], i) => T(100 + i * 230, 790, `${n} ${s}`, { size: s, weight: i > 1 ? 700 : 400, fill: Q.colors.ink })).join('')}
      ${R(1100, 120, 400, 330, Q.colors.ink, 12)}
      ${['--color-action: indigo-500;', '--color-focus: mint-400;', '--radius-control: 8px;', '--space-inset: space-4;', '--font-body: 16px/1.5;'].map((l, i) => T(1130, 180 + i * 52, l, { size: 18, fill: i % 2 ? Q.colors.accent : '#FFFFFF', font: "'Courier New', monospace" })).join('')}
    `), 'quarrylane-tokens.png', 'Quarrylane design tokens: indigo and mint colour ramps, a 4 px spacing scale and a type scale', 'illustration');

  // ---------------- Identity boards for the remaining five clients ----------------
  for (const [c, file, use, alt] of [
    [CLIENTS.saltmarsh, 'saltmarsh-identity.png', 'Used on gallery signs, tickets, the visitor map and the website', 'Saltmarsh Museum identity board: tide-line mark, slate and signal yellow palette, and type specimen'],
    [CLIENTS.commonacre, 'common-acre-identity.png', 'Used on own-label packs, shelf talkers and the newsletter', 'Common Acre Co-op identity board: sun-over-field mark, field green and tomato palette, and type specimen'],
    [CLIENTS.brightwater, 'brightwater-identity.png', 'Used on the donation flow, posters and the annual report', 'Brightwater Literacy Project identity board: open-book mark, harbor blue and lamp yellow palette, and type specimen'],
    [CLIENTS.transit, 'alder-transit-identity.png', 'Used on stop signs, timetables, the network map and buses', 'Alder Bay Transit identity board: A roundel mark, route colour palette, and type specimen'],
    [CLIENTS.quarrylane, 'quarrylane-identity.png', 'Used in the product, the docs and the design token library', 'Quarrylane Analytics identity board: stacked-bars mark, indigo and mint palette and type specimen'],
  ]) {
    await png(identityBoard(c, use), file, alt, 'illustration');
  }
}
