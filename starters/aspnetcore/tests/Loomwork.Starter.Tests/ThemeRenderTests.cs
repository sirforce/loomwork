using System.Net;
using System.Text.Json.Nodes;
using Loomwork.Starter.Theming;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Site themes (spec 060) end to end against a fake API: the attributes and head tags the layout emits, /theme.css,
/// /manifest.webmanifest, the fonts, and the Content-Security-Policy staying exactly as strict as before.
/// </summary>
public sealed class ThemeRenderTests
{
    private static StubSite Themed(JsonNode? theme)
    {
        var site = new StubSite();
        var settings = new JsonObject
        {
            ["name"] = "Northlight Studio",
            ["base_url"] = "https://northlight.example",
            ["default_locale"] = "en",
            ["locales"] = new JsonArray("en"),
            ["organization"] = new JsonObject { ["logo"] = "/logo.svg" },
        };
        if (theme is not null) settings["theme"] = theme.DeepClone();
        var body = new JsonObject { ["data"] = settings }.ToJsonString();
        site.Api.Handle = (method, path, _) => method == "GET" && path.StartsWith("/v2/seo/site/") ? (200, body) : null;
        return site;
    }

    private static JsonNode Northlight => ThemeTests.SampleTheme("northlight-studio")!;

    [Fact]
    public async Task A_themed_page_carries_the_variant_attributes_head_tags_and_theme_stylesheets()
    {
        await using var site = Themed(Northlight);
        var res = await site.Client().GetAsync("/privacy");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var html = await res.Content.ReadAsStringAsync();

        Assert.Contains("<html lang=\"en\" data-lw-theme data-theme-mode=\"light\" data-theme-header=\"minimal\" data-theme-hero=\"statement\" " +
            "data-theme-cards=\"bordered\" data-theme-buttons=\"square\" data-theme-radius=\"none\" data-theme-density=\"spacious\">", html);
        Assert.Contains("<meta name=\"color-scheme\" content=\"light\">", html);
        Assert.Contains("<meta name=\"theme-color\" content=\"#ffffff\">", html);
        Assert.Contains("<link rel=\"manifest\" href=\"/manifest.webmanifest\">", html);
        Assert.Contains("<link rel=\"preload\" href=\"/fonts/syne-latin-700-normal.woff2\" as=\"font\" type=\"font/woff2\" crossorigin>", html);
        Assert.Contains("<link rel=\"preload\" href=\"/fonts/archivo-latin-400-normal.woff2\" as=\"font\" type=\"font/woff2\" crossorigin>", html);
        var version = SiteTheme.Version(SiteTheme.Css(SiteTheme.Resolve(Northlight)));
        Assert.Contains($"<link rel=\"stylesheet\" href=\"/theme.css?v={version}\">", html);
        Assert.Matches("<link rel=\"stylesheet\" href=\"/css/theme\\.css\\?v=[^\"]+\">", html);
        // The theme is never inline: no <style> element and the policy is unchanged
        Assert.DoesNotContain("<style", html);
        Assert.DoesNotContain("--lw-bg", html);
        Assert.Equal(LightboxTests.StrictPolicy, res.Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task Without_a_theme_nothing_changes()
    {
        await using var site = Themed(null);
        var html = await site.Client().GetStringAsync("/privacy");
        Assert.Contains("<html lang=\"en\">", html);
        Assert.DoesNotContain("data-lw-theme", html);
        Assert.DoesNotContain("data-theme-", html);
        Assert.Contains("<meta name=\"color-scheme\" content=\"light dark\">", html);
        Assert.DoesNotContain("theme-color", html);
        Assert.DoesNotContain("theme.css", html);
        Assert.DoesNotContain("rel=\"preload\"", html);
        Assert.Contains("<link rel=\"manifest\" href=\"/manifest.webmanifest\">", html);

        var css = await site.Client().GetAsync("/theme.css");
        Assert.Equal(HttpStatusCode.OK, css.StatusCode);
        Assert.Equal("", await css.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task An_auto_theme_gives_both_theme_colours()
    {
        var theme = Northlight.DeepClone();
        theme["mode"] = "auto";
        await using var site = Themed(theme);
        var html = await site.Client().GetStringAsync("/privacy");
        Assert.Contains("<meta name=\"color-scheme\" content=\"light dark\">", html);
        Assert.Contains("<meta name=\"theme-color\" content=\"#ffffff\" media=\"(prefers-color-scheme: light)\">", html);
        Assert.Contains("<meta name=\"theme-color\" content=\"#0a0a0a\" media=\"(prefers-color-scheme: dark)\">", html);
    }

    [Fact]
    public async Task Theme_css_is_served_as_a_cached_stylesheet_with_an_etag()
    {
        await using var site = Themed(Northlight);
        var client = site.Client();
        var expected = SiteTheme.Css(SiteTheme.Resolve(Northlight));
        var version = SiteTheme.Version(expected);

        var res = await client.GetAsync("/theme.css");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("text/css", res.Content.Headers.ContentType!.MediaType);
        Assert.Equal(expected, await res.Content.ReadAsStringAsync());
        Assert.Equal($"\"{version}\"", res.Headers.ETag!.Tag);
        Assert.Equal("public, max-age=300", res.Headers.CacheControl!.ToString());
        Assert.Equal(LightboxTests.StrictPolicy, res.Headers.GetValues("Content-Security-Policy").Single());

        var pinned = await client.GetAsync($"/theme.css?v={version}");
        Assert.Contains("immutable", pinned.Headers.CacheControl!.ToString());
        Assert.Contains("max-age=31536000", pinned.Headers.CacheControl!.ToString());

        var stale = await client.GetAsync("/theme.css?v=0000");
        Assert.Equal("public, max-age=300", stale.Headers.CacheControl!.ToString());

        var again = new HttpRequestMessage(HttpMethod.Get, "/theme.css");
        again.Headers.IfNoneMatch.Add(new System.Net.Http.Headers.EntityTagHeaderValue($"\"{version}\""));
        Assert.Equal(HttpStatusCode.NotModified, (await client.SendAsync(again)).StatusCode);
    }

    [Fact]
    public async Task The_manifest_follows_the_theme()
    {
        var theme = Northlight.DeepClone();
        theme["mode"] = "dark";
        await using var site = Themed(theme);
        var res = await site.Client().GetAsync("/manifest.webmanifest");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("application/manifest+json", res.Content.Headers.ContentType!.MediaType);
        var m = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        Assert.Equal("Northlight Studio", (string?)m["name"]);
        Assert.Equal("#0a0a0a", (string?)m["background_color"]);
        Assert.Equal("#0a0a0a", (string?)m["theme_color"]);
        Assert.Equal("/logo.svg", (string?)m["icons"]![0]!["src"]);
        Assert.NotNull(res.Headers.ETag);
    }

    [Fact]
    public async Task Fonts_and_the_variant_stylesheet_are_served_from_wwwroot()
    {
        await using var site = Themed(Northlight);
        var font = await site.Client().GetAsync("/fonts/syne-latin-700-normal.woff2");
        Assert.Equal(HttpStatusCode.OK, font.StatusCode);
        Assert.Equal("font/woff2", font.Content.Headers.ContentType!.MediaType);
        Assert.Contains("max-age=2592000", font.Headers.CacheControl!.ToString());

        var variants = await site.Client().GetStringAsync("/css/theme.css");
        // Every option of every variant has CSS, keyed on the attributes the layout sets
        foreach (var (attr, values) in new[]
        {
            ("header", new[] { "centered", "masthead", "minimal" }),
            ("hero", ["full-bleed", "editorial", "statement"]),
            ("cards", ["flat", "bordered", "elevated", "overlay"]),
            ("buttons", ["square", "rounded", "pill", "outline"]),
            ("density", ["compact", "spacious"]),
        })
            foreach (var v in values) Assert.Contains($"[data-theme-{attr}='{v}']", variants);
        Assert.Contains("html[data-lw-theme]", variants);
    }
}
