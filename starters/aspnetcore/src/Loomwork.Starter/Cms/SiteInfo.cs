using System.Text.Json.Nodes;

namespace Loomwork.Starter.Cms;

/// <summary>Public site settings from GET /v2/seo/site/: name, base URL, locales, logo, defaults.</summary>
public sealed record SiteInfo
{
    public string Name { get; init; } = "Loomwork site";
    public string BaseUrl { get; init; } = "";
    public string DefaultLocale { get; init; } = "en";
    public IReadOnlyList<string> Locales { get; init; } = ["en"];
    public string PostsPattern { get; init; } = "/blog/{slug}";
    public string? Logo { get; init; }
    public string? TwitterSite { get; init; }
    public string? DefaultOgImage { get; init; }
    public string? Summary { get; init; }
    public string TitleSeparator { get; init; } = " | ";
    public bool NoIndex { get; init; }
    public JsonObject? Organization { get; init; }
    /// <summary>The site theme (spec 060, <c>theme</c> in the site settings), validated; null when the site has none.</summary>
    public Theming.ResolvedTheme? Theme { get; init; }
    /// <summary>Notification banners (spec 061, <c>banners</c>): the ones active now, as the API returns them; <see cref="Rendering.Banners.Active"/> picks a page's.</summary>
    public JsonNode? Banners { get; init; }
    /// <summary>When the set of active banners next changes (<c>banners_next_change_at</c>): caches of these settings expire then.</summary>
    public string? BannersNextChangeAt { get; init; }
    /// <summary>The site's social profiles (spec 062, <c>social</c>), cleaned: known networks, https (mailto: for email) URLs, labels.</summary>
    public IReadOnlyList<Rendering.SocialLink> Social { get; init; } = [];
    /// <summary>The sharing options (spec 062, <c>sharing</c>) with defaults: share networks, page kinds with a share bar, X via handle.</summary>
    public Rendering.SiteSharing Sharing { get; init; } = Rendering.Social.DefaultSharing;
    /// <summary>The theme stylesheet served at /theme.css (empty without a theme), computed once per settings load.</summary>
    public string ThemeCss => _themeCss ??= Theming.SiteTheme.Css(Theme);
    /// <summary>A hash of <see cref="ThemeCss"/>: its ETag and the <c>?v=</c> that busts browser caches when the theme changes.</summary>
    public string ThemeVersion => _themeVersion ??= Theming.SiteTheme.Version(ThemeCss);
    private string? _themeCss;
    private string? _themeVersion;

    /// <summary>Where the blog index lives: the posts url_pattern without its {slug}.</summary>
    public string BlogPath => UrlPatterns.Prefix(PostsPattern) is { } p && p != "/" ? p : "/blog";

    public bool IsLocale(string? segment) =>
        segment is not null && segment != DefaultLocale && Locales.Contains(segment, StringComparer.OrdinalIgnoreCase);

    public static SiteInfo Parse(JsonNode? node)
    {
        if (node is not JsonObject o) return new SiteInfo();
        var locales = (o["locales"] as JsonArray)?.Select(x => x?.ToString() ?? "").Where(x => x.Length > 0).ToList();
        var def = (string?)o["default_locale"] ?? locales?.FirstOrDefault() ?? "en";
        locales ??= [def];
        if (!locales.Contains(def)) locales.Insert(0, def);
        return new SiteInfo
        {
            Name = (string?)o["name"] ?? "Loomwork site",
            BaseUrl = ((string?)o["base_url"] ?? "").TrimEnd('/'),
            DefaultLocale = def,
            Locales = locales,
            PostsPattern = (string?)o["posts"]?["url_pattern"] ?? "/blog/{slug}",
            Logo = (string?)o["organization"]?["logo"],
            TwitterSite = (string?)o["twitter_site"],
            DefaultOgImage = (string?)o["default_og_image"],
            Summary = (string?)o["llms"]?["summary"],
            TitleSeparator = (string?)o["title_separator"] ?? " | ",
            NoIndex = o["noindex"] is JsonValue v && v.TryGetValue(out bool b) && b,
            Organization = o["organization"] as JsonObject,
            Theme = Theming.SiteTheme.Resolve(o["theme"]),
            Banners = o["banners"] is JsonArray banners ? banners.DeepClone() : null,
            BannersNextChangeAt = o["banners_next_change_at"] is JsonValue next && next.TryGetValue(out string? at) ? at : null,
            Social = Rendering.Social.SocialLinks(o["social"]),
            Sharing = Rendering.Social.ResolveSharing(o["sharing"]),
        };
    }
}
