/**
 * 5. Demo-specific features: Halcyon Hart (video hero, persistent player, consent-gated embeds, .ics, press
 * kit), Volta (colour switcher, image sequence, reduced motion, counters), Ember & Oak's French locale,
 * Wayfarer's galleries and maps, and Relay's pricing notices.
 */
import { test } from '../lib/fixtures';
import type { Page } from '@playwright/test';
import { check, skip, attempt } from '../lib/record';
import { monitor, fmt } from '../lib/monitor';
import { site } from '../lib/sites';

const dj = site('dj');
const launch = site('launch');

async function scrollIntoViewAll(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
  });
}

test.describe('Halcyon Hart (dj)', () => {
  test('video hero: video normally, poster with reduced motion', async ({ browser }) => {
    const url = dj.base + '/';
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      const ctx = await browser.newContext({ reducedMotion });
      const page = await ctx.newPage();
      await page.goto(url);
      await page.waitForTimeout(2500);
      const v = await page.evaluate(() => {
        const video = document.querySelector('.video-hero-video, section video') as HTMLVideoElement | null;
        const hero = document.querySelector('[class*="video-hero"]');
        const poster = hero?.querySelector('img');
        return {
          video: !!video,
          attrs: video ? { autoplay: video.autoplay, muted: video.muted, loop: video.loop, playsinline: video.hasAttribute('playsinline'), poster: !!video.getAttribute('poster') } : null,
          playing: video ? !video.paused && video.readyState >= 2 : false,
          visible: video ? video.getBoundingClientRect().height > 0 && getComputedStyle(video).display !== 'none' : false,
          posterImg: poster ? { src: poster.currentSrc || poster.src, w: poster.naturalWidth } : null,
          error: video?.error?.message ?? null,
          sources: video ? [...video.querySelectorAll('source')].map((s) => s.type) : [],
        };
      });
      if (reducedMotion === 'reduce') {
        check('features', 'dj', 'video hero shows the poster, not the video, with reduced motion', (!v.video || !v.visible || !v.playing) && (!!v.posterImg?.w || !!v.attrs?.poster), JSON.stringify(v), url);
      } else {
        check('features', 'dj', 'video hero: <video> autoplay muted loop playsinline with poster', !!v.attrs && v.attrs.autoplay && v.attrs.muted && v.attrs.loop && v.attrs.playsinline && v.attrs.poster, JSON.stringify(v), url);
        check('features', 'dj', 'video hero plays', v.playing, JSON.stringify(v), url);
      }
      await ctx.close();
    }
  });

  test('persistent audio player survives a client-side navigation', async ({ page }) => {
    const url = dj.base + '/mixes';
    await page.goto(url);
    const play = page.getByRole('button', { name: /^Play / }).first();
    if (!check('features', 'dj', 'mix play buttons present', (await play.count()) > 0, 'no "Play …" button', url)) return;
    await play.click();
    const started = await page
      .waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0.3), null, { timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    const a1 = await page.evaluate(() => {
      const a = [...document.querySelectorAll('audio')].find((x) => x.currentSrc) as HTMLAudioElement | undefined;
      return a ? { src: a.currentSrc, t: a.currentTime, paused: a.paused, error: a.error?.message ?? null } : null;
    });
    if (!check('features', 'dj', 'mix starts playing', started, JSON.stringify(a1), url)) return;
    await page.evaluate(() => ((window as unknown as { __e2e: number }).__e2e = 1));
    const nav = page.locator('header a[href="/events"], header a[href="/press"], header a[href="/packages"]').first();
    await nav.click();
    await page.waitForURL((u) => u.pathname !== '/mixes', { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(2000);
    const after = await page.evaluate(() => {
      const a = [...document.querySelectorAll('audio')].find((x) => x.currentSrc) as HTMLAudioElement | undefined;
      return { spa: (window as unknown as { __e2e?: number }).__e2e === 1, path: location.pathname, audio: a ? { src: a.currentSrc, t: a.currentTime, paused: a.paused } : null };
    });
    check('features', 'dj', 'navigation is client-side (no full reload)', after.spa, JSON.stringify(after), url);
    check('features', 'dj', 'audio keeps playing across the navigation', !!after.audio && !after.audio.paused && after.audio.src === a1?.src && after.audio.t > (a1?.t ?? 0), JSON.stringify({ before: a1, after }), url);
    const player = await page.locator('[class*="player"]').filter({ hasText: /./ }).first().isVisible().catch(() => false);
    check('features', 'dj', 'player UI stays visible after navigating', player, 'no visible [class*=player]', page.url());
  });

  test('Spotify and Mixcloud embeds load only after consent', async ({ page }) => {
    const url = dj.base + '/mixes';
    await page.goto(url);
    const frames = () => page.locator('iframe').evaluateAll((fs) => fs.map((f) => f.getAttribute('src') ?? ''));
    const before = await frames();
    check('features', 'dj', 'no Spotify/Mixcloud iframe before consent', !before.some((s) => /spotify|mixcloud/.test(s)), before.join(', '), url);
    for (const [name, host] of [['Spotify', /open\.spotify\.com\/embed/], ['Mixcloud', /mixcloud\.com\/widget|mixcloud/]] as const) {
      const btn = page.getByRole('button', { name: `Load ${name} player` });
      if (!check('features', 'dj', `${name} click-to-load placeholder`, (await btn.count()) > 0, `no "Load ${name} player" button`, url)) continue;
      await btn.click();
      const ok = await page.waitForFunction((src) => [...document.querySelectorAll('iframe')].some((f) => new RegExp(src).test(f.getAttribute('src') ?? '')), host.source, { timeout: 8_000 }).then(() => true).catch(() => false);
      check('features', 'dj', `${name} iframe inserted after clicking (third-party load blocked by the suite)`, ok, (await frames()).join(', '), url);
    }
  });

  test('events: add to calendar downloads a valid .ics', async ({ page }) => {
    const url = dj.base + '/events';
    await page.goto(url);
    const link = page.getByRole('link', { name: /Add to calendar/ }).first();
    if (!check('features', 'dj', 'events list has "Add to calendar"', (await link.count()) > 0, 'no link', url)) return;
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), link.click()]);
    const stream = await dl.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(c as Buffer);
    const ics = Buffer.concat(chunks).toString('utf8');
    check('features', 'dj', '.ics file name', /\.ics$/.test(dl.suggestedFilename()), dl.suggestedFilename(), url);
    check('features', 'dj', '.ics is a VCALENDAR with a VEVENT (DTSTART, SUMMARY)', /^BEGIN:VCALENDAR\r?\n/.test(ics) && /BEGIN:VEVENT/.test(ics) && /DTSTART[:;]/.test(ics) && /SUMMARY:/.test(ics) && /END:VCALENDAR\s*$/.test(ics), ics.slice(0, 300), url);
    check('features', 'dj', '.ics uses CRLF line endings', /\r\n/.test(ics) && !/[^\r]\n/.test(ics), 'bare LF found', url);
    // A gig page: its buttons should read like buttons, not like CMS field names
    const gig = await page.locator('main a[href^="/gigs/"]').first().getAttribute('href');
    if (gig) {
      await page.goto(dj.base + gig);
      const labels = (await page.locator('main a.button, main .button').allInnerTexts()).map((t) => t.trim());
      check('features', 'dj', 'gig page button labels are not raw field names (e.g. "Tickets URL")', !labels.some((l) => /\bURL\b/.test(l)), labels.join(' | '), dj.base + gig);
      const cal = await page.getByRole('link', { name: /Add to calendar/ }).count();
      check('features', 'dj', 'gig page offers "Add to calendar"', cal > 0, `buttons: ${labels.join(' | ')}`, dj.base + gig);
    }
  });

  test('press kit downloads (PDF, ZIP)', async ({ page, request }) => {
    const url = dj.base + '/press';
    await page.goto(url);
    const hrefs = await page.locator('main a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href).filter((h) => /\.(pdf|zip)(\?|$)/.test(h)));
    for (const [ext, type] of [['pdf', /application\/pdf/], ['zip', /application\/(zip|x-zip-compressed|octet-stream)/]] as const) {
      const h = hrefs.find((x) => new RegExp(`\\.${ext}(\\?|$)`).test(x));
      if (!check('features', 'dj', `press kit links a .${ext}`, !!h, hrefs.join(', '), url)) continue;
      const r = await request.head(h!);
      check('features', 'dj', `press kit .${ext} HEAD 200 with ${ext} content type`, r.status() === 200 && type.test(r.headers()['content-type'] ?? ''), `${r.status()} ${r.headers()['content-type']} ${r.headers()['content-length'] ?? ''}B`, h);
    }
  });
});

