import Link from 'next/link';
import { safeJsonLd } from '@loomwork-cms/client';
import type { Link as LinkView } from '@/lib/loomwork/content';
import { DEMO_NOTICE, DEMO_PANEL_ATTRS, demoBanner, demoPanelHtml, footerLinks, SAMPLE_BADGE } from '@/lib/loomwork/demo';
import type { LanguageLink } from '@/lib/loomwork/routing';
import type { ResolvedSeo } from '@/lib/loomwork/seo';
import { CART_PATH } from '@/lib/loomwork/commerce';
import { BANNERS_CONTAINER_ATTRS, bannersHtml, type Banner } from '@/lib/loomwork/banners';
import { navFallbackAttrs, navFit, navToggleAttrs } from '@/lib/loomwork/nav';
import { shareBarHtml, socialLinksHtml, type SocialLink } from '@/lib/loomwork/social';
import type { ShareView } from '@/lib/loomwork/page-model';
import { productMeta } from '@/lib/metadata';
import { NavEnhancer } from './NavMenu';
import { CartBadges } from './Shop';

const LANGUAGE_NAMES: Record<string, string> = { en: 'English', fr: 'Français', de: 'Deutsch', es: 'Español', it: 'Italiano', nl: 'Nederlands', pt: 'Português', ja: '日本語' };
export const languageName = (code: string) => LANGUAGE_NAMES[code] ?? code.toUpperCase();

export function Header({ name, logo, homeHref, nav, currentPath, commerce = false }: { name: string; logo: string | null; homeHref: string; nav: LinkView[]; currentPath: string; commerce?: boolean }) {
  const isCurrent = (href: string) => currentPath === href || (href !== '/' && currentPath.startsWith(`${href}/`));
  const fit = navFit(name, nav.map((l) => l.label), commerce ? ['Cart'] : []);
  return (
    <header className="site-header" id="site-header" data-lw-nav="" data-nav-fit={fit}>
      <div className="container site-header__inner" data-lw-nav-row="">
        <Link href={homeHref} className="brand">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element -- logos are small and any format
            <img src={logo} alt="" width={40} height={40} className="brand__logo" />
          )}
          <span>{name}</span>
        </Link>
        {nav.length > 0 && (
          <>
            {/* Without JavaScript: a link to the header (opens the menu as the :target) and one to the menu (closes it); nav.ts swaps in the button */}
            <a className="nav-toggle" {...navFallbackAttrs('site-header', 'site-menu').open}>
              <span className="nav-toggle__icon" aria-hidden="true" />
              <span className="nav-toggle__label">Menu</span>
            </a>
            <a className="nav-toggle" {...navFallbackAttrs('site-header', 'site-menu').close}>
              <span className="nav-toggle__icon" aria-hidden="true" />
              <span className="nav-toggle__label">Menu</span>
            </a>
            <button type="button" className="nav-toggle" data-lw-nav-toggle="" {...navToggleAttrs('site-menu')}>
              <span className="nav-toggle__icon" aria-hidden="true" />
              <span className="nav-toggle__label">Menu</span>
            </button>
          </>
        )}
        {nav.length > 0 && (
          <nav aria-label="Main" className="site-nav" id="site-menu" data-lw-nav-menu="">
            <ul role="list" data-lw-nav-list="">
              {nav.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} aria-current={isCurrent(l.href) ? 'page' : undefined}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {commerce && (
          <a href={CART_PATH} className="cart-link" aria-current={currentPath === CART_PATH ? 'page' : undefined}>
            Cart <span className="cart-link__count" data-lw-cart-count hidden></span>
            <CartBadges />
          </a>
        )}
        <NavEnhancer />
      </div>
    </header>
  );
}

/** og:type=product and its price (spec 062), which Next's metadata can't express; React hoists them into <head>. */
export function ProductMeta({ seo }: { seo?: ResolvedSeo | null }) {
  const tags = productMeta(seo);
  if (!tags.length) return null;
  return (
    <>
      {tags.map((t) => (
        <meta key={t.property} property={t.property} content={t.content} />
      ))}
    </>
  );
}

/** Social profile links (spec 062), from the shared core's markup. Nothing when there are none. */
export function SocialLinks({ links, className, label }: { links?: SocialLink[]; className?: string; label?: string }) {
  if (!links?.length) return null;
  return <div className="lw-social-wrap" dangerouslySetInnerHTML={{ __html: socialLinksHtml(links, { className, label }) }} />;
}

/**
 * The share bar (spec 062): server-built share links; "Copy link" and the share sheet appear once /lw-share.js (loaded
 * from the root layout) finds the browser supports them.
 */
export function ShareBar({ share }: { share?: ShareView | null }) {
  if (!share) return null;
  return <div className="lw-share-wrap" dangerouslySetInnerHTML={{ __html: shareBarHtml(share) }} />;
}

