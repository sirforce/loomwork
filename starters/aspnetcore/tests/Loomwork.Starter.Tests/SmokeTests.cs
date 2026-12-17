using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Runs the site in memory against a live Loomwork API (the demo stack: `pnpm demo`). Settings come from the
/// environment (LOOMWORK_API_URL, LOOMWORK_READ_TOKEN, LOOMWORK_PREVIEW_TOKEN) or the repository's .env.demo.
/// Skipped when no API is reachable.
/// </summary>
public sealed class SmokeFixture : IAsyncLifetime
{
    public const string PreviewSecret = "smoke-preview-secret";
    public const string WebhookSecret = "smoke-webhook-secret";

    public WebApplicationFactory<Program>? Factory { get; private set; }
    public string? SkipReason { get; private set; }
    public string ApiUrl { get; private set; } = "";
    public string ReadToken { get; private set; } = "";
    public string PreviewToken { get; private set; } = "";

    public async ValueTask InitializeAsync()
    {
        DotEnv.Load(Path.Combine(SampleSet.RepoRoot(), ".env.demo"), "/Users/brentferree/repos/cms/.env.demo");
        ApiUrl = Environment.GetEnvironmentVariable("LOOMWORK_API_URL") ?? "";
        ReadToken = Environment.GetEnvironmentVariable("LOOMWORK_READ_TOKEN") ?? "";
        PreviewToken = Environment.GetEnvironmentVariable("LOOMWORK_PREVIEW_TOKEN") ?? "";
        if (ApiUrl.Length == 0 || ReadToken.Length == 0) { SkipReason = "LOOMWORK_API_URL / LOOMWORK_READ_TOKEN not set"; return; }
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
            var res = await http.GetAsync($"{ApiUrl}/v2/seo/site/?auth_token={ReadToken}");
            if (!res.IsSuccessStatusCode) { SkipReason = $"API returned {(int)res.StatusCode}"; return; }
        }
        catch (Exception e) { SkipReason = $"API not reachable: {e.Message}"; return; }

        Environment.SetEnvironmentVariable("LOOMWORK_PREVIEW_SECRET", PreviewSecret);
        Environment.SetEnvironmentVariable("LOOMWORK_WEBHOOK_SECRET", WebhookSecret);
        Environment.SetEnvironmentVariable("SITE_URL", null);
        Factory = new WebApplicationFactory<Program>();
    }

    public async ValueTask DisposeAsync()
    {
        if (Factory is not null) await Factory.DisposeAsync();
    }
}

