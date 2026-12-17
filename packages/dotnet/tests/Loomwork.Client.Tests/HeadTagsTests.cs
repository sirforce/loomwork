using System.Text.Json;
using Loomwork.Client;

namespace Loomwork.Client.Tests;

public class HeadTagsTests
{
    private static SeoBlock Seo() => JsonSerializer.Deserialize<SeoBlock>("""
    {
      "title": "Cold brew & more <b>",
      "description": "Say \"hi\"",
      "canonical": "https://emberandoak.example/blog/cold-brew",
      "open_graph": { "title": "Cold brew", "image": "https://cdn.example/a.jpg", "type": "article" },
      "twitter": { "card": "summary_large_image", "image_alt": "A glass of cold brew" },
      "alternates": [{ "hreflang": "fr", "href": "https://emberandoak.example/fr/blog/cold-brew" }],
      "json_ld": [{ "@context": "https://schema.org", "@type": "BlogPosting", "headline": "x </script><script>alert(1)</script>" }]
    }
    """, LoomworkJson.Options)!;

    [Fact]
    public void Renders_escaped_title_meta_and_links()
    {
        var html = HeadTags.Render(Seo());
        Assert.Contains("<title>Cold brew &amp; more &lt;b&gt;</title>", html);
        Assert.Contains("<meta name=\"description\" content=\"Say &quot;hi&quot;\">", html);
        Assert.Contains("<link rel=\"canonical\" href=\"https://emberandoak.example/blog/cold-brew\">", html);
        Assert.Contains("<meta property=\"og:image\" content=\"https://cdn.example/a.jpg\">", html);
        Assert.Contains("<meta name=\"twitter:card\" content=\"summary_large_image\">", html);
        Assert.Contains("<meta name=\"twitter:image:alt\" content=\"A glass of cold brew\">", html);
        Assert.Contains("<link rel=\"alternate\" hreflang=\"fr\" href=\"https://emberandoak.example/fr/blog/cold-brew\">", html);
    }

    [Fact]
    public void Json_ld_cannot_close_its_script_element()
    {
        var html = HeadTags.Render(Seo());
        Assert.DoesNotContain("</script><script>alert(1)", html);
        var start = html.IndexOf("<script type=\"application/ld+json\">", StringComparison.Ordinal) + "<script type=\"application/ld+json\">".Length;
        var json = html[start..html.IndexOf("</script>", start, StringComparison.Ordinal)];
        using var doc = JsonDocument.Parse(json);
        Assert.Equal("BlogPosting", doc.RootElement.GetProperty("@type").GetString());
    }

    [Fact]
    public void Skips_empty_values()
    {
        var html = HeadTags.Render(new SeoBlock { Title = "Only" });
        Assert.Equal("<title>Only</title>", html.Trim());
    }

    [Fact]
    public void Adds_the_article_and_product_tags_from_the_api_list()
    {
        var seo = JsonSerializer.Deserialize<SeoBlock>("""
        {
          "title": "Winter menu",
          "open_graph": { "title": "Winter menu", "type": "article" },
          "meta_tags": [
            { "property": "og:title", "content": "Winter menu" },
            { "property": "article:section", "content": "Kitchen & notes" },
            { "property": "article:tag", "content": "Seasonal" },
            { "property": "article:tag", "content": "Seafood" },
            { "property": "product:price:amount", "content": "18.00" },
            { "name": "robots", "content": "index, follow" }
          ]
        }
        """, LoomworkJson.Options)!;
        var html = HeadTags.Render(seo with { Robots = "noindex" });
        Assert.Contains("<meta property=\"article:section\" content=\"Kitchen &amp; notes\">", html);
        Assert.Contains("<meta property=\"article:tag\" content=\"Seasonal\">", html);
        Assert.Contains("<meta property=\"article:tag\" content=\"Seafood\">", html);
        Assert.Contains("<meta property=\"product:price:amount\" content=\"18.00\">", html);
        // Structured fields stay in charge of everything else, so `with` overrides still apply
        Assert.Contains("<meta name=\"robots\" content=\"noindex\">", html);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(html, "og:title"));
    }
}
