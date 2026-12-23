using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Client;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Demo;

/// <summary>
/// The notices a public demo shows (LOOMWORK_DEMO=true, spec 052): a banner on every page, inline notes where a real
/// business would ask visitors to act, buttons that would buy, book or sign up sent to /demo, "(Loomwork demo)" in
/// titles, and a JSON-LD organization description that calls the business fictitious.
/// </summary>
public static partial class DemoNotices
{
    public const string LoomworkUrl = "https://www.loomwork.link";
    public const string RepoUrl = "https://github.com/sirforce/loomwork";
    public const string AuthorUrl = "https://brentferree.com/loomwork";
    public const string TitleSuffix = " (Loomwork demo)";
    public const string InlineText = "Fictitious, for demonstration only";
    public const string DemoPath = "/demo";

    public const string DemosUrl = "https://www.loomwork.link/demos/";

    /// <summary>The compact, high-visibility bar at the top of every page: never dismissible, role="note".</summary>
    public static string Banner(string siteName) =>
        "<div class=\"demo-bar\" role=\"note\"><p><strong>DEMO</strong><span aria-hidden=\"true\"> · </span>" +
        $"<span class=\"demo-bar__text\">{Html.E(siteName)} is a fictional business. Nothing here is real or for sale.</span><span aria-hidden=\"true\"> · </span>" +
        $"<a href=\"{LoomworkUrl}\">Built with Loomwork →</a></p></div>";

    /// <summary>The small fixed "SAMPLE SITE" pill that stays visible while scrolling (hidden in print).</summary>
    public static string SampleBadge() =>
        $"<a class=\"sample-badge\" href=\"{LoomworkUrl}\" aria-label=\"Sample site built with Loomwork\">SAMPLE SITE</a>";

    /// <summary>The seven showcase demos, linked from every demo's footer.</summary>
    public static readonly (string Label, string Url)[] ShowcaseDemos =
    [
        ("Ember & Oak", "https://coffee.loomwork.link"),
        ("Wayfarer Journal", "https://travel.loomwork.link"),
        ("Harbor Table", "https://restaurant.loomwork.link"),
        ("Relay", "https://saas.loomwork.link"),
        ("Northlight Studio", "https://agency.loomwork.link"),
        ("Halcyon Hart", "https://dj.loomwork.link"),
        ("Volta One", "https://launch.loomwork.link"),
    ];

    /// <summary>
    /// "More demos" links: from LOOMWORK_DEMO_LINKS ("Label|https://url,Label|https://url"), or the showcase list,
    /// without this site: matched by SITE_URL's host, by LOOMWORK_SITE_ID (the demo's subdomain, e.g. "agency") or by
    /// the site's name, so it works whatever SITE_URL is (a local copy runs on localhost). Only http(s) links are kept.
    /// </summary>
    public static IReadOnlyList<(string Label, string Url)> DemoLinks(string? configured, string? siteUrl, string? siteId = null, string? siteName = null)
    {
        IEnumerable<(string Label, string Url)> links = string.IsNullOrWhiteSpace(configured)
            ? ShowcaseDemos
            : configured.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(item => item.Split('|', 2, StringSplitOptions.TrimEntries))
                .Where(p => p.Length == 2 && p[0].Length > 0 && Uri.TryCreate(p[1], UriKind.Absolute, out var u) && (u.Scheme == "https" || u.Scheme == "http"))
                .Select(p => (p[0], p[1]));
        var host = Uri.TryCreate(siteUrl, UriKind.Absolute, out var site) ? site.Host : null;
        var id = siteId?.Trim().ToLowerInvariant();
        return links.Where(d =>
        {
            var h = new Uri(d.Url).Host.ToLowerInvariant();
            if (host is not null && h == host.ToLowerInvariant()) return false;
            if (!string.IsNullOrEmpty(id) && h.Split('.') is { Length: > 2 } parts && parts[0] == id) return false;
            return string.IsNullOrWhiteSpace(siteName) || !SameName(siteName, d.Label);
        }).ToList();
    }

    /// <summary>What the Loomwork panel says about a showcase demo: its subdomain, what it is, its starter, its theme colours.</summary>
    public sealed record ShowcaseDemoInfo(string Id, string Name, string Kind, string Framework, string Primary, string Accent);

