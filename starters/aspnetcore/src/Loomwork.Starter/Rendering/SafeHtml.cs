using AngleSharp.Dom;
using Ganss.Xss;

namespace Loomwork.Starter.Rendering;

/// <summary>
/// The one place CMS rich text is cleaned before it is written into a page. Editors' HTML is content, not code:
/// text formatting, headings, lists, links, images, figures, tables, quotes and code stay; scripts, styles, event
/// handlers, forms, <c>javascript:</c> and <c>data:</c> URLs and <c>srcdoc</c> go. An iframe stays only when it
/// points at an allowed video host (<see cref="DefaultEmbedHosts"/>, or <c>LOOMWORK_EMBED_HOSTS</c>). Every renderer
/// that outputs a wysiwyg field, a post body, an FAQ answer or a product description calls
/// <see cref="Sanitize"/> (usually through <see cref="Rich"/>).
/// </summary>
public static class SafeHtml
{
    /// <summary>Hosts an embedded player may come from, over https only.</summary>
    public static readonly IReadOnlyList<string> DefaultEmbedHosts = ["www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com"];

    private static readonly string[] Tags =
    [
        "a", "abbr", "b", "blockquote", "br", "caption", "cite", "code", "col", "colgroup", "dd", "del", "details", "div",
        "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "iframe", "img", "ins",
        "kbd", "li", "mark", "ol", "p", "picture", "pre", "q", "s", "small", "source", "span", "strong", "sub", "summary",
        "sup", "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "u", "ul",
    ];

    private static readonly string[] Attributes =
    [
        "href", "target", "rel", "title", "src", "srcset", "sizes", "alt", "width", "height", "loading", "decoding",
        "class", "id", "lang", "dir", "colspan", "rowspan", "scope", "start", "reversed", "datetime", "cite", "open",
        "media", "type", "style", "allow", "allowfullscreen", "frameborder", "referrerpolicy",
        // The lightbox reads these from rich-text images (Lightbox.WrapHtmlImages).
        "data-lightbox", "data-no-lightbox",
    ];

    private static volatile State _state = new(DefaultEmbedHosts);

    /// <summary>The hosts iframes may point at; an empty list removes every iframe.</summary>
    public static IReadOnlyList<string> EmbedHosts => _state.Hosts;

    /// <summary>Replaces the iframe allowlist (hosts, lower case, no scheme). Null keeps the defaults.</summary>
    public static void Configure(IEnumerable<string>? embedHosts) =>
        _state = new State(embedHosts?.Select(h => h.Trim().ToLowerInvariant()).Where(h => h.Length > 0).Distinct().ToList() ?? DefaultEmbedHosts);

    /// <summary>"player.example.com, www.youtube.com" → the allowlist; null or blank → the defaults.</summary>
    public static IReadOnlyList<string>? ParseHosts(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);

    /// <summary>CMS HTML with everything outside the allowlist removed. Text without markup is returned as it is.</summary>
    public static string Sanitize(string? html)
    {
        if (string.IsNullOrEmpty(html)) return "";
        if (html.IndexOf('<') < 0 && html.IndexOf('&') < 0) return html;
        return _state.Sanitizer.Sanitize(html);
    }

    /// <summary>What the content of a form's ending may hold (spec 080): text, links, lists, two heading levels and a quote.</summary>
    public static readonly IReadOnlyList<string> EndingTags =
        ["p", "br", "strong", "b", "em", "i", "u", "a", "ul", "ol", "li", "h3", "h4", "blockquote"];

    private static readonly Lazy<HtmlSanitizer> Ending = new(EndingSanitizer);

    /// <summary>
    /// The content of a form's ending, cleaned for the page: only <see cref="EndingTags"/>, no attribute but a link's
    /// <c>href</c>. A link keeps its address when it is http(s) (it then gets <c>rel="noopener noreferrer"</c>),
    /// <c>mailto:</c>, <c>tel:</c> or a path of this site; any other address is dropped and the text stays.
    /// </summary>
    public static string SanitizeEnding(string? html) => string.IsNullOrEmpty(html) ? "" : Ending.Value.Sanitize(html);

    /// <summary>An http(s) address with a host, without spaces, control characters or backslashes.</summary>
    public static bool IsHttpUrl(string? url) =>
        url is { Length: > 0 and <= 2000 } && !url.Any(c => c == '\\' || char.IsControl(c) || char.IsWhiteSpace(c)) &&
        (url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || url.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) &&
        Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme is "http" or "https" && u.Host.Length > 0;

    /// <summary>A path of this site: it starts with one slash (not <c>//</c> or <c>/\</c>, which browsers read as another host).</summary>
    public static bool IsSitePath(string? url) =>
        url is { Length: > 0 and <= 2000 } && url[0] == '/' && !(url.Length > 1 && url[1] == '/') &&
        !url.Any(c => c == '\\' || char.IsControl(c));