test.describe('Volta (launch)', () => {
  test('colour switcher updates the pre-order link and the image', async ({ page }) => {
    const url = launch.base + '/';
    await page.goto(url);
    const inputs = page.locator('.lw-colours__input');
    if (!check('features', 'launch', 'colour switcher present', (await inputs.count()) > 1, `${await inputs.count()} colours`, url)) return;
    await page.locator('.lw-colours').scrollIntoViewIfNeeded();
    const state = () =>
      page.evaluate(() => ({
        href: document.querySelector('[data-lw-colour-link]')?.getAttribute('href') ?? '',
        shown: [...document.querySelectorAll('.lw-colours__img')].filter((i) => i.getAttribute('aria-hidden') !== 'true').map((i) => i.getAttribute('data-i')),
        visible: [...document.querySelectorAll('.lw-colours__img')].filter((i) => Number(getComputedStyle(i).opacity) > 0.5 && getComputedStyle(i).visibility !== 'hidden').map((i) => i.getAttribute('data-i')),
      }));
    const before = await state();
    const second = inputs.nth(1);
    const sku = await second.getAttribute('data-sku');
    await page.locator('.lw-colours__swatch').nth(1).click();
    await page.waitForTimeout(800);
    const after = await state();
    check('features', 'launch', 'colour switch: pre-order link ?sku= follows the colour', !!sku && after.href.includes(`sku=${sku}`) && after.href !== before.href, `sku ${sku}; ${before.href} → ${after.href}`, url);
    check('features', 'launch', 'colour switch: image swaps to the chosen colour', after.shown.includes('1') && !after.shown.includes('0'), `shown ${before.shown} → ${after.shown}; visible ${before.visible} → ${after.visible}`, url);
    // The link opens the deposit product with that variant chosen
    await page.goto(launch.base + after.href);
    const chosen = await page.locator('[data-lw-sku]').inputValue().catch(() => '');
    check('features', 'launch', 'pre-order link selects that variant on the product page', chosen === sku, `product sku ${chosen}, wanted ${sku}`, launch.base + after.href);
  });

  test('image sequence: slider works by keyboard (reduced motion)', async ({ browser }) => {
    const url = launch.base + '/';
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(url);
    const slider = page.locator('.lw-sequence [data-lw-frame]').first();
    await slider.scrollIntoViewIfNeeded().catch(() => {});
    if (!check('features', 'launch', 'reduced motion: image sequence slider visible', await slider.isVisible().catch(() => false), 'controls hidden', url)) return ctx.close();
    await slider.focus();
    await page.keyboard.press('Home');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    check('features', 'launch', 'reduced motion: Home then ArrowRight ×3 shows frame 3', (await slider.inputValue()) === '3', `frame ${await slider.inputValue()}`, url);
    await ctx.close();
  });

  test('image sequence: slider works by keyboard', async ({ page }) => {
    const url = launch.base + '/';
    await page.goto(url);
    await page.locator('.lw-sequence').scrollIntoViewIfNeeded();
    const slider = page.locator('.lw-sequence [data-lw-frame]').first();
    const visible = await slider.isVisible().catch(() => false);
    if (!check('features', 'launch', 'image sequence slider visible', visible, 'controls hidden', url)) return;
    await slider.focus();
    await page.keyboard.press('Home');
    await page.waitForTimeout(500);
    const v0 = Number(await slider.inputValue());
    const y0 = await page.evaluate(() => scrollY);
    check('features', 'launch', 'Home key moves the sequence to the first frame (and it stays there)', v0 === 0, `frame after Home: ${v0}`, url);
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(600);
    const v1 = Number(await slider.inputValue());
    const y1 = await page.evaluate(() => scrollY);
    check('features', 'launch', 'ArrowRight ×3 moves the frame by 3 (not overridden by scroll scrubbing)', v1 === v0 + 3, `frame ${v0} → ${v1}; page scrolled ${y0} → ${y1}`, url);
    await page.keyboard.press('End');
    const max = await slider.getAttribute('max');
    check('features', 'launch', 'End jumps to the last frame', (await slider.inputValue()) === max, `value ${await slider.inputValue()}, max ${max}`, url);
  });

  test('counters count up to their final values', async ({ page }) => {
    const url = launch.base + '/';
    await page.goto(url);
    await page.locator('.lw-counters').scrollIntoViewIfNeeded();
    await page.waitForTimeout(3500);
    const vals = await page.locator('.lw-counter__value').evaluateAll((els) =>
      els.map((e) => {
        const d = Number(e.getAttribute('data-decimals') ?? 0);
        const want = `${e.getAttribute('data-prefix') ?? ''}${Number(e.getAttribute('data-value')).toFixed(d)} ${e.getAttribute('data-suffix') ?? ''}`.trim();
        return { got: (e.textContent ?? '').trim(), want };
      })
    );
    const bad = vals.filter((v) => v.got.replace(/\s+/g, ' ') !== v.want);
    check('features', 'launch', 'counters show final values once visible', vals.length > 0 && bad.length === 0, JSON.stringify(vals), url);
  });

  test('reduced motion: static layouts, final counters, no scroll-jacking', async ({ browser }) => {
    const url = launch.base + '/';
    const measure = async (reducedMotion: 'reduce' | 'no-preference') => {
      const ctx = await browser.newContext({ reducedMotion });
      const page = await ctx.newPage();
      const mon = monitor(page);
      await page.goto(url);
      await page.waitForTimeout(1000);
      const r = await page.evaluate(() => ({
        height: document.documentElement.scrollHeight,
        sticky: [...document.querySelectorAll('.lw-motion *')].filter((e) => getComputedStyle(e).position === 'sticky').length,
        counters: [...document.querySelectorAll('.lw-counter__value')].map((e) => ({ got: (e.textContent ?? '').trim(), v: e.getAttribute('data-value') })),
        animated: [...document.querySelectorAll('.lw-motion *')].filter((e) => {
          const cs = getComputedStyle(e);
          return cs.animationName !== 'none' && parseFloat(cs.animationDuration) > 0.01;
        }).length,
      }));
      const problems = mon.take();
      await ctx.close();
      return { ...r, problems };
    };
    const reduce = await measure('reduce');
    const normal = await measure('no-preference');
    check('features', 'launch', 'reduced motion: no sticky (pinned) elements', reduce.sticky === 0, `sticky ${reduce.sticky} (normal ${normal.sticky})`, url);
    check('features', 'launch', 'reduced motion: no running animations in motion sections', reduce.animated === 0, `animated ${reduce.animated} (normal ${normal.animated})`, url);
    check('features', 'launch', 'reduced motion: counters show final values immediately', reduce.counters.length > 0 && reduce.counters.every((c) => c.got.startsWith(String(Number(c.v)).split('.')[0]!)), JSON.stringify(reduce.counters), url);
    check('features', 'launch', 'reduced motion: page is not longer than with motion (no pinned scroll runway)', reduce.height <= normal.height, `reduce ${reduce.height}px, normal ${normal.height}px`, url);
    check('features', 'launch', 'reduced motion: no console errors', reduce.problems.filter((p) => p.kind !== 'http').length === 0, reduce.problems.map(fmt).join(' | '), url);
  });

  test('content readable without JavaScript', async ({ browser }) => {
    const url = launch.base + '/';
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto(url);
    const r = await page.evaluate(() => ({
      counters: [...document.querySelectorAll('.lw-counter__value')].map((e) => (e.textContent ?? '').trim()),
      h2: [...document.querySelectorAll('main h2')].map((h) => (h.textContent ?? '').trim()).length,
      text: (document.querySelector('main') as HTMLElement | null)?.innerText.length ?? 0,
    }));
    check('features', 'launch', 'no-JS: counters carry their final values in the HTML', r.counters.length > 0 && r.counters.every((c) => !/^0(\s|$)/.test(c)), JSON.stringify(r.counters), url);
    check('features', 'launch', 'no-JS: main content readable (headings and text)', r.h2 >= 3 && r.text > 1000, JSON.stringify({ h2: r.h2, text: r.text }), url);
    await ctx.close();
  });
});

