import Link from 'next/link';
import type { Card, ContactView, DetailView, Faq, HeroView, Img as ImgView, Link as LinkView, SectionView } from '@/lib/loomwork/content';
import { Cards, Fields } from './Fields';
import { Img } from './Img';
import { wrapHtmlImages } from '@/lib/loomwork/lightbox';
import { Button, Faqs, Sections } from './Sections';
import { CmsForm } from './CmsForm';
import type { FormFlash } from '@/lib/loomwork/form-native';
import { DemoNotice, ShareBar } from './Layout';
import type { ShareView } from '@/lib/loomwork/page-model';
import type { SiteForm } from '@/lib/loomwork/forms';
import { leadsWithMotionHero } from '@/lib/loomwork/motion';
import { DEMO_CONTACT_NOTE } from '@/lib/loomwork/privacy';
import { hasPostNav, POST_NAV_LABELS, type PostNav as PostNavView, type PostNavLink } from '@/lib/loomwork/post-nav';

export function Hero({ hero }: { hero: HeroView }) {
  return (
    <section className={`hero${hero.image ? ' hero--image' : ''}`}>
      {hero.announcement && <p className="announcement">{hero.announcement}</p>}
      <div className="container hero__inner">
        <div className="hero__text">
          {hero.eyebrow && <p className="eyebrow">{hero.eyebrow}</p>}
          <h1>{hero.headline}</h1>
          {hero.subheadline && <p className="lede">{hero.subheadline}</p>}
          {(hero.primary || hero.secondary) && (
            <p className="actions">
              {hero.primary && <Button link={hero.primary} />}
              {hero.secondary && <Button link={hero.secondary} variant="secondary" />}
            </p>
          )}
        </div>
        {hero.image && (
          <div className="hero__media">
            <Img image={hero.image} preload sizes="(min-width: 1024px) 50vw, 100vw" />
          </div>
        )}
      </div>
    </section>
  );
}

/** Home and landing pages: hero, sections, then any extra fields; optionally a collection's items. */
export function LandingPage({ hero, sections, extra, listing }: { hero: HeroView; sections: SectionView[]; extra: import('@/lib/loomwork/content').FieldView[]; listing?: { title: string; cards: Card[]; more: LinkView | null; demoNotice?: boolean } | null }) {
  return (
    <>
      {!leadsWithMotionHero(sections) && <Hero hero={hero} />}
      <Sections sections={sections} />
      {extra.length > 0 && (
        <div className="container section">
          <Fields fields={extra} />
        </div>
      )}
      {listing && listing.cards.length > 0 && (
        <section className="section">
          <div className="container">
            <h2>{listing.title}</h2>
            {listing.demoNotice && <DemoNotice />}
            <Cards cards={listing.cards} />
            {listing.more && (
              <p className="pagination">
                <span />
                <Link href={listing.more.href} rel="next">
                  {listing.more.label} →
                </Link>
              </p>
            )}
          </div>
        </section>
      )}
    </>
  );
}

/** A form panel: heading, intro, the demo note on demo sites, and the CMS form. */
export function FormPanel({ form, heading, intro, demo, siteName, flash }: { form: SiteForm; heading?: string; intro?: string | null; demo?: boolean; siteName: string; flash?: FormFlash | null }) {
  return (
    <section className="form-panel" {...(heading ? { 'aria-labelledby': `${form.key}-form-heading` } : { 'aria-label': form.name })}>
      {heading && <h2 id={`${form.key}-form-heading`}>{heading}</h2>}
      {intro && <p>{intro}</p>}
      {demo && <p className="demo-notice demo-notice--block">{DEMO_CONTACT_NOTE(siteName)}</p>}
      <CmsForm form={form} flash={flash} />
    </section>
  );
}

export function ContactPage({ contact, sections, form, demo, siteName }: { contact: ContactView; sections: SectionView[]; form: SiteForm | null; demo?: boolean; siteName: string }) {
  return (
    <>
      <section className="hero">
        <div className="container hero__inner">
          <div className="hero__text">
            <h1>{contact.headline}</h1>
            {contact.intro && <p className="lede">{contact.intro}</p>}
          </div>
        </div>
      </section>
      <section className="section">
        <div className="container contact">
          <div className="contact__details">
            {demo && <DemoNotice />}
            <dl className="facts">
              {contact.email && (
                <div className="facts__row">
                  <dt>Email</dt>
                  <dd>
                    <a href={`mailto:${contact.email}`}>{contact.email}</a>
                  </dd>
                </div>
              )}
              {contact.phone && (
                <div className="facts__row">
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}>{contact.phone}</a>
                  </dd>
                </div>
              )}
              {contact.address && (
                <div className="facts__row">
                  <dt>Address</dt>
                  <dd className="pre-line">{contact.address}</dd>
                </div>
              )}
              {contact.hours && (
                <div className="facts__row">
                  <dt>Hours</dt>
                  <dd className="pre-line">{contact.hours}</dd>
                </div>
              )}
            </dl>
            {contact.map && <Img image={contact.map} lightbox />}
            {contact.extra.length > 0 && <Fields fields={contact.extra} level={3} />}
          </div>
          {form && <FormPanel form={form} heading={contact.form?.heading ?? 'Send us a message'} intro={contact.form?.intro} demo={demo} siteName={siteName} />}
        </div>
      </section>
      <Sections sections={sections} />
    </>
  );
}

