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


## Eleven features in one run, each behind the same gates (19 December 2026)

After launch, a single handoff document listed thirteen items of work in order and one set of gates for all of
them. Eleven were built, tested, merged and deployed in one stretch: identities for workflow and review,
variables in form pipelines, process hooks, form review steps, two-factor sign-in, generated share cards, review
notes on drafts, variables in SEO text, members-only content, an importer for blog export files, versioned
documentation, and protection against two people overwriting each other. The twelfth (interface dictionaries)
was put on hold by Brent to ship the rest.

### The gates, and why each one earned its place

Every item went through the same list before its one commit:

1. **The spec is written first**, with every judgment call marked "Decision (agent)" so that a person can find
   and overrule it later.
2. **API first.** Everything the feature does must be doable with an API key alone, and a test drives it that
   way. The Admin UI is a client of the same routes. This rule came from Brent mid-run and caused earlier items
   to be reopened where a capability existed only in the UI.
3. **A table-driven authorization matrix** on one shared fixture: every role, another tenant, another
   environment, no key, a read key, against every new route.
4. **A fresh-install proof**: a script that starts the whole product from nothing in Docker and exercises the
   feature through its public surface. Thirteen proofs now run in order on every item (584 checks).
5. **An independent review by a separate agent that did not write the code**, before the commit. It is given the
   code and the spec, not the author's conclusions.
6. The full suite, zero type errors, no new lint warnings, docs, changelog.

### What the independent reviews caught

This was the gate that mattered most. Every review found something the author's own tests had passed:

| Item | High-severity findings, all fixed before commit |
|---|---|
| Form pipelines | Step credentials readable by people below Admin through the reply to their own save |
| Members-only content | A save of access alone published a waiting draft; search matched text of hidden items |
| Blog importer | A file with a flood of attributes used 2.2 GB of memory; a caption pattern that went quadratic; redirects that could take over live pages; a 100 MB body read before the key was checked |
| Versioned docs | Editors were shut out of the screen by the Admin's own proxy; every page view loaded each page's whole history |
| Editing together | A stale Unpublish took the page off the site and *then* answered "refused, nothing changed" |

The pattern in that table: **the author tests what the feature should do; a reader who did not write it asks what
else it does.** The last row is the clearest case. The compare-and-write was atomic and well tested. The row
update that ran three lines earlier was not part of anyone's mental picture of "the save".

Lessons that held across all eleven:

- **Give the reviewer the code, not your reasoning.** A reviewer handed a hypothesis returns it confirmed.
- **Ask for scenarios, not opinions.** Each finding had to come with inputs and the wrong result. Findings
  without one were usually wrong.
- **Fix, then write the test that would have caught it.** Otherwise the review is a one-time event.

### A test that sweeps instead of samples

Members-only content has one failure mode that matters: a restricted item's title, text or address showing up
somewhere it should not. Instead of testing the routes someone thought of, one test asks the application for
**every route a read key may call** and fails when a new one is not in its table. Each is then requested as
four kinds of reader, and the responses are searched for a marker string that exists only in restricted items.

When versioned docs were added two items later, the sweep failed on its own: a public page under a members-only
parent was in the sitemap. Nobody had to remember to check.

### Proofs on a real install find different bugs

Unit and database tests ran against one process and an in-memory or test database. The fresh-install proofs ran
the built images. They found, among others: a respondent's resume token in the request log; a session that kept
working for five minutes after it was ended; a 12 MB upload silently cut at 10 MB on its way through the Admin.
None of these is visible to a test that calls a function.

### Things that went wrong on my side

- **A scripted edit corrupted a file.** A search for the end of a block found an earlier match, and the script
  wrote a duplicate of part of the file. It was repaired from the structure of the damage. Since then: every
  scripted search for an end marker starts from the start marker, and the compiler runs after every script.
- **A flaky gate was blamed on the new code.** A database test file began failing at random. I bisected my own
  changes before checking whether it failed without them. It did: the test helper that hands out ports collided
  with ports still held by the previous run. **Run the same test on the last commit before bisecting.**
- **Docker ran out of disk** mid-run from hundreds of rebuilt images. The databases would not start, and the
  first symptom was a proof script failing to parse a log.
