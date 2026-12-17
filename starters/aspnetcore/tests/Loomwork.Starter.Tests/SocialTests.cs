using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Social links and sharing (spec 062): the C# port of the TypeScript core's social.ts. Mirrors
/// starters/nextjs/tests/unit/social.test.ts; Fixtures/social-ts.json holds markup the TypeScript core produced.
/// </summary>
public sealed class SocialTests
{
    private static JsonNode J(string json) => JsonNode.Parse(json)!;

    // --- socialLinks -----------------------------------------------------------------------------------------------

    [Fact]
    public void Keeps_known_networks_safe_urls_and_defaults_the_label_to_the_network_name()
    {
        var links = Social.SocialLinks(J("""
        [
          { "network": "instagram", "url": "https://instagram.example/halcyonhart", "handle": "@halcyonhart" },
          { "network": "email", "url": "mailto:hello@halcyonhart.example" },
          { "network": "myspace", "url": "https://myspace.example/x", "label": "Old page" },
          { "network": "x", "url": "http://x.com/insecure" },
          { "network": "other", "url": "javascript:alert(1)" },
          { "network": "email", "url": "https://not-mail.example" },
          { "network": "linkedin", "url": "/about" }
        ]
        """));
        Assert.Equal(
        [
            new SocialLink("instagram", "https://instagram.example/halcyonhart", "Instagram", "@halcyonhart"),
            new SocialLink("email", "mailto:hello@halcyonhart.example", "Email", null),
            new SocialLink("other", "https://myspace.example/x", "Old page", null),
        ], links);
    }

    [Fact]
    public void Reads_the_older_platform_field_and_allows_site_paths_in_a_section_list()
    {
        var links = Social.SocialLinks(J("""[ { "platform": "mixcloud", "label": "Mixes", "url": "https://mixcloud.example/hh" }, { "platform": "newsletter", "label": "Newsletter", "url": "/forms/newsletter" } ]"""), allowPaths: true);
        Assert.Equal([("mixcloud", "https://mixcloud.example/hh"), ("other", "/forms/newsletter")], links.Select(l => (l.Network, l.Url)));
        Assert.Empty(Social.SocialLinks(J("""[ { "platform": "other", "label": "x", "url": "//evil.example" } ]"""), allowPaths: true));
        Assert.Empty(Social.SocialLinks(J("""[ { "platform": "other", "url": "/forms/newsletter" } ]""")));
    }

    [Fact]
    public void Caps_the_list_at_12_and_ignores_anything_that_is_not_a_list()
    {
        var many = new JsonArray(Enumerable.Range(0, 20).Select(i => (JsonNode?)new JsonObject { ["network"] = "other", ["url"] = $"https://a.example/{i}" }).ToArray());
        Assert.Equal(12, Social.SocialLinks(many).Count);
        Assert.Empty(Social.SocialLinks(null));
        Assert.Empty(Social.SocialLinks(J("""{ "network": "x" }""")));
        Assert.Empty(Social.SocialLinks(J("""[ "https://a.example", null, 3, { "network": "x", "url": 5 } ]""")));
    }

    [Fact]
    public void Has_a_name_and_an_icon_for_every_network()
    {
        foreach (var n in Social.SocialNetworks)
        {
            Assert.False(string.IsNullOrEmpty(Social.NetworkNames[n]), n);
            if (n != "other") Assert.True(SocialIcons.Icons.ContainsKey(n), n);
        }
        foreach (var n in Social.ShareNetworks) Assert.True(SocialIcons.Icons.ContainsKey(n) && Social.NetworkNames.ContainsKey(n), n);
    }

    // --- socialLinksHtml -------------------------------------------------------------------------------------------

