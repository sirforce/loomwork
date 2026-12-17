/**
 * Structural JSON-LD checks (spec 039): @context, @type and the properties
 * Google's rich results require for the types Loomwork emits. Not a full
 * schema.org validator; use Google's Rich Results Test for that.
 */
type Node = Record<string, unknown>;

const present = (v: unknown) =>
  v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

const REQUIRED: Record<string, string[]> = {
  WebSite: ['name', 'url'],
  WebPage: ['name'],
  Organization: ['name'],
  LocalBusiness: ['name', 'address'],
  BreadcrumbList: ['itemListElement'],
  Article: ['headline', 'datePublished', 'author', 'image'],
  BlogPosting: ['headline', 'datePublished', 'author', 'image'],
  NewsArticle: ['headline', 'datePublished', 'author', 'image'],
  FAQPage: ['mainEntity'],
  HowTo: ['name', 'step'],
  Product: ['name'],
  Event: ['name', 'startDate', 'location'],
  Recipe: ['name', 'image'],
  Person: ['name'],
  ImageObject: ['contentUrl'],
  VideoObject: ['name', 'thumbnailUrl', 'uploadDate'],
};

/** Local business subtypes share LocalBusiness's requirements. */
const LOCAL_BUSINESS = new Set(['Restaurant', 'CafeOrCoffeeShop', 'Store', 'Bakery', 'BarOrPub', 'FoodEstablishment']);

/** Problems with a JSON-LD node; empty when it is structurally sound. */
export function validateJsonLd(node: Node): string[] {
  const problems: string[] = [];
  if (node['@context'] !== 'https://schema.org') problems.push('missing @context');
  const type = node['@type'];
  if (typeof type !== 'string' || !type) {
    problems.push('missing @type');
    return problems;
  }
  const required = REQUIRED[type] ?? (LOCAL_BUSINESS.has(type) ? REQUIRED.LocalBusiness! : []);
  for (const prop of required) if (!present(node[prop])) problems.push(`${type}: missing ${prop}`);

  if (type === 'BreadcrumbList' && Array.isArray(node.itemListElement)) {
    (node.itemListElement as Node[]).forEach((item, i) => {
      if (!present(item.position) || !present(item.name) || !present(item.item)) problems.push(`BreadcrumbList: item ${i + 1} needs position, name and item`);
    });
  }
  if (type === 'FAQPage' && Array.isArray(node.mainEntity)) {
    (node.mainEntity as Node[]).forEach((q, i) => {
      if (q['@type'] !== 'Question' || !present(q.name)) problems.push(`FAQPage: question ${i + 1} has no name`);
      if (!present((q.acceptedAnswer as Node | undefined)?.text)) problems.push(`FAQPage: question ${i + 1} has no acceptedAnswer.text`);
    });
  }
  if (type === 'HowTo' && Array.isArray(node.step)) {
    (node.step as Node[]).forEach((s, i) => {
      if (!present(s.text)) problems.push(`HowTo: step ${i + 1} has no text`);
    });
  }
  if (['Article', 'BlogPosting', 'NewsArticle'].includes(type)) {
    const author = node.author as Node | undefined;
    if (author && !present(author.name)) problems.push(`${type}: author has no name`);
    if (typeof node.headline === 'string' && node.headline.length > 110) problems.push(`${type}: headline over 110 characters`);
  }
  return problems;
}
