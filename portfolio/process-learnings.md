# How Loomwork is verified, and what that says about the framework

Written 17 December 2026, during the review build of the eight-site showcase (www plus seven demos on five
frameworks). This is input for the portfolio brief's "How it was built" section: every number below was
measured that day, on the local showcase, before any public deployment.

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

## Measured results from the day

- **End-to-end:** the first full runs found 16 defects that reproduced in every run, plus 3 smaller ones. After
  the fixes, the next run had 16 failing checks out of 8,828, in three causes, all fixed the same day.
- **Responsive audit:** 8 sites × 31 device setups × up to 15 pages each. Before the responsive pass, every site
  had thousands of issues, for example about 12,000 on the coffee demo and about 16,700 on the travel demo, mostly
  small tap targets. After it, there were none on every site.
  - The final check covered 12 devices per site.
  - The menu passed on all 96 site-and-device runs.
  - The audit held at zero with each demo's theme applied.
- **Lighthouse baseline** (home pages, local and uncached, so performance is indicative):
  - SEO 100 on every site.
  - Accessibility 96–100.
  - No layout shift on every site except www's desktop.
  - The one real performance problem: www's mobile hero, at 71. Fixed by loading the main image first and
    reserving image space.
  - Published scores will come only from the deployed sites.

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