export function LanguageSwitcher({ links }: { links: LanguageLink[] }) {
  if (links.length < 2) return null;
  return (
    <nav aria-label="Language" className="languages">
      <ul role="list">
        {links.map((l) => (
          <li key={l.locale}>
            <Link href={l.href} hrefLang={l.locale} lang={l.locale} aria-current={l.current ? 'true' : undefined}>
              {languageName(l.locale)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Footer({
  name,
  summary,
  nav,
  collections,
  languages,
  demo,
  moreDemos = [],
  social = [],
}: {
  name: string;
  summary: string | null;
  nav: LinkView[];
  collections: LinkView[];
  languages: LanguageLink[];
  demo?: boolean;
  moreDemos?: LinkView[];
  /** The site's social profiles (spec 062), under the name and summary. */
  social?: SocialLink[];
}) {
  return (
    <>
      <footer className="site-footer">
        <div className="container site-footer__inner">
          <div>
            <p className="site-footer__name">{name}</p>
            {summary && <p className="muted">{summary}</p>}
            <SocialLinks links={social} className="lw-social--footer" />
            <LanguageSwitcher links={languages} />
          </div>
          <nav aria-label="Footer">
            <ul role="list">
              {nav.map((l) => (
                <li key={l.href}>
                  <Link href={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
          {collections.length > 0 && (
            <nav aria-label="Browse">
              <ul role="list">
                {collections.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href}>{l.label}</Link>
                  </li>
                ))}
                <li>
                  <a href="/rss.xml">RSS feed</a>
                </li>
              </ul>
            </nav>
          )}
        </div>
        <Credits demo={demo} />
      </footer>
      {demo && <DemoPanel name={name} moreDemos={moreDemos} />}
    </>
  );
}

/**
 * Loomwork credits, contact and privacy (every site), and "Cookie settings" (shown when a cookie banner is in use).
 * On demo sites the Loomwork links live in the Loomwork panel (DemoPanel) instead.
 */
export function Credits({ demo }: { demo?: boolean }) {
  return (
    <div className="container site-credits">
      <nav aria-label="About this site">
        <ul role="list">
          {footerLinks({ demo }).map((l) => (
            <li key={l.href}>{l.external ? <a href={l.href}>{l.label}</a> : <Link href={l.href}>{l.label}</Link>}</li>
          ))}
          <li>
            <button type="button" data-lw-cookie-settings hidden>
              Cookie settings
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}

/**
 * The Loomwork panel after the footer of every demo page: Loomwork's own look whatever the theme, a line saying the
 * business is fictitious, "Explore Loomwork →", a card per other demo and the project links (markup from the core).
 */
export function DemoPanel({ name, moreDemos = [] }: { name: string; moreDemos?: LinkView[] }) {
  return (
    <section
      className={DEMO_PANEL_ATTRS.class}
      aria-labelledby={DEMO_PANEL_ATTRS['aria-labelledby']}
      data-lw-demo-panel=""
      dangerouslySetInnerHTML={{ __html: demoPanelHtml(name, moreDemos) }}
    />
  );
}

/** The demo bar: a compact, high-visibility strip at the top of every page on demo sites, never dismissible. */
/**
 * Notification banners (spec 061), from the shared core's markup. /lw-banners.js (loaded in the head) applies
 * visitors' dismissals and collapses before paint; React leaves the inner HTML alone.
 */
export function Banners({ banners }: { banners?: Banner[] }) {
  if (!banners?.length) return null;
  // suppressHydrationWarning: the script has already rewritten this HTML when React hydrates (it keeps it as is).
  return <div className={BANNERS_CONTAINER_ATTRS.class} data-lw-banners="" tabIndex={-1} dangerouslySetInnerHTML={{ __html: bannersHtml(banners) }} suppressHydrationWarning />;
}

export function DemoBanner({ name, note }: { name: string; note?: string }) {
  const b = demoBanner(name, note);
  return (
    <aside className="demo-bar" aria-label="Demo site">
      <div className="demo-banner" role="note">
        <p>
          <strong>{b.lead}</strong>
          <span aria-hidden="true"> · </span>
          <span>{b.text}</span>
          {b.note && (
            <>
              {' '}
              <span>{b.note}</span>
            </>
          )}
          <span aria-hidden="true"> · </span>
          <a href={b.link.href}>{b.link.label}</a>
        </p>
      </div>
    </aside>
  );
}

/** The fixed "SAMPLE SITE" pill on demo sites (dismissible; rendered after the main content, hidden in print). */
export function SampleBadge() {
  return (
    <aside className="sample-badge-region" aria-label="Sample site" data-lw-sample-badge="">
      <a className="sample-badge" href={SAMPLE_BADGE.href} aria-label="Sample site: this is a Loomwork demo. Learn about Loomwork">
        {SAMPLE_BADGE.label}
      </a>
      <button type="button" className="sample-badge__dismiss" aria-label="Dismiss sample site badge" data-lw-sample-dismiss="">
        ×
      </button>
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){try{var k='lw-sample-badge-dismissed';var r=document.querySelector('[data-lw-sample-badge]');if(!r)return;if(sessionStorage.getItem(k)){r.hidden=true;return;}var b=r.querySelector('[data-lw-sample-dismiss]');b&&b.addEventListener('click',function(){sessionStorage.setItem(k,'1');r.hidden=true;});}catch(e){}})();`,
        }}
      />
    </aside>
  );
}

/** The inline note on listings and calls to action a real business would take payment or bookings for. */
export function DemoNotice() {
  return <p className="demo-notice">{DEMO_NOTICE}</p>;
}

export function PreviewBanner() {
  return (
    <div className="preview-banner" role="status">
      <p>
        Preview mode: you are seeing draft content.{' '}
        <a href="/api/exit-preview" className="preview-banner__exit">
          Exit preview
        </a>
      </p>
    </div>
  );
}

/** JSON-LD nodes from the seo block, escaped so content can't close the script element. */
export function JsonLd({ seo }: { seo: ResolvedSeo | null | undefined }) {
  return (
    <>
      {(seo?.json_ld ?? []).map((node, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(node) }} />
      ))}
    </>
  );
}
