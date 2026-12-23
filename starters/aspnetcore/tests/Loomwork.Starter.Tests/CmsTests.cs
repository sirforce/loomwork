using System.Text.Json.Nodes;
using Loomwork.Client;
using Loomwork.Starter.Cms;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;

namespace Loomwork.Starter.Tests;

public sealed class CmsTests
{
    [Theory]
    [InlineData("/shop/{fields.slug}", "geisha", "/shop/geisha")]
    [InlineData("/{slug}", "about", "/about")]
    [InlineData("/", "home", "/")]
    [InlineData("/faq#{fields.slug}", "x", "/faq#x")]
    [InlineData("/{locale}/guides/{slug}", "a", "/guides/a")]
    public void Builds_paths_from_url_patterns(string pattern, string slug, string expected) =>
        Assert.Equal(expected, UrlPatterns.Build(pattern, slug, new JsonObject { ["slug"] = slug }));

    [Theory]
    [InlineData("northlight.studio", "https://www.instagram.com/northlight.studio/")]
    [InlineData("@northlight_studio", "https://www.instagram.com/northlight_studio/")]
    [InlineData("https://www.instagram.com/northlight/", "https://www.instagram.com/northlight/")]
    [InlineData("not a handle", null)]
    [InlineData("javascript:alert(1)", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void An_authors_instagram_handle_becomes_a_profile_url_in_sameAs(string? handle, string? expected)
    {
        var author = new Author { Slug = "a", LinkedinUrl = "https://www.linkedin.com/in/a", InstagramHandle = handle };
        string[] want = expected is null ? ["https://www.linkedin.com/in/a"] : ["https://www.linkedin.com/in/a", expected];
        Assert.Equal(want, SeoDefaults.AuthorProfiles(author));
    }

    [Fact]
    public void An_authors_sameAs_holds_only_http_urls()
    {
        Assert.Empty(SeoDefaults.AuthorProfiles(new Author { Slug = "a", LinkedinUrl = "linkedin-name" }));
        Assert.Empty(SeoDefaults.AuthorProfiles(new Author { Slug = "a" }));
    }

    [Fact]
    public void Matches_detail_patterns()
    {
        Assert.Equal("cold-brew", UrlPatterns.MatchSlug("/journal/{slug}", "/journal/cold-brew"));
        Assert.Null(UrlPatterns.MatchSlug("/journal/{slug}", "/journal/category/x"));
        Assert.Null(UrlPatterns.MatchSlug("/faq#{fields.slug}", "/faq"));
        Assert.Equal("/shop", UrlPatterns.Prefix("/shop/{fields.slug}"));
        Assert.Equal("/faq", UrlPatterns.Prefix("/faq#{fields.slug}"));
    }

    [Theory]
    [MemberData(nameof(RendererTests.Sets), MemberType = typeof(RendererTests))]
    public void Applies_each_sets_redirects(string setName)
    {
        var rules = (SampleSet.Load(setName).Pack["redirects"] as JsonArray ?? [])
            .OfType<JsonObject>().Select(r => new Redirect((string)r["from"]!, (string?)r["to"] ?? "", (int?)r["status"] ?? 301)).ToList();
        Assert.NotEmpty(rules);
        foreach (var r in rules)
        {
            var path = r.From.Replace("*", "some-post");
            var hit = RedirectMiddleware.Match(rules, path);
            Assert.NotNull(hit);
            Assert.Equal(r.Status, hit!.Status);
            Assert.DoesNotContain("*", hit.To);
        }
        Assert.Null(RedirectMiddleware.Match(rules, "/definitely-not-redirected"));
    }

    [Fact]
    public void Wildcard_redirects_carry_the_rest_of_the_path()
    {
        var hit = RedirectMiddleware.Match([new Redirect("/blog/*", "/journal/*", 301)], "/blog/cold-brew");
        Assert.Equal("/journal/cold-brew", hit!.To);
    }

    [Fact]
    public void Verifies_webhook_signatures()
    {
        var now = DateTimeOffset.FromUnixTimeSeconds(1_800_000_000);
        const string body = """{"event":"post.published","data":{"slug":"cold-brew"}}""";
        var sig = WebhookSignature.Sign(body, now.ToUnixTimeSeconds(), "s3cret");
        Assert.True(WebhookSignature.Verify(body, now.ToUnixTimeSeconds().ToString(), sig, "s3cret", now));
        Assert.False(WebhookSignature.Verify(body + " ", now.ToUnixTimeSeconds().ToString(), sig, "s3cret", now));
        Assert.False(WebhookSignature.Verify(body, now.ToUnixTimeSeconds().ToString(), sig, "other", now));
        Assert.False(WebhookSignature.Verify(body, now.ToUnixTimeSeconds().ToString(), sig, "s3cret", now.AddMinutes(6)));
        Assert.False(WebhookSignature.Verify(body, null, sig, "s3cret", now));
        Assert.False(WebhookSignature.Verify(body, now.ToUnixTimeSeconds().ToString(), null, "s3cret", now));
    }

    [Fact]
    public void Maps_webhook_events_to_cache_tags()
    {
        Assert.Equal(["seo-files", "post:a", "posts"], Endpoints.TagsFor("post.published", new JsonObject { ["slug"] = "a" }));
        Assert.Equal(["seo-files", "page:about", "nav"], Endpoints.TagsFor("page.deleted", new JsonObject { ["slug"] = "about" }));
        Assert.Equal(["seo-files", "collection:faqs"], Endpoints.TagsFor("collection_item.published", new JsonObject { ["collection"] = "faqs", ["id"] = 3 }));
        Assert.Equal(["seo-files", "cms"], Endpoints.TagsFor("webhook.test", null));
    }

    [Fact]
    public void Preview_cookie_cannot_be_forged()
    {
        var cookie = new PreviewCookie(new EphemeralDataProtectionProvider());
        var ctx = new DefaultHttpContext();
        cookie.Issue(ctx.Response);
        var setCookie = ctx.Response.Headers.SetCookie.ToString();
        var value = setCookie.Split(';')[0].Split('=', 2)[1];
        Assert.Contains("httponly", setCookie, StringComparison.OrdinalIgnoreCase);

        var good = new DefaultHttpContext();
        good.Request.Headers.Cookie = $"{PreviewCookie.Name}={value}";
        Assert.True(cookie.IsValid(good.Request));

        var forged = new DefaultHttpContext();
        forged.Request.Headers.Cookie = $"{PreviewCookie.Name}=1";
        Assert.False(cookie.IsValid(forged.Request));
    }

    // Preview redirect coverage lives in SafePathTests (open-redirect variants).

    [Fact]
    public void Language_links_fall_back_to_locale_prefixes()
    {
        var site = new SiteInfo { BaseUrl = "https://x.example", Locales = ["en", "fr"], DefaultLocale = "en" };
        var seo = new SeoBlock { Alternates = [new Alternate("en", "https://x.example/about"), new Alternate("x-default", "https://x.example/about")] };
        var links = PageShell.BuildLanguages(site, "https://x.example", seo, "/about", "fr");
        Assert.Equal(["/about", "/fr/about"], links.Select(l => l.Href));
        Assert.True(links[1].Current);
    }
}
