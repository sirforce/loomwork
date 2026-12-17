using System.Text.Json;
using Loomwork.Starter.Cms;
using Microsoft.Net.Http.Headers;

namespace Loomwork.Starter.Theming;

/// <summary>
/// /theme.css and /manifest.webmanifest (spec 060). The theme's tokens and @font-face rules are a stylesheet from this
/// site ('self'), not an inline style, so the Content-Security-Policy needs nothing new. The layout links it as
/// /theme.css?v={hash}: that URL never changes content, so browsers keep it for a year; without the matching ?v= it is
/// kept for five minutes. Both carry an ETag and answer If-None-Match with 304.
/// </summary>
public static class ThemeEndpoints
{
    public const string CssPath = "/theme.css";
    public const string ManifestPath = "/manifest.webmanifest";

    public static void MapTheme(this WebApplication app)
    {
        app.MapGet(CssPath, async (HttpContext ctx, CmsData cms) =>
        {
            var site = await SiteOrNull(cms, ctx.RequestAborted);
            var css = site?.ThemeCss ?? "";
            var version = site?.ThemeVersion ?? SiteTheme.Version(css);
            var immutable = ctx.Request.Query["v"] == version;
            return Cached(ctx, version, immutable ? "public, max-age=31536000, immutable" : "public, max-age=300",
                css, "text/css; charset=utf-8");
        }).CacheOutput(p => p.NoCache());

        app.MapGet(ManifestPath, async (HttpContext ctx, CmsData cms) =>
        {
            var site = await SiteOrNull(cms, ctx.RequestAborted);
            var manifest = SiteTheme.Manifest(site?.Theme, site?.Name ?? "Loomwork site", icon: site?.Logo);
            var body = manifest.ToJsonString(new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
            return Cached(ctx, SiteTheme.Version(body), "public, max-age=300", body, "application/manifest+json; charset=utf-8");
        }).CacheOutput(p => p.NoCache());
    }

    /// <summary>The site settings, or null when the API can't be reached (the stylesheet look applies).</summary>
    private static async Task<SiteInfo?> SiteOrNull(CmsData cms, CancellationToken ct)
    {
        try { return await cms.SiteAsync(ct); }
        catch (Exception e) when (e is Loomwork.Client.LoomworkException or HttpRequestException) { return null; }
    }

    private static IResult Cached(HttpContext ctx, string version, string cacheControl, string body, string contentType)
    {
        var etag = $"\"{version}\"";
        ctx.Response.Headers.ETag = etag;
        ctx.Response.Headers.CacheControl = cacheControl;
        var match = ctx.Request.Headers.IfNoneMatch;
        if (match.Count > 0 && EntityTagHeaderValue.TryParseList(match, out var tags) && tags.Any(t => t.Tag == etag || t.Equals(EntityTagHeaderValue.Any)))
            return Results.StatusCode(StatusCodes.Status304NotModified);
        return Results.Text(body, contentType);
    }
}