    [Fact]
    public void Renders_a_labelled_nav_with_icon_and_label_links_and_rel_me_on_profiles()
    {
        var links = Social.SocialLinks(J("""
        [ { "network": "instagram", "url": "https://instagram.example/a?b=1&c=2", "handle": "@a<b" },
          { "network": "other", "url": "/forms/newsletter", "label": "Newsletter" } ]
        """), allowPaths: true);
        var html = Social.SocialLinksHtml(links, className: "lw-social--footer");
        Assert.StartsWith("<nav class=\"lw-social lw-social--footer\" aria-label=\"Social media\">", html);
        Assert.Contains("href=\"https://instagram.example/a?b=1&amp;c=2\" rel=\"me noopener\"", html);
        Assert.Contains("<span class=\"lw-social__label\">Instagram</span>", html);
        Assert.Contains("<span class=\"lw-social__handle\">@a&lt;b</span>", html);
        Assert.Contains("<a class=\"lw-social__link\" href=\"/forms/newsletter\" data-lw-network=\"other\">", html);
        Assert.Contains("aria-hidden=\"true\"", html);
        Assert.DoesNotContain("<script", html);
        Assert.Equal("", Social.SocialLinksHtml([]));
    }

    // --- sharing ---------------------------------------------------------------------------------------------------

    [Fact]
    public void Fills_sharing_defaults_and_drops_unknown_values()
    {
        var d = Social.ResolveSharing(null);
        Assert.Equal(["x", "linkedin", "facebook", "bluesky", "email"], d.Networks);
        Assert.Equal(["posts"], d.EnabledOn);
        Assert.Null(d.Via);
        var s = Social.ResolveSharing(J("""{ "networks": ["bluesky", "myspace", "bluesky"], "enabled_on": ["posts", "items", "all"], "via": "@halcyonhart" }"""));
        Assert.Equal(["bluesky"], s.Networks);
        Assert.Equal(["posts", "items"], s.EnabledOn);
        Assert.Equal("halcyonhart", s.Via);
        Assert.Null(Social.ResolveSharing(J("""{ "via": "not a handle" }""")).Via);
        Assert.Equal(d.Networks, Social.ResolveSharing(J("[1]")).Networks);
        Assert.Empty(Social.ResolveSharing(J("""{ "enabled_on": [] }""")).EnabledOn);
    }

    [Fact]
    public void Enables_the_bar_per_page_kind()
    {
        Assert.True(Social.ShareEnabled(Social.ResolveSharing(null), "posts"));
        Assert.False(Social.ShareEnabled(Social.ResolveSharing(null), "items"));
        Assert.True(Social.ShareEnabled(Social.ResolveSharing(J("""{ "enabled_on": ["items"] }""")), "items"));
    }

    [Fact]
    public void Shares_the_canonical_url_else_base_url_plus_the_path_never_the_request_url()
    {
        Assert.Equal("https://dj.example/blog/a", Social.ShareUrl("https://dj.example/blog/a", null, "https://other.example", "/blog/a"));
        Assert.Equal("https://dj.example/blog/a", Social.ShareUrl(null, null, "https://dj.example/", "/blog/a"));
        Assert.Equal("https://dj.example/", Social.ShareUrl(null, null, "https://dj.example", "/"));
        Assert.Equal("https://dj.example/og", Social.ShareUrl("/blog/a", "https://dj.example/og", null, "/blog/a"));
        Assert.Equal("https://dj.example/blog/a", Social.ShareUrl(null, null, "https://dj.example", "blog/a"));
        Assert.Null(Social.ShareUrl("/blog/a", null, null, "/blog/a"));
        Assert.Null(Social.ShareUrl(null, null, "dj.example", "/blog/a"));
    }

    [Fact]
    public void Builds_share_links_on_the_server_for_each_network()
    {
        const string url = "https://dj.example/blog/a b?x=1&y=2";
        var links = Social.ShareLinks(url, "Mixes & more", "halcyonhart", ["x", "linkedin", "facebook", "bluesky", "threads", "whatsapp", "reddit", "email"]);
        var e = (string s) => Uri.EscapeDataString(s); // the same as encodeURIComponent for these inputs
        Assert.Equal(
        [
            $"https://x.com/intent/post?url={e(url)}&text={e("Mixes & more")}&via=halcyonhart",
            $"https://www.linkedin.com/sharing/share-offsite/?url={e(url)}",
            $"https://www.facebook.com/sharer/sharer.php?u={e(url)}",
            $"https://bsky.app/intent/compose?text={e($"Mixes & more {url}")}",
            $"https://www.threads.net/intent/post?text={e($"Mixes & more {url}")}",
            $"https://wa.me/?text={e($"Mixes & more {url}")}",
            $"https://www.reddit.com/submit?url={e(url)}&title={e("Mixes & more")}",
            $"mailto:?subject={e("Mixes & more")}&body={e($"Mixes & more\n\n{url}")}",
        ], links.Select(l => l.Href));
        Assert.Equal(["X", "LinkedIn", "Facebook", "Bluesky", "Threads", "WhatsApp", "Reddit", "Email"], links.Select(l => l.Label));
        Assert.Equal(["x", "linkedin", "facebook", "bluesky", "email"], Social.ShareLinks(url, "t").Select(l => l.Network));
    }

