/**
 * The Volta One: an original electric-bike design for the `volta` sample set, modelled in 3D as tubes, discs and
 * polygons and drawn to SVG from any angle (a turntable rotation about the vertical axis). Everything the set shows
 * of the bike (hero layers, exploded-view layers, the 360° spin sequence, colourways, close-ups and sketches) comes
 * from this one model, so it can be regenerated: `pnpm samples:graphics volta`.
 *
 * Units are millimetres; x points forward, y up (ground at 0) and z out of the drive side (towards the viewer at
 * angle 0). No dependencies.
 */

/** Components the bike is built from, in the order the exploded view lists them. */
export const PARTS = ['frame', 'battery', 'motor', 'drivetrain', 'wheel-rear', 'wheel-front'];

/** Colourways: frame colour, accent (fork crown, logo line) and a name. */
export const COLOURWAYS = {
  graphite: { name: 'Graphite', frame: '#3b4048', light: '#6b7380', accent: '#ff7a3d' },
  glacier: { name: 'Glacier', frame: '#c9d6df', light: '#f2f6f9', accent: '#2f6fde' },
  ember: { name: 'Ember', frame: '#d4562a', light: '#f08a5d', accent: '#1d1f24' },
  moss: { name: 'Moss', frame: '#4f6b4a', light: '#7d9877', accent: '#e9c46a' },
};

const C = {
  tyre: '#16181c',
  tyreHi: '#2c3037',
  rim: '#4a5059',
  rimHi: '#8a929e',
  dark: '#23262c',
  darkHi: '#4a4f58',
  belt: '#2a2d33',
  metal: '#9aa3ad',
  metalHi: '#d7dde3',
  battery: '#2b2f36',
  batteryHi: '#555c67',
  screen: '#7fe3ff',
  lamp: '#fff4c2',
  rear: '#ff3b3b',
};

/** Key points of the geometry (side view, mm). */
export const GEOMETRY = {
  wheelRadius: 345,
  rearAxle: [0, 345],
  frontAxle: [1160, 345],
  bottomBracket: [455, 290],
  seatCluster: [370, 790],
  headTop: [985, 905],
  headBottom: [1030, 740],
  centre: 580,
};

// --- the model ----------------------------------------------------------------------------------

const tube = (part, a, b, r, color, hi, extra = {}) => ({ kind: 'tube', part, a, b, r, color, hi, ...extra });
const disc = (part, c, z, radius, opts) => ({ kind: 'disc', part, c, z, radius, ...opts });
const poly = (part, points, z, opts) => ({ kind: 'poly', part, points, z, ...opts });
const P = (x, y, z = 0) => [x, y, z];

/** Points of a quadratic curve, for curved tubes. */
function curve(p0, p1, p2, n = 8) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([0, 1, 2].map((k) => u * u * p0[k] + 2 * u * t * p1[k] + t * t * p2[k]));
  }
  return out;
}

/** A bent tube along points (drawn as one stroke, so joints don't show). Returned as a list for spreading. */
const chain = (part, pts, r, color, hi, extra = {}) => [{ kind: 'path', part, points: pts, r, color, hi, ...extra }];

/**
 * A wheel: tyre, rim, six-spoke cast hub, brake rotor, and the axle through the hub. The axle runs from the rotor
 * (z < 0) to `near` on the drive side, so parts at different depths read as sharing one axis when the bike is turned.
 */
