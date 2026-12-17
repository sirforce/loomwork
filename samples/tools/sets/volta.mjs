/**
 * Volta graphics: everything the product-launch demo shows of the Volta One, rendered from the 3D model in
 * ../lib/volta-bike.mjs. Run with `pnpm samples:graphics volta` (called by generate-graphics.mjs).
 *
 * - hero layers: sky, city, road (transparent) and the bike in every colourway (transparent), for the parallax hero
 * - exploded view: one transparent layer per part on a shared canvas, with alignment metadata in generated.json
 * - spin sequence: 36 frames, 10° apart, for the scroll scrubber
 * - colourway side renders, detail close-ups, story renders (sketch, blueprint, prototype), accessory and feature
 *   illustrations
 *
 * Budgets: images at most 1600 px and 350 KB; spin frames are 960 × 600.
 */
import * as B from '../lib/volta-bike.mjs';

export const COLOUR_ORDER = ['ember', 'graphite', 'glacier', 'moss'];
export const SPIN_FRAMES = 36;
export const spinFile = (i) => `spin-${String(i + 1).padStart(2, '0')}.webp`;

/** Camera for the exploded-view layers (shared, so the layers line up). */
export const EXPLODE_CAMERA = { width: 1400, height: 960, scale: 0.6, ground: 0.8, angle: 0 };

/** Close-ups: a point of the bike (mm), the angle, and how many millimetres the 1200 px frame spans. */
const DETAILS = {
  motor: { at: [455, 300], angle: -10, span: 560, alt: 'Close-up of the Volta One mid-drive motor housing around the bottom bracket, with the belt sprocket' },
  battery: { at: [720, 520], angle: -14, span: 720, alt: 'Close-up of the battery slab sitting flush under the down tube, with its key lock and accent stripe' },
  belt: { at: [120, 330], angle: 8, span: 560, alt: 'Close-up of the carbon belt wrapping the rear sprocket and the cast six-spoke rear wheel' },
  cockpit: { at: [950, 925], angle: -24, span: 520, alt: 'Close-up of the cockpit: the flat bar, grips and the ride display set into the top tube' },
  light: { at: [1040, 790], angle: -20, span: 460, alt: 'Close-up of the integrated headlight at the front of the head tube, glowing warm white' },
  frame: { at: [380, 770], angle: -6, span: 540, alt: 'Close-up of the seat cluster, where the top tube curves into the seat stays, with the rear light' },
  wheel: { at: [1130, 360], angle: -12, span: 640, alt: 'Close-up of the front wheel hub with its 180 mm brake rotor and hydraulic caliper' },
};

const studio = (w, h, opts) => B.studioBackground(w, h, opts);

