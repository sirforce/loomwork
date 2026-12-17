using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loomwork.Starter.Rendering;

public sealed record BannerLink(string Label, string Url);

/// <summary>A banner ready to render: text resolved for the locale. <see cref="Key"/> (<c>id@updated_at</c>) is what a
/// visitor's dismissal or collapse is remembered by.</summary>
public sealed record Banner(string Id, string Key, string Tone, string? Title, string Message, BannerLink? Link, bool Dismissible, bool Collapsible);

/// <summary>
/// Notification banners (spec 061): the C# port of the JavaScript starters' <c>banners.ts</c> (keep the two in step;
/// <c>BannerTests</c> pins markup produced by the TypeScript core).
/// <list type="bullet">
/// <item><see cref="Active"/> picks the banners for a page: inside their window, in scope for the path, in the locale,
/// with localized text.</item>
/// <item><see cref="BlockHtml"/> renders them (visible by default; the buttons show only with JavaScript).</item>
/// <item><c>wwwroot/lw-banners.js</c> (the core's <c>BANNER_SCRIPT</c>, byte for byte) is loaded in <c>&lt;head&gt;</c>:
/// it hides dismissed banners and collapses collapsed ones before they are painted, and handles the buttons. State is
/// kept in <c>localStorage</c>; no cookies. <c>wwwroot/css/banners.css</c> is the core's stylesheet.</item>
/// </list>
/// </summary>
public static partial class Banners
{
    public static readonly IReadOnlyList<string> Tones = ["info", "success", "warning", "critical"];
    public const int MaxBanners = 10;
    public const string ScriptPath = "/lw-banners.js";
    public const string StylesheetPath = "/css/banners.css";