function wheel(part, [cx, cy], near = 58) {
  const g = GEOMETRY.wheelRadius;
  const items = [
    disc(part, [cx, cy], -55, 92, { stroke: C.metal, width: 9 }),
    disc(part, [cx, cy], -55, 70, { stroke: C.metalHi, width: 3, dash: '10 9' }),
    disc(part, [cx, cy], 0, g - 23, { stroke: C.tyre, width: 50 }),
    disc(part, [cx, cy], 0, g - 8, { stroke: C.tyreHi, width: 6, opacity: 0.7 }),
    disc(part, [cx, cy], 0, g - 58, { stroke: C.rim, width: 22 }),
    disc(part, [cx, cy], 0, g - 50, { stroke: C.rimHi, width: 4, opacity: 0.6 }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + 0.25;
    const inner = [cx + Math.cos(a) * 46, cy + Math.sin(a) * 46];
    const outer = [cx + Math.cos(a + 0.1) * (g - 66), cy + Math.sin(a + 0.1) * (g - 66)];
    items.push(tube(part, P(...inner), P(...outer), 13, C.rim, C.rimHi));
  }
  items.push(disc(part, [cx, cy], 0, 48, { fill: C.dark, stroke: C.darkHi, width: 6 }));
  items.push(tube(part, P(cx, cy, -60), P(cx, cy, near), 19, C.dark, C.darkHi));
  items.push(disc(part, [cx, cy], -61, 15, { fill: C.metal }));
  items.push(disc(part, [cx, cy], near + 1, 15, { fill: C.metal }));
  // brake caliper
  items.push(tube(part, P(cx - 60, cy + 70, -62), P(cx - 20, cy + 95, -62), 16, C.dark, C.darkHi));
  return items;
}

/** Every element of the bike, tagged with its part. `colour` is a COLOURWAYS entry. */
export function bikeModel(colour = COLOURWAYS.graphite) {
  const F = colour.frame;
  const H = colour.light;
  const [bx, by] = GEOMETRY.bottomBracket;
  const [sx, sy] = GEOMETRY.seatCluster;
  const [ax, ay] = GEOMETRY.rearAxle;
  const [fx, fy] = GEOMETRY.frontAxle;
  const m = [];

  // Wheels
  m.push(...wheel('wheel-rear', [ax, ay], 70)); // past the belt sprocket (z 64)
  m.push(...wheel('wheel-front', [fx, fy]));

  // Frame: one continuous arc from the head tube over the seat cluster into the seat stays.
  m.push(...chain('frame', curve(P(975, 868), P(690, 880), P(sx, sy)), 26, F, H));
  for (const z of [-46, 46]) {
    m.push(...chain('frame', curve(P(sx, sy, z * 0.4), P(170, 600, z), P(ax + 20, ay + 12, z)), 15, F, H));
    m.push(tube('frame', P(bx - 30, by + 10, z * 0.6), P(ax + 20, ay - 4, z), 16, F, H));
  }
  // Seat tube, head tube, down tube (with the battery channel underneath)
  m.push(tube('frame', P(sx, sy), P(bx - 20, by + 60), 24, F, H));
  m.push(tube('frame', P(...GEOMETRY.headTop), P(...GEOMETRY.headBottom), 34, F, H));
  m.push(tube('frame', P(1012, 772), P(bx + 40, by + 40), 44, F, H));
  m.push(tube('frame', P(985, 712), P(bx + 70, by - 4), 20, C.dark, null, { opacity: 0.9 }));
  // Accent line on the top tube, the logo bar
  m.push(tube('frame', P(780, 884, 27), P(650, 872, 27), 5, colour.accent, null));
  // Fork with the accent crown
  for (const z of [-52, 52]) m.push(...chain('frame', curve(P(1030, 728, z * 0.7), P(1085, 540, z), P(fx, fy + 6, z)), 17, F, H));
  m.push(tube('frame', P(1022, 742, -40), P(1022, 742, 40), 18, colour.accent, null));
  // Cockpit: stem, bar, grips, display; seatpost and saddle
  m.push(tube('frame', P(...GEOMETRY.headTop), P(1002, 958), 18, C.dark, C.darkHi));
  const bar = [P(980, 962, -345), P(1000, 962, -260), P(1004, 962, 0), P(1000, 962, 260), P(980, 962, 345)];
  m.push(...chain('frame', bar, 12, C.dark, C.darkHi));
  m.push(tube('frame', P(985, 962, 225), P(972, 962, 345), 18, C.tyre, C.tyreHi));
  m.push(tube('frame', P(985, 962, -225), P(972, 962, -345), 18, C.tyre, C.tyreHi));
  m.push(tube('frame', P(940, 902, 4), P(882, 896, 4), 13, C.screen, '#d8f7ff', { glow: true }));
  m.push(tube('frame', P(sx, sy), P(338, 935), 15, C.dark, C.darkHi));
  for (const z of [-44, 0, 44]) m.push(tube('frame', P(238, 958, z), P(325, 958, z), 22, C.dark, C.darkHi));
  m.push(tube('frame', P(320, 958), P(452, 949), 20, C.dark, C.darkHi));
  // Lights
  m.push(disc('frame', [1056, 792], 2, 24, { fill: C.lamp, glow: '#fff1a8' }));
  m.push(disc('frame', [348, 770], 2, 11, { fill: C.rear, glow: '#ff6b6b' }));

  // Battery: the long slab that slides out of the down tube
  m.push(tube('battery', P(968, 700), P(bx + 92, by + 12), 31, C.battery, C.batteryHi));
  m.push(tube('battery', P(940, 690, 31), P(900, 668, 31), 6, colour.accent, null));
  m.push(disc('battery', [bx + 120, by + 26], 32, 9, { fill: C.metal }));

  // Motor: a mid-drive housing around the bottom bracket, stacked discs for depth
  for (const z of [-42, -21, 0, 21, 42]) m.push(disc('motor', [bx, by - 4], z, 108, { fill: z === 42 ? C.darkHi : C.dark, stroke: C.darkHi, width: 3 }));
  m.push(disc('motor', [bx, by - 4], 44, 70, { stroke: C.metal, width: 4, opacity: 0.7 }));
  m.push(disc('motor', [bx, by - 4], 45, 30, { fill: C.metal }));

  // Drivetrain: belt, sprockets, cranks and pedals (drive side z > 0)
  m.push(disc('drivetrain', [bx, by], 64, 104, { stroke: C.metal, width: 12 }));
  m.push(disc('drivetrain', [bx, by], 65, 88, { stroke: C.metalHi, width: 3, dash: '6 8' }));
  m.push(disc('drivetrain', [ax, ay], 64, 58, { stroke: C.metal, width: 10 }));
  m.push(tube('drivetrain', P(bx, by + 104, 64), P(ax, ay + 58, 64), 7, C.belt, C.darkHi));
  m.push(tube('drivetrain', P(bx, by - 104, 64), P(ax, ay - 58, 64), 7, C.belt, C.darkHi));
  const crank = 0.62;
  const pedalA = [bx + Math.cos(crank) * 172, by - Math.sin(crank) * 172];
  const pedalB = [bx - Math.cos(crank) * 172, by + Math.sin(crank) * 172];
  m.push(tube('drivetrain', P(bx, by, 86), P(...pedalA, 86), 15, C.dark, C.darkHi));
  m.push(tube('drivetrain', P(bx, by, -86), P(...pedalB, -86), 15, C.dark, C.darkHi));
  m.push(tube('drivetrain', P(...pedalA, 92), P(...pedalA, 196), 17, C.tyre, C.tyreHi));
  m.push(tube('drivetrain', P(...pedalB, -92), P(...pedalB, -196), 17, C.tyre, C.tyreHi));
  m.push(disc('drivetrain', [bx, by], 88, 22, { fill: C.metal }));
  return m;
}

// --- projection and drawing ------------------------------------------------------------------

/**
 * A camera: rotation `angle` (degrees, turntable about the vertical axis through the bike's centre), `scale` (px per
 * mm), the canvas size and where the ground line sits. Slight perspective so near parts read larger.
 */
export function camera({ angle = 0, width = 1400, height = 860, scale = 0.66, ground = 0.92, offsetX = 0, perspective = 5200 } = {}) {
  const t = (angle * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const eye = 520;
  return {
    angle,
    width,
    height,
    scale,
    /** [x, y, z] in mm → [sx, sy, depth] in px (depth grows towards the viewer). */
    project([x, y, z]) {
      const xr = (x - GEOMETRY.centre) * cos - z * sin;
      const zr = (x - GEOMETRY.centre) * sin + z * cos;
      const s = perspective / (perspective - zr);
      return [width / 2 + offsetX + xr * scale * s, height * ground - (eye + (y - eye) * s) * scale, zr];
    },
  };
}

const fmt = (n) => Math.round(n * 10) / 10;

function discPoints(cam, e, n = 56) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(cam.project([e.c[0] + Math.cos(a) * e.radius, e.c[1] + Math.sin(a) * e.radius, e.z]));
  }
  return pts;
}

