using CommerceApi = Loomwork.Starter.Commerce.CommerceApi;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Loomwork.Client;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Commerce;
using Loomwork.Starter.Demo;
using Loomwork.Starter.Rendering;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace Loomwork.Starter.Pages;

public enum ViewKind { Content, BlogIndex, Post, NotFound }

/// <summary>
/// One catch-all page for the whole site. It works out what lives at the path from the content (url patterns of
/// page types and collections, the posts pattern from the site settings) and renders it, so it works for any
/// content model without code changes.
/// </summary>
public sealed class SiteModel(CmsData cms, PageShell shell, StarterOptions options, SitePreparer preparer, CommerceApi commerce) : PageModel
{
    public ViewKind Kind { get; private set; } = ViewKind.Content;
    /// <summary>Rendered HTML for content pages, collection pages and the FAQ.</summary>
    public string Body { get; private set; } = "";
    public RenderContext Ctx { get; private set; } = new();
    /// <summary>This request rendered a shop page (/shop, a product, the cart).</summary>
    private bool IsShop { get; set; }
    public SiteInfo Site { get; private set; } = new();

    // Blog
    public string BlogPath { get; private set; } = "/blog";
    public string ListTitle { get; private set; } = "";
    public string? ListLead { get; private set; }
    public string? ListIntroHtml { get; private set; }
    public IReadOnlyList<Post> Posts { get; private set; } = [];
    public int PageNumber { get; private set; } = 1;
    public int TotalPages { get; private set; } = 1;
    public IReadOnlyList<Term> Categories { get; private set; } = [];
    public IReadOnlyList<Term> Tags { get; private set; } = [];
    public string? ActiveFilter { get; private set; }
    public Author? Author { get; private set; }

    // Post
    public Post? Post { get; private set; }
    public IReadOnlyList<Post> Related { get; private set; } = [];
    /// <summary>Previous (older) and next (newer) post in the same locale (Rendering/PostNav.cs).</summary>
    public PostNeighbours Neighbours { get; private set; } = PostNeighbours.None;
    /// <summary>The share bar after the post body (spec 062), or "" when posts don't share or no public URL is known.</summary>
    public string ShareBar { get; private set; } = "";

    public async Task<IActionResult> OnGetAsync(string? path, int? page, CancellationToken ct)
    {
        var req = await preparer.PrepareAsync(HttpContext, path, ct);
        Site = req.Site;
        Ctx = req.Ctx;
        BlogPath = Site.BlogPath;
        var (schema, routes, locale, rest) = (req.Schema, req.Routes, req.Locale, req.Rest);

        var refs = new ApiReferenceSource(cms, schema, routes, locale);
        var result = await Dispatch(rest, page ?? 1, locale, schema, routes, refs, ct);
        foreach (var key in cms.UsedCollections) HttpContext.Tag($"collection:{key}");
        shell.SocialSection = Body.Contains("<nav class=\"lw-social ", StringComparison.Ordinal) ||
            (ListIntroHtml?.Contains("<nav class=\"lw-social ", StringComparison.Ordinal) ?? false);
        // The shop is served in the default locale only, so its pages offer no language switch (a link to /fr/shop would be a 404)
        shell.Languages = PageShell.BuildLanguages(Site, PublicUrl, shell.Seo, rest, locale, localized: !IsShop);
        return result;
    }

    private string PublicUrl => options.SiteUrl ?? Site.BaseUrl;

    /// <summary>
    /// The share bar for a page of this kind (spec 062), when the site enables it there: shares the canonical URL of the
    /// page's SEO block, else the site's base URL plus the path, never the address of this request (tunnels, previews).
    /// </summary>
    private string ShareBarFor(string kind, string title, string path)
    {
        if (!Social.ShareEnabled(Site.Sharing, kind)) return "";
        var url = Social.ShareUrl(shell.Seo?.Canonical, shell.Seo?.OpenGraph?.Url, Site.BaseUrl, Ctx.LocalePrefix + path);
        if (url is null) return "";
        shell.ShareBar = true;
        return Social.ShareBarHtml(url, title, Site.Sharing.Via, Site.Sharing.Networks);
    }

    /// <summary>A share bar under a page's content, in the reading column.</summary>
    private static string ShareBlock(string bar) => bar.Length == 0 ? "" : $"<div class=\"container measure share-block\">{bar}</div>";

