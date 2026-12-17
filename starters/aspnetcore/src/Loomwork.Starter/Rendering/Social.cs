using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loomwork.Starter.Rendering;

/// <summary>A profile ready to render.</summary>
public sealed record SocialLink(string Network, string Url, string Label, string? Handle);

/// <summary>The site's sharing options (<c>site.sharing</c>) with defaults filled.</summary>
public sealed record SiteSharing(IReadOnlyList<string> Networks, IReadOnlyList<string> EnabledOn, string? Via);

/// <summary>A share link: the network, its name ("LinkedIn") and the share URL.</summary>
public sealed record ShareLink(string Network, string Label, string Href);

/// <summary>
/// Social links and sharing (spec 062): the C# port of the JavaScript starters' <c>social.ts</c> (keep the two in step;
/// <c>SocialTests</c> pins markup produced by the TypeScript core).
/// <list type="bullet">
/// <item><see cref="SocialLinks"/> cleans <c>site.social</c> (or a section's own list): known networks, safe URLs, labels.</item>
/// <item><see cref="SocialLinksHtml"/> renders an icon-and-label list with <c>rel="me noopener"</c>.</item>
/// <item><see cref="ResolveSharing"/>, <see cref="ShareEnabled"/> and <see cref="ShareUrl"/> decide whether and what a
/// page shares: always the canonical URL, never a preview or tunnel URL.</item>
/// <item><see cref="ShareBarHtml"/> renders the share links, built on the server (no third-party scripts), plus "Copy
/// link" and the device's share sheet, hidden until <c>wwwroot/lw-share.js</c> (the core's <c>SHARE_SCRIPT</c>, byte for
/// byte; external, so the CSP stays <c>'self'</c>) finds the browser supports them. Without JavaScript the links work.</item>
/// <item>The script reports a <c>share</c> event through <c>window.loomworkTrack</c> (wwwroot/js/analytics.js, with its
/// consent) and always dispatches a <c>lw:share</c> DOM event.</item>
/// </list>
/// </summary>
public static partial class Social
{
    public static readonly IReadOnlyList<string> SocialNetworks =
    [
        "instagram", "facebook", "x", "threads", "bluesky", "mastodon", "linkedin", "youtube", "tiktok", "pinterest",
        "github", "spotify", "soundcloud", "mixcloud", "twitch", "discord", "whatsapp", "email", "rss", "other",
    ];

    public static readonly IReadOnlyList<string> ShareNetworks = ["x", "linkedin", "facebook", "bluesky", "threads", "whatsapp", "reddit", "email"];

    /// <summary>Page kinds that can show the share bar.</summary>
    public static readonly IReadOnlyList<string> ShareKinds = ["posts", "pages", "items", "products"];

    public static readonly IReadOnlyDictionary<string, string> NetworkNames = new Dictionary<string, string>
    {
        ["instagram"] = "Instagram", ["facebook"] = "Facebook", ["x"] = "X", ["threads"] = "Threads", ["bluesky"] = "Bluesky",
        ["mastodon"] = "Mastodon", ["linkedin"] = "LinkedIn", ["youtube"] = "YouTube", ["tiktok"] = "TikTok",
        ["pinterest"] = "Pinterest", ["github"] = "GitHub", ["spotify"] = "Spotify", ["soundcloud"] = "SoundCloud",
        ["mixcloud"] = "Mixcloud", ["twitch"] = "Twitch", ["discord"] = "Discord", ["whatsapp"] = "WhatsApp",
        ["email"] = "Email", ["rss"] = "RSS feed", ["other"] = "Website", ["reddit"] = "Reddit",
    };

    public const int MaxSocial = 12;
    public const string ScriptPath = "/lw-share.js";
    public const string StylesheetPath = "/css/social.css";

    public static readonly SiteSharing DefaultSharing = new(["x", "linkedin", "facebook", "bluesky", "email"], ["posts"], null);

