/**
 * Wayfarer Journal: stylized route sketches for the six itineraries, a world map of
 * every destination, and a locator map for each destination. Coastlines and
 * borders come from Natural Earth (public domain) through data/wayfarer-geo.json
 * (see data/build-wayfarer-geo.mjs). These are illustrations, not maps to
 * navigate by. Called by generate-graphics.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GEO = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'wayfarer-geo.json'), 'utf8'));
const SEA = '#D5E4E6';
const LAND = '#EEE6D6';
const ringPath = (ring, project) => `M${ring.map((p) => project(p).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`;

/** Stops in travel order. `by` is how you reach that stop from the previous one. */
const ROUTES = [
  {
    file: 'route-lofoten.png',
    title: 'Lofoten by road and ferry',
    subtitle: '7 days · about 260 km · Norway',
    stops: [
      { name: 'Bodø', lat: 67.28, lng: 14.4 },
      { name: 'Moskenes', lat: 67.9, lng: 13.06, by: 'ferry' },
      { name: 'Å', lat: 67.88, lng: 12.98 },
      { name: 'Reine', lat: 67.93, lng: 13.09 },
      { name: 'Ramberg', lat: 68.09, lng: 13.23 },
      { name: 'Nusfjord', lat: 68.03, lng: 13.35 },
      { name: 'Unstad', lat: 68.27, lng: 13.58 },
      { name: 'Henningsvær', lat: 68.15, lng: 14.2 },
      { name: 'Svolvær', lat: 68.23, lng: 14.57 },
    ],
  },
  {
    file: 'route-dolomites.png',
    title: 'Six days on the Alta Via 1',
    subtitle: '6 days · about 75 km on foot · Italy',
    stops: [
      { name: 'Lago di Braies', lat: 46.694, lng: 12.085 },
      { name: 'Sennes plateau', lat: 46.62, lng: 12.07, by: 'foot' },
      { name: 'Fanes', lat: 46.6, lng: 12.01, by: 'foot' },
      { name: 'Lagazuoi', lat: 46.53, lng: 12.01, by: 'foot' },
      { name: 'Cinque Torri', lat: 46.51, lng: 12.05, by: 'foot' },
      { name: 'Passo Staulanza', lat: 46.42, lng: 12.1, by: 'foot' },
      { name: 'Civetta', lat: 46.39, lng: 12.05, by: 'foot' },
    ],
  },
  {
    file: 'route-kansai.png',
    title: 'Kyoto, Kōya-san and the Kumano Kodo',
    subtitle: '7 days · about 450 km by rail and bus · Japan',
    stops: [
      { name: 'Kyoto', lat: 35.01, lng: 135.77, xy: [0.55, 0] },
      { name: 'Nara', lat: 34.685, lng: 135.805, by: 'rail', xy: [0.62, 0.2] },
      { name: 'Kōya-san', lat: 34.213, lng: 135.585, by: 'rail', xy: [0.38, 0.45] },
      { name: 'Kii-Tanabe', lat: 33.73, lng: 135.38, by: 'rail', xy: [0.02, 0.95] },
      { name: 'Chikatsuyu', lat: 33.78, lng: 135.55, by: 'foot', xy: [0.36, 0.8] },
      { name: 'Hongū', lat: 33.84, lng: 135.77, by: 'foot', xy: [0.78, 0.68] },
      { name: 'Yunomine', lat: 33.81, lng: 135.73, by: 'foot', xy: [0.66, 0.97] },
    ],
  },
  {
    file: 'route-morocco.png',
    title: 'Marrakech to the High Atlas',
    subtitle: '8 days · about 850 km by road · Morocco',
    stops: [
      { name: 'Marrakech', lat: 31.63, lng: -7.99 },
      { name: 'Imlil', lat: 31.14, lng: -7.92 },
      { name: 'Tizi n’Tichka', lat: 31.29, lng: -7.38 },
      { name: 'Aït Benhaddou', lat: 31.05, lng: -7.13 },
      { name: 'Skoura', lat: 31.06, lng: -6.55 },
      { name: 'Dadès Gorge', lat: 31.45, lng: -5.95 },
    ],
    loop: true,
  },
  {
    file: 'route-patagonia.png',
    title: 'The W trek and the southern ice',
    subtitle: '9 days · about 80 km on foot · Chile and Argentina',
    stops: [
      { name: 'Puerto Natales', lat: -51.73, lng: -72.5, xy: [0.42, 1] },
      { name: 'Pudeto', lat: -51.05, lng: -72.98, by: 'bus', xy: [0.5, 0.66] },
      { name: 'Paine Grande', lat: -51.07, lng: -73.11, by: 'ferry', xy: [0.22, 0.62] },
      { name: 'Grey', lat: -50.99, lng: -73.22, by: 'foot', xy: [0.02, 0.42] },
      { name: 'Valle del Francés', lat: -51.02, lng: -72.99, by: 'foot', xy: [0.34, 0.4] },
      { name: 'Central', lat: -50.96, lng: -72.88, by: 'foot', xy: [0.64, 0.46] },
      { name: 'Base Torres', lat: -50.94, lng: -72.94, by: 'foot', xy: [0.56, 0.22] },
      { name: 'El Calafate', lat: -50.34, lng: -72.27, by: 'bus', xy: [0.92, 0] },
      { name: 'Perito Moreno', lat: -50.47, lng: -73.03, by: 'bus', xy: [0.66, 0.02] },
    ],
  },
  {
    file: 'route-new-zealand.png',
    title: 'Fiordland and the deep south',
    subtitle: '10 days · about 1,050 km by road · New Zealand',
    stops: [
      { name: 'Queenstown', lat: -45.03, lng: 168.66 },
      { name: 'Glenorchy', lat: -44.85, lng: 168.39 },
      { name: 'Te Anau', lat: -45.41, lng: 167.72 },
      { name: 'Milford Sound', lat: -44.67, lng: 167.93 },
      { name: 'Manapouri', lat: -45.56, lng: 167.61 },
      { name: 'Curio Bay', lat: -46.66, lng: 169.1 },
      { name: 'Nugget Point', lat: -46.45, lng: 169.81 },
      { name: 'Dunedin', lat: -45.87, lng: 170.5 },
    ],
  },
];

