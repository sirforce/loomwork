using System.Text.Json;
using System.Text.Json.Nodes;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Commerce;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>CMS rich text is cleaned before it reaches a page (H1).</summary>
public sealed class SafeHtmlTests
{
    public SafeHtmlTests() => SafeHtml.Configure(null);

    [Theory]
    [InlineData("<p>Hello <strong>world</strong></p>", "Hello", "<strong>")]
    [InlineData("<h2>Title</h2><ul><li>One</li></ul>", "<h2>", "<li>")]
    [InlineData("<figure><img src=\"https://cdn.example/a.jpg\" alt=\"A\" srcset=\"https://cdn.example/a.jpg 1x\"><figcaption>A</figcaption></figure>", "<img", "figcaption")]
    [InlineData("<table><thead><tr><th scope=\"col\">A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>", "<table>", "<th")]
    [InlineData("<blockquote><p>Said</p></blockquote><pre><code class=\"language-bash\">echo hi</code></pre><hr><br>", "<blockquote>", "<pre>")]
    public void Keeps_allowed_markup(string html, string mustContain, string also)
    {
        var out_ = SafeHtml.Sanitize(html);
        Assert.Contains(mustContain, out_);
        Assert.Contains(also, out_);
    }

    [Theory]
    [InlineData("<script>alert(1)</script><p>ok</p>", "ok", "script")]
    [InlineData("<p onclick=\"alert(1)\">x</p>", "x", "onclick")]
    [InlineData("<img src=x onerror=alert(1)>", "", "onerror")]
    [InlineData("<a href=\"javascript:alert(1)\">x</a>", "x", "javascript:")]
    [InlineData("<a href=\"data:text/html,hi\">x</a>", "x", "data:")]
    [InlineData("<iframe srcdoc=\"<script>alert(1)</script>\"></iframe>", "", "srcdoc")]
    [InlineData("<style>body{display:none}</style><p>x</p>", "x", "<style")]
    public void Strips_dangerous_markup(string html, string keep, string gone)
    {
        var out_ = SafeHtml.Sanitize(html);
        if (keep.Length > 0) Assert.Contains(keep, out_);
        Assert.DoesNotContain(gone, out_, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Blank_target_links_get_noopener()
    {
        var out_ = SafeHtml.Sanitize("<a href=\"https://example.com\" target=\"_blank\">Go</a>");
        Assert.Contains("rel=\"noopener noreferrer\"", out_);
        Assert.Contains("target=\"_blank\"", out_);
    }

    [Fact]
    public void Allows_only_listed_video_hosts()
    {
        var yt = SafeHtml.Sanitize("<iframe src=\"https://www.youtube.com/embed/abc\" allowfullscreen></iframe>");
        Assert.Contains("youtube.com", yt);
        var evil = SafeHtml.Sanitize("<iframe src=\"https://evil.example/embed\"></iframe>");
        Assert.DoesNotContain("iframe", evil, StringComparison.OrdinalIgnoreCase);
        SafeHtml.Configure(["player.example.com"]);
        try
        {
            Assert.Contains("player.example.com", SafeHtml.Sanitize("<iframe src=\"https://player.example.com/v\"></iframe>"));
            Assert.DoesNotContain("youtube", SafeHtml.Sanitize("<iframe src=\"https://www.youtube.com/embed/x\"></iframe>"), StringComparison.OrdinalIgnoreCase);
        }
        finally { SafeHtml.Configure(null); }
    }

    [Fact]
    public void Rich_wraps_images_after_sanitize()
    {
        var html = SafeHtml.Rich("<p><img src=\"https://cdn.example/a.jpg\" alt=\"Photo\" width=\"1200\" height=\"800\"><script>x()</script></p>");
        Assert.Contains("data-lightbox", html);
        Assert.DoesNotContain("<script", html, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Field_and_section_sinks_sanitize()
    {
        var dirty = "<p>Hi<script>alert(1)</script></p>";
        var field = FieldRenderer.Value(new FieldDef("body", "Body", "wysiwyg"), JsonValue.Create(dirty)!,
            new JsonObject(), new RenderContext());
        Assert.Contains("Hi", field);
        Assert.DoesNotContain("<script", field, StringComparison.OrdinalIgnoreCase);

        var section = SectionRenderer.Render(new JsonObject
        {
            ["type"] = "rich_text",
            ["fields"] = new JsonObject { ["body"] = dirty },
        }, null, new RenderContext());
        Assert.DoesNotContain("<script", section, StringComparison.OrdinalIgnoreCase);

        var faq = new JsonObject { ["question"] = "Q?", ["answer"] = dirty };
        var sb = new System.Text.StringBuilder();
        SectionRenderer.FaqItems(sb, [faq]);
        Assert.DoesNotContain("<script", sb.ToString(), StringComparison.OrdinalIgnoreCase);

        var product = JsonSerializer.Deserialize<Product>("""
            { "id": 1, "slug": "coffee", "title": "Coffee", "description": "<p>Hi<script>alert(1)</script></p>",
              "images": [], "price_range": { "min": 500, "max": 500, "currency": "USD" },
              "variants": [{ "sku": "C-1", "title": "Default", "options": {}, "price": 500, "currency": "USD", "in_stock": true }] }
            """, CommerceJson.Options)!;
        var page = CommerceHtml.ProductPage(product, new ProductPageOptions("en", Demo: false, Sku: null));
        Assert.Contains("product__description prose\"><p>Hi</p></div>", page);
        Assert.DoesNotContain("alert(1)", page);
    }
}
