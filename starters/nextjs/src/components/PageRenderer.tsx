import type { Chrome, PageModel } from '@/lib/loomwork/page-model';
import type { SiteForm } from '@/lib/loomwork/forms';
import type { ResolvedSeo } from '@/lib/loomwork/seo';
import { Banners, DemoBanner, Footer, Header, JsonLd, ProductMeta, SampleBadge, ShareBar } from './Layout';
import { BlogList, CollectionList, ContactPage, DetailPage, FaqPage, LandingPage, PostPage } from './Views';

/** The site chrome around any content: skip link, demo banner, notification banners, header, main, footer and JSON-LD. */
export function SiteShell({ chrome, seo, children }: { chrome: Chrome; seo?: ResolvedSeo | null; children: React.ReactNode }) {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {chrome.demo && <DemoBanner name={chrome.name} note={chrome.demoNote} />}
      <Banners banners={chrome.banners} />
      <Header name={chrome.name} logo={chrome.logo} homeHref={chrome.homeHref} nav={chrome.nav} currentPath={chrome.path} commerce={!!chrome.commerce} />
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <Footer name={chrome.name} summary={chrome.summary} nav={chrome.nav} collections={chrome.collections} languages={chrome.languages} demo={chrome.demo} moreDemos={chrome.moreDemos} social={chrome.social} />
      {chrome.demo && <SampleBadge />}
      <JsonLd seo={seo} />
      <ProductMeta seo={seo} />
    </>
  );
}

/** Render a page model inside the site chrome. Pure: used by the app and the unit tests. */
export function PageRenderer({ model, form = null }: { model: PageModel; form?: SiteForm | null }) {
  return (
    <SiteShell chrome={model.chrome} seo={model.seo}>
      <Body model={model} form={form} />
      {/* Posts place the share bar after the article body; other kinds after the content (spec 062) */}
      {model.view !== 'post' && model.share && (
        <div className="container container--narrow section--share">
          <ShareBar share={model.share} />
        </div>
      )}
    </SiteShell>
  );
}

function Body({ model, form }: { model: PageModel; form: SiteForm | null }) {
  const demo = !!model.chrome.demo;
  switch (model.view) {
    case 'landing':
      return <LandingPage hero={model.hero} sections={model.sections} extra={model.extra} listing={model.listing} />;
    case 'contact':
      return <ContactPage contact={model.contact} sections={model.sections} form={form} demo={demo} siteName={model.chrome.name} />;
    case 'detail':
      return <DetailPage detail={model.detail} back={model.back} />;
    case 'post':
      return (
        <PostPage
          post={model.post}
          author={model.author}
          authorHref={model.authorHref}
          categories={model.categories}
          tags={model.tags}
          related={model.related}
          nav={model.nav}
          blog={model.blog}
          share={model.share}
        />
      );
    case 'blog':
      return (
        <BlogList
          title={model.title}
          intro={model.intro}
          author={model.author}
          posts={model.posts}
          prev={model.prev}
          next={model.next}
          categories={model.categories}
          tags={model.tags}
        />
      );
    case 'collection':
      return <CollectionList title={model.title} cards={model.cards} demoNotice={model.demoNotice} />;
    case 'faq':
      return <FaqPage title={model.title} groups={model.groups} />;
  }
}
