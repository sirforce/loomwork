# AGENTS.md: Loomwork ASP.NET Core starter

An ASP.NET Core Razor Pages site (target frameworks `net8.0` and `net11.0`; build with the .NET 11 SDK) built on the `Loomwork.Client` .NET client. It
reads the content model at runtime (page types and collections with their fields and `url_pattern`s) and
renders anything it has no dedicated renderer for field by field from the schema. No Node build step.
Instructions for developers and coding agents working on a site built from it.

## Commands

```bash
dotnet run --project src/Loomwork.Starter -f net11.0 --urls http://localhost:4300   # or -f net8.0
dotnet test Loomwork.Starter.slnx    # runs on net11.0; renderer tests over the sample sets in SampleSet.Names; smoke tests skip without an API
dotnet build Loomwork.Starter.slnx
```

In the monorepo: `pnpm starters:aspnetcore` and `pnpm starters:aspnetcore:test` (`starter:aspnetcore…`, singular,
works too). Run the tests after every change.

## Where content is fetched

- `Program.cs` registers the published `LoomworkClient` (`AddLoomworkClient`), the preview client, the
  caches and output caching. `Cms/StarterOptions.cs` reads the env vars (real environment, then `.env` files).
- `Cms/CmsData.cs` (scoped per request) loads site settings, the schema (page type and collection list
  routes, which accept a read key), media sizes and content. `CmsData.Client` is the preview client while a
  preview cookie is valid. `Cms/ContentCache.cs` keeps site settings, schema, routes and collections in
  memory for `Starter:CacheSeconds` (300, in `appsettings.json`).
- Rendered pages are output-cached and tagged (`Cms/CachePolicy.cs`): `nav`, `page:{slug}`, `post:{slug}`,
  `posts`, `collection:{key}`, `seo-files`.

## How a URL becomes a page

1. `Cms/Redirects.cs` applies CMS redirects before routing.
2. `Pages/Site.cshtml` (`@page "/{**path}"`) and `Pages/Site.cshtml.cs` (`SiteModel.OnGetAsync`) resolve the
   path with `Cms/RouteIndex.cs`, which maps each type's `schema.seo.url_pattern` to content. The result is
   a `ViewKind`: `Content` (pages, collection items, collection indexes, FAQ), `BlogIndex`, `Post` or `NotFound`.
3. For a page, `ContentPage(type, slug, …)` loads it, expands references (`Rendering/ReferenceExpander.cs`)
   and calls `PageRenderer.Render(fields, def, title, Ctx)`; the HTML goes to `Body`, which `Site.cshtml`
   outputs. `PageRenderer` (`Rendering/PageRenderer.cs`) renders a hero, contact details (for contact
   pages), then every field in schema order. This is the generic fallback for every page type.
4. `component_picker` entries render in `Rendering/SectionRenderer.cs`: the 8 core components have markup;
   any other is rendered from its schema (`Generic`). Field types render in `Rendering/FieldRenderer.cs`.

## Adding a page type and its renderer

1. Create the type in Loomwork: the `create_page_type` MCP tool (write key) or the Admin UI, with a
   `seo.url_pattern` such as `/events/{slug}`. The schema is read at runtime, so the type gets routes and
   the generic rendering without code (after the cache expires or a webhook clears it).
2. Add `Rendering/EventRenderer.cs`: `public static string Render(JsonObject fields, ContentTypeDef? def,
   string title, RenderContext ctx)`. Read values with `Html.Str(fields, "key")`, encode with `Html.E`,
   images with `Img.Tag`, and render the remaining fields with `FieldRenderer.Fields(...)`.
3. Register it in `ContentPage` in `Pages/Site.cshtml.cs`: use `type == "event" ? EventRenderer.Render(fields,
   def, title, Ctx) : PageRenderer.Render(fields, def, title, Ctx)`. `fields` is the page's `JsonObject` with
   references already expanded; `def` is `schema.PageType(type)`.
4. Test it in `tests/Loomwork.Starter.Tests/RendererTests.cs`: a `[Fact]` that parses fields with
   `JsonNode.Parse(...)!.AsObject()`, calls `EventRenderer.Render(fields, null, "Title", new RenderContext())` and asserts
   on the HTML.

For a custom section layout, add a `case` for its key to the switch in `SectionRenderer.Render`.

