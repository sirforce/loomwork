/**
 * PostHog on loomwork.link (src/lib/loomwork/analytics.ts, the Astro starter's copy): posthog-js runs in its
 * cookieless mode, and the privacy page says what that means.
 */
import { describe, expect, it } from 'vitest';
import { PROVIDERS, analyticsConfig, posthogOptions } from '../../src/lib/loomwork/analytics';

describe('PostHog', () => {
  it('starts posthog-js in cookieless mode, with no person profiles, replay or autocapture', () => {
    const c = analyticsConfig({ POSTHOG_KEY: 'phc_testprojectkey0123456789', POSTHOG_HOST: 'https://eu.i.posthog.com/' }).posthog!;
    expect(posthogOptions(c)).toEqual({
      api_host: 'https://eu.i.posthog.com',
      cookieless_mode: 'always',
      persistence: 'memory',
      person_profiles: 'identified_only',
      capture_pageview: 'history_change',
      disable_session_recording: true,
      autocapture: false,
    });
  });

  it('explains the daily-salted visitor hash on the privacy page', () => {
    const t = PROVIDERS.posthog.privacy;
    expect(t).toMatch(/without cookies or browser storage/);
    expect(t).toMatch(/one-way hash of your IP address and browser string/);
    expect(t).toMatch(/salt that changes every day/);
    expect(t).toMatch(/No profile is created/);
  });
});