function accessorySvg(kind, accent) {
  const bg = `<defs><radialGradient id="bg" cx="0.5" cy="0.55" r="0.7"><stop offset="0" stop-color="#f4f1ec"/><stop offset="1" stop-color="#d9d4cc"/></radialGradient><filter id="s"><feGaussianBlur stdDeviation="12"/></filter></defs><rect width="1000" height="800" fill="url(#bg)"/><ellipse cx="500" cy="690" rx="300" ry="26" fill="#000" opacity="0.18" filter="url(#s)"/>`;
  const shapes = {
    pannier: `<rect x="300" y="210" width="400" height="470" rx="46" fill="#2b2f36"/><rect x="300" y="210" width="400" height="190" rx="46" fill="#3a3f48"/><rect x="300" y="520" width="400" height="22" fill="${accent}"/><rect x="380" y="330" width="34" height="150" rx="10" fill="#1d2025"/><rect x="586" y="330" width="34" height="150" rx="10" fill="#1d2025"/><path d="M350 210v-70h300v70" fill="none" stroke="#1d2025" stroke-width="26" stroke-linejoin="round"/><rect x="430" y="120" width="140" height="44" rx="14" fill="#1d2025"/>`,
    lock: `<path d="M360 470V300a140 140 0 0 1 280 0v170" fill="none" stroke="#9aa3ad" stroke-width="54" stroke-linecap="round"/><path d="M360 470V300a140 140 0 0 1 280 0v170" fill="none" stroke="#d7dde3" stroke-width="12" stroke-linecap="round" transform="translate(-10 -8)" opacity="0.6"/><rect x="270" y="450" width="460" height="130" rx="40" fill="#2b2f36"/><rect x="270" y="450" width="460" height="40" rx="20" fill="#3a3f48"/><circle cx="500" cy="530" r="22" fill="${accent}"/><rect x="494" y="520" width="12" height="26" rx="4" fill="#2b2f36"/>`,
    charger: `<rect x="280" y="300" width="300" height="250" rx="34" fill="#2b2f36"/><rect x="280" y="300" width="300" height="70" rx="30" fill="#3a3f48"/><circle cx="530" cy="480" r="12" fill="#5cf08a"/><path d="M580 430c120 0 120 120 40 120s-80 110 60 110h90" fill="none" stroke="#1d2025" stroke-width="18" stroke-linecap="round"/><rect x="760" y="635" width="70" height="50" rx="10" fill="#1d2025"/><rect x="830" y="648" width="30" height="8" fill="#9aa3ad"/><rect x="830" y="664" width="30" height="8" fill="#9aa3ad"/><path d="M280 460c-80 0-90 120-30 160" fill="none" stroke="#1d2025" stroke-width="16" stroke-linecap="round"/><rect x="215" y="610" width="70" height="60" rx="14" fill="${accent}"/>`,
    rack: `<path d="M220 360h560" stroke="#3a3f48" stroke-width="26" stroke-linecap="round"/><path d="M240 400h520" stroke="#2b2f36" stroke-width="18" stroke-linecap="round"/><path d="M300 360l-40 300M460 360l-20 300M700 360l60 300" stroke="#2b2f36" stroke-width="20" stroke-linecap="round"/><path d="M260 660h500" stroke="#2b2f36" stroke-width="16" stroke-linecap="round"/><path d="M760 360l90-110" stroke="#2b2f36" stroke-width="18" stroke-linecap="round"/><rect x="230" y="345" width="120" height="14" rx="7" fill="${accent}"/><circle cx="300" cy="360" r="10" fill="#9aa3ad"/><circle cx="700" cy="360" r="10" fill="#9aa3ad"/>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="800" viewBox="0 0 1000 800">${bg}${shapes[kind]}</svg>`;
}

function assistCurveSvg(brand) {
  const { primary, accent } = brand.colors;
  const W = 1200;
  const H = 800;
  const x0 = 150;
  const y0 = 660;
  const w = 960;
  const h = 520;
  const curve = (gain, max) => {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const v = Math.min(max, gain * (1 - Math.exp(-3.2 * t)));
      pts.push(`${(x0 + t * w).toFixed(1)} ${(y0 - v * h).toFixed(1)}`);
    }
    return `M${pts.join('L')}`;
  };
  const modes = [
    ['Boost', 1.0, 0.95, accent],
    ['Tour', 0.72, 0.7, primary],
    ['Eco', 0.42, 0.4, '#5cf08a'],
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#101318"/>
${[0.25, 0.5, 0.75, 1].map((f) => `<line x1="${x0}" x2="${x0 + w}" y1="${y0 - f * h}" y2="${y0 - f * h}" stroke="#2a2f38" stroke-width="2"/>`).join('')}
<line x1="${x0}" y1="${y0}" x2="${x0 + w}" y2="${y0}" stroke="#6b7380" stroke-width="3"/><line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 - h}" stroke="#6b7380" stroke-width="3"/>
${modes.map(([name, gain, max, color], i) => `<path d="${curve(gain, max)}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"/><text x="${x0 + w - 10}" y="${y0 - max * h - 18 + i * 4}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="34" font-weight="700" fill="${color}">${name}</text>`).join('')}
<text x="${x0 + w / 2}" y="${y0 + 70}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="30" fill="#c9d0da">How hard you pedal</text>
<text transform="translate(${x0 - 70} ${y0 - h / 2}) rotate(-90)" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="30" fill="#c9d0da">Motor support</text>
</svg>`;
}

function rangeMapSvg(brand) {
  const r = B.rng(41);
  const W = 1200;
  const H = 900;
  const cx = 600;
  const cy = 470;
  let streets = '';
  for (let i = 0; i < 26; i++) {
    const x = r() * W;
    const y = r() * H;
    const a = r() * Math.PI;
    const l = 300 + r() * 600;
    streets += `<line x1="${(x - Math.cos(a) * l).toFixed(0)}" y1="${(y - Math.sin(a) * l).toFixed(0)}" x2="${(x + Math.cos(a) * l).toFixed(0)}" y2="${(y + Math.sin(a) * l).toFixed(0)}" stroke="#2a3140" stroke-width="${(2 + r() * 6).toFixed(1)}"/>`;
  }
  const rings = [
    ['Eco, up to 120 km', 380, '#5cf08a'],
    ['Tour, up to 90 km', 285, brand.colors.primary],
    ['Boost, up to 60 km', 190, brand.colors.accent],
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#0f131a"/>
<path d="M0 ${H * 0.72}C300 ${H * 0.62} 520 ${H * 0.86} ${W} ${H * 0.7}L${W} ${H}L0 ${H}Z" fill="#14233a"/>
${streets}
${rings.map(([label, rad, color], i) => `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${color}" fill-opacity="0.07" stroke="${color}" stroke-width="5" stroke-dasharray="${i === 0 ? '14 10' : 'none'}"/><text x="${cx}" y="${cy - rad + 44}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="700" fill="${color}">${label}</text>`).join('')}
<circle cx="${cx}" cy="${cy}" r="18" fill="#fff"/><circle cx="${cx}" cy="${cy}" r="34" fill="none" stroke="#fff" stroke-width="4" opacity="0.5"/>
</svg>`;
}