    [Theory]
    [InlineData("a b&c=d/é", "a%20b%26c%3Dd%2F%C3%A9")]
    [InlineData("it's (new)! *~-_.", "it's%20(new)!%20*~-_.")]
    [InlineData("🎧\n#?", "%F0%9F%8E%A7%0A%23%3F")]
    public void Encodes_like_encodeURIComponent(string input, string expected) =>
        Assert.Equal(expected, Social.EncodeUriComponent(input));

    // --- shareBarHtml ----------------------------------------------------------------------------------------------

    [Fact]
    public void The_share_bar_is_a_labelled_section_with_named_links_that_open_in_a_new_tab_except_email()
    {
        var html = Social.ShareBarHtml("https://dj.example/blog/a", "A \"quoted\" <title>", networks: ["x", "email"]);
        Assert.Contains("<section class=\"lw-share\" aria-labelledby=\"lw-share-title\" data-lw-share data-url=\"https://dj.example/blog/a\" data-title=\"A &quot;quoted&quot; &lt;title&gt;\">", html);
        Assert.Contains("<h2 class=\"lw-share__title\" id=\"lw-share-title\">Share</h2>", html);
        Assert.Contains("target=\"_blank\" rel=\"noopener noreferrer\" aria-label=\"Share on X (opens in a new tab)\"", html);
        Assert.Matches("<a class=\"lw-share__link\" href=\"mailto:[^\"]+\" aria-label=\"Share by email\"", html);
        Assert.Contains("role=\"status\"", html);
        // copy and native share are hidden until the script finds support; no inline script or handlers
        Assert.Contains("<li data-lw-share-copy-item hidden><button type=\"button\" class=\"lw-share__link\" data-lw-share-copy>", html);
        Assert.Contains("<li data-lw-share-native-item hidden>", html);
        Assert.DoesNotMatch(new Regex(@"<script|\son[a-z]+=", RegexOptions.IgnoreCase), html);
        // only the share endpoints
        Assert.All(Regex.Matches(html, "href=\"([^\"]+)\"").Select(m => m.Groups[1].Value),
            h => Assert.Matches(@"^(https://x\.com/intent/post\?|mailto:\?)", h));
    }