How the generic renderer writes facts (`FieldRenderer.Fields`, pinned by `PolishTests`): a field's name loses a
trailing editor note in brackets ("Joined (year)" → "Joined"); a unit in the key or the note moves to the value
(`duration_weeks` → "14 weeks", "Weight (g)" → "250 g"); price, salary, fee and cost keys are money in the sibling
`currency`, the note's code or USD (`"format": "money"` fields are minor units); `x_min` and `x_max` are one range
with `x_unit` ("$118,000 to $138,000 a year"); a written `x_label` replaces the number it describes; years are not
grouped; constants read as words ("FULL_TIME" → "Full time"); a single image has no heading; `placeholder` and a
form's button label are not shown. Every section gets an `id` from its `anchor` field or its heading
(`RenderContext.TakeId`), and a reference to an item that lives at an anchor (`/work#slug`) is that anchor, not a link.
On demos, links to made-up hosts (`.example`, `.test`) lead to `/demo` (`DemoNotices.IsFictitiousUrl`).
Links to `/contact`, `/forms/{key}` and the shop never get a locale prefix (`RenderContext.IsUnlocalized`).

Images that people may want a closer look at (photos, diagrams, maps) go through `Lightbox.Link(Img.Tag(...), url,
alt, ctx)`; gallery images through `Lightbox.GalleryLink(...)` (no alt text needed, caption never empty, alt text from
a parallel `<field>_alt` list); rich text through `Lightbox.WrapHtmlImages(html)`. Hero images, icons, avatars and images inside links
stay plain. `wwwroot/js/lightbox.js` does the rest (README, "Lightbox").

## Preview and revalidation

- Preview: `/api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about` (`Cms/Endpoints.cs`, `Cms/Preview.cs`)
  sets an HttpOnly cookie protected with ASP.NET Data Protection; `/api/preview/exit` clears it. Drafts are
  fetched with `LOOMWORK_PREVIEW_TOKEN`, output caching is off, responses are `no-store`.
- Revalidation: a Loomwork webhook (`page.all`, `post.all`, `collection_item.all`) to `/api/revalidate`,
  signed with `LOOMWORK_WEBHOOK_SECRET` (`Cms/WebhookSignature.cs`), evicts the matching output-cache tags
  and clears `ContentCache`.

## Site themes (spec 060)

- `Theming/SiteTheme.cs`: the C# port of the JavaScript starters' `theme.ts` (keep the two in step; `ThemeTests`
  pins values computed by the TypeScript core). `SiteInfo.Theme` is the resolved theme, or null.
- `_Layout.cshtml` adds the `data-theme-*` attributes, theme-color/color-scheme meta, font preloads, the manifest
  link and `/theme.css?v=…` (tokens, `Theming/ThemeEndpoints.cs`) plus `wwwroot/css/theme.css` (variants). Never
  put the theme in an inline `<style>`: the CSP stays `'self'`.
- Restyle a variant in `wwwroot/css/theme.css`, keyed on `html[data-theme-…='…']`, using the `--lw-*` tokens; don't
  change the markup per theme. Fonts are committed in `wwwroot/fonts` (`scripts/vendor-fonts.mjs` refreshes them).

## Notification banners (spec 061)

- `Rendering/Banners.cs`: the C# port of `banners.ts` (keep the two in step; `BannerTests` pins the TypeScript
  core's markup). `Banners.Active(site.Banners, path, locale, now)` selects; `Banners.BlockHtml` renders.
- `_Layout.cshtml` outputs `PageShell.Banners` right after the demo bar, before the header, and only then links
  `css/banners.css` and `<script src="/lw-banners.js">` (plain, in `<head>`). Never inline: the CSP stays `'self'`.
- `wwwroot/lw-banners.js` and `wwwroot/css/banners.css` are byte-for-byte copies of the shared core
  (`BANNER_SCRIPT` and `banners.css` in `starters/nextjs/src/lib/loomwork/`); copy them again when those change.
- Site settings (`ContentCache`) and rendered pages (`CmsCachePolicy`) expire at `banners_next_change_at`.

## Social links and sharing (spec 062)

- `Rendering/Social.cs` (+ `SocialIcons.cs`): the C# port of `social.ts` / `social-icons.ts` (keep them in step;
  `SocialTests` pins the TypeScript core's markup in `Fixtures/social-ts.json` and compares the icon paths).
  `SiteInfo.Social` and `SiteInfo.Sharing` hold the cleaned profiles and the sharing options with defaults.
- Footer: `Social.SocialLinksHtml(site.Social, className: "lw-social--footer")` in the site's own footer column of
  `_Layout.cshtml`, not in the Loomwork credits/demo panel. The `social_links` section is in `SectionRenderer`.
