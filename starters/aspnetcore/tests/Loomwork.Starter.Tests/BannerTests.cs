using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Rendering;
using Loomwork.Starter.Theming;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Notification banners (spec 061): the C# port of the TypeScript core's banners.ts. Mirrors
/// starters/nextjs/tests/unit/banners.test.ts; the markup and colours are pinned to values the TypeScript core produced.
/// </summary>
public sealed class BannerTests
{
    private static readonly DateTimeOffset Now = DateTimeOffset.Parse("2026-12-17T12:00:00Z");

    private static JsonObject B(string over = "{}")
    {
        var o = new JsonObject { ["id"] = "x", ["message"] = "Hello", ["tone"] = "info", ["scope"] = "site", ["updated_at"] = "2026-12-01T00:00:00.000Z" };
        foreach (var (k, v) in JsonNode.Parse(over)!.AsObject()) o[k] = v?.DeepClone();
        return o;
    }

    private static string[] Ids(JsonArray list, string path = "/", string? locale = "en") =>
        Banners.Active(list, path, locale, Now).Select(b => b.Id).ToArray();

    // --- selection -----------------------------------------------------------------------------------------------

    [Fact]
    public void Shows_banners_inside_their_window_only()
    {
        var list = new JsonArray(
            B("""{ "id": "open" }"""),
            B("""{ "id": "live", "starts_at": "2026-12-01T00:00:00Z", "ends_at": "2026-12-31T00:00:00Z" }"""),
            B("""{ "id": "future", "starts_at": "2026-12-20T00:00:00Z" }"""),
            B("""{ "id": "past", "ends_at": "2026-12-17T12:00:00Z" }"""),
            B("""{ "id": "starts-now", "starts_at": "2026-12-17T12:00:00Z" }"""),
            B("""{ "id": "bad-dates", "starts_at": "not a date", "ends_at": "" }"""));
        Assert.Equal(["open", "live", "starts-now", "bad-dates"], Ids(list));
    }

    [Fact]
    public void Respects_scope_exact_paths_prefixes_and_exclusions()
    {
        var list = new JsonArray(
            B("""{ "id": "site", "exclude_paths": ["/checkout", "/shop/*"] }"""),
            B("""{ "id": "reservations", "scope": "pages", "paths": ["/reservations"] }"""),
            B("""{ "id": "blog", "scope": "pages", "paths": ["/blog/*"] }"""));
        Assert.Equal(["site"], Ids(list, "/"));
        Assert.Equal(["site", "reservations"], Ids(list, "/reservations/"));
        Assert.Equal(["site"], Ids(list, "/reservations/private"));
        Assert.Equal(["site", "blog"], Ids(list, "/blog"));
        Assert.Equal(["site", "blog"], Ids(list, "/blog/roasting?x=1"));
        Assert.Equal(["site"], Ids(list, "/blogroll"));
        Assert.Empty(Ids(list, "/checkout"));
        Assert.Empty(Ids(list, "/shop/beans"));
    }

    [Fact]
    public void Matches_path_rules()
    {
        Assert.True(Banners.PathMatches("/", "/"));
        Assert.False(Banners.PathMatches("/", "/about"));
        Assert.True(Banners.PathMatches("/*", "/anything/here"));
        Assert.True(Banners.PathMatches("/shop/", "/shop"));
        Assert.Equal("/", Banners.NormalizePath(""));
        Assert.Equal("/a", Banners.NormalizePath("a//"));
        Assert.Equal("/", Banners.NormalizePath("///#x"));
    }

    [Fact]
    public void Limits_banners_to_their_locales_and_uses_localized_text()
    {
        var list = new JsonArray(
            B("""{ "id": "all", "translations": { "fr": { "message": "Bonjour", "title": "Avis", "link": { "label": "Voir", "url": "/fr/voir" } } } }"""),
            B("""{ "id": "en-only", "locales": ["en"] }"""),
            B("""{ "id": "fr-only", "locales": ["fr"] }"""));
        Assert.Equal(["all", "en-only"], Ids(list, "/", "en"));
        Assert.Equal(["all", "en-only"], Ids(list, "/", "en-GB"));
        Assert.Equal(["all", "fr-only"], Ids(list, "/", "fr"));
        Assert.Equal(["all", "en-only", "fr-only"], Ids(list, "/", null));
        var fr = Banners.Active(list, "/", "fr", Now)[0];
        Assert.Equal(("Bonjour", "Avis", new BannerLink("Voir", "/fr/voir")), (fr.Message, fr.Title, fr.Link));
        // fr-CA falls back to fr; a translation's explicit null title removes the title
        var ca = Banners.Active(new JsonArray(B("""{ "title": "T", "translations": { "fr": { "title": null } } }""")), "/", "fr-CA", Now)[0];
        Assert.Null(ca.Title);
        Assert.Equal("Hello", ca.Message);
    }