    /// <summary>The showcase demos (scripts/showcase/showcase.json), for the "More demos" cards.</summary>
    public static readonly ShowcaseDemoInfo[] ShowcaseDemoDetails =
    [
        new("coffee", "Ember & Oak", "Coffee roaster", "Next.js", "#6B2A1A", "#E39B3C"),
        new("travel", "Wayfarer Journal", "Travel journal", "Astro", "#1F4E5F", "#D9803F"),
        new("restaurant", "Harbor Table", "Restaurant", "Nuxt", "#1D3F55", "#E0844A"),
        new("saas", "Relay", "SaaS product", "SvelteKit", "#3A3FD4", "#21C29E"),
        new("agency", "Northlight Studio", "Design agency", "ASP.NET Core", "#17233F", "#FF7A45"),
        new("dj", "Halcyon Hart", "DJ and producer", "SvelteKit", "#1B1033", "#FF3D7F"),
        new("launch", "Volta One", "Product launch", "Astro", "#0B0F14", "#C6FF3D"),
    ];

    /// <summary>A showcase demo matched by its subdomain or its name, or null for a link that is not one.</summary>
    public static ShowcaseDemoInfo? DemoInfo(string label, string url)
    {
        var parts = Uri.TryCreate(url, UriKind.Absolute, out var u) ? u.Host.ToLowerInvariant().Split('.') : [];
        var sub = parts.Length > 2 ? parts[0] : null;
        return ShowcaseDemoDetails.FirstOrDefault(d => d.Id == sub) ?? ShowcaseDemoDetails.FirstOrDefault(d => SameName(d.Name, label));
    }

    public const string PanelTitle = "This is a Loomwork demo";

    /// <summary>
    /// The Loomwork panel after the footer of every demo page, in Loomwork's own look whatever the theme: a line saying
    /// the business is fictitious, "Explore Loomwork →", a card per other demo (name, what it is, a colour swatch drawn
    /// with SVG attributes, so the strict CSP needs no inline styles) and the project links.
    /// </summary>
    public static string Panel(string siteName, IReadOnlyList<(string Label, string Url)> moreDemos)
    {
        var sb = new System.Text.StringBuilder();
        sb.Append("<section class=\"lw-demo-panel\" aria-labelledby=\"lw-demo-panel-title\" data-lw-demo-panel><div class=\"lw-demo-panel__inner\">");
        sb.Append("<div class=\"lw-demo-panel__intro\"><div>");
        sb.Append($"<h2 class=\"lw-demo-panel__title\" id=\"lw-demo-panel-title\">{PanelTitle}</h2>");
        sb.Append($"<p class=\"lw-demo-panel__text\">{Html.E(siteName)} is fictitious. Every page is managed in Loomwork, an open-source headless CMS.</p></div>");
        sb.Append($"<a class=\"lw-demo-panel__cta\" href=\"{LoomworkUrl}\">Explore Loomwork <span aria-hidden=\"true\">→</span></a></div>");
        if (moreDemos.Count > 0)
        {
            sb.Append("<nav class=\"lw-demo-panel__demos\" aria-labelledby=\"lw-demo-panel-more\"><h3 class=\"lw-demo-panel__subtitle\" id=\"lw-demo-panel-more\">More demos</h3><ul class=\"lw-demo-panel__cards\" role=\"list\">");
            foreach (var (label, url) in moreDemos)
            {
                var info = DemoInfo(label, url);
                var name = info?.Name ?? (label.EndsWith(')') && label.LastIndexOf(" (", StringComparison.Ordinal) is var i and > 0 ? label[..i] : label);
                sb.Append($"<li><a class=\"lw-demo-panel__card\" href=\"{Html.E(url)}\">");
                sb.Append(info is null
                    ? "<span class=\"lw-demo-panel__swatch lw-demo-panel__swatch--none\" aria-hidden=\"true\"></span>"
                    : $"<svg class=\"lw-demo-panel__swatch\" viewBox=\"0 0 32 32\" width=\"32\" height=\"32\" aria-hidden=\"true\" focusable=\"false\"><rect width=\"32\" height=\"32\" rx=\"8\" fill=\"{info.Primary}\"/><circle cx=\"21\" cy=\"21\" r=\"7\" fill=\"{info.Accent}\"/></svg>");
                sb.Append($"<span class=\"lw-demo-panel__card-text\"><span class=\"lw-demo-panel__name\">{Html.E(name)}</span>");
                if (info is not null) sb.Append($"<span class=\"lw-demo-panel__desc\">{Html.E(info.Kind)} · {Html.E(info.Framework)}</span>");
                sb.Append("</span></a></li>");
            }
            sb.Append("</ul></nav>");
        }
        sb.Append("<nav class=\"lw-demo-panel__links\" aria-label=\"About Loomwork\"><ul role=\"list\">");
        sb.Append($"<li><a href=\"{DemosUrl}\">All Loomwork demos</a></li><li><a href=\"{RepoUrl}\">Source code (AGPL-3.0)</a></li><li><a href=\"{AuthorUrl}\">Made by Brent Ferree</a></li>");
        sb.Append("</ul></nav></div></section>");
        return sb.ToString();
    }

