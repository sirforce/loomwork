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

## Before the first publish: walking a stranger's first ten minutes

Written on 18 December 2026, the day after launch, before anything was published to a package registry.

Every test passed: more than six thousand of them. The question that mattered was a different one: **what does a
person who has never seen this project hit in their first ten minutes?** Nobody had walked that path. So it was
walked, on purpose, with nothing assumed.

### The rehearsal

1. **Publish to a registry nobody else can see.** A private registry ran on the development machine. The five
   packages were packed exactly as the public registry would receive them and published there. Publishing to the
   real registry is permanent; a rehearsal costs nothing.
2. **Do what the documentation says, in an empty folder.** Scaffold a site with each of the five starter kits.
   Install it with npm, with pnpm and with Yarn. Build it. Start it and ask for a page. Run the tests it came with.
   Thirteen combinations, each from nothing.
3. **Clone the repository fresh and type the first command in the quick start.** Then sign in with what it prints,
   make a key, import a sample site, and point a newly scaffolded site at it.
4. **Use the tools the way a curious person does:** run them with `--help`, with no settings, with a wrong key,
   against a server that is not there.
5. **Look at what actually ships.** Lint the packed files, scan the built images, scan the whole public history
   for secrets, audit each kit installed on its own.

### What it found

None of this was visible to the test suite. All of it was fixed the same day.

| What a new user would have met | Why the project never noticed |
|---|---|
| `npm install` failed in every JavaScript kit | The repository uses pnpm. The test runner's version crashed the npm that ships with the current Node. |
| A new project's own tests failed, a hundred at a time | The kits' tests read sample data that only exists in the repository. They were copied into projects where they could only fail. |
| The first command in the quick start did not start the product | A setting passed as an empty value was rejected instead of being treated as not set. |
| The quick start said "copy the read key". It cannot be copied | A key's value is shown once, when it is made. The author already had keys. |
| The package name belonged to somebody else | The scope had been taken a month earlier by an unrelated project. Found before publishing, not after. |
| TypeScript users on CommonJS got the wrong types | The packages shipped the right files and pointed at the wrong ones. |
| One tool printed nothing for `--help` and waited forever | It was written for a program to start, not a person. |
| One kit was vulnerable only outside the repository | The patched versions were pinned at the repository root, which a new project does not have. |
| Each image carried 1 critical and 37 high advisories | Nearly all were inside a package manager that the running service never uses. Removing it left none critical. |
| The payment setup page listed three events; the server needed five | The list lived in two places. The page was followed faithfully and the setup was incomplete. |
| Typing in the first moment after a page loaded was thrown away | The admin rebuilt every page once, just after it loaded. It also loaded everything twice. |

The last one came from the browser tests, and it came with a second signal: after the fix the same suite ran in
8 seconds instead of 2 minutes 24. **A slow test is a finding.** The slowness had been the product, not the test.

### What I would tell someone doing this

- **Test the thing people get, not the place you built it.** A workspace quietly supplies what a stranger will not
  have: pinned versions, links between packages, dependencies another package happened to install. The only way
  to see the difference is to leave the workspace.
- **Follow your own instructions literally.** Each time you need to know something that is not on the page, that
  is a defect in the page. The author is the worst person to notice, and the cheapest one to send.
- **Rehearse anything you cannot undo.** A private registry turned a permanent act into a repeatable one. It was
  rebuilt three times that afternoon as fixes went in.
- **Let every fix leave a check behind.** The kit audit now also proves npm can install each kit. A test reads the
  one-command configuration and proves the server accepts every setting it passes empty. Another compares the
  setup page's list with the server's. A new project is checked to contain no test that needs the repository.
- **When two places hold the same list, one of them is wrong.** Derive one from the other, or compare them in a
  test. Do not rely on remembering.
- **Scan what you ship, not only what you depend on.** The dependency audit was clean while the images were not.
- **Say what you did not verify.** Each report that day ended with what had not been tested in a browser. Several
  of the defects above were found by going back to exactly those items.

### What went wrong on my side, and what it taught

- A deploy broke one admin page for about twenty minutes. The deployment notes said database changes were applied
  automatically; they were not. **Verify the path, not the description of the path.** It is automatic now, and
  proven by a deploy that showed it happening.
- Building and scanning nine images at once stopped the container engine on the development machine, and took the
  local demo stack with it. The remaining heavy steps ran one at a time.
- A bulk rename touched four images whose embedded descriptions contained the old name. The sample tests caught
  it; the images were restored and re-stamped properly.

### And then it was published

That evening the five npm packages and the .NET package went out. The same matrix was then run a third time, now
against the public registries: all 13 combinations installed, built, served a page and passed their own tests.
The first attempt at that run failed, every one of them, because it started a minute before the registry had
finished distributing the largest file. **Wait for the thing to exist before you test it** is not a deep lesson,
but it is the kind that costs an anxious ten minutes.

### The numbers from that afternoon

- 5 kits, 3 package managers, 13 combinations: install, build, serve a page, pass their own tests.
- 11 defects found on the new-user path and fixed; 0 found by the 6,222 tests that were already passing.
- Images: from 1 critical and 37 high advisories each to 0 critical and 3 high (operating-system fixes not yet
  published).
- Public history scanned for secrets: 101 pattern matches, 0 real.
- Browser suite: 2 minutes 24 seconds to 8 seconds, as a side effect of a fix.

