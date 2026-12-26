/**
 * The Volta product-launch set (spec 059 §2): the bike model and its generated layers and sequences, the motion
 * sections' content, the commerce variants the colour switcher binds to, and every sample form's definition.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { buildPack, listSets, SAMPLES_DIR } from '../lib/pack.mjs';
import { imageSize, mimeFor } from '../lib/media.mjs';
import { bikeModel, bikeSvg, camera, COLOURWAYS, EXPLODE, explodePercent, GEOMETRY, PARTS, partAnchor, rng, spinAngles } from '../lib/volta-bike.mjs';
import { COLOUR_ORDER, EXPLODE_CAMERA, SPIN_FRAMES, spinFile } from '../sets/volta.mjs';

const media = path.join(SAMPLES_DIR, 'volta', 'media');
const generated = JSON.parse(fs.readFileSync(path.join(media, 'generated.json'), 'utf8'));
const { pkg } = buildPack('volta', { inlineMedia: false });
const sectionsOf = (slug) => pkg.pages.find((p) => p.slug === slug).versions[0].fields.sections;
const itemsOf = (key) => pkg.collection_items.filter((i) => i.collection === key);

describe('the bike model', () => {
  test('every element belongs to a known part, and every part has elements', () => {
    const model = bikeModel();
    for (const e of model) assert.ok(PARTS.includes(e.part), e.part);
    for (const p of PARTS) assert.ok(model.some((e) => e.part === p), `no ${p}`);
  });

  test('each wheel has an axle through its hub, so the rotor and the rear sprocket read as sharing one axis from any angle', () => {
    const model = bikeModel();
    const sprocket = model.find((e) => e.part === 'drivetrain' && e.kind === 'disc' && e.c[0] === GEOMETRY.rearAxle[0] && e.c[1] === GEOMETRY.rearAxle[1] && !e.fill);
    assert.ok(sprocket, 'rear sprocket');
    for (const [part, [x, y]] of [['wheel-rear', GEOMETRY.rearAxle], ['wheel-front', GEOMETRY.frontAxle]]) {
      const onAxis = (p) => p[0] === x && p[1] === y;
      const axle = model.find((e) => e.part === part && e.kind === 'tube' && onAxis(e.a) && onAxis(e.b));
      assert.ok(axle, `${part} axle`);
      const [near, far] = [Math.max(axle.a[2], axle.b[2]), Math.min(axle.a[2], axle.b[2])];
      assert.ok(far <= -55, `${part} axle reaches the rotor`);
      if (part === 'wheel-rear') assert.ok(near >= sprocket.z, 'the rear axle reaches the sprocket');
      // an end cap on the near side, in front of everything else on the axis
      const cap = model.find((e) => e.part === part && e.kind === 'disc' && e.fill && e.c[0] === x && e.c[1] === y && e.z >= near);
      assert.ok(cap, `${part} axle cap`);
    }
  });

  test('spin angles are evenly spaced, start side-on and never repeat 360', () => {
    assert.deepEqual(spinAngles(4), [0, 90, 180, 270]);
    assert.equal(spinAngles(36)[1], 10);
    assert.equal(spinAngles(36).length, 36);
    assert.throws(() => spinAngles(1));
    assert.throws(() => spinAngles(2.5));
  });

  test('the camera puts the bike centre in the middle at angle 0 and mirrors it at 180', () => {
    const c0 = camera({ angle: 0 });
    const [x0] = c0.project([580, 500, 0]);
    assert.equal(Math.round(x0), 700);
    const [front0] = c0.project([1160, 345, 0]);
    const [front180] = camera({ angle: 180 }).project([1160, 345, 0]);
    assert.ok(front0 > 700 && front180 < 700, 'the front wheel swaps sides');
  });

  test('exploded offsets are percentages of the layer canvas', () => {
    const { x, y } = explodePercent('wheel-front', EXPLODE_CAMERA);
    assert.equal(x, Math.round(((EXPLODE['wheel-front'].offset[0] * 0.6) / 1400) * 1000) / 10);
    assert.equal(y, 0);
    assert.ok(explodePercent('motor', EXPLODE_CAMERA).y > 0, 'the motor drops down');
    assert.ok(explodePercent('frame', EXPLODE_CAMERA).y < 0, 'the frame lifts up');
  });

  test('part anchors fall inside the canvas, and the wheels sit either side of the centre', () => {
    for (const p of PARTS) {
      const a = partAnchor(p, EXPLODE_CAMERA);
      assert.ok(a.x > 0 && a.x < 100 && a.y > 0 && a.y < 100, `${p}: ${JSON.stringify(a)}`);
    }
    assert.ok(partAnchor('wheel-rear', EXPLODE_CAMERA).x < 50 && partAnchor('wheel-front', EXPLODE_CAMERA).x > 50);
    // Round and small parts are labelled below themselves, so the label never covers the part
    for (const p of ['wheel-rear', 'wheel-front', 'motor', 'drivetrain']) assert.equal(EXPLODE[p].labelBelow, true);
    assert.ok(partAnchor('wheel-rear', EXPLODE_CAMERA).y > partAnchor('frame', EXPLODE_CAMERA).y);
  });

  test('drawings are deterministic SVG', () => {
    assert.equal(bikeSvg({ colour: COLOURWAYS.moss, angle: 30 }), bikeSvg({ colour: COLOURWAYS.moss, angle: 30 }));
    assert.match(bikeSvg({ parts: ['battery'] }), /^<svg [^>]*width="1400" height="860"/);
    const r1 = rng(5);
    const r2 = rng(5);
    assert.equal(r1(), r2());
  });
});

describe('generated media', () => {
  const byFile = new Map(generated.map((g) => [g.file, g]));

  test(`a ${SPIN_FRAMES}-frame spin sequence, in order, 960 × 600, small enough to preload`, () => {
    const frames = generated.filter((g) => g.sequence === 'spin').sort((a, b) => a.frame - b.frame);
    assert.equal(frames.length, SPIN_FRAMES);
    frames.forEach((g, i) => {
      assert.equal(g.file, spinFile(i));
      const buf = fs.readFileSync(path.join(media, g.file));
      assert.deepEqual(imageSize(buf, mimeFor(g.file)), { width: 960, height: 600 });
      assert.ok(buf.length < 60 * 1024, `${g.file} is ${buf.length} bytes`);
    });
  });

  test('exploded layers share one canvas and carry their alignment', () => {
    for (const part of PARTS) {
      const g = byFile.get(`explode-${part}.webp`);
      assert.ok(g, part);
      assert.deepEqual(g.canvas, { width: EXPLODE_CAMERA.width, height: EXPLODE_CAMERA.height });
      assert.deepEqual(g.explode, explodePercent(part, EXPLODE_CAMERA));
      assert.deepEqual(imageSize(fs.readFileSync(path.join(media, g.file)), 'image/webp'), g.canvas);
    }
  });

  test('hero layers: sky, city, road and the bike in every colourway', () => {
    for (const f of ['hero-sky.webp', 'hero-city.webp', 'hero-road.webp', ...COLOUR_ORDER.map((c) => `hero-bike-${c}.webp`)]) assert.ok(byFile.has(f), f);
    for (const c of COLOUR_ORDER) assert.ok(byFile.has(`colour-${c}.webp`), c);
  });
});

describe('motion sections in the content', () => {
  test('the home page leads with a parallax hero whose subject layer swaps with the colour switcher', () => {
    const [hero] = sectionsOf('home');
    assert.equal(hero.type, 'parallax_hero');
    const roles = hero.fields.layers.map((l) => l.role);
    assert.deepEqual(roles, ['background', 'midground', 'foreground', 'subject']);
    const depths = hero.fields.layers.map((l) => l.depth);
    assert.deepEqual([...depths].sort((a, b) => a - b), depths, 'layers go from slow (far) to fast (near)');
    assert.equal(hero.fields.layers.filter((l) => l.colour_swap).length, 1);
    for (const l of hero.fields.layers) if (l.role !== 'subject') assert.equal(l.image_alt, '', 'scenery layers are decorative');
  });

  test('the exploded view lists every part with offsets matching the generated layers', () => {
    const ex = sectionsOf('home').find((s) => s.type === 'exploded_view');
    assert.equal(ex.fields.layers.length, PARTS.length);
    for (const l of ex.fields.layers) {
      const g = generated.find((x) => l.image.endsWith(`/${x.file}`));
      assert.ok(g, l.image);
      assert.deepEqual({ x: l.offset_x, y: l.offset_y }, g.explode);
      assert.deepEqual({ x: l.anchor_x, y: l.anchor_y }, g.anchor);
    }
  });

  test('the image sequence lists all frames in order', () => {
    const seq = sectionsOf('home').find((s) => s.type === 'image_sequence');
    assert.deepEqual(
      seq.fields.frames.map((u) => u.split('/').pop()),
      Array.from({ length: SPIN_FRAMES }, (_, i) => spinFile(i))
    );
  });

  test('every colourway on the colour switcher matches deposit variants in every size', () => {
    const sw = sectionsOf('home').find((s) => s.type === 'colour_switcher');
    const product = pkg.collection_items.find((i) => i.ref === sw.fields.product);
    assert.equal(product.collection, 'products');
    const variants = product.versions[0].fields.variants;
    const sizes = new Set(variants.map((v) => v.options.find((o) => o.name === 'Frame size').value));
    assert.equal(sizes.size, 3);
    for (const ref of sw.fields.colourways) {
      const cw = pkg.collection_items.find((i) => i.ref === ref).versions[0].fields;
      const matching = variants.filter((v) => v.options.some((o) => o.name === sw.fields.option_name && o.value === cw.option_value));
      assert.equal(matching.length, sizes.size, cw.name);
      assert.ok(matching.every((v) => v.image === cw.image), `${cw.name} variants show its render`);
      assert.match(cw.swatch, /^#[0-9a-f]{6}$/i);
    }
  });

  test('the story band covers every story moment, in order', () => {
    const band = sectionsOf('design').find((s) => s.type === 'story_band');
    assert.deepEqual(band.fields.moments, itemsOf('story-moments').map((i) => i.ref));
  });
});

// --- Forms: every sample form is a valid @loomwork-cms/forms definition --------------------------------------------
const require = createRequire(path.join(SAMPLES_DIR, '..', 'packages', 'forms', 'package.json'));
let forms = null;
try {
  forms = require('./dist/index.cjs');
} catch {
  // packages/forms not built: run `pnpm --filter @loomwork-cms/forms build`
}

describe('forms', { skip: !forms && 'build @loomwork-cms/forms first' }, () => {
  for (const slug of listSets()) {
    const { pkg: p } = buildPack(slug, { inlineMedia: false });
    for (const f of p.forms) {
      test(`${slug}/${f.key} passes validateDefinition, and its pipeline jumps to steps that exist`, () => {
        const result = forms.validateDefinition(f.definition);
        const errors = Array.isArray(result) ? result : (result?.errors ?? []);
        assert.deepEqual(errors, []);
        const steps = f.settings?.pipeline?.steps ?? [];
        const ids = new Set(steps.map((s) => s.id));
        assert.equal(ids.size, steps.length, 'step ids are unique');
        for (const s of steps) {
          if (s.next) assert.ok(ids.has(s.next), `${s.id}.next → ${s.next}`);
          for (const pth of s.config?.paths ?? []) assert.ok(ids.has(pth.goto), `${s.id} → ${pth.goto}`);
          if (s.config?.otherwise) assert.ok(ids.has(s.config.otherwise), `${s.id} otherwise → ${s.config.otherwise}`);
        }
      });
    }
  }

  test('book-test-ride routes each city to its own studio', () => {
    const form = pkg.forms.find((f) => f.key === 'book-test-ride');
    const cities = form.definition.fields.find((x) => x.key === 'city').options.map((o) => o.value);
    const branch = form.settings.pipeline.steps.find((s) => s.type === 'branch');
    const routed = [...branch.config.paths.map((pth) => pth.when.value), 'otherwise'];
    assert.equal(routed.length, cities.length);
    for (const pth of branch.config.paths) assert.ok(cities.includes(pth.when.value));
    const targets = [...branch.config.paths.map((pth) => pth.goto), branch.config.otherwise];
    assert.equal(new Set(targets).size, cities.length, 'one studio per city');
    for (const t of targets) assert.equal(form.settings.pipeline.steps.find((s) => s.id === t).type, 'assign');
  });
});