    /// <summary>"Ember &amp; Oak (coffee)" → "ember &amp; oak".</summary>
    private static string BaseName(string s)
    {
        var t = s.Trim();
        if (t.EndsWith(')') && t.LastIndexOf(" (", StringComparison.Ordinal) is var i and > 0) t = t[..i];
        return t.Trim().ToLowerInvariant();
    }

    /// <summary>One name is the other, or starts it as whole words ("Volta" and "Volta One").</summary>
    private static bool SameName(string a, string b)
    {
        var (x, y) = (BaseName(a), BaseName(b));
        if (x.Length > y.Length) (x, y) = (y, x);
        return x.Length > 0 && (x == y || y.StartsWith(x + " ", StringComparison.Ordinal));
    }

    /// <summary>The short note on listings and calls to action.</summary>
    public static string InlineNote(string? extraClass = null) =>
        $"<p class=\"demo-note{(extraClass is null ? "" : " " + extraClass)}\" role=\"note\">{InlineText}</p>";

    /// <summary>Content a real business would ask visitors to act on: services, products, prices, plans, jobs, events, case studies.</summary>
    /// <param name="deep">Also look inside nested objects and lists (sections), not only at top-level keys.</param>
    public static bool IsActionable(string? typeKey, JsonNode? fields = null, bool deep = true) =>
        (typeKey is not null && ActionableType().IsMatch(typeKey)) ||
        (deep ? HasActionableKey(fields, 0) : fields is JsonObject o && o.Any(kv => ActionableKey().IsMatch(kv.Key) && kv.Value is not null));

    private static bool HasActionableKey(JsonNode? node, int depth)
    {
        if (depth > 4) return false;
        return node switch
        {
            JsonObject o => o.Any(kv => (ActionableKey().IsMatch(kv.Key) && kv.Value is not null) || HasActionableKey(kv.Value, depth + 1)),
            JsonArray a => a.Any(x => HasActionableKey(x, depth + 1)),
            _ => false,
        };
    }

