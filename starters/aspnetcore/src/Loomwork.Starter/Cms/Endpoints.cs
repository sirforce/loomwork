using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.OutputCaching;

namespace Loomwork.Starter.Cms;

public static partial class Endpoints
{
    private static readonly string[] GetHead = [HttpMethods.Get, HttpMethods.Head];

    /// <summary>robots.txt, sitemaps, llms.txt, llms-full.txt and rss.xml, passed through from the API (GET and HEAD).</summary>
    public static void MapSeoFiles(this WebApplication app)
    {
        app.MapMethods("/robots.txt", GetHead, (HttpContext c, CancellationToken ct) => Proxy(c, "/seo/robots.txt", "text/plain; charset=utf-8")).CacheOutput("seo-files");
        app.MapMethods("/sitemap.xml", GetHead, (HttpContext c, CancellationToken ct) => Proxy(c, "/seo/sitemap.xml", "application/xml; charset=utf-8")).CacheOutput("seo-files");
        app.MapMethods("/sitemaps/{name}", GetHead, (HttpContext c, string name) =>
            SitemapName().IsMatch(name) ? Proxy(c, $"/seo/sitemaps/{name}", "application/xml; charset=utf-8") : Task.FromResult(Results.NotFound()))
            .CacheOutput("seo-files");
        app.MapMethods("/llms.txt", GetHead, (HttpContext c, CancellationToken ct) => Proxy(c, "/seo/llms.txt", "text/plain; charset=utf-8")).CacheOutput("seo-files");
        app.MapMethods("/llms-full.txt", GetHead, (HttpContext c, CancellationToken ct) => Proxy(c, "/seo/llms-full.txt", "text/plain; charset=utf-8")).CacheOutput("seo-files");
        app.MapMethods("/rss.xml", GetHead, (HttpContext c, CancellationToken ct) => Proxy(c, "/feeds/rss/", "application/rss+xml; charset=utf-8")).CacheOutput("seo-files");
    }

    private static async Task<IResult> Proxy(HttpContext ctx, string apiPath, string contentType)
    {
        var raw = ctx.RequestServices.GetRequiredService<LoomworkRaw>();
        var data = ctx.RequestServices.GetRequiredService<CmsData>();
        var options = ctx.RequestServices.GetRequiredService<StarterOptions>();
        var res = await raw.TextAsync(apiPath, ctx.RequestAborted);
        if (res.Status == 404) return Results.NotFound();
        if (!res.Ok) return Results.StatusCode(StatusCodes.Status502BadGateway);
        var body = res.Body;
        // Point the files at this site when SITE_URL differs from the base URL in the CMS site settings.
        var site = await data.SiteAsync(ctx.RequestAborted);
        if (options.SiteUrl is { } siteUrl && site.BaseUrl.Length > 0 && !siteUrl.Equals(site.BaseUrl, StringComparison.OrdinalIgnoreCase))
            body = body.Replace(site.BaseUrl, siteUrl);
        return Results.Text(body, contentType);
    }

