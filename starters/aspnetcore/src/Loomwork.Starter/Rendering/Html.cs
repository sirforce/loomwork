using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loomwork.Starter.Rendering;

/// <summary>Small HTML and JSON helpers shared by the renderers.</summary>
public static partial class Html
{
    /// <summary>Encodes text for HTML content and double-quoted attributes.</summary>
    public static string E(string? s)
    {
        if (string.IsNullOrEmpty(s)) return "";
        var sb = new StringBuilder(s.Length + 16);
        foreach (var c in s)
            sb.Append(c switch
            {
                '&' => "&amp;",
                '<' => "&lt;",
                '>' => "&gt;",
                '"' => "&quot;",
                '\'' => "&#39;",
                _ => c.ToString(),
            });
        return sb.ToString();
    }

    /// <summary>A safe href: http(s), mailto, tel, site-relative paths and #anchors; anything else becomes "#".</summary>
    public static string Url(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return "#";
        var u = url.Trim();
        if (u.Contains('\\') || u.Any(char.IsControl)) return "#";
        if (u.StartsWith('/') && !u.StartsWith("//")) return E(u);
        if (u.StartsWith('#')) return E(u);
        if (u.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            u.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
            u.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase) ||
            u.StartsWith("tel:", StringComparison.OrdinalIgnoreCase))
            return E(u);
        return "#";
    }

    public static string StripTags(string? html) =>
        string.IsNullOrEmpty(html) ? "" : Whitespace().Replace(System.Net.WebUtility.HtmlDecode(Tags().Replace(html, " ")), " ").Trim();

    public static string Truncate(string s, int max)
    {
        if (s.Length <= max) return s;
        var cut = s.LastIndexOf(' ', max);
        return s[..(cut > max / 2 ? cut : max)].TrimEnd(',', '.', ';', ':') + "…";
    }

    /// <summary>"cold-brew" / "sort_order" → "Cold brew" / "Sort order".</summary>
    public static string Humanize(string? s)
    {
        if (string.IsNullOrEmpty(s)) return "";
        var t = s.Replace('-', ' ').Replace('_', ' ').Trim();
        return t.Length == 0 ? "" : char.ToUpper(t[0], CultureInfo.InvariantCulture) + t[1..];
    }

    /// <summary>
    /// A schema field name as a visitor reads it: a trailing note for editors in brackets is dropped
    /// ("Starting price (USD)" → "Starting price", "Joined (year)" → "Joined").
    /// </summary>
    public static string Label(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return "";
        var t = TrailingBrackets().Replace(name, "").Trim();
        return t.Length == 0 ? name.Trim() : t;
    }

    /// <summary>
    /// A choice as words: "FULL_TIME" → "Full time", "working-together" → "Working together". Values an editor
    /// already wrote as text ("On-site", "B2B technology") and short codes ("USD") stay as they are.
    /// </summary>
    /// <param name="options">The field's choices: when all of them are constants ("YEAR", "HOUR"), a one-word value is one too.</param>
    public static string Choice(string? value, IReadOnlyList<string>? options = null)
    {
        if (string.IsNullOrEmpty(value)) return "";
        var constants = options is { Count: > 1 } && options.All(o => AllCaps().IsMatch(o));
        if (Constant().IsMatch(value) || (constants && AllCaps().IsMatch(value))) return Humanize(value.ToLowerInvariant());
        return LowerSlug().IsMatch(value) ? Humanize(value) : value;
    }

    /// <summary>What a link to a bare address shows: the address without its scheme or a closing slash.</summary>
    public static string LinkText(string url) => Scheme().Replace(url, "").TrimEnd('/');

    public static string Slugify(string? s) =>
        string.IsNullOrEmpty(s) ? "" : NonSlug().Replace(s.ToLowerInvariant(), "-").Trim('-');

    /// <summary>A JSON scalar as a string (strings, numbers, booleans); null for objects, arrays and null.</summary>
    public static string? Str(JsonNode? node)
    {
        if (node is not JsonValue v) return null;
        if (v.TryGetValue(out string? s)) return string.IsNullOrWhiteSpace(s) ? null : s;
        return v.ToJsonString().Trim('"');
    }

    public static string? Str(JsonObject? o, string key) => o is null ? null : Str(o[key]);

    public static string? FirstStr(JsonObject? o, params string[] keys)
    {
        foreach (var k in keys)
            if (Str(o, k) is { } s) return s;
        return null;
    }

    /// <summary>
    /// Alt text of the <paramref name="index"/>th image of media field <paramref name="key"/>: the matching entry of a
    /// parallel <c>{key}_alt</c> list, or (first image only) a single <c>{key}_alt</c> string.
    /// </summary>
    public static string? AltAt(JsonObject? fields, string key, int index = 0)
    {
        var node = fields?[key + "_alt"];
        if (node is JsonArray list) return index >= 0 && index < list.Count ? Str(list[index]) : null;
        return index == 0 ? Str(node) : null;
    }

    public static bool IsImageUrl(string? url)
    {
        if (string.IsNullOrEmpty(url)) return false;
        var path = url.Split('?', '#')[0].ToLowerInvariant();
        return path.EndsWith(".jpg") || path.EndsWith(".jpeg") || path.EndsWith(".png") || path.EndsWith(".webp") ||
               path.EndsWith(".gif") || path.EndsWith(".avif") || path.EndsWith(".svg");
    }

    [GeneratedRegex("<[^>]*>")] private static partial Regex Tags();
    [GeneratedRegex(@"\s+")] private static partial Regex Whitespace();
    [GeneratedRegex("[^a-z0-9]+")] private static partial Regex NonSlug();
    [GeneratedRegex(@"\s*\([^()]*\)\s*$")] private static partial Regex TrailingBrackets();
    [GeneratedRegex("^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$")] private static partial Regex Constant();
    [GeneratedRegex("^[A-Z][A-Z0-9_]*$")] private static partial Regex AllCaps();
    [GeneratedRegex("^[a-z][a-z0-9]*([-_][a-z0-9]+)*$")] private static partial Regex LowerSlug();
    [GeneratedRegex("^https?://", RegexOptions.IgnoreCase)] private static partial Regex Scheme();
}
