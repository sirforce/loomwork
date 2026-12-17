using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Cms;

public enum RouteKind { Page, Item }

public sealed record RouteEntry(string Path, RouteKind Kind, string TypeKey, string Slug, int? Id, string Title);

public sealed record NavItem(string Label, string Path);

/// <summary>Which content lives at which path, plus the navigation built from it.</summary>
public sealed class RouteIndex
{
    private readonly Dictionary<string, RouteEntry> _byPath;

    private RouteIndex(Dictionary<string, RouteEntry> byPath, IReadOnlyList<NavItem> nav, string faqPath)
    {
        _byPath = byPath;
        Nav = nav;
        FaqPath = faqPath;
    }

    public IReadOnlyList<NavItem> Nav { get; }
    /// <summary>Where the FAQ lives: the path of the faqs collection's url_pattern ("/faq#{fields.slug}" → "/faq").</summary>
    public string FaqPath { get; }
    public IEnumerable<RouteEntry> Entries => _byPath.Values;

    public RouteEntry? Find(string path) => _byPath.GetValueOrDefault(UrlPatterns.Normalize(path));

    public RouteEntry? FindItem(string collection, int id) =>
        _byPath.Values.FirstOrDefault(e => e.Kind == RouteKind.Item && e.TypeKey == collection && e.Id == id);

    public static RouteIndex Build(IEnumerable<RouteEntry> entries, SiteInfo site, SchemaRegistry schema, string locale)
    {
        var byPath = new Dictionary<string, RouteEntry>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in entries) byPath.TryAdd(e.Path, e);

        var faqs = schema.Collection("faqs");
        var faqPath = UrlPatterns.Prefix(faqs?.UrlPattern) is { } fp && fp != "/" ? fp : "/faq";
        var blog = site.BlogPath;
        var pages = byPath.Values.Where(e => e.Kind == RouteKind.Page).ToList();

        var nav = new List<NavItem>();
        if (pages.FirstOrDefault(p => p.TypeKey == "home") is { } home) nav.Add(new NavItem(Strings.T(locale, "home"), home.Path));
        foreach (var p in pages.Where(p => p.TypeKey == "landing-page" && p.Path != faqPath && p.Path != blog))
            nav.Add(new NavItem(p.Title, p.Path));
        nav.Add(new NavItem(byPath.TryGetValue(blog, out var bp) ? bp.Title : Html.Humanize(blog.Trim('/').Split('/').Last()), blog));
        if (faqs is not null || byPath.ContainsKey(faqPath))
            nav.Add(new NavItem(byPath.TryGetValue(faqPath, out var f) && f.Title.Length <= 24 ? f.Title : Strings.T(locale, "faq"), faqPath));
        foreach (var p in pages.Where(p => p.TypeKey == "contact-page"))
            nav.Add(new NavItem(p.Title, p.Path));

        return new RouteIndex(byPath, nav, faqPath);
    }
}