    private async Task<IActionResult> Dispatch(string rest, int page, string locale, SchemaRegistry schema, RouteIndex routes,
        ApiReferenceSource refs, CancellationToken ct)
    {
        // The shop (spec 057), when the CMS has a catalog: it wins over CMS content at /shop. Without one, /shop... is content.
        if (shell.Commerce && locale == Site.DefaultLocale && ShopRules.IsShopPath(rest) && await ShopPage(rest, locale, schema, ct) is { } shop)
            return shop;

        // Blog: index, filters and author pages under the posts path; posts by the posts url pattern.
        if (rest == BlogPath) return await BlogIndex(page, locale, routes, schema, refs, ct);
        var underBlog = rest.StartsWith(BlogPath + "/") ? rest[(BlogPath.Length + 1)..].Split('/') : [];
        if (underBlog.Length == 2 && underBlog[0] is "category" or "tag" or "author")
            return await BlogIndex(page, locale, routes, schema, refs, ct, underBlog[0], underBlog[1]);
        if (UrlPatterns.MatchSlug(Site.PostsPattern, rest) is { } postSlug)
            return await PostPage(postSlug, locale, ct);

        // Generated pages: on demos they always win, elsewhere a CMS page at the same path does.
        if (options.Demo || routes.Find(rest) is null)
        {
            if (rest == "/privacy") return Generated(rest, locale, "Privacy", SitePages.PrivacyIntro(Site, options),
                SitePages.Privacy(Site, options, HttpContext.Request.Path, shell.Commerce));
            if (options.Demo && rest == DemoNotices.DemoPath) return Generated(rest, locale, "This is a demo site", SitePages.DemoIntro(Site), SitePages.DemoPage(Site));
        }

        var entry = routes.Find(rest);
        if (entry?.Kind == RouteKind.Page)
            return await ContentPage(entry.TypeKey, entry.Slug, rest, locale, schema, routes, refs, ct);
        if (entry?.Kind == RouteKind.Item)
            return await CollectionItem(entry, locale, schema, refs, ct);

        if (rest == routes.FaqPath && schema.Collection("faqs") is not null)
            return await FaqPage(null, locale, schema, ct);

        var listCol = rest.StartsWith("/collections/") ? schema.Collection(rest["/collections/".Length..])
            : schema.Collections.FirstOrDefault(c => UrlPatterns.IsDetail(c.UrlPattern) && UrlPatterns.Prefix(c.UrlPattern) == rest);
        if (listCol is not null) return await CollectionIndex(listCol, rest, locale, null, ct);

        // Drafts that aren't published yet aren't in the route index: try the url patterns directly.
        if (cms.IsPreview)
            foreach (var type in schema.PageTypes)
                if ((type.UrlPattern == "/" && rest == "/" ? "home" : UrlPatterns.MatchSlug(type.UrlPattern, rest)) is { } slug)
                    if (await cms.PageAsync(type.Key, slug, locale, ct) is not null)
                        return await ContentPage(type.Key, slug, rest, locale, schema, routes, refs, ct);

        return NotFoundPage(rest, locale);
    }

    private async Task<IActionResult> ContentPage(string type, string slug, string rest, string locale, SchemaRegistry schema,
        RouteIndex routes, ApiReferenceSource refs, CancellationToken ct)
    {
        var p = await cms.PageAsync(type, slug, locale, ct);
        if (p is null || CmsData.ToNode(p.Fields) is not JsonObject fields) return NotFoundPage(rest, locale);
        HttpContext.Tag($"page:{slug}");
        var def = schema.PageType(type);
        await ReferenceExpander.ExpandAsync(fields, def?.Fields ?? FieldInference.Infer(fields), def, refs, ct);
        var title = CmsData.PageTitle(p, fields);
        shell.Seo = p.Seo ?? SeoDefaults.For(Site, PublicUrl, Ctx.LocalePrefix, rest, title, null, locale);

        if (rest == routes.FaqPath && schema.Collection("faqs") is not null && !HasSection(fields, "faq_list"))
            return await FaqPage((fields, def, title), locale, schema, ct);

        var sb = new StringBuilder(PageRenderer.Render(fields, def, title, Ctx));
        // A page at a collection's path ("/shop" for "/shop/{fields.slug}") also lists the collection.
        if (schema.Collections.FirstOrDefault(c => UrlPatterns.IsDetail(c.UrlPattern) && UrlPatterns.Prefix(c.UrlPattern) == rest) is { } col)
            sb.Append(await CollectionGrid(col, locale, ct));
        // Pages share when the site enables it for "pages" (spec 062); the home page shares nothing.
        if (rest != "/") sb.Append(ShareBlock(ShareBarFor("pages", title, rest)));
        Body = sb.ToString();
        return Page();
    }

