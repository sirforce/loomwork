using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Loomwork.Starter.Rendering;

/// <summary>One candidate of a srcset: a width descriptor (640w) or a density (2x; none means 1x).</summary>
public sealed record SrcsetCandidate(string Url, int? W, double? X);

/// <summary>
/// Image lightbox, server side: wraps an enlargeable image in <c>&lt;a href="(largest source)" data-lightbox&gt;</c>, so
/// without JavaScript the link opens the full image and with it wwwroot/js/lightbox.js opens a modal viewer. The same
/// rules and markup as the JavaScript starters' lightbox.ts:
/// <list type="bullet">
/// <item><c>data-lightbox="auto"</c> (what these helpers emit): the browser switches the link off when the full image
/// isn't meaningfully (1.25×) larger than it is shown; <c>data-lightbox</c> without a value always opens.</item>
/// <item>An image needs alt text, and at least <see cref="MinWidth"/> pixels when its width is known (SVGs excepted).
/// An image in a gallery (<see cref="GalleryLink"/>) needs no alt text and always opens, so the whole gallery can be
/// browsed; its caption (<see cref="GalleryCaption"/>) is never empty.</item>
/// <item><c>data-no-lightbox</c> on an image or any container opts out; <c>data-lightbox-group</c> on a container makes
/// its links browse together.</item>
/// </list>
/// </summary>
public static partial class Lightbox
{
    /// <summary>Below this known width an image is not worth enlarging (icons, logos, thumbnails of thumbnails).</summary>
    public const int MinWidth = 240;

    public static bool IsVector(string? url) => url is not null && Vector().IsMatch(url);