    [Fact]
    public void Keys_each_banner_by_id_and_updated_at_normalises_fields_and_skips_malformed_ones()
    {
        var list = JsonNode.Parse("""[ { "message": "no id" }, null, "x", { "id": "", "message": "m" }, { "id": "blank", "message": "   " }, { "id": 5, "message": "m" } ]""")!.AsArray();
        list.Insert(0, B("""{ "id": "a", "tone": "party", "link": { "label": "x", "url": "javascript:alert(1)" } }"""));
        var all = Banners.Active(list, "/", null, Now);
        Assert.Single(all);
        Assert.Equal(new Banner("a", "a@2026-12-01T00:00:00.000Z", "info", null, "Hello", null, false, false), all[0]);
        Assert.Empty(Banners.Active(null, "/", null, Now));
        Assert.Empty(Banners.Active(new JsonObject(), "/", null, Now));
        Assert.Equal("x@", Banners.Active(new JsonArray(new JsonObject { ["id"] = "x", ["message"] = "m" }), "/", null, Now)[0].Key);
    }

    [Fact]
    public void Shows_at_most_ten_banners_and_only_flags_set_to_true()
    {
        var list = new JsonArray(Enumerable.Range(0, 12).Select(i => (JsonNode)B($$"""{ "id": "b{{i}}", "dismissible": "yes", "collapsible": true }""")).ToArray());
        var all = Banners.Active(list, "/", null, Now);
        Assert.Equal(10, all.Count);
        Assert.False(all[0].Dismissible);
        Assert.True(all[0].Collapsible);
    }

    [Fact]
    public void Refuses_unsafe_link_urls()
    {
        Assert.True(Banners.IsSafeUrl("/shop"));
        Assert.True(Banners.IsSafeUrl("https://e.example/?a=1"));
        Assert.False(Banners.IsSafeUrl("//evil.example"));
        Assert.False(Banners.IsSafeUrl("http://e.example"));
        Assert.False(Banners.IsSafeUrl("javascript:alert(1)"));
        Assert.False(Banners.IsSafeUrl("/a b"));
        Assert.False(Banners.IsSafeUrl("/a\n"));
        Assert.False(Banners.IsSafeUrl(null));
    }

    // --- cache helpers -------------------------------------------------------------------------------------------

    [Fact]
    public void Caps_a_cache_lifetime_at_the_next_banner_change()
    {
        var next = Now.AddSeconds(30).ToString("O");
        Assert.Equal(TimeSpan.FromSeconds(30), Banners.CacheTtl(next, TimeSpan.FromMinutes(5), Now));
        Assert.Equal(TimeSpan.FromSeconds(10), Banners.CacheTtl(next, TimeSpan.FromSeconds(10), Now));
        Assert.Equal(TimeSpan.FromMinutes(5), Banners.CacheTtl(null, TimeSpan.FromMinutes(5), Now));
        Assert.Equal(TimeSpan.FromMinutes(5), Banners.CacheTtl("garbage", TimeSpan.FromMinutes(5), Now));
        Assert.Equal(TimeSpan.FromSeconds(1), Banners.CacheTtl(Now.AddMilliseconds(-5).ToString("O"), TimeSpan.FromMinutes(5), Now));
    }

    [Fact]
    public void Knows_when_fetched_settings_are_past_their_next_change()
    {
        var next = Now.AddSeconds(30).ToString("O");
        Assert.False(Banners.Outdated(next, Now));
        Assert.True(Banners.Outdated(next, Now.AddSeconds(30)));
        Assert.False(Banners.Outdated(null, Now));
    }

    // --- markup --------------------------------------------------------------------------------------------------

    private static IReadOnlyList<Banner> View(string over = "{}") => Banners.Active(new JsonArray(B(over)), "/", null, Now);

    [Fact]
    public void Escapes_text_and_renders_bold_and_safe_links_only()
    {
        Assert.Equal(
            "&lt;b&gt;x&lt;/b&gt; <strong>bold</strong> <a href=\"/visit\">visit</a> bad <a href=\"https://e.example/?a=1&amp;b=2\">ext</a>",
            Banners.MessageHtml("<b>x</b> **bold** [visit](/visit) [bad](javascript:void0) [ext](https://e.example/?a=1&b=2)"));
    }

