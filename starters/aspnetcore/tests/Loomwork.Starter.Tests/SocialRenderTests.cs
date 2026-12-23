using System.Net;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Social links and sharing (spec 062) in the rendered site, end to end against a fake API: the footer profiles, the
/// social_links section, the share bar on posts, pages, collection items and products, /lw-share.js, the CSP, and the
/// Open Graph tags of each page kind.
/// </summary>
public sealed partial class SocialRenderTests
{
    private const string Profiles = """
    [ { "network": "instagram", "url": "https://instagram.example/harbortable", "handle": "@harbortable" },
      { "network": "bluesky", "url": "https://bsky.example/profile/harbortable" },
      { "network": "email", "url": "mailto:hello@harbor.example" } ]
    """;

    /// <summary>A post with the API's resolved seo block (spec 039/062): canonical on the public site, article:* tags.</summary>
    private const string PostJson = """
    { "slug": "spring-menu", "title": "The spring menu & more", "status": "published", "published": "2026-03-01T09:00:00Z",
      "body": "<p>Asparagus.</p>", "categories": [ { "name": "Menus", "slug": "menus" } ], "tags": [ { "name": "Spring", "slug": "spring" } ],
      "seo": { "title": "The spring menu & more | Harbor Table", "description": "What's new.", "canonical": "https://harbor.example/blog/spring-menu",
        "open_graph": { "title": "The spring menu & more", "description": "What's new.", "url": "https://harbor.example/blog/spring-menu", "type": "article",
          "image": "https://img.example/spring.jpg", "image_alt": "Asparagus on a plate", "site_name": "Harbor Table", "locale": "en" },
        "twitter": { "card": "summary_large_image", "title": "The spring menu & more", "description": "What's new.", "image": "https://img.example/spring.jpg", "image_alt": "Asparagus on a plate" },
        "meta_tags": [
          { "property": "og:type", "content": "article" },
          { "property": "article:published_time", "content": "2026-03-01T09:00:00.000Z" },
          { "property": "article:modified_time", "content": "2026-03-02T09:00:00.000Z" },
          { "property": "article:author", "content": "Ada Cook" },
          { "property": "article:section", "content": "Menus" },
          { "property": "article:tag", "content": "Spring" },
          { "property": "article:tag", "content": "Seasonal" } ] } }
    """;

    private const string DestinationsSchema = """
    { "data": [ { "key": "destinations", "name": "Destinations", "schema": {
        "fields": [ { "name": "Title", "key": "title", "type": "short_text" }, { "name": "Slug", "key": "slug", "type": "short_text" },
                    { "name": "Summary", "key": "summary", "type": "long_text" } ],
        "seo": { "url_pattern": "/destinations/{fields.slug}" } } } ] }
    """;

    private const string Destination = """
    { "data": { "destinations": [ { "title": "Lisbon", "slug": "lisbon", "summary": "Hills and trams.",
      "meta": { "id": 7, "seo": { "title": "Lisbon | Wayfarer", "description": "Hills and trams.", "canonical": "https://harbor.example/destinations/lisbon",
        "open_graph": { "title": "Lisbon", "description": "Hills and trams.", "url": "https://harbor.example/destinations/lisbon", "type": "website",
          "image": "https://img.example/lisbon.jpg", "image_alt": "Yellow tram", "site_name": "Harbor Table", "locale": "en" },
        "twitter": { "card": "summary_large_image", "title": "Lisbon", "description": "Hills and trams.", "image": "https://img.example/lisbon.jpg", "image_alt": "Yellow tram" } } } } ] },
      "meta": { "count": 1, "previous_page": null, "next_page": null } }
    """;

    private const string GiftCard = """
    { "id": 1, "slug": "gift-card", "title": "Gift card", "summary": "A gift.", "images": [{ "url": "https://img.example/gift.jpg", "alt": "Gift card" }],
      "category": null, "price_range": { "min": 5000, "max": 5000, "currency": "USD" },
      "variants": [ { "sku": "GC-50", "title": "$50", "options": {}, "price": 5000, "compare_at_price": null, "currency": "USD", "in_stock": true, "stock": 20, "image": null } ]
    """;

