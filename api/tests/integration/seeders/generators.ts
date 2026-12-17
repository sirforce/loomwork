/**
 * Data generators using faker.js
 * Creates realistic test data for integration tests
 */

import { faker } from '@faker-js/faker';
import type { Author, Category, Tag, FieldDefinition } from '../types.js';

/**
 * Generate author data
 */
/** URL-safe slug: lowercase letters, digits and single hyphens (faker's slugify keeps dots). */
export function toSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function generateAuthor(): Omit<Author, 'slug'> & { slug?: string } {
  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();

  return {
    slug: toSlug(`${firstName} ${lastName}`),
    first_name: firstName,
    last_name: lastName,
    email: faker.internet.email({ firstName, lastName }),
    bio: faker.lorem.paragraph(),
    profile_image: faker.image.avatar(),
  };
}

/**
 * Generate category data
 */
export function generateCategory(): Omit<Category, 'slug'> & { slug?: string } {
  const name = faker.helpers.arrayElement([
    'Technology',
    'Business',
    'Marketing',
    'Design',
    'Engineering',
    'Product',
    'Leadership',
    'Culture',
    'Industry News',
    'Tutorials',
    'Case Studies',
    'Announcements',
  ]);

  return {
    slug: toSlug(name),
    name,
  };
}

/**
 * Generate tag data
 */
export function generateTag(): Omit<Tag, 'slug'> & { slug?: string } {
  const name = faker.helpers.arrayElement([
    'Featured',
    'Trending',
    'Popular',
    'New',
    'Must Read',
    'JavaScript',
    'TypeScript',
    'React',
    'Node.js',
    'Database',
    'API',
    'Frontend',
    'Backend',
    'DevOps',
    'Cloud',
    'Security',
    'Performance',
    'Testing',
    'Best Practices',
    'Tips',
  ]);

  return {
    slug: toSlug(name),
    name,
  };
}

/**
 * Generate page fields based on page type
 */
export function generatePageFields(pageType: string): Record<string, any> {
  switch (pageType) {
    case 'landing_page':
      return generateLandingPageFields();
    case 'case_study':
      return generateCaseStudyFields();
    case 'standard_page':
      return generateStandardPageFields();
    default:
      return {};
  }
}

function generateLandingPageFields(): Record<string, any> {
  return {
    hero_title: faker.company.catchPhrase(),
    hero_subtitle: faker.lorem.paragraph(),
    hero_image: faker.image.url({ width: 1200, height: 600 }),
    hero_cta_text: faker.helpers.arrayElement(['Get Started', 'Learn More', 'Contact Us', 'Try Free']),
    hero_cta_url: '/contact',
    features: Array.from({ length: faker.number.int({ min: 3, max: 6 }) }, () => ({
      title: faker.company.buzzPhrase(),
      description: faker.lorem.sentences(2),
      icon: faker.helpers.arrayElement(['star', 'heart', 'check', 'zap', 'shield', 'clock']),
    })),
    seo_title: faker.lorem.words(6),
    seo_description: faker.lorem.sentences(2),
  };
}

function generateCaseStudyFields(): Record<string, any> {
  return {
    client_name: faker.company.name(),
    industry: faker.helpers.arrayElement(['Tech', 'Finance', 'Healthcare', 'Retail']),
    challenge: `<p>${faker.lorem.paragraphs(2)}</p>`,
    solution: `<p>${faker.lorem.paragraphs(3)}</p>`,
    results: `<ul>${Array.from({ length: 3 }, () => `<li>${faker.lorem.sentence()}</li>`).join('')}</ul>`,
    testimonial_quote: faker.lorem.paragraph(),
    testimonial_author: faker.person.fullName(),
    featured_image: faker.image.url({ width: 800, height: 600 }),
  };
}

function generateStandardPageFields(): Record<string, any> {
  return {
    title: faker.lorem.words(4),
    body: `<p>${faker.lorem.paragraphs(5, '</p><p>')}</p>`,
    sidebar_content: `<p>${faker.lorem.paragraph()}</p>`,
  };
}

