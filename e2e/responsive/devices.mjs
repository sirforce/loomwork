/**
 * Devices the responsive audit runs on: phones and tablets from the past two years (portrait and landscape)
 * and three desktop widths. Sizes are CSS pixels (the layout viewport). Phones and tablets get touch and
 * mobile emulation; deviceScaleFactor is 1 so full-page screenshots stay small (layout is the same at any DPR).
 */
const IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_UA =
  'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ANDROID_TAB_UA =
  'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** [name, class, width, height, userAgent] in portrait. */
const BASE = [
  ['iPhone 16', 'phone', 393, 852, IOS_UA],
  ['iPhone 16 Plus', 'phone', 430, 932, IOS_UA],
  ['iPhone 16 Pro', 'phone', 402, 874, IOS_UA],
  ['iPhone 16 Pro Max', 'phone', 440, 956, IOS_UA],
  ['Pixel 9', 'phone', 412, 915, ANDROID_UA],
  ['Galaxy S24', 'phone', 360, 780, ANDROID_UA],
  ['Galaxy S24 Ultra', 'phone', 384, 824, ANDROID_UA],
  ['iPad mini', 'tablet', 744, 1133, IPAD_UA],
  ['iPad Air 11', 'tablet', 820, 1180, IPAD_UA],
  ['iPad Pro 11', 'tablet', 834, 1210, IPAD_UA],
  ['iPad Air 13', 'tablet', 1024, 1366, IPAD_UA],
  ['iPad Pro 13', 'tablet', 1032, 1376, IPAD_UA],
  ['Galaxy Tab S9', 'tablet', 800, 1280, ANDROID_TAB_UA],
];

const DESKTOP = [
  ['Desktop 1280', 'desktop', 1280, 800],
  ['Desktop 1440', 'desktop', 1440, 900],
  ['Desktop 1920', 'desktop', 1920, 1080],
];

function touch(name, cls, width, height, userAgent, extra = {}) {
  return {
    name,
    class: cls,
    touch: true,
    context: { viewport: { width, height }, screen: { width, height }, userAgent, deviceScaleFactor: 1, isMobile: true, hasTouch: true, ...extra },
  };
}

export function allDevices() {
  const out = [];
  for (const [name, cls, w, h, ua] of BASE) {
    out.push(touch(name, cls, w, h, ua));
    out.push(touch(`${name} landscape`, cls, h, w, ua));
  }
  for (const [name, cls, w, h] of DESKTOP) {
    out.push({ name, class: cls, touch: false, context: { viewport: { width: w, height: h }, deviceScaleFactor: 1 } });
  }
  // Dark theme spot checks: one phone, one desktop.
  out.push(touch('Pixel 9 dark', 'phone', 412, 915, ANDROID_UA, { colorScheme: 'dark' }));
  out.push({ name: 'Desktop 1440 dark', class: 'desktop', touch: false, context: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark' } });
  return out;
}

/** Filter by device name substrings or classes ("phone", "tablet", "desktop", "portrait", "landscape"). */
export function selectDevices(spec) {
  const all = allDevices();
  if (!spec) return all;
  const wants = spec.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return all.filter((d) =>
    wants.some((w) => {
      if (w === 'portrait') return !d.name.includes('landscape') && d.touch;
      if (w === 'landscape') return d.name.includes('landscape');
      return d.class === w || d.name.toLowerCase() === w || d.name.toLowerCase().includes(w);
    }),
  );
}