const DESTINATIONS = [
  ['Lofoten', 68.15, 13.75], ['Dolomites', 46.54, 12.1], ['Porto', 41.15, -8.61], ['Isle of Skye', 57.4, -6.2],
  ['Kyoto', 35.01, 135.77], ['Hoi An', 15.88, 108.33], ['Luang Prabang', 19.89, 102.14], ['Marrakech', 31.63, -7.99],
  ['Namib', -24.73, 15.34], ['Torres del Paine', -50.94, -73.0], ['Oaxaca', 17.06, -96.73], ['Fiordland', -44.67, 167.93],
  ['Tasmania', -42.0, 146.6], ['Svalbard', 78.22, 15.65],
];

function routeSvg(route, { colors, esc, FONTS }) {
  const W = 1200, H = 800, pad = { l: 90, r: 260, t: 170, b: 90 };
  const midLat = route.stops.reduce((s, p) => s + p.lat, 0) / route.stops.length;
  const kx = Math.cos((midLat * Math.PI) / 180);
  const xs = route.stops.map((p) => p.lng * kx), ys = route.stops.map((p) => p.lat);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((W - pad.l - pad.r) / (maxX - minX || 1), (H - pad.t - pad.b) / (maxY - minY || 1));
  const ox = pad.l + ((W - pad.l - pad.r) - (maxX - minX) * scale) / 2;
  const oy = pad.t + ((H - pad.t - pad.b) - (maxY - minY) * scale) / 2;
  // Stops with `xy` (0-1 in the drawing box) are placed schematically, where geography would bunch them up
  const pt = (p) => (p.xy ? [pad.l + p.xy[0] * (W - pad.l - pad.r), pad.t + p.xy[1] * (H - pad.t - pad.b)] : [ox + (p.lng * kx - minX) * scale, oy + (maxY - p.lat) * scale]);
  const pts = route.stops.map(pt);
  const segs = [];
  for (let i = 1; i < pts.length; i++) {
    const by = route.stops[i].by ?? 'road';
    const dash = by === 'ferry' ? '4 14' : by === 'foot' ? '14 10' : by === 'rail' ? '22 8' : by === 'bus' ? '2 10' : '';
    segs.push(`<line x1="${pts[i - 1][0].toFixed(1)}" y1="${pts[i - 1][1].toFixed(1)}" x2="${pts[i][0].toFixed(1)}" y2="${pts[i][1].toFixed(1)}" stroke="${colors.primary}" stroke-width="6" stroke-linecap="round" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`);
  }
  if (route.loop) {
    const a = pts[pts.length - 1], b = pts[0];
    segs.push(`<path d="M${a[0].toFixed(1)} ${a[1].toFixed(1)} Q ${((a[0] + b[0]) / 2).toFixed(1)} ${(Math.max(a[1], b[1]) + 90).toFixed(1)} ${b[0].toFixed(1)} ${b[1].toFixed(1)}" fill="none" stroke="${colors.primary}" stroke-width="6" stroke-linecap="round" opacity="0.5"/>`);
  }
  const grid = [];
  for (let x = 40; x < W; x += 80) grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}"/>`);
  for (let y = 40; y < H; y += 80) grid.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}"/>`);
  const stops = pts.map(([x, y], i) => `
    <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="20" fill="${i === 0 ? colors.accent : colors.background}" stroke="${colors.primary}" stroke-width="4"/>
    <text x="${x.toFixed(1)}" y="${(y + 7).toFixed(1)}" text-anchor="middle" font-family="${FONTS.sans}" font-size="19" font-weight="700" fill="${colors.ink}">${i + 1}</text>
    <text x="${(x + 30).toFixed(1)}" y="${(y + 8).toFixed(1)}" font-family="${FONTS.sans}" font-size="22" fill="${colors.ink}" stroke="${colors.background}" stroke-width="6" paint-order="stroke">${esc(route.stops[i].name)}</text>`).join('');
  const legend = [['road', ''], ['on foot', '14 10'], ['rail', '22 8'], ['ferry', '4 14'], ['bus', '2 10']]
    .filter(([k]) => route.stops.some((s, i) => i > 0 && ((s.by ?? 'road') === k || (k === 'on foot' && s.by === 'foot'))))
    .map(([k, d], i) => `<line x1="${W - 230}" y1="${H - 150 + i * 30}" x2="${W - 170}" y2="${H - 150 + i * 30}" stroke="${colors.primary}" stroke-width="6" ${d ? `stroke-dasharray="${d}"` : ''}/><text x="${W - 155}" y="${H - 143 + i * 30}" font-family="${FONTS.sans}" font-size="20" fill="${colors.ink}">${k}</text>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${colors.background}"/>
  <g stroke="${colors.primary}" stroke-width="1" opacity="0.08">${grid.join('')}</g>
  <text x="60" y="78" font-family="${FONTS.serif}" font-size="44" font-weight="700" fill="${colors.ink}">${esc(route.title)}</text>
  <text x="60" y="120" font-family="${FONTS.sans}" font-size="24" fill="${colors.ink}" opacity="0.75">${esc(route.subtitle)}</text>
  ${segs.join('\n  ')}
  ${stops}
  ${legend}
  <text x="60" y="${H - 36}" font-family="${FONTS.sans}" font-size="18" fill="${colors.ink}" opacity="0.6">Route sketch, not to scale for navigation · Wayfarer Journal</text>
</svg>`;
}

