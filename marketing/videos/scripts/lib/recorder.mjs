/**
 * Records a page's viewport through the Chrome DevTools screencast (sharper than Playwright's recordVideo):
 * one JPEG per changed frame, timed on arrival, assembled later at a constant frame rate. Also keeps the
 * video's timeline: captions (lower thirds and the .srt), highlights for the overview reel, the poster frame.
 *
 * A visible cursor and click ripple are drawn into the page, and every interaction is paced for viewing.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { VIEWPORT, SCALE } from './config.mjs';
import { secretValues } from './secrets.mjs';

const CURSOR_SCRIPT = `(() => {
  if (window.__lwCursor) return; window.__lwCursor = true;
  const install = () => {
    if (!document.body) return requestAnimationFrame(install);
    const style = document.createElement('style');
    style.textContent = '#__lw-cursor{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;transform:translate(-3px,-2px);opacity:0;transition:opacity .2s}' +
      '#__lw-cursor svg{width:26px;height:26px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}' +
      '.__lw-ripple{position:fixed;z-index:2147483646;pointer-events:none;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #E8A33D;background:rgba(232,163,61,.25);animation:__lw-r .55s ease-out forwards}' +
      '@keyframes __lw-r{from{transform:scale(.3);opacity:1}to{transform:scale(1.4);opacity:0}}';
    document.documentElement.appendChild(style);
    const c = document.createElement('div'); c.id = '__lw-cursor';
    c.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.6-6.9L4 20z" fill="#14162B" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    const p = window.__lwPos;
    if (p) { c.style.left = p[0] + 'px'; c.style.top = p[1] + 'px'; c.style.opacity = 1; }
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; c.style.opacity = 1; }, true);
    addEventListener('mousedown', (e) => { const r = document.createElement('div'); r.className = '__lw-ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.documentElement.appendChild(r); setTimeout(() => r.remove(), 700); }, true);
  };
  install();
})();`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export class Recorder {
  /** @param {import('@playwright/test').Page} page */
  constructor(page, outDir, meta = {}) {
    this.page = page;
    this.dir = outDir;
    this.framesDir = resolve(outDir, 'frames');
    this.meta = meta;
    this.frames = [];
    this.captions = [];
    this.highlights = [];
    this.poster = null;
    this.pos = [VIEWPORT.width * 0.62, VIEWPORT.height * 0.55];
    this.t0 = 0;
    this.pending = [];
    this.cursor = [];
    this.paused = false;
  }

  static async prepare(ctx) {
    await ctx.addInitScript(CURSOR_SCRIPT);
  }

  now() {
    return (Date.now() - this.t0) / 1000;
  }

  async start() {
    rmSync(this.framesDir, { recursive: true, force: true });
    mkdirSync(this.framesDir, { recursive: true });
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.cdp.on('Page.screencastFrame', (f) => {
      this.cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
      if (this.paused || !this.t0) return;
      const n = this.frames.length;
      const file = resolve(this.framesDir, `f${String(n).padStart(6, '0')}.jpg`);
      this.frames.push({ file, t: this.now() });
      this.pending.push(writeFile(file, Buffer.from(f.data, 'base64')));
    });
    this.t0 = Date.now();
    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: Math.round(VIEWPORT.width * SCALE),
      maxHeight: Math.round(VIEWPORT.height * SCALE),
      everyNthFrame: 1,
    });
    await this.refreshCursor();
    await sleep(400);
  }

  /** Skip recording while something slow or uninteresting happens (a page loading); the cut is invisible. */
  async offCamera(fn) {
    if (!this.cdp) return fn();
    this.paused = true;
    const before = this.now();
    try {
      return await fn();
    } finally {
      await this.refreshCursor();
      await sleep(250);
      // Shift the clock back so the paused span is removed from the timeline
      this.t0 += (this.now() - before) * 1000;
      this.paused = false;
      await this.nudge();
      await sleep(120);
    }
  }

  async stop() {
    await this.caption('', { min: 0 }); // wait out the last caption's reading time
    this.captions.pop();
    await sleep(300);
    this.endCaption();
    this.duration = this.now();
    await this.cdp.send('Page.stopScreencast').catch(() => {});
    await Promise.all(this.pending);
    const timeline = {
      ...this.meta,
      duration: this.duration,
      frames: this.frames.map((f) => ({ file: f.file, t: f.t })),
      captions: this.captions,
      cursor: this.cursor,
      highlights: this.highlights,
      poster: this.poster ?? this.duration / 2,
    };
    writeFileSync(resolve(this.dir, 'timeline.json'), JSON.stringify(timeline, null, 1));
    return timeline;
  }

  // ---- timeline ----
  /**
   * Show a caption until the next one. Waits first, if needed, so the previous caption stays up long enough to
   * read (about 1.6 s plus a quarter second per word, at least `min` seconds).
   */
  async caption(text, opts = {}) {
    const prev = this.captions.at(-1);
    if (prev && prev.end == null) {
      const words = prev.text.split(/\s+/).length;
      const need = Math.max(prev.min ?? 3, 1.6 + words * 0.25);
      const shown = this.now() - prev.start;
      if (shown < need) await sleep((need - shown) * 1000);
    }
    this.endCaption();
    this.captions.push({ start: this.now(), end: null, text, ...opts });
  }
  endCaption() {
    const c = this.captions.at(-1);
    if (c && c.end == null) c.end = this.now();
  }
  /** Start a highlight for the overview reel; `end()` on the returned object closes it. */
  highlight(label) {
    const h = { label, start: this.now(), end: null };
    this.highlights.push(h);
    return { end: () => (h.end = this.now()) };
  }
  markPoster() {
    this.poster = this.now();
  }

  // ---- pacing ----
  async hold(ms = 1200) {
    await sleep(ms);
  }

  /** Make sure the drawn cursor exists after a navigation and sits where the mouse is. */
  async refreshCursor() {
    await this.page
      .evaluate((p) => {
        window.__lwPos = p;
        const c = document.getElementById('__lw-cursor');
        if (c) {
          c.style.left = p[0] + 'px';
          c.style.top = p[1] + 'px';
          c.style.opacity = 1;
        }
      }, this.pos)
      .catch(() => {});
  }
  async nudge() {
    await this.page.mouse.move(this.pos[0] + 0.5, this.pos[1]);
    await this.page.mouse.move(this.pos[0], this.pos[1]);
  }

  async goto(url, { wait = 'networkidle', settle = 600 } = {}) {
    await this.page.goto(url);
    await this.page.waitForLoadState(wait, { timeout: 10_000 }).catch(() => {});
    await this.refreshCursor();
    await sleep(settle);
  }

  async moveToPoint(x, y, ms) {
    const [x0, y0] = this.pos;
    const dist = Math.hypot(x - x0, y - y0);
    const dur = ms ?? Math.min(900, 280 + dist * 0.9);
    const steps = Math.max(6, Math.round(dur / 16));
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps);
      await this.page.mouse.move(x0 + (x - x0) * k, y0 + (y - y0) * k);
      await sleep(dur / steps);
    }
    this.pos = [x, y];
    this.cursor.push({ t: this.now(), x, y });
  }

  async scrollTo(locator, block = 'center') {
    const el = locator.first();
    await el.waitFor({ state: 'attached', timeout: 15_000 });
    const inView = await el.evaluate((n, block) => {
      const r = n.getBoundingClientRect();
      const ok = r.top >= 70 && r.bottom <= innerHeight - 40;
      if (!ok) n.scrollIntoView({ behavior: 'smooth', block });
      return ok;
    }, block);
    if (!inView) await sleep(900);
  }

  /** Smoothly scroll the page (or the element under the cursor) by `dy` CSS pixels. */
  async scrollBy(dy, ms = 900) {
    const steps = Math.max(8, Math.round(ms / 30));
    for (let i = 0; i < steps; i++) {
      await this.page.mouse.wheel(0, dy / steps);
      await sleep(ms / steps);
    }
    await sleep(250);
  }

  async moveTo(locator, { dx = 0.5, dy = 0.5 } = {}) {
    const el = locator.first();
    await el.waitFor({ state: 'visible', timeout: 15_000 });
    await this.scrollTo(el);
    const b = await el.boundingBox();
    if (!b) throw new Error('element has no box');
    await this.moveToPoint(b.x + b.width * dx, b.y + b.height * dy);
    return b;
  }

  async click(locator, opts = {}) {
    await this.moveTo(locator, opts);
    await sleep(opts.pause ?? 180);
    await this.page.mouse.down();
    await sleep(70);
    await this.page.mouse.up();
    await sleep(opts.after ?? 450);
  }

  /** Click a field, optionally select what's there, and type at a readable pace. */
  async type(locator, text, { replace = true, delay = 45, after = 500 } = {}) {
    for (const s of secretValues()) if (text.includes(s)) throw new Error('refusing to type a secret on camera');
    await this.click(locator, { after: 200 });
    if (replace) {
      await this.page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
      await sleep(250);
    }
    await locator.first().pressSequentially(text, { delay });
    await sleep(after);
  }

  async hover(locator, ms = 600) {
    await this.moveTo(locator);
    await sleep(ms);
  }

  /** Check that no secret value is in the page text right now (best effort, before it could be on screen). */
  async assertClean() {
    const text = await this.page
      .locator('body')
      .innerText()
      .catch(() => '');
    for (const s of secretValues()) if (text.includes(s)) throw new Error('a secret is visible on the page');
    if (/cms_(read|write)_[0-9a-f]{32}/.test(text)) throw new Error('an API key is visible on the page');
  }
}