    private async Task<IActionResult> CollectionItem(RouteEntry entry, string locale, SchemaRegistry schema, ApiReferenceSource refs, CancellationToken ct)
    {
        var item = (await cms.ItemsAsync(entry.TypeKey, locale, ct)).FirstOrDefault(i => CmsData.ItemId(i) == entry.Id);
        if (item is null) return NotFoundPage(entry.Path, locale);
        var fields = (JsonObject)item.DeepClone();
        var meta = fields["meta"] as JsonObject;
        fields.Remove("meta");
        var def = schema.Collection(entry.TypeKey);
        await ReferenceExpander.ExpandAsync(fields, def?.Fields ?? FieldInference.Infer(fields), def, refs, ct);
        shell.Seo = meta?["seo"] is JsonObject seo ? seo.Deserialize<SeoBlock>(LoomworkJson.Options)
            : SeoDefaults.For(Site, PublicUrl, Ctx.LocalePrefix, entry.Path, entry.Title, null, locale);
        Body = PageRenderer.Render(fields, def, entry.Title, Ctx, "item") + ShareBlock(ShareBarFor("items", entry.Title, entry.Path));
        return Page();
    }

    /// <summary>Every item of a collection: cards linking to detail pages, or the full items when they have none.</summary>
    private async Task<IActionResult> CollectionIndex(ContentTypeDef col, string rest, string locale, string? intro, CancellationToken ct)
    {
        shell.Seo = SeoDefaults.For(Site, PublicUrl, Ctx.LocalePrefix, rest, col.Name, null, locale,
            new Dictionary<string, object?> { ["@context"] = "https://schema.org", ["@type"] = "CollectionPage", ["name"] = col.Name, ["url"] = PublicUrl + Ctx.LocalePrefix + rest });
        var sb = new StringBuilder($"<article class=\"page page--collection\"><header class=\"hero hero--plain\"><div class=\"container hero__inner\"><div class=\"hero__text\"><h1>{Html.E(col.Name)}</h1></div></div></header>");
        sb.Append(await CollectionGrid(col, locale, ct, showHeading: false));
        Body = sb.Append("</article>").ToString();
        return Page();
    }

    private async Task<string> CollectionGrid(ContentTypeDef col, string locale, CancellationToken ct, bool showHeading = true)
    {
        var items = await cms.ItemsAsync(col.Key, locale, ct);
        if (items.Count == 0) return "";
        var routes = await cms.RoutesAsync(locale, ct);
        var sb = new StringBuilder($"<section class=\"section section--collection\" aria-label=\"{Html.E(col.Name)}\"><div class=\"container\">");
        if (showHeading) sb.Append($"<h2 class=\"section__heading\">{Html.E(col.Name)}</h2>");
        sb.Append(Ctx.NoteFor(col.Key));
        if (UrlPatterns.IsDetail(col.UrlPattern))
        {
            sb.Append("<ul class=\"card-grid\">");
            foreach (var item in items)
            {
                var fields = (JsonObject)item.DeepClone();
                fields.Remove("meta");
                var href = routes.FindItem(col.Key, CmsData.ItemId(item))?.Path;
                sb.Append("<li>").Append(FieldRenderer.Card(ReferenceExpander.ToCard(new RefTarget(fields, col, href)), Ctx)).Append("</li>");
            }
            sb.Append("</ul>");
        }
        else
        {
            foreach (var item in items)
            {
                var fields = (JsonObject)item.DeepClone();
                fields.Remove("meta");
                var summary = ItemSummary.From(fields, col);
                var id = Html.Str(fields, "slug") ?? Html.Slugify(summary.Title);
                sb.Append($"<article class=\"item\" id=\"{Html.E(id)}\"><h3>{Html.E(summary.Title)}</h3>");
                var skip = summary.TitleKey is null ? null : new HashSet<string> { summary.TitleKey };
                FieldRenderer.Fields(sb, fields, col.Fields.Count > 0 ? col.Fields : FieldInference.Infer(fields), Ctx, col, skip, 4);
                sb.Append("</article>");
            }
        }
        return sb.Append("</div></section>").ToString();
    }

