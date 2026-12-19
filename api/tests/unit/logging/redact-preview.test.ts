/** A preview link's token is its credential (spec 051): it is never written to the request log. */
import { describe, it, expect } from 'vitest';
import { hasPathToken, redactUrl, requestSerializer } from '../../../src/shared/logging/redact.js';
import { maskerFor } from '../../../src/shared/privacy/plugin.js';

describe('request log', () => {
  const token = 'Zk3vQ9y1c0mPq7d2LxW8uTn5rBhJ4sAaEeIiOoUu-_x';

  it('hides the token of a preview link, on every public route', () => {
    expect(redactUrl(`/preview/${token}`)).toBe('/preview/[redacted]');
    expect(redactUrl(`/preview/${token}/verify-code/`)).toBe('/preview/[redacted]/verify-code/');
    expect(redactUrl(`/preview/${token}?locale=fr&auth_token=cms_read_abc`)).toBe('/preview/[redacted]?locale=fr&auth_token=%5Bredacted%5D');
    expect(requestSerializer({ method: 'GET', url: `/preview/${token}/feedback/` }).url).not.toContain(token);
  });

  it('hides a draft\'s resume token: it opens a respondent\'s saved answers', () => {
    expect(redactUrl(`/v2/forms/contact/drafts/${token}/`)).toBe('/v2/forms/contact/drafts/[redacted]/');
    expect(redactUrl(`/v2/forms/contact/drafts/${token}/?auth_token=cms_read_abc`)).toBe('/v2/forms/contact/drafts/[redacted]/?auth_token=%5Bredacted%5D');
    expect(requestSerializer({ method: 'GET', url: `/v2/forms/contact/drafts/${token}` }).url).not.toContain(token);
    expect(hasPathToken(`/v2/forms/contact/drafts/${token}/`)).toBe(true);
    expect(hasPathToken(`/preview/${token}`)).toBe(true);
    // Saving a draft has no token in its address
    expect(redactUrl('/v2/forms/contact/drafts/')).toBe('/v2/forms/contact/drafts/');
    expect(hasPathToken('/v2/forms/contact/drafts/')).toBe(false);
    expect(hasPathToken('/v2/forms/contact/submissions/')).toBe(false);
  });

  it('leaves other addresses alone', () => {
    expect(redactUrl('/v2/preview/clx123/')).toBe('/v2/preview/clx123/');
    expect(redactUrl('/v2/pages/landing/preview/')).toBe('/v2/pages/landing/preview/');
    expect(redactUrl('/previews/abc')).toBe('/previews/abc');
  });
});

describe('masking for the demo visitor', () => {
  it('finds a route\'s masker with or without the trailing slash', () => {
    expect(maskerFor('GET', '/v2/bulk/')).toBeTypeOf('function');
    expect(maskerFor('GET', '/v2/bulk')).toBe(maskerFor('GET', '/v2/bulk/'));
    expect(maskerFor('GET', '/v2/admin/audit')).toBe(maskerFor('GET', '/v2/admin/audit/'));
    expect(maskerFor('GET', '/v2/pages/')).toBeUndefined();
  });
});