    private const string GiftCardSeo = """
      , "description": "<p>Printed.</p>", "related": [],
      "seo": { "title": "Gift card | Harbor Table", "canonical": "https://cms-preview.example/shop/gift-card",
        "open_graph": { "title": "Gift card", "url": "https://cms-preview.example/shop/gift-card", "type": "product", "image": "https://img.example/gift.jpg", "image_alt": "Gift card" },
        "twitter": { "card": "summary_large_image", "image": "https://img.example/gift.jpg", "image_alt": "Gift card" },
        "meta_tags": [ { "property": "product:price:amount", "content": "50.00" }, { "property": "product:price:currency", "content": "USD" } ] } }
    """;

    private const string AboutPage = """
    { "slug": "about", "page_type": "landing-page", "fields": { "title": "About us", "headline": "About us",
      "sections": [ { "type": "social_links", "fields": { "heading": "Follow along", "intro": "Say hello.", "anchor": "Follow", "links": [] } } ] } }
    """;

    private const string ContactPage = """
    { "slug": "visit", "page_type": "landing-page", "fields": { "title": "Visit", "headline": "Visit",
      "sections": [ { "type": "social_links", "fields": { "heading": "Elsewhere", "links": [
        { "platform": "mixcloud", "label": "Mixes", "url": "https://mixcloud.example/hh" },
        { "platform": "newsletter", "label": "Join the newsletter", "url": "/forms/newsletter" } ] } } ] } }
    """;

    private static StubSite Site(string? social = Profiles, string? sharing = null, params (string, string?)[] settings)
    {
        var site = new StubSite(settings);
        var data = new JsonObject
        {
            ["name"] = "Harbor Table",
            ["base_url"] = "https://harbor.example",
            ["default_locale"] = "en",
            ["locales"] = new JsonArray("en"),
        };
        if (social is not null) data["social"] = JsonNode.Parse(social);
        if (sharing is not null) data["sharing"] = JsonNode.Parse(sharing);
        var body = new JsonObject { ["data"] = data }.ToJsonString();
        site.Api.Handle = (method, path, _) => method != "GET" ? null : path.Split('?')[0] switch
        {
            "/v2/seo/site/" => (200, body),
            "/v2/posts/spring-menu/" => (200, $$"""{ "data": {{PostJson}} }"""),
            "/v2/admin/collections/" => (200, DestinationsSchema),
            "/v2/admin/page-types/" => (200, """{ "data": [] }"""),
            "/v2/content/destinations/" => (200, Destination),
            "/v2/pages/landing-page/" => (200, $$"""{ "data": [{{AboutPage}}, {{ContactPage}}], "meta": { "count": 2, "previous_page": null, "next_page": null } }"""),
            "/v2/pages/landing-page/about/" => (200, $$"""{ "data": {{AboutPage}} }"""),
            "/v2/pages/landing-page/visit/" => (200, $$"""{ "data": {{ContactPage}} }"""),
            "/v2/commerce/products/" => (200, $$"""{ "data": [{{GiftCard}} }], "meta": { "count": 1, "previous_page": null, "next_page": null } }"""),
            "/v2/commerce/products/gift-card/" => (200, $$"""{ "data": {{GiftCard}} {{GiftCardSeo}} }"""),
            _ => null,
        };
        return site;
    }