test('coffee: French locale (/fr)', async ({ page }) => {
  const s = site('coffee');
  const url = s.base + '/fr';
  const mon = monitor(page);
  const res = await page.goto(url);
  if (!check('features', 'coffee', '/fr responds 200', res?.status() === 200, `status ${res?.status()}`, url)) return;
  const r = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    alternates: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => l.getAttribute('hreflang')),
    nav: [...document.querySelectorAll('header nav a')].map((a) => (a.textContent ?? '').trim()),
    h1: document.querySelector('h1')?.textContent?.trim() ?? '',
  }));
  check('features', 'coffee', '/fr has <html lang="fr">', /^fr/.test(r.lang), `lang=${r.lang}`, url);
  check('features', 'coffee', '/fr has hreflang alternates (en, fr)', r.alternates.includes('fr') && r.alternates.some((h) => /^en/.test(h ?? '')), r.alternates.join(', '), url);
  check('features', 'coffee', '/fr content is French (h1/nav)', /[àâçéèêëîïôûùüÿœ]|Café|Boutique|À propos|Nous/i.test(`${r.h1} ${r.nav.join(' ')}`), `h1 "${r.h1}"; nav ${r.nav.join(', ')}`, url);
  const switcher = await page.locator('a[hreflang="en"]').first().getAttribute('href').catch(() => null);
  check('features', 'coffee', '/fr links back to English', !!switcher, 'no a[hreflang=en]', url);
  const errs = mon.take().filter((p) => !(p.kind === 'http' && /\/_next\/image/.test(p.url ?? '')));
  check('features', 'coffee', '/fr no console errors', errs.length === 0, errs.map(fmt).join(' | '), url);
});

