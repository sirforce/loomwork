/**
 * Demo cards for the two newest demos (Halcyon Hart, Volta One) until their screenshots exist:
 *   node samples/loomwork-site/scripts/demo-cards.mjs
 * Rewrites media/demo-dj.png and media/demo-launch.png (1200x630, generated, CC0).
 */


import { loadSharp } from '../../tools/lib/media.mjs';
const sharp = await loadSharp();
const out = process.argv[2] ?? new URL('../media', import.meta.url).pathname;
const cards = [
  { file: 'demo-dj.png', title: 'Halcyon Hart', sub: 'Event DJ · SvelteKit', line: 'Video hero, mix player, events, packages and booking', bg1: '#1B1030', bg2: '#5B1E6B', accent: '#FF8A3D' },
  { file: 'demo-launch.png', title: 'Volta One', sub: 'E-bike launch · Astro', line: 'Parallax, scroll-driven animation and pre-orders', bg1: '#0B1F24', bg2: '#11555E', accent: '#C6F24E' },
];
for (const c of cards) {
  const bars = Array.from({ length: 9 }, (_, i) => `<rect x="${700 + i * 56}" y="-20" width="24" height="680" rx="12" fill="${c.accent}" opacity="${0.08 + (i % 3) * 0.05}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.bg1}"/><stop offset="1" stop-color="${c.bg2}"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#g)"/>${bars}
<rect x="80" y="150" width="40" height="8" rx="4" fill="${c.accent}"/>
<text x="80" y="140" font-family="Helvetica, Arial, sans-serif" font-size="26" font-weight="700" fill="${c.accent}" letter-spacing="3">LOOMWORK DEMO</text>
<text x="80" y="290" font-family="Helvetica, Arial, sans-serif" font-size="96" font-weight="700" fill="#FFFFFF">${c.title}</text>
<text x="80" y="360" font-family="Helvetica, Arial, sans-serif" font-size="38" fill="#FFFFFF" opacity="0.9">${c.sub}</text>
<text x="80" y="430" font-family="Helvetica, Arial, sans-serif" font-size="28" fill="#FFFFFF" opacity="0.7">${c.line}</text>
<text x="80" y="570" font-family="Helvetica, Arial, sans-serif" font-size="24" fill="#FFFFFF" opacity="0.6">A fictional business, shown as a demo of Loomwork</text>
</svg>`;
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(`${out}/${c.file}`);
}
