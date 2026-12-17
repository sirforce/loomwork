/**
 * Halcyon Hart extras, drawn from scratch: mix covers, theme-night art, package and add-on cards, event posters
 * (from content/items/events.json), product shots, gallery stills and press photos of the club scene
 * (halcyon-hart/scene.mjs: the same renderer as the hero video). People appear only as featureless silhouettes;
 * there are no logos or brand names. Video, audio and the press kit come from `pnpm samples:av halcyon-hart`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PALETTES, clubScene, rng } from './halcyon-hart/scene.mjs';

const V = '#7C5CFF';
const A = '#FFB648';
const C = '#3FD4E0';
const M = '#FF4FA8';
const NIGHT = '#0F0C24';

export default async ({ brand, mediaDir, jpg, helpers }) => {
  const { esc, wrap, markSvg, FONTS } = helpers;
  const sans = FONTS.sans;
  const items = (key) => JSON.parse(fs.readFileSync(path.resolve(mediaDir, '..', 'content', 'items', `${key}.json`), 'utf8'));
  const altOf = (key, file) => {
    for (const it of items(key)) for (const [k, v] of Object.entries(it.fields)) if (v === `media:${file}`) return it.fields[`${k}_alt`] ?? it.fields.image_alt ?? '';
    return '';
  };
  const svg = (w, h, body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}<filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter><filter id="g2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter></defs>${body}</svg>`;
  const bg = (w, h, c1, c2) => `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`;
  const grain = (w, h, seed, n = 260) => {
    const r = rng(seed);
    return Array.from({ length: n }, () => `<circle cx="${(r() * w).toFixed(0)}" cy="${(r() * h).toFixed(0)}" r="${(0.6 + r() * 1.6).toFixed(1)}" fill="#fff" opacity="${(0.08 + r() * 0.3).toFixed(2)}"/>`).join('');
  };

  // --- Mix covers (1200×1200): one abstract motif per mood ---------------------------------------------------------
  const covers = {
    'cover-glass-hour.jpg': ['#120A35', '#2B1470', (s) => Array.from({ length: 9 }, (_, i) => `<circle cx="600" cy="640" r="${80 + i * 62}" fill="none" stroke="${i % 2 ? V : C}" stroke-width="${10 - i * 0.8}" opacity="${0.9 - i * 0.08}"/>`).join('') + `<circle cx="600" cy="640" r="70" fill="${A}" filter="url(#g)"/>`],
    'cover-mirrorball-sunday.jpg': ['#2A0A2E', '#5A1550', (s) => {
      let tiles = '';
      for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) if (x * x + y * y <= 36) tiles += `<rect x="${600 + x * 44 - 20}" y="${560 + y * 44 - 20}" width="40" height="40" rx="4" fill="${(x + y) % 3 === 0 ? '#FFE7F3' : (x * y) % 2 ? M : '#B33C8C'}" opacity="${(0.55 + 0.45 * Math.cos((x - 2) * 0.4) * Math.cos((y + 2) * 0.4)).toFixed(2)}"/>`;
      const rays = Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return `<line x1="600" y1="560" x2="${600 + Math.cos(a) * 900}" y2="${560 + Math.sin(a) * 900}" stroke="${i % 2 ? A : M}" stroke-width="6" opacity="0.35" filter="url(#g)"/>`; }).join('');
      return rays + `<circle cx="600" cy="560" r="300" fill="#3B0F3A"/>${tiles}`;
    }],
    'cover-low-tide.jpg': ['#03111C', '#0B3A50', (s) => `<circle cx="820" cy="330" r="110" fill="#E6F7FF" opacity="0.9"/><circle cx="820" cy="330" r="200" fill="#9FE7F0" opacity="0.18" filter="url(#g)"/>` + Array.from({ length: 12 }, (_, i) => `<path d="M0 ${620 + i * 48} C 200 ${590 + i * 48} 400 ${650 + i * 48} 600 ${620 + i * 48} S 1000 ${590 + i * 48} 1200 ${620 + i * 48}" fill="none" stroke="${i % 3 ? C : '#7FE7C4'}" stroke-width="5" opacity="${0.85 - i * 0.06}"/>`).join('')],
    'cover-harbour-lights.jpg': ['#1A0B2E', '#4A1B4F', (s) => `<circle cx="600" cy="640" r="260" fill="${A}"/><circle cx="600" cy="640" r="420" fill="${A}" opacity="0.25" filter="url(#g2)"/><rect x="0" y="700" width="1200" height="500" fill="#24104A"/>` + Array.from({ length: 10 }, (_, i) => `<rect x="${600 - (240 - i * 20)}" y="${730 + i * 34}" width="${(240 - i * 20) * 2}" height="10" rx="5" fill="${A}" opacity="${0.8 - i * 0.07}"/>`).join('') + `<path d="M420 700 L520 400 L520 700 Z M540 700 L540 360 L650 700 Z" fill="#160A26"/><path d="M380 700 H700 L670 740 H410 Z" fill="#160A26"/>`],
    'cover-neon-cassette.jpg': ['#12061A', '#3A0A40', (s) => `<circle cx="600" cy="560" r="240" fill="${M}"/>` + Array.from({ length: 8 }, (_, i) => `<rect x="300" y="${470 + i * 26}" width="600" height="${6 + i}" fill="#12061A"/>`).join('') + `<rect x="0" y="680" width="1200" height="520" fill="#12061A"/>` + Array.from({ length: 13 }, (_, i) => `<line x1="${600 + (i - 6) * 40}" y1="680" x2="${600 + (i - 6) * 260}" y2="1200" stroke="${C}" stroke-width="3" opacity="0.8"/>`).join('') + Array.from({ length: 8 }, (_, i) => `<line x1="0" y1="${690 + i * i * 9}" x2="1200" y2="${690 + i * i * 9}" stroke="${C}" stroke-width="3" opacity="0.8"/>`).join('')],
    'cover-afterglow.jpg': ['#170C2E', '#3A1B4A', (s) => `<circle cx="600" cy="600" r="380" fill="${A}" opacity="0.55" filter="url(#g2)"/><circle cx="480" cy="520" r="240" fill="${V}" opacity="0.6" filter="url(#g2)"/><circle cx="740" cy="700" r="200" fill="${M}" opacity="0.45" filter="url(#g2)"/>` + Array.from({ length: 40 }, (_, i) => `<rect x="${140 + i * 23}" y="${900 - 40 - Math.abs(Math.sin(i * 0.7) * 160)}" width="12" height="${40 + Math.abs(Math.sin(i * 0.7) * 160)}" rx="6" fill="#FFF1DA" opacity="0.85"/>`).join('')],
  };
  const mixTitles = Object.fromEntries(items('mixes').map((m) => [m.fields.cover_image.slice(6), m.fields.title]));
  for (const [file, [c1, c2, draw]] of Object.entries(covers)) {
    const title = mixTitles[file];
    await jpg(svg(1200, 1200, `<rect width="1200" height="1200" fill="url(#bg)"/>${draw()}${grain(1200, 1200, file.length)}<text x="80" y="1100" font-family="${sans}" font-size="76" font-weight="800" fill="#FFFFFF" letter-spacing="-1">${esc(title)}</text><text x="80" y="150" font-family="${sans}" font-size="30" font-weight="700" letter-spacing="8" fill="#FFFFFF" opacity="0.85">HALCYON HART</text>`, bg(1200, 1200, c1, c2)), file, altOf('mixes', file), 'cover');
  }

  // --- Theme nights (1600×1000) -------------------------------------------------------------------------------------
  const themes = {
    'theme-yacht-rock.jpg': ['#2A0E3A', '#FF7A45', `<circle cx="1100" cy="560" r="220" fill="${A}"/><circle cx="1100" cy="560" r="380" fill="${A}" opacity="0.3" filter="url(#g2)"/><rect y="620" width="1600" height="380" fill="#2A1352"/>` + Array.from({ length: 9 }, (_, i) => `<rect x="${1100 - (260 - i * 24)}" y="${650 + i * 36}" width="${(260 - i * 24) * 2}" height="10" rx="5" fill="${A}" opacity="${0.8 - i * 0.08}"/>`).join('') + `<path d="M460 620 L600 200 L600 620 Z M630 620 L630 160 L800 620 Z" fill="#FFF3E6"/><path d="M400 640 H860 L820 700 H440 Z" fill="#140A22"/>`],
    'theme-disco.jpg': ['#1E0626', '#5A1550', `<circle cx="800" cy="420" r="230" fill="#2E0B33"/>` + (() => { let t = ''; for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 25) t += `<rect x="${800 + x * 42 - 19}" y="${420 + y * 42 - 19}" width="38" height="38" rx="4" fill="${(x + y) % 3 === 0 ? '#FFFFFF' : (x * y) % 2 ? M : A}" opacity="${(0.5 + 0.5 * Math.cos((x - 2) * 0.45) * Math.cos((y + 2) * 0.45)).toFixed(2)}"/>`; return t; })() + Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return `<line x1="800" y1="420" x2="${800 + Math.cos(a) * 1100}" y2="${420 + Math.sin(a) * 1100}" stroke="${i % 2 ? A : M}" stroke-width="8" opacity="0.3" filter="url(#g)"/>`; }).join('') + `<line x1="800" y1="0" x2="800" y2="190" stroke="#FFFFFF" stroke-width="4"/>`],
    'theme-eighties-nineties.jpg': ['#12061A', '#3A0A40', `<circle cx="800" cy="520" r="300" fill="${M}"/>` + Array.from({ length: 9 }, (_, i) => `<rect x="420" y="${430 + i * 30}" width="760" height="${5 + i * 1.5}" fill="#12061A"/>`).join('') + `<rect y="640" width="1600" height="360" fill="#12061A"/>` + Array.from({ length: 17 }, (_, i) => `<line x1="${800 + (i - 8) * 40}" y1="640" x2="${800 + (i - 8) * 300}" y2="1000" stroke="${C}" stroke-width="3"/>`).join('') + Array.from({ length: 7 }, (_, i) => `<line x1="0" y1="${650 + i * i * 8}" x2="1600" y2="${650 + i * i * 8}" stroke="${C}" stroke-width="3"/>`).join('') + `<g transform="translate(1180 150) rotate(-8)"><rect width="300" height="190" rx="18" fill="#1F1030" stroke="${A}" stroke-width="5"/><rect x="40" y="40" width="220" height="70" rx="10" fill="${A}" opacity="0.85"/><circle cx="95" cy="140" r="26" fill="none" stroke="${A}" stroke-width="5"/><circle cx="205" cy="140" r="26" fill="none" stroke="${A}" stroke-width="5"/></g>`],
    'theme-house.jpg': ['#0B0A24', '#1C1450', [[520, 500], [1080, 500]].map(([x, y]) => Array.from({ length: 7 }, (_, i) => `<circle cx="${x}" cy="${y}" r="${60 + i * 50}" fill="none" stroke="${i % 2 ? C : V}" stroke-width="${12 - i}" opacity="${0.9 - i * 0.11}"/>`).join('') + `<circle cx="${x}" cy="${y}" r="50" fill="#05040C" stroke="${A}" stroke-width="6"/>`).join('') + `<rect x="380" y="820" width="840" height="12" rx="6" fill="${A}" opacity="0.8" filter="url(#g)"/>`],
  };
  for (const [file, [c1, c2, body]] of Object.entries(themes)) {
    await jpg(svg(1600, 1000, `<rect width="1600" height="1000" fill="url(#bg)"/>${body}${grain(1600, 1000, file.length * 3)}`, bg(1600, 1000, c1, c2)), file, altOf('theme-nights', file), 'illustration');
  }

  // --- Package and add-on cards (1600×1000, 1200×800) ---------------------------------------------------------------
  const scenePng = (t, opts, w, h) => clubScene(t, { ...opts, width: w, height: h });
  const pkgArt = {
    'package-wedding.jpg': () => `<rect width="1600" height="1000" fill="url(#bg)"/>` + Array.from({ length: 4 }, (_, k) => Array.from({ length: 30 }, (_, j) => { const u = j / 29; return `<circle cx="${u * 1600}" cy="${120 + k * 90 + 220 * 4 * u * (1 - u)}" r="${7 + (j % 3)}" fill="#FFD9A0" filter="url(#g)"/><circle cx="${u * 1600}" cy="${120 + k * 90 + 220 * 4 * u * (1 - u)}" r="5" fill="#FFF4E0"/>`; }).join('')).join('') + `<circle cx="720" cy="700" r="120" fill="none" stroke="${A}" stroke-width="22"/><circle cx="880" cy="700" r="120" fill="none" stroke="#FFF1DA" stroke-width="22"/><ellipse cx="800" cy="900" rx="700" ry="90" fill="${V}" opacity="0.35" filter="url(#g2)"/>`,
    'package-corporate.jpg': null,
    'package-private-party.jpg': () => { const r = rng(9); return `<rect width="1600" height="1000" fill="url(#bg)"/>` + Array.from({ length: 140 }, () => { const x = r() * 1600; const y = r() * 1000; const c = [A, M, V, C][Math.floor(r() * 4)]; return `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${(10 + r() * 18).toFixed(0)}" height="${(5 + r() * 8).toFixed(0)}" fill="${c}" transform="rotate(${(r() * 180).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})" opacity="0.9"/>`; }).join('') + `<circle cx="800" cy="500" r="260" fill="${M}" opacity="0.35" filter="url(#g2)"/>`; },
  };
  for (const [file, draw] of Object.entries(pkgArt)) {
    const body = draw ? svg(1600, 1000, draw(), bg(1600, 1000, '#1B0E33', '#3A1240')) : scenePng(5.5, { palette: PALETTES.ocean, skyline: true, crowd: true, booth: false, lasers: false, beams: 6, seed: 21 }, 1600, 900);
    await jpg(body, file, altOf('packages', file), 'illustration');
  }
  const addonGlyph = {
    'addon-lighting.jpg': `<g transform="translate(600 430)">${[-260, -130, 0, 130, 260].map((x, i) => `<path d="M${x - 30} 160 L${x - 140} -260 L${x + 140} -260 L${x + 30} 160 Z" fill="${[V, A, C, M, V][i]}" opacity="0.4" filter="url(#g)"/><rect x="${x - 30}" y="150" width="60" height="50" rx="10" fill="#05040C" stroke="${[V, A, C, M, V][i]}" stroke-width="4"/>`).join('')}</g>`,
    'addon-mc.jpg': `<g transform="translate(600 380)"><circle r="220" fill="${V}" opacity="0.35" filter="url(#g2)"/><rect x="-70" y="-170" width="140" height="210" rx="70" fill="#1A1238" stroke="${A}" stroke-width="8"/>${Array.from({ length: 6 }, (_, i) => `<line x1="-50" y1="${-130 + i * 28}" x2="50" y2="${-130 + i * 28}" stroke="${A}" stroke-width="4" opacity="0.6"/>`).join('')}<path d="M-110 0 a110 110 0 0 0 220 0" fill="none" stroke="${A}" stroke-width="8"/><line x1="0" y1="110" x2="0" y2="230" stroke="${A}" stroke-width="8"/><line x1="-80" y1="230" x2="80" y2="230" stroke="${A}" stroke-width="8" stroke-linecap="round"/></g>`,
    'addon-sax.jpg': `<g transform="translate(600 400)"><circle r="240" fill="${A}" opacity="0.25" filter="url(#g2)"/><path d="M60 -260 L60 80 C60 200 -40 240 -110 190 C-160 150 -150 90 -110 70 L-60 40" fill="none" stroke="${A}" stroke-width="34" stroke-linecap="round"/><path d="M-140 50 L-40 120 L-10 60 Z" fill="${A}"/>${[-200, -150, -100, -50, 0].map((y) => `<circle cx="95" cy="${y}" r="12" fill="#FFF1DA"/>`).join('')}<path d="M60 -260 L130 -300" stroke="${A}" stroke-width="16" stroke-linecap="round"/></g>`,
    'addon-ceremony.jpg': `<g transform="translate(600 420)">${Array.from({ length: 26 }, (_, j) => { const u = j / 25; return `<circle cx="${-560 + u * 1120}" cy="${-300 + 120 * 4 * u * (1 - u)}" r="7" fill="#FFD9A0" filter="url(#g)"/>`; }).join('')}<rect x="-260" y="-80" width="170" height="260" rx="20" fill="#1A1238" stroke="${C}" stroke-width="6"/><circle cx="-175" cy="10" r="50" fill="none" stroke="${C}" stroke-width="6"/><circle cx="-175" cy="110" r="26" fill="none" stroke="${C}" stroke-width="6"/><path d="M100 -40 C 180 -40 180 80 100 80" fill="none" stroke="${A}" stroke-width="8"/><rect x="60" y="-60" width="40" height="40" rx="20" fill="${A}"/><path d="M80 -20 L80 160" stroke="${A}" stroke-width="5"/></g>`,
    'addon-extra-hour.jpg': `<g transform="translate(600 400)"><circle r="250" fill="${V}" opacity="0.3" filter="url(#g2)"/><circle r="210" fill="#140C30" stroke="${V}" stroke-width="12"/>${Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return `<line x1="${Math.cos(a) * 170}" y1="${Math.sin(a) * 170}" x2="${Math.cos(a) * 195}" y2="${Math.sin(a) * 195}" stroke="#FFF1DA" stroke-width="${i % 3 ? 4 : 9}"/>`; }).join('')}<line x1="0" y1="0" x2="0" y2="-140" stroke="${A}" stroke-width="14" stroke-linecap="round"/><line x1="0" y1="0" x2="110" y2="40" stroke="#FFF1DA" stroke-width="10" stroke-linecap="round"/><circle r="14" fill="${A}"/><path d="M150 -150 a210 210 0 0 1 60 150" fill="none" stroke="${A}" stroke-width="12" stroke-linecap="round"/><path d="M210 0 l-28 -26 l40 -4 z" fill="${A}"/></g>`,
  };
  for (const [file, body] of Object.entries(addonGlyph)) {
    await jpg(svg(1200, 800, `<rect width="1200" height="800" fill="url(#bg)"/>${body}${grain(1200, 800, file.length * 7, 160)}`, bg(1200, 800, '#120C2E', '#24124A')), file, altOf('add-ons', file), 'illustration');
  }

  // --- Event posters (1200×1500) --------------------------------------------------------------------------------------
  const themePalette = { 'yacht-rock': PALETTES.sunset, disco: PALETTES.disco, 'eighties-nineties': PALETTES.halcyon, house: PALETTES.ocean };
  const themeIds = Object.fromEntries(items('theme-nights').map((t) => [`@theme-nights/${t.id}`, t.id]));
  const fmt = (iso, o) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...o }).format(new Date(iso));
  for (const [i, ev] of items('events').entries()) {
    const f = ev.fields;
    const theme = themeIds[f.theme_night];
    const pal = themePalette[theme] ?? PALETTES.halcyon;
    const scene = clubScene(2 + i * 1.7, { palette: pal, seed: 31 + i, width: 1200, height: 1500, zoom: 1, crowdRows: 2 })
      .replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
    const lines = wrap(f.name, 15).slice(0, 3);
    const status = f.availability === 'SoldOut' ? 'SOLD OUT' : f.availability === 'LimitedAvailability' ? 'LAST TICKETS' : null;
    const body = `<svg x="-540" y="0" width="2280" height="1300" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">${scene}</svg>
  <rect y="760" width="1200" height="740" fill="${pal.sky[0]}" opacity="0.82"/>
  <rect x="40" y="40" width="1120" height="1420" fill="none" stroke="${pal.beams[1]}" stroke-width="4"/>
  <text x="90" y="140" font-family="${sans}" font-size="30" font-weight="800" letter-spacing="10" fill="#FFFFFF">HALCYON HART</text>
  <text x="1110" y="140" text-anchor="end" font-family="${sans}" font-size="28" font-weight="700" letter-spacing="4" fill="${pal.beams[1]}">${esc(fmt(f.start_date, { month: 'short', day: 'numeric' }).toUpperCase())}</text>
  ${lines.map((l, k) => `<text x="90" y="${890 + k * 104}" font-family="${sans}" font-size="98" font-weight="800" fill="#FFFFFF" letter-spacing="-2">${esc(l)}</text>`).join('')}
  <text x="90" y="${890 + lines.length * 104 + 40}" font-family="${sans}" font-size="36" font-weight="700" fill="${pal.beams[1]}">${esc(`${fmt(f.start_date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`)}</text>
  <text x="90" y="${890 + lines.length * 104 + 92}" font-family="${sans}" font-size="32" fill="#FFFFFF" opacity="0.85">${esc(`${f.location_name} · from $${f.price}`)}</text>
  ${status ? `<g transform="translate(900 300) rotate(10)"><rect x="-170" y="-46" width="340" height="92" rx="12" fill="${pal.beams[1]}"/><text y="16" text-anchor="middle" font-family="${sans}" font-size="38" font-weight="800" letter-spacing="4" fill="#111">${status}</text></g>` : ''}
  <text x="600" y="1420" text-anchor="middle" font-family="${sans}" font-size="20" letter-spacing="3" fill="#FFFFFF" opacity="0.6">A FICTIONAL EVENT ON A LOOMWORK DEMO SITE</text>`;
    await jpg(svg(1200, 1500, body), `poster-${ev.id}.jpg`, f.image_alt, 'poster', 80);
  }

  // --- Products ------------------------------------------------------------------------------------------------------------
  await jpg(svg(1200, 1200, `<rect width="1200" height="1200" fill="#EDE7F7"/><ellipse cx="640" cy="1100" rx="480" ry="40" fill="#000" opacity="0.15" filter="url(#g)"/>
    <circle cx="760" cy="580" r="380" fill="#111"/>${Array.from({ length: 14 }, (_, i) => `<circle cx="760" cy="580" r="${150 + i * 16}" fill="none" stroke="#2A2A2A" stroke-width="2"/>`).join('')}<circle cx="760" cy="580" r="110" fill="${A}"/><circle cx="760" cy="580" r="10" fill="#EDE7F7"/>
    <rect x="160" y="200" width="760" height="760" fill="url(#sl)"/><circle cx="540" cy="640" r="200" fill="${A}"/><rect x="160" y="700" width="760" height="260" fill="#24104A"/>${Array.from({ length: 6 }, (_, i) => `<rect x="${540 - (180 - i * 22)}" y="${730 + i * 30}" width="${(180 - i * 22) * 2}" height="9" rx="4" fill="${A}" opacity="${0.85 - i * 0.12}"/>`).join('')}
    <text x="200" y="290" font-family="${sans}" font-size="40" font-weight="800" fill="#FFFFFF" letter-spacing="2">SUNSET SESSIONS</text><text x="200" y="335" font-family="${sans}" font-size="24" fill="#FFFFFF" opacity="0.85">Halcyon Hart · No. 0417</text>`,
    `<linearGradient id="sl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3A1B6E"/><stop offset="1" stop-color="#C2477A"/></linearGradient>`), 'product-sunset-sessions-vinyl.jpg', 'A record sleeve in violet and amber with a sunset over the sea, the black record sliding out', 'product');
  await jpg(svg(1200, 1200, `<rect width="1200" height="1200" fill="#EDE7F7"/><g transform="translate(600 600) rotate(-6)"><rect x="-420" y="-260" width="840" height="520" rx="36" fill="url(#gc)"/><rect x="-420" y="-30" width="840" height="60" fill="${A}"/>${Array.from({ length: 44 }, (_, i) => `<rect x="${-380 + i * 17.5}" y="${-6 - Math.abs(Math.sin(i * 0.5)) * 80}" width="9" height="${12 + Math.abs(Math.sin(i * 0.5)) * 160}" rx="4" fill="#FFF1DA" opacity="0.8"/>`).join('')}<text x="-370" y="-170" font-family="${sans}" font-size="46" font-weight="800" fill="#FFFFFF">A night with</text><text x="-370" y="-110" font-family="${sans}" font-size="46" font-weight="800" fill="${A}">Halcyon Hart</text><text x="-370" y="210" font-family="${sans}" font-size="28" fill="#FFFFFF" opacity="0.85">Gift voucher · valid 2 years</text></g>`,
    `<linearGradient id="gc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${V}"/><stop offset="1" stop-color="#2B1470"/></linearGradient>`), 'product-night-voucher.jpg', 'A violet gift card with an amber ribbon of sound waves', 'product');

  // --- Gallery and press stills from the club scene -------------------------------------------------------------------------
  const stills = [
    ['gallery-golden-hour.jpg', 3.1, { palette: PALETTES.warm, seed: 41, lasers: false }, 'A crowd in silhouette dancing under warm amber beams'],
    ['gallery-laser-fan.jpg', 9.6, { palette: PALETTES.halcyon, seed: 7 }, 'A fan of cyan lasers over a crowd with hands in the air'],
    ['gallery-ocean-room.jpg', 6.2, { palette: PALETTES.ocean, seed: 13, lasers: false }, 'A crowd in silhouette under cyan and violet beams'],
    ['gallery-disco-floor.jpg', 1.4, { palette: PALETTES.disco, seed: 17, booth: false, lasers: false }, 'A dance floor in silhouette under pink and gold light'],
    ['gallery-barn-lights.jpg', 4.4, { palette: PALETTES.warm, seed: 19, stringLights: true, lasers: false, beams: 4, booth: false }, 'Strings of warm bulbs over a wedding dance floor, guests in silhouette'],
    ['gallery-rooftop.jpg', 7.3, { palette: PALETTES.ocean, seed: 23, skyline: true, lasers: false, beams: 5, booth: false }, 'A rooftop party in silhouette against a city skyline'],
    ['press-booth.jpg', 5.0, { palette: PALETTES.halcyon, seed: 29, zoom: 1.6, lasers: false }, 'Halcyon Hart in silhouette at a booth, beams of light overhead'],
    ['press-crowd.jpg', 10.2, { palette: PALETTES.sunset, seed: 37, booth: false }, 'A crowd in silhouette with hands in the air under amber and pink beams'],
  ];
  for (const [file, t, opts, alt] of stills) await jpg(clubScene(t, { ...opts, width: 1600, height: 900 }), file, alt, 'photo-illustration', 80);

  // Press portrait: the DJ in silhouette, rim-lit, headphones on (1200×1500)
  await jpg(svg(1200, 1500, `<rect width="1200" height="1500" fill="url(#bg)"/>
    <circle cx="420" cy="520" r="420" fill="${V}" opacity="0.55" filter="url(#g2)"/><circle cx="860" cy="760" r="380" fill="${A}" opacity="0.45" filter="url(#g2)"/><circle cx="600" cy="300" r="260" fill="${M}" opacity="0.25" filter="url(#g2)"/>
    ${Array.from({ length: 7 }, (_, i) => `<path d="M${100 + i * 170} -20 L${40 + i * 170 + (i - 3) * 60} 1500 L${200 + i * 170 + (i - 3) * 60} 1500 Z" fill="${[V, A, C, M][i % 4]}" opacity="0.10" filter="url(#g)"/>`).join('')}
    <g fill="#05040C"><path d="M170 1500 C 190 1180 340 1060 600 1050 C 860 1060 1010 1180 1030 1500 Z"/><path d="M520 1060 L520 960 L680 960 L680 1060 Z"/><ellipse cx="600" cy="800" rx="185" ry="225"/>
    <path d="M395 790 a205 225 0 0 1 410 0" fill="none" stroke="#05040C" stroke-width="40"/><rect x="360" y="740" width="80" height="160" rx="36"/><rect x="760" y="740" width="80" height="160" rx="36"/></g>
    <path d="M430 640 a185 225 0 0 1 200 -60" fill="none" stroke="${A}" stroke-width="8" opacity="0.9" filter="url(#g)"/><path d="M430 640 a185 225 0 0 1 200 -60" fill="none" stroke="#FFE2A8" stroke-width="3"/>
    <path d="M800 760 a40 80 0 0 1 0 140" fill="none" stroke="${C}" stroke-width="6" opacity="0.8"/>
    ${grain(1200, 1500, 77, 320)}`, bg(1200, 1500, '#0B0820', '#22103F')), 'press-silhouette.jpg', 'Halcyon Hart in silhouette wearing headphones against violet and amber light', 'photo-illustration', 82);

  // Hands on the decks, from above: a generic controller with no brand, hands in silhouette (1600×1000)
  const pads = Array.from({ length: 16 }, (_, i) => `<rect x="${(i % 4) * 58}" y="${Math.floor(i / 4) * 58}" width="48" height="48" rx="8" fill="${[V, A, C, M][(i + Math.floor(i / 4)) % 4]}" opacity="${i % 3 ? 0.9 : 0.45}"/>`).join('');
  const jog = (x) => `<g transform="translate(${x} 470)"><circle r="230" fill="#16122A" stroke="#2C2650" stroke-width="6"/><circle r="200" fill="#0E0B1E"/>${Array.from({ length: 36 }, (_, i) => { const a = (i / 36) * Math.PI * 2; return `<line x1="${Math.cos(a) * 205}" y1="${Math.sin(a) * 205}" x2="${Math.cos(a) * 222}" y2="${Math.sin(a) * 222}" stroke="${V}" stroke-width="3" opacity="${i % 2 ? 0.9 : 0.3}"/>`; }).join('')}<circle r="70" fill="#1E1840" stroke="${A}" stroke-width="5"/><circle r="8" fill="${A}"/></g>`;
  await jpg(svg(1600, 1000, `<rect width="1600" height="1000" fill="#07061A"/><rect x="60" y="120" width="1480" height="800" rx="40" fill="#110E24" stroke="#2C2650" stroke-width="4"/>
    ${jog(380)}${jog(1220)}<g transform="translate(700 210)">${Array.from({ length: 4 }, (_, i) => `<rect x="${i * 52}" y="0" width="12" height="300" rx="6" fill="#2C2650"/><rect x="${i * 52 - 14}" y="${80 + i * 50}" width="40" height="26" rx="6" fill="${i % 2 ? A : C}"/>`).join('')}<rect x="0" y="340" width="200" height="8" rx="4" fill="#2C2650"/><rect x="${60}" y="326" width="40" height="36" rx="6" fill="#FFF1DA"/></g>
    <g transform="translate(250 770)">${pads}</g><g transform="translate(1110 770)">${pads}</g>
    <g fill="#020107"><path d="M1060 1000 C 1080 820 1120 700 1190 640 C 1230 610 1290 610 1320 650 C 1350 690 1340 760 1300 840 L1260 1000 Z"/><path d="M1180 660 l-40 -70 a18 18 0 0 1 32 -18 l46 70 Z"/><path d="M1225 630 l-20 -100 a18 18 0 0 1 36 -6 l20 100 Z"/><path d="M1275 630 l6 -96 a18 18 0 0 1 36 2 l-6 100 Z"/>
    <path d="M300 1000 C 290 860 300 760 340 700 C 360 660 420 650 450 690 C 470 720 470 780 460 840 L470 1000 Z"/><path d="M350 700 l-10 -90 a18 18 0 0 1 36 -4 l12 90 Z"/><path d="M400 690 l20 -84 a18 18 0 0 1 34 10 l-18 84 Z"/></g>
    <ellipse cx="800" cy="0" rx="900" ry="200" fill="${V}" opacity="0.25" filter="url(#g2)"/>`), 'press-decks.jpg', 'Hands in silhouette over a glowing DJ controller with two jog wheels and coloured pads', 'photo-illustration', 82);
};
