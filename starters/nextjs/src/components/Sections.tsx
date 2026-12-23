import Link from 'next/link';
import { settingAttrs, type Link as LinkView, type SectionView } from '@/lib/loomwork/content';
import { Fields } from './Fields';
import { Img } from './Img';
import { wrapHtmlImages } from '@/lib/loomwork/lightbox';
import { DemoNotice, SocialLinks } from './Layout';
import { MotionSection } from './Motion';
import { isMotionSection, type MotionSectionView } from '@/lib/loomwork/motion';

export function Button({ link, variant = 'primary' }: { link: LinkView; variant?: 'primary' | 'secondary' }) {
  const className = `button button--${variant}`;
  return link.href.startsWith('/') ? (
    <Link className={className} href={link.href}>
      {link.label}
    </Link>
  ) : (
    <a className={className} href={link.href}>
      {link.label}
    </a>
  );
}

function Heading({ text, intro, eyebrow }: { text: string | null; intro?: string | null; eyebrow?: string | null }) {
  if (!text && !intro && !eyebrow) return null;
  return (
    <header className="section__header">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      {text && <h2>{text}</h2>}
      {intro && <p className="lede">{intro}</p>}
    </header>
  );
}

/** One component_picker entry. The 8 core components have their own layouts; any other is rendered from its fields. */
export function Section({ section }: { section: SectionView }) {
  if (isMotionSection(section.type)) return <MotionSection section={section as MotionSectionView} />;
  switch (section.type) {
    case 'rich_text':
      return (
        <section className="section section--rich_text">
          <div className="container container--narrow">
            <Heading text={section.heading} />
            {section.html.trim() && <div className="prose" dangerouslySetInnerHTML={{ __html: wrapHtmlImages(section.html) }} />}
            {section.extra.length > 0 && <Fields fields={section.extra} level={3} />}
          </div>
        </section>
      );
    case 'feature_grid':
      return (
        <section className="section section--feature_grid">
          <div className="container">
            <Heading text={section.heading} intro={section.intro} />
            <ul className={`features features--${section.columns}`} role="list">
              {section.items.map((item, i) => (
                <li key={i} className="feature">
                  {item.icon && <Img image={item.icon} sizes="48px" className="feature__icon" />}
                  <h3>{item.href ? <Link href={item.href}>{item.title}</Link> : item.title}</h3>
                  {item.text && <p>{item.text}</p>}
                </li>
              ))}
            </ul>
            {section.extra.length > 0 && <Fields fields={section.extra} level={3} />}
          </div>
        </section>
      );
    case 'image_text':
      return (
        <section className={`section section--image_text image-text--${section.position}`}>
          <div className="container image-text">
            {section.image && (
              <div className="image-text__media">
                <Img image={section.image} lightbox />
              </div>
            )}
            <div className="image-text__body">
              {section.heading && <h2>{section.heading}</h2>}
              {section.html && <div className="prose" dangerouslySetInnerHTML={{ __html: wrapHtmlImages(section.html) }} />}
              {section.cta && <Button link={section.cta} variant="secondary" />}
              {section.extra.length > 0 && <Fields fields={section.extra} level={3} />}
            </div>
          </div>
        </section>
      );
    case 'gallery':
      return (
        <section className="section section--gallery">
          <div className="container">
            <Heading text={section.heading} />
            <figure>
              <ul className="gallery" role="list" data-lightbox-group="">
                {section.images.map((image, i) => (
                  <li key={i}>
                    <Img image={image} sizes="(min-width: 1024px) 33vw, 50vw" lightbox={{ gallery: true, caption: section.captions[i] }} />
                  </li>
                ))}
              </ul>
              {section.caption && <figcaption>{section.caption}</figcaption>}
            </figure>
            {section.extra.length > 0 && <Fields fields={section.extra} level={3} />}
          </div>
        </section>
      );
    case 'stats':
      return (
        <section className="section section--stats">
          <div className="container">
            <Heading text={section.heading} />
            <dl className="stats">
              {section.items.map((item, i) => (
                <div key={i} className="stat">
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
            {section.extra.length > 0 && <Fields fields={section.extra} level={3} />}
          </div>
        </section>
      );
    case 'quote':
      return (
        <section className="section section--quote">
          <figure className="container container--narrow quote">
            <blockquote>
              <p>{section.quote}</p>
            </blockquote>
            {(section.attribution || section.image) && (
              <figcaption className="quote__by">
                {section.image && <Img image={section.image} sizes="56px" className="avatar" />}
                <span>
                  {section.attribution && <strong>{section.attribution}</strong>}
                  {section.role && <span className="muted">{section.role}</span>}
                </span>
              </figcaption>
            )}
          </figure>
        </section>
      );
    case 'cta_banner':
      return (
        <section className={`section section--cta_banner cta--${section.background}`}>
          <div className="container cta">
            <div>
              {section.heading && <h2>{section.heading}</h2>}
              {section.text && <p>{section.text}</p>}
            </div>
            {section.button && <Button link={section.button} />}
          </div>
        </section>
      );
    case 'faq_list':
      return (
        <section className="section section--faq_list">
          <div className="container container--narrow">
            <Heading text={section.heading} intro={section.intro} />
            <Faqs faqs={section.faqs} />
            {section.extra.length > 0 && <Fields fields={section.extra} level={3} />}
          </div>
        </section>
      );
    case 'social_links':
      if (!section.links.length) return null;
      return (
        <section className="section section--social_links" id={section.anchor ?? undefined}>
          <div className="container">
            <Heading text={section.heading} intro={section.intro} />
            <SocialLinks links={section.links} className="lw-social--section" label={section.heading ?? undefined} />
          </div>
        </section>
      );
    case 'generic':
      return (
        <section className={`section section--generic section--${section.component}`} {...settingAttrs(section.settings)}>
          <div className="container">
            <Heading text={section.heading} intro={section.intro} eyebrow={section.eyebrow} />
            {/* A component whose only content is one list (e.g. referenced items) needs no extra label */}
            <Fields fields={section.fields} level={3} bare={!!section.heading} />
            {section.caption && <p className="section__caption">{section.caption}</p>}
            {section.cta && (
              <p>
                <Button link={section.cta} variant="secondary" />
              </p>
            )}
          </div>
        </section>
      );
  }
}

export function Faqs({ faqs }: { faqs: Array<{ id: string; question: string; html: string }> }) {
  return (
    <div className="faqs">
      {faqs.map((faq) => (
        <details key={faq.id} id={faq.id} className="faq">
          <summary>{faq.question}</summary>
          <div className="prose" dangerouslySetInnerHTML={{ __html: faq.html }} />
        </details>
      ))}
    </div>
  );
}

export function Sections({ sections }: { sections: SectionView[] }) {
  return (
    <>
      {sections.map((section, i) =>
        section.demoNotice ? (
          <div key={i} className="demo-noticed">
            <div className="container">
              <DemoNotice />
            </div>
            <Section section={section} />
          </div>
        ) : (
          <Section key={i} section={section} />
        )
      )}
    </>
  );
}