    /// <summary>The FAQ: the CMS page at the FAQ path (if any) plus every question of the faqs collection, by topic.</summary>
    private async Task<IActionResult> FaqPage((JsonObject Fields, ContentTypeDef? Def, string Title)? cmsPage, string locale, SchemaRegistry schema, CancellationToken ct)
    {
        var faqs = await cms.ItemsAsync("faqs", locale, ct);
        var col = schema.Collection("faqs");
        var sb = new StringBuilder();
        if (cmsPage is { } p) sb.Append(PageRenderer.Render(p.Fields, p.Def, p.Title, Ctx));
        else
        {
            var title = Ctx.T("faq_title");
            sb.Append($"<article class=\"page page--faq\"><header class=\"hero hero--plain\"><div class=\"container hero__inner\"><div class=\"hero__text\"><h1>{Html.E(title)}</h1></div></div></header>");
            shell.Seo = SeoDefaults.For(Site, PublicUrl, Ctx.LocalePrefix, (await cms.RoutesAsync(locale, ct)).FaqPath, title, null, locale, new Dictionary<string, object?>
            {
                ["@context"] = "https://schema.org",
                ["@type"] = "FAQPage",
                ["mainEntity"] = faqs.Select(f => new Dictionary<string, object?>
                {
                    ["@type"] = "Question",
                    ["name"] = Html.Str(f, "question"),
                    ["acceptedAnswer"] = new Dictionary<string, object?> { ["@type"] = "Answer", ["text"] = Html.StripTags(Html.Str(f, "answer")) },
                }).ToList(),
            });
        }
        var topicOptions = col?.Field("topic")?.Options ?? [];
        var groups = faqs.GroupBy(f => Html.Str(f, "topic") ?? "")
            .OrderBy(g => topicOptions.ToList().IndexOf(g.Key) is var i && i < 0 ? int.MaxValue : i);
        sb.Append("<section class=\"section\"><div class=\"container measure\">");
        foreach (var g in groups)
        {
            if (g.Key.Length > 0) sb.Append($"<h2 class=\"section__heading\">{Html.E(Html.Humanize(g.Key))}</h2>");
            SectionRenderer.FaqItems(sb, g);
        }
        sb.Append("</div></section>");
        if (cmsPage is null) sb.Append("</article>");
        Body = sb.ToString();
        return Page();
    }

    private async Task<IActionResult> BlogIndex(int page, string locale, RouteIndex routes, SchemaRegistry schema, ApiReferenceSource refs,
        CancellationToken ct, string? filter = null, string? value = null)
    {
        Kind = ViewKind.BlogIndex;
        HttpContext.Tag("posts");
        PageNumber = Math.Max(1, page);
        var client = cms.Client;
        Categories = await client.Categories.ListAsync(ct);
        Tags = await client.Tags.ListAsync(ct);
        var opts = new PostListOptions { Page = PageNumber, PageSize = options.PostsPerPage, ExcludeBody = true, Locale = locale };
        var path = BlogPath;
        var blogPage = routes.Find(BlogPath);
        ListTitle = blogPage?.Title ?? Html.Humanize(BlogPath.Trim('/').Split('/').Last());

        switch (filter)
        {
            case "category":
                var cat = Categories.FirstOrDefault(c => c.Slug == value);
                if (cat is null) return NotFoundPage(BlogPath + "/category/" + value, locale);
                opts = opts with { Category = cat.Slug };
                ListTitle = Ctx.T("category", cat.Name);
                ActiveFilter = "category:" + cat.Slug;
                path = $"{BlogPath}/category/{cat.Slug}";
                break;
            case "tag":
                var tag = Tags.FirstOrDefault(t => t.Slug == value);
                if (tag is null) return NotFoundPage(BlogPath + "/tag/" + value, locale);
                opts = opts with { Tag = tag.Slug };
                ListTitle = Ctx.T("tag", tag.Name);
                ActiveFilter = "tag:" + tag.Slug;
                path = $"{BlogPath}/tag/{tag.Slug}";
                break;
            case "author":
                Author = await cms.AuthorAsync(value!, ct);
                if (Author is null) return NotFoundPage(BlogPath + "/author/" + value, locale);
                opts = opts with { Author = Author.Slug };
                ListTitle = $"{Author.FirstName} {Author.LastName}".Trim();
                ListLead = Author.Title;
                path = $"{BlogPath}/author/{Author.Slug}";
                break;
        }

        var res = await client.Posts.ListAsync(opts, ct);
        Posts = res.Data;
        TotalPages = Math.Max(1, (int)Math.Ceiling(res.Meta.Count / (double)options.PostsPerPage));
        if (PageNumber > TotalPages && PageNumber > 1) return NotFoundPage(path, locale);

        if (filter is null && blogPage is not null && await cms.PageAsync(blogPage.TypeKey, blogPage.Slug, locale, ct) is { } bp
            && CmsData.ToNode(bp.Fields) is JsonObject bf)
        {
            // A CMS page at the blog path supplies the heading, intro and head tags.
            ListTitle = Html.FirstStr(bf, "headline", "title") ?? ListTitle;
            ListLead = Html.FirstStr(bf, "subheadline", "summary", "intro");
            shell.Seo = bp.Seo;
        }
        var title = PageNumber > 1 ? $"{ListTitle} ({Ctx.T("page_of", PageNumber, TotalPages)})" : ListTitle;
        object? main = Author is null ? null : new Dictionary<string, object?>
        {
            ["@context"] = "https://schema.org",
            ["@type"] = "ProfilePage",
            ["mainEntity"] = new Dictionary<string, object?>
            {
                ["@type"] = "Person", ["name"] = ListTitle, ["jobTitle"] = Author.Title, ["image"] = Author.ProfileImage,
                ["description"] = Author.Bio,
                ["sameAs"] = SeoDefaults.AuthorProfiles(Author),
            },
        };
        if (shell.Seo is null || PageNumber > 1)
            shell.Seo = SeoDefaults.For(Site, PublicUrl, Ctx.LocalePrefix, path + (PageNumber > 1 ? $"?page={PageNumber}" : ""), title,
                Author?.Bio is { } bio ? Html.Truncate(Html.StripTags(bio), 160) : null, locale, main);
        if (Author is not null) HttpContext.Tag($"author:{Author.Slug}");
        return Page();
    }