    /// <summary>No script or data URLs: only site-relative, relative or http(s) links.</summary>
    private static bool SafeHref(string url)
    {
        var m = Scheme().Match(url);
        return !m.Success || m.Groups[1].Value.Equals("http", StringComparison.OrdinalIgnoreCase) || m.Groups[1].Value.Equals("https", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// May this image get a lightbox link? Alt text required and, when its width is known, at least <see cref="MinWidth"/>;
    /// <paramref name="always"/> skips both, <paramref name="gallery"/> (an image in a gallery) the alt text check only.
    /// </summary>
    public static bool Eligible(string? url, string? alt, (int Width, int Height)? size = null, bool always = false, bool gallery = false) =>
        Eligible(url, alt, size?.Width, always, gallery);

    private static bool Eligible(string? url, string? alt, double? width, bool always, bool gallery = false)
    {
        if (string.IsNullOrWhiteSpace(url) || !SafeHref(url)) return false;
        if (always) return true;
        if (!gallery && string.IsNullOrWhiteSpace(alt)) return false;
        return !(width is > 0 and < MinWidth && !IsVector(url));
    }

    /// <summary>The opening tag of the link around an image (close it with <c>&lt;/a&gt;</c>); attribute order as lightbox.ts's lightboxLinkOpen.</summary>
    public static string LinkOpen(string href, string? alt, (int Width, int Height)? size = null, string? group = null,
        string? caption = null, string? credit = null, bool always = false, bool gallery = false) =>
        LinkOpen(href, alt, size?.Width, size?.Height, group, caption, credit, always, gallery);

    private static string LinkOpen(string href, string? alt, double? width, double? height, string? group, string? caption, string? credit, bool always,
        bool gallery = false)
    {
        var sb = new StringBuilder("<a class=\"lw-lightbox-link\"");
        sb.Append($" href=\"{Html.E(href)}\"");
        sb.Append(always || gallery ? " data-lightbox" : " data-lightbox=\"auto\"");
        var label = alt?.Trim();
        if (string.IsNullOrEmpty(label) && gallery) label = caption?.Trim();
        sb.Append($" aria-label=\"{Html.E(string.IsNullOrEmpty(label) ? "Enlarge image" : $"Enlarge image: {label}")}\"");
        if (width is > 0 && height is > 0)
            sb.Append($" data-lightbox-width=\"{width.Value.ToString(CultureInfo.InvariantCulture)}\" data-lightbox-height=\"{height.Value.ToString(CultureInfo.InvariantCulture)}\"");
        if (!string.IsNullOrEmpty(group)) sb.Append($" data-lightbox-group=\"{Html.E(group)}\"");
        if (!string.IsNullOrEmpty(caption)) sb.Append($" data-lightbox-caption=\"{Html.E(caption)}\"");
        if (!string.IsNullOrEmpty(credit)) sb.Append($" data-lightbox-credit=\"{Html.E(credit)}\"");
        return sb.Append('>').ToString();
    }

    /// <summary>
    /// Wraps <paramref name="imgHtml"/> (an image of <paramref name="url"/>) in a lightbox link when it is eligible, sized
    /// from the media library; otherwise returns it unchanged. <paramref name="href"/>: the largest source when it isn't <paramref name="url"/>.
    /// </summary>
    public static string Link(string imgHtml, string? url, string? alt, RenderContext ctx, string? group = null, bool always = false,
        string? href = null, string? caption = null, string? credit = null)
    {
        if (string.IsNullOrWhiteSpace(url)) return imgHtml;
        var size = ctx.Images.Size(url);
        var target = string.IsNullOrEmpty(href) ? url : href;
        if (!Eligible(target, alt, size, always)) return imgHtml;
        return LinkOpen(target, alt, size, group, caption, credit, always) + imgHtml + "</a>";
    }

    /// <summary>
    /// Caption of the <paramref name="index"/>th of <paramref name="count"/> gallery images: its alt text, else
    /// "&lt;title&gt; — photo 2 of 5", else "Photo 2 of 5" (one image: "&lt;title&gt; — photo", "Photo"). Never empty.
    /// </summary>
    public static string GalleryCaption(string? alt, string? title, int index, int count)
    {
        var own = alt?.Trim();
        if (!string.IsNullOrEmpty(own)) return own;
        var name = title?.Trim();
        var position = count > 1 ? $"photo {index + 1} of {count}" : "photo";
        return string.IsNullOrEmpty(name) ? char.ToUpperInvariant(position[0]) + position[1..] : $"{name} — {position}";
    }

    /// <summary>
    /// One image of a gallery: wrapped in a link that always opens (alt text or not, unless the image is tiny), named
    /// and captioned by <see cref="GalleryCaption"/>. Put the gallery's links in one <c>[data-lightbox-group]</c>
    /// container so they browse together ("2 of 5").
    /// </summary>
    public static string GalleryLink(string imgHtml, string? url, string? alt, string? title, int index, int count, RenderContext ctx,
        string? group = null, string? href = null)
    {
        if (string.IsNullOrWhiteSpace(url)) return imgHtml;
        var size = ctx.Images.Size(url);
        var target = string.IsNullOrEmpty(href) ? url : href;
        if (!Eligible(target, alt, size, gallery: true)) return imgHtml;
        var caption = GalleryCaption(alt, title, index, count);
        return LinkOpen(target, alt, size, group, caption, null, gallery: true) + imgHtml + "</a>";
    }

    /// <summary>Parses a srcset attribute (URLs may contain commas; descriptors are optional).</summary>
    public static IReadOnlyList<SrcsetCandidate> ParseSrcset(string? srcset)
    {
        var list = new List<SrcsetCandidate>();
        var s = srcset ?? "";
        var i = 0;
        while (i < s.Length)
        {
            while (i < s.Length && (char.IsWhiteSpace(s[i]) || s[i] == ',')) i++;
            if (i >= s.Length) break;
            var j = i;
            while (j < s.Length && !char.IsWhiteSpace(s[j])) j++;
            var url = s[i..j];
            i = j;
            var descriptor = new StringBuilder();
            if (url.EndsWith(',')) url = url.TrimEnd(',');
            else
                while (i < s.Length && s[i] != ',') descriptor.Append(s[i++]);
            if (url.Length == 0) continue;
            var d = descriptor.ToString().Trim();
            var w = WidthDescriptor().Match(d);
            var x = DensityDescriptor().Match(d);
            list.Add(new SrcsetCandidate(url,
                w.Success ? int.Parse(w.Groups[1].Value, CultureInfo.InvariantCulture) : null,
                x.Success ? double.Parse(x.Groups[1].Value, CultureInfo.InvariantCulture) : d.Length > 0 ? null : 1));
        }
        return list;
    }

    /// <summary>The biggest candidate of a srcset: by width descriptor, else by density. Null for an empty srcset.</summary>
    public static SrcsetCandidate? LargestCandidate(string? srcset)
    {
        SrcsetCandidate? best = null;
        foreach (var c in ParseSrcset(srcset))
        {
            if (best is null) best = c;
            else if (c.W is not null && (best.W is null || c.W > best.W)) best = c;
            else if (c.W is null && best.W is null && (c.X ?? 1) > (best.X ?? 1)) best = c;
        }
        return best;
    }

    /// <summary>The largest available source of an image: the link's href, else the srcset's biggest candidate, else src.</summary>
    public static string LargestSource(string? src, string? srcset = null, string? href = null) =>
        !string.IsNullOrEmpty(href) ? href : LargestCandidate(srcset)?.Url ?? src ?? "";

    /// <summary>
    /// Rich text: wraps every eligible <c>&lt;img&gt;</c> that isn't already inside a link in a lightbox link to its
    /// largest source. Images without alt text, with <c>data-no-lightbox</c>, <c>role="presentation"</c> or
    /// <c>aria-hidden="true"</c> stay as they are; <c>data-lightbox</c> on an image forces it. Running it twice changes nothing.
    /// </summary>
    public static string WrapHtmlImages(string? html, string? group = null)
    {
        if (string.IsNullOrEmpty(html) || !HasImg().IsMatch(html)) return html ?? "";
        var depth = 0;
        return Tag().Replace(html, m =>
        {
            var tag = m.Value;
            if (OpenA().IsMatch(tag)) { depth++; return tag; }
            if (CloseA().IsMatch(tag)) { depth = Math.Max(0, depth - 1); return tag; }
            if (depth > 0) return tag;
            var a = TagAttrs(tag);
            if (!a.TryGetValue("src", out var src) || src.Length == 0 || a.ContainsKey("data-no-lightbox") ||
                Decorative().IsMatch(a.GetValueOrDefault("role") ?? "") || a.GetValueOrDefault("aria-hidden") == "true")
                return tag;
            var always = a.TryGetValue("data-lightbox", out var marked) && marked != "auto";
            var alt = DecodeQuotes(a.GetValueOrDefault("alt") ?? "");
            var sized = !a.ContainsKey("srcset");
            var width = sized ? Num(a.GetValueOrDefault("width")) : null;
            var height = sized ? Num(a.GetValueOrDefault("height")) : null;
            var href = DecodeQuotes(LargestSource(src, a.GetValueOrDefault("srcset")));
            if (!Eligible(href, alt, width, always)) return tag;
            return LinkOpen(href, alt, width, height, group, null, null, always) + tag + "</a>";
        });
    }

    private static double? Num(string? v) =>
        double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && d > 0 ? d : null;

    /// <summary>The attributes of one start tag (values as written, still entity-encoded).</summary>
    private static Dictionary<string, string> TagAttrs(string tag)
    {
        var d = new Dictionary<string, string>(StringComparer.Ordinal);
        var body = TagEnd().Replace(TagName().Replace(tag, "", 1), "");
        foreach (Match a in Attr().Matches(body))
        {
            var v = a.Groups[2].Success ? a.Groups[2].Value : a.Groups[3].Success ? a.Groups[3].Value : a.Groups[4].Success ? a.Groups[4].Value : "";
            d[a.Groups[1].Value.ToLowerInvariant()] = v;
        }
        return d;
    }

    private static string DecodeQuotes(string v) => v.Replace("&quot;", "\"").Replace("&#39;", "'").Replace("&apos;", "'").Replace("&amp;", "&");

    [GeneratedRegex(@"\.svg(?:[?#]|$)", RegexOptions.IgnoreCase)] private static partial Regex Vector();
    [GeneratedRegex(@"^\s*([a-zA-Z][a-zA-Z0-9+.\-]*):")] private static partial Regex Scheme();
    [GeneratedRegex(@"^(\d+)w$", RegexOptions.IgnoreCase)] private static partial Regex WidthDescriptor();
    [GeneratedRegex(@"^(\d*\.?\d+)x$", RegexOptions.IgnoreCase)] private static partial Regex DensityDescriptor();
    [GeneratedRegex(@"<img\b", RegexOptions.IgnoreCase)] private static partial Regex HasImg();
    [GeneratedRegex(@"<a\b[^>]*>|</a\s*>|<img\b[^>]*>", RegexOptions.IgnoreCase)] private static partial Regex Tag();
    [GeneratedRegex(@"^<a\b", RegexOptions.IgnoreCase)] private static partial Regex OpenA();
    [GeneratedRegex(@"^</a", RegexOptions.IgnoreCase)] private static partial Regex CloseA();
    [GeneratedRegex(@"^(presentation|none)$", RegexOptions.IgnoreCase)] private static partial Regex Decorative();
    [GeneratedRegex(@"^<\w+")] private static partial Regex TagName();
    [GeneratedRegex(@"/?>$")] private static partial Regex TagEnd();
    [GeneratedRegex(@"([^\s=/>]+)(?:\s*=\s*(?:""([^""]*)""|'([^']*)'|([^\s>]+)))?")] private static partial Regex Attr();
}
