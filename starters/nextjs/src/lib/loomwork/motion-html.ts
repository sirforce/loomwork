/**
 * Markup for the motion sections (spec 059), as HTML strings both starters render (`set:html` in Astro,
 * `dangerouslySetInnerHTML` in React), so the two stay identical. Everything is readable without JavaScript and
 * with `prefers-reduced-motion`: text and images are in the HTML in reading order; motion is layered on by CSS
 * (scroll-driven animations) and by `motion-dom.ts` (IntersectionObserver + requestAnimationFrame fallback).
 */
import type { Img, Link } from './content';
import { lightboxLink } from './lightbox';
import type { MotionSectionView } from './motion';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);
const attr = (name: string, v: unknown) => (v === null || v === undefined || v === false ? '' : ` ${name}="${esc(v)}"`);

function image(img: Img, opts: { cls?: string; alt?: string; eager?: boolean; sizes?: string; extra?: string } = {}): string {
  return `<img${attr('class', opts.cls)} src="${esc(img.src)}" alt="${esc(opts.alt ?? img.alt)}"${attr('width', img.width)}${attr('height', img.height)}${
    opts.eager ? ' loading="eager" fetchpriority="high"' : ' loading="lazy"'
  } decoding="async"${attr('sizes', opts.sizes)}${opts.extra ?? ''}>`;
}

/** A spotlight card's image enlarges unless the card links somewhere (then the link is the point). */
function spotlightImage(img: Img, linked: boolean): string {
  const html = image(img, { cls: 'lw-spotlight__img', sizes: '(min-width: 1024px) 33vw, 100vw' });
  return linked ? html : lightboxLink(img, html);
}

const button = (l: Link, variant: 'primary' | 'secondary' = 'primary') => `<a class="button button--${variant}" href="${esc(l.href)}">${esc(l.label)}</a>`;

function header(heading: string | null, intro: string | null): string {
  if (!heading && !intro) return '';
  return `<header class="section__header">${heading ? `<h2>${esc(heading)}</h2>` : ''}${intro ? `<p class="lede">${esc(intro)}</p>` : ''}</header>`;
}

const open = (type: string, extra: string, more = '') => `<section class="section section--${type} lw-motion ${extra}" data-lw-motion="${type}"${more}>`;

