using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Cms;

/// <summary>What every page needs for one request: site settings, schema, locale, routes and the render context.</summary>
public sealed record SiteRequest(SiteInfo Site, SchemaRegistry Schema, string Locale, string Rest, RenderContext Ctx, RouteIndex Routes, string PublicUrl);

/// <summary>Loads the site data for a path, works out its locale prefix and fills the layout's <see cref="PageShell"/>.</summary>
public sealed class SitePreparer(CmsData cms, PageShell shell, StarterOptions options, Commerce.CommerceCatalog commerce)
{
    public async Task<SiteRequest> PrepareAsync(HttpContext http, string? path, CancellationToken ct)
    {
        // Independent reads, started together: after the cache expires a page waits for the slowest, not for the sum
        var (siteTask, schemaTask, imagesTask, shopTask) = (cms.SiteAsync(ct), cms.SchemaAsync(ct), cms.ImagesAsync(ct), commerce.InfoAsync(ct));
        await Task.WhenAll(siteTask, schemaTask, imagesTask, shopTask);
        var (site, schema, images) = (await siteTask, await schemaTask, await imagesTask);

        // Locale prefix: /fr/... for each non-default locale in the site settings.
        var full = UrlPatterns.Normalize(path);
        var segments = full.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var locale = site.DefaultLocale;
        var rest = full;
        if (segments.Length > 0 && site.IsLocale(segments[0]))
        {
            locale = site.Locales.First(l => l.Equals(segments[0], StringComparison.OrdinalIgnoreCase));
            rest = "/" + string.Join('/', segments.Skip(1));
        }
        var prefix = locale == site.DefaultLocale ? "" : "/" + locale;
        // Commerce (spec 057): only the catalog flag turns on the shop, its nav item and the cart (a CMS page at /shop doesn't).
        var shop = (await shopTask).Enabled;
        var ctx = new RenderContext { Schema = schema, Images = images, Locale = locale, LocalePrefix = prefix, Demo = options.Demo, Commerce = shop,
            SiteSocial = Demo.DemoNotices.SocialLinks(site.Social, new RenderContext { Demo = options.Demo, LocalePrefix = prefix }) };
        var routes = await cms.RoutesAsync(locale, ct);
        var nav = routes.Nav;
        if (shop && locale == site.DefaultLocale && !nav.Any(n => n.Path == Commerce.ShopRules.ShopPath))
            nav = [.. nav, new NavItem("Shop", Commerce.ShopRules.ShopPath)];

        shell.Site = site;
        shell.Images = images;
        shell.Nav = nav;
        shell.Commerce = shop;
        shell.Locale = locale;
        shell.LocalePrefix = prefix;
        shell.CurrentPath = rest;
        shell.IsPreview = cms.IsPreview;
        shell.PublicUrl = options.SiteUrl ?? site.BaseUrl;
        http.Tag("nav");
        if (cms.IsPreview) http.Response.Headers.CacheControl = "private, no-store";
        return new SiteRequest(site, schema, locale, rest, ctx, routes, shell.PublicUrl);
    }
}
