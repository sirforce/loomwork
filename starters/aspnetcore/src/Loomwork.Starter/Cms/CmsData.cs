using System.Text.Json;
using System.Text.Json.Nodes;
using Loomwork.Client;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Cms;

/// <summary>
/// Content access for one request. Reads go through the published client (read key), or through the preview
/// client (write key, drafts) when the request carries a valid draft-mode cookie. Shared data is cached in
/// <see cref="ContentCache"/>; draft reads never are.
/// </summary>
public sealed class CmsData(
    LoomworkClient published,
    PreviewClient preview,
    PreviewState previewState,
    LoomworkRaw raw,
    ContentCache cache,
    IHostEnvironment env,
    ILogger<CmsData> log)
{
    private const int MaxPages = 50;

    public bool IsPreview => previewState.IsActive && preview.Client is not null;
    public LoomworkClient Client => IsPreview ? preview.Client! : published;

    /// <summary>Collections whose items this request used (for output-cache tags).</summary>
    public HashSet<string> UsedCollections { get; } = [];

    public Task<SiteInfo> SiteAsync(CancellationToken ct = default) =>
        cache.GetAsync("site", async () =>
        {
            var site = SiteInfo.Parse(ToNode(await published.Seo.SiteAsync(ct)));
            // Contrast adjustments and ignored theme values, once each, in development only (spec 060)
            Theming.SiteTheme.WarnInDevelopment(site.Theme, env.IsDevelopment(), log);
            return site;
        },
        // A scheduled banner starts and ends on time: the copy expires at the next banner change (spec 061)
        site => Rendering.Banners.CacheTtl(site.BannersNextChangeAt, cache.DefaultTtl, DateTimeOffset.UtcNow));

    /// <summary>
    /// Page types and collections from the admin list routes, which accept a read key (as a viewer).
    /// Without them the renderers fall back to guessing field types from values.
    /// </summary>
    public Task<SchemaRegistry> SchemaAsync(CancellationToken ct = default) =>
        cache.GetAsync("schema", async () =>
        {
            try
            {
                var types = (await raw.JsonAsync("/admin/page-types/", null, ct))?["data"] as JsonArray ?? [];
                var cols = (await raw.JsonAsync("/admin/collections/", null, ct))?["data"] as JsonArray ?? [];
                return SchemaRegistry.Parse(types, cols);
            }
            catch (Exception e) when (e is LoomworkException or HttpRequestException)
            {
                log.LogWarning(e, "Couldn't read the content schema; rendering fields by their values");
                return SchemaRegistry.Empty;
            }
        });

    /// <summary>Image sizes from the media library, so img tags get width and height.</summary>
    public Task<ImageCatalog> ImagesAsync(CancellationToken ct = default) =>
        cache.GetAsync("media", async () =>
        {
            var records = new List<JsonNode?>();
            try
            {
                for (var page = 1; page <= MaxPages; page++)
                {
                    var res = await raw.JsonAsync("/media/", new Dictionary<string, string?> { ["page"] = page.ToString(), ["page_size"] = "100" }, ct);
                    if (res?["data"] is JsonArray data) records.AddRange(data);
                    if (res?["meta"]?["next_page"] is null) break;
                }
            }
            catch (Exception e) when (e is LoomworkException or HttpRequestException)
            {
                log.LogWarning(e, "Couldn't read the media library; images use fallback sizes");
            }
            return ImageCatalog.FromMediaRecords(records);
        });

    public async Task<IReadOnlyList<Page<JsonElement>>> PagesOfTypeAsync(string pageType, string locale, CancellationToken ct = default)
    {
        async Task<IReadOnlyList<Page<JsonElement>>> Load()
        {
            var all = new List<Page<JsonElement>>();
            for (var page = 1; page <= MaxPages; page++)
            {
                var res = await Client.Pages.ListAsync(pageType, new ListOptions { Page = page, PageSize = 100, Locale = locale }, ct);
                all.AddRange(res.Data);
                if (res.Meta.NextPage is null) break;
            }
            return all;
        }
        return IsPreview ? await Load() : await cache.GetAsync($"pages:{pageType}:{locale}", Load);
    }

    public async Task<Page<JsonElement>?> PageAsync(string pageType, string slug, string locale, CancellationToken ct = default)
    {
        Task<Page<JsonElement>?> Load() => Client.Pages.GetOrNullAsync<JsonElement>(pageType, slug, new ReadOptions { Locale = locale }, ct);
        if (IsPreview) return await Load();
        var hit = await cache.GetAsync($"page:{pageType}:{slug}:{locale}", async () => new Box<Page<JsonElement>>(await Load()));
        return hit.Value;
    }

    /// <summary>Every item of a collection, in editorial order (sort_order, then creation order).</summary>
    public async Task<IReadOnlyList<JsonObject>> ItemsAsync(string key, string locale, CancellationToken ct = default)
    {
        UsedCollections.Add(key);
        async Task<IReadOnlyList<JsonObject>> Load()
        {
            var all = new List<JsonObject>();
            for (var page = 1; page <= MaxPages; page++)
            {
                var res = await Client.Collections.ListAsync(key, new ListOptions { Page = page, PageSize = 100, Locale = locale }, ct);
                all.AddRange(res.Data.Select(e => ToNode(e)).OfType<JsonObject>());
                if (res.Meta.NextPage is null || res.Data.Count == 0) break;
            }
            return all
                .OrderBy(i => i["sort_order"] is JsonValue v && v.TryGetValue(out double d) ? d : double.MaxValue)
                .ThenBy(ItemId)
                .ToList();
        }
        try
        {
            return IsPreview ? await Load() : await cache.GetAsync($"items:{key}:{locale}", Load);
        }
        catch (LoomworkException e) when (e.Status == 404) { return []; }
    }

    /// <summary>
    /// An author by slug, from the cached author list, so author pages and post bylines share one request.
    /// </summary>
    public async Task<Author?> AuthorAsync(string slug, CancellationToken ct = default)
    {
        var all = await cache.GetAsync("authors", () => published.Authors.ListAsync(ct));
        return all.FirstOrDefault(a => a.Slug == slug);
    }

    public static int ItemId(JsonObject item) =>
        item["meta"]?["id"] is JsonValue v && v.TryGetValue(out int id) ? id : int.MaxValue;

    /// <summary>The URL map of the site (pages and collection items with their own pages) and the navigation.</summary>
    public Task<RouteIndex> RoutesAsync(string locale, CancellationToken ct = default) =>
        IsPreview ? BuildRoutesAsync(locale, ct) : cache.GetAsync($"routes:{locale}", () => BuildRoutesAsync(locale, ct));

    private async Task<RouteIndex> BuildRoutesAsync(string locale, CancellationToken ct)
    {
        var site = await SiteAsync(ct);
        var schema = await SchemaAsync(ct);
        var entries = new List<RouteEntry>();
        var detailCollections = schema.Collections.Where(c => UrlPatterns.IsDetail(c.UrlPattern)).ToList();
        var pageTypes = schema.PageTypes.Count > 0
            ? schema.PageTypes
            : [new ContentTypeDef("home", "Home", false, [], new Dictionary<string, ComponentDef>(), "/"),
               new ContentTypeDef("landing-page", "Landing page", false, [], new Dictionary<string, ComponentDef>(), "/{slug}"),
               new ContentTypeDef("contact-page", "Contact page", false, [], new Dictionary<string, ComponentDef>(), "/{slug}")];
        // Every list is read at once (each is its own request): the route index is ready after the slowest one
        var pageLists = pageTypes.Select(t => PagesOfTypeAsync(t.Key, locale, ct)).ToList();
        var itemLists = detailCollections.Select(c => ItemsAsync(c.Key, locale, ct)).ToList();
        await Task.WhenAll(pageLists.Cast<Task>().Concat(itemLists));
        foreach (var (type, pages) in pageTypes.Zip(pageLists, (t, l) => (t, l.Result)))
        {
            var pattern = type.UrlPattern ?? $"/{type.Key}/{{slug}}";
            foreach (var p in pages)
            {
                var fields = ToNode(p.Fields) as JsonObject;
                if (UrlPatterns.Build(pattern, p.Slug, fields) is not { } path) continue;
                entries.Add(new RouteEntry(path, RouteKind.Page, type.Key, p.Slug, null, PageTitle(p, fields)));
            }
        }
        foreach (var (col, items) in detailCollections.Zip(itemLists, (c, l) => (c, l.Result)))
        {
            foreach (var item in items)
            {
                var slug = Html.Str(item, "slug") ?? ItemId(item).ToString();
                if (UrlPatterns.Build(col.UrlPattern, slug, item) is not { } path) continue;
                entries.Add(new RouteEntry(path, RouteKind.Item, col.Key, slug, ItemId(item), ItemSummary.From(item, col).Title));
            }
        }
        return RouteIndex.Build(entries, site, schema, locale);
    }

    /// <summary>A page's title: the name of its main JSON-LD node, else its headline, else its slug.</summary>
    public static string PageTitle(Page<JsonElement> page, JsonObject? fields)
    {
        foreach (var node in page.Seo?.JsonLd ?? [])
        {
            if (node.ValueKind != JsonValueKind.Object) continue;
            if (node.TryGetProperty("@id", out var id) && id.GetString()?.EndsWith("#main") == true)
                foreach (var key in new[] { "name", "headline" })
                    if (node.TryGetProperty(key, out var n) && n.ValueKind == JsonValueKind.String) return n.GetString()!;
        }
        return Html.FirstStr(fields, "title", "name", "headline") ?? Html.Humanize(page.Slug);
    }

    public static JsonNode? ToNode(JsonElement e) =>
        e.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null ? null : JsonNode.Parse(e.GetRawText());

    private sealed record Box<T>(T? Value);
}