    [Fact]
    public void Is_a_labelled_region_and_only_critical_banners_are_alerts()
    {
        var info = Banners.Html(View("""{ "title": "Holidays" }"""));
        Assert.Contains("role=\"region\" aria-label=\"Notice: Holidays\"", info);
        Assert.DoesNotContain("role=\"alert\"", info);
        var critical = Banners.Html(View("""{ "tone": "critical", "title": "Recall" }"""));
        Assert.Contains("aria-label=\"Important notice: Recall\"", critical);
        Assert.Contains("<p class=\"lw-banner__text\" role=\"alert\">", critical);
        Assert.DoesNotContain("role=\"alert\"", Banners.Html(View("""{ "tone": "warning" }""")));
    }

    [Fact]
    public void Renders_real_buttons_only_when_the_banner_can_be_dismissed_or_collapsed()
    {
        Assert.DoesNotContain("<button", Banners.Html(View()));
        var both = Banners.Html(View("""{ "title": "Mondays", "dismissible": true, "collapsible": true }"""));
        Assert.Contains("data-lw-banner-dismissible=\"\"", both);
        Assert.Contains("<button type=\"button\" class=\"lw-banner__btn lw-banner__toggle\" data-lw-banner-toggle=\"\" aria-expanded=\"true\" aria-controls=\"lw-banner-0-body\" aria-label=\"Collapse: Mondays\"", both);
        Assert.Contains("aria-label=\"Dismiss: Mondays\"", both);
        Assert.Contains("<p class=\"lw-banner__collapsed\">Mondays</p>", both);
    }

    [Fact]
    public void Renders_the_call_to_action_and_the_stack()
    {
        var html = Banners.BlockHtml(View("""{ "link": { "label": "Order", "url": "/shop" } }"""));
        Assert.StartsWith("<div class=\"lw-banners\" data-lw-banners=\"\" tabindex=\"-1\"><section class=\"lw-banner lw-banner--info\"", html);
        Assert.Contains("<a class=\"lw-banner__cta\" href=\"/shop\">Order</a>", html);
        Assert.Equal("", Banners.BlockHtml([]));
    }

    [Fact]
    public void Labels_the_collapsed_bar_with_the_title_or_the_first_words()
    {
        Assert.Equal("Scheduled maintenance on Sunday from two until four…",
            Banners.CollapsedLabel(null, "Scheduled **maintenance** on Sunday from two until four in the morning UTC"));
        Assert.Equal("Closed", Banners.CollapsedLabel("Closed", "x"));
        Assert.Equal("See the changelog", Banners.PlainText("See [the changelog](/changelog)"));
    }

    /// <summary>The input and output below were produced by the TypeScript core (bannersBlockHtml(activeBanners(...))).</summary>
    [Fact]
    public void Markup_is_identical_to_the_typescript_core()
    {
        var list = JsonNode.Parse("""
        [
          { "id": "mondays", "message": "We rest on **Mondays**. [Book](/reservations?a=1&b=2) <now>", "title": "Closed \"Mondays\"", "tone": "warning", "scope": "site", "dismissible": true, "collapsible": true, "link": { "label": "Hours & more", "url": "/hours" }, "updated_at": "2026-12-01T00:00:00.000Z" },
          { "id": "recall", "message": "Scheduled maintenance on Sunday from two until four in the morning UTC", "tone": "critical", "scope": "site", "collapsible": true },
          { "id": "plain", "message": "Hello", "tone": "success" }
        ]
        """);
        Assert.Equal(ExpectedHtml, Banners.BlockHtml(Banners.Active(list, "/", "en", Now)));
    }

