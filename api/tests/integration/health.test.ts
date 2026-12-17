import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';

describe('Health Check Endpoint', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /health (liveness)', () => {
    it('should return 200 with liveness status', async () => {
      const response = await request(app.server)
        .get('/health')
        .expect(200);

      expect(response.body).toHaveProperty('status', 'ok');
      expect(response.body).toHaveProperty('timestamp');
    });

    it('should return valid ISO timestamp', async () => {
      const response = await request(app.server)
        .get('/health')
        .expect(200);

      const timestamp = new Date(response.body.timestamp);
      expect(timestamp.toISOString()).toBe(response.body.timestamp);
    });
  });

  describe('GET /health/ready (readiness)', () => {
    it('should return health status with dependency checks', async () => {
      const response = await request(app.server)
        .get('/health/ready');

      // Status should be healthy, degraded, or unhealthy
      expect(['healthy', 'degraded', 'unhealthy']).toContain(response.body.status);
      expect(response.body).toHaveProperty('timestamp');
      expect(response.body).toHaveProperty('version');
      expect(response.body).toHaveProperty('uptime_seconds');
      expect(response.body).toHaveProperty('checks');
      expect(response.body.checks).toHaveProperty('database');
      expect(response.body.checks).toHaveProperty('redis');
    });

    it('should return 200 when healthy or degraded', async () => {
      const response = await request(app.server)
        .get('/health/ready');

      if (response.body.status === 'unhealthy') {
        expect(response.status).toBe(503);
      } else {
        expect(response.status).toBe(200);
      }
    });
  });

  describe('GET /metrics', () => {
    it('should return Prometheus metrics', async () => {
      const response = await request(app.server)
        .get('/metrics')
        .expect(200);

      expect(response.headers['content-type']).toContain('text/plain');
      expect(response.text).toContain('http_request_duration_seconds');
      expect(response.text).toContain('http_requests_total');
    });
  });

  describe('GET /', () => {
    it('should redirect to /docs', async () => {
      const response = await request(app.server)
        .get('/')
        .expect(302);

      expect(response.headers.location).toBe('/docs');
    });
  });

  describe('GET /docs', () => {
    it("serves the API reference with a CSP that lets Scalar's inline script run (blank page otherwise)", async () => {
      const response = await request(app.server).get('/docs/').expect(200);
      const csp = String(response.headers['content-security-policy'] ?? '');
      expect(csp).toMatch(/script-src[^;]*'self'[^;]*'unsafe-inline'/);
      expect(csp).toMatch(/connect-src[^;]*'self'/);
      expect(csp).toContain("frame-ancestors 'self'");
    });

    it('keeps API responses free of that relaxed policy', async () => {
      const response = await request(app.server).get('/health');
      expect(String(response.headers['content-security-policy'] ?? '')).not.toContain('unsafe-inline');
    });
  });

  describe('404 Not Found', () => {
    it('should return 404 for unknown routes', async () => {
      const response = await request(app.server)
        .get('/unknown-route')
        .expect(404);

      expect(response.body).toEqual({
        status: 404,
        code: 'NOT_FOUND',
        message: 'Route not found',
      });
    });
  });

  describe('GET /openapi.json', () => {
    it('should return OpenAPI spec as JSON', async () => {
      const response = await request(app.server)
        .get('/openapi.json')
        .expect(200);

      expect(response.body).toHaveProperty('openapi', '3.1.0');
      expect(response.body).toHaveProperty('info');
      expect(response.body.info).toHaveProperty('title', 'Loomwork API');
    });
  });
});
