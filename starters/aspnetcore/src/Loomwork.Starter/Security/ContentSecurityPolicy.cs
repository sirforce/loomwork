using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Security;

/// <summary>Collects CSP sources per directive, without duplicates, in a stable order.</summary>
public sealed class CspBuilder
{
    private readonly Dictionary<string, List<string>> _directives = new(StringComparer.Ordinal);
    private readonly List<string> _order = [];

    public CspBuilder Add(string directive, params string[] sources)
    {
        if (!_directives.TryGetValue(directive, out var list))
        {
            _directives[directive] = list = [];
            _order.Add(directive);
        }
        foreach (var s in sources)
            if (!string.IsNullOrWhiteSpace(s) && !list.Contains(s)) list.Add(s);
        return this;
    }

    public IReadOnlyList<string> Sources(string directive) => _directives.TryGetValue(directive, out var l) ? l : [];

    public string Build() => string.Join("; ", _order.Select(d => _directives[d].Count == 0 ? d : $"{d} {string.Join(' ', _directives[d])}"));
}

/// <summary>
/// The site's Content-Security-Policy, built once from configuration: only 'self' scripts (there are no inline
/// scripts), plus the hosts of Turnstile and of each enabled analytics provider. Frames may come from the video
/// hosts the rich-text sanitizer allows (LOOMWORK_EMBED_HOSTS). Images may come from any https host (CMS media,
/// content images). To allow another host, add it here.
/// </summary>
public static class ContentSecurityPolicy
{
    public const string TurnstileOrigin = "https://challenges.cloudflare.com";

    public static CspBuilder Builder(StarterOptions options)
    {
        var csp = new CspBuilder()
            .Add("default-src", "'self'")
            .Add("script-src", "'self'")
            .Add("style-src", "'self'", "'unsafe-inline'")
            .Add("img-src", "'self'", "data:", "https:")
            .Add("font-src", "'self'", "data:")
            .Add("connect-src", "'self'")
            .Add("frame-src", ["'self'", .. EmbedSources(options)])
            .Add("object-src", "'none'")
            .Add("base-uri", "'self'")
            .Add("form-action", "'self'")
            .Add("frame-ancestors", "'self'");
        // Local development: media is served over http (Azurite).
        if (options.PublicApiUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) csp.Add("img-src", "http:");
        if (options.TurnstileSiteKey is not null)
        {
            csp.Add("script-src", TurnstileOrigin);
            csp.Add("frame-src", TurnstileOrigin);
            csp.Add("connect-src", TurnstileOrigin);
        }
        foreach (var p in options.Analytics.Providers) p.AddCsp(csp);
        return csp;
    }

    public static string For(StarterOptions options) => Builder(options).Build();

    /// <summary>
    /// "https://host" for each video host the rich-text sanitizer keeps iframes from (LOOMWORK_EMBED_HOSTS, else
    /// <see cref="Rendering.SafeHtml.DefaultEmbedHosts"/>), so a player the sanitizer lets through is not then
    /// blocked by the browser. Entries that are not plain host names are left out: they can't match an iframe
    /// in the sanitizer either, and must not be able to add to the policy.
    /// </summary>
    public static IEnumerable<string> EmbedSources(StarterOptions options) =>
        (Rendering.SafeHtml.ParseHosts(options.EmbedHosts) ?? Rendering.SafeHtml.DefaultEmbedHosts)
            .Select(h => h.Trim().ToLowerInvariant())
            .Where(h => Uri.CheckHostName(h) == UriHostNameType.Dns && h.All(c => char.IsAsciiLetterOrDigit(c) || c is '.' or '-'))
            .Distinct()
            .Select(h => "https://" + h);

    /// <summary>
    /// Adds what the enabled payment providers' front ends need (spec 057): PayPal's JS SDK and buttons, Amazon Pay's
    /// checkout.js. Stripe and Shopify redirect to their hosted checkout, so they add nothing.
    /// </summary>
    public static CspBuilder AddCommerce(CspBuilder csp, IEnumerable<string> providers)
    {
        var s = Commerce.ShopRules.CspSources(providers);
        csp.Add("script-src", [.. s.Script]);
        csp.Add("frame-src", [.. s.Frame]);
        csp.Add("connect-src", [.. s.Connect]);
        csp.Add("img-src", [.. s.Img]);
        return csp;
    }
}

/// <summary>
/// The policy for this app's options, built once. The cart page (/shop/cart) is the only page that loads payment
/// provider scripts, so only its policy adds the sources of the providers the CMS environment enables
/// (<see cref="ForCart"/>); every other page keeps the strict policy.
/// </summary>
public sealed class CspHeader(StarterOptions options)
{
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> _cart = new();

    public string Value { get; } = ContentSecurityPolicy.For(options);

    public string ForCart(IReadOnlyList<string> providers)
    {
        var key = string.Join(',', providers.Order());
        return _cart.GetOrAdd(key, _ => ContentSecurityPolicy.AddCommerce(ContentSecurityPolicy.Builder(options), providers).Build());
    }

    /// <summary>The policy for a request: the cart page's includes the enabled providers' sources.</summary>
    public async Task<string> ForRequestAsync(HttpContext ctx)
    {
        if (!ctx.Request.Path.Equals(Commerce.ShopRules.CartPath, StringComparison.OrdinalIgnoreCase)) return Value;
        var info = await ctx.RequestServices.GetRequiredService<Commerce.CommerceCatalog>().InfoAsync(ctx.RequestAborted);
        return info.Enabled && info.Providers.Count > 0 ? ForCart(info.Providers) : Value;
    }
}