- Share bar: `SiteModel.ShareBarFor(kind, title, path)` (posts, pages except home, items, products) shares
  `Social.ShareUrl(canonical, og:url, base_url, path)`, never the request host. It sets `PageShell.ShareBar`, which
  loads `<script src="/lw-share.js" defer>`; `css/social.css` loads whenever social links or a bar show.
- `wwwroot/lw-share.js` and `wwwroot/css/social.css` are byte-for-byte copies of the core's (`SHARE_SCRIPT`,
  `social.css`); copy them again when those change. No inline scripts or handlers: the CSP stays `'self'`.

## Forms, analytics and demo notices

- Forms: published forms come from `GET /v2/forms/:key/` (`client.Forms.GetAsync(key)`) and are rendered
  following the `@loomwork-cms/forms` definition; submissions go through the site's own server endpoint
  (`client.Forms.SubmitAsync`), so keys and the Turnstile secret stay on the server. See the contact page
  and the README's forms section.
- Analytics: providers (GA4, Google Tag Manager, PostHog and others) are switched on by env vars and off
  when unset; see `.env.example`.
- `LOOMWORK_DEMO=true` shows the demo notice; leave it unset on a real site.

## Commerce

- When `GET /v2/commerce/products/` returns a product (`Commerce/CommerceApi.cs`, `CommerceCatalog`, cached),
  `SitePreparer` sets `PageShell.Commerce` (header cart link, `wwwroot/js/commerce.js`) and adds "Shop" to the nav.
  Only this flag turns the shop on; a CMS page at `/shop` doesn't.
- `/shop`, `/shop/{slug}`, `/shop/cart`, `/shop/thanks`: `SiteModel.ShopPage` in `Pages/Site.cshtml.cs`, markup in
  `Commerce/CommerceHtml.cs` (same class names and `data-lw-*` hooks as the JavaScript starters). Without a
  catalog these paths render CMS content as before.
- Rules (problem messages, the demo rule `ShopRules.CheckoutView`, test instructions, JSON-LD, CSP sources, privacy
  text): `Commerce/ShopRules.cs`; money and the variant picker: `Commerce/Catalog.cs`. The browser copy of the cart
  and checkout rules is `wwwroot/js/commerce.js`; keep the two in step.
- Site routes `/api/commerce/quote|checkout|paypal-capture|order-status`: `Commerce/CommerceEndpoints.cs`. The read
  key stays on the server; demo sites refuse checkout (403 `LIVE_MODE_IN_DEMO`) unless the CMS is in test mode.
- The cart is in `localStorage` (`loomwork_cart`); the cart page's CSP adds only the enabled providers' hosts
  (`CspHeader.ForRequestAsync`). Tests: `tests/Loomwork.Starter.Tests/CommerceTests.cs`. Details: the README's
  "Commerce" section.

## Env vars

`LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN` (required); `LOOMWORK_PREVIEW_TOKEN`, `LOOMWORK_PREVIEW_SECRET`
(preview); `LOOMWORK_WEBHOOK_SECRET` (revalidation); `SITE_URL`; `LOOMWORK_API_INTERNAL_URL`, `LOOMWORK_TRUSTED_PROXY_HOPS`,
`LOOMWORK_TRUST_CF_CONNECTING_IP`, `LOOMWORK_EMBED_HOSTS` (rich-text iframe hosts, also the CSP `frame-src`).
`Starter:CacheSeconds`,
`Starter:SeoFileCacheSeconds` and `Starter:PostsPerPage` are in `appsettings.json` (`Starter__CacheSeconds`
as env vars). The full list is in `.env.example`.

## Deployment

`Dockerfile` builds from the repository root (`docker build -f starters/aspnetcore/Dockerfile .`); the
container listens on 8080 (`--build-arg DOTNET_VERSION=8.0 --build-arg TARGET_FRAMEWORK=net8.0` for .NET 8).
Health check: `/healthz`. Persist the Data Protection key ring in containers. Outside the monorepo the
`ProjectReference` to `Loomwork.Client` in `Loomwork.Starter.csproj` becomes a `PackageReference` to the NuGet
package (`create-loomwork-site` makes that swap).

## Rules

- The write key is used only on the server; never render it or pass it to a view. The smoke tests check
  that it appears in no response.
- Encode every value you output with `Html.E` / `Html.Url`. Don't hard-code content.

## Loomwork MCP server

Connect `@loomwork-cms/mcp` (`npx -y @loomwork-cms/mcp`, env `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, optional
`LOOMWORK_WRITE_TOKEN` for a development environment) to read the content model (`describe_content_model`),
content and forms, and to create page types and drafts. The `implement_page_type` prompt follows the steps
above. Setup: the README's "AI-assisted development" section.
