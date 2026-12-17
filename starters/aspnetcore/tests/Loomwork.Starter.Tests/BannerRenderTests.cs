using System.Net;
using System.Text.Json.Nodes;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Notification banners (spec 061) in the page chrome, end to end against a fake API: placement under the demo bar and
/// above the header, scope, the head script and stylesheet, /lw-banners.js, the CSP, and the sample sets' banners.
/// </summary>
public sealed class BannerRenderTests
{
    private const string Mondays = """
    { "id": "mondays", "tone": "info", "title": "Closed Mondays", "message": "We rest on **Mondays**.", "scope": "site",
      "dismissible": false, "collapsible": true, "updated_at": "1" }
    """;

    private static StubSite Site(JsonNode? banners, string? nextChange = null, params (string, string?)[] settings)
    {
        var site = new StubSite(settings);
        var data = new JsonObject
        {
            ["name"] = "Harbor Table",
            ["base_url"] = "https://harbor.example",
            ["default_locale"] = "en",
            ["locales"] = new JsonArray("en"),
        };
        if (banners is not null) data["banners"] = banners.DeepClone();
        if (nextChange is not null) data["banners_next_change_at"] = nextChange;
        var body = new JsonObject { ["data"] = data }.ToJsonString();
        site.Api.Handle = (method, path, _) => method == "GET" && path.StartsWith("/v2/seo/site/") ? (200, body) : null;
        return site;
    }

    private static async Task<string> Page(StubSite site, string path)
    {
        var res = await site.Client().GetAsync(path);
        return await res.Content.ReadAsStringAsync();
    }

