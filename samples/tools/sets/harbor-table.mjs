/**
 * Harbor Table extras: a simple location map for the contact page, a
 * printable dinner menu card drawn from content/items/dishes.json, a card per
 * menu section and a poster per event (content/items/events.json).
 */
import fs from 'node:fs';
import path from 'node:path';

const MENU_DATE = '2026-12-16'; // the card shows dishes available on this date

export default async ({ brand, mediaDir, png, helpers }) => {
  const { esc, wrap, markSvg, FONTS } = helpers;
  const { primary, accent, background, ink } = brand.colors;
  const serif = FONTS.serif;
  const sans = FONTS.sans;

  // --- Location map -------------------------------------------------------------
  const water = '#CFE0E6';
  const road = '#FFFFFF';
  const map = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
  <rect width="1200" height="800" fill="${background}"/>
  <path d="M0 520 C 180 500 260 560 380 540 S 560 470 640 520 S 820 610 940 560 S 1120 470 1200 500 L1200 800 L0 800 Z" fill="${water}"/>
  <g fill="${water}" stroke="none">
    <path d="M0 560 C 120 600 220 640 300 700 L 0 760 Z" opacity="0.6"/>
  </g>
  <g stroke="${ink}" stroke-opacity="0.08" stroke-width="1">
    ${Array.from({ length: 12 }, (_, i) => `<path d="M0 ${80 + i * 36}h1200"/>`).join('')}
  </g>
  <!-- roads -->
  <path d="M0 430 C 200 420 420 440 640 430 S 1000 420 1200 440" stroke="${ink}" stroke-opacity="0.15" stroke-width="24" fill="none" stroke-linecap="round"/>
  <path d="M0 430 C 200 420 420 440 640 430 S 1000 420 1200 440" stroke="${road}" stroke-width="20" fill="none" stroke-linecap="round"/>
  <path d="M560 0 C 580 140 600 300 620 430" stroke="${road}" stroke-width="18" fill="none"/>
  <path d="M240 120 C 300 220 340 330 360 432" stroke="${road}" stroke-width="12" fill="none"/>
  <path d="M860 160 C 880 260 900 350 900 428" stroke="${road}" stroke-width="12" fill="none"/>
  <!-- town pier and floats -->
  <rect x="600" y="440" width="46" height="190" fill="#B9A58A" stroke="${ink}" stroke-opacity="0.35"/>
  <rect x="520" y="610" width="210" height="26" fill="#B9A58A" stroke="${ink}" stroke-opacity="0.35"/>
  <rect x="760" y="470" width="24" height="110" fill="#B9A58A" stroke="${ink}" stroke-opacity="0.35"/>
  <!-- buildings -->
  <g fill="${ink}" fill-opacity="0.14">
    <rect x="420" y="360" width="70" height="44"/><rect x="500" y="352" width="46" height="52"/>
    <rect x="700" y="356" width="60" height="48"/><rect x="772" y="362" width="80" height="42"/>
    <rect x="940" y="350" width="64" height="54"/><rect x="180" y="356" width="90" height="48"/>
    <rect x="452" y="456" width="60" height="40"/>
  </g>
  <!-- Harbor Table -->
  <rect x="660" y="452" width="80" height="54" fill="${primary}"/>
  <g transform="translate(700 470)">
    <path d="M0 -70 C -26 -70 -40 -50 -40 -32 C -40 -6 0 26 0 26 C 0 26 40 -6 40 -32 C 40 -50 26 -70 0 -70 Z" fill="${accent}" stroke="${background}" stroke-width="4"/>
    <circle cx="0" cy="-34" r="13" fill="${background}"/>
  </g>
  <rect x="764" y="396" width="300" height="74" rx="10" fill="${background}" stroke="${primary}" stroke-width="3"/>
  <text x="782" y="428" font-family="${serif}" font-size="28" font-weight="700" fill="${ink}">Harbor Table</text>
  <text x="782" y="456" font-family="${sans}" font-size="20" fill="${ink}" opacity="0.8">14 Wharf Row</text>
  <!-- parking -->
  <g transform="translate(352 466)">
    <rect width="40" height="40" rx="6" fill="${primary}"/>
    <text x="20" y="30" text-anchor="middle" font-family="${sans}" font-size="28" font-weight="700" fill="${background}">P</text>
  </g>
  <text x="262" y="540" font-family="${sans}" font-size="18" fill="${ink}" opacity="0.85">Town lot, free after 5 pm</text>
  <!-- labels -->
  <text x="70" y="418" font-family="${sans}" font-size="20" font-weight="700" fill="${ink}" opacity="0.7" letter-spacing="2">WHARF ROW</text>
  <text x="578" y="120" font-family="${sans}" font-size="18" font-weight="700" fill="${ink}" opacity="0.7" letter-spacing="2" transform="rotate(82 578 120)">FERRY STREET</text>
  <text x="250" y="160" font-family="${sans}" font-size="16" fill="${ink}" opacity="0.6" transform="rotate(62 250 160)">Chandler Lane</text>
  <text x="872" y="200" font-family="${sans}" font-size="16" fill="${ink}" opacity="0.6" transform="rotate(80 872 200)">Ropewalk Hill</text>
  <text x="520" y="664" font-family="${sans}" font-size="18" fill="${ink}" opacity="0.75">Town pier and floats</text>
  <text x="482" y="514" text-anchor="middle" font-family="${sans}" font-size="15" fill="${ink}" opacity="0.6">Harbormaster</text>
  <text x="840" y="700" font-family="${serif}" font-size="40" font-style="italic" fill="${primary}" opacity="0.55">Tamsin Harbor</text>
  <text x="1080" y="300" font-family="${sans}" font-size="16" fill="${ink}" opacity="0.6" text-anchor="end">Route 9 to Alder Falls →</text>
  <!-- compass -->
  <g transform="translate(1110 90)">
    <circle r="40" fill="${background}" stroke="${primary}" stroke-width="2"/>
    <path d="M0 -32 L8 0 L0 6 L-8 0 Z" fill="${accent}"/>
    <path d="M0 32 L8 0 L0 -6 L-8 0 Z" fill="${primary}"/>
    <text y="-46" text-anchor="middle" font-family="${sans}" font-size="16" font-weight="700" fill="${ink}">N</text>
  </g>
  <!-- title -->
  <g transform="translate(40 34)">${markSvg(brand, 56)}</g>
  <text x="112" y="72" font-family="${serif}" font-size="30" font-weight="700" fill="${ink}">Finding us in Port Tamsin</text>
  <text x="40" y="772" font-family="${sans}" font-size="16" fill="${ink}" opacity="0.6">Not to scale. Illustration for the Harbor Table sample site.</text>
</svg>`;
  await png(map, 'map-port-tamsin.png', 'Illustrated map of Port Tamsin harbor showing Harbor Table at 14 Wharf Row beside the town pier, with the town parking lot to the west', 'graphic');

  // --- Printable menu card -----------------------------------------------------------
  const itemsDir = path.resolve(mediaDir, '..', 'content', 'items');
  const readItems = (key) => {
    const file = path.join(itemsDir, `${key}.json`);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  };
  const sections = readItems('menu-sections')
    .filter((s) => s.fields.served === 'dinner' || s.fields.served === 'all-day')
    .sort((a, b) => (a.fields.sort_order ?? 0) - (b.fields.sort_order ?? 0));
  const onMenu = (d) =>
    (!d.fields.available_from || d.fields.available_from.slice(0, 10) <= MENU_DATE) &&
    (!d.fields.available_until || d.fields.available_until.slice(0, 10) >= MENU_DATE);
  const dishes = readItems('dishes').filter(onMenu);
  const flags = (f) => [f.vegan ? 'VG' : f.vegetarian ? 'V' : '', f.gluten_free ? 'GF' : '', f.contains_nuts ? 'N' : ''].filter(Boolean).join(' ');

  let y = 290;
  const rows = [];
  for (const s of sections) {
    const list = dishes.filter((d) => d.fields.section === `@menu-sections/${s.id}`).sort((a, b) => (a.fields.sort_order ?? 0) - (b.fields.sort_order ?? 0));
    if (!list.length) continue;
    rows.push(`<text x="450" y="${y}" text-anchor="middle" font-family="${sans}" font-size="18" font-weight="700" letter-spacing="4" fill="${accent}">${esc(s.fields.name.toUpperCase())}</text>`);
    y += 40;
    for (const d of list) {
      const f = d.fields;
      rows.push(`<text x="90" y="${y}" font-family="${serif}" font-size="24" font-weight="700" fill="${ink}">${esc(f.name)}${flags(f) ? `<tspan font-family="${sans}" font-size="14" font-weight="400" fill="${primary}" dx="10">${esc(flags(f))}</tspan>` : ''}</text>`);
      rows.push(`<text x="810" y="${y}" text-anchor="end" font-family="${serif}" font-size="24" fill="${ink}">${f.price}</text>`);
      y += 38;
    }
    y += 22;
  }
  const height = Math.max(1200, y + 140);
  const card = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="${height}" viewBox="0 0 900 ${height}">
  <rect width="900" height="${height}" fill="${background}"/>
  <rect x="30" y="30" width="840" height="${height - 60}" fill="none" stroke="${primary}" stroke-width="3"/>
  <rect x="42" y="42" width="816" height="${height - 84}" fill="none" stroke="${primary}" stroke-width="1"/>
  <g transform="translate(410 70)">${markSvg(brand, 80)}</g>
  <text x="450" y="196" text-anchor="middle" font-family="${serif}" font-size="44" font-weight="700" fill="${ink}">Harbor Table</text>
  <text x="450" y="226" text-anchor="middle" font-family="${sans}" font-size="17" fill="${ink}" opacity="0.7">Dinner · Winter 2026–27</text>
  ${rows.join('\n  ')}
  <text x="450" y="${height - 96}" text-anchor="middle" font-family="${sans}" font-size="15" fill="${ink}" opacity="0.75">V vegetarian · VG vegan · GF gluten-free · N contains nuts</text>
  <text x="450" y="${height - 70}" text-anchor="middle" font-family="${sans}" font-size="15" fill="${ink}" opacity="0.75">Tell your server about any allergy. 14 Wharf Row, Port Tamsin · 207-555-0148</text>
</svg>`;
  await png(card, 'menu-card.png', 'Printable Harbor Table winter dinner menu card listing raw bar, small plates, mains and desserts with prices and dietary marks', 'graphic');
  // --- Menu section cards (one per section, 1200×900) -------------------------------------
  const allDishes = readItems('dishes');
  const sectionMotif = {
    'raw-bar': 'oyster', 'small-plates': 'bowl', mains: 'fish', desserts: 'pie', brunch: 'egg', bar: 'glass',
  };
  for (const s of readItems('menu-sections')) {
    const list = allDishes.filter((d) => d.fields.section === `@menu-sections/${s.id}`).sort((a, b) => (a.fields.sort_order ?? 0) - (b.fields.sort_order ?? 0));
    const shown = list.slice(0, 7);
    const rowH = Math.min(100, 560 / Math.max(shown.length, 1));
    const nameSize = Math.min(64, Math.floor(640 / s.fields.name.length));
    const hours = wrap(s.fields.hours_note ?? '', 34).slice(0, 2);
    const rowsSvg = shown.map((d, i) => {
      const f = d.fields;
      const y = 270 + i * rowH;
      const desc = String(f.description ?? '').replace(/<[^>]+>/g, '');
      const short = desc.length > 70 ? `${desc.slice(0, desc.lastIndexOf(' ', 68))}…` : desc;
      return `<text x="560" y="${y}" font-family="${serif}" font-size="27" font-weight="700" fill="${ink}">${esc(f.name)}${flags(f) ? `<tspan font-family="${sans}" font-size="15" font-weight="700" fill="${accent}" dx="10">${esc(flags(f))}</tspan>` : ''}</text>
  <text x="1120" y="${y}" text-anchor="end" font-family="${serif}" font-size="27" fill="${ink}">${f.price}</text>
  <text x="560" y="${y + 26}" font-family="${sans}" font-size="16" fill="${ink}" opacity="0.65">${esc(short)}</text>`;
    }).join('\n  ');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="${background}"/>
  <rect x="0" y="0" width="480" height="900" fill="${primary}"/>
  <g opacity="0.12" stroke="${background}" fill="none" stroke-width="3">
    ${Array.from({ length: 9 }, (_, i) => `<path d="M-20 ${560 + i * 40} c 40 -24 80 -24 120 0 s 80 24 120 0 s 80 -24 120 0 s 80 24 120 0 s 80 -24 120 0"/>`).join('')}
  </g>
  <g transform="translate(240 300)">${motif(sectionMotif[s.id] ?? 'fish', 1.6)}</g>
  <text x="60" y="610" font-family="${sans}" font-size="18" font-weight="700" letter-spacing="5" fill="${accent}">HARBOR TABLE · MENU</text>
  <text x="60" y="680" font-family="${serif}" font-size="${nameSize}" font-weight="700" fill="${background}">${esc(s.fields.name)}</text>
  ${hours.map((l, k) => `<text x="60" y="${730 + k * 30}" font-family="${sans}" font-size="21" fill="${background}" opacity="0.8">${esc(l)}</text>`).join('')}
  <text x="560" y="150" font-family="${sans}" font-size="16" font-weight="700" letter-spacing="4" fill="${primary}">${esc(`${list.length} ${list.length === 1 ? 'ITEM' : 'ITEMS'} THIS SEASON`)}</text>
  <line x1="560" y1="180" x2="1120" y2="180" stroke="${primary}" stroke-width="2"/>
  <line x1="560" y1="188" x2="1120" y2="188" stroke="${primary}" stroke-width="1"/>
  ${rowsSvg}
  <text x="560" y="852" font-family="${sans}" font-size="15" fill="${ink}" opacity="0.6">V vegetarian · VG vegan · GF gluten-free · N contains nuts</text>
</svg>`;
    await png(svg, `menu-${s.id}.png`, `Harbor Table ${s.fields.name} menu card listing ${shown.map((d) => d.fields.name).slice(0, 3).join(', ')} and more, with prices`, 'graphic');
  }

  // --- Event posters (1200×1500), drawn from content/items/events.json --------------------------------
  const eventMotif = {
    'fall-harvest-supper-2026': 'wheat', 'oyster-shucking-class-november-2026': 'oyster', 'new-years-eve-2026': 'stars',
    'scallop-season-dinner-2027': 'scallop', 'sourdough-class-2027': 'loaf', 'cool-climate-wine-dinner-2027': 'wine',
    'oyster-and-cider-day-2027': 'apple', 'first-asparagus-supper-2027': 'asparagus', 'solstice-clambake-2027': 'sun',
  };
  const palettes = [
    [primary, background, accent], ['#F2E3CF', ink, primary], [ink, background, accent],
  ];
  const fmt = (iso, opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...opts }).format(new Date(iso));
  for (const [i, ev] of readItems('events').entries()) {
    const f = ev.fields;
    const [bg, fg, hi] = ev.id === 'new-years-eve-2026' ? palettes[2] : palettes[i % 2];
    const titleLines = wrap(f.name, 17).slice(0, 3);
    const day = fmt(f.start_date, { weekday: 'long' });
    const date = fmt(f.start_date, { month: 'long', day: 'numeric', year: 'numeric' });
    const time = `${fmt(f.start_date, { hour: 'numeric', minute: '2-digit' })} – ${fmt(f.end_date ?? f.start_date, { hour: 'numeric', minute: '2-digit' })}`;
    const price = f.price ? `$${f.price} per person` : 'Free';
    const status = f.availability === 'SoldOut' ? 'SOLD OUT' : f.event_status === 'EventCancelled' ? 'CANCELLED' : null;
    const ty = 900;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500" viewBox="0 0 1200 1500">
  <rect width="1200" height="1500" fill="${bg}"/>
  <rect x="44" y="44" width="1112" height="1412" fill="none" stroke="${hi}" stroke-width="4"/>
  <rect x="60" y="60" width="1080" height="1380" fill="none" stroke="${fg}" stroke-opacity="0.35" stroke-width="1.5"/>
  <circle cx="600" cy="470" r="300" fill="${hi}" opacity="0.16"/>
  <circle cx="600" cy="470" r="230" fill="${hi}" opacity="0.14"/>
  <g transform="translate(600 470)">${motif(eventMotif[ev.id] ?? 'fish', 3.2, { fg, hi, bg })}</g>
  <g transform="translate(110 118)">${markSvg(brand, 64)}</g>
  <text x="194" y="162" font-family="${serif}" font-size="34" font-weight="700" fill="${fg}">Harbor Table</text>
  <text x="1090" y="162" text-anchor="end" font-family="${sans}" font-size="20" font-weight="700" letter-spacing="4" fill="${hi}">${esc(fmt(f.start_date, { month: 'short', year: 'numeric' }).toUpperCase())}</text>
  ${titleLines.map((l, k) => `<text x="600" y="${ty + k * 92}" text-anchor="middle" font-family="${serif}" font-size="84" font-weight="700" fill="${fg}" letter-spacing="-1">${esc(l)}</text>`).join('\n  ')}
  <line x1="420" y1="${ty + titleLines.length * 92 - 20}" x2="780" y2="${ty + titleLines.length * 92 - 20}" stroke="${hi}" stroke-width="4"/>
  <text x="600" y="${ty + titleLines.length * 92 + 46}" text-anchor="middle" font-family="${sans}" font-size="34" font-weight="700" fill="${fg}">${esc(`${day}, ${date}`)}</text>
  <text x="600" y="${ty + titleLines.length * 92 + 96}" text-anchor="middle" font-family="${sans}" font-size="28" fill="${fg}" opacity="0.85">${esc(`${time} · ${price}`)}</text>
  <text x="600" y="${ty + titleLines.length * 92 + 140}" text-anchor="middle" font-family="${sans}" font-size="24" fill="${fg}" opacity="0.7">${esc(f.location_name ?? '')}</text>
  ${status ? `<g transform="translate(930 330) rotate(12)"><rect x="-150" y="-44" width="300" height="88" rx="10" fill="${hi}"/><text y="16" text-anchor="middle" font-family="${sans}" font-size="40" font-weight="700" letter-spacing="4" fill="${bg}">${status}</text></g>` : ''}
  <text x="600" y="1396" text-anchor="middle" font-family="${sans}" font-size="20" letter-spacing="3" fill="${fg}" opacity="0.6">HARBORTABLE.EXAMPLE/EVENTS</text>
</svg>`;
    await png(svg, `poster-${ev.id}.png`, `Poster for ${f.name}: ${day}, ${date}, ${time}, ${price}${status ? ` (${status.toLowerCase()})` : ''}`, 'graphic');
  }

  /** Simple flat drawings, centered on 0,0 in a roughly 160×160 box. */
  function motif(kind, scale = 1, { fg = background, hi = accent, bg = primary } = {}) {
    const d = {
      oyster: `<path d="M-70 10 C -80 -40 -30 -70 10 -66 C 60 -62 86 -24 74 14 C 62 50 10 66 -24 58 C -54 50 -66 36 -70 10 Z" fill="${fg}"/><path d="M-50 6 C -50 -24 -16 -44 12 -42 C 44 -40 58 -14 52 10 C 44 36 8 44 -16 40 C -38 36 -50 26 -50 6 Z" fill="${hi}" opacity="0.55"/><circle cx="4" cy="0" r="12" fill="${fg}"/><path d="M-62 -2 C -40 -10 -20 -8 0 -2" stroke="${bg}" stroke-width="3" fill="none" opacity="0.4"/>`,
      scallop: `<path d="M0 60 L-76 -20 C -66 -60 -30 -78 0 -78 C 30 -78 66 -60 76 -20 Z" fill="${fg}"/>${[-60, -36, -12, 12, 36, 60].map((x) => `<path d="M0 60 L${x} -70" stroke="${hi}" stroke-width="5"/>`).join('')}<path d="M-22 60 h44 v16 h-44z" fill="${fg}"/>`,
      fish: `<path d="M-80 0 C -50 -44 30 -50 70 0 C 30 50 -50 44 -80 0 Z" fill="${fg}"/><path d="M62 0 L96 -32 L96 32 Z" fill="${fg}"/><circle cx="-46" cy="-8" r="7" fill="${hi}"/><path d="M-20 -30 C -10 -10 -10 10 -20 30" stroke="${hi}" stroke-width="4" fill="none"/>`,
      bowl: `<path d="M-84 -6 H84 C 80 46 40 70 0 70 C -40 70 -80 46 -84 -6 Z" fill="${fg}"/><path d="M-30 -24 C -24 -40 -36 -50 -28 -66 M0 -24 C 6 -40 -6 -50 2 -66 M30 -24 C 36 -40 24 -50 32 -66" stroke="${hi}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
      pie: `<path d="M-84 20 L84 20 L64 60 L-64 60 Z" fill="${fg}"/><path d="M-80 20 C -70 -40 70 -40 80 20 Z" fill="${hi}"/>${[-48, -16, 16, 48].map((x) => `<circle cx="${x}" cy="-6" r="12" fill="${fg}" opacity="0.9"/>`).join('')}`,
      egg: `<ellipse cx="0" cy="8" rx="82" ry="62" fill="${fg}"/><circle cx="8" cy="0" r="30" fill="${hi}"/>`,
      glass: `<path d="M-56 -70 H56 L0 0 Z" fill="${fg}"/><path d="M0 0 V62 M-36 66 H36" stroke="${fg}" stroke-width="8" stroke-linecap="round"/><circle cx="18" cy="-48" r="12" fill="${hi}"/><path d="M30 -88 L18 -48" stroke="${hi}" stroke-width="4"/>`,
      wheat: `${[-40, 0, 40].map((x) => `<g transform="translate(${x} 0) rotate(${x / 4})"><path d="M0 80 V-70" stroke="${fg}" stroke-width="6"/>${[-60, -36, -12, 12].map((y) => `<ellipse cx="-12" cy="${y}" rx="9" ry="18" transform="rotate(-30 -12 ${y})" fill="${hi}"/><ellipse cx="12" cy="${y}" rx="9" ry="18" transform="rotate(30 12 ${y})" fill="${hi}"/>`).join('')}</g>`).join('')}`,
      stars: `${[[0, -10, 44], [-62, 34, 22], [58, 40, 26], [-40, -64, 16], [66, -54, 18]].map(([x, y, r]) => `<path d="M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28} Z" fill="${hi}"/>`).join('')}<path d="M-90 88 C -40 70 40 70 90 88" stroke="${fg}" stroke-width="4" fill="none" opacity="0.6"/>`,
      loaf: `<path d="M-90 40 C -96 -30 -50 -62 0 -62 C 50 -62 96 -30 90 40 Z" fill="${hi}"/><path d="M-90 40 H90 V56 H-90 Z" fill="${fg}"/>${[-44, 0, 44].map((x) => `<path d="M${x - 18} -30 L${x + 18} 6" stroke="${fg}" stroke-width="6" stroke-linecap="round" opacity="0.8"/>`).join('')}`,
      wine: `<path d="M-40 -80 H40 C 44 -30 30 -6 0 -2 C -30 -6 -44 -30 -40 -80 Z" fill="${fg}"/><path d="M-36 -50 H36 C 34 -22 20 -10 0 -8 C -20 -10 -34 -22 -36 -50 Z" fill="${hi}"/><path d="M0 -2 V64 M-34 68 H34" stroke="${fg}" stroke-width="8" stroke-linecap="round"/>`,
      apple: `<path d="M0 -40 C -30 -62 -84 -50 -80 4 C -76 54 -36 80 0 64 C 36 80 76 54 80 4 C 84 -50 30 -62 0 -40 Z" fill="${hi}"/><path d="M0 -40 C 2 -60 8 -74 20 -84" stroke="${fg}" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M8 -66 C 30 -90 56 -76 56 -66 C 40 -56 22 -58 8 -66 Z" fill="${fg}"/>`,
      asparagus: `${[-36, -12, 12, 36].map((x, k) => `<g transform="rotate(${(k - 1.5) * 8})"><path d="M${x} 84 V-50" stroke="${fg}" stroke-width="14" stroke-linecap="round"/><path d="M${x} -76 C ${x + 12} -62 ${x + 10} -48 ${x} -40 C ${x - 10} -48 ${x - 12} -62 ${x} -76 Z" fill="${hi}"/>${[-20, 10, 40].map((y) => `<path d="M${x} ${y} l8 -12" stroke="${hi}" stroke-width="4" stroke-linecap="round"/>`).join('')}</g>`).join('')}<rect x="-56" y="34" width="112" height="16" rx="6" fill="${hi}"/>`,
      sun: `<circle cx="0" cy="-10" r="46" fill="${hi}"/>${Array.from({ length: 12 }, (_, k) => { const a = (k / 12) * Math.PI * 2; return `<path d="M${Math.cos(a) * 60} ${-10 + Math.sin(a) * 60} L${Math.cos(a) * 84} ${-10 + Math.sin(a) * 84}" stroke="${hi}" stroke-width="7" stroke-linecap="round"/>`; }).join('')}<path d="M-96 64 c 16 -12 32 -12 48 0 s 32 12 48 0 s 32 -12 48 0 s 32 12 48 0" stroke="${fg}" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M-80 86 c 16 -12 32 -12 48 0 s 32 12 48 0 s 32 -12 48 0 s 32 12 32 0" stroke="${fg}" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.6"/>`,
    }[kind];
    return `<g transform="scale(${scale})">${d}</g>`;
  }
};
