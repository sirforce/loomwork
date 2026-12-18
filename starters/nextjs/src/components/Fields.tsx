import Link from 'next/link';
import type { Card, FieldView, RepeaterItem } from '@/lib/loomwork/content';
import { Img } from './Img';
import { wrapHtmlImages } from '@/lib/loomwork/lightbox';
import { Sections } from './Sections';

/** A grid of cards (references, collection items, pages, posts). */
export function Cards({ cards, headingLevel = 3 }: { cards: Card[]; headingLevel?: 2 | 3 }) {
  const H = `h${headingLevel}` as 'h2' | 'h3';
  return (
    <ul className="cards" role="list">
      {cards.map((card, i) => (
        <li key={`${card.title}-${i}`} className="card" id={card.anchor ?? undefined}>
          {card.image && (
            <Img
              image={card.image}
              sizes={card.fit ? '160px' : '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw'}
              className={card.fit ? `card__image card__image--${card.fit}` : 'card__image'}
              lightbox={!card.href && !card.fit}
            />
          )}
          <div className="card__body">
            <H className="card__title">{card.href ? <Link href={card.href}>{card.title}</Link> : card.title}</H>
            {card.summary && <p className="card__summary">{card.summary}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Repeater({ items, ordered }: { items: RepeaterItem[]; ordered: boolean }) {
  const List = ordered ? 'ol' : 'ul';
  return (
    <List className={`repeater${ordered ? ' repeater--ordered' : ''}`} role="list">
      {items.map((item, i) => (
        <li key={i} className="repeater__item">
          {item.image && <Img image={item.image} sizes="(min-width: 640px) 240px, 100vw" className="repeater__image" lightbox />}
          <div>
            {item.title && <p className="repeater__title">{item.title}</p>}
            {item.text && <p>{item.text}</p>}
            {item.html && <div className="prose" dangerouslySetInnerHTML={{ __html: wrapHtmlImages(item.html) }} />}
            {item.fields.length > 0 && <Fields fields={item.fields} compact />}
          </div>
        </li>
      ))}
    </List>
  );
}

/** The value of one field, by kind. */
export function FieldValue({ field }: { field: FieldView }) {
  switch (field.kind) {
    case 'text':
      return <p className="field__text">{field.text}</p>;
    case 'html':
      return <div className="prose" dangerouslySetInnerHTML={{ __html: wrapHtmlImages(field.html) }} />;
    case 'image':
      return field.caption ? (
        <figure className="field__figure">
          <Img image={field.image} lightbox />
          <figcaption>{field.caption}</figcaption>
        </figure>
      ) : (
        <Img image={field.image} lightbox />
      );
    case 'gallery': {
      const list = (
        <ul className={field.logos ? 'gallery logo-grid' : 'gallery'} role="list" data-lightbox-group={field.logos ? undefined : ''}>
          {field.images.map((image, i) => (
            <li key={i}>
              <Img image={image} sizes="(min-width: 1024px) 33vw, 50vw" lightbox={field.logos ? false : { gallery: true, caption: field.captions[i] }} />
            </li>
          ))}
        </ul>
      );
      return field.caption ? (
        <figure className="field__figure">
          {list}
          <figcaption>{field.caption}</figcaption>
        </figure>
      ) : (
        list
      );
    }
    case 'number':
      return <span>{field.text}</span>;
    case 'boolean':
      return <span>{field.value ? 'Yes' : 'No'}</span>;
    case 'date':
      return <time dateTime={field.iso}>{field.text}</time>;
    case 'link':
      return field.link.href.startsWith('/') ? <Link href={field.link.href}>{field.link.label}</Link> : <a href={field.link.href}>{field.link.label}</a>;
    case 'list':
      return (
        <ul className="tags" role="list">
          {field.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      );
    case 'cards':
      return <Cards cards={field.cards} />;
    case 'repeater':
      return <Repeater items={field.items} ordered={field.ordered} />;
    case 'group':
      return <Fields fields={field.fields} compact />;
    case 'sections':
      return <Sections sections={field.sections} />;
  }
}

const INLINE = new Set(['number', 'boolean', 'date', 'link', 'text']);

/**
 * Fields as label/value pairs. Short values (numbers, dates, short text, links) are
 * grouped in a definition list; long values (rich text, images, lists of things) get
 * their own block with a heading.
 */
export function Fields({ fields, compact = false, level = compact ? 4 : 2, bare = false }: { fields: FieldView[]; compact?: boolean; level?: 2 | 3 | 4; bare?: boolean }) {
  const short = fields.filter((f) => INLINE.has(f.kind) && !(f.kind === 'text' && f.text.length > 120));
  const long = fields.filter((f) => !short.includes(f));
  const H = `h${level}` as 'h2' | 'h3' | 'h4';
  return (
    <div className={`fields${compact ? ' fields--compact' : ''}${bare && long.length === 1 && !short.length ? ' fields--bare' : ''}`}>
      {short.length > 0 && (
        <dl className="facts">
          {short.map((f) => (
            <div key={f.key} className="facts__row">
              <dt>{f.label}</dt>
              <dd>
                <FieldValue field={f} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {long.map((f) => (
        <section key={f.key} className={`field field--${f.kind}`} aria-label={f.kind === 'sections' ? f.label || undefined : undefined}>
          {f.kind !== 'sections' && f.label ? <H className="field__label">{f.label}</H> : null}
          <FieldValue field={f} />
        </section>
      ))}
    </div>
  );
}
