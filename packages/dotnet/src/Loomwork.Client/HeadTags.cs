using System.Net;
using System.Text;
using System.Text.Json;

namespace Loomwork.Client;

/// <summary>Renders an item's SEO block as HTML for the page head.</summary>
public static class HeadTags
{
    public static string Render(SeoBlock seo)
    {
        var sb = new StringBuilder();
        void Line(string html) => sb.Append(html).Append('\n');
        void Meta(string key, string id, string? content)
        {
            if (!string.IsNullOrEmpty(content)) Line($"<meta {key}=\"{Enc(id)}\" content=\"{Enc(content)}\">");
        }

        if (!string.IsNullOrEmpty(seo.Title)) Line($"<title>{Enc(seo.Title)}</title>");
        Meta("name", "description", seo.Description);
        Meta("name", "robots", seo.Robots);
        if (!string.IsNullOrEmpty(seo.Canonical)) Line($"<link rel=\"canonical\" href=\"{Enc(seo.Canonical)}\">");
        if (seo.OpenGraph is { } og)
        {
            Meta("property", "og:title", og.Title);
            Meta("property", "og:description", og.Description);
            Meta("property", "og:url", og.Url);
            Meta("property", "og:type", og.Type);
            Meta("property", "og:image", og.Image);
            Meta("property", "og:image:alt", og.ImageAlt);
            Meta("property", "og:site_name", og.SiteName);
            Meta("property", "og:locale", og.Locale);
        }
        // Tags only the API's ready-made list carries: article:* (times, author, section, tags) and product:price:*
        // (spec 062). Everything else comes from the structured fields above, so callers can adjust them with `with`.
        foreach (var m in seo.MetaTags ?? [])
        {
            if (m.Property is { } p && (p.StartsWith("article:", StringComparison.Ordinal) || p.StartsWith("product:", StringComparison.Ordinal)))
                Meta("property", p, m.Content);
        }
        if (seo.Twitter is { } tw)
        {
            Meta("name", "twitter:card", tw.Card);
            Meta("name", "twitter:site", tw.Site);
            Meta("name", "twitter:title", tw.Title);
            Meta("name", "twitter:description", tw.Description);
            Meta("name", "twitter:image", tw.Image);
            Meta("name", "twitter:image:alt", tw.ImageAlt);
        }
        foreach (var alt in seo.Alternates ?? [])
            Line($"<link rel=\"alternate\" hreflang=\"{Enc(alt.Hreflang)}\" href=\"{Enc(alt.Href)}\">");
        foreach (var node in seo.JsonLd ?? [])
            Line($"<script type=\"application/ld+json\">{SafeJson(node)}</script>");
        return sb.ToString();
    }

    private static string Enc(string s) => WebUtility.HtmlEncode(s);

    /// <summary>JSON that can't close its script element: &lt;, &gt; and &amp; are \u-escaped.</summary>
    public static string SafeJson(JsonElement node) =>
        JsonSerializer.Serialize(node).Replace("<", "\\u003c").Replace(">", "\\u003e").Replace("&", "\\u0026");
}
