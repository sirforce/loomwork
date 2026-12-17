using System.Text.Json;
using System.Text.RegularExpressions;
using Loomwork.Starter.Security;

namespace Loomwork.Starter.Analytics;

/// <summary>
/// One analytics provider. Each one is enabled only when its setting is present, and describes everything the site
/// needs: what wwwroot/js/analytics.js should load (<see cref="ClientConfig"/>), the Content-Security-Policy hosts,
/// whether it sets cookies (and so needs consent) and what the privacy page should say.
/// To add a provider: write a class implementing this interface (see PostHogProvider below) and list its factory in
/// <see cref="AnalyticsOptions.Factories"/>; then teach analytics.js to load it from the config.
/// </summary>
public interface IAnalyticsProvider
{
    /// <summary>Key in the client config, e.g. "posthog".</summary>
    string Id { get; }
    /// <summary>Name shown on the privacy page.</summary>
    string Name { get; }
    /// <summary>True when the provider sets cookies or similar storage: it then loads only after consent.</summary>
    bool NeedsConsent { get; }
    /// <summary>Settings for analytics.js (public values only: IDs and hosts, never secrets).</summary>
    object ClientConfig { get; }
    void AddCsp(CspBuilder csp);
    /// <summary>A sentence or two for the privacy page (HTML-encoded already).</summary>
    string PrivacyHtml { get; }
    /// <summary>Markup right after &lt;body&gt; (GTM's noscript iframe), only rendered once consent is given.</summary>
    string? NoScriptHtml => null;
}

/// <summary>Analytics settings, read from environment variables. Nothing is loaded when none is set.</summary>
public sealed partial class AnalyticsOptions
{
    /// <summary>Every provider the starter knows. Each returns null when its settings are missing or invalid.</summary>
    public static readonly IReadOnlyList<Func<IConfiguration, IAnalyticsProvider?>> Factories =
    [
        PostHogProvider.From,
        Ga4Provider.From,
        GtmProvider.From,
        PlausibleProvider.From,
    ];

    public IReadOnlyList<IAnalyticsProvider> Providers { get; init; } = [];

    /// <summary>GA4 or GTM is on: show the cookie banner and default Consent Mode to denied.</summary>
    public bool ConsentRequired => Providers.Any(p => p.NeedsConsent);

    public bool Enabled => Providers.Count > 0;

    public T? Get<T>() where T : class, IAnalyticsProvider => Providers.OfType<T>().FirstOrDefault();

    public static AnalyticsOptions From(IConfiguration c) =>
        new() { Providers = Factories.Select(f => f(c)).OfType<IAnalyticsProvider>().ToList() };

    /// <summary>The JSON block analytics.js reads. HTML-sensitive characters are escaped, so it can't close its script tag.</summary>
    public string ClientJson(string? siteId) => JsonSerializer.Serialize(new Dictionary<string, object?>
    {
        ["site"] = siteId,
        ["consentRequired"] = ConsentRequired,
        ["providers"] = Providers.ToDictionary(p => p.Id, p => p.ClientConfig),
    });

    internal static string? Setting(IConfiguration c, string key) => string.IsNullOrWhiteSpace(c[key]) ? null : c[key]!.Trim();

    /// <summary>An absolute http(s) URL's origin, or null.</summary>
    internal static string? Origin(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme is "https" or "http" && u.UserInfo.Length == 0
            ? u.GetLeftPart(UriPartial.Authority)
            : null;

    [GeneratedRegex("^[A-Za-z0-9_-]{8,100}$")] internal static partial Regex ApiKey();
    [GeneratedRegex("^G-[A-Z0-9]{4,20}$")] internal static partial Regex Ga4Id();
    [GeneratedRegex("^GTM-[A-Z0-9]{4,20}$")] internal static partial Regex GtmId();
    [GeneratedRegex("^[a-z0-9.-]+(,[a-z0-9.-]+)*$")] internal static partial Regex Domains();
}

/// <summary>
/// PostHog in its cookieless mode (<c>cookieless_mode: 'always'</c>): no cookies or browser storage, unique visitors
/// counted on PostHog's servers from a daily-salted hash; profiles only for identified people. POSTHOG_KEY, POSTHOG_HOST.
/// The PostHog project must have Settings → Web analytics → Cookieless tracking on, or PostHog drops the events.
/// </summary>
public sealed record PostHogProvider(string Key, string Host) : IAnalyticsProvider
{
    public const string DefaultHost = "https://us.i.posthog.com";

    public static IAnalyticsProvider? From(IConfiguration c)
    {
        var key = AnalyticsOptions.Setting(c, "POSTHOG_KEY");
        var host = AnalyticsOptions.Origin(AnalyticsOptions.Setting(c, "POSTHOG_HOST") ?? DefaultHost);
        return key is not null && host is not null && AnalyticsOptions.ApiKey().IsMatch(key) ? new PostHogProvider(key, host) : null;
    }

