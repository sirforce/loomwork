using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Analytics;

/// <summary>
/// The visitor's analytics-cookie choice, kept in a first-party cookie for 180 days. Only used when a provider that
/// sets cookies (GA4, GTM) is enabled. Readable by analytics.js, so it isn't HttpOnly; it holds no personal data.
/// </summary>
public static class Consent
{
    public const string CookieName = "loomwork_consent";
    public const string Accepted = "accepted";
    public const string Rejected = "rejected";
    public static readonly TimeSpan Lifetime = TimeSpan.FromDays(180);

    /// <summary>"accepted", "rejected" or null (no choice yet).</summary>
    public static string? Read(HttpRequest request) =>
        request.Cookies.TryGetValue(CookieName, out var v) && v is Accepted or Rejected ? v : null;

    /// <summary>POST /consent (choice=accept|reject, return=/path): no JavaScript needed; analytics.js posts here too.</summary>
    public static void MapConsent(this WebApplication app)
    {
        app.MapPost("/consent", async (HttpContext ctx, StarterOptions options) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            if (!options.Analytics.ConsentRequired) return Results.NotFound();
            // Cross-site posts are refused (browsers send Sec-Fetch-Site; Origin as a fallback).
            var site = ctx.Request.Headers["Sec-Fetch-Site"].ToString();
            var origin = ctx.Request.Headers.Origin.ToString();
            if (site is "cross-site" or "same-site" ||
                (site.Length == 0 && origin.Length > 0 && !origin.Equals($"{ctx.Request.Scheme}://{ctx.Request.Host}", StringComparison.OrdinalIgnoreCase)))
                return Results.StatusCode(StatusCodes.Status403Forbidden);

            var form = ctx.Request.HasFormContentType ? await ctx.Request.ReadFormAsync(ctx.RequestAborted) : null;
            var choice = form?["choice"].ToString() == "accept" ? Accepted : Rejected;
            ctx.Response.Cookies.Append(CookieName, choice, new CookieOptions
            {
                HttpOnly = false,
                Secure = ctx.Request.IsHttps,
                SameSite = SameSiteMode.Lax,
                MaxAge = Lifetime,
                Path = "/",
                IsEssential = true,
            });
            if (choice == Rejected) ClearAnalyticsCookies(ctx);
            if (ctx.Request.Headers.Accept.ToString().Contains("application/json", StringComparison.Ordinal))
                return Results.Json(new { consent = choice });
            return Results.Redirect(Endpoints.SafePath(form?["return"].ToString()));
        }).DisableAntiforgery();
    }

    /// <summary>Expires Google Analytics cookies on this host and its parent domain when consent is withdrawn.</summary>
    private static void ClearAnalyticsCookies(HttpContext ctx)
    {
        var host = ctx.Request.Host.Host;
        var labels = host.Split('.');
        var domains = new List<string?> { null };
        if (labels.Length >= 2 && !System.Net.IPAddress.TryParse(host, out _)) domains.Add("." + string.Join('.', labels[^2..]));
        foreach (var name in ctx.Request.Cookies.Keys.Where(k => k.StartsWith("_ga", StringComparison.Ordinal) || k is "_gid" or "_gat" || k.StartsWith("_gcl", StringComparison.Ordinal)))
            foreach (var domain in domains)
                ctx.Response.Cookies.Delete(name, new CookieOptions { Path = "/", Domain = domain });
    }
}
