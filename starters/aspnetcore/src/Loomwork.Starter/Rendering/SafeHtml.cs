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