    /// <summary>
    /// Draft mode. /api/preview?secret=…&amp;path=/x checks the secret, sets an encrypted HttpOnly cookie and
    /// redirects; while it's set, pages are read with the preview (write) key on the server and never cached.
    /// /api/preview/exit clears it.
    /// </summary>
    public static void MapPreview(this WebApplication app)
    {
        app.MapGet("/api/preview", (HttpContext ctx, StarterOptions options, PreviewCookie cookie, string? secret, string? path) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            if (!options.PreviewEnabled) return Results.NotFound();
            if (secret is null || !SecretEquals(secret, options.PreviewSecret!)) return Results.Text("Invalid preview secret", statusCode: 401);
            cookie.Issue(ctx.Response);
            return Results.Redirect(SafePath(path), permanent: false, preserveMethod: false);
        });
        app.MapGet("/api/preview/exit", (HttpContext ctx, string? path) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            PreviewCookie.Clear(ctx.Response);
            return Results.Redirect(SafePath(path));
        });
    }

    /// <summary>
    /// The revalidation webhook. Verifies X-CMS-Signature against the raw body, then evicts the output-cache tags
    /// of what changed and drops the shared content cache.
    /// </summary>
    public static void MapRevalidate(this WebApplication app)
    {
        app.MapPost("/api/revalidate", async (HttpContext ctx, StarterOptions options, IOutputCacheStore store, ContentCache cache, ILogger<WebApplication> log) =>
        {
            if (string.IsNullOrEmpty(options.WebhookSecret)) return Results.NotFound();
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            var body = await reader.ReadToEndAsync(ctx.RequestAborted);
            if (!WebhookSignature.Verify(body, ctx.Request.Headers["X-CMS-Timestamp"], ctx.Request.Headers["X-CMS-Signature"],
                    options.WebhookSecret, DateTimeOffset.UtcNow))
                return Results.Text("Invalid signature", statusCode: 401);

            JsonNode? payload;
            try { payload = JsonNode.Parse(body); }
            catch (System.Text.Json.JsonException) { return Results.BadRequest(); }
            var evt = (string?)payload?["event"] ?? ctx.Request.Headers["X-CMS-Event"].ToString();
            var tags = TagsFor(evt, payload?["data"] as JsonObject);
            foreach (var tag in tags) await store.EvictByTagAsync(tag, ctx.RequestAborted);
            cache.Invalidate();
            log.LogInformation("Revalidated {Event}: {Tags}", evt, string.Join(", ", tags));
            return Results.Json(new { revalidated = true, @event = evt, tags });
        });
    }

    /// <summary>Which output-cache tags an event evicts.</summary>
    public static IReadOnlyList<string> TagsFor(string? evt, JsonObject? data)
    {
        var tags = new List<string> { "seo-files" };
        var slug = (string?)data?["slug"];
        switch (evt?.Split('.')[0])
        {
            case "page":
                // Pages feed the navigation on every page, so a page change refreshes all HTML.
                if (slug is not null) tags.Add($"page:{slug}");
                tags.Add("nav");
                break;
            case "post":
                if (slug is not null) tags.Add($"post:{slug}");
                tags.Add("posts");
                break;
            case "collection_item":
                tags.Add((string?)data?["collection"] is { } key ? $"collection:{key}" : "cms");
                break;
            default:
                tags.Add("cms");
                break;
        }
        return tags;
    }

    private static bool SecretEquals(string a, string b) =>
        CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(a)), SHA256.HashData(Encoding.UTF8.GetBytes(b)));

    /// <summary>
    /// Only same-site paths, so the preview and consent routes can't be used as open redirects.
    /// Rejects scheme-relative URLs, backslashes (browsers treat <c>/\evil</c> as <c>//evil</c>), and control
    /// characters (tabs in particular). Mirrors <see cref="Microsoft.AspNetCore.Mvc.UrlHelperExtensions"/> /
    /// <c>Url.IsLocalUrl</c>.
    /// </summary>
    public static string SafePath(string? path)
    {
        if (string.IsNullOrEmpty(path) || path[0] != '/') return "/";
        if (path.Length > 1 && (path[1] is '/' or '\\')) return "/";
        foreach (var c in path)
        {
            if (c is '\\' or '\0' or '\r' or '\n' or '\t' || char.IsControl(c)) return "/";
        }
        // "%5C" / "%09" decode to \ and tab; refuse percent-encoded backslash and C0 controls.
        if (path.Contains("%5c", StringComparison.OrdinalIgnoreCase) ||
            path.Contains("%5C", StringComparison.Ordinal) ||
            EncodedControl().IsMatch(path))
            return "/";
        return path;
    }

    [GeneratedRegex(@"%0[0-9a-fA-F]", RegexOptions.None)] private static partial Regex EncodedControl();

    [GeneratedRegex(@"^[a-z0-9_-]+\.xml$")] private static partial Regex SitemapName();
}