/** Shift an element's points by an exploded-view offset (mm). */
const shiftPoint = (p, [dx, dy]) => [p[0] + dx, p[1] + dy, p[2]];
function shifted(e, d) {
  if (!d) return e;
  if (e.kind === 'tube') return { ...e, a: shiftPoint(e.a, d), b: shiftPoint(e.b, d) };
  if (e.kind === 'disc') return { ...e, c: [e.c[0] + d[0], e.c[1] + d[1]] };
  if (e.kind === 'path') return { ...e, points: e.points.map((p) => shiftPoint(p, d)) };
  return { ...e, points: e.points.map((p) => shiftPoint(p, d)) };
}

/**
 * Style a drawing: `solid` (the rendered product), `sketch` (pencil outlines on paper), `blueprint` (white lines on
 * blue) or `raw` (an unpainted prototype).
 */
const STYLES = {
  solid: null,
  sketch: { line: '#2f3136', fill: '#f4efe6', width: 2.2 },
  blueprint: { line: '#e8f1ff', fill: '#1c4f8f', width: 1.8 },
  raw: null,
};

function drawElement(cam, e, style) {
  const st = STYLES[style];
  const sc = cam.scale;
  if (e.kind === 'tube') {
    const [x1, y1, d1] = cam.project(e.a);
    const [x2, y2, d2] = cam.project(e.b);
    const w = Math.max(1.5, e.r * 2 * sc);
    const line = (stroke, width, extra = '') =>
      `<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" stroke="${stroke}" stroke-width="${fmt(width)}" stroke-linecap="round"${extra}/>`;
    if (st) return { depth: (d1 + d2) / 2, svg: line(st.line, w + st.width * 2) + line(st.fill, w) };
    const color = style === 'raw' && e.part === 'frame' && e.hi && e.color !== C.dark && e.color !== C.tyre ? '#a7adb4' : e.color;
    const hi = style === 'raw' && color === '#a7adb4' ? '#e3e7ea' : e.hi;
    let svg = line('#000', w + 2.4, ' stroke-opacity="0.28"') + line(color, w, e.opacity ? ` opacity="${e.opacity}"` : '');
    if (hi && w > 5) {
      const off = w * 0.2;
      svg += `<line x1="${fmt(x1)}" y1="${fmt(y1 - off)}" x2="${fmt(x2)}" y2="${fmt(y2 - off)}" stroke="${hi}" stroke-width="${fmt(w * 0.28)}" stroke-linecap="round" opacity="0.55"/>`;
    }
    if (e.glow) svg = line(e.color, w * 2.6, ' opacity="0.25" filter="url(#glow)"') + svg;
    return { depth: (d1 + d2) / 2, svg };
  }
  if (e.kind === 'path') {
    const pts = e.points.map((p) => cam.project(p));
    const d = `M${pts.map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join('L')}`;
    const depth = pts.reduce((n, p) => n + p[2], 0) / pts.length;
    const w = Math.max(1.5, e.r * 2 * sc);
    const stroke = (color, width, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${fmt(width)}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
    if (st) return { depth, svg: stroke(st.line, w + st.width * 2) + stroke(st.fill, w) };
    const color = style === 'raw' && e.part === 'frame' && e.color !== C.dark ? '#a7adb4' : e.color;
    const hi = style === 'raw' && color === '#a7adb4' ? '#e3e7ea' : e.hi;
    let svg = stroke('#000', w + 2.4, ' stroke-opacity="0.28"') + stroke(color, w);
    if (hi && w > 5) svg += `<path d="${d}" transform="translate(0 ${fmt(-w * 0.2)})" fill="none" stroke="${hi}" stroke-width="${fmt(w * 0.28)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>`;
    return { depth, svg };
  }
  if (e.kind === 'disc') {
    const pts = discPoints(cam, e);
    const d = `M${pts.map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join('L')}Z`;
    const depth = cam.project([e.c[0], e.c[1], e.z])[2];
    if (st) {
      const fill = e.fill ? st.fill : 'none';
      const w = e.width ? Math.max(1.5, e.width * sc) : 0;
      return { depth, svg: e.fill ? `<path d="${d}" fill="${fill}" stroke="${st.line}" stroke-width="${st.width}"/>` : `<path d="${d}" fill="none" stroke="${st.line}" stroke-width="${fmt(w + st.width * 2)}"/><path d="${d}" fill="none" stroke="${st.fill}" stroke-width="${fmt(w)}"/>` };
    }
    const attrs = [
      `fill="${e.fill ?? 'none'}"`,
      e.stroke ? `stroke="${e.stroke}" stroke-width="${fmt(Math.max(1, (e.width ?? 2) * sc))}"` : '',
      e.dash ? `stroke-dasharray="${e.dash}"` : '',
      e.opacity ? `opacity="${e.opacity}"` : '',
    ].join(' ');
    let svg = `<path d="${d}" ${attrs}/>`;
    if (e.glow) svg = `<path d="${d}" fill="${e.glow}" opacity="0.55" filter="url(#glow)" transform="translate(0 0)"/>` + svg;
    return { depth, svg };
  }
  return { depth: 0, svg: '' };
}

/**
 * Draw the bike to an SVG document.
 *   parts      which parts to draw (default all)
 *   explode    { part: [dx, dy] } offsets in mm (the exploded view)
 *   style      solid | sketch | blueprint | raw
 *   background an SVG fragment drawn first (or none: transparent)
 *   shadow     a soft ground shadow
 *   shiftY     move the drawing down by this many pixels (close-ups)
 */
export function bikeSvg({ colour = COLOURWAYS.graphite, parts = PARTS, explode = {}, style = 'solid', background = '', shadow = true, shiftY = 0, ...cam } = {}) {
  const c = camera(cam);
  const want = new Set(parts);
  const items = bikeModel(colour)
    .filter((e) => want.has(e.part))
    .map((e, i) => ({ ...drawElement(c, shifted(e, explode[e.part]), style), i }));
  // Painter's order: far to near; ties keep model order
  items.sort((a, b) => a.depth - b.depth || a.i - b.i);
  const [gx] = c.project([GEOMETRY.centre, 0, 0]);
  const gy = c.project([GEOMETRY.centre, 0, 0])[1];
  const shadowSvg = shadow
    ? `<ellipse cx="${fmt(gx)}" cy="${fmt(gy + 4)}" rx="${fmt(c.scale * (560 * Math.abs(Math.cos((c.angle * Math.PI) / 180)) + 220))}" ry="${fmt(c.scale * 34)}" fill="#000" opacity="0.32" filter="url(#soft)"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${c.width}" height="${c.height}" viewBox="0 0 ${c.width} ${c.height}">
<defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter><filter id="soft" x="-20%" y="-200%" width="140%" height="500%"><feGaussianBlur stdDeviation="10"/></filter></defs>
${background}<g transform="translate(0 ${fmt(shiftY)})">${shadowSvg}
${items.map((x) => x.svg).join('\n')}</g>
</svg>`;
}

// --- sequences and layers ----------------------------------------------------------------------

/** Angles of an n-frame turntable sequence, starting side-on (drive side) and turning clockwise from above. */
export function spinAngles(frames = 36) {
  if (!Number.isInteger(frames) || frames < 2) throw new Error('frames must be an integer of at least 2');
  return Array.from({ length: frames }, (_, i) => Math.round(((i * 360) / frames) * 100) / 100);
}

/**
 * Exploded view: where each part moves to (mm), and the label and its anchor (a fraction of the canvas, where the
 * label line points once the part has moved). Stored with the generated files and copied into the CMS section, so a
 * renderer can line the layers up.
 */
export const EXPLODE = {
  frame: { offset: [0, 150], label: 'Frame', note: 'Hydroformed 6061 aluminium in one continuous arc from head tube to rear axle' },
  battery: { offset: [150, -150], label: 'Battery', note: '540 Wh; slides out of the down tube with one turn of the key' },
  motor: { labelBelow: true, offset: [60, -320], label: 'Motor', note: '85 Nm mid-drive with a torque sensor' },
  drivetrain: { labelBelow: true, offset: [-180, -200], label: 'Drivetrain', note: 'Carbon belt and a sealed five-speed hub: no oil, no chain' },
  'wheel-rear': { labelBelow: true, offset: [-240, 0], label: 'Rear wheel', note: 'Cast six-spoke wheel with a 27.5 × 2.2 in puncture-resistant tyre' },
  'wheel-front': { labelBelow: true, offset: [240, 0], label: 'Front wheel', note: '180 mm hydraulic disc brakes, front and rear' },
};

/** The offset of an exploded part as a percentage of the canvas (what the CMS stores), for a camera's scale. */
export function explodePercent(part, { width = 1400, height = 960, scale = 0.6 } = {}) {
  const [dx, dy] = EXPLODE[part].offset;
  const pct = (v) => Math.round(v * 1000) / 10 || 0; // never -0
  return { x: pct((dx * scale) / width), y: pct((-dy * scale) / height) };
}

/** Where a part's label sits before the part moves (% of the canvas): its centre, or just below it for round and small parts. */
export function partAnchor(part, opts = {}) {
  const c = camera(opts);
  const pts = [];
  for (const e of bikeModel().filter((x) => x.part === part)) {
    if (e.kind === 'tube') pts.push(c.project(e.a), c.project(e.b));
    else if (e.kind === 'path' || e.kind === 'poly') pts.push(...e.points.map((p) => c.project(p)));
    else if (e.kind === 'disc') pts.push(...discPoints(c, e, 12));
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const pct = (v, total) => Math.round((v / total) * 1000) / 10;
  // Labels for round or small parts (wheels, motor, drivetrain) sit just below the part, clear of it, rather than on top
  const below = EXPLODE[part]?.labelBelow === true;
  const y = below ? Math.min(Math.max(...ys) + 26, c.height - 20) : (Math.min(...ys) + Math.max(...ys)) / 2;
  return { x: pct((Math.min(...xs) + Math.max(...xs)) / 2, c.width), y: pct(y, c.height) };
}

// --- scenery ---------------------------------------------------------------------------------------

/** Deterministic pseudo-random numbers (mulberry32), so regenerated scenery is identical. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The dusk sky: gradient, low sun and soft cloud bands. Opaque. */
export function skySvg({ width = 1600, height = 900 } = {}) {
  const r = rng(7);
  const clouds = Array.from({ length: 9 }, (_, i) => {
    const y = 120 + i * 48 + r() * 30;
    return `<ellipse cx="${fmt(r() * width)}" cy="${fmt(y)}" rx="${fmt(220 + r() * 320)}" ry="${fmt(14 + r() * 18)}" fill="${i < 4 ? '#7c6fb0' : '#f2a27a'}" opacity="${fmt(0.18 + r() * 0.2)}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#141633"/><stop offset="0.45" stop-color="#3b2f6b"/><stop offset="0.72" stop-color="#b6587a"/><stop offset="0.9" stop-color="#f29a6b"/><stop offset="1" stop-color="#ffd28f"/></linearGradient>
<radialGradient id="sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff3c9"/><stop offset="0.4" stop-color="#ffd68a" stop-opacity="0.9"/><stop offset="1" stop-color="#ff9f6b" stop-opacity="0"/></radialGradient>
<filter id="blur"><feGaussianBlur stdDeviation="9"/></filter></defs>
<rect width="${width}" height="${height}" fill="url(#sky)"/>
<circle cx="${width * 0.68}" cy="${height * 0.78}" r="${height * 0.34}" fill="url(#sun)"/>
<circle cx="${width * 0.68}" cy="${height * 0.78}" r="${height * 0.07}" fill="#fff6dc"/>
<g filter="url(#blur)">${clouds}</g>
${Array.from({ length: 60 }, () => `<circle cx="${fmt(r() * width)}" cy="${fmt(r() * height * 0.35)}" r="${fmt(0.6 + r() * 1.2)}" fill="#fff" opacity="${fmt(0.3 + r() * 0.5)}"/>`).join('')}
</svg>`;
}

/** A city skyline silhouette with lit windows, two depth rows. Transparent above the roofs. */
export function citySvg({ width = 1600, height = 640, seed = 11 } = {}) {
  const r = rng(seed);
  const row = (base, minH, maxH, color, windows, step) => {
    let x = -20;
    let out = '';
    while (x < width + 20) {
      const w = 50 + r() * 110;
      const h = minH + r() * (maxH - minH);
      const top = base - h;
      out += `<rect x="${fmt(x)}" y="${fmt(top)}" width="${fmt(w)}" height="${fmt(height - top)}" fill="${color}"/>`;
      if (r() > 0.6) out += `<rect x="${fmt(x + w / 2 - 2)}" y="${fmt(top - 18 - r() * 30)}" width="4" height="48" fill="${color}"/>`;
      if (windows) {
        for (let wy = top + 14; wy < base - 10; wy += step) {
          for (let wx = x + 8; wx < x + w - 10; wx += 14) {
            if (r() > 0.72) out += `<rect x="${fmt(wx)}" y="${fmt(wy)}" width="6" height="8" fill="${r() > 0.3 ? '#ffd88a' : '#9fd8ff'}" opacity="${fmt(0.45 + r() * 0.5)}"/>`;
          }
        }
      }
      x += w + 4 + r() * 10;
    }
    return out;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${row(height * 0.92, 160, 420, '#2a2348', false, 0)}
${row(height, 90, 300, '#15142a', true, 20)}
</svg>`;
}

/** The road: asphalt with light streaks; transparent above the kerb. */
export function roadSvg({ width = 1600, height = 360 } = {}) {
  const r = rng(23);
  const streaks = Array.from({ length: 14 }, () => {
    const y = 120 + r() * 200;
    const x = r() * width;
    return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(160 + r() * 380)}" height="${fmt(2 + r() * 3)}" rx="2" fill="${r() > 0.5 ? '#ffcf87' : '#ff6b6b'}" opacity="${fmt(0.25 + r() * 0.4)}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs><linearGradient id="road" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1b2a"/><stop offset="1" stop-color="#0b0b12"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="2"/></filter></defs>
<rect y="90" width="${width}" height="${height - 90}" fill="url(#road)"/>
<rect y="86" width="${width}" height="8" fill="#3a3550"/>
${Array.from({ length: 9 }, (_, i) => `<rect x="${i * 200 + 30}" y="236" width="110" height="6" rx="3" fill="#e8e4d8" opacity="0.5"/>`).join('')}
<g filter="url(#b)">${streaks}</g>
</svg>`;
}

/** A studio backdrop fragment (dark radial floor), for renders that should be opaque. */
export function studioBackground(width, height, { from = '#2a2f38', to = '#0d0f12' } = {}) {
  return `<defs><radialGradient id="studio" cx="0.5" cy="0.62" r="0.75"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></radialGradient></defs><rect width="${width}" height="${height}" fill="url(#studio)"/>`;
}