/** Any other page type, or a collection item. */
export function DetailPage({ detail, back }: { detail: DetailView; back?: LinkView | null }) {
  return (
    <article className="detail">
      <header className="container container--narrow detail__header">
        {back && (
          <p className="breadcrumb">
            <Link href={back.href}>← {back.label}</Link>
          </p>
        )}
        <h1>{detail.title}</h1>
        {detail.demoNotice && <DemoNotice />}
        {detail.summary && <p className="lede">{detail.summary}</p>}
      </header>
      {detail.image && (
        <div className="container detail__image">
          <Img image={detail.image} preload sizes="(min-width: 1200px) 1100px, 100vw" lightbox />
        </div>
      )}
      <div className="container container--narrow">
        <Fields fields={detail.fields} />
      </div>
    </article>
  );
}

export type PostCardView = { title: string; href: string; summary: string | null; image: ImgView | null; date: string | null; iso: string | null; author: string | null };

export function PostCards({ posts }: { posts: PostCardView[] }) {
  return (
    <ul className="cards" role="list">
      {posts.map((p) => (
        <li key={p.href} className="card">
          {p.image && <Img image={p.image} sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="card__image" />}
          <div className="card__body">
            <h3 className="card__title">
              <Link href={p.href}>{p.title}</Link>
            </h3>
            {p.summary && <p className="card__summary">{p.summary}</p>}
            <p className="card__meta muted">
              {p.iso && <time dateTime={p.iso}>{p.date}</time>}
              {p.author && <span> · {p.author}</span>}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Pagination({ prev, next, label }: { prev: string | null; next: string | null; label: string }) {
  if (!prev && !next) return null;
  return (
    <nav className="pagination" aria-label={label}>
      {prev ? (
        <Link href={prev} rel="prev">
          ← Newer posts
        </Link>
      ) : (
        <span />
      )}
      {next && (
        <Link href={next} rel="next">
          Older posts →
        </Link>
      )}
    </nav>
  );
}

export function BlogList({
  title,
  intro,
  author,
  posts,
  prev,
  next,
  categories,
  tags,
}: {
  title: string;
  intro: string | null;
  author?: { name: string; title: string | null; bio: string | null; image: ImgView | null } | null;
  posts: PostCardView[];
  prev: string | null;
  next: string | null;
  categories: LinkView[];
  tags: LinkView[];
}) {
  return (
    <div className="container section">
      <header className="section__header">
        <h1>{title}</h1>
        {intro && <p className="lede">{intro}</p>}
      </header>
      {author && <AuthorCard author={author} />}
      {categories.length > 0 && (
        <nav aria-label="Categories" className="filters">
          <ul role="list" className="chips">
            {categories.map((c) => (
              <li key={c.href}>
                <Link href={c.href}>{c.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {posts.length ? <PostCards posts={posts} /> : <p>No posts yet.</p>}
      <Pagination prev={prev} next={next} label="Posts pages" />
      {tags.length > 0 && (
        <nav aria-label="Tags" className="filters filters--tags">
          <h2 className="small-heading">Tags</h2>
          <ul role="list" className="chips chips--small">
            {tags.map((t) => (
              <li key={t.href}>
                <Link href={t.href}>{t.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

export function AuthorCard({ author, href }: { author: { name: string; title: string | null; bio: string | null; image: ImgView | null }; href?: string | null }) {
  return (
    <aside className="author-card" aria-label="Author">
      {author.image && <Img image={author.image} sizes="80px" className="avatar avatar--large" />}
      <div>
        <p className="author-card__name">{href ? <Link href={href}>{author.name}</Link> : author.name}</p>
        {author.title && <p className="muted">{author.title}</p>}
        {author.bio && <p>{author.bio}</p>}
      </div>
    </aside>
  );
}

export function PostPage({
  post,
  author,
  authorHref,
  categories,
  tags,
  related,
  nav,
  blog,
  share,
}: {
  post: { title: string; summary: string | null; html: string; image: ImgView | null; date: string | null; iso: string | null };
  author: { name: string; title: string | null; bio: string | null; image: ImgView | null } | null;
  authorHref: string | null;
  categories: LinkView[];
  tags: LinkView[];
  related: PostCardView[];
  nav?: PostNavView | null;
  blog: LinkView;
  share?: ShareView | null;
}) {
  return (
    <article className="post">
      <header className="container container--narrow post__header">
        <p className="breadcrumb">
          <Link href={blog.href}>← {blog.label}</Link>
        </p>
        {categories.length > 0 && (
          <ul role="list" className="chips chips--small">
            {categories.map((c) => (
              <li key={c.href}>
                <Link href={c.href}>{c.label}</Link>
              </li>
            ))}
          </ul>
        )}
        <h1>{post.title}</h1>
        {post.summary && <p className="lede">{post.summary}</p>}
        <p className="muted">
          {author && (authorHref ? <Link href={authorHref}>{author.name}</Link> : author.name)}
          {post.iso && (
            <>
              {author && ' · '}
              <time dateTime={post.iso}>{post.date}</time>
            </>
          )}
        </p>
      </header>
      {post.image && (
        <div className="container post__image">
          <Img image={post.image} preload sizes="(min-width: 1200px) 1100px, 100vw" lightbox />
        </div>
      )}
      <div className="container container--narrow">
        <div className="prose post__body" data-lightbox-scope dangerouslySetInnerHTML={{ __html: wrapHtmlImages(post.html) }} />
        {tags.length > 0 && (
          <ul role="list" className="chips chips--small post__tags" aria-label="Tags">
            {tags.map((t) => (
              <li key={t.href}>
                <Link href={t.href}>#{t.label}</Link>
              </li>
            ))}
          </ul>
        )}
        <ShareBar share={share} />
        {author && <AuthorCard author={author} href={authorHref} />}
        <PostNav nav={nav} />
      </div>
      {related.length > 0 && (
        <section className="section">
          <div className="container">
            <h2>Related posts</h2>
            <PostCards posts={related} />
          </div>
        </section>
      )}
    </article>
  );
}

/** Previous (older) and next (newer) post; same markup as postNavHtml in src/lib/loomwork/post-nav.ts. */
export function PostNav({ nav }: { nav?: PostNavView | null }) {
  if (!hasPostNav(nav)) return null;
  const side = (link: PostNavLink, which: 'previous' | 'next') => (
    <li className={`post-nav__item post-nav__item--${which}`}>
      <Link className="post-nav__link" href={link.href} rel={which === 'previous' ? 'prev' : 'next'}>
        <span className="post-nav__arrow" aria-hidden="true">
          {which === 'previous' ? '←' : '→'}
        </span>
        {link.image?.src && (
          // eslint-disable-next-line @next/next/no-img-element -- a 64px decorative thumbnail
          <img className="post-nav__thumb" src={link.image.src} alt="" width={64} height={64} loading="lazy" decoding="async" data-no-lightbox="" />
        )}
        <span className="post-nav__text">
          <span className="post-nav__label">{POST_NAV_LABELS[which]}</span>
          <span className="post-nav__title">{link.title}</span>
          {link.date && (
            <time className="post-nav__date" dateTime={link.iso ?? undefined}>
              {link.date}
            </time>
          )}
        </span>
      </Link>
    </li>
  );
  return (
    <nav className="post-nav" aria-label={POST_NAV_LABELS.nav}>
      <ul className="post-nav__list" role="list">
        {nav.previous && side(nav.previous, 'previous')}
        {nav.next && side(nav.next, 'next')}
      </ul>
    </nav>
  );
}

export function CollectionList({ title, intro, cards, demoNotice }: { title: string; intro?: string | null; cards: Card[]; demoNotice?: boolean }) {
  return (
    <div className="container section">
      <header className="section__header">
        <h1>{title}</h1>
        {demoNotice && <DemoNotice />}
        {intro && <p className="lede">{intro}</p>}
      </header>
      <Cards cards={cards} headingLevel={2} />
    </div>
  );
}

export function FaqPage({ title, groups }: { title: string; groups: Array<{ topic: string | null; faqs: Faq[] }> }) {
  return (
    <div className="container container--narrow section">
      <h1>{title}</h1>
      {groups.map((g, i) => (
        <section key={i} className="section--faq_list">
          {g.topic && <h2>{g.topic}</h2>}
          <Faqs faqs={g.faqs} />
        </section>
      ))}
    </div>
  );
}
