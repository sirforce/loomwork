import { describe, it, expect, vi, afterEach } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { resolveActor } from '../../../src/shared/audit/actor.js';
import { signActor } from '../../../src/shared/audit/actor-signature.js';

function req(parts: Record<string, unknown>, actorHeader?: string): FastifyRequest {
  return { headers: actorHeader ? { 'x-loomwork-actor': actorHeader } : {}, ...parts } as unknown as FastifyRequest;
}

describe('audit actor attribution (spec 056)', () => {
  it('names the API key by id and prefix', () => {
    expect(resolveActor(req({ apiTokenId: 'tok_1', apiTokenPrefix: 'cms_read_abc', tokenType: 'READ' }))).toEqual({
      actorType: 'api_key',
      actorId: 'tok_1',
      actorLabel: 'cms_read_abc',
    });
  });

  it('takes the person from X-Loomwork-Actor on a write key', () => {
    expect(
      resolveActor(req({ apiTokenId: 'tok_2', apiTokenPrefix: 'cms_write_ab', tokenType: 'WRITE' }, 'ada@example.com'))
    ).toEqual({ actorType: 'user', actorId: 'tok_2', actorLabel: 'ada@example.com' });
  });

  it('ignores X-Loomwork-Actor on a read key', () => {
    expect(
      resolveActor(req({ apiTokenId: 'tok_1', apiTokenPrefix: 'cms_read_abc', tokenType: 'READ' }, 'ada@example.com'))
    ).toEqual({ actorType: 'api_key', actorId: 'tok_1', actorLabel: 'cms_read_abc' });
  });

  it('ignores X-Loomwork-Actor without any authentication', () => {
    expect(resolveActor(req({}, 'ada@example.com'))).toEqual({ actorType: 'anonymous' });
  });

  it('records the MCP server as actor mcp', () => {
    expect(
      resolveActor(req({ apiTokenId: 'tok_2', apiTokenPrefix: 'cms_write_ab', tokenType: 'WRITE' }, 'mcp'))
    ).toEqual({ actorType: 'mcp', actorId: 'tok_2', actorLabel: 'mcp (cms_write_ab)' });
  });

  it('ignores a header that is neither an email nor mcp', () => {
    expect(
      resolveActor(req({ apiTokenId: 'tok_2', apiTokenPrefix: 'cms_write_ab', tokenType: 'WRITE' }, '<script>'))
    ).toEqual({ actorType: 'api_key', actorId: 'tok_2', actorLabel: 'cms_write_ab' });
  });

  it('accepts the header from the internal provisioning secret, else records the system', () => {
    expect(resolveActor(req({ provisioning: true }, 'owner@example.com'))).toEqual({
      actorType: 'user',
      actorLabel: 'owner@example.com',
    });
    expect(resolveActor(req({ provisioning: true }))).toEqual({ actorType: 'system', actorLabel: 'provisioning' });
  });

  it('names a signed-in API user (JWT)', () => {
    expect(resolveActor(req({ user: { id: 'user_1', organizationId: 'org', role: 'ADMIN' } }))).toEqual({
      actorType: 'user',
      actorId: 'user_1',
    });
  });
});

describe('audit actor attribution in production', () => {
  const SECRET = 'c'.repeat(64);
  afterEach(() => vi.unstubAllEnvs());
  const writeKey = { apiTokenId: 'tok_9', apiTokenPrefix: 'cms_write_zz', tokenType: 'WRITE' };
  const withHeaders = (headers: Record<string, string>, parts: Record<string, unknown> = writeKey) => ({ headers, ...parts }) as unknown as FastifyRequest;

  it('a write key that only names someone is recorded as the key, not the person', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PROVISIONING_SECRET', SECRET);
    expect(resolveActor(withHeaders({ 'x-loomwork-actor': 'owner@example.com' }))).toEqual({ actorType: 'api_key', actorId: 'tok_9', actorLabel: 'cms_write_zz' });
  });

  it('the Admin UI, which signs the name, is recorded as the person', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PROVISIONING_SECRET', SECRET);
    const headers = { 'x-loomwork-actor': 'ada@example.com', 'x-loomwork-actor-signature': signActor('ada@example.com', SECRET) };
    expect(resolveActor(withHeaders(headers))).toEqual({ actorType: 'user', actorId: 'tok_9', actorLabel: 'ada@example.com' });
  });

  it('mcp and provisioning requests keep working without a signature', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PROVISIONING_SECRET', SECRET);
    expect(resolveActor(withHeaders({ 'x-loomwork-actor': 'mcp' })).actorType).toBe('mcp');
    expect(resolveActor(withHeaders({ 'x-loomwork-actor': 'ada@example.com' }, { provisioning: true }))).toEqual({ actorType: 'user', actorLabel: 'ada@example.com' });
  });
});