- **My own proof and browser scripts were wrong more often than the product** in the last item: field names in
  an audit response, a header the Admin requires, an assertion Playwright does not support on a group. Each
  cost a ten-minute rerun. A proof script deserves a dry read against the code it calls before its first run.

### Bugs a person found in two minutes

The day ended with Brent opening a page in the production Admin and reporting two things: a "related guides"
field that showed one nameless entry and offered nothing to pick, and a "View Live" button that opened a broken
address. Both were real, both predated this run, and 2,700 Admin tests had passed over them, because the picker
had been written and tested against a shape of schema that no real content used. Fixing them uncovered a third:
page types created through the API lost their fields' names, so inputs had no labels.

**Tests written from the code's own idea of its data do not notice when the data is different.** The fix
included tests built from a real sample schema.

### Numbers from the run

- 11 items, 11 specifications, each with one commit; 11 database migrations across two databases, all additive.
- 8,648 tests run and passing on 19 December across 15 suites (API unit 1,954 and database 1,234, Admin 2,772,
  four starter kits 2,011, website 191, packages 419, scripts 67), 15 browser tests, and 584 checks across 13
  fresh-install proofs.
- Independent reviews: one per item. The last four alone (members-only content, the importer, versioned docs,
  editing together) found 9 high-severity and 28 medium-severity issues, all fixed before their commits.
- Security issues found in code that already existed, fixed along the way: 5.
- Production: 11 services redeployed (worker first, for the migrations), all healthy.

## One feature, three nets (19 December 2026, night)

Copy and sync between environments (spec 078) was planned in an interview and then built in one unattended run
while Brent was away, with the same gates as the eleven before it. It is the clearest case so far of why there
is more than one kind of check: three different nets each caught something the other two could not have.

### The interview came first

The request was two sentences. Before any code there was an analysis of what already existed (export, import,
backup, restore), a list of what was missing, and two rounds of questions. Eight decisions came out of it, all
Brent's: nothing only in the target is removed unless ticked; into Production content arrives as drafts unless
chosen otherwise; stock never moves; Admins sync and Editors copy one item as a draft; things changed on both
sides need a choice each; banners and the theme are separate things; one refresh at the end; drafts, history,
notes and schedules travel. The plan was committed on its own, and built only when Brent said to.

While building alone, fourteen further judgment calls were made and written into the spec as "decisions made
while building (agent)", each with its reason, so that every one can be found and overruled.

### What each net caught

| Net | What it is | What it caught |
|---|---|---|
| Database tests, written first | 36 tests that drive the feature through the API with two keys | That review notes need an identity of their own (environments share one database, so an id cannot be reused); that pairing by content never reached the import; that a caller with only the target's key could hand it anything. All three led to design changes, not patches |
| The fresh-install proof | A script against the whole product started from nothing in Docker: Development to Staging to Production and back, with stock and a paid order | That on a fresh install the API did not know which environments belong to one tenant, so the feature did not work at all with keys alone. And that a draft which had been published was carried along as "the draft": synced back down, old text sat on top of new. Neither can show up in a test that builds its own tidy fixture |
| The independent review | A separate agent given the code and the plan, not the author's conclusions | That the import still matched by name where the comparison had not: a new page could have landed on a live page with the same address, unpublished it and replaced its history. That schedules could fail a run or publish on arrival. That "arrives as a draft" still renamed and re-authored things at once. Three high and eight medium findings; all but one fixed before the last commit, each with a test (the remaining one is a product question for Brent) |
| The browser test | One person clicking through the real screen | That something brand new arriving as a draft read "Different" instead of "Waiting as a draft" |

The proof and the review found one of the same defects independently, within the same hour, from opposite
directions: the proof because a real sequence of syncs produced wrong text, the review because it read the
export code. That overlap is the best evidence either of them works.

### What it says

- **The author's tests prove the design the author had in mind.** The review found the gap between two parts
  that each passed their own tests: the comparison decided one thing and the import did another.
- **A proof on a fresh install finds what fixtures hide.** The fixture set the tenant on every environment
  by hand; a real installation had never been told.
- **"Found and fixed before anyone used it" is the point of the gates,** and it is only true because the
  feature was not deployed first. It is still not deployed: that is Brent's call.
