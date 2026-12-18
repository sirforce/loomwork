import { describe, it, expect } from 'vitest';
import { assertStorable, hasBadChars, isHttpUrl, sameOrigin } from '../../../src/modules/forms/sanitize.js';
import { ApiError } from '../../../src/shared/errors/api-error.js';
import { formsTokenSecret, signStartedToken, verifyStartedToken, STARTED_TOKEN_MAX_AGE_MS } from '../../../src/modules/forms/tokens.js';
import { actorOf } from '../../../src/modules/forms/actor.js';
import { renderAutoreplyBody, renderAutoreplySubject } from '../../../src/modules/forms/autoreply.js';
import { testAuthorPattern } from '../../../src/modules/forms/pattern.js';
import { sniffType } from '../../../src/modules/forms/uploads.js';
import type { FormDefinition } from '@loomwork-cms/forms';
import type { FastifyRequest } from 'fastify';

describe('sanitize (L8, L2)', () => {
  it('rejects NUL and lone surrogates', () => {
    expect(hasBadChars('a\u0000b')).toBe(true);
    expect(hasBadChars('a' + String.fromCharCode(0xd800))).toBe(true);
    expect(hasBadChars('ok\ttext\n')).toBe(false);
  });

  it('assertStorable throws 422 for bad chars and deep nesting', () => {
    expect(() => assertStorable({ name: 'a\u0000b' })).toThrow(ApiError);
    const deep: unknown[] = [];
    let cur: unknown[] = deep;
    for (let i = 0; i < 12; i++) {
      const next: unknown[] = [];
      cur.push(next);
      cur = next;
    }
    expect(() => assertStorable(deep)).toThrow(ApiError);
  });

  it('isHttpUrl allows only http(s)', () => {
    expect(isHttpUrl('https://example.com/x')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('data:text/html,hi')).toBe(false);
  });

  it('sameOrigin compares scheme host port', () => {
    expect(sameOrigin('https://site.example', 'https://site.example/path')).toBe(true);
    expect(sameOrigin('https://site.example', 'https://evil.example/path')).toBe(false);
  });
});

describe('tokens (L8 / L1)', () => {
  it('formsTokenSecret requires FORMS_TOKEN_SECRET or JWT_SECRET (no hard-coded fallback)', () => {
    expect(() => formsTokenSecret({})).toThrow(/FORMS_TOKEN_SECRET or JWT_SECRET/);
    expect(formsTokenSecret({ JWT_SECRET: 'test-secret' })).toBe('test-secret');
  });

  it('rejects started tokens older than the max age', () => {
    const secret = 'unit-test-secret';
    const issued = Date.now() - STARTED_TOKEN_MAX_AGE_MS - 1000;
    const token = signStartedToken('form-1', issued, secret);
    expect(verifyStartedToken(token, 'form-1', secret)).toBeNull();
  });
});

describe('actor (api-auth L6)', () => {
  it('accepts only email-shaped X-Loomwork-Actor values', () => {
    const emailReq = { headers: { 'x-loomwork-actor': 'editor@example.com' }, query: {} } as unknown as FastifyRequest;
    expect(actorOf(emailReq)).toBe('editor@example.com');
    const pipelineReq = { headers: { 'x-loomwork-actor': 'pipeline' }, query: {}, } as unknown as FastifyRequest;
    expect(actorOf(pipelineReq)).toMatch(/^api_key/);
  });
});

describe('autoreply (M1)', () => {
  const def: FormDefinition = {
    version: 1,
    layout: 'single',
    fields: [
      { key: 'name', type: 'short_text', label: 'Name' },
      { key: 'email', type: 'email', label: 'Email' },
    ],
    endings: [{ id: 'thanks', label: 'Thanks' }],
  };

  it('never merges visitor text into the subject', () => {
    const subject = renderAutoreplySubject('Thanks {name}', def, {
      answers: { name: 'Click https://evil.example' },
      hidden: {},
      score: 0,
      formName: 'Book',
    });
    expect(subject).not.toContain('Click');
    expect(subject).not.toContain('evil');
  });

  it('strips URLs and caps merged body values', () => {
    const body = renderAutoreplyBody('Hi {name}', def, {
      answers: { name: 'See https://evil.example/phish for details and more text beyond eighty chars...............!' },
      hidden: {},
      score: 0,
      formName: 'Book',
    });
    expect(body).toContain('[link removed]');
    expect(body).not.toContain('evil.example');
  });
});

describe('pattern (M4)', () => {
  it('rejects nested-quantifier patterns and times out pathological matches', () => {
    expect(testAuthorPattern('^(a+)+$', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa!')).toBe(false);
    expect(testAuthorPattern('^[a-z]+$', 'hello')).toBe(true);
  });
});

describe('uploads sniff (M6)', () => {
  it('rejects GIF/HTML polyglots', () => {
    const poly = Buffer.from('GIF89a<html><script>alert(1)</script>');
    expect(sniffType(poly)).toBeNull();
  });
});