    private static async Task<(string Html, HttpResponseMessage Res)> Get(StubSite site, string path)
    {
        var res = await site.Client().GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadAsStringAsync(), res);
    }

    private static string Head(string html) => html[..html.IndexOf("</head>", StringComparison.Ordinal)];

    private static string Footer(string html) => html[html.IndexOf("<footer class=\"site-footer\">", StringComparison.Ordinal)..];

    [GeneratedRegex(@"<script\b[^>]*\bsrc=""([^""]+)""")]
    private static partial Regex ScriptSrc();

    [GeneratedRegex(@"\son[a-z]+=", RegexOptions.IgnoreCase)]
    private static partial Regex InlineHandler();

    // --- footer ----------------------------------------------------------------------------------------------------

    [Fact]
    public async Task The_footer_lists_the_sites_profiles_with_names_and_rel_me_outside_the_loomwork_panel()
    {
        await using var site = Site(settings: ("LOOMWORK_DEMO", "true"));
        var (html, res) = await Get(site, "/privacy");
        var footer = Footer(html);
        var nav = footer.IndexOf("<nav class=\"lw-social lw-social--footer\" aria-label=\"Social media\">", StringComparison.Ordinal);
        Assert.True(nav > -1);
        // On a demo the made-up profiles lead to the demo notice (nothing answers at instagram.example); a real site links them
        Assert.Contains("<a class=\"lw-social__link\" href=\"/demo\" data-lw-network=\"instagram\">", footer);
        Assert.DoesNotContain("instagram.example", footer);
        await using (var real = Site())
            Assert.Contains("<a class=\"lw-social__link\" href=\"https://instagram.example/harbortable\" rel=\"me noopener\" data-lw-network=\"instagram\">", Footer((await Get(real, "/privacy")).Html));
        Assert.Contains("<span class=\"lw-social__label\">Instagram</span><span class=\"lw-social__handle\">@harbortable</span>", footer);
        Assert.Contains("<span class=\"lw-social__label\">Bluesky</span>", footer);
        Assert.Contains("href=\"mailto:hello@harbor.example\" rel=\"me noopener\" data-lw-network=\"email\"", footer);
        // in the site's own footer column, before the footer's legal line and the Loomwork demo panel after the footer
        Assert.True(nav < footer.IndexOf("footer__meta", StringComparison.Ordinal));
        var panel = footer.IndexOf("</footer>", StringComparison.Ordinal);
        Assert.True(footer.IndexOf("class=\"lw-demo-panel\"", StringComparison.Ordinal) > panel, "the Loomwork panel follows the footer");
        Assert.DoesNotContain("lw-social", footer[panel..]);
        // the stylesheet; no share script on a page without a share bar
        Assert.Matches("<link rel=\"stylesheet\" href=\"/css/social\\.css\\?v=[^\"]+\">", Head(html));
        Assert.DoesNotContain("lw-share.js", html);
        Assert.Equal(LightboxTests.StrictPolicy, res.Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task No_social_nav_and_no_stylesheet_when_the_site_has_no_profiles()
    {
        await using var site = Site(social: null);
        var (html, _) = await Get(site, "/privacy");
        Assert.DoesNotContain("lw-social", html);
        Assert.DoesNotContain("social.css", html);
        await using var empty = Site(social: "[]");
        Assert.DoesNotContain("lw-social", (await Get(empty, "/privacy")).Html);
    }

    // --- share bar -------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A_post_has_a_share_bar_after_the_body_with_the_canonical_url_and_the_deferred_script()
    {
        await using var site = Site(sharing: """{ "via": "@harbortable" }""");
        // requested on a tunnel host: the bar still shares the canonical URL
        var client = site.Client();
        client.DefaultRequestHeaders.Host = "abc123.tunnel.example";
        var res = await client.GetAsync("/blog/spring-menu");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var html = await res.Content.ReadAsStringAsync();

        var bar = Social.ShareBarHtml("https://harbor.example/blog/spring-menu", "The spring menu & more", "harbortable", Social.DefaultSharing.Networks);
        Assert.Contains(bar, html);
        Assert.Contains("data-url=\"https://harbor.example/blog/spring-menu\" data-title=\"The spring menu &amp; more\"", html);
        Assert.Contains("aria-label=\"Share on LinkedIn (opens in a new tab)\"", html);
        Assert.Contains("&amp;via=harbortable", html);
        Assert.DoesNotContain("tunnel.example", html[html.IndexOf("<main", StringComparison.Ordinal)..]);
        Assert.True(html.IndexOf("class=\"lw-share\"", StringComparison.Ordinal) > html.IndexOf("post__body", StringComparison.Ordinal));

        // one deferred same-origin script; no scripts from other origins, no inline handlers; the CSP is unchanged
        var head = Head(html);
        Assert.Contains("<script src=\"/lw-share.js\" defer></script>", head);
        Assert.Single(Regex.Matches(html, "lw-share\\.js"));
        Assert.All(ScriptSrc().Matches(html).Select(m => m.Groups[1].Value), src => Assert.StartsWith("/", src));
        Assert.DoesNotMatch(InlineHandler(), html);
        Assert.Matches("<link rel=\"stylesheet\" href=\"/css/social\\.css\\?v=[^\"]+\">", head);
        Assert.Equal(LightboxTests.StrictPolicy, res.Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task A_post_has_the_full_article_open_graph_set()
    {
        await using var site = Site();
        var head = Head((await Get(site, "/blog/spring-menu")).Html);
        foreach (var tag in new[]
        {
            "<link rel=\"canonical\" href=\"https://harbor.example/blog/spring-menu\">",
            "<meta property=\"og:title\" content=\"The spring menu &amp; more\">",
            "<meta property=\"og:description\" content=\"What&#39;s new.\">",
            "<meta property=\"og:url\" content=\"https://harbor.example/blog/spring-menu\">",
            "<meta property=\"og:type\" content=\"article\">",
            "<meta property=\"og:image\" content=\"https://img.example/spring.jpg\">",
            "<meta property=\"og:image:alt\" content=\"Asparagus on a plate\">",
            "<meta property=\"article:published_time\" content=\"2026-03-01T09:00:00.000Z\">",
            "<meta property=\"article:modified_time\" content=\"2026-03-02T09:00:00.000Z\">",
            "<meta property=\"article:author\" content=\"Ada Cook\">",
            "<meta property=\"article:section\" content=\"Menus\">",
            "<meta property=\"article:tag\" content=\"Spring\">",
            "<meta property=\"article:tag\" content=\"Seasonal\">",
            "<meta name=\"twitter:card\" content=\"summary_large_image\">",
            "<meta name=\"twitter:image:alt\" content=\"Asparagus on a plate\">",
        })
            Assert.Contains(tag, head);
        Assert.Single(Regex.Matches(head, "og:type"));
    }

    [Fact]
    public async Task Demo_titles_keep_the_article_tags()
    {
        await using var site = Site(settings: ("LOOMWORK_DEMO", "true"));
        var head = Head((await Get(site, "/blog/spring-menu")).Html);
        Assert.Contains("(Loomwork demo)", head);
        Assert.Contains("<meta property=\"article:section\" content=\"Menus\">", head);
    }

    [Fact]
    public async Task Posts_share_only_when_enabled_and_no_script_loads_without_a_bar()
    {
        await using var site = Site(sharing: """{ "enabled_on": ["items"] }""");
        var (html, _) = await Get(site, "/blog/spring-menu");
        Assert.DoesNotContain("lw-share", html);
    }

    [Fact]
    public async Task Collection_items_share_when_items_are_enabled_and_have_their_own_open_graph()
    {
        await using var off = Site();
        var (plain, _) = await Get(off, "/destinations/lisbon");
        Assert.DoesNotContain("lw-share", plain);
        var head = Head(plain);
        Assert.Contains("<meta property=\"og:title\" content=\"Lisbon\">", head);
        Assert.Contains("<meta property=\"og:image\" content=\"https://img.example/lisbon.jpg\">", head);
        Assert.Contains("<meta property=\"og:image:alt\" content=\"Yellow tram\">", head);
        Assert.Contains("<meta property=\"og:url\" content=\"https://harbor.example/destinations/lisbon\">", head);

        await using var on = Site(sharing: """{ "enabled_on": ["posts", "items"], "networks": ["x", "email"] }""");
        var (html, _) = await Get(on, "/destinations/lisbon");
        Assert.Contains(Social.ShareBarHtml("https://harbor.example/destinations/lisbon", "Lisbon", null, ["x", "email"]), html);
        Assert.Contains("<script src=\"/lw-share.js\" defer></script>", Head(html));
    }

    [Fact]
    public async Task Products_share_when_enabled_and_carry_product_open_graph_tags()
    {
        await using var site = Site(null, """{ "enabled_on": ["products"] }""", ("SITE_URL", "https://harbor.example"));
        var (html, _) = await Get(site, "/shop/gift-card");
        var head = Head(html);
        Assert.Contains("<meta property=\"og:type\" content=\"product\">", head);
        Assert.Contains("<meta property=\"product:price:amount\" content=\"50.00\">", head);
        Assert.Contains("<meta property=\"product:price:currency\" content=\"USD\">", head);
        Assert.Contains("<meta property=\"og:image\" content=\"https://img.example/gift.jpg\">", head);
        Assert.Contains("<meta property=\"og:image:alt\" content=\"Gift card\">", head);
        Assert.Contains("<meta name=\"twitter:card\" content=\"summary_large_image\">", head);
        // the canonical stays on this site (SITE_URL), and that is what the bar shares
        Assert.Contains("<link rel=\"canonical\" href=\"https://harbor.example/shop/gift-card\">", head);
        Assert.Contains("data-url=\"https://harbor.example/shop/gift-card\" data-title=\"Gift card\"", html);
        Assert.DoesNotContain("cms-preview.example", html);
        Assert.Contains("<script src=\"/lw-share.js\" defer></script>", head);
    }

    [Fact]
    public async Task Pages_share_when_pages_are_enabled()
    {
        await using var site = Site(sharing: """{ "enabled_on": ["pages"] }""");
        var (html, _) = await Get(site, "/about");
        Assert.Contains("data-url=\"https://harbor.example/about\" data-title=\"About us\"", html);
        await using var off = Site();
        Assert.DoesNotContain("lw-share", (await Get(off, "/about")).Html);
    }

    [Fact]
    public async Task Serves_the_shared_script_as_javascript()
    {
        await using var site = Site();
        var res = await site.Client().GetAsync("/lw-share.js");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("text/javascript", res.Content.Headers.ContentType!.MediaType);
        Assert.Contains("window.loomworkTrack('share', detail)", await res.Content.ReadAsStringAsync());
    }

    // --- social_links section ---------------------------------------------------------------------------------------

    [Fact]
    public async Task A_social_links_section_without_links_shows_the_sites_profiles()
    {
        await using var site = Site();
        var (html, _) = await Get(site, "/about");
        var main = html[html.IndexOf("<main", StringComparison.Ordinal)..html.IndexOf("</main>", StringComparison.Ordinal)];
        Assert.Contains("<section class=\"section section--social_links\" data-section=\"social_links\" id=\"follow\" aria-label=\"Follow along\">", main);
        Assert.Contains("<h2 class=\"section__heading\">Follow along</h2>", main);
        Assert.Contains("<nav class=\"lw-social lw-social--section\" aria-label=\"Follow along\">", main);
        Assert.Contains("href=\"https://instagram.example/harbortable\" rel=\"me noopener\"", main);
    }

    [Fact]
    public async Task A_social_links_section_renders_its_own_links_with_site_paths()
    {
        await using var site = Site(social: null);
        var (html, _) = await Get(site, "/visit");
        Assert.Contains("<nav class=\"lw-social lw-social--section\" aria-label=\"Elsewhere\">", html);
        Assert.Contains("<a class=\"lw-social__link\" href=\"https://mixcloud.example/hh\" rel=\"me noopener\" data-lw-network=\"mixcloud\">", html);
        Assert.Contains("<a class=\"lw-social__link\" href=\"/forms/newsletter\" data-lw-network=\"other\">", html);
        Assert.Contains("<span class=\"lw-social__label\">Join the newsletter</span>", html);
        Assert.DoesNotContain("lw-social--footer", html);
        Assert.Matches("<link rel=\"stylesheet\" href=\"/css/social\\.css\\?v=[^\"]+\">", Head(html));
    }

    [Fact]
    public async Task A_social_links_section_with_nothing_to_show_renders_nothing()
    {
        await using var site = Site(social: null);
        var (html, _) = await Get(site, "/about");
        Assert.DoesNotContain("section--social_links", html);
        Assert.DoesNotContain("lw-social", html);
    }
}