    // JavaScript's \s and String.prototype.trim() whitespace (.NET's \s and Trim() differ slightly).
    private const string JsSpace = @"\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
    private static readonly char[] JsSpaceChars =
        ['\t', '\n', '\v', '\f', '\r', ' ', '\u00a0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006',
         '\u2007', '\u2008', '\u2009', '\u200a', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff'];

    [GeneratedRegex(@"^https://[^" + JsSpace + @"""'<>`]+\z", RegexOptions.IgnoreCase)]
    private static partial Regex Https();

    [GeneratedRegex(@"^mailto:[^" + JsSpace + @"""'<>`@]+@[^" + JsSpace + @"""'<>`]+\z", RegexOptions.IgnoreCase)]
    private static partial Regex Mailto();

    [GeneratedRegex(@"^/(?!/)[^" + JsSpace + @"""'<>`]*\z")]
    private static partial Regex SitePath();

    [GeneratedRegex(@"^https?://[^" + JsSpace + @"""'<>`]+\z", RegexOptions.IgnoreCase)]
    private static partial Regex AbsoluteHttp();

    [GeneratedRegex(@"^https?://", RegexOptions.IgnoreCase)]
    private static partial Regex HttpPrefix();

    [GeneratedRegex(@"^[A-Za-z0-9_]{1,15}\z")]
    private static partial Regex XHandle();

    /// <summary>The core's <c>text()</c>: a non-blank string, trimmed; anything else is null.</summary>
    private static string? Text(JsonNode? v) =>
        v is JsonValue j && j.GetValueKind() == JsonValueKind.String && j.GetValue<string>().Trim(JsSpaceChars) is { Length: > 0 } s ? s : null;

    private static string? Text(string? v) => v?.Trim(JsSpaceChars) is { Length: > 0 } s ? s : null;

    /// <summary>The core's <c>escapeHtml</c>: &amp; &lt; &gt; " and ' (as <c>&amp;#39;</c>).</summary>
    public static string EscapeHtml(string s) =>
        s.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\"", "&quot;").Replace("'", "&#39;");

    /// <summary>JavaScript's <c>encodeURIComponent</c> (keeps <c>A-Z a-z 0-9 - _ . ! ~ * ' ( )</c>).</summary>
    public static string EncodeUriComponent(string s)
    {
        var sb = new StringBuilder(s.Length);
        foreach (var b in Encoding.UTF8.GetBytes(s))
        {
            var c = (char)b;
            if (c is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' or '-' or '_' or '.' or '!' or '~' or '*' or '\'' or '(' or ')')
                sb.Append(c);
            else
                sb.Append('%').Append(b.ToString("X2"));
        }
        return sb.ToString();
    }

    /// <summary>
    /// Clean a list of profiles: unknown networks become <c>other</c>, unsafe URLs are dropped (https only; mailto: for
    /// email; site paths only with <paramref name="allowPaths"/>, for a section's own list), labels default to the
    /// network's name. Reads the older <c>platform</c> field too.
    /// </summary>
    public static IReadOnlyList<SocialLink> SocialLinks(JsonNode? input, bool allowPaths = false, int max = MaxSocial)
    {
        if (input is not JsonArray list) return [];
        var output = new List<SocialLink>();
        foreach (var raw in list)
        {
            if (raw is not JsonObject o) continue;
            var name = (Text(o["network"]) ?? Text(o["platform"]) ?? "other").ToLowerInvariant();
            var network = SocialNetworks.Contains(name) ? name : "other";
            var url = Text(o["url"]);
            if (url is null) continue;
            var ok = network == "email" ? Mailto().IsMatch(url) : Https().IsMatch(url) || (allowPaths && SitePath().IsMatch(url));
            if (!ok) continue;
            output.Add(new SocialLink(network, url, Text(o["label"]) ?? NetworkNames[network], Text(o["handle"])));
            if (output.Count >= max) break;
        }
        return output;
    }

    /// <summary>
    /// The profiles as an icon-and-label list in a labelled <c>&lt;nav&gt;</c>. Profiles get <c>rel="me noopener"</c>;
    /// site paths (a section's newsletter link, say) are ordinary links. Empty string when there is nothing to show.
    /// </summary>
    public static string SocialLinksHtml(IReadOnlyList<SocialLink> links, string? label = null, string? className = null)
    {
        if (links.Count == 0) return "";
        var items = new StringBuilder();
        foreach (var l in links)
        {
            var external = !l.Url.StartsWith('/');
            var rel = external ? " rel=\"me noopener\"" : "";
            var handle = !string.IsNullOrEmpty(l.Handle) && !l.Label.Contains(l.Handle, StringComparison.Ordinal)
                ? $"<span class=\"lw-social__handle\">{EscapeHtml(l.Handle)}</span>"
                : "";
            items.Append($"<li><a class=\"lw-social__link\" href=\"{EscapeHtml(l.Url)}\"{rel} data-lw-network=\"{l.Network}\">")
                .Append($"{SocialIcons.Svg(l.Network)}<span class=\"lw-social__text\"><span class=\"lw-social__label\">{EscapeHtml(l.Label)}</span>{handle}</span></a></li>");
        }
        var cls = string.IsNullOrEmpty(className) ? "lw-social" : "lw-social " + className;
        return $"<nav class=\"{EscapeHtml(cls)}\" aria-label=\"{EscapeHtml(label ?? "Social media")}\"><ul class=\"lw-social__list\" role=\"list\">{items}</ul></nav>";
    }

    /// <summary>The sharing options with defaults; unknown networks and kinds are dropped, <c>via</c> loses its "@".</summary>
    public static SiteSharing ResolveSharing(JsonNode? input)
    {
        // typeof [] === 'object' in the core: an array is an object without these keys, so it gets the defaults.
        var s = input as JsonObject;
        static IReadOnlyList<string> Pick(JsonNode? v, IReadOnlyList<string> allowed, IReadOnlyList<string> fallback) =>
            v is JsonArray a
                ? a.Select(x => x is JsonValue j && j.GetValueKind() == JsonValueKind.String ? j.GetValue<string>() : null)
                    .Where(x => x is not null && allowed.Contains(x)).Select(x => x!).Distinct().ToList()
                : [.. fallback];
        var via = Text(s?["via"]) is { } t ? (t.StartsWith('@') ? t[1..] : t) : null;
        return new SiteSharing(
            Pick(s?["networks"], ShareNetworks, DefaultSharing.Networks),
            Pick(s?["enabled_on"], ShareKinds, DefaultSharing.EnabledOn),
            via is not null && XHandle().IsMatch(via) ? via : null);
    }

    /// <summary>Does this page kind (<c>posts</c>, <c>pages</c>, <c>items</c>, <c>products</c>) show the share bar?</summary>
    public static bool ShareEnabled(SiteSharing sharing, string kind) => sharing.EnabledOn.Contains(kind);

    /// <summary>
    /// The URL to share: the page's canonical URL (absolute http(s)), else its og:url, else the site's <c>base_url</c>
    /// plus the path. Never the address the page was requested on, so previews and tunnels are never shared. Null when
    /// neither is known.
    /// </summary>
    public static string? ShareUrl(string? canonical, string? url, string? baseUrl, string path)
    {
        foreach (var candidate in new[] { canonical, url })
            if (candidate is not null && AbsoluteHttp().IsMatch(candidate)) return candidate;
        var b = Text(baseUrl);
        if (b is null || !HttpPrefix().IsMatch(b)) return null;
        var p = path.StartsWith('/') ? path : "/" + path;
        return b.TrimEnd('/') + p;
    }

    /// <summary>Share links for the chosen networks, in order (the defaults when <paramref name="networks"/> is null).</summary>
    public static IReadOnlyList<ShareLink> ShareLinks(string url, string title, string? via = null, IReadOnlyList<string>? networks = null)
    {
        var enc = EncodeUriComponent;
        var v = string.IsNullOrEmpty(via) ? "" : $"&via={enc(via)}";
        string? Build(string network) => network switch
        {
            "x" => $"https://x.com/intent/post?url={enc(url)}&text={enc(title)}{v}",
            "linkedin" => $"https://www.linkedin.com/sharing/share-offsite/?url={enc(url)}",
            "facebook" => $"https://www.facebook.com/sharer/sharer.php?u={enc(url)}",
            "bluesky" => $"https://bsky.app/intent/compose?text={enc($"{title} {url}")}",
            "threads" => $"https://www.threads.net/intent/post?text={enc($"{title} {url}")}",
            "whatsapp" => $"https://wa.me/?text={enc($"{title} {url}")}",
            "reddit" => $"https://www.reddit.com/submit?url={enc(url)}&title={enc(title)}",
            "email" => $"mailto:?subject={enc(title)}&body={enc($"{title}\n\n{url}")}",
            _ => null,
        };
        return (networks ?? DefaultSharing.Networks)
            .Select(n => Build(n) is { } href ? new ShareLink(n, NetworkNames[n], href) : null)
            .OfType<ShareLink>().ToList();
    }

    /// <summary>
    /// The share bar: "Share", a link per network (new tab, except email), and "Copy link" plus the device's share
    /// sheet, hidden until /lw-share.js shows the ones the browser supports. A polite status line says "Link copied".
    /// </summary>
    public static string ShareBarHtml(string url, string title, string? via = null, IReadOnlyList<string>? networks = null,
        string? heading = null, string? id = null)
    {
        id ??= "lw-share-title";
        var links = new StringBuilder();
        foreach (var l in ShareLinks(url, title, via, networks))
        {
            var email = l.Network == "email";
            var name = email ? "Share by email" : $"Share on {l.Label} (opens in a new tab)";
            var target = email ? "" : " target=\"_blank\" rel=\"noopener noreferrer\"";
            links.Append($"<li><a class=\"lw-share__link\" href=\"{EscapeHtml(l.Href)}\"{target} aria-label=\"{EscapeHtml(name)}\" data-lw-share-network=\"{l.Network}\">")
                .Append($"{SocialIcons.Svg(l.Network)}<span class=\"lw-share__label\">{EscapeHtml(l.Label)}</span></a></li>");
        }
        var copy =
            "<li data-lw-share-copy-item hidden><button type=\"button\" class=\"lw-share__link\" data-lw-share-copy>" +
            $"{SocialIcons.Svg("copy")}<span class=\"lw-share__label\">Copy link</span></button></li>";
        var native =
            "<li data-lw-share-native-item hidden><button type=\"button\" class=\"lw-share__link\" data-lw-share-native>" +
            $"{SocialIcons.Svg("share")}<span class=\"lw-share__label\">More options</span></button></li>";
        return
            $"<section class=\"lw-share\" aria-labelledby=\"{EscapeHtml(id)}\" data-lw-share data-url=\"{EscapeHtml(url)}\" data-title=\"{EscapeHtml(title)}\">" +
            $"<h2 class=\"lw-share__title\" id=\"{EscapeHtml(id)}\">{EscapeHtml(heading ?? "Share")}</h2>" +
            $"<ul class=\"lw-share__list\" role=\"list\">{links}{copy}{native}</ul>" +
            "<p class=\"lw-share__status\" role=\"status\" aria-live=\"polite\" data-lw-share-status></p>" +
            "</section>";
    }
}