    /// <summary>A button that would buy, book, sign up, apply or hire, rather than read more or get in touch.</summary>
    public static bool IsTransaction(string? label, string? url)
    {
        if (url is not null && (url.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase) || url.StartsWith('#'))) return false;
        return (label is not null && TransactionLabel().IsMatch(label)) || (url is not null && TransactionUrl().IsMatch(url));
    }

    /// <summary>
    /// A link to a made-up business's own site, app or profile: an http(s) address on a reserved host (.example, .test,
    /// .invalid, example.com …). On demos these lead to /demo; nothing answers at them.
    /// </summary>
    public static bool IsFictitiousUrl(string? url) =>
        url is not null && Uri.TryCreate(url.Trim(), UriKind.Absolute, out var u) && u.Scheme is "http" or "https" && ReservedHost().IsMatch(u.Host);

    /// <summary>Social profiles as a demo links them: made-up ones lead to /demo. The same list when nothing changes.</summary>
    public static IReadOnlyList<SocialLink> SocialLinks(IReadOnlyList<SocialLink> links, RenderContext ctx) =>
        ctx.Demo && links.Any(l => IsFictitiousUrl(l.Url))
            ? links.Select(l => IsFictitiousUrl(l.Url) ? l with { Url = ctx.Href(DemoPath) } : l).ToList()
            : links;

    public static string Title(string title) =>
        title.EndsWith(TitleSuffix, StringComparison.Ordinal) ? title : title + TitleSuffix;

    public static string OrganizationDescription(string siteName) =>
        $"{siteName} is a fictitious business, made up for a demo of Loomwork, an open-source headless CMS. " +
        "Its products, services, prices, people and events are not real.";

    /// <summary>The head tags of a demo page: titles end with "(Loomwork demo)", the organization is described as fictitious.</summary>
    public static SeoBlock Apply(SeoBlock seo, SiteInfo site, string publicUrl)
    {
        var description = OrganizationDescription(site.Name);
        var nodes = (seo.JsonLd ?? []).Select(e => JsonNode.Parse(e.GetRawText())).ToList();
        var found = false;
        foreach (var node in nodes) found |= MarkOrganizations(node, description, 0);
        if (!found)
            nodes.Add(new JsonObject
            {
                ["@context"] = "https://schema.org",
                ["@type"] = "Organization",
                ["@id"] = publicUrl + "/#organization",
                ["name"] = site.Name,
                ["url"] = publicUrl.Length > 0 ? publicUrl + "/" : null,
                ["description"] = description,
            });
        return seo with
        {
            Title = Title(seo.Title),
            OpenGraph = seo.OpenGraph is { } og ? og with { Title = og.Title is null ? null : Title(og.Title) } : null,
            Twitter = seo.Twitter is { } tw ? tw with { Title = tw.Title is null ? null : Title(tw.Title) } : null,
            JsonLd = nodes.Where(n => n is not null).Select(n => JsonSerializer.SerializeToElement(n)).ToList(),
        };
    }

    private static bool MarkOrganizations(JsonNode? node, string description, int depth)
    {
        if (depth > 3) return false;
        var found = false;
        if (node is JsonArray arr)
        {
            foreach (var x in arr) found |= MarkOrganizations(x, description, depth + 1);
            return found;
        }
        if (node is not JsonObject o) return false;
        if (IsOrganization(o))
        {
            o["description"] = description;
            found = true;
        }
        foreach (var key in new[] { "@graph", "publisher", "provider", "brand", "hiringOrganization", "organizer", "seller", "author" })
            if (o[key] is { } child) found |= MarkOrganizations(child, description, depth + 1);
        return found;
    }

    private static bool IsOrganization(JsonObject o)
    {
        if ((string?)(o["@id"] as JsonValue)?.ToString() is { } id && id.EndsWith("#organization", StringComparison.Ordinal)) return true;
        var types = o["@type"] switch
        {
            JsonArray a => a.Select(t => t?.ToString() ?? ""),
            JsonValue v => [v.ToString()],
            _ => [],
        };
        return types.Any(t => OrganizationType().IsMatch(t));
    }

    [GeneratedRegex(@"(service|product|menu|plan|pricing|price|career|job|vacanc|event|booking|reservation|case[-_]?stud|shop|store|offer|tour|trip|package|course|ticket)", RegexOptions.IgnoreCase)]
    private static partial Regex ActionableType();

    [GeneratedRegex(@"(^|_)(price|prices|pricing|starting_price|salary|salary_min|salary_max|how_to_apply|booking_url|reservation_url|buy_url|rate|fee)(_|$)", RegexOptions.IgnoreCase)]
    private static partial Regex ActionableKey();

    [GeneratedRegex(@"\b(buy|order|book|reserve|reservation|subscribe|sign ?up|register|get started|start (a |your )?(free )?trial|try (it )?free|apply|add to (cart|bag)|checkout|shop now|hire|purchase|donate|get tickets?|request a quote|get a quote)\b", RegexOptions.IgnoreCase)]
    private static partial Regex TransactionLabel();

    [GeneratedRegex(@"(^|/|\?)(cart|checkout|book|booking|reserve|reservations?|signup|sign-up|register|apply|order|subscribe|trial|tickets?|buy|donate)([/?#._-]|$)", RegexOptions.IgnoreCase)]
    private static partial Regex TransactionUrl();

    [GeneratedRegex(@"(^|\.)(example|test|invalid|localhost)$|(^|\.)example\.(com|net|org)$", RegexOptions.IgnoreCase)]
    private static partial Regex ReservedHost();

    [GeneratedRegex(@"^(Organization|Corporation|LocalBusiness|ProfessionalService|Store|Restaurant|FoodEstablishment|CafeOrCoffeeShop|NGO|OnlineBusiness|OnlineStore|TravelAgency)$")]
    private static partial Regex OrganizationType();
}
