# 063 - Media metadata and discovery

Status: implemented (17 December 2026; requested 17 December 2026)

## Goal

Make Loomwork's images and videos easier to find and credit correctly. Three parts:

1. **Embedded metadata.** Every media file in the samples and on www carries truthful IPTC/XMP metadata, with
   personal data stripped.
2. **Structured data.** Pages describe their images and videos with schema.org `ImageObject` and `VideoObject`,
   including creator, credit and licence. This is what drives Google Images' credit and "Licensable" details and
   video results.
3. **Sitemaps.** Image and video entries are added to the sitemaps the API generates.

## Rules

- **Only claim what is ours.** Loomwork-made media carries Loomwork as creator: generated graphics, diagrams,
  illustrations, screenshots, and the generated demo audio, video and PDFs.
  - Credit line: "Loomwork (loomwork.link)".
  - Copyright: "© <year> Brent Ferree / Loomwork".
  - Licence: the sample set's licence. Samples are MIT; check `samples/LICENSE` and the generated media notes,
    which mark generated media as CC0.
  - Web statement and licensor URL: https://www.loomwork.link.
- **Third-party photos** (open-licence, from `credits.json`) carry their real creator, source and licence, never
  Loomwork. CC0 and public-domain photos say so.
- **Privacy:** strip GPS and location, camera serial numbers, owner names and similar EXIF from every photo. Keep
  only orientation-safe pixels and the metadata written by this step.
- **Fictional content:** descriptions come from the alt text and captions already in the content. Nothing claims a
  fictional business is real.

## 1. Embedded metadata (build tooling)

- `samples/tools/lib/metadata.mjs` writes the metadata with `exiftool-vendored` (MIT; check `pnpm license:audit`):
  - for JPEG, PNG and WebP: XMP and IPTC title, description (the alt text), creator, credit line, copyright, usage
    terms, web statement of rights, and licensor URL;
  - for MP4 and WebM, where supported: title, comment and copyright atoms;
  - for PDF: info dictionary title, author and subject.
- It runs from `samples:media` (photos, after resize), `samples:graphics` and `samples:av` (generated media), and
  from a new `pnpm media:metadata` that (re)stamps existing files idempotently. That covers all sample sets and
  www's own images and screenshots (`website/public/images/**`).
- `generated.json` and `credits.json` stay the source of truth. Files on disk are re-stamped from them.
- **Tests:**
  - a fixture file is stamped and read back;
  - GPS is removed;
  - third-party photos never get Loomwork as creator;
  - a pack test fails when a media file lacks the metadata or still has GPS.

## 2. Structured data (API + starters)

- **Media records** gain optional `credit`, `creator`, `creator_url`, `license`, `license_url` and
  `acquire_license_page` fields. They are set on import from the sample's credits and generated-media manifests,
  editable in the Admin media library, and part of export and backup.
  - This needs a Prisma migration, additive and nullable.
- **API `resolve-seo`:** pages, posts, items and products emit `primaryImageOfPage` / `image` as an `ImageObject`
  with `contentUrl`, `width`, `height`, `caption` (alt), `creditText`, `creator`, `license` and
  `acquireLicensePage`, when known.
  - Pages with a video, such as Halcyon Hart's hero and case studies, emit `VideoObject`: `name`, `description`,
    `thumbnailUrl`, `contentUrl`, `uploadDate` and `duration` when known.
  - Unit tests per kind.
- **Starters:** render these as provided. Any starter-built JSON-LD (products, events) uses the same image object.
  The Next.js/Astro/website core and the Nuxt/SvelteKit core stay identical; ASP.NET Core gets a C# port where it
  builds JSON-LD itself.

## 3. Sitemaps

- The API's page sitemaps add `<image:image><image:loc>` for each page's main images (hero, featured, gallery;
  max 1,000 per URL) and `<video:video>` entries (thumbnail, title, description, content location) for pages with
  video.
- Namespaces are declared, output is valid XML, and tests use a sitemap fixture.
- www's own sitemap does the same for its pages, using its generated images and the CMS images.

## Checks

- Every suite stays green.
- e2e: a check that a product page and a post carry an `ImageObject` with `creditText`.
- A sitemap check that image entries are present.