    [Fact]
    public void Icons_are_decorative_inline_svg_in_currentColor()
    {
        Assert.Matches("^<svg class=\"lw-icon\" viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"M", SocialIcons.Svg("x"));
        Assert.Contains("stroke=\"currentColor\"", SocialIcons.Svg("email"));
        Assert.Equal(SocialIcons.Svg("link"), SocialIcons.Svg("unknown"));
    }

    // --- byte for byte with the TypeScript core --------------------------------------------------------------------

    private static JsonObject Fixture() =>
        JsonNode.Parse(File.ReadAllText(Path.Combine(SampleSet.RepoRoot(), "starters", "aspnetcore", "tests", "Loomwork.Starter.Tests", "Fixtures", "social-ts.json")))!.AsObject();

    [Fact]
    public void Markup_is_identical_to_the_typescript_core()
    {
        var f = Fixture();
        Assert.Equal((string)f["links_html"]!, Social.SocialLinksHtml(Social.SocialLinks(f["profiles"], allowPaths: true), className: "lw-social--footer"));
        Assert.Equal((string)f["links_html_no_paths"]!, Social.SocialLinksHtml(Social.SocialLinks(f["profiles"]), "Elsewhere", "lw-social--section"));
        var bar = f["bar"]!;
        Assert.Equal((string)f["bar_html"]!, Social.ShareBarHtml((string)bar["url"]!, (string)bar["title"]!, (string?)bar["via"],
            bar["networks"]!.AsArray().Select(n => (string)n!).ToList()));
        Assert.Equal((string)f["bar_html_defaults"]!, Social.ShareBarHtml("https://dj.example/", "Home", heading: "Pass it on", id: "x-share"));
        var resolved = Social.ResolveSharing(f["sharing"]);
        var expected = f["resolved_sharing"]!;
        Assert.Equal(expected["networks"]!.AsArray().Select(n => (string)n!), resolved.Networks);
        Assert.Equal(expected["enabled_on"]!.AsArray().Select(n => (string)n!), resolved.EnabledOn);
        Assert.Equal((string?)expected["via"], resolved.Via);
    }

    private static string StarterFile(params string[] parts) =>
        Path.Combine([SampleSet.RepoRoot(), "starters", "aspnetcore", "src", "Loomwork.Starter", "wwwroot", .. parts]);

    private static string CoreFile(string name) => Path.Combine(SampleSet.RepoRoot(), "starters", "nextjs", "src", "lib", "loomwork", name);

    [Fact]
    public void The_icons_are_the_typescript_cores_icons()
    {
        var core = CoreFile("social-icons.ts");
        Assert.SkipUnless(File.Exists(core), "the TypeScript core is not in this checkout");
        var ts = Regex.Matches(File.ReadAllText(core), @"^  (\w+): \{ d: ([""'])(.*?)\2(, stroke: true)? \},$", RegexOptions.Multiline)
            .ToDictionary(m => m.Groups[1].Value, m => new IconDef(m.Groups[3].Value, m.Groups[4].Success));
        Assert.Equal(23, ts.Count);
        Assert.Equal(ts.OrderBy(p => p.Key), SocialIcons.Icons.OrderBy(p => p.Key));
    }

    [Fact]
    public void The_browser_script_is_the_typescript_cores_share_script()
    {
        var core = CoreFile("social.ts");
        Assert.SkipUnless(File.Exists(core), "the TypeScript core is not in this checkout");
        var ts = File.ReadAllText(core);
        var m = Regex.Match(ts, @"export const SHARE_SCRIPT = `(.*?)`;", RegexOptions.Singleline);
        Assert.True(m.Success);
        Assert.DoesNotContain("${", m.Groups[1].Value);
        Assert.DoesNotContain("\\", m.Groups[1].Value);
        Assert.Equal(m.Groups[1].Value, File.ReadAllText(StarterFile("lw-share.js")));
        Assert.Contains("window.loomworkTrack('share', detail)", m.Groups[1].Value);
        Assert.Equal($"'{Social.ScriptPath}'", Regex.Match(ts, @"export const SHARE_SCRIPT_PATH = ('[^']*')").Groups[1].Value);
    }

    [Fact]
    public void The_stylesheet_is_the_typescript_cores_social_css()
    {
        var core = CoreFile("social.css");
        Assert.SkipUnless(File.Exists(core), "the TypeScript core is not in this checkout");
        Assert.Equal(File.ReadAllText(core), File.ReadAllText(StarterFile("css", "social.css")));
    }

    // --- site settings ---------------------------------------------------------------------------------------------

    [Fact]
    public void Site_settings_carry_the_profiles_and_the_sharing_options()
    {
        var site = SiteInfo.Parse(J("""
        { "name": "x", "social": [ { "network": "bluesky", "url": "https://bsky.example/hh", "handle": "@hh" }, { "network": "x", "url": "javascript:1" } ],
          "sharing": { "networks": ["x", "email"], "enabled_on": ["posts", "items"], "via": "hh" } }
        """));
        Assert.Equal([new SocialLink("bluesky", "https://bsky.example/hh", "Bluesky", "@hh")], site.Social);
        Assert.Equal(["x", "email"], site.Sharing.Networks);
        Assert.Equal(["posts", "items"], site.Sharing.EnabledOn);
        Assert.Equal("hh", site.Sharing.Via);
        var empty = SiteInfo.Parse(J("{}"));
        Assert.Empty(empty.Social);
        Assert.Equal(["posts"], empty.Sharing.EnabledOn);
    }
}