/**
 * Generate rich blog post content
 */
export function generateRichBlogContent(): string {
  const sections: string[] = [];

  // Intro paragraph
  sections.push(`<p>${faker.lorem.paragraphs(2)}</p>`);

  // Heading + content
  sections.push(`<h2>${faker.lorem.words(5)}</h2>`);
  sections.push(`<p>${faker.lorem.paragraphs(3)}</p>`);

  // Bullet list
  sections.push(`<ul>`);
  for (let i = 0; i < faker.number.int({ min: 3, max: 6 }); i++) {
    sections.push(`<li>${faker.lorem.sentence()}</li>`);
  }
  sections.push(`</ul>`);

  // Another section
  sections.push(`<h2>${faker.lorem.words(4)}</h2>`);
  sections.push(`<p>${faker.lorem.paragraphs(2)}</p>`);

  // Blockquote
  sections.push(`<blockquote><p>${faker.lorem.paragraph()}</p></blockquote>`);

  // Code block
  sections.push(`<pre><code>const example = "Hello World";\nconsole.log(example);</code></pre>`);

  // Conclusion
  sections.push(`<h2>Conclusion</h2>`);
  sections.push(`<p>${faker.lorem.paragraphs(2)}</p>`);

  return sections.join('\n');
}

/**
 * Generate blog post data
 */
export function generatePostData(authors: Author[], categories: Category[], tags: Tag[]) {
  return {
    slug: toSlug(faker.lorem.words(5)),
    title: faker.lorem.sentence(),
    status: faker.helpers.arrayElement(['draft', 'published', 'published', 'published', 'published']),
    body: generateRichBlogContent(),
    summary: faker.lorem.paragraph(),
    seo_title: faker.lorem.words(6),
    meta_description: faker.lorem.sentences(2),
    featured_image: faker.image.url({ width: 1200, height: 630 }),
    author: faker.helpers.arrayElement(authors).slug,
    categories: faker.helpers.arrayElements(
      categories.map(c => c.slug),
      faker.number.int({ min: 1, max: 3 })
    ),
    tags: faker.helpers.arrayElements(
      tags.map(t => t.slug),
      faker.number.int({ min: 2, max: 5 })
    ),
    published: faker.helpers.maybe(
      () => faker.date.past({ years: 2 }).toISOString(),
      { probability: 0.8 }
    ),
  };
}

/**
 * Generate collection item data based on collection type
 */
export function generateCollectionItemData(collectionKey: string): Record<string, any> {
  switch (collectionKey) {
    case 'team_members':
      return {
        name: faker.person.fullName(),
        role: faker.person.jobTitle(),
        department: faker.helpers.arrayElement(['Engineering', 'Product', 'Design', 'Marketing', 'Sales']),
        bio: faker.lorem.paragraph(),
        email: faker.internet.email(),
        photo: faker.image.avatar(),
        linkedin: `https://linkedin.com/in/${faker.internet.username()}`,
        twitter: `@${faker.internet.username()}`,
      };

    case 'offices':
      return {
        city: faker.location.city(),
        country: faker.location.country(),
        address: faker.location.streetAddress(),
        phone: faker.phone.number(),
        email: faker.internet.email(),
        timezone: faker.location.timeZone(),
        is_headquarters: faker.datatype.boolean(),
      };

    case 'testimonials':
      return {
        quote: faker.lorem.paragraph(),
        author_name: faker.person.fullName(),
        author_title: faker.person.jobTitle(),
        author_company: faker.company.name(),
        author_photo: faker.image.avatar(),
        rating: faker.number.int({ min: 4, max: 5 }),
      };

    case 'faq':
      return {
        question: faker.lorem.sentence() + '?',
        answer: faker.lorem.paragraphs(2),
        category: faker.helpers.arrayElement(['General', 'Pricing', 'Technical', 'Support']),
        order: faker.number.int({ min: 1, max: 100 }),
      };

    default:
      return {
        title: faker.lorem.words(3),
        description: faker.lorem.paragraph(),
        value: faker.number.int({ min: 1, max: 1000 }),
      };
  }
}

