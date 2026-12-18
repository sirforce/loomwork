import { PrismaClient, ContentStatus, TokenType, UserRole, WebhookEvent } from '@prisma/client';
import * as crypto from 'crypto';

const prisma = new PrismaClient();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

async function main() {
  console.log('Seeding content database...\n');

  // ==========================================================================
  // Create Organization
  // ==========================================================================
  console.log('Creating organization...');
  const org = await prisma.organization.upsert({
    where: { slug: 'demo-org' },
    update: {},
    create: {
      name: 'Demo Organization',
      slug: 'demo-org',
      settings: {
        locales: ['en', 'es', 'fr'],
        defaultLocale: 'en',
      },
    },
  });
  console.log(`  Created organization: ${org.name} (${org.id})`);

  // ==========================================================================
  // Create User
  // ==========================================================================
  console.log('Creating user...');
  const user = await prisma.user.upsert({
    where: { email: 'admin@demo.com' },
    update: {},
    create: {
      email: 'admin@demo.com',
      password: hashToken('password123'), // Placeholder - use bcrypt in production
      name: 'Admin User',
      firstName: 'Admin',
      lastName: 'User',
      role: UserRole.OWNER,
      organizationId: org.id,
    },
  });
  console.log(`  Created user: ${user.email}`);

  // ==========================================================================
  // Create API Tokens
  // ==========================================================================
  console.log('Creating API tokens...');

  // Tokens must be in format: cms_read_ or cms_write_ + 32 hex chars.
  // Generated per seed run so a reachable instance never reuses a well-known key.
  const demoReadToken = 'cms_read_' + crypto.randomBytes(16).toString('hex');
  const demoWriteToken = 'cms_write_' + crypto.randomBytes(16).toString('hex');

  await prisma.apiToken.upsert({
    where: { token: hashToken(demoReadToken) },
    update: {},
    create: {
      name: 'Demo Read Token',
      token: hashToken(demoReadToken),
      tokenPrefix: demoReadToken.substring(0, 12),
      type: TokenType.READ,
      organizationId: org.id,
    },
  });

  await prisma.apiToken.upsert({
    where: { token: hashToken(demoWriteToken) },
    update: {},
    create: {
      name: 'Demo Write Token',
      token: hashToken(demoWriteToken),
      tokenPrefix: demoWriteToken.substring(0, 12),
      type: TokenType.WRITE,
      organizationId: org.id,
    },
  });
  console.log('  Created read and write tokens');
  console.log(`  Read token: ${demoReadToken}`);
  console.log(`  Write token: ${demoWriteToken}`);

  // ==========================================================================
  // Create Page Types
  // ==========================================================================
  console.log('Creating page types...');
  // Field keys and types must match the API's page type schema validation
  const LANDING_PAGE_SCHEMA = {
    fields: [
      { name: 'Headline', key: 'headline', type: 'short_text', required: true },
      { name: 'Subheadline', key: 'subheadline', type: 'short_text', required: false },
      { name: 'Hero image', key: 'hero_image', type: 'media', required: false },
      { name: 'CTA text', key: 'cta_text', type: 'short_text', required: false },
      { name: 'CTA URL', key: 'cta_url', type: 'short_text', required: false },
      {
        name: 'Features',
        key: 'features',
        type: 'repeater',
        fields: [
          { name: 'Title', key: 'title', type: 'short_text' },
          { name: 'Description', key: 'description', type: 'long_text' },
          { name: 'Icon', key: 'icon', type: 'short_text' },
        ],
      },
    ],
  };
  const landingPageType = await prisma.pageType.upsert({
    where: {
      slug_organizationId: {
        slug: 'landing-page',
        organizationId: org.id,
      },
    },
    update: {
      schema: LANDING_PAGE_SCHEMA,
    },
    create: {
      name: 'Landing Page',
      slug: 'landing-page',
      schema: LANDING_PAGE_SCHEMA,
      organizationId: org.id,
    },
  });
  console.log(`  Created page type: ${landingPageType.name}`);

  // ==========================================================================
  // Create Pages
  // ==========================================================================
  console.log('Creating pages...');
  const homePage = await prisma.page.upsert({
    where: {
      slug_organizationId: {
        slug: 'home',
        organizationId: org.id,
      },
    },
    update: {},
    create: {
      slug: 'home',
      pageTypeId: landingPageType.id,
      status: ContentStatus.PUBLISHED,
      publishedAt: new Date(),
      organizationId: org.id,
    },
  });

  await prisma.pageVersion.upsert({
    where: {
      pageId_locale_versionNumber: {
        pageId: homePage.id,
        locale: 'en',
        versionNumber: 1,
      },
    },
    update: {},
    create: {
      pageId: homePage.id,
      locale: 'en',
      title: 'Welcome to Our Platform',
      fields: {
        headline: 'Build Amazing Content',
        subheadline: 'The headless CMS that scales with your business',
        cta_text: 'Get Started',
        cta_url: '/signup',
        features: [
          { title: 'Fast', description: 'Lightning fast content delivery', icon: 'zap' },
          { title: 'Flexible', description: 'Any content type, any structure', icon: 'layers' },
          { title: 'Secure', description: 'Enterprise-grade security', icon: 'shield' },
        ],
      },
      isDraft: false,
    },
  });
  console.log(`  Created page: ${homePage.slug}`);

  const aboutPage = await prisma.page.upsert({
    where: {
      slug_organizationId: {
        slug: 'about',
        organizationId: org.id,
      },
    },
    update: {},
    create: {
      slug: 'about',
      pageTypeId: landingPageType.id,
      status: ContentStatus.PUBLISHED,
      publishedAt: new Date(),
      organizationId: org.id,
    },
  });

  await prisma.pageVersion.upsert({
    where: {
      pageId_locale_versionNumber: {
        pageId: aboutPage.id,
        locale: 'en',
        versionNumber: 1,
      },
    },
    update: {},
    create: {
      pageId: aboutPage.id,
      locale: 'en',
      title: 'About Us',
      fields: {
        content: '<p>We are a team of passionate developers building the next generation of content management.</p>',
      },
      isDraft: false,
    },
  });
  console.log(`  Created page: ${aboutPage.slug}`);

  // ==========================================================================
  // Create Collection
  // ==========================================================================
  console.log('Creating collections...');
  // Field keys and types must match the API's collection schema validation
  const FAQ_SCHEMA = {
    fields: [
      { name: 'Question', key: 'question', type: 'short_text', required: true },
      { name: 'Answer', key: 'answer', type: 'wysiwyg', required: true },
      { name: 'Order', key: 'order', type: 'number', required: false },
    ],
  };
  const faqCollection = await prisma.collection.upsert({
    where: {
      key_organizationId: {
        key: 'faq',
        organizationId: org.id,
      },
    },
    update: {
      schema: FAQ_SCHEMA,
    },
    create: {
      name: 'FAQ',
      key: 'faq',
      schema: FAQ_SCHEMA,
      organizationId: org.id,
    },
  });
  console.log(`  Created collection: ${faqCollection.name}`);

  // Create FAQ items
  const faqItems = [
    { question: 'What is a headless CMS?', answer: '<p>A headless CMS is a content management system that provides content via APIs without a built-in frontend.</p>', order: 1 },
    { question: 'How do I get started?', answer: '<p>Sign up for an account, create your content types, and start adding content!</p>', order: 2 },
    { question: 'Is there a free tier?', answer: '<p>Yes! We offer a generous free tier for small projects and hobby use.</p>', order: 3 },
  ];

  let faqItemNumber = 1;
  for (const faq of faqItems) {
    const item = await prisma.collectionItem.upsert({
      where: {
        organizationId_numericId: {
          organizationId: org.id,
          numericId: faqItemNumber,
        },
      },
      update: {},
      create: {
        collectionId: faqCollection.id,
        numericId: faqItemNumber,
        status: ContentStatus.PUBLISHED,
        publishedAt: new Date(),
        organizationId: org.id,
      },
    });
    faqItemNumber++;

    await prisma.collectionItemVersion.upsert({
      where: {
        collectionItemId_locale_versionNumber: {
          collectionItemId: item.id,
          locale: 'en',
          versionNumber: 1,
        },
      },
      update: {},
      create: {
        collectionItemId: item.id,
        versionNumber: 1,
        locale: 'en',
        fields: faq,
        isDraft: false,
      },
    });
  }
  console.log(`  Created ${faqItems.length} FAQ items`);

  // ==========================================================================
  // Create Authors
  // ==========================================================================
  console.log('Creating authors...');
  const author1 = await prisma.author.upsert({
    where: {
      slug_organizationId: {
        slug: 'jane-doe',
        organizationId: org.id,
      },
    },
    update: {},
    create: {
      slug: 'jane-doe',
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@demo.com',
      bio: 'Senior technical writer with 10 years of experience.',
      title: 'Senior Technical Writer',
      twitter: 'janedoe',
      organizationId: org.id,
    },
  });

  const author2 = await prisma.author.upsert({
    where: {
      slug_organizationId: {
        slug: 'john-smith',
        organizationId: org.id,
      },
    },
    update: {},
    create: {
      slug: 'john-smith',
      firstName: 'John',
      lastName: 'Smith',
      email: 'john@demo.com',
      bio: 'Full-stack developer and content creator.',
      title: 'Developer Advocate',
      linkedin: 'johnsmith',
      organizationId: org.id,
    },
  });
  console.log(`  Created authors: ${author1.firstName} ${author1.lastName}, ${author2.firstName} ${author2.lastName}`);

  // ==========================================================================
  // Create Categories
  // ==========================================================================
  console.log('Creating categories...');
  const categories = await Promise.all([
    prisma.category.upsert({
      where: { slug_organizationId: { slug: 'tutorials', organizationId: org.id } },
      update: {},
      create: { name: 'Tutorials', slug: 'tutorials', organizationId: org.id },
    }),
    prisma.category.upsert({
      where: { slug_organizationId: { slug: 'news', organizationId: org.id } },
      update: {},
      create: { name: 'News', slug: 'news', organizationId: org.id },
    }),
    prisma.category.upsert({
      where: { slug_organizationId: { slug: 'best-practices', organizationId: org.id } },
      update: {},
      create: { name: 'Best Practices', slug: 'best-practices', organizationId: org.id },
    }),
  ]);
  console.log(`  Created ${categories.length} categories`);

  // ==========================================================================
  // Create Tags
  // ==========================================================================
  console.log('Creating tags...');
  const tags = await Promise.all([
    prisma.tag.upsert({
      where: { slug_organizationId: { slug: 'javascript', organizationId: org.id } },
      update: {},
      create: { name: 'JavaScript', slug: 'javascript', organizationId: org.id },
    }),
    prisma.tag.upsert({
      where: { slug_organizationId: { slug: 'typescript', organizationId: org.id } },
      update: {},
      create: { name: 'TypeScript', slug: 'typescript', organizationId: org.id },
    }),
    prisma.tag.upsert({
      where: { slug_organizationId: { slug: 'api', organizationId: org.id } },
      update: {},
      create: { name: 'API', slug: 'api', organizationId: org.id },
    }),
    prisma.tag.upsert({
      where: { slug_organizationId: { slug: 'cms', organizationId: org.id } },
      update: {},
      create: { name: 'CMS', slug: 'cms', organizationId: org.id },
    }),
  ]);
  console.log(`  Created ${tags.length} tags`);

  // ==========================================================================
  // Create Blog Posts
  // ==========================================================================
  console.log('Creating blog posts...');
  const post1 = await prisma.post.upsert({
    where: {
      slug_organizationId: {
        slug: 'getting-started-with-headless-cms',
        organizationId: org.id,
      },
    },
    update: {},
    create: {
      slug: 'getting-started-with-headless-cms',
      status: ContentStatus.PUBLISHED,
      publishedAt: new Date('2024-01-15'),
      authorId: author1.id,
      organizationId: org.id,
    },
  });

  await prisma.postVersion.upsert({
    where: {
      postId_locale_versionNumber: {
        postId: post1.id,
        locale: 'en',
        versionNumber: 1,
      },
    },
    update: {},
    create: {
      postId: post1.id,
      locale: 'en',
      title: 'Getting Started with Headless CMS',
      body: `<h2>Introduction</h2>
<p>Headless CMS is revolutionizing how we build content-driven applications. In this guide, we'll explore the basics of headless architecture and how to get started.</p>
<h2>What is Headless CMS?</h2>
<p>A headless CMS separates the content management backend from the presentation layer, delivering content via APIs.</p>
<h2>Benefits</h2>
<ul>
<li>Flexibility in frontend technology choices</li>
<li>Better performance through CDN delivery</li>
<li>Omnichannel content distribution</li>
</ul>`,
      summary: 'Learn the basics of headless CMS architecture and how to get started with your first project.',
      seoTitle: 'Getting Started with Headless CMS - Complete Guide',
      seoDescription: 'A comprehensive guide to understanding and implementing headless CMS architecture for your projects.',
      isDraft: false,
    },
  });

  // Add categories and tags to post
  await prisma.postCategory.upsert({
    where: { postId_categoryId: { postId: post1.id, categoryId: categories[0]!.id } },
    update: {},
    create: { postId: post1.id, categoryId: categories[0]!.id },
  });
  await prisma.postTag.createMany({
    data: [
      { postId: post1.id, tagId: tags[2]!.id }, // API
      { postId: post1.id, tagId: tags[3]!.id }, // CMS
    ],
    skipDuplicates: true,
  });

  const post2 = await prisma.post.upsert({
    where: {
      slug_organizationId: {
        slug: 'typescript-best-practices',
        organizationId: org.id,
      },
    },
    update: {},
    create: {
      slug: 'typescript-best-practices',
      status: ContentStatus.PUBLISHED,
      publishedAt: new Date('2024-01-20'),
      authorId: author2.id,
      organizationId: org.id,
    },
  });

  await prisma.postVersion.upsert({
    where: {
      postId_locale_versionNumber: {
        postId: post2.id,
        locale: 'en',
        versionNumber: 1,
      },
    },
    update: {},
    create: {
      postId: post2.id,
      locale: 'en',
      title: 'TypeScript Best Practices for API Development',
      body: `<h2>Why TypeScript?</h2>
<p>TypeScript adds static typing to JavaScript, catching errors at compile time and improving code quality.</p>
<h2>Best Practices</h2>
<h3>1. Use Strict Mode</h3>
<p>Always enable strict mode in your tsconfig.json for maximum type safety.</p>
<h3>2. Prefer Interfaces for Object Types</h3>
<p>Interfaces are more flexible and can be extended or merged.</p>
<h3>3. Use Zod for Runtime Validation</h3>
<p>Zod provides runtime validation that matches your TypeScript types.</p>`,
      summary: 'Essential TypeScript practices for building robust APIs.',
      seoTitle: 'TypeScript Best Practices for API Development',
      seoDescription: 'Learn essential TypeScript best practices for building type-safe and maintainable APIs.',
      isDraft: false,
    },
  });

  await prisma.postCategory.upsert({
    where: { postId_categoryId: { postId: post2.id, categoryId: categories[2]!.id } },
    update: {},
    create: { postId: post2.id, categoryId: categories[2]!.id },
  });
  await prisma.postTag.createMany({
    data: [
      { postId: post2.id, tagId: tags[0]!.id }, // JavaScript
      { postId: post2.id, tagId: tags[1]!.id }, // TypeScript
      { postId: post2.id, tagId: tags[2]!.id }, // API
    ],
    skipDuplicates: true,
  });

  console.log(`  Created 2 blog posts`);

  // ==========================================================================
  // Create Webhook
  // ==========================================================================
  console.log('Creating webhook...');
  await prisma.webhook.upsert({
    where: { id: 'demo-webhook' },
    update: {},
    create: {
      id: 'demo-webhook',
      name: 'Demo Webhook',
      url: 'https://httpbin.org/post',
      events: [WebhookEvent.POST_PUBLISHED, WebhookEvent.PAGE_PUBLISHED],
      isActive: true,
      organizationId: org.id,
    },
  });
  console.log('  Created demo webhook');

  console.log('\n========================================');
  console.log('Seeding complete!');
  console.log('========================================');
  console.log('\nTest credentials:');
  console.log(`  Read API Token: ${demoReadToken}`);
  console.log(`  Write API Token: ${demoWriteToken}`);
  console.log('\nContent created:');
  console.log('  - 1 Organization');
  console.log('  - 1 User');
  console.log('  - 2 API Tokens');
  console.log('  - 1 Page Type');
  console.log('  - 2 Pages');
  console.log('  - 1 Collection with 3 items');
  console.log('  - 2 Authors');
  console.log('  - 3 Categories');
  console.log('  - 4 Tags');
  console.log('  - 2 Blog Posts');
  console.log('  - 1 Webhook');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
