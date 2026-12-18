# Loomwork launch marketing kit

The launch kit described in `specs/038-open-source-launch-roadmap.md`, section L. All copy
is original and drafted for review; **nothing has been posted, sent or published.**

Ground rules for everything in here:

- Never name another CMS or competing product, in copy, images, alt text or comments.
  Describe categories instead (hosted headless CMS services, traditional CMSs, static-site
  Markdown setups).
- No invented metrics, testimonials, quotes, logos, stars or user counts. Numbers come from
  `portfolio/project-brief.md` or our own measurements, always with the date.
- Be honest about status: pre-1.0; SEO/AEO, starters, deploy guides, the docs site and the
  marketing website are in development until they ship.
- Placeholders look like `[[OWNER: …]]` (or `[[LINK]]` for the public repo/site link).
  Search for `[[` before publishing anything.

## Index

| Path | What | State |
|---|---|---|
| [`positioning.md`](positioning.md) | One-liner, 30 s / 2 min pitch, audiences, differentiators, proof points, objections, category framing | Ready for review; one owner answer (maintainers) |
| [`messaging.md`](messaging.md) | Headlines, feature blurbs (short/medium/long), CTAs, boilerplate, naming and style rules | Ready for review |
| [`launch/blog-launch-post.md`](launch/blog-launch-post.md) | Launch blog post with quick start | Needs owner input (why-we-built-it paragraph, links, author, date) |
| [`launch/deep-dives/01-seo-aeo-content-model.md`](launch/deep-dives/01-seo-aeo-content-model.md) | SEO and AEO in the content model | **Hold until spec 039 ships** |
| [`launch/deep-dives/02-multi-tenant-environments.md`](launch/deep-dives/02-multi-tenant-environments.md) | Multi-tenant environments and isolation | Ready after technical review |
| [`launch/deep-dives/03-one-package-format.md`](launch/deep-dives/03-one-package-format.md) | One package format for backup/export/import | Ready after technical review; needs a screenshot |
| [`launch/deep-dives/04-storage-that-runs-anywhere.md`](launch/deep-dives/04-storage-that-runs-anywhere.md) | Storage that runs anywhere | Ready after technical review |
| [`launch/social/x.md`](launch/social/x.md) | X launch thread + 10 standalone posts + prepared replies | Ready; links needed |
| [`launch/social/linkedin.md`](launch/social/linkedin.md) | 3 LinkedIn posts | Post 3 needs owner input |
| [`launch/social/reddit.md`](launch/social/reddit.md) | r/selfhosted, r/webdev, r/nextjs | Check each sub's rules first |
| [`launch/hacker-news.md`](launch/hacker-news.md) | Show HN title + first comment + prepared answers | Needs owner input |
| [`launch/product-hunt.md`](launch/product-hunt.md) | Tagline, description, maker comment, gallery shot list | Gallery images 2-9 to capture |
| [`launch/devto-article.md`](launch/devto-article.md) | dev.to hands-on article (draft, `published: false`) | Needs links and cover URL |
| [`launch/calendar.md`](launch/calendar.md) | Two-week launch calendar | Needs dates and owners |
| [`email/launch-announcement.md`](email/launch-announcement.md) | Launch announcement email | Needs sender, links |
| [`email/onboarding-sequence.md`](email/onboarding-sequence.md) | Welcome/quick start, first site (before/after starters), environments & backups | Email 2A blocked on starters |
| [`press-kit.md`](press-kit.md) | Fact sheet, boilerplate, founder quote placeholder, logos, contact | **Founder quote must be written by the owner** |
| [`video/demo-script.md`](video/demo-script.md) | 90-second script + storyboard; 5-minute walkthrough outline | Scenes 6 and 9 need 039/043 (fallbacks given) |
| [`assets/`](assets/) | Social and OG images: SVG sources + PNGs | Ready |
| [`tools/render-assets.mjs`](tools/render-assets.mjs) | Regenerates the images from `brand/` | Ready |

## Images