function blueprintBackground(w, h) {
  let grid = '';
  for (let x = 0; x <= w; x += 40) grid += `<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="#2e66a8" stroke-width="${x % 200 ? 1 : 2}"/>`;
  for (let y = 0; y <= h; y += 40) grid += `<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="#2e66a8" stroke-width="${y % 200 ? 1 : 2}"/>`;
  return `<rect width="${w}" height="${h}" fill="#1c4f8f"/>${grid}<text x="${w - 40}" y="${h - 40}" text-anchor="end" font-family="Courier New, monospace" font-size="26" fill="#e8f1ff">VOLTA ONE / FRAME REV C / 1:10</text>`;
}

export default async function volta({ sharp, brand, write }) {
  const webp = async (svg, file, alt, kind, { quality = 80, extra } = {}) =>
    write(await sharp(Buffer.from(svg)).webp({ quality, alphaQuality: 90, effort: 5 }).toBuffer(), file, alt, kind, extra);
  const pngFile = async (svg, file, alt, kind, extra) => write(await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toBuffer(), file, alt, kind, extra);
  const colours = COLOUR_ORDER.map((key) => [key, B.COLOURWAYS[key]]);
  const ember = B.COLOURWAYS.ember;

  // Parallax hero: three scenery layers and the bike in each colourway
  await webp(B.skySvg(), 'hero-sky.webp', 'A dusk sky fading from deep indigo to amber over a low sun', 'hero-layer', { quality: 72, extra: { layer: 'background' } });
  await webp(B.citySvg(), 'hero-city.webp', 'A city skyline in silhouette with lit windows', 'hero-layer', { extra: { layer: 'midground' } });
  await webp(B.roadSvg(), 'hero-road.webp', 'A dark street with streaks of passing lights', 'hero-layer', { extra: { layer: 'foreground' } });
  for (const [key, c] of colours) {
    await webp(B.bikeSvg({ colour: c, angle: -18 }), `hero-bike-${key}.webp`, `The Volta One electric bike in ${c.name}, seen from the front three-quarters`, 'hero-layer', {
      extra: { layer: 'subject', colourway: key },
    });
  }

  // Exploded view: one layer per part on the same canvas
  for (const part of B.PARTS) {
    await webp(B.bikeSvg({ colour: ember, parts: [part], shadow: false, ...EXPLODE_CAMERA }), `explode-${part}.webp`, `Exploded view layer: the ${B.EXPLODE[part].label.toLowerCase()} of the Volta One`, 'exploded-layer', {
      extra: { part, canvas: { width: EXPLODE_CAMERA.width, height: EXPLODE_CAMERA.height }, explode: B.explodePercent(part, EXPLODE_CAMERA), anchor: B.partAnchor(part, EXPLODE_CAMERA), label: B.EXPLODE[part].label },
    });
  }

  // 360° spin, 36 frames
  const angles = B.spinAngles(SPIN_FRAMES);
  for (const [i, angle] of angles.entries()) {
    await webp(B.bikeSvg({ colour: ember, angle, width: 960, height: 600, scale: 0.42, ground: 0.9, background: studio(960, 600) }), spinFile(i), `The Volta One turned ${angle} degrees`, 'sequence-frame', {
      quality: 70,
      extra: { sequence: 'spin', frame: i, angle },
    });
  }

  // Colourways, side on
  for (const [key, c] of colours) {
    await webp(B.bikeSvg({ colour: c, angle: 0 }), `colour-${key}.webp`, `The Volta One in ${c.name}, side on`, 'colourway', { extra: { colourway: key } });
  }

  // Close-ups
  for (const [name, d] of Object.entries(DETAILS)) {
    const scale = 1200 / d.span;
    const cam = B.camera({ angle: d.angle, width: 1200, height: 900, scale, ground: 0, offsetX: 0 });
    const [sx, sy] = cam.project([d.at[0], d.at[1], 0]);
    const svg = B.bikeSvg({ colour: ember, angle: d.angle, width: 1200, height: 900, scale, ground: 0, offsetX: 600 - sx, shiftY: 450 - sy, shadow: false, background: studio(1200, 900, { from: '#353b46' }) });
    await webp(svg, `detail-${name}.webp`, d.alt, 'detail', { quality: 82 });
  }

  // The design story: sketch, blueprint and raw prototype
  await webp(B.bikeSvg({ colour: ember, style: 'sketch', angle: -12, shadow: false, background: '<rect width="1400" height="860" fill="#f4efe6"/>' }), 'story-sketch.webp', 'A pencil line drawing of an early Volta One design on cream paper', 'story', { quality: 78 });
  await webp(B.bikeSvg({ colour: ember, style: 'blueprint', angle: 0, shadow: false, background: blueprintBackground(1400, 860) }), 'story-blueprint.webp', 'A blueprint of the Volta One frame drawn in white lines on a blue grid', 'story', { quality: 78 });
  await webp(B.bikeSvg({ colour: ember, style: 'raw', angle: -20, background: studio(1400, 860, { from: '#3d434d' }) }), 'story-prototype.webp', 'An unpainted aluminium prototype of the Volta One in the workshop', 'story', { quality: 80 });

  // Feature illustrations and accessories
  await pngFile(assistCurveSvg(brand), 'assist-curve.png', 'A chart of motor support rising with pedal effort in the Eco, Tour and Boost modes', 'illustration');
  await pngFile(rangeMapSvg(brand), 'range-map.png', 'A map with three range rings around a starting point: Eco up to 120 km, Tour 90 km, Boost 60 km', 'illustration');
  const acc = {
    pannier: 'A charcoal commuter pannier with a roll-top flap and an orange reflective stripe',
    lock: 'A steel U-lock with a charcoal crossbar',
    charger: 'A compact fast charger with its cable and plug',
    rack: 'A tubular rear rack with mounting points',
  };
  for (const [kind, alt] of Object.entries(acc)) await pngFile(accessorySvg(kind, brand.colors.accent), `acc-${kind}.png`, alt, 'product');
}