function destinationsSvg({ colors, esc, FONTS }) {
  const W = 1600, H = 800;
  const x = (lng) => ((lng + 180) / 360) * W;
  const y = (lat) => ((85 - lat) / 150) * H;
  const grid = [];
  for (let lng = -180; lng <= 180; lng += 30) grid.push(`<line x1="${x(lng)}" y1="0" x2="${x(lng)}" y2="${H}"/>`);
  for (let lat = -60; lat <= 80; lat += 20) grid.push(`<line x1="0" y1="${y(lat)}" x2="${W}" y2="${y(lat)}"/>`);
  const land = GEO.world.map((r) => ringPath(r, ([lng, lat]) => [x(lng), y(Math.max(-60, Math.min(85, lat)))])).join('');
  const dots = DESTINATIONS.map(([name, lat, lng]) => {
    const right = lng < 140;
    return `<circle cx="${x(lng).toFixed(1)}" cy="${y(lat).toFixed(1)}" r="11" fill="${colors.accent}" stroke="${colors.primary}" stroke-width="3"/>
    <text x="${(x(lng) + (right ? 18 : -18)).toFixed(1)}" y="${(y(lat) + 7).toFixed(1)}" text-anchor="${right ? 'start' : 'end'}" font-family="${FONTS.sans}" font-size="22" fill="${colors.ink}" stroke="${colors.background}" stroke-width="6" paint-order="stroke">${esc(name)}</text>`;
  }).join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${SEA}"/>
  <path d="${land}" fill="${LAND}" stroke="${colors.primary}" stroke-opacity="0.35" stroke-width="1.2" fill-rule="evenodd"/>
  <g stroke="${colors.primary}" stroke-width="1.2" opacity="0.14">${grid.join('')}</g>
  <line x1="0" y1="${y(0)}" x2="${W}" y2="${y(0)}" stroke="${colors.primary}" stroke-width="2" opacity="0.3" stroke-dasharray="8 8"/>
  ${dots}
  <text x="40" y="${H - 30}" font-family="${FONTS.sans}" font-size="20" fill="${colors.ink}" opacity="0.6">Wayfarer Journal destinations · coastlines: Natural Earth (public domain)</text>
</svg>`;
}

export default async function wayfarer({ brand, mediaDir, png, helpers }) {
  const ctx = { colors: brand.colors, esc: helpers.esc, FONTS: helpers.FONTS };
  for (const route of ROUTES) {
    await png(routeSvg(route, ctx), route.file, `Route sketch: ${route.title}, ${route.stops.map((s) => s.name).join(' to ')}`, 'map');
  }
  await png(destinationsSvg(ctx), 'map-destinations.png', 'World map of the fourteen Wayfarer Journal destinations, from Lofoten and Svalbard in the north to Torres del Paine and Fiordland in the south', 'map');
  const destinations = JSON.parse(fs.readFileSync(path.join(mediaDir, '..', 'content', 'items', 'destinations.json'), 'utf8'));
  for (const d of destinations) {
    if (!GEO.destinations[d.id]) throw new Error(`No map data for destination "${d.id}": run samples/tools/data/build-wayfarer-geo.mjs`);
    await png(locatorSvg(d, ctx, helpers.wrap), `map-${d.id}.png`, `Locator map of ${d.fields.name}, ${d.fields.country}, with the surrounding coastline and a world map inset`, 'map');
  }
}

const fmtCoord = (lat, lng) => `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(2)}° ${lng >= 0 ? 'E' : 'W'}`;

function locatorSvg(dest, { colors, esc, FONTS }, wrap) {
  const f = dest.fields;
  const { box, polygons } = GEO.destinations[dest.id];
  const W = 1200, H = 900, mx = 40, my = 40, mw = 760, mh = 820;
  // the box was built for this panel's aspect (ASPECT in build-wayfarer-geo.mjs)
  const scale = Math.min(mw / (box[2] - box[0]), mh / (box[3] - box[1]));
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  const project = ([lng, lat]) => [mx + mw / 2 + (lng - cx) * scale, my + mh / 2 - (lat - cy) * scale];
  const home = (f.country ?? '').split('(')[0].trim();
  const shapes = polygons.map((p) => `<path d="${p.rings.map((r) => ringPath(r, project)).join('')}" fill="${p.country === home ? '#E6D8BC' : LAND}" fill-rule="evenodd"/>`).join('');
  const borders = polygons.map((p) => `<path d="${p.rings.map((r) => ringPath(r, project)).join('')}" fill="none"/>`).join('');
  const [px, py] = project([f.longitude, f.latitude]);
  // graticule every 1, 2 or 5 degrees
  const spanLat = mh / scale;
  const step = spanLat > 12 ? 5 : spanLat > 6 ? 2 : 1;
  const grat = [];
  const lng0 = cx - mw / 2 / scale, lng1 = cx + mw / 2 / scale, lat0 = cy - mh / 2 / scale, lat1 = cy + mh / 2 / scale;
  for (let g = Math.ceil(lng0 / step) * step; g <= lng1; g += step) { const [gx] = project([g, 0]); grat.push(`<line x1="${gx.toFixed(1)}" y1="${my}" x2="${gx.toFixed(1)}" y2="${my + mh}"/>`); }
  for (let g = Math.ceil(lat0 / step) * step; g <= lat1; g += step) { const [, gy] = project([0, g]); grat.push(`<line x1="${mx}" y1="${gy.toFixed(1)}" x2="${mx + mw}" y2="${gy.toFixed(1)}"/>`); }
  // scale bar: a round number of km near a fifth of the panel
  const kmPerPx = 111.32 / scale;
  const target = (mw / 5) * kmPerPx;
  const nice = [5, 10, 20, 25, 50, 100, 200, 250, 500].reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
  const barW = nice / kmPerPx;
  // world inset
  const iw = 330, ih = 170, ix = 830, iy = 690;
  const wx = (lng) => ix + ((lng + 180) / 360) * iw;
  const wy = (lat) => iy + ((85 - Math.max(-60, Math.min(85, lat))) / 145) * ih;
  const world = GEO.world.map((r) => ringPath(r, ([lng, lat]) => [wx(lng), wy(lat)])).join('');
  const season = wrap(f.best_season ?? '', 30).slice(0, 5);
  const nameLines = wrap(f.name, 14).slice(0, 2);
  const label = f.name.length > 18 ? f.name.split(' ').slice(-2).join(' ') : f.name;
  const right = px < mx + mw - 300;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><clipPath id="panel"><rect x="${mx}" y="${my}" width="${mw}" height="${mh}" rx="18"/></clipPath><clipPath id="inset"><rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="10"/></clipPath></defs>
  <rect width="${W}" height="${H}" fill="${colors.background}"/>
  <g clip-path="url(#panel)">
    <rect x="${mx}" y="${my}" width="${mw}" height="${mh}" fill="${SEA}"/>
    <g stroke="${colors.primary}" stroke-width="1" opacity="0.18">${grat.join('')}</g>
    ${shapes}
    <g stroke="${colors.primary}" stroke-width="1.4" stroke-opacity="0.55" stroke-linejoin="round">${borders}</g>
    <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="70" fill="${colors.accent}" opacity="0.18"/>
    <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="38" fill="${colors.accent}" opacity="0.22"/>
    <path d="M${px.toFixed(1)} ${py.toFixed(1)} c -6 -14 -22 -24 -22 -40 a 22 22 0 0 1 44 0 c 0 16 -16 26 -22 40 z" fill="${colors.accent}" stroke="${colors.ink}" stroke-width="2.5"/>
    <circle cx="${px.toFixed(1)}" cy="${(py - 40).toFixed(1)}" r="8" fill="${colors.background}"/>
    <text x="${(px + (right ? 34 : -34)).toFixed(1)}" y="${(py - 30).toFixed(1)}" text-anchor="${right ? 'start' : 'end'}" font-family="${FONTS.serif}" font-size="30" font-weight="700" fill="${colors.ink}" stroke="${colors.background}" stroke-width="7" paint-order="stroke">${esc(label)}</text>
    <g transform="translate(${mx + 28} ${my + mh - 40})">
      <rect x="-12" y="-30" width="${(barW + 110).toFixed(0)}" height="50" rx="8" fill="${colors.background}" opacity="0.9"/>
      <rect x="0" y="-6" width="${barW.toFixed(1)}" height="8" fill="${colors.ink}"/><rect x="${(barW / 2).toFixed(1)}" y="-6" width="${(barW / 2).toFixed(1)}" height="8" fill="${colors.background}" stroke="${colors.ink}" stroke-width="1.5"/>
      <text x="${(barW + 12).toFixed(1)}" y="3" font-family="${FONTS.sans}" font-size="18" fill="${colors.ink}">${nice} km</text>
    </g>
  </g>
  <rect x="${mx}" y="${my}" width="${mw}" height="${mh}" rx="18" fill="none" stroke="${colors.primary}" stroke-width="2"/>
  <g transform="translate(${mx + mw - 70} ${my + 70})">
    <circle r="34" fill="${colors.background}" stroke="${colors.primary}" stroke-width="2"/>
    <path d="M0 -26 L7 0 L0 6 L-7 0 Z" fill="${colors.accent}"/><path d="M0 26 L7 0 L0 -6 L-7 0 Z" fill="${colors.primary}"/>
    <text y="-40" text-anchor="middle" font-family="${FONTS.sans}" font-size="16" font-weight="700" fill="${colors.ink}">N</text>
  </g>
  <text x="830" y="86" font-family="${FONTS.sans}" font-size="16" font-weight="700" letter-spacing="3" fill="${colors.accent}">WAYFARER · DESTINATION</text>
  ${nameLines.map((l, i) => `<text x="830" y="${140 + i * 46}" font-family="${FONTS.serif}" font-size="42" font-weight="700" fill="${colors.ink}">${esc(l)}</text>`).join('')}
  <text x="830" y="${150 + nameLines.length * 46}" font-family="${FONTS.sans}" font-size="22" fill="${colors.ink}" opacity="0.8">${esc(f.country ?? '')}</text>
  <text x="830" y="${186 + nameLines.length * 46}" font-family="Menlo, 'Courier New', monospace" font-size="18" fill="${colors.primary}">${fmtCoord(f.latitude, f.longitude)}</text>
  <line x1="830" y1="${216 + nameLines.length * 46}" x2="1160" y2="${216 + nameLines.length * 46}" stroke="${colors.primary}" stroke-opacity="0.3" stroke-width="2"/>
  <text x="830" y="${256 + nameLines.length * 46}" font-family="${FONTS.sans}" font-size="15" font-weight="700" letter-spacing="2" fill="${colors.primary}">BEST TIME TO GO</text>
  ${season.map((l, i) => `<text x="830" y="${288 + nameLines.length * 46 + i * 28}" font-family="${FONTS.sans}" font-size="20" fill="${colors.ink}">${esc(l)}</text>`).join('')}
  ${f.ideal_length_days ? `<text x="830" y="${330 + nameLines.length * 46 + season.length * 28}" font-family="${FONTS.sans}" font-size="15" font-weight="700" letter-spacing="2" fill="${colors.primary}">IDEAL STAY</text><text x="830" y="${362 + nameLines.length * 46 + season.length * 28}" font-family="${FONTS.serif}" font-size="26" font-weight="700" fill="${colors.ink}">${f.ideal_length_days} days</text>` : ''}
  <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="10" fill="${SEA}"/>
  <path d="${world}" fill="${LAND}" stroke="${colors.primary}" stroke-opacity="0.4" stroke-width="0.8" fill-rule="evenodd" clip-path="url(#inset)"/>
  <rect x="${Math.min(wx(lng0), ix + iw - 8).toFixed(1)}" y="${wy(lat1).toFixed(1)}" width="${Math.max(6, wx(lng1) - wx(lng0)).toFixed(1)}" height="${Math.max(6, wy(lat0) - wy(lat1)).toFixed(1)}" fill="none" stroke="${colors.accent}" stroke-width="2.5"/>
  <circle cx="${wx(f.longitude).toFixed(1)}" cy="${wy(f.latitude).toFixed(1)}" r="4" fill="${colors.accent}"/>
  <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="10" fill="none" stroke="${colors.primary}" stroke-opacity="0.5" stroke-width="1.5"/>
  <text x="${ix}" y="${H - 14}" font-family="${FONTS.sans}" font-size="13" fill="${colors.ink}" opacity="0.6">Coastlines and borders: Natural Earth (public domain)</text>
</svg>`;
}