    /// <summary>
    /// Whether the site may send a respondent to this path after a submission (<c>ending.page.path</c>, spec 080
    /// step 2): it starts with one slash (not <c>//</c> or <c>/\</c>), holds no whitespace or control character and
    /// is at most 2,000 characters. The same rule as <c>isEndingPagePath</c> of the form engine.
    /// </summary>
    public static bool IsEndingPagePath(string? path) =>
        path is { Length: > 0 and <= 2000 } && path[0] == '/' && !(path.Length > 1 && path[1] is '/' or '\\') &&
        !path.Any(c => c <= ' ' || char.IsWhiteSpace(c) || (c >= '\u007f' && c <= '\u009f'));

    private static bool IsContactUrl(string url) =>
        (url.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase) || url.StartsWith("tel:", StringComparison.OrdinalIgnoreCase)) &&
        !url.Any(c => c == '\\' || char.IsControl(c));

    private static HtmlSanitizer EndingSanitizer()
    {
        var s = new HtmlSanitizer();
        s.AllowedTags.Clear();
        foreach (var t in EndingTags) s.AllowedTags.Add(t);
        s.AllowedAttributes.Clear();
        s.AllowedAttributes.Add("href");
        s.AllowedSchemes.Clear();
        foreach (var scheme in new[] { "http", "https", "mailto", "tel" }) s.AllowedSchemes.Add(scheme);
        s.AllowedCssProperties.Clear();
        s.AllowedAtRules.Clear();
        s.AllowDataAttributes = false;
        s.KeepChildNodes = true;
        s.RemovingTag += (_, e) =>
        {
            if (e.Tag.LocalName is "script" or "style" or "noscript" or "template" or "textarea" or "title" or "object" or "embed" or "svg" or "math" or "select" or "option" or "head" or "iframe")
                e.Tag.InnerHtml = "";
        };
        s.PostProcessDom += (_, e) =>
        {
            foreach (var el in e.Document.QuerySelectorAll("*").ToList())
            {
                var href = el.LocalName == "a" ? el.GetAttribute("href")?.Trim() : null;
                foreach (var name in el.Attributes.Select(a => a.Name).ToList()) el.RemoveAttribute(name);
                if (href is null) continue;
                if (IsHttpUrl(href))
                {
                    el.SetAttribute("href", href);
                    el.SetAttribute("rel", "noopener noreferrer");
                }
                else if (IsSitePath(href) || IsContactUrl(href)) el.SetAttribute("href", href);
            }
        };
        return s;
    }

    /// <summary>Sanitized rich text with its images linked for the lightbox: what goes inside a <c>.prose</c> block.</summary>
    public static string Rich(string? html, string? group = null) => Lightbox.WrapHtmlImages(Sanitize(html), group);

    private sealed class State
    {
        public IReadOnlyList<string> Hosts { get; }
        public HtmlSanitizer Sanitizer { get; }

        public State(IReadOnlyList<string> hosts)
        {
            Hosts = hosts;
            var s = new HtmlSanitizer();
            s.AllowedTags.Clear();
            foreach (var t in Tags) s.AllowedTags.Add(t);
            s.AllowedAttributes.Clear();
            foreach (var a in Attributes) s.AllowedAttributes.Add(a);
            s.AllowedSchemes.Clear();
            foreach (var scheme in new[] { "http", "https", "mailto", "tel" }) s.AllowedSchemes.Add(scheme);
            // The editor's text alignment is the only inline style kept.
            s.AllowedCssProperties.Clear();
            s.AllowedCssProperties.Add("text-align");
            s.AllowedAtRules.Clear();
            s.AllowDataAttributes = false;
            // A removed wrapper (for example <font> or <section>) keeps its text; script and style lose theirs.
            s.KeepChildNodes = true;
            s.RemovingTag += (_, e) =>
            {
                if (e.Tag.LocalName is "script" or "style" or "noscript" or "template" or "textarea" or "title" or "object" or "embed" or "svg" or "math" or "select" or "option" or "head")
                    e.Tag.InnerHtml = "";
            };
            s.PostProcessDom += (_, e) =>
            {
                foreach (var frame in e.Document.QuerySelectorAll("iframe").ToList())
                {
                    if (!AllowedEmbed(frame.GetAttribute("src"), hosts)) { frame.Remove(); continue; }
                    frame.RemoveAttribute("srcdoc");
                    frame.RemoveAttribute("id");
                }
                foreach (var a in e.Document.QuerySelectorAll("a[target]"))
                {
                    if (a.GetAttribute("target") == "_blank") a.SetAttribute("rel", "noopener noreferrer");
                    else a.RemoveAttribute("target");
                }
            };
            Sanitizer = s;
        }
    }

    /// <summary>An https URL whose host is on the list.</summary>
    public static bool AllowedEmbed(string? src, IReadOnlyList<string> hosts) =>
        !string.IsNullOrWhiteSpace(src) && Uri.TryCreate(src.Trim(), UriKind.Absolute, out var u) && u.Scheme == Uri.UriSchemeHttps &&
        hosts.Contains(u.Host.ToLowerInvariant());
}
