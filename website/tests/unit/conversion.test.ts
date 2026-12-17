import { describe, expect, it } from 'vitest';
import { ctaFor } from '../../src/lib/cta';
import { tryCms } from '../../src/lib/try-cms';

describe('ctaFor: conversion events for calls to action', () => {
  it('quick starts are "Start with <framework>"', () => {
    expect(ctaFor('/start/nuxt/')).toEqual({ event: 'cta_start', props: { framework: 'nuxt' } });
  });
  it('the demos page and the live demo hosts are "See the demos"', () => {
    expect(ctaFor('/demos/')).toEqual({ event: 'cta_demos', props: {} });
    expect(ctaFor('https://coffee.loomwork.link')).toEqual({ event: 'cta_demos', props: { demo: 'coffee' } });
    expect(ctaFor('https://dj.loomwork.link/')).toEqual({ event: 'cta_demos', props: { demo: 'dj' } });
  });
  it('the repository is "Star on GitHub"', () => {
    expect(ctaFor('https://github.com/sirforce/loomwork')).toEqual({ event: 'cta_star', props: {} });
    expect(ctaFor('https://github.com/sirforce/loomwork/tree/main/starters/astro')).toEqual({ event: 'cta_source', props: { path: 'tree/main/starters/astro' } });
  });
  it('sample downloads, the quick start guide and the CMS demo', () => {
    expect(ctaFor('/samples/relay.loomwork.json')).toEqual({ event: 'sample_download', props: { set: 'relay' } });
    expect(ctaFor('/docs/quick-start/')).toEqual({ event: 'cta_quick_start', props: {} });
    expect(ctaFor('https://cms.loomwork.link')).toEqual({ event: 'cta_try_cms', props: {} });
  });
  it('anything else is not a conversion', () => {
    expect(ctaFor('/blog/')).toBeNull();
    expect(ctaFor('https://example.com')).toBeNull();
    expect(ctaFor('')).toBeNull();
  });
});

describe('tryCms: the published visitor login', () => {
  const base = { adminUrl: 'https://cms.loomwork.link', email: 'demo@loomwork.link' };
  it('shows the login when the password is published through the environment', () => {
    expect(tryCms({ ...base, password: ' visitor-pass ' })).toEqual({ open: true, adminUrl: 'https://cms.loomwork.link', email: 'demo@loomwork.link', password: 'visitor-pass' });
  });
  it('asks people to request access when it is not set', () => {
    expect(tryCms({ ...base, password: '' })).toEqual({ open: false, adminUrl: 'https://cms.loomwork.link', contactHref: '/contact/' });
    expect(tryCms({ ...base, password: undefined })).toMatchObject({ open: false });
  });
});

import { demoShot } from '../../src/lib/demos';

describe('demoShot: demo gallery pictures', () => {
  const img = (id: string, theme: 'light' | 'dark') => ({ id, theme, src: `/images/${id}-${theme}.jpg`, alt: `alt ${theme}`, width: 1, height: 1, purpose: '' });
  it('prefers a local capture, then the CMS image, then nothing (placeholder)', () => {
    const images = [img('screenshots/demos/dj/home', 'light'), img('screenshots/demos/dj/home', 'dark')];
    expect(demoShot({ slug: 'dj', image: null }, images)).toEqual({ light: '/images/screenshots/demos/dj/home-light.jpg', dark: '/images/screenshots/demos/dj/home-dark.jpg', alt: 'alt light' });
    expect(demoShot({ slug: 'launch', image: { light: 'cms.png', dark: null, alt: 'x' } }, images)).toEqual({ light: 'cms.png', dark: null, alt: 'x' });
    expect(demoShot({ slug: 'launch', image: null }, images)).toBeNull();
  });
});