    private const string ExpectedHtml =
        """<div class="lw-banners" data-lw-banners="" tabindex="-1"><section class="lw-banner lw-banner--warning" role="region" aria-label="Warning: Closed &quot;Mondays&quot;" data-lw-banner-key="mondays@2026-12-01T00:00:00.000Z" data-lw-banner-id="mondays" data-lw-banner-tone="warning" data-lw-banner-dismissible="" data-lw-banner-collapsible=""><div class="lw-banner__inner"><span class="lw-banner__icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg></span><div class="lw-banner__body" id="lw-banner-0-body"><p class="lw-banner__text"><strong class="lw-banner__title">Closed &quot;Mondays&quot;</strong> We rest on <strong>Mondays</strong>. <a href="/reservations?a=1&amp;b=2">Book</a> &lt;now&gt;</p><a class="lw-banner__cta" href="/hours">Hours &amp; more</a></div><p class="lw-banner__collapsed">Closed &quot;Mondays&quot;</p><div class="lw-banner__actions"><button type="button" class="lw-banner__btn lw-banner__toggle" data-lw-banner-toggle="" aria-expanded="true" aria-controls="lw-banner-0-body" aria-label="Collapse: Closed &quot;Mondays&quot;" data-label-collapse="Collapse: Closed &quot;Mondays&quot;" data-label-expand="Expand: Closed &quot;Mondays&quot;"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 15 6-6 6 6"/></svg></button><button type="button" class="lw-banner__btn lw-banner__dismiss" data-lw-banner-dismiss="" aria-label="Dismiss: Closed &quot;Mondays&quot;"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div></div></section><section class="lw-banner lw-banner--critical" role="region" aria-label="Important notice" data-lw-banner-key="recall@" data-lw-banner-id="recall" data-lw-banner-tone="critical" data-lw-banner-collapsible=""><div class="lw-banner__inner"><span class="lw-banner__icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z"/><path d="M12 8v4M12 16h.01"/></svg></span><div class="lw-banner__body" id="lw-banner-1-body"><p class="lw-banner__text" role="alert">Scheduled maintenance on Sunday from two until four in the morning UTC</p></div><p class="lw-banner__collapsed">Scheduled maintenance on Sunday from two until four…</p><div class="lw-banner__actions"><button type="button" class="lw-banner__btn lw-banner__toggle" data-lw-banner-toggle="" aria-expanded="true" aria-controls="lw-banner-1-body" aria-label="Collapse: Scheduled maintenance on Sunday from two…" data-label-collapse="Collapse: Scheduled maintenance on Sunday from two…" data-label-expand="Expand: Scheduled maintenance on Sunday from two…"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 15 6-6 6 6"/></svg></button></div></div></section><section class="lw-banner lw-banner--success" role="region" aria-label="Notice" data-lw-banner-key="plain@" data-lw-banner-id="plain" data-lw-banner-tone="success"><div class="lw-banner__inner"><span class="lw-banner__icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/></svg></span><div class="lw-banner__body" id="lw-banner-2-body"><p class="lw-banner__text">Hello</p></div></div></section></div>""";

    // --- the shared browser files --------------------------------------------------------------------------------

    private static string StarterFile(params string[] parts) =>
        Path.Combine([SampleSet.RepoRoot(), "starters", "aspnetcore", "src", "Loomwork.Starter", "wwwroot", .. parts]);

    private static string CoreFile(string name) => Path.Combine(SampleSet.RepoRoot(), "starters", "nextjs", "src", "lib", "loomwork", name);

    [Fact]
    public void The_browser_script_is_the_typescript_cores_banner_script()
    {
        var core = CoreFile("banners.ts");
        Assert.SkipUnless(File.Exists(core), "the TypeScript core is not in this checkout");
        var ts = File.ReadAllText(core);
        var prefix = Regex.Match(ts, @"export const BANNER_STORAGE_PREFIX = '([^']*)';").Groups[1].Value;
        var m = Regex.Match(ts, @"export const BANNER_SCRIPT = `(.*?)`;", RegexOptions.Singleline);
        Assert.True(m.Success);
        var expected = m.Groups[1].Value.Replace("${BANNER_STORAGE_PREFIX}", prefix);
        Assert.DoesNotContain("${", expected);
        Assert.Equal(expected, File.ReadAllText(StarterFile("lw-banners.js")));
        Assert.Equal("/lw-banners.js", Banners.ScriptPath);
    }

    [Fact]
    public void The_stylesheet_is_the_typescript_cores_banners_css()
    {
        var core = CoreFile("banners.css");
        Assert.SkipUnless(File.Exists(core), "the TypeScript core is not in this checkout");
        Assert.Equal(File.ReadAllText(core), File.ReadAllText(StarterFile("css", "banners.css")));
    }

    // --- colours -------------------------------------------------------------------------------------------------

