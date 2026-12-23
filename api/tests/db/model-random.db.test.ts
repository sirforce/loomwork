/**
 * Spec 079, 4.6: whatever was done to a model, going back to a version brings its fields back with the content they
 * had. Random histories from a fixed seed; more of them with MODEL_RANDOM=<how many>, others with MODEL_SEED.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Headers = Record<string, string>;
const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const picker = (...components: string[]) => ({ key: 'sections', type: 'component_picker', components });
const HERO = [text('big'), text('small')];
const TOUR = { fields: [text('price'), text('place'), { key: 'days', type: 'repeater', fields: [text('spot')] }, picker('hero')], components: { hero: { fields: HERO } } };
const BLOCKS = [{ type: 'hero', fields: { big: 'B', small: 'S' } }];

describe('random histories of the content model (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let dev: Headers;
  let prod: Headers;
  beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
  afterAll(async () => app.close());

  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, headers: Headers, payload?: object) => {
    const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
    return { status: res.statusCode, body: (res.body ? res.json() : {}) as Any };
  };
  const ok = async (...args: Parameters<typeof call>) => { const r = await call(...args); if (r.status >= 300) throw new Error(`${args[0]} ${args[1]} ${r.status} ${JSON.stringify(r.body).slice(0, 600)}`); return r.body.data ?? r.body; };
  const typeId = async (headers: Headers, slug = 'tour') => ((await ok('GET', '/v2/admin/page-types/', headers)) as Any[]).find((t) => t.slug === slug)!.id as string;
  const schemaOf = async (headers: Headers, slug = 'tour') => (await ok('GET', `/v2/admin/page-types/${await typeId(headers, slug)}`, headers)).schema as Any;
  const change = async (headers: Headers, edit: (s: Any) => void, renames?: object) => { const schema = await schemaOf(headers); edit(schema); return ok('PATCH', `/v2/admin/page-types/${await typeId(headers)}`, headers, { schema, ...(renames && { renames }) }); };
  const page = async (headers: Headers, slug = 'rome') => (await ok('GET', `/v2/pages/tour/${slug}/`, headers)).fields as Any;



  const RUNS = Number(process.env.MODEL_RANDOM ?? 12);
  const SEED = Number(process.env.MODEL_SEED ?? 1);
  const KEYS = ['price', 'place', 'cost', 'spot', 'extra'];
  const at = '/v2/admin/page-types/';

  let steps = 0;
  let refused = 0;
  it.each(Array.from({ length: RUNS }, (_, run) => run))('run %i gives the first version its content back', async (run) => {
    let state = SEED * 7919 + run * 104729 + 1;
    const random = (n: number) => { state = (state * 48271) % 2147483647; return state % n; };
    const log: string[] = [];
    fx = await createAccessFixture();
    dev = fx.bearer(fx.env.aDev.write);
    const id = (await ok('POST', at, dev, { name: 'Tour', slug: 'tour', schema: TOUR })).id as string;
    await ok('POST', '/v2/pages/', dev, { page_type: 'tour', slug: 'rome', status: 'published', fields: { title: 'Rome', price: '10', place: 'Forum', days: [{ spot: 'Tiber' }, { spot: 'Appia' }], sections: BLOCKS } });
    const original = await page(dev);
    const length = 3 + random(7);
    for (let i = 0; i < length; i++) {
      const what = random(10);
      if (what === 0) {
        const gone = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
        if (!gone.length) continue;
        const one = gone[random(gone.length)];
        const key = random(2) ? one.key : KEYS[random(KEYS.length)];
        const r = await call('POST', `${at}${id}/retired-fields/${one.id}/restore/`, dev, { key });
        log.push(`put back ${one.path} as ${key}: ${r.status}`);
        continue;
      }
      if (what === 1) {
        const versions = (await ok('GET', `${at}${id}/versions/`, dev)) as Any[];
        const number = 1 + random(versions.length);
        const r = await call('POST', `${at}${id}/versions/${number}/restore/`, dev, {});
        log.push(`restore ${number}: ${r.status}`);
        continue;
      }
      const schema = await schemaOf(dev);
      const days = schema.fields.find((f: Any) => f.type === 'repeater');
      const inside = days && random(3) === 0;
      const list = (inside ? days.fields : schema.fields) as Any[];
      const container = inside ? `${days.key}.` : '';
      const renames: Record<string, string> = {};
      const f = list[random(list.length || 1)];
      if (what < 5 && f) {
        const to = f.type === 'repeater' ? ['days', 'legs'][random(2)]! : f.type === 'component_picker' ? ['sections', 'blocks'][random(2)]! : KEYS[random(KEYS.length)]!;
        if (list.some((x) => x.key === to)) continue;
        renames[`${container}${f.key}`] = to;
        log.push(`rename ${container}${f.key} to ${to}`);
        f.key = to;
      } else if (what < 8 && f) { list.splice(list.indexOf(f), 1); log.push(`remove ${container}${f.key}`); }
      else {
        const key = KEYS[random(KEYS.length)]!;
        if (list.some((x) => x.key === key)) continue;
        list.push(text(key));
        log.push(`add ${container}${key}`);
      }
      const r = await call('PATCH', `${at}${id}`, dev, { schema, ...(Object.keys(renames).length && { renames }) });
      if (r.status >= 300) log.push(`  refused: ${r.body.code}`);
      steps++;
    }
    const preview = await call('POST', `${at}${id}/versions/1/preview/`, dev, {});
    const back = await call('POST', `${at}${id}/versions/1/restore/`, dev, {});
    const story = `seed ${SEED}, run ${run}:\n${log.join('\n')}`;
    expect(back.status, `${story}\n${JSON.stringify(back.body)}`).toBe(preview.status);
    // A list with fields taken out of it can't go before those are settled: said, and nothing is changed
    if (back.status === 409) { expect(back.body.code, story).toBe('RETIRED_FIELDS_INSIDE'); refused++; return; }
    expect(back.status, `${story}\n${JSON.stringify(back.body)}`).toBe(200);
    expect(back.body.data, story).toEqual(preview.body.data.changes);
    expect((await schemaOf(dev)).fields, story).toEqual(TOUR.fields);
    expect(await page(dev), story).toEqual(original);
  });
  it('most of them could be restored', () => {
    expect(steps).toBeGreaterThan(RUNS);
    expect(refused).toBeLessThan(RUNS / 2);
  });
});
