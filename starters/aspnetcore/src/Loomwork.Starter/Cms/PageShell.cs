using Loomwork.Client;

namespace Loomwork.Starter.Cms;

public sealed record LanguageLink(string Locale, string Label, string Href, bool Current);

/// <summary>What the layout needs for the current request: head tags, navigation, locale, preview state.</summary>
public sealed class PageShell(StarterOptions options)
{
    public StarterOptions Options => options;
    /// <summary>Public URL of the site (SITE_URL, or the base URL in the CMS settings).</summary>
    public string PublicUrl { get; set; } = "";
    public SiteInfo Site { get; set; } = new();
    public SeoBlock? Seo { get; set; }
    public IReadOnlyList<NavItem> Nav { get; set; } = [];
    public string Locale { get; set; } = "en";
    public string LocalePrefix { get; set; } = "";
    public string CurrentPath { get; set; } = "/";
    public IReadOnlyList<LanguageLink> Languages { get; set; } = [];
    public bool IsPreview { get; set; }
    /// <summary>The CMS has a commerce catalog: the header shows the cart link and commerce.js is loaded.</summary>
    public bool Commerce { get; set; }
    public Rendering.ImageCatalog Images { get; set; } = Rendering.ImageCatalog.Empty;
    /// <summary>The page shows a share bar (spec 062): the layout loads /lw-share.js (deferred) and social.css.</summary>
    public bool ShareBar { get; set; }
    /// <summary>The page shows social links or a share bar (footer, a <c>social_links</c> section): the layout links social.css.</summary>
    public bool UsesSocial => ShareBar || Site.Social.Count > 0 || SocialSection;
    /// <summary>The page body has a <c>social_links</c> section with links of its own.</summary>
    public bool SocialSection { get; set; }

    /// <summary>The notification banners this page shows (spec 061): in their window, in scope for the path, in the locale.</summary>
    public IReadOnlyList<Rendering.Banner> Banners =>
        _banners ??= Rendering.Banners.Active(Site.Banners, CurrentPath, Locale, DateTimeOffset.UtcNow);
    private IReadOnlyList<Rendering.Banner>? _banners;

    /// <summary>The head tags to render: on demos, with "(Loomwork demo)" titles and the fictitious-business description.</summary>
    public SeoBlock? HeadSeo => Seo is null ? null : options.Demo ? Demo.DemoNotices.Apply(Seo, Site, PublicUrl) : Seo;

    /// <summary>The page title when there is no SEO block.</summary>
    public string FallbackTitle => options.Demo ? Demo.DemoNotices.Title(Site.Name) : Site.Name;

    public string T(string key, params object[] args) => Rendering.Strings.T(Locale, key, args);

    public string Href(string path) =>
        LocalePrefix.Length == 0 || !path.StartsWith('/') ? path : path == "/" ? LocalePrefix : LocalePrefix + path;

    /// <summary>
    /// Language links from the item's hreflang alternates. Locales the alternates don't list (the API currently
    /// lists only the default locale) fall back to the same path under that locale's prefix.
    /// </summary>
    /// <param name="localized">False for a page served at one address only (the shop, a form page): it offers no other language.</param>
    public static IReadOnlyList<LanguageLink> BuildLanguages(SiteInfo site, string publicUrl, SeoBlock? seo, string unprefixedPath, string currentLocale, bool localized = true)
    {
        if (site.Locales.Count < 2 || !localized) return [];
        var links = new List<LanguageLink>();
        foreach (var loc in site.Locales)
        {
            var alt = seo?.Alternates?.FirstOrDefault(a => string.Equals(a.Hreflang, loc, StringComparison.OrdinalIgnoreCase));
            var href = alt is not null ? LocalPath(alt.Href, site, publicUrl) : null;
            href ??= loc == site.DefaultLocale ? unprefixedPath : "/" + loc + (unprefixedPath == "/" ? "" : unprefixedPath);
            links.Add(new LanguageLink(loc, Rendering.Strings.LanguageName(loc), href, loc == currentLocale));
        }
        return links;
    }

    private static string? LocalPath(string href, SiteInfo site, string publicUrl)
    {
        foreach (var b in new[] { site.BaseUrl, publicUrl })
            if (b.Length > 0 && href.StartsWith(b, StringComparison.OrdinalIgnoreCase))
            {
                var p = href[b.Length..];
                return p.Length == 0 ? "/" : p;
            }
        return href.StartsWith('/') ? href : null;
    }
}
