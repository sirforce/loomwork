using System.Text.Json;
using Loomwork.Client;

namespace Loomwork.Starter.Cms;

/// <summary>
/// Head tags for pages the CMS has no item for (blog index, category, tag and author pages, collection indexes,
/// a generated FAQ), built from the site-wide settings in GET /v2/seo/site/.
/// </summary>
public static class SeoDefaults
{
    public static SeoBlock For(SiteInfo site, string publicUrl, string localePrefix, string path, string title,
        string? description, string locale, object? mainNode = null)
    {
        var url = publicUrl + localePrefix + (path == "/" && localePrefix.Length > 0 ? "" : path);
        var fullTitle = string.IsNullOrEmpty(title) ? site.Name : title + site.TitleSeparator + site.Name;
        var desc = description ?? site.Summary;
        var image = site.DefaultOgImage;
        var alternates = site.Locales.Count > 1
            ? site.Locales.Select(l => new Alternate(l, publicUrl + (l == site.DefaultLocale ? "" : "/" + l) + (path == "/" && l != site.DefaultLocale ? "" : path)))
                .Append(new Alternate("x-default", publicUrl + path)).ToList()
            : null;

        var jsonLd = new List<JsonElement>
        {
            JsonSerializer.SerializeToElement(new Dictionary<string, object?>
            {
                ["@context"] = "https://schema.org",
                ["@type"] = "WebSite",
                ["@id"] = publicUrl + "/#website",
                ["name"] = site.Name,
                ["url"] = publicUrl + "/",
                ["inLanguage"] = locale,
            }),
        };
        if (mainNode is not null) jsonLd.Add(JsonSerializer.SerializeToElement(mainNode));

        return new SeoBlock
        {
            Title = fullTitle,
            Description = desc,
            Canonical = url,
            Robots = site.NoIndex ? "noindex, nofollow" : "index, follow, max-image-preview:large",
            OpenGraph = new OpenGraph
            {
                Title = fullTitle, Description = desc, Url = url, Type = "website", Image = image,
                SiteName = site.Name, Locale = locale,
            },
            Twitter = new TwitterCard
            {
                Card = image is null ? "summary" : "summary_large_image", Site = site.TwitterSite,
                Title = fullTitle, Description = desc, Image = image,
            },
            Alternates = alternates,
            JsonLd = jsonLd,
        };
    }
}
