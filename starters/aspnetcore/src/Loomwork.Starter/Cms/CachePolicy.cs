using Microsoft.AspNetCore.OutputCaching;

namespace Loomwork.Starter.Cms;

/// <summary>
/// Output caching for rendered pages: GET/HEAD only, varied by ?page, tagged "cms" (plus tags the page adds,
/// such as "post:{slug}" or "collection:{key}"), and never for draft-mode requests.
/// </summary>
public sealed class CmsCachePolicy(TimeSpan duration, params string[] tags) : IOutputCachePolicy
{
    /// <summary>Set in HttpContext.Items by pages that must never be cached (forms: per-visitor tokens and state).</summary>
    public const string NoStoreKey = "loomwork:no-output-cache";

    /// <summary>Set in HttpContext.Items by the site's own "page not found" page: stored for <see cref="NotFoundLifetime"/>.</summary>
    public const string NotFoundKey = "loomwork:not-found-page";
    public static readonly TimeSpan NotFoundLifetime = TimeSpan.FromSeconds(60);

    public ValueTask CacheRequestAsync(OutputCacheContext context, CancellationToken cancellation)
    {
        var http = context.HttpContext;
        var req = http.Request;
        var cacheable = (HttpMethods.IsGet(req.Method) || HttpMethods.IsHead(req.Method)) && !req.Path.StartsWithSegments("/api");
        if (cacheable && req.Cookies.ContainsKey(PreviewCookie.Name) &&
            http.RequestServices.GetRequiredService<PreviewState>().IsActive)
            cacheable = false;

        context.EnableOutputCaching = cacheable;
        context.AllowCacheLookup = cacheable;
        context.AllowCacheStorage = cacheable;
        context.AllowLocking = true;
        context.ResponseExpirationTimeSpan = duration;
        // ?category= and ?sku= change the shop listing and the product page's selected variant.
        context.CacheVaryByRules.QueryKeys = new Microsoft.Extensions.Primitives.StringValues(["page", "category", "sku"]);
        // The cookie banner (and GTM's noscript tag) depend on the visitor's analytics choice.
        context.CacheVaryByRules.VaryByValues["consent"] = Analytics.Consent.Read(req) ?? "none";
        context.Tags.Add("cms");
        foreach (var t in tags) context.Tags.Add(t);
        return ValueTask.CompletedTask;
    }

    public ValueTask ServeFromCacheAsync(OutputCacheContext context, CancellationToken cancellation) => ValueTask.CompletedTask;

    public ValueTask ServeResponseAsync(OutputCacheContext context, CancellationToken cancellation)
    {
        var res = context.HttpContext.Response;
        // A "page not found" is kept too, briefly: crawlers ask for the same missing addresses again and again, and
        // each answer would otherwise be rendered anew. The webhook evicts it with everything else (tag "cms").
        var missing = res.StatusCode == StatusCodes.Status404NotFound && context.HttpContext.Items.ContainsKey(NotFoundKey);
        if ((res.StatusCode != StatusCodes.Status200OK && !missing) || res.Headers.SetCookie.Count > 0 || context.HttpContext.Items.ContainsKey(NoStoreKey))
            context.AllowCacheStorage = false;
        // Pages show the banners active now: the stored copy expires when that changes (spec 061)
        var site = context.HttpContext.RequestServices.GetService<PageShell>()?.Site;
        var lifetime = context.ResponseExpirationTimeSpan ?? duration;
        if (missing && lifetime > NotFoundLifetime) lifetime = NotFoundLifetime;
        context.ResponseExpirationTimeSpan = Lifetime(lifetime, site, DateTimeOffset.UtcNow);
        return ValueTask.CompletedTask;
    }

    /// <summary>How long a rendered page may be served from the cache: <paramref name="duration"/>, cut short at the site's next banner change.</summary>
    public static TimeSpan Lifetime(TimeSpan duration, SiteInfo? site, DateTimeOffset now) =>
        Rendering.Banners.CacheTtl(site?.BannersNextChangeAt, duration, now);
}

public static class CacheTags
{
    /// <summary>Adds an output-cache tag to the current response (evicted by the revalidation webhook).</summary>
    public static void Tag(this HttpContext ctx, string tag) =>
        ctx.Features.Get<IOutputCacheFeature>()?.Context.Tags.Add(tag);
}