    /// <summary>bannerTokens(light) and bannerTokens(dark) from theme.ts for every sample theme: info, success, warning, critical × bg, fg, accent.</summary>
    private static readonly Dictionary<string, (string Light, string Dark)> TsBannerTokens = new()
    {
        ["ember-and-oak"] = ("#edd9ca #2b1a12 #b8501c #d8dfce #2b1a12 #1f7a3a #ebd6c3 #2b1a12 #b45309 #b3261e #ffffff #ffffff", "#362115 #f6efe6 #e07a45 #1b2113 #f6efe6 #1f7a3a #331c0c #f6efe6 #b45309 #bc281f #ffffff #ffffff"),
        ["halcyon-hart"] = ("#eed4e9 #120f1c #c2187e #d7e2df #120f1c #1f7a3a #ebd9d3 #120f1c #b45309 #b3261e #ffffff #ffffff", "#2a0e23 #f4f0ff #ff3dae #0a1612 #f4f0ff #1f7a3a #23120c #f4f0ff #b45309 #b3261e #ffffff #ffffff"),
        ["harbor-table"] = ("#e5dfd0 #0e1a2b #8c6d2e #d6e0d1 #0e1a2b #1f7a3a #ead8c6 #0e1a2b #b45309 #b3261e #ffffff #ffffff", "#26282a #f3ebdd #c9a45c #0e2225 #f3ebdd #1f7a3a #261e1e #f3ebdd #b45309 #bc281f #ffffff #ffffff"),
        ["loomwork-site"] = ("#dcdcea #15172b #3b4cca #d8e3d6 #15172b #1f7a3a #ebdaca #15172b #b45309 #b3261e #ffffff #ffffff", "#252849 #f4f4f8 #8a97ff #16242d #f4f4f8 #207c3b #2e2026 #f4f4f8 #b45309 #c02920 #ffffff #ffffff"),
        ["northlight-studio"] = ("#dddddd #0a0a0a #0a0a0a #e0ece3 #0a0a0a #1f7a3a #f3e3d8 #0a0a0a #b45309 #b3261e #ffffff #ffffff", "#2c2c2c #fafafa #fafafa #0d1a11 #fafafa #1f7a3a #25160a #fafafa #b45309 #b3261e #ffffff #ffffff"),
        ["relay"] = ("#e8e8f9 #16152b #5b5bd6 #e0ece3 #16152b #1f7a3a #f3e3d8 #16152b #b45309 #b3261e #ffffff #ffffff", "#201f3a #f2f2ff #8c8cf5 #101c20 #f2f2ff #1f7a3a #291819 #f2f2ff #b45309 #b7271f #ffffff #ffffff"),
        ["volta"] = ("#f7e6dd #17181c #c94a0f #e0ece3 #17181c #1f7a3a #f3e3d8 #17181c #b45309 #b3261e #ffffff #ffffff", "#311f19 #f4f5f7 #ff7a3d #111f18 #f4f5f7 #1f7a3a #291b11 #f4f5f7 #b45309 #b7271f #ffffff #ffffff"),
        ["wayfarer-journal"] = ("#dae6e4 #141414 #0f6e6e #dce8dd #141414 #1f7a3a #f0dfd1 #141414 #b45309 #b3261e #ffffff #ffffff", "#1b2a29 #f1efea #4fb3b3 #142218 #f1efea #1f7a3a #2c1e11 #f1efea #b45309 #bc281f #ffffff #ffffff"),
    };

    public static TheoryData<string> ThemedSamples() => new(TsBannerTokens.Keys);

    [Theory]
    [MemberData(nameof(ThemedSamples))]
    public void Banner_colours_match_theme_ts_and_meet_AA(string sample)
    {
        Assert.SkipUnless(File.Exists(Path.Combine(SampleSet.RepoRoot(), "samples", sample, "content", "pack.json")), "sample not in this checkout");
        var t = SiteTheme.Resolve(ThemeTests.SampleTheme(sample))!;
        foreach (var (palette, expected) in new[] { (t.Light, TsBannerTokens[sample].Light), (t.Dark, TsBannerTokens[sample].Dark) })
        {
            var tokens = SiteTheme.BannerTokens(palette).ToDictionary(p => p.Key, p => p.Value);
            Assert.Equal(expected, string.Join(' ', SiteTheme.BannerTokens(palette).Select(p => p.Value)));
            foreach (var tone in Banners.Tones)
            {
                var bg = tokens[$"--lw-banner-{tone}-bg"];
                Assert.True(SiteTheme.ContrastRatio(tokens[$"--lw-banner-{tone}-fg"], bg) >= 4.5, $"{sample} {tone} text");
                Assert.True(SiteTheme.ContrastRatio(tokens[$"--lw-banner-{tone}-accent"], bg) >= 3, $"{sample} {tone} accent");
            }
            // themeTokens includes them, after the palette tokens
            var all = SiteTheme.Tokens(palette);
            Assert.Equal(SiteTheme.BannerTokens(palette), all.TakeLast(12));
        }
    }
}