test('travel: destination gallery and map', async ({ page }) => {
  const s = site('travel');
  const url = s.base + '/destinations/kyoto';
  await page.goto(url);
  await scrollIntoViewAll(page);
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const gal = [...document.querySelectorAll('.gallery img, [class*="gallery"] img')] as HTMLImageElement[];
    return {
      gallery: gal.map((i) => ({ src: (i.currentSrc || i.src).slice(0, 160), w: i.naturalWidth, complete: i.complete })),
      maps: [...document.querySelectorAll('iframe, [class*="map"], img[alt*="map" i]')].map((e) => `${e.tagName.toLowerCase()}.${(e.getAttribute('class') ?? '').slice(0, 40)} ${(e.getAttribute('src') ?? '').slice(0, 80)}`),
    };
  });
  check('features', 'travel', 'destination gallery present', r.gallery.length > 0, 'no gallery images', url);
  const broken = r.gallery.filter((g) => g.w === 0);
  check('features', 'travel', 'gallery images load (naturalWidth > 0)', r.gallery.length > 0 && broken.length === 0, `${broken.length}/${r.gallery.length} broken: ${broken.slice(0, 2).map((b) => b.src).join(' | ')}`, url);
  if (r.maps.length) {
    check('features', 'travel', 'map element present', true, r.maps.join(' | '), url);
  } else skip('features', 'travel', 'map loads', 'no map element on the destination page (none in this sample?)', url);
});