public sealed partial class SmokeTests(SmokeFixture fx) : IClassFixture<SmokeFixture>
{
    private HttpClient Client(bool redirects = true)
    {
        Assert.SkipWhen(fx.SkipReason is not null, fx.SkipReason ?? "");
        return fx.Factory!.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = redirects, HandleCookies = true });
    }

    private async Task<JsonNode> Api(string path)
    {
        Assert.SkipWhen(fx.SkipReason is not null, fx.SkipReason ?? "");
        using var http = new HttpClient();
        var sep = path.Contains('?') ? '&' : '?';
        return JsonNode.Parse(await http.GetStringAsync($"{fx.ApiUrl}/v2{path}{sep}auth_token={fx.ReadToken}"))!;
    }

    /// <summary>Key routes of whatever sample set is loaded, found through the API.</summary>
    private async Task<IReadOnlyList<string>> KeyRoutes()
    {
        var site = SiteInfo.Parse((await Api("/seo/site/"))["data"]);
        var routes = new List<string> { "/", site.BlogPath, "/faq" };
        var landing = (await Api("/pages/landing-page/?page_size=1"))["data"]![0]!;
        routes.Add("/" + (string)landing["slug"]!);
        var contact = (await Api("/pages/contact-page/?page_size=1"))["data"]![0]!;
        routes.Add("/" + (string)contact["slug"]!);
        var post = (await Api("/posts/?page_size=1&exclude_body=true"))["data"]![0]!;
        routes.Add(UrlPatterns.Build(site.PostsPattern, (string)post["slug"]!, null)!);
        if ((string?)post["author"]?["slug"] is { } author) routes.Add($"{site.BlogPath}/author/{author}");
        if ((string?)post["categories"]?[0]?["slug"] is { } category) routes.Add($"{site.BlogPath}/category/{category}");
        routes.Add($"{site.BlogPath}?page=2");
        foreach (var col in (await Api("/admin/collections/"))["data"]!.AsArray())
        {
            var pattern = (string?)col!["schema"]?["seo"]?["url_pattern"];
            if (!UrlPatterns.IsDetail(pattern)) continue;
            var key = (string)col["key"]!;
            var item = (await Api($"/content/{key}/?page_size=1"))["data"]![key]![0]!;
            routes.Add(UrlPatterns.Build(pattern, (string?)item["slug"] ?? "", item)!);
            routes.Add($"/collections/{key}");
            break;
        }
        foreach (var l in site.Locales.Where(l => l != site.DefaultLocale)) routes.Add("/" + l);
        return routes;
    }

    [Fact]
    public async Task Key_pages_render_with_complete_head_tags()
    {
        var client = Client();
        foreach (var path in await KeyRoutes())
        {
            var res = await client.GetAsync(path);
            Assert.True(res.StatusCode == HttpStatusCode.OK, $"{path}: {(int)res.StatusCode}");
            var html = await res.Content.ReadAsStringAsync();
            Assert.Matches("<title>[^<]+</title>", html);
            Assert.Contains("<link rel=\"canonical\" href=\"http", html);
            Assert.Matches("<meta property=\"og:image\" content=\"http[^\"]+\">", html);
            var ld = JsonLd().Matches(html);
            Assert.True(ld.Count > 0, $"{path}: no JSON-LD");
            foreach (Match m in ld)
            {
                using var doc = JsonDocument.Parse(m.Groups[1].Value);
                Assert.True(doc.RootElement.TryGetProperty("@type", out _), $"{path}: JSON-LD without @type");
            }
            AssertNoWriteKey(html, path);
        }
    }

    [Fact]
    public async Task Contact_and_privacy_render_against_the_live_api()
    {
        var client = Client();
        var contact = await client.GetAsync("/contact");
        Assert.Equal(HttpStatusCode.OK, contact.StatusCode);
        var html = await contact.Content.ReadAsStringAsync();
        Assert.Contains("name=\"f.email\"", html);
        Assert.Contains("name=\"__RequestVerificationToken\"", html);
        Assert.Contains("name=\"__state\"", html);
        Assert.Contains("no-store", contact.Headers.CacheControl!.ToString());
        AssertNoWriteKey(html, "/contact");

        var privacy = await client.GetAsync("/privacy");
        Assert.Equal(HttpStatusCode.OK, privacy.StatusCode);
        var text = await privacy.Content.ReadAsStringAsync();
        Assert.Contains("What we collect", text);
        Assert.Contains("href=\"https://brentferree.com/loomwork\"", text);
        Assert.Contains("default-src 'self'", privacy.Headers.GetValues("Content-Security-Policy").Single());
        AssertNoWriteKey(text, "/privacy");
    }

    [Theory]
    [InlineData("/robots.txt", "User-agent")]
    [InlineData("/sitemap.xml", "<sitemapindex")]
    [InlineData("/sitemaps/pages.xml", "<urlset")]
    [InlineData("/llms.txt", "# ")]
    [InlineData("/llms-full.txt", "#")]
    [InlineData("/rss.xml", "<rss")]
    public async Task Seo_files_are_proxied(string path, string marker)
    {
        var res = await Client().GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadAsStringAsync();
        Assert.Contains(marker, body);
        AssertNoWriteKey(body, path);
    }

    [Theory]
    [InlineData("/robots.txt")]
    [InlineData("/sitemap.xml")]
    [InlineData("/sitemaps/pages.xml")]
    [InlineData("/llms.txt")]
    [InlineData("/llms-full.txt")]
    [InlineData("/rss.xml")]
    public async Task Seo_files_answer_HEAD(string path)
    {
        // Feed readers and link checkers ask with HEAD first
        var res = await Client().SendAsync(new HttpRequestMessage(HttpMethod.Head, path));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.NotNull(res.Content.Headers.ContentType); // Kestrel drops the body of a HEAD response; the test server doesn't
    }

    [Fact]
    public async Task Static_assets_and_404s_never_contain_the_write_key()
    {
        var client = Client();
        var css = await client.GetStringAsync("/css/site.css");
        AssertNoWriteKey(css, "site.css");
        var missing = await client.GetAsync("/no-such-page-anywhere");
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        AssertNoWriteKey(await missing.Content.ReadAsStringAsync(), "404");
    }

    [Fact]
    public async Task Redirects_from_the_cms_are_applied()
    {
        var rules = (await Api("/seo/redirects/"))["data"]!.AsArray();
        Assert.SkipWhen(rules.Count == 0, "no redirects in this environment");
        var rule = rules[0]!;
        var from = ((string)rule["from"]!).Replace("*", "x");
        var res = await Client(redirects: false).GetAsync(from);
        Assert.Equal((int)rule["status"]!, (int)res.StatusCode);
    }

    [Fact]
    public async Task Preview_needs_the_secret_and_keeps_the_write_key_on_the_server()
    {
        Assert.SkipWhen(fx.PreviewToken.Length == 0, "LOOMWORK_PREVIEW_TOKEN not set");
        var client = Client(redirects: false);
        var bad = await client.GetAsync("/api/preview?secret=wrong&path=/");
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);

        var ok = await client.GetAsync($"/api/preview?secret={SmokeFixture.PreviewSecret}&path=/");
        Assert.Equal(HttpStatusCode.Redirect, ok.StatusCode);
        Assert.Contains("httponly", ok.Headers.GetValues("Set-Cookie").First(), StringComparison.OrdinalIgnoreCase);

        var page = await client.GetAsync("/");
        var html = await page.Content.ReadAsStringAsync();
        Assert.Contains("preview-banner", html);
        Assert.Contains("no-store", page.Headers.CacheControl?.ToString() ?? "");
        AssertNoWriteKey(html, "preview");

        await client.GetAsync("/api/preview/exit?path=/");
        Assert.DoesNotContain("preview-banner", await client.GetStringAsync("/"));
    }

    [Fact]
    public async Task Revalidate_verifies_the_signature()
    {
        var client = Client();
        const string body = """{"event":"post.published","timestamp":"2026-12-17T00:00:00.000Z","data":{"slug":"x"}}""";
        var unsigned = await client.PostAsync("/api/revalidate", new StringContent(body, Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.Unauthorized, unsigned.StatusCode);

        var ts = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/revalidate") { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        req.Headers.Add("X-CMS-Timestamp", ts.ToString());
        req.Headers.Add("X-CMS-Signature", WebhookSignature.Sign(body, ts, SmokeFixture.WebhookSecret));
        var signed = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, signed.StatusCode);
        Assert.Contains("post:x", await signed.Content.ReadAsStringAsync());
    }

    private void AssertNoWriteKey(string body, string where)
    {
        if (fx.PreviewToken.Length > 0) Assert.False(body.Contains(fx.PreviewToken), $"write key leaked in {where}");
        Assert.False(body.Contains("cms_write_"), $"a write key leaked in {where}");
    }

    [GeneratedRegex("<script type=\"application/ld\\+json\">(.*?)</script>", RegexOptions.Singleline)] private static partial Regex JsonLd();
}