| File | Size | Use |
|---|---|---|
| `assets/png/og-1200x630.png` | 1200×630 | Open Graph, LinkedIn link card, X `summary_large_image` |
| `assets/png/square-1080x1080.png` | 1080×1080 | Instagram / LinkedIn square |
| `assets/png/x-header-1500x500.png` | 1500×500 | X profile header (text sits right of the avatar area) |
| `assets/png/producthunt-1270x760.png` | 1270×760 | Product Hunt gallery cover |

Sources are in `assets/svg/`. They're generated from `brand/tokens.json` and the mark
shapes in `brand/logo/mark-*.svg`, so edit the generator rather than the SVGs:

```bash
# from the repo root; sharp (Apache-2.0) from marketing/tools/node_modules or SHARP_DIR
(cd marketing/tools && npm install)    # or point SHARP_DIR at an existing sharp
node marketing/tools/render-assets.mjs
```

The kit's PNGs were rendered on 16 Dec 2026 with sharp 0.34.5 from the repo's existing
pnpm store (`SHARP_DIR=node_modules/.pnpm/sharp@0.34.5/node_modules/sharp`), so no new
dependency was installed. `marketing/tools` is not part of the pnpm workspace.

**Fonts:** Space Grotesk and Inter were not installed on the rendering machine, so the PNGs
use the fallback (Helvetica Neue). The SVGs name the brand fonts first. To render with
the brand fonts, install both (SIL Open Font License) and re-run the script, or open the
SVGs in a design tool that has them and convert the text to outlines.

## Needs owner input

Search the kit for `[[OWNER` to find each one. In summary:

- **People and voice:** founder quote (press kit); "why we built it" paragraph (blog); HN
  first-comment name and how it was built; LinkedIn post 3 closing; sign-offs and sender
  details for emails; maintainer/governance answer (positioning); business-model answer (HN).
- **Links:** public GitHub repo URL; loomwork.link live; blog post URL; docs URL;
  discussion/contact link; dev.to cover image URL and canonical URL; unsubscribe URL.
- **Facts to confirm:** launch date; how people install `@loomwork-cms/client` and
  `Loomwork.Client` at launch (npm/NuGet or repo); "no telemetry" still true; which
  S3-compatible services have been tested; whether custom environment types exist;
  good-first-issue label; Product Hunt topics; press contact.
- **Measurements:** re-run tests and refresh the numbers in `positioning.md` and
  `press-kit.md` just before launch.
- **Media:** re-captured screenshots after the rebrand (Product Hunt gallery 2-9, deep
  dive 3, press kit); music license for the video.

## Pre-launch checklist

- [ ] Trademark search for "Loomwork" (USPTO/EUIPO) done
- [ ] npm scope `@loomwork-cms`, `create-loomwork-site`, NuGet `Loomwork.Client` and the GitHub
      organization name secured
- [ ] Repository made public; README, LICENSE, CONTRIBUTING, CODE_OF_CONDUCT and SECURITY present
- [ ] `GOVERNANCE.md` written (or the governance line removed from `positioning.md`)
- [ ] loomwork.link live with HTTPS, the OG image set, and email for the press contact
- [ ] Fresh clone → `docker compose up` → sign in → create post → read via API, verified
      on a clean machine on launch week
- [ ] Clients installable the way the copy says (npm/NuGet published, or copy changed)
- [ ] Screenshots re-captured after the rebrand from demo data only (no personal names or
      emails; password blurred)
- [ ] Test numbers re-measured and dated
- [ ] Every `[[OWNER` and `[[LINK` placeholder replaced in the pieces being published
- [ ] Anything about SEO/AEO, starters, deploy guides or the docs site still says
      "coming", or the feature has shipped and the copy was checked against the code
- [ ] No other CMS or competing product named anywhere, including image text and alt text
- [ ] Each subreddit's rules re-read on the day of posting
- [ ] Someone available to answer HN, Reddit and Product Hunt comments for the first hours
- [ ] Email list contains only people who opted in; unsubscribe link works

Quick check for placeholders before publishing a file:

```bash
grep -n "\[\[" marketing/path/to/file.md
```
