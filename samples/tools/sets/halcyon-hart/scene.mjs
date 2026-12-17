/**
 * Halcyon Hart: the club scene, drawn as SVG for any moment `t` (seconds). Used for the hero video (frames of a
 * seamless 16-second loop at 120 BPM), the case-study clips and the gallery and press stills.
 *
 * Everything moves in periods that divide the loop length, so the last frame flows into the first: beams sweep in
 * 16, 8 or 4 seconds, haze drifts in 16, dust rises a whole number of screen heights per loop, and every beat
 * (0.5 s at 120 BPM) pulses the floor glow, the beams on the beat and the crowd. People are silhouettes with no
 * features; there are no logos or brand names anywhere.
 */

export const LOOP_SECONDS = 16;
export const BPM = 120;

/** Palettes in the brand colours (violet, amber, cyan, magenta) and a few variations for stills. */
export const PALETTES = {
  halcyon: { sky: ['#07061A', '#140C33'], beams: ['#9B7BFF', '#FFB648', '#3FD4E0', '#FF4FA8'], haze: ['#5B3BD6', '#FF4FA8', '#2EA7C4'], floor: '#7C5CFF' },
  sunset: { sky: ['#160818', '#3A1230'], beams: ['#FFB648', '#FF7A45', '#FF4FA8', '#FFD27A'], haze: ['#FF7A45', '#B83C8C', '#FFB648'], floor: '#FF7A45' },
  ocean: { sky: ['#03111C', '#082B3D'], beams: ['#3FD4E0', '#7FE7C4', '#9B7BFF', '#E6F7FF'], haze: ['#1D7FA6', '#2EC4B6', '#5B3BD6'], floor: '#2EC4D6' },
  disco: { sky: ['#12061A', '#2A0A2E'], beams: ['#FF4FA8', '#FFD27A', '#9B7BFF', '#FF7A45'], haze: ['#FF4FA8', '#7C3BD6', '#FFB648'], floor: '#FF4FA8' },
  warm: { sky: ['#120A06', '#2B170C'], beams: ['#FFD9A0', '#FFB648', '#FFE7C2', '#FF9F5A'], haze: ['#B8642A', '#FFB648', '#7A3B1A'], floor: '#FFB648' },
};

/** A small seeded random generator (mulberry32), so every render of a scene is identical. */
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

const TAU = Math.PI * 2;
const f = (n) => Math.round(n * 10) / 10;
/** 1 on the beat, decaying to almost 0 before the next one. */
export const beatEnvelope = (t, bpm = BPM, sharp = 5) => Math.exp(-sharp * (((t * bpm) / 60) % 1));
/** Which beat of the bar (0-3) and which bar of the loop (0-7). */
const beatIndex = (t, bpm = BPM) => Math.floor((t * bpm) / 60);

/**
 * The scene at time t, as an SVG string.
 *
 * Options: width/height (the viewBox is always 1920×1080 and scaled), palette, seed, beams (count), crowd, booth,
 * lasers, haze (0-1), dust (count), crowdRows, zoom, and set dressing for the case studies: stringLights (a barn
 * wedding), skyline (a rooftop) and horizon (a sunset over water).
 */
