using System.Globalization;
using System.Text.Json.Nodes;
using Demo_ = Loomwork.Starter.Demo;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Rendering;

/// <summary>What the renderers need besides the content: schema, image sizes, locale and link rules.</summary>
public sealed class RenderContext
{
    private bool _eagerUsed;

    public SchemaRegistry Schema { get; init; } = SchemaRegistry.Empty;
    public ImageCatalog Images { get; init; } = ImageCatalog.Empty;
    public string Locale { get; init; } = "en";
    /// <summary>"" for the default locale, "/fr" for French and so on.</summary>
    public string LocalePrefix { get; init; } = "";
    /// <summary>A public demo (LOOMWORK_DEMO=true): fictitious-content notes, and transaction buttons go to /demo.</summary>
    public bool Demo { get; init; }
    /// <summary>The CMS has a commerce catalog (spec 057): on demos, buy links to /shop go to the (test-mode) shop, not /demo.</summary>
    public bool Commerce { get; init; }
    /// <summary>
    /// What a contact page's form slot shows: this HTML (the /contact page passes the CMS form), or, when null, a
    /// button to /contact.
    /// </summary>
    public string? ContactFormHtml { get; init; }
    /// <summary>The site's social profiles (spec 062): what a <c>social_links</c> section without its own links shows.</summary>
    public IReadOnlyList<SocialLink> SiteSocial { get; init; } = [];

    /// <summary>The title of the page or item being rendered; gallery captions fall back to it ("Kyoto — photo 2 of 5").</summary>
    public string? Title { get; set; }

    public CultureInfo Culture
    {
        get
        {
            try { return CultureInfo.GetCultureInfo(Locale); }
            catch (CultureNotFoundException) { return CultureInfo.InvariantCulture; }
        }
    }

    public string T(string key, params object[] args) => Strings.T(Locale, key, args);

    /// <summary>Site-relative links get the locale prefix; other URLs are left alone.</summary>
    public string Href(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return "#";
        if (LocalePrefix.Length == 0 || !url.StartsWith('/') || url.StartsWith("//")) return url;
        if (url == LocalePrefix || url.StartsWith(LocalePrefix + "/") || url.StartsWith(LocalePrefix + "#")) return url;
        return url == "/" ? LocalePrefix : LocalePrefix + url;
    }

    /// <summary>
    /// The href of a call to action. On demos, buttons that would buy, book, sign up or apply lead to /demo, which
    /// explains that nothing here is real.
    /// </summary>
    public string ActionHref(string? label, string? url) =>
        Demo && !(Commerce && Loomwork.Starter.Commerce.ShopRules.IsShopLink(url)) && Demo_.DemoNotices.IsTransaction(label, url)
            ? Href(Demo_.DemoNotices.DemoPath) : Href(url);

    /// <summary>The demo note for content a real business would ask visitors to act on; "" when not a demo or not actionable.</summary>
    public string NoteFor(string? typeKey, JsonNode? fields = null, string? extraClass = null, bool deep = true) =>
        Demo && Demo_.DemoNotices.IsActionable(typeKey, fields, deep) ? Demo_.DemoNotices.InlineNote(extraClass) : "";

    /// <summary>True once per page: the first (above the fold) image loads eagerly, the rest lazily.</summary>
    public bool TakeEager()
    {
        if (_eagerUsed) return false;
        _eagerUsed = true;
        return true;
    }

    /// <summary>Marks the eager image as used, e.g. when the page has no hero image but a featured image elsewhere.</summary>
    public void SkipEager() => _eagerUsed = true;
}