    /// <summary>Where the PostHog script lives: us.i.posthog.com → us-assets.i.posthog.com; a proxy serves both.</summary>
    public string AssetsHost => Host.Contains(".i.posthog.com", StringComparison.Ordinal) ? Host.Replace(".i.posthog.com", "-assets.i.posthog.com") : Host;

    public string Id => "posthog";
    public string Name => "PostHog";
    public bool NeedsConsent => false;
    public object ClientConfig => new { key = Key, host = Host };

    public void AddCsp(CspBuilder csp)
    {
        csp.Add("script-src", AssetsHost);
        csp.Add("connect-src", Host, AssetsHost);
    }

    public string PrivacyHtml =>
        "<strong>PostHog</strong> counts page views and a few events (for example, that a form was opened or sent) without cookies or " +
        "browser storage. To count unique visitors it uses a one-way hash of your IP address and browser string with a salt that changes " +
        "every day, so visits on different days cannot be linked together. No profile is created for you.";
}

/// <summary>Google Analytics 4 with gtag.js and Consent Mode v2. GA4_MEASUREMENT_ID. Loads only after consent.</summary>
public sealed record Ga4Provider(string MeasurementId) : IAnalyticsProvider
{
    public static IAnalyticsProvider? From(IConfiguration c) =>
        AnalyticsOptions.Setting(c, "GA4_MEASUREMENT_ID") is { } id && AnalyticsOptions.Ga4Id().IsMatch(id) ? new Ga4Provider(id) : null;

    public string Id => "ga4";
    public string Name => "Google Analytics";
    public bool NeedsConsent => true;
    public object ClientConfig => new { id = MeasurementId };

    public void AddCsp(CspBuilder csp)
    {
        csp.Add("script-src", "https://*.googletagmanager.com");
        csp.Add("connect-src", "https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com");
        csp.Add("img-src", "https://*.google-analytics.com", "https://*.googletagmanager.com");
    }

    public string PrivacyHtml =>
        "<strong>Google Analytics</strong> measures visits only if you accept analytics cookies. It then sets cookies (such as " +
        "<code>_ga</code>) that last up to two years. Until you accept, it isn't loaded at all, and you can change your choice at any time.";
}

/// <summary>Google Tag Manager with Consent Mode v2. GTM_CONTAINER_ID. Loads only after consent.</summary>
public sealed record GtmProvider(string ContainerId) : IAnalyticsProvider
{
    public static IAnalyticsProvider? From(IConfiguration c) =>
        AnalyticsOptions.Setting(c, "GTM_CONTAINER_ID") is { } id && AnalyticsOptions.GtmId().IsMatch(id) ? new GtmProvider(id) : null;

    public string Id => "gtm";
    public string Name => "Google Tag Manager";
    public bool NeedsConsent => true;
    public object ClientConfig => new { id = ContainerId };

    public void AddCsp(CspBuilder csp)
    {
        csp.Add("script-src", "https://www.googletagmanager.com");
        csp.Add("frame-src", "https://www.googletagmanager.com");
        csp.Add("connect-src", "https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com");
        csp.Add("img-src", "https://*.google-analytics.com", "https://*.googletagmanager.com");
    }

    public string NoScriptHtml =>
        $"<noscript><iframe src=\"https://www.googletagmanager.com/ns.html?id={Uri.EscapeDataString(ContainerId)}\" height=\"0\" width=\"0\" " +
        "style=\"display:none;visibility:hidden\" title=\"Google Tag Manager\"></iframe></noscript>";

    public string PrivacyHtml =>
        "<strong>Google Tag Manager</strong> loads measurement tags only if you accept analytics cookies; those tags may set cookies. " +
        "Until you accept, it isn't loaded at all.";
}

/// <summary>Plausible, cookieless. PLAUSIBLE_DOMAIN, and PLAUSIBLE_SRC for a self-hosted script.</summary>
public sealed record PlausibleProvider(string Domain, string Src) : IAnalyticsProvider
{
    public const string DefaultSrc = "https://plausible.io/js/script.js";

    public static IAnalyticsProvider? From(IConfiguration c)
    {
        var domain = AnalyticsOptions.Setting(c, "PLAUSIBLE_DOMAIN");
        var src = AnalyticsOptions.Setting(c, "PLAUSIBLE_SRC") ?? DefaultSrc;
        return domain is not null && AnalyticsOptions.Domains().IsMatch(domain) && AnalyticsOptions.Origin(src) is not null
            ? new PlausibleProvider(domain, src)
            : null;
    }

    public string Id => "plausible";
    public string Name => "Plausible";
    public bool NeedsConsent => false;
    public object ClientConfig => new { domain = Domain, src = Src };

    public void AddCsp(CspBuilder csp)
    {
        var origin = AnalyticsOptions.Origin(Src)!;
        csp.Add("script-src", origin);
        csp.Add("connect-src", origin);
    }

    public string PrivacyHtml =>
        "<strong>Plausible</strong> counts page views without cookies or any personal data; visitors are counted with a daily " +
        "changing, anonymous hash, so you can't be followed from one day to the next.";
}