export function clubScene(t, opts = {}) {
  const W = 1920;
  const H = 1080;
  const {
    width = W,
    height = H,
    palette = PALETTES.halcyon,
    seed = 7,
    beams = 8,
    crowd = true,
    booth = true,
    lasers = true,
    haze = 1,
    dust = 110,
    crowdRows = 2,
    zoom = 1,
    stringLights = false,
    skyline = false,
    horizon = false,
  } = opts;
  const rand = rng(seed);
  const beat = beatEnvelope(t);
  const bi = beatIndex(t);
  const bar = Math.floor(bi / 4) % 8;
  const loop = (p, phase = 0) => Math.sin((TAU * t) / p + phase);
  const defs = [];
  const layers = [];

  // --- Sky and haze ----------------------------------------------------------------------------------------
  defs.push(`<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette.sky[0]}"/><stop offset="1" stop-color="${palette.sky[1]}"/></linearGradient>`);
  defs.push('<filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="26"/></filter>');
  defs.push('<filter id="beam" x="-20%" y="-5%" width="140%" height="110%"><feGaussianBlur stdDeviation="9"/></filter>');
  defs.push('<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>');
  layers.push(`<rect width="${W}" height="${H}" fill="url(#sky)"/>`);
  palette.haze.forEach((c, i) => {
    const cx = 400 + i * 560 + 140 * loop(16, i * 2.1);
    const cy = 420 + 60 * loop(8, i * 1.3);
    const r = 420 + 60 * loop(16, i);
    defs.push(`<radialGradient id="haze${i}"><stop offset="0" stop-color="${c}" stop-opacity="${f(0.55 * haze) / 1}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`);
    layers.push(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(r * 1.4)}" ry="${f(r)}" fill="url(#haze${i})" opacity="${f(0.75 + 0.25 * beat)}"/>`);
  });

  // --- Set dressing: a sunset over water, a city skyline, strings of warm bulbs -----------------------------------
  if (horizon) {
    const sunY = 560;
    defs.push(`<radialGradient id="sun"><stop offset="0" stop-color="#FFE2A8"/><stop offset="0.4" stop-color="${palette.beams[1]}" stop-opacity="0.8"/><stop offset="1" stop-color="${palette.beams[1]}" stop-opacity="0"/></radialGradient>`);
    layers.push(`<circle cx="${W * 0.62}" cy="${sunY}" r="380" fill="url(#sun)" opacity="0.9"/>`);
    layers.push(`<rect x="0" y="${sunY + 40}" width="${W}" height="${H - sunY}" fill="${palette.sky[0]}" opacity="0.85"/>`);
    for (let k = 0; k < 18; k++) {
      const y = sunY + 60 + k * 22;
      const w = 520 - k * 16 + 60 * Math.sin((TAU * t) / 4 + k);
      layers.push(`<rect x="${f(W * 0.62 - w / 2)}" y="${y}" width="${f(w)}" height="4" rx="2" fill="${palette.beams[3]}" opacity="${f((0.5 - k * 0.022) * 100) / 100}"/>`);
    }
  }
  if (skyline) {
    const rs = rng(seed + 11);
    let x = 0;
    let towers = '';
    let windows = '';
    while (x < W) {
      const w = 60 + rs() * 120;
      const h = 160 + rs() * 360;
      towers += `<rect x="${f(x)}" y="${f(640 - h)}" width="${f(w)}" height="${f(h + 200)}"/>`;
      for (let wy = 640 - h + 20; wy < 620; wy += 26) {
        for (let wx = x + 10; wx < x + w - 14; wx += 20) {
          if (rs() < 0.32) windows += `<rect x="${f(wx)}" y="${f(wy)}" width="8" height="12" opacity="${f((0.35 + 0.5 * rs()) * 100) / 100}"/>`;
        }
      }
      x += w + 6;
    }
    layers.push(`<g fill="#0B0A1C">${towers}</g><g fill="${palette.beams[1]}">${windows}</g>`);
  }
  if (stringLights) {
    const rs = rng(seed + 5);
    for (let k = 0; k < 4; k++) {
      const y0 = 120 + k * 70;
      const sag = 140 + k * 30;
      const n = 34;
      let bulbs = '';
      for (let j = 0; j <= n; j++) {
        const u = j / n;
        const x = u * W;
        const y = y0 + sag * 4 * u * (1 - u) + 6 * Math.sin((TAU * t) / 8 + k);
        const twinkle = 0.55 + 0.45 * Math.sin((TAU * t) / (j % 2 ? 2 : 4) + rs() * TAU);
        bulbs += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(5 + 3 * twinkle)}" opacity="${f(twinkle * 100) / 100}"/>`;
      }
      layers.push(`<path d="M0 ${y0} Q ${W / 2} ${y0 + sag * 2} ${W} ${y0}" stroke="#2A1A10" stroke-width="2" fill="none"/>`);
      layers.push(`<g fill="#FFD9A0" filter="url(#glow)">${bulbs}</g>`);
    }
  }

  // --- Truss and beams ---------------------------------------------------------------------------------------
  const trussY = 70;
  layers.push(`<rect x="0" y="${trussY - 10}" width="${W}" height="14" fill="#05040C" opacity="0.9"/>`);
  const periods = [16, 8, 16, 4, 8, 16, 8, 4];
  for (let i = 0; i < beams; i++) {
    const x = (W / (beams + 1)) * (i + 1) + (rand() - 0.5) * 60;
    const color = palette.beams[i % palette.beams.length];
    const base = (i - (beams - 1) / 2) * 0.09;
    const angle = base + 0.32 * Math.sin((TAU * t) / periods[i % periods.length] + i * 0.9);
    const len = 1250;
    const spread = 0.085 + 0.02 * Math.sin((TAU * t) / 8 + i);
    const ex1 = x + Math.sin(angle - spread) * len;
    const ey1 = trussY + Math.cos(angle - spread) * len;
    const ex2 = x + Math.sin(angle + spread) * len;
    const ey2 = trussY + Math.cos(angle + spread) * len;
    // Half the beams flash on the beat, the rest hold steady and swell on each bar's downbeat.
    const onBeat = i % 2 === 0;
    const level = onBeat ? 0.35 + 0.65 * beat : 0.55 + 0.25 * (bi % 4 === 0 ? beat : 0);
    defs.push(
      `<linearGradient id="b${i}" gradientUnits="userSpaceOnUse" x1="${f(x)}" y1="${trussY}" x2="${f((ex1 + ex2) / 2)}" y2="${f((ey1 + ey2) / 2)}"><stop offset="0" stop-color="${color}" stop-opacity="0.95"/><stop offset="0.55" stop-color="${color}" stop-opacity="0.28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient>`
    );
    layers.push(`<path d="M${f(x - 6)} ${trussY} L${f(ex1)} ${f(ey1)} L${f(ex2)} ${f(ey2)} L${f(x + 6)} ${trussY} Z" fill="url(#b${i})" filter="url(#beam)" opacity="${f(level * 100) / 100}" style="mix-blend-mode:screen"/>`);
    layers.push(`<line x1="${f(x)}" y1="${trussY}" x2="${f(x + Math.sin(angle) * 900)}" y2="${f(trussY + Math.cos(angle) * 900)}" stroke="${color}" stroke-width="2" opacity="${f(level * 0.5 * 100) / 100}" filter="url(#glow)"/>`);
    layers.push(`<rect x="${f(x - 16)}" y="${trussY - 6}" width="32" height="22" rx="4" fill="#0A0814"/><circle cx="${f(x)}" cy="${trussY + 10}" r="7" fill="${color}" opacity="${f((0.6 + 0.4 * level) * 100) / 100}" filter="url(#glow)"/>`);
  }

  // --- Lasers: a fan that opens for bars 4-5 of the loop ------------------------------------------------------
  if (lasers) {
    const local = t % LOOP_SECONDS;
    const show = Math.max(0, Math.min(1, (local - 8) / 0.5, (12 - local) / 0.5));
    if (show > 0) {
      const color = palette.beams[2];
      const n = 9;
      for (let k = 0; k < n; k++) {
        const a = -0.6 + (1.2 * k) / (n - 1) + 0.15 * loop(2, k);
        const x2 = W / 2 + Math.sin(a) * 1400;
        const y2 = 140 + Math.cos(a) * 1400;
        layers.push(`<line x1="${W / 2}" y1="140" x2="${f(x2)}" y2="${f(y2)}" stroke="${color}" stroke-width="2.4" opacity="${f(show * (0.45 + 0.4 * beat) * 100) / 100}" filter="url(#glow)"/>`);
      }
    }
  }

  // --- Dust in the beams: rises one screen height per loop (or two), so it wraps seamlessly ---------------------
  for (let k = 0; k < dust; k++) {
    const x0 = rand() * W;
    const y0 = rand() * H;
    const speed = (rand() < 0.5 ? 1 : 2) * (H / LOOP_SECONDS);
    const y = (((y0 - speed * t) % H) + H) % H;
    const x = x0 + 14 * Math.sin((TAU * t) / 8 + k);
    const r = 0.8 + rand() * 2.2;
    const o = (0.25 + rand() * 0.5) * (0.6 + 0.4 * beat);
    layers.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#FFFFFF" opacity="${f(o * 100) / 100}"/>`);
  }

  // --- Floor glow ------------------------------------------------------------------------------------------------
  defs.push(`<radialGradient id="floor"><stop offset="0" stop-color="${palette.floor}" stop-opacity="0.85"/><stop offset="1" stop-color="${palette.floor}" stop-opacity="0"/></radialGradient>`);
  layers.push(`<ellipse cx="${W / 2}" cy="${H - 120}" rx="${f(900 + 60 * beat)}" ry="${f(240 + 30 * beat)}" fill="url(#floor)" opacity="${f((0.45 + 0.45 * beat) * 100) / 100}"/>`);

  // --- The booth and the DJ (a silhouette: no face, no logos) ---------------------------------------------------
  if (booth) {
    const bx = W / 2;
    const by = 690;
    const bob = 6 * beat;
    const rim = palette.beams[0];
    // Arms: hands on the mixer, one lifts on the last beat of every second bar.
    const lift = bar % 2 === 1 && bi % 4 === 3 ? 1 - ((((t * BPM) / 60) % 1) - 0) * 0.2 : 0;
    const armY = by - 10 - lift * 120;
    layers.push(`<g filter="url(#glow)" opacity="0.55"><path d="M${bx - 120} ${by - 80 + bob} q120 -70 240 0" stroke="${rim}" stroke-width="6" fill="none"/></g>`);
    layers.push(
      `<g fill="#040309">` +
        // shoulders and torso
        `<path d="M${bx - 150} ${by + 40} C ${bx - 140} ${by - 60 + bob} ${bx - 70} ${by - 95 + bob} ${bx} ${by - 95 + bob} C ${bx + 70} ${by - 95 + bob} ${bx + 140} ${by - 60 + bob} ${bx + 150} ${by + 40} Z"/>` +
        // head and headphones
        `<ellipse cx="${bx}" cy="${by - 160 + bob}" rx="52" ry="62"/>` +
        `<path d="M${bx - 60} ${by - 160 + bob} a60 66 0 0 1 120 0" stroke="#040309" stroke-width="12" fill="none"/>` +
        `<rect x="${bx - 74}" y="${by - 178 + bob}" width="24" height="44" rx="10"/><rect x="${bx + 50}" y="${by - 178 + bob}" width="24" height="44" rx="10"/>` +
        // arms
        `<path d="M${bx - 120} ${by - 20 + bob} Q ${bx - 200} ${by + 10} ${bx - 210} ${by + 40}" stroke="#040309" stroke-width="38" stroke-linecap="round" fill="none"/>` +
        `<path d="M${bx + 120} ${by - 20 + bob} Q ${bx + 190} ${f(armY)} ${bx + 230} ${f(armY - lift * 80 + 50)}" stroke="#040309" stroke-width="38" stroke-linecap="round" fill="none"/>` +
        `</g>`
    );
    // rim light on the head
    layers.push(`<path d="M${bx - 46} ${by - 196 + bob} a52 62 0 0 1 92 0" stroke="${rim}" stroke-width="3" fill="none" opacity="0.8" filter="url(#glow)"/>`);
    // the booth with glowing controls
    layers.push(`<path d="M${bx - 420} ${by + 30} L${bx + 420} ${by + 30} L${bx + 460} ${H} L${bx - 460} ${H} Z" fill="#06050E"/>`);
    layers.push(`<rect x="${bx - 420}" y="${by + 22}" width="840" height="10" fill="${palette.beams[1]}" opacity="${f((0.5 + 0.5 * beat) * 100) / 100}" filter="url(#glow)"/>`);
    for (let k = 0; k < 16; k++) {
      const on = (k + bi) % 4 === 0;
      layers.push(`<rect x="${bx - 380 + k * 48}" y="${by + 50}" width="30" height="8" rx="2" fill="${palette.beams[k % palette.beams.length]}" opacity="${on ? 0.95 : 0.3}"/>`);
    }
  }

  // --- The crowd: heads and shoulders, some hands up; sways in two-beat and four-beat periods --------------------
  if (crowd) {
    for (let row = 0; row < crowdRows; row++) {
      const n = row === 0 ? 15 : 11;
      const y = row === 0 ? H - 50 : H + 70;
      const scale = row === 0 ? 0.8 : 1.15;
      const shade = row === 0 ? '#0A0716' : '#030208';
      let shapes = '';
      for (let k = 0; k < n; k++) {
        const x = (W / (n - 1)) * k + (rand() - 0.5) * 80;
        const sway = 10 * Math.sin((TAU * t) / (k % 2 ? 2 : 4) + k);
        const jump = beat * (k % 3 === 0 ? 10 : 4);
        const hy = y - 150 * scale - jump;
        shapes += `<ellipse cx="${f(x + sway)}" cy="${f(hy)}" rx="${f(34 * scale)}" ry="${f(42 * scale)}"/>`;
        shapes += `<path d="M${f(x - 110 * scale + sway)} ${H + 20} C ${f(x - 100 * scale + sway)} ${f(hy + 70 * scale)} ${f(x - 40 * scale + sway)} ${f(hy + 40 * scale)} ${f(x + sway)} ${f(hy + 40 * scale)} C ${f(x + 40 * scale + sway)} ${f(hy + 40 * scale)} ${f(x + 100 * scale + sway)} ${f(hy + 70 * scale)} ${f(x + 110 * scale + sway)} ${H + 20} Z"/>`;
        // Hands up: a third of the crowd, more on the second half of the loop.
        const handsUp = (k + row) % 3 === 0 || (bar >= 4 && k % 2 === 0);
        if (handsUp) {
          const side = k % 2 ? 1 : -1;
          const reach = 140 + 30 * Math.sin((TAU * t) / 2 + k) + 20 * beat;
          const sx = x + side * 60 * scale + sway;
          const sy = hy + 60 * scale;
          const hx = sx + side * 40 * scale;
          const hand = sy - reach * scale;
          shapes += `<path d="M${f(sx)} ${f(sy)} L${f(hx)} ${f(hand)}" stroke="${shade}" stroke-width="${f(22 * scale)}" stroke-linecap="round"/>`;
          shapes += `<circle cx="${f(hx)}" cy="${f(hand - 8)}" r="${f(15 * scale)}"/>`;
        }
      }
      layers.push(`<g fill="${shade}">${shapes}</g>`);
    }
  }

  // --- Vignette ------------------------------------------------------------------------------------------------------
  defs.push('<radialGradient id="vig" cx="0.5" cy="0.45" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.7"/></radialGradient>');
  layers.push(`<rect width="${W}" height="${H}" fill="url(#vig)"/>`);

  const vbW = W / zoom;
  const vbH = H / zoom;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${f((W - vbW) / 2)} ${f((H - vbH) / 2)} ${f(vbW)} ${f(vbH)}" preserveAspectRatio="xMidYMid slice"><defs>${defs.join('')}</defs>${layers.join('')}</svg>`;
}