    private async Task<IActionResult> PostPage(string slug, string locale, CancellationToken ct)
    {
        var client = cms.Client;
        Post = await client.Posts.GetOrNullAsync(slug, new ReadOptions { Locale = locale }, ct);
        if (Post is null) return NotFoundPage(UrlPatterns.Build(Site.PostsPattern, slug, null) ?? "/", locale);
        Kind = ViewKind.Post;
        HttpContext.Tag($"post:{slug}");
        HttpContext.Tag("posts");
        if (Post.Author is { } a)
        {
            Author = await cms.AuthorAsync(a.Slug, ct);
        }
        var related = new List<Post>();
        foreach (var cat in Post.Categories.Take(2))
        {
            var res = await client.Posts.ListAsync(new PostListOptions { Category = cat.Slug, PageSize = 4, ExcludeBody = true, Locale = locale }, ct);
            related.AddRange(res.Data.Where(p => p.Slug != slug && related.All(r => r.Slug != p.Slug)));
            if (related.Count >= 3) break;
        }
        Related = related.Take(3).ToList();
        try
        {
            Neighbours = await PostNav.FindAsync(
                page => client.Posts.ListAsync(new PostListOptions { Page = page, PageSize = PostNav.PageSize, ExcludeBody = true, Locale = locale }, ct), slug);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            Neighbours = PostNeighbours.None; // the links are extra: a failing list never breaks the post
        }
        var postPath = UrlPatterns.Build(Site.PostsPattern, slug, null) ?? "/";
        shell.Seo = Post.Seo ?? SeoDefaults.For(Site, PublicUrl, Ctx.LocalePrefix, postPath, Post.Title, Post.Summary, locale);
        ShareBar = ShareBarFor("posts", Post.Title, postPath);
        return Page();
    }

