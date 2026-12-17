#!/usr/bin/env node
/**
 * Build samples/tools/data/wayfarer-geo.json, the coastlines and borders the Wayfarer
 * Journal locator maps are drawn from (samples/tools/sets/wayfarer-journal.mjs).
 *
 *   node samples/tools/data/build-wayfarer-geo.mjs <path to an unpacked world-atlas package>
 *
 * Source: Natural Earth 1:50m countries and 1:110m land (public domain,
 * https://www.naturalearthdata.com), as TopoJSON in the world-atlas npm package
 * (ISC, https://github.com/topojson/world-atlas). Get it with
 * `npm pack world-atlas@2 && tar xzf world-atlas-*.tgz` and pass ./package.
 *
 * For each destination in wayfarer-journal/content/items/destinations.json the
 * countries are clipped to a box around it, and coordinates are rounded, so the
 * committed file stays small. Only rerun this when destinations change.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '../..');

/** Half the height of the regional map, in degrees of latitude. */
export const SPAN = { porto: 3, kyoto: 3, 'hoi-an': 4, 'isle-of-skye': 2.5, 'luang-prabang': 5, oaxaca: 5, 'lofoten-islands': 3, dolomites: 2.5, svalbard: 3, tasmania: 3.5, fiordland: 4, 'torres-del-paine': 5, 'namib-desert': 6, 'marrakech-high-atlas': 3.5 };
export const ASPECT = 820 / 760; // map panel height / width (wayfarer-journal.mjs locatorSvg)

/** Decode a TopoJSON object into a list of polygons (each a list of rings of [lon, lat]). */
function decode(topo, name) {
  const { scale, translate } = topo.transform;
  const arcs = topo.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]);
  });
  const ring = (ids) => {
    const r = ids.flatMap((i, k) => {
      const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
      return k ? a.slice(1) : a;
    });
    // Rings that cross the antimeridian (Chukotka, Fiji) jump between 180 and -180: move the
    // smaller far-east or far-west part across, so the ring stays continuous
    if (!r.some((p, k) => k && Math.abs(p[0] - r[k - 1][0]) > 180)) return r;
    const east = r.filter(([x]) => x > 90).length;
    const west = r.filter(([x]) => x < -90).length;
    return r.map(([x, y]) => [west <= east && x < -90 ? x + 360 : east < west && x > 90 ? x - 360 : x, y]);
  };
  const polys = [];
  for (const g of topo.objects[name].geometries) {
    if (g.type === 'Polygon') polys.push({ id: g.properties?.name ?? g.id, rings: g.arcs.map(ring) });
    if (g.type === 'MultiPolygon') for (const p of g.arcs) polys.push({ id: g.properties?.name ?? g.id, rings: p.map(ring) });
  }
  return polys;
}

/** Sutherland–Hodgman clip of a ring to a lon/lat box. */
function clip(ring, [x0, y0, x1, y1]) {
  const edges = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  let out = ring;
  for (const [inside, cross] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cross(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cross(prev, cur));
    }
    if (!out.length) break;
  }
  return out;
}

const area = (r) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

const round = (ring, d) => {
  const f = 10 ** d;
  const pts = ring.map(([x, y]) => [Math.round(x * f) / f, Math.round(y * f) / f]);
  return pts.filter((p, i) => !i || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
};

/** The lon/lat box of a destination's regional map (equirectangular, corrected for latitude). */
export function boxFor(id, lat, lng) {
  const h = SPAN[id] ?? 4;
  const w = h / ASPECT / Math.cos((lat * Math.PI) / 180);
  return [lng - w, lat - h, lng + w, lat + h];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2];
  if (!dir) {
    console.log('Usage: build-wayfarer-geo.mjs <world-atlas package dir>');
    process.exit(2);
  }
  const countries = decode(JSON.parse(fs.readFileSync(path.join(dir, 'countries-50m.json'), 'utf8')), 'countries');
  const land = decode(JSON.parse(fs.readFileSync(path.join(dir, 'land-110m.json'), 'utf8')), 'land');
  const dests = JSON.parse(fs.readFileSync(path.join(SAMPLES, 'wayfarer-journal/content/items/destinations.json'), 'utf8'));
  const out = {
    source: 'Natural Earth 1:50m countries and 1:110m land (public domain), via the world-atlas package (ISC). Built by build-wayfarer-geo.mjs.',
    world: land.flatMap((p) => p.rings.map((r) => round(r, 1))).filter((r) => r.length > 3),
    destinations: {},
  };
  for (const d of dests) {
    const { latitude: lat, longitude: lng } = d.fields;
    const box = boxFor(d.id, lat, lng);
    const pad = [box[0] - 2, box[1] - 2, box[2] + 2, box[3] + 2];
    const polys = [];
    for (const c of countries) {
      const rings = c.rings.map((r) => round(clip(r, pad), 2)).filter((r) => r.length > 3 && Math.abs(area(r)) > 1e-4);
      if (rings.length) polys.push({ country: c.id, rings });
    }
    out.destinations[d.id] = { box: box.map((v) => Math.round(v * 1000) / 1000), polygons: polys };
  }
  const file = path.join(HERE, 'wayfarer-geo.json');
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(`✓ ${path.relative(process.cwd(), file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
}