/**
 * Page type definitions for seeding
 */
export const pageTypeDefinitions = [
  {
    name: 'Landing Page',
    key: 'landing_page',
    fields: [
      { key: 'hero_title', type: 'short_text', required: true },
      { key: 'hero_subtitle', type: 'long_text' },
      { key: 'hero_image', type: 'image' },
      { key: 'hero_cta_text', type: 'short_text' },
      { key: 'hero_cta_url', type: 'short_text' },
      {
        key: 'features',
        type: 'repeater',
        fields: [
          { key: 'title', type: 'short_text' },
          { key: 'description', type: 'long_text' },
          { key: 'icon', type: 'short_text' },
        ],
      },
      { key: 'seo_title', type: 'short_text' },
      { key: 'seo_description', type: 'long_text' },
    ] as FieldDefinition[],
  },
  {
    name: 'Case Study',
    key: 'case_study',
    fields: [
      { key: 'client_name', type: 'short_text', required: true },
      { key: 'industry', type: 'dropdown', options: ['Tech', 'Finance', 'Healthcare', 'Retail'] },
      { key: 'challenge', type: 'wysiwyg' },
      { key: 'solution', type: 'wysiwyg' },
      { key: 'results', type: 'wysiwyg' },
      { key: 'testimonial_quote', type: 'long_text' },
      { key: 'testimonial_author', type: 'short_text' },
      { key: 'featured_image', type: 'image' },
      { key: 'related_cases', type: 'reference', reference_type: 'page', page_type: 'case_study', multiple: true },
    ] as FieldDefinition[],
  },
  {
    name: 'Standard Page',
    key: 'standard_page',
    fields: [
      { key: 'title', type: 'short_text', required: true },
      { key: 'body', type: 'wysiwyg' },
      { key: 'sidebar_content', type: 'wysiwyg' },
    ] as FieldDefinition[],
  },
];

/**
 * Collection definitions for seeding
 */
export const collectionDefinitions = [
  {
    name: 'Team Members',
    key: 'team_members',
    fields: [
      { key: 'name', type: 'short_text', required: true },
      { key: 'role', type: 'short_text' },
      { key: 'department', type: 'dropdown', options: ['Engineering', 'Product', 'Design', 'Marketing', 'Sales'] },
      { key: 'bio', type: 'long_text' },
      { key: 'email', type: 'email' },
      { key: 'photo', type: 'image' },
      { key: 'linkedin', type: 'short_text' },
      { key: 'twitter', type: 'short_text' },
    ] as FieldDefinition[],
  },
  {
    name: 'Offices',
    key: 'offices',
    fields: [
      { key: 'city', type: 'short_text', required: true },
      { key: 'country', type: 'short_text' },
      { key: 'address', type: 'long_text' },
      { key: 'phone', type: 'short_text' },
      { key: 'email', type: 'email' },
      { key: 'timezone', type: 'short_text' },
      { key: 'is_headquarters', type: 'boolean' },
    ] as FieldDefinition[],
  },
  {
    name: 'Testimonials',
    key: 'testimonials',
    fields: [
      { key: 'quote', type: 'long_text', required: true },
      { key: 'author_name', type: 'short_text' },
      { key: 'author_title', type: 'short_text' },
      { key: 'author_company', type: 'short_text' },
      { key: 'author_photo', type: 'image' },
      { key: 'rating', type: 'number' },
    ] as FieldDefinition[],
  },
  {
    name: 'FAQ',
    key: 'faq',
    fields: [
      { key: 'question', type: 'short_text', required: true },
      { key: 'answer', type: 'long_text' },
      { key: 'category', type: 'dropdown', options: ['General', 'Pricing', 'Technical', 'Support'] },
      { key: 'order', type: 'number' },
    ] as FieldDefinition[],
  },
];