    /// <summary>
    /// /shop (listing with ?category= and ?page=), /shop/cart, /shop/thanks and /shop/{slug} (a product). Null when the
    /// path isn't a shop page (an unknown product, deeper paths), so CMS content or the 404 page answers instead.
    /// </summary>
    private async Task<IActionResult?> ShopPage(string rest, string locale, SchemaRegistry schema, CancellationToken ct)
    {
        var segments = rest.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (segments.Length > 2) return null;
        HttpContext.Tag("commerce");
        string html;
        if (segments.Length == 1)
        {
            var page = int.TryParse(Request.Query["page"], out var n) && n > 1 ? n : 1;
            var category = Request.Query["category"].ToString() is { Length: > 0 and <= 100 } c ? c : null;
            var list = await commerce.ProductsAsync(category, page, ShopRules.PageSize, ct);
            // Categories from the catalog's product_categories collection, or from the products shown.
            var categories = (schema.Collection("product_categories") is null ? [] : await cms.ItemsAsync("product_categories", locale, ct))
                .Select(i => (Slug: Html.Str(i, "slug"), Title: Html.Str(i, "title")))
                .Where(c => c.Slug is not null && c.Title is not null)
                .Select(c => new ProductCategory(c.Slug!, c.Title!)).ToList();
            html = CommerceHtml.ShopList(new ShopListOptions(list.Data, list.Meta, page, categories.Count > 0 ? categories : CommerceHtml.CategoriesFrom(list.Data),
                category, locale, options.Demo));
            var path = CommerceHtml.ListHref(category, page);
            var seo = SeoDefaults.For(Site, PublicUrl, "", path, "Shop", $"Products from {Site.Name}.", locale);
            shell.Seo = category is not null || page > 1 ? seo with { Robots = "noindex, follow" } : seo;
        }
        else if (segments[1] == "cart")
        {
            html = CommerceHtml.CartShell(options.Demo);
            shell.Seo = SeoDefaults.For(Site, PublicUrl, "", ShopRules.CartPath, "Your cart", null, locale) with { Robots = "noindex, nofollow" };
        }
        else if (segments[1] == "thanks")
        {
            html = CommerceHtml.ThanksShell();
            shell.Seo = SeoDefaults.For(Site, PublicUrl, "", ShopRules.ThanksPath, "Order status", null, locale) with { Robots = "noindex, nofollow" };
        }
        else
        {
            var slug = Uri.UnescapeDataString(segments[1]);
            if (ShopRules.ReservedSlugs.Contains(slug) || await commerce.ProductAsync(slug, ct) is not { } product) return null;
            var path = ShopRules.ProductPath(product.Slug);
            var url = PublicUrl.TrimEnd('/') + path;
            html = CommerceHtml.ProductPage(product, new ProductPageOptions(locale, options.Demo, Request.Query["sku"].FirstOrDefault()));
            var description = Html.Str(product.Seo, "description") ?? product.Summary;
            shell.Seo = ShopRules.ProductSeo(SeoDefaults.For(Site, PublicUrl, "", path, product.Title, description, locale,
                ShopRules.ProductJsonLd(product, url, Site.Name, options.Demo)), product.Seo);
            html += ShareBarFor("products", product.Title, path);
        }
        IsShop = true;
        Body = $"<div class=\"container shop-view\">{html}</div>";
        return Page();
    }

    /// <summary>A page the starter writes itself (privacy, demo notice): a plain hero and a body.</summary>
    private IActionResult Generated(string rest, string locale, string title, string lead, string bodyHtml)
    {
        shell.Seo = SeoDefaults.For(Site, PublicUrl, Ctx.LocalePrefix, rest, title, lead, locale);
        Body = $"<article class=\"page page--generated\"><header class=\"hero hero--plain\"><div class=\"container hero__inner\"><div class=\"hero__text\">" +
               $"<h1>{Html.E(title)}</h1><p class=\"hero__lead\">{Html.E(lead)}</p></div></div></header>" +
               $"<div class=\"section\"><div class=\"container measure prose\">{bodyHtml}</div></div></article>";
        return Page();
    }

    private IActionResult NotFoundPage(string rest, string locale)
    {
        Kind = ViewKind.NotFound;
        Response.StatusCode = StatusCodes.Status404NotFound;
        if (!cms.IsPreview) HttpContext.Items[CmsCachePolicy.NotFoundKey] = true;
        var seo = SeoDefaults.For(Site, PublicUrl, Ctx.LocalePrefix, rest, Ctx.T("not_found"), null, locale);
        shell.Seo = seo with { Robots = "noindex", Canonical = null, Alternates = null };
        return Page();
    }

    public string PostPath(string slug) => Ctx.Href(UrlPatterns.Build(Site.PostsPattern, slug, null) ?? "/");

    public string ReadingTime(Post p)
    {
        var words = Html.StripTags(p.Body).Split(' ', StringSplitOptions.RemoveEmptyEntries).Length;
        return Ctx.T("min_read", Math.Max(1, (int)Math.Round(words / 220.0)));
    }

    public string FormatDate(DateTimeOffset? d) => d?.ToString("d MMMM yyyy", Ctx.Culture) ?? "";

    private static bool HasSection(JsonObject fields, string type) =>
        fields.Select(kv => kv.Value).OfType<JsonArray>()
            .Any(a => a.OfType<JsonObject>().Any(s => Html.Str(s, "type") == type));
}
