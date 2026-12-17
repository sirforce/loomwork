import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { resetConfigCache } from '../../src/config/index.js';
import { resetEnvCache } from '../../src/config/env.js';

describe('global rate limit', () => {
  let app: FastifyInstance;
  const saved = { max: process.env.RATE_LIMIT_MAX };

  beforeAll(async () => {
    process.env.RATE_LIMIT_MAX = '2';
    resetEnvCache();
    resetConfigCache();
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    if (saved.max === undefined) delete process.env.RATE_LIMIT_MAX;
    else process.env.RATE_LIMIT_MAX = saved.max;
    resetEnvCache();
    resetConfigCache();
  });

  it('answers 429 RATE_LIMITED (not 500) once the limit is reached', async () => {
    await request(app.server).get('/v2/seo/robots.txt');
    await request(app.server).get('/v2/seo/robots.txt');
    const res = await request(app.server).get('/v2/seo/robots.txt');
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });
});
