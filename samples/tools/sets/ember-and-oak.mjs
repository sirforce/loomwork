/**
 * Set-specific graphics for Ember & Oak Coffee: a roast-level chart, a chart of
 * the green coffee prices we paid in 2025, a simple map of the three cafés and a
 * product shot (a labelled bag) for every coffee in content/items/products.json,
 * and an illustration of French presses steeping (ember-and-oak/french-presses.mjs).
 * Called by generate-graphics.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { frenchPressesSvg } from './ember-and-oak/french-presses.mjs';

export default async ({ brand, mediaDir, png, jpg, helpers }) => {
  const { esc, wrap, markSvg, FONTS } = helpers;
  const { primary, accent, background, ink } = brand.colors;
  const serif = FONTS.serif;
  const sans = FONTS.sans;

  // --- Roast levels -------------------------------------------------------------------
  const levels = [
    { name: 'Light', temp: '203–207 °C', note: 'Bright, floral, tea-like', color: '#B07A47', example: 'Guji Highlands' },
    { name: 'Medium-light', temp: '208–212 °C', note: 'Sweet, juicy, balanced', color: '#8E5A33', example: 'Huila Los Arrayanes' },
    { name: 'Medium', temp: '213–218 °C', note: 'Caramel, chocolate, round', color: '#6F4126', example: 'Foundry Espresso' },
    { name: 'Medium-dark', temp: '219–224 °C', note: 'Heavy body, bittersweet', color: '#4F2B19', example: 'Kerinci Lembah Hijau' },
    { name: 'Dark', temp: '225 °C +', note: 'Smoky, roasty, low acidity', color: '#2C1810', example: 'We rarely go here' },
  ];
  const bean = (cx, cy, color) => `
    <g transform="translate(${cx} ${cy}) rotate(-28)">
      <ellipse rx="62" ry="88" fill="${color}"/>
      <ellipse rx="62" ry="88" fill="url(#shine)"/>
      <path d="M0 -78 C 22 -40, -22 0, 6 40 S -8 70, 0 80" fill="none" stroke="${background}" stroke-opacity="0.55" stroke-width="7" stroke-linecap="round"/>
    </g>`;
  const colW = 1440 / levels.length;
  const roastSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
  <defs>
    <radialGradient id="shine" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="bar" x1="0" x2="1"><stop offset="0" stop-color="#C79A6B"/><stop offset="1" stop-color="#24140C"/></linearGradient>
  </defs>
  <rect width="1600" height="900" fill="${background}"/>
  <text x="80" y="96" font-family="${serif}" font-size="54" font-weight="700" fill="${ink}">Roast levels at Ember &amp; Oak</text>
  <text x="80" y="146" font-family="${sans}" font-size="28" fill="${ink}" opacity="0.75">Bean temperature when we drop the batch, and what it does to the cup</text>
  ${levels
    .map((l, i) => {
      const cx = 80 + colW * i + colW / 2;
      return `${bean(cx, 330, l.color)}
  <text x="${cx}" y="500" text-anchor="middle" font-family="${serif}" font-size="34" font-weight="700" fill="${ink}">${esc(l.name)}</text>
  <text x="${cx}" y="545" text-anchor="middle" font-family="${sans}" font-size="26" fill="${primary}" font-weight="700">${esc(l.temp)}</text>
  <text x="${cx}" y="585" text-anchor="middle" font-family="${sans}" font-size="22" fill="${ink}" opacity="0.8">${esc(l.note)}</text>
  <text x="${cx}" y="620" text-anchor="middle" font-family="${sans}" font-size="20" font-style="italic" fill="${ink}" opacity="0.6">${esc(l.example)}</text>`;
    })
    .join('\n  ')}
  <rect x="80" y="690" width="1440" height="26" rx="13" fill="url(#bar)"/>
  <line x1="${80 + 1440 * 0.04}" y1="672" x2="${80 + 1440 * 0.04}" y2="736" stroke="${accent}" stroke-width="5"/>
  <text x="${80 + 1440 * 0.04}" y="772" font-family="${sans}" font-size="22" fill="${ink}">First crack ≈ 196 °C</text>
  <line x1="${80 + 1440 * 0.79}" y1="672" x2="${80 + 1440 * 0.79}" y2="736" stroke="${accent}" stroke-width="5"/>
  <text x="${80 + 1440 * 0.79}" y="772" text-anchor="middle" font-family="${sans}" font-size="22" fill="${ink}">Second crack ≈ 224 °C</text>
  <text x="80" y="850" font-family="${sans}" font-size="20" fill="${ink}" opacity="0.6">Temperatures from our 15-kilo drum roaster's bean probe. Other roasters read differently; compare colour and taste, not numbers.</text>
</svg>`;
  await png(roastSvg, 'roast-levels.png', 'Chart of five roast levels from light to dark, with bean colour, drop temperature and flavour for each', 'illustration');

  // --- Green coffee prices 2025 -------------------------------------------------------------
  const prices = [
    { name: 'Nyeri Kiamuthi (Kenya)', usd: 6.4 },
    { name: 'Lantern Decaf (Colombia)', usd: 5.15 },
    { name: 'Guji Highlands (Ethiopia)', usd: 4.95 },
    { name: 'Tarrazú Quebrada Alta (Costa Rica)', usd: 4.7 },
    { name: 'Kerinci Lembah Hijau (Sumatra)', usd: 4.2 },
    { name: 'Huila Los Arrayanes (Colombia)', usd: 4.1 },
    { name: 'Huehuetenango Flor de Cumbre', usd: 4.05 },
    { name: 'Cerrado Boa Vista (Brazil)', usd: 3.55 },
  ];
  const x0 = 560;
  const scale = 140; // px per dollar
  const rowH = 74;
  const top = 200;
  const cLow = 2.8;
  const cHigh = 4.3;
  const priceSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
  <rect width="1600" height="900" fill="${background}"/>
  <text x="80" y="96" font-family="${serif}" font-size="52" font-weight="700" fill="${ink}">What we paid for green coffee in 2025</text>
  <text x="80" y="144" font-family="${sans}" font-size="27" fill="${ink}" opacity="0.75">Free-on-board price per pound, US dollars, against the commodity market's range for the year</text>
  <rect x="${x0 + cLow * scale}" y="${top - 20}" width="${(cHigh - cLow) * scale}" height="${prices.length * rowH + 10}" fill="${ink}" opacity="0.08"/>
  <text x="${x0 + ((cLow + cHigh) / 2) * scale}" y="${top + prices.length * rowH + 30}" text-anchor="middle" font-family="${sans}" font-size="21" fill="${ink}" opacity="0.7">Commodity market range, $2.80–$4.30</text>
  ${prices
    .map((p, i) => {
      const y = top + i * rowH;
      return `<text x="${x0 - 24}" y="${y + 33}" text-anchor="end" font-family="${sans}" font-size="25" fill="${ink}">${esc(p.name)}</text>
  <rect x="${x0}" y="${y + 6}" width="${p.usd * scale}" height="40" rx="6" fill="${i % 2 ? accent : primary}"/>
  <text x="${x0 + p.usd * scale + 14}" y="${y + 35}" font-family="${sans}" font-size="25" font-weight="700" fill="${ink}">$${p.usd.toFixed(2)}</text>`;
    })
    .join('\n  ')}
  <line x1="${x0}" y1="${top - 20}" x2="${x0}" y2="${top + prices.length * rowH - 10}" stroke="${ink}" stroke-width="2"/>
  <text x="80" y="850" font-family="${sans}" font-size="21" fill="${ink}" opacity="0.65">Not shown: Boquete Gesha (Panama), a 60 kg auction lot at $27.00 per pound.</text>
</svg>`;
  await png(priceSvg, 'green-prices-2025.png', 'Bar chart of the price per pound Ember & Oak paid for eight green coffees in 2025, from $3.55 to $6.40, all at or above the commodity market range', 'illustration');

  // --- Café map ---------------------------------------------------------------------------
  const cafes = [
    { name: 'Foundry Street', sub: 'Roastery café · 418 Foundry St', lat: 44.0582, lng: -121.3153 },
    { name: 'Millrace', sub: 'River path · 27 Millrace Ln', lat: 44.0631, lng: -121.3089 },
    { name: 'Juniper Hill', sub: 'Drive-up · 2210 Juniper Ridge Rd', lat: 44.0517, lng: -121.3402 },
  ];
  const W = 1600;
  const H = 1000;
  const toX = (lng) => ((lng + 121.352) / 0.056) * W;
  const toY = (lat) => H - ((lat - 44.044) / 0.026) * H;
  const streets = [];
  for (let x = 40; x < W; x += 110) streets.push(`<line x1="${x}" y1="0" x2="${x + 60}" y2="${H}" stroke="#fff" stroke-width="${x % 330 === 40 ? 10 : 5}"/>`);
  for (let y = 30; y < H; y += 100) streets.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y - 40}" stroke="#fff" stroke-width="${y % 300 === 30 ? 10 : 5}"/>`);
  const pin = (c) => {
    const x = Math.round(toX(c.lng));
    const y = Math.round(toY(c.lat));
    const left = x > W - 520;
    return `<g transform="translate(${x} ${y})">
    <path d="M0 0 C -26 -34, -34 -48, -34 -66 A 34 34 0 1 1 34 -66 C 34 -48, 26 -34, 0 0 Z" fill="${primary}" stroke="${background}" stroke-width="4"/>
    <circle cy="-66" r="13" fill="${accent}"/>
    <rect x="${left ? -470 : 48}" y="-112" width="420" height="92" rx="14" fill="${background}" stroke="${primary}" stroke-width="3"/>
    <text x="${left ? -446 : 72}" y="-72" font-family="${serif}" font-size="34" font-weight="700" fill="${ink}">${esc(c.name)}</text>
    <text x="${left ? -446 : 72}" y="-38" font-family="${sans}" font-size="22" fill="${ink}" opacity="0.75">${esc(c.sub)}</text>
  </g>`;
  };
  const mapSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#EDE3D3"/>
  <g opacity="0.9">${streets.join('')}</g>
  <g transform="translate(-190 0)"><path d="M1250 -20 C 1150 180, 1200 300, 1060 420 S 820 640, 900 780 S 1000 960, 880 1040" fill="none" stroke="#9CC3C9" stroke-width="70" stroke-linecap="round"/>
  <path d="M1250 -20 C 1150 180, 1200 300, 1060 420 S 820 640, 900 780 S 1000 960, 880 1040" fill="none" stroke="#B9D7DB" stroke-width="40" stroke-linecap="round"/></g>
  <rect x="120" y="640" width="300" height="200" rx="30" fill="#C9D8B6"/>
  <text x="270" y="750" text-anchor="middle" font-family="${sans}" font-size="24" fill="${ink}" opacity="0.55">West Hills Park</text>
  <text x="640" y="880" font-family="${sans}" font-size="26" font-style="italic" fill="#3E6E76" transform="rotate(-70 640 880)">Cedar River</text>
  ${cafes.map(pin).join('\n  ')}
  <g transform="translate(60 60)">
    <rect width="380" height="96" rx="14" fill="${background}" opacity="0.95"/>
    <text x="24" y="44" font-family="${serif}" font-size="32" font-weight="700" fill="${ink}">Ember &amp; Oak cafés</text>
    <text x="24" y="78" font-family="${sans}" font-size="22" fill="${ink}" opacity="0.7">Cedar Falls, Oregon · not to scale</text>
  </g>
</svg>`;
  await png(mapSvg, 'cafes-map.png', 'Illustrated map of Cedar Falls showing the Foundry Street, Millrace and Juniper Hill cafés', 'illustration');
  // --- Product shots: one coffee bag per product, from content/items/products.json --------------
  const products = JSON.parse(fs.readFileSync(path.resolve(mediaDir, '..', 'content', 'items', 'products.json'), 'utf8'));
  const LABEL = {
    'guji-highlands': '#C8902F', 'huila-los-arrayanes': '#B5483A', 'nyeri-kiamuthi': '#5B2A4E', 'cerrado-boa-vista': '#7A5230',
    'huehuetenango-flor-de-cumbre': '#8E3B46', 'tarrazu-quebrada-alta': '#C97B2E', 'kerinci-lembah-hijau': '#3F5A3A', 'boquete-gesha': '#2F6F73',
    'winter-hearth-blend': primary, 'foundry-espresso': '#B0452A', 'daybreak-blend': '#D98A2B', 'lantern-decaf': '#2E4A6B',
  };
  const BAG = { 'boquete-gesha': '#1F1B19', 'foundry-espresso': '#2B211C', 'lantern-decaf': '#E9E2D6' };
  const ROAST = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'];
  const KIND = { 'single-origin': 'Single origin', blend: 'House blend', limited: 'Limited release', decaf: 'Decaf' };
  for (const [n, item] of products.entries()) {
    const f = item.fields;
    // Coffees only: brewing equipment in the shop has photos, not bags
    if (!f.kind || !f.roast_level) continue;
    const label = LABEL[item.id] ?? primary;
    const bag = BAG[item.id] ?? '#C9A57C';
    const darkBag = ['#1F1B19', '#2B211C'].includes(bag);
    const seam = darkBag ? '#000000' : '#8C6A45';
    const nameLines = wrap(f.name.replace(/ \(limited\)$/, ''), 12).slice(0, 3);
    const nameSize = Math.min(nameLines.length > 2 ? 44 : 52, Math.floor(364 / (Math.max(...nameLines.map((l) => l.length)) * 0.64)));
    const r = ROAST.indexOf(f.roast_level);
    const notes = (f.tasting_notes ?? []).join(' · ');
    const origin = f.kind === 'blend' ? f.origin_country : `${f.region}, ${f.origin_country}`;
    const originLines = wrap(origin, 34).slice(0, nameLines.length > 2 ? 1 : 2);
    // label is 420 wide, centred on x=600
    const lx = 390, ly = 470, lw = 420, lh = 520;
    const beanAt = (x, y, rot, c) => `<g transform="translate(${x} ${y}) rotate(${rot})"><ellipse rx="22" ry="30" fill="${c}"/><path d="M0 -26 C 8 -12 -8 0 2 14 S -3 24 0 28" fill="none" stroke="#000" stroke-opacity="0.35" stroke-width="3" stroke-linecap="round"/></g>`;
    const beanColor = ['#9C6B43', '#7E5232', '#5E3A22', '#43281A', '#2C1810'][Math.max(0, r)];
    const beans = [[300, 1092, -20], [352, 1112, 30], [858, 1098, 10], [905, 1080, -40], [946, 1112, 60], [260, 1120, 75]].map(([x, y, a]) => beanAt(x, y, a, beanColor)).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
  <defs>
    <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${background}"/><stop offset="1" stop-color="#EFE3D0"/></linearGradient>
    <linearGradient id="bagShade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.18"/><stop offset="0.18" stop-color="#000" stop-opacity="0"/><stop offset="0.8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.22"/></linearGradient>
    <radialGradient id="floorShadow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#3A2618" stop-opacity="0.35"/><stop offset="1" stop-color="#3A2618" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#wall)"/>
  <rect y="1010" width="1200" height="190" fill="#E6D5BC"/>
  <ellipse cx="600" cy="1060" rx="360" ry="44" fill="url(#floorShadow)"/>
  <!-- bag body -->
  <path d="M300 300 L900 300 L930 1040 Q600 1066 270 1040 Z" fill="${bag}"/>
  <path d="M300 300 L900 300 L930 1040 Q600 1066 270 1040 Z" fill="url(#bagShade)"/>
  <!-- folded top with tin tie -->
  <path d="M300 300 L320 150 L880 150 L900 300 Z" fill="${bag}"/>
  <path d="M300 300 L320 150 L880 150 L900 300 Z" fill="#000" opacity="0.08"/>
  <rect x="300" y="236" width="600" height="22" fill="${seam}" opacity="0.55"/>
  <rect x="290" y="226" width="620" height="16" rx="6" fill="${darkBag ? '#8A8A8A' : '#B8B2A6'}"/>
  ${Array.from({ length: 30 }, (_, i) => `<path d="M${330 + i * 18} 150 v24" stroke="${seam}" stroke-opacity="0.35" stroke-width="3"/>`).join('')}
  <!-- one-way valve -->
  <circle cx="600" cy="390" r="26" fill="#000" opacity="${darkBag ? 0.35 : 0.12}"/><circle cx="600" cy="390" r="12" fill="#000" opacity="0.2"/>
  <!-- label -->
  <rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" rx="10" fill="#FBF7EF"/>
  <rect x="${lx}" y="${ly}" width="${lw}" height="118" rx="10" fill="${label}"/>
  <rect x="${lx}" y="${ly + 100}" width="${lw}" height="18" fill="${label}"/>
  <g transform="translate(${lx + 24} ${ly + 22})">${markSvg(brand, 72)}</g>
  <text x="${lx + 112}" y="${ly + 56}" font-family="${serif}" font-size="30" font-weight="700" fill="#FBF7EF">Ember &amp; Oak</text>
  <text x="${lx + 112}" y="${ly + 88}" font-family="${sans}" font-size="17" font-weight="700" letter-spacing="3" fill="#FBF7EF" opacity="0.9">${esc((KIND[f.kind] ?? f.kind).toUpperCase())}</text>
  ${nameLines.map((l, i) => `<text x="${lx + 28}" y="${ly + 180 + i * (nameSize + 6)}" font-family="${serif}" font-size="${nameSize}" font-weight="700" fill="${ink}">${esc(l)}</text>`).join('')}
  ${originLines.map((l, i) => `<text x="${lx + 28}" y="${ly + 196 + nameLines.length * (nameSize + 6) + i * 28}" font-family="${sans}" font-size="21" fill="${ink}" opacity="0.75">${esc(l)}</text>`).join('')}
  <line x1="${lx + 28}" y1="${ly + 380}" x2="${lx + lw - 28}" y2="${ly + 380}" stroke="${ink}" stroke-opacity="0.2" stroke-width="2"/>
  <text x="${lx + 28}" y="${ly + 414}" font-family="${sans}" font-size="16" font-weight="700" letter-spacing="2" fill="${label}">ROAST</text>
  ${ROAST.map((_, i) => `<circle cx="${lx + 120 + i * 30}" cy="${ly + 408}" r="10" fill="${i <= r ? label : 'none'}" stroke="${label}" stroke-width="2.5"/>`).join('')}
  <text x="${lx + lw - 28}" y="${ly + 414}" text-anchor="end" font-family="${sans}" font-size="16" fill="${ink}" opacity="0.75">${esc(f.process.replace(/-/g, ' '))}</text>
  <text x="${lx + 28}" y="${ly + 452}" font-family="${serif}" font-size="20" font-style="italic" fill="${ink}">${esc(notes.length > 40 ? notes.slice(0, notes.lastIndexOf(' · ', 40)) : notes)}</text>
  <text x="${lx + 28}" y="${ly + 494}" font-family="${sans}" font-size="17" font-weight="700" fill="${ink}" opacity="0.8">${f.bag_grams} g · whole bean</text>
  <text x="${lx + lw - 28}" y="${ly + 494}" text-anchor="end" font-family="${sans}" font-size="17" fill="${ink}" opacity="0.6">${esc(f.sku ?? '')}</text>
  ${beans}
</svg>`;
    await png(svg, `bag-${item.id}.png`, `A ${f.bag_grams} g bag of Ember & Oak ${f.name.replace(/ \(limited\)$/, '')} with a ${f.roast_level} roast label and tasting notes of ${(f.tasting_notes ?? []).join(', ')}`, 'product');
    void n;
  }

  // --- French presses (the brew guide's hero and the shop category) ------------------------
  await jpg(frenchPressesSvg(), 'french-press-row.jpg', 'Illustration of three French presses steeping on a wooden café counter', 'illustration');
};
