# How Loomwork is verified, and what that says about the framework

Written 17 December 2026, during the review and launch of the eight-site showcase (www plus seven demos on five
frameworks). This is input for the portfolio brief's "How it was built" section. Every number below was
measured that day: on the local showcase, through the remote preview, and on the live sites.

## The loop

1. **Build locally first, in the same shape as production.** `pnpm showcase:local` runs the whole product in
   Docker: API, worker, Admin UI, two databases, storage, and eight sites, each provisioned as its own tenant from
   a sample package. Nothing goes to the cloud until this works and has been reviewed.
2. **Check it from the outside, the way a visitor would.** Three independent tools, all repeatable with one
   command:
   - `pnpm test:showcase-e2e`: Playwright walks every site, link, form, shop flow, feed and the Admin UI.
     About 8,800 recorded checks per run.
   - `pnpm test:responsive`: every site on 2024–2026 phones and tablets in both orientations, plus desktop
     widths and dark mode, checking overflow, overlap, tap targets, text size, menus and the demo markings.
   - `pnpm showcase:lighthouse`: performance, accessibility, best practices and SEO for every site, mobile and
     desktop.
3. **Run it twice and compare.** A defect seen in both runs is real; one seen once is a flake to investigate,
   not to retry away.
4. **Fix at the cause, with a test that would have caught it, then run the outside checks again.** A unit test
   proves the logic; only the outside run proves the product.
5. **Preview remotely before deploying.** `showcase:local --public` serves the same build through tunnels, so the
   review happens on real devices over the internet with no cloud setup.

## What the loop caught that unit tests could not

Every item here had passing unit tests at the time.

- **Configuration that only fails in a container.** The Next.js and Astro image optimisers could not reach
  media on the host, so product photos returned 400 and 500 errors. Fix: serve media directly in the local
  showcase, and keep optimisation in production.
- **Sample content as a test fixture.** Crawling the demos found content bugs:
  - a redirect that answered "Gone" for a demo's own shop;
  - a link to a post scheduled for 2027;
  - a missing price-list PDF;
  - a feed link to a page that didn't exist.

  The sample-package tests now refuse all four kinds.
- **A real rate-limit bug.** Form entries recorded the site's server as the visitor's browser. Following that up
  showed that three starters forwarded neither the visitor's address nor their browser, so every visitor shared
  one limit of five submissions per ten minutes.
- **Security by URL, not just by menu.** The read-only demo visitor couldn't see "API keys" in the sidebar but
  could open it by typing the address. Pages and data routes now refuse it.
- **Stylesheet order.** A responsive rule added later in each stylesheet silently overrode the earlier
  "hide when printing" rule for the SAMPLE SITE badge, on all seven demos at once.
- **Timing in a real browser.** A fix for Volta's spin slider passed its unit tests but failed in the browser:
  focusing the slider smooth-scrolls the page, and that scroll kept moving the frames. Only a real keyboard in a
  real browser showed it.
- **Tests going stale after a product fix.** Choosing a default workspace at sign-in (a fix) broke an end-to-end
  test that expected "Select Workspace". The loop tells a product regression and an outdated test apart, because
  each failure comes with evidence: the URL, the observed value and a screenshot.

## What only remote preview and production caught

Running the same end-to-end suite through public HTTPS tunnels, and then deploying to Railway, found bugs that
no localhost run could, because they only appear behind a TLS-terminating proxy or in production images:

- **Admin sign-in looped back to the login page over HTTPS.** Over HTTPS the session cookie gets a `__Secure-`
  prefix, and the middleware only looked for the plain name. Every HTTPS deployment would have been affected.
- **Forms could leak what a visitor typed into the URL.** A form submitted before its script loaded did a GET,
  putting the name, email and message in the address bar and server logs. Every form now posts, with a
  no-JavaScript fallback that validates on the server.
- **Astro refused form posts behind a proxy**, because it compared the browser's `https` origin with the `http`
  request it saw behind the proxy.
- **Proxies dropped form submissions now and then.** Node closes idle connections after 5 seconds; a proxy that
  reused one just as it closed got an incomplete response. Proxies retry GETs but not POSTs, so only
  submissions failed, and only under load. The fix is a longer keep-alive.
- **On the first Railway deploy:** the worker's release image predated the shared forms package
  (`ERR_MODULE_NOT_FOUND`), Railway's builder rejected the Dockerfiles' build-cache mounts, and the Next.js
  image couldn't write its page cache.

## Measured results from the day

- **End-to-end:** the first full runs found 16 defects that reproduced in every run, plus 3 smaller ones. The
  final pair over the remote preview passed with **9,720 and 9,714 checks and no failures**, and a comparison
  of the two runs found no flaky checks.
- **Responsive audit:** 8 sites × 31 device setups × up to 15 pages each. Before the responsive pass, every
  site had thousands of issues, for example about 12,000 on the coffee demo and about 16,700 on the travel
  demo, mostly small tap targets. After it, there were none on every site, and it stayed at zero with each
  demo's theme, the banners and the share bars applied.
- **Lighthouse on the live sites** (Railway, 17 December 2026, all eight sites):
  - accessibility, best practices and SEO are 100 on every site, mobile and desktop;
  - desktop performance is 100 on seven sites and 99 on the restaurant demo;
  - mobile performance: agency 100, coffee 99, travel 99, dj 96, launch 94, saas 93, restaurant 92, www 87.

## How it was organised

- **Parallel work in isolated branches.** Responsive design, site themes, the defect fixes, blog navigation and
  visual polish each ran as a separate agent in its own git worktree. Each was merged only after its own
  suites passed and the outside checks agreed.
- **Shared code is enforced, not hoped for.** The Next.js, Astro and website cores are byte-identical, as are the
  Nuxt and SvelteKit cores. Identity tests fail if a copy drifts, so a fix lands everywhere at once. The ASP.NET
  Core port of the theme engine was checked byte-for-byte against the TypeScript version, over every sample theme
  and 400 random ones.
- **Everything the review needs is one command.** That covers the showcase, the checks, the device audit,
  Lighthouse and remote preview. The same commands will run against the deployed sites, so local and production
  results can be compared directly.

## What this says about the framework

- **One content model, five frameworks, the same behaviour.** The demos run on Next.js, Astro, Nuxt, SvelteKit
  and ASP.NET Core against one API. Because they share cores and the same outside checks, an implementor can pick
  a framework for their team, not for the features.
- **Range comes from content, not forks.** The seven demos look nothing alike. They range from a magazine
  masthead with square buttons to a neon nightlife site to a parallax product launch. Yet every look comes from a
  `site.theme` setting an editor can change in the Admin UI, checked for WCAG AA contrast both when it is saved
  and when it is rendered. The variety shows what the framework can do; it isn't hand-built per site.
- **Sample content doubles as a test suite.** The packages that seed the demos also seed the tests and the
  starters' fixtures. A content problem is caught the same way a code problem is.
- **Quality is measurable and repeatable by implementors.** The same checks ship with the starters and the repo.
  An implementor can hold their own site to the bar the demos meet, on their own devices, before they deploy.
- **The product is used to build itself.** www.loomwork.link runs on Loomwork. Its own Lighthouse and
  accessibility findings were fixed in the shared code, which improved every starter at the same time.
