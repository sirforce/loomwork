using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loomwork.Starter.Cms;

/// <summary>
/// The url_pattern of a type's schema.seo ("/{slug}", "/shop/{fields.slug}", "/faq#{fields.slug}")
/// turned into paths. The API resolves canonical URLs with the same patterns.
/// </summary>
public static partial class UrlPatterns
{
    /// <summary>Fills a pattern in: {slug}, {locale} (dropped: the site adds locale prefixes) and {fields.x}.</summary>
    public static string? Build(string? pattern, string slug, JsonNode? fields)
    {
        if (string.IsNullOrEmpty(pattern)) return null;
        var missing = false;
        var path = Placeholder().Replace(pattern, m =>
        {
            var name = m.Groups[1].Value;
            if (name == "slug") return Uri.EscapeDataString(slug);
            if (name == "locale") return "";
            if (name.StartsWith("fields.", StringComparison.Ordinal))
            {
                var v = fields?[name[7..]];
                var s = v is JsonValue ? v.ToString() : null;
                if (string.IsNullOrEmpty(s)) { missing = true; return ""; }
                return Uri.EscapeDataString(s);
            }
            missing = true;
            return "";
        });
        if (missing) return null;
        path = path.Replace("//", "/");
        return Normalize(path);
    }

    /// <summary>True when items of the pattern have a page of their own (no "#" anchor, has a placeholder).</summary>
    public static bool IsDetail(string? pattern) =>
        !string.IsNullOrEmpty(pattern) && !pattern.Contains('#') && pattern.Contains('{');

    /// <summary>The fixed part of a pattern: "/shop/{fields.slug}" → "/shop", "/faq#{fields.slug}" → "/faq".</summary>
    public static string? Prefix(string? pattern)
    {
        if (string.IsNullOrEmpty(pattern)) return null;
        var cut = pattern.IndexOfAny(['{', '#']);
        var fixedPart = cut < 0 ? pattern : pattern[..cut];
        return Normalize(fixedPart);
    }

    /// <summary>Matches a path against a detail pattern; returns the value of its first placeholder.</summary>
    public static string? MatchSlug(string? pattern, string path)
    {
        if (!IsDetail(pattern)) return null;
        var p = Normalize(pattern!);
        var sb = new System.Text.StringBuilder("^");
        int last = 0, captures = 0;
        foreach (Match m in Placeholder().Matches(p))
        {
            sb.Append(Regex.Escape(p[last..m.Index]));
            if (m.Groups[1].Value != "locale") sb.Append(captures++ == 0 ? "(?<v>[^/]+)" : "[^/]+");
            last = m.Index + m.Length;
        }
        sb.Append(Regex.Escape(p[last..])).Append('$');
        var match = Regex.Match(Normalize(path), sb.ToString().Replace("//", "/"));
        return match.Success && match.Groups["v"].Success ? Uri.UnescapeDataString(match.Groups["v"].Value) : null;
    }

    public static string Normalize(string? path)
    {
        if (string.IsNullOrEmpty(path)) return "/";
        if (!path.StartsWith('/')) path = "/" + path;
        var t = path.TrimEnd('/');
        return t.Length == 0 ? "/" : t;
    }

    [GeneratedRegex(@"\{([a-z0-9_.]+)\}", RegexOptions.IgnoreCase)]
    private static partial Regex Placeholder();
}