    // JavaScript's \s and String.prototype.trim() whitespace (.NET's \s and Trim() differ slightly).
    private const string JsSpace = @"\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
    private static readonly char[] JsSpaceChars =
        ['\t', '\n', '\v', '\f', '\r', ' ', '\u00a0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006',
         '\u2007', '\u2008', '\u2009', '\u200a', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff'];
    private static string JsTrim(string s) => s.Trim(JsSpaceChars);

    [GeneratedRegex(@"^(/(?!/)|https://)[^" + JsSpace + @"""'<>`]*\z")]
    private static partial Regex SafeUrl();

    [GeneratedRegex(@"\[([^\]]+)\]\(([^)" + JsSpace + @"]+)\)")]
    private static partial Regex MarkdownLink();

    [GeneratedRegex(@"\[([^\]]+)\]\([^)]*\)")]
    private static partial Regex MarkdownLinkLoose();

    [GeneratedRegex(@"\*\*([^*]+)\*\*")]
    private static partial Regex Bold();

    [GeneratedRegex("[" + JsSpace + "]+")]
    private static partial Regex Spaces();

    [GeneratedRegex("/+$")]
    private static partial Regex TrailingSlashes();

    /// <summary>Milliseconds since the epoch of an ISO time, or null (JavaScript's <c>Date.parse</c> on strings only).</summary>
    private static double? Time(JsonNode? v) => v is JsonValue j && j.TryGetValue(out string? s) ? Time(s) : null;

    private static double? Time(string? s)
    {
        if (string.IsNullOrEmpty(s)) return null;
        return DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t)
            ? t.ToUnixTimeMilliseconds()
            : null;
    }

    private static double Ms(DateTimeOffset t) => t.ToUnixTimeMilliseconds();

    /// <summary>JavaScript's <c>String(v)</c> for JSON: null for null or missing.</summary>
    private static string? JsString(JsonNode? v) => v switch
    {
        null => null,
        JsonValue j when j.GetValueKind() == JsonValueKind.String => j.GetValue<string>(),
        JsonValue j => j.ToJsonString(),
        JsonObject => "[object Object]",
        JsonArray a => string.Join(',', a.Select(x => JsString(x) ?? "")),
        _ => v.ToString(),
    };

    private static bool IsString(JsonNode? v) => v is JsonValue j && j.GetValueKind() == JsonValueKind.String;
    private static bool IsTrue(JsonNode? v) => v is JsonValue j && j.GetValueKind() == JsonValueKind.True;

    /// <summary>A site path or an https URL; anything else (javascript:, data:, protocol-relative) is refused.</summary>
    public static bool IsSafeUrl(string? url) => url is not null && SafeUrl().IsMatch(url);

    /// <summary><c>/shop/</c> → <c>/shop</c>; query and hash dropped; <c>/</c> stays <c>/</c>.</summary>
    public static string NormalizePath(string? path)
    {
        var p = (string.IsNullOrEmpty(path) ? "/" : path).Split('?', '#')[0];
        if (p.Length == 0) p = "/";
        var withSlash = p.StartsWith('/') ? p : "/" + p;
        if (withSlash.Length <= 1) return withSlash;
        var trimmed = TrailingSlashes().Replace(withSlash, "");
        return trimmed.Length == 0 ? "/" : trimmed;
    }

    /// <summary>Does a path rule match? Exact (<c>/shop</c>, trailing slash ignored) or a prefix (<c>/blog/*</c> matches <c>/blog</c> and below).</summary>
    public static bool PathMatches(string rule, string path)
    {
        var p = NormalizePath(path);
        if (rule.EndsWith("/*", StringComparison.Ordinal))
        {
            var b = rule[..^2];
            var @base = NormalizePath(b.Length == 0 ? "/" : b);
            return @base == "/" || p == @base || p.StartsWith(@base + "/", StringComparison.Ordinal);
        }
        return NormalizePath(rule) == p;
    }

    /// <summary>Is the window open at <paramref name="now"/>? Starts inclusive, ends exclusive, either open-ended.</summary>
    public static bool IsLive(JsonObject b, DateTimeOffset now)
    {
        var t = Ms(now);
        var start = Time(b["starts_at"]);
        var end = Time(b["ends_at"]);
        return (start is null || start <= t) && (end is null || t < end);
    }

    private static bool LocaleMatches(JsonNode? locales, string? locale)
    {
        if (locales is not JsonArray list || list.Count == 0 || string.IsNullOrEmpty(locale)) return true;
        var l = locale.ToLowerInvariant();
        return list.Any(x =>
        {
            var y = (JsString(x) ?? "null").ToLowerInvariant();
            return y == l || l.StartsWith(y + "-", StringComparison.Ordinal) || y.StartsWith(l + "-", StringComparison.Ordinal);
        });
    }

    private static readonly JsonObject NoTranslation = new();

    private static JsonObject TranslationFor(JsonObject b, string? locale)
    {
        if (string.IsNullOrEmpty(locale) || b["translations"] is not JsonObject all) return NoTranslation;
        var found = all[locale] ?? all[locale.ToLowerInvariant()] ?? all[locale.Split('-')[0]];
        return found as JsonObject ?? NoTranslation;
    }

    private static string ToneOf(JsonNode? t) => IsString(t) && Tones.Contains(t!.GetValue<string>()) ? t.GetValue<string>() : "info";

    private static BannerLink? CleanLink(JsonNode? l)
    {
        if (l is not JsonObject link || !IsString(link["label"])) return null;
        var label = JsTrim(link["label"]!.GetValue<string>());
        var url = IsString(link["url"]) ? link["url"]!.GetValue<string>() : null;
        return label.Length > 0 && IsSafeUrl(url) ? new BannerLink(label, url!) : null;
    }

    private static IEnumerable<string> Strings(JsonNode? v) =>
        v is JsonArray a ? a.Where(IsString).Select(x => x!.GetValue<string>()) : [];

    /// <summary>
    /// The banners a page shows, in order: inside their window at <paramref name="now"/>, in scope for <paramref name="path"/>
    /// (site-wide minus <c>exclude_paths</c>, or only <c>paths</c>), and in <paramref name="locale"/>, with that locale's
    /// text. Anything malformed is skipped. <paramref name="path"/> is the page path without its locale prefix.
    /// </summary>
    public static IReadOnlyList<Banner> Active(JsonNode? banners, string path, string? locale, DateTimeOffset now)
    {
        if (banners is not JsonArray list) return [];
        var output = new List<Banner>();
        foreach (var node in list)
        {
            if (node is not JsonObject raw || !IsString(raw["id"])) continue;
            var id = raw["id"]!.GetValue<string>();
            if (id.Length == 0) continue;
            if (!IsLive(raw, now)) continue;
            if (!LocaleMatches(raw["locales"], locale)) continue;
            var pagesOnly = IsString(raw["scope"]) && raw["scope"]!.GetValue<string>() == "pages";
            if (pagesOnly ? !Strings(raw["paths"]).Any(r => PathMatches(r, path)) : Strings(raw["exclude_paths"]).Any(r => PathMatches(r, path))) continue;
            var tr = TranslationFor(raw, locale);
            var message = JsTrim(JsString(tr["message"]) ?? JsString(raw["message"]) ?? "");
            if (message.Length == 0) continue;
            var titleText = JsTrim((tr.ContainsKey("title") ? JsString(tr["title"]) : JsString(raw["title"])) ?? "");
            output.Add(new Banner(
                id,
                $"{id}@{JsString(raw["updated_at"]) ?? ""}",
                ToneOf(raw["tone"]),
                titleText.Length == 0 ? null : titleText,
                message,
                CleanLink(tr.ContainsKey("link") ? tr["link"] : raw["link"]),
                IsTrue(raw["dismissible"]),
                IsTrue(raw["collapsible"])));
            if (output.Count >= MaxBanners) break;
        }
        return output;
    }

    /// <summary>
    /// How long a cached copy of the site settings may live: <paramref name="ttl"/>, cut short at
    /// <c>banners_next_change_at</c> so a scheduled banner starts and ends on time (at least one second, so a past time
    /// doesn't disable the cache).
    /// </summary>
    public static TimeSpan CacheTtl(string? nextChangeAt, TimeSpan ttl, DateTimeOffset now, TimeSpan? floor = null)
    {
        var next = Time(nextChangeAt);
        if (next is null) return ttl;
        var ms = Math.Max((floor ?? TimeSpan.FromSeconds(1)).TotalMilliseconds, Math.Min(ttl.TotalMilliseconds, next.Value - Ms(now)));
        return TimeSpan.FromMilliseconds(ms);
    }

    /// <summary>Has the next banner change passed since these site settings were fetched? Then they need fetching again.</summary>
    public static bool Outdated(string? nextChangeAt, DateTimeOffset now) => Time(nextChangeAt) is { } next && next <= Ms(now);

    // --- markup --------------------------------------------------------------------------------------------------

    /// <summary>Escapes &amp; &lt; &gt; " ' exactly like the TypeScript core.</summary>
    private static string Esc(string? v)
    {
        if (string.IsNullOrEmpty(v)) return "";
        var sb = new StringBuilder(v.Length + 16);
        foreach (var c in v)
            sb.Append(c switch { '&' => "&amp;", '<' => "&lt;", '>' => "&gt;", '"' => "&quot;", '\'' => "&#39;", _ => c.ToString() });
        return sb.ToString();
    }

    /// <summary>The message as HTML: text escaped, <c>**bold**</c> and <c>[text](url)</c> (site paths and https only) turned into tags.</summary>
    public static string MessageHtml(string message)
    {
        var html = Esc(message);
        html = MarkdownLink().Replace(html, m =>
        {
            var label = m.Groups[1].Value;
            var raw = m.Groups[2].Value.Replace("&amp;", "&");
            return IsSafeUrl(raw) ? $"<a href=\"{Esc(raw)}\">{label}</a>" : label;
        });
        return Bold().Replace(html, "<strong>$1</strong>");
    }

    /// <summary>The message as plain text (Markdown marks removed).</summary>
    public static string PlainText(string message) =>
        JsTrim(Spaces().Replace(Bold().Replace(MarkdownLinkLoose().Replace(message, "$1"), "$1"), " "));

    /// <summary>The slim bar's label: the title, or the message's first words.</summary>
    public static string CollapsedLabel(string? title, string message, int words = 8)
    {
        if (!string.IsNullOrEmpty(title)) return title;
        var all = PlainText(message).Split(' ');
        return all.Length > words ? string.Join(' ', all.Take(words)) + "…" : string.Join(' ', all);
    }

    private static string ToneName(string tone) => tone switch { "warning" => "Warning", "critical" => "Important notice", _ => "Notice" };

    /// <summary>The region's accessible name: "Warning: Scheduled maintenance".</summary>
    public static string Label(Banner b) => b.Title is not null ? $"{ToneName(b.Tone)}: {b.Title}" : ToneName(b.Tone);

    private static string Svg(string body) =>
        $"<svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\">{body}</svg>";

    private static readonly Dictionary<string, string> Icons = new()
    {
        ["info"] = Svg("<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4M12 8h.01\"/>"),
        ["success"] = Svg("<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m8 12 3 3 5-6\"/>"),
        ["warning"] = Svg("<path d=\"M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z\"/><path d=\"M12 9v4M12 17h.01\"/>"),
        ["critical"] = Svg("<path d=\"M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z\"/><path d=\"M12 8v4M12 16h.01\"/>"),
        ["close"] = Svg("<path d=\"M18 6 6 18M6 6l12 12\"/>"),
        ["chevron"] = Svg("<path d=\"m6 15 6-6 6 6\"/>"),
    };

    /// <summary>One banner's markup. <paramref name="index"/> makes the element ids unique on the page.</summary>
    public static string BannerHtml(Banner b, int index = 0)
    {
        var id = $"lw-banner-{index}";
        var name = b.Title ?? CollapsedLabel(b.Title, b.Message, 6);
        var attrs = new List<string>
        {
            $"class=\"lw-banner lw-banner--{b.Tone}\"",
            "role=\"region\"",
            $"aria-label=\"{Esc(Label(b))}\"",
            $"data-lw-banner-key=\"{Esc(b.Key)}\"",
            $"data-lw-banner-id=\"{Esc(b.Id)}\"",
            $"data-lw-banner-tone=\"{b.Tone}\"",
        };
        if (b.Dismissible) attrs.Add("data-lw-banner-dismissible=\"\"");
        if (b.Collapsible) attrs.Add("data-lw-banner-collapsible=\"\"");
        var title = b.Title is not null ? $"<strong class=\"lw-banner__title\">{Esc(b.Title)}</strong> " : "";
        var cta = b.Link is not null ? $"<a class=\"lw-banner__cta\" href=\"{Esc(b.Link.Url)}\">{Esc(b.Link.Label)}</a>" : "";
        // role="alert" only for critical notices, on the text rather than the region
        var textRole = b.Tone == "critical" ? " role=\"alert\"" : "";
        var toggle = b.Collapsible
            ? $"<button type=\"button\" class=\"lw-banner__btn lw-banner__toggle\" data-lw-banner-toggle=\"\" aria-expanded=\"true\" aria-controls=\"{id}-body\" aria-label=\"{Esc($"Collapse: {name}")}\" data-label-collapse=\"{Esc($"Collapse: {name}")}\" data-label-expand=\"{Esc($"Expand: {name}")}\">{Icons["chevron"]}</button>"
            : "";
        var dismiss = b.Dismissible
            ? $"<button type=\"button\" class=\"lw-banner__btn lw-banner__dismiss\" data-lw-banner-dismiss=\"\" aria-label=\"{Esc($"Dismiss: {name}")}\">{Icons["close"]}</button>"
            : "";
        return
            $"<section {string.Join(' ', attrs)}><div class=\"lw-banner__inner\">" +
            $"<span class=\"lw-banner__icon\">{Icons[b.Tone]}</span>" +
            $"<div class=\"lw-banner__body\" id=\"{id}-body\"><p class=\"lw-banner__text\"{textRole}>{title}{MessageHtml(b.Message)}</p>{cta}</div>" +
            (b.Collapsible ? $"<p class=\"lw-banner__collapsed\">{Esc(CollapsedLabel(b.Title, b.Message))}</p>" : "") +
            (toggle.Length > 0 || dismiss.Length > 0 ? $"<div class=\"lw-banner__actions\">{toggle}{dismiss}</div>" : "") +
            "</div></section>";
    }

    /// <summary>The inner HTML of the banner stack (empty when there are none).</summary>
    public static string Html(IReadOnlyList<Banner> banners) => string.Concat(banners.Select((b, i) => BannerHtml(b, i)));

    /// <summary>The whole stack (focus lands on it after a dismiss); empty when there are none.</summary>
    public static string BlockHtml(IReadOnlyList<Banner> banners) =>
        banners.Count == 0 ? "" : $"<div class=\"lw-banners\" data-lw-banners=\"\" tabindex=\"-1\">{Html(banners)}</div>";
}