export function motionSectionHtml(s: MotionSectionView): string {
  switch (s.type) {
    case 'parallax_hero': {
      const tag = s.level === 1 ? 'h1' : 'h2';
      const layers = s.layers
        .map((l, i) =>
          image(l.image, {
            cls: `lw-hero__layer lw-hero__layer--${l.role}`,
            alt: l.role === 'subject' ? l.image.alt : '',
            eager: i === 0 || l.role === 'subject',
            sizes: '100vw',
            extra: ` style="--depth:${l.depth}"${l.colourSwap ? ' data-lw-colour-swap' : ''}${l.role === 'subject' ? '' : ' aria-hidden="true"'}`,
          })
        )
        .join('');
      const ctas = s.primary || s.secondary ? `<p class="actions">${s.primary ? button(s.primary) : ''}${s.secondary ? button(s.secondary, 'secondary') : ''}</p>` : '';
      return `${open('parallax_hero', 'lw-hero')}<div class="lw-hero__stage">${layers}</div><div class="container lw-hero__copy">${
        s.eyebrow ? `<p class="eyebrow">${esc(s.eyebrow)}</p>` : ''
      }${s.heading ? `<${tag} class="lw-hero__heading">${esc(s.heading)}</${tag}>` : ''}${s.text ? `<p class="lede">${esc(s.text)}</p>` : ''}${ctas}</div></section>`;
    }
    case 'pinned_sequence': {
      const stage = s.steps
        .map((st, i) => (st.image ? image(st.image, { cls: `lw-pinned__img${i === 0 ? ' is-active' : ''}`, alt: '', extra: ` data-step="${i}"` }) : ''))
        .join('');
      const steps = s.steps
        .map(
          (st, i) =>
            `<li class="lw-pinned__step${i === 0 ? ' is-active' : ''}" data-step="${i}"><p class="lw-pinned__count" aria-hidden="true">${String(i + 1).padStart(2, '0')}</p><h3>${esc(st.title)}</h3>${
              st.text ? `<p>${esc(st.text)}</p>` : ''
            }${st.image ? `<figure class="lw-pinned__inline">${lightboxLink(st.image, image(st.image))}</figure>` : ''}</li>`
        )
        .join('');
      return `${open('pinned_sequence', 'lw-pinned', ` style="--steps:${s.steps.length}"`)}<div class="container">${header(s.heading, s.intro)}<div class="lw-pinned__grid"><div class="lw-pinned__stage" aria-hidden="true">${stage}</div><ol class="lw-pinned__steps" role="list" data-lightbox-group>${steps}</ol></div></div></section>`;
    }
    case 'exploded_view': {
      const layers = s.layers
        .map((l) => image(l.image, { cls: 'lw-exploded__layer', alt: '', extra: ` style="--dx:${l.dx}%;--dy:${l.dy}%" aria-hidden="true"` }))
        .join('');
      const labels = s.layers
        .map((l) => `<span class="lw-exploded__label" style="--x:${l.ax}%;--y:${l.ay}%;--dx:${l.dx}%;--dy:${l.dy}%" aria-hidden="true">${esc(l.label)}</span>`)
        .join('');
      const parts = s.layers.map((l) => `<div><dt>${esc(l.label)}</dt>${l.note ? `<dd>${esc(l.note)}</dd>` : ''}</div>`).join('');
      return `${open('exploded_view', 'lw-exploded')}<div class="container">${header(s.heading, s.intro)}</div><div class="lw-exploded__track"><div class="lw-exploded__stage" style="aspect-ratio:${s.width} / ${s.height}">${layers}${labels}</div></div><div class="container"><dl class="lw-exploded__parts">${parts}</dl></div></section>`;
    }
    case 'image_sequence': {
      if (!s.frames.length) return '';
      const first = { src: s.frames[0]!, alt: s.alt, width: s.width ?? undefined, height: s.height ?? undefined };
      const n = s.frames.length;
      return `${open('image_sequence', `lw-sequence lw-sequence--${s.length}`)}<div class="container">${header(s.heading, s.intro)}</div><div class="lw-sequence__track"><figure class="lw-sequence__stage"${
        s.width && s.height ? ` style="aspect-ratio:${s.width} / ${s.height}"` : ''
      }>${image(first, { cls: 'lw-sequence__poster' })}<canvas class="lw-sequence__canvas"${attr('width', s.width)}${attr('height', s.height)} aria-hidden="true"></canvas>${
        s.caption ? `<figcaption class="muted">${esc(s.caption)}</figcaption>` : ''
      }</figure></div><div class="container lw-sequence__controls" hidden><label class="lw-sequence__label"><span>Turn</span> <input type="range" min="0" max="${n - 1}" value="0" step="1" data-lw-frame aria-label="${esc(
        `${s.alt || 'Image sequence'}: frame`
      )}"></label></div><script type="application/json" data-lw-frames>${JSON.stringify(s.frames).replace(/</g, '\\u003c')}</script></section>`;
    }
    case 'counters': {
      const items = s.items
        .map(
          (c) =>
            `<div class="lw-counter"><dt>${esc(c.label)}</dt><dd><span class="lw-counter__value" style="--chars:${c.text.length}" data-value="${c.value}" data-decimals="${c.decimals}"${attr('data-prefix', c.prefix || null)}${attr(
              'data-suffix',
              c.suffix || null
            )}>${esc(c.text)}</span>${c.note ? `<span class="lw-counter__note">${esc(c.note)}</span>` : ''}</dd></div>`
        )
        .join('');
      return `${open('counters', 'lw-counters')}<div class="container">${header(s.heading, s.intro)}<dl class="lw-counters__list">${items}</dl></div></section>`;
    }
    case 'story_band': {
      const items = s.moments
        .map(
          (m) =>
            `<li class="lw-band__item" id="${esc(m.id)}">${m.image ? `<figure class="lw-band__media">${lightboxLink(m.image, image(m.image, { sizes: '(min-width: 1024px) 40vw, 80vw' }))}</figure>` : ''}${
              m.year ? `<p class="lw-band__year">${esc(m.year)}</p>` : ''
            }<h3>${esc(m.title)}</h3>${m.text ? `<p>${esc(m.text)}</p>` : ''}</li>`
        )
        .join('');
      return `${open('story_band', 'lw-band', ` style="--items:${s.moments.length}"`)}<div class="container">${header(s.heading, s.intro)}</div><div class="lw-band__track"><div class="lw-band__viewport" tabindex="0" role="region" aria-label="${esc(
        s.heading ?? 'Story'
      )}"><ol class="lw-band__list" role="list" data-lightbox-group>${items}</ol></div></div></section>`;
    }
    case 'colour_switcher': {
      if (!s.colourways.length) return '';
      const name = esc(s.id);
      const stage = s.colourways
        .map((c, i) => (c.image ? image(c.image, { cls: 'lw-colours__img', alt: i === 0 ? c.image.alt : '', extra: ` data-i="${i}" data-alt="${esc(c.image.alt)}"${i === 0 ? '' : ' aria-hidden="true"'}` }) : ''))
        .join('');
      const swatches = s.colourways
        .map(
          (c, i) =>
            `<label class="lw-colours__swatch"><input type="radio" class="lw-colours__input" name="${name}" value="${esc(c.slug)}" data-i="${i}"${i === 0 ? ' checked' : ''} data-href="${esc(c.link.href)}" data-label="${esc(
              c.link.label
            )}"${attr('data-sku', c.sku)}${attr('data-hero', c.heroImage?.src)}${attr('data-hero-alt', c.heroImage?.alt)}${attr('data-summary', c.summary)}><span class="lw-colours__chip" style="--swatch:${esc(c.swatch)}" aria-hidden="true"></span><span>${esc(
              c.name
            )}</span></label>`
        )
        .join('');
      const c0 = s.colourways[0]!;
      return `${open('colour_switcher', 'lw-colours')}<div class="container">${header(s.heading, s.intro)}<div class="lw-colours__grid"><figure class="lw-colours__stage">${stage}</figure><div class="lw-colours__panel"><fieldset class="lw-colours__swatches"><legend>${esc(
        s.legend
      )}</legend>${swatches}</fieldset><p class="lw-colours__summary" aria-live="polite" data-lw-colour-summary>${esc(c0.summary ?? c0.name)}</p>${
        c0.price ? `<p class="lw-colours__price">Deposit ${esc(c0.price)}</p>` : ''
      }<p><a class="button button--primary" href="${esc(c0.link.href)}" data-lw-colour-link>${esc(c0.link.label)}</a></p></div></div></div></section>`;
    }
    case 'feature_spotlight': {
      const cards = s.cards
        .map(
          (c) =>
            `<li class="lw-spotlight__card">${c.image ? spotlightImage(c.image, !!c.href) : ''}<div class="lw-spotlight__body">${
              c.stat ? `<p class="lw-spotlight__stat"><strong>${esc(c.stat)}</strong>${c.statLabel ? ` <span>${esc(c.statLabel)}</span>` : ''}</p>` : ''
            }<h3>${c.href ? `<a href="${esc(c.href)}">${esc(c.title)}</a>` : esc(c.title)}</h3>${c.tagline ? `<p class="lw-spotlight__tagline">${esc(c.tagline)}</p>` : ''}${
              c.summary ? `<p>${esc(c.summary)}</p>` : ''
            }</div></li>`
        )
        .join('');
      return `${open('feature_spotlight', 'lw-spotlight')}<div class="container">${header(s.heading, s.intro)}<ul class="lw-spotlight__grid" role="list">${cards}</ul></div></section>`;
    }
  }
}