    [Fact]
    public async Task Renders_the_stack_under_the_demo_bar_and_above_the_header()
    {
        await using var site = Site(new JsonArray(JsonNode.Parse(Mondays)), null, ("LOOMWORK_DEMO", "true"));
        var res = await site.Client().GetAsync("/privacy");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var html = await res.Content.ReadAsStringAsync();
        var demo = html.IndexOf("class=\"demo-bar\"", StringComparison.Ordinal);
        var banners = html.IndexOf("<div class=\"lw-banners\" data-lw-banners=\"\" tabindex=\"-1\"><section class=\"lw-banner lw-banner--info\" role=\"region\" aria-label=\"Notice: Closed Mondays\"", StringComparison.Ordinal);
        var header = html.IndexOf("<header", StringComparison.Ordinal);
        Assert.True(demo > -1);
        Assert.True(banners > demo, "banners after the demo bar");
        Assert.True(header > banners, "header after the banners");
        Assert.Contains("We rest on <strong>Mondays</strong>.", html);

        // Exactly the shared markup
        var expected = Banners.BlockHtml(Banners.Active(new JsonArray(JsonNode.Parse(Mondays)), "/privacy", "en", DateTimeOffset.UtcNow));
        Assert.Contains(expected, html);

        // The script runs before the body (plain, not async/deferred) and the stylesheet is linked
        var head = html[..html.IndexOf("</head>", StringComparison.Ordinal)];
        Assert.Contains("<script src=\"/lw-banners.js\"></script>", head);
        Assert.Matches("<link rel=\"stylesheet\" href=\"/css/banners\\.css\\?v=[^\"]+\">", head);

        // No-JS: the buttons are in the markup (CSS hides them until html[data-lw-banners-js]); nothing inline
        Assert.Contains("data-lw-banner-toggle=\"\"", html);
        Assert.DoesNotContain("<style", html);
        Assert.DoesNotContain("role=\"alert\"", html);
        Assert.Equal(LightboxTests.StrictPolicy, res.Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task Renders_nothing_without_banners()
    {
        await using var site = Site(null);
        var html = await Page(site, "/privacy");
        Assert.DoesNotContain("lw-banners", html);
        Assert.DoesNotContain("banners.css", html);

        await using var ended = Site(JsonNode.Parse("""[ { "id": "gone", "message": "Gone", "ends_at": "2020-01-01T00:00:00Z" } ]"""));
        Assert.DoesNotContain("lw-banners", await Page(ended, "/privacy"));
    }

    [Fact]
    public async Task Critical_banners_are_alerts()
    {
        await using var site = Site(JsonNode.Parse("""[ { "id": "recall", "tone": "critical", "message": "Product recall" } ]"""));
        var html = await Page(site, "/privacy");
        Assert.Contains("<p class=\"lw-banner__text\" role=\"alert\">Product recall</p>", html);
    }

    [Fact]
    public async Task Serves_the_shared_script_as_javascript()
    {
        await using var site = Site(null);
        var res = await site.Client().GetAsync("/lw-banners.js");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("text/javascript", res.Content.Headers.ContentType!.MediaType);
        var body = await res.Content.ReadAsStringAsync();
        Assert.StartsWith("/* Loomwork notification banners (spec 061)", body);
        Assert.Contains("root.setAttribute('data-lw-banners-js', '');", body);
    }

    /// <summary>The sample sets' banners as the API would return them today (windows already applied).</summary>
    private static JsonArray SampleBanners(string sample)
    {
        var path = Path.Combine(SampleSet.RepoRoot(), "samples", sample, "content", "pack.json");
        var list = (JsonNode.Parse(File.ReadAllText(path))!["site"]!["banners"] as JsonArray)!.DeepClone().AsArray();
        foreach (var b in list.OfType<JsonObject>())
        {
            b.Remove("starts_at");
            b.Remove("ends_at");
        }
        return list;
    }

    [Fact]
    public async Task Harbor_Tables_banner_shows_on_reservations_only()
    {
        await using var site = Site(SampleBanners("harbor-table"));
        var reservations = await Page(site, "/reservations");
        Assert.Contains("aria-label=\"Notice: Closed Mondays\"", reservations);
        Assert.Contains("<a class=\"lw-banner__cta\" href=\"/private-dining\">Private dining</a>", reservations);
        Assert.Contains("data-lw-banner-collapsible=\"\"", reservations);
        Assert.DoesNotContain("data-lw-banner-dismissible", reservations);
        Assert.DoesNotContain("lw-banners", await Page(site, "/privacy"));
        Assert.DoesNotContain("lw-banners", await Page(site, "/"));
    }

    [Fact]
    public async Task Ember_and_Oaks_banner_is_site_wide_except_the_cart()
    {
        await using var site = Site(SampleBanners("ember-and-oak"));
        var home = await Page(site, "/privacy");
        Assert.Contains("aria-label=\"Notice: Holiday shipping\"", home);
        Assert.Contains("Order by <strong>22 December</strong>", home);
        Assert.Contains("data-lw-banner-dismissible=\"\"", home);
        Assert.DoesNotContain("lw-banners", await Page(site, "/shop/cart"));
    }

    [Fact]
    public async Task Relays_banner_is_a_warning_with_a_link_in_the_message()
    {
        await using var site = Site(SampleBanners("relay"));
        var html = await Page(site, "/privacy");
        Assert.Contains("aria-label=\"Warning: Scheduled maintenance\"", html);
        Assert.Contains("<a href=\"/changelog\">See the changelog</a>", html);
        Assert.DoesNotContain("<button type=\"button\" class=\"lw-banner__btn", html);
    }

    // --- cache ---------------------------------------------------------------------------------------------------

    [Fact]
    public void Site_settings_carry_the_banners_and_their_next_change()
    {
        var site = SiteInfo.Parse(JsonNode.Parse("""{ "name": "x", "banners": [ { "id": "a", "message": "m" } ], "banners_next_change_at": "2026-12-20T00:00:00.000Z" }"""));
        Assert.Single(site.Banners!.AsArray());
        Assert.Equal("2026-12-20T00:00:00.000Z", site.BannersNextChangeAt);
        Assert.Null(SiteInfo.Parse(JsonNode.Parse("{}")).BannersNextChangeAt);
    }

    [Fact]
    public async Task The_content_cache_expires_cached_site_settings_at_the_next_banner_change()
    {
        var clock = new ManualClock(DateTimeOffset.Parse("2026-12-17T12:00:00Z"));
#pragma warning disable CS0618 // ISystemClock: the clock MemoryCache reads on both .NET 8 and .NET 11
        using var memory = new Microsoft.Extensions.Caching.Memory.MemoryCache(new Microsoft.Extensions.Caching.Memory.MemoryCacheOptions { Clock = clock });
#pragma warning restore CS0618
        var cache = new ContentCache(memory, LaunchTests.Options());
        var loads = 0;
        Task<SiteInfo> Load() => cache.GetAsync("site", () =>
        {
            loads++;
            return Task.FromResult(SiteInfo.Parse(JsonNode.Parse("""{ "banners_next_change_at": "2026-12-17T12:00:30Z" }""")));
        }, s => Banners.CacheTtl(s.BannersNextChangeAt, TimeSpan.FromMinutes(5), clock.UtcNow));

        await Load();
        clock.UtcNow = clock.UtcNow.AddSeconds(29);
        await Load();
        Assert.Equal(1, loads);
        clock.UtcNow = clock.UtcNow.AddSeconds(2);
        await Load();
        Assert.Equal(2, loads);
    }

    [Fact]
    public void Output_cache_lifetime_stops_at_the_next_banner_change()
    {
        var now = DateTimeOffset.Parse("2026-12-17T12:00:00Z");
        var site = SiteInfo.Parse(JsonNode.Parse("""{ "banners_next_change_at": "2026-12-17T12:00:45Z" }"""));
        Assert.Equal(TimeSpan.FromSeconds(45), CmsCachePolicy.Lifetime(TimeSpan.FromMinutes(5), site, now));
        Assert.Equal(TimeSpan.FromMinutes(5), CmsCachePolicy.Lifetime(TimeSpan.FromMinutes(5), new SiteInfo(), now));
        Assert.Equal(TimeSpan.FromMinutes(5), CmsCachePolicy.Lifetime(TimeSpan.FromMinutes(5), null, now));
    }

#pragma warning disable CS0618
    private sealed class ManualClock(DateTimeOffset now) : Microsoft.Extensions.Internal.ISystemClock
#pragma warning restore CS0618
    {
        public DateTimeOffset UtcNow { get; set; } = now;
    }
}
