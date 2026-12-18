using Loomwork.Client;

namespace Loomwork.Starter.Cms;

/// <summary>
/// Applies the CMS redirects (GET /v2/seo/redirects/, cached briefly) before routing: exact paths first, then
/// wildcard rules ("/blog/*" → "/journal/*"). 410 rules answer "Gone".
/// </summary>
public sealed class RedirectMiddleware(RequestDelegate next, ILogger<RedirectMiddleware> log)
{
    public async Task InvokeAsync(HttpContext ctx, LoomworkClient cms, ContentCache cache)
    {
        var path = ctx.Request.Path.Value ?? "/";
        if (!(HttpMethods.IsGet(ctx.Request.Method) || HttpMethods.IsHead(ctx.Request.Method)) || path.StartsWith("/api/"))
        {
            await next(ctx);
            return;
        }

        IReadOnlyList<Redirect> rules;
        try
        {
            rules = await cache.GetAsync("redirects", () => cms.Seo.RedirectsAsync(ctx.RequestAborted), TimeSpan.FromSeconds(60));
        }
        catch (Exception e) when (e is LoomworkException or HttpRequestException)
        {
            log.LogWarning(e, "Couldn't load redirects");
            rules = [];
        }

        if (Match(rules, path) is { } hit)
        {
            if (hit.Status == 410)
            {
                ctx.Response.StatusCode = StatusCodes.Status410Gone;
                ctx.Response.ContentType = "text/html; charset=utf-8";
                await ctx.Response.WriteAsync("<!doctype html><title>Gone</title><p>This page has been removed. <a href=\"/\">Home</a></p>");
                return;
            }
            // Off-site or scheme-relative targets are refused (L9): editors can only redirect within the site.
            if (!IsLocalTarget(hit.To))
            {
                log.LogWarning("Ignoring non-local redirect {From} → {To}", hit.From, hit.To);
                await next(ctx);
                return;
            }
            ctx.Response.StatusCode = hit.Status is 301 or 302 or 307 or 308 ? hit.Status : 301;
            ctx.Response.Headers.Location = Endpoints.SafePath(hit.To) + ctx.Request.QueryString;
            return;
        }
        await next(ctx);
    }

    /// <summary>A CMS redirect target must be a same-site path (no scheme, no host, no backslash tricks).</summary>
    public static bool IsLocalTarget(string? to) =>
        !string.IsNullOrEmpty(to) && Endpoints.SafePath(to) == to;

    /// <summary>The redirect for a path, with a wildcard's match substituted into the target.</summary>
    public static Redirect? Match(IEnumerable<Redirect> rules, string path)
    {
        var list = rules as IList<Redirect> ?? rules.ToList();
        var norm = UrlPatterns.Normalize(path);
        var exact = list.FirstOrDefault(r => !r.From.Contains('*') && UrlPatterns.Normalize(r.From).Equals(norm, StringComparison.OrdinalIgnoreCase));
        if (exact is not null) return exact;
        foreach (var r in list.Where(r => r.From.Contains('*')).OrderByDescending(r => r.From.Length))
        {
            var star = r.From.IndexOf('*');
            var prefix = r.From[..star];
            var suffix = r.From[(star + 1)..];
            if (!norm.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) || !norm.EndsWith(suffix, StringComparison.OrdinalIgnoreCase)) continue;
            if (norm.Length < prefix.Length + suffix.Length) continue;
            var captured = norm.Substring(prefix.Length, norm.Length - prefix.Length - suffix.Length);
            return r with { To = r.To.Replace("*", captured) };
        }
        return null;
    }
}