test('saas: pricing notices and sign-up buttons lead to a demo explanation', async ({ page }) => {
  const s = site('saas');
  const url = s.base + '/pricing';
  await page.goto(url);
  const notes = await page.getByText('Fictitious, for demonstration only').count();
  check('features', 'saas', 'pricing plans carry "Fictitious, for demonstration only"', notes > 0, `${notes} notes`, url);
  const ctas = await page.locator('main a').evaluateAll((as) =>
    as.filter((a) => /start|sign ?up|try|buy|choose|get started|subscribe|trial/i.test(a.textContent ?? '')).map((a) => ({ text: (a.textContent ?? '').trim(), href: a.getAttribute('href') ?? '' }))
  );
  if (!check('features', 'saas', 'pricing has sign-up calls to action', ctas.length > 0, 'none', url)) return;
  const target = ctas[0]!;
  await attempt('features', 'saas', `"${target.text}" leads to a page explaining it is a demo`, async () => {
    const res = await page.goto(new URL(target.href, url).href);
    if ((res?.status() ?? 0) >= 400) throw new Error(`status ${res?.status()}`);
    const t = await page.locator('main').innerText();
    if (!/demo/i.test(t)) throw new Error(`no "demo" on ${page.url()}: ${t.slice(0, 200)}`);
  }, url);
});
