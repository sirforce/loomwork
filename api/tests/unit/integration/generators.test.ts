import { describe, it, expect } from 'vitest';
import {
  generateAuthor,
  generateCategory,
  generateTag,
  generatePageFields,
  generateRichBlogContent,
  generatePostData,
  generateCollectionItemData,
  pageTypeDefinitions,
  collectionDefinitions, toSlug } from '../../integration/seeders/generators.js';
import type { Author, Category, Tag } from '../../integration/types.js';

describe('Data Generators', () => {
  describe('generateAuthor', () => {
    it('generates valid author data', () => {
      const author = generateAuthor();

      expect(author.slug).toBeDefined();
      expect(typeof author.slug).toBe('string');
      expect(author.first_name).toBeDefined();
      expect(author.last_name).toBeDefined();
      expect(author.email).toContain('@');
      expect(author.bio).toBeDefined();
    });

    it('makes URL-safe slugs from any name', () => {
      expect(toSlug('Node.js')).toBe('node-js');
      expect(toSlug('  C++ & Rust!  ')).toBe('c-rust');
    });

    it('generates slug from name', () => {
      const author = generateAuthor();
      expect(author.slug).toMatch(/^[a-z0-9-]+$/);
    });
  });

  describe('generateCategory', () => {
    it('generates valid category data', () => {
      const category = generateCategory();

      expect(category.slug).toBeDefined();
      expect(category.name).toBeDefined();
      expect(typeof category.name).toBe('string');
    });

    it('generates slug from name', () => {
      const category = generateCategory();
      expect(category.slug).toMatch(/^[a-z0-9-]+$/);
    });
  });

  describe('generateTag', () => {
    it('generates valid tag data', () => {
      const tag = generateTag();

      expect(tag.slug).toBeDefined();
      expect(tag.name).toBeDefined();
      expect(typeof tag.name).toBe('string');
    });

    it('generates slug from name', () => {
      const tag = generateTag();
      expect(tag.slug).toMatch(/^[a-z0-9-]+$/);
    });
  });

  describe('generatePageFields', () => {
    it('generates landing page fields', () => {
      const fields = generatePageFields('landing_page');

      expect(fields.hero_title).toBeDefined();
      expect(fields.hero_subtitle).toBeDefined();
      expect(fields.hero_image).toBeDefined();
      expect(fields.hero_cta_text).toBeDefined();
      expect(fields.features).toBeInstanceOf(Array);
      expect(fields.features.length).toBeGreaterThanOrEqual(3);
    });

    it('generates case study fields', () => {
      const fields = generatePageFields('case_study');

      expect(fields.client_name).toBeDefined();
      expect(fields.industry).toBeDefined();
      expect(['Tech', 'Finance', 'Healthcare', 'Retail']).toContain(fields.industry);
      expect(fields.challenge).toContain('<p>');
      expect(fields.solution).toContain('<p>');
      expect(fields.results).toContain('<ul>');
    });

    it('generates standard page fields', () => {
      const fields = generatePageFields('standard_page');

      expect(fields.title).toBeDefined();
      expect(fields.body).toContain('<p>');
      expect(fields.sidebar_content).toContain('<p>');
    });

    it('returns empty object for unknown page type', () => {
      const fields = generatePageFields('unknown');
      expect(fields).toEqual({});
    });
  });

  describe('generateRichBlogContent', () => {
    it('generates HTML content', () => {
      const content = generateRichBlogContent();

      expect(content).toContain('<p>');
      expect(content).toContain('</p>');
    });

    it('includes headings', () => {
      const content = generateRichBlogContent();

      expect(content).toContain('<h2>');
      expect(content).toContain('</h2>');
    });

    it('includes bullet list', () => {
      const content = generateRichBlogContent();

      expect(content).toContain('<ul>');
      expect(content).toContain('<li>');
      expect(content).toContain('</ul>');
    });

    it('includes blockquote', () => {
      const content = generateRichBlogContent();

      expect(content).toContain('<blockquote>');
      expect(content).toContain('</blockquote>');
    });

    it('includes code block', () => {
      const content = generateRichBlogContent();

      expect(content).toContain('<pre>');
      expect(content).toContain('<code>');
    });

    it('includes conclusion section', () => {
      const content = generateRichBlogContent();

      expect(content).toContain('Conclusion');
    });
  });

  describe('generatePostData', () => {
    const mockAuthors: Author[] = [
      { slug: 'john-doe', first_name: 'John', last_name: 'Doe' },
      { slug: 'jane-smith', first_name: 'Jane', last_name: 'Smith' },
    ];

    const mockCategories: Category[] = [
      { slug: 'technology', name: 'Technology' },
      { slug: 'business', name: 'Business' },
    ];

    const mockTags: Tag[] = [
      { slug: 'featured', name: 'Featured' },
      { slug: 'popular', name: 'Popular' },
    ];

    it('generates valid post data', () => {
      const post = generatePostData(mockAuthors, mockCategories, mockTags);

      expect(post.slug).toBeDefined();
      expect(post.title).toBeDefined();
      expect(post.status).toMatch(/draft|published/);
      expect(post.body).toBeDefined();
      expect(post.summary).toBeDefined();
    });

    it('assigns author from provided list', () => {
      const post = generatePostData(mockAuthors, mockCategories, mockTags);

      expect(mockAuthors.map(a => a.slug)).toContain(post.author);
    });

    it('assigns categories from provided list', () => {
      const post = generatePostData(mockAuthors, mockCategories, mockTags);

      expect(post.categories).toBeInstanceOf(Array);
      expect(post.categories.length).toBeGreaterThanOrEqual(1);
      post.categories.forEach(cat => {
        expect(mockCategories.map(c => c.slug)).toContain(cat);
      });
    });

    it('assigns tags from provided list', () => {
      const post = generatePostData(mockAuthors, mockCategories, mockTags);

      expect(post.tags).toBeInstanceOf(Array);
      expect(post.tags.length).toBeGreaterThanOrEqual(2);
      post.tags.forEach(tag => {
        expect(mockTags.map(t => t.slug)).toContain(tag);
      });
    });

    it('generates SEO fields', () => {
      const post = generatePostData(mockAuthors, mockCategories, mockTags);

      expect(post.seo_title).toBeDefined();
      expect(post.meta_description).toBeDefined();
    });
  });

  describe('generateCollectionItemData', () => {
    it('generates team member data', () => {
      const item = generateCollectionItemData('team_members');

      expect(item.name).toBeDefined();
      expect(item.role).toBeDefined();
      expect(item.department).toBeDefined();
      expect(['Engineering', 'Product', 'Design', 'Marketing', 'Sales']).toContain(item.department);
      expect(item.bio).toBeDefined();
      expect(item.email).toContain('@');
    });

    it('generates office data', () => {
      const item = generateCollectionItemData('offices');

      expect(item.city).toBeDefined();
      expect(item.country).toBeDefined();
      expect(item.address).toBeDefined();
      expect(item.phone).toBeDefined();
      expect(typeof item.is_headquarters).toBe('boolean');
    });

    it('generates testimonial data', () => {
      const item = generateCollectionItemData('testimonials');

      expect(item.quote).toBeDefined();
      expect(item.author_name).toBeDefined();
      expect(item.author_company).toBeDefined();
      expect(item.rating).toBeGreaterThanOrEqual(4);
      expect(item.rating).toBeLessThanOrEqual(5);
    });

    it('generates FAQ data', () => {
      const item = generateCollectionItemData('faq');

      expect(item.question).toBeDefined();
      expect(item.question).toContain('?');
      expect(item.answer).toBeDefined();
      expect(['General', 'Pricing', 'Technical', 'Support']).toContain(item.category);
    });

    it('generates default data for unknown collection', () => {
      const item = generateCollectionItemData('unknown_collection');

      expect(item.title).toBeDefined();
      expect(item.description).toBeDefined();
      expect(item.value).toBeDefined();
    });
  });

  describe('pageTypeDefinitions', () => {
    it('defines landing page type', () => {
      const landingPage = pageTypeDefinitions.find(pt => pt.key === 'landing_page');

      expect(landingPage).toBeDefined();
      expect(landingPage!.name).toBe('Landing Page');
      expect(landingPage!.fields).toBeInstanceOf(Array);
      expect(landingPage!.fields.length).toBeGreaterThan(0);
    });

    it('defines case study type', () => {
      const caseStudy = pageTypeDefinitions.find(pt => pt.key === 'case_study');

      expect(caseStudy).toBeDefined();
      expect(caseStudy!.name).toBe('Case Study');
      expect(caseStudy!.fields.some(f => f.type === 'reference')).toBe(true);
    });

    it('defines standard page type', () => {
      const standardPage = pageTypeDefinitions.find(pt => pt.key === 'standard_page');

      expect(standardPage).toBeDefined();
      expect(standardPage!.name).toBe('Standard Page');
    });

    it('all page types have required fields marked', () => {
      pageTypeDefinitions.forEach(pt => {
        const hasRequiredField = pt.fields.some(f => f.required === true);
        expect(hasRequiredField).toBe(true);
      });
    });
  });

  describe('collectionDefinitions', () => {
    it('defines team members collection', () => {
      const teamMembers = collectionDefinitions.find(c => c.key === 'team_members');

      expect(teamMembers).toBeDefined();
      expect(teamMembers!.name).toBe('Team Members');
      expect(teamMembers!.fields).toBeInstanceOf(Array);
    });

    it('defines offices collection', () => {
      const offices = collectionDefinitions.find(c => c.key === 'offices');

      expect(offices).toBeDefined();
      expect(offices!.name).toBe('Offices');
    });

    it('defines testimonials collection', () => {
      const testimonials = collectionDefinitions.find(c => c.key === 'testimonials');

      expect(testimonials).toBeDefined();
      expect(testimonials!.name).toBe('Testimonials');
    });

    it('defines FAQ collection', () => {
      const faq = collectionDefinitions.find(c => c.key === 'faq');

      expect(faq).toBeDefined();
      expect(faq!.name).toBe('FAQ');
    });

    it('all collections have at least one required field', () => {
      collectionDefinitions.forEach(col => {
        const hasRequiredField = col.fields.some(f => f.required === true);
        expect(hasRequiredField).toBe(true);
      });
    });
  });
});
