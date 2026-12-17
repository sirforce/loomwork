/**
 * The privacy page and the demo explanation page, as structured content both starters render. The analytics
 * section lists only the providers that are turned on. Framework-neutral.
 */
import { analyticsPrivacy, type AnalyticsConfig } from './analytics';
import { AUTHOR_URL, LOOMWORK_URL, SOURCE_URL } from './demo';
import { CART_PRIVACY, CHECKOUT_PRIVACY } from './commerce';

export const PRIVACY_EMAIL = 'info@loomwork.link';

/** A paragraph: text runs, some of them links. */
export type Run = string | { href: string; text: string };
export interface DocSection {
  heading: string;
  paragraphs: Run[][];
  list?: Run[][];
}
export interface SiteDoc {
  title: string;
  intro: Run[];
  sections: DocSection[];
}

export function privacyDoc(opts: { siteName: string; demo: boolean; analytics: AnalyticsConfig; turnstile: boolean; updated?: string; commerce?: boolean }): SiteDoc {
  const { siteName, demo } = opts;
  const { providers, cookies } = analyticsPrivacy(opts.analytics);
  const mail: Run = { href: `mailto:${PRIVACY_EMAIL}`, text: PRIVACY_EMAIL };
  const collected: Run[][] = [];
  if (providers.length) collected.push(...providers.map((p): Run[] => [`${p.name}: ${p.privacy}`]));
  else collected.push(['Analytics: none. This site currently runs no analytics.']);
  collected.push([
    'Messages you send with a form on this site: your answers (for example your name, email address and message), the page you sent them from and your browser type. They are stored in the Loomwork CMS and emailed to the Loomwork team so we can reply. Your IP address is used for spam and rate-limit checks and is not stored with your message.',
  ]);
  if (opts.turnstile) {
    collected.push([
      'A spam check from Cloudflare Turnstile on forms. Cloudflare looks at signals from your browser to tell people from bots; see ',
      { href: 'https://www.cloudflare.com/turnstile-privacy-policy/', text: 'the Turnstile privacy addendum' },
      '.',
    ]);
  }
  if (opts.commerce) collected.push([CART_PRIVACY], [CHECKOUT_PRIVACY]);
  const notCollected: Run[][] = [
    [cookies ? 'No cookies unless you accept analytics cookies in the cookie banner (a cookie remembers your answer).' : opts.commerce ? 'No cookies.' : 'No cookies and no local storage.'],
    ...(cookies && opts.commerce ? [['No local storage other than the shopping cart.'] as Run[]] : []),
    ['No advertising trackers and no ad networks.'],
    ['Your data is never sold or shared for advertising.'],
  ];
  return {
    title: 'Privacy',
    intro: demo
      ? [
          `${siteName} is a demo site, run by Brent Ferree for the `,
          { href: LOOMWORK_URL, text: 'Loomwork' },
          ' project, an open-source headless CMS. The business it shows is fictitious. This page explains what the site collects about you.',
        ]
      : [`This page explains what ${siteName} collects about you, and why. The site is built with `, { href: LOOMWORK_URL, text: 'Loomwork' }, '.'],
    sections: [
      { heading: 'What we collect', paragraphs: [], list: collected },
      { heading: 'What we don’t collect', paragraphs: [], list: notCollected },
      {
        heading: 'How long we keep it',
        paragraphs: [
          ['Form submissions are kept for up to 12 months and then deleted.'],
          ...(opts.commerce ? [['Orders are kept as long as the law requires for accounting (usually several years).'] as Run[]] : []),
          [providers.length ? 'Analytics data is kept according to each analytics provider’s retention settings.' : 'There is no analytics data to keep.'],
        ],
      },
      {
        heading: 'Your choices and questions',
        paragraphs: [
          ['To see, correct or delete what you sent us, or for any privacy question, email ', mail, '.'],
          ...(cookies ? [['You can change your cookie choice at any time with “Cookie settings” at the bottom of every page.'] as Run[]] : []),
        ],
      },
      {
        heading: 'Who runs this site',
        paragraphs: [
          [
            demo ? 'This demo site is run by ' : 'Loomwork is made by ',
            { href: AUTHOR_URL, text: 'Brent Ferree' },
            ' for the Loomwork project. Loomwork is open source (AGPL-3.0): ',
            { href: SOURCE_URL, text: 'read the source code' },
            '.',
          ],
        ],
      },
    ],
  };
}

/** The page buy, book and sign-up buttons lead to on demo sites. */
export function demoDoc(siteName: string): SiteDoc {
  return {
    title: 'This is a demo site',
    intro: [
      `${siteName} is not a real business. Every product, service, price, person and event on this site is fictitious, shown for demonstration purposes only.`,
    ],
    sections: [
      {
        heading: 'Nothing can be bought, booked or signed up for',
        paragraphs: [
          [
            'On a real site, the button you followed would start an order, a booking or a sign-up. Here it leads to this page instead, so nobody pays for coffee that doesn’t exist.',
          ],
        ],
      },
      {
        heading: 'What this site shows',
        paragraphs: [
          [
            'It demonstrates ',
            { href: LOOMWORK_URL, text: 'Loomwork' },
            ', an open-source headless CMS. Every page, product, post and form here is content managed in Loomwork and rendered by one of its starter sites. ',
            { href: SOURCE_URL, text: 'The source code' },
            ' (AGPL-3.0) includes this starter.',
          ],
          ['Questions about Loomwork? ', { href: '/contact', text: 'Send us a message' }, '. It goes to the Loomwork team, not the fictional business.'],
        ],
      },
    ],
  };
}

/** The note shown above contact forms on demo sites. */
export const DEMO_CONTACT_NOTE = (siteName: string) =>
  `${siteName} is a fictitious business. Messages sent with this form go to the Loomwork team, the people behind the CMS this demo runs on, not to ${siteName}.`;
